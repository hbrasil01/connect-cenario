// Cria dados de exemplo (prefixo "DEMO ") para apresentação. Apagar depois com: node scripts/apagar-demo.ts --apagar
import { createClient } from "@libsql/client/web";
import { adaptar } from "../src/app/banco.ts";
import { TURSO } from "../src/app/config.local.ts";

const db = adaptar(createClient(TURSO));

// Datas relativas a hoje para aparecer em "Próximos".
const dia = (d: number) => new Date(Date.now() + d * 864e5).toLocaleDateString("sv-SE");

await db.transacao(async (tx) => {
  const ins = async (sql: string, p: (string | number | null)[]) => (await tx.execute(sql, p)).lastInsertId;
  const v: Record<string, number> = {};
  for (const [m, p] of [["HR", "RIO2A15"], ["Fiorino", "KXT4B22"], ["Kombi", "LPA7C31"], ["Caminhão Mercedes", "MBZ1D09"], ["Hilux", "HLX3E44"]]) {
    v[m] = await ins("INSERT INTO veiculos (modelo, placa) VALUES ($1, $2)", [`DEMO ${m}`, p]);
  }
  const p: Record<string, number> = {};
  for (const [n, t, val] of [["João Silva", "fixo", 20000], ["Maria Souza", "freelancer", 18000], ["Carlos Lima", "freelancer", 15000], ["Paulo Reis", "freelancer", 15000]] as const) {
    p[n] = await ins("INSERT INTO pessoas (nome, telefone, tipo, valor_padrao_centavos) VALUES ($1, $2, $3, $4)", [`DEMO ${n}`, "(24) 99999-0000", t, val]);
  }
  const e: Record<string, number> = {};
  const equip = [
    ["connect", "Som", "Caixa ativa", "JBL EON 715", "Preta", null, null, 6],
    ["connect", "Som", "Subwoofer", "JBL EON 718S", "Preta", null, null, 2],
    ["connect", "Microfone", "Microfone sem fio", "Shure SLX", "Preto", null, null, 4],
    ["connect", "Estrutura", "Pedestal de caixa", "Ultimate TS-80", "Preto", null, null, 8],
    ["connect", "Gerador", "Gerador", "Toyama 50kVA", null, null, null, 1],
    ["connect", "Cabos", "Cabo de gerador", "PP 4x10mm", null, "30 m", null, 3],
    ["cenario", "Lustre", "Lustre gota", "Cristal", "Dourado", "G 80 cm", "Cristal", 3],
    ["cenario", "Lustre", "Lustre gota", "Cristal", "Dourado", "P 40 cm", "Cristal", 8],
    ["cenario", "Cortina", "Cortina", "Voil", "Branca", "3×6 m", "Voil", 10],
    ["cenario", "Mobiliário", "Mesa imperial", "Madeira rústica", "Natural", "2,40 m", "Madeira", 6],
  ] as const;
  for (const [marca, cat, nome, modelo, cor, tam, mat, q] of equip) {
    e[`${nome} ${tam ?? ""}`.trim()] = await ins(
      "INSERT INTO equipamentos (marca, categoria, nome, modelo, cor, tamanho, material, qtd_total) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)",
      [marca, cat, `DEMO ${nome}`, modelo, cor, tam, mat, q],
    );
  }
  const os1 = await ins(
    `INSERT INTO os (cliente, contato, local, data_evento, hora_saida, hora_montagem, hora_evento, retorno_previsto, marca, dj_rafael, cache_rafael_centavos)
     VALUES ($1,$2,$3,$4,'14:00','15:30','19:00',$5,'connect',1,500000)`,
    ["DEMO Casamento Ana e Pedro", "Ana · (21) 98888-0000", "Fazenda Vale Imperial – Estrada Retiro das Pedras, 191, Pedro do Rio", dia(16), `${dia(17)}T03:00`],
  );
  for (const [k, q] of [["Caixa ativa", 4], ["Subwoofer", 2], ["Microfone sem fio", 2], ["Pedestal de caixa", 4], ["Gerador", 1], ["Cabo de gerador 30 m", 2]] as const) {
    await tx.execute("INSERT INTO os_itens (os_id, equipamento_id, qtd) VALUES ($1,$2,$3)", [os1, e[k], q]);
  }
  await tx.execute("INSERT INTO os_veiculos (os_id, veiculo_id, motorista_id) VALUES ($1,$2,$3)", [os1, v["HR"], p["João Silva"]]);
  await tx.execute("INSERT INTO os_veiculos (os_id, veiculo_id, motorista_id) VALUES ($1,$2,$3)", [os1, v["Hilux"], p["Carlos Lima"]]);
  await tx.execute("INSERT INTO os_equipe (os_id, pessoa_id, funcao, valor_pago_centavos) VALUES ($1,$2,'Técnico de som',20000)", [os1, p["João Silva"]]);
  await tx.execute("INSERT INTO os_equipe (os_id, pessoa_id, funcao, valor_pago_centavos) VALUES ($1,$2,'Montagem',15000)", [os1, p["Carlos Lima"]]);

  const os2 = await ins(
    `INSERT INTO os (cliente, contato, local, data_evento, hora_saida, hora_montagem, hora_evento, retorno_previsto, marca)
     VALUES ($1,$2,$3,$4,'09:00','10:00','19:00',$5,'cenario')`,
    ["DEMO Casamento Ana e Pedro", "Ana · (21) 98888-0000", "Fazenda Vale Imperial – Estrada Retiro das Pedras, 191, Pedro do Rio", dia(16), `${dia(17)}T05:00`],
  );
  for (const [k, q] of [["Lustre gota G 80 cm", 3], ["Lustre gota P 40 cm", 6], ["Cortina 3×6 m", 8], ["Mesa imperial 2,40 m", 4]] as const) {
    await tx.execute("INSERT INTO os_itens (os_id, equipamento_id, qtd) VALUES ($1,$2,$3)", [os2, e[k], q]);
  }
  await tx.execute("INSERT INTO os_veiculos (os_id, veiculo_id, motorista_id) VALUES ($1,$2,$3)", [os2, v["Caminhão Mercedes"], p["Paulo Reis"]]);
  await tx.execute("INSERT INTO os_equipe (os_id, pessoa_id, funcao, valor_pago_centavos) VALUES ($1,$2,'Cenografia',18000)", [os2, p["Maria Souza"]]);

  const os3 = await ins(
    `INSERT INTO os (cliente, local, data_evento, hora_saida, hora_evento, retorno_previsto, marca, dj_rafael, cache_rafael_centavos, cache_rafael_recebido)
     VALUES ($1,$2,$3,'16:00','20:00',$4,'connect',1,450000,1)`,
    ["DEMO Casamento Bia e Caio", "Castelo de Itaipava – BR-040, km 56", dia(30), `${dia(31)}T04:00`],
  );
  await tx.execute("INSERT INTO os_itens (os_id, equipamento_id, qtd) VALUES ($1,$2,$3)", [os3, e["Caixa ativa"], 4]);
  await tx.execute("INSERT INTO os_veiculos (os_id, veiculo_id) VALUES ($1,$2)", [os3, v["Fiorino"]]);
  console.log(`OS criadas: ${os1}, ${os2}, ${os3}`);
});
