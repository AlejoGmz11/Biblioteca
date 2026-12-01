package com.mylibrary.dto.history;

import jakarta.validation.constraints.DecimalMax;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import lombok.Builder;

import java.time.LocalDate;

/** Lectura completada anterior: al editarla se reemplaza entera, así un campo se puede vaciar. */
@Builder
public record ReadRequest(
        LocalDate startDate,

        @NotNull(message = "La fecha de fin es obligatoria")
        LocalDate endDate,

        /** 0 o null: sin valoración. */
        @DecimalMin(value = "0", message = "La valoración no puede ser negativa")
        @DecimalMax(value = "5.0", message = "La valoración máxima es 5")
        Double rating,

        @Size(max = 10000)
        String notes
) {
}
