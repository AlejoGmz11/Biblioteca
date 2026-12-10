-- Cuántos libros tiene la saga, si se sabe: permite decir «es una trilogía» aunque se tengan dos.
-- Opcional: sin dato, el progreso se mide sobre los libros que hay.
ALTER TABLE sagas
    ADD COLUMN total_books INT
        CONSTRAINT sagas_total_books_check CHECK (total_books BETWEEN 1 AND 100);
