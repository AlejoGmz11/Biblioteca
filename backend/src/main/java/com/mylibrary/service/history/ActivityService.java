package com.mylibrary.service.history;

import com.mylibrary.domain.ReadingEvent;
import com.mylibrary.domain.ReadingSession;
import com.mylibrary.domain.ReadingStatus;
import com.mylibrary.dto.stats.ActivityResponse;
import com.mylibrary.repository.ReadingEventRepository;
import com.mylibrary.repository.ReadingSessionRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.TreeMap;
import java.util.stream.Collectors;

/** Actividad día a día: páginas, rachas y ritmo de los libros en curso. */
@Service
@RequiredArgsConstructor
public class ActivityService {

    private static final int DAYS_BACK = 365;
    private static final int PACE_DAYS = 14;
    /** Con menos días activos en las dos semanas no se estima nada. */
    private static final int PACE_MIN_ACTIVE_DAYS = 3;

    private final ReadingEventRepository events;
    private final ReadingSessionRepository sessions;
    private final ReadingHistoryService history;

    @Transactional(readOnly = true)
    public ActivityResponse activity(Long userId, LocalDate localDate) {
        LocalDate today = ClientDates.orToday(localDate);
        LocalDate from = today.minusDays(DAYS_BACK - 1);
        List<ReadingEvent> recent = events.findSince(userId, from);
        List<LocalDate> activeDays = events.findActiveDays(userId);

        Map<LocalDate, Double> pages = recent.stream().collect(Collectors.groupingBy(
                ReadingEvent::getDay, TreeMap::new,
                Collectors.summingDouble(e -> e.getPages() == null ? 0 : e.getPages())));
        Map<LocalDate, Long> finished = history.completedReads(userId).stream()
                .map(ReadingHistoryService.CompletedRead::endDate)
                .filter(Objects::nonNull)
                .filter(day -> !day.isBefore(from) && !day.isAfter(today))
                .collect(Collectors.groupingBy(day -> day, Collectors.counting()));

        TreeMap<LocalDate, ActivityResponse.Day> days = new TreeMap<>();
        pages.forEach((day, total) -> days.put(day, new ActivityResponse.Day(day, round(total), true,
                finished.getOrDefault(day, 0L))));
        finished.forEach((day, count) -> days.putIfAbsent(day, new ActivityResponse.Day(day, 0, false, count)));

        return new ActivityResponse(
                activeDays.isEmpty() ? null : activeDays.get(0),
                new ArrayList<>(days.values()),
                currentStreak(activeDays, today),
                longestStreak(activeDays),
                paces(userId, recent, today));
    }

    /** Días seguidos con lectura que terminan hoy o ayer (hoy todavía se puede sumar). */
    static int currentStreak(List<LocalDate> sortedDays, LocalDate today) {
        int streak = 0;
        LocalDate expected = null;
        for (int i = sortedDays.size() - 1; i >= 0; i--) {
            LocalDate day = sortedDays.get(i);
            if (day.isAfter(today)) {
                continue;
            }
            if (expected == null) {
                if (day.isBefore(today.minusDays(1))) {
                    break;
                }
            } else if (!day.equals(expected)) {
                break;
            }
            streak++;
            expected = day.minusDays(1);
        }
        return streak;
    }

    static int longestStreak(List<LocalDate> sortedDays) {
        int best = 0;
        int run = 0;
        LocalDate previous = null;
        for (LocalDate day : sortedDays) {
            run = previous != null && previous.plusDays(1).equals(day) ? run + 1 : 1;
            best = Math.max(best, run);
            previous = day;
        }
        return best;
    }

    private List<ActivityResponse.Pace> paces(Long userId, List<ReadingEvent> recent, LocalDate today) {
        LocalDate since = today.minusDays(PACE_DAYS - 1);
        List<ActivityResponse.Pace> paces = new ArrayList<>();
        for (ReadingSession session : sessions.findAllByUserIdAndStatus(userId, ReadingStatus.READING)) {
            if (session.getProgress() == null || session.getProgress() >= 1) {
                continue;
            }
            List<ReadingEvent> current = recent.stream()
                    .filter(e -> e.getBook().getId().equals(session.getBook().getId()))
                    .filter(e -> e.getReadNumber() == session.getReadNumber() && !e.getDay().isBefore(since))
                    .toList();
            long activeDays = current.stream().map(ReadingEvent::getDay).distinct().count();
            double perDay = current.stream().mapToDouble(ReadingEvent::getNewFraction).sum() / PACE_DAYS;
            if (activeDays >= PACE_MIN_ACTIVE_DAYS && perDay > 0) {
                long remaining = (long) Math.ceil((1 - session.getProgress()) / perDay);
                paces.add(new ActivityResponse.Pace(session.getBook().getId(),
                        today.plus(remaining, ChronoUnit.DAYS)));
            }
        }
        return paces;
    }

    private static double round(double pages) {
        return Math.round(pages * 10) / 10.0;
    }
}
