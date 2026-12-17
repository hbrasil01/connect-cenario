// Hash de senha com PBKDF2-SHA256 (Web Crypto: existe no app e no Node). Sem imports: o teste carrega direto.
const ITERACOES = 210_000; // recomendação OWASP para PBKDF2-SHA256

const hex = (b: ArrayBuffer | Uint8Array) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
const deHex = (s: string) => new Uint8Array(s.match(/../g)!.map((x) => parseInt(x, 16)));

async function derivar(senha: string, salt: Uint8Array<ArrayBuffer>) {
  const chave = await crypto.subtle.importKey("raw", new TextEncoder().encode(senha), "PBKDF2", false, ["deriveBits"]);
  return hex(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations: ITERACOES }, chave, 256));
}

/** Gera salt aleatório e o hash da senha. Guarde os dois; a senha não. */
export async function gerarHash(senha: string) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return { salt: hex(salt), hash: await derivar(senha, salt) };
}

/** Confere a senha contra o hash guardado, em tempo constante. */
export async function conferirSenha(senha: string, salt: string, hash: string) {
  const calc = await derivar(senha, deHex(salt));
  let dif = calc.length ^ hash.length;
  for (let i = 0; i < Math.min(calc.length, hash.length); i++) dif |= calc.charCodeAt(i) ^ hash.charCodeAt(i);
  return dif === 0;
}

/** Regra mínima de senha; "" se ok. */
export function problemaSenha(senha: string) {
  return senha.length < 6 ? "A senha precisa ter pelo menos 6 caracteres." : "";
}
