-- Montagem passa a ser um DIA (pode ser antes do evento) e entra o dia previsto de desmontagem.
-- O período da reserva vai da montagem (+ saída do galpão) até o retorno ou a desmontagem.
-- Datas em AAAA-MM-DD; vazio = mesmo dia do evento.
ALTER TABLE os ADD COLUMN data_montagem TEXT;
ALTER TABLE os ADD COLUMN data_desmontagem TEXT;
ALTER TABLE os DROP COLUMN hora_montagem;
