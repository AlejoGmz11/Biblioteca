package com.mylibrary.dto.saga;

import com.mylibrary.domain.ReadingStatus;

/** Un libro de la saga con el estado de su lectura. */
public record SagaBookResponse(
        Long id,
        String title,
        String author,
        /** Número dentro de la saga; null si no lo tiene. */
        Integer order,
        ReadingStatus status,
        /** Lecturas completadas, la actual incluida si está terminada. */
        long timesRead,
        String imageUrl,
        String imagePath,
        Double rating,
        /** Avance de la lectura actual, de 0 a 1. */
        Double progress
) {
}
