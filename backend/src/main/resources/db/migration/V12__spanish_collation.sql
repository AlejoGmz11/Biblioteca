-- Orden alfabético en español. Con la intercalación por defecto de la imagen Alpine,
-- las mayúsculas salen primero y las letras con tilde al final; con ICU, «Ángel» va
-- junto a «ana» y la Ñ después de la N. Requiere un PostgreSQL compilado con ICU.
ALTER TABLE books
    ALTER COLUMN title TYPE VARCHAR(255) COLLATE "es-x-icu",
    ALTER COLUMN author TYPE VARCHAR(255) COLLATE "es-x-icu";

ALTER TABLE sagas
    ALTER COLUMN name TYPE VARCHAR(255) COLLATE "es-x-icu";

ALTER TABLE categories
    ALTER COLUMN name TYPE VARCHAR(100) COLLATE "es-x-icu";
