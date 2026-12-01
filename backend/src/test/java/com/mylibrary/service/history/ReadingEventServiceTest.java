package com.mylibrary.service.history;

import com.mylibrary.domain.Book;
import com.mylibrary.domain.PhysicalBook;
import com.mylibrary.domain.ReadingEvent;
import com.mylibrary.domain.ReadingEventSource;
import com.mylibrary.domain.ReadingSession;
import com.mylibrary.domain.User;
import com.mylibrary.dto.history.ReadingEventItem;
import com.mylibrary.dto.history.ReadingEventsResponse;
import com.mylibrary.repository.ReadingEventRepository;
import com.mylibrary.repository.ReadingSessionRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.within;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

/** El repositorio de avances se simula con una lista, que es lo que el servicio vuelve a leer. */
@ExtendWith(MockitoExtension.class)
class ReadingEventServiceTest {

    @Mock
    private ReadingEventRepository events;
    @Mock
    private ReadingSessionRepository sessions;

    private final List<ReadingEvent> stored = new ArrayList<>();
    private final LocalDate today = LocalDate.now();

    private ReadingEventService service;
    private Book book;
    private ReadingSession session;

    @BeforeEach
    void setUp() {
        service = new ReadingEventService(events, sessions);
        User user = User.builder().id(1L).username("ana").email("a@a.com").password("x").build();
        book = PhysicalBook.builder().id(10L).title("Dune").author("Herbert").pages(400).user(user).build();
        session = ReadingSession.builder().id(100L).book(book).user(user).build();
        lenient().when(sessions.findByBookIdAndUserId(10L, 1L)).thenReturn(Optional.of(session));
        lenient().when(events.findByRead(10L, 1)).thenAnswer(inv -> new ArrayList<>(stored));
        lenient().when(events.save(any(ReadingEvent.class))).thenAnswer(inv -> {
            stored.add(inv.getArgument(0));
            return inv.getArgument(0);
        });
        lenient().doAnswer(inv -> {
            stored.remove(inv.<ReadingEvent>getArgument(0));
            return null;
        }).when(events).delete(any(ReadingEvent.class));
    }

    @Test
    void countsEachPartOfTheBookOnce() {
        ReadingEventsResponse response = service.record(1L, List.of(
                item(0.0, 0.10), item(0.05, 0.20), item(0.0, 0.10)));

        assertThat(response.accepted()).hasSize(3);
        assertThat(stored).extracting(ReadingEvent::getPages)
                .usingElementComparator((a, b) -> Math.abs(a - b) < 1e-6 ? 0 : Double.compare(a, b))
                .containsExactly(40.0, 40.0, 0.0);
    }

    @Test
    void whatWasAlreadyStoredIsNotCountedAgain() {
        service.record(1L, List.of(item(0.0, 0.5)));

        // Llega tarde un tramo anterior, que solapa
        service.record(1L, List.of(item(0.4, 0.6)));

        assertThat(stored.get(1).getNewFraction()).isCloseTo(0.1, within(1e-9));
    }

    @Test
    void resendingDoesNotDuplicate() {
        ReadingEventItem item = item(0.0, 0.1);
        when(events.existsByUserIdAndClientId(1L, item.clientId())).thenReturn(false, true);

        service.record(1L, List.of(item, item));
        ReadingEventsResponse again = service.record(1L, List.of(item));

        assertThat(again.accepted()).containsExactly(item.clientId());
        assertThat(stored).hasSize(1);
    }

    @Test
    void rejectsWrongItemsWithoutDroppingTheRest() {
        ReadingEventItem good = item(0.0, 0.1);
        List<ReadingEventItem> batch = List.of(
                item(0.5, 0.5),
                item(0.2, 1.2),
                ReadingEventItem.builder().clientId(UUID.randomUUID()).bookId(10L)
                        .day(today.plusDays(2)).from(0.0).to(0.1).build(),
                ReadingEventItem.builder().clientId(UUID.randomUUID()).bookId(10L)
                        .day(today).from(0.0).to(0.1).readNumber(2).build(),
                ReadingEventItem.builder().clientId(UUID.randomUUID()).bookId(99L)
                        .day(today).from(0.0).to(0.1).build(),
                good);

        ReadingEventsResponse response = service.record(1L, batch);

        assertThat(response.accepted()).containsExactly(good.clientId());
        assertThat(response.rejected()).extracting(ReadingEventsResponse.Rejected::reason)
                .containsExactly("Tramo no válido", "Tramo no válido", "Fecha no válida",
                        "Lectura no válida", "Libro no encontrado");
    }

    @Test
    void acceptsTomorrowForReadersAheadOfTheServer() {
        ReadingEventItem tomorrow = ReadingEventItem.builder().clientId(UUID.randomUUID()).bookId(10L)
                .day(today.plusDays(1)).from(0.0).to(0.1).build();

        assertThat(service.record(1L, List.of(tomorrow)).accepted()).hasSize(1);
    }

    @Test
    void withoutBookPagesUsesTheFilePagesOrNone() {
        book.setPages(null);

        service.record(1L, List.of(
                ReadingEventItem.builder().clientId(UUID.randomUUID()).bookId(10L)
                        .day(today).from(0.0).to(0.5).sourcePages(80).build(),
                item(0.5, 0.6)));

        assertThat(stored.get(0).getPages()).isCloseTo(40.0, within(1e-9));
        assertThat(stored.get(1).getPages()).isNull();
    }

    @Test
    void goingBackByHandTrimsWhatWasLoggedThatDay() {
        service.recordManual(session, 0.0, 0.5, today);

        service.recordManual(session, 0.5, 0.3, today);

        assertThat(stored).hasSize(1);
        assertThat(stored.get(0).getToPos()).isEqualTo(0.3);
        assertThat(stored.get(0).getPages()).isCloseTo(120.0, within(1e-9));
    }

    @Test
    void goingBackByHandKeepsWhatTheReaderAndOtherDaysLogged() {
        service.recordManual(session, 0.0, 0.2, today.minusDays(1));
        service.record(1L, List.of(item(0.2, 0.4)));
        service.recordManual(session, 0.4, 0.6, today);

        service.recordManual(session, 0.6, 0.1, today);

        assertThat(stored).extracting(ReadingEvent::getSource)
                .containsExactly(ReadingEventSource.MANUAL, ReadingEventSource.READER);
    }

    private ReadingEventItem item(double from, double to) {
        return ReadingEventItem.builder().clientId(UUID.randomUUID()).bookId(10L)
                .day(today).from(from).to(to).build();
    }
}
