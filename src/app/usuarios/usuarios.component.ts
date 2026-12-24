import { Component, signal } from "@angular/core";
import { FormsModule } from "@angular/forms";
import { db, usuario } from "../db";
import { avisar, confirmar } from "../dialogo";
import { gerarHash, problemaSenha } from "../senha";

interface Usuario { id: number; nome: string; login: string; criado_em: string; agenda_rafael: number }
interface Form { id: number; nome: string; login: string; senha: string; confirmar: string; agendaRafael: boolean } // id 0 = novo

@Component({
  selector: "app-usuarios",
  imports: [FormsModule],
  templateUrl: "./usuarios.component.html",
})
export class UsuariosComponent {
  eu = usuario;
  lista = signal<Usuario[]>([]);
  editando = signal<Form | null>(null);
  erro = signal("");

  constructor() {
    this.carregar();
  }

  async carregar() {
    const conn = await db;
    this.lista.set(await conn.select<Usuario[]>("SELECT id, nome, login, criado_em, agenda_rafael FROM usuarios ORDER BY nome"));
  }

  novo() {
    this.erro.set("");
    this.editando.set({ id: 0, nome: "", login: "", senha: "", confirmar: "", agendaRafael: false });
  }

  editar(u: Usuario) {
    this.erro.set("");
    this.editando.set({ id: u.id, nome: u.nome, login: u.login, senha: "", confirmar: "", agendaRafael: !!u.agenda_rafael });
  }

  async salvar() {
    const f = this.editando()!;
    const nome = f.nome.trim();
    const login = f.login.trim();
    if (!nome || !login) return this.erro.set("Informe nome e login.");
    // Ao editar, senha em branco = mantém a atual.
    const trocarSenha = !f.id || f.senha !== "";
    if (trocarSenha) {
      const p = problemaSenha(f.senha);
      if (p) return this.erro.set(p);
      if (f.senha !== f.confirmar) return this.erro.set("As senhas não conferem.");
    }
    const agenda = f.agendaRafael ? 1 : 0;
    try {
      const conn = await db;
      if (!f.id) {
        const { salt, hash } = await gerarHash(f.senha);
        await conn.execute("INSERT INTO usuarios (nome, login, senha_hash, salt, agenda_rafael) VALUES ($1, $2, $3, $4, $5)", [nome, login, hash, salt, agenda]);
      } else if (trocarSenha) {
        const { salt, hash } = await gerarHash(f.senha);
        await conn.execute("UPDATE usuarios SET nome = $1, login = $2, senha_hash = $3, salt = $4, agenda_rafael = $5 WHERE id = $6", [nome, login, hash, salt, agenda, f.id]);
      } else {
        await conn.execute("UPDATE usuarios SET nome = $1, login = $2, agenda_rafael = $3 WHERE id = $4", [nome, login, agenda, f.id]);
      }
      if (f.id === this.eu()?.id) this.eu.set({ id: f.id, nome, login, agendaRafael: f.agendaRafael }); // nome novo já vale no histórico
      this.editando.set(null);
      await this.carregar();
    } catch (e) {
      this.erro.set(String(e).includes("UNIQUE") ? "Esse login já existe." : `Erro ao salvar: ${e}`);
    } finally {
      f.senha = "";
      f.confirmar = "";
    }
  }

  async excluir(u: Usuario) {
    if (u.id === this.eu()?.id) return avisar("Você não pode excluir o usuário com que está logado.");
    if (!(await confirmar(`Excluir o usuário ${u.nome}? O histórico do que ele fez continua guardado.`))) return;
    try {
      const conn = await db;
      await conn.execute("DELETE FROM usuarios WHERE id = $1", [u.id]);
      await this.carregar();
    } catch (e) {
      await avisar(`Erro ao excluir: ${e}`);
    }
  }
}
