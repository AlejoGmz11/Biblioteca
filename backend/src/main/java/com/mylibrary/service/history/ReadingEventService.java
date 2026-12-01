package com.mylibrary.service.history;

import com.mylibrary.domain.Book;
import com.mylibrary.domain.ReadingEvent;
import com.mylibrary.domain.ReadingEventSource;
import com.mylibrary.domain.ReadingSession;
import com.mylibrary.dto.history.ReadingEventItem;
import com.mylibrary.dto.history.ReadingEventResponse;
import com.mylibrary.dto.history.ReadingEventsResponse;
import com.mylibrary.dto.history.ReadingEventsResponse.Rejected;
import com.mylibrary.exception.ResourceNotFoundException;
import com.mylibrary.repository.ReadingEventRepository;
import com.mylibrary.repository.ReadingSessionRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;

/**
 * Tramos leídos. Cada parte de un libro cuenta una sola vez por lectura: volver
 * atrás o reenviar un avance no suma páginas de nuevo.
 */
@Service
@RequiredArgsConstructor
public class ReadingEventService {

    private static final int MAX_SOURCE_PAGES = 100_000;

    private final ReadingEventRepository events;
    private final ReadingSessionRepository sessions;

    private record ReadKey(Long bookId, int readNumber) {
    }

    /** Guarda un lote; reenviarlo no duplica nada. */
    @Transactional
    public ReadingEventsResponse record(Long userId, List<ReadingEventItem> items) {
        List<UUID> accepted = new ArrayList<>();
        List<Rejected> rejected = new ArrayList<>();
        Map<ReadKey, Coverage> coverages = new HashMap<>();
        Set<UUID> seen = new HashSet<>();

        for (ReadingEventItem item : items.stream().filter(Objects::nonNull).toList()) {
            String problem = problem(item);
            if (problem != null) {
                rejected.add(new Rejected(item.clientId(), problem));
                continue;
            }
            if (!seen.add(item.clientId()) || events.existsByUserIdAndClientId(userId, item.clientId())) {
                accepted.add(item.clientId());
                continue;
            }
            ReadingSession session = sessions.findByBookIdAndUserId(item.bookId(), userId).orElse(null);
            if (session == null) {
                rejected.add(new Rejected(item.clientId(), "Libro no encontrado"));
                continue;
            }
            int readNumber = item.readNumber() == null ? session.getReadNumber() : item.readNumber();
            if (readNumber < 1 || readNumber > session.getReadNumber()) {
                rejected.add(new Rejected(item.clientId(), "Lectura no válida"));
                continue;
            }
            Coverage coverage = coverages.computeIfAbsent(new ReadKey(item.bookId(), readNumber),
                    key -> coverageOf(key.bookId(), key.readNumber()));
            save(session, readNumber, item.clientId(), item.day(), item.from(), item.to(),
                    validPages(item.sourcePages()),
                    item.source() == null ? ReadingEventSource.READER : item.source(), coverage);
            accepted.add(item.clientId());
        }
        return new ReadingEventsResponse(accepted, rejected);
    }

    /**
     * Avance cargado a mano: anota lo que se avanzó o, si se corrige hacia atrás,
     * recorta lo anotado a mano ese día.
     */
    @Transactional
    public void recordManual(ReadingSession session, double from, double to, LocalDate day) {
        if (to > from) {
            save(session, session.getReadNumber(), UUID.randomUUID(), day, from, to, null,
                    ReadingEventSource.MANUAL, coverageOf(session.getBook().getId(), session.getReadNumber()));
        } else if (to < from) {
            trimManual(session, to, day);
        }
    }

    @Transactional(readOnly = true)
    public List<ReadingEventResponse> list(Long userId, Long bookId) {
        sessions.findByBookIdAndUserId(bookId, userId)
                .orElseThrow(() -> new ResourceNotFoundException("Libro no encontrado"));
        return events.findByBook(userId, bookId).stream().map(ReadingEventResponse::from).toList();
    }

    @Transactional
    public void delete(Long userId, Long eventId) {
        ReadingEvent event = events.findByIdAndUserId(eventId, userId)
                .orElseThrow(() -> new ResourceNotFoundException("Avance no encontrado"));
        events.delete(event);
        events.flush();
        recount(event.getBook().getId(), event.getReadNumber());
    }

    private void trimManual(ReadingSession session, double position, LocalDate day) {
        Long bookId = session.getBook().getId();
        for (ReadingEvent event : events.findByRead(bookId, session.getReadNumber())) {
            if (event.getSource() == ReadingEventSource.MANUAL && event.getDay().equals(day)
                    && event.getToPos() > position) {
                if (event.getFromPos() >= position) {
                    events.delete(event);
                } else {
                    event.setToPos(position);
                }
            }
        }
        events.flush();
        recount(bookId, session.getReadNumber());
    }

    /** Vuelve a calcular lo nuevo de cada avance de una lectura, en orden de registro. */
    private void recount(Long bookId, int readNumber) {
        Coverage coverage = new Coverage();
        for (ReadingEvent event : events.findByRead(bookId, readNumber)) {
            double fresh = coverage.add(event.getFromPos(), event.getToPos());
            event.setNewFraction(fresh);
            event.setPages(pages(event.getBook(), event.getSourcePages(), fresh));
        }
    }

    private Coverage coverageOf(Long bookId, int readNumber) {
        Coverage coverage = new Coverage();
        events.findByRead(bookId, readNumber).forEach(e -> coverage.add(e.getFromPos(), e.getToPos()));
        return coverage;
    }

    private void save(ReadingSession session, int readNumber, UUID clientId, LocalDate day, double from, double to,
                      Integer sourcePages, ReadingEventSource source, Coverage coverage) {
        double fresh = coverage.add(from, to);
        events.save(ReadingEvent.builder()
                .clientId(clientId)
                .book(session.getBook())
                .user(session.getUser())
                .readNumber(readNumber)
                .day(day)
                .fromPos(from)
                .toPos(to)
                .newFraction(fresh)
                .sourcePages(sourcePages)
                .pages(pages(session.getBook(), sourcePages, fresh))
                .source(source)
                .build());
    }

    private static Double pages(Book book, Integer sourcePages, double fraction) {
        Integer total = book.getPages() != null ? book.getPages() : sourcePages;
        return total == null ? null : fraction * total;
    }

    private static Integer validPages(Integer pages) {
        return pages == null || pages < 1 || pages > MAX_SOURCE_PAGES ? null : pages;
    }

    private static String problem(ReadingEventItem item) {
        if (item.clientId() == null) {
            return "Falta el identificador";
        }
        if (item.bookId() == null) {
            return "Falta el libro";
        }
        if (item.day() == null || !ClientDates.isRecent(item.day())) {
            return "Fecha no válida";
        }
        if (item.from() == null || item.to() == null || item.from() < 0 || item.to() > 1 || item.to() <= item.from()) {
            return "Tramo no válido";
        }
        return null;
    }
}
