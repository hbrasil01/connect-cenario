-- Funcionário marcado como DJ aparece para escolher na OS (entra na equipe com a função "DJ").
ALTER TABLE pessoas ADD COLUMN dj INTEGER NOT NULL DEFAULT 0 CHECK (dj IN (0, 1));
-- Agenda e cachês do DJ Rafael: só aparecem para os usuários marcados.
ALTER TABLE usuarios ADD COLUMN agenda_rafael INTEGER NOT NULL DEFAULT 0 CHECK (agenda_rafael IN (0, 1));
UPDATE usuarios SET agenda_rafael = 1 WHERE nome LIKE '%rafael%' OR login LIKE '%rafael%';
