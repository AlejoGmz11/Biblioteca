package com.mylibrary.service.isbn;

/**
 * Lo que un servicio externo sabe de un libro, ya normalizado y recortado a los límites
 * de {@code BookRequest}. También es lo que se guarda en la caché. Todo puede faltar
 * salvo el título.
 *
 * @param source    nombre del servicio, para mostrar de dónde vienen los datos
 * @param sourceUrl enlace a la ficha del libro en ese servicio
 */
public record IsbnBook(
        String title,
        String author,
        Integer pages,
        String imageUrl,
        String description,
        String source,
        String sourceUrl
) {
}
