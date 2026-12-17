// Aplica as migrations (src-tauri/migrations/*.sql) que ainda não rodaram no banco Turso.
// Uso:  npm run migrar                       -> banco de TESTE (config.local.ts)
//       npm run migrar -- --producao          -> banco de PRODUÇÃO (config.producao.ts)
//       node scripts/migrar.ts file:teste.db  -> arquivo local (testes)
import { createClient } from "@libsql/client";
import { readdirSync, readFileSync } from "node:fs";
import { args, TURSO } from "./alvo.ts";

const pasta = new URL("../src-tauri/migrations/", import.meta.url);
const cliente = args[0] ? createClient({ url: args[0] }) : createClient(TURSO);

await cliente.execute("CREATE TABLE IF NOT EXISTS _migracoes (versao INTEGER PRIMARY KEY, aplicada_em TEXT DEFAULT CURRENT_TIMESTAMP)");
const feitas = new Set((await cliente.execute("SELECT versao FROM _migracoes")).rows.map((r) => Number(r[0])));

for (const arquivo of readdirSync(pasta).filter((f) => f.endsWith(".sql")).sort()) {
  const versao = Number.parseInt(arquivo, 10); // "002_marcas.sql" -> 2
  if (feitas.has(versao)) continue;
  const sql = readFileSync(new URL(arquivo, pasta), "utf8");
  // Script e registro da versão no mesmo lote atômico: ou aplica tudo, ou nada.
  await cliente.batch([...sql.split(/;\s*$/m).map((s) => s.trim()).filter(Boolean), {
    sql: "INSERT INTO _migracoes (versao) VALUES (?)",
    args: [versao],
  }], "write");
  console.log(`aplicada: ${arquivo}`);
}

const fk = (await cliente.execute("PRAGMA foreign_keys")).rows[0]?.[0];
console.log(`migrations em dia. foreign_keys no servidor = ${fk} (o app não depende disso)`);
cliente.close();
