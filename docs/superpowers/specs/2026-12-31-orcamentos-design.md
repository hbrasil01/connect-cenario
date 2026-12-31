# Orçamentos: design

## Por quê
Hoje os orçamentos são montados à mão no Canva e os mesmos dados são digitados de novo na OS. As fotos do Canva são genéricas, e às vezes a validade ou o total ficam de fora. Queremos montar o orçamento no programa como se monta a OS: escolher o que o cliente pediu e as fotos ilustrativas entram sozinhas. Quem usa é a secretária; quem lê o PDF é o cliente ou a decoradora.

## Decidido pelo dono
- Usar o próprio programa, só em Mac (WKWebView, macOS 13+).
- Escolher itens "igual na OS", com fotos meramente ilustrativas.
- Aprovou o desenho: uma tela por festa com os quadros Cenário e Connect; um PDF por empresa, cada um com seu visual, total e sinal; botão "Aprovado: criar OS".

## Objetivos
1. Foto e preço sugerido por item do Acervo.
2. Montar o orçamento, gerar o PDF da Cenário e o da Connect.
3. Orçamento aprovado abre uma OS já preenchida.

## Fora do escopo
ChatGPT, envio por e-mail/WhatsApp, link on-line para o cliente, contrato, assinatura, controle de pagamento, versões do orçamento, Windows.

## Não pode acontecer
- Orçamento reservar material ou bloquear uma OS. Ele só informa o que está livre.
- Fotos deixarem o Acervo ou a OS mais lentos.
- Perder dados existentes: a mudança no banco só acrescenta tabelas e colunas, e a versão antiga do programa continua funcionando.
- Nome de cliente, orçamento real, token ou telefone particular irem para o repositório, que é público.

## Caminhos considerados
- **Fotos no banco Turso (escolhido):** a secretária troca pelo programa e aparece em todos os Macs. Exige reduzir as fotos.
- Fotos dentro do instalador: cada foto nova pediria outro .dmg.
- Serviço de arquivos separado: mais uma conta e senha, sem necessidade para ~70 fotos.
- **PDF pela impressão do Mac (escolhido):** a folha da OS já funciona assim. Biblioteca de PDF em JavaScript duplicaria o layout e pesaria o app.

## Banco (migration 009)
- `fotos (id, jpeg TEXT base64)`: separada para nenhuma lista carregar imagem sem querer.
- `equipamentos`: `foto_id`, `preco_centavos` (sugerido, por unidade; vazio = sem sugestão).
- `pacotes (id, nome, descricao, preco_centavos, foto_id)`: blocos prontos da Connect.
- `orcamentos (id, cliente, contato, local, data_evento, validade_dias, frete_centavos, obs, os_id, criado_em)`.
- `orcamento_empresas (orcamento_id, empresa, status, enviado_em, sinal_pct)`: cada empresa tem sua situação, porque o cliente pode aprovar uma hoje e a outra depois. Status: rascunho, enviado, aprovado, recusado.
- `empresas (empresa, condicoes, contatos)`: textos do rodapé do PDF, editáveis no programa. Os contatos ficam só no banco, nunca no repositório.
- `orcamento_linhas (id, orcamento_id, empresa, ordem, equipamento_id, pacote_id, titulo, descricao, qtd, valor_centavos, foto_id)`. Título, descrição e valor são cópia: mudar o cadastro não muda orçamento já feito.
- `src/app/migracao.ts` hoje só aplica a 008; passa a aplicar a 008 e a 009, cada uma tudo-ou-nada e tolerando outro Mac aplicando ao mesmo tempo.
- Valor da linha é o total da linha (como nos orçamentos atuais). Ao escolher o item: sugerido x quantidade. Mudar a quantidade recalcula, a não ser que o valor tenha sido digitado à mão.
- Excluir um item do Acervo ou pacote: a linha do orçamento permanece com o texto e a foto; só perde o vínculo. Uma foto só é apagada quando nada mais aponta para ela.
- Valor vazio é diferente de zero. A linha pode ser marcada `incluso` (sai "incluso" no PDF e soma zero). Linha sem valor e sem "incluso" impede gerar o PDF, com aviso de qual é: evita mandar total menor que o real.
- Sinal: porcentagem inteira sobre o total da empresa; na Cenário o total inclui o frete.
- `orcamentos` e `pacotes` entram no histórico de quem criou, alterou ou excluiu.

