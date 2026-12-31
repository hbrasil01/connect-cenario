import { Component, computed, signal } from "@angular/core";
import { FormsModule } from "@angular/forms";
import { RouterLink } from "@angular/router";
import { dataBR, db, hoje, normalizar, STATUS_OS, usuario } from "../db";
import { avisar, confirmar } from "../dialogo";
import { soltarOs } from "../orcamentos/orcamentos-regras";
import { conflitosDaOs } from "../regras";
import { apagarRascunho, listarRascunhos, type Rascunho } from "./rascunho";

interface OsResumo {
  id: number;
  cliente: string;
  local: string | null;
  data_evento: string;
  data_desmontagem: string | null;
  status: string;
  djs: string | null;
}

@Component({
  selector: "app-os-lista",
  imports: [FormsModule, RouterLink],
  templateUrl: "./os-lista.component.html",
})
export class OsListaComponent {
  dataBR = dataBR;
  STATUS_OS = STATUS_OS;

  lista = signal<OsResumo[]>([]);
  // Locais com layout (modelo): atalho para abrir a OS já preenchida.
  layouts = signal<{ local_id: number; nome: string; itens: number }[]>([]);
  rascunhos = signal(listarRascunhos(usuario()!.id));
  busca = signal("");
  periodo = signal<"proximas" | "passadas" | "todas">("proximas");
  status = signal("");
  filtrados = computed(() => {
    const b = normalizar(this.busca());
    const h = hoje();
    const lista = this.lista().filter(
      (o) =>
        (!this.status() || o.status === this.status()) &&
        (this.periodo() === "todas" || (this.periodo() === "proximas" ? o.data_evento >= h || this.pendente(o) : o.data_evento < h)) &&
        normalizar(`${o.id} ${o.cliente} ${o.local ?? ""}`).includes(b),
    );
    // Próximas: a mais perto primeiro. Passadas/todas: a mais recente primeiro.
    return this.periodo() === "proximas" ? lista.reverse() : lista;
  });

  // Já passou da desmontagem e ninguém marcou que voltou: o material continua preso nesta OS.
  pendente(o: OsResumo) {
    return o.status !== "voltou" && (o.data_desmontagem || o.data_evento) < hoje();
  }

  constructor() {
    this.carregar();
  }

  async carregar() {
    const conn = await db;
    this.layouts.set(
      await conn.select(
        `SELECT m.local_id, l.nome, COUNT(mi.equipamento_id) AS itens
         FROM modelos m JOIN locais l ON l.id = m.local_id LEFT JOIN modelo_itens mi ON mi.modelo_id = m.id
         GROUP BY m.local_id ORDER BY l.nome`,
      ),
    );
    this.lista.set(
      await conn.select<OsResumo[]>(
        `SELECT id, cliente, local, data_evento, data_desmontagem, status,
                (SELECT group_concat(nome, ', ') FROM (
                   SELECT 'Rafael Justen' AS nome WHERE os.dj_rafael = 1
                   UNION ALL
                   SELECT p.nome FROM os_equipe oe JOIN pessoas p ON p.id = oe.pessoa_id WHERE oe.os_id = os.id AND oe.funcao = 'DJ')) AS djs
         FROM os ORDER BY data_evento DESC, id DESC`,
      ),
    );
  }

  quando(r: Rascunho<unknown>) {
    return new Date(r.em).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
  }

  ehNova(r: Rascunho<unknown>) {
    return r.chave.startsWith("nova");
  }

  async excluirRascunho(r: Rascunho<unknown>) {
    if (!(await confirmar(`Excluir o rascunho ${r.cliente ? `de ${r.cliente}` : "sem cliente"}? O que foi digitado nele será perdido.`))) return;
    apagarRascunho(usuario()!.id, r.chave);
    this.rascunhos.set(listarRascunhos(usuario()!.id));
  }

  async mudarStatus(o: OsResumo, campo: HTMLSelectElement) {
    const novo = campo.value;
    campo.value = o.status; // só muda na tela depois de gravado
    if (
      novo === "voltou" &&
      !(await confirmar(
        `Todo o material da OS nº ${o.id} (${o.cliente}) voltou?\n\nO que ainda não foi conferido será marcado como devolvido. Se faltou ou quebrou algo, cancele e anote dentro da OS.`,
        "Tudo voltou",
      ))
    ) return;
    try {
      const conn = await db;
      const problema = await conn.transacao(async (tx) => {
        const [atual] = await tx.select<{ status: string }[]>("SELECT status FROM os WHERE id = $1", [o.id]);
        if (atual?.status !== o.status) return "Esta OS foi alterada ou excluída em outro computador. Confira a lista atualizada.";
        // Voltar a ocupar (ou sair do galpão) exige que nada esteja em outra OS.
        if (novo === "saiu" || o.status === "voltou") {
          const conflitos = await conflitosDaOs(tx, o.id);
          if (conflitos.length) return `Não dá para mudar para ${STATUS_OS[novo]}:\n${conflitos.join("\n")}`;
        }
        if (novo === "voltou") await tx.execute("UPDATE os_itens SET qtd_retornada = qtd WHERE os_id = $1 AND qtd_retornada IS NULL", [o.id]);
        await tx.execute("UPDATE os SET status = $1 WHERE id = $2", [novo, o.id]);
        return "";
      });
      if (problema) await avisar(problema);
      await this.carregar();
    } catch (e) {
      await avisar(`Erro ao mudar o status: ${e}`);
    }
  }

  async excluir(o: OsResumo) {
    if (!(await confirmar(`Excluir a OS nº ${o.id} (${o.cliente})? Os itens reservados voltam a ficar livres.`))) return;
    try {
      const conn = await db;
      // Filhos apagados à mão: não dependemos do ON DELETE CASCADE estar ligado no servidor.
      await conn.transacao(async (tx) => {
        for (const t of ["os_itens", "os_veiculos", "os_equipe"]) await tx.execute(`DELETE FROM ${t} WHERE os_id = $1`, [o.id]);
        await soltarOs(tx, o.id);
        await tx.execute("DELETE FROM os WHERE id = $1", [o.id]);
      });
      await this.carregar();
    } catch (e) {
      await avisar(`Erro ao excluir: ${e}`);
    }
  }
}
