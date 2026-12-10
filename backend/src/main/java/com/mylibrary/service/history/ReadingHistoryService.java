package com.mylibrary.service.history;

import com.mylibrary.domain.Book;
import com.mylibrary.domain.PastRead;
import com.mylibrary.domain.ReadingSession;
import com.mylibrary.domain.ReadingStatus;
import com.mylibrary.dto.history.BookHistoryResponse;
import com.mylibrary.dto.history.ReadRequest;
import com.mylibrary.dto.history.ReadResponse;
import com.mylibrary.dto.session.ReadingSessionResponse;
import com.mylibrary.event.ReadingStatusChangedEvent;
import com.mylibrary.exception.BadRequestException;
import com.mylibrary.exception.ConflictException;
import com.mylibrary.exception.ResourceNotFoundException;
import com.mylibrary.mapper.ReadingSessionMapper;
import com.mylibrary.repository.PastReadRepository;
import com.mylibrary.repository.ReadingSessionRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.stream.Collectors;
import java.util.stream.Stream;

/**
 * Lecturas completadas. Una lectura completada es una archivada ({@link PastRead}) o
 * la sesión actual si está terminada: estadísticas, 3D y exportación usan esta
 * misma definición.
 */
@Service
@RequiredArgsConstructor
public class ReadingHistoryService {

    private final PastReadRepository pastReads;
    private final ReadingSessionRepository sessions;
    private final ReadingSessionMapper sessionMapper;
    private final ApplicationEventPublisher eventPublisher;

    public record CompletedRead(Book book, LocalDate startDate, LocalDate endDate, Double rating) {
    }

    /** Todas las lecturas completadas del usuario, archivadas y actuales. */
    @Transactional(readOnly = true)
    public List<CompletedRead> completedReads(Long userId) {
        Stream<CompletedRead> past = pastReads.findAllByUser(userId).stream()
                .map(p -> new CompletedRead(p.getBook(), p.getStartDate(), p.getEndDate(), p.getRating()));
        Stream<CompletedRead> current = sessions.findAllByUserIdAndStatus(userId, ReadingStatus.FINISHED).stream()
                .map(s -> new CompletedRead(s.getBook(), s.getStartDate(), s.getEndDate(), s.getRating()));
        return Stream.concat(past, current).toList();
    }

    /** Cuántas veces se leyó cada libro: las lecturas archivadas más la actual, si está terminada. */
    @Transactional(readOnly = true)
    public Map<Long, Long> timesRead(Long userId) {
        return completedReads(userId).stream()
                .collect(Collectors.groupingBy(read -> read.book().getId(), Collectors.counting()));
    }

    @Transactional(readOnly = true)
    public BookHistoryResponse history(Long userId, Long bookId) {
        ReadingSession session = findSession(userId, bookId);
        List<ReadResponse> reads = new ArrayList<>();
        if (session.getStatus() == ReadingStatus.FINISHED) {
            reads.add(new ReadResponse(null, true, session.getStartDate(), session.getEndDate(),
                    session.getRating(), session.getNotes()));
        }
        pastReads.findByBook(userId, bookId).forEach(p -> reads.add(ReadResponse.from(p)));
        reads.sort(Comparator.comparing(ReadResponse::endDate,
                Comparator.nullsLast(Comparator.<LocalDate>reverseOrder())));
        return new BookHistoryResponse(session.getReadNumber(), reads);
    }

    @Transactional
    public ReadResponse add(Long userId, Long bookId, ReadRequest request) {
        ReadingSession session = findSession(userId, bookId);
        PastRead read = PastRead.builder()
                .book(session.getBook())
                .user(session.getUser())
                .build();
        apply(read, request);
        Double ratingBefore = latestPastRating(session);
        pastReads.saveAndFlush(read);
        syncRating(session, ratingBefore);
        return ReadResponse.from(read);
    }

    @Transactional
    public ReadResponse update(Long userId, Long bookId, Long readId, ReadRequest request) {
        ReadingSession session = findSession(userId, bookId);
        PastRead read = findRead(userId, bookId, readId);
        Double ratingBefore = latestPastRating(session);
        apply(read, request);
        pastReads.flush();
        syncRating(session, ratingBefore);
        return ReadResponse.from(read);
    }

