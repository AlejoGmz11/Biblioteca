package com.mylibrary.dto.isbn;

/**
 * Lo que se sabe de un libro por su ISBN. Con {@code found = false} solo vienen el ISBN y, si ya
 * lo tiene el usuario, {@code existingBookId}. Todo lo demás es opcional.
 *
 * @param isbn13         el ISBN normalizado: ISBN-13 sin guiones
 * @param source         de dónde vienen los datos
 * @param sourceUrl      enlace a la ficha en ese servicio
 * @param existingBookId un libro del usuario con el mismo ISBN (el más antiguo), para avisar de duplicados
 */
public record IsbnLookupResponse(
        String isbn13,
        boolean found,
        String title,
        String author,
        Integer pages,
        String imageUrl,
        String description,
        String source,
        String sourceUrl,
        Long existingBookId
) {
}
