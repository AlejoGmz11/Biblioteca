package com.mylibrary.dto.history;

import java.util.List;

/** Lecturas completadas de un libro, de la más reciente a la más antigua. */
public record BookHistoryResponse(int currentReadNumber, List<ReadResponse> reads) {
}
