import assert from "node:assert/strict";
import { test } from "node:test";
import { apagarRascunho, guardarRascunho, lerRascunho, listarRascunhos } from "../src/app/os/rascunho.ts";

// localStorage de mentira: os métodos ficam no protótipo, como no navegador, e os dados viram propriedades.
class Memoria {
  [k: string]: any;
  setItem(k: string, v: string) { this[k] = String(v); }
  getItem(k: string) { return this[k] ?? null; }
  removeItem(k: string) { delete this[k]; }
}

test("rascunhos: separados por usuário, mais recente primeiro, e um estragado não derruba a lista", () => {
  Object.defineProperty(globalThis, "localStorage", { value: new Memoria(), configurable: true, writable: true });
  const r = (chave: string, em: string) => ({ chave, em, cliente: "Ana", data_evento: "", base: "", dados: { x: 1 } });
  guardarRascunho(1, r("61", "2027-01-01T10:00:00Z"));
  guardarRascunho(1, r("nova-5", "2027-01-02T10:00:00Z"));
  guardarRascunho(12, r("7", "2027-01-03T10:00:00Z"));
  localStorage.setItem("rascunho-os:1:9", "{quebrado");
  assert.deepEqual(listarRascunhos(1).map((x) => x.chave), ["nova-5", "61"]);
  assert.deepEqual(lerRascunho(1, "61")?.dados, { x: 1 });
  assert.equal(lerRascunho(1, "7"), null, "rascunho de outro usuário");
  apagarRascunho(1, "61");
  assert.deepEqual(listarRascunhos(1).map((x) => x.chave), ["nova-5"]);
  assert.equal(listarRascunhos(12).length, 1);
});
