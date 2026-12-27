# Prensa

Caixa de ferramentas de PDF que roda **100% no navegador** — nenhum arquivo é enviado para servidor.

**Demo:** https://migi-i.github.io/prensa/

## Por que eu fiz

Ferramentas de PDF online costumam pedir upload de documentos que muitas vezes são pessoais ou de trabalho. O Prensa resolve as tarefas mais comuns direto no navegador: o arquivo nunca sai do computador de quem usa.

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
- As bibliotecas vão embutidas na própria página, sem depender de CDN

## Como rodar

Abra o `index.html` no navegador — ou sirva a pasta com qualquer servidor estático:

```bash
npx serve .
```

## Tecnologias

HTML, CSS e JavaScript, com pdf-lib, pdf.js e JSZip embutidos na página.

## Próximos passos

- [ ] Proteger PDF com senha
- [ ] Converter PDF para Word
- [ ] Testes automatizados dos fluxos principais

## Autor

Pedro Henrique Gonçalves — estudante de ADS na FAETERJ, desenvolvedor web e UX/UI designer.