## Fotos
- No cadastro do item e do pacote: escolher, trocar e tirar a foto. O app reduz para no máximo 1000 px no lado maior, JPEG, cerca de 150 KB.
- As listas buscam fotos só do que está visível ou escolhido e guardam em memória.
- Primeira carga: tela "Importar fotos" no Acervo. Aceita vários arquivos, sugere o item pelo nome do arquivo e só grava o que a pessoa confirmar. Recortar o catálogo (cerca de 70 fotos) faz parte da entrega 1: arquivos com o nome do item no catálogo, entregues ao dono em um .zip fora do repositório. Os nomes reais do Acervo não são conhecidos por quem constrói; por isso a pessoa confirma cada ligação.

## Telas
- **Menu:** "Orçamentos" acima de "Ordens de serviço".
- **Lista:** nº, data, cliente, local, total, status; busca; novo, abrir, excluir. Mostra a situação de cada empresa. A validade conta do último envio (`enviado_em`); passada, mostra "vencido" (calculado, não gravado).
- **Orçamento:** cliente, contato, local (mesmas sugestões da OS), data, validade (padrão 7 dias). Quadro Cenário: itens do Acervo, frete/montagem/desmontagem, sinal (padrão 50%). Quadro Connect: pacotes prontos, sinal (padrão 30%). Qualquer quadro aceita item do Acervo, pacote ou linha livre. Título, descrição e valor editáveis; ordem alterável. Total por empresa e geral.
- **Disponibilidade:** com a data preenchida, usa a mesma consulta da OS para mostrar quantos estão livres. Pedir mais do que há livre avisa e deixa salvar.
- **Sair sem salvar:** mesma pergunta da OS, sem rascunho local (o próprio orçamento já tem status rascunho): salvar, sair sem salvar, continuar.
- **Pacotes:** cadastro acessível pelo quadro Connect. Já vêm som, iluminação de pista, painel de LED, iluminação decorativa, palco, gerador e DJ, com textos baseados nos atuais e sem preço.

## PDF
- Uma folha A4 em pé por empresa, várias páginas se preciso. Cenário: fundo escuro marrom e dourado, no estilo do catálogo. Connect: azul-noite. Cliente, data, local, itens com foto, título, descrição e valor, frete, total, valor do sinal, validade, condições, "Fotos meramente ilustrativas", contatos.
- Condições iniciais (iguais às atuais): "Esse orçamento não representa uma reserva de data. A disponibilidade poderá ser alterada a qualquer momento. Reserva de data mediante pagamento de sinal e assinatura do contrato." / "Restante: em até 07 dias antes do evento." Sinal e validade são impressos a partir dos campos. Contatos em branco no primeiro uso: o programa pede para preencher antes do primeiro PDF.
- Quadro sem linhas não gera PDF. Linha sem foto sai sem espaço vazio.
- O comando `imprimir_mac` usa margem fixa de 10 mm; ganha uma opção de margem zero para o fundo cobrir a folha, com o respiro no próprio layout. O fundo precisa de `print-color-adjust: exact`. Nenhum item é cortado entre páginas; o total fica junto do último item. Usar blocos, não tabelas (WebKit ignora `break-inside` em tabelas).
- O nome sugerido do arquivo é `AAAA-MM-DD Cliente - Empresa`.
- Gerar o PDF exige orçamento salvo, com cliente e data. Depois de gerar, o app pergunta se marca como "enviado".

## Aprovado: criar OS
- Se os dois quadros têm linhas, pergunta o que foi aprovado: Cenário, Connect ou os dois.
- Abre a OS nova preenchida: cliente, contato, local, data, itens do Acervo com quantidade (iguais somados) e, em Observações, os títulos dos pacotes e linhas livres. Valores não vão para a OS. O material dos pacotes é escolhido na OS.
- Salvar a OS segue as regras atuais, inclusive o bloqueio por falta de material. Na mesma gravação as empresas escolhidas viram "aprovado" e o orçamento guarda o nº da OS. Desistir da OS não muda o orçamento.
- Com OS criada, mostra "Abrir OS nº X". Se a outra empresa for aprovada depois, "Adicionar à OS nº X" abre a mesma OS com os itens dela somados, para conferir e salvar. Se a OS for excluída, volta a poder criar.

## Testes
Cálculos (total, sinal, sugestão de preço, vencido), migration em banco novo e existente, exclusão de item com linha de orçamento, criação da OS e dois Macs ao mesmo tempo em testes automáticos; fluxo completo no navegador; PDFs com 1, 8 e 40 itens em Chromium e WebKitGTK. Conferência final em um Mac real pelo dono.

## Entregas
1. Fotos e preço no Acervo, importação. 2. Pacotes, orçamentos e PDFs. 3. Aprovado vira OS. Um pull request por entrega; um .dmg no fim.

## Fica a critério de quem constrói
Nomes internos, organização dos componentes, detalhes visuais coerentes com o programa e com o desenho aprovado.
