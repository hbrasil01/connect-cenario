import { Component, signal } from "@angular/core";
import { RouterLink, RouterLinkActive, RouterOutlet } from "@angular/router";
import { db, semConexao } from "./db";

@Component({
  selector: "app-root",
  imports: [RouterOutlet, RouterLink, RouterLinkActive],
  templateUrl: "./app.component.html",
})
export class AppComponent {
  semConexao = semConexao;
  tentando = signal(false);
  voltou = signal(false);

  async tentarDeNovo() {
    this.tentando.set(true);
    try {
      await (await db).select("SELECT 1"); // se responder, o próprio db limpa semConexao
      // Com um formulário aberto, recarregar apagaria o que foi digitado: só avisa para salvar de novo.
      if (document.querySelector("main form")) this.voltou.set(true);
      else location.reload(); // listas que vieram vazias por falta de rede são buscadas de novo
    } catch {
      // continua sem conexão: o aviso fica
    } finally {
      this.tentando.set(false);
    }
  }
}
