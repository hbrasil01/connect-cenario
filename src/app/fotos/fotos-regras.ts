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
  s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().split(/[^a-z0-9]+/)
    .filter((p) => p.length > 1 && !/^(de|da|do|com|em|para|un|jpe?g|png|heic|webp)$/.test(p))
    .map((p) => (p.length > 3 ? p.replace(/s$/, "") : p)),
);

interface ItemNome { id: number; categoria: string; nome: string; modelo?: string | null; cor?: string | null; tamanho?: string | null }

/** Itens que o nome do arquivo parece descrever (vários, se empatarem: a mesma peça em outras cores). Vazio = não dá para saber. */
export function sugerirItens(arquivo: string, itens: ItemNome[]): number[] {
  const alvo = palavras(arquivo.replace(/\.\w+$/, ""));
  const nomes = itens.map((i) => ({ id: i.id, p: palavras([i.categoria, i.nome, i.modelo, i.cor, i.tamanho].join(" ")) }));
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
