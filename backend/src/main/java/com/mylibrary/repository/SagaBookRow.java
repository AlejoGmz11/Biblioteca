package com.mylibrary.repository;

import com.mylibrary.domain.ReadingStatus;

/** Un libro que pertenece a una saga, con su lectura actual. */
public record SagaBookRow(
        Long id,
        Long sagaId,
        String title,
        String author,
        Integer order,
        ReadingStatus status,
        String imageUrl,
        String imagePath,
        Double rating,
        Double progress
) {
}
