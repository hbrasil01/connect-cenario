// Regras dos orçamentos. Sem dependência do Angular: o teste carrega este arquivo direto no Node.
import type { Conexao } from "../banco";
import { apagarFotoSemUso } from "../fotos/fotos-regras.ts";

export type Empresa = "cenario" | "connect";
export const EMPRESAS: { id: Empresa; nome: string; sinal: number }[] = [
  { id: "cenario", nome: "Cenário", sinal: 50 },
  { id: "connect", nome: "Connect", sinal: 30 },
];
export const STATUS_ORCAMENTO: Record<string, string> = { rascunho: "Rascunho", enviado: "Enviado", aprovado: "Aprovado", recusado: "Recusado" };

export interface Linha {
  empresa: Empresa;
  equipamento_id: number | null;
  pacote_id: number | null;
  titulo: string;
  descricao: string | null;
  qtd: number;
  valor_centavos: number | null; // total da linha; null = falta preencher
  incluso: boolean;
  foto_id: number | null;
}
export interface Situacao { empresa: Empresa; status: string; enviado_em: string | null; sinal_pct: number }
export interface Orcamento {
  id: number; // 0 = novo
  cliente: string;
  contato: string | null;
  local: string | null;
  data_evento: string | null;
  validade_dias: number;
  frete_centavos: number | null; // só Cenário
  obs: string | null;
  os_id: number | null;
}

/** Total de uma empresa, em centavos. O frete é da Cenário. */
export const totalEmpresa = (linhas: Pick<Linha, "empresa" | "valor_centavos" | "incluso">[], empresa: Empresa, frete: number | null) =>
  linhas.reduce((s, l) => s + (l.empresa === empresa && !l.incluso ? l.valor_centavos ?? 0 : 0), empresa === "cenario" ? frete ?? 0 : 0);

export const valorSinal = (total: number, pct: number) => Math.round((total * pct) / 100);

/** Preço do cadastro x quantidade; null = sem sugestão. */
export const valorSugerido = (preco: number | null | undefined, qtd: number) => (preco == null || !(qtd > 0) ? null : preco * qtd);

/** Enviado e com a validade vencida: vale até `validade_dias` depois do envio, inclusive. */
export function vencido(s: Pick<Situacao, "status" | "enviado_em">, validadeDias: number, hoje: string) {
  if (s.status !== "enviado" || !s.enviado_em) return false;
  const limite = new Date(`${s.enviado_em}T00:00:00Z`);
  limite.setUTCDate(limite.getUTCDate() + validadeDias);
  return hoje > limite.toISOString().slice(0, 10);
}

/** O que impede gerar o PDF desta empresa. Vazio = pode gerar. */
export function faltaParaPdf(o: Orcamento, linhas: Linha[], empresa: Empresa, contatos: string): string[] {
  const minhas = linhas.filter((l) => l.empresa === empresa);
  return [
    ...(o.data_evento ? [] : ["Informe a data do evento."]),
    ...(minhas.length ? [] : ["Não há nenhum item nesta parte do orçamento."]),
    ...minhas.filter((l) => l.valor_centavos == null && !l.incluso).map((l) => `Falta o valor de "${l.titulo}" (ou marque como incluso).`),
    ...(contatos.trim() ? [] : ["Preencha os contatos que saem no rodapé do PDF."]),
  ];
}

