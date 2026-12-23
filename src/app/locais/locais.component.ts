import { Component, computed, signal } from "@angular/core";
import { FormsModule } from "@angular/forms";
import { openUrl } from "@tauri-apps/plugin-opener";
import { db, emUso, normalizar } from "../db";
import { avisar, confirmar } from "../dialogo";

interface Local {
  id: number; // 0 = ainda não salvo
  nome: string;
  tipo: string | null;
  cidade: string;
  bairro: string | null;
  endereco: string | null;
  telefone: string | null;
  email: string | null;
  fonte: string | null;
  obs: string | null;
  confirmar: number;
}

const CAMPOS = ["nome", "tipo", "cidade", "bairro", "endereco", "telefone", "email", "fonte", "obs"] as const;
const N = CAMPOS.length; // confirmar = $N+1, id = $N+2
const vazio = (s: string | null) => s?.trim() || null;

@Component({
  selector: "app-locais",
  imports: [FormsModule],
  templateUrl: "./locais.component.html",
})
export class LocaisComponent {
  locais = signal<Local[]>([]);
  busca = signal("");
  cidade = signal("");
  soConferir = signal(false);
  cidades = computed(() => [...new Set(this.locais().map((l) => l.cidade))].sort());
  tipos = computed(() => [...new Set(this.locais().map((l) => l.tipo).filter(Boolean))].sort() as string[]);
  filtrados = computed(() => {
    const b = normalizar(this.busca());
    return this.locais().filter(
      (l) =>
        (!this.cidade() || l.cidade === this.cidade()) &&
        (!this.soConferir() || l.confirmar) &&
        normalizar([l.nome, l.tipo, l.bairro, l.endereco, l.telefone].join(" ")).includes(b),
    );
  });
  editando = signal<Local | null>(null);
  erro = signal("");

  constructor() {
    this.carregar();
  }

  async carregar() {
    const conn = await db;
    this.locais.set(await conn.select<Local[]>(`SELECT * FROM locais ORDER BY cidade, nome`));
  }

  novo() {
    this.erro.set("");
    this.editando.set({
      id: 0, nome: "", tipo: "", cidade: this.cidade() || "Petrópolis", bairro: "", endereco: "", telefone: "",
      email: "", fonte: "", obs: "", confirmar: 0,
    });
  }

  editar(l: Local) {
    this.erro.set("");
    this.editando.set({ ...l });
  }

  // Link só para endereço web; o campo fonte também guarda nomes de documentos.
  ehUrl(s: string | null) {
    return !!s && /^https?:\/\//.test(s);
  }

  // Na janela do Tauri um link comum não abre o navegador; o plugin opener abre no navegador padrão.
  async abrir(url: string) {
    if ("__TAURI_INTERNALS__" in window) await openUrl(url);
    else window.open(url, "_blank", "noopener");
  }

  async salvar() {
    const l = this.editando()!;
    if (!l.nome.trim() || !l.cidade.trim()) {
      this.erro.set("Informe nome e cidade.");
      return;
    }
    const valores = [...CAMPOS.map((c) => vazio(l[c])), l.confirmar ? 1 : 0];
    try {
      const conn = await db;
      if (l.id) {
        await conn.execute(
          `UPDATE locais SET ${CAMPOS.map((c, i) => `${c} = $${i + 1}`).join(", ")}, confirmar = $${N + 1} WHERE id = $${N + 2}`,
          [...valores, l.id],
        );
      } else {
        await conn.execute(
          `INSERT INTO locais (${CAMPOS.join(", ")}, confirmar) VALUES (${CAMPOS.map((_, i) => `$${i + 1}`).join(", ")}, $${N + 1})`,
          valores,
        );
      }
      this.editando.set(null);
      await this.carregar();
    } catch (e) {
      this.erro.set(String(e).includes("UNIQUE") ? "Já existe um local com esse nome nessa cidade." : `Erro ao salvar: ${e}`);
    }
  }

  async excluir(l: Local) {
    if (!(await confirmar(`Excluir ${l.nome} (${l.cidade})?`))) return;
    try {
      const conn = await db;
      // Conferência e exclusão na mesma transação: ninguém usa o cadastro entre uma e outra.
      const emUsoPor = await conn.transacao(async (tx) => {
        if (await emUso(tx, "modelos", "local_id", l.id)) return "Este local tem layout de OS salvo e não pode ser excluído.";
        await tx.execute("DELETE FROM locais WHERE id = $1", [l.id]);
        return "";
      });
      if (emUsoPor) {
        await avisar(emUsoPor);
        return;
      }
      await this.carregar();
    } catch (e) {
      await avisar(`Erro ao excluir: ${e}`);
    }
  }
}
