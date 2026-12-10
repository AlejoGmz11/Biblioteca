package com.mylibrary.dto.saga;

import jakarta.validation.constraints.NotNull;

/** La saga que se une a esta: sus libros pasan acá y ella se elimina. */
public record SagaMergeRequest(
        @NotNull(message = "Falta la saga que se une")
        Long sagaId
) {
}
