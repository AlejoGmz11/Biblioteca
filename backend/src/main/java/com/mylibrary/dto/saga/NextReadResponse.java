package com.mylibrary.dto.saga;

/**
 * Lo que sigue en una saga. Con {@code CONTINUE} y {@code NEXT} viene el libro; con
 * {@code MISSING}, el número que falta.
 */
public record NextReadResponse(
        NextReadKind kind,
        Long bookId,
        String title,
        Integer order,
        Integer missingOrder
) {
}
