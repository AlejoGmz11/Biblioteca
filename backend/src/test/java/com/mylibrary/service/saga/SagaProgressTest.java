package com.mylibrary.service.saga;

import com.mylibrary.domain.ReadingStatus;
import com.mylibrary.dto.saga.NextReadKind;
import com.mylibrary.dto.saga.NextReadResponse;
import org.junit.jupiter.api.Test;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

class SagaProgressTest {

    private static SagaBook book(long id, Integer order, ReadingStatus status, long timesRead) {
        return new SagaBook(id, "Libro " + id, "Autora", order, status, timesRead, null, null, null, null);
    }

    private static SagaBook unread(long id, Integer order) {
        return book(id, order, ReadingStatus.PENDING, 0);
    }

    private static SagaBook read(long id, Integer order) {
        return book(id, order, ReadingStatus.FINISHED, 1);
    }

    private static SagaBook reading(long id, Integer order) {
        return book(id, order, ReadingStatus.READING, 0);
    }

    private static NextReadResponse next(Integer total, SagaBook... books) {
        return SagaProgress.summarize(total, List.of(books)).next();
    }

    @Test
    void continuesWithTheBookBeingRead() {
        NextReadResponse next = next(null, read(1, 1), reading(2, 2), unread(3, 3));

        assertThat(next.kind()).isEqualTo(NextReadKind.CONTINUE);
        assertThat(next.bookId()).isEqualTo(2L);
    }

    @Test
    void continuingIgnoresGapsAndComesBeforeAnyUnreadBook() {
        NextReadResponse next = next(null, unread(1, 1), reading(3, 3));

        assertThat(next.kind()).isEqualTo(NextReadKind.CONTINUE);
        assertThat(next.bookId()).isEqualTo(3L);
    }

    @Test
    void withSeveralBooksBeingReadTheLowestNumberWins() {
        NextReadResponse next = next(null, reading(5, 4), reading(6, 2));

        assertThat(next.bookId()).isEqualTo(6L);
    }

    @Test
    void suggestsTheFirstUnreadBookByNumber() {
        // Llegan desordenados: el número manda
        NextReadResponse next = next(null, unread(3, 3), read(1, 1), unread(2, 2));

        assertThat(next.kind()).isEqualTo(NextReadKind.NEXT);
        assertThat(next.bookId()).isEqualTo(2L);
        assertThat(next.order()).isEqualTo(2);
    }

    @Test
    void booksWithoutANumberGoLast() {
        NextReadResponse next = next(null, unread(10, null), unread(2, 2));

        assertThat(next.bookId()).isEqualTo(2L);
        assertThat(next(null, read(2, 2), unread(10, null)).bookId()).isEqualTo(10L);
    }

    @Test
    void warnsAboutAMissingNumberInsteadOfSkippingToTheNextOne() {
        NextReadResponse next = next(null, read(1, 1), unread(3, 3));

        assertThat(next.kind()).isEqualTo(NextReadKind.MISSING);
        assertThat(next.missingOrder()).isEqualTo(2);
        assertThat(next.bookId()).isNull();
    }

    @Test
    void warnsAboutTheFirstMissingNumber() {
        assertThat(next(null, unread(4, 4)).missingOrder()).isEqualTo(1);
        assertThat(next(null, read(1, 1), unread(4, 4)).missingOrder()).isEqualTo(2);
    }

    @Test
    void booksWithoutANumberMayBeTheOnesThatAreMissing() {
        NextReadResponse next = next(null, read(1, 1), unread(3, 3), unread(9, null));

        assertThat(next.kind()).isEqualTo(NextReadKind.NEXT);
        assertThat(next.bookId()).isEqualTo(3L);
    }

    @Test
    void twoEditionsOfTheSameNumberCountAsOne() {
        SagaProgress.Summary summary = SagaProgress.summarize(null, List.of(
                read(1, 1), unread(11, 1), unread(2, 2), unread(22, 2)));

        assertThat(summary.ownedCount()).isEqualTo(2);
        assertThat(summary.finishedCount()).isEqualTo(1);
        assertThat(summary.next().bookId()).isEqualTo(2L);
    }

    @Test
    void anEditionAlreadyReadMakesTheWholeNumberRead() {
        NextReadResponse next = next(null, unread(11, 1), read(1, 1), unread(2, 2));

        assertThat(next.bookId()).isEqualTo(2L);
    }

    @Test
    void aBookBeingReadAgainCountsAsFinishedAndAsReading() {
        SagaProgress.Summary summary = SagaProgress.summarize(null, List.of(
                book(1, 1, ReadingStatus.READING, 1), unread(2, 2)));

        assertThat(summary.finishedCount()).isEqualTo(1);
        assertThat(summary.readingCount()).isEqualTo(1);
        assertThat(summary.next().kind()).isEqualTo(NextReadKind.CONTINUE);
    }

    @Test
    void aBookWithAnArchivedReadIsFinishedEvenIfItIsPendingAgain() {
        SagaProgress.Summary summary = SagaProgress.summarize(null, List.of(
                book(1, 1, ReadingStatus.PENDING, 2), unread(2, 2)));

        assertThat(summary.finishedCount()).isEqualTo(1);
        assertThat(summary.next().bookId()).isEqualTo(2L);
    }

    @Test
    void aFinishedSagaHasNothingNext() {
        SagaProgress.Summary summary = SagaProgress.summarize(null, List.of(read(1, 1), read(2, 2)));

        assertThat(summary.next()).isNull();
        assertThat(summary.finishedCount()).isEqualTo(2);
    }

    @Test
    void theTotalMakesMissingTheBooksYouDoNotHaveYet() {
        NextReadResponse next = next(3, read(1, 1), read(2, 2));

        assertThat(next.kind()).isEqualTo(NextReadKind.MISSING);
        assertThat(next.missingOrder()).isEqualTo(3);
        assertThat(next(2, read(1, 1), read(2, 2))).isNull();
    }

    @Test
    void aSingleBookWithoutNumberAndATotalMissesTheRest() {
        assertThat(next(3, read(1, null)).missingOrder()).isEqualTo(2);
        assertThat(next(null, read(1, null))).isNull();
    }

    @Test
    void aSagaOfOneBook() {
        assertThat(next(null, unread(1, null)).kind()).isEqualTo(NextReadKind.NEXT);
        assertThat(next(null, unread(1, 1)).bookId()).isEqualTo(1L);
    }

    @Test
    void anUnreadBookComesBeforeTheBooksYouStillDoNotHave() {
        NextReadResponse next = next(4, read(1, 1), unread(2, 2));

        assertThat(next.kind()).isEqualTo(NextReadKind.NEXT);
        assertThat(next.bookId()).isEqualTo(2L);
    }

    @Test
    void countsOnlyWhatHasBeenRead() {
        SagaProgress.Summary summary = SagaProgress.summarize(null, List.of(read(1, 1), unread(2, 2), unread(3, null)));

        assertThat(summary.ownedCount()).isEqualTo(3);
        assertThat(summary.finishedCount()).isEqualTo(1);
        assertThat(summary.readingCount()).isZero();
    }
}
