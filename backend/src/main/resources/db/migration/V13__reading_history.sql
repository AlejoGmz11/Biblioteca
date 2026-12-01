-- Historial de lectura: lecturas completadas anteriores y tramos leídos por día.
-- reading_sessions sigue siendo la lectura actual de cada libro.
ALTER TABLE reading_sessions
    ADD COLUMN read_number INT NOT NULL DEFAULT 1,
    ADD COLUMN progress    DOUBLE PRECISION
        CONSTRAINT reading_sessions_progress_check CHECK (progress >= 0 AND progress <= 1);

-- El avance que se puede saber: terminados completos y, leyendo, según la página
UPDATE reading_sessions
SET progress = 1
WHERE status = 'FINISHED';

UPDATE reading_sessions s
SET progress = LEAST(1, s.current_page::double precision / b.pages)
FROM books b
WHERE b.id = s.book_id
  AND s.status = 'READING'
  AND s.current_page IS NOT NULL
  AND b.pages > 0;

CREATE TABLE past_reads (
    id          BIGSERIAL PRIMARY KEY,
    book_id     BIGINT    NOT NULL REFERENCES books (id) ON DELETE CASCADE,
    user_id     BIGINT    NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    read_number INT,                               -- NULL si se cargó a mano
    start_date  DATE,
    end_date    DATE,
    rating      DOUBLE PRECISION
        CHECK (rating >= 0.5 AND rating <= 5 AND (rating * 2) = floor(rating * 2)),
    notes       TEXT,
    created_at  TIMESTAMP NOT NULL DEFAULT NOW(),
    UNIQUE (book_id, read_number),
    CHECK (start_date IS NULL OR end_date IS NULL OR end_date >= start_date)
);

CREATE INDEX idx_past_reads_user ON past_reads (user_id, end_date);

CREATE TABLE reading_events (
    id           BIGSERIAL PRIMARY KEY,
    client_id    UUID             NOT NULL,        -- reenviar no duplica
    book_id      BIGINT           NOT NULL REFERENCES books (id) ON DELETE CASCADE,
    user_id      BIGINT           NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    read_number  INT              NOT NULL,
    day          DATE             NOT NULL,        -- día local del lector
    from_pos     DOUBLE PRECISION NOT NULL,
    to_pos       DOUBLE PRECISION NOT NULL,
    new_fraction DOUBLE PRECISION NOT NULL,        -- parte no contada antes en esa lectura
    source_pages INT,                              -- páginas del archivo, si el libro no las tiene
    pages        DOUBLE PRECISION,
    source       VARCHAR(10)      NOT NULL,        -- READER | MANUAL
    created_at   TIMESTAMP        NOT NULL DEFAULT NOW(),
    UNIQUE (user_id, client_id),
    CHECK (from_pos >= 0 AND to_pos <= 1 AND to_pos > from_pos)
);

CREATE INDEX idx_reading_events_user_day ON reading_events (user_id, day);
CREATE INDEX idx_reading_events_book ON reading_events (book_id, read_number);
