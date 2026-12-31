// Regras das fotos do Acervo. Sem imports de valor: o teste carrega este arquivo direto no Node.
import type { Conexao } from "../banco";

export interface Foto { jpeg: string; mini: string } // base64, sem o prefixo data:

/** Cabe em max × max mantendo a proporção; nunca aumenta. */
export function tamanhoReduzido(largura: number, altura: number, max: number) {
  const escala = Math.min(1, max / Math.max(largura, altura));
  return { largura: Math.max(1, Math.round(largura * escala)), altura: Math.max(1, Math.round(altura * escala)) };
}

// Palavras sem acento, minúsculas e no singular simples ("Cúpulas Bárbara" -> cupula, barbara).
const palavras = (s: string) => new Set(
  s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().replace(/(\d)\s+(c?m)\b/g, "$1$2").split(/[^a-z0-9]+/)
    .filter((p) => p.length > 1 && !/^(de|da|do|com|em|para|un|jpe?g|png|heic|webp)$/.test(p))
    .map((p) => (p.length > 3 ? p.replace(/s$/, "") : p)),
);

interface ItemNome { id: number; categoria: string; nome: string; modelo?: string | null; cor?: string | null; tamanho?: string | null }

const doItem = (i: ItemNome) => palavras([i.categoria, i.nome, i.modelo, i.cor, i.tamanho].join(" "));

/** Itens que o nome do arquivo parece descrever (vários, se empatarem: a mesma peça em outras cores). Vazio = não dá para saber. */
export function sugerirItens(arquivo: string, itens: ItemNome[]): number[] {
  const alvo = palavras(arquivo.replace(/\.\w+$/, ""));
  const nomes = itens.map((i) => ({ id: i.id, p: doItem(i) }))
    // "Cúpula Duo" não é a "Cúpula Bárbara": além do tipo (primeira palavra), algo do nome tem que bater.
    .filter((n) => alvo.size < 2 || [...alvo].slice(1).some((a) => n.p.has(a)));
  // Palavra rara pesa mais: "barbara" diz muito, "lustre" quase nada.
  const peso = new Map([...alvo].map((a) => [a, Math.log(1 + itens.length / (nomes.filter((n) => n.p.has(a)).length || 1))]));
  const total = [...peso.values()].reduce((s, v) => s + v, 0);
  if (!total) return [];
  const notas = nomes.map((n) => ({ id: n.id, nota: [...peso].reduce((s, [a, v]) => s + (n.p.has(a) ? v : 0), 0) / total }));
  const melhor = Math.max(0, ...notas.map((n) => n.nota));
  if (melhor < 0.5) return [];
  const escolhidos = notas.filter((n) => melhor - n.nota < 1e-9).map((n) => n.id);
  return escolhidos.length > 8 ? [] : escolhidos; // empate grande = nome genérico demais
}

/** Quando várias fotos sugerem a mesma peça, ela fica só com a mais parecida. */
export function semRepetir(fotos: { arquivo: string; itens: number[] }[], itens: ItemNome[]): number[][] {
  const nota = (arquivo: string, id: number) => {
    const a = palavras(arquivo.replace(/\.\w+$/, ""));
    const b = doItem(itens.find((i) => i.id === id)!);
    const comuns = [...a].filter((p) => b.has(p)).length;
    return comuns / (a.size + b.size - comuns);
  };
  const dona = new Map<number, { foto: number; nota: number }>();
  fotos.forEach((f, foto) => f.itens.forEach((id) => {
    const n = nota(f.arquivo, id);
    if (n > (dona.get(id)?.nota ?? -1)) dona.set(id, { foto, nota: n });
  }));
  return fotos.map((f, foto) => f.itens.filter((id) => dona.get(id)!.foto === foto));
}

export interface ItemNovo { categoria: string; nome: string; tamanho: string; qtd: number | null }

