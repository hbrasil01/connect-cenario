import { Component, computed, input, output, signal } from "@angular/core";
import { FormsModule } from "@angular/forms";
import { normalizar } from "./db";
import { carregarMinis, minis } from "./fotos/fotos";

export interface Opcao {
  chave: string;
  categoria: string;
  texto: string;
  livre: number | null; // null = não se sabe (sem data) ou não se aplica
  nota?: string; // ex.: em qual OS o item está
  foto_id?: number | null;
}

/**
 * Campo de seleção com caixinhas: abre a lista ali mesmo e cada marca vale na hora (quem usa inclui ou tira o item).
 * A lista empurra o conteúdo em vez de flutuar, porque o cartão corta o que passa da borda.
 */
@Component({
  selector: "app-seletor-itens",
  imports: [FormsModule],
  templateUrl: "./seletor-itens.component.html",
  host: { "(keydown.escape)": "aberto.set(false)" },
})
export class SeletorItensComponent {
  opcoes = input.required<Opcao[]>();
  /** Quantidade já escolhida; undefined = não está marcado. Tem que ler um signal, para a lista acompanhar a tela. */
  qtdDe = input.required<(chave: string) => number | null | undefined>();
  limitar = input(false); // true = não deixa marcar o que não está livre (OS); false = só avisa (orçamento)
  comFoto = input(false);
  bloqueio = input(""); // motivo para não abrir ainda
  marcar = output<{ chave: string; sim: boolean }>();
  quantidade = output<{ chave: string; qtd: number }>();

  minis = minis;
  aberto = signal(false);
  busca = signal("");
  categoria = signal("");
  so = signal(false); // mostrar só os marcados

  categorias = computed(() => [...new Set(this.opcoes().map((o) => o.categoria))]);
  marcados = computed(() => this.opcoes().filter((o) => this.marcado(o)).length);
  filtradas = computed(() => {
    const partes = normalizar(this.busca()).split(/\s+/).filter(Boolean); // "cupula verde" acha em qualquer ordem
    return this.opcoes().filter((o) =>
      (!this.categoria() || o.categoria === this.categoria()) &&
      (!this.so() || this.marcado(o)) &&
      partes.every((p) => normalizar(`${o.categoria} ${o.texto}`).includes(p)));
  });

  alternar() {
    this.aberto.update((a) => !a);
    if (this.aberto() && this.comFoto()) carregarMinis(this.opcoes().map((o) => o.foto_id ?? null)).catch(() => {});
  }

  marcado(o: Opcao) {
    return this.qtdDe()(o.chave) !== undefined;
  }
  indisponivel(o: Opcao) {
    return this.limitar() && !this.marcado(o) && !(o.livre! > 0);
  }
  passou(o: Opcao) {
    return o.livre !== null && Number(this.qtdDe()(o.chave) ?? 0) > o.livre;
  }
}
