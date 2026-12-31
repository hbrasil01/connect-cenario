import { Component, computed, signal } from "@angular/core";
import { FormsModule } from "@angular/forms";
import { RouterLink } from "@angular/router";
import { db } from "../db";
import { ordemAcervo } from "../regras";
import { enderecoFoto, lerFoto } from "./fotos";
import { gravarFoto, sugerirItens, type Foto } from "./fotos-regras";

interface Item { id: number; categoria: string; nome: string; modelo: string | null; cor: string | null; tamanho: string | null; foto_id: number | null }
interface Linha { arquivo: string; foto: Foto; itens: number[]; erro: string } // itens: 0 = ainda não escolhido

// Várias fotos de uma vez: o app sugere os itens pelo nome do arquivo e a pessoa confere antes de gravar.
@Component({
  selector: "app-importar-fotos",
  imports: [FormsModule, RouterLink],
  templateUrl: "./importar-fotos.component.html",
})
export class ImportarFotosComponent {
  itens = signal<Item[]>([]);
  linhas = signal<Linha[]>([]);
  ocupado = signal(""); // "Abrindo 3 de 70…"; "" = livre
  erros = signal<string[]>([]);
  aviso = signal("");
  porId = computed(() => new Map(this.itens().map((i) => [i.id, i])));
  prontas = computed(() => this.linhas().filter((l) => l.itens.some(Boolean)).length);
  endereco = enderecoFoto;

  constructor() {
    this.carregar().catch((e) => this.erros.set([`Erro ao carregar o acervo: ${e}`]));
  }

  async carregar() {
    const conn = await db;
    const itens = await conn.select<Item[]>("SELECT id, categoria, nome, modelo, cor, tamanho, foto_id FROM equipamentos ORDER BY id");
    this.itens.set(itens.sort(ordemAcervo));
  }

  descricao(i: Item) {
    return [i.categoria, "–", i.nome, i.modelo, i.cor, i.tamanho].filter(Boolean).join(" ") + (i.foto_id ? " (já tem foto)" : "");
  }

  async escolher(campo: HTMLInputElement) {
    const arquivos = [...(campo.files ?? [])];
    campo.value = "";
    this.erros.set([]);
    this.aviso.set("");
    for (const [n, a] of arquivos.entries()) {
      this.ocupado.set(`Abrindo ${n + 1} de ${arquivos.length}…`);
      try {
        const foto = await lerFoto(a);
        const itens = sugerirItens(a.name, this.itens());
        this.linhas.update((l) => [...l, { arquivo: a.name, foto, itens: itens.length ? itens : [0], erro: "" }]);
      } catch (e) {
        this.erros.update((l) => [...l, e instanceof Error ? e.message : String(e)]);
      }
    }
    this.ocupado.set("");
  }

  trocar(l: Linha, posicao: number, id: number) {
    this.mudar(l, l.itens.map((x, i) => (i === posicao ? id : x)));
  }
  tirar(l: Linha, posicao: number) {
    const itens = l.itens.filter((_, i) => i !== posicao);
    this.mudar(l, itens.length ? itens : [0]);
  }
  maisUm(l: Linha) {
    this.mudar(l, [...l.itens, 0]);
  }
  private mudar(l: Linha, itens: number[]) {
    this.linhas.update((ls) => ls.map((x) => (x === l ? { ...x, itens, erro: "" } : x)));
  }
  remover(l: Linha) {
    this.linhas.update((ls) => ls.filter((x) => x !== l));
  }

  async gravar() {
    this.erros.set([]);
    this.aviso.set("");
    const vezes = new Map<number, number>();
    for (const l of this.linhas()) for (const id of l.itens) if (id) vezes.set(id, (vezes.get(id) ?? 0) + 1);
    const repetidos = [...vezes].filter(([, n]) => n > 1).map(([id]) => this.porId().get(id)!);
    if (repetidos.length) {
      this.erros.set(repetidos.map((i) => `${i.categoria} ${i.nome} ${i.modelo ?? ""} está em mais de uma foto. Deixe só em uma.`));
      return;
    }
    const conn = await db;
    const fila = this.linhas().filter((l) => l.itens.some(Boolean));
    let feitas = 0;
    // Uma transação por foto: se a internet cair, o que já foi fica gravado e o resto continua na tela.
    for (const [n, l] of fila.entries()) {
      this.ocupado.set(`Gravando ${n + 1} de ${fila.length}…`);
      try {
        await conn.transacao((tx) => gravarFoto(tx, l.itens.filter(Boolean), l.foto));
        this.remover(l);
        feitas++;
      } catch (e) {
        this.linhas.update((ls) => ls.map((x) => (x === l ? { ...x, erro: `Não gravou: ${e}` } : x)));
      }
    }
    this.ocupado.set("");
    if (feitas < fila.length) this.erros.set([`${fila.length - feitas} foto(s) não foram gravadas e continuam abaixo. Clique em Gravar para tentar de novo.`]);
    if (feitas) this.aviso.set(`${feitas} foto(s) gravadas no Acervo.`);
    await this.carregar().catch(() => {});
  }
}
