import { signal } from "@angular/core";
import { db } from "../db";
import { tamanhoReduzido, type Foto } from "./fotos-regras";

/** Miniaturas já lidas (id da foto -> endereço para <img>). Uma foto nunca muda: trocar cria outra. */
export const minis = signal(new Map<number, string>());

export const enderecoFoto = (base64: string) => `data:image/jpeg;base64,${base64}`;

/** Lê do banco só as miniaturas que faltam. */
export async function carregarMinis(ids: (number | null)[]) {
  const faltam = [...new Set(ids)].filter((id): id is number => !!id && !minis().has(id));
  const conn = await db;
  for (let i = 0; i < faltam.length; i += 50) {
    const lote = faltam.slice(i, i + 50);
    const fotos = await conn.select<{ id: number; mini: string }[]>(
      `SELECT id, mini FROM fotos WHERE id IN (${lote.map((_, n) => `$${n + 1}`).join(",")})`, lote);
    minis.update((m) => new Map([...m, ...fotos.map((f) => [f.id, enderecoFoto(f.mini)] as const)]));
  }
}

function desenhar(img: HTMLImageElement, max: number, qualidades: number[], limite: number): string {
  const { largura, altura } = tamanhoReduzido(img.naturalWidth, img.naturalHeight, max);
  const c = document.createElement("canvas");
  c.width = largura;
  c.height = altura;
  const g = c.getContext("2d")!;
  g.fillStyle = "#fff"; // PNG transparente viraria preto em JPEG
  g.fillRect(0, 0, largura, altura);
  g.drawImage(img, 0, 0, largura, altura);
  let base64 = "";
  for (const q of qualidades) {
    base64 = c.toDataURL("image/jpeg", q).split(",")[1];
    if (base64.length <= limite) break;
  }
  return base64;
}

/** Reduz a foto escolhida para o tamanho do orçamento e faz a miniatura das listas. */
export async function lerFoto(arquivo: File): Promise<Foto> {
  const url = URL.createObjectURL(arquivo);
  try {
    const img = new Image(); // <img> respeita a rotação da câmera e, no Mac, abre HEIC
    img.src = url;
    await img.decode().catch(() => {
      throw new Error(`Não foi possível abrir "${arquivo.name}". Use uma foto JPG, PNG ou HEIC.`);
    });
    return { jpeg: desenhar(img, 1000, [0.82, 0.7, 0.55], 220_000), mini: desenhar(img, 240, [0.75], Infinity) };
  } finally {
    URL.revokeObjectURL(url);
  }
}
