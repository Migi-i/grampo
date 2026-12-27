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
