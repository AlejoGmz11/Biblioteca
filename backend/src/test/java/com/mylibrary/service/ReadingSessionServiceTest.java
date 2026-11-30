package com.mylibrary.service;

import com.mylibrary.domain.*;
import com.mylibrary.dto.session.ReadingSessionResponse;
import com.mylibrary.dto.session.ReadingSessionUpdateRequest;
import com.mylibrary.event.ReadingStatusChangedEvent;
import com.mylibrary.mapper.ReadingSessionMapper;
import com.mylibrary.repository.ReadingSessionRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.context.ApplicationEventPublisher;

import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.within;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class ReadingSessionServiceTest {

    @Mock
    private ReadingSessionRepository sessionRepository;
    @Mock
    private ReadingSessionMapper sessionMapper;
    @Mock
    private ApplicationEventPublisher eventPublisher;

    @InjectMocks
    private ReadingSessionService service;

    private ReadingSession session;

    @BeforeEach
    void setUp() {
        User user = User.builder().id(1L).username("ana").email("a@a.com").password("x").build();
        Book book = PhysicalBook.builder().id(10L).title("Dune").author("Herbert").user(user).build();
        session = ReadingSession.builder().id(100L).book(book).user(user).status(ReadingStatus.PENDING).build();
        lenient().when(sessionRepository.findByBookIdAndUserId(10L, 1L)).thenReturn(Optional.of(session));
        lenient().when(sessionMapper.toResponse(any())).thenReturn(mock(ReadingSessionResponse.class));
    }

    @Test
    void movingToReadingSetsStartDateAndPublishesEvent() {
        service.update(1L, 10L, ReadingSessionUpdateRequest.builder().status(ReadingStatus.READING).build());

        assertThat(session.getStatus()).isEqualTo(ReadingStatus.READING);
        assertThat(session.getStartDate()).isEqualTo(LocalDate.now());

        ArgumentCaptor<ReadingStatusChangedEvent> captor =
                ArgumentCaptor.forClass(ReadingStatusChangedEvent.class);
        verify(eventPublisher).publishEvent(captor.capture());
        assertThat(captor.getValue().previousStatus()).isEqualTo(ReadingStatus.PENDING);
        assertThat(captor.getValue().newStatus()).isEqualTo(ReadingStatus.READING);
    }

    @Test
    void movingToFinishedSetsEndDate() {
        session.setStatus(ReadingStatus.READING);
        session.setStartDate(LocalDate.now().minusDays(5));

        service.update(1L, 10L, ReadingSessionUpdateRequest.builder()
                .status(ReadingStatus.FINISHED).rating(4.5).build());

        assertThat(session.getStatus()).isEqualTo(ReadingStatus.FINISHED);
        assertThat(session.getEndDate()).isEqualTo(LocalDate.now());
        assertThat(session.getRating()).isEqualTo(4.5);
    }

    @Test
    void ratingIsNormalizedToHalfStarSteps() {
        service.update(1L, 10L, ReadingSessionUpdateRequest.builder().rating(4.3).build());
        assertThat(session.getRating()).isEqualTo(4.5);

        service.update(1L, 10L, ReadingSessionUpdateRequest.builder().rating(3.1).build());
        assertThat(session.getRating()).isEqualTo(3.0);
    }

    @Test
    void backToPendingClearsProgress() {
        session.setStatus(ReadingStatus.READING);
        session.setStartDate(LocalDate.now().minusDays(2));
        session.setCurrentPage(120);

        service.update(1L, 10L, ReadingSessionUpdateRequest.builder().status(ReadingStatus.PENDING).build());

        assertThat(session.getStartDate()).isNull();
        assertThat(session.getEndDate()).isNull();
        assertThat(session.getCurrentPage()).isNull();
    }

    @Test
    void zeroRatingRemovesIt() {
        session.setRating(4.0);

        service.update(1L, 10L, ReadingSessionUpdateRequest.builder().rating(0.0).build());

        assertThat(session.getRating()).isNull();
    }

    @Test
    void positionWithoutAgeIsAlwaysAppliedAndStamped() {
        session.setPositionUpdatedAt(Instant.now().plus(1, ChronoUnit.HOURS));

        service.update(1L, 10L, ReadingSessionUpdateRequest.builder().currentPage(30).build());

        assertThat(session.getCurrentPage()).isEqualTo(30);
        assertThat(session.getPositionUpdatedAt()).isCloseTo(Instant.now(), within(5, ChronoUnit.SECONDS));
    }

    @Test
    void latePositionDoesNotOverwriteANewerOne() {
        Instant stored = Instant.now().minus(1, ChronoUnit.HOURS);
        session.setEbookLocation("epubcfi(/6/8!/4/2)");
        session.setPositionUpdatedAt(stored);

        service.update(1L, 10L, ReadingSessionUpdateRequest.builder()
                .ebookLocation("epubcfi(/6/2!/4/2)")
                .positionAgeMs(Duration.ofHours(2).toMillis())
                .notes("Las notas sí se guardan")
                .build());

        assertThat(session.getEbookLocation()).isEqualTo("epubcfi(/6/8!/4/2)");
        assertThat(session.getPositionUpdatedAt()).isEqualTo(stored);
        assertThat(session.getNotes()).isEqualTo("Las notas sí se guardan");
    }

    @Test
    void delayedPositionNewerThanTheStoredOneIsApplied() {
        session.setCurrentPage(10);
        session.setPositionUpdatedAt(Instant.now().minus(2, ChronoUnit.HOURS));

        service.update(1L, 10L, ReadingSessionUpdateRequest.builder()
                .currentPage(80)
                .positionAgeMs(Duration.ofHours(1).toMillis())
                .build());

        assertThat(session.getCurrentPage()).isEqualTo(80);
        // Se sella con el momento en que se leyó, no con el de llegada
        assertThat(session.getPositionUpdatedAt())
                .isCloseTo(Instant.now().minus(1, ChronoUnit.HOURS), within(5, ChronoUnit.SECONDS));
    }

    @Test
    void delayedPositionIsAppliedWhenNothingWasStampedYet() {
        service.update(1L, 10L, ReadingSessionUpdateRequest.builder()
                .currentPage(5)
                .positionAgeMs(Duration.ofDays(30).toMillis())
                .build());

        assertThat(session.getCurrentPage()).isEqualTo(5);
    }

    @Test
    void positionQueuedBeforeAResetIsIgnored() {
        session.setStatus(ReadingStatus.READING);
        session.setCurrentPage(120);
        service.update(1L, 10L, ReadingSessionUpdateRequest.builder().status(ReadingStatus.PENDING).build());

        service.update(1L, 10L, ReadingSessionUpdateRequest.builder()
                .currentPage(120)
                .positionAgeMs(Duration.ofMinutes(10).toMillis())
                .build());

        assertThat(session.getCurrentPage()).isNull();
    }

    @Test
    void notesAloneDoNotTouchThePositionStamp() {
        service.update(1L, 10L, ReadingSessionUpdateRequest.builder().notes("x").build());

        assertThat(session.getPositionUpdatedAt()).isNull();
    }

    @Test
    void noEventWhenStatusUnchanged() {
        service.update(1L, 10L, ReadingSessionUpdateRequest.builder().notes("Muy bueno").build());

        assertThat(session.getNotes()).isEqualTo("Muy bueno");
        verify(eventPublisher, never()).publishEvent(any(ReadingStatusChangedEvent.class));
    }
}
