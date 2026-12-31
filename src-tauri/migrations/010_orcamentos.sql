-- Orçamentos: uma festa, com a parte da Cenário e a da Connect. Não reserva material nem bloqueia OS.
CREATE TABLE pacotes (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  nome            TEXT NOT NULL,
  descricao       TEXT,
  preco_centavos  INTEGER CHECK (preco_centavos >= 0), -- sugerido; vazio = sem sugestão
  foto_id         INTEGER
);
CREATE TABLE orcamentos (
  id              INTEGER PRIMARY KEY AUTOINCREMENT, -- o número vai para o cliente: nunca se repete
  cliente         TEXT NOT NULL,
  contato         TEXT,
  local           TEXT,
  data_evento     TEXT,
  validade_dias   INTEGER NOT NULL DEFAULT 7 CHECK (validade_dias > 0),
  frete_centavos  INTEGER CHECK (frete_centavos >= 0), -- só Cenário
  obs             TEXT, -- interna, não sai no PDF
  os_id           INTEGER REFERENCES os (id) ON DELETE SET NULL,
  criado_em       TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
-- Cada empresa tem sua situação: o cliente pode aprovar uma hoje e a outra depois.
CREATE TABLE orcamento_empresas (
  orcamento_id  INTEGER NOT NULL REFERENCES orcamentos (id) ON DELETE CASCADE,
  empresa       TEXT NOT NULL CHECK (empresa IN ('cenario', 'connect')),
  status        TEXT NOT NULL DEFAULT 'rascunho' CHECK (status IN ('rascunho', 'enviado', 'aprovado', 'recusado')),
  enviado_em    TEXT, -- AAAA-MM-DD do último envio: a validade conta daqui
  sinal_pct     INTEGER NOT NULL CHECK (sinal_pct BETWEEN 0 AND 100),
  PRIMARY KEY (orcamento_id, empresa)
);
-- Título, descrição, valor e foto são cópia: mudar o cadastro não muda orçamento já feito.
CREATE TABLE orcamento_linhas (
  id              INTEGER PRIMARY KEY,
  orcamento_id    INTEGER NOT NULL REFERENCES orcamentos (id) ON DELETE CASCADE,
  empresa         TEXT NOT NULL CHECK (empresa IN ('cenario', 'connect')),
  ordem           INTEGER NOT NULL,
  equipamento_id  INTEGER REFERENCES equipamentos (id) ON DELETE SET NULL,
  pacote_id       INTEGER REFERENCES pacotes (id) ON DELETE SET NULL,
  titulo          TEXT NOT NULL,
  descricao       TEXT,
  qtd             INTEGER NOT NULL DEFAULT 1 CHECK (qtd > 0),
  valor_centavos  INTEGER CHECK (valor_centavos >= 0), -- total da linha; vazio = falta preencher
  incluso         INTEGER NOT NULL DEFAULT 0,
  foto_id         INTEGER
);
CREATE INDEX idx_orcamento_linhas ON orcamento_linhas (orcamento_id);
-- Textos do rodapé do PDF. Os contatos são preenchidos no programa, nunca aqui: o repositório é público.
CREATE TABLE empresas (
  empresa    TEXT PRIMARY KEY CHECK (empresa IN ('cenario', 'connect')),
  condicoes  TEXT NOT NULL,
  contatos   TEXT NOT NULL DEFAULT ''
);
INSERT INTO empresas (empresa, condicoes)
SELECT e, 'Restante: em até 07 dias antes do evento.' || char(10) || 'Esse orçamento não representa uma reserva de data. A disponibilidade poderá ser alterada a qualquer momento. Reserva de data mediante pagamento de sinal e assinatura do contrato.'
FROM (SELECT 'cenario' AS e UNION ALL SELECT 'connect');
INSERT INTO pacotes (nome, descricao) VALUES
  ('Som', 'Sistema de som dimensionado para o público e o local, kit DJ (CDJs e mixer), 1 microfone sem fio e técnico de som durante todo o evento. Não inclui suporte para músicos ou banda.'),
  ('Iluminação de pista', '4 moving heads, 8 refletores par LED, máquina de fumaça haze, mesa de iluminação e técnico de luz durante todo o evento.'),
  ('Painel de LED', 'Painel de LED P4 de 4x2 m, painel de 2x1 m para a mesa do DJ e operador de vídeo.'),
  ('Iluminação decorativa', 'Refletores diversos, módulos de potência, dimmer, cabeamento, filtros coloridos e técnicos de luz durante todo o evento.'),
  ('Palco para DJ', 'Palco de 3x2 m com acabamento em carpete preto.'),
  ('Gerador 75 kVA', 'Gerador silencioso, trifásico 220 V / 110 V, com operador, cabeamento e combustível inclusos. 12 horas.'),
  ('DJ', 'Até 7 horas consecutivas. Curadoria musical personalizada, consultoria artística e reuniões de alinhamento antes do evento.');
