package com.mylibrary.dto.session;

import com.mylibrary.domain.ReadingStatus;
import lombok.Builder;

import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;

@Builder
public record ReadingSessionResponse(
        Long id,
        Long bookId,
        ReadingStatus status,
        LocalDate startDate,
        LocalDate endDate,
        Double rating,
        String notes,
        Integer currentPage,
        String ebookLocation,
        /** Cuándo se leyó la posición guardada; null si es anterior a este dato. */
        Instant positionUpdatedAt,
        /** Número de la lectura actual. */
        int readNumber,
        /** Avance de la lectura actual, de 0 a 1; null si no se sabe. */
        Double progress,
        LocalDateTime createdAt
) {
}
