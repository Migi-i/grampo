import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const root = new URL("../", import.meta.url);
const read = (p) => readFileSync(new URL(p, root), "utf8");

test("arquivos principais existem", () => {
  for (const p of [
    "index.html",
    "css/style.css",
    "js/app.js",
    "assets/logo.svg",
    "js/vendor/pdf-lib.min.js",
    "js/vendor/pdf.min.js",
    "js/vendor/pdf.worker.min.js",
    "js/vendor/jszip.min.js",
  ]) {
    assert.ok(existsSync(new URL(p, root)), `faltando: ${p}`);
  }
});

test("index referencia CSS, JS, logo e CSP", () => {
  const html = read("index.html");
  assert.match(html, /css\/style\.css/);
  assert.match(html, /js\/app\.js/);
  assert.match(html, /assets\/logo\.svg/);
  assert.match(html, /Content-Security-Policy/);
  assert.match(html, /<title>Grampo/);
});

test("limite de 200 MB está no código", () => {
  const app = read("js/app.js");
  assert.match(app, /MAX_BYTES = 200 \* 1024 \* 1024/);
});

test("compressão nunca entrega arquivo maior que o original", () => {
  const app = read("js/app.js");
  assert.match(app, /keptOriginal/);
  assert.match(app, /Já estava otimizado/);
});

test("nenhuma chamada de rede no código da ferramenta", () => {
  const app = read("js/app.js");
  assert.doesNotMatch(app, /fetch\(|XMLHttpRequest|WebSocket|sendBeacon/);
});

test("pdf-lib cria e relê um PDF", async () => {
  const { PDFDocument } = require("../js/vendor/pdf-lib.min.js");
  const pdf = await PDFDocument.create();
  pdf.addPage([595, 842]);
  pdf.addPage([595, 842]);
  const bytes = await pdf.save();
  const reopened = await PDFDocument.load(bytes);
  assert.equal(reopened.getPageCount(), 2);
});

test("pdf.js atualizado e sem eval de fontes (CVE-2024-4367)", () => {
  const lib = read("js/vendor/pdf.min.js");
  const worker = read("js/vendor/pdf.worker.min.js");
  assert.match(lib, /4\.2\.67/);
  assert.match(worker, /4\.2\.67/);
  assert.doesNotMatch(lib, /3\.11\.174/);
  assert.doesNotMatch(worker, /3\.11\.174/);
  const app = read("js/app.js");
  assert.match(app, /isEvalSupported: false/);
  const html = read("index.html");
  assert.match(html, /type="module" src="js\/vendor\/pdf-loader\.js"/);
  assert.ok(existsSync(new URL("js/vendor/pdf-loader.js", root)));
});

test("FAQ informa o limite de 200 MB", () => {
  const html = read("index.html");
  assert.doesNotMatch(html, /Não há limite imposto/);
  assert.match(html, /200 MB por arquivo/);
});

test("categorias: 5 linhas, 17 ferramentas, sem duplicado", () => {
  const html = read("index.html");
  const section = html.slice(html.indexOf('id="categorias"'), html.indexOf('id="privacidade"'));
  assert.equal((section.match(/class="cat-row"/g) || []).length, 5);
  const gotos = [...section.matchAll(/data-goto="([^"]+)"/g)].map((m) => m[1]);
  assert.equal(gotos.length, 17);
  assert.equal(new Set(gotos).size, 17);
  for (const cat of ["Organizar", "Otimizar", "Converter", "Editar", "Segurança"]) {
    assert.match(section, new RegExp(">" + cat + "<"));
  }
});

test("formato traco usa hifen: - 1 -", () => {
  assert.match(read("index.html"), /<option value="traco">- 1 -<\/option>/);
  assert.match(read("js/app.js"), /format === "traco" \? "- " \+ n \+ " -"/);
});

test("desbloquear e reparar nao prometem o que nao fazem", () => {
  const app = read("js/app.js");
  const html = read("index.html");
  assert.doesNotMatch(app, /Informe a senha/);
  assert.doesNotMatch(app, /confira se ela está certa/);
  assert.match(app, /não remove nem descobre senha de abertura/);
  assert.match(html, /Senha de abertura o Grampo não remove nem descobre/);
});

test("dropzone nao captura teclado dos botoes internos e sliders tem aria", () => {
  const app = read("js/app.js");
  assert.match(app, /if \(e\.target !== dropzone\) return;/);
  assert.match(app, /syncSliderAria/);
  const html = read("index.html");
  assert.equal((html.match(/role="slider"[^>]*aria-valuenow=/g) || []).length, 3);
});

test("open graph, canonical e vercel.json com headers de seguranca", () => {
  const html = read("index.html");
  assert.match(html, /rel="canonical" href="https:\/\/grampo-pdf\.vercel\.app\/"/);
  assert.match(html, /property="og:image" content="https:\/\/grampo-pdf\.vercel\.app\/assets\/screenshot-home\.jpg"/);
  const vercel = JSON.parse(read("vercel.json"));
  const keys = vercel.headers[0].headers.map((h) => h.key);
  for (const k of ["Content-Security-Policy", "Strict-Transport-Security", "X-Content-Type-Options", "Referrer-Policy", "X-Frame-Options", "Permissions-Policy"]) {
    assert.ok(keys.includes(k), `faltando header: ${k}`);
  }
});

test("FAQ da numeracao lista o formato - 1 -", () => {
  const html = read("index.html");
  assert.match(html, /formato \(<em>1<\/em>, <em>Página 1<\/em>, <em>1 de 10<\/em>, <em>- 1 -<\/em>\)/);
});

test("README do desbloquear nao promete senha conhecida", () => {
  const readme = read("README.md");
  assert.doesNotMatch(readme, /senhas de abertura desconhecidas/);
  assert.match(readme, /Desbloquear PDF, remove restrições de edição e impressão de PDFs que abrem sem senha/);
  assert.match(readme, /Não remove nem descobre senha de abertura, mesmo que você saiba qual é/);
});

test("entrada de arquivo aguarda as bibliotecas antes de recusar", () => {
  const app = read("js/app.js");
  assert.match(app, /function waitForLibs\(\)/);
  assert.match(app, /LIBS_WAIT_MS = 15000/);
  assert.doesNotMatch(app, /ainda não carregaram/);
  // loadBytes, addMergeEntries e o exemplo passam pela espera
  assert.equal((app.match(/waitForLibs\(\)\.then/g) || []).length, 3);
  assert.match(app, /As bibliotecas da ferramenta não carregaram\. Verifique sua conexão e recarregue a página/);
});
