package com.mylibrary.dto.history;

import com.mylibrary.domain.PastRead;
import lombok.Builder;

import java.time.LocalDate;

/** Una lectura completada. La actual, si está terminada, no tiene id propio. */
@Builder
public record ReadResponse(
        Long id,
        boolean current,
        LocalDate startDate,
        LocalDate endDate,
        Double rating,
        String notes
) {

    /** Una lectura archivada. */
    public static ReadResponse from(PastRead read) {
        return new ReadResponse(read.getId(), false, read.getStartDate(), read.getEndDate(),
                read.getRating(), read.getNotes());
    }
}
