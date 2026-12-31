import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { createClient } from "@libsql/client";
import { adaptar } from "../src/app/banco.ts";
import { apagarFotoSemUso, cadastrarComFoto, gravarFoto, itemDoArquivo, semRepetir, sugerirItens, tamanhoReduzido } from "../src/app/fotos/fotos-regras.ts";

test("reduz mantendo a proporção e nunca aumenta", () => {
  assert.deepEqual(tamanhoReduzido(4000, 3000, 1000), { largura: 1000, altura: 750 });
  assert.deepEqual(tamanhoReduzido(3000, 4000, 1000), { largura: 750, altura: 1000 });
  assert.deepEqual(tamanhoReduzido(300, 200, 1000), { largura: 300, altura: 200 });
  assert.deepEqual(tamanhoReduzido(9000, 2, 1000), { largura: 1000, altura: 1 });
});

test("sugere o item pelo nome do arquivo", () => {
  const i = (id: number, categoria: string, nome: string, cor = "") => ({ id, categoria, nome, modelo: null, cor, tamanho: null });
  const acervo = [
    i(1, "Lustres", "Cúpula Bárbara", "Verde"), i(2, "Lustres", "Cúpula Bárbara", "Azul"),
    i(3, "Lustres", "Lustre de Cristal"), i(4, "Lustres", "Cúpula Lírio"), i(5, "Som", "Caixa JBL"),
    ...Array.from({ length: 12 }, (_, n) => i(10 + n, "Lustres", `Peça${n}`)),
  ];
  assert.deepEqual(sugerirItens("Cúpulas Bárbara.jpg", acervo), [1, 2]); // todas as cores
  assert.deepEqual(sugerirItens("cupula barbara azul.png", acervo), [2]);
  assert.deepEqual(sugerirItens("Lustres de Cristal.jpg", acervo), [3]);
  assert.deepEqual(sugerirItens("IMG_4821.HEIC", acervo), []);
  assert.deepEqual(sugerirItens("Lustre.jpg", acervo), []); // genérico demais
  assert.deepEqual(sugerirItens("Cúpulas Bárbara.jpg", []), []);
});

test("peça parecida não é a mesma peça, e duas fotos não disputam o mesmo item", () => {
  const acervo = [{ id: 1, categoria: "Altar", nome: "Altar com carpete", tamanho: "4 m de diâmetro" }, { id: 2, categoria: "Lustres", nome: "Cúpula Bárbara" },
    { id: 3, categoria: "Lustres", nome: "Lustre de Cristal", tamanho: "15 braços" }];
  assert.deepEqual(sugerirItens("Cúpula Duo.jpg", acervo), []);
  assert.deepEqual(sugerirItens("Cúpula Bárbara.jpg", acervo), [2]);
  const fotos = ["Altar com carpete 2,30m.jpg", "Altar com carpete 4m.jpg", "Altar para cerimônia com carpete.jpg", "Lustre de Ferro Braços.jpg", "Lustre de Cristal 15 braços.jpg"]
    .map((arquivo) => ({ arquivo, itens: sugerirItens(arquivo, acervo) }));
  assert.deepEqual(semRepetir(fotos, acervo), [[], [1], [], [], [3]]);
});

