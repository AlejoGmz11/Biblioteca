package com.mylibrary.domain;

import jakarta.persistence.*;
import lombok.*;

import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;

@Entity
@Table(name = "reading_sessions")
@Getter
@Setter
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class ReadingSession {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @OneToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "book_id", nullable = false, unique = true)
    private Book book;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "user_id", nullable = false)
    private User user;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 20)
    @Builder.Default
    private ReadingStatus status = ReadingStatus.PENDING;

    @Column(name = "start_date")
    private LocalDate startDate;

    @Column(name = "end_date")
    private LocalDate endDate;

    /** 0.5 a 5 en pasos de media estrella. */
    private Double rating;

    @Column(columnDefinition = "TEXT")
    private String notes;

    @Column(name = "current_page")
    private Integer currentPage;

    /** Ubicación de lectura en un EPUB (CFI de epub.js). */
    @Column(name = "ebook_location", length = 1000)
    private String ebookLocation;

    /** Cuándo se leyó la posición guardada ({@code currentPage} / {@code ebookLocation}). */
    @Column(name = "position_updated_at")
    private Instant positionUpdatedAt;

    /** Número de la lectura actual: sube al volver a leer o al volver a Pendiente. */
    @Column(name = "read_number", nullable = false)
    @Builder.Default
    private int readNumber = 1;

    /** Avance de la lectura actual, de 0 a 1; null si no se sabe. */
    private Double progress;

    @Column(name = "created_at", nullable = false, updatable = false)
    @Builder.Default
    private LocalDateTime createdAt = LocalDateTime.now();
}
