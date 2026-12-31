# Orçamentos: telas, pacotes e PDFs (entrega 2)

**Spec:** `docs/superpowers/specs/2026-12-31-orcamentos-design.md`

**Objetivo:** montar o orçamento da Cenário e da Connect no programa e gerar um PDF de cada empresa.

- [x] Banco `010_orcamentos.sql`: pacotes, orçamentos, situação por empresa, linhas e textos por empresa.
- [x] Regras sem tela em `orcamentos-regras.ts` (totais, sinal, validade, o que falta para o PDF, divisão em páginas, gravar, ler, excluir), com testes em `tests/orcamentos.test.ts`.
- [x] Telas: lista, formulário, pacotes e textos do rodapé, PDF.
- [x] Impressão no Mac: `imprimir_mac` aceita margem e nome do arquivo; a OS continua com 10 mm.
- [x] Pedido durante a obra: campo de seleção com caixinhas (`seletor-itens.component`), na OS e no orçamento. Marcar inclui na hora. Na OS não marca o que não está livre; no orçamento só avisa.

**Decisões**
- Orçamento não reserva nem bloqueia material; só mostra o que está livre na data.
- A foto e os textos ficam copiados na linha: mudar o Acervo não altera orçamento já feito.
- As folhas do PDF são divididas medindo cada item, porque o WebKit não respeita bem as quebras automáticas.

**Entrega 3 (feita em seguida):** aprovado vira OS: `paraOs`, `ligarOs` e `soltarOs` em `orcamentos-regras.ts`, ligados ao formulário da OS.
