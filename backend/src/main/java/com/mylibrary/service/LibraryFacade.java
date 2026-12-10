package com.mylibrary.service;

import com.mylibrary.domain.BookType;
import com.mylibrary.domain.ReadingStatus;
import com.mylibrary.dto.PageResponse;
import com.mylibrary.dto.book.BookRequest;
import com.mylibrary.dto.book.BookResponse;
import com.mylibrary.dto.book.ShelfBookResponse;
import com.mylibrary.dto.category.CategoryRequest;
import com.mylibrary.dto.category.CategoryResponse;
import com.mylibrary.dto.history.BookHistoryResponse;
import com.mylibrary.dto.history.ReadRequest;
import com.mylibrary.dto.history.ReadResponse;
import com.mylibrary.dto.history.ReadingEventItem;
import com.mylibrary.dto.history.ReadingEventResponse;
import com.mylibrary.dto.history.ReadingEventsResponse;
import com.mylibrary.dto.isbn.IsbnLookupResponse;
import com.mylibrary.dto.saga.SagaDetailResponse;
import com.mylibrary.dto.saga.SagaMergeRequest;
import com.mylibrary.dto.saga.SagaOrderRequest;
import com.mylibrary.dto.saga.SagaResponse;
import com.mylibrary.dto.saga.SagaUpdateRequest;
import com.mylibrary.dto.session.ReadingSessionResponse;
import com.mylibrary.dto.session.ReadingSessionUpdateRequest;
import com.mylibrary.dto.stats.ActivityResponse;
import com.mylibrary.dto.stats.StatsResponse;
import com.mylibrary.dto.user.ChangePasswordRequest;
import com.mylibrary.dto.user.UpdateProfileRequest;
import com.mylibrary.dto.user.UserResponse;
import com.mylibrary.service.ebook.EbookOpenResult;
import com.mylibrary.service.history.ActivityService;
import com.mylibrary.service.history.ReadingEventService;
import com.mylibrary.service.history.ReadingHistoryService;
import com.mylibrary.service.isbn.IsbnService;
import com.mylibrary.service.storage.CoverImage;
import lombok.RequiredArgsConstructor;
import org.springframework.core.io.Resource;
import org.springframework.data.domain.Pageable;
import org.springframework.stereotype.Service;
import org.springframework.web.multipart.MultipartFile;

import java.time.LocalDate;
import java.util.List;

/**
 * Facade Pattern: single, simplified entry point to the service layer.
 * Controllers depend on this class only, keeping them thin and decoupled from
 * the individual services behind it.
 */
@Service
@RequiredArgsConstructor
public class LibraryFacade {

    private final BookService bookService;
    private final ReadingSessionService sessionService;
    private final CategoryService categoryService;
    private final SagaService sagaService;
    private final StatsService statsService;
    private final ExportService exportService;
    private final ImageService imageService;
    private final CoverService coverService;
    private final EbookService ebookService;
    private final UserService userService;
    private final ReadingHistoryService historyService;
    private final ReadingEventService eventService;
    private final ActivityService activityService;
    private final IsbnService isbnService;

    // --- Books ---

    public PageResponse<BookResponse> listBooks(Long userId, ReadingStatus status, Long categoryId,
                                                BookType type, String author, String search,
                                                String saga, Integer rating, Pageable pageable) {
        return bookService.list(userId, status, categoryId, type, author, search, saga, rating, pageable);
    }

    public CoverImage loadCover(Long userId, Long bookId) {
        return coverService.load(userId, bookId);
    }

    public List<ShelfBookResponse> listShelf(Long userId) {
        return bookService.shelf(userId);
    }

    public BookResponse getBook(Long userId, Long bookId) {
        return bookService.get(userId, bookId);
    }

    public BookResponse createBook(Long userId, BookRequest request) {
        return bookService.create(userId, request);
    }

    public BookResponse updateBook(Long userId, Long bookId, BookRequest request) {
        return bookService.update(userId, bookId, request);
    }

    public void deleteBook(Long userId, Long bookId) {
        bookService.delete(userId, bookId);
    }

    /** Datos de un libro por su ISBN, y si el usuario ya lo tiene. */
    public IsbnLookupResponse lookupIsbn(Long userId, String isbn) {
        return isbnService.lookup(userId, isbn);
    }

    // --- Reading sessions ---

