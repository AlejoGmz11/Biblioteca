package com.mylibrary.dto.session;

import com.mylibrary.domain.ReadingStatus;
import jakarta.validation.constraints.DecimalMax;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.PositiveOrZero;
import jakarta.validation.constraints.Size;
import lombok.Builder;

import java.time.LocalDate;

/** PATCH payload: every field is optional, only non-null values are applied. */
@Builder
public record ReadingSessionUpdateRequest(
        ReadingStatus status,

        LocalDate startDate,

        LocalDate endDate,

        /** 0 quita la valoración. */
        @DecimalMin(value = "0", message = "La valoración no puede ser negativa")
        @DecimalMax(value = "5.0", message = "La valoración máxima es 5")
        Double rating,

        @Size(max = 10000)
        String notes,

        @Min(value = 0, message = "La página actual no puede ser negativa")
        Integer currentPage,

        /** Ubicación de lectura EPUB (CFI). */
        @Size(max = 1000)
        String ebookLocation,

        /**
         * Milisegundos transcurridos desde que se leyó la posición enviada. Si llega
         * con retraso y ya hay una más nueva, la posición se ignora. Sin este dato la
         * posición se aplica siempre. Se manda la antigüedad y no la hora del cliente
         * para no depender de su reloj.
         */
        @PositiveOrZero(message = "La antigüedad de la posición no puede ser negativa")
        @Max(value = ReadingSessionUpdateRequest.MAX_POSITION_AGE_MS,
                message = "La posición es demasiado antigua")
        Long positionAgeMs,

        /** Avance de 0 a 1. Si falta, se deduce de la página cuando el libro tiene páginas. */
        @DecimalMin(value = "0", message = "El avance no puede ser negativo")
        @DecimalMax(value = "1", message = "El avance no puede superar 1")
        Double progress,

        /** Lectura a la que pertenece la posición; la de una lectura ya cerrada se ignora. */
        Integer readNumber,

        /** Día local de quien envía el cambio, para fechas y avances. */
        LocalDate localDate,

        /** Avance cargado a mano: anota como leído lo que se avanzó (o corrige lo de ese día). */
        Boolean countPages
) {

    /** Diez años: cota que evita desbordar el cálculo de fechas. */
    static final long MAX_POSITION_AGE_MS = 315_360_000_000L;
}
