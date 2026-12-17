// Confere a conexão com o Turso usando o MESMO cliente do app (web) e o mesmo adaptador.
// Não deixa dados: o teste de gravação roda numa transação que é desfeita de propósito.
// Uso: npm run conferir
import { createClient } from "@libsql/client/web";
import { adaptar } from "../src/app/banco.ts";
import { TURSO } from "../src/app/config.local.ts";

const db = adaptar(createClient(TURSO));
const inicio = Date.now();

const tabelas = await db.select<{ name: string }[]>("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name");
console.log("tabelas:", tabelas.map((t) => t.name).join(", "));

const [{ n }] = await db.select<{ n: number }[]>("SELECT COUNT(*) AS n FROM os");
console.log("OS cadastradas:", n);

class Desfazer extends Error {}
try {
  await db.transacao(async (tx) => {
    const r = await tx.execute("INSERT INTO veiculos (modelo, placa) VALUES ($1, $2)", ["__teste__", null]);
    const [v] = await tx.select<{ modelo: string }[]>("SELECT modelo FROM veiculos WHERE id = $1", [r.lastInsertId]);
    console.log("gravação dentro da transação:", v.modelo === "__teste__" ? "ok" : "FALHOU");
    throw new Desfazer();
  });
} catch (e) {
  if (!(e instanceof Desfazer)) throw e;
}
const sobrou = await db.select<unknown[]>("SELECT 1 FROM veiculos WHERE modelo = '__teste__'");
console.log("transação desfeita sem deixar rastro:", sobrou.length === 0 ? "ok" : "FALHOU");
console.log(`tempo total: ${Date.now() - inicio} ms`);
