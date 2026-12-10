package com.mylibrary.domain;

import jakarta.persistence.*;
import lombok.*;

import java.time.LocalDateTime;

/** Resultado cacheado de buscar un ISBN en el servicio externo (ver V15__isbn_cache.sql). */
@Entity
@Table(name = "isbn_cache")
@Getter
@Setter
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class IsbnCacheEntry {

    /** ISBN-13 sin guiones, tal y como se consulta. */
    @Id
    @Column(length = 13)
    private String isbn13;

    @Column(nullable = false)
    private boolean found;

    /** Datos del libro ya normalizados, en JSON; nulo cuando el servicio no conoce el ISBN. */
    @Column(columnDefinition = "TEXT")
    private String payload;

    @Column(name = "fetched_at", nullable = false)
    @Builder.Default
    private LocalDateTime fetchedAt = LocalDateTime.now();
}
