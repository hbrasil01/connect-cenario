// Janelas de confirmação e aviso do próprio app.
// Não use confirm()/alert() do navegador: no Mac o WebView do Tauri não mostra essas janelas e
// confirm() devolve false na hora, então a ação é cancelada sem nenhum aviso.

function abrir(mensagem: string, botoes: { texto: string; classe: string; valor: string }[]): Promise<string> {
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
      botao.onclick = () => d.close(b.valor);
      acoes.append(botao);
    }
    d.append(p, acoes);
    // Esc também fecha, com returnValue vazio: conta como "Cancelar".
    d.onclose = () => {
      d.remove();
      resolve(d.returnValue);
    };
    document.body.append(d);
    d.showModal(); // o foco vai para o primeiro botão (Cancelar, na confirmação)
  });
}

/** Pergunta antes de uma ação. Devolve true só se a pessoa clicar no botão da ação. */
export async function confirmar(mensagem: string, acao = "Excluir"): Promise<boolean> {
  const r = await abrir(mensagem, [
    { texto: "Cancelar", classe: "secundario", valor: "" },
    { texto: acao, classe: acao === "Excluir" ? "perigo" : "", valor: "sim" },
  ]);
  return r === "sim";
}

export async function avisar(mensagem: string): Promise<void> {
  await abrir(mensagem, [{ texto: "Ok", classe: "", valor: "sim" }]);
}

/** Ao sair de uma OS com alterações não salvas. Esc = continuar na OS. */
export async function perguntarRascunho(): Promise<"ficar" | "descartar" | "guardar"> {
  const r = await abrir(
    "Esta OS tem alterações que ainda não foram salvas.\n\nQuer guardar um rascunho para continuar depois? Ele fica só neste computador e ainda não reserva material, DJ, veículo nem equipe.",
    [
      { texto: "Continuar na OS", classe: "secundario", valor: "" },
      { texto: "Sair sem salvar", classe: "perigo", valor: "descartar" },
      { texto: "Guardar rascunho", classe: "", valor: "guardar" },
    ],
  );
  return r === "guardar" || r === "descartar" ? r : "ficar";
}

/** O que foi aprovado: devolve os valores escolhidos; [] = desistiu. */
export async function perguntarAprovado<T extends string>(opcoes: { id: T; nome: string }[]): Promise<T[]> {
  const r = await abrir("O que o cliente aprovou?", [
    { texto: "Cancelar", classe: "secundario", valor: "" },
    ...opcoes.map((o) => ({ texto: `Só ${o.nome}`, classe: "secundario", valor: o.id as string })),
    { texto: "Os dois", classe: "", valor: "todos" },
  ]);
  return opcoes.filter((o) => r === "todos" || r === o.id).map((o) => o.id);
}

/** Ao sair de um orçamento com alterações não salvas. Esc = continuar nele. */
export async function perguntarSalvar(): Promise<"ficar" | "descartar" | "salvar"> {
  const r = await abrir("Este orçamento tem alterações que ainda não foram salvas.", [
    { texto: "Continuar no orçamento", classe: "secundario", valor: "" },
    { texto: "Sair sem salvar", classe: "perigo", valor: "descartar" },
    { texto: "Salvar e sair", classe: "", valor: "salvar" },
  ]);
  return r === "salvar" || r === "descartar" ? r : "ficar";
}
