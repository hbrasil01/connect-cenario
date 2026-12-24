import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import vm from "node:vm";

const codigo = readFileSync(new URL("../google-agenda/Codigo.gs", import.meta.url), "utf8");
const dia = (n: number) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);

// Imita os serviços do Google Apps Script que o script usa.
function google(os: any[]) {
  const estado = { os, status: 200, eventos: [] as any[], gatilhos: [] as string[], pedidos: [] as any[] };
  const props = new Map([["TURSO_URL", "libsql://banco.exemplo"], ["TURSO_TOKEN", "chave"]]);
  const criar = (titulo: string, inicio: Date, diaInteiro: boolean, x: any) => {
    const tags = new Map<string, string>();
    const e: any = {
      titulo, inicio, diaInteiro, local: x.location, descricao: x.description,
      getTag: (k: string) => tags.get(k) ?? null, setTag: (k: string, v: string) => tags.set(k, v),
      getTitle: () => e.titulo, getLocation: () => e.local, isAllDayEvent: () => e.diaInteiro,
      getStartTime: () => e.inicio, getAllDayStartDate: () => e.inicio,
      deleteEvent: () => (estado.eventos = estado.eventos.filter((y) => y !== e)),
    };
    estado.eventos.push(e);
    return e;
  };
  const agenda = {
    getId: () => "agenda1", getEvents: () => [...estado.eventos],
    createAllDayEvent: (t: string, i: Date, x: any) => criar(t, i, true, x),
    createEvent: (t: string, i: Date, _f: Date, x: any) => criar(t, i, false, x),
  };
  const ctx: any = vm.createContext({
    console: { log() {} }, Date,
    LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) },
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k: string) => props.get(k) ?? null, setProperty: (k: string, v: string) => props.set(k, v) }) },
    CalendarApp: { createCalendar: () => agenda, getCalendarById: () => agenda },
    ScriptApp: {
      getProjectTriggers: () => estado.gatilhos.map((g) => ({ getHandlerFunction: () => g })),
      deleteTrigger: () => estado.gatilhos.pop(),
      newTrigger: (f: string) => ({ timeBased: () => ({ everyMinutes: () => ({ create: () => estado.gatilhos.push(f) }) }) }),
    },
    Utilities: {
      sleep() {}, formatDate: (d: Date) => d.toISOString().slice(0, 10),
      parseDate: (s: string) => new Date(s.replace(" ", "T") + ":00-03:00"),
    },
    UrlFetchApp: {
      fetch: (url: string, o: any) => {
        estado.pedidos.push({ url, ...o });
        const nomes = ["id", "cliente", "local", "data_evento", "hora_evento", "data_montagem", "data_desmontagem"];
        const rows = estado.os.map((x) => nomes.map((n) => (x[n] == null ? { type: "null" } : { type: n === "id" ? "integer" : "text", value: String(x[n]) })));
        return {
          getResponseCode: () => estado.status,
          getContentText: () => JSON.stringify({ results: [{ type: "ok", response: { type: "execute", result: { cols: nomes.map((name) => ({ name })), rows } } }] }),
        };
      },
    },
  });
  vm.runInContext(codigo, ctx);
  return { estado, configurar: () => ctx.configurar(), sincronizar: () => ctx.sincronizar() };
}

const ana = { id: 1, cliente: "Ana", local: "Fazenda", data_evento: dia(10), hora_evento: "19:00", data_montagem: dia(9), data_desmontagem: null };
const bia = { id: 2, cliente: "Bia", local: null, data_evento: dia(20), hora_evento: null, data_montagem: null, data_desmontagem: null };

test("Google Agenda: OS nova entra uma vez só, com o horário de Brasília", () => {
  const g = google([ana, bia]);
  g.configurar();
  g.configurar();
  g.sincronizar();
  assert.deepEqual(g.estado.eventos.map((e) => [e.titulo, e.local, e.diaInteiro]), [["Ana · OS nº 1", "Fazenda", false], ["Bia · OS nº 2", "", true]]);
  assert.equal(g.estado.eventos[0].inicio.toISOString(), `${dia(10)}T22:00:00.000Z`);
  assert.deepEqual(g.estado.gatilhos, ["sincronizar"], "não duplica o agendamento");
  assert.equal(g.estado.pedidos[0].url, "https://banco.exemplo/v2/pipeline");
});

test("Google Agenda: acompanha mudança e exclusão, e desfaz edição feita no Google", () => {
  const g = google([ana, bia]);
  g.configurar();
  const intacta = g.estado.eventos[1];
  g.estado.os = [{ ...ana, data_evento: dia(12) }, bia];
  g.sincronizar();
  assert.equal(g.estado.eventos.length, 2);
  assert.ok(g.estado.eventos.includes(intacta), "não mexe no que não mudou");
  assert.ok(g.estado.eventos.some((e) => e.inicio.toISOString().startsWith(dia(12))));
  intacta.titulo = "mexeram aqui";
  g.sincronizar();
  assert.ok(g.estado.eventos.some((e) => e.titulo === "Bia · OS nº 2"));
  g.estado.os = [bia];
  g.sincronizar();
  assert.deepEqual(g.estado.eventos.map((e) => e.titulo), ["Bia · OS nº 2"]);
});

test("Google Agenda: banco fora do ar ou vazio não apaga as festas", () => {
  const g = google([ana, bia]);
  g.configurar();
  g.estado.status = 401;
  assert.throws(() => g.sincronizar(), /Turso respondeu 401/);
  g.estado.status = 200;
  g.estado.os = [];
  assert.throws(() => g.sincronizar(), /Nada foi apagado/);
  assert.equal(g.estado.eventos.length, 2);
});
