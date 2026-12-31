import { NgTemplateOutlet } from "@angular/common";
import { Component, computed, ElementRef, inject, OnDestroy, signal, viewChild } from "@angular/core";
import { ActivatedRoute, RouterLink } from "@angular/router";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { db, hoje, reais } from "../db";
import { enderecoFoto } from "../fotos/fotos";
import { LogoCenarioComponent } from "../logo-cenario.component";
import { LogoConnectComponent } from "../logo-connect.component";
import {
  EMPRESAS, faltaParaPdf, lerOrcamento, nomeArquivo, paginar, totalEmpresa, valorSinal,
  type Linha, type Orcamento, type Situacao,
} from "./orcamentos-regras";

type LinhaPdf = Linha & { foto: string };

// As folhas são montadas já no tamanho do papel: o que se vê na tela é o que sai no PDF.
@Component({
  selector: "app-orcamento-pdf",
  imports: [NgTemplateOutlet, RouterLink, LogoCenarioComponent, LogoConnectComponent],
  templateUrl: "./orcamento-pdf.component.html",
})
export class OrcamentoPdfComponent implements OnDestroy {
  private rota = inject(ActivatedRoute).snapshot;
  id = Number(this.rota.paramMap.get("id"));
  empresa = EMPRESAS.find((e) => e.id === this.rota.paramMap.get("empresa")) ?? EMPRESAS[0];
  reais = reais;

  orc = signal<Orcamento | null>(null);
  situacao = signal<Situacao | null>(null);
  linhas = signal<LinhaPdf[]>([]);
  textos = signal({ condicoes: "", contatos: "" });
  local = signal("");
  falta = signal<string[]>([]);
  paginas = signal<LinhaPdf[][]>([]);
  erro = signal("");
  aviso = signal("");
  gravando = signal(false);
  total = computed(() => totalEmpresa(this.linhas(), this.empresa.id, this.orc()?.frete_centavos ?? null));
  sinal = computed(() => valorSinal(this.total(), this.situacao()?.sinal_pct ?? 0));
  frete = computed(() => (this.empresa.id === "cenario" ? this.orc()?.frete_centavos || 0 : 0));
  temFoto = computed(() => this.linhas().some((l) => l.foto));

  private medida = viewChild<ElementRef<HTMLElement>>("medida");
  private estilo = document.createElement("style");
  private tituloAntes = document.title;

  constructor() {
    // Só enquanto esta tela existe: papel sem margem e fundo da cor da folha (a OS continua com 10 mm e fundo branco).
    this.estilo.textContent = `@page { size: A4; margin: 0; }
      @media print { :root, body { background: ${this.empresa.id === "cenario" ? "#1b1210" : "#0f1424"} !important; print-color-adjust: exact; -webkit-print-color-adjust: exact; } }`;
    document.head.append(this.estilo);
    this.carregar().catch((e) => this.erro.set(`Erro ao montar o PDF: ${e}`));
  }

  ngOnDestroy() {
    this.estilo.remove();
    document.title = this.tituloAntes;
  }

  async carregar() {
    const conn = await db;
    const lido = await lerOrcamento(conn, this.id);
    if (!lido) return this.erro.set(`Orçamento nº ${this.id} não encontrado.`);
    const [textos] = await conn.select<{ condicoes: string; contatos: string }[]>("SELECT condicoes, contatos FROM empresas WHERE empresa = $1", [this.empresa.id]);
    const minhas = lido.linhas.filter((l) => l.empresa === this.empresa.id);
    this.falta.set(faltaParaPdf(lido.o, lido.linhas, this.empresa.id, textos?.contatos ?? ""));
    if (this.falta().length) return this.orc.set(lido.o);

    // Uma foto por vez: são grandes, e a resposta do banco tem limite de tamanho.
    const fotos = new Map<number, string>();
    for (const id of new Set(minhas.map((l) => l.foto_id))) {
      if (!id) continue;
      const [f] = await conn.select<{ jpeg: string }[]>("SELECT jpeg FROM fotos WHERE id = $1", [id]);
      if (f) fotos.set(id, enderecoFoto(f.jpeg));
    }
    // Local do cadastro vem com endereço ("Nome – rua, bairro"): para o cliente basta o nome.
    const nomes = await conn.select<{ nome: string }[]>("SELECT nome FROM locais");
    const local = lido.o.local ?? "";
    this.local.set(nomes.find((n) => local.startsWith(`${n.nome} –`))?.nome ?? local);
    this.textos.set(textos);
    this.situacao.set(lido.situacoes.find((s) => s.empresa === this.empresa.id) ?? null);
    this.linhas.set(minhas.map((l) => ({ ...l, foto: fotos.get(l.foto_id ?? 0) ?? "" })));
    this.orc.set(lido.o);
    document.title = nomeArquivo(lido.o, this.empresa.nome); // nome sugerido do arquivo

    await document.fonts.ready;
    await new Promise((r) => setTimeout(r)); // espera o Angular desenhar a folha de medição
    await document.fonts.ready; // letras pedidas por essa folha
    this.dividir();
  }

  // Mede cada parte numa folha escondida e reparte os itens pelas páginas.
  private dividir() {
    const m = this.medida()!.nativeElement;
    const altura = (sel: string) => (m.querySelector(sel) as HTMLElement).offsetHeight;
    const util = altura(".orc-regua");
    const itens = [...m.querySelectorAll<HTMLElement>(".pdf-linha")].map((l) => l.offsetHeight);
    this.paginas.set(paginar(itens, altura(".pdf-fecho"), util - altura(".pdf-topo"), util).map((p) => p.map((i) => this.linhas()[i])));
  }

  dataLonga(iso: string | null) {
    return iso ? new Date(`${iso}T12:00:00`).toLocaleDateString("pt-BR", { day: "numeric", month: "long", year: "numeric" }) : "";
  }

  async imprimir() {
    this.erro.set("");
    try {
      if (isTauri() && navigator.userAgent.includes("Mac")) await invoke("imprimir_mac", { margemMm: 0, nome: document.title });
      else window.print();
    } catch (e) {
      this.erro.set(`Não foi possível abrir a impressão: ${e instanceof Error ? e.message : e}`);
    }
  }

  async marcarEnviado() {
    this.gravando.set(true);
    this.erro.set("");
    try {
      const conn = await db;
      const r = await conn.execute(
        "UPDATE orcamento_empresas SET status = 'enviado', enviado_em = $1 WHERE orcamento_id = $2 AND empresa = $3 AND status <> 'aprovado'",
        [hoje(), this.id, this.empresa.id]);
      if (!r.rowsAffected) throw new Error("o orçamento foi aprovado ou excluído em outro computador");
      this.situacao.update((s) => s && { ...s, status: "enviado", enviado_em: hoje() });
      this.aviso.set(`Marcado como enviado hoje. Vale por ${this.orc()!.validade_dias} dias.`);
    } catch (e) {
      this.erro.set(`Não foi possível marcar como enviado: ${e instanceof Error ? e.message : e}`);
    } finally {
      this.gravando.set(false);
    }
  }
}
