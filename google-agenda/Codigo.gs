// Leva as OS do Connect Cenário para o Google Agenda. Roda no Google Apps Script (script.google.com), a cada 5 minutos.
//
// Instalação:
//   1. Configurações do projeto > Propriedades do script: criar TURSO_URL e TURSO_TOKEN (chave SÓ DE LEITURA).
//      Nunca escreva a chave neste arquivo.
//   2. Escolher a função "configurar" e clicar em Executar, uma vez.
//
// Só de ida: a OS manda. Festa mudada ou apagada no Google volta a ficar como está na OS.

const AGENDA = "Festas Connect / Cenário";
const FUSO = "America/Sao_Paulo";
const DURACAO_HORAS = 5; // a OS não tem hora de término
const DIAS_ATRAS = 365;
const DIAS_FRENTE = 1095;

function configurar() {
  agenda_();
  sincronizar();
  // Recria o agendamento: executar "configurar" de novo não duplica nada.
  ScriptApp.getProjectTriggers()
    .filter((t) => t.getHandlerFunction() === "sincronizar")
    .forEach((t) => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger("sincronizar").timeBased().everyMinutes(5).create();
  console.log("Pronto: a agenda será atualizada a cada 5 minutos.");
}

function sincronizar() {
  const trava = LockService.getScriptLock();
  if (!trava.tryLock(1000)) return; // a rodada anterior ainda não acabou
  try {
    const agenda = agenda_();
    const agora = Date.now();
    const de = new Date(agora - DIAS_ATRAS * 864e5);
    const ate = new Date(agora + DIAS_FRENTE * 864e5);
    const lista = buscarOs_(dia_(de), dia_(ate)); // se falhar, para aqui e nada é apagado

    // Um dia de folga em cada ponta: festa no limite do período não pode parecer nova a cada rodada.
    const eventos = agenda
      .getEvents(new Date(de.getTime() - 2 * 864e5), new Date(ate.getTime() + 2 * 864e5))
      .filter((e) => e.getTag("os"));
    if (!lista.length && eventos.length > 1) throw new Error("O banco não devolveu nenhuma OS. Nada foi apagado da agenda.");

    const faltam = new Map(lista.map((o) => [String(o.id), festa_(o)]));
    let criadas = 0;
    let apagadas = 0;
    for (const e of eventos) {
      const id = e.getTag("os");
      const f = faltam.get(id);
      if (f && igual_(e, f)) {
        faltam.delete(id);
        continue;
      }
      // OS excluída, alterada (é criada de novo abaixo) ou evento repetido.
      e.deleteEvent();
      apagadas++;
      Utilities.sleep(150);
    }
    for (const [id, f] of faltam) {
      const extras = { description: f.descricao, location: f.local };
      const e = f.diaInteiro
        ? agenda.createAllDayEvent(f.titulo, f.inicio, extras)
        : agenda.createEvent(f.titulo, f.inicio, f.fim, extras);
      e.setTag("os", id);
      e.setTag("descricao", f.descricao);
      criadas++;
      Utilities.sleep(150); // o Google limita criações muito rápidas
    }
    // Sem nomes de clientes no registro.
    console.log(`${lista.length} OS lidas, ${criadas} festas gravadas, ${apagadas} retiradas.`);
  } finally {
    trava.releaseLock();
  }
}

function agenda_() {
  const props = PropertiesService.getScriptProperties();
  const id = props.getProperty("AGENDA_ID");
  if (id) {
    const a = CalendarApp.getCalendarById(id);
    if (!a) throw new Error("A agenda foi apagada. Apague a propriedade AGENDA_ID e execute configurar de novo.");
    return a;
  }
  const nova = CalendarApp.createCalendar(AGENDA, { timeZone: FUSO });
  props.setProperty("AGENDA_ID", nova.getId());
  return nova;
}

function buscarOs_(de, ate) {
  const props = PropertiesService.getScriptProperties();
  const url = (props.getProperty("TURSO_URL") || "").trim();
  const token = (props.getProperty("TURSO_TOKEN") || "").trim();
  if (!url || !token) throw new Error("Faltam TURSO_URL e TURSO_TOKEN em Configurações do projeto > Propriedades do script.");
  const r = UrlFetchApp.fetch(url.replace(/^libsql:/, "https:").replace(/\/+$/, "") + "/v2/pipeline", {
    method: "post",
    contentType: "application/json",
    headers: { Authorization: "Bearer " + token },
    muteHttpExceptions: true,
    payload: JSON.stringify({
      requests: [
        {
          type: "execute",
          stmt: {
            sql: `SELECT id, cliente, local, data_evento, hora_evento, data_montagem, data_desmontagem
                  FROM os WHERE data_evento BETWEEN ? AND ? ORDER BY data_evento, id`,
            args: [de, ate].map((value) => ({ type: "text", value })),
          },
        },
        { type: "close" },
      ],
    }),
  });
  if (r.getResponseCode() !== 200) throw new Error(`O Turso respondeu ${r.getResponseCode()}. Confira TURSO_URL e TURSO_TOKEN.`);
  const resultado = JSON.parse(r.getContentText()).results[0];
  if (resultado.type !== "ok") throw new Error("Erro na consulta: " + resultado.error.message);
  const { cols, rows } = resultado.response.result;
  return rows.map((l) => Object.fromEntries(l.map((c, i) => [cols[i].name, c.type === "null" ? "" : c.value])));
}

function festa_(o) {
  const [a, m, d] = o.data_evento.split("-").map(Number);
  const diaInteiro = !/^\d\d:\d\d/.test(o.hora_evento);
  const inicio = diaInteiro
    ? new Date(a, m - 1, d)
    : Utilities.parseDate(`${o.data_evento} ${o.hora_evento.slice(0, 5)}`, FUSO, "yyyy-MM-dd HH:mm");
  return {
    titulo: limpo_(`${o.cliente} · OS nº ${o.id}`),
    local: limpo_(o.local),
    diaInteiro,
    inicio,
    fim: new Date(inicio.getTime() + DURACAO_HORAS * 36e5),
    descricao: `Montagem: ${br_(o.data_montagem || o.data_evento)}\nDesmontagem: ${br_(o.data_desmontagem || o.data_evento)}`,
  };
}

function igual_(e, f) {
  if (e.getTitle() !== f.titulo || e.getLocation() !== f.local || e.isAllDayEvent() !== f.diaInteiro) return false;
  if (e.getTag("descricao") !== f.descricao) return false;
  const inicio = f.diaInteiro ? e.getAllDayStartDate() : e.getStartTime();
  return inicio.getTime() === f.inicio.getTime();
}

const limpo_ = (s) => String(s || "").replace(/\s+/g, " ").trim();
const br_ = (iso) => iso.slice(0, 10).split("-").reverse().join("/");
const dia_ = (data) => Utilities.formatDate(data, FUSO, "yyyy-MM-dd");
