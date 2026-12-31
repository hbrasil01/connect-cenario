import { Component, computed, signal } from "@angular/core";
import { FormsModule } from "@angular/forms";
import type { Conexao } from "../banco";
import { RouterLink } from "@angular/router";
import { dataBR, db, emUso, normalizar, paraCentavos } from "../db";
import { avisar, confirmar } from "../dialogo";
import { carregarMinis, enderecoFoto, lerFoto, minis } from "../fotos/fotos";
import { apagarFotoSemUso, gravarFoto, type Foto } from "../fotos/fotos-regras";
import { agora, ITEM_LIVRE_SQL, ordemAcervo, RESERVAS_DO_ITEM_SQL } from "../regras";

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
  foto_id: number | null;
  preco_centavos: number | null;
}
type Edicao = Equipamento & { preco: number | null }; // preco em reais

const vazio = (s: string | null) => s?.trim() || null;

@Component({
  selector: "app-equipamentos",
  imports: [FormsModule, RouterLink],
  templateUrl: "./equipamentos.component.html",
})
export class EquipamentosComponent {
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
  editando = signal<Edicao | null>(null);
  minis = minis;
  // Foto do formulário: undefined = não mexeu; null = tirar; Foto = trocar.
  fotoNova = signal<Foto | null | undefined>(undefined);
  lendoFoto = signal(false);
  salvando = signal(false);
  erro = signal("");

  constructor() {
    this.carregar();
  }

  async carregar() {
    const conn = await db;
    const itens = await conn.select<Equipamento[]>(
      `SELECT id, categoria, nome, modelo, cor, tamanho, material, qtd_total, obs, foto_id, preco_centavos FROM equipamentos ORDER BY id`,
    );
    this.itens.set(itens.sort(ordemAcervo));
    // Depois da lista na tela: foto que demora ou falha não atrapalha o resto.
    carregarMinis(itens.map((i) => i.foto_id)).catch(() => {});
  }

  /** Endereço da foto mostrada no formulário; "" = sem foto. */
  fotoAtual(): string {
    const nova = this.fotoNova();
    if (nova !== undefined) return nova ? enderecoFoto(nova.mini) : "";
    return minis().get(this.editando()?.foto_id ?? 0) ?? "";
  }

  async escolherFoto(campo: HTMLInputElement) {
    const arquivo = campo.files?.[0];
    campo.value = ""; // permite escolher o mesmo arquivo de novo
    if (!arquivo) return;
    const item = this.editando();
    this.erro.set("");
    this.lendoFoto.set(true);
    try {
      const foto = await lerFoto(arquivo);
      if (this.editando() === item) this.fotoNova.set(foto); // o formulário pode ter mudado enquanto lia
    } catch (e) {
      this.erro.set(e instanceof Error ? e.message : String(e));
    } finally {
      this.lendoFoto.set(false);
    }
  }

  novo() {
    this.erro.set("");
    this.fotoNova.set(undefined);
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
      foto_id: null,
      preco_centavos: null,
      preco: null,
    });
  }

  editar(i: Equipamento) {
    this.erro.set("");
    this.fotoNova.set(undefined);
    this.editando.set({ ...i, preco: i.preco_centavos == null ? null : i.preco_centavos / 100 });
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
    const preco = paraCentavos(e.preco);
    if (preco !== null && (Number.isNaN(preco) || preco < 0)) {
      this.erro.set("Preço sugerido inválido.");
      return;
    }
    const campos = [categoria, nome, vazio(e.modelo), vazio(e.cor), vazio(e.tamanho), vazio(e.material), qtd, vazio(e.obs), preco];
    const foto = this.fotoNova();
    this.erro.set("");
    this.salvando.set(true);
    try {
      const conn = await db;
      if (e.id) {
        // Na mesma transação: ninguém reserva entre a conferência e a baixa do estoque.
        const curtas = await conn.transacao(async (tx) => {
          const curtas = await this.reservasAcimaDe(tx, e.id, qtd);
          if (!curtas.length) {
            await tx.execute(
              `UPDATE equipamentos SET categoria = $1, nome = $2, modelo = $3, cor = $4, tamanho = $5,
               material = $6, qtd_total = $7, obs = $8, preco_centavos = $9 WHERE id = $10`,
              [...campos, e.id],
            );
            if (foto !== undefined) await gravarFoto(tx, [e.id], foto);
          }
          return curtas;
        });
        if (curtas.length) {
          this.erro.set(`Não dá para baixar para ${qtd}: já há reserva maior em ${curtas.join("; ")}. Ajuste essas OS antes.`);
          return;
        }
      } else {
        await conn.transacao(async (tx) => {
          const r = await tx.execute(
            `INSERT INTO equipamentos (categoria, nome, modelo, cor, tamanho, material, qtd_total, obs, preco_centavos)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
            campos,
          );
          if (foto) await gravarFoto(tx, [r.lastInsertId], foto);
        });
      }
      this.editando.set(null);
      await this.carregar();
    } catch (err) {
      this.erro.set(`Erro ao salvar: ${err}`);
    } finally {
      this.salvando.set(false);
    }
  }

  // OS não devolvidas cujo período reserva mais deste item do que o novo total permite.
  private async reservasAcimaDe(conn: Conexao, id: number, novoTotal: number) {
    // Total lido do banco, não da tela: outra pessoa pode ter mudado.
    const [{ qtd_total: totalAtual }] = await conn.select<{ qtd_total: number }[]>("SELECT qtd_total FROM equipamentos WHERE id = $1", [id]);
    const reservas = await conn.select<{ id: number; cliente: string; inicio: string; fim: string }[]>(RESERVAS_DO_ITEM_SQL, [id]);
    const curtas: string[] = [];
    for (const r of reservas) {
      const livres = await conn.select<{ id: number; disponivel: number }[]>(ITEM_LIVRE_SQL, [0, r.inicio, r.fim, agora()]);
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
        const [atual] = await tx.select<{ foto_id: number | null }[]>("SELECT foto_id FROM equipamentos WHERE id = $1", [i.id]);
        await tx.execute("DELETE FROM equipamentos WHERE id = $1", [i.id]);
        await apagarFotoSemUso(tx, atual?.foto_id);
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
