import { Component, computed, input, model, output, signal } from "@angular/core";
import { enderecoFoto, lerFoto, minis } from "./fotos";
import type { Foto } from "./fotos-regras";

/** Escolher, trocar ou tirar a foto num formulário. Nada é gravado aqui: quem usa grava `nova` ao salvar. */
@Component({
  selector: "app-foto-campo",
  template: `
    <div class="foto-form">
      @if (endereco(); as f) {
        <img class="foto-item" [src]="f" alt="Foto escolhida" />
      } @else {
        <span class="foto-item sem-foto">Sem foto</span>
      }
      <button type="button" class="secundario" [disabled]="lendo()" (click)="arquivo.click()">
        {{ lendo() ? "Abrindo…" : endereco() ? "Trocar foto" : "Escolher foto" }}
      </button>
      <input #arquivo type="file" accept="image/*" hidden aria-label="Escolher foto" (change)="escolher(arquivo)" />
      @if (endereco()) {
        <button type="button" class="secundario" (click)="nova.set(null)">Tirar foto</button>
      }
      <span class="aviso">Ilustrativa, para o orçamento.</span>
    </div>
  `,
})
export class FotoCampoComponent {
  fotoId = input<number | null>(null); // a que está gravada
  nova = model<Foto | null | undefined>(undefined); // undefined = não mexeu; null = tirar; Foto = trocar
  erro = output<string>();
  lendo = signal(false);

  endereco = computed(() => {
    const nova = this.nova();
    if (nova !== undefined) return nova ? enderecoFoto(nova.mini) : "";
    return minis().get(this.fotoId() ?? 0) ?? "";
  });

  async escolher(campo: HTMLInputElement) {
    const arquivo = campo.files?.[0];
    campo.value = ""; // permite escolher o mesmo arquivo de novo
    if (!arquivo) return;
    this.erro.emit("");
    this.lendo.set(true);
    try {
      this.nova.set(await lerFoto(arquivo));
    } catch (e) {
      this.erro.emit(e instanceof Error ? e.message : String(e));
    } finally {
      this.lendo.set(false);
    }
  }
}
