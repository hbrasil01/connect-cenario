import type { Client } from "@libsql/client";

// Coluna que só existe depois de cada migration: serve para saber se ela já rodou.
const MARCAS = { 8: ["pessoas", "dj"], 9: ["equipamentos", "foto_id"], 10: ["empresas", "contatos"] } as const;

/** Aplica as migrations 008 em diante ao abrir o app, para ninguém precisar rodar script. Mesmo registro que o scripts/migrar.ts usa. */
export async function atualizarBanco(cliente: Client, sqls: Record<keyof typeof MARCAS, string>) {
  for (const versao of [8, 9, 10] as const) {
    const [tabela, coluna] = MARCAS[versao];
    const pronto = async () => (await cliente.execute(`PRAGMA table_info(${tabela})`)).rows.some((r) => r["name"] === coluna);
    if (await pronto()) continue;
    try {
      await cliente.batch(
        [
          "CREATE TABLE IF NOT EXISTS _migracoes (versao INTEGER PRIMARY KEY, aplicada_em TEXT DEFAULT CURRENT_TIMESTAMP)",
          ...sqls[versao].split(/;\s*$/m).map((s) => s.trim()).filter(Boolean),
          `INSERT INTO _migracoes (versao) VALUES (${versao})`,
        ],
        "write", // tudo ou nada
      );
    } catch (e) {
      if (!(await pronto())) throw e; // outro computador pode ter aplicado ao mesmo tempo
    }
  }
}
