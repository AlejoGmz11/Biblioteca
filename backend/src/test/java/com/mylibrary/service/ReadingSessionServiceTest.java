package com.mylibrary.service;

import com.mylibrary.domain.*;
import com.mylibrary.dto.session.ReadingSessionResponse;
import com.mylibrary.dto.session.ReadingSessionUpdateRequest;
import com.mylibrary.event.ReadingStatusChangedEvent;
import com.mylibrary.exception.BadRequestException;
import com.mylibrary.mapper.ReadingSessionMapper;
import com.mylibrary.repository.ReadingSessionRepository;
import com.mylibrary.service.history.ReadingEventService;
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
import static org.assertj.core.api.Assertions.assertThatThrownBy;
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
    @Mock
    private ReadingEventService readingEvents;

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

    @Test
    void finishingCompletesTheProgressWithoutRecordingPages() {
        session.setStatus(ReadingStatus.READING);
        session.setProgress(0.4);

        service.update(1L, 10L, ReadingSessionUpdateRequest.builder().status(ReadingStatus.FINISHED).build());

        assertThat(session.getProgress()).isEqualTo(1.0);
        verifyNoInteractions(readingEvents);
    }

    @Test
    void finishingCanRecordWhatWasLeft() {
        session.setStatus(ReadingStatus.READING);
        session.setProgress(0.4);
        LocalDate yesterday = LocalDate.now().minusDays(1);

        service.update(1L, 10L, ReadingSessionUpdateRequest.builder()
                .status(ReadingStatus.FINISHED).countPages(true).localDate(yesterday).build());

        assertThat(session.getEndDate()).isEqualTo(yesterday);
        verify(readingEvents).recordManual(session, 0.4, 1.0, yesterday);
    }

    @Test
    void backToPendingStartsANewRead() {
        session.setStatus(ReadingStatus.FINISHED);
        session.setEbookLocation("epubcfi(/6/8!/4/2)");
        session.setProgress(1.0);

        service.update(1L, 10L, ReadingSessionUpdateRequest.builder().status(ReadingStatus.PENDING).build());

        assertThat(session.getReadNumber()).isEqualTo(2);
        assertThat(session.getEbookLocation()).isNull();
        assertThat(session.getProgress()).isNull();
    }

    @Test
    void correctingAMistakenFinishKeepsTheSameRead() {
        pages(200);
        session.setStatus(ReadingStatus.FINISHED);
        session.setStartDate(LocalDate.now().minusDays(9));
        session.setEndDate(LocalDate.now().minusDays(1));
        session.setCurrentPage(50);
        session.setProgress(1.0);

        service.update(1L, 10L, ReadingSessionUpdateRequest.builder().status(ReadingStatus.READING).build());

        assertThat(session.getEndDate()).isNull();
        assertThat(session.getStartDate()).isEqualTo(LocalDate.now().minusDays(9));
        assertThat(session.getProgress()).isEqualTo(0.25);
        assertThat(session.getReadNumber()).isEqualTo(1);
        // Lo anotado a mano aquel día por encima de la página se descuenta
        verify(readingEvents).recordManual(session, 1.0, 0.25, LocalDate.now().minusDays(1));
    }

    @Test
    void progressComesFromThePageWhenTheBookHasPages() {
        pages(300);
        session.setStatus(ReadingStatus.READING);

        service.update(1L, 10L, ReadingSessionUpdateRequest.builder().currentPage(75).build());

        assertThat(session.getProgress()).isEqualTo(0.25);
    }

    @Test
    void theReaderProgressWinsOverThePage() {
        pages(300);
        session.setStatus(ReadingStatus.READING);

        service.update(1L, 10L, ReadingSessionUpdateRequest.builder().currentPage(75).progress(0.31).build());

        assertThat(session.getProgress()).isEqualTo(0.31);
    }

    @Test
    void browsingAFinishedBookKeepsItComplete() {
        pages(300);
        session.setStatus(ReadingStatus.FINISHED);
        session.setProgress(1.0);

        service.update(1L, 10L, ReadingSessionUpdateRequest.builder().currentPage(12).build());

        assertThat(session.getCurrentPage()).isEqualTo(12);
        assertThat(session.getProgress()).isEqualTo(1.0);
    }

    @Test
    void positionFromAPreviousReadIsIgnored() {
        session.setStatus(ReadingStatus.READING);
        session.setReadNumber(2);

        service.update(1L, 10L, ReadingSessionUpdateRequest.builder()
                .currentPage(200).readNumber(1).countPages(true).build());

        assertThat(session.getCurrentPage()).isNull();
        verifyNoInteractions(readingEvents);
    }

    @Test
    void manualProgressIsRecordedFromThePreviousOne() {
        pages(100);
        session.setStatus(ReadingStatus.READING);
        session.setProgress(0.2);

        service.update(1L, 10L, ReadingSessionUpdateRequest.builder().currentPage(35).countPages(true).build());

        verify(readingEvents).recordManual(session, 0.2, 0.35, LocalDate.now());
    }

    @Test
    void onlyMarkingThePositionRecordsNothing() {
        pages(100);
        session.setStatus(ReadingStatus.READING);

        service.update(1L, 10L, ReadingSessionUpdateRequest.builder().currentPage(35).countPages(false).build());

        assertThat(session.getProgress()).isEqualTo(0.35);
        verifyNoInteractions(readingEvents);
    }

    @Test
    void datesFarFromTodayAreRejected() {
        ReadingSessionUpdateRequest request = ReadingSessionUpdateRequest.builder()
                .status(ReadingStatus.READING).localDate(LocalDate.now().plusDays(3)).build();

        assertThatThrownBy(() -> service.update(1L, 10L, request)).isInstanceOf(BadRequestException.class);
    }

    @Test
    void endDateBeforeTheStartIsRejected() {
        session.setStartDate(LocalDate.now());
        ReadingSessionUpdateRequest request = ReadingSessionUpdateRequest.builder()
                .endDate(LocalDate.now().minusDays(1)).build();

        assertThatThrownBy(() -> service.update(1L, 10L, request)).isInstanceOf(BadRequestException.class);
    }

    private void pages(int pages) {
        session.getBook().setPages(pages);
    }
}
