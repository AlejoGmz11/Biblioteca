package com.mylibrary.service;

import com.mylibrary.domain.Book;
import com.mylibrary.exception.ResourceNotFoundException;
import com.mylibrary.repository.BookRepository;
import com.mylibrary.service.storage.CoverImage;
import com.mylibrary.service.storage.RemoteImageFetcher;
import com.mylibrary.service.storage.StoredImageReader;
import lombok.RequiredArgsConstructor;
import org.springframework.core.io.Resource;
import org.springframework.http.MediaType;
import org.springframework.http.MediaTypeFactory;
import org.springframework.stereotype.Service;

import java.io.IOException;
import java.io.InputStream;
import java.io.UncheckedIOException;
import java.util.Optional;

/**
 * Sirve la portada de un libro propio, sea un archivo subido o una URL externa, desde
 * el mismo origen que la API: la biblioteca 3D necesita poder usarla como textura.
 */
@Service
@RequiredArgsConstructor
public class CoverService {

    private final BookRepository bookRepository;
    private final StoredImageReader imageReader;
    private final RemoteImageFetcher remoteImages;

    /** Sin transacción: la descarga externa no debe retener una conexión a la base. */
    public CoverImage load(Long userId, Long bookId) {
        Book book = bookRepository.findByIdAndUserId(bookId, userId)
                .orElseThrow(() -> new ResourceNotFoundException("Libro no encontrado: " + bookId));
        Optional<CoverImage> cover = Optional.empty();
        if (hasText(book.getImagePath())) {
            cover = Optional.of(stored(book.getImagePath()));
        } else if (hasText(book.getImageUrl())) {
            cover = remoteImages.fetch(book.getImageUrl());
        }
        return cover.orElseThrow(() -> new ResourceNotFoundException("El libro no tiene una portada disponible"));
    }

    private CoverImage stored(String filename) {
        Resource resource = imageReader.load(filename);
        String type = MediaTypeFactory.getMediaType(resource)
                .orElse(MediaType.APPLICATION_OCTET_STREAM)
                .toString();
        try (InputStream content = resource.getInputStream()) {
            return new CoverImage(content.readAllBytes(), type);
        } catch (IOException e) {
            throw new UncheckedIOException("No se pudo leer la portada", e);
        }
    }

    private static boolean hasText(String value) {
        return value != null && !value.isBlank();
    }
}
