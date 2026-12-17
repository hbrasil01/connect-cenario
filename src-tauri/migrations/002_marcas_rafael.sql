-- Connect (som/DJ) e Cenário (cenografia) têm estoque e OS próprios; veículos e pessoas são compartilhados.
ALTER TABLE equipamentos ADD COLUMN marca TEXT NOT NULL DEFAULT 'connect' CHECK (marca IN ('connect', 'cenario'));
ALTER TABLE os ADD COLUMN marca TEXT NOT NULL DEFAULT 'connect' CHECK (marca IN ('connect', 'cenario'));
CREATE INDEX equipamentos_marca ON equipamentos (marca);
CREATE INDEX os_marca ON os (marca);

-- Aba do DJ Rafael Justen: agenda = OS Connect com dj_rafael = 1; cachê cobrado do cliente por ele.
ALTER TABLE os ADD COLUMN dj_rafael INTEGER NOT NULL DEFAULT 0 CHECK (dj_rafael IN (0, 1));
ALTER TABLE os ADD COLUMN cache_rafael_centavos INTEGER CHECK (cache_rafael_centavos >= 0);
ALTER TABLE os ADD COLUMN cache_rafael_recebido INTEGER NOT NULL DEFAULT 0 CHECK (cache_rafael_recebido IN (0, 1));
