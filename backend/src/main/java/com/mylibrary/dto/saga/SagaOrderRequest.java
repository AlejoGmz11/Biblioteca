package com.mylibrary.dto.saga;

import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

import java.util.List;

/** Todos los libros de la saga, en el orden nuevo: reciben los números 1, 2, 3… */
public record SagaOrderRequest(
        @NotNull(message = "Falta la lista de libros")
        @Size(min = 1, max = 100, message = "La lista debe tener entre 1 y 100 libros")
        List<Long> bookIds
) {
}
