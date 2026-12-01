package com.mylibrary.dto.stats;

import java.time.LocalDate;
import java.util.List;

/** Actividad de lectura: solo los días con algo, de los últimos 365. */
public record ActivityResponse(
        /** Primer día con avances registrados; null si todavía no hay. */
        LocalDate since,
        List<Day> days,
        int currentStreak,
        int longestStreak,
        List<Pace> paces
) {

    public record Day(LocalDate date, double pages, boolean read, long finished) {
    }

    /** Cuándo se terminaría un libro en curso al ritmo de las últimas dos semanas. */
    public record Pace(Long bookId, LocalDate estimatedFinish) {
    }
}