/** Nome sugerido para o arquivo, sem caracteres que o Mac não aceita. */
export const nomeArquivo = (o: Pick<Orcamento, "cliente" | "data_evento">, empresa: string) =>
  `${o.data_evento} ${o.cliente} - ${empresa}`.replace(/[/\\:*?"<>|]+/g, "-");

/**
 * Divide os itens em páginas pelas alturas medidas na tela. O fecho (frete, total e condições) fica sempre com o último item.
 * Devolve os índices de cada página; o fecho vai na última.
 */
export function paginar(alturas: number[], fecho: number, primeira: number, outras: number): number[][] {
  const paginas: number[][] = [[]];
  let usado = 0;
  const cabe = () => (paginas.length === 1 ? primeira : outras);
  alturas.forEach((h, i) => {
    const comFecho = i === alturas.length - 1 ? fecho : 0;
    if (paginas.at(-1)!.length && usado + h + comFecho > cabe()) {
      paginas.push([]);
      usado = 0;
    }
    paginas.at(-1)!.push(i);
    usado += h;
  });
  return paginas;
}

export class OrcamentoExcluido extends Error {}

/** Grava o orçamento inteiro e devolve o número. Chamar dentro de uma transação. */
export async function gravarOrcamento(tx: Conexao, o: Orcamento, situacoes: Situacao[], linhas: Linha[]): Promise<number> {
  const campos = [o.cliente, o.contato, o.local, o.data_evento, o.validade_dias, o.frete_centavos, o.obs];
  let id = o.id;
  if (id) {
    const r = await tx.execute(
      "UPDATE orcamentos SET cliente=$1, contato=$2, local=$3, data_evento=$4, validade_dias=$5, frete_centavos=$6, obs=$7 WHERE id=$8", [...campos, id]);
    if (!r.rowsAffected) throw new OrcamentoExcluido("Este orçamento foi excluído em outro computador. Nada foi salvo.");
  } else {
    id = (await tx.execute(
      "INSERT INTO orcamentos (cliente, contato, local, data_evento, validade_dias, frete_centavos, obs) VALUES ($1,$2,$3,$4,$5,$6,$7)", campos)).lastInsertId;
  }
  for (const s of situacoes) {
    await tx.execute(
      `INSERT INTO orcamento_empresas (orcamento_id, empresa, status, enviado_em, sinal_pct) VALUES ($1,$2,$3,$4,$5)
       ON CONFLICT (orcamento_id, empresa) DO UPDATE SET status = excluded.status, enviado_em = excluded.enviado_em, sinal_pct = excluded.sinal_pct`,
      [id, s.empresa, s.status, s.enviado_em, s.sinal_pct]);
  }
  const fotos = await fotosDasLinhas(tx, id);
  await tx.execute("DELETE FROM orcamento_linhas WHERE orcamento_id = $1", [id]);
  for (const [ordem, l] of linhas.entries()) {
    // O cadastro pode ter mudado em outro computador com esta tela aberta: não grava vínculo com o que não existe mais,
    // e se a foto foi trocada usa a atual do item.
    await tx.execute(
      `INSERT INTO orcamento_linhas (orcamento_id, empresa, ordem, equipamento_id, pacote_id, titulo, descricao, qtd, valor_centavos, incluso, foto_id)
       VALUES ($1, $2, $3, (SELECT id FROM equipamentos WHERE id = $4), (SELECT id FROM pacotes WHERE id = $5), $6, $7, $8, $9, $10,
         CASE WHEN $11 IS NOT NULL THEN COALESCE((SELECT id FROM fotos WHERE id = $11),
           (SELECT foto_id FROM equipamentos WHERE id = $4), (SELECT foto_id FROM pacotes WHERE id = $5)) END)`,
      [id, l.empresa, ordem, l.equipamento_id, l.pacote_id, l.titulo, l.descricao, l.qtd, l.incluso ? null : l.valor_centavos, l.incluso ? 1 : 0, l.foto_id]);
  }
  for (const f of fotos) await apagarFotoSemUso(tx, f);
  return id;
}

const fotosDasLinhas = async (tx: Conexao, id: number) =>
  (await tx.select<{ f: number }[]>("SELECT DISTINCT foto_id AS f FROM orcamento_linhas WHERE orcamento_id = $1 AND foto_id IS NOT NULL", [id])).map((l) => l.f);

/** Chamar dentro de uma transação. Filhos apagados à mão: não dependemos do CASCADE ligado no servidor. */
export async function excluirOrcamento(tx: Conexao, id: number) {
  const fotos = await fotosDasLinhas(tx, id);
  for (const t of ["orcamento_linhas", "orcamento_empresas"]) await tx.execute(`DELETE FROM ${t} WHERE orcamento_id = $1`, [id]);
  await tx.execute("DELETE FROM orcamentos WHERE id = $1", [id]);
  for (const f of fotos) await apagarFotoSemUso(tx, f);
}

/** Lê o orçamento inteiro; null = não existe. */
export async function lerOrcamento(c: Pick<Conexao, "select">, id: number) {
  const [o] = await c.select<Orcamento[]>(
    "SELECT id, cliente, contato, local, data_evento, validade_dias, frete_centavos, obs, os_id FROM orcamentos WHERE id = $1", [id]);
  if (!o) return null;
  const situacoes = await c.select<Situacao[]>("SELECT empresa, status, enviado_em, sinal_pct FROM orcamento_empresas WHERE orcamento_id = $1", [id]);
  const linhas = await c.select<(Omit<Linha, "incluso"> & { incluso: number })[]>(
    `SELECT empresa, equipamento_id, pacote_id, titulo, descricao, qtd, valor_centavos, incluso, foto_id
     FROM orcamento_linhas WHERE orcamento_id = $1 ORDER BY ordem`, [id]);
  return { o, situacoes, linhas: linhas.map((l): Linha => ({ ...l, incluso: !!l.incluso })) };
}

// ===== Aprovado: vira OS =====

/** Empresas que ainda podem ir para a OS: com itens, não recusadas e, se já há OS, ainda não aprovadas. */
export const empresasParaOs = (situacoes: Situacao[], linhas: Linha[], osId: number | null) =>
  EMPRESAS.filter((e) => {
    const status = situacoes.find((s) => s.empresa === e.id)?.status;
    return linhas.some((l) => l.empresa === e.id) && status !== "recusado" && !(osId && status === "aprovado");
  });

/** O que vai para a OS: itens do Acervo somados e, em texto, o que não é item do Acervo. Valores não vão. */
export function paraOs(linhas: Linha[], empresas: Empresa[]) {
  const itens = new Map<number, number>();
  const textos: string[] = [];
  for (const l of linhas) {
    if (!empresas.includes(l.empresa)) continue;
    if (l.equipamento_id) itens.set(l.equipamento_id, (itens.get(l.equipamento_id) ?? 0) + l.qtd);
    else textos.push(l.qtd > 1 ? `${l.qtd} × ${l.titulo}` : l.titulo);
  }
  return { itens, obs: textos.join("\n") };
}

export class OrcamentoJaNaOs extends Error {}

/** Marca as empresas como aprovadas e guarda o nº da OS. Chamar na mesma transação que grava a OS. */
export async function ligarOs(tx: Conexao, orcamentoId: number, empresas: Empresa[], osId: number) {
  const lido = await lerOrcamento(tx, orcamentoId);
  if (!lido) return; // orçamento excluído em outro computador: a OS vale assim mesmo
  // Outro computador pode ter feito o mesmo com esta tela aberta: sem isto, sairiam duas OS ou material em dobro.
  if (lido.o.os_id && lido.o.os_id !== osId)
    throw new OrcamentoJaNaOs(`O orçamento nº ${orcamentoId} já virou a OS nº ${lido.o.os_id} em outro computador. Nada foi salvo.`);
  if (lido.o.os_id && lido.situacoes.some((s) => empresas.includes(s.empresa) && s.status === "aprovado"))
    throw new OrcamentoJaNaOs(`Esta parte do orçamento nº ${orcamentoId} já foi adicionada à OS em outro computador. Nada foi salvo.`);
  await tx.execute("UPDATE orcamentos SET os_id = $1 WHERE id = $2", [osId, orcamentoId]);
  for (const e of empresas)
    await tx.execute("UPDATE orcamento_empresas SET status = 'aprovado' WHERE orcamento_id = $1 AND empresa = $2", [orcamentoId, e]);
}

/** Antes de excluir uma OS: o orçamento volta a poder criar outra. */
export async function soltarOs(tx: Conexao, osId: number) {
  for (const o of await tx.select<{ id: number }[]>("SELECT id FROM orcamentos WHERE os_id = $1", [osId]))
    await tx.execute("UPDATE orcamentos SET os_id = NULL WHERE id = $1", [o.id]);
}