    public ReadingSessionResponse getSession(Long userId, Long bookId) {
        return sessionService.get(userId, bookId);
    }

    public ReadingSessionResponse updateSession(Long userId, Long bookId, ReadingSessionUpdateRequest request) {
        return sessionService.update(userId, bookId, request);
    }

    // --- Reading history ---

    public BookHistoryResponse readingHistory(Long userId, Long bookId) {
        return historyService.history(userId, bookId);
    }

    public ReadResponse addRead(Long userId, Long bookId, ReadRequest request) {
        return historyService.add(userId, bookId, request);
    }

    public ReadResponse updateRead(Long userId, Long bookId, Long readId, ReadRequest request) {
        return historyService.update(userId, bookId, readId, request);
    }

    public void deleteRead(Long userId, Long bookId, Long readId) {
        historyService.delete(userId, bookId, readId);
    }

    public ReadingSessionResponse restartReading(Long userId, Long bookId, LocalDate localDate) {
        return historyService.restart(userId, bookId, localDate);
    }

    public ReadingEventsResponse recordReading(Long userId, List<ReadingEventItem> events) {
        return eventService.record(userId, events);
    }

    public List<ReadingEventResponse> readingEvents(Long userId, Long bookId) {
        return eventService.list(userId, bookId);
    }

    public void deleteReadingEvent(Long userId, Long eventId) {
        eventService.delete(userId, eventId);
    }

    // --- Categories ---

    public List<CategoryResponse> listCategories(Long userId) {
        return categoryService.list(userId);
    }

    public CategoryResponse createCategory(Long userId, CategoryRequest request) {
        return categoryService.create(userId, request);
    }

    public CategoryResponse updateCategory(Long userId, Long categoryId, CategoryRequest request) {
        return categoryService.update(userId, categoryId, request);
    }

    public void deleteCategory(Long userId, Long categoryId) {
        categoryService.delete(userId, categoryId);
    }

    // --- Sagas ---

    public List<SagaResponse> listSagas(Long userId) {
        return sagaService.list(userId);
    }

    public SagaDetailResponse getSaga(Long userId, Long sagaId) {
        return sagaService.get(userId, sagaId);
    }

    public SagaDetailResponse updateSaga(Long userId, Long sagaId, SagaUpdateRequest request) {
        return sagaService.update(userId, sagaId, request);
    }

    public SagaDetailResponse reorderSaga(Long userId, Long sagaId, SagaOrderRequest request) {
        return sagaService.reorder(userId, sagaId, request);
    }

    public SagaDetailResponse mergeSagas(Long userId, Long sagaId, SagaMergeRequest request) {
        return sagaService.merge(userId, sagaId, request);
    }

    public void deleteSaga(Long userId, Long sagaId) {
        sagaService.delete(userId, sagaId);
    }

    // --- Stats & export ---

    public StatsResponse dashboard(Long userId) {
        return statsService.dashboard(userId);
    }

    public ActivityResponse activity(Long userId, LocalDate today) {
        return activityService.activity(userId, today);
    }

    public byte[] exportCsv(Long userId) {
        return exportService.exportCsv(userId);
    }

    public byte[] exportJson(Long userId) {
        return exportService.exportJson(userId);
    }

    // --- Images ---

    public String uploadImage(MultipartFile file) {
        return imageService.upload(file);
    }

    public Resource loadImage(String filename) {
        return imageService.load(filename);
    }

    // --- Ebooks ---

    public BookResponse attachEbook(Long userId, Long bookId, MultipartFile file) {
        return ebookService.attach(userId, bookId, file);
    }

    public BookResponse createBookFromEbook(Long userId, MultipartFile file, String title, String author) {
        return ebookService.createFromFile(userId, file, title, author);
    }

    public EbookOpenResult openEbook(Long userId, Long bookId, String rangeHeader) {
        return ebookService.open(userId, bookId, rangeHeader);
    }

    public BookResponse removeEbook(Long userId, Long bookId) {
        return ebookService.remove(userId, bookId);
    }

    // --- Profile ---

    public UserResponse getProfile(Long userId) {
        return userService.getProfile(userId);
    }

    public UserResponse updateProfile(Long userId, UpdateProfileRequest request) {
        return userService.updateProfile(userId, request);
    }

    public void changePassword(Long userId, ChangePasswordRequest request) {
        userService.changePassword(userId, request);
    }
}
