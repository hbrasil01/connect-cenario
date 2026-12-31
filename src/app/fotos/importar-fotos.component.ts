import { Component, computed, signal } from "@angular/core";
import { FormsModule } from "@angular/forms";
import { RouterLink } from "@angular/router";
import { db } from "../db";
import { ordemAcervo } from "../regras";
import { enderecoFoto, lerFoto } from "./fotos";
import { cadastrarComFoto, gravarFoto, itemDoArquivo, semRepetir, sugerirItens, type Foto, type ItemNovo } from "./fotos-regras";

interface Item { id: number; categoria: string; nome: string; modelo: string | null; cor: string | null; tamanho: string | null; foto_id: number | null }
interface Linha { arquivo: string; foto: Foto; itens: number[]; novo: ItemNovo | null; erro: string } // itens: 0 = ainda não escolhido; novo: cadastrar em vez de escolher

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
  prontas = computed(() => this.linhas().filter((l) => l.novo || l.itens.some(Boolean)).length);
  semItem = computed(() => this.linhas().filter((l) => !l.novo && !l.itens.some(Boolean)).length);
  novos = computed(() => this.linhas().filter((l) => l.novo).length);
  categorias = computed(() => [...new Set(this.itens().map((i) => i.categoria))]);
  endereco = enderecoFoto;

  private carga = this.carregar().then(() => true, (e) => {
    this.erros.set([`Erro ao carregar o acervo: ${e}. Volte e abra esta tela de novo.`]);
    return false;
  });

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
    if (!arquivos.length) return;
    // Sem o Acervo na mão, toda foto pareceria peça nova.
    this.ocupado.set("Carregando o Acervo…");
    if (!(await this.carga)) return this.ocupado.set("");
    this.erros.set([]);
    this.aviso.set("");
    const usados = new Set(this.linhas().flatMap((l) => l.itens));
    const livres = this.itens().filter((i) => !usados.has(i.id)); // já escolhidos em outra foto da tela
    const novas: Linha[] = [];
    for (const [n, a] of arquivos.entries()) {
      this.ocupado.set(`Abrindo ${n + 1} de ${arquivos.length}…`);
      try {
        const foto = await lerFoto(a);
        novas.push({ arquivo: a.name, foto, itens: sugerirItens(a.name, this.itens()).filter((id) => livres.some((i) => i.id === id)), novo: null, erro: "" });
      } catch (e) {
        this.erros.update((l) => [...l, e instanceof Error ? e.message : String(e)]);
      }
    }
    const itens = semRepetir(novas, this.itens());
    this.linhas.update((l) => [...l, ...novas.map((x, i) => ({ ...x, itens: itens[i].length ? itens[i] : [0] }))]);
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
  cadastrar(l: Linha) {
    this.linhas.update((ls) => ls.map((x) => (x === l ? { ...x, novo: itemDoArquivo(x.arquivo, this.itens()), erro: "" } : x)));
  }
  cadastrarTodas() {
    this.linhas.update((ls) => ls.map((x) => (x.novo || x.itens.some(Boolean) ? x : { ...x, novo: itemDoArquivo(x.arquivo, this.itens()), erro: "" })));
  }
  usarExistente(l: Linha) {
    this.linhas.update((ls) => ls.map((x) => (x === l ? { ...x, novo: null, erro: "" } : x)));
  }
  remover(l: Linha) {
    this.linhas.update((ls) => ls.filter((x) => x !== l));
  }

  async gravar() {
    this.erros.set([]);
    this.aviso.set("");
    const vezes = new Map<number, number>();
    for (const l of this.linhas()) if (!l.novo) for (const id of l.itens) if (id) vezes.set(id, (vezes.get(id) ?? 0) + 1);
    const repetidos = [...vezes].filter(([, n]) => n > 1).map(([id]) => this.porId().get(id)!);
    if (repetidos.length) {
      this.erros.set(repetidos.map((i) => `${i.categoria} ${i.nome} ${i.modelo ?? ""} está em mais de uma foto. Deixe só em uma.`));
      return;
    }
    const ruins = this.linhas().filter(({ novo: n }) => n && (!n.categoria.trim() || !n.nome.trim() || !Number.isInteger(Number(n.qtd ?? 0)) || Number(n.qtd ?? 0) < 0));
    if (ruins.length) {
      this.erros.set(ruins.map((l) => `${l.arquivo}: informe categoria e nome, e a quantidade em número inteiro (ou vazia).`));
      return;
    }
    const conn = await db;
    const fila = this.linhas().filter((l) => l.novo || l.itens.some(Boolean));
    let feitas = 0;
    // Uma transação por foto: se a internet cair, o que já foi fica gravado e o resto continua na tela.
    for (const [n, l] of fila.entries()) {
      this.ocupado.set(`Gravando ${n + 1} de ${fila.length}…`);
      try {
        await conn.transacao<unknown>((tx) => (l.novo ? cadastrarComFoto(tx, l.novo, l.foto) : gravarFoto(tx, l.itens.filter(Boolean), l.foto)));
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
