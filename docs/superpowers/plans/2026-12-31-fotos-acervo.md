# Fotos no Acervo (entrega 1 dos Orçamentos): plano de construção

**Goal:** cada item do Acervo ganha foto e preço sugerido, com uma tela para importar as fotos do catálogo de uma vez.
**Architecture:** fotos em tabela própria no Turso (grande + miniatura, JPEG base64); as listas só leem miniaturas. Lógica pura testável no Node separada do que depende do navegador.
**Tech Stack:** Angular 22, libSQL, node:test. Sem dependência nova.
**Spec:** docs/superpowers/specs/2026-12-31-orcamentos-design.md

## Global Constraints
- Só acrescenta ao banco; a versão antiga do app continua funcionando.
- Foto: até 1000 px no lado maior, JPEG, cerca de 150 KB. Miniatura (acréscimo ao spec, para as listas): 240 px.
- Dinheiro em centavos. Nada de confirm()/alert(). Repositório público: sem fotos do catálogo, clientes ou token.

## Review Focus
- Foto em pé tirada no iPhone (EXIF) ou PNG transparente: sai em pé, fundo branco.
- Arquivo que não é imagem: aviso, sem travar os outros.
- Mesma foto em vários itens: trocar em um não some dos outros.
- Mesmo item em duas fotos na importação: avisa antes de gravar.
- Queda de internet no meio da importação: o que faltou continua na tela.

## Tasks
- [x] **1. Banco.** `009_fotos.sql`; `atualizarBanco(cliente, sqls: { 8: string; 9: string })` em `migracao.ts`. Teste: banco na 007 vai à 009, roda duas vezes, não perde dados; banco já na 008 aplica só a 009.
- [x] **2. Regras das fotos.** `fotos/fotos-regras.ts`: `tamanhoReduzido(l, a, max)`, `sugerirItens(arquivo, itens): number[]`, `gravarFoto(tx, itens: number[], foto)`, `apagarFotoSemUso(tx, id)`. Testes em `tests/fotos.test.ts` para cada um, incluindo foto compartilhada.
- [x] **3. Acervo.** Miniatura na lista; foto (escolher, trocar, tirar) e preço no formulário; excluir item limpa a foto sem uso.
- [x] **4. Importar fotos.** Rota `acervo/fotos`: vários arquivos, itens sugeridos, vários itens por foto, gravação foto a foto.
- [x] **5. Conferência.** Fluxo completo no navegador, suíte e build; recortes do catálogo em .zip fora do repositório.
