// Testa o adaptador do Turso com o cliente libSQL local (mesma API do servidor).
import { test } from "node:test";
import assert from "node:assert/strict";
import { createClient } from "@libsql/client";
import { adaptar } from "../src/app/banco.ts";

async function banco() {
  const b = adaptar(createClient({ url: ":memory:" }));
  await b.execute("CREATE TABLE t (id INTEGER PRIMARY KEY, nome TEXT, qtd INTEGER)");
  return b;
}

test("execute com $1, $2 e lastInsertId", async () => {
  const b = await banco();
  const r = await b.execute("INSERT INTO t (nome, qtd) VALUES ($1, $2)", ["Lustre", 3]);
  assert.equal(r.lastInsertId, 1);
  assert.equal(r.rowsAffected, 1);
});

test("select devolve objetos simples, números como number, null como null", async () => {
  const b = await banco();
  await b.execute("INSERT INTO t (nome, qtd) VALUES ($1, $2), ($3, $4)", ["A", 1, null, 2]);
  const linhas = await b.select<any[]>("SELECT id, nome, qtd FROM t WHERE qtd >= $1 ORDER BY id", [1]);
  assert.deepEqual(linhas, [
    { id: 1, nome: "A", qtd: 1 },
    { id: 2, nome: null, qtd: 2 },
  ]);
  assert.deepEqual({ ...linhas[0] }, { id: 1, nome: "A", qtd: 1 }, "espalhar não traz índices numéricos");
});

test("parâmetro repetido ($1 duas vezes) liga o mesmo valor", async () => {
  const b = await banco();
  await b.execute("INSERT INTO t (nome, qtd) VALUES ($1, $2)", ["x", 5]);
  const [r] = await b.select<any[]>("SELECT $1 + qtd AS a, $1 AS b FROM t", [10]);
  assert.deepEqual(r, { a: 15, b: 10 });
});

test("transação: grava tudo quando dá certo", async () => {
  const b = await banco();
  await b.transacao(async (tx) => {
    await tx.execute("INSERT INTO t (nome) VALUES ($1)", ["um"]);
    await tx.execute("INSERT INTO t (nome) VALUES ($1)", ["dois"]);
  });
  assert.equal((await b.select<any[]>("SELECT * FROM t")).length, 2);
});

test("transação: desfaz tudo quando dá erro no meio (OS não fica pela metade)", async () => {
  const b = await banco();
  await assert.rejects(
    b.transacao(async (tx) => {
      await tx.execute("INSERT INTO t (nome) VALUES ($1)", ["um"]);
      throw new Error("conflito");
    }),
    /conflito/,
  );
  assert.equal((await b.select<any[]>("SELECT * FROM t")).length, 0);
});
