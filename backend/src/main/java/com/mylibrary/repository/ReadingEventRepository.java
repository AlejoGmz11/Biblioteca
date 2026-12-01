package com.mylibrary.repository;

import com.mylibrary.domain.ReadingEvent;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.time.LocalDate;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface ReadingEventRepository extends JpaRepository<ReadingEvent, Long> {

    /** Los avances de una lectura en el orden en que se registraron. */
    @Query("""
            select e from ReadingEvent e
            where e.book.id = :bookId and e.readNumber = :readNumber
            order by e.createdAt, e.id
            """)
    List<ReadingEvent> findByRead(@Param("bookId") Long bookId, @Param("readNumber") int readNumber);

    @Query("""
            select e from ReadingEvent e
            where e.book.id = :bookId and e.user.id = :userId
            order by e.day desc, e.id desc
            """)
    List<ReadingEvent> findByBook(@Param("userId") Long userId, @Param("bookId") Long bookId);

    boolean existsByUserIdAndClientId(Long userId, UUID clientId);

    Optional<ReadingEvent> findByIdAndUserId(Long id, Long userId);

    @Query("""
            select e from ReadingEvent e join fetch e.book
            where e.user.id = :userId and e.day >= :from
            """)
    List<ReadingEvent> findSince(@Param("userId") Long userId, @Param("from") LocalDate from);

    @Query("select distinct e.day from ReadingEvent e where e.user.id = :userId order by e.day")
    List<LocalDate> findActiveDays(@Param("userId") Long userId);

    @Query("select e from ReadingEvent e where e.user.id = :userId order by e.day, e.id")
    List<ReadingEvent> findAllByUser(@Param("userId") Long userId);
}
