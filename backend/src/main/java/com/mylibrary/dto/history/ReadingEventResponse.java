package com.mylibrary.dto.history;

import com.mylibrary.domain.ReadingEvent;
import com.mylibrary.domain.ReadingEventSource;

import java.time.LocalDate;

public record ReadingEventResponse(
        Long id,
        Long bookId,
        int readNumber,
        LocalDate day,
        double from,
        double to,
        Double pages,
        ReadingEventSource source
) {

    public static ReadingEventResponse from(ReadingEvent event) {
        return new ReadingEventResponse(event.getId(), event.getBook().getId(), event.getReadNumber(),
                event.getDay(), event.getFromPos(), event.getToPos(), event.getPages(), event.getSource());
    }
}
