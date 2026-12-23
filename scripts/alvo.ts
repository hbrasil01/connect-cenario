// Qual banco os scripts usam: TESTE por padrão; PRODUÇÃO só com --producao (mesmo banco do instalador).
export const producao = process.argv.includes("--producao");
export const { TURSO } = producao
  ? await import("../src/app/config.producao.ts")
  : await import("../src/app/config.local.ts");
// Argumentos sem "--" (ex.: caminho de arquivo), ignorando a flag de banco.
export const args = process.argv.slice(2).filter((a) => !a.startsWith("--"));
// config.local.ts pode ser cópia do de produção (só para gerar o instalador): não deixa um comando "de teste" gravar lá.
if (!producao && !args.some((a) => a.startsWith("file:"))) {
  const prod = await import("../src/app/config.producao.ts").catch(() => null);
  if (prod?.TURSO.url === TURSO.url) {
    console.error("PARADO: config.local.ts aponta para o banco de PRODUÇÃO. Coloque nele um banco de teste, ou use --producao se é isso mesmo que quer.");
    process.exit(1);
  }
}
console.log(`banco: ${producao ? "PRODUÇÃO" : "teste"} (${TURSO.url})`);
