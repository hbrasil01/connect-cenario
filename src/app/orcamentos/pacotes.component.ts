import { Component, signal } from "@angular/core";
import { FormsModule } from "@angular/forms";
import { RouterLink } from "@angular/router";
import { db, paraCentavos, reais } from "../db";
import { avisar, confirmar } from "../dialogo";
import { FotoCampoComponent } from "../fotos/foto-campo.component";
import { carregarMinis, minis } from "../fotos/fotos";
import { apagarFotoSemUso, gravarFoto, type Foto } from "../fotos/fotos-regras";
import { EMPRESAS, type Empresa } from "./orcamentos-regras";

interface Pacote { id: number; nome: string; descricao: string | null; preco_centavos: number | null; foto_id: number | null }

// Blocos prontos para o orçamento e os textos que saem no rodapé de cada PDF.
@Component({
  selector: "app-pacotes",
  imports: [FormsModule, RouterLink, FotoCampoComponent],
  templateUrl: "./pacotes.component.html",
})
export class PacotesComponent {
  reais = reais;
  minis = minis;
  pacotes = signal<Pacote[]>([]);
  editando = signal<{ id: number; nome: string; descricao: string; preco: number | null; foto_id: number | null } | null>(null);
  fotoNova = signal<Foto | null | undefined>(undefined);
  textos = signal<{ empresa: Empresa; nome: string; condicoes: string; contatos: string }[]>([]);
  erro = signal("");
  erroTextos = signal("");
  avisoTextos = signal("");
  salvando = signal(false);

  constructor() {
    this.carregar().catch((e) => this.erro.set(`Erro ao carregar: ${e}`));
    this.carregarTextos().catch((e) => this.erroTextos.set(`Erro ao carregar os textos: ${e}`));
  }

  async carregar() {
    const conn = await db;
    const ps = await conn.select<Pacote[]>("SELECT id, nome, descricao, preco_centavos, foto_id FROM pacotes ORDER BY id");
    this.pacotes.set(ps);
    carregarMinis(ps.map((p) => p.foto_id)).catch(() => {});
  }

  async carregarTextos() {
    const conn = await db;
    const ts = await conn.select<{ empresa: Empresa; condicoes: string; contatos: string }[]>("SELECT empresa, condicoes, contatos FROM empresas");
    this.textos.set(EMPRESAS.flatMap((e) => ts.filter((t) => t.empresa === e.id).map((t) => ({ ...t, nome: e.nome }))));
  }

  abrir(p?: Pacote) {
    this.erro.set("");
    this.fotoNova.set(undefined);
    this.editando.set({
      id: p?.id ?? 0, nome: p?.nome ?? "", descricao: p?.descricao ?? "",
      preco: p?.preco_centavos == null ? null : p.preco_centavos / 100, foto_id: p?.foto_id ?? null,
    });
    scrollTo(0, 0);
  }

  async salvar() {
    const e = this.editando()!;
    const nome = e.nome.trim();
    const preco = paraCentavos(e.preco);
    if (!nome) return this.erro.set("Informe o nome do pacote.");
    if (preco !== null && (Number.isNaN(preco) || preco < 0)) return this.erro.set("Preço sugerido inválido.");
    this.erro.set("");
    this.salvando.set(true);
    try {
      const conn = await db;
      const foto = this.fotoNova();
      await conn.transacao(async (tx) => {
        let id = e.id;
        const campos = [nome, e.descricao.trim() || null, preco];
        if (id) {
          const r = await tx.execute("UPDATE pacotes SET nome = $1, descricao = $2, preco_centavos = $3 WHERE id = $4", [...campos, id]);
          if (!r.rowsAffected) throw new Error("este pacote foi excluído em outro computador");
        } else id = (await tx.execute("INSERT INTO pacotes (nome, descricao, preco_centavos) VALUES ($1, $2, $3)", campos)).lastInsertId;
        if (foto !== undefined) await gravarFoto(tx, [id], foto, "pacotes");
      });
      this.editando.set(null);
      await this.carregar();
    } catch (err) {
      this.erro.set(`Erro ao salvar: ${err instanceof Error ? err.message : err}`);
    } finally {
      this.salvando.set(false);
    }
  }

  async excluir(p: Pacote) {
    if (!(await confirmar(`Excluir o pacote "${p.nome}"? Os orçamentos já feitos continuam iguais.`))) return;
    try {
      const conn = await db;
      await conn.transacao(async (tx) => {
        const [atual] = await tx.select<{ foto_id: number | null }[]>("SELECT foto_id FROM pacotes WHERE id = $1", [p.id]);
        await tx.execute("UPDATE orcamento_linhas SET pacote_id = NULL WHERE pacote_id = $1", [p.id]);
        await tx.execute("DELETE FROM pacotes WHERE id = $1", [p.id]);
        await apagarFotoSemUso(tx, atual?.foto_id);
      });
      if (this.editando()?.id === p.id) this.editando.set(null);
      await this.carregar();
    } catch (e) {
      await avisar(`Erro ao excluir: ${e}`);
    }
  }

  async salvarTextos() {
    this.erroTextos.set("");
    this.avisoTextos.set("");
    this.salvando.set(true);
    try {
      const conn = await db;
      await conn.transacao(async (tx) => {
        for (const t of this.textos())
          await tx.execute("UPDATE empresas SET condicoes = $1, contatos = $2 WHERE empresa = $3", [t.condicoes.trim(), t.contatos.trim(), t.empresa]);
      });
      this.avisoTextos.set("Textos salvos. Valem para os próximos PDFs.");
    } catch (e) {
      this.erroTextos.set(`Erro ao salvar os textos: ${e}`);
    } finally {
      this.salvando.set(false);
    }
  }
}
