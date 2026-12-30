// Regra de ouro: nada pode estar em dois lugares ao mesmo tempo.
// Equipamento não sai além do estoque; DJ, pessoa e veículo não vão a dois eventos que se cruzam.
// Sem imports de valor: o teste (tests/regras.test.ts) carrega este arquivo direto no Node.
import type { Conexao } from "./banco";

// Período de uma OS, em texto AAAA-MM-DDTHH:MM (compara em ordem alfabética = cronológica):
// do dia da montagem (hora de saída do galpão, ou 00:00) até 23:59 do dia da desmontagem.
// Sem hora de retorno de propósito: imprevistos acontecem; segura o dia inteiro. Vazias = o próprio dia do evento.
const inicio = (o: string) =>
  `(COALESCE(${o}.data_montagem, ${o}.data_evento) || 'T' || COALESCE(${o}.hora_saida, '00:00'))`;
const fim = (o: string) => `(COALESCE(${o}.data_desmontagem, ${o}.data_evento) || 'T23:59')`;

// Parâmetros de todas as consultas: $1 = id da OS sendo editada (0 se nova), $2 = início, $3 = fim do período pedido.
// OS que já voltou não ocupa nada. Dois períodos se cruzam quando um começa antes do outro terminar.
const cruza = (o: string) => `${o}.id <> $1 AND ${o}.status <> 'voltou' AND ${inicio(o)} < $3 AND ${fim(o)} > $2`;

// Material: além do período, uma OS vencida que ninguém marcou como "voltou" continua segurando o item
// (ele ainda não está no galpão), até alguém marcar. `agora` = parâmetro com a hora atual.
const seguraItem = (o: string, agora: string) =>
  `${o}.id <> $1 AND ${o}.status <> 'voltou' AND ${inicio(o)} < $3 AND (${fim(o)} > $2 OR ${fim(o)} < ${agora})`;

// DJ só ocupa o dia do evento: não vai na montagem, na saída do galpão nem na desmontagem.
const djToca = (o: string) =>
  `${o}.id <> $1 AND ${o}.status <> 'voltou' AND ${o}.data_evento || 'T00:00' < $3 AND ${o}.data_evento || 'T23:59' > $2`;

/** Período pedido para um DJ: o dia do evento inteiro. */
export const diaDoEvento = (data: string) => ({ inicio: `${data}T00:00`, fim: `${data}T23:59` });

/** Hora local em AAAA-MM-DDTHH:MM, o mesmo formato dos períodos. */
export const agora = () => new Date().toLocaleString("sv-SE").slice(0, 16).replace(" ", "T");

/** Quanto de cada item do acervo está livre no período. $4 = agora. */
export const ITEM_LIVRE_SQL = `
SELECT e.id,
       e.qtd_total - COALESCE((
         SELECT SUM(oi.qtd) FROM os_itens oi JOIN os o ON o.id = oi.os_id
         WHERE oi.equipamento_id = e.id AND ${seguraItem("o", "$4")}
       ), 0) AS disponivel
FROM equipamentos e`;

/** Em quais OS está cada item no período. $4 = agora. */
export const ONDE_ITENS_SQL = `
SELECT oi.equipamento_id AS id, o.id AS os_id, o.cliente FROM os_itens oi JOIN os o ON o.id = oi.os_id
WHERE ${seguraItem("o", "$4")} ORDER BY o.id`;

/** Pessoas já escaladas (equipe, motorista ou DJ) em outra OS no período. Para um DJ, o período pedido é diaDoEvento(). */
export const PESSOAS_OCUPADAS_SQL = `
SELECT oe.pessoa_id AS id, o.id AS os_id, o.cliente FROM os_equipe oe JOIN os o ON o.id = oe.os_id
WHERE CASE WHEN oe.funcao = 'DJ' THEN ${djToca("o")} ELSE ${cruza("o")} END
UNION
SELECT ov.motorista_id, o.id, o.cliente FROM os_veiculos ov JOIN os o ON o.id = ov.os_id
WHERE ov.motorista_id IS NOT NULL AND ${cruza("o")}`;

/** Veículos já usados em outra OS, de qualquer empresa, no período. */
export const VEICULOS_OCUPADOS_SQL = `
SELECT ov.veiculo_id AS id, o.id AS os_id, o.cliente FROM os_veiculos ov JOIN os o ON o.id = ov.os_id WHERE ${cruza("o")}`;

/** Outros eventos em que o Rafael toca no mesmo dia (período = diaDoEvento()). */
export const RAFAEL_OCUPADO_SQL = `
SELECT o.id AS os_id, o.cliente FROM os o WHERE o.dj_rafael = 1 AND ${djToca("o")}`;

/** OS ainda não devolvidas que usam um item ($1), com seu período: para não baixar o estoque abaixo do reservado. */
export const RESERVAS_DO_ITEM_SQL = `
SELECT DISTINCT o.id, o.cliente, ${inicio("o")} AS inicio, ${fim("o")} AS fim
FROM os o JOIN os_itens oi ON oi.os_id = o.id
WHERE oi.equipamento_id = $1 AND o.status <> 'voltou'`;

