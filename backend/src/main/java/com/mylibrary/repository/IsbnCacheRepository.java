package com.mylibrary.repository;

import com.mylibrary.domain.IsbnCacheEntry;
import org.springframework.data.jpa.repository.JpaRepository;

public interface IsbnCacheRepository extends JpaRepository<IsbnCacheEntry, String> {
}
