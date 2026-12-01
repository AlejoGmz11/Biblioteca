package com.mylibrary.service;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.mylibrary.domain.Book;
import com.mylibrary.domain.Category;
import com.mylibrary.domain.PastRead;
import com.mylibrary.domain.ReadingEvent;
import com.mylibrary.domain.ReadingSession;
import com.mylibrary.domain.ReadingStatus;
import com.mylibrary.dto.book.BookExport;
import com.mylibrary.dto.history.ReadResponse;
import com.mylibrary.dto.history.ReadingEventResponse;
import com.mylibrary.mapper.BookMapper;
import com.mylibrary.repository.BookRepository;
import com.mylibrary.repository.PastReadRepository;
import com.mylibrary.repository.ReadingEventRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.io.UncheckedIOException;
import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.stream.Collectors;
import java.util.stream.Stream;

@Service
@RequiredArgsConstructor
public class ExportService {

    private static final String CSV_HEADER =
            "id,title,author,isbn,pages,type,categories,saga,sagaOrder,status,startDate,endDate,rating,currentPage,"
                    + "notes,timesRead,lastFinished";
    /** Con estos caracteres al principio, las hojas de cálculo toman la celda como fórmula. */
    private static final String FORMULA_STARTS = "=+-@\t\r";

    private final BookRepository bookRepository;
    private final BookMapper bookMapper;
    private final ObjectMapper objectMapper;
    private final PastReadRepository pastReadRepository;
    private final ReadingEventRepository readingEventRepository;

    @Transactional(readOnly = true)
    public byte[] exportCsv(Long userId) {
        List<Book> books = bookRepository.findAllByUserIdOrderByCreatedAtDesc(userId);
        Map<Long, List<PastRead>> pastReads = pastReadsByBook(userId);
        StringBuilder sb = new StringBuilder(CSV_HEADER).append('\n');
        for (Book book : books) {
            ReadingSession s = book.getSession();
            List<PastRead> past = pastReads.getOrDefault(book.getId(), List.of());
            boolean finished = s != null && s.getStatus() == ReadingStatus.FINISHED;
            LocalDate lastFinished = Stream.concat(
                            past.stream().map(PastRead::getEndDate),
                            Stream.of(finished ? s.getEndDate() : null))
                    .filter(Objects::nonNull)
                    .max(LocalDate::compareTo)
                    .orElse(null);
            sb.append(csv(book.getId()))
                    .append(',').append(csv(book.getTitle()))
                    .append(',').append(csv(book.getAuthor()))
                    .append(',').append(csv(book.getIsbn()))
                    .append(',').append(csv(book.getPages()))
                    .append(',').append(csv(book.getBookType()))
                    .append(',').append(csv(book.getCategories().stream()
                            .map(Category::getName)
                            .collect(Collectors.joining("; "))))
                    .append(',').append(csv(book.getSaga() == null ? null : book.getSaga().getName()))
                    .append(',').append(csv(book.getSagaOrder()))
                    .append(',').append(csv(s == null ? null : s.getStatus()))
                    .append(',').append(csv(s == null ? null : s.getStartDate()))
                    .append(',').append(csv(s == null ? null : s.getEndDate()))
                    .append(',').append(csv(s == null ? null : s.getRating()))
                    .append(',').append(csv(s == null ? null : s.getCurrentPage()))
                    .append(',').append(csv(s == null ? null : s.getNotes()))
                    .append(',').append(csv(past.size() + (finished ? 1 : 0)))
                    .append(',').append(csv(lastFinished))
                    .append('\n');
        }
        return sb.toString().getBytes(StandardCharsets.UTF_8);
    }

    @Transactional(readOnly = true)
    public byte[] exportJson(Long userId) {
        Map<Long, List<PastRead>> pastReads = pastReadsByBook(userId);
        Map<Long, List<ReadingEvent>> events = readingEventRepository.findAllByUser(userId).stream()
                .collect(Collectors.groupingBy(e -> e.getBook().getId()));
        var books = bookRepository.findAllByUserIdOrderByCreatedAtDesc(userId).stream()
                .map(book -> new BookExport(
                        bookMapper.toResponse(book),
                        pastReads.getOrDefault(book.getId(), List.of()).stream().map(ReadResponse::from).toList(),
                        events.getOrDefault(book.getId(), List.of()).stream()
                                .map(ReadingEventResponse::from).toList()))
                .toList();
        try {
            return objectMapper.writerWithDefaultPrettyPrinter().writeValueAsBytes(books);
        } catch (JsonProcessingException e) {
            throw new UncheckedIOException("No se pudo generar el JSON de exportación", e);
        }
    }

    private Map<Long, List<PastRead>> pastReadsByBook(Long userId) {
        return pastReadRepository.findAllByUser(userId).stream()
                .collect(Collectors.groupingBy(p -> p.getBook().getId()));
    }

    private String csv(Object value) {
        if (value == null) {
            return "";
        }
        String text = value.toString();
        if (value instanceof String && !text.isEmpty() && FORMULA_STARTS.indexOf(text.charAt(0)) >= 0) {
            text = "'" + text;
        }
        if (text.contains(",") || text.contains("\"") || text.contains("\n") || text.contains("\r")) {
            return '"' + text.replace("\"", "\"\"") + '"';
        }
        return text;
    }
}