/** Mesmo período que o SQL calcula, a partir dos campos do formulário. */
export function periodoOs(o: {
  data_evento: string;
  data_montagem: string;
  data_desmontagem: string;
  hora_saida: string;
}) {
  return {
    inicio: `${o.data_montagem || o.data_evento}T${o.hora_saida || "00:00"}`,
    fim: `${o.data_desmontagem || o.data_evento}T23:59`,
  };
}

/** Conflitos de uma OS já gravada com as outras. Usado ao mudar o status pela lista; chamar dentro da transação. */
export async function conflitosDaOs(tx: Pick<Conexao, "select">, id: number, hora = agora()): Promise<string[]> {
  const [o] = await tx.select<any[]>("SELECT * FROM os WHERE id = $1", [id]);
  if (!o) return [];
  const { inicio, fim } = periodoOs({
    data_evento: o.data_evento, data_montagem: o.data_montagem ?? "", data_desmontagem: o.data_desmontagem ?? "", hora_saida: o.hora_saida ?? "",
  });
  const p = [id, inicio, fim];
  const dia = diaDoEvento(o.data_evento);
  const pDj = [id, dia.inicio, dia.fim];
  type Ocupado = { id: number; os_id: number; cliente: string };
  const em = (l: { os_id: number; cliente: string }) => `OS nº ${l.os_id} (${l.cliente})`;
  const conflitos: string[] = [];

  const livres = new Map((await tx.select<{ id: number; disponivel: number }[]>(ITEM_LIVRE_SQL, [...p, hora])).map((l) => [l.id, l.disponivel]));
  const onde = await tx.select<Ocupado[]>(ONDE_ITENS_SQL, [...p, hora]);
  const itens = await tx.select<{ id: number; nome: string; modelo: string | null; qtd: number }[]>(
    "SELECT e.id, e.nome, e.modelo, oi.qtd FROM os_itens oi JOIN equipamentos e ON e.id = oi.equipamento_id WHERE oi.os_id = $1", [id]);
  for (const i of itens) {
    const livre = livres.get(i.id) ?? 0;
    if (i.qtd <= livre) continue;
    const lugares = onde.filter((l) => l.id === i.id).map(em).join(", ");
    conflitos.push(`${[i.nome, i.modelo].filter(Boolean).join(" ")}: pedido ${i.qtd}, livre ${livre}${lugares ? ` — está em ${lugares}` : ""}`);
  }

  const veiculos = await tx.select<{ id: number; nome: string; motorista_id: number | null }[]>(
    "SELECT v.id, v.modelo AS nome, ov.motorista_id FROM os_veiculos ov JOIN veiculos v ON v.id = ov.veiculo_id WHERE ov.os_id = $1", [id]);
  const veiculosOcupados = await tx.select<Ocupado[]>(VEICULOS_OCUPADOS_SQL, p);
  const pessoas = await tx.select<{ id: number; nome: string }[]>(
    `SELECT id, nome FROM pessoas WHERE id IN (SELECT pessoa_id FROM os_equipe WHERE os_id = $1
       AND funcao IS NOT 'DJ' UNION SELECT motorista_id FROM os_veiculos WHERE os_id = $1)`, [id]);
  const djs = await tx.select<{ id: number; nome: string }[]>(
    "SELECT p.id, p.nome FROM os_equipe oe JOIN pessoas p ON p.id = oe.pessoa_id WHERE oe.os_id = $1 AND oe.funcao = 'DJ'", [id]);
  const djsOcupados = await tx.select<Ocupado[]>(PESSOAS_OCUPADAS_SQL, pDj);
  const pessoasOcupadas = await tx.select<Ocupado[]>(PESSOAS_OCUPADAS_SQL, p);
  for (const [quem, ocupados] of [[veiculos, veiculosOcupados], [pessoas, pessoasOcupadas], [djs, djsOcupados]] as const) {
    for (const x of quem) {
      const l = ocupados.find((l) => l.id === x.id);
      if (l) conflitos.push(`${x.nome} já está em ${em(l)}`);
    }
  }
  if (o.dj_rafael) {
    const [l] = await tx.select<{ os_id: number; cliente: string }[]>(RAFAEL_OCUPADO_SQL, pDj);
    if (l) conflitos.push(`DJ Rafael Justen já toca em ${em(l)}`);
  }
  return conflitos;
}

/** Ordem do material no Acervo, na OS e na folha impressa: categoria, nome (tipo), modelo, tamanho e cor. */
type NoAcervo = { categoria: string; nome: string; modelo?: string | null; tamanho?: string | null; cor?: string | null };
const alfabetica = new Intl.Collator("pt-BR", { numeric: true });
export function ordemAcervo(a: NoAcervo, b: NoAcervo): number {
  for (const c of ["categoria", "nome", "modelo", "tamanho", "cor"] as const) {
    const d = alfabetica.compare(a[c]?.trim() ?? "", b[c]?.trim() ?? "");
    if (d) return d;
  }
  return 0;
}
