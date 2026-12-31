import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { createClient } from "@libsql/client";
import { adaptar } from "../src/app/banco.ts";
import { gravarFoto } from "../src/app/fotos/fotos-regras.ts";
import {
  empresasParaOs, excluirOrcamento, faltaParaPdf, gravarOrcamento, lerOrcamento, ligarOs, nomeArquivo, paginar, paraOs, soltarOs, totalEmpresa, valorSinal, valorSugerido, vencido,
  type Linha, type Orcamento, type Situacao,
} from "../src/app/orcamentos/orcamentos-regras.ts";

const linha = (l: Partial<Linha>): Linha => ({
  empresa: "cenario", equipamento_id: null, pacote_id: null, titulo: "X", descricao: null, qtd: 1, valor_centavos: null, incluso: false, foto_id: null, ...l });
const orc = (o: Partial<Orcamento> = {}): Orcamento => ({
  id: 0, cliente: "Ana", contato: null, local: null, data_evento: "2027-07-10", validade_dias: 7, frete_centavos: null, obs: null, os_id: null, ...o });
const sit: Situacao[] = [
  { empresa: "cenario", status: "rascunho", enviado_em: null, sinal_pct: 50 }, { empresa: "connect", status: "rascunho", enviado_em: null, sinal_pct: 30 }];

async function banco() {
  const c = createClient({ url: ":memory:" });
  const pasta = new URL("../src-tauri/migrations/", import.meta.url);
  for (const f of readdirSync(pasta).sort()) await c.executeMultiple(readFileSync(new URL(f, pasta), "utf8"));
  await c.executeMultiple("DELETE FROM equipamentos; INSERT INTO equipamentos (id, categoria, nome, qtd_total) VALUES (1, 'Lustre', 'Cristal', 5);");
  return adaptar(c);
}

test("total, sinal e preço sugerido", () => {
  const ls = [linha({ valor_centavos: 179000 }), linha({ valor_centavos: 325000 }), linha({ valor_centavos: 312000 }),
    linha({ valor_centavos: 999, incluso: true }), linha({}), linha({ empresa: "connect", valor_centavos: 590000 })];
  assert.equal(totalEmpresa(ls, "cenario", 80000), 896000);
  assert.equal(totalEmpresa(ls, "connect", 80000), 590000); // frete é só da Cenário
  assert.equal(valorSinal(896000, 50), 448000);
  assert.equal(valorSinal(333, 50), 167);
  assert.equal(valorSugerido(65000, 5), 325000);
  assert.equal(valorSugerido(0, 5), 0); // zero não é vazio
  assert.equal(valorSugerido(null, 5), null);
});

test("vencido conta do envio, passando pela virada do mês", () => {
  const s = { status: "enviado", enviado_em: "2027-01-28" };
  assert.equal(vencido(s, 7, "2027-02-04"), false);
  assert.equal(vencido(s, 7, "2027-02-05"), true);
  assert.equal(vencido({ ...s, status: "aprovado" }, 7, "2027-03-01"), false);
  assert.equal(vencido({ status: "enviado", enviado_em: null }, 7, "2027-03-01"), false);
});

test("o PDF não sai com valor faltando, sem data, sem item ou sem contato", () => {
  assert.deepEqual(faltaParaPdf(orc(), [linha({ valor_centavos: 0 }), linha({ incluso: true })], "cenario", "@x"), []);
  assert.match(faltaParaPdf(orc(), [linha({ titulo: "Altar" })], "cenario", "@x").join(), /Altar/);
  assert.equal(faltaParaPdf(orc({ data_evento: null }), [linha({ valor_centavos: 1 })], "connect", " ").length, 3);
  assert.equal(nomeArquivo(orc({ cliente: "Ana/Pedro" }), "Cenário"), "2027-07-10 Ana-Pedro - Cenário");
});

test("páginas: nada se perde e o total fica com o último item", () => {
  assert.deepEqual(paginar([100, 100], 200, 500, 600), [[0, 1]]);
  assert.deepEqual(paginar([100, 100, 100, 100], 200, 500, 600), [[0, 1, 2], [3]]); // caberiam os 4, mas não com o total
  assert.deepEqual(paginar([100, 100, 100, 100, 100, 100], 200, 500, 600), [[0, 1, 2, 3, 4], [5]]);
  assert.deepEqual(paginar([900, 100], 200, 500, 600), [[0], [1]]); // item maior que a folha fica sozinho
  assert.deepEqual(paginar(Array(40).fill(150), 300, 800, 950).flat(), [...Array(40).keys()]);
});

