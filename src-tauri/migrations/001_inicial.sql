-- Valores em dinheiro ficam em centavos (INTEGER) para evitar erro de arredondamento.

CREATE TABLE equipamentos (
  id         INTEGER PRIMARY KEY,
  categoria  TEXT NOT NULL,
  nome       TEXT NOT NULL,
  modelo     TEXT,
  cor        TEXT,
  tamanho    TEXT,
  material   TEXT,
  qtd_total  INTEGER NOT NULL DEFAULT 0 CHECK (qtd_total >= 0),
  obs        TEXT
);

CREATE TABLE veiculos (
  id      INTEGER PRIMARY KEY,
  modelo  TEXT NOT NULL,
  placa   TEXT UNIQUE
);

CREATE TABLE pessoas (
  id                    INTEGER PRIMARY KEY,
  nome                  TEXT NOT NULL,
  telefone              TEXT,
  tipo                  TEXT NOT NULL CHECK (tipo IN ('fixo', 'freelancer')),
  valor_padrao_centavos INTEGER CHECK (valor_padrao_centavos >= 0)
);

CREATE TABLE os (
  id               INTEGER PRIMARY KEY,
  cliente          TEXT NOT NULL,
  contato          TEXT,
  local            TEXT,
  data_evento      TEXT NOT NULL,  -- AAAA-MM-DD
  hora_saida       TEXT,           -- HH:MM
  hora_montagem    TEXT,
  hora_evento      TEXT,
  retorno_previsto TEXT,           -- AAAA-MM-DD HH:MM
  status           TEXT NOT NULL DEFAULT 'aberta' CHECK (status IN ('aberta', 'saiu', 'voltou')),
  obs              TEXT,
  criada_em        TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX os_data_evento ON os (data_evento);

CREATE TABLE os_itens (
  os_id           INTEGER NOT NULL REFERENCES os (id) ON DELETE CASCADE,
  equipamento_id  INTEGER NOT NULL REFERENCES equipamentos (id),
  qtd             INTEGER NOT NULL CHECK (qtd > 0),
  qtd_retornada   INTEGER CHECK (qtd_retornada >= 0),
  avaria          TEXT,
  PRIMARY KEY (os_id, equipamento_id)
);
CREATE INDEX os_itens_equipamento ON os_itens (equipamento_id);

CREATE TABLE os_veiculos (
  os_id         INTEGER NOT NULL REFERENCES os (id) ON DELETE CASCADE,
  veiculo_id    INTEGER NOT NULL REFERENCES veiculos (id),
  motorista_id  INTEGER REFERENCES pessoas (id),
  PRIMARY KEY (os_id, veiculo_id)
);

CREATE TABLE os_equipe (
  os_id              INTEGER NOT NULL REFERENCES os (id) ON DELETE CASCADE,
  pessoa_id          INTEGER NOT NULL REFERENCES pessoas (id),
  funcao             TEXT,
  valor_pago_centavos INTEGER CHECK (valor_pago_centavos >= 0),
  pago               INTEGER NOT NULL DEFAULT 0 CHECK (pago IN (0, 1)),
  PRIMARY KEY (os_id, pessoa_id)
);
