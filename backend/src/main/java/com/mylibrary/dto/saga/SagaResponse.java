package com.mylibrary.dto.saga;

import java.util.List;

/**
 * Una saga con cómo va. Las ediciones de un mismo número cuentan como un solo libro en
 * {@code ownedCount}, {@code finishedCount} y {@code readingCount}; {@code bookCount} es
 * la cantidad real de libros. Terminado es tener alguna lectura completada, aunque se
 * esté releyendo.
 */
public record SagaResponse(
        Long id,
        String name,
        long bookCount,
        /** Los libros que se tienen, una vez por número. */
        long ownedCount,
        /** Cuántos tiene la saga, si el usuario lo indicó. */
        Integer totalBooks,
        long finishedCount,
        long readingCount,
        /** Las portadas de los primeros libros, para dibujar la saga. */
        List<SagaCover> covers,
        /** Null si no queda nada por leer ni por conseguir. */
        NextReadResponse nextBook
) {
}
