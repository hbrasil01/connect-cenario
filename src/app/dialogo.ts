// Janelas de confirmação e aviso do próprio app.
// Não use confirm()/alert() do navegador: no Mac o WebView do Tauri não mostra essas janelas e
// confirm() devolve false na hora, então a ação é cancelada sem nenhum aviso.

function abrir(mensagem: string, botoes: { texto: string; classe: string; valor: boolean }[]): Promise<boolean> {
  return new Promise((resolve) => {
    const d = document.createElement("dialog");
    d.className = "dialogo";
    const p = document.createElement("p");
    p.id = "dialogo-mensagem";
    p.textContent = mensagem; // textContent: nomes de clientes nunca viram HTML
    d.setAttribute("aria-labelledby", p.id);
    const acoes = document.createElement("div");
    acoes.className = "acoes";
    for (const b of botoes) {
      const botao = document.createElement("button");
      botao.type = "button";
      botao.className = b.classe;
      botao.textContent = b.texto;
      botao.onclick = () => d.close(b.valor ? "sim" : "");
      acoes.append(botao);
    }
    d.append(p, acoes);
    // Esc também fecha, com returnValue vazio: conta como "Cancelar".
    d.onclose = () => {
      d.remove();
      resolve(d.returnValue === "sim");
    };
    document.body.append(d);
    d.showModal(); // o foco vai para o primeiro botão (Cancelar, na confirmação)
  });
}

/** Pergunta antes de uma ação. Devolve true só se a pessoa clicar no botão da ação. */
export function confirmar(mensagem: string, acao = "Excluir"): Promise<boolean> {
  return abrir(mensagem, [
    { texto: "Cancelar", classe: "secundario", valor: false },
    { texto: acao, classe: acao === "Excluir" ? "perigo" : "", valor: true },
  ]);
}

export async function avisar(mensagem: string): Promise<void> {
  await abrir(mensagem, [{ texto: "Ok", classe: "", valor: true }]);
}
