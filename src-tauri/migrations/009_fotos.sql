-- Fotos ilustrativas em JPEG base64. Tabela separada: nenhuma lista carrega imagem grande sem querer.
CREATE TABLE fotos (
  id    INTEGER PRIMARY KEY AUTOINCREMENT, -- nunca repete número: as telas guardam a miniatura por id
  jpeg  TEXT NOT NULL, -- até 1000 px, para o orçamento
  mini  TEXT NOT NULL  -- 240 px, para as listas
);
-- A mesma foto pode servir a vários itens (ex.: a cúpula em cada cor).
ALTER TABLE equipamentos ADD COLUMN foto_id INTEGER;
-- Preço sugerido por unidade no orçamento. Vazio = sem sugestão.
ALTER TABLE equipamentos ADD COLUMN preco_centavos INTEGER CHECK (preco_centavos >= 0);
