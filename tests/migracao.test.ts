import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { createClient } from "@libsql/client";
import { atualizarBanco } from "../src/app/migracao.ts";

const pasta = new URL("../src-tauri/migrations/", import.meta.url);
const ler = (f: string) => readFileSync(new URL(f, pasta), "utf8");

const sqls = { 8: ler("008_djs.sql"), 9: ler("009_fotos.sql"), 10: ler("010_orcamentos.sql") };

test("o app aplica as migrations novas uma vez só, sem perder dados", async () => {
  const c = createClient({ url: ":memory:" });
  for (const f of readdirSync(pasta).sort()) if (f < "008") await c.executeMultiple(ler(f));
  await c.executeMultiple(`INSERT INTO pessoas (nome, tipo) VALUES ('Ana', 'fixo');
    INSERT INTO usuarios (nome, login, senha_hash, salt) VALUES ('Cintia e Rafael', 'cr', 'x', 'x'), ('Amanda', 'amanda', 'x', 'x');`);
  await atualizarBanco(c, sqls);
  await atualizarBanco(c, sqls);
  assert.deepEqual((await c.execute("SELECT nome, dj FROM pessoas")).rows.map((r) => [r[0], r[1]]), [["Ana", 0]]);
  assert.deepEqual((await c.execute("SELECT login, agenda_rafael FROM usuarios ORDER BY id")).rows.map((r) => [r[0], r[1]]), [["cr", 1], ["amanda", 0]]);
  assert.deepEqual((await c.execute("SELECT versao FROM _migracoes")).rows.map((r) => r[0]), [8, 9, 10]);
  assert.equal((await c.execute("SELECT COUNT(*) FROM pacotes")).rows[0][0], 7);
});

test("banco que já está na 008 recebe só as seguintes, e o acervo continua igual", async () => {
  const c = createClient({ url: ":memory:" });
  for (const f of readdirSync(pasta).sort()) if (f < "009") await c.executeMultiple(ler(f));
  await c.execute("INSERT INTO equipamentos (categoria, nome, qtd_total) VALUES ('Lustre', 'Cristal', 5)");
  await atualizarBanco(c, sqls);
  assert.deepEqual((await c.execute("SELECT versao FROM _migracoes")).rows.map((r) => r[0]), [9, 10]);
  const r = (await c.execute("SELECT nome, qtd_total, foto_id, preco_centavos FROM equipamentos")).rows.map((r) => [r[0], r[1], r[2], r[3]]);
  assert.deepEqual(r.at(-1), ["Cristal", 5, null, null]);
});

test("dois computadores abrindo a versão nova ao mesmo tempo", async () => {
  const c = createClient({ url: ":memory:" });
  for (const f of readdirSync(pasta).sort()) if (f < "008") await c.executeMultiple(ler(f));
  // O outro computador aplica tudo entre a conferência e a gravação deste.
  let primeira = true;
  const este = Object.assign(Object.create(c), {
    execute: (s: string) => c.execute(s),
    batch: async (...a: Parameters<typeof c.batch>) => {
      if (primeira) {
        primeira = false;
        await atualizarBanco(c, sqls);
      }
      return c.batch(...a);
    },
  });
  await atualizarBanco(este, sqls);
  assert.deepEqual((await c.execute("SELECT versao FROM _migracoes")).rows.map((r) => r[0]), [8, 9, 10]);
});
