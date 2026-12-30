import { NgTemplateOutlet } from "@angular/common";
import { Component, computed, inject, signal } from "@angular/core";
import { ActivatedRoute, RouterLink } from "@angular/router";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { dataBR, db, STATUS_OS } from "../db";
import { LogoCenarioComponent } from "../logo-cenario.component";
import { LogoConnectComponent } from "../logo-connect.component";
import { ordemAcervo } from "../regras";

interface Cabecalho {
  id: number;
  cliente: string;
  contato: string | null;
  local: string | null;
  data_evento: string;
  hora_saida: string | null;
  data_montagem: string | null;
  data_desmontagem: string | null;
  hora_evento: string | null;
  status: string;
  obs: string | null;
  dj_rafael: number;
}
interface Linha { categoria: string; nome: string; modelo: string | null; cor: string | null; tamanho: string | null; qtd: number }

// Folha A4 que vai para a equipe: sem valores de pagamento (a folha passa de mão em mão).
@Component({
  selector: "app-os-impressao",
  imports: [NgTemplateOutlet, RouterLink, LogoCenarioComponent, LogoConnectComponent],
  templateUrl: "./os-impressao.component.html",
})
export class OsImpressaoComponent {
  private rota = inject(ActivatedRoute).snapshot;
  volta = this.rota.queryParamMap.get("volta"); // de onde a OS foi aberta (ex.: calendário)
  dataBR = dataBR;
  STATUS_OS = STATUS_OS;

  os = signal<Cabecalho | null>(null);
  itens = signal<Linha[]>([]);
  veiculos = signal<{ modelo: string; placa: string | null; motorista: string | null }[]>([]);
  equipe = signal<{ nome: string; funcao: string | null }[]>([]);
  erro = signal("");
  impressoEm = new Date().toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });

  // Material agrupado por categoria, na ordem do Acervo: facilita separar no galpão.
  grupos = computed(() => {
    const m = new Map<string, Linha[]>();
    for (const i of [...this.itens()].sort(ordemAcervo)) m.set(i.categoria, [...(m.get(i.categoria) ?? []), i]);
    return [...m.entries()];
  });
  // Uma linha por item; a primeira de cada categoria leva o título. Os 3 últimos itens são impressos junto das assinaturas.
  linhas = computed(() => {
    const todas = this.grupos().flatMap(([categoria, itens]) => itens.map((item, i) => ({ titulo: i === 0 ? categoria : "", item })));
    const corte = Math.max(1, todas.length - 3);
    return { corpo: todas.slice(0, corte), fim: todas.slice(corte) };
  });
  djs = computed(() =>
    [...(this.os()?.dj_rafael ? ["Rafael Justen"] : []), ...this.equipe().filter((p) => p.funcao === "DJ").map((p) => p.nome)].join(", "),
  );
  totalItens = computed(() => this.itens().reduce((s, i) => s + i.qtd, 0));

  constructor() {
    this.carregar().catch((e) => this.erro.set(`Erro ao carregar a OS: ${e}`));
  }

  async carregar() {
    const id = Number(this.rota.paramMap.get("id"));
    const conn = await db;
    const [o] = await conn.select<Cabecalho[]>("SELECT * FROM os WHERE id = $1", [id]);
    if (!o) {
      this.erro.set(`OS nº ${id} não encontrada.`);
      return;
    }
    this.itens.set(
      await conn.select<Linha[]>(
        `SELECT e.categoria, e.nome, e.modelo, e.cor, e.tamanho, oi.qtd
         FROM os_itens oi JOIN equipamentos e ON e.id = oi.equipamento_id
         WHERE oi.os_id = $1 ORDER BY e.id`,
        [id],
      ),
    );
    this.veiculos.set(
      await conn.select(
        `SELECT v.modelo, v.placa, p.nome AS motorista
         FROM os_veiculos ov JOIN veiculos v ON v.id = ov.veiculo_id LEFT JOIN pessoas p ON p.id = ov.motorista_id
         WHERE ov.os_id = $1 ORDER BY v.modelo`,
        [id],
      ),
    );
    this.equipe.set(
      await conn.select(
        `SELECT p.nome, oe.funcao FROM os_equipe oe JOIN pessoas p ON p.id = oe.pessoa_id
         WHERE oe.os_id = $1 ORDER BY p.nome`,
        [id],
      ),
    );
    this.os.set(o); // por último: a folha e o botão Imprimir só aparecem com tudo carregado
  }

  // No Mac usa o comando imprimir_mac (src-tauri/src/lib.rs), que define as margens do papel.
  async imprimir() {
    this.erro.set("");
    try {
      if (isTauri() && navigator.userAgent.includes("Mac")) await invoke("imprimir_mac");
      else window.print();
    } catch (e) {
      this.erro.set(`Não foi possível abrir a impressão: ${e instanceof Error ? e.message : e}`);
    }
  }
}
