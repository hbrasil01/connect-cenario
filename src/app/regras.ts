// Regra de ouro: nada pode estar em dois lugares ao mesmo tempo.
// Equipamento não sai além do estoque; DJ, pessoa e veículo não vão a dois eventos que se cruzam.
// Sem imports: o teste (tests/regras.test.ts) carrega este arquivo direto no Node.

// Período de uma OS, em texto AAAA-MM-DDTHH:MM (compara em ordem alfabética = cronológica):
// do dia da montagem (hora de saída do galpão, ou 00:00) até 23:59 do dia da desmontagem.
// Sem hora de retorno de propósito: imprevistos acontecem; segura o dia inteiro. Vazias = o próprio dia do evento.
const inicio = (o: string) =>
  `(COALESCE(${o}.data_montagem, ${o}.data_evento) || 'T' || COALESCE(${o}.hora_saida, '00:00'))`;
const fim = (o: string) => `(COALESCE(${o}.data_desmontagem, ${o}.data_evento) || 'T23:59')`;

// Parâmetros de todas as consultas: $1 = id da OS sendo editada (0 se nova), $2 = início, $3 = fim do período pedido.
// OS que já voltou não ocupa nada. Dois períodos se cruzam quando um começa antes do outro terminar.
const cruza = (o: string) => `${o}.id <> $1 AND ${o}.status <> 'voltou' AND ${inicio(o)} < $3 AND ${fim(o)} > $2`;

/** Quanto de cada item da marca ($4) está livre no período. */
export const ITEM_LIVRE_SQL = `
SELECT e.id,
       e.qtd_total - COALESCE((
         SELECT SUM(oi.qtd) FROM os_itens oi JOIN os o ON o.id = oi.os_id
         WHERE oi.equipamento_id = e.id AND ${cruza("o")}
       ), 0) AS disponivel
FROM equipamentos e
WHERE e.marca = $4`;

/** Pessoas já escaladas (equipe ou motorista) em outra OS, de qualquer empresa, no período. */
export const PESSOAS_OCUPADAS_SQL = `
SELECT oe.pessoa_id AS id, o.id AS os_id, o.cliente FROM os_equipe oe JOIN os o ON o.id = oe.os_id WHERE ${cruza("o")}
UNION
SELECT ov.motorista_id, o.id, o.cliente FROM os_veiculos ov JOIN os o ON o.id = ov.os_id
WHERE ov.motorista_id IS NOT NULL AND ${cruza("o")}`;

/** Veículos já usados em outra OS, de qualquer empresa, no período. */
export const VEICULOS_OCUPADOS_SQL = `
SELECT ov.veiculo_id AS id, o.id AS os_id, o.cliente FROM os_veiculos ov JOIN os o ON o.id = ov.os_id WHERE ${cruza("o")}`;

/** Outros eventos em que o Rafael toca no período. */
export const RAFAEL_OCUPADO_SQL = `
SELECT o.id AS os_id, o.cliente FROM os o WHERE o.marca = 'connect' AND o.dj_rafael = 1 AND ${cruza("o")}`;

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
