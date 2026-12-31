import { Component, computed, inject, signal } from "@angular/core";
import { FormsModule } from "@angular/forms";
import { ActivatedRoute, Router, RouterLink } from "@angular/router";
import { db, hoje, paraCentavos, reais } from "../db";
import { perguntarAprovado, perguntarSalvar } from "../dialogo";
import { SeletorItensComponent, type Opcao } from "../seletor-itens.component";
import { carregarMinis, minis } from "../fotos/fotos";
import { agora, ITEM_LIVRE_SQL, ordemAcervo } from "../regras";
import {
  EMPRESAS, empresasParaOs, gravarOrcamento, lerOrcamento, OrcamentoExcluido, STATUS_ORCAMENTO, totalEmpresa, valorSinal, valorSugerido, vencido,
  type Empresa, type Linha, type Situacao,
} from "./orcamentos-regras";

interface Item { id: number; categoria: string; nome: string; modelo: string | null; cor: string | null; tamanho: string | null; foto_id: number | null; preco_centavos: number | null }
interface Pacote { id: number; nome: string; descricao: string | null; foto_id: number | null; preco_centavos: number | null }
interface Cabecalho { id: number; cliente: string; contato: string; local: string; data_evento: string; validade_dias: number; frete: number | null; obs: string; os_id: number | null }
// valor em reais; manual = digitado pela pessoa: mudar a quantidade não recalcula.
type LinhaTela = Omit<Linha, "valor_centavos" | "descricao"> & { chave: number; descricao: string; valor: number | null; manual: boolean };

const nulo = (s: string) => s.trim() || null;
const inteiro = (v: unknown, min: number, max: number) => Number.isInteger(Number(v)) && v !== null && v !== "" && Number(v) >= min && Number(v) <= max;

@Component({
  selector: "app-orcamento-form",
  imports: [FormsModule, RouterLink, SeletorItensComponent],
  templateUrl: "./orcamento-form.component.html",
})
export class OrcamentoFormComponent {
  private router = inject(Router);
  private rota = inject(ActivatedRoute).snapshot;
  EMPRESAS = EMPRESAS;
  STATUS = Object.entries(STATUS_ORCAMENTO);
  reais = reais;
  minis = minis;

  orc = signal<Cabecalho | null>(null);
  situacoes = signal<Record<Empresa, Situacao>>({
    cenario: { empresa: "cenario", status: "rascunho", enviado_em: null, sinal_pct: 50 },
    connect: { empresa: "connect", status: "rascunho", enviado_em: null, sinal_pct: 30 },
  });
  linhas = signal<LinhaTela[]>([]);
  itens = signal<Item[]>([]);
  pacotes = signal<Pacote[]>([]);
  locais = signal<string[]>([]);
  livres = signal(new Map<number, number>()); // vazio = sem data
  itemPorId = computed(() => new Map(this.itens().map((i) => [i.id, i])));
  pacotePorId = computed(() => new Map(this.pacotes().map((p) => [p.id, p])));

  erro = signal("");
  salvando = signal(false);
  private base = "";
  private saindo = false; // já salvo ou descartado
  private chaves = 0;
  private consulta = 0;

  constructor() {
    this.carregar().catch((e) => this.erro.set(`Erro ao carregar o orçamento: ${e}`));
  }

