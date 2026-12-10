package com.mylibrary.service.isbn;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.mylibrary.domain.IsbnCacheEntry;
import com.mylibrary.dto.isbn.IsbnLookupResponse;
import com.mylibrary.exception.BadRequestException;
import com.mylibrary.exception.ExternalServiceException;
import com.mylibrary.exception.TooManyRequestsException;
import com.mylibrary.repository.BookIsbn;
import com.mylibrary.repository.BookRepository;
import com.mylibrary.repository.IsbnCacheRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.dao.DataIntegrityViolationException;

import java.time.Instant;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class IsbnServiceTest {

    private static final long USER = 7L;
    private static final String ISBN = "9780306406157";
    private static final LocalDateTime NOW = LocalDateTime.of(2026, 12, 10, 12, 0);

    private final IsbnBook book = new IsbnBook("El año del pingüino", "Ana Pérez", 493,
            "http://covers.test/b/id/1-L.jpg", null, "Open Library", "http://ol.test/books/OL20M");

    @Mock
    private IsbnCacheRepository cache;
    @Mock
    private BookRepository books;
    @Mock
    private IsbnProvider provider;

    private final MutableClock clock = new MutableClock(Instant.parse("2026-12-10T12:00:00Z"));
    private final ObjectMapper mapper = new ObjectMapper();
    private IsbnService service;

    @BeforeEach
    void setUp() {
        IsbnProperties props = new IsbnProperties("", "", "", 90, 7, 5, 30);
        service = new IsbnService(cache, books, provider, new LookupLimiter(clock, props), mapper, props, clock);
    }

    // --- el servicio externo ---

    @Test
    void asksTheProviderAndRemembersWhatItFound() {
        when(provider.find(Isbn.parse(ISBN))).thenReturn(Optional.of(new IsbnProvider.Result(book, true)));

        IsbnLookupResponse response = service.lookup(USER, "978-0-306-40615-7");

        assertThat(response.isbn13()).isEqualTo(ISBN);
        assertThat(response.found()).isTrue();
        assertThat(response.title()).isEqualTo("El año del pingüino");
        assertThat(response.author()).isEqualTo("Ana Pérez");
        assertThat(response.pages()).isEqualTo(493);
        assertThat(response.imageUrl()).isEqualTo("http://covers.test/b/id/1-L.jpg");
        assertThat(response.source()).isEqualTo("Open Library");
        assertThat(response.sourceUrl()).isEqualTo("http://ol.test/books/OL20M");
        assertThat(response.existingBookId()).isNull();

        IsbnCacheEntry saved = savedEntry();
        assertThat(saved.getIsbn13()).isEqualTo(ISBN);
        assertThat(saved.isFound()).isTrue();
        assertThat(saved.getPayload()).contains("\"title\":\"El año del pingüino\"");
        assertThat(saved.getFetchedAt()).isEqualTo(NOW);
    }

    @Test
    void anUnknownIsbnIsAnAnswerNotAnErrorAndIsRemembered() {
        when(provider.find(Isbn.parse(ISBN))).thenReturn(Optional.empty());

        IsbnLookupResponse response = service.lookup(USER, ISBN);

        assertThat(response.found()).isFalse();
        assertThat(response.isbn13()).isEqualTo(ISBN);
        assertThat(response.title()).isNull();
        IsbnCacheEntry saved = savedEntry();
        assertThat(saved.isFound()).isFalse();
        assertThat(saved.getPayload()).isNull();
    }

    @Test
    void aFailureOfTheProviderIsNeverCached() {
        when(provider.find(Isbn.parse(ISBN))).thenThrow(new ExternalServiceException("caído", null));

        assertThatThrownBy(() -> service.lookup(USER, ISBN)).isInstanceOf(ExternalServiceException.class);

        verify(cache, never()).save(any());
    }

    @Test
    void anIncompleteResultIsShownButNotCached() {
        IsbnBook withoutAuthor = new IsbnBook("El año del pingüino", null, 493, null, null, "Open Library", "http://ol.test/x");
        when(provider.find(Isbn.parse(ISBN))).thenReturn(Optional.of(new IsbnProvider.Result(withoutAuthor, false)));

        IsbnLookupResponse response = service.lookup(USER, ISBN);

        assertThat(response.found()).isTrue();
        assertThat(response.author()).isNull();
        verify(cache, never()).save(any());
    }

    @Test
    void twoSearchesOfTheSameNewIsbnAtOnceBothAnswer() {
        when(provider.find(Isbn.parse(ISBN))).thenReturn(Optional.of(new IsbnProvider.Result(book, true)));
        when(cache.save(any())).thenThrow(new DataIntegrityViolationException("duplicada"));

        assertThat(service.lookup(USER, ISBN).found()).isTrue();
    }

    // --- la caché ---

    @Test
    void aFreshFoundBookComesFromTheCacheWithoutCallingTheProvider() throws Exception {
        when(cache.findById(ISBN)).thenReturn(Optional.of(entry(true, mapper.writeValueAsString(book), NOW.minusDays(89))));

        IsbnLookupResponse response = service.lookup(USER, ISBN);

        assertThat(response.found()).isTrue();
        assertThat(response.title()).isEqualTo("El año del pingüino");
        assertThat(response.author()).isEqualTo("Ana Pérez");
        verifyNoInteractions(provider);
        verify(cache, never()).save(any());
    }

    @Test
    void aFreshUnknownIsbnIsNotAskedAgain() {
        when(cache.findById(ISBN)).thenReturn(Optional.of(entry(false, null, NOW.minusDays(6))));

        assertThat(service.lookup(USER, ISBN).found()).isFalse();

        verifyNoInteractions(provider);
    }

    @Test
    void aFoundBookIsRefreshedAfterNinetyDays() throws Exception {
        when(cache.findById(ISBN)).thenReturn(Optional.of(entry(true, mapper.writeValueAsString(book), NOW.minusDays(91))));
        when(provider.find(Isbn.parse(ISBN))).thenReturn(Optional.of(new IsbnProvider.Result(book, true)));

        service.lookup(USER, ISBN);

        verify(provider).find(Isbn.parse(ISBN));
        verify(cache).save(any());
    }

    @Test
    void anUnknownIsbnIsAskedAgainAfterAWeek() {
        when(cache.findById(ISBN)).thenReturn(Optional.of(entry(false, null, NOW.minusDays(8))));
        when(provider.find(Isbn.parse(ISBN))).thenReturn(Optional.of(new IsbnProvider.Result(book, true)));

        assertThat(service.lookup(USER, ISBN).found()).isTrue();
    }

    @Test
    void anUnreadableCacheRowIsAskedAgainAndOverwritten() {
        when(cache.findById(ISBN)).thenReturn(Optional.of(entry(true, "{no es json", NOW.minusDays(1))));
        when(provider.find(Isbn.parse(ISBN))).thenReturn(Optional.of(new IsbnProvider.Result(book, true)));

        assertThat(service.lookup(USER, ISBN).found()).isTrue();

        assertThat(savedEntry().getPayload()).contains("El año del pingüino");
    }

    // --- duplicados ---

    @Test
    void warnsWhenTheUserAlreadyHasTheBookHoweverTheyWroteItsIsbn() {
        when(provider.find(Isbn.parse(ISBN))).thenReturn(Optional.of(new IsbnProvider.Result(book, true)));
        when(books.findIsbns(USER)).thenReturn(List.of(
                new BookIsbn(3L, "no tiene"),                 // no es un ISBN: se ignora
                new BookIsbn(4L, "978-0-306-40614-0"),        // otro libro
                new BookIsbn(5L, "0-306-40615-2"),            // el mismo, como ISBN-10 con guiones
                new BookIsbn(9L, "978 0 306 40615 7")));      // y otra copia

        assertThat(service.lookup(USER, ISBN).existingBookId()).isEqualTo(5L);
    }

    @Test
    void warnsAboutADuplicateEvenWhenTheProviderDoesNotKnowTheBook() {
        when(provider.find(Isbn.parse(ISBN))).thenReturn(Optional.empty());
        when(books.findIsbns(USER)).thenReturn(List.of(new BookIsbn(8L, ISBN)));

        IsbnLookupResponse response = service.lookup(USER, ISBN);

        assertThat(response.found()).isFalse();
        assertThat(response.existingBookId()).isEqualTo(8L);
    }

    @Test
    void noDuplicateWhenNothingMatches() {
        when(provider.find(Isbn.parse(ISBN))).thenReturn(Optional.empty());
        when(books.findIsbns(USER)).thenReturn(List.of(new BookIsbn(4L, "9788437604947")));

        assertThat(service.lookup(USER, ISBN).existingBookId()).isNull();
    }

    // --- entrada y límites ---

    @Test
    void anInvalidIsbnIsRejectedBeforeAnythingElse() {
        assertThatThrownBy(() -> service.lookup(USER, "9780306406158")).isInstanceOf(BadRequestException.class);

        verifyNoInteractions(provider, cache, books);
    }

    @Test
    void eachUserCanSearchOnlyAFewTimesPerMinute() {
        when(provider.find(Isbn.parse(ISBN))).thenReturn(Optional.empty());
        for (int i = 0; i < 30; i++) {
            service.lookup(USER, ISBN);
        }

        assertThatThrownBy(() -> service.lookup(USER, ISBN)).isInstanceOf(TooManyRequestsException.class);
        // Otro usuario no se ve afectado
        assertThat(service.lookup(USER + 1, ISBN).found()).isFalse();
    }

    private IsbnCacheEntry savedEntry() {
        ArgumentCaptor<IsbnCacheEntry> saved = ArgumentCaptor.forClass(IsbnCacheEntry.class);
        verify(cache).save(saved.capture());
        return saved.getValue();
    }

    private static IsbnCacheEntry entry(boolean found, String payload, LocalDateTime fetchedAt) {
        return IsbnCacheEntry.builder().isbn13(ISBN).found(found).payload(payload).fetchedAt(fetchedAt).build();
    }
}
