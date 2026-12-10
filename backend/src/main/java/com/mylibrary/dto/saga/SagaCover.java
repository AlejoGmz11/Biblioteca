package com.mylibrary.dto.saga;

/** La portada de uno de los primeros libros de la saga; sin imagen, las dos son null. */
public record SagaCover(Long bookId, String imageUrl, String imagePath) {
}