  async carregar() {
    const conn = await db;
    const id = Number(this.rota.paramMap.get("id") ?? 0);
    const [itens, pacotes, locais, lido] = await Promise.all([
      conn.select<Item[]>("SELECT id, categoria, nome, modelo, cor, tamanho, foto_id, preco_centavos FROM equipamentos ORDER BY id"),
      conn.select<Pacote[]>("SELECT id, nome, descricao, foto_id, preco_centavos FROM pacotes ORDER BY id"),
      conn.select<{ nome: string; endereco: string | null; bairro: string | null; cidade: string }[]>("SELECT nome, endereco, bairro, cidade FROM locais ORDER BY nome"),
      id ? lerOrcamento(conn, id) : null,
    ]);
    this.itens.set(itens.sort(ordemAcervo));
    this.pacotes.set(pacotes);
    this.locais.set(locais.map((l) => `${l.nome} – ${[l.endereco, l.bairro, l.cidade].filter(Boolean).join(", ")}`));
    if (id && !lido) {
      this.erro.set(`Orçamento nº ${id} não encontrado.`);
      return;
    }
    if (lido) {
      const { o, situacoes, linhas } = lido;
      for (const s of situacoes) this.situacoes.update((x) => ({ ...x, [s.empresa]: s }));
      this.linhas.set(linhas.map(({ valor_centavos, ...l }) => ({
        ...l, chave: ++this.chaves, descricao: l.descricao ?? "", valor: valor_centavos == null ? null : valor_centavos / 100,
        manual: valor_centavos != null && valor_centavos !== valorSugerido(this.preco(l), l.qtd),
      })));
      this.orc.set({
        id: o.id, cliente: o.cliente, contato: o.contato ?? "", local: o.local ?? "", data_evento: o.data_evento ?? "",
        validade_dias: o.validade_dias, frete: o.frete_centavos == null ? null : o.frete_centavos / 100, obs: o.obs ?? "", os_id: o.os_id,
      });
    } else {
      this.orc.set({ id: 0, cliente: "", contato: "", local: "", data_evento: "", validade_dias: 7, frete: null, obs: "", os_id: null });
    }
    this.base = this.conteudo();
    carregarMinis(this.linhas().map((l) => l.foto_id)).catch(() => {});
    await this.atualizarLivres();
  }

  // Só informa: orçamento não reserva nem bloqueia.
  async atualizarLivres() {
    const consulta = ++this.consulta;
    const o = this.orc();
    if (!o?.data_evento) return this.livres.set(new Map());
    try {
      const conn = await db;
      const r = await conn.select<{ id: number; disponivel: number }[]>(
        ITEM_LIVRE_SQL, [o.os_id ?? 0, `${o.data_evento}T00:00`, `${o.data_evento}T23:59`, agora()]);
      if (consulta === this.consulta) this.livres.set(new Map(r.map((l) => [l.id, l.disponivel])));
    } catch {
      if (consulta === this.consulta) this.livres.set(new Map()); // sem a informação, melhor não mostrar uma antiga
    }
  }

  descricaoItem(i: Item) {
    const livre = this.livres().get(i.id);
    return [i.nome, i.modelo, i.cor, i.tamanho].filter(Boolean).join(" ") + (livre === undefined ? "" : ` (${livre} livres)`);
  }

  /** Situação do item na data: soma as linhas iguais, das duas empresas. */
  disponibilidade(l: LinhaTela) {
    const livre = this.livres().get(l.equipamento_id ?? 0);
    if (livre === undefined) return null;
    const pedido = this.linhas().reduce((s, x) => s + (x.equipamento_id === l.equipamento_id ? Number(x.qtd) || 0 : 0), 0);
    return pedido > livre
      ? { falta: true, texto: `só ${Math.max(0, livre)} livre${livre === 1 ? "" : "s"} nesta data` }
      : { falta: false, texto: `${livre} livre${livre === 1 ? "" : "s"} nesta data` };
  }

  das(empresa: Empresa) {
    return this.linhas().filter((l) => l.empresa === empresa);
  }

  private preco(l: Pick<Linha, "equipamento_id" | "pacote_id">) {
    return (this.itemPorId().get(l.equipamento_id ?? 0) ?? this.pacotePorId().get(l.pacote_id ?? 0))?.preco_centavos;
  }