test("foto compartilhada só é apagada quando ninguém mais usa", async () => {
  const c = createClient({ url: ":memory:" });
  const pasta = new URL("../src-tauri/migrations/", import.meta.url);
  for (const f of readdirSync(pasta).sort()) await c.executeMultiple(readFileSync(new URL(f, pasta), "utf8"));
  await c.executeMultiple("DELETE FROM equipamentos; INSERT INTO equipamentos (id, categoria, nome, qtd_total) VALUES (1, 'L', 'A', 1), (2, 'L', 'B', 1);");
  const conn = adaptar(c);
  const fotos = async () => (await conn.select<{ id: number }[]>("SELECT id FROM fotos ORDER BY id")).map((f) => f.id);
  const de = async (id: number) => (await conn.select<{ foto_id: number | null }[]>("SELECT foto_id FROM equipamentos WHERE id = $1", [id]))[0].foto_id;
  const a = await gravarFoto(conn, [1, 2], { jpeg: "a", mini: "a" });
  assert.deepEqual([await de(1), await de(2)], [a, a]);
  const b = await gravarFoto(conn, [1], { jpeg: "b", mini: "b" });
  assert.deepEqual([await de(1), await de(2), await fotos()], [b, a, [a, b]]);
  await gravarFoto(conn, [2], null);
  assert.deepEqual([await de(2), await fotos()], [null, [b]]);
  await apagarFotoSemUso(conn, b); // ainda em uso
  assert.deepEqual(await fotos(), [b]);
  await gravarFoto(conn, [99], { jpeg: "c", mini: "c" }); // item excluído em outro computador
  assert.deepEqual(await fotos(), [b]);
  // O número de uma foto apagada nunca volta: as telas guardam a miniatura por número.
  await gravarFoto(conn, [1], null);
  const d = await gravarFoto(conn, [1], { jpeg: "d", mini: "d" });
  assert.ok(d! > b!, `${d} deveria ser maior que ${b}`);
});

test("cadastro sugerido pelo nome do arquivo segue as categorias do Acervo", () => {
  const f = (arquivo: string, itens: { id: number; categoria: string; nome: string }[] = []) => {
    const { categoria, nome, tamanho } = itemDoArquivo(arquivo, itens);
    return [categoria, nome, tamanho];
  };
  assert.deepEqual(f("Lustre de Bambu Guaraci 60x70.jpg"), ["Lustre", "Lustre de Bambu Guaraci", "60x70"]);
  assert.deepEqual(f("Altar com carpete 2,30m.jpg"), ["Cerimônia", "Altar com carpete", "2,30m"]);
  assert.deepEqual(f("Lustre de Cristal 15 braços.jpg".normalize("NFD")), ["Lustre", "Lustre de Cristal", "15 braços"]);
  assert.deepEqual(f("Lustre de Rattan Ayra G.jpg"), ["Lustre", "Lustre de Rattan Ayra", "G"]);
  assert.deepEqual(f("Pendente Marroquino 03.jpg"), ["Pendente", "Pendente Marroquino 03", ""]);
  assert.deepEqual(f("Gamela.jpg"), ["Decoração", "Gamela", ""]);
  const acervo = [{ id: 1, categoria: "Lustres", nome: "Cúpula Lírio" }, { id: 2, categoria: "Lustres", nome: "Lustre Sky" }];
  assert.equal(f("Cúpula Duo.jpg", acervo)[0], "Lustres"); // onde já estão as cúpulas
  assert.equal(f("Lustre Wave.jpg", acervo)[0], "Lustres");
});

test("cadastra com foto e não repete a peça", async () => {
  const c = createClient({ url: ":memory:" });
  const pasta = new URL("../src-tauri/migrations/", import.meta.url);
  for (const f of readdirSync(pasta).sort()) await c.executeMultiple(readFileSync(new URL(f, pasta), "utf8"));
  await c.executeMultiple("DELETE FROM equipamentos;");
  const conn = adaptar(c);
  const n = { categoria: "Lustre", nome: " Lustre Guaraci ", tamanho: "60x70", qtd: null };
  await cadastrarComFoto(conn, n, { jpeg: "a", mini: "a" });
  await cadastrarComFoto(conn, { ...n, qtd: 9 }, { jpeg: "b", mini: "b" }); // de novo: só troca a foto
  await cadastrarComFoto(conn, { ...n, tamanho: "", qtd: 2 }, { jpeg: "c", mini: "c" });
  assert.deepEqual((await conn.select<any[]>("SELECT e.nome, e.tamanho, e.qtd_total AS q, f.jpeg FROM equipamentos e JOIN fotos f ON f.id = e.foto_id ORDER BY e.id"))
    .map((r) => [r.nome, r.tamanho, r.q, r.jpeg]), [["Lustre Guaraci", "60x70", 0, "b"], ["Lustre Guaraci", null, 2, "c"]]);
  assert.equal((await conn.select("SELECT id FROM fotos")).length, 2);
});
