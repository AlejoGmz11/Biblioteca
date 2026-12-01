package com.mylibrary.controller;

import com.mylibrary.dto.ApiResponse;
import com.mylibrary.dto.history.BookHistoryResponse;
import com.mylibrary.dto.history.ReadRequest;
import com.mylibrary.dto.history.ReadResponse;
import com.mylibrary.dto.history.ReadingEventResponse;
import com.mylibrary.dto.history.RestartRequest;
import com.mylibrary.dto.session.ReadingSessionResponse;
import com.mylibrary.security.UserPrincipal;
import com.mylibrary.service.LibraryFacade;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

import java.util.List;

/** Lecturas anteriores de un libro, volver a leerlo y sus avances. */
@RestController
@RequestMapping("/api/books/{bookId}")
@RequiredArgsConstructor
public class ReadingHistoryController {

    private final LibraryFacade library;

    @GetMapping("/reads")
    public ResponseEntity<ApiResponse<BookHistoryResponse>> history(
            @AuthenticationPrincipal UserPrincipal user, @PathVariable Long bookId) {
        return ResponseEntity.ok(ApiResponse.ok(library.readingHistory(user.getId(), bookId)));
    }

    @PostMapping("/reads")
    public ResponseEntity<ApiResponse<ReadResponse>> add(
            @AuthenticationPrincipal UserPrincipal user,
            @PathVariable Long bookId,
            @Valid @RequestBody ReadRequest request) {
        return ResponseEntity.status(HttpStatus.CREATED)
                .body(ApiResponse.ok("Lectura añadida", library.addRead(user.getId(), bookId, request)));
    }

    @PutMapping("/reads/{readId}")
    public ResponseEntity<ApiResponse<ReadResponse>> update(
            @AuthenticationPrincipal UserPrincipal user,
            @PathVariable Long bookId,
            @PathVariable Long readId,
            @Valid @RequestBody ReadRequest request) {
        return ResponseEntity.ok(ApiResponse.ok("Lectura actualizada",
                library.updateRead(user.getId(), bookId, readId, request)));
    }

    @DeleteMapping("/reads/{readId}")
    public ResponseEntity<ApiResponse<Void>> delete(
            @AuthenticationPrincipal UserPrincipal user,
            @PathVariable Long bookId,
            @PathVariable Long readId) {
        library.deleteRead(user.getId(), bookId, readId);
        return ResponseEntity.ok(ApiResponse.ok("Lectura eliminada", null));
    }

    @PostMapping("/reads/restart")
    public ResponseEntity<ApiResponse<ReadingSessionResponse>> restart(
            @AuthenticationPrincipal UserPrincipal user,
            @PathVariable Long bookId,
            @RequestBody(required = false) RestartRequest request) {
        return ResponseEntity.ok(ApiResponse.ok("Nueva lectura empezada",
                library.restartReading(user.getId(), bookId, request == null ? null : request.localDate())));
    }

    @GetMapping("/reading-events")
    public ResponseEntity<ApiResponse<List<ReadingEventResponse>>> events(
            @AuthenticationPrincipal UserPrincipal user, @PathVariable Long bookId) {
        return ResponseEntity.ok(ApiResponse.ok(library.readingEvents(user.getId(), bookId)));
    }
}