// Só vale quando o Acervo ainda não tem a categoria nem peça parecida.
const CATEGORIA_PADRAO: Record<string, string> = {
  lustre: "Lustre", mini: "Lustre", cupula: "Cúpula", pendente: "Pendente",
  luminaria: "Luminária", lampada: "Luminária", manila: "Luminária", tronco: "Luminária",
  altar: "Cerimônia", arco: "Cerimônia", trave: "Cerimônia", pergolado: "Cerimônia", piso: "Piso",
};
const TAMANHO = /\s*(\d+(?:,\d+)?(?:\s?x\s?\d+(?:,\d+)?)+(?:\s?c?m)?|\d+(?:,\d+)?\s?c?m|\d+ braços|(?<=\s)[PMG]$)(?=\s|$)/;

/** Cadastro sugerido pelo nome do arquivo, usando as categorias que o Acervo já tem. A quantidade só a pessoa sabe. */
export function itemDoArquivo(arquivo: string, itens: ItemNome[]): ItemNovo {
  const texto = arquivo.replace(/\.\w+$/, "").normalize("NFC").replace(/\s+/g, " ").trim(); // o Mac pode separar os acentos
  const tamanho = texto.match(TAMANHO)?.[1] ?? "";
  const nome = (tamanho ? texto.replace(TAMANHO, "") : texto).trim() || texto;
  const [tipo] = palavras(nome);
  const vezes = new Map<string, number>();
  const contar = (campo: (i: ItemNome) => string) => {
    for (const i of itens) if (tipo && palavras(campo(i)).has(tipo)) vezes.set(i.categoria, (vezes.get(i.categoria) ?? 0) + 1);
  };
  contar((i) => i.categoria); // "Lustre de Bambu" -> categoria "Lustres"
  if (!vezes.size) contar((i) => i.nome); // ou a categoria onde estão as peças com esse nome
  const [usada] = [...vezes].sort((a, b) => b[1] - a[1])[0] ?? [];
  return { categoria: usada ?? CATEGORIA_PADRAO[tipo] ?? "Decoração", nome, tamanho, qtd: null };
}

/** Cadastra a peça com a foto. Se já existir uma com o mesmo nome e tamanho, só põe a foto nela. Chamar dentro de uma transação. */
export async function cadastrarComFoto(tx: Conexao, n: ItemNovo, foto: Foto) {
  const nome = n.nome.trim();
  const tamanho = n.tamanho.trim();
  const iguais = await tx.select<{ id: number }[]>("SELECT id FROM equipamentos WHERE nome = $1 AND COALESCE(tamanho, '') = $2", [nome, tamanho]);
  const ids = iguais.map((i) => i.id);
  if (!ids.length) {
    ids.push((await tx.execute("INSERT INTO equipamentos (categoria, nome, tamanho, qtd_total) VALUES ($1, $2, $3, $4)",
      [n.categoria.trim(), nome, tamanho || null, Number(n.qtd ?? 0)])).lastInsertId);
  }
  await gravarFoto(tx, ids, foto);
}

/** Apaga a foto se nenhum cadastro aponta mais para ela. */
export async function apagarFotoSemUso(tx: Conexao, id: number | null | undefined) {
  if (id) await tx.execute(`DELETE FROM fotos WHERE id = $1 AND NOT EXISTS (SELECT 1 FROM equipamentos WHERE foto_id = $1)
    AND NOT EXISTS (SELECT 1 FROM pacotes WHERE foto_id = $1) AND NOT EXISTS (SELECT 1 FROM orcamento_linhas WHERE foto_id = $1)`, [id]);
}

/** Troca a foto dos itens do Acervo ou dos pacotes (null = tira). Devolve o id novo. Chamar dentro de uma transação. */
export async function gravarFoto(tx: Conexao, itens: number[], foto: Foto | null, tabela: "equipamentos" | "pacotes" = "equipamentos"): Promise<number | null> {
  const id = foto ? (await tx.execute("INSERT INTO fotos (jpeg, mini) VALUES ($1, $2)", [foto.jpeg, foto.mini])).lastInsertId : null;
  for (const item of itens) {
    const [antes] = await tx.select<{ foto_id: number | null }[]>(`SELECT foto_id FROM ${tabela} WHERE id = $1`, [item]);
    await tx.execute(`UPDATE ${tabela} SET foto_id = $1 WHERE id = $2`, [id, item]);
    await apagarFotoSemUso(tx, antes?.foto_id);
  }
  await apagarFotoSemUso(tx, id); // os itens podem ter sido excluídos em outro computador
  return id;
}
