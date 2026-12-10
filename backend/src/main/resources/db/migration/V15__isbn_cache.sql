-- Caché de la búsqueda por ISBN: una fila por ISBN-13 consultado. Evita volver a
-- llamar al servicio externo (Open Library) por el mismo libro. `found = false`
-- recuerda los ISBN que el servicio no conoce, por menos tiempo; `payload` es el
-- resultado ya normalizado, en JSON. Los errores del servicio no se guardan.
-- No lleva usuario: son datos públicos del libro, no de quien lo busca.
CREATE TABLE isbn_cache (
    isbn13     VARCHAR(13) PRIMARY KEY,
    found      BOOLEAN     NOT NULL,
    payload    TEXT,
    fetched_at TIMESTAMP   NOT NULL DEFAULT NOW()
);
