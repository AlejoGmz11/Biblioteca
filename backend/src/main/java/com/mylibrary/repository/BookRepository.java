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

    /**
     * Los libros que están en una saga, con el estado de su lectura, por número y con los que no
     * lo tienen al final. Es una sola consulta para todas las sagas del usuario.
     */
    @Query("""
            select new com.mylibrary.repository.SagaBookRow(
                b.id, b.saga.id, b.title, b.author, b.sagaOrder, s.status,
                b.imageUrl, b.imagePath, s.rating, s.progress)
            from Book b join b.session s
            where b.user.id = :userId and b.saga is not null
            order by b.sagaOrder asc nulls last, b.id
            """)
    List<SagaBookRow> findSagaBooks(@Param("userId") Long userId);

    /** Lo mismo, de una sola saga. */
    @Query("""
            select new com.mylibrary.repository.SagaBookRow(
                b.id, b.saga.id, b.title, b.author, b.sagaOrder, s.status,
                b.imageUrl, b.imagePath, s.rating, s.progress)
            from Book b join b.session s
            where b.user.id = :userId and b.saga.id = :sagaId
            order by b.sagaOrder asc nulls last, b.id
            """)
    List<SagaBookRow> findSagaBooks(@Param("userId") Long userId, @Param("sagaId") Long sagaId);

    /** Los ISBN que el usuario tiene guardados, del libro más antiguo al más nuevo, para avisar de duplicados. */
    @Query("""
            select new com.mylibrary.repository.BookIsbn(b.id, b.isbn)
            from Book b
            where b.user.id = :userId and b.isbn is not null
            order by b.id
            """)
    List<BookIsbn> findIsbns(@Param("userId") Long userId);

    List<Book> findBySagaIdAndUserId(Long sagaId, Long userId);

    long countByUserId(Long userId);

    boolean existsByCategoriesIdAndUserId(Long categoryId, Long userId);

    long countBySagaId(Long sagaId);
}
