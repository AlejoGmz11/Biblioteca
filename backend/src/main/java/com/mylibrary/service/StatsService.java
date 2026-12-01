package com.mylibrary.service;

import com.mylibrary.domain.Book;
import com.mylibrary.domain.ReadingStatus;
import com.mylibrary.dto.stats.StatsResponse;
import com.mylibrary.repository.BookRepository;
import com.mylibrary.repository.ReadingSessionRepository;
import com.mylibrary.service.history.ReadingHistoryService;
import com.mylibrary.service.history.ReadingHistoryService.CompletedRead;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDate;
import java.time.YearMonth;
import java.time.format.DateTimeFormatter;
import java.time.temporal.ChronoUnit;
import java.util.*;
import java.util.stream.Collectors;

/** Estadísticas del panel, sobre las lecturas completadas: las releídas cuentan cada vez. */
@Service
@RequiredArgsConstructor
public class StatsService {

    private static final DateTimeFormatter MONTH_FORMAT = DateTimeFormatter.ofPattern("yyyy-MM");
    private static final DateTimeFormatter DAY_FORMAT   = DateTimeFormatter.ofPattern("yyyy-MM-dd");
    private static final int MONTHS_BACK = 12;
    private static final int DAYS_BACK   = 365;
    private static final int RECENT_FINISHED = 6;

    private final BookRepository bookRepository;
    private final ReadingSessionRepository sessionRepository;
    private final ReadingHistoryService history;

    @Transactional(readOnly = true)
    public StatsResponse dashboard(Long userId) {
        Map<String, Long> byStatus = new LinkedHashMap<>();
        for (ReadingStatus status : ReadingStatus.values()) {
            byStatus.put(status.name(), sessionRepository.countByUserIdAndStatus(userId, status));
        }

        List<CompletedRead> reads = history.completedReads(userId);

        return StatsResponse.builder()
                .totalBooks(bookRepository.countByUserId(userId))
                .booksByStatus(byStatus)
                .totalPagesRead(totalPagesRead(reads))
                .booksPerMonth(booksPerMonth(reads))
                .pagesPerMonth(pagesPerMonth(reads))
                .avgDaysPerBook(avgDaysPerBook(reads))
                .ratingDistribution(ratingDistribution(reads))
                .activityDays(activityDays(reads))
                .booksFinishedThisYear(booksFinishedThisYear(reads))
                .recentlyFinished(recentlyFinished(reads))
                .build();
    }

    private long totalPagesRead(List<CompletedRead> reads) {
        return reads.stream()
                .map(r -> r.book().getPages())
                .filter(Objects::nonNull)
                .mapToLong(Integer::longValue)
                .sum();
    }

    /**
     * Cada libro una vez, con su última lectura. Los más recientes primero; sin fecha
     * de fin al final y, a igual fecha, el último añadido.
     */
    private List<StatsResponse.RecentBook> recentlyFinished(List<CompletedRead> reads) {
        Comparator<CompletedRead> newestFirst = Comparator
                .comparing(CompletedRead::endDate, Comparator.nullsLast(Comparator.<LocalDate>reverseOrder()))
                .thenComparing(r -> r.book().getSession().getId(), Comparator.<Long>reverseOrder());

        Set<Long> seen = new HashSet<>();
        return reads.stream()
                .sorted(newestFirst)
                .filter(r -> seen.add(r.book().getId()))
                .limit(RECENT_FINISHED)
                .map(r -> StatsResponse.RecentBook.builder()
                        .bookId(r.book().getId())
                        .title(r.book().getTitle())
                        .author(r.book().getAuthor())
                        .imageUrl(r.book().getImageUrl())
                        .imagePath(r.book().getImagePath())
                        .endDate(r.endDate())
                        .rating(r.rating())
                        .build())
                .toList();
    }

    private List<StatsResponse.MonthCount> booksPerMonth(List<CompletedRead> reads) {
        Map<YearMonth, Long> counts = reads.stream()
                .filter(r -> r.endDate() != null)
                .collect(Collectors.groupingBy(r -> YearMonth.from(r.endDate()), Collectors.counting()));

        return buildMonthSlots(counts);
    }

    private List<StatsResponse.MonthCount> pagesPerMonth(List<CompletedRead> reads) {
        Map<YearMonth, Long> counts = reads.stream()
                .filter(r -> r.endDate() != null && r.book().getPages() != null)
                .collect(Collectors.groupingBy(
                        r -> YearMonth.from(r.endDate()),
                        Collectors.summingLong(r -> r.book().getPages())
                ));

        return buildMonthSlots(counts);
    }

    private List<StatsResponse.MonthCount> buildMonthSlots(Map<YearMonth, Long> counts) {
        YearMonth current = YearMonth.from(LocalDate.now());
        List<StatsResponse.MonthCount> result = new ArrayList<>(MONTHS_BACK);
        for (int i = MONTHS_BACK - 1; i >= 0; i--) {
            YearMonth month = current.minusMonths(i);
            result.add(StatsResponse.MonthCount.builder()
                    .month(month.format(MONTH_FORMAT))
                    .count(counts.getOrDefault(month, 0L))
                    .build());
        }
        return result;
    }

    /** Cada libro leído una vez, con su valoración actual. */
    private Map<Integer, Long> ratingDistribution(List<CompletedRead> reads) {
        Map<Integer, Long> dist = new LinkedHashMap<>();
        for (int i = 1; i <= 5; i++) dist.put(i, 0L);
        Set<Long> seen = new HashSet<>();
        reads.stream()
                .map(CompletedRead::book)
                .filter(book -> seen.add(book.getId()))
                .map(Book::getSession)
                .filter(s -> s != null && s.getRating() != null)
                .forEach(s -> {
                    int star = (int) Math.round(s.getRating());
                    star = Math.max(1, Math.min(5, star));
                    dist.merge(star, 1L, Long::sum);
                });
        return dist;
    }

    private List<StatsResponse.DayCount> activityDays(List<CompletedRead> reads) {
        LocalDate today = LocalDate.now();
        LocalDate from  = today.minusDays(DAYS_BACK - 1);

        Map<LocalDate, Long> counts = reads.stream()
                .filter(r -> r.endDate() != null && !r.endDate().isBefore(from))
                .collect(Collectors.groupingBy(CompletedRead::endDate, Collectors.counting()));

        List<StatsResponse.DayCount> result = new ArrayList<>(DAYS_BACK);
        for (long i = DAYS_BACK - 1; i >= 0; i--) {
            LocalDate day = today.minusDays(i);
            result.add(StatsResponse.DayCount.builder()
                    .date(day.format(DAY_FORMAT))
                    .count(counts.getOrDefault(day, 0L))
                    .build());
        }
        return result;
    }

    private long booksFinishedThisYear(List<CompletedRead> reads) {
        int year = LocalDate.now().getYear();
        return reads.stream()
                .filter(r -> r.endDate() != null && r.endDate().getYear() == year)
                .count();
    }

    private double avgDaysPerBook(List<CompletedRead> reads) {
        return reads.stream()
                .filter(r -> r.startDate() != null && r.endDate() != null)
                .mapToLong(r -> ChronoUnit.DAYS.between(r.startDate(), r.endDate()) + 1)
                .average()
                .orElse(0.0);
    }
}
