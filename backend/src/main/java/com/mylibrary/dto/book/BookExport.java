package com.mylibrary.dto.book;

import com.fasterxml.jackson.annotation.JsonUnwrapped;
import com.mylibrary.dto.history.ReadResponse;
import com.mylibrary.dto.history.ReadingEventResponse;

import java.util.List;

/** Un libro en la exportación JSON: sus datos y su historial de lectura. */
public record BookExport(
        @JsonUnwrapped BookResponse book,
        List<ReadResponse> pastReads,
        List<ReadingEventResponse> readingEvents
) {
}
