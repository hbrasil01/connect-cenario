// Copie este arquivo para config.local.ts (que fica fora do git) e preencha com os dados do Turso:
//   url:       painel do Turso > banco > "Connect" > URL (começa com libsql://)
//   authToken: painel do Turso > banco > "Create token" (leitura e escrita)
// Use um banco para desenvolvimento e outro para produção; troque aqui antes de gerar o instalador.
export const TURSO = {
  url: "libsql://SEU-BANCO.turso.io",
  authToken: "COLE-O-TOKEN-AQUI",
};
