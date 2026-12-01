package com.mylibrary.dto.history;

import java.time.LocalDate;

/** Volver a leer: el día local en que empieza la nueva lectura. */
public record RestartRequest(LocalDate localDate) {
}
