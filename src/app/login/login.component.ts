import { Component, signal } from "@angular/core";
import { FormsModule } from "@angular/forms";
import { db, prepararBanco, usuario } from "../db";
import { LogoCenarioComponent } from "../logo-cenario.component";
import { LogoConnectComponent } from "../logo-connect.component";
import { conferirSenha, gerarHash, problemaSenha } from "../senha";

const ULTIMO_LOGIN = "ultimoLogin"; // só o nome de login, para já vir preenchido; nunca a senha

@Component({
  selector: "app-login",
  imports: [FormsModule, LogoCenarioComponent, LogoConnectComponent],
  templateUrl: "./login.component.html",
})
export class LoginComponent {
  carregando = signal(true);
  primeiroAcesso = signal(false); // nenhum usuário cadastrado ainda
  entrando = signal(false);
  erro = signal("");

  login = localStorage.getItem(ULTIMO_LOGIN) ?? "";
  senha = "";
  nome = "";
  confirmar = "";

  constructor() {
    this.verificar();
  }

  async verificar() {
    this.carregando.set(true);
    this.erro.set("");
    try {
      await prepararBanco();
      const conn = await db;
      const [{ n }] = await conn.select<{ n: number }[]>("SELECT COUNT(*) AS n FROM usuarios");
      this.primeiroAcesso.set(n === 0);
    } catch (e) {
      this.erro.set(`Não foi possível falar com o banco de dados. Verifique a internet. (${e})`);
    } finally {
      this.carregando.set(false);
    }
  }

  async entrar() {
    this.erro.set("");
    if (!this.login.trim() || !this.senha) {
      this.erro.set("Informe login e senha.");
      return;
    }
    this.entrando.set(true);
    try {
      await prepararBanco(); // caso a tela tenha aberto sem internet
      const conn = await db;
      const [u] = await conn.select<{ id: number; nome: string; login: string; senha_hash: string; salt: string; agenda_rafael: number }[]>(
        "SELECT id, nome, login, senha_hash, salt, agenda_rafael FROM usuarios WHERE login = $1",
        [this.login.trim()],
      );
      // Mesma mensagem para login inexistente e senha errada: não revela quais logins existem.
      if (!u || !(await conferirSenha(this.senha, u.salt, u.senha_hash))) {
        await new Promise((r) => setTimeout(r, 1500)); // atrasa quem tenta adivinhar senhas em sequência
        this.erro.set("Login ou senha incorretos.");
        return;
      }
      localStorage.setItem(ULTIMO_LOGIN, u.login);
      usuario.set({ id: u.id, nome: u.nome, login: u.login, agendaRafael: !!u.agenda_rafael });
    } catch (e) {
      this.erro.set(`Não foi possível entrar: ${e}`);
    } finally {
      this.senha = "";
      this.entrando.set(false);
    }
  }

  async criarPrimeiro() {
    this.erro.set("");
    const nome = this.nome.trim();
    const login = this.login.trim();
    if (!nome || !login) return this.erro.set("Informe nome e login.");
    const p = problemaSenha(this.senha);
    if (p) return this.erro.set(p);
    if (this.senha !== this.confirmar) return this.erro.set("As senhas não conferem.");
    this.entrando.set(true);
    try {
      const conn = await db;
      // Confere de novo dentro da transação: dois PCs no primeiro acesso não criam dois "primeiros".
      const criado = await conn.transacao(async (tx) => {
        const [{ n }] = await tx.select<{ n: number }[]>("SELECT COUNT(*) AS n FROM usuarios");
        if (n > 0) return null;
        const { salt, hash } = await gerarHash(this.senha);
        const r = await tx.execute("INSERT INTO usuarios (nome, login, senha_hash, salt) VALUES ($1, $2, $3, $4)", [nome, login, hash, salt]);
        return r.lastInsertId;
      });
      if (criado === null) {
        this.erro.set("Já existe usuário cadastrado. Entre com seu login.");
        this.primeiroAcesso.set(false);
        return;
      }
      localStorage.setItem(ULTIMO_LOGIN, login);
      usuario.set({ id: criado, nome, login, agendaRafael: false });
    } catch (e) {
      this.erro.set(`Não foi possível criar o usuário: ${e}`);
    } finally {
      this.senha = "";
      this.confirmar = "";
      this.entrando.set(false);
    }
  }
}
