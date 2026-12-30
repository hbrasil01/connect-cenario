// Testa as regras de conflito contra o SQL real do app e as migrations reais.
// Rodar: node --test tests/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import {
  conflitosDaOs,
  diaDoEvento,
  ITEM_LIVRE_SQL,
  ordemAcervo,
  PESSOAS_OCUPADAS_SQL,
  periodoOs,
  RAFAEL_OCUPADO_SQL,
  RESERVAS_DO_ITEM_SQL,
  VEICULOS_OCUPADOS_SQL,
} from "../src/app/regras.ts";

const migrations = new URL("../src-tauri/migrations/", import.meta.url);

function banco() {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  for (const f of readdirSync(migrations).sort()) db.exec(readFileSync(new URL(f, migrations), "utf8"));
  db.exec(`
    INSERT INTO equipamentos (id, categoria, nome, qtd_total, marca) VALUES
      (1, 'Lustre', 'Gota', 3, 'cenario'), (2, 'Gerador', 'Toyama 50kVA', 1, 'connect');
    INSERT INTO pessoas (id, nome, tipo) VALUES (1, 'João', 'fixo'), (2, 'Maria', 'freelancer');
    INSERT INTO veiculos (id, modelo) VALUES (1, 'Hilux'), (2, 'HR');

    -- OS 10 (Cenário): sáb 20/12 saída 08:00, desmontagem dom 21/12 (ocupa até 23:59). 2 lustres, Maria na equipe, HR com João.
    INSERT INTO os (id, cliente, data_evento, hora_saida, data_desmontagem, marca)
      VALUES (10, 'Ana', '2026-12-20', '08:00', '2026-12-21', 'cenario');
    INSERT INTO os_itens (os_id, equipamento_id, qtd) VALUES (10, 1, 2);
    INSERT INTO os_equipe (os_id, pessoa_id) VALUES (10, 2);
    INSERT INTO os_veiculos (os_id, veiculo_id, motorista_id) VALUES (10, 2, 1);

    -- OS 11 (Connect): mesmo sábado, sem horário nem retorno (dia inteiro). Gerador, Hilux, Rafael.
    INSERT INTO os (id, cliente, data_evento, marca, dj_rafael) VALUES (11, 'Bia', '2026-12-20', 'connect', 1);
    INSERT INTO os_itens (os_id, equipamento_id, qtd) VALUES (11, 2, 1);
    INSERT INTO os_veiculos (os_id, veiculo_id) VALUES (11, 1);

    -- OS 12: já voltou; não ocupa nada.
    INSERT INTO os (id, cliente, data_evento, status, marca, dj_rafael) VALUES (12, 'Caio', '2026-12-20', 'voltou', 'connect', 1);
    INSERT INTO os_itens (os_id, equipamento_id, qtd) VALUES (12, 2, 1);
  `);
  return db;
}

// O plugin usa $1, $2…; o node:sqlite liga parâmetros por nome sem o prefixo.
const rodar = (db: DatabaseSync, sql: string, ...p: (string | number)[]) =>
  db.prepare(sql).all(Object.fromEntries(p.map((v, i) => [String(i + 1), v]))) as any[];

const livre = (db: DatabaseSync, osId: number, ini: string, fim: string, item: number, agora = "2026-12-01T00:00") =>
  rodar(db, ITEM_LIVRE_SQL, osId, ini, fim, agora).find((r) => r.id === item)?.disponivel;

const sem = { data_montagem: "", data_desmontagem: "" };

test("período da OS no formulário bate com o do SQL", () => {
  assert.deepEqual(periodoOs({ ...sem, data_evento: "2026-12-20", hora_saida: "08:00", data_desmontagem: "2026-12-21" }), {
    inicio: "2026-12-20T08:00",
    fim: "2026-12-21T23:59",
  });
  assert.deepEqual(periodoOs({ ...sem, data_evento: "2026-12-20", hora_saida: "" }), {
    inicio: "2026-12-20T00:00",
    fim: "2026-12-20T23:59",
  });
  assert.deepEqual(
    periodoOs({ data_evento: "2026-12-20", data_montagem: "2026-12-19", data_desmontagem: "2026-12-21", hora_saida: "09:00" }),
    { inicio: "2026-12-19T09:00", fim: "2026-12-21T23:59" },
    "montagem na véspera e desmontagem no dia seguinte",
  );
});

