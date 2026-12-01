package com.mylibrary.controller;

import com.mylibrary.dto.ApiResponse;
import com.mylibrary.dto.history.ReadingEventsRequest;
import com.mylibrary.dto.history.ReadingEventsResponse;
import com.mylibrary.security.UserPrincipal;
import com.mylibrary.service.LibraryFacade;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/reading-events")
@RequiredArgsConstructor
public class ReadingEventController {

    private final LibraryFacade library;

    /** Un lote de tramos leídos; se puede reenviar sin duplicar nada. */
    @PostMapping
    public ResponseEntity<ApiResponse<ReadingEventsResponse>> record(
            @AuthenticationPrincipal UserPrincipal user,
            @Valid @RequestBody ReadingEventsRequest request) {
        return ResponseEntity.ok(ApiResponse.ok(library.recordReading(user.getId(), request.events())));
    }

    @DeleteMapping("/{eventId}")
    public ResponseEntity<ApiResponse<Void>> delete(
            @AuthenticationPrincipal UserPrincipal user, @PathVariable Long eventId) {
        library.deleteReadingEvent(user.getId(), eventId);
        return ResponseEntity.ok(ApiResponse.ok("Avance eliminado", null));
    }
}
