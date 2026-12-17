// Adaptador do cliente Turso (libSQL) para a interface que as telas usam: select / execute / transacao.
// Sem imports de valor: o teste carrega este arquivo direto no Node com o cliente local.
import type { Client, InStatement, ResultSet, Transaction } from "@libsql/client";

export type Valor = string | number | null;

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

/**
 * Falha de conexão (sem internet, servidor fora), e não erro de dado ou de configuração.
 * fetch sem rede: TypeError "Failed to fetch" (WebView2) / "fetch failed" (Node).
 * Servidor indisponível: HTTP 502/503/504. Token ou URL errados (401/404) NÃO contam: isso é configuração.
 */
export function ehErroDeRede(e: unknown): boolean {
  const msg = String((e as Error)?.message ?? e);
  return (e instanceof TypeError && /fetch|network/i.test(msg)) || /HTTP status 50[234]\b/.test(msg);
}

/** Mesmo banco, avisando `conexao(false)` quando uma consulta falha por rede e `conexao(true)` quando uma funciona. */
export function vigiar(b: Banco, conexao: (ok: boolean) => void): Banco {
  const v = async <T>(p: Promise<T>): Promise<T> => {
    try {
      const r = await p;
      conexao(true);
      return r;
    } catch (e) {
      if (ehErroDeRede(e)) conexao(false);
      throw e;
    }
  };
  return {
    select: <T>(sql: string, params?: Valor[]) => v(b.select<T>(sql, params)),
    execute: (sql: string, params?: Valor[]) => v(b.execute(sql, params)),
    transacao: <T>(fn: (tx: Conexao) => Promise<T>) => v(b.transacao(fn)),
  };
}
