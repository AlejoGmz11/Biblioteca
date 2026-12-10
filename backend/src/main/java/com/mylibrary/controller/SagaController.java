package com.mylibrary.controller;

import com.mylibrary.dto.ApiResponse;
import com.mylibrary.dto.saga.SagaDetailResponse;
import com.mylibrary.dto.saga.SagaMergeRequest;
import com.mylibrary.dto.saga.SagaOrderRequest;
import com.mylibrary.dto.saga.SagaResponse;
import com.mylibrary.dto.saga.SagaUpdateRequest;
import com.mylibrary.security.UserPrincipal;
import com.mylibrary.service.LibraryFacade;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

@RestController
@RequestMapping("/api/sagas")
@RequiredArgsConstructor
public class SagaController {

    private final LibraryFacade library;

    @GetMapping
    public ResponseEntity<ApiResponse<List<SagaResponse>>> list(@AuthenticationPrincipal UserPrincipal user) {
        return ResponseEntity.ok(ApiResponse.ok(library.listSagas(user.getId())));
    }

    @GetMapping("/{id}")
    public ResponseEntity<ApiResponse<SagaDetailResponse>> get(@AuthenticationPrincipal UserPrincipal user,
                                                               @PathVariable Long id) {
        return ResponseEntity.ok(ApiResponse.ok(library.getSaga(user.getId(), id)));
    }

    @PutMapping("/{id}")
    public ResponseEntity<ApiResponse<SagaDetailResponse>> update(@AuthenticationPrincipal UserPrincipal user,
                                                                  @PathVariable Long id,
                                                                  @Valid @RequestBody SagaUpdateRequest request) {
        return ResponseEntity.ok(ApiResponse.ok("Saga actualizada", library.updateSaga(user.getId(), id, request)));
    }

    @PutMapping("/{id}/order")
    public ResponseEntity<ApiResponse<SagaDetailResponse>> reorder(@AuthenticationPrincipal UserPrincipal user,
                                                                   @PathVariable Long id,
                                                                   @Valid @RequestBody SagaOrderRequest request) {
        return ResponseEntity.ok(ApiResponse.ok("Orden guardado", library.reorderSaga(user.getId(), id, request)));
    }

    @PostMapping("/{id}/merge")
    public ResponseEntity<ApiResponse<SagaDetailResponse>> merge(@AuthenticationPrincipal UserPrincipal user,
                                                                 @PathVariable Long id,
                                                                 @Valid @RequestBody SagaMergeRequest request) {
        return ResponseEntity.ok(ApiResponse.ok("Sagas unidas", library.mergeSagas(user.getId(), id, request)));
    }

    @DeleteMapping("/{id}")
    public ResponseEntity<ApiResponse<Void>> delete(@AuthenticationPrincipal UserPrincipal user,
                                                    @PathVariable Long id) {
        library.deleteSaga(user.getId(), id);
        return ResponseEntity.ok(ApiResponse.ok("Saga eliminada", null));
    }
}
