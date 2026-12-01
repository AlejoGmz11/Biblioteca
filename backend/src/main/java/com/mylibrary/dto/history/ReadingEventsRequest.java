package com.mylibrary.dto.history;

import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

import java.util.List;

public record ReadingEventsRequest(
        @NotNull(message = "Faltan los avances")
        @Size(max = 200, message = "No se pueden enviar más de 200 avances a la vez")
        List<ReadingEventItem> events
) {
}
