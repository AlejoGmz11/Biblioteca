package com.mylibrary.service;

import com.mylibrary.domain.Book;
import com.mylibrary.domain.Saga;
import com.mylibrary.dto.saga.SagaBookResponse;
import com.mylibrary.dto.saga.SagaCover;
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
import com.mylibrary.service.saga.SagaBook;
import com.mylibrary.service.saga.SagaProgress;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.stream.Collectors;

/**
 * Sagas, trilogías y bilogías: cómo va cada una y qué sigue, y su edición (nombre, total,
 * orden, unir y eliminar). Terminado es tener alguna lectura completada, la misma definición
 * que usan las estadísticas.
 */
@Service
@RequiredArgsConstructor
public class SagaService {

    /** Cuántas portadas se devuelven para dibujar una saga. */
    private static final int COVERS = 3;

    private final SagaRepository sagaRepository;
    private final BookRepository bookRepository;
    private final ReadingHistoryService history;

    /** Todas las sagas con sus datos agregados: no hay una consulta por saga. */
    @Transactional(readOnly = true)
    public List<SagaResponse> list(Long userId) {
        Map<Long, List<SagaBook>> books = booksBySaga(bookRepository.findSagaBooks(userId), history.timesRead(userId));
        return sagaRepository.findByUserIdOrderByNameAsc(userId).stream()
                .map(saga -> toResponse(saga, books.getOrDefault(saga.getId(), List.of())))
                .toList();
    }

    @Transactional(readOnly = true)
    public SagaDetailResponse get(Long userId, Long sagaId) {
        return detail(userId, findOwned(userId, sagaId));
    }

    @Transactional
    public SagaDetailResponse update(Long userId, Long sagaId, SagaUpdateRequest request) {
        Saga saga = findOwned(userId, sagaId);
        String name = request.name().trim();
        if (name.isEmpty()) {
            throw new BadRequestException("El nombre es obligatorio");
        }
        sagaRepository.findByUserIdAndNameIgnoreCase(userId, name)
                .filter(other -> !other.getId().equals(sagaId))
                .ifPresent(other -> {
                    throw new DuplicateResourceException("Ya tenés una saga llamada «" + other.getName() + "»");
                });
        if (request.totalBooks() != null) {
            int least = leastTotal(sagaBooks(userId, sagaId));
            if (request.totalBooks() < least) {
                throw new BadRequestException(
                        "El total no puede ser menor que los libros que ya tenés en la saga (" + least + ")");
            }
        }
        saga.setName(name);
        saga.setTotalBooks(request.totalBooks());
        sagaRepository.flush();
        return detail(userId, saga);
    }

    /** Los libros reciben los números 1, 2, 3… según la lista. */
    @Transactional
    public SagaDetailResponse reorder(Long userId, Long sagaId, SagaOrderRequest request) {
        Saga saga = findOwned(userId, sagaId);
        List<Book> books = bookRepository.findBySagaIdAndUserId(sagaId, userId);
        Set<Long> ids = new HashSet<>(request.bookIds());
        Set<Long> own = books.stream().map(Book::getId).collect(Collectors.toSet());
        if (ids.size() != request.bookIds().size() || !ids.equals(own)) {
            throw new BadRequestException("La lista tiene que traer todos los libros de la saga, sin repetir ninguno");
        }
        Map<Long, Book> byId = books.stream().collect(Collectors.toMap(Book::getId, book -> book));
        for (int position = 0; position < request.bookIds().size(); position++) {
            byId.get(request.bookIds().get(position)).setSagaOrder(position + 1);
        }
        bookRepository.flush();
        return detail(userId, saga);
    }

    /** Pasa los libros de la otra saga a esta y la elimina. */
    @Transactional
    public SagaDetailResponse merge(Long userId, Long targetId, SagaMergeRequest request) {
        Saga target = findOwned(userId, targetId);
        if (request.sagaId().equals(targetId)) {
            throw new BadRequestException("Elegí otra saga para unir con esta");
        }
        Saga source = findOwned(userId, request.sagaId());
        bookRepository.findBySagaIdAndUserId(source.getId(), userId).forEach(book -> book.setSaga(target));
        if (target.getTotalBooks() == null) {
            target.setTotalBooks(source.getTotalBooks());
        }
        bookRepository.flush();
        sagaRepository.delete(source);
        sagaRepository.flush();
        return detail(userId, target);
    }

    /** Los libros pasan a ser autoconclusivos y pierden su número. */
    @Transactional
    public void delete(Long userId, Long sagaId) {
        Saga saga = findOwned(userId, sagaId);
        bookRepository.findBySagaIdAndUserId(sagaId, userId).forEach(book -> {
            book.setSaga(null);
            book.setSagaOrder(null);
        });
        bookRepository.flush();
        sagaRepository.delete(saga);
    }

    private SagaDetailResponse detail(Long userId, Saga saga) {
        List<SagaBook> books = sagaBooks(userId, saga.getId());
        return new SagaDetailResponse(
                toResponse(saga, books),
                books.stream().map(SagaService::toBookResponse).toList());
    }

    private List<SagaBook> sagaBooks(Long userId, Long sagaId) {
        Map<Long, Long> timesRead = history.timesRead(userId);
        return bookRepository.findSagaBooks(userId, sagaId).stream()
                .map(row -> SagaBook.of(row, timesRead.getOrDefault(row.id(), 0L)))
                .toList();
    }

    private static Map<Long, List<SagaBook>> booksBySaga(List<SagaBookRow> rows, Map<Long, Long> timesRead) {
        return rows.stream().collect(Collectors.groupingBy(
                SagaBookRow::sagaId,
                LinkedHashMap::new,
                Collectors.mapping(row -> SagaBook.of(row, timesRead.getOrDefault(row.id(), 0L)),
                        Collectors.toList())));
    }

    /** El total más bajo que tiene sentido: no puede ser menos que lo que ya hay en la saga. */
    private static int leastTotal(List<SagaBook> books) {
        int highest = books.stream().map(SagaBook::order).filter(Objects::nonNull)
                .mapToInt(Integer::intValue).max().orElse(0);
        return Math.max(highest, (int) SagaProgress.summarize(null, books).ownedCount());
    }

    private static SagaResponse toResponse(Saga saga, List<SagaBook> books) {
        SagaProgress.Summary summary = SagaProgress.summarize(saga.getTotalBooks(), books);
        return new SagaResponse(
                saga.getId(),
                saga.getName(),
                books.size(),
                summary.ownedCount(),
                saga.getTotalBooks(),
                summary.finishedCount(),
                summary.readingCount(),
                books.stream().limit(COVERS).map(b -> new SagaCover(b.id(), b.imageUrl(), b.imagePath())).toList(),
                summary.next());
    }

    private static SagaBookResponse toBookResponse(SagaBook book) {
        return new SagaBookResponse(book.id(), book.title(), book.author(), book.order(), book.status(),
                book.timesRead(), book.imageUrl(), book.imagePath(), book.rating(), book.progress());
    }

    private Saga findOwned(Long userId, Long sagaId) {
        return sagaRepository.findByIdAndUserId(sagaId, userId)
                .orElseThrow(() -> new ResourceNotFoundException("Saga no encontrada"));
    }
}
