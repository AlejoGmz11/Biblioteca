package com.mylibrary.service.ebook;

import lombok.Builder;

/**
 * Metadatos extraídos del propio archivo; cualquier campo puede ser null.
 *
 * @param isbn el ISBN-13 sin guiones, solo si el archivo trae un ISBN válido
 */
@Builder
public record EbookMetadata(String title, String author, Integer pages, String isbn) {

    public static final EbookMetadata EMPTY = EbookMetadata.builder().build();

    public boolean hasIsbn() {
        return isbn != null && !isbn.isBlank();
    }

    public boolean hasTitle() {
        return title != null && !title.isBlank();
    }

    public boolean hasAuthor() {
        return author != null && !author.isBlank();
    }
}
