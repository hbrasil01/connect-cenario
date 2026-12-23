import { Component, inject, signal } from "@angular/core";
import { Router, RouterLink, RouterLinkActive, RouterOutlet } from "@angular/router";
import { db, semConexao, usuario } from "./db";
import { LoginComponent } from "./login/login.component";
import { LogoCenarioComponent } from "./logo-cenario.component";
import { LogoConnectComponent } from "./logo-connect.component";

@Component({
  selector: "app-root",
  imports: [RouterOutlet, RouterLink, RouterLinkActive, LoginComponent, LogoCenarioComponent, LogoConnectComponent],
  templateUrl: "./app.component.html",
})
export class AppComponent {
  private router = inject(Router);
  semConexao = semConexao;
  usuario = usuario;

  sair() {
    usuario.set(null);
    this.router.navigate(["/"]); // ao entrar de novo, começa da tela inicial
  }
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
