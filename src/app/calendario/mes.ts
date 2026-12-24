/** Dias mostrados no calendário de um mês (AAAA-MM), em semanas completas de domingo a sábado. Datas AAAA-MM-DD. */
export function diasDoMes(mes: string): string[] {
  const [a, m] = mes.split("-").map(Number);
  // UTC só para contar dias: não sofre com horário de verão nem fuso.
  const inicio = 1 - new Date(Date.UTC(a, m - 1, 1)).getUTCDay();
  const ultimo = new Date(Date.UTC(a, m, 0)).getUTCDate();
  const total = Math.ceil((ultimo - inicio + 1) / 7) * 7;
  return Array.from({ length: total }, (_, i) => new Date(Date.UTC(a, m - 1, inicio + i)).toISOString().slice(0, 10));
}

/** Mês anterior (-1) ou seguinte (+1). */
export function somarMes(mes: string, n: number): string {
  const [a, m] = mes.split("-").map(Number);
  return new Date(Date.UTC(a, m - 1 + n, 1)).toISOString().slice(0, 7);
}