test("montagem na véspera ocupa o material desde a véspera; desmontagem segura até o fim do dia", () => {
  const db = banco();
  // OS 20: casamento sáb 26/12, montagem sex 25/12 às 09:00, desmontagem dom 27/12. 1 lustre.
  db.exec(`INSERT INTO os (id, cliente, data_evento, data_montagem, data_desmontagem, hora_saida, marca)
           VALUES (20, 'Dani', '2026-12-26', '2026-12-25', '2026-12-27', '09:00', 'cenario');
           INSERT INTO os_itens (os_id, equipamento_id, qtd) VALUES (20, 1, 1);`);
  assert.equal(livre(db, 0, "2026-12-25T10:00", "2026-12-25T20:00", 1), 2, "sexta (montagem) já ocupado");
  assert.equal(livre(db, 0, "2026-12-25T07:00", "2026-12-25T08:59", 1), 3, "sexta antes da saída: livre");
  assert.equal(livre(db, 0, "2026-12-27T20:00", "2026-12-27T22:00", 1), 2, "domingo (desmontagem) ainda ocupado");
  assert.equal(livre(db, 0, "2026-12-28T08:00", "2026-12-28T18:00", 1), 3, "segunda: livre");
});

test("estoque: não sai mais do que tem no período", () => {
  const db = banco();
  assert.equal(livre(db, 0, "2026-12-20T10:00", "2026-12-20T23:00", 1), 1, "3 lustres - 2 da OS 10");
  assert.equal(livre(db, 0, "2026-12-21T02:00", "2026-12-21T05:00", 1), 1, "domingo de madrugada: desmontagem, ainda ocupado");
  assert.equal(livre(db, 0, "2026-12-21T14:00", "2026-12-21T23:00", 1), 1, "domingo à tarde: ainda é o dia da desmontagem");
  assert.equal(livre(db, 0, "2026-12-22T08:00", "2026-12-22T18:00", 1), 3, "segunda: livre");
  assert.equal(livre(db, 0, "2026-12-20T00:00", "2026-12-20T07:59", 1), 3, "antes da saída das 08:00");
  assert.equal(livre(db, 10, "2026-12-20T08:00", "2026-12-21T23:59", 1), 3, "a OS não conta contra si mesma");
  assert.equal(livre(db, 0, "2026-12-20T10:00", "2026-12-20T23:00", 2), 0, "acervo único: o item da Connect aparece junto");
});

test("gerador: um só, não aluga em dobro", () => {
  const db = banco();
  assert.equal(livre(db, 0, "2026-12-20T18:00", "2026-12-20T23:00", 2), 0, "OS 11 já usa o único gerador");
  assert.equal(livre(db, 0, "2026-12-22T18:00", "2026-12-22T23:00", 2), 1, "outro dia: livre");
});

test("OS que voltou libera tudo", () => {
  const db = banco();
  db.exec("UPDATE os SET status = 'voltou' WHERE id = 11");
  assert.equal(livre(db, 0, "2026-12-20T18:00", "2026-12-20T23:00", 2), 1);
  assert.deepEqual(rodar(db, RAFAEL_OCUPADO_SQL, 0, "2026-12-20T18:00", "2026-12-20T23:00"), []);
});

test("DJ Rafael: não toca em dois eventos que se cruzam", () => {
  const db = banco();
  const r = rodar(db, RAFAEL_OCUPADO_SQL, 0, "2026-12-20T19:00", "2026-12-21T02:00");
  assert.deepEqual(r.map((x) => x.os_id), [11], "OS 12 voltou, só a 11 conflita");
  assert.deepEqual(rodar(db, RAFAEL_OCUPADO_SQL, 11, "2026-12-20T00:00", "2026-12-20T23:59"), [], "a própria OS não conflita");
  assert.deepEqual(rodar(db, RAFAEL_OCUPADO_SQL, 0, "2026-12-21T12:00", "2026-12-21T18:00"), [], "domingo livre");
});

test("DJ: bloqueia só no dia do evento, não na montagem nem na desmontagem", async () => {
  const db = banco();
  // OS 20: monta dia 8, evento dia 10, desmonta dia 12. Rafael e João (DJ) tocam; Maria é da equipe.
  db.exec(`INSERT INTO os (id, cliente, data_evento, data_montagem, data_desmontagem, hora_saida, dj_rafael)
      VALUES (20, 'Duda', '2027-02-10', '2027-02-08', '2027-02-12', '14:00', 1);
    INSERT INTO os_equipe (os_id, pessoa_id, funcao) VALUES (20, 1, 'DJ'), (20, 2, 'Montagem');`);
  const ocupados = (dia: string) => {
    const { inicio, fim } = diaDoEvento(dia);
    return [rodar(db, RAFAEL_OCUPADO_SQL, 0, inicio, fim).length, rodar(db, PESSOAS_OCUPADAS_SQL, 0, inicio, fim).map((x) => x.id).sort()];
  };
  assert.deepEqual(ocupados("2027-02-08"), [0, [2]], "montagem: DJs livres, equipe não");
  assert.deepEqual(ocupados("2027-02-10"), [1, [1, 2]], "dia do evento: todos ocupados");
  assert.deepEqual(ocupados("2027-02-12"), [0, [2]], "desmontagem: DJs livres");
  // OS 21 monta no dia em que a 20 toca, mas o evento é no dia 11: o DJ pode; no dia 10, não.
  db.exec(`INSERT INTO os (id, cliente, data_evento, data_montagem, dj_rafael) VALUES (21, 'Eva', '2027-02-11', '2027-02-10', 1);
    INSERT INTO os_equipe (os_id, pessoa_id, funcao) VALUES (21, 1, 'DJ');`);
  const tx = { select: async (sql: string, p: any[] = []) => rodar(db, sql, ...p) as any };
  assert.deepEqual(await conflitosDaOs(tx, 21, "2026-12-01T00:00"), []);
  db.exec("UPDATE os SET data_evento = '2027-02-10' WHERE id = 21");
  assert.deepEqual(await conflitosDaOs(tx, 21, "2026-12-01T00:00"), ["João já está em OS nº 20 (Duda)", "DJ Rafael Justen já toca em OS nº 20 (Duda)"]);
});

