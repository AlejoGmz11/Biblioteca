package com.mylibrary.repository;

import com.mylibrary.domain.Book;
import com.mylibrary.domain.ReadingStatus;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.List;
import java.util.Optional;

public interface BookRepository extends JpaRepository<Book, Long>, JpaSpecificationExecutor<Book> {

    /**
     * El tipo de libro es el discriminador de la herencia single-table y JPA
     * no permite cambiarlo en una entidad gestionada: se actualiza por SQL y
     * el servicio recarga la entidad ya instanciada como su nueva subclase.
     */
    @Modifying
    @Query(value = "UPDATE books SET type = :type WHERE id = :id", nativeQuery = true)
    void updateDiscriminator(@Param("id") Long id, @Param("type") String type);

    Optional<Book> findByIdAndUserId(Long id, Long userId);

    List<Book> findAllByUserIdOrderByCreatedAtDesc(Long userId);

    /**
     * Libros del usuario con una sesión en el estado dado o con lecturas archivadas,
     * en una sola consulta.
     */
    @Query("""
            select distinct b from Book b
            join fetch b.session s
            left join fetch b.categories
            left join fetch b.saga
            where b.user.id = :userId
              and (s.status = :status or exists (select p.id from PastRead p where p.book = b))
            order by b.id
            """)
    List<Book> findShelfBooks(@Param("userId") Long userId, @Param("status") ReadingStatus status);

    long countByUserId(Long userId);

    boolean existsByCategoriesIdAndUserId(Long categoryId, Long userId);

    long countBySagaId(Long sagaId);
}