  // Lista com caixinhas. Na Connect os pacotes vêm primeiro; na Cenário, o Acervo.
  private opcoesDe = (empresa: Empresa) => computed(() => {
    const pacotes = this.pacotes().map((p): Opcao => ({ chave: `p${p.id}`, categoria: "Pacotes prontos", texto: p.nome, livre: null, foto_id: p.foto_id }));
    const itens = this.itens().map((i): Opcao => ({
      chave: `i${i.id}`, categoria: i.categoria, texto: [i.nome, i.modelo, i.cor, i.tamanho].filter(Boolean).join(" "),
      livre: this.livres().get(i.id) ?? null, foto_id: i.foto_id,
    }));
    return empresa === "connect" ? [...pacotes, ...itens] : [...itens, ...pacotes];
  });
  opcoes = { cenario: this.opcoesDe("cenario"), connect: this.opcoesDe("connect") };
  // "i12" = item do Acervo 12; "p3" = pacote 3.
  private chaveDa = (l: LinhaTela) => (l.equipamento_id ? `i${l.equipamento_id}` : l.pacote_id ? `p${l.pacote_id}` : "");
  private achar = (empresa: Empresa, chave: string) => this.linhas().find((l) => l.empresa === empresa && this.chaveDa(l) === chave);
  qtdEm: Record<Empresa, (chave: string) => number | undefined> = {
    cenario: (chave) => this.achar("cenario", chave)?.qtd,
    connect: (chave) => this.achar("connect", chave)?.qtd,
  };

  marcar(empresa: Empresa, { chave, sim }: { chave: string; sim: boolean }) {
    if (!sim) return this.linhas.update((ls) => ls.filter((l) => l.empresa !== empresa || this.chaveDa(l) !== chave));
    const id = Number(chave.slice(1));
    const i = chave[0] === "i" ? this.itemPorId().get(id) : undefined;
    const p = chave[0] === "p" ? this.pacotePorId().get(id) : undefined;
    const sugerido = valorSugerido((i ?? p)?.preco_centavos, 1);
    this.incluir({
      empresa, equipamento_id: i?.id ?? null, pacote_id: p?.id ?? null,
      titulo: i ? [i.nome, i.modelo].filter(Boolean).join(" ") : p!.nome,
      descricao: i ? [i.cor, i.tamanho].filter(Boolean).join(" · ") : p!.descricao ?? "",
      qtd: 1, valor: sugerido == null ? null : sugerido / 100, manual: false, incluso: false, foto_id: (i ?? p)!.foto_id,
    });
  }
  qtdDaLista(empresa: Empresa, { chave, qtd }: { chave: string; qtd: number }) {
    const l = this.achar(empresa, chave);
    if (!l) return;
    l.qtd = qtd;
    this.mudarQtd(l);
  }

  linhaLivre(empresa: Empresa) {
    this.incluir({ empresa, equipamento_id: null, pacote_id: null, titulo: "", descricao: "", qtd: 1, valor: null, manual: false, incluso: false, foto_id: null });
  }

  private incluir(l: Omit<LinhaTela, "chave">) {
    this.erro.set("");
    this.linhas.update((ls) => [...ls, { ...l, chave: ++this.chaves }]);
    carregarMinis([l.foto_id]).catch(() => {});
  }

  mudarQtd(l: LinhaTela) {
    const s = valorSugerido(this.preco(l), Number(l.qtd));
    if (!l.manual && s != null) l.valor = s / 100;
    this.linhas.set([...this.linhas()]); // avisa a lista de seleção
  }

  remover(l: LinhaTela) {
    this.linhas.update((ls) => ls.filter((x) => x !== l));
  }

  /** Troca de lugar com a vizinha da mesma empresa. */
  mover(l: LinhaTela, passo: -1 | 1) {
    const minhas = this.das(l.empresa);
    const outra = minhas[minhas.indexOf(l) + passo];
    if (outra) this.linhas.update((ls) => ls.map((x) => (x === l ? outra : x === outra ? l : x)));
  }

  mudarStatus(s: Situacao) {
    if (s.status === "enviado") s.enviado_em = hoje(); // a validade conta do último envio
  }

  vencido(s: Situacao) {
    return vencido(s, Number(this.orc()!.validade_dias), hoje());
  }

  private paraGravar(): Linha[] {
    return this.linhas().map((l) => ({
      empresa: l.empresa, equipamento_id: l.equipamento_id, pacote_id: l.pacote_id, titulo: l.titulo.trim(), descricao: nulo(l.descricao),
      qtd: Number(l.qtd), valor_centavos: paraCentavos(l.valor), incluso: l.incluso, foto_id: l.foto_id,
    }));
  }

