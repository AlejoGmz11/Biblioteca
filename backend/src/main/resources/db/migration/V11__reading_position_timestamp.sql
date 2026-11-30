-- Cuándo se leyó la posición guardada (página o CFI). Permite que un avance que
-- llega tarde (leído sin conexión) no pise uno más nuevo. NULL = anterior a esta
-- columna: cualquier posición que llegue la reemplaza.
ALTER TABLE reading_sessions
    ADD COLUMN position_updated_at TIMESTAMPTZ;
