import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { createClient } from "@libsql/client";
import { atualizarBanco } from "../src/app/migracao.ts";

const pasta = new URL("../src-tauri/migrations/", import.meta.url);
const ler = (f: string) => readFileSync(new URL(f, pasta), "utf8");

test("o app aplica a 008 uma vez só, sem perder dados", async () => {
  const c = createClient({ url: ":memory:" });
  for (const f of readdirSync(pasta).sort()) if (f < "008") await c.executeMultiple(ler(f));
  await c.executeMultiple(`INSERT INTO pessoas (nome, tipo) VALUES ('Ana', 'fixo');
    INSERT INTO usuarios (nome, login, senha_hash, salt) VALUES ('Cintia e Rafael', 'cr', 'x', 'x'), ('Amanda', 'amanda', 'x', 'x');`);
  await atualizarBanco(c, ler("008_djs.sql"));
  await atualizarBanco(c, ler("008_djs.sql"));
  assert.deepEqual((await c.execute("SELECT nome, dj FROM pessoas")).rows.map((r) => [r[0], r[1]]), [["Ana", 0]]);
  assert.deepEqual((await c.execute("SELECT login, agenda_rafael FROM usuarios ORDER BY id")).rows.map((r) => [r[0], r[1]]), [["cr", 1], ["amanda", 0]]);
  assert.deepEqual((await c.execute("SELECT versao FROM _migracoes")).rows.map((r) => r[0]), [8]);
});
