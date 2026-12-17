// Importa dados/locais.csv (separado por ";", 1ª linha = cabeçalho) para a tabela locais do Turso.
// Pode rodar de novo: local com mesmo nome na mesma cidade é ignorado.
// Uso: node scripts/importar-locais.ts [arquivo.csv]
import { createClient } from "@libsql/client/web";
import { readFileSync } from "node:fs";
import { TURSO } from "../src/app/config.local.ts";

const arquivo = process.argv[2] ?? new URL("../dados/locais.csv", import.meta.url);
const [cabecalho, ...linhas] = readFileSync(arquivo, "utf8").replace(/^﻿/, "").split(/\r?\n/).filter((l) => l.trim());
const colunas = cabecalho.split(";");
const esperado = ["nome", "tipo", "cidade", "bairro", "endereco", "telefone", "email", "capacidade", "fonte", "observacao", "confirmar"];
if (colunas.join() !== esperado.join()) throw new Error(`Cabeçalho inesperado: ${cabecalho}`);

const registros = linhas.map((linha, i) => {
  const v = linha.split(";").map((s) => s.trim() || null);
  if (v.length !== esperado.length) throw new Error(`Linha ${i + 2}: ${v.length} campos, esperado ${esperado.length}`);
  if (!v[0] || !v[2]) throw new Error(`Linha ${i + 2}: nome e cidade são obrigatórios`);
  return [...v.slice(0, 10), v[10]?.toLowerCase() === "sim" ? 1 : 0];
});

const cliente = createClient(TURSO);
const antes = Number((await cliente.execute("SELECT COUNT(*) FROM locais")).rows[0][0]);
// Um lote atômico: ou entra tudo, ou nada.
await cliente.batch(
  registros.map((args) => ({
    sql: `INSERT OR IGNORE INTO locais (nome, tipo, cidade, bairro, endereco, telefone, email, capacidade, fonte, obs, confirmar)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    args,
  })),
  "write",
);
const depois = Number((await cliente.execute("SELECT COUNT(*) FROM locais")).rows[0][0]);
console.log(`lidos: ${registros.length} | novos: ${depois - antes} | já existiam: ${registros.length - (depois - antes)} | total no banco: ${depois}`);