test("pessoas: equipe e motorista contam, nas duas empresas", () => {
  const db = banco();
  const ids = rodar(db, PESSOAS_OCUPADAS_SQL, 0, "2026-12-20T20:00", "2026-12-20T23:00").map((x) => x.id).sort();
  assert.deepEqual(ids, [1, 2], "João (motorista da OS 10) e Maria (equipe da OS 10)");
  assert.deepEqual(rodar(db, PESSOAS_OCUPADAS_SQL, 10, "2026-12-20T20:00", "2026-12-20T23:00"), [], "excluindo a própria OS");
});

test("veículos: não vai a dois eventos ao mesmo tempo", () => {
  const db = banco();
  const ids = rodar(db, VEICULOS_OCUPADOS_SQL, 0, "2026-12-20T12:00", "2026-12-20T13:00").map((x) => x.id).sort();
  assert.deepEqual(ids, [1, 2], "Hilux (OS 11, Connect) e HR (OS 10, Cenário)");
});

test("reservas do item: lista OS não devolvidas com período", () => {
  const db = banco();
  const r = rodar(db, RESERVAS_DO_ITEM_SQL, 2);
  assert.deepEqual(r.map((x) => [x.id, x.inicio, x.fim]), [[11, "2026-12-20T00:00", "2026-12-20T23:59"]], "OS 12 voltou, fica de fora");
});

test("OS vencida que não voltou segura o material até alguém marcar", () => {
  const db = banco();
  const janeiro = ["2027-01-10T00:00", "2027-01-10T23:59", 2] as const;
  assert.equal(livre(db, 0, ...janeiro, "2026-12-20T12:00"), 1, "OS 11 ainda no prazo: outra data fica livre");
  assert.equal(livre(db, 0, ...janeiro, "2026-12-21T08:00"), 0, "OS 11 venceu e não voltou");
  assert.equal(livre(db, 11, ...janeiro, "2026-12-21T08:00"), 1, "não conta contra si mesma");
  db.exec("UPDATE os SET status = 'voltou' WHERE id = 11");
  assert.equal(livre(db, 0, ...janeiro, "2026-12-21T08:00"), 1, "marcou voltou: liberou");
});

test("conflitosDaOs: aponta o que está em outra OS, e onde", async () => {
  const db = banco();
  const tx = { select: async (sql: string, p: any[] = []) => rodar(db, sql, ...p) as any };
  const hora = "2026-12-01T00:00";
  assert.deepEqual(await conflitosDaOs(tx, 11, hora), [], "OS 12 voltou, não conflita");
  assert.deepEqual(await conflitosDaOs(tx, 12, hora), [
    "Toyama 50kVA: pedido 1, livre 0 — está em OS nº 11 (Bia)",
    "DJ Rafael Justen já toca em OS nº 11 (Bia)",
  ], "reabrir a OS 12 poria o gerador e o Rafael em dois lugares");
  db.exec("INSERT INTO os_veiculos (os_id, veiculo_id, motorista_id) VALUES (12, 1, 1)");
  assert.deepEqual((await conflitosDaOs(tx, 12, hora)).slice(1, 3), ["Hilux já está em OS nº 11 (Bia)", "João já está em OS nº 10 (Ana)"]);
});

test("material na ordem do acervo: categoria, tipo, modelo e tamanho", () => {
  const i = (categoria: string, nome: string, modelo: string | null = null, tamanho: string | null = null) => ({ categoria, nome, modelo, tamanho });
  const certo = [i("Átrio", "Vaso"), i("Lustre", "Gota", null, "80 cm"), i("Lustre", "Gota", null, "100 cm"), i("som", "Cabo"), i("Som", "Caixa"), i("Som", "Caixa", "EV"), i("Som", "Caixa", "JBL")];
  assert.deepEqual([...certo].reverse().sort(ordemAcervo).map((x) => Object.values(x).join()), certo.map((x) => Object.values(x).join()));
});
