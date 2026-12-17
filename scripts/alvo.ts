// Qual banco os scripts usam: TESTE por padrão; PRODUÇÃO só com --producao (mesmo banco do instalador).
export const producao = process.argv.includes("--producao");
export const { TURSO } = producao
  ? await import("../src/app/config.producao.ts")
  : await import("../src/app/config.local.ts");
// Argumentos sem "--" (ex.: caminho de arquivo), ignorando a flag de banco.
export const args = process.argv.slice(2).filter((a) => !a.startsWith("--"));
console.log(`banco: ${producao ? "PRODUÇÃO" : "teste"} (${TURSO.url})`);
