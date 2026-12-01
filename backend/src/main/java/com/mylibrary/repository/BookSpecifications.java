package com.mylibrary.repository;

import com.mylibrary.domain.Book;
import com.mylibrary.domain.BookType;
import com.mylibrary.domain.PastRead;
import com.mylibrary.domain.ReadingSession;
import com.mylibrary.domain.ReadingStatus;
import jakarta.persistence.criteria.CriteriaBuilder;
import jakarta.persistence.criteria.CriteriaQuery;
import jakarta.persistence.criteria.Join;
import jakarta.persistence.criteria.JoinType;
import jakarta.persistence.criteria.Order;
import jakarta.persistence.criteria.Predicate;
import jakarta.persistence.criteria.Root;
import jakarta.persistence.criteria.Subquery;
import org.springframework.data.jpa.domain.Specification;

import java.util.ArrayList;
import java.util.List;

/** Composable filters and ordering for the book listing endpoint. */
public final class BookSpecifications {

    private BookSpecifications() {
    }

    public static Specification<Book> ownedBy(Long userId) {
        return (root, query, cb) -> cb.equal(root.get("user").get("id"), userId);
    }

    public static Specification<Book> hasStatus(ReadingStatus status) {
        return (root, query, cb) -> cb.equal(sessionJoin(root).get("status"), status);
    }

    /**
     * Libros leídos cuya valoración redondea a {@code stars} (4,5 cuenta como 5),
     * el mismo criterio que usa la distribución de valoraciones del panel.
     */
    public static Specification<Book> hasRating(int stars) {
        return (root, query, cb) -> {
            Join<Book, ReadingSession> session = sessionJoin(root);
            return cb.and(
                    hasCompletedRead(root, query, cb),
                    cb.greaterThanOrEqualTo(session.get("rating"), stars - 0.5),
                    cb.lessThan(session.get("rating"), stars + 0.5));
        };
    }

    /** Terminado ahora o con alguna lectura archivada. */
    static Predicate hasCompletedRead(Root<Book> root, CriteriaQuery<?> query, CriteriaBuilder cb) {
        Subquery<Long> past = query.subquery(Long.class);
        Root<PastRead> read = past.from(PastRead.class);
        past.select(read.get("id")).where(cb.equal(read.get("book").get("id"), root.get("id")));
        return cb.or(
                cb.equal(sessionJoin(root).get("status"), ReadingStatus.FINISHED),
                cb.exists(past));
    }

    public static Specification<Book> hasCategory(Long categoryId) {
        // Sin distinct: cada libro tiene una categoría una sola vez, así que no duplica
        // filas. Con distinct, Postgres no deja ordenar por los datos de la sesión.
        return (root, query, cb) -> cb.equal(root.join("categories").get("id"), categoryId);
    }

    public static Specification<Book> hasType(BookType type) {
        return (root, query, cb) -> cb.equal(root.get("type"), type);
    }

    public static Specification<Book> inSaga(Long sagaId) {
        return (root, query, cb) -> cb.equal(root.get("saga").get("id"), sagaId);
    }

    /** Libros autoconclusivos: sin saga asociada. */
    public static Specification<Book> standalone() {
        return (root, query, cb) -> cb.isNull(root.get("saga"));
    }

    public static Specification<Book> byAuthor(String author) {
        return (root, query, cb) ->
                cb.like(cb.lower(root.get("author")), "%" + author.toLowerCase() + "%");
    }

    public static Specification<Book> matchesSearch(String term) {
        String like = "%" + term.toLowerCase() + "%";
        return (root, query, cb) -> cb.or(
                cb.like(cb.lower(root.get("title")), like),
                cb.like(cb.lower(root.get("author")), like),
                cb.like(cb.lower(cb.coalesce(root.get("isbn"), "")), like));
    }

    /**
     * Ordena el listado. Los libros sin el dato van al final en los dos sentidos y el id
     * desempata, para que la paginación no repita ni salte libros. La consulta que cuenta
     * los resultados no se ordena. Requiere pedir la página sin {@code Sort}, que si no
     * reemplazaría este orden.
     */
    public static Specification<Book> orderedBy(List<BookOrder> orders) {
        return (root, query, cb) -> {
            if (Long.class != query.getResultType() && long.class != query.getResultType()) {
                List<Order> clauses = new ArrayList<>();
                for (BookOrder order : orders) {
                    // Primero los que tienen dato: al descender, Postgres pondría los NULL arriba
                    clauses.add(cb.asc(cb.<Integer>selectCase()
                            .when(cb.isNull(order.field().value(root, query, cb)), 1)
                            .otherwise(0)));
                    clauses.add(order.ascending()
                            ? cb.asc(order.field().value(root, query, cb))
                            : cb.desc(order.field().value(root, query, cb)));
                }
                clauses.add(cb.desc(root.get("id")));
                query.orderBy(clauses);
            }
            return cb.conjunction();
        };
    }

    /** El join con la sesión de lectura: uno por consulta, compartido por filtros y orden. */
    @SuppressWarnings("unchecked")
    static Join<Book, ReadingSession> sessionJoin(Root<Book> root) {
        return root.getJoins().stream()
                .filter(join -> "session".equals(join.getAttribute().getName()))
                .map(join -> (Join<Book, ReadingSession>) join)
                .findFirst()
                .orElseGet(() -> root.join("session", JoinType.LEFT));
    }
}
