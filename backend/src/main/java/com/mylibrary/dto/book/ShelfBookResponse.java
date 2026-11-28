package com.mylibrary.dto.book;

import java.time.LocalDate;
import java.util.List;

/** Lo mínimo de un libro terminado para dibujarlo en la biblioteca 3D. */
public record ShelfBookResponse(
        Long id,
        String title,
        String author,
        Integer pages,
        List<ShelfCategory> categories,
        String sagaName,
        Integer sagaOrder,
        String imageUrl,
        String imagePath,
        Double rating,
        LocalDate endDate
) {

    public record ShelfCategory(String name, String color) {
    }
}
