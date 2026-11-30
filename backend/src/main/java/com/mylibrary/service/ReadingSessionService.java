package com.mylibrary.service;

import com.mylibrary.domain.ReadingSession;
import com.mylibrary.domain.ReadingStatus;
import com.mylibrary.dto.session.ReadingSessionResponse;
import com.mylibrary.dto.session.ReadingSessionUpdateRequest;
import com.mylibrary.event.ReadingStatusChangedEvent;
import com.mylibrary.exception.ResourceNotFoundException;
import com.mylibrary.mapper.ReadingSessionMapper;
import com.mylibrary.repository.ReadingSessionRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;

@Service
@RequiredArgsConstructor
public class ReadingSessionService {

    private final ReadingSessionRepository sessionRepository;
    private final ReadingSessionMapper sessionMapper;
    private final ApplicationEventPublisher eventPublisher;

    @Transactional(readOnly = true)
    public ReadingSessionResponse get(Long userId, Long bookId) {
        return sessionMapper.toResponse(findSession(userId, bookId));
    }

    @Transactional
    public ReadingSessionResponse update(Long userId, Long bookId, ReadingSessionUpdateRequest request) {
        ReadingSession session = findSession(userId, bookId);
        ReadingStatus previous = session.getStatus();

        if (request.status() != null && request.status() != previous) {
            applyStatusChange(session, request.status());
        }
        if (request.startDate() != null) {
            session.setStartDate(request.startDate());
        }
        if (request.endDate() != null) {
            session.setEndDate(request.endDate());
        }
        if (request.rating() != null) {
            session.setRating(normalizeRating(request.rating()));
        }
        if (request.notes() != null) {
            session.setNotes(request.notes());
        }
        if (request.currentPage() != null || request.ebookLocation() != null) {
            applyPosition(session, request);
        }

        if (request.status() != null && request.status() != previous) {
            // Observer Pattern: interested parties react without coupling here
            eventPublisher.publishEvent(ReadingStatusChangedEvent.builder()
                    .userId(userId)
                    .bookId(bookId)
                    .bookTitle(session.getBook().getTitle())
                    .previousStatus(previous)
                    .newStatus(request.status())
                    .build());
        }
        return sessionMapper.toResponse(session);
    }

    private void applyStatusChange(ReadingSession session, ReadingStatus newStatus) {
        session.setStatus(newStatus);
        if (newStatus == ReadingStatus.READING && session.getStartDate() == null) {
            session.setStartDate(LocalDate.now());
        }
        if (newStatus == ReadingStatus.FINISHED && session.getEndDate() == null) {
            session.setEndDate(LocalDate.now());
        }
        if (newStatus == ReadingStatus.PENDING) {
            session.setStartDate(null);
            session.setEndDate(null);
            session.setCurrentPage(null);
            // Un avance anterior que llegue con retraso no debe recuperar la página borrada
            session.setPositionUpdatedAt(now());
        }
    }

    /**
     * Guarda la posición salvo que sea más antigua que la ya guardada, como pasa
     * al sincronizar lo leído sin conexión cuando luego se siguió en otro equipo.
     */
    private void applyPosition(ReadingSession session, ReadingSessionUpdateRequest request) {
        Long age = request.positionAgeMs();
        Instant readAt = age == null ? now() : now().minusMillis(age);
        Instant stored = session.getPositionUpdatedAt();
        if (age != null && stored != null && readAt.isBefore(stored)) {
            return;
        }
        if (request.currentPage() != null) {
            session.setCurrentPage(request.currentPage());
        }
        if (request.ebookLocation() != null) {
            session.setEbookLocation(request.ebookLocation());
        }
        session.setPositionUpdatedAt(readAt);
    }

    /** Con milisegundos: es la precisión que entiende el navegador. */
    private static Instant now() {
        return Instant.now().truncatedTo(ChronoUnit.MILLIS);
    }

    /**
     * Redondea al paso de media estrella más cercano (p. ej. 4.3 → 4.5). El 0
     * significa «sin valoración».
     */
    private static Double normalizeRating(double rating) {
        double rounded = Math.round(rating * 2) / 2.0;
        return rounded == 0 ? null : rounded;
    }

    private ReadingSession findSession(Long userId, Long bookId) {
        return sessionRepository.findByBookIdAndUserId(bookId, userId)
                .orElseThrow(() -> new ResourceNotFoundException("Sesión de lectura no encontrada"));
    }
}
