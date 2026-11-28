package com.mylibrary.service.storage;

/** Bytes de una portada y su tipo de contenido. */
public record CoverImage(byte[] content, String contentType) {
}
