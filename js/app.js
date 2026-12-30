(function () {
        "use strict";

        /* ---------- estado ---------- */
        var state = {
          mode: "comprimir",
          fileName: "",
          bytes: null,       // Uint8Array original
          doc: null,         // documento pdf.js
          pageCount: 0,
          selected: {},      // página (1-based) -> true
          mergeFiles: [],    // [{name, bytes, pageCount}]
          images: [],        // [{name, bytes, type, url, w, h}]
          order: [],         // organizar: páginas (1-based) na ordem do resultado
          orgEls: {},        // organizar: página -> elemento da miniatura
          rot: {},           // girar: página -> graus a adicionar
          rotEls: {},        // girar: página -> elemento da miniatura
          dragPage: null,
          loading: false,
          busy: false,
          loadToken: 0,
          resultUrl: null
        };

        var $ = function (id) { return document.getElementById(id); };
        var tool = $("ferramenta"), dropzone = $("dropzone"), fileInput = $("file-input");
        var workspace = $("workspace"), progress = $("progress"),
            progressFill = $("progress-fill"), progressText = $("progress-text"),
            errorBox = $("error-box"), result = $("result");

        /* pdf.js 4.2.67 (ESM, via js/vendor/pdf-loader.js): o módulo carrega
           depois deste script, então o worker é configurado na hora do uso. */
        function ensurePdfWorker() {
          if (window.pdfjsLib && !pdfjsLib.GlobalWorkerOptions.workerSrc) {
            pdfjsLib.GlobalWorkerOptions.workerSrc = "js/vendor/pdf.worker.min.js";
          }
        }

        /* ---------- utilidades ---------- */
        var MAX_BYTES = 200 * 1024 * 1024; /* limite de 200 MB por arquivo e por lote */
        function fmtBytes(n) {
          if (n < 1024) return n + " B";
          var units = ["KB", "MB", "GB"], v = n, i = -1;
          do { v /= 1024; i++; } while (v >= 1024 && i < units.length - 1);
          return v.toFixed(v >= 100 ? 0 : 1).replace(".", ",") + " " + units[i];
        }
        function baseName(name) {
          return name.replace(/\.pdf$/i, "").replace(/[^\wÀ-ÿ -]+/g, "").trim() || "documento";
        }
        function showError(msg) {
          errorBox.textContent = msg;
          errorBox.classList.add("on");
          errorBox.scrollIntoView({ behavior: "smooth", block: "nearest" });
        }
        function clearError() { errorBox.classList.remove("on"); errorBox.textContent = ""; }
        function setProgress(pct, text) {
          progress.classList.add("on");
          progressFill.style.width = Math.max(0, Math.min(100, pct)) + "%";
          if (text) progressText.textContent = text;
        }
        function hideProgress() { progress.classList.remove("on"); progressFill.style.width = "0%"; }
        function hideResult() {
          result.classList.remove("on");
          if (state.resultUrl) { URL.revokeObjectURL(state.resultUrl); state.resultUrl = null; }
        }
        function libsReady() {
          return !!(window.PDFLib && window.pdfjsLib && window.JSZip);
        }
        function requireLibs() {
          if (libsReady()) return true;
          showError("As bibliotecas da ferramenta não carregaram. Verifique sua conexão e recarregue a página para tentar de novo.");
          return false;
        }
        /* O pdf.js carrega como módulo, depois deste script: nos primeiros
           instantes ele pode ainda não estar pronto, e isso não é erro.
           Quem recebe arquivo aguarda aqui antes de recusar; só depois do
           prazo é que o carregamento é tratado como falha de verdade. */
        var LIBS_WAIT_MS = 15000;
        function waitForLibs() {
          if (libsReady()) return Promise.resolve(true);
          return new Promise(function (resolve) {
            var started = Date.now();
            var timer = setInterval(function () {
              if (libsReady()) { clearInterval(timer); resolve(true); }
              else if (Date.now() - started >= LIBS_WAIT_MS) { clearInterval(timer); resolve(false); }
            }, 50);
          });
        }
        function setBusy(b) {
          state.busy = b;
          ["btn-compress", "btn-split", "btn-sample", "btn-select", "btn-merge", "btn-merge-add",
           "btn-organize", "btn-rotate", "btn-images", "btn-img-add", "btn-pdf-jpg",
           "btn-watermark", "btn-number", "btn-sign", "btn-unlock", "btn-crop", "btn-reverse", "btn-extract-images", "btn-repair", "btn-edit", "btn-extract"].forEach(function (id) {
            var el = $(id); if (el) el.disabled = b;
          });
          document.querySelectorAll(".tool-card").forEach(function (c) { c.disabled = b; });
          if (!b) syncActionStates();
        }
        function syncActionStates() {
          var mergeBtn = $("btn-merge");
          if (mergeBtn) mergeBtn.disabled = state.busy || state.mergeFiles.length < 2;
        }

        /* ---------- catálogo de ferramentas ---------- */
        function icon(paths, size) {
          return '<svg width="' + size + '" height="' + size + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + paths + "</svg>";
        }
        var TOOLS = {
          "comprimir": {
            name: "Comprimir PDF", cat: "Otimizar", color: "--red", soft: "--red-soft", kind: "pdf",
            desc: "Diminua o tamanho para enviar sem travar.",
            head: "Três níveis de força, com comparativo antes e depois.",
            dzTitle: "Solte seu PDF aqui para comprimir",
            dzText: "ou selecione do seu aparelho, ele é processado aqui mesmo, sem sair da página.",
            select: "Selecionar PDF", sample: "Testar com um PDF de exemplo",
            note: "PDF com senha não é aceito · limite de 200 MB por arquivo",
            accept: "application/pdf,.pdf", multiple: false,
            icon: '<path d="M4 4h16M4 20h16"/><path d="M12 7v4M9.5 9 12 11.5 14.5 9"/><path d="M12 17v-4M9.5 15 12 12.5 14.5 15"/>'
          },
          "juntar": {
            name: "Juntar PDF", cat: "Organizar", color: "--green", soft: "--green-soft", kind: "pdfs",
            desc: "Vários PDFs viram um documento só.",
            head: "Adicione os arquivos, defina a ordem e baixe um PDF único.",
            dzTitle: "Solte os PDFs aqui para juntar",
            dzText: "pode soltar vários de uma vez, depois você ordena do seu jeito.",
            select: "Selecionar PDFs", sample: "Testar com PDFs de exemplo",
            note: "PDFs com senha não são aceitos · a ordem pode ser ajustada antes de juntar",
            accept: "application/pdf,.pdf", multiple: true,
            icon: '<path d="m12 2 9 5-9 5-9-5z"/><path d="m3 12 9 5 9-5"/><path d="m3 17 9 5 9-5"/>'
          },
          "separar": {
            name: "Separar PDF", cat: "Organizar", color: "--blue", soft: "--blue-soft", kind: "pdf",
            desc: "Extraia páginas ou divida em partes.",
            head: "Por miniaturas, intervalos ou blocos de páginas.",
            dzTitle: "Solte seu PDF aqui para separar",
            dzText: "ou selecione do seu aparelho, ele é processado aqui mesmo, sem sair da página.",
            select: "Selecionar PDF", sample: "Testar com um PDF de exemplo",
            note: "PDF com senha não é aceito · limite de 200 MB por arquivo",
            accept: "application/pdf,.pdf", multiple: false,
            icon: '<circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M8.1 7.9 20 19M8.1 16.1 20 5"/>'
          },
          "organizar": {
            name: "Organizar páginas", cat: "Organizar", color: "--purple", soft: "--purple-soft", kind: "pdf",
            desc: "Reordene e remova páginas.",
            head: "Veja as miniaturas, mude a ordem e tire o que não serve.",
            dzTitle: "Solte seu PDF aqui para organizar",
            dzText: "ou selecione do seu aparelho, ele é processado aqui mesmo, sem sair da página.",
            select: "Selecionar PDF", sample: "Testar com um PDF de exemplo",
            note: "PDF com senha não é aceito · o arquivo original nunca é alterado",
            accept: "application/pdf,.pdf", multiple: false,
            icon: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>'
          },
          "girar": {
            name: "Girar PDF", cat: "Organizar", color: "--orange", soft: "--orange-soft", kind: "pdf",
            desc: "Corrija páginas viradas ou deitadas.",
            head: "Toque numa página para girar 90°, ou gire o documento inteiro.",
            dzTitle: "Solte seu PDF aqui para girar",
            dzText: "ou selecione do seu aparelho, ele é processado aqui mesmo, sem sair da página.",
            select: "Selecionar PDF", sample: "Testar com um PDF de exemplo",
            note: "PDF com senha não é aceito · o arquivo original nunca é alterado",
            accept: "application/pdf,.pdf", multiple: false,
            icon: '<path d="M21 12a9 9 0 1 1-2.64-6.36"/><path d="M21 3v6h-6"/>'
          },
          "imagens-pdf": {
            name: "Imagens para PDF", cat: "Converter", color: "--pink", soft: "--pink-soft", kind: "images",
            desc: "Fotos e capturas viram um documento.",
            head: "Uma imagem por página, com tamanho e margem à sua escolha.",
            dzTitle: "Solte suas imagens aqui",
            dzText: "fotos de documentos, capturas de tela, o que for, cada imagem vira uma página.",
            select: "Selecionar imagens", sample: "Testar com imagens de exemplo",
            note: "Aceita JPG, PNG, WebP e GIF · nada é enviado para servidor nenhum",
            accept: "image/*,.jpg,.jpeg,.png,.webp,.gif", multiple: true,
            icon: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-4.5-4.5L6 21"/>'
          },
          "pdf-jpg": {
            name: "PDF para JPG", cat: "Converter", color: "--sky", soft: "--sky-soft", kind: "pdf",
            desc: "Cada página vira uma imagem.",
            head: "Escolha a resolução e baixe as páginas como JPG.",
            dzTitle: "Solte seu PDF aqui para converter",
            dzText: "ou selecione do seu aparelho, ele é processado aqui mesmo, sem sair da página.",
            select: "Selecionar PDF", sample: "Testar com um PDF de exemplo",
            note: "PDF com senha não é aceito · várias páginas são entregues em ZIP",
            accept: "application/pdf,.pdf", multiple: false,
            icon: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/><circle cx="10" cy="13" r="1.6"/><path d="m20 17-3.5-3.5L9 21"/>'
          },
          "marca": {
            name: "Marca d'água", cat: "Editar", color: "--gold", soft: "--gold-soft", kind: "pdf",
            desc: "Texto transparente sobre as páginas.",
            head: "CONFIDENCIAL, RASCUNHO, seu nome, em todas as páginas.",
            dzTitle: "Solte seu PDF aqui para marcar",
            dzText: "ou selecione do seu aparelho, ele é processado aqui mesmo, sem sair da página.",
            select: "Selecionar PDF", sample: "Testar com um PDF de exemplo",
            note: "PDF com senha não é aceito · o arquivo original nunca é alterado",
            accept: "application/pdf,.pdf", multiple: false,
            icon: '<path d="M12 3s6 6.3 6 10.2A6 6 0 0 1 6 13.2C6 9.3 12 3 12 3z"/>'
          },
          "numerar": {
            name: "Numerar páginas", cat: "Editar", color: "--teal", soft: "--teal-soft", kind: "pdf",
            desc: "Números no rodapé ou no topo.",
            head: "Posição, formato e número inicial, com opção de pular a capa.",
            dzTitle: "Solte seu PDF aqui para numerar",
            dzText: "ou selecione do seu aparelho, ele é processado aqui mesmo, sem sair da página.",
            select: "Selecionar PDF", sample: "Testar com um PDF de exemplo",
            note: "PDF com senha não é aceito · o arquivo original nunca é alterado",
            accept: "application/pdf,.pdf", multiple: false,
            icon: '<path d="M10 3 8 21M16 3l-2 18M4 8h17M3 16h17"/>'
          },
          "assinatura": {
            name: "Assinar PDF", cat: "Segurança", color: "--red", soft: "--red-soft", kind: "pdf",
            desc: "Desenhe sua assinatura e coloque no documento.",
            head: "Desenhe com o mouse ou o dedo, ou envie uma imagem da assinatura, e posicione onde quiser.",
            dzTitle: "Solte seu PDF aqui para assinar",
            dzText: "ou selecione do seu aparelho, ele é processado aqui mesmo, sem sair da página.",
            select: "Selecionar PDF", sample: "Testar com um PDF de exemplo",
            note: "PDF com senha não é aceito · a assinatura nunca sai do seu aparelho",
            accept: "application/pdf,.pdf", multiple: false,
            icon: '<path d="M3 17c3-6 5-9 6-9 1.5 0-1 7 1 7 1.2 0 2.5-4 4-4 1 0 1 3 3 3h4"/><path d="M3 21h18"/>'
          },
          "desbloquear": {
            name: "Desbloquear PDF", cat: "Segurança", color: "--purple", soft: "--purple-soft", kind: "pdf",
            desc: "Remove restrições de edição e impressão.",
            head: "Para PDFs que abrem sem senha, mas bloqueiam edição ou impressão: baixe uma cópia livre. Senha de abertura o Grampo não remove.",
            dzTitle: "Solte seu PDF aqui para desbloquear",
            dzText: "ou selecione do seu aparelho, ele é processado aqui mesmo, sem sair da página.",
            select: "Selecionar PDF", sample: "Testar com um PDF de exemplo",
            note: "Só para PDFs que abrem sem senha · senha de abertura não é removida aqui",
            accept: "application/pdf,.pdf", multiple: false,
            icon: '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 7.5-2"/>'
          },
          "recortar": {
            name: "Recortar páginas", cat: "Editar", color: "--pink", soft: "--pink-soft", kind: "pdf",
            desc: "Corta as margens das páginas.",
            head: "Ajuste quanto cortar de cada lado, em todas as páginas.",
            dzTitle: "Solte seu PDF aqui para recortar",
            dzText: "ou selecione do seu aparelho, ele é processado aqui mesmo, sem sair da página.",
            select: "Selecionar PDF", sample: "Testar com um PDF de exemplo",
            note: "PDF com senha não é aceito · o arquivo original nunca é alterado",
            accept: "application/pdf,.pdf", multiple: false,
            icon: '<path d="M6 2v14a2 2 0 0 0 2 2h14"/><path d="M18 22V8a2 2 0 0 0-2-2H2"/>'
          },
          "inverter": {
            name: "Inverter ordem", cat: "Organizar", color: "--orange", soft: "--orange-soft", kind: "pdf",
            desc: "Vira o documento de trás pra frente.",
            head: "A última página vira a primeira, num clique.",
            dzTitle: "Solte seu PDF aqui para inverter",
            dzText: "ou selecione do seu aparelho, ele é processado aqui mesmo, sem sair da página.",
            select: "Selecionar PDF", sample: "Testar com um PDF de exemplo",
            note: "PDF com senha não é aceito · o arquivo original nunca é alterado",
            accept: "application/pdf,.pdf", multiple: false,
            icon: '<path d="M7 4v13M7 17l-3-3M7 17l3-3M17 20V7M17 7l3 3M17 7l-3 3"/>'
          },
          "extrair-imagens": {
            name: "Extrair imagens", cat: "Converter", color: "--green", soft: "--green-soft", kind: "pdf",
            desc: "Tira as imagens de dentro do PDF.",
            head: "As imagens embutidas saem em PNG, num ZIP.",
            dzTitle: "Solte seu PDF aqui para extrair as imagens",
            dzText: "ou selecione do seu aparelho, ele é processado aqui mesmo, sem sair da página.",
            select: "Selecionar PDF", sample: "Testar com um PDF de exemplo",
            note: "PDF com senha não é aceito · o arquivo original nunca é alterado",
            accept: "application/pdf,.pdf", multiple: false,
            icon: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-4.5-4.5L6 21"/><path d="M12 3v4"/>'
          },
          "reparar": {
            name: "Reparar PDF", cat: "Otimizar", color: "--blue", soft: "--blue-soft", kind: "pdf",
            desc: "Reconstrói um PDF que abre, mas com erro.",
            head: "Recria a estrutura interna do arquivo, página a página. Precisa ser um PDF que ainda abre.",
            dzTitle: "Solte seu PDF aqui para reparar",
            dzText: "ou selecione do seu aparelho, ele é processado aqui mesmo, sem sair da página.",
            select: "Selecionar PDF", sample: "Testar com um PDF de exemplo",
            note: "Para arquivos que abrem com erro · PDF que não abre não dá para reparar aqui",
            accept: "application/pdf,.pdf", multiple: false,
            icon: '<path d="M14.7 6.3a4.5 4.5 0 0 0-6 6L3 18l3 3 5.7-5.7a4.5 4.5 0 0 0 6-6L14 13l-3-3 3.7-3.7z"/>'
          },
          "editar": {
            name: "Editar PDF", cat: "Editar", color: "--gold", soft: "--gold-soft", kind: "pdf",
            desc: "Adicione texto ou imagem às páginas.",
            head: "Escreva um texto ou envie uma imagem e posicione arrastando na prévia.",
            dzTitle: "Solte seu PDF aqui para editar",
            dzText: "ou selecione do seu aparelho, ele é processado aqui mesmo, sem sair da página.",
            select: "Selecionar PDF", sample: "Testar com um PDF de exemplo",
            note: "PDF com senha não é aceito · o arquivo original nunca é alterado",
            accept: "application/pdf,.pdf", multiple: false,
            icon: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/>'
          },
          "texto": {
            name: "Extrair texto", cat: "Converter", color: "--slate", soft: "--slate-soft", kind: "pdf",
            desc: "O conteúdo escrito sai em .txt.",
            head: "Para citar, resumir ou colar em outro lugar.",
            dzTitle: "Solte seu PDF aqui para extrair o texto",
            dzText: "ou selecione do seu aparelho, ele é processado aqui mesmo, sem sair da página.",
            select: "Selecionar PDF", sample: "Testar com um PDF de exemplo",
            note: "PDF digitalizado como imagem não tem texto para extrair",
            accept: "application/pdf,.pdf", multiple: false,
            icon: '<path d="M5 7V4h14v3"/><path d="M12 4v16"/><path d="M9 20h6"/>'
          }
        };


        /* ---------- menu dropdown por categoria ---------- */
        (function buildMegaMenu() {
          var order = ["Organizar", "Otimizar", "Converter", "Editar", "Segurança"];
          var titles = { "Organizar": "Organizar PDF", "Otimizar": "Otimizar PDF", "Converter": "Converter PDF", "Editar": "Editar PDF", "Segurança": "Segurança do PDF" };
          var menu = $("mega-menu"), btn = $("menu-btn");
          order.forEach(function (cat) {
            var col = document.createElement("span");
            col.className = "mega-col";
            var head = document.createElement("span");
            head.className = "mega-head"; head.textContent = titles[cat];
            col.appendChild(head);
            Object.keys(TOOLS).forEach(function (key) {
              var t = TOOLS[key];
              if (t.cat !== cat) return;
              var item = document.createElement("button");
              item.type = "button"; item.className = "mega-item"; item.setAttribute("role", "menuitem");
              item.style.setProperty("--c", "var(" + t.color + ")");
              item.style.setProperty("--c-soft", "var(" + t.soft + ")");
              item.innerHTML = '<span class="mega-icon">' + icon(t.icon, 18) + '</span><span></span>';
              item.querySelector("span:last-child").textContent = t.name;
              item.addEventListener("click", function () { closeMenu(); setMode(key, true); });
              col.appendChild(item);
            });
            menu.appendChild(col);
          });
          function closeMenu() { menu.classList.add("hidden"); btn.setAttribute("aria-expanded", "false"); }
          btn.addEventListener("click", function (ev) {
            ev.stopPropagation();
            var open = menu.classList.toggle("hidden") === false;
            btn.setAttribute("aria-expanded", open ? "true" : "false");
          });
          document.addEventListener("click", function (ev) { if (!menu.contains(ev.target)) closeMenu(); });
          document.addEventListener("keydown", function (ev) { if (ev.key === "Escape") closeMenu(); });
        })();

        function buildToolsGrid() {
          var grid = $("tools-grid");
          Object.keys(TOOLS).forEach(function (key) {
            var t = TOOLS[key];
            var card = document.createElement("button");
            card.type = "button";
            card.className = "tool-card";
            card.dataset.tool = key;
            card.setAttribute("aria-pressed", key === state.mode ? "true" : "false");
            card.style.setProperty("--c", "var(" + t.color + ")");
            card.style.setProperty("--c-soft", "var(" + t.soft + ")");
            card.innerHTML =
              '<span class="tc-icon">' + icon(t.icon, 22) + "</span>" +
              '<span class="tc-cat"></span><span class="tc-name"></span><span class="tc-desc"></span>';
            card.querySelector(".tc-cat").textContent = t.cat;
            card.querySelector(".tc-name").textContent = t.name;
            card.querySelector(".tc-desc").textContent = t.desc;
            card.addEventListener("click", function () { setMode(key, true); });
            grid.appendChild(card);
          });
          document.querySelectorAll("[data-goto]").forEach(function (btn) {
            btn.addEventListener("click", function () { setMode(btn.dataset.goto, true); });
          });
        }


        /* prévia real da primeira página atrás dos controles de posição */
        function renderPreviewBg() {
          var boxes = [$("num-preview"), $("sign-preview"), $("edit-preview")];
          if (!state.doc) { boxes.forEach(function (b) { if (b) b.style.backgroundImage = ""; }); return; }
          var doc = state.doc;
          doc.getPage(1).then(function (page) {
            var vp = page.getViewport({ scale: 1 });
            var scale = 600 / vp.width;
            var viewport = page.getViewport({ scale: scale });
            var c = document.createElement("canvas");
            c.width = viewport.width; c.height = viewport.height;
            return page.render({ canvasContext: c.getContext("2d"), viewport: viewport }).promise.then(function () {
              if (state.doc !== doc) return;
              var url = c.toDataURL("image/jpeg", 0.8);
              boxes.forEach(function (b) {
                if (!b) return;
                b.style.backgroundImage = "url(" + url + ")";
                b.style.backgroundSize = "100% 100%";
                b.style.aspectRatio = vp.width + " / " + vp.height;
              });
            });
          }).catch(function () {});
        }

        function refreshWorkspace() {
          workspace.classList.remove("hidden");
          var kind = TOOLS[state.mode].kind;
          var ready = kind === "pdf" ? !!(state.doc || state.loading)
            : kind === "pdfs" ? state.mergeFiles.length > 0
            : state.images.length > 0;
          dropzone.classList.toggle("hidden", ready);
          $("file-bar").classList.toggle("hidden", !(kind === "pdf" && (state.doc || state.loading)));
          Object.keys(TOOLS).forEach(function (key) {
            $("panel-" + key).classList.toggle("hidden", !(key === state.mode && ready && !state.loading));
          });
        }

        function setMode(mode, scroll) {
          if (state.busy && mode !== state.mode) return;
          state.mode = mode;
          var t = TOOLS[mode];
          tool.dataset.mode = mode;
          document.querySelectorAll(".tool-card").forEach(function (card) {
            card.setAttribute("aria-pressed", card.dataset.tool === mode ? "true" : "false");
          });
          $("th-icon").innerHTML = icon(t.icon, 26);
          $("th-name").textContent = t.name;
          $("th-desc").textContent = t.head;
          $("th-cat").textContent = t.cat;
          $("dz-title").textContent = t.dzTitle;
          $("dz-text").textContent = t.dzText;
          $("dz-note").textContent = t.note;
          $("btn-select").textContent = t.select;
          $("btn-sample").textContent = t.sample;
          fileInput.setAttribute("accept", t.accept);
          if (t.multiple) fileInput.setAttribute("multiple", "");
          else fileInput.removeAttribute("multiple");
          clearError(); hideResult(); hideProgress();
          refreshWorkspace();
          if (state.doc) {
            if (mode === "separar") renderThumbs();
            else if (mode === "organizar") renderOrganize();
            else if (mode === "girar") renderRotate();
          }
          if (scroll) tool.scrollIntoView({ behavior: "smooth", block: "start" });
        }

        /* ---------- entrada de arquivo ---------- */
        dropzone.addEventListener("click", function (e) {
          if (e.target.closest("#btn-sample")) return;
          fileInput.click();
        });
        dropzone.addEventListener("keydown", function (e) {
          /* só quando o foco está na própria dropzone: Enter/Espaço nos botões
             internos (Selecionar, Exemplo) pertencem a eles. */
          if (e.target !== dropzone) return;
          if (e.key === "Enter" || e.key === " ") { e.preventDefault(); fileInput.click(); }
        });
        $("btn-select").addEventListener("click", function (e) { e.stopPropagation(); fileInput.click(); });
        $("btn-change").addEventListener("click", function () { fileInput.click(); });
        $("btn-remove").addEventListener("click", resetAll);
        $("btn-merge-add").addEventListener("click", function () { fileInput.click(); });
        $("btn-img-add").addEventListener("click", function () { fileInput.click(); });
        $("btn-merge-clear").addEventListener("click", function () {
          state.mergeFiles = [];
          renderMergeList(); refreshWorkspace(); hideResult(); clearError();
        });
        $("btn-img-clear").addEventListener("click", function () {
          state.images.forEach(function (img) { URL.revokeObjectURL(img.url); });
          state.images = [];
          renderImgList(); refreshWorkspace(); hideResult(); clearError();
        });
        fileInput.addEventListener("change", function () {
          if (fileInput.files && fileInput.files.length) handleFiles(fileInput.files);
          fileInput.value = "";
        });
        function handleFiles(fileList) {
          var files = Array.prototype.slice.call(fileList || []);
          if (!files.length || state.busy) return;
          var kind = TOOLS[state.mode].kind;
          if (kind === "pdfs") addMergeFiles(files);
          else if (kind === "images") addImageFiles(files);
          else loadFile(files[0]);
        }
        ["dragenter", "dragover"].forEach(function (ev) {
          tool.addEventListener(ev, function (e) { e.preventDefault(); dropzone.classList.add("drag"); });
        });
        ["dragleave", "drop"].forEach(function (ev) {
          tool.addEventListener(ev, function (e) { e.preventDefault(); dropzone.classList.remove("drag"); });
        });
        tool.addEventListener("drop", function (e) {
          if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length) {
            handleFiles(e.dataTransfer.files);
          }
        });

        function clearDoc() {
          state.loadToken++;
          state.bytes = null; state.doc = null; state.pageCount = 0;
          state.fileName = ""; state.selected = {};
          state.order = []; state.orgEls = {}; state.rot = {}; state.rotEls = {};
          state.loading = false;
          $("thumbs").innerHTML = "";
          $("org-thumbs").innerHTML = "";
          $("rot-thumbs").innerHTML = "";
          $("text-preview").value = "";
          $("text-preview").classList.add("hidden");
          $("btn-copy-text").classList.add("hidden");
          $("text-stats").textContent = "";
        }
        function resetAll() {
          clearDoc();
          clearError(); hideResult(); hideProgress();
          refreshWorkspace();
        }

        function loadFile(file) {
          if (!/\.pdf$/i.test(file.name) && file.type !== "application/pdf") {
            showError("Esse arquivo não parece ser um PDF. Escolha um arquivo com extensão .pdf.");
            return;
          }
          if (file.size > MAX_BYTES) {
            showError("Esse arquivo tem " + fmtBytes(file.size) + " e passa do limite de 200 MB do Grampo. Separe o documento em partes menores e tente de novo.");
            return;
          }
          file.arrayBuffer().then(function (buf) {
            loadBytes(file.name, new Uint8Array(buf));
          }).catch(function () {
            showError("Não consegui ler esse arquivo. Tente novamente.");
          });
        }

        function loadBytes(name, bytes) {
          if (!libsReady()) {
            clearError(); hideResult();
            setProgress(8, "Preparando a ferramenta…");
            waitForLibs().then(function (ok) {
              if (!ok) { hideProgress(); requireLibs(); return; }
              loadBytes(name, bytes);
            });
            return;
          }
          clearError(); hideResult(); hideProgress();
          var token = ++state.loadToken;
          state.loading = true;
          setBusy(true);
          setProgress(8, "Lendo o documento…");
          $("file-name").textContent = name;
          $("file-meta").textContent = fmtBytes(bytes.length) + " · abrindo…";
          refreshWorkspace();

          ensurePdfWorker();
          /* isEvalSupported:false desliga o eval de fontes embutidas (defesa em
             profundidade contra CVE-2024-4367, já corrigida na 4.2.67). */
          pdfjsLib.getDocument({ data: bytes.slice(), isEvalSupported: false }).promise.then(function (doc) {
            if (token !== state.loadToken) return;
            state.fileName = name;
            state.bytes = bytes;
            state.doc = doc;
            state.pageCount = doc.numPages;
            state.selected = {};
            state.order = [];
            for (var i = 1; i <= doc.numPages; i++) state.order.push(i);
            state.orgEls = {}; state.rot = {}; state.rotEls = {};
            renderPreviewBg();
            $("org-thumbs").innerHTML = "";
            $("rot-thumbs").innerHTML = "";
            $("text-preview").value = "";
            $("text-preview").classList.add("hidden");
            $("btn-copy-text").classList.add("hidden");
            $("text-stats").textContent = "";
            state.loading = false;
            $("file-meta").textContent = fmtBytes(bytes.length) + " · " +
              doc.numPages + (doc.numPages === 1 ? " página" : " páginas");
            updateSelCount(); updateSplitHints();
            hideProgress(); setBusy(false);
            refreshWorkspace();
            if (state.mode === "separar") renderThumbs();
            else if (state.mode === "organizar") renderOrganize();
            else if (state.mode === "girar") renderRotate();
          }).catch(function (err) {
            if (token !== state.loadToken) return;
            setBusy(false); hideProgress();
            clearDoc();
            refreshWorkspace();
            var msg = "Não consegui abrir esse PDF. Ele pode estar corrompido.";
            if (err && (err.name === "PasswordException" || /password/i.test(err.message || ""))) {
              msg = state.mode === "desbloquear"
                ? "Esse PDF pede senha para abrir, e o Desbloquear não remove nem descobre senha de abertura. Ele só tira restrições de edição e impressão de PDFs que abrem sem senha. Abra o arquivo no programa de origem, salve uma cópia sem senha e tente de novo."
                : "Esse PDF está protegido por senha de abertura e não pode ser lido aqui. Remova a senha no programa em que ele foi gerado e tente de novo.";
            } else if (state.mode === "reparar") {
              msg = "Não consegui abrir esse PDF, então não dá para reparar aqui: o Reparar reconstrói arquivos que ainda abrem, mas com erro. Se nenhum leitor abre o arquivo, tente recuperar uma cópia de outra fonte.";
            }
            showError(msg);
          });
        }

        /* ---------- PDF de exemplo ---------- */
        $("btn-sample").addEventListener("click", function (e) {
          e.stopPropagation();
          if (state.busy) return;
          if (!libsReady()) {
            setBusy(true);
            setProgress(8, "Preparando a ferramenta…");
            waitForLibs().then(function (ok) {
              setBusy(false); hideProgress();
              if (!ok) { requireLibs(); return; }
              $("btn-sample").click();
            });
            return;
          }
          var kind = TOOLS[state.mode].kind;
          setBusy(true);
          setProgress(10, "Gerando exemplo…");
          var job;
          if (kind === "pdfs") {
            job = makeSample(3, 0).then(function (a) {
              return makeSample(2, 3).then(function (b) {
                return addMergeEntries([
                  { name: "exemplo-parte-1.pdf", bytes: a },
                  { name: "exemplo-parte-2.pdf", bytes: b }
                ]);
              });
            });
          } else if (kind === "images") {
            var palettes = [[0.85, 0.17, 0.11], [0.14, 0.28, 0.84], [0.08, 0.48, 0.24]];
            var entries = [];
            var chain = Promise.resolve();
            palettes.forEach(function (pal, idx) {
              chain = chain.then(function () {
                return noisyJpeg(pal, idx + 20).then(function (jpg) {
                  entries.push({ name: "foto-exemplo-" + (idx + 1) + ".jpg", bytes: jpg, type: "image/jpeg" });
                });
              });
            });
            job = chain.then(function () { return addImageEntries(entries); });
          } else {
            job = makeSample().then(function (bytes) {
              loadBytes("exemplo-grampo.pdf", bytes);
            });
          }
          job.then(function () {
            setBusy(false); hideProgress();
          }).catch(function () {
            setBusy(false); hideProgress();
            showError("Não consegui gerar o exemplo neste aparelho.");
          });
        });

        function makeSample(count, offset) {
          var PDFDocument = PDFLib.PDFDocument, rgb = PDFLib.rgb, StandardFonts = PDFLib.StandardFonts;
          var allTitles = ["Relatório de exemplo", "Página de fotos", "Gráfico de resultados", "Anexo digitalizado", "Considerações finais"];
          var allPalettes = [
            [0.85, 0.17, 0.11], [0.14, 0.28, 0.84], [0.08, 0.48, 0.24],
            [0.92, 0.55, 0.08], [0.45, 0.2, 0.75]
          ];
          offset = offset || 0;
          count = count || allTitles.length;
          var titles = allTitles.slice(offset, offset + count);
          var palettes = allPalettes.slice(offset, offset + count);
          return PDFDocument.create().then(function (pdf) {
            return pdf.embedFont(StandardFonts.HelveticaBold).then(function (bold) {
              return pdf.embedFont(StandardFonts.Helvetica).then(function (regular) {
                var chain = Promise.resolve();
                titles.forEach(function (title, idx) {
                  chain = chain.then(function () {
                    return noisyJpeg(palettes[idx], idx + offset).then(function (jpgBytes) {
                      return pdf.embedJpg(jpgBytes).then(function (img) {
                        var page = pdf.addPage([595, 842]);
                        page.drawRectangle({ x: 0, y: 742, width: 595, height: 100, color: rgb(palettes[idx][0], palettes[idx][1], palettes[idx][2]) });
                        page.drawText(title, { x: 48, y: 786, size: 26, font: bold, color: rgb(1, 1, 1) });
                        page.drawText("Documento gerado para testar as ferramentas do Grampo.", { x: 48, y: 758, size: 12, font: regular, color: rgb(1, 1, 1) });
                        page.drawImage(img, { x: 48, y: 300, width: 499, height: 374 });
                        for (var l = 0; l < 6; l++) {
                          page.drawRectangle({ x: 48, y: 252 - l * 26, width: 499 - (l % 3) * 70, height: 9, color: rgb(0.82, 0.82, 0.82) });
                        }
                        page.drawText("Página " + (idx + 1) + " de " + titles.length, { x: 48, y: 48, size: 11, font: regular, color: rgb(0.4, 0.4, 0.4) });
                      });
                    });
                  });
                });
                return chain.then(function () { return pdf.save(); });
              });
            });
          });
        }

        function noisyJpeg(base, seed) {
          return new Promise(function (resolve, reject) {
            var c = document.createElement("canvas");
            c.width = 1100; c.height = 825;
            var ctx = c.getContext("2d");
            var grad = ctx.createLinearGradient(0, 0, c.width, c.height);
            grad.addColorStop(0, "rgb(" + Math.round(base[0] * 255) + "," + Math.round(base[1] * 255) + "," + Math.round(base[2] * 255) + ")");
            grad.addColorStop(1, "rgb(250,244,220)");
            ctx.fillStyle = grad;
            ctx.fillRect(0, 0, c.width, c.height);
            var rnd = mulberry(seed * 7919 + 13);
            for (var i = 0; i < 900; i++) {
              ctx.beginPath();
              ctx.fillStyle = "rgba(" + Math.floor(rnd() * 255) + "," + Math.floor(rnd() * 255) + "," + Math.floor(rnd() * 255) + "," + (0.12 + rnd() * 0.3) + ")";
              ctx.arc(rnd() * c.width, rnd() * c.height, 6 + rnd() * 70, 0, Math.PI * 2);
              ctx.fill();
            }
            // ruído fino: é o que deixa o JPEG pesado, como numa foto de verdade
            var imgData = ctx.getImageData(0, 0, c.width, c.height);
            var d = imgData.data;
            for (var p = 0; p < d.length; p += 4) {
              var n = (rnd() - 0.5) * 46;
              d[p] += n; d[p + 1] += n; d[p + 2] += n;
            }
            ctx.putImageData(imgData, 0, 0);
            c.toBlob(function (blob) {
              if (!blob) return reject(new Error("canvas"));
              blob.arrayBuffer().then(function (b) { resolve(new Uint8Array(b)); }, reject);
            }, "image/jpeg", 0.94);
          });
        }
        function mulberry(a) {
          return function () {
            a |= 0; a = (a + 0x6D2B79F5) | 0;
            var t = Math.imul(a ^ (a >>> 15), 1 | a);
            t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
            return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
          };
        }

        /* ---------- comprimir ---------- */
        var LEVELS = {
          leve: { dpi: 200, quality: 0.85, label: "Leve" },
          equilibrado: { dpi: 144, quality: 0.72, label: "Equilibrado" },
          forte: { dpi: 96, quality: 0.55, label: "Forte" }
        };
        $("opt-preserve").addEventListener("change", function () {
          var preserve = $("opt-preserve").checked;
          $("row-gray").classList.toggle("hidden", preserve);
          $("warn-raster").classList.toggle("hidden", preserve);
        });

        $("btn-compress").addEventListener("click", function () {
          if (!state.doc || state.busy || !requireLibs()) return;
          clearError(); hideResult(); setBusy(true);
          var preserve = $("opt-preserve").checked;
          var levelKey = document.querySelector('input[name="level"]:checked').value;
          var level = LEVELS[levelKey];
          var gray = $("opt-gray").checked && !preserve;
          var started = Date.now();

          var job = preserve ? compressPreserve() : compressRaster(level, gray);
          job.then(function (outBytes) {
            /* Nunca entregar um arquivo maior que o original: se o método
               escolhido aumentou o PDF, tenta também recompactar a estrutura
               preservando o texto e fica com o menor resultado. */
            if (preserve || outBytes.length < state.bytes.length) return { bytes: outBytes, method: preserve ? "preserve" : "raster" };
            return compressPreserve().then(function (altBytes) {
              return altBytes.length < outBytes.length
                ? { bytes: altBytes, method: "preserve" }
                : { bytes: outBytes, method: "raster" };
            }).catch(function () { return { bytes: outBytes, method: "raster" }; });
          }).then(function (result) {
            setBusy(false); hideProgress();
            var before = state.bytes.length;
            var keptOriginal = result.bytes.length >= before;
            var outBytes = keptOriginal ? state.bytes : result.bytes;
            var after = outBytes.length;
            var pct = Math.round((1 - after / before) * 100);
            var name = baseName(state.fileName) + (keptOriginal ? "-original.pdf" : "-comprimido.pdf");
            showResult({
              title: keptOriginal ? "Já estava otimizado" : "Apertado!",
              downloadName: name,
              blob: new Blob([outBytes], { type: "application/pdf" }),
              stats: [
                { num: fmtBytes(before), lab: "antes" },
                { num: fmtBytes(after), lab: "depois", good: pct > 0 },
                { num: (pct > 0 ? "−" + pct + "%" : "0%"), lab: pct > 0 ? "de redução" : "sem aumento", good: true }
              ],
              bars: { before: before, after: after },
              note: keptOriginal
                ? "Este PDF já estava leve: comprimir de novo só aumentaria o arquivo, então mantive o original, sem aumento nenhum."
                : "Compressão " + (result.method === "preserve" ? "com texto preservado" : level.label.toLowerCase() + (gray ? ", em tons de cinza" : "")) +
                  " concluída em " + Math.max(1, Math.round((Date.now() - started) / 1000)) + "s, sem sair do seu navegador." +
                  (result.method === "preserve" && !preserve ? " O modo escolhido aumentaria o arquivo, então usei o que preserva o texto." : "")
            });
          }).catch(function (err) {
            setBusy(false); hideProgress();
            showError("Algo deu errado durante a compressão. " + friendlyErr(err));
          });
        });

        function friendlyErr(err) {
          if (err && /password|encrypt/i.test(err.message || "")) return "O PDF parece estar protegido por senha.";
          if (err && /memory|allocation/i.test(err.message || "")) return "O arquivo é grande demais para a memória deste aparelho, separe em partes e tente de novo.";
          return "Tente um nível mais leve ou um arquivo menor.";
        }

        function compressPreserve() {
          setProgress(30, "Recompactando a estrutura do PDF…");
          return PDFLib.PDFDocument.load(state.bytes.slice(), { updateMetadata: false }).then(function (pdf) {
            setProgress(75, "Gravando o novo arquivo…");
            return pdf.save({ useObjectStreams: true, addDefaultPage: false });
          });
        }

        function compressRaster(level, gray) {
          var total = state.pageCount;
          return PDFLib.PDFDocument.create().then(function (out) {
            var chain = Promise.resolve();
            var pageNums = [];
            for (var i = 1; i <= total; i++) pageNums.push(i);
            pageNums.forEach(function (num) {
              chain = chain.then(function () {
                setProgress(((num - 1) / total) * 100, "Comprimindo página " + num + " de " + total + "…");
                return state.doc.getPage(num).then(function (page) {
                  var base = page.getViewport({ scale: 1 });
                  var scale = level.dpi / 72;
                  var viewport = page.getViewport({ scale: scale });
                  var canvas = document.createElement("canvas");
                  canvas.width = Math.round(viewport.width);
                  canvas.height = Math.round(viewport.height);
                  var ctx = canvas.getContext("2d");
                  ctx.fillStyle = "#ffffff";
                  ctx.fillRect(0, 0, canvas.width, canvas.height);
                  return page.render({ canvasContext: ctx, viewport: viewport }).promise.then(function () {
                    var work = canvas;
                    if (gray) {
                      var g = document.createElement("canvas");
                      g.width = canvas.width; g.height = canvas.height;
                      var gctx = g.getContext("2d");
                      gctx.filter = "grayscale(1)";
                      gctx.drawImage(canvas, 0, 0);
                      work = g;
                    }
                    return canvasToJpeg(work, level.quality).then(function (jpg) {
                      canvas.width = canvas.height = 0;
                      if (work !== canvas) work.width = work.height = 0;
                      return out.embedJpg(jpg).then(function (img) {
                        var p = out.addPage([base.width, base.height]);
                        p.drawImage(img, { x: 0, y: 0, width: base.width, height: base.height });
                      });
                    });
                  });
                });
              });
            });
            return chain.then(function () {
              setProgress(97, "Gravando o novo arquivo…");
              return out.save({ useObjectStreams: true });
            });
          });
        }

        function canvasToJpeg(canvas, quality) {
          return new Promise(function (resolve, reject) {
            canvas.toBlob(function (blob) {
              if (!blob) return reject(new Error("Não foi possível gerar a imagem da página."));
              blob.arrayBuffer().then(function (b) { resolve(new Uint8Array(b)); }, reject);
            }, "image/jpeg", quality);
          });
        }

        /* ---------- separar: miniaturas ---------- */
        var thumbsToken = 0;
        function renderThumbs() {
          if (!state.doc) return;
          var token = ++thumbsToken;
          var box = $("thumbs");
          box.innerHTML = "";
          var total = Math.min(state.pageCount, 200);
          var els = [];
          for (var i = 1; i <= total; i++) {
            (function (num) {
              var btn = document.createElement("button");
              btn.type = "button";
              btn.className = "thumb" + (state.selected[num] ? " selected" : "");
              btn.setAttribute("aria-pressed", state.selected[num] ? "true" : "false");
              btn.setAttribute("aria-label", "Página " + num);
              btn.innerHTML = '<span class="tick"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg></span>' +
                '<span class="ph">pág. ' + num + '</span><span class="pg">Página ' + num + '</span>';
              btn.addEventListener("click", function () {
                if (state.selected[num]) delete state.selected[num];
                else state.selected[num] = true;
                btn.classList.toggle("selected", !!state.selected[num]);
                btn.setAttribute("aria-pressed", state.selected[num] ? "true" : "false");
                updateSelCount();
              });
              box.appendChild(btn);
              els.push({ num: num, btn: btn });
            })(i);
          }
          if (state.pageCount > total) {
            var note = document.createElement("p");
            note.className = "count";
            note.textContent = "Mostrando as primeiras " + total + " de " + state.pageCount + " páginas. Os modos por intervalos e a cada N páginas valem para o documento inteiro.";
            box.appendChild(note);
          }
          // renderiza em sequência para não travar o aparelho
          var chain = Promise.resolve();
          els.forEach(function (item) {
            chain = chain.then(function () {
              if (token !== thumbsToken || !state.doc) return;
              return state.doc.getPage(item.num).then(function (page) {
                if (token !== thumbsToken) return;
                var base = page.getViewport({ scale: 1 });
                var viewport = page.getViewport({ scale: 200 / base.width });
                var canvas = document.createElement("canvas");
                canvas.width = Math.round(viewport.width);
                canvas.height = Math.round(viewport.height);
                var ctx = canvas.getContext("2d");
                ctx.fillStyle = "#ffffff";
                ctx.fillRect(0, 0, canvas.width, canvas.height);
                return page.render({ canvasContext: ctx, viewport: viewport }).promise.then(function () {
                  if (token !== thumbsToken) return;
                  var ph = item.btn.querySelector(".ph");
                  if (ph) item.btn.replaceChild(canvas, ph);
                });
              }).catch(function () { /* mantém o placeholder */ });
            });
          });
        }

        function selectedList() {
          return Object.keys(state.selected).map(Number).sort(function (a, b) { return a - b; });
        }
        function updateSelCount() {
          var n = selectedList().length;
          $("sel-count").textContent = state.pageCount
            ? n + " de " + state.pageCount + (state.pageCount === 1 ? " página selecionada" : " páginas selecionadas")
            : "";
        }
        $("btn-sel-all").addEventListener("click", function () {
          for (var i = 1; i <= Math.min(state.pageCount, 200); i++) state.selected[i] = true;
          syncThumbSelection(); updateSelCount();
        });
        $("btn-sel-none").addEventListener("click", function () {
          state.selected = {};
          syncThumbSelection(); updateSelCount();
        });
        function syncThumbSelection() {
          var btns = $("thumbs").querySelectorAll(".thumb");
          btns.forEach(function (btn, idx) {
            var on = !!state.selected[idx + 1];
            btn.classList.toggle("selected", on);
            btn.setAttribute("aria-pressed", on ? "true" : "false");
          });
        }

        /* ---------- separar: modos ---------- */
        function splitMode() {
          return document.querySelector('input[name="split-mode"]:checked').value;
        }
        function updateSplitHints() {
          var mode = splitMode();
          $("field-intervalos").classList.toggle("hidden", mode !== "intervalos");
          $("field-cada-n").classList.toggle("hidden", mode !== "cada-n");
          var labels = {
            "extrair": "Extrair páginas selecionadas",
            "cada": "Separar em um PDF por página (ZIP)",
            "intervalos": "Separar por intervalos",
            "cada-n": "Dividir em blocos (ZIP)"
          };
          $("btn-split-label").textContent = labels[mode];
          if (state.pageCount) {
            var n = Math.max(1, parseInt($("input-cada-n").value, 10) || 1);
            $("hint-cada-n").textContent = "Com " + state.pageCount + " páginas, serão " +
              Math.ceil(state.pageCount / n) + " arquivos.";
          }
        }
        document.querySelectorAll('input[name="split-mode"]').forEach(function (r) {
          r.addEventListener("change", updateSplitHints);
        });
        $("input-cada-n").addEventListener("input", updateSplitHints);

        function parseIntervals(text, total) {
          var parts = text.split(",").map(function (s) { return s.trim(); }).filter(Boolean);
          if (!parts.length) throw new Error("Digite ao menos um intervalo, como 1-3 ou 5.");
          return parts.map(function (part) {
            var m = part.match(/^(\d+)\s*[-–, ]\s*(\d+)$/) || part.match(/^(\d+)$/);
            if (!m) throw new Error("Não entendi o trecho “" + part + "”. Use o formato 1-3, 5, 8-10.");
            var a = parseInt(m[1], 10);
            var b = m[2] ? parseInt(m[2], 10) : a;
            if (a < 1 || b > total || a > b) {
              throw new Error("O trecho “" + part + "” está fora do documento, que tem " + total + " páginas.");
            }
            var pages = [];
            for (var i = a; i <= b; i++) pages.push(i - 1);
            return { pages: pages, label: a === b ? "pagina-" + a : "paginas-" + a + "-" + b };
          });
        }

        $("btn-split").addEventListener("click", function () {
          if (!state.doc || state.busy || !requireLibs()) return;
          clearError(); hideResult();
          var mode = splitMode();
          var groups;
          try {
            if (mode === "extrair") {
              var sel = selectedList();
              if (!sel.length) throw new Error("Selecione ao menos uma página nas miniaturas para extrair.");
              groups = [{ pages: sel.map(function (p) { return p - 1; }), label: "paginas-" + sel.join("-") }];
            } else if (mode === "cada") {
              groups = [];
              for (var i = 0; i < state.pageCount; i++) groups.push({ pages: [i], label: "pagina-" + (i + 1) });
            } else if (mode === "intervalos") {
              groups = parseIntervals($("input-intervalos").value, state.pageCount);
            } else {
              var n = parseInt($("input-cada-n").value, 10);
              if (!n || n < 1) throw new Error("Informe quantas páginas cada arquivo deve ter (mínimo 1).");
              groups = [];
              for (var s = 0; s < state.pageCount; s += n) {
                var pages = [];
                for (var k = s; k < Math.min(s + n, state.pageCount); k++) pages.push(k);
                groups.push({ pages: pages, label: "paginas-" + (s + 1) + "-" + (s + pages.length) });
              }
            }
          } catch (err) {
            showError(err.message);
            return;
          }

          setBusy(true);
          setProgress(5, "Preparando o corte…");
          var base = baseName(state.fileName);
          PDFLib.PDFDocument.load(state.bytes.slice(), { updateMetadata: false }).then(function (src) {
            var outputs = [];
            var chain = Promise.resolve();
            groups.forEach(function (group, gi) {
              chain = chain.then(function () {
                setProgress(5 + (gi / groups.length) * 80,
                  "Gerando arquivo " + (gi + 1) + " de " + groups.length + "…");
                return PDFLib.PDFDocument.create().then(function (out) {
                  return out.copyPages(src, group.pages).then(function (copied) {
                    copied.forEach(function (p) { out.addPage(p); });
                    return out.save({ useObjectStreams: true }).then(function (bytes) {
                      outputs.push({ name: base + "-" + group.label + ".pdf", bytes: bytes });
                    });
                  });
                });
              });
            });
            return chain.then(function () { return outputs; });
          }).then(function (outputs) {
            var totalBytes = outputs.reduce(function (acc, o) { return acc + o.bytes.length; }, 0);
            if (outputs.length === 1) {
              setBusy(false); hideProgress();
              showResult({
                title: "Corte feito!",
                downloadName: outputs[0].name,
                blob: new Blob([outputs[0].bytes], { type: "application/pdf" }),
                stats: [
                  { num: String(groups[0].pages.length), lab: groups[0].pages.length === 1 ? "página no novo PDF" : "páginas no novo PDF" },
                  { num: fmtBytes(outputs[0].bytes.length), lab: "tamanho do arquivo" }
                ],
                note: "O documento original continua intacto, este é um arquivo novo, gerado no seu navegador."
              });
              return;
            }
            setProgress(90, "Empacotando " + outputs.length + " arquivos no ZIP…");
            var zip = new JSZip();
            outputs.forEach(function (o) { zip.file(o.name, o.bytes); });
            return zip.generateAsync({ type: "blob", compression: "STORE" }).then(function (blob) {
              setBusy(false); hideProgress();
              showResult({
                title: "Corte feito!",
                downloadName: base + "-separado.zip",
                blob: blob,
                stats: [
                  { num: String(outputs.length), lab: "arquivos no ZIP" },
                  { num: fmtBytes(totalBytes), lab: "soma dos PDFs" },
                  { num: fmtBytes(blob.size), lab: "tamanho do ZIP" }
                ],
                note: "Baixe o ZIP e descompacte para acessar cada parte. O documento original continua intacto."
              });
            });
          }).catch(function (err) {
            setBusy(false); hideProgress();
            showError("Algo deu errado durante a separação. " + friendlyErr(err));
          });
        });

        /* ---------- juntar ---------- */
        function addMergeFiles(files) {
          var pdfs = files.filter(function (f) { return /\.pdf$/i.test(f.name) || f.type === "application/pdf"; });
          if (!pdfs.length) {
            showError("Nenhum PDF na seleção. Para juntar, escolha arquivos com extensão .pdf.");
            return;
          }
          var tooBig = pdfs.filter(function (f) { return f.size > MAX_BYTES; });
          pdfs = pdfs.filter(function (f) { return f.size <= MAX_BYTES; });
          var mergeTotal = state.mergeFiles.reduce(function (s, f) { return s + f.bytes.length; }, 0) +
            pdfs.reduce(function (s, f) { return s + f.size; }, 0);
          if (mergeTotal > MAX_BYTES) {
            showError("A soma dos arquivos passa do limite de 200 MB do Grampo. Junte em lotes menores.");
            return;
          }
          if (!pdfs.length) {
            showError("Arquivo acima do limite de 200 MB do Grampo: " + tooBig.map(function (f) { return f.name; }).join(", ") + ".");
            return;
          }
          setBusy(true);
          var entries = [];
          var chain = Promise.resolve();
          pdfs.forEach(function (f) {
            chain = chain.then(function () {
              return f.arrayBuffer().then(function (buf) {
                entries.push({ name: f.name, bytes: new Uint8Array(buf) });
              });
            });
          });
          chain.then(function () { return addMergeEntries(entries); })
            .then(function () {
              setBusy(false);
              if (tooBig.length) showError("Ficou de fora por passar do limite de 200 MB: " + tooBig.map(function (f) { return f.name; }).join(", ") + ".");
            })
            .catch(function () { setBusy(false); showError("Não consegui ler um dos arquivos. Tente novamente."); });
        }

        function addMergeEntries(entries) {
          if (!libsReady()) {
            setProgress(8, "Preparando a ferramenta…");
            return waitForLibs().then(function (ok) {
              hideProgress();
              if (!ok) { requireLibs(); return; }
              return addMergeEntries(entries);
            });
          }
          clearError(); hideResult();
          var rejected = [];
          var chain = Promise.resolve();
          entries.forEach(function (entry) {
            chain = chain.then(function () {
              return PDFLib.PDFDocument.load(entry.bytes.slice(), { updateMetadata: false })
                .then(function (pdf) {
                  state.mergeFiles.push({ name: entry.name, bytes: entry.bytes, pageCount: pdf.getPageCount() });
                })
                .catch(function () { rejected.push(entry.name); });
            });
          });
          return chain.then(function () {
            renderMergeList();
            refreshWorkspace();
            if (rejected.length) {
              showError("Não consegui abrir: " + rejected.join(", ") + ". Arquivos com senha ou corrompidos ficam de fora.");
            }
          });
        }

        function renderMergeList() {
          var box = $("merge-list");
          box.innerHTML = "";
          state.mergeFiles.forEach(function (f, i) {
            var row = document.createElement("div");
            row.className = "file-row";
            row.innerHTML =
              '<span class="ord">' + (i + 1) + "</span>" +
              '<span class="file-badge">PDF</span>' +
              '<span class="fr-main"><span class="fr-name"></span><br /><span class="fr-meta">' +
              f.pageCount + (f.pageCount === 1 ? " página" : " páginas") + " · " + fmtBytes(f.bytes.length) + "</span></span>" +
              '<span class="row-btns">' +
              '<button type="button" class="icon-btn" data-act="up" data-i="' + i + '" aria-label="Mover para cima"' + (i === 0 ? " disabled" : "") + ">" + icon('<path d="M12 19V5M5 12l7-7 7 7"/>', 18) + "</button>" +
              '<button type="button" class="icon-btn" data-act="down" data-i="' + i + '" aria-label="Mover para baixo"' + (i === state.mergeFiles.length - 1 ? " disabled" : "") + ">" + icon('<path d="M12 5v14M19 12l-7 7-7-7"/>', 18) + "</button>" +
              '<button type="button" class="icon-btn danger" data-act="remove" data-i="' + i + '" aria-label="Remover da lista">' + icon('<path d="M18 6 6 18M6 6l12 12"/>', 18) + "</button>" +
              "</span>";
            row.querySelector(".fr-name").textContent = f.name;
            box.appendChild(row);
          });
          var pages = state.mergeFiles.reduce(function (a, f) { return a + f.pageCount; }, 0);
          var size = state.mergeFiles.reduce(function (a, f) { return a + f.bytes.length; }, 0);
          $("merge-summary").textContent = state.mergeFiles.length
            ? state.mergeFiles.length + (state.mergeFiles.length === 1 ? " arquivo" : " arquivos") +
              " · " + pages + (pages === 1 ? " página" : " páginas") + " · " + fmtBytes(size) +
              (state.mergeFiles.length < 2 ? " · adicione mais um para juntar" : "")
            : "";
          syncActionStates();
        }

        $("merge-list").addEventListener("click", function (e) {
          var btn = e.target.closest("button[data-act]");
          if (!btn || state.busy) return;
          var i = parseInt(btn.dataset.i, 10);
          if (btn.dataset.act === "remove") state.mergeFiles.splice(i, 1);
          else if (btn.dataset.act === "up" && i > 0) {
            var a = state.mergeFiles[i - 1]; state.mergeFiles[i - 1] = state.mergeFiles[i]; state.mergeFiles[i] = a;
          } else if (btn.dataset.act === "down" && i < state.mergeFiles.length - 1) {
            var b = state.mergeFiles[i + 1]; state.mergeFiles[i + 1] = state.mergeFiles[i]; state.mergeFiles[i] = b;
          }
          renderMergeList();
          refreshWorkspace();
          hideResult();
        });

        $("btn-merge").addEventListener("click", function () {
          if (state.busy || !requireLibs()) return;
          if (state.mergeFiles.length < 2) {
            showError("Adicione pelo menos dois PDFs para juntar.");
            return;
          }
          clearError(); hideResult(); setBusy(true);
          var files = state.mergeFiles.slice();
          var totalPages = files.reduce(function (a, f) { return a + f.pageCount; }, 0);
          PDFLib.PDFDocument.create().then(function (out) {
            var chain = Promise.resolve();
            files.forEach(function (f, i) {
              chain = chain.then(function () {
                setProgress((i / files.length) * 90, "Juntando " + f.name + "…");
                return PDFLib.PDFDocument.load(f.bytes.slice(), { updateMetadata: false }).then(function (src) {
                  return out.copyPages(src, src.getPageIndices()).then(function (copied) {
                    copied.forEach(function (p) { out.addPage(p); });
                  });
                });
              });
            });
            return chain.then(function () {
              setProgress(96, "Gravando o PDF único…");
              return out.save({ useObjectStreams: true });
            });
          }).then(function (outBytes) {
            setBusy(false); hideProgress();
            showResult({
              title: "Juntado!",
              downloadName: "documentos-juntados.pdf",
              blob: new Blob([outBytes], { type: "application/pdf" }),
              stats: [
                { num: String(files.length), lab: "arquivos unidos" },
                { num: String(totalPages), lab: "páginas no total" },
                { num: fmtBytes(outBytes.length), lab: "tamanho final" }
              ],
              note: "As páginas foram copiadas sem perda de qualidade, na ordem da lista. Os arquivos originais continuam intactos."
            });
          }).catch(function (err) {
            setBusy(false); hideProgress();
            showError("Algo deu errado ao juntar. " + friendlyErr(err));
          });
        });

        /* ---------- imagens para PDF ---------- */
        function addImageFiles(files) {
          var imgs = files.filter(function (f) {
            return /^image\//.test(f.type) || /\.(jpe?g|png|webp|gif)$/i.test(f.name);
          });
          if (!imgs.length) {
            showError("Nenhuma imagem na seleção. Escolha arquivos JPG, PNG, WebP ou GIF.");
            return;
          }
          var tooBigImg = imgs.filter(function (f) { return f.size > MAX_BYTES; });
          imgs = imgs.filter(function (f) { return f.size <= MAX_BYTES; });
          var imgTotal = state.images.reduce(function (s, f) { return s + f.bytes.length; }, 0) +
            imgs.reduce(function (s, f) { return s + f.size; }, 0);
          if (imgTotal > MAX_BYTES) {
            showError("A soma das imagens passa do limite de 200 MB do Grampo. Adicione em lotes menores.");
            return;
          }
          if (!imgs.length) {
            showError("Arquivo acima do limite de 200 MB do Grampo: " + tooBigImg.map(function (f) { return f.name; }).join(", ") + ".");
            return;
          }
          setBusy(true);
          var entries = [];
          var chain = Promise.resolve();
          imgs.forEach(function (f) {
            chain = chain.then(function () {
              return f.arrayBuffer().then(function (buf) {
                entries.push({ name: f.name, bytes: new Uint8Array(buf), type: f.type });
              });
            });
          });
          chain.then(function () { return addImageEntries(entries); })
            .then(function () {
              setBusy(false);
              if (tooBigImg.length) showError("Ficou de fora por passar do limite de 200 MB: " + tooBigImg.map(function (f) { return f.name; }).join(", ") + ".");
            })
            .catch(function () { setBusy(false); showError("Não consegui ler uma das imagens. Tente novamente."); });
        }

        function addImageEntries(entries) {
          clearError(); hideResult();
          var rejected = [];
          var chain = Promise.resolve();
          entries.forEach(function (entry) {
            chain = chain.then(function () {
              var url = URL.createObjectURL(new Blob([entry.bytes], { type: entry.type || "image/jpeg" }));
              return loadImageDims(url).then(function (dims) {
                state.images.push({
                  name: entry.name, bytes: entry.bytes, type: entry.type,
                  url: url, w: dims.w, h: dims.h
                });
              }).catch(function () {
                URL.revokeObjectURL(url);
                rejected.push(entry.name);
              });
            });
          });
          return chain.then(function () {
            renderImgList();
            refreshWorkspace();
            if (rejected.length) showError("Não consegui abrir: " + rejected.join(", ") + ".");
          });
        }

        function loadImageDims(url) {
          return new Promise(function (resolve, reject) {
            var img = new Image();
            img.onload = function () { resolve({ w: img.naturalWidth, h: img.naturalHeight }); };
            img.onerror = reject;
            img.src = url;
          });
        }

        function renderImgList() {
          var box = $("img-list");
          box.innerHTML = "";
          state.images.forEach(function (img, i) {
            var row = document.createElement("div");
            row.className = "file-row";
            row.innerHTML =
              '<span class="ord">' + (i + 1) + "</span>" +
              '<img class="fr-thumb" alt="" />' +
              '<span class="fr-main"><span class="fr-name"></span><br /><span class="fr-meta">' +
              img.w + " × " + img.h + " px · " + fmtBytes(img.bytes.length) + "</span></span>" +
              '<span class="row-btns">' +
              '<button type="button" class="icon-btn" data-act="up" data-i="' + i + '" aria-label="Mover para cima"' + (i === 0 ? " disabled" : "") + ">" + icon('<path d="M12 19V5M5 12l7-7 7 7"/>', 18) + "</button>" +
              '<button type="button" class="icon-btn" data-act="down" data-i="' + i + '" aria-label="Mover para baixo"' + (i === state.images.length - 1 ? " disabled" : "") + ">" + icon('<path d="M12 5v14M19 12l-7 7-7-7"/>', 18) + "</button>" +
              '<button type="button" class="icon-btn danger" data-act="remove" data-i="' + i + '" aria-label="Remover da lista">' + icon('<path d="M18 6 6 18M6 6l12 12"/>', 18) + "</button>" +
              "</span>";
            row.querySelector(".fr-thumb").src = img.url;
            row.querySelector(".fr-name").textContent = img.name;
            box.appendChild(row);
          });
          var size = state.images.reduce(function (a, img) { return a + img.bytes.length; }, 0);
          $("img-summary").textContent = state.images.length
            ? state.images.length + (state.images.length === 1 ? " imagem · 1 página" : " imagens · " + state.images.length + " páginas") + " · " + fmtBytes(size)
            : "";
        }

        $("img-list").addEventListener("click", function (e) {
          var btn = e.target.closest("button[data-act]");
          if (!btn || state.busy) return;
          var i = parseInt(btn.dataset.i, 10);
          if (btn.dataset.act === "remove") {
            URL.revokeObjectURL(state.images[i].url);
            state.images.splice(i, 1);
          } else if (btn.dataset.act === "up" && i > 0) {
            var a = state.images[i - 1]; state.images[i - 1] = state.images[i]; state.images[i] = a;
          } else if (btn.dataset.act === "down" && i < state.images.length - 1) {
            var b = state.images[i + 1]; state.images[i + 1] = state.images[i]; state.images[i] = b;
          }
          renderImgList();
          refreshWorkspace();
          hideResult();
        });

        function imageToJpegBytes(entry) {
          return new Promise(function (resolve, reject) {
            var img = new Image();
            img.onload = function () {
              var canvas = document.createElement("canvas");
              canvas.width = img.naturalWidth;
              canvas.height = img.naturalHeight;
              var ctx = canvas.getContext("2d");
              ctx.fillStyle = "#ffffff";
              ctx.fillRect(0, 0, canvas.width, canvas.height);
              ctx.drawImage(img, 0, 0);
              canvasToJpeg(canvas, 0.92).then(resolve, reject);
            };
            img.onerror = reject;
            img.src = entry.url;
          });
        }

        $("btn-images").addEventListener("click", function () {
          if (state.busy || !requireLibs() || !state.images.length) return;
          clearError(); hideResult(); setBusy(true);
          var sizeKey = document.querySelector('input[name="img-size"]:checked').value;
          var margin = parseInt(document.querySelector('input[name="img-margin"]:checked').value, 10);
          var images = state.images.slice();
          PDFLib.PDFDocument.create().then(function (out) {
            var chain = Promise.resolve();
            images.forEach(function (entry, i) {
              chain = chain.then(function () {
                setProgress((i / images.length) * 92, "Adicionando " + entry.name + "…");
                var embed;
                if (entry.type === "image/png" || /\.png$/i.test(entry.name)) {
                  embed = out.embedPng(entry.bytes.slice());
                } else if (entry.type === "image/jpeg" || /\.jpe?g$/i.test(entry.name)) {
                  embed = out.embedJpg(entry.bytes.slice());
                } else {
                  embed = imageToJpegBytes(entry).then(function (jpg) { return out.embedJpg(jpg); });
                }
                return embed.then(function (img) {
                  var pw, ph;
                  if (sizeKey === "imagem") {
                    var scale = 842 / Math.max(entry.w, entry.h);
                    pw = Math.round(entry.w * scale);
                    ph = Math.round(entry.h * scale);
                  } else {
                    var base = sizeKey === "carta" ? [612, 792] : [595, 842];
                    var landscape = entry.w > entry.h;
                    pw = landscape ? base[1] : base[0];
                    ph = landscape ? base[0] : base[1];
                  }
                  var m = sizeKey === "imagem" ? 0 : margin;
                  var availW = pw - m * 2, availH = ph - m * 2;
                  var fit = Math.min(availW / entry.w, availH / entry.h);
                  var dw = entry.w * fit, dh = entry.h * fit;
                  var page = out.addPage([pw, ph]);
                  page.drawImage(img, { x: (pw - dw) / 2, y: (ph - dh) / 2, width: dw, height: dh });
                });
              });
            });
            return chain.then(function () {
              setProgress(97, "Gravando o PDF…");
              return out.save({ useObjectStreams: true });
            });
          }).then(function (outBytes) {
            setBusy(false); hideProgress();
            showResult({
              title: "PDF criado!",
              downloadName: baseName(images[0].name.replace(/\.[^.]+$/, "")) + "-imagens.pdf",
              blob: new Blob([outBytes], { type: "application/pdf" }),
              stats: [
                { num: String(images.length), lab: images.length === 1 ? "página" : "páginas" },
                { num: fmtBytes(outBytes.length), lab: "tamanho do PDF" }
              ],
              note: "Cada imagem virou uma página, na ordem da lista. Para deixar o arquivo menor, passe o resultado pela ferramenta Comprimir."
            });
          }).catch(function (err) {
            setBusy(false); hideProgress();
            showError("Algo deu errado ao criar o PDF. " + friendlyErr(err));
          });
        });

        /* ---------- miniatura de página (organizar / girar) ---------- */
        function renderPageCanvas(pageNum, width) {
          return state.doc.getPage(pageNum).then(function (page) {
            var base = page.getViewport({ scale: 1 });
            var viewport = page.getViewport({ scale: width / base.width });
            var canvas = document.createElement("canvas");
            canvas.width = Math.round(viewport.width);
            canvas.height = Math.round(viewport.height);
            var ctx = canvas.getContext("2d");
            ctx.fillStyle = "#ffffff";
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            return page.render({ canvasContext: ctx, viewport: viewport }).promise.then(function () {
              return canvas;
            });
          });
        }

        /* ---------- organizar ---------- */
        function renderOrganize() {
          if (!state.doc) return;
          if (!state.order.length) {
            for (var i = 1; i <= state.pageCount; i++) state.order.push(i);
          }
          var box = $("org-thumbs");
          var token = state.loadToken;
          state.order.forEach(function (pageNum, idx) {
            var el = state.orgEls[pageNum];
            if (!el) {
              el = document.createElement("div");
              el.className = "thumb";
              el.draggable = true;
              el.dataset.page = pageNum;
              el.innerHTML =
                '<div class="thumb-view"><span class="ph">pág. ' + pageNum + "</span></div>" +
                '<span class="pg">Página ' + pageNum + "</span>" +
                '<div class="thumb-controls">' +
                '<button type="button" data-act="left" aria-label="Mover página ' + pageNum + ' para a esquerda">' + icon('<path d="M19 12H5M12 19l-7-7 7-7"/>', 16) + "</button>" +
                '<button type="button" data-act="right" aria-label="Mover página ' + pageNum + ' para a direita">' + icon('<path d="M5 12h14M12 5l7 7-7 7"/>', 16) + "</button>" +
                '<button type="button" class="danger" data-act="remove" aria-label="Remover página ' + pageNum + ' do resultado">' + icon('<path d="M18 6 6 18M6 6l12 12"/>', 16) + "</button>" +
                "</div>";
              state.orgEls[pageNum] = el;
              renderPageCanvas(pageNum, 200).then(function (canvas) {
                if (token !== state.loadToken) return;
                var view = el.querySelector(".thumb-view");
                view.innerHTML = "";
                view.appendChild(canvas);
              }).catch(function () { /* mantém o placeholder */ });
              el.addEventListener("dragstart", function () {
                state.dragPage = pageNum;
                el.classList.add("dragging");
              });
              el.addEventListener("dragend", function () {
                state.dragPage = null;
                el.classList.remove("dragging");
                box.querySelectorAll(".drop-target").forEach(function (t) { t.classList.remove("drop-target"); });
              });
              el.addEventListener("dragover", function (e) {
                e.preventDefault();
                if (state.dragPage && state.dragPage !== pageNum) el.classList.add("drop-target");
              });
              el.addEventListener("dragleave", function () { el.classList.remove("drop-target"); });
              el.addEventListener("drop", function (e) {
                e.preventDefault();
                el.classList.remove("drop-target");
                if (!state.dragPage || state.dragPage === pageNum) return;
                var from = state.order.indexOf(state.dragPage);
                var to = state.order.indexOf(pageNum);
                state.order.splice(from, 1);
                state.order.splice(to, 0, state.dragPage);
                state.dragPage = null;
                renderOrganize();
                hideResult();
              });
            }
            box.appendChild(el);
            el.querySelector('[data-act="left"]').disabled = idx === 0;
            el.querySelector('[data-act="right"]').disabled = idx === state.order.length - 1;
          });
          // tira do DOM quem foi removido
          Object.keys(state.orgEls).forEach(function (p) {
            if (state.order.indexOf(Number(p)) === -1 && state.orgEls[p].parentNode === box) {
              box.removeChild(state.orgEls[p]);
            }
          });
          var removed = state.pageCount - state.order.length;
          $("org-count").textContent = state.order.length + " de " + state.pageCount +
            (state.pageCount === 1 ? " página" : " páginas") + " no resultado" +
            (removed > 0 ? " · " + removed + (removed === 1 ? " removida" : " removidas") : "");
        }

        $("org-thumbs").addEventListener("click", function (e) {
          var btn = e.target.closest("button[data-act]");
          if (!btn || state.busy) return;
          var pageNum = Number(btn.closest(".thumb").dataset.page);
          var idx = state.order.indexOf(pageNum);
          if (btn.dataset.act === "remove") state.order.splice(idx, 1);
          else if (btn.dataset.act === "left" && idx > 0) {
            state.order[idx] = state.order[idx - 1]; state.order[idx - 1] = pageNum;
          } else if (btn.dataset.act === "right" && idx < state.order.length - 1) {
            state.order[idx] = state.order[idx + 1]; state.order[idx + 1] = pageNum;
          }
          renderOrganize();
          hideResult();
        });
        $("btn-org-reset").addEventListener("click", function () {
          state.order = [];
          for (var i = 1; i <= state.pageCount; i++) state.order.push(i);
          renderOrganize();
          hideResult();
        });

        $("btn-organize").addEventListener("click", function () {
          if (!state.doc || state.busy || !requireLibs()) return;
          if (!state.order.length) {
            showError("Todas as páginas foram removidas. Restaure o original ou mantenha pelo menos uma página.");
            return;
          }
          clearError(); hideResult(); setBusy(true);
          setProgress(20, "Montando o PDF na nova ordem…");
          var order = state.order.slice();
          PDFLib.PDFDocument.load(state.bytes.slice(), { updateMetadata: false }).then(function (src) {
            return PDFLib.PDFDocument.create().then(function (out) {
              return out.copyPages(src, order.map(function (p) { return p - 1; })).then(function (copied) {
                copied.forEach(function (p) { out.addPage(p); });
                setProgress(85, "Gravando o novo arquivo…");
                return out.save({ useObjectStreams: true });
              });
            });
          }).then(function (outBytes) {
            setBusy(false); hideProgress();
            showResult({
              title: "Organizado!",
              downloadName: baseName(state.fileName) + "-organizado.pdf",
              blob: new Blob([outBytes], { type: "application/pdf" }),
              stats: [
                { num: String(state.pageCount), lab: "páginas antes" },
                { num: String(order.length), lab: "páginas depois" },
                { num: fmtBytes(outBytes.length), lab: "tamanho do arquivo" }
              ],
              note: "Novo PDF gerado na ordem das miniaturas. O documento original continua intacto."
            });
          }).catch(function (err) {
            setBusy(false); hideProgress();
            showError("Algo deu errado ao organizar. " + friendlyErr(err));
          });
        });

        /* ---------- girar ---------- */
        function updateRotThumb(pageNum) {
          var el = state.rotEls[pageNum];
          if (!el) return;
          var deg = state.rot[pageNum] || 0;
          el.classList.toggle("turned", deg !== 0);
          el.querySelector(".rot-badge").textContent = "+" + deg + "°";
          var canvas = el.querySelector("canvas");
          if (canvas) {
            canvas.style.transform = "rotate(" + deg + "deg)" + (deg % 180 !== 0 ? " scale(0.74)" : "");
          }
          el.setAttribute("aria-label", "Página " + pageNum + (deg ? ", girada " + deg + " graus" : "") + ". Toque para girar mais 90 graus.");
        }
        function updateRotCount() {
          var n = Object.keys(state.rot).filter(function (p) { return state.rot[p] % 360 !== 0; }).length;
          $("rot-count").textContent = n === 0
            ? "nenhuma página girada ainda"
            : n + (n === 1 ? " página será girada" : " páginas serão giradas");
        }
        function renderRotate() {
          if (!state.doc) return;
          var box = $("rot-thumbs");
          var token = state.loadToken;
          var total = Math.min(state.pageCount, 200);
          for (var i = 1; i <= total; i++) {
            (function (pageNum) {
              var el = state.rotEls[pageNum];
              if (!el) {
                el = document.createElement("button");
                el.type = "button";
                el.className = "thumb";
                el.dataset.page = pageNum;
                el.innerHTML =
                  '<div class="thumb-view"><span class="rot-badge"></span><span class="ph">pág. ' + pageNum + "</span></div>" +
                  '<span class="pg">Página ' + pageNum + "</span>";
                state.rotEls[pageNum] = el;
                el.addEventListener("click", function () {
                  if (state.busy) return;
                  state.rot[pageNum] = ((state.rot[pageNum] || 0) + 90) % 360;
                  updateRotThumb(pageNum);
                  updateRotCount();
                  hideResult();
                });
                renderPageCanvas(pageNum, 200).then(function (canvas) {
                  if (token !== state.loadToken) return;
                  var view = el.querySelector(".thumb-view");
                  var ph = view.querySelector(".ph");
                  if (ph) view.replaceChild(canvas, ph);
                  else view.appendChild(canvas);
                  updateRotThumb(pageNum);
                }).catch(function () { /* mantém o placeholder */ });
              }
              box.appendChild(el);
              updateRotThumb(pageNum);
            })(i);
          }
          updateRotCount();
        }
        function rotateAll(delta) {
          if (!state.doc || state.busy) return;
          for (var i = 1; i <= state.pageCount; i++) {
            state.rot[i] = (((state.rot[i] || 0) + delta) % 360 + 360) % 360;
            updateRotThumb(i);
          }
          updateRotCount();
          hideResult();
        }
        $("btn-rot-left").addEventListener("click", function () { rotateAll(-90); });
        $("btn-rot-right").addEventListener("click", function () { rotateAll(90); });
        $("btn-rot-reset").addEventListener("click", function () {
          state.rot = {};
          Object.keys(state.rotEls).forEach(function (p) { updateRotThumb(Number(p)); });
          updateRotCount();
          hideResult();
        });

        $("btn-rotate").addEventListener("click", function () {
          if (!state.doc || state.busy || !requireLibs()) return;
          var turned = Object.keys(state.rot).filter(function (p) { return state.rot[p] % 360 !== 0; });
          if (!turned.length) {
            showError("Gire pelo menos uma página tocando nas miniaturas (ou use “Todas p/ direita”).");
            return;
          }
          clearError(); hideResult(); setBusy(true);
          setProgress(25, "Aplicando a rotação…");
          var rot = {};
          turned.forEach(function (p) { rot[p] = state.rot[p]; });
          PDFLib.PDFDocument.load(state.bytes.slice(), { updateMetadata: false }).then(function (pdf) {
            pdf.getPages().forEach(function (page, idx) {
              var add = rot[idx + 1] || 0;
              if (add) {
                var current = page.getRotation().angle || 0;
                page.setRotation(PDFLib.degrees((current + add) % 360));
              }
            });
            setProgress(85, "Gravando o novo arquivo…");
            return pdf.save({ useObjectStreams: true });
          }).then(function (outBytes) {
            setBusy(false); hideProgress();
            showResult({
              title: "Girado!",
              downloadName: baseName(state.fileName) + "-girado.pdf",
              blob: new Blob([outBytes], { type: "application/pdf" }),
              stats: [
                { num: String(turned.length), lab: turned.length === 1 ? "página girada" : "páginas giradas" },
                { num: fmtBytes(outBytes.length), lab: "tamanho do arquivo" }
              ],
              note: "A rotação foi gravada no documento, sem perda de qualidade. O original continua intacto."
            });
          }).catch(function (err) {
            setBusy(false); hideProgress();
            showError("Algo deu errado ao girar. " + friendlyErr(err));
          });
        });

        /* ---------- PDF para JPG ---------- */
        $("btn-pdf-jpg").addEventListener("click", function () {
          if (!state.doc || state.busy || !requireLibs()) return;
          clearError(); hideResult(); setBusy(true);
          var dpi = parseInt(document.querySelector('input[name="jpg-dpi"]:checked').value, 10);
          var quality = dpi >= 300 ? 0.92 : dpi >= 150 ? 0.88 : 0.8;
          var total = state.pageCount;
          var base = baseName(state.fileName);
          var outputs = [];
          var chain = Promise.resolve();
          for (var n = 1; n <= total; n++) {
            (function (num) {
              chain = chain.then(function () {
                setProgress(((num - 1) / total) * 92, "Convertendo página " + num + " de " + total + "…");
                return state.doc.getPage(num).then(function (page) {
                  var viewport = page.getViewport({ scale: dpi / 72 });
                  var canvas = document.createElement("canvas");
                  canvas.width = Math.round(viewport.width);
                  canvas.height = Math.round(viewport.height);
                  var ctx = canvas.getContext("2d");
                  ctx.fillStyle = "#ffffff";
                  ctx.fillRect(0, 0, canvas.width, canvas.height);
                  return page.render({ canvasContext: ctx, viewport: viewport }).promise.then(function () {
                    return canvasToJpeg(canvas, quality).then(function (jpg) {
                      canvas.width = canvas.height = 0;
                      outputs.push({ name: base + "-pagina-" + num + ".jpg", bytes: jpg });
                    });
                  });
                });
              });
            })(n);
          }
          chain.then(function () {
            var totalBytes = outputs.reduce(function (a, o) { return a + o.bytes.length; }, 0);
            if (outputs.length === 1) {
              setBusy(false); hideProgress();
              showResult({
                title: "Convertido!",
                downloadName: outputs[0].name,
                blob: new Blob([outputs[0].bytes], { type: "image/jpeg" }),
                stats: [
                  { num: "1", lab: "imagem JPG" },
                  { num: dpi + " dpi", lab: "resolução" },
                  { num: fmtBytes(outputs[0].bytes.length), lab: "tamanho" }
                ],
                note: "A página virou uma imagem JPG, pronta para compartilhar onde PDF não entra."
              });
              return;
            }
            setProgress(95, "Empacotando " + outputs.length + " imagens no ZIP…");
            var zip = new JSZip();
            outputs.forEach(function (o) { zip.file(o.name, o.bytes); });
            return zip.generateAsync({ type: "blob", compression: "STORE" }).then(function (blob) {
              setBusy(false); hideProgress();
              showResult({
                title: "Convertido!",
                downloadName: base + "-imagens.zip",
                blob: blob,
                stats: [
                  { num: String(outputs.length), lab: "imagens JPG" },
                  { num: dpi + " dpi", lab: "resolução" },
                  { num: fmtBytes(totalBytes), lab: "soma das imagens" }
                ],
                note: "Baixe o ZIP e descompacte para acessar cada página como imagem."
              });
            });
          }).catch(function (err) {
            setBusy(false); hideProgress();
            showError("Algo deu errado na conversão. " + friendlyErr(err));
          });
        });

        /* ---------- marca d'água ---------- */
        function syncWatermarkLabels() {
          $("wm-size-val").textContent = "· " + $("wm-size").value + " pt";
          $("wm-opacity-val").textContent = "· " + $("wm-opacity").value + "% visível";
        }
        $("wm-size").addEventListener("input", syncWatermarkLabels);
        $("wm-opacity").addEventListener("input", syncWatermarkLabels);

        $("btn-watermark").addEventListener("click", function () {
          if (!state.doc || state.busy || !requireLibs()) return;
          var rawText = $("input-watermark").value.trim();
          if (!rawText) {
            showError("Digite o texto da marca d'água, como CONFIDENCIAL ou RASCUNHO.");
            $("input-watermark").focus();
            return;
          }
          clearError(); hideResult(); setBusy(true);
          setProgress(20, "Aplicando a marca d'água…");
          var size = parseInt($("wm-size").value, 10);
          var opacity = parseInt($("wm-opacity").value, 10) / 100;
          var rotation = parseInt($("wm-rotation").value, 10);
          var layout = document.querySelector('input[name="wm-layout"]:checked').value;
          var colors = {
            cinza: [0.42, 0.42, 0.42], vermelho: [0.85, 0.17, 0.11],
            azul: [0.14, 0.28, 0.84], preto: [0.09, 0.08, 0.06]
          };
          var c = colors[document.querySelector('input[name="wm-color"]:checked').value];
          var text = rawText.replace(/[^\x20-\x7E\xA0-\xFF]/g, "");
          var sanitized = text !== rawText;
          if (!text) {
            setBusy(false); hideProgress();
            showError("Esse texto tem caracteres que a fonte da marca não suporta. Use letras, números e acentos comuns.");
            return;
          }
          PDFLib.PDFDocument.load(state.bytes.slice(), { updateMetadata: false }).then(function (pdf) {
            return pdf.embedFont(PDFLib.StandardFonts.HelveticaBold).then(function (font) {
              var tw = font.widthOfTextAtSize(text, size);
              var rad = rotation * Math.PI / 180;
              var cos = Math.cos(rad), sin = Math.sin(rad);
              pdf.getPages().forEach(function (page) {
                var w = page.getWidth(), h = page.getHeight();
                var centers = [];
                if (layout === "repetido") {
                  for (var cx = 0; cx < 3; cx++) {
                    for (var cy = 0; cy < 4; cy++) {
                      centers.push([w * (0.22 + cx * 0.28), h * (0.14 + cy * 0.24)]);
                    }
                  }
                } else {
                  centers.push([w / 2, h / 2]);
                }
                centers.forEach(function (center) {
                  page.drawText(text, {
                    x: center[0] - (tw / 2) * cos + size * 0.35 * sin,
                    y: center[1] - (tw / 2) * sin - size * 0.35 * cos,
                    size: size,
                    font: font,
                    color: PDFLib.rgb(c[0], c[1], c[2]),
                    opacity: opacity,
                    rotate: PDFLib.degrees(rotation)
                  });
                });
              });
              setProgress(85, "Gravando o novo arquivo…");
              return pdf.save({ useObjectStreams: true });
            });
          }).then(function (outBytes) {
            setBusy(false); hideProgress();
            showResult({
              title: "Marcado!",
              downloadName: baseName(state.fileName) + "-marca-dagua.pdf",
              blob: new Blob([outBytes], { type: "application/pdf" }),
              stats: [
                { num: String(state.pageCount), lab: state.pageCount === 1 ? "página marcada" : "páginas marcadas" },
                { num: fmtBytes(outBytes.length), lab: "tamanho do arquivo" }
              ],
              note: "Marca “" + text + "” aplicada em todas as páginas." +
                (sanitized ? " Alguns caracteres especiais foram removidos por limitação da fonte." : "") +
                " O original continua intacto."
            });
          }).catch(function (err) {
            setBusy(false); hideProgress();
            showError("Algo deu errado ao aplicar a marca. " + friendlyErr(err));
          });
        });

        /* ---------- numerar páginas ---------- */
        var numCustom = { x: 0.5, y: 0.94 }; /* frações da página, y a partir do topo */
        function numPreviewSync() {
          var livre = $("num-position").value === "livre";
          $("num-preview-wrap").classList.toggle("hidden", !livre);
          var label = $("num-preview-label");
          label.style.left = (numCustom.x * 100) + "%";
          label.style.top = (numCustom.y * 100) + "%";
          label.style.fontSize = Math.max(10, parseInt($("num-size").value, 10) * 1.4) + "px";
          label.style.fontFamily = $("num-font").value.indexOf("Times") === 0 ? "Georgia, serif"
            : $("num-font").value.indexOf("Courier") === 0 ? "'Courier New', monospace" : "Helvetica, Arial, sans-serif";
          label.style.fontWeight = $("num-font").value.indexOf("Bold") !== -1 ? "700" : "400";
          $("num-size-val").textContent = $("num-size").value + " pt";
          syncSliderAria($("num-preview"), numCustom.x, numCustom.y);
        }
        function syncSliderAria(box, x, y) {
          if (!box) return;
          box.setAttribute("aria-valuenow", String(Math.round(x * 100)));
          box.setAttribute("aria-valuetext",
            "horizontal " + Math.round(x * 100) + "%, vertical " + Math.round(y * 100) + "%");
        }
        ["num-position", "num-font", "num-size"].forEach(function (id) {
          $(id).addEventListener("input", numPreviewSync);
          $(id).addEventListener("change", numPreviewSync);
        });
        (function () {
          var box = $("num-preview"), dragging = false;
          function place(ev) {
            var r = box.getBoundingClientRect();
            numCustom.x = Math.min(0.98, Math.max(0.02, (ev.clientX - r.left) / r.width));
            numCustom.y = Math.min(0.98, Math.max(0.02, (ev.clientY - r.top) / r.height));
            numPreviewSync();
          }
          box.addEventListener("pointerdown", function (ev) { dragging = true; box.setPointerCapture(ev.pointerId); place(ev); });
          box.addEventListener("pointermove", function (ev) { if (dragging) place(ev); });
          box.addEventListener("pointerup", function () { dragging = false; });
          box.addEventListener("keydown", function (ev) {
            var step = ev.shiftKey ? 0.05 : 0.01, used = true;
            if (ev.key === "ArrowLeft") numCustom.x -= step;
            else if (ev.key === "ArrowRight") numCustom.x += step;
            else if (ev.key === "ArrowUp") numCustom.y -= step;
            else if (ev.key === "ArrowDown") numCustom.y += step;
            else used = false;
            if (used) {
              ev.preventDefault();
              numCustom.x = Math.min(0.98, Math.max(0.02, numCustom.x));
              numCustom.y = Math.min(0.98, Math.max(0.02, numCustom.y));
              numPreviewSync();
            }
          });
        })();
        numPreviewSync();
        $("btn-number").addEventListener("click", function () {
          if (!state.doc || state.busy || !requireLibs()) return;
          clearError(); hideResult(); setBusy(true);
          setProgress(20, "Numerando as páginas…");
          var position = $("num-position").value;
          var format = $("num-format").value;
          var start = parseInt($("num-start").value, 10);
          if (isNaN(start) || start < 0) start = 1;
          var size = parseInt($("num-size").value, 10);
          var skipFirst = $("num-skip-first").checked;
          var total = state.pageCount;
          var numbered = 0;
          PDFLib.PDFDocument.load(state.bytes.slice(), { updateMetadata: false }).then(function (pdf) {
            return pdf.embedFont(PDFLib.StandardFonts[$("num-font").value] || PDFLib.StandardFonts.Helvetica).then(function (font) {
              pdf.getPages().forEach(function (page, idx) {
                if (skipFirst && idx === 0) return;
                var n = start + idx - (skipFirst ? 1 : 0);
                var label = format === "pagina" ? "Página " + n
                  : format === "de" ? n + " de " + (start + total - 1 - (skipFirst ? 1 : 0))
                  : format === "traco" ? "- " + n + " -"
                  : String(n);
                var w = page.getWidth(), h = page.getHeight();
                var tw = font.widthOfTextAtSize(label, size);
                var x, y;
                if (position === "livre") {
                  x = Math.min(w - tw - 4, Math.max(4, numCustom.x * w - tw / 2));
                  y = Math.min(h - size - 4, Math.max(4, h - numCustom.y * h - size / 2));
                } else {
                  x = position.indexOf("esquerda") !== -1 ? 42
                    : position.indexOf("direita") !== -1 ? w - 42 - tw
                    : (w - tw) / 2;
                  y = position.indexOf("sup") === 0 ? h - 42 : 34;
                }
                page.drawText(label, {
                  x: x, y: y, size: size, font: font,
                  color: PDFLib.rgb(0.3, 0.3, 0.3)
                });
                numbered++;
              });
              setProgress(85, "Gravando o novo arquivo…");
              return pdf.save({ useObjectStreams: true });
            });
          }).then(function (outBytes) {
            setBusy(false); hideProgress();
            showResult({
              title: "Numerado!",
              downloadName: baseName(state.fileName) + "-numerado.pdf",
              blob: new Blob([outBytes], { type: "application/pdf" }),
              stats: [
                { num: String(numbered), lab: numbered === 1 ? "página numerada" : "páginas numeradas" },
                { num: fmtBytes(outBytes.length), lab: "tamanho do arquivo" }
              ],
              note: "Numeração aplicada" + (skipFirst ? ", pulando a primeira página" : "") + ". O original continua intacto."
            });
          }).catch(function (err) {
            setBusy(false); hideProgress();
            showError("Algo deu errado ao numerar. " + friendlyErr(err));
          });
        });

        /* ---------- assinar PDF ---------- */
        var sign = { drawn: false, imgBytes: null, imgType: null, x: 0.5, y: 0.82 };
        (function () {
          var canvas = $("sign-canvas"), ctx = canvas.getContext("2d"), drawing = false, last = null;
          ctx.lineCap = "round"; ctx.lineJoin = "round";
          function pos(ev) {
            var r = canvas.getBoundingClientRect();
            return { x: (ev.clientX - r.left) * canvas.width / r.width, y: (ev.clientY - r.top) * canvas.height / r.height };
          }
          canvas.addEventListener("pointerdown", function (ev) {
            drawing = true; last = pos(ev); canvas.setPointerCapture(ev.pointerId);
            ctx.strokeStyle = $("sign-color").value;
            ctx.lineWidth = parseFloat($("sign-width").value) * 2;
            ctx.beginPath(); ctx.moveTo(last.x, last.y); ctx.lineTo(last.x + 0.1, last.y + 0.1); ctx.stroke();
            sign.drawn = true; sign.imgBytes = null; signPreviewSync();
          });
          canvas.addEventListener("pointermove", function (ev) {
            if (!drawing) return;
            var p = pos(ev);
            ctx.beginPath(); ctx.moveTo(last.x, last.y); ctx.lineTo(p.x, p.y); ctx.stroke();
            last = p;
          });
          ["pointerup", "pointercancel"].forEach(function (e) {
            canvas.addEventListener(e, function () { drawing = false; signPreviewSync(); });
          });
          $("btn-sign-clear").addEventListener("click", function () {
            ctx.clearRect(0, 0, canvas.width, canvas.height);
            sign.drawn = false; sign.imgBytes = null; signPreviewSync();
          });
          $("btn-sign-upload").addEventListener("click", function () { $("sign-file").click(); });
          $("sign-file").addEventListener("change", function () {
            var f = $("sign-file").files && $("sign-file").files[0];
            $("sign-file").value = "";
            if (!f) return;
            if (f.size > MAX_BYTES) { showError("A imagem passa do limite de 200 MB do Grampo."); return; }
            f.arrayBuffer().then(function (buf) {
              sign.imgBytes = new Uint8Array(buf);
              sign.imgType = /jpe?g/i.test(f.type) || /\.jpe?g$/i.test(f.name) ? "jpg" : "png";
              sign.drawn = false;
              ctx.clearRect(0, 0, canvas.width, canvas.height);
              var url = URL.createObjectURL(f);
              var im = new Image();
              im.onload = function () { ctx.drawImage(im, 0, 0, canvas.width, canvas.height); URL.revokeObjectURL(url); signPreviewSync(); };
              im.src = url;
            });
          });
          var box = $("sign-preview"), dragging = false;
          function place(ev) {
            var r = box.getBoundingClientRect();
            sign.x = Math.min(0.95, Math.max(0.05, (ev.clientX - r.left) / r.width));
            sign.y = Math.min(0.97, Math.max(0.03, (ev.clientY - r.top) / r.height));
            signPreviewSync();
          }
          box.addEventListener("pointerdown", function (ev) { dragging = true; box.setPointerCapture(ev.pointerId); place(ev); });
          box.addEventListener("pointermove", function (ev) { if (dragging) place(ev); });
          box.addEventListener("pointerup", function () { dragging = false; });
          box.addEventListener("keydown", function (ev) {
            var step = ev.shiftKey ? 0.05 : 0.01, used = true;
            if (ev.key === "ArrowLeft") sign.x -= step;
            else if (ev.key === "ArrowRight") sign.x += step;
            else if (ev.key === "ArrowUp") sign.y -= step;
            else if (ev.key === "ArrowDown") sign.y += step;
            else used = false;
            if (used) {
              ev.preventDefault();
              sign.x = Math.min(0.95, Math.max(0.05, sign.x));
              sign.y = Math.min(0.97, Math.max(0.03, sign.y));
              signPreviewSync();
            }
          });
          ["sign-width", "sign-size"].forEach(function (id) { $(id).addEventListener("input", signPreviewSync); });
        })();
        function signPreviewSync() {
          $("sign-width-val").textContent = $("sign-width").value;
          $("sign-size-val").textContent = $("sign-size").value + "% da página";
          var img = $("sign-preview-img"), label = $("sign-preview-label");
          var has = sign.drawn || sign.imgBytes;
          if (has) {
            img.src = $("sign-canvas").toDataURL("image/png");
            img.classList.remove("hidden"); label.classList.add("hidden");
          } else {
            img.classList.add("hidden"); label.classList.remove("hidden");
          }
          [img, label].forEach(function (el) {
            el.style.left = (sign.x * 100) + "%";
            el.style.top = (sign.y * 100) + "%";
          });
          img.style.width = $("sign-size").value + "%";
          syncSliderAria($("sign-preview"), sign.x, sign.y);
        }
        signPreviewSync();
        $("btn-sign").addEventListener("click", function () {
          if (!state.doc || state.busy || !requireLibs()) return;
          if (!sign.drawn && !sign.imgBytes) { showError("Desenhe sua assinatura no quadro ou envie uma imagem dela antes de assinar."); return; }
          clearError(); hideResult(); setBusy(true);
          setProgress(20, "Assinando o documento…");
          var where = $("sign-page").value;
          var widthPct = parseInt($("sign-size").value, 10) / 100;
          var canvas = $("sign-canvas");
          var pngPromise = sign.imgBytes
            ? Promise.resolve({ bytes: sign.imgBytes, type: sign.imgType })
            : new Promise(function (resolve) {
                canvas.toBlob(function (blob) {
                  blob.arrayBuffer().then(function (buf) { resolve({ bytes: new Uint8Array(buf), type: "png" }); });
                }, "image/png");
              });
          Promise.all([PDFLib.PDFDocument.load(state.bytes.slice(), { updateMetadata: false }), pngPromise]).then(function (res) {
            var pdf = res[0], sig = res[1];
            var embed = sig.type === "jpg" ? pdf.embedJpg(sig.bytes) : pdf.embedPng(sig.bytes);
            return embed.then(function (image) {
              var pages = pdf.getPages();
              var targets = where === "todas" ? pages : [where === "primeira" ? pages[0] : pages[pages.length - 1]];
              targets.forEach(function (page) {
                var w = page.getWidth(), h = page.getHeight();
                var iw = w * widthPct, ih = iw * image.height / image.width;
                var x = Math.min(w - iw - 4, Math.max(4, sign.x * w - iw / 2));
                var y = Math.min(h - ih - 4, Math.max(4, h - sign.y * h - ih / 2));
                page.drawImage(image, { x: x, y: y, width: iw, height: ih });
              });
              setProgress(85, "Gravando o novo arquivo…");
              return pdf.save({ useObjectStreams: true }).then(function (outBytes) {
                return { outBytes: outBytes, count: targets.length };
              });
            });
          }).then(function (r) {
            setBusy(false); hideProgress();
            showResult({
              title: "Assinado!",
              downloadName: baseName(state.fileName) + "-assinado.pdf",
              blob: new Blob([r.outBytes], { type: "application/pdf" }),
              stats: [
                { num: String(r.count), lab: r.count === 1 ? "página assinada" : "páginas assinadas" },
                { num: fmtBytes(r.outBytes.length), lab: "tamanho do arquivo" }
              ],
              note: "Assinatura aplicada sem sair do seu navegador. O original continua intacto."
            });
          }).catch(function (err) {
            setBusy(false); hideProgress();
            showError("Algo deu errado ao assinar. " + friendlyErr(err));
          });
        });


        /* ---------- pacote iLovePDF: desbloquear, recortar, inverter, extrair imagens, reparar, editar ---------- */
        function transformPdf(opts) {
          if (!state.doc || state.busy || !requireLibs()) return;
          clearError(); hideResult(); setBusy(true);
          setProgress(20, opts.progress);
          PDFLib.PDFDocument.load(state.bytes.slice(), { updateMetadata: false, ignoreEncryption: !!opts.ignoreEncryption })
            .then(opts.run)
            .then(function (r) {
              setBusy(false); hideProgress();
              showResult({
                title: opts.title,
                downloadName: baseName(state.fileName) + opts.suffix,
                blob: new Blob([r.outBytes], { type: opts.type || "application/pdf" }),
                stats: r.stats,
                note: opts.note
              });
            }).catch(function (err) {
              setBusy(false); hideProgress();
              showError(opts.error + " " + friendlyErr(err));
            });
        }
        function copyAll(pdf, order) {
          return PDFLib.PDFDocument.create().then(function (out) {
            return out.copyPages(pdf, order).then(function (pages) {
              pages.forEach(function (p) { out.addPage(p); });
              return out.save({ useObjectStreams: true });
            });
          });
        }
        $("btn-unlock").addEventListener("click", function () {
          transformPdf({
            progress: "Removendo a proteção…", title: "Desbloqueado!", suffix: "-desbloqueado.pdf",
            ignoreEncryption: true,
            note: "Cópia livre de restrições de edição e impressão, gerada no seu navegador. O original continua intacto.",
            error: "Não consegui desbloquear este arquivo. Lembrete: o Desbloquear só tira restrições de PDFs que abrem sem senha.",
            run: function (pdf) {
              var idx = pdf.getPageIndices();
              return copyAll(pdf, idx).then(function (outBytes) {
                return { outBytes: outBytes, stats: [
                  { num: String(idx.length), lab: idx.length === 1 ? "página" : "páginas" },
                  { num: fmtBytes(outBytes.length), lab: "tamanho do arquivo" } ] };
              });
            }
          });
        });
        $("btn-repair").addEventListener("click", function () {
          transformPdf({
            progress: "Reconstruindo o arquivo…", title: "Reparado!", suffix: "-reparado.pdf",
            ignoreEncryption: true,
            note: "Estrutura interna reconstruída página a página, no seu navegador.",
            error: "Não consegui reparar este arquivo. O Reparar precisa de um PDF que ainda abre, mesmo com erro.",
            run: function (pdf) {
              var idx = pdf.getPageIndices();
              return copyAll(pdf, idx).then(function (outBytes) {
                return { outBytes: outBytes, stats: [
                  { num: String(idx.length), lab: idx.length === 1 ? "página recuperada" : "páginas recuperadas" },
                  { num: fmtBytes(outBytes.length), lab: "tamanho do arquivo" } ] };
              });
            }
          });
        });
        $("btn-reverse").addEventListener("click", function () {
          transformPdf({
            progress: "Invertendo a ordem…", title: "Invertido!", suffix: "-invertido.pdf",
            note: "Ordem das páginas invertida. O original continua intacto.",
            error: "Algo deu errado ao inverter.",
            run: function (pdf) {
              var idx = pdf.getPageIndices().slice().reverse();
              return copyAll(pdf, idx).then(function (outBytes) {
                return { outBytes: outBytes, stats: [
                  { num: String(idx.length), lab: idx.length === 1 ? "página" : "páginas" },
                  { num: fmtBytes(outBytes.length), lab: "tamanho do arquivo" } ] };
              });
            }
          });
        });
        ["crop-top","crop-bottom","crop-left","crop-right"].forEach(function (id) {
          $(id).addEventListener("input", function () { $(id + "-val").textContent = $(id).value + "%"; });
        });
        $("btn-crop").addEventListener("click", function () {
          var t = parseInt($("crop-top").value, 10) / 100, b = parseInt($("crop-bottom").value, 10) / 100,
              l = parseInt($("crop-left").value, 10) / 100, r = parseInt($("crop-right").value, 10) / 100;
          if (t + b >= 0.9 || l + r >= 0.9) { showError("O corte está grande demais, sobraria quase nada da página. Reduza os valores."); return; }
          transformPdf({
            progress: "Recortando as páginas…", title: "Recortado!", suffix: "-recortado.pdf",
            note: "Margens cortadas em todas as páginas. O original continua intacto.",
            error: "Algo deu errado ao recortar.",
            run: function (pdf) {
              pdf.getPages().forEach(function (page) {
                var w = page.getWidth(), h = page.getHeight();
                page.setCropBox(l * w, b * h, w * (1 - l - r), h * (1 - t - b));
              });
              return pdf.save({ useObjectStreams: true }).then(function (outBytes) {
                return { outBytes: outBytes, stats: [
                  { num: String(pdf.getPageCount()), lab: "páginas recortadas" },
                  { num: fmtBytes(outBytes.length), lab: "tamanho do arquivo" } ] };
              });
            }
          });
        });
        $("btn-extract-images").addEventListener("click", function () {
          if (!state.doc || state.busy || !requireLibs()) return;
          clearError(); hideResult(); setBusy(true);
          setProgress(15, "Procurando imagens no documento…");
          var zip = new JSZip(), found = 0, seen = {}, chain = Promise.resolve();
          for (var n = 1; n <= state.pageCount; n++) {
            (function (num) {
              chain = chain.then(function () {
                return state.doc.getPage(num).then(function (page) {
                  return page.getOperatorList().then(function (ops) {
                    var jobs = [];
                    ops.fnArray.forEach(function (fn, i) {
                      if (fn !== pdfjsLib.OPS.paintImageXObject && fn !== pdfjsLib.OPS.paintInlineImageXObject) return;
                      var name = ops.argsArray[i][0];
                      if (typeof name === "string" && seen[name]) return;
                      if (typeof name === "string") seen[name] = true;
                      jobs.push(new Promise(function (resolve) {
                        function done(img) {
                          try {
                            if (!img || !img.width || !img.height) return resolve();
                            var c = document.createElement("canvas");
                            c.width = img.width; c.height = img.height;
                            var cx = c.getContext("2d");
                            if (img.bitmap) cx.drawImage(img.bitmap, 0, 0);
                            else if (img.data) {
                              var id = cx.createImageData(img.width, img.height), d = img.data, px = img.width * img.height;
                              if (d.length >= px * 4) id.data.set(d.subarray(0, px * 4));
                              else if (d.length >= px * 3) { for (var k = 0; k < px; k++) { id.data[k*4]=d[k*3]; id.data[k*4+1]=d[k*3+1]; id.data[k*4+2]=d[k*3+2]; id.data[k*4+3]=255; } }
                              else if (d.length >= px) { for (var k2 = 0; k2 < px; k2++) { id.data[k2*4]=id.data[k2*4+1]=id.data[k2*4+2]=d[k2]; id.data[k2*4+3]=255; } }
                              else return resolve();
                              cx.putImageData(id, 0, 0);
                            } else return resolve();
                            c.toBlob(function (blob) {
                              if (blob) { found++; zip.file("imagem-" + found + "-pagina-" + num + ".png", blob); }
                              resolve();
                            }, "image/png");
                          } catch (e) { resolve(); }
                        }
                        if (typeof name === "string") {
                          try { page.objs.get(name, done); } catch (e) { resolve(); }
                        } else done(name);
                      }));
                    });
                    return Promise.all(jobs);
                  });
                });
              });
            })(n);
          }
          chain.then(function () {
            if (!found) throw new Error("nenhuma imagem embutida encontrada");
            setProgress(85, "Zipando as imagens…");
            return zip.generateAsync({ type: "blob" });
          }).then(function (blob) {
            setBusy(false); hideProgress();
            showResult({
              title: "Imagens extraídas!",
              downloadName: baseName(state.fileName) + "-imagens.zip",
              blob: blob,
              stats: [
                { num: String(found), lab: found === 1 ? "imagem extraída" : "imagens extraídas" },
                { num: fmtBytes(blob.size), lab: "tamanho do ZIP" } ],
              note: "Imagens embutidas extraídas em PNG, sem sair do seu navegador."
            });
          }).catch(function (err) {
            setBusy(false); hideProgress();
            showError(found === 0
              ? "Não encontrei imagens embutidas neste PDF. Se ele for digitalizado, cada página é uma imagem só, use o PDF para JPG."
              : "Algo deu errado ao extrair as imagens. " + friendlyErr(err));
          });
        });
        /* editar: texto ou imagem arrastável */
        var editState = { x: 0.5, y: 0.5, imgBytes: null, imgType: null };
        function editPreviewSync() {
          $("edit-size-val").textContent = $("edit-size").value + " pt";
          var label = $("edit-preview-label"), img = $("edit-preview-img");
          var text = $("edit-text").value.trim();
          if (editState.imgBytes) {
            img.classList.remove("hidden"); label.classList.add("hidden");
            img.style.left = (editState.x * 100) + "%"; img.style.top = (editState.y * 100) + "%";
            img.style.width = Math.min(90, parseInt($("edit-size").value, 10) * 2) + "%";
          } else {
            img.classList.add("hidden"); label.classList.remove("hidden");
            label.textContent = text || "seu texto";
            label.style.left = (editState.x * 100) + "%"; label.style.top = (editState.y * 100) + "%";
            label.style.fontSize = Math.max(11, parseInt($("edit-size").value, 10) * 1.3) + "px";
            label.style.color = $("edit-color").value;
          }
          syncSliderAria($("edit-preview"), editState.x, editState.y);
        }
        (function () {
          var box = $("edit-preview"), dragging = false;
          function place(ev) {
            var r = box.getBoundingClientRect();
            editState.x = Math.min(0.97, Math.max(0.03, (ev.clientX - r.left) / r.width));
            editState.y = Math.min(0.97, Math.max(0.03, (ev.clientY - r.top) / r.height));
            editPreviewSync();
          }
          box.addEventListener("pointerdown", function (ev) { dragging = true; box.setPointerCapture(ev.pointerId); place(ev); });
          box.addEventListener("pointermove", function (ev) { if (dragging) place(ev); });
          box.addEventListener("pointerup", function () { dragging = false; });
          box.addEventListener("keydown", function (ev) {
            var step = ev.shiftKey ? 0.05 : 0.01, used = true;
            if (ev.key === "ArrowLeft") editState.x -= step;
            else if (ev.key === "ArrowRight") editState.x += step;
            else if (ev.key === "ArrowUp") editState.y -= step;
            else if (ev.key === "ArrowDown") editState.y += step;
            else used = false;
            if (used) {
              ev.preventDefault();
              editState.x = Math.min(0.97, Math.max(0.03, editState.x));
              editState.y = Math.min(0.97, Math.max(0.03, editState.y));
              editPreviewSync();
            }
          });
          ["edit-text", "edit-size", "edit-color"].forEach(function (id) {
            $(id).addEventListener("input", function () { if (id === "edit-text") editState.imgBytes = null; editPreviewSync(); });
          });
          $("btn-edit-upload").addEventListener("click", function () { $("edit-file").click(); });
          $("edit-file").addEventListener("change", function () {
            var f = $("edit-file").files && $("edit-file").files[0];
            $("edit-file").value = "";
            if (!f) return;
            if (f.size > MAX_BYTES) { showError("A imagem passa do limite de 200 MB do Grampo."); return; }
            f.arrayBuffer().then(function (buf) {
              editState.imgBytes = new Uint8Array(buf);
              editState.imgType = /jpe?g/i.test(f.type) || /\.jpe?g$/i.test(f.name) ? "jpg" : "png";
              $("edit-preview-img").src = URL.createObjectURL(f);
              editPreviewSync();
            });
          });
        })();
        editPreviewSync();
        $("btn-edit").addEventListener("click", function () {
          var text = $("edit-text").value.trim();
          if (!editState.imgBytes && !text) { showError("Escreva um texto ou envie uma imagem para adicionar ao PDF."); return; }
          var size = parseInt($("edit-size").value, 10);
          var hex = $("edit-color").value;
          var rgb = PDFLib.rgb(parseInt(hex.slice(1,3),16)/255, parseInt(hex.slice(3,5),16)/255, parseInt(hex.slice(5,7),16)/255);
          var where = $("edit-page").value;
          transformPdf({
            progress: "Aplicando a edição…", title: "Editado!", suffix: "-editado.pdf",
            note: "Edição aplicada sem sair do seu navegador. O original continua intacto.",
            error: "Algo deu errado ao editar.",
            run: function (pdf) {
              var pages = pdf.getPages();
              var targets = where === "todas" ? pages : [where === "primeira" ? pages[0] : pages[pages.length - 1]];
              function draw(image, font) {
                targets.forEach(function (page) {
                  var w = page.getWidth(), h = page.getHeight();
                  if (image) {
                    var iw = w * Math.min(0.9, size * 2 / 100), ih = iw * image.height / image.width;
                    page.drawImage(image, {
                      x: Math.min(w - iw - 4, Math.max(4, editState.x * w - iw / 2)),
                      y: Math.min(h - ih - 4, Math.max(4, h - editState.y * h - ih / 2)),
                      width: iw, height: ih });
                  } else {
                    var tw = font.widthOfTextAtSize(text, size);
                    page.drawText(text, {
                      x: Math.min(w - tw - 4, Math.max(4, editState.x * w - tw / 2)),
                      y: Math.min(h - size - 4, Math.max(4, h - editState.y * h - size / 2)),
                      size: size, font: font, color: rgb });
                  }
                });
                return pdf.save({ useObjectStreams: true }).then(function (outBytes) {
                  return { outBytes: outBytes, stats: [
                    { num: String(targets.length), lab: targets.length === 1 ? "página editada" : "páginas editadas" },
                    { num: fmtBytes(outBytes.length), lab: "tamanho do arquivo" } ] };
                });
              }
              if (editState.imgBytes) {
                return (editState.imgType === "jpg" ? pdf.embedJpg(editState.imgBytes) : pdf.embedPng(editState.imgBytes))
                  .then(function (image) { return draw(image, null); });
              }
              return pdf.embedFont(PDFLib.StandardFonts.HelveticaBold).then(function (font) { return draw(null, font); });
            }
          });
        });

        /* ---------- extrair texto ---------- */
        $("btn-extract").addEventListener("click", function () {
          if (!state.doc || state.busy || !requireLibs()) return;
          clearError(); hideResult(); setBusy(true);
          var total = state.pageCount;
          var parts = [];
          var chain = Promise.resolve();
          for (var n = 1; n <= total; n++) {
            (function (num) {
              chain = chain.then(function () {
                setProgress(((num - 1) / total) * 95, "Lendo texto da página " + num + " de " + total + "…");
                return state.doc.getPage(num).then(function (page) {
                  return page.getTextContent();
                }).then(function (content) {
                  var text = "";
                  content.items.forEach(function (item) {
                    text += item.str;
                    text += item.hasEOL ? "\n" : " ";
                  });
                  parts.push("--- Página " + num + " ---\n\n" + text.replace(/[ \t]+\n/g, "\n").trim());
                });
              });
            })(n);
          }
          chain.then(function () {
            setBusy(false); hideProgress();
            var full = parts.join("\n\n\n") + "\n";
            var words = full.replace(/--- Página \d+ ---/g, "").trim().split(/\s+/).filter(Boolean).length;
            if (words === 0) {
              $("text-preview").classList.add("hidden");
              $("btn-copy-text").classList.add("hidden");
              $("text-stats").textContent = "";
              showError("Não encontrei texto neste PDF. Ele provavelmente é uma imagem digitalizada, sem camada de texto.");
              return;
            }
            var preview = $("text-preview");
            preview.value = full;
            preview.classList.remove("hidden");
            $("btn-copy-text").classList.remove("hidden");
            $("text-stats").textContent = words.toLocaleString("pt-BR") + " palavras · " + total + (total === 1 ? " página" : " páginas");
            var blob = new Blob([full], { type: "text/plain;charset=utf-8" });
            showResult({
              title: "Texto extraído!",
              downloadName: baseName(state.fileName) + "-texto.txt",
              blob: blob,
              stats: [
                { num: words.toLocaleString("pt-BR"), lab: "palavras" },
                { num: String(total), lab: total === 1 ? "página lida" : "páginas lidas" },
                { num: fmtBytes(blob.size), lab: "tamanho do .txt" }
              ],
              note: "Confira o texto na caixa acima, copie ou baixe o arquivo .txt."
            });
          }).catch(function (err) {
            setBusy(false); hideProgress();
            showError("Algo deu errado ao extrair o texto. " + friendlyErr(err));
          });
        });

        $("btn-copy-text").addEventListener("click", function () {
          var preview = $("text-preview");
          var btn = $("btn-copy-text");
          function done() {
            btn.textContent = "Copiado!";
            setTimeout(function () { btn.textContent = "Copiar texto"; }, 1800);
          }
          if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(preview.value).then(done).catch(function () {
              preview.select();
              try { document.execCommand("copy"); done(); } catch (e) { /* usuário copia manualmente */ }
            });
          } else {
            preview.select();
            try { document.execCommand("copy"); done(); } catch (e) { /* usuário copia manualmente */ }
          }
        });

        /* ---------- resultado ---------- */
        function showResult(opts) {
          hideResult();
          state.resultUrl = URL.createObjectURL(opts.blob);
          var dl = $("btn-download");
          dl.href = state.resultUrl;
          dl.setAttribute("download", opts.downloadName);
          $("btn-download-label").textContent = "Baixar " + opts.downloadName;
          $("result-title").textContent = opts.title;
          var grid = $("result-grid");
          grid.innerHTML = "";
          opts.stats.forEach(function (s) {
            var div = document.createElement("div");
            div.className = "result-stat";
            div.innerHTML = '<div class="num' + (s.good ? " good" : "") + '"></div><div class="lab"></div>';
            div.querySelector(".num").textContent = s.num;
            div.querySelector(".lab").textContent = s.lab;
            grid.appendChild(div);
          });
          if (opts.bars) {
            var max = Math.max(opts.bars.before, opts.bars.after);
            var bars = document.createElement("div");
            bars.className = "size-bars";
            bars.innerHTML =
              '<div class="size-bar"><span>antes</span><span class="track"><span class="fill" style="display:block;width:' + (opts.bars.before / max * 100) + '%"></span></span><span>' + fmtBytes(opts.bars.before) + "</span></div>" +
              '<div class="size-bar after"><span>depois</span><span class="track"><span class="fill" style="display:block;width:' + Math.max(2, opts.bars.after / max * 100) + '%"></span></span><span>' + fmtBytes(opts.bars.after) + "</span></div>";
            grid.appendChild(bars);
          }
          $("result-note").textContent = opts.note || "";
          result.classList.add("on");
          result.scrollIntoView({ behavior: "smooth", block: "nearest" });
        }
        $("btn-again").addEventListener("click", function () {
          hideResult(); clearError();
          tool.scrollIntoView({ behavior: "smooth", block: "start" });
        });

        buildToolsGrid();
        syncWatermarkLabels();
        updateSplitHints();
        setMode("comprimir", false);
      })();
