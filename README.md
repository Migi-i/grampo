<a id="readme-top"></a>

<p align="center"><img src="assets/logo.svg" width="96" alt="Logo do Grampo: folhas presas por um clipe vermelho" /></p>

<h1 align="center">Grampo</h1>

<p align="center">
  Caixa de ferramentas de PDF que roda <strong>100% no navegador</strong>: nenhum arquivo é enviado para servidor.
  <br />
  <a href="https://grampo-pdf.vercel.app/"><strong>Usar o Grampo »</strong></a>
  ·
  <a href="https://github.com/Migi-i/grampo/issues">Reportar problema</a>
  ·
  <a href="https://github.com/Migi-i/grampo/issues">Sugerir ferramenta</a>
</p>

<p align="center">
  <a href="https://github.com/Migi-i/grampo/actions/workflows/ci.yml"><img src="https://github.com/Migi-i/grampo/actions/workflows/ci.yml/badge.svg" alt="CI" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/licen%C3%A7a-MIT-blue.svg" alt="Licença MIT" /></a>
</p>

![Página inicial do Grampo](assets/screenshot-home.jpg)

## Sumário

- [Sobre o projeto](#sobre-o-projeto)
- [Feito com](#feito-com)
- [Ferramentas](#ferramentas)
- [Como usar](#como-usar)
- [Como rodar localmente](#como-rodar-localmente)
- [Estrutura](#estrutura)
- [Testes](#testes)
- [Segurança](#segurança)
- [Roteiro](#roteiro)
- [Contribuindo](#contribuindo)
- [Licença](#licença)
- [Autor](#autor)
- [Agradecimentos](#agradecimentos)

## Sobre o projeto

Ferramentas de PDF online costumam pedir upload de documentos que muitas vezes são pessoais ou de trabalho. O Grampo resolve as tarefas mais comuns direto no navegador: o arquivo nunca sai do computador de quem usa.

O Grampo é **gratuito**, sem cadastro e sem limite de uso. O tamanho máximo de arquivo é de **200 MB** por arquivo (e por lote, ao juntar PDFs ou converter imagens).

![Comprimindo um PDF no Grampo: de 2,5 MB para 842 KB](assets/screenshot-comprimir.jpg)

### Feito com

[![HTML5](https://img.shields.io/badge/HTML5-E34F26?style=for-the-badge&logo=html5&logoColor=white)](https://developer.mozilla.org/pt-BR/docs/Web/HTML)
[![CSS3](https://img.shields.io/badge/CSS3-1572B6?style=for-the-badge&logo=css3&logoColor=white)](https://developer.mozilla.org/pt-BR/docs/Web/CSS)
[![JavaScript](https://img.shields.io/badge/JavaScript-F7DF1E?style=for-the-badge&logo=javascript&logoColor=black)](https://developer.mozilla.org/pt-BR/docs/Web/JavaScript)

Bibliotecas em `js/vendor/`, sem depender de CDN: [pdf-lib](https://pdf-lib.js.org/), [pdf.js](https://mozilla.github.io/pdf.js/) 4.2.67 (build legacy em módulo ES, carregada por `js/vendor/pdf-loader.js`, com `isEvalSupported: false`) e [JSZip](https://stuk.github.io/jszip/).

<p align="right">(<a href="#readme-top">voltar ao topo</a>)</p>

## Ferramentas

São **17 ferramentas**, organizadas em cinco categorias, as mesmas do menu dropdown "Ferramentas" no cabeçalho do site e da grade da página inicial.

**Organizar PDF**
- Juntar PDF, vários arquivos, com reordenação antes de juntar
- Separar PDF, extrair páginas, um PDF por página (ZIP), por intervalos ou a cada N páginas
- Organizar páginas, reordenar e remover pelas miniaturas
- Girar PDF, por página ou o documento inteiro
- Inverter ordem, vira o documento de trás pra frente

**Otimizar PDF**
- Comprimir PDF, três níveis (Leve, Equilibrado, Forte), com comparativo de tamanho antes/depois, e a garantia de nunca entregar um arquivo maior que o original
- Reparar PDF, reconstrói a estrutura de um arquivo que abre, mas com erro (arquivo que não abre de jeito nenhum não dá para reparar no navegador)

**Converter PDF**
- Imagens para PDF, JPG, PNG, WebP e GIF, com tamanho de página e margem
- PDF para JPG, 96, 150 ou 300 dpi, download em ZIP
- Extrair imagens, imagens embutidas em PNG, num ZIP
- Extrair texto, gera um `.txt`, com prévia e botão de copiar

**Editar PDF**
- Marca d'água, texto, tamanho, transparência, inclinação, cor, no centro ou repetida
- Numerar páginas, posição nas 4 pontas, centralizada no topo/embaixo ou livre (arrastando numa prévia real da página), fonte (Helvetica, Times ou Courier, com negrito), tamanho de 8 a 32 pt, formato, número inicial e opção de pular a capa
- Recortar páginas, corta as margens de todas as páginas, por lado
- Editar PDF, adicionar texto (tamanho e cor) ou imagem sobre as páginas, arrastando numa prévia real da página

**Segurança do PDF**
- Assinar PDF, desenhe a assinatura com o mouse ou o dedo (cor e espessura da caneta) ou envie uma imagem dela, posicione arrastando numa prévia real da página e aplique na primeira, última ou em todas as páginas. É assinatura visual, não certificado digital gov.br/ICP-Brasil
- Desbloquear PDF, remove restrições de edição e impressão de PDFs que abrem sem senha, gerando uma cópia livre. Não remove nem descobre senha de abertura, mesmo que você saiba qual é: se o arquivo pede senha para abrir, salve antes uma cópia sem senha no programa de origem

<p align="right">(<a href="#readme-top">voltar ao topo</a>)</p>

## Como usar

1. Abra [grampo-pdf.vercel.app](https://grampo-pdf.vercel.app/) (também em [migi-i.github.io/grampo](https://migi-i.github.io/grampo/)).
2. Escolha a ferramenta, pela grade ou pelo menu dropdown "Ferramentas", separado por categoria, e solte o arquivo na página, ou teste com o exemplo gerado na hora, sem ter um arquivo em mãos.
3. Ajuste as opções, processe e baixe o resultado.

O documento carregado acompanha você ao trocar de ferramenta, então dá pra juntar, organizar e comprimir na sequência sem enviar o arquivo de novo.

<p align="right">(<a href="#readme-top">voltar ao topo</a>)</p>

## Como rodar localmente

Clone o repositório e sirva a pasta com qualquer servidor estático:

```bash
git clone https://github.com/Migi-i/grampo.git
cd grampo
npx serve .
```

Depois abra o endereço que o servidor mostrar no navegador. Não há etapa de build nem dependências pra instalar.

## Estrutura

```
grampo/
├── index.html
├── assets/
│   ├── logo.svg
│   ├── screenshot-home.jpg
│   └── screenshot-comprimir.jpg
├── css/
│   └── style.css
├── js/
│   ├── app.js
│   └── vendor/
│       ├── pdf-lib.min.js
│       ├── pdf-loader.js
│       ├── pdf.min.js
│       ├── pdf.worker.min.js
│       └── jszip.min.js
├── vercel.json
└── tests/
    └── smoke.test.mjs
```

## Testes

```bash
node --test tests/smoke.test.mjs
```

Os testes conferem a estrutura do projeto, o limite de 200 MB, a garantia de que a compressão nunca entrega um arquivo maior que o original, a ausência de chamadas de rede no código da ferramenta e o funcionamento do pdf-lib. Eles rodam automaticamente a cada push, pelo GitHub Actions.

Em 28/12/2026, um teste rigoroso exercitou as **17 ferramentas** no site ao vivo com os exemplos da página: todas geraram resultado e download válido (17/17), incluindo o menu dropdown e um caso de erro sem arquivo.

## Segurança

- Nenhum arquivo é enviado para servidor: todo o processamento acontece no navegador, com bibliotecas locais em `js/vendor/` (sem CDN).
- O código da ferramenta não faz chamadas de rede, não usa cookies nem armazenamento local; os únicos endereços externos são as fontes do Google.
- Nomes de arquivo e textos digitados são inseridos na página como texto puro, sem caminho de injeção de código.
- A página tem Content-Security-Policy e é servida por HTTPS com HSTS pelo GitHub Pages. Na Vercel, o `vercel.json` adiciona cabeçalhos de segurança (CSP, HSTS, `X-Content-Type-Options`, `Referrer-Policy`, `X-Frame-Options` e `Permissions-Policy`).

<p align="right">(<a href="#readme-top">voltar ao topo</a>)</p>

## Roteiro

- [x] 17 ferramentas rodando 100% no navegador, em cinco categorias com menu dropdown
- [x] Assinatura desenhada na tela ou por imagem
- [x] Numeração com fonte, tamanho e posição livre
- [x] Limite de 200 MB por arquivo
- [x] Testes automatizados com CI e teste rigoroso das 17 ferramentas
- [ ] Proteger PDF com senha
- [ ] Converter PDF para Word
- [x] pdf.js atualizado para a 4.2.67, com a correção da CVE-2024-4367

Veja as [issues abertas](https://github.com/Migi-i/grampo/issues) para a lista completa de ideias e problemas conhecidos.

## Contribuindo

Contribuições são bem-vindas. Se você tem uma sugestão que deixaria o Grampo melhor, abra uma issue ou faça um fork e um pull request:

1. Faça um fork do projeto
2. Crie sua branch (`git checkout -b feature/minha-ideia`)
3. Commit suas mudanças (`git commit -m 'feat: minha ideia'`)
4. Push para a branch (`git push origin feature/minha-ideia`)
5. Abra um Pull Request

Se o Grampo te ajudou, uma estrela no repositório também conta. ⭐

<p align="right">(<a href="#readme-top">voltar ao topo</a>)</p>

## Licença

Distribuído sob a licença MIT. Veja [LICENSE](LICENSE) para mais informações.

## Autor

Pedro Henrique Gonçalves, estudante de ADS na FAETERJ.

- GitHub: [@Migi-i](https://github.com/Migi-i)
- Projeto: [github.com/Migi-i/grampo](https://github.com/Migi-i/grampo)

## Agradecimentos

- [pdf-lib](https://pdf-lib.js.org/): criação e edição dos PDFs
- [pdf.js](https://mozilla.github.io/pdf.js/): leitura e renderização das páginas
- [JSZip](https://stuk.github.io/jszip/): geração dos arquivos ZIP
- [Best-README-Template](https://github.com/othneildrew/Best-README-Template): inspiração para a estrutura deste README

<p align="right">(<a href="#readme-top">voltar ao topo</a>)</p>
