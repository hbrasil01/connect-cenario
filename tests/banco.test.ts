// Testa o adaptador do Turso com o cliente libSQL local (mesma API do servidor).
import { test } from "node:test";
import assert from "node:assert/strict";
import { createClient } from "@libsql/client";
import { adaptar, auditar, ehErroDeRede, vigiar } from "../src/app/banco.ts";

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

test("auditar: se o histórico falha, a alteração também não fica gravada", async () => {
  const b = adaptar(createClient({ url: ":memory:" }));
  await b.execute("CREATE TABLE pessoas (id INTEGER PRIMARY KEY, nome TEXT)"); // sem a tabela historico: o registro falha
  await assert.rejects(auditar(b, () => "Ana").execute("INSERT INTO pessoas (nome) VALUES ($1)", ["João"]), /historico/);
  assert.equal((await b.select<any[]>("SELECT * FROM pessoas")).length, 0);
});

test("erro de rede: sem internet e servidor fora contam; dado e configuração não", () => {
  assert.equal(ehErroDeRede(new TypeError("Failed to fetch")), true, "WebView2 sem internet");
  assert.equal(ehErroDeRede(new TypeError("fetch failed")), true, "Node sem internet");
  assert.equal(ehErroDeRede(new TypeError("Load failed")), true, "WebKit (Mac) sem internet");
  assert.equal(ehErroDeRede(new TypeError("The Internet connection appears to be offline.")), true, "WebKit (Mac) offline");
  assert.equal(ehErroDeRede(new Error("SERVER_ERROR: Server returned HTTP status 503")), true, "servidor fora");
  assert.equal(ehErroDeRede(new Error("SERVER_ERROR: Server returned HTTP status 404")), false, "URL errada é configuração");
  assert.equal(ehErroDeRede(new Error("SERVER_ERROR: Server returned HTTP status 401")), false, "token errado é configuração");
  assert.equal(ehErroDeRede(new Error("UNIQUE constraint failed: veiculos.placa")), false, "erro de dado");
  assert.equal(ehErroDeRede(new TypeError("x is not a function")), false, "bug de código não é rede");
});

test("vigiar: avisa queda de rede, limpa quando volta, e repassa o erro", async () => {
  const real = await banco();
  let online = true;
  let falhar = false;
  // Banco que falha como se a internet tivesse caído quando `falhar` = true.
  const instavel = {
    ...real,
    select: <T>(sql: string, p?: any[]) => (falhar ? Promise.reject(new TypeError("Failed to fetch")) : real.select<T>(sql, p)),
  };
  const b = vigiar(instavel, (ok) => (online = ok));

  falhar = true;
  await assert.rejects(b.select("SELECT 1"), /Failed to fetch/, "o erro continua chegando na tela");
  assert.equal(online, false, "caiu: aviso aparece");

  falhar = false;
  await b.select("SELECT 1");
  assert.equal(online, true, "voltou: aviso some");

  await assert.rejects(b.execute("INSERT INTO nao_existe VALUES (1)"));
  assert.equal(online, true, "erro de SQL não liga o aviso de internet");
});

test("histórico: registra quem criou, alterou e excluiu, com resumo legível", async () => {
  const cliente = createClient({ url: ":memory:" });
  const pasta = new URL("../src-tauri/migrations/", import.meta.url);
  const { readdirSync, readFileSync } = await import("node:fs");
  for (const f of readdirSync(pasta).sort()) await cliente.executeMultiple(readFileSync(new URL(f, pasta), "utf8"));
  let quem = "Amanda";
  const b = auditar(adaptar(cliente), () => quem);

  const { lastInsertId: id } = await b.execute("INSERT INTO veiculos (modelo, placa) VALUES ($1, $2)", ["HR", "ABC1D23"]);
  quem = "Cintia e Rafael";
  await b.execute("UPDATE veiculos SET modelo = $1, placa = $2 WHERE id = $3", ["HR Branca", "ABC1D23", id]);
  await b.transacao(async (tx) => {
    await tx.execute("DELETE FROM veiculos WHERE id = $1", [id]);
  });
  await b.execute("INSERT INTO historico (usuario, acao, tabela) VALUES ('x', 'criou', 'teste')"); // não audita a si mesma
  await b.execute("UPDATE veiculos SET modelo = 'nada' WHERE id = $1", [999]); // 0 linhas: não registra

  const h = await b.select<any[]>("SELECT usuario, acao, tabela, registro_id, detalhe FROM historico WHERE tabela = 'veiculos' ORDER BY id");
  assert.deepEqual(h, [
    { usuario: "Amanda", acao: "criou", tabela: "veiculos", registro_id: id, detalhe: "HR ABC1D23" },
    { usuario: "Cintia e Rafael", acao: "alterou", tabela: "veiculos", registro_id: id, detalhe: "HR Branca ABC1D23" },
    { usuario: "Cintia e Rafael", acao: "excluiu", tabela: "veiculos", registro_id: id, detalhe: "HR Branca ABC1D23" },
  ]);
});

test("histórico: dentro da transação desfeita, o registro também some", async () => {
  const cliente = createClient({ url: ":memory:" });
  const pasta = new URL("../src-tauri/migrations/", import.meta.url);
  const { readdirSync, readFileSync } = await import("node:fs");
  for (const f of readdirSync(pasta).sort()) await cliente.executeMultiple(readFileSync(new URL(f, pasta), "utf8"));
  const b = auditar(adaptar(cliente), () => "Amanda");
  await assert.rejects(
    b.transacao(async (tx) => {
      await tx.execute("INSERT INTO pessoas (nome, tipo) VALUES ($1, 'fixo')", ["João"]);
      throw new Error("conflito");
    }),
  );
  assert.equal((await b.select<any[]>("SELECT * FROM historico")).length, 0);
});

test("histórico de usuário nunca guarda hash nem salt", async () => {
  const cliente = createClient({ url: ":memory:" });
  const pasta = new URL("../src-tauri/migrations/", import.meta.url);
  const { readdirSync, readFileSync } = await import("node:fs");
  for (const f of readdirSync(pasta).sort()) await cliente.executeMultiple(readFileSync(new URL(f, pasta), "utf8"));
  const b = auditar(adaptar(cliente), () => "Amanda");
  await b.execute("INSERT INTO usuarios (nome, login, senha_hash, salt) VALUES ($1, $2, $3, $4)", ["Amanda", "amanda", "HASHSECRETO", "SALTSECRETO"]);
  const [h] = await b.select<any[]>("SELECT detalhe FROM historico");
  assert.equal(h.detalhe, "Amanda (login amanda)");
});
