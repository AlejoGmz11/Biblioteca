package com.mylibrary.service.history;

import com.mylibrary.exception.BadRequestException;

import java.time.LocalDate;

/** El día local que envía el cliente, con margen para lo que se sincroniza tarde. */
public final class ClientDates {

    static final int MAX_DAYS_BACK = 90;

    private ClientDates() {
    }

    static boolean isRecent(LocalDate day) {
        LocalDate today = LocalDate.now();
        // Hasta mañana: el cliente puede estar en una zona horaria adelantada
        return !day.isBefore(today.minusDays(MAX_DAYS_BACK)) && !day.isAfter(today.plusDays(1));
    }

    /** El día del cliente o, si no lo envía, el del servidor. */
    public static LocalDate orToday(LocalDate localDate) {
        if (localDate == null) {
            return LocalDate.now();
        }
        if (!isRecent(localDate)) {
            throw new BadRequestException("Fecha no válida: " + localDate);
        }
        return localDate;
    }
}
