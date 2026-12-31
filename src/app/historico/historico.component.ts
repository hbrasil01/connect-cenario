import { Component, computed, signal } from "@angular/core";
import { FormsModule } from "@angular/forms";
import { db, normalizar } from "../db";

interface Registro { id: number; quando: string; usuario: string | null; acao: string; tabela: string; registro_id: number | null; detalhe: string | null }

const NOME_TABELA: Record<string, string> = {
  os: "OS",
  equipamentos: "Equipamento",
  orcamentos: "Orçamento",
  pacotes: "Pacote",
  pessoas: "Funcionário",
  veiculos: "Veículo",
  locais: "Local",
  usuarios: "Usuário",
  modelos: "Layout",
};

@Component({
  selector: "app-historico",
  imports: [FormsModule],
  templateUrl: "./historico.component.html",
})
export class HistoricoComponent {
  NOME_TABELA = NOME_TABELA;
  registros = signal<Registro[]>([]);
  busca = signal("");
  quem = signal("");
  pessoas = computed(() => [...new Set(this.registros().map((r) => r.usuario ?? "(sem login)"))].sort());
  filtrados = computed(() => {
    const b = normalizar(this.busca());
    return this.registros().filter(
      (r) =>
        (!this.quem() || (r.usuario ?? "(sem login)") === this.quem()) &&
        normalizar(`${NOME_TABELA[r.tabela] ?? r.tabela} ${r.detalhe ?? ""} ${r.registro_id ?? ""}`).includes(b),
    );
  });

  constructor() {
    this.carregar();
  }

  async carregar() {
    const conn = await db;
    // shortcut: mostra só os 1000 mais recentes; se precisar de mais, paginar por data.
    this.registros.set(await conn.select<Registro[]>("SELECT * FROM historico ORDER BY id DESC LIMIT 1000"));
  }

  // O banco guarda em UTC; mostra no horário do computador.
  quandoLocal(q: string) {
    return new Date(q.replace(" ", "T") + "Z").toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
  }
}
