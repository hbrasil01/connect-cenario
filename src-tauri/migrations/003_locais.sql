-- Espaços de casamento e casas de festa onde a Connect e a Cenário trabalham (compartilhado entre as duas).
CREATE TABLE locais (
  id          INTEGER PRIMARY KEY,
  nome        TEXT NOT NULL,
  tipo        TEXT,
  cidade      TEXT NOT NULL,
  bairro      TEXT,
  endereco    TEXT,
  telefone    TEXT,
  email       TEXT,
  capacidade  TEXT,             -- texto livre: "50 a 300", "até 500"
  fonte       TEXT,             -- de onde veio o cadastro (URL ou documento)
  obs         TEXT,
  confirmar   INTEGER NOT NULL DEFAULT 0 CHECK (confirmar IN (0, 1)) -- 1 = dado ainda não conferido
);
-- Mesmo nome na mesma cidade = mesmo local (evita duplicar ao importar de novo).
CREATE UNIQUE INDEX locais_nome_cidade ON locais (lower(nome), lower(cidade));
