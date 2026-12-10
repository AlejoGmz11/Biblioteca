package com.mylibrary.service.isbn;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.mylibrary.domain.IsbnCacheEntry;
import com.mylibrary.dto.isbn.IsbnLookupResponse;
import com.mylibrary.repository.BookIsbn;
import com.mylibrary.repository.BookRepository;
import com.mylibrary.repository.IsbnCacheRepository;
import lombok.extern.slf4j.Slf4j;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.stereotype.Service;

import java.time.Clock;
import java.time.LocalDateTime;
import java.util.Optional;

/**
 * Alta por ISBN. Valida el ISBN, mira primero la caché propia y solo llama al servicio externo si
 * no está o ha caducado. Al servicio solo viaja el ISBN: nunca el usuario ni su biblioteca. Los
 * errores del servicio no se guardan, y un resultado incompleto tampoco.
 */
@Service
@Slf4j
public class IsbnService {

    /** Lo que se averiguó del ISBN; {@code book} es nulo si el servicio no lo conoce. */
    private record Outcome(IsbnBook book) {
    }

    private final IsbnCacheRepository cache;
    private final BookRepository books;
    private final IsbnProvider provider;
    private final LookupLimiter limiter;
    private final ObjectMapper mapper;
    private final IsbnProperties props;
    private final Clock clock;

    public IsbnService(IsbnCacheRepository cache, BookRepository books, IsbnProvider provider,
                       LookupLimiter limiter, ObjectMapper mapper, IsbnProperties props, Clock clock) {
        this.cache = cache;
        this.books = books;
        this.provider = provider;
        this.limiter = limiter;
        this.mapper = mapper;
        this.props = props;
        this.clock = clock;
    }

    public IsbnLookupResponse lookup(Long userId, String rawIsbn) {
        Isbn isbn = Isbn.parse(rawIsbn);
        limiter.check(userId);

        Outcome outcome = fromCache(isbn).orElseGet(() -> fromProvider(isbn));
        Long existing = existingBookId(userId, isbn);

        IsbnBook book = outcome.book();
        if (book == null) {
            return new IsbnLookupResponse(isbn.isbn13(), false, null, null, null, null, null, null, null, existing);
        }
        return new IsbnLookupResponse(isbn.isbn13(), true, book.title(), book.author(), book.pages(),
                book.imageUrl(), book.description(), book.source(), book.sourceUrl(), existing);
    }

    // --- caché ---

    private Optional<Outcome> fromCache(Isbn isbn) {
        return cache.findById(isbn.isbn13())
                .filter(this::isFresh)
                .flatMap(entry -> read(isbn, entry));
    }

    private boolean isFresh(IsbnCacheEntry entry) {
        int days = entry.isFound() ? props.cacheDays() : props.missCacheDays();
        return entry.getFetchedAt().plusDays(days).isAfter(LocalDateTime.now(clock));
    }

    /** Vacío si la fila no se puede leer (formato antiguo): se vuelve a pedir y se sobrescribe. */
    private Optional<Outcome> read(Isbn isbn, IsbnCacheEntry entry) {
        if (!entry.isFound()) {
            return Optional.of(new Outcome(null));
        }
        try {
            return Optional.of(new Outcome(mapper.readValue(entry.getPayload(), IsbnBook.class)));
        } catch (JsonProcessingException | IllegalArgumentException e) {
            log.warn("Entrada de caché ilegible para el ISBN {}, se vuelve a consultar", isbn.isbn13());
            return Optional.empty();
        }
    }

    private Outcome fromProvider(Isbn isbn) {
        Optional<IsbnProvider.Result> result = provider.find(isbn);
        if (result.isEmpty()) {
            store(isbn, null);
            return new Outcome(null);
        }
        if (result.get().complete()) {
            store(isbn, result.get().book());
        }
        return new Outcome(result.get().book());
    }

    private void store(Isbn isbn, IsbnBook book) {
        try {
            cache.save(IsbnCacheEntry.builder()
                    .isbn13(isbn.isbn13())
                    .found(book != null)
                    .payload(book == null ? null : mapper.writeValueAsString(book))
                    .fetchedAt(LocalDateTime.now(clock))
                    .build());
        } catch (JsonProcessingException e) {
            log.warn("No se pudo guardar en caché el ISBN {}", isbn.isbn13(), e);
        } catch (DataIntegrityViolationException e) {
            // Dos búsquedas del mismo ISBN nuevo a la vez: ya lo guardó la otra
            log.debug("ISBN {} ya cacheado por otra petición", isbn.isbn13());
        }
    }

    // --- duplicados ---

    /** El libro más antiguo del usuario con este ISBN, aunque lo haya guardado con guiones o como ISBN-10. */
    private Long existingBookId(Long userId, Isbn isbn) {
        for (BookIsbn stored : books.findIsbns(userId)) {
            if (Isbn.tryParse(stored.isbn()).filter(isbn::equals).isPresent()) {
                return stored.id();
            }
        }
        return null;
    }
}
