// Lista (padrão) ou apaga (--apagar) os registros de demonstração: tudo cujo nome/cliente/modelo começa com "DEMO ".
// Uso: node scripts/apagar-demo.ts [--apagar]
import { createClient } from "@libsql/client/web";
import { adaptar } from "../src/app/banco.ts";
import { TURSO } from "../src/app/config.local.ts";

const db = adaptar(createClient(TURSO));
const apagar = process.argv.includes("--apagar");

const listar = async () => ({
  os: await db.select<any[]>("SELECT id, cliente AS nome FROM os WHERE cliente LIKE 'DEMO %'"),
  equipamentos: await db.select<any[]>("SELECT id, nome FROM equipamentos WHERE nome LIKE 'DEMO %'"),
  pessoas: await db.select<any[]>("SELECT id, nome FROM pessoas WHERE nome LIKE 'DEMO %'"),
  veiculos: await db.select<any[]>("SELECT id, modelo AS nome FROM veiculos WHERE modelo LIKE 'DEMO %'"),
});

const antes = await listar();
for (const [tabela, linhas] of Object.entries(antes)) {
  console.log(`${tabela}: ${linhas.length ? linhas.map((l) => `#${l.id} ${l.nome}`).join(", ") : "nada"}`);
}

if (apagar) {
  await db.transacao(async (tx) => {
    for (const { id } of antes.os) {
      for (const t of ["os_itens", "os_veiculos", "os_equipe"]) await tx.execute(`DELETE FROM ${t} WHERE os_id = $1`, [id]);
      await tx.execute("DELETE FROM os WHERE id = $1", [id]);
    }
    // Cadastros DEMO só saem se não estiverem em OS de verdade.
    await tx.execute("DELETE FROM equipamentos WHERE nome LIKE 'DEMO %' AND id NOT IN (SELECT equipamento_id FROM os_itens)");
    await tx.execute(
      "DELETE FROM pessoas WHERE nome LIKE 'DEMO %' AND id NOT IN (SELECT pessoa_id FROM os_equipe) AND id NOT IN (SELECT motorista_id FROM os_veiculos WHERE motorista_id IS NOT NULL)",
    );
    await tx.execute("DELETE FROM veiculos WHERE modelo LIKE 'DEMO %' AND id NOT IN (SELECT veiculo_id FROM os_veiculos)");
  });
  const depois = await listar();
  const sobrou = Object.values(depois).reduce((n, l) => n + l.length, 0);
  console.log(sobrou ? `ATENÇÃO: sobraram ${sobrou} registros DEMO (em uso por OS reais)` : "apagado: nenhum registro DEMO restante");
}
