package com.mylibrary.controller;

import com.mylibrary.dto.ApiResponse;
import com.mylibrary.dto.isbn.IsbnLookupResponse;
import com.mylibrary.security.UserPrincipal;
import com.mylibrary.service.LibraryFacade;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** Datos de un libro por su ISBN, para rellenar el alta. Requiere sesión, como el resto de la API. */
@RestController
@RequestMapping("/api/isbn")
@RequiredArgsConstructor
public class IsbnController {

    private final LibraryFacade library;

    @GetMapping("/{isbn}")
    public ResponseEntity<ApiResponse<IsbnLookupResponse>> lookup(@AuthenticationPrincipal UserPrincipal user,
                                                                  @PathVariable String isbn) {
        return ResponseEntity.ok(ApiResponse.ok(library.lookupIsbn(user.getId(), isbn)));
    }
}
