import assert from "node:assert/strict";
import { test } from "node:test";
import { diasDoMes, somarMes } from "../src/app/calendario/mes.ts";

test("calendário: semanas completas de domingo a sábado", () => {
  const jan = diasDoMes("2027-01"); // 1º de janeiro de 2027 é sexta
  assert.deepEqual([jan[0], jan[5], jan.at(-1), jan.length], ["2026-12-27", "2027-01-01", "2027-02-06", 42]);
  const fev = diasDoMes("2026-02"); // começa no domingo e tem 28 dias: 4 semanas exatas
  assert.deepEqual([fev[0], fev.at(-1), fev.length], ["2026-02-01", "2026-02-28", 28]);
  assert.ok(diasDoMes("2028-02").includes("2028-02-29"), "ano bissexto");
});

test("calendário: troca de mês vira o ano", () => {
  assert.equal(somarMes("2026-12", 1), "2027-01");
  assert.equal(somarMes("2027-01", -1), "2026-12");
});
