// Adaptador do cliente Turso (libSQL) para a interface que as telas usam: select / execute / transacao.
// Sem imports de valor: o teste carrega este arquivo direto no Node com o cliente local.
import type { Client, InStatement, ResultSet, Transaction } from "@libsql/client";

type Valor = string | number | null;

export interface Conexao {
  select<T>(sql: string, params?: Valor[]): Promise<T>;
  execute(sql: string, params?: Valor[]): Promise<{ rowsAffected: number; lastInsertId: number }>;
}

// As telas escrevem $1, $2…; no SQLite isso seria parâmetro com nome. ?1, ?2… é posicional e liga com o array.
const stmt = (sql: string, params: Valor[] = []): InStatement => ({ sql: sql.replace(/\$(\d+)/g, "?$1"), args: params });

// Linhas viram objetos simples { coluna: valor } (o Row do libsql também tem índices numéricos).
const linhas = (r: ResultSet) => r.rows.map((row) => Object.fromEntries(r.columns.map((c, i) => [c, row[i]])));

function sobre(alvo: Client | Transaction): Conexao {
  return {
    select: async <T>(sql: string, params?: Valor[]) => linhas(await alvo.execute(stmt(sql, params))) as T,
    execute: async (sql: string, params?: Valor[]) => {
      const r = await alvo.execute(stmt(sql, params));
      return { rowsAffected: r.rowsAffected, lastInsertId: Number(r.lastInsertRowid) };
    },
  };
}

export function adaptar(cliente: Client) {
  return {
    ...sobre(cliente),
    /** Tudo dentro de `fn` grava junto ou nada grava. "write" trava outros gravadores: duas pessoas não reservam o último item ao mesmo tempo. */
    async transacao<T>(fn: (tx: Conexao) => Promise<T>): Promise<T> {
      const tx = await cliente.transaction("write");
      try {
        const r = await fn(sobre(tx));
        await tx.commit();
        return r;
      } catch (e) {
        await tx.rollback();
        throw e;
      } finally {
        tx.close();
      }
    },
  };
}

export type Banco = ReturnType<typeof adaptar>;
