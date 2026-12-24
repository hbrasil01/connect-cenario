import type { Client } from "@libsql/client";

/** Aplica a migration 008 ao abrir o app, para ninguém precisar rodar script. Mesmo registro que o scripts/migrar.ts usa. */
export async function atualizarBanco(cliente: Client, sql008: string) {
  const pronto = async () =>
    (await cliente.execute("PRAGMA table_info(pessoas)")).rows.some((r) => r["name"] === "dj");
  if (await pronto()) return;
  try {
    await cliente.batch(
      [
        "CREATE TABLE IF NOT EXISTS _migracoes (versao INTEGER PRIMARY KEY, aplicada_em TEXT DEFAULT CURRENT_TIMESTAMP)",
        ...sql008.split(/;\s*$/m).map((s) => s.trim()).filter(Boolean),
        "INSERT INTO _migracoes (versao) VALUES (8)",
      ],
      "write", // tudo ou nada
    );
  } catch (e) {
    if (!(await pronto())) throw e; // outro computador pode ter aplicado ao mesmo tempo
  }
}
