import { Component, computed, signal } from "@angular/core";
import { FormsModule } from "@angular/forms";
import { RouterLink } from "@angular/router";
import { dataBR, db, hoje, normalizar, reais } from "../db";
import { avisar, confirmar } from "../dialogo";
import { EMPRESAS, excluirOrcamento, STATUS_ORCAMENTO, vencido, type Empresa } from "./orcamentos-regras";

interface Resumo { id: number; cliente: string; local: string | null; data_evento: string | null; validade_dias: number; frete_centavos: number | null }
interface Parte { orcamento_id: number; empresa: Empresa; status: string; enviado_em: string | null; linhas: number; total: number }

@Component({
  selector: "app-orcamentos-lista",
  imports: [FormsModule, RouterLink],
  templateUrl: "./orcamentos-lista.component.html",
})
export class OrcamentosListaComponent {
  dataBR = dataBR;
  reais = reais;

  lista = signal<(Resumo & { total: number; partes: { nome: string; status: string; texto: string }[] })[]>([]);
  carregando = signal(true);
  erro = signal("");
  busca = signal("");
  filtrados = computed(() => {
    const b = normalizar(this.busca());
    return this.lista().filter((o) => normalizar(`${o.id} ${o.cliente} ${o.local ?? ""} ${dataBR(o.data_evento)}`).includes(b));
  });

  constructor() {
    this.carregar();
  }

  async carregar() {
    try {
      const conn = await db;
      const [os, partes] = await Promise.all([
        conn.select<Resumo[]>("SELECT id, cliente, local, data_evento, validade_dias, frete_centavos FROM orcamentos ORDER BY id DESC"),
        conn.select<Parte[]>(
          `SELECT oe.orcamento_id, oe.empresa, oe.status, oe.enviado_em, COUNT(l.id) AS linhas, COALESCE(SUM(l.valor_centavos), 0) AS total
           FROM orcamento_empresas oe LEFT JOIN orcamento_linhas l ON l.orcamento_id = oe.orcamento_id AND l.empresa = oe.empresa
           GROUP BY oe.orcamento_id, oe.empresa`),
      ]);
      const porId = new Map<number, Parte[]>();
      for (const p of partes) porId.set(p.orcamento_id, [...(porId.get(p.orcamento_id) ?? []), p]);
      this.lista.set(os.map((o) => {
        const ps = porId.get(o.id) ?? [];
        return {
          ...o,
          total: ps.reduce((s, p) => s + p.total, o.frete_centavos ?? 0),
          partes: EMPRESAS.flatMap((e) => ps.filter((p) => p.empresa === e.id && p.linhas).map((p) => {
            const v = vencido(p, o.validade_dias, hoje());
            return { nome: e.nome, status: v ? "vencido" : p.status, texto: v ? "Vencido" : STATUS_ORCAMENTO[p.status] };
          })),
        };
      }));
    } catch (e) {
      this.erro.set(`Erro ao carregar os orçamentos: ${e}`);
    } finally {
      this.carregando.set(false);
    }
  }

  async excluir(o: Resumo) {
    if (!(await confirmar(`Excluir o orçamento nº ${o.id} (${o.cliente})?`))) return;
    try {
      const conn = await db;
      await conn.transacao((tx) => excluirOrcamento(tx, o.id));
      await this.carregar();
    } catch (e) {
      await avisar(`Erro ao excluir: ${e}`);
    }
  }
}
