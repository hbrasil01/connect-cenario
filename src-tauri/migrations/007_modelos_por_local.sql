-- Modelo de OS por local: o material e as observações de sempre naquele lugar.
-- Um modelo por empresa e local (Connect e Cenário têm estoques diferentes).
CREATE TABLE modelos (
  id             INTEGER PRIMARY KEY,
  marca          TEXT NOT NULL CHECK (marca IN ('connect', 'cenario')),
  local_id       INTEGER NOT NULL REFERENCES locais (id),
  obs            TEXT,
  atualizado_em  TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (marca, local_id)
);
CREATE TABLE modelo_itens (
  modelo_id       INTEGER NOT NULL REFERENCES modelos (id) ON DELETE CASCADE,
  equipamento_id  INTEGER NOT NULL REFERENCES equipamentos (id),
  qtd             INTEGER NOT NULL CHECK (qtd > 0),
  PRIMARY KEY (modelo_id, equipamento_id)
);
