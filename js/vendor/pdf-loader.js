/* Carrega o pdf.js 4.2.67 (build legacy, modulo ES) e expoe como
   window.pdfjsLib, que e como o js/app.js consome a biblioteca.
   O worker e configurado no app.js, na hora do primeiro uso. */
import * as pdfjsLib from "./pdf.min.js";

window.pdfjsLib = pdfjsLib;
