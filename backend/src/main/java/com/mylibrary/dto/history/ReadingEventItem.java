package com.mylibrary.dto.history;

import com.mylibrary.domain.ReadingEventSource;
import lombok.Builder;

import java.time.LocalDate;
import java.util.UUID;

/**
 * Un tramo leído, con posiciones de 0 a 1. Se valida uno por uno: un tramo erróneo
 * no impide guardar el resto del lote.
 */
@Builder
public record ReadingEventItem(
        UUID clientId,
        Long bookId,
        Integer readNumber,
        LocalDate day,
        Double from,
        Double to,
        ReadingEventSource source,
        /** Páginas del archivo, por si el libro no las tiene. */
        Integer sourcePages
) {
}
