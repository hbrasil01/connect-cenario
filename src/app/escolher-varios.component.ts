import { Component, computed, ElementRef, input, output, signal, viewChild } from "@angular/core";
import { FormsModule } from "@angular/forms";
import { normalizar } from "./db";
import { carregarMinis, minis } from "./fotos/fotos";

export interface Opcao {
  chave: string;
  categoria: string;
  texto: string;
  livre: number | null; // null = não se sabe (sem data) ou não se aplica
  foto_id?: number | null;
}
export interface Escolha { chave: string; qtd: number }

/**
 * Janela para marcar vários materiais de uma vez, com a quantidade de cada um. Usada na OS e no orçamento.
 * Colocar FORA do <form> da tela: Enter na busca não pode salvar a OS.
 */
@Component({
  selector: "app-escolher-varios",
  imports: [FormsModule],
  templateUrl: "./escolher-varios.component.html",
})
export class EscolherVariosComponent {
  opcoes = signal<Opcao[]>([]);
  limitar = input(false); // true = não deixa passar do que está livre (OS); false = só avisa (orçamento)
  comFoto = input(false);
  escolhidos = output<Escolha[]>();

  minis = minis;
  busca = signal("");
  categoria = signal("");
  so = signal(false); // mostrar só os marcados
  marcados = signal(new Map<string, number | null>()); // chave -> quantidade digitada
  private janela = viewChild.required<ElementRef<HTMLDialogElement>>("janela");

  categorias = computed(() => [...new Set(this.opcoes().map((o) => o.categoria))]);
  filtradas = computed(() => {
    const partes = normalizar(this.busca()).split(/\s+/).filter(Boolean); // "cupula verde" acha em qualquer ordem
    return this.opcoes().filter((o) =>
      (!this.categoria() || o.categoria === this.categoria()) &&
      (!this.so() || this.marcados().has(o.chave)) &&
      partes.every((p) => normalizar(`${o.categoria} ${o.texto}`).includes(p)));
  });
  problemas = computed(() => this.opcoes().filter((o) => this.marcados().has(o.chave) && !this.vale(o)));

  abrir(opcoes: Opcao[]) {
    this.opcoes.set(opcoes);
    this.busca.set("");
    this.categoria.set("");
    this.so.set(false);
    this.marcados.set(new Map());
    if (this.comFoto()) carregarMinis(opcoes.map((o) => o.foto_id ?? null)).catch(() => {});
    this.janela().nativeElement.showModal();
  }
  fechar() {
    this.janela().nativeElement.close();
  }

  indisponivel(o: Opcao) {
    return this.limitar() && !(o.livre! > 0);
  }
  private vale(o: Opcao) {
    const q = Number(this.marcados().get(o.chave));
    return Number.isInteger(q) && q >= 1 && (!this.limitar() || q <= (o.livre ?? 0));
  }
  passou(o: Opcao) {
    return o.livre !== null && Number(this.marcados().get(o.chave) ?? 0) > o.livre;
  }

  marcar(o: Opcao, sim: boolean) {
    this.marcados.update((m) => {
      const n = new Map(m);
      if (sim) n.set(o.chave, 1);
      else n.delete(o.chave);
      return n;
    });
  }
  mudarQtd(o: Opcao, qtd: number | null) {
    this.marcados.update((m) => new Map(m).set(o.chave, qtd));
  }

  adicionar() {
    if (!this.marcados().size || this.problemas().length) return;
    // Na ordem da lista, não na ordem em que foram marcados.
    this.escolhidos.emit(this.opcoes().filter((o) => this.marcados().has(o.chave)).map((o) => ({ chave: o.chave, qtd: Number(this.marcados().get(o.chave)) })));
    this.fechar();
  }
}
