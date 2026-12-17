import { signal } from "@angular/core";
import { createClient } from "@libsql/client/web";
import { adaptar, vigiar, type Conexao } from "./banco";
import { TURSO } from "./config.local";

/** true enquanto o banco não responde por falta de internet (o app mostra o aviso). */
export const semConexao = signal(false);
addEventListener("offline", () => semConexao.set(true));

// Banco compartilhado na nuvem (Turso): os três computadores enxergam os mesmos dados.
// Continua uma Promise para as telas seguirem com `const conn = await db`.
export const db = Promise.resolve(vigiar(adaptar(createClient(TURSO)), (ok) => semConexao.set(!ok)));

export type Marca = "connect" | "cenario";

// Checagem explícita antes de excluir cadastro usado em OS (não dependemos de FOREIGN KEY ligada no servidor).
export async function emUso(conn: Conexao, tabela: string, coluna: string, id: number) {
  return (await conn.select<unknown[]>(`SELECT 1 FROM ${tabela} WHERE ${coluna} = $1 LIMIT 1`, [id])).length > 0;
}

// Busca sem diferenciar maiúsculas e acentos ("caminhao" acha "Caminhão").
export const normalizar = (s: string) =>
  s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();

// Dinheiro fica em centavos no banco; na tela, em reais.
export const reais = (centavos: number | null) =>
  centavos == null ? "—" : (centavos / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

// null = campo vazio; NaN = valor inválido (quem chama valida).
export const paraCentavos = (valor: number | string | null | undefined) =>
  valor === null || valor === undefined || valor === "" ? null : Math.round(Number(valor) * 100);

export const dataBR = (iso: string | null) => (iso ? iso.slice(0, 10).split("-").reverse().join("/") : "—");

export const hoje = () => new Date().toLocaleDateString("sv-SE"); // AAAA-MM-DD no fuso local

export const STATUS_OS: Record<string, string> = { aberta: "Aberta", saiu: "Saiu", voltou: "Voltou" };
