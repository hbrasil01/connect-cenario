import { Component, computed, signal } from "@angular/core";
import { FormsModule } from "@angular/forms";
import { db, emUso, normalizar, paraCentavos, reais } from "../db";
import { avisar, confirmar } from "../dialogo";

interface Pessoa {
  id: number;
  nome: string;
  telefone: string | null;
  tipo: "fixo" | "freelancer";
  valor_padrao_centavos: number | null;
  dj: number;
}

interface Form {
  id: number; // 0 = ainda não salvo
  nome: string;
  telefone: string;
  tipo: "fixo" | "freelancer";
  valor: number | null; // em reais
  dj: boolean;
}

@Component({
  selector: "app-pessoas",
  imports: [FormsModule],
  templateUrl: "./pessoas.component.html",
})
export class PessoasComponent {
  reais = reais;
  pessoas = signal<Pessoa[]>([]);
  busca = signal("");
  tipo = signal("");
  filtrados = computed(() => {
    const b = normalizar(this.busca());
    return this.pessoas().filter(
      (p) => (!this.tipo() || (this.tipo() === "dj" ? p.dj : p.tipo === this.tipo())) && normalizar(`${p.nome} ${p.telefone ?? ""}`).includes(b),
    );
  });
  editando = signal<Form | null>(null);
  erro = signal("");

  constructor() {
    this.carregar();
  }

  async carregar() {
    const conn = await db;
    this.pessoas.set(
      await conn.select<Pessoa[]>("SELECT id, nome, telefone, tipo, valor_padrao_centavos, dj FROM pessoas ORDER BY nome"),
    );
  }

  novo() {
    this.erro.set("");
    this.editando.set({ id: 0, nome: "", telefone: "", tipo: "freelancer", valor: null, dj: false });
  }

  editar(p: Pessoa) {
    this.erro.set("");
    this.editando.set({
      id: p.id,
      nome: p.nome,
      telefone: p.telefone ?? "",
      tipo: p.tipo,
      valor: p.valor_padrao_centavos == null ? null : p.valor_padrao_centavos / 100,
      dj: !!p.dj,
    });
  }

  async salvar() {
    const f = this.editando()!;
    const nome = f.nome.trim();
    const valor = paraCentavos(f.valor);
    if (!nome) {
      this.erro.set("Informe o nome.");
      return;
    }
    if (valor !== null && (Number.isNaN(valor) || valor < 0)) {
      this.erro.set("Valor por evento inválido.");
      return;
    }
    const campos = [nome, f.telefone.trim() || null, f.tipo, valor, f.dj ? 1 : 0];
    try {
      const conn = await db;
      if (f.id) {
        await conn.execute(
          "UPDATE pessoas SET nome = $1, telefone = $2, tipo = $3, valor_padrao_centavos = $4, dj = $5 WHERE id = $6",
          [...campos, f.id],
        );
      } else {
        await conn.execute(
          "INSERT INTO pessoas (nome, telefone, tipo, valor_padrao_centavos, dj) VALUES ($1, $2, $3, $4, $5)",
          campos,
        );
      }
      this.editando.set(null);
      await this.carregar();
    } catch (e) {
      this.erro.set(`Erro ao salvar: ${e}`);
    }
  }

  async excluir(p: Pessoa) {
    if (!(await confirmar(`Excluir ${p.nome}?`))) return;
    try {
      const conn = await db;
      // Conferência e exclusão na mesma transação: ninguém usa o cadastro entre uma e outra.
      const emUsoPor = await conn.transacao(async (tx) => {
        if ((await emUso(tx, "os_equipe", "pessoa_id", p.id)) || (await emUso(tx, "os_veiculos", "motorista_id", p.id))) return "Este funcionário está em uma OS e não pode ser excluído.";
        await tx.execute("DELETE FROM pessoas WHERE id = $1", [p.id]);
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
