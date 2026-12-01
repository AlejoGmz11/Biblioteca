package com.mylibrary.service;

import com.mylibrary.domain.ReadingSession;
import com.mylibrary.domain.ReadingStatus;
import com.mylibrary.dto.session.ReadingSessionResponse;
import com.mylibrary.dto.session.ReadingSessionUpdateRequest;
import com.mylibrary.event.ReadingStatusChangedEvent;
import com.mylibrary.exception.BadRequestException;
import com.mylibrary.exception.ResourceNotFoundException;
import com.mylibrary.mapper.ReadingSessionMapper;
import com.mylibrary.repository.ReadingSessionRepository;
import com.mylibrary.service.history.ClientDates;
import com.mylibrary.service.history.ReadingEventService;
import lombok.RequiredArgsConstructor;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.Objects;

@Service
@RequiredArgsConstructor
public class ReadingSessionService {

    private final ReadingSessionRepository sessionRepository;
    private final ReadingSessionMapper sessionMapper;
    private final ApplicationEventPublisher eventPublisher;
    private final ReadingEventService readingEvents;

    @Transactional(readOnly = true)
    public ReadingSessionResponse get(Long userId, Long bookId) {
        return sessionMapper.toResponse(findSession(userId, bookId));
    }

    @Transactional
    public ReadingSessionResponse update(Long userId, Long bookId, ReadingSessionUpdateRequest request) {
        ReadingSession session = findSession(userId, bookId);
        ReadingStatus previous = session.getStatus();
        Double progressBefore = session.getProgress();
        LocalDate today = ClientDates.orToday(request.localDate());
        boolean statusChanged = request.status() != null && request.status() != previous;

        if (statusChanged) {
            applyStatusChange(session, previous, request.status(), today);
        }
        if (request.startDate() != null) {
            session.setStartDate(request.startDate());
        }
        if (request.endDate() != null) {
            session.setEndDate(request.endDate());
        }
        if ((request.startDate() != null || request.endDate() != null) && endsBeforeStart(session)) {
            throw new BadRequestException("La fecha de fin no puede ser anterior a la de inicio");
        }
        if (request.rating() != null) {
            session.setRating(normalizeRating(request.rating()));
        }
        if (request.notes() != null) {
            session.setNotes(request.notes());
        }
        // Una posición de otra lectura (guardada antes de volver a empezar) ya no vale
        boolean sameRead = request.readNumber() == null || request.readNumber() == session.getReadNumber();
        if (sameRead && (request.currentPage() != null || request.ebookLocation() != null
                || request.progress() != null)) {
            applyPosition(session, request);
        }
        if (Boolean.TRUE.equals(request.countPages()) && session.getProgress() != null
                && !Objects.equals(progressBefore, session.getProgress())) {
            readingEvents.recordManual(session, progressBefore == null ? 0 : progressBefore,
                    session.getProgress(), today);
        }

        if (statusChanged) {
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

    private void applyStatusChange(ReadingSession session, ReadingStatus previous, ReadingStatus newStatus,
                                   LocalDate today) {
        session.setStatus(newStatus);
        switch (newStatus) {
            case READING -> {
                if (previous == ReadingStatus.FINISHED) {
                    // Estaba mal marcado como terminado; para releerlo está «volver a leer»
                    Double restored = progressOfPage(session, session.getCurrentPage());
                    if (restored != null && session.getEndDate() != null) {
                        // Lo que se sumó a mano al terminarlo se descuenta
                        readingEvents.recordManual(session, 1.0, restored, session.getEndDate());
                    }
                    session.setEndDate(null);
                    session.setProgress(restored);
                }
                if (session.getStartDate() == null) {
                    session.setStartDate(today);
                }
            }
            case FINISHED -> {
                if (session.getEndDate() == null) {
                    session.setEndDate(today);
                }
                session.setProgress(1.0);
            }
            case PENDING -> {
                session.setStartDate(null);
                session.setEndDate(null);
                session.setCurrentPage(null);
                session.setEbookLocation(null);
                session.setProgress(null);
                // Lo que se lea desde ahora es otra lectura; lo ya registrado queda en el historial
                session.setReadNumber(session.getReadNumber() + 1);
                // Un avance anterior que llegue con retraso no debe recuperar la página borrada
                session.setPositionUpdatedAt(now());
            }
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
        Double progress = request.progress() != null
                ? request.progress()
                : progressOfPage(session, request.currentPage());
        // Un libro terminado sigue completo aunque se vuelva a hojear
        if (progress != null && session.getStatus() != ReadingStatus.FINISHED) {
            session.setProgress(progress);
        }
        session.setPositionUpdatedAt(readAt);
    }

    /** Avance de 0 a 1 según la página, o null si no se puede saber. */
    private static Double progressOfPage(ReadingSession session, Integer page) {
        Integer total = session.getBook().getPages();
        return page == null || total == null || total <= 0
                ? null
                : Math.min(1.0, Math.max(0, page) / (double) total);
    }

    private static boolean endsBeforeStart(ReadingSession session) {
        return session.getStartDate() != null && session.getEndDate() != null
                && session.getEndDate().isBefore(session.getStartDate());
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
