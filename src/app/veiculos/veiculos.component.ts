import { Component, computed, signal } from "@angular/core";
import { FormsModule } from "@angular/forms";
import { db, emUso, normalizar } from "../db";
import { avisar, confirmar } from "../dialogo";

interface Veiculo {
  id: number; // 0 = ainda não salvo
  modelo: string;
  placa: string | null;
}

@Component({
  selector: "app-veiculos",
  imports: [FormsModule],
  templateUrl: "./veiculos.component.html",
})
export class VeiculosComponent {
  veiculos = signal<Veiculo[]>([]);
  busca = signal("");
  filtrados = computed(() => {
    const b = normalizar(this.busca());
    return this.veiculos().filter((v) => normalizar(`${v.modelo} ${v.placa ?? ""}`).includes(b));
  });
  editando = signal<Veiculo | null>(null);
  erro = signal("");

  constructor() {
    this.carregar();
  }

  async carregar() {
    const conn = await db;
    this.veiculos.set(await conn.select<Veiculo[]>("SELECT id, modelo, placa FROM veiculos ORDER BY modelo"));
  }

  novo() {
    this.erro.set("");
    this.editando.set({ id: 0, modelo: "", placa: "" });
  }

  editar(v: Veiculo) {
    this.erro.set("");
    this.editando.set({ ...v });
  }

  async salvar() {
    const v = this.editando()!;
    const modelo = v.modelo.trim();
    const placa = v.placa?.trim().toUpperCase() || null;
    if (!modelo) {
      this.erro.set("Informe o modelo.");
      return;
    }
    try {
      const conn = await db;
      if (v.id) {
        await conn.execute("UPDATE veiculos SET modelo = $1, placa = $2 WHERE id = $3", [modelo, placa, v.id]);
      } else {
        await conn.execute("INSERT INTO veiculos (modelo, placa) VALUES ($1, $2)", [modelo, placa]);
      }
      this.editando.set(null);
      await this.carregar();
    } catch (e) {
      this.erro.set(String(e).includes("UNIQUE") ? "Já existe um veículo com essa placa." : `Erro ao salvar: ${e}`);
    }
  }

  async excluir(v: Veiculo) {
    if (!(await confirmar(`Excluir ${v.modelo} ${v.placa ?? ""}?`))) return;
    try {
      const conn = await db;
      // Conferência e exclusão na mesma transação: ninguém usa o cadastro entre uma e outra.
      const emUsoPor = await conn.transacao(async (tx) => {
        if (await emUso(tx, "os_veiculos", "veiculo_id", v.id)) return "Este veículo está em uma OS e não pode ser excluído.";
        await tx.execute("DELETE FROM veiculos WHERE id = $1", [v.id]);
        return "";
      });
      if (emUsoPor) {
        await avisar(emUsoPor);
        return;
      }
      await this.carregar();
    } catch (e) {
      await avisar(`Erro ao excluir: ${e}`);
    }
  }
}