  total(empresa: Empresa) {
    return totalEmpresa(this.paraGravar(), empresa, paraCentavos(this.orc()!.frete)) || 0;
  }
  sinal(empresa: Empresa) {
    return valorSinal(this.total(empresa), Number(this.situacoes()[empresa].sinal_pct));
  }

  private conteudo() {
    return JSON.stringify([this.orc(), this.situacoes(), this.linhas()]);
  }

  // Chamado pela rota ao sair. false = continua no orçamento.
  async podeSair(): Promise<boolean> {
    if (!this.orc() || this.saindo || this.conteudo() === this.base) return true;
    const r = await perguntarSalvar();
    if (r === "salvar") return (await this.gravar()) !== 0;
    return this.saindo || r === "descartar";
  }

  private validar(o: Cabecalho): string {
    if (!o.cliente.trim()) return "Informe o cliente.";
    if (!inteiro(o.validade_dias, 1, 3650)) return "A validade deve ser um número inteiro de dias, 1 ou mais.";
    const frete = paraCentavos(o.frete);
    if (frete !== null && !(frete >= 0)) return "Frete inválido.";
    for (const e of EMPRESAS) if (!inteiro(this.situacoes()[e.id].sinal_pct, 0, 100)) return `O sinal da ${e.nome} deve ser um número inteiro de 0 a 100.`;
    for (const l of this.paraGravar()) {
      const parte = EMPRESAS.find((e) => e.id === l.empresa)!.nome;
      if (!l.titulo) return `Há uma linha sem título na parte da ${parte}.`;
      if (!inteiro(l.qtd, 1, 99999)) return `Quantidade inválida em "${l.titulo}".`;
      if (l.valor_centavos !== null && !(l.valor_centavos >= 0)) return `Valor inválido em "${l.titulo}".`;
    }
    return "";
  }

  /** Grava e devolve o número do orçamento; 0 = não gravou (o motivo fica na tela). */
  private async gravar(): Promise<number> {
    const o = this.orc()!;
    const problema = this.validar(o);
    this.erro.set(problema);
    if (problema || this.salvando()) return 0;
    this.salvando.set(true);
    try {
      const conn = await db;
      const s = this.situacoes();
      const id = await conn.transacao((tx) =>
        gravarOrcamento(
          tx,
          {
            id: o.id, cliente: o.cliente.trim(), contato: nulo(o.contato), local: nulo(o.local), data_evento: o.data_evento || null,
            validade_dias: Number(o.validade_dias), frete_centavos: paraCentavos(o.frete), obs: nulo(o.obs), os_id: o.os_id,
          },
          EMPRESAS.map((e) => ({ ...s[e.id], sinal_pct: Number(s[e.id].sinal_pct) })),
          this.paraGravar(),
        ));
      this.saindo = true;
      return id;
    } catch (e) {
      this.erro.set(e instanceof OrcamentoExcluido ? e.message : `Erro ao salvar: ${e}`);
      return 0;
    } finally {
      this.salvando.set(false);
    }
  }

  async salvar() {
    if (await this.gravar()) this.router.navigate(["/orcamentos"]);
  }

  empresasParaOs() {
    return empresasParaOs(Object.values(this.situacoes()), this.paraGravar(), this.orc()!.os_id);
  }

  // Grava o orçamento e abre a OS preenchida. Só ao salvar a OS é que ele fica como aprovado.
  async irParaOs() {
    const opcoes = this.empresasParaOs();
    const empresas = opcoes.length > 1 ? await perguntarAprovado(opcoes) : opcoes.map((e) => e.id);
    if (!empresas.length) return;
    const os = this.orc()!.os_id;
    const id = await this.gravar();
    if (id)
      this.router.navigate(["/os", os ?? "nova"], { queryParams: { orcamento: id, empresas: empresas.join(","), volta: `/orcamentos/${id}` } });
  }

  // O PDF sai do que está gravado: salva antes.
  async pdf(empresa: Empresa) {
    const id = await this.gravar();
    if (id) this.router.navigate(["/orcamentos", id, "pdf", empresa]);
  }
}
