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

// ===== Histórico: quem criou, alterou ou excluiu o quê =====

// Só os cadastros principais (os_itens etc. são detalhe da OS e entram como "alterou OS").
const RESUMO: Record<string, (r: any) => string> = {
  os: (r) => `nº ${r.id} · ${r.cliente} · ${r.data_evento} · ${r.status}`,
  equipamentos: (r) => [r.nome, r.modelo, r.cor, r.tamanho].filter(Boolean).join(" ") + ` (qtd ${r.qtd_total})`,
  pessoas: (r) => r.nome,
  veiculos: (r) => [r.modelo, r.placa].filter(Boolean).join(" "),
  locais: (r) => `${r.nome} (${r.cidade})`,
  modelos: (r) => `layout do local #${r.local_id}`,
  orcamentos: (r) => [`nº ${r.id}`, r.cliente, r.data_evento].filter(Boolean).join(" · "),
  pacotes: (r) => r.nome,
  usuarios: (r) => `${r.nome} (login ${r.login})`, // nunca grava hash/salt
};
const ACAO: Record<string, "criou" | "alterou" | "excluiu"> = { INSERT: "criou", UPDATE: "alterou", DELETE: "excluiu" };
const COMANDO = /^\s*(INSERT|UPDATE|DELETE)\b(?:\s+OR\s+\w+)?\s+(?:INTO\s+|FROM\s+)?(\w+)/i;

function comHistorico(c: Conexao, quem: () => string | null): Conexao {
  return {
    select: c.select,
    async execute(sql, params = []) {
      const m = sql.match(COMANDO);
      const tabela = m?.[2].toLowerCase() ?? "";
      if (!m || !RESUMO[tabela]) return c.execute(sql, params);
      const acao = ACAO[m[1].toUpperCase()];
      // Convenção do app: UPDATE/DELETE terminam com "WHERE id = $último".
      const idAlvo = acao === "criou" ? null : typeof params.at(-1) === "number" ? (params.at(-1) as number) : null;
      const linha = async (id: number | null) =>
        id == null ? undefined : (await c.select<any[]>(`SELECT * FROM ${tabela} WHERE id = $1`, [id]))[0];
      const antes = acao === "excluiu" ? await linha(idAlvo) : undefined; // depois de excluir não dá mais para ler
      const r = await c.execute(sql, params);
      if (r.rowsAffected > 0) {
        const id = acao === "criou" ? r.lastInsertId : idAlvo;
        const reg = antes ?? (await linha(id));
        await c.execute(
          "INSERT INTO historico (usuario, acao, tabela, registro_id, detalhe) VALUES ($1, $2, $3, $4, $5)",
          [quem(), acao, tabela, id, reg ? RESUMO[tabela](reg) : null],
        );
      }
      return r;
    },
  };
}

/** Mesmo banco, gravando no histórico cada criação/alteração/exclusão feita pelo usuário de `quem()`. */
export function auditar(b: Banco, quem: () => string | null): Banco {
  const c = comHistorico(b, quem);
  return {
    select: c.select,
    // Alteração e histórico na mesma transação: ou grava os dois, ou nenhum.
    execute: (sql, params) =>
      COMANDO.test(sql) ? b.transacao((tx) => comHistorico(tx, quem).execute(sql, params)) : c.execute(sql, params),
    transacao: (fn) => b.transacao((tx) => fn(comHistorico(tx, quem))),
  };
}

/**
 * Falha de conexão (sem internet, servidor fora), e não erro de dado ou de configuração.
 * fetch sem rede: TypeError "Failed to fetch" (WebView2) / "fetch failed" (Node) / "Load failed" e afins (WebKit, no Mac).
 * Servidor indisponível: HTTP 502/503/504. Token ou URL errados (401/404) NÃO contam: isso é configuração.
 */
export function ehErroDeRede(e: unknown): boolean {
  const msg = String((e as Error)?.message ?? e);
  return (e instanceof TypeError && /fetch|network|load failed|offline|could not (be found|connect)|timed out/i.test(msg)) || /HTTP status 50[234]\b/.test(msg);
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
