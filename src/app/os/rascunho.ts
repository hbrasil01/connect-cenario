// Rascunhos de OS: o que foi digitado e ainda não foi salvo no banco.
// Ficam só neste computador (localStorage), separados por usuário, e não reservam nada.

export interface Rascunho<T> {
  chave: string; // nº da OS, ou "nova-..." para OS que ainda não existe
  em: string; // quando foi guardado (ISO)
  cliente: string;
  data_evento: string;
  base: string; // como a OS estava no banco: mostra se alguém a alterou depois
  dados: T;
}

const prefixo = (usuarioId: number) => `rascunho-os:${usuarioId}:`;

export function guardarRascunho(usuarioId: number, r: Rascunho<unknown>) {
  localStorage.setItem(prefixo(usuarioId) + r.chave, JSON.stringify(r));
}

export function lerRascunho<T>(usuarioId: number, chave: string): Rascunho<T> | null {
  try {
    return JSON.parse(localStorage.getItem(prefixo(usuarioId) + chave) ?? "null");
  } catch {
    return null;
  }
}

export function apagarRascunho(usuarioId: number, chave: string) {
  localStorage.removeItem(prefixo(usuarioId) + chave);
}

/** Do mais recente para o mais antigo. */
export function listarRascunhos(usuarioId: number): Rascunho<unknown>[] {
  const p = prefixo(usuarioId);
  return Object.keys(localStorage)
    .filter((k) => k.startsWith(p))
    .map((k) => lerRascunho(usuarioId, k.slice(p.length)))
    .filter((r) => r !== null)
    .sort((a, b) => b.em.localeCompare(a.em));
}
