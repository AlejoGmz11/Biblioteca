package com.mylibrary.repository;

import com.mylibrary.domain.PastRead;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.time.LocalDate;
import java.util.List;
import java.util.Optional;

public interface PastReadRepository extends JpaRepository<PastRead, Long> {

    /** Las lecturas de un libro, de la más reciente a la más antigua. */
    @Query("""
            select p from PastRead p
            where p.book.id = :bookId and p.user.id = :userId
            order by p.endDate desc nulls last, p.id desc
            """)
    List<PastRead> findByBook(@Param("userId") Long userId, @Param("bookId") Long bookId);

    Optional<PastRead> findByIdAndBookIdAndUserId(Long id, Long bookId, Long userId);

    /** Con el libro y su sesión, que las estadísticas necesitan. */
    @Query("""
            select p from PastRead p join fetch p.book b left join fetch b.session
            where p.user.id = :userId order by p.id
            """)
    List<PastRead> findAllByUser(@Param("userId") Long userId);

    interface LastRead {
        Long getBookId();

        LocalDate getEndDate();
    }

    /** Última fecha de fin archivada de cada libro del usuario. */
    @Query("""
            select p.book.id as bookId, max(p.endDate) as endDate from PastRead p
            where p.user.id = :userId group by p.book.id
            """)
    List<LastRead> findLastEndDates(@Param("userId") Long userId);
}
