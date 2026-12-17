-- Login para saber quem fez o quê (não é trava de segurança: o app tem a chave do banco).
CREATE TABLE usuarios (
  id          INTEGER PRIMARY KEY,
  nome        TEXT NOT NULL,              -- como aparece no histórico (ex.: "Cintia e Rafael")
  login       TEXT NOT NULL UNIQUE COLLATE NOCASE,
  senha_hash  TEXT NOT NULL,              -- PBKDF2-SHA256, nunca a senha em texto
  salt        TEXT NOT NULL,
  criado_em   TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Uma linha por criação, alteração ou exclusão feita no app.
CREATE TABLE historico (
  id           INTEGER PRIMARY KEY,
  quando       TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,  -- UTC
  usuario      TEXT,                                     -- nome do usuário logado
  acao         TEXT NOT NULL CHECK (acao IN ('criou', 'alterou', 'excluiu')),
  tabela       TEXT NOT NULL,
  registro_id  INTEGER,
  detalhe      TEXT
);
CREATE INDEX historico_quando ON historico (quando);
