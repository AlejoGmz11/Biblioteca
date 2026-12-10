package com.mylibrary.dto.saga;

import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

/** Se reemplaza entera: sin {@code totalBooks}, deja de indicarse el total. */
public record SagaUpdateRequest(
        @NotBlank(message = "El nombre es obligatorio")
        @Size(max = 255, message = "El nombre no puede superar los 255 caracteres")
        String name,

        @Min(value = 1, message = "El total debe estar entre 1 y 100")
        @Max(value = 100, message = "El total debe estar entre 1 y 100")
        Integer totalBooks
) {
}
