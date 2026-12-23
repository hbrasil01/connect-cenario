import { Component, computed, inject, signal } from "@angular/core";
import { FormsModule } from "@angular/forms";
import { ActivatedRoute } from "@angular/router";
import type { Conexao } from "../banco";
import { dataBR, db, emUso, normalizar } from "../db";
import { avisar, confirmar } from "../dialogo";
import { agora, ITEM_LIVRE_SQL, RESERVAS_DO_ITEM_SQL } from "../regras";

type Marca = "connect" | "cenario";

interface Equipamento {
  id: number; // 0 = ainda não salvo
  categoria: string;
  nome: string;
  modelo: string | null;
  cor: string | null;
  tamanho: string | null;
  material: string | null;
  qtd_total: number;
  obs: string | null;
}

const vazio = (s: string | null) => s?.trim() || null;

@Component({
  selector: "app-equipamentos",
  imports: [FormsModule],
  templateUrl: "./equipamentos.component.html",
})
export class EquipamentosComponent {
  // Mesma tela para as duas marcas; a rota diz qual.
  marca: Marca = inject(ActivatedRoute).snapshot.data["marca"];
  titulo = this.marca === "connect" ? "Equipamentos Connect" : "Acervo Cenário";

  itens = signal<Equipamento[]>([]);
  busca = signal("");
  categoria = signal("");
  categorias = computed(() => [...new Set(this.itens().map((i) => i.categoria))].sort());
  filtrados = computed(() => {
    const b = normalizar(this.busca());
    const cat = this.categoria();
    return this.itens().filter(
      (i) =>
        (!cat || i.categoria === cat) &&
        normalizar([i.categoria, i.nome, i.modelo, i.cor, i.tamanho, i.material].join(" ")).includes(b),
    );
  });
  editando = signal<Equipamento | null>(null);
  erro = signal("");

  constructor() {
    this.carregar();
  }

  async carregar() {
    const conn = await db;
    this.itens.set(
      await conn.select<Equipamento[]>(
        `SELECT id, categoria, nome, modelo, cor, tamanho, material, qtd_total, obs
         FROM equipamentos WHERE marca = $1 ORDER BY categoria, nome, modelo`,
        [this.marca],
      ),
    );
  }

  novo() {
    this.erro.set("");
    this.editando.set({
      id: 0,
      categoria: this.categoria(),
      nome: "",
      modelo: "",
      cor: "",
      tamanho: "",
      material: "",
      qtd_total: 1,
      obs: "",
    });
  }

  editar(i: Equipamento) {
    this.erro.set("");
    this.editando.set({ ...i });
  }

  async salvar() {
    const e = this.editando()!;
    const categoria = e.categoria.trim();
    const nome = e.nome.trim();
    const qtd = Number(e.qtd_total);
    if (!categoria || !nome) {
      this.erro.set("Informe categoria e nome.");
      return;
    }
    if (!Number.isInteger(qtd) || qtd < 0) {
      this.erro.set("Quantidade deve ser um número inteiro, zero ou maior.");
      return;
    }
    const campos = [categoria, nome, vazio(e.modelo), vazio(e.cor), vazio(e.tamanho), vazio(e.material), qtd, vazio(e.obs)];
    try {
      const conn = await db;
      if (e.id) {
        // Na mesma transação: ninguém reserva entre a conferência e a baixa do estoque.
        const curtas = await conn.transacao(async (tx) => {
          const curtas = await this.reservasAcimaDe(tx, e.id, qtd);
          if (!curtas.length) {
            await tx.execute(
              `UPDATE equipamentos SET categoria = $1, nome = $2, modelo = $3, cor = $4, tamanho = $5,
               material = $6, qtd_total = $7, obs = $8 WHERE id = $9`,
              [...campos, e.id],
            );
          }
          return curtas;
        });
        if (curtas.length) {
          this.erro.set(`Não dá para baixar para ${qtd}: já há reserva maior em ${curtas.join("; ")}. Ajuste essas OS antes.`);
          return;
        }
      } else {
        await conn.execute(
          `INSERT INTO equipamentos (categoria, nome, modelo, cor, tamanho, material, qtd_total, obs, marca)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
          [...campos, this.marca],
        );
      }
      this.editando.set(null);
      await this.carregar();
    } catch (err) {
      this.erro.set(`Erro ao salvar: ${err}`);
    }
  }

  // OS não devolvidas cujo período reserva mais deste item do que o novo total permite.
  private async reservasAcimaDe(conn: Conexao, id: number, novoTotal: number) {
    // Total lido do banco, não da tela: outra pessoa pode ter mudado.
    const [{ qtd_total: totalAtual }] = await conn.select<{ qtd_total: number }[]>("SELECT qtd_total FROM equipamentos WHERE id = $1", [id]);
    const reservas = await conn.select<{ id: number; cliente: string; inicio: string; fim: string }[]>(RESERVAS_DO_ITEM_SQL, [id]);
    const curtas: string[] = [];
    for (const r of reservas) {
      const livres = await conn.select<{ id: number; disponivel: number }[]>(ITEM_LIVRE_SQL, [0, r.inicio, r.fim, this.marca, agora()]);
      const reservado = totalAtual - (livres.find((l) => l.id === id)?.disponivel ?? totalAtual);
      if (reservado > novoTotal) curtas.push(`OS nº ${r.id} (${r.cliente}, ${dataBR(r.inicio)}): ${reservado} reservados`);
    }
    return curtas;
  }

  async excluir(i: Equipamento) {
    if (!(await confirmar(`Excluir ${i.nome} ${i.modelo ?? ""}?`))) return;
    try {
      const conn = await db;
      // Conferência e exclusão na mesma transação: ninguém usa o cadastro entre uma e outra.
      const emUsoPor = await conn.transacao(async (tx) => {
        if (await emUso(tx, "os_itens", "equipamento_id", i.id)) return "Este item está em uma OS e não pode ser excluído. Ajuste a quantidade em vez disso.";
        if (await emUso(tx, "modelo_itens", "equipamento_id", i.id)) return "Este item está no layout de algum local. Atualize o layout sem ele antes de excluir.";
        await tx.execute("DELETE FROM equipamentos WHERE id = $1", [i.id]);
        return "";
      });
      if (emUsoPor) {
        await avisar(emUsoPor);
        return;
      }
      await this.carregar();
    } catch (err) {
      await avisar(`Erro ao excluir: ${err}`);
    }
  }
}
