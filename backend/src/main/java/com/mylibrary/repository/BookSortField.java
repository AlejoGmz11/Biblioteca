package com.mylibrary.repository;

import com.mylibrary.domain.Book;
import com.mylibrary.domain.PastRead;
import com.mylibrary.domain.ReadingStatus;
import jakarta.persistence.criteria.CriteriaBuilder;
import jakarta.persistence.criteria.CriteriaQuery;
import jakarta.persistence.criteria.Expression;
import jakarta.persistence.criteria.Root;
import jakarta.persistence.criteria.Subquery;

import java.time.LocalDate;
import java.util.Arrays;
import java.util.Optional;

/**
 * Campos por los que se puede ordenar el listado, con el nombre que llegan en
 * {@code sort}. La valoración y la fecha de fin solo cuentan en los libros leídos
 * (terminados o con lecturas archivadas), como en el filtro por valoración y en
 * la pantalla.
 */
public enum BookSortField {

    CREATED_AT("createdAt", (root, query, cb) -> root.get("createdAt")),
    TITLE("title", (root, query, cb) -> root.get("title")),
    AUTHOR("author", (root, query, cb) -> root.get("author")),
    PAGES("pages", (root, query, cb) -> root.get("pages")),
    RATING("rating", (root, query, cb) -> cb.selectCase()
            .when(BookSpecifications.hasCompletedRead(root, query, cb),
                    BookSpecifications.sessionJoin(root).get("rating"))),
    FINISHED("finished", BookSortField::lastFinished);

    @FunctionalInterface
    private interface Value {
        Expression<?> of(Root<Book> root, CriteriaQuery<?> query, CriteriaBuilder cb);
    }

    private final String parameter;
    private final Value value;

    BookSortField(String parameter, Value value) {
        this.parameter = parameter;
        this.value = value;
    }

    public static Optional<BookSortField> fromParameter(String parameter) {
        return Arrays.stream(values()).filter(field -> field.parameter.equals(parameter)).findFirst();
    }

    /** El dato de cada libro por el que se ordena; null si no lo tiene. */
    Expression<?> value(Root<Book> root, CriteriaQuery<?> query, CriteriaBuilder cb) {
        return value.of(root, query, cb);
    }

    /** La fecha más reciente entre la lectura actual terminada y las archivadas. */
    private static Expression<?> lastFinished(Root<Book> root, CriteriaQuery<?> query, CriteriaBuilder cb) {
        var session = BookSpecifications.sessionJoin(root);
        Expression<LocalDate> current = cb.<LocalDate>selectCase()
                .when(cb.equal(session.get("status"), ReadingStatus.FINISHED), session.<LocalDate>get("endDate"));
        Subquery<LocalDate> past = query.subquery(LocalDate.class);
        Root<PastRead> read = past.from(PastRead.class);
        past.select(cb.greatest(read.<LocalDate>get("endDate")))
                .where(cb.equal(read.get("book").get("id"), root.get("id")));
        // GREATEST de Postgres ignora los NULL
        return cb.function("greatest", LocalDate.class, current, past);
    }
}
