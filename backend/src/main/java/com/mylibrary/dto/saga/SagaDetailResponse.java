package com.mylibrary.dto.saga;

import com.fasterxml.jackson.annotation.JsonUnwrapped;

import java.util.List;

/** Una saga con sus libros ordenados por número; los que no lo tienen van al final. */
public record SagaDetailResponse(
        @JsonUnwrapped SagaResponse saga,
        List<SagaBookResponse> books
) {
}
