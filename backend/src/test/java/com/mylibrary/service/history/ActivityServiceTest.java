package com.mylibrary.service.history;

import com.mylibrary.domain.Book;
import com.mylibrary.domain.PhysicalBook;
import com.mylibrary.domain.ReadingEvent;
import com.mylibrary.domain.ReadingSession;
import com.mylibrary.domain.ReadingStatus;
import com.mylibrary.dto.stats.ActivityResponse;
import com.mylibrary.repository.ReadingEventRepository;
import com.mylibrary.repository.ReadingSessionRepository;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.time.LocalDate;
import java.util.List;
import java.util.stream.IntStream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class ActivityServiceTest {

    @Mock
    private ReadingEventRepository events;
    @Mock
    private ReadingSessionRepository sessions;
    @Mock
    private ReadingHistoryService history;

    private final LocalDate today = LocalDate.now();
    private final Book book = PhysicalBook.builder().id(10L).title("Dune").author("Herbert").build();

    @Test
    void theStreakReachesTodayOrYesterday() {
        assertThat(ActivityService.currentStreak(daysAgo(3, 2, 1, 0), today)).isEqualTo(4);
        assertThat(ActivityService.currentStreak(daysAgo(5, 2, 1), today)).isEqualTo(2);
        assertThat(ActivityService.currentStreak(daysAgo(4, 3, 2), today)).isZero();
        assertThat(ActivityService.currentStreak(List.of(), today)).isZero();
    }

    @Test
    void theLongestStreakCanBeOld() {
        assertThat(ActivityService.longestStreak(daysAgo(40, 39, 38, 37, 10, 9, 0))).isEqualTo(4);
        assertThat(ActivityService.longestStreak(List.of())).isZero();
    }

    @Test
    void estimatesTheFinishFromTheLastTwoWeeks() {
        reading(0.5);
        // 7/128 en cada uno de 4 días → 1/64 al día en dos semanas → 32 días para la mitad que falta
        when(events.findSince(any(), any())).thenReturn(IntStream.range(0, 4)
                .mapToObj(i -> event(today.minusDays(i), 7.0 / 128)).toList());

        ActivityResponse activity = service();

        assertThat(activity.paces()).containsExactly(new ActivityResponse.Pace(10L, today.plusDays(32)));
    }

    @Test
    void doesNotEstimateWithFewerThanThreeActiveDays() {
        reading(0.5);
        when(events.findSince(any(), any())).thenReturn(List.of(
                event(today, 0.1), event(today, 0.1), event(today.minusDays(1), 0.1),
                event(today.minusDays(20), 0.1)));

        assertThat(service().paces()).isEmpty();
    }

    private ActivityResponse service() {
        return new ActivityService(events, sessions, history).activity(1L, today);
    }

    private void reading(double progress) {
        when(sessions.findAllByUserIdAndStatus(1L, ReadingStatus.READING)).thenReturn(List.of(
                ReadingSession.builder().book(book).status(ReadingStatus.READING).progress(progress).build()));
    }

    private ReadingEvent event(LocalDate day, double fraction) {
        return ReadingEvent.builder().book(book).readNumber(1).day(day).newFraction(fraction).build();
    }

    private List<LocalDate> daysAgo(int... days) {
        return IntStream.of(days).mapToObj(today::minusDays).toList();
    }
}
