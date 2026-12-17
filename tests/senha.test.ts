import { test } from "node:test";
import assert from "node:assert/strict";
import { conferirSenha, gerarHash, problemaSenha } from "../src/app/senha.ts";

test("senha certa confere, errada não", async () => {
  const { salt, hash } = await gerarHash("connect2027");
  assert.equal(await conferirSenha("connect2027", salt, hash), true);
  assert.equal(await conferirSenha("connect2028", salt, hash), false);
  assert.equal(await conferirSenha("", salt, hash), false);
});

test("mesma senha gera hashes diferentes (salt aleatório) e nunca guarda a senha", async () => {
  const a = await gerarHash("igual123");
  const b = await gerarHash("igual123");
  assert.notEqual(a.salt, b.salt);
  assert.notEqual(a.hash, b.hash);
  assert.ok(!a.hash.includes("igual123"));
  assert.match(a.hash, /^[0-9a-f]{64}$/);
});

test("regra mínima de senha", () => {
  assert.notEqual(problemaSenha("12345"), "");
  assert.equal(problemaSenha("123456"), "");
});
