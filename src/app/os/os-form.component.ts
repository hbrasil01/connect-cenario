import { Component, computed, inject, signal } from "@angular/core";
import { FormsModule } from "@angular/forms";
import { ActivatedRoute, Router, RouterLink } from "@angular/router";
import type { Conexao } from "../banco";
import { db, paraCentavos, reais, usuario } from "../db";
import { avisar, confirmar, perguntarRascunho } from "../dialogo";
import { EscolherVariosComponent, type Escolha, type Opcao } from "../escolher-varios.component";
import { EMPRESAS, lerOrcamento, ligarOs, OrcamentoJaNaOs, paraOs, type Empresa } from "../orcamentos/orcamentos-regras";
import { apagarRascunho, guardarRascunho, lerRascunho } from "./rascunho";

class Conflito extends Error {}
import { agora, diaDoEvento, ITEM_LIVRE_SQL, ONDE_ITENS_SQL, ordemAcervo, PESSOAS_OCUPADAS_SQL, periodoOs, RAFAEL_OCUPADO_SQL, VEICULOS_OCUPADOS_SQL } from "../regras";

interface Ocupado { id: number; os_id: number; cliente: string }
// id → "OS nº 12 (Ana)": onde a pessoa/veículo já está no período.
const ondeEsta = (linhas: Ocupado[]) => new Map(linhas.map((l) => [l.id, `OS nº ${l.os_id} (${l.cliente})`]));

interface Cabecalho {
  id: number; // 0 = OS nova
  cliente: string;
  contato: string;
  local: string;
  data_evento: string;
  data_montagem: string; // AAAA-MM-DD; vazio = dia do evento
  data_desmontagem: string; // AAAA-MM-DD; vazio = dia do evento
  hora_saida: string; // no dia da montagem
  hora_evento: string;
  status: string;
  obs: string;
  dj_rafael: boolean;
  cache: number | null; // reais
  cache_rafael_recebido: boolean;
}

interface Equip {
  id: number;
  categoria: string;
  nome: string;
  modelo: string | null;
  cor: string | null;
  tamanho: string | null;
  qtd_total: number;
}
// qtd_retornada/avaria: registro do retorno (null = ainda não conferido).
interface Item { equipamento_id: number; qtd: number; qtd_retornada: number | null; avaria: string | null }
interface ItemVeiculo { veiculo_id: number; motorista_id: number | null }
interface Membro { pessoa_id: number; funcao: string; valor: number | null; pago: boolean; dj: boolean } // dj: fica no quadro DJs, não em Equipe
// Tudo o que se digita na OS.
interface Conteudo { os: Cabecalho; itens: Item[]; veiculosOs: ItemVeiculo[]; equipe: Membro[]; orcamento?: DoOrcamento }
// Partes de um orçamento postas nesta OS e ainda não salvas. Vai junto no rascunho.
interface DoOrcamento { id: number; empresas: Empresa[] }
interface Pessoa { id: number; nome: string; valor_padrao_centavos: number | null; dj: number }
interface Veiculo { id: number; modelo: string; placa: string | null }

const txt = (s: string | null) => s ?? "";
// Campo numérico vazio chega como "" ou null: os dois significam "não conferido".
const voltouNum = (v: number | string | null) => (v === null || v === "" ? null : Number(v));
const nulo = (s: string) => s.trim() || null;

@Component({
  selector: "app-os-form",
  imports: [FormsModule, RouterLink, EscolherVariosComponent],
  templateUrl: "./os-form.component.html",
})
export class OsFormComponent {
  private router = inject(Router);
  private rota = inject(ActivatedRoute).snapshot;
  reais = reais;

  // De onde a OS foi aberta (ex.: o dia no calendário). Só endereços do próprio app.
  volta = this.rota.queryParamMap.get("volta");
  fechar = this.router.parseUrl(this.volta?.startsWith("/") ? this.volta : "/os");

  // Rascunho: ver rascunho.ts
  private usuarioId = usuario()!.id;
  private chave = this.rota.paramMap.get("id") ?? this.rota.queryParamMap.get("rascunho") ?? `nova-${Date.now()}`;
  private base = ""; // conteúdo ao abrir; igual a ele = nada a perder
  private guardado = ""; // conteúdo do rascunho guardado
  private salvo = false;
  rascunhoDe = signal(""); // data do rascunho aberto; "" = não é rascunho
  avisoRascunho = signal("");
  orcamento = signal<DoOrcamento | undefined>(undefined);
  avisoOrcamento = signal("");

