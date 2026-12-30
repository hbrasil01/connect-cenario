import { Component, computed, inject, signal } from "@angular/core";
import { ActivatedRoute, RouterLink } from "@angular/router";
import { dataBR, db, hoje, STATUS_OS } from "../db";
import { diasDoMes, somarMes } from "./mes";

interface Festa { id: number; cliente: string; local: string | null; data_evento: string; hora_evento: string | null; status: string }

@Component({
  selector: "app-calendario",
  imports: [RouterLink],
  templateUrl: "./calendario.component.html",
})
export class CalendarioComponent {
  dataBR = dataBR;
  STATUS_OS = STATUS_OS;
  SEMANA = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
  hoje = hoje();

  // Voltando de uma OS aberta aqui: reabre no mesmo dia.
  dia = signal(inject(ActivatedRoute).snapshot.queryParamMap.get("dia") ?? this.hoje);
  mes = signal(this.dia().slice(0, 7));
  festas = signal<Festa[]>([]);
  erro = signal("");
  private consulta = 0;

  dias = computed(() => diasDoMes(this.mes()));
  porDia = computed(() => {
    const m = new Map<string, Festa[]>();
    for (const f of this.festas()) m.set(f.data_evento, [...(m.get(f.data_evento) ?? []), f]);
    return m;
  });
  doDia = computed(() => this.porDia().get(this.dia()) ?? []);
  totalMes = computed(() => this.festas().filter((f) => f.data_evento.startsWith(this.mes())).length);
  titulo = computed(() => {
    const [a, m] = this.mes().split("-").map(Number);
    return new Date(a, m - 1, 1).toLocaleDateString("pt-BR", { month: "long", year: "numeric" });
  });

  constructor() {
    this.carregar();
  }

  // Endereço para a OS voltar para este dia ao ser fechada.
  volta() {
    return `/calendario?dia=${this.dia()}`;
  }

  quantas(n: number) {
    return n === 0 ? "Nenhuma festa" : n === 1 ? "1 festa" : `${n} festas`;
  }

  mudarMes(n: number) {
    this.irPara(`${somarMes(this.mes(), n)}-01`);
  }

  irPara(dia: string) {
    this.dia.set(dia);
    if (dia.startsWith(this.mes())) return;
    this.mes.set(dia.slice(0, 7));
    this.festas.set([]);
    this.carregar();
  }

  async carregar() {
    const consulta = ++this.consulta;
    const dias = this.dias();
    this.erro.set("");
    try {
      const conn = await db;
      const festas = await conn.select<Festa[]>(
        `SELECT id, cliente, local, data_evento, hora_evento, status FROM os
         WHERE data_evento BETWEEN $1 AND $2 ORDER BY data_evento, hora_evento IS NULL, hora_evento, id`,
        [dias[0], dias[dias.length - 1]],
      );
      if (consulta === this.consulta) this.festas.set(festas); // trocou de mês enquanto consultava: vale o mais novo
    } catch (e) {
      if (consulta === this.consulta) this.erro.set(`Erro ao carregar o calendário: ${e}`);
    }
  }
}
