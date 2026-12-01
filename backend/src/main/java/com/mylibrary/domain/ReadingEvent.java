package com.mylibrary.domain;

import jakarta.persistence.*;
import lombok.*;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.UUID;

/** Un tramo del libro leído en un día; las posiciones van de 0 a 1. */
@Entity
@Table(name = "reading_events")
@Getter
@Setter
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class ReadingEvent {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    /** Identificador que pone quien lo envía: reenviarlo no lo duplica. */
    @Column(name = "client_id", nullable = false)
    private UUID clientId;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "book_id", nullable = false)
    private Book book;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "user_id", nullable = false)
    private User user;

    @Column(name = "read_number", nullable = false)
    private int readNumber;

    @Column(nullable = false)
    private LocalDate day;

    @Column(name = "from_pos", nullable = false)
    private double fromPos;

    @Column(name = "to_pos", nullable = false)
    private double toPos;

    /** Parte del tramo que no estaba contada en esta lectura. */
    @Column(name = "new_fraction", nullable = false)
    private double newFraction;

    @Column(name = "source_pages")
    private Integer sourcePages;

    /** Páginas leídas; null si no se sabe cuántas tiene el libro. */
    private Double pages;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 10)
    private ReadingEventSource source;

    @Column(name = "created_at", nullable = false, updatable = false)
    @Builder.Default
    private LocalDateTime createdAt = LocalDateTime.now();
}