  os = signal<Cabecalho | null>(null);
  itens = signal<Item[]>([]);
  veiculosOs = signal<ItemVeiculo[]>([]);
  equipe = signal<Membro[]>([]);

  equipamentos = signal<Equip[]>([]);
  pessoas = signal<Pessoa[]>([]);
  veiculos = signal<Veiculo[]>([]);
  // Sugestões do campo Local: "Nome – endereço, bairro, cidade" do cadastro de Locais (o campo continua livre).
  locais = signal<{ id: number; nome: string; texto: string }[]>([]);
  // Modelos por local_id: material e observações de sempre naquele lugar.
  modelos = signal(new Map<number, { local_id: number; obs: string | null; itens: number }>());
  aviso = signal("");
  tambemLayout = false; // "Salvar também como layout deste local", ao salvar a OS
  disponivel = signal(new Map<number, number>());
  ondeItens = signal(new Map<number, string>()); // em quais OS o item está no período
  private consulta = 0; // número da última conferência pedida
  pessoasOcupadas = signal(new Map<number, string>());
  djsOcupados = signal(new Map<number, string>()); // no dia do evento
  veiculosOcupados = signal(new Map<number, string>());
  rafaelOcupado = signal(""); // "" = livre

  // Campos de "adicionar"
  novoItem = { equipamento_id: 0, qtd: 1 };
  novoVeiculo = { veiculo_id: 0, motorista_id: 0 };
  novoMembro = { pessoa_id: 0, funcao: "" };

  erro = signal("");
  salvando = signal(false);

  equipPorId = computed(() => new Map(this.equipamentos().map((e) => [e.id, e])));
  // Material da OS sempre na ordem do Acervo, não na ordem em que foi adicionado.
  itensEmOrdem = computed(() => {
    const posicao = new Map(this.equipamentos().map((e, i) => [e.id, i]));
    return [...this.itens()].sort((a, b) => (posicao.get(a.equipamento_id) ?? 0) - (posicao.get(b.equipamento_id) ?? 0));
  });
  pessoaPorId = computed(() => new Map(this.pessoas().map((p) => [p.id, p])));
  veiculoPorId = computed(() => new Map(this.veiculos().map((v) => [v.id, v])));

  constructor() {
    this.carregar().catch((e) => this.erro.set(`Erro ao carregar a OS: ${e}`));
  }

  // ===== Rascunho =====

  private conteudo() {
    return JSON.stringify({ os: this.os(), itens: this.itens(), veiculosOs: this.veiculosOs(), equipe: this.equipe(), orcamento: this.orcamento() });
  }

  // Chamado pela rota ao sair da OS. false = continua nela.
  async podeSair(): Promise<boolean> {
    const o = this.os();
    if (!o || this.salvo) return true;
    const agora = this.conteudo();
    if (agora === this.base || agora === this.guardado) return true;
    const resposta = await perguntarRascunho();
    if (this.salvo) return true; // terminou de salvar com a pergunta aberta
    if (resposta !== "guardar") return resposta === "descartar";
    try {
      guardarRascunho(this.usuarioId, {
        chave: this.chave, em: new Date().toISOString(), cliente: o.cliente.trim(), data_evento: o.data_evento,
        base: this.base, dados: JSON.parse(this.conteudo()),
      });
      return true;
    } catch (e) {
      await avisar(`Não foi possível guardar o rascunho: ${e}`);
      return false;
    }
  }