test("grava, relê na ordem, altera e exclui", async () => {
  const b = await banco();
  const ls = [linha({ titulo: "B", valor_centavos: 100, equipamento_id: 1, qtd: 2 }), linha({ titulo: "A", incluso: true, valor_centavos: 55 }),
    linha({ titulo: "Som", empresa: "connect", pacote_id: 1 })];
  const id = await b.transacao((tx) => gravarOrcamento(tx, orc({ frete_centavos: 800 }), sit, ls));
  const r = (await lerOrcamento(b, id))!;
  assert.deepEqual(r.linhas.map((l) => [l.titulo, l.valor_centavos, l.incluso]), [["B", 100, false], ["A", null, true], ["Som", null, false]]);
  assert.equal(r.o.frete_centavos, 800);
  await b.transacao((tx) => gravarOrcamento(tx, { ...r.o, cliente: "Bia" }, [{ ...sit[0], status: "enviado", enviado_em: "2027-01-01" }, sit[1]], [r.linhas[2], r.linhas[0]]));
  const r2 = (await lerOrcamento(b, id))!;
  assert.deepEqual([r2.o.cliente, r2.linhas.map((l) => l.titulo), r2.situacoes.find((s) => s.empresa === "cenario")?.status], ["Bia", ["Som", "B"], "enviado"]);
  await b.transacao((tx) => excluirOrcamento(tx, id));
  assert.equal(await lerOrcamento(b, id), null);
  await assert.rejects(b.transacao((tx) => gravarOrcamento(tx, r2.o, sit, ls)), /excluído em outro computador/);
  assert.deepEqual(await b.select("SELECT id FROM orcamento_linhas"), []);
  assert.ok((await b.transacao((tx) => gravarOrcamento(tx, orc(), sit, []))) > id); // número não se repete
});

test("a foto do orçamento sobrevive ao cadastro e some quando ninguém mais usa", async () => {
  const b = await banco();
  const fotos = async () => (await b.select<{ id: number }[]>("SELECT id FROM fotos ORDER BY id")).map((f) => f.id);
  const f1 = (await gravarFoto(b, [1], { jpeg: "1", mini: "1" }))!;
  const id = await gravarOrcamento(b, orc(), sit, [linha({ equipamento_id: 1, foto_id: f1 })]);
  const f2 = (await gravarFoto(b, [1], { jpeg: "2", mini: "2" }))!;
  assert.deepEqual(await fotos(), [f1, f2]); // o orçamento antigo ainda usa a primeira
  // Tela aberta antes da troca, em outro orçamento: a foto sumiu, usa a atual do item.
  const id2 = await gravarOrcamento(b, orc(), sit, [linha({ equipamento_id: 1, foto_id: 999 }), linha({ equipamento_id: 77, foto_id: 999 })]);
  assert.deepEqual((await lerOrcamento(b, id2))!.linhas.map((l) => [l.equipamento_id, l.foto_id]), [[1, f2], [null, null]]);
  await excluirOrcamento(b, id);
  assert.deepEqual(await fotos(), [f2]);
  const p = (await gravarFoto(b, [1], { jpeg: "p", mini: "p" }, "pacotes"))!;
  assert.deepEqual(await fotos(), [f2, p]);
  await gravarFoto(b, [1], null, "pacotes");
  assert.deepEqual(await fotos(), [f2]);
});

test("para a OS: soma itens iguais, o resto vira texto, só das empresas escolhidas", () => {
  const ls = [linha({ equipamento_id: 1, qtd: 2 }), linha({ equipamento_id: 1, qtd: 3 }), linha({ titulo: "Flores", qtd: 4 }),
    linha({ empresa: "connect", equipamento_id: 1, qtd: 1 }), linha({ empresa: "connect", pacote_id: 1, titulo: "Som" })];
  const c = paraOs(ls, ["cenario"]);
  assert.deepEqual([[...c.itens], c.obs], [[[1, 5]], "4 × Flores"]);
  const d = paraOs(ls, ["cenario", "connect"]);
  assert.deepEqual([[...d.itens], d.obs], [[[1, 6]], "4 × Flores\nSom"]);
  const ids = (s: Situacao[], os: number | null) => empresasParaOs(s, ls, os).map((e) => e.id);
  assert.deepEqual(ids(sit, null), ["cenario", "connect"]);
  assert.deepEqual(ids([{ ...sit[0], status: "aprovado" }, sit[1]], 9), ["connect"]);
  assert.deepEqual(ids([{ ...sit[0], status: "aprovado" }, { ...sit[1], status: "recusado" }], null), ["cenario"]); // aprovado à mão, sem OS
});

test("liga à OS uma vez só, e excluir a OS solta o orçamento", async () => {
  const b = await banco();
  const novaOs = async () => (await b.execute("INSERT INTO os (cliente, data_evento) VALUES ('Ana', '2027-07-10')")).lastInsertId;
  const id = await gravarOrcamento(b, orc(), sit, [linha({}), linha({ empresa: "connect" })]);
  const [os1, os2] = [await novaOs(), await novaOs()];
  await ligarOs(b, id, ["cenario"], os1);
  const status = async () => Object.fromEntries((await lerOrcamento(b, id))!.situacoes.map((s) => [s.empresa, s.status]));
  assert.deepEqual([(await lerOrcamento(b, id))!.o.os_id, await status()], [os1, { cenario: "aprovado", connect: "rascunho" }]);
  await assert.rejects(ligarOs(b, id, ["connect"], os2), /já virou a OS/);
  await assert.rejects(ligarOs(b, id, ["cenario"], os1), /já foi adicionada/);
  await ligarOs(b, id, ["connect"], os1);
  assert.equal((await status())["connect"], "aprovado");
  await soltarOs(b, os1);
  assert.equal((await lerOrcamento(b, id))!.o.os_id, null);
  await ligarOs(b, id, ["cenario"], os2); // pode criar de novo
  await ligarOs(b, 999, ["cenario"], os2); // orçamento excluído: não atrapalha a OS
});
