package com.mylibrary.controller;

import com.mylibrary.dto.ApiResponse;
import com.mylibrary.dto.stats.ActivityResponse;
import com.mylibrary.dto.stats.StatsResponse;
import com.mylibrary.security.UserPrincipal;
import com.mylibrary.service.LibraryFacade;
import lombok.RequiredArgsConstructor;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.time.LocalDate;

@RestController
@RequestMapping("/api/stats")
@RequiredArgsConstructor
public class StatsController {

    private final LibraryFacade library;

    @GetMapping("/dashboard")
    public ResponseEntity<ApiResponse<StatsResponse>> dashboard(@AuthenticationPrincipal UserPrincipal user) {
        return ResponseEntity.ok(ApiResponse.ok(library.dashboard(user.getId())));
    }

    /** Páginas por día, rachas y ritmo; {@code today} es la fecha local del navegador. */
    @GetMapping("/activity")
    public ResponseEntity<ApiResponse<ActivityResponse>> activity(
            @AuthenticationPrincipal UserPrincipal user,
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate today) {
        return ResponseEntity.ok(ApiResponse.ok(library.activity(user.getId(), today)));
    }
}