    @Transactional
    public void delete(Long userId, Long bookId, Long readId) {
        ReadingSession session = findSession(userId, bookId);
        PastRead read = findRead(userId, bookId, readId);
        Double ratingBefore = latestPastRating(session);
        pastReads.delete(read);
        pastReads.flush();
        syncRating(session, ratingBefore);
    }

    /** Archiva la lectura terminada y empieza otra desde el principio. */
    @Transactional
    public ReadingSessionResponse restart(Long userId, Long bookId, LocalDate localDate) {
        ReadingSession session = findSession(userId, bookId);
        if (session.getStatus() != ReadingStatus.FINISHED) {
            throw new ConflictException("Solo se puede volver a leer un libro terminado");
        }
        LocalDate today = ClientDates.orToday(localDate);
        LocalDate start = session.getStartDate();
        if (start != null && session.getEndDate() != null && start.isAfter(session.getEndDate())) {
            start = null; // fechas incoherentes de antes: no impiden archivar
        }
        pastReads.save(PastRead.builder()
                .book(session.getBook())
                .user(session.getUser())
                .readNumber(session.getReadNumber())
                .startDate(start)
                .endDate(session.getEndDate())
                .rating(session.getRating())
                .notes(session.getNotes())
                .build());

        // La valoración y las notas del libro se conservan; la posición empieza de nuevo
        session.setReadNumber(session.getReadNumber() + 1);
        session.setStatus(ReadingStatus.READING);
        session.setStartDate(today);
        session.setEndDate(null);
        session.setCurrentPage(null);
        session.setEbookLocation(null);
        session.setProgress(0.0);
        session.setPositionUpdatedAt(Instant.now().truncatedTo(ChronoUnit.MILLIS));

        eventPublisher.publishEvent(ReadingStatusChangedEvent.builder()
                .userId(userId)
                .bookId(bookId)
                .bookTitle(session.getBook().getTitle())
                .previousStatus(ReadingStatus.FINISHED)
                .newStatus(ReadingStatus.READING)
                .build());
        return sessionMapper.toResponse(session);
    }

    /**
     * Mientras el libro no esté terminado, su valoración sigue a la de la lectura
     * archivada más reciente que la tenga; si esa no cambia, no se toca.
     */
    private void syncRating(ReadingSession session, Double before) {
        if (session.getStatus() == ReadingStatus.FINISHED) {
            return;
        }
        Double after = latestPastRating(session);
        if (!Objects.equals(before, after)) {
            session.setRating(after);
        }
    }

    private Double latestPastRating(ReadingSession session) {
        return pastReads.findByBook(session.getUser().getId(), session.getBook().getId()).stream()
                .map(PastRead::getRating)
                .filter(Objects::nonNull)
                .findFirst()
                .orElse(null);
    }

    private static void apply(PastRead read, ReadRequest request) {
        if (request.startDate() != null && request.startDate().isAfter(request.endDate())) {
            throw new BadRequestException("La fecha de inicio no puede ser posterior a la de fin");
        }
        if (request.endDate().isAfter(LocalDate.now().plusDays(1))) {
            throw new BadRequestException("La fecha de fin no puede ser futura");
        }
        read.setStartDate(request.startDate());
        read.setEndDate(request.endDate());
        Double rating = request.rating() == null ? null : Math.round(request.rating() * 2) / 2.0;
        read.setRating(rating == null || rating == 0 ? null : rating);
        read.setNotes(request.notes() == null || request.notes().isBlank() ? null : request.notes());
    }

    private PastRead findRead(Long userId, Long bookId, Long readId) {
        return pastReads.findByIdAndBookIdAndUserId(readId, bookId, userId)
                .orElseThrow(() -> new ResourceNotFoundException("Lectura no encontrada"));
    }

    private ReadingSession findSession(Long userId, Long bookId) {
        return sessions.findByBookIdAndUserId(bookId, userId)
                .orElseThrow(() -> new ResourceNotFoundException("Libro no encontrado"));
    }
}
