import { Component, computed, signal } from "@angular/core";
import { FormsModule } from "@angular/forms";
import { RouterLink } from "@angular/router";
import { dataBR, db, hoje, reais, STATUS_OS } from "../db";
import { avisar } from "../dialogo";

interface Show {
  id: number;
  cliente: string;
  local: string | null;
  data_evento: string;
  hora_evento: string | null;
  status: string;
  cache_rafael_centavos: number | null;
  cache_rafael_recebido: number;
}

@Component({
  selector: "app-rafael",
  imports: [FormsModule, RouterLink],
  templateUrl: "./rafael.component.html",
})
export class RafaelComponent {
  dataBR = dataBR;
  reais = reais;
  STATUS_OS = STATUS_OS;

  shows = signal<Show[]>([]);
  periodo = signal<"proximas" | "passadas" | "todas">("proximas");
  filtrados = computed(() => {
    const h = hoje();
    const p = this.periodo();
    const lista = this.shows().filter((s) => p === "todas" || (p === "proximas" ? s.data_evento >= h : s.data_evento < h));
    return p === "proximas" ? lista : [...lista].reverse();
  });
  totais = computed(() => {
    let recebido = 0;
    let aReceber = 0;
    for (const s of this.filtrados()) {
      if (s.cache_rafael_recebido) recebido += s.cache_rafael_centavos ?? 0;
      else aReceber += s.cache_rafael_centavos ?? 0;
    }
    return { recebido, aReceber, eventos: this.filtrados().length };
  });

  constructor() {
    this.carregar();
  }

  async carregar() {
    const conn = await db;
    this.shows.set(
      await conn.select<Show[]>(
        `SELECT id, cliente, local, data_evento, hora_evento, status, cache_rafael_centavos, cache_rafael_recebido
         FROM os WHERE marca = 'connect' AND dj_rafael = 1 ORDER BY data_evento, hora_evento`,
      ),
    );
  }

  async marcarRecebido(s: Show, caixa: HTMLInputElement) {
    const recebido = caixa.checked;
    try {
      const conn = await db;
      await conn.execute("UPDATE os SET cache_rafael_recebido = $1 WHERE id = $2", [recebido ? 1 : 0, s.id]);
    } catch (e) {
      caixa.checked = !recebido; // não gravou: a caixa volta ao que está no banco
      await avisar(`Erro ao salvar: ${e}`);
      return;
    }
    await this.carregar();
  }
}
