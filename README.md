<p align="center"><img src="assets/logo.svg" width="96" alt="Logo do Grampo — folhas presas por um clipe vermelho" /></p>

<h1 align="center">Grampo</h1>

<p align="center">
  <a href="https://github.com/Migi-i/grampo/actions/workflows/ci.yml"><img src="https://github.com/Migi-i/grampo/actions/workflows/ci.yml/badge.svg" alt="CI" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/licen%C3%A7a-MIT-blue.svg" alt="Licença MIT" /></a>
</p>

Caixa de ferramentas de PDF que roda **100% no navegador** — nenhum arquivo é enviado para servidor.

**Demo:** https://migi-i.github.io/grampo/

![Página inicial do Grampo](assets/screenshot-home.jpg)

![Comprimindo um PDF no Grampo: de 2,5 MB para 842 KB](assets/screenshot-comprimir.jpg)

## Por que eu fiz

Ferramentas de PDF online costumam pedir upload de documentos que muitas vezes são pessoais ou de trabalho. O Grampo resolve as tarefas mais comuns direto no navegador: o arquivo nunca sai do computador de quem usa.

O Grampo é **gratuito**, sem cadastro e sem limite de uso. O tamanho máximo de arquivo é de **200 MB** por arquivo (e por lote, ao juntar PDFs ou converter imagens).

## Ferramentas

**Organizar**
- Juntar PDF — vários arquivos, com reordenação antes de juntar
- Separar PDF — extrair páginas, um PDF por página (ZIP), por intervalos ou a cada N páginas
- Organizar páginas — reordenar e remover pelas miniaturas
- Girar PDF — por página ou o documento inteiro

**Otimizar**
- Comprimir PDF — três níveis (Leve, Equilibrado, Forte), com comparativo de tamanho antes/depois

**Converter**
- Imagens para PDF — JPG, PNG, WebP e GIF, com tamanho de página e margem
- PDF para JPG — 96, 150 ou 300 dpi, download em ZIP
- Extrair texto — gera um `.txt`, com prévia e botão de copiar

**Editar**
- Marca d'água — texto, tamanho, transparência, inclinação, cor, no centro ou repetida
- Numerar páginas — posição, formato, número inicial e opção de pular a capa

## Detalhes de uso

- O documento carregado acompanha você ao trocar de ferramenta
- Cada ferramenta tem um exemplo gerado na hora, pra testar sem ter um arquivo em mãos
- As bibliotecas vão junto do projeto, em `js/vendor/`, sem depender de CDN

## Estrutura

```
grampo/
├── index.html
├── assets/
│   └── logo.svg
├── css/
│   └── style.css
└── js/
    ├── app.js
    └── vendor/
        ├── pdf-lib.min.js
        ├── pdf.min.js
        ├── pdf.worker.min.js
        └── jszip.min.js
```

## Como rodar

Sirva a pasta com qualquer servidor estático:

```bash
npx serve .
```

Depois abra o endereço que o servidor mostrar no navegador.

## Testes

```bash
node --test tests/smoke.test.mjs
```

Os testes conferem a estrutura do projeto, o limite de 200 MB, a garantia de que a compressão nunca entrega um arquivo maior que o original, a ausência de chamadas de rede no código da ferramenta e o funcionamento do pdf-lib. Eles rodam automaticamente a cada push, pelo GitHub Actions.

## Tecnologias

HTML, CSS e JavaScript, com pdf-lib, pdf.js e JSZip em `js/vendor/`.

## Próximos passos

- [ ] Proteger PDF com senha
- [ ] Converter PDF para Word
- [x] Testes automatizados dos fluxos principais

## Autor

Pedro Henrique Gonçalves — estudante de ADS na FAETERJ, desenvolvedor web e UX/UI designer.

## Licença

MIT — veja [LICENSE](LICENSE).