  // Põe na tela o rascunho guardado desta OS, se houver. Chamar com o conteúdo do banco já carregado.
  private abrirRascunho() {
    this.base = this.conteudo();
    const r = lerRascunho<Conteudo>(this.usuarioId, this.chave);
    if (!r) return;
    const { os, itens, veiculosOs, equipe, orcamento } = r.dados;
    this.guardado = JSON.stringify({ os, itens, veiculosOs, equipe, orcamento });
    this.orcamento.set(orcamento);
    // O que foi excluído do cadastro depois do rascunho não pode mais ser gravado.
    const i = itens.filter((x) => this.equipPorId().has(x.equipamento_id));
    const v = veiculosOs.filter((x) => this.veiculoPorId().has(x.veiculo_id))
      .map((x) => (x.motorista_id && !this.pessoaPorId().has(x.motorista_id) ? { ...x, motorista_id: null } : x));
    const e = equipe.filter((x) => this.pessoaPorId().has(x.pessoa_id));
    this.itens.set(i);
    this.veiculosOs.set(v);
    this.equipe.set(e);
    this.os.set(os);
    const avisos = [];
    if (os.id && r.base !== this.base) avisos.push("Atenção: esta OS foi alterada depois do rascunho; salvar substitui essa alteração.");
    if (this.conteudo() !== this.guardado) avisos.push("Alguns itens saíram porque foram excluídos do cadastro.");
    this.avisoRascunho.set(avisos.join(" "));
    this.rascunhoDe.set(new Date(r.em).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }));
  }

  async descartarRascunho() {
    if (!(await confirmar("Descartar este rascunho? O que foi digitado nele será perdido.", "Descartar"))) return;
    apagarRascunho(this.usuarioId, this.chave);
    this.salvo = true; // nada mais a guardar
    this.router.navigateByUrl(this.fechar);
  }

  descricao(e: Equip | undefined) {
    if (!e) return "?";
    return [e.categoria, "–", e.nome, e.modelo, e.cor, e.tamanho].filter(Boolean).join(" ");
  }

  // Livre no período, descontando as OUTRAS OS.
  livre(equipamentoId: number) {
    return this.disponivel().get(equipamentoId) ?? 0;
  }

  // O que ainda dá para adicionar: livre menos o que já está nesta OS.
  restante(equipamentoId: number) {
    const aqui = this.itens().find((i) => i.equipamento_id === equipamentoId);
    return Math.max(0, this.livre(equipamentoId) - Number(aqui?.qtd ?? 0));
  }

  situacao(equipamentoId: number) {
    if (!this.os()?.data_evento) return " — escolha a data do evento";
    const onde = this.ondeItens().get(equipamentoId);
    return ` — livre ${this.restante(equipamentoId)}${onde ? ` · em ${onde}` : ""}`;
  }

  async carregar() {
    const conn = await db;
    const [equipamentos, pessoas, veiculos] = await Promise.all([
      conn.select<Equip[]>(
        `SELECT id, categoria, nome, modelo, cor, tamanho, qtd_total FROM equipamentos
         ORDER BY id`,
      ),
      conn.select<Pessoa[]>("SELECT id, nome, valor_padrao_centavos, dj FROM pessoas ORDER BY nome"),
      conn.select<Veiculo[]>("SELECT id, modelo, placa FROM veiculos ORDER BY modelo"),
    ]);
    this.equipamentos.set(equipamentos.sort(ordemAcervo));
    this.pessoas.set(pessoas);
    this.veiculos.set(veiculos);
    const locais = await conn.select<{ id: number; nome: string; endereco: string | null; bairro: string | null; cidade: string }[]>(
      "SELECT id, nome, endereco, bairro, cidade FROM locais ORDER BY nome",
    );
    this.locais.set(
      locais.map((l) => ({ id: l.id, nome: l.nome, texto: `${l.nome} – ${[l.endereco, l.bairro, l.cidade].filter(Boolean).join(", ")}` })),
    );
    await this.carregarModelos(conn);

    const id = Number(this.rota.paramMap.get("id") ?? 0);
    if (!id) {
      // Vindo do calendário: já começa com a data. Vindo do botão "Layouts" da lista: já começa com o local e o modelo dele.
      const doLayout = this.locais().find((l) => l.id === Number(this.rota.queryParamMap.get("local")));
      this.os.set({
        id: 0, cliente: "", contato: "", local: doLayout?.texto ?? "",
        data_evento: this.rota.queryParamMap.get("data") ?? "", data_montagem: "", data_desmontagem: "",
        hora_saida: "", hora_evento: "", status: "aberta", obs: "",
        dj_rafael: false, cache: null, cache_rafael_recebido: false,
      });
      if (doLayout) await this.usarModelo();
      this.abrirRascunho();
      await this.trazerOrcamento(conn);
      await this.atualizarDisponibilidade();
      return;
    }

    const [o] = await conn.select<any[]>("SELECT * FROM os WHERE id = $1", [id]);
    if (!o) {
      this.erro.set(`OS nº ${id} não encontrada.`);
      return;
    }
    const [itens, vs, eq] = await Promise.all([
      conn.select<Item[]>("SELECT equipamento_id, qtd, qtd_retornada, avaria FROM os_itens WHERE os_id = $1", [id]),
      conn.select<ItemVeiculo[]>("SELECT veiculo_id, motorista_id FROM os_veiculos WHERE os_id = $1", [id]),
      conn.select<any[]>("SELECT pessoa_id, funcao, valor_pago_centavos, pago FROM os_equipe WHERE os_id = $1", [id]),
    ]);
    this.itens.set(itens);
    this.veiculosOs.set(vs);
    this.equipe.set(
      eq.map((m) => ({
        pessoa_id: m.pessoa_id,
        funcao: txt(m.funcao),
        valor: m.valor_pago_centavos == null ? null : m.valor_pago_centavos / 100,
        pago: !!m.pago,
        dj: m.funcao === "DJ",
      })),
    );
    // Por último: o formulário só aparece com tudo carregado. Salvar com as listas vazias apagaria os itens da OS.
    this.os.set({
      id: o.id, cliente: o.cliente, contato: txt(o.contato), local: txt(o.local), data_evento: o.data_evento,
      data_montagem: txt(o.data_montagem), data_desmontagem: txt(o.data_desmontagem),
      hora_saida: txt(o.hora_saida), hora_evento: txt(o.hora_evento),
      status: o.status, obs: txt(o.obs),
      dj_rafael: !!o.dj_rafael, cache: o.cache_rafael_centavos == null ? null : o.cache_rafael_centavos / 100,
      cache_rafael_recebido: !!o.cache_rafael_recebido,
    });
    this.abrirRascunho();
    await this.trazerOrcamento(conn);
    await this.atualizarDisponibilidade();
  }

  // Vindo de um orçamento aprovado: soma o material dele ao que já está na tela. Nada é gravado até salvar a OS.
  private async trazerOrcamento(conn: Conexao) {
    const id = Number(this.rota.queryParamMap.get("orcamento"));
    if (!id) return;
    const jaAqui = this.orcamento()?.id === id ? this.orcamento()!.empresas : []; // já estavam no rascunho desta OS
    const pedidas = (this.rota.queryParamMap.get("empresas") ?? "").split(",");
    const novas = EMPRESAS.map((e) => e.id).filter((e) => pedidas.includes(e) && !jaAqui.includes(e));
    if (!novas.length) return;
    const lido = await lerOrcamento(conn, id);
    if (!lido) {
      this.erro.set(`O orçamento nº ${id} foi excluído em outro computador.`);
      return;
    }
    const { itens, obs } = paraOs(lido.linhas, novas);
    const o = this.os()!;
    this.os.set({
      ...o,
      ...(o.id ? {} : { cliente: lido.o.cliente, contato: txt(lido.o.contato), local: txt(lido.o.local), data_evento: txt(lido.o.data_evento) }),
      obs: [o.obs, obs].filter(Boolean).join("\n"),
    });
    for (const [equipamento, qtd] of itens) this.somar(equipamento, qtd);
    this.orcamento.set({ id, empresas: [...jaAqui, ...novas] });
    const nomes = EMPRESAS.filter((e) => novas.includes(e.id)).map((e) => e.nome).join(" e ");
    this.avisoOrcamento.set(
      `Material de ${nomes} trazido do orçamento nº ${id}.${obs ? " O que não é item do Acervo está em Observações: escolha o material dos pacotes aqui." : ""}`);
  }

  // Recalcula o que está livre e quem está ocupado no período desta OS (em todas as empresas).
  // `conn` = transação quando chamado de salvar(); em sequência porque uma transação remota não aceita consultas em paralelo.
  async atualizarDisponibilidade(conn?: Conexao) {
    const o = this.os();
    const consulta = ++this.consulta;
    if (!o?.data_evento) {
      this.disponivel.set(new Map());
      this.ondeItens.set(new Map());
      this.pessoasOcupadas.set(new Map());
      this.djsOcupados.set(new Map());
      this.veiculosOcupados.set(new Map());
      this.rafaelOcupado.set("");
      return;
    }
    const { inicio, fim } = periodoOs(o);
    const p = [o.id, inicio, fim];
    const dia = diaDoEvento(o.data_evento);
    const pDj = [o.id, dia.inicio, dia.fim];
    const hora = agora();
    const c = conn ?? (await db);
    const itens = await c.select<{ id: number; disponivel: number }[]>(ITEM_LIVRE_SQL, [...p, hora]);
    const onde = await c.select<Ocupado[]>(ONDE_ITENS_SQL, [...p, hora]);
    const pessoas = await c.select<Ocupado[]>(PESSOAS_OCUPADAS_SQL, p);
    const djs = await c.select<Ocupado[]>(PESSOAS_OCUPADAS_SQL, pDj);
    const veiculos = await c.select<Ocupado[]>(VEICULOS_OCUPADOS_SQL, p);
    const rafael = await c.select<{ os_id: number; cliente: string }[]>(RAFAEL_OCUPADO_SQL, pDj);
    if (consulta !== this.consulta) return; // a data mudou enquanto consultava: vale só a resposta mais nova
    this.disponivel.set(new Map(itens.map((l) => [l.id, l.disponivel])));
    const lugares = new Map<number, string>();
    for (const l of onde) lugares.set(l.id, [lugares.get(l.id), `OS nº ${l.os_id} (${l.cliente})`].filter(Boolean).join(", "));
    this.ondeItens.set(lugares);
    this.pessoasOcupadas.set(ondeEsta(pessoas));
    this.djsOcupados.set(ondeEsta(djs));
    this.veiculosOcupados.set(ondeEsta(veiculos));
    this.rafaelOcupado.set(rafael.map((r) => `OS nº ${r.os_id} (${r.cliente})`).join(", "));
  }

  async adicionarItem() {
    const { equipamento_id, qtd } = this.novoItem;
    const q = Number(qtd);
    if (!equipamento_id || !Number.isInteger(q) || q <= 0) return;
    if (q > this.restante(equipamento_id)) {
      await avisar(`${this.descricao(this.equipPorId().get(equipamento_id))}${this.situacao(equipamento_id)}. Não dá para adicionar ${q}.`);
      return;
    }
    this.somar(equipamento_id, q);
    this.novoItem = { equipamento_id: 0, qtd: 1 };
  }

  private somar(equipamento_id: number, q: number) {
    const existente = this.itens().find((i) => i.equipamento_id === equipamento_id);
    if (existente) {
      existente.qtd = Number(existente.qtd) + q;
      this.itens.set([...this.itens()]);
    } else {
      this.itens.set([...this.itens(), { equipamento_id, qtd: q, qtd_retornada: null, avaria: null }]);
    }
  }

  // Janela "Escolher vários": o que ainda dá para adicionar de cada item, já descontado o que está nesta OS.
  opcoesDeMaterial(): Opcao[] {
    return this.equipamentos().map((e) => ({
      chave: String(e.id), categoria: e.categoria, texto: [e.nome, e.modelo, e.cor, e.tamanho].filter(Boolean).join(" "), livre: this.restante(e.id),
    }));
  }
  adicionarVarios(escolhas: Escolha[]) {
    for (const e of escolhas) this.somar(Number(e.chave), e.qtd);
  }

  // ===== Modelos por local =====

  async carregarModelos(conn: Conexao) {
    const ms = await conn.select<{ local_id: number; obs: string | null; itens: number }[]>(
      `SELECT m.local_id, COUNT(DISTINCT mi.equipamento_id) AS itens,
              (SELECT group_concat(obs, char(10)) FROM modelos WHERE local_id = m.local_id) AS obs
       FROM modelos m LEFT JOIN modelo_itens mi ON mi.modelo_id = m.id
       GROUP BY m.local_id`,
    );
    this.modelos.set(new Map(ms.map((m) => [m.local_id, m])));
  }

  // O campo Local é texto livre; reconhece o local quando veio da lista (ou é só o nome dele).
  localDaOs() {
    const t = this.os()?.local.trim() ?? "";
    if (!t) return undefined;
    return this.locais().find((l) => t === l.texto || t === l.nome || t.startsWith(`${l.nome} –`));
  }

  modeloDoLocal() {
    const l = this.localDaOs();
    return l ? this.modelos().get(l.id) : undefined;
  }

  // Layouts antigos eram um por empresa: os dois do mesmo local entram juntos.
  async usarModelo() {
    const m = this.modeloDoLocal();
    if (!m) return;
    if (this.itens().length && !(await confirmar("Substituir o material desta OS pelo material do layout?", "Substituir"))) return;
    const conn = await db;
    const itens = await conn.select<{ equipamento_id: number; qtd: number }[]>(
      `SELECT mi.equipamento_id, MAX(mi.qtd) AS qtd FROM modelo_itens mi JOIN modelos m ON m.id = mi.modelo_id
       WHERE m.local_id = $1 GROUP BY mi.equipamento_id`,
      [m.local_id],
    );
    this.itens.set(itens.map((i) => ({ ...i, qtd_retornada: null, avaria: null })));
    const o = this.os()!;
    if (m.obs && !o.obs.includes(m.obs)) this.os.set({ ...o, obs: o.obs ? `${o.obs}\n${m.obs}` : m.obs });
    await this.atualizarDisponibilidade(); // o modelo não garante estoque: a conferência normal continua valendo
  }

  async salvarComoModelo() {
    const local = this.localDaOs();
    const o = this.os()!;
    this.erro.set("");
    this.aviso.set("");
    if (!local) return;
    if (!this.itens().length) {
      this.erro.set("Adicione o material antes de salvar como layout.");
      return;
    }
    if (this.itens().some((i) => !Number.isInteger(Number(i.qtd)) || Number(i.qtd) <= 0)) {
      this.erro.set("Corrija as quantidades do material antes de salvar como layout.");
      return;
    }
    const acao = this.modeloDoLocal() ? "Substituir o layout" : "Criar o layout";
    if (!(await confirmar(`${acao} de ${local.nome} com o material e as observações desta OS?`, "Salvar layout"))) return;
    try {
      const conn = await db;
      await conn.transacao((tx) => this.gravarLayout(tx, local.id, o));
      await this.carregarModelos(conn);
      this.aviso.set(`Layout de ${local.nome} salvo com ${this.itens().length} itens.`);
    } catch (e) {
      this.erro.set(`Erro ao salvar o layout: ${e}`);
    }
  }

  // Layout do local = material e observações desta OS (substitui o anterior). Chamar dentro de uma transação.
  private async gravarLayout(tx: Conexao, localId: number, o: Cabecalho) {
    const [m, ...antigos] = await tx.select<{ id: number }[]>("SELECT id FROM modelos WHERE local_id = $1 ORDER BY id", [localId]);
    for (const a of antigos) {
      await tx.execute("DELETE FROM modelo_itens WHERE modelo_id = $1", [a.id]);
      await tx.execute("DELETE FROM modelos WHERE id = $1", [a.id]);
    }
    let id = m?.id;
    if (id) {
      await tx.execute("UPDATE modelos SET obs = $1, atualizado_em = CURRENT_TIMESTAMP WHERE id = $2", [nulo(o.obs), id]);
      await tx.execute("DELETE FROM modelo_itens WHERE modelo_id = $1", [id]);
    } else {
      id = (await tx.execute("INSERT INTO modelos (marca, local_id, obs) VALUES ('connect', $1, $2)", [localId, nulo(o.obs)])).lastInsertId;
    }
    for (const i of this.itens()) {
      await tx.execute("INSERT INTO modelo_itens (modelo_id, equipamento_id, qtd) VALUES ($1, $2, $3)", [id, i.equipamento_id, Number(i.qtd)]);
    }
  }

  // Retorno: colunas aparecem quando o material já saiu.
  mostrarRetorno() {
    return this.os()?.status !== "aberta";
  }

  // Preenche "voltou" com a quantidade que saiu nos itens ainda não conferidos.
  tudoVoltou() {
    for (const i of this.itens()) if (voltouNum(i.qtd_retornada) === null) i.qtd_retornada = i.qtd;
    this.itens.set([...this.itens()]);
  }

  falta(i: Item) {
    const v = voltouNum(i.qtd_retornada);
    return v === null ? 0 : Math.max(0, Number(i.qtd) - v);
  }

  removerItem(i: Item) {
    this.itens.set(this.itens().filter((x) => x !== i));
  }

  adicionarVeiculo() {
    const { veiculo_id, motorista_id } = this.novoVeiculo;
    if (!veiculo_id || this.veiculosOs().some((v) => v.veiculo_id === veiculo_id)) return;
    this.veiculosOs.set([...this.veiculosOs(), { veiculo_id, motorista_id: motorista_id || null }]);
    this.novoVeiculo = { veiculo_id: 0, motorista_id: 0 };
  }

  removerVeiculo(v: ItemVeiculo) {
    this.veiculosOs.set(this.veiculosOs().filter((x) => x !== v));
  }

  // DJs do cadastro de funcionários: na OS são membros da equipe com a função "DJ".
  djs = computed(() => this.pessoas().filter((p) => p.dj));
  djsNaOs() {
    return this.equipe().filter((m) => m.dj);
  }
  semDjs() {
    return this.equipe().filter((m) => !m.dj);
  }
  // O Rafael não é do cadastro: tem cachê e agenda próprios na OS.
  readonly RAFAEL = -1;
  novoDj = 0;
  adicionarDj() {
    const id = this.novoDj;
    if (!id) return;
    this.novoDj = 0;
    if (id === this.RAFAEL) {
      this.os.set({ ...this.os()!, dj_rafael: true });
      return;
    }
    const atual = this.equipe().find((m) => m.pessoa_id === id); // já estava na equipe com outra função
    const padrao = this.pessoaPorId().get(id)?.valor_padrao_centavos;
    this.equipe.set([
      ...this.equipe().filter((m) => m !== atual),
      { pessoa_id: id, valor: padrao == null ? null : padrao / 100, pago: false, ...atual, funcao: "DJ", dj: true },
    ]);
  }
  removerRafael() {
    this.os.set({ ...this.os()!, dj_rafael: false, cache: null, cache_rafael_recebido: false });
  }

  adicionarMembro() {
    const { pessoa_id, funcao } = this.novoMembro;
    if (!pessoa_id || this.equipe().some((m) => m.pessoa_id === pessoa_id)) return;
    const padrao = this.pessoaPorId().get(pessoa_id)?.valor_padrao_centavos;
    this.equipe.set([
      ...this.equipe(),
      { pessoa_id, funcao: funcao.trim(), valor: padrao == null ? null : padrao / 100, pago: false, dj: funcao.trim() === "DJ" },
    ]);
    this.novoMembro = { pessoa_id: 0, funcao: "" };
  }

  removerMembro(m: Membro) {
    this.equipe.set(this.equipe().filter((x) => x !== m));
  }

  // Validação de tudo o que o banco não pega sozinho. Retorna a mensagem de erro, ou "" se ok.
  private validar(o: Cabecalho): string {
    if (!o.cliente.trim()) return "Informe o cliente.";
    if (!o.data_evento) return "Informe a data do evento.";
    if (o.data_montagem && o.data_montagem > o.data_evento) return "A montagem não pode ser depois do dia do evento.";
    if (o.data_desmontagem && o.data_desmontagem < o.data_evento) return "A desmontagem não pode ser antes do dia do evento.";
    const { inicio, fim } = periodoOs(o);
    if (fim <= inicio) return "O retorno previsto precisa ser depois da saída.";
    for (const i of this.itens()) {
      const nome = this.descricao(this.equipPorId().get(i.equipamento_id));
      if (!Number.isInteger(Number(i.qtd)) || Number(i.qtd) <= 0) return `Quantidade inválida em ${nome}.`;
      const voltou = voltouNum(i.qtd_retornada);
      if (voltou === null) {
        // Fechar a OS sem conferir o retorno esconderia faltas: obriga a informar.
        if (o.status === "voltou") return `Informe quanto voltou de ${nome} (ou use "Tudo voltou").`;
      } else if (!Number.isInteger(voltou) || voltou < 0 || voltou > Number(i.qtd)) {
        return `Quantidade que voltou inválida em ${nome}: deve ser de 0 a ${i.qtd}.`;
      }
    }
    for (const m of this.equipe()) {
      const v = paraCentavos(m.valor);
      if (v !== null && (Number.isNaN(v) || v < 0))
        return `Valor inválido para ${this.pessoaPorId().get(m.pessoa_id)?.nome}.`;
    }
    const cache = paraCentavos(o.cache);
    if (o.dj_rafael && cache !== null && (Number.isNaN(cache) || cache < 0)) return "Cachê inválido.";
    return "";
  }

  async salvar(imprimir = false) {
    const o = this.os()!;
    const erro = this.validar(o);
    if (erro) {
      this.erro.set(erro);
      return;
    }

    this.salvando.set(true);
    this.erro.set("");
    try {
      const conn = await db;
      const id = await conn.transacao(async (tx) => {
        // Regras conferidas DENTRO da transação de escrita: ninguém grava entre a conferência e a gravação.
        await this.atualizarDisponibilidade(tx);
        const conflitos = this.conflitos(o);
        if (conflitos.length) throw new Conflito(`Não dá para salvar — conflito no período: ${conflitos.join("; ")}.`);
        const id = await this.gravar(tx, o);
        const orc = this.orcamento();
        if (orc) await ligarOs(tx, orc.id, orc.empresas, id);
        const local = this.localDaOs();
        if (this.tambemLayout && local && this.itens().length) await this.gravarLayout(tx, local.id, o);
        return id;
      });
      this.salvo = true;
      apagarRascunho(this.usuarioId, this.chave);
      if (imprimir) this.router.navigate(["/os", id, "imprimir"], { queryParams: { volta: this.volta } });
      else this.router.navigateByUrl(this.fechar);
    } catch (e) {
      this.erro.set(e instanceof Conflito || e instanceof OrcamentoJaNaOs ? e.message : `Erro ao salvar: ${e}`);
    } finally {
      this.salvando.set(false);
    }
  }

  // Regras de ouro. OS que já voltou é registro do passado: não bloqueia.
  // Dentro da mesma OS, motorista na equipe é permitido (ele ajuda na montagem); só conflita com OUTRAS OS.
  private conflitos(o: Cabecalho): string[] {
    if (o.status === "voltou") return [];
    const nome = (id: number) => this.pessoaPorId().get(id)?.nome;
    return [
      ...this.itens()
        .filter((i) => Number(i.qtd) > this.livre(i.equipamento_id))
        .map((i) => `${this.descricao(this.equipPorId().get(i.equipamento_id))}: pedido ${i.qtd}, livre ${this.livre(i.equipamento_id)}${this.ondeItens().has(i.equipamento_id) ? ` — está em ${this.ondeItens().get(i.equipamento_id)}` : ""}`),
      ...(o.dj_rafael && this.rafaelOcupado()
        ? [`DJ Rafael Justen já toca em ${this.rafaelOcupado()}`]
        : []),
      ...this.veiculosOs().flatMap((v) => [
        ...(this.veiculosOcupados().has(v.veiculo_id)
          ? [`${this.veiculoPorId().get(v.veiculo_id)?.modelo} já está em ${this.veiculosOcupados().get(v.veiculo_id)}`]
          : []),
        ...(v.motorista_id && this.pessoasOcupadas().has(v.motorista_id)
          ? [`${nome(v.motorista_id)} já está em ${this.pessoasOcupadas().get(v.motorista_id)}`]
          : []),
      ]),
      ...this.equipe()
        .map((m) => ({ id: m.pessoa_id, onde: (m.dj ? this.djsOcupados() : this.pessoasOcupadas()).get(m.pessoa_id) }))
        .filter((m) => m.onde)
        .map((m) => `${nome(m.id)} já está em ${m.onde}`),
    ];
  }

  private async gravar(conn: Conexao, o: Cabecalho): Promise<number> {
    const rafael = o.dj_rafael;
    const cab = [
      o.cliente.trim(), nulo(o.contato), nulo(o.local), o.data_evento, nulo(o.data_montagem), nulo(o.data_desmontagem),
      nulo(o.hora_saida), nulo(o.hora_evento), o.status, nulo(o.obs),
      rafael ? 1 : 0, rafael ? paraCentavos(o.cache) : null, rafael && o.cache_rafael_recebido ? 1 : 0,
    ];
    let id = o.id;
    if (id) {
      const r = await conn.execute(
        `UPDATE os SET cliente=$1, contato=$2, local=$3, data_evento=$4, data_montagem=$5, data_desmontagem=$6,
         hora_saida=$7, hora_evento=$8, status=$9, obs=$10, dj_rafael=$11,
         cache_rafael_centavos=$12, cache_rafael_recebido=$13 WHERE id=$14`,
        [...cab, id],
      );
      if (!r.rowsAffected) throw new Conflito("Esta OS foi excluída em outro computador. Nada foi salvo.");
    } else {
      const r = await conn.execute(
        `INSERT INTO os (cliente, contato, local, data_evento, data_montagem, data_desmontagem, hora_saida, hora_evento,
         status, obs, dj_rafael, cache_rafael_centavos, cache_rafael_recebido)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
        cab,
      );
      id = r.lastInsertId;
    }

    // Filhos são apagados e regravados; seguro porque roda dentro da transação de salvar().
    for (const t of ["os_itens", "os_veiculos", "os_equipe"]) {
      await conn.execute(`DELETE FROM ${t} WHERE os_id = $1`, [id]);
    }
    for (const i of this.itens()) {
      await conn.execute(
        "INSERT INTO os_itens (os_id, equipamento_id, qtd, qtd_retornada, avaria) VALUES ($1, $2, $3, $4, $5)",
        [id, i.equipamento_id, Number(i.qtd), voltouNum(i.qtd_retornada), nulo(i.avaria ?? "")],
      );
    }
    for (const v of this.veiculosOs()) {
      await conn.execute("INSERT INTO os_veiculos (os_id, veiculo_id, motorista_id) VALUES ($1, $2, $3)", [id, v.veiculo_id, v.motorista_id]);
    }
    for (const m of this.equipe()) {
      await conn.execute(
        "INSERT INTO os_equipe (os_id, pessoa_id, funcao, valor_pago_centavos, pago) VALUES ($1, $2, $3, $4, $5)",
        [id, m.pessoa_id, nulo(m.funcao), paraCentavos(m.valor), m.pago ? 1 : 0],
      );
    }
    return id;
  }
}
