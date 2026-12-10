package com.mylibrary.service;

import com.mylibrary.domain.Book;
import com.mylibrary.domain.PhysicalBook;
import com.mylibrary.domain.ReadingStatus;
import com.mylibrary.domain.Saga;
import com.mylibrary.domain.User;
import com.mylibrary.dto.saga.SagaDetailResponse;
import com.mylibrary.dto.saga.SagaMergeRequest;
import com.mylibrary.dto.saga.SagaOrderRequest;
import com.mylibrary.dto.saga.SagaResponse;
import com.mylibrary.dto.saga.SagaUpdateRequest;
import com.mylibrary.exception.BadRequestException;
import com.mylibrary.exception.DuplicateResourceException;
import com.mylibrary.exception.ResourceNotFoundException;
import com.mylibrary.repository.BookRepository;
import com.mylibrary.repository.SagaBookRow;
import com.mylibrary.repository.SagaRepository;
import com.mylibrary.service.history.ReadingHistoryService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.util.List;
import java.util.Map;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class SagaServiceTest {

    @Mock
    private SagaRepository sagas;
    @Mock
    private BookRepository books;
    @Mock
    private ReadingHistoryService history;

    private SagaService service;
    private final User user = User.builder().id(1L).username("ana").email("a@a.com").password("x").build();
    private Saga dune;

    @BeforeEach
    void setUp() {
        service = new SagaService(sagas, books, history);
        dune = Saga.builder().id(5L).name("Dune").user(user).build();
        lenient().when(sagas.findByIdAndUserId(5L, 1L)).thenReturn(Optional.of(dune));
        lenient().when(history.timesRead(1L)).thenReturn(Map.of());
    }

    private static SagaBookRow row(long id, long sagaId, Integer order, ReadingStatus status) {
        return new SagaBookRow(id, sagaId, "Libro " + id, "Herbert", order, status, null, null, null, null);
    }

    private Book book(long id, Saga saga, Integer order) {
        return PhysicalBook.builder().id(id).title("Libro " + id).author("Herbert").user(user)
                .saga(saga).sagaOrder(order).build();
    }

    @Test
    void listBuildsEverySagaFromOneQueryOfBooks() {
        Saga foundation = Saga.builder().id(6L).name("Fundación").user(user).totalBooks(7).build();
        when(sagas.findByUserIdOrderByNameAsc(1L)).thenReturn(List.of(dune, foundation));
        when(books.findSagaBooks(1L)).thenReturn(List.of(
                row(10, 5, 1, ReadingStatus.FINISHED), row(11, 5, 2, ReadingStatus.PENDING),
                row(20, 6, 1, ReadingStatus.READING)));
        when(history.timesRead(1L)).thenReturn(Map.of(10L, 1L));

        List<SagaResponse> list = service.list(1L);

        assertThat(list).extracting(SagaResponse::name).containsExactly("Dune", "Fundación");
        assertThat(list.get(0).finishedCount()).isEqualTo(1);
        assertThat(list.get(0).nextBook().bookId()).isEqualTo(11L);
        assertThat(list.get(1).readingCount()).isEqualTo(1);
        assertThat(list.get(1).totalBooks()).isEqualTo(7);
        assertThat(list.get(1).covers()).hasSize(1);
        verify(books, times(1)).findSagaBooks(1L);
        verify(history, times(1)).timesRead(1L);
    }

    @Test
    void aSagaOfAnotherUserIsNotFound() {
        assertThatThrownBy(() -> service.get(2L, 5L)).isInstanceOf(ResourceNotFoundException.class);
        assertThatThrownBy(() -> service.delete(2L, 5L)).isInstanceOf(ResourceNotFoundException.class);
        verify(sagas, never()).delete(any());
    }

    @Test
    void renamingToAnotherSagasNameConflicts() {
        Saga other = Saga.builder().id(6L).name("Fundación").user(user).build();
        when(sagas.findByUserIdAndNameIgnoreCase(1L, "fundación")).thenReturn(Optional.of(other));

        assertThatThrownBy(() -> service.update(1L, 5L, new SagaUpdateRequest(" fundación ", null)))
                .isInstanceOf(DuplicateResourceException.class)
                .hasMessageContaining("Fundación");
        assertThat(dune.getName()).isEqualTo("Dune");
    }

    @Test
    void changingOnlyTheCaseOfItsOwnNameIsAllowed() {
        when(sagas.findByUserIdAndNameIgnoreCase(1L, "DUNE")).thenReturn(Optional.of(dune));

        service.update(1L, 5L, new SagaUpdateRequest("DUNE", 6));

        assertThat(dune.getName()).isEqualTo("DUNE");
        assertThat(dune.getTotalBooks()).isEqualTo(6);
    }

    @Test
    void theTotalCannotBeLowerThanWhatTheSagaAlreadyHas() {
        when(books.findSagaBooks(1L, 5L)).thenReturn(List.of(
                row(10, 5, 1, ReadingStatus.FINISHED), row(11, 5, 4, ReadingStatus.PENDING)));

        assertThatThrownBy(() -> service.update(1L, 5L, new SagaUpdateRequest("Dune", 3)))
                .isInstanceOf(BadRequestException.class)
                .hasMessageContaining("(4)");
        assertThat(service.update(1L, 5L, new SagaUpdateRequest("Dune", 4)).saga().totalBooks()).isEqualTo(4);
    }

    @Test
    void sendingNoTotalClearsIt() {
        dune.setTotalBooks(3);

        service.update(1L, 5L, new SagaUpdateRequest("Dune", null));

        assertThat(dune.getTotalBooks()).isNull();
    }

    @Test
    void reorderNumbersTheBooksFromOneInTheGivenOrder() {
        Book first = book(10, dune, 1);
        Book second = book(11, dune, 2);
        Book third = book(12, dune, 7);
        when(books.findBySagaIdAndUserId(5L, 1L)).thenReturn(List.of(first, second, third));

        service.reorder(1L, 5L, new SagaOrderRequest(List.of(12L, 10L, 11L)));

        assertThat(third.getSagaOrder()).isEqualTo(1);
        assertThat(first.getSagaOrder()).isEqualTo(2);
        assertThat(second.getSagaOrder()).isEqualTo(3);
    }

    @Test
    void reorderNeedsEveryBookOfTheSagaExactlyOnce() {
        when(books.findBySagaIdAndUserId(5L, 1L)).thenReturn(List.of(book(10, dune, 1), book(11, dune, 2)));

        for (List<Long> ids : List.of(List.of(10L), List.of(10L, 10L), List.of(10L, 99L), List.of(10L, 11L, 12L))) {
            assertThatThrownBy(() -> service.reorder(1L, 5L, new SagaOrderRequest(ids)))
                    .isInstanceOf(BadRequestException.class);
        }
    }

    @Test
    void mergeMovesTheBooksAndDeletesTheOtherSaga() {
        Saga lower = Saga.builder().id(6L).name("dune").user(user).totalBooks(6).build();
        when(sagas.findByIdAndUserId(6L, 1L)).thenReturn(Optional.of(lower));
        Book moved = book(20, lower, 2);
        when(books.findBySagaIdAndUserId(6L, 1L)).thenReturn(List.of(moved));

        service.merge(1L, 5L, new SagaMergeRequest(6L));

        assertThat(moved.getSaga()).isSameAs(dune);
        assertThat(dune.getTotalBooks()).isEqualTo(6);
        verify(sagas).delete(lower);
    }

    @Test
    void mergeKeepsTheTotalOfTheSagaItIsMergedInto() {
        dune.setTotalBooks(3);
        Saga lower = Saga.builder().id(6L).name("dune").user(user).totalBooks(6).build();
        when(sagas.findByIdAndUserId(6L, 1L)).thenReturn(Optional.of(lower));

        service.merge(1L, 5L, new SagaMergeRequest(6L));

        assertThat(dune.getTotalBooks()).isEqualTo(3);
    }

    @Test
    void aSagaCannotBeMergedWithItself() {
        assertThatThrownBy(() -> service.merge(1L, 5L, new SagaMergeRequest(5L)))
                .isInstanceOf(BadRequestException.class);
        verify(sagas, never()).delete(any());
    }

    @Test
    void mergeWithASagaOfAnotherUserIsNotFound() {
        assertThatThrownBy(() -> service.merge(1L, 5L, new SagaMergeRequest(99L)))
                .isInstanceOf(ResourceNotFoundException.class);
    }

    @Test
    void deleteMakesTheBooksStandaloneAndClearsTheirNumbers() {
        Book first = book(10, dune, 1);
        Book second = book(11, dune, 2);
        when(books.findBySagaIdAndUserId(5L, 1L)).thenReturn(List.of(first, second));

        service.delete(1L, 5L);

        assertThat(first.getSaga()).isNull();
        assertThat(first.getSagaOrder()).isNull();
        assertThat(second.getSaga()).isNull();
        assertThat(second.getSagaOrder()).isNull();
        verify(sagas).delete(dune);
    }

    @Test
    void theDetailListsTheBooksWithTheirTimesRead() {
        when(books.findSagaBooks(1L, 5L)).thenReturn(List.of(
                row(10, 5, 1, ReadingStatus.READING), row(11, 5, 2, ReadingStatus.PENDING)));
        when(history.timesRead(1L)).thenReturn(Map.of(10L, 2L));

        SagaDetailResponse detail = service.get(1L, 5L);

        assertThat(detail.books()).extracting("timesRead").containsExactly(2L, 0L);
        assertThat(detail.saga().finishedCount()).isEqualTo(1);
        assertThat(detail.saga().readingCount()).isEqualTo(1);
    }
}
