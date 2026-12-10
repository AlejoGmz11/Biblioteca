package com.mylibrary.repository;

import com.mylibrary.domain.Saga;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.Optional;

public interface SagaRepository extends JpaRepository<Saga, Long> {

    /** Por nombre, con el orden en español de la columna. */
    List<Saga> findByUserIdOrderByNameAsc(Long userId);

    Optional<Saga> findByIdAndUserId(Long id, Long userId);

    Optional<Saga> findByUserIdAndNameIgnoreCase(Long userId, String name);
}
