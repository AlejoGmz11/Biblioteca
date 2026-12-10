package com.mylibrary.service.saga;

import com.mylibrary.domain.ReadingStatus;
import com.mylibrary.repository.SagaBookRow;

/** Un libro de una saga con lo necesario para saber cómo va la saga. */
public record SagaBook(
        Long id,
        String title,
        String author,
        Integer order,
        ReadingStatus status,
        /** Lecturas completadas: las archivadas y la actual si está terminada. */
        long timesRead,
        String imageUrl,
        String imagePath,
        Double rating,
        Double progress
) {

    public static SagaBook of(SagaBookRow row, long timesRead) {
        return new SagaBook(row.id(), row.title(), row.author(), row.order(), row.status(), timesRead,
                row.imageUrl(), row.imagePath(), row.rating(), row.progress());
    }

    /** Tiene alguna lectura completada, aunque ahora se esté releyendo. */
    boolean read() {
        return timesRead > 0;
    }

    boolean reading() {
        return status == ReadingStatus.READING;
    }
}
