import { Component, computed, inject, signal } from "@angular/core";
import { FormsModule } from "@angular/forms";
import { ActivatedRoute, RouterLink } from "@angular/router";
import { dataBR, db, hoje, Marca, normalizar, STATUS_OS } from "../db";
import { avisar, confirmar } from "../dialogo";

interface OsResumo {
  id: number;
  cliente: string;
  local: string | null;
  data_evento: string;
  status: string;
  dj_rafael: number;
}

@Component({
  selector: "app-os-lista",
  imports: [FormsModule, RouterLink],
  templateUrl: "./os-lista.component.html",
})
export class OsListaComponent {
  dataBR = dataBR;
  STATUS_OS = STATUS_OS;
  marca: Marca = inject(ActivatedRoute).snapshot.data["marca"];
  titulo = this.marca === "connect" ? "OS Connect" : "OS Cenário";

  lista = signal<OsResumo[]>([]);
  // Locais com layout (modelo) desta empresa: atalho para abrir a OS já preenchida.
  layouts = signal<{ local_id: number; nome: string; itens: number }[]>([]);
  busca = signal("");
  periodo = signal<"proximas" | "passadas" | "todas">("proximas");
  status = signal("");
  filtrados = computed(() => {
    const b = normalizar(this.busca());
    const h = hoje();
    const lista = this.lista().filter(
      (o) =>
        (!this.status() || o.status === this.status()) &&
        (this.periodo() === "todas" || (this.periodo() === "proximas" ? o.data_evento >= h : o.data_evento < h)) &&
        normalizar(`${o.id} ${o.cliente} ${o.local ?? ""}`).includes(b),
    );
    // Próximas: a mais perto primeiro. Passadas/todas: a mais recente primeiro.
    return this.periodo() === "proximas" ? lista.reverse() : lista;
  });

  constructor() {
    this.carregar();
  }

  async carregar() {
    const conn = await db;
    this.layouts.set(
      await conn.select(
        `SELECT m.local_id, l.nome, COUNT(mi.equipamento_id) AS itens
         FROM modelos m JOIN locais l ON l.id = m.local_id LEFT JOIN modelo_itens mi ON mi.modelo_id = m.id
         WHERE m.marca = $1 GROUP BY m.id ORDER BY l.nome`,
        [this.marca],
      ),
    );
    this.lista.set(
      await conn.select<OsResumo[]>(
        `SELECT id, cliente, local, data_evento, status, dj_rafael
         FROM os WHERE marca = $1 ORDER BY data_evento DESC, id DESC`,
        [this.marca],
      ),
    );
  }

  async excluir(o: OsResumo) {
    if (!(await confirmar(`Excluir a OS nº ${o.id} (${o.cliente})? Os itens reservados voltam a ficar livres.`))) return;
    try {
      const conn = await db;
      // Filhos apagados à mão: não dependemos do ON DELETE CASCADE estar ligado no servidor.
      await conn.transacao(async (tx) => {
        for (const t of ["os_itens", "os_veiculos", "os_equipe"]) await tx.execute(`DELETE FROM ${t} WHERE os_id = $1`, [o.id]);
        await tx.execute("DELETE FROM os WHERE id = $1", [o.id]);
      });
      await this.carregar();
    } catch (e) {
      await avisar(`Erro ao excluir: ${e}`);
    }
  }
}
