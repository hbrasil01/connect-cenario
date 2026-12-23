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
}

interface Form {
  id: number; // 0 = ainda não salvo
  nome: string;
  telefone: string;
  tipo: "fixo" | "freelancer";
  valor: number | null; // em reais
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
      (p) => (!this.tipo() || p.tipo === this.tipo()) && normalizar(`${p.nome} ${p.telefone ?? ""}`).includes(b),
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
      await conn.select<Pessoa[]>("SELECT id, nome, telefone, tipo, valor_padrao_centavos FROM pessoas ORDER BY nome"),
    );
  }

  novo() {
    this.erro.set("");
    this.editando.set({ id: 0, nome: "", telefone: "", tipo: "freelancer", valor: null });
  }

  editar(p: Pessoa) {
    this.erro.set("");
    this.editando.set({
      id: p.id,
      nome: p.nome,
      telefone: p.telefone ?? "",
      tipo: p.tipo,
      valor: p.valor_padrao_centavos == null ? null : p.valor_padrao_centavos / 100,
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
    const campos = [nome, f.telefone.trim() || null, f.tipo, valor];
    try {
      const conn = await db;
      if (f.id) {
        await conn.execute(
          "UPDATE pessoas SET nome = $1, telefone = $2, tipo = $3, valor_padrao_centavos = $4 WHERE id = $5",
          [...campos, f.id],
        );
      } else {
        await conn.execute(
          "INSERT INTO pessoas (nome, telefone, tipo, valor_padrao_centavos) VALUES ($1, $2, $3, $4)",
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
      if ((await emUso(conn, "os_equipe", "pessoa_id", p.id)) || (await emUso(conn, "os_veiculos", "motorista_id", p.id))) {
        await avisar("Esta pessoa está em uma OS e não pode ser excluída.");
        return;
      }
      await conn.execute("DELETE FROM pessoas WHERE id = $1", [p.id]);
      await this.carregar();
    } catch (e) {
      await avisar(`Erro ao excluir: ${e}`);
    }
  }
}
