package com.mylibrary.repository;

import com.mylibrary.domain.Book;
import com.mylibrary.domain.ReadingSession;
import com.mylibrary.domain.ReadingStatus;
import jakarta.persistence.criteria.CriteriaBuilder;
import jakarta.persistence.criteria.Expression;
import jakarta.persistence.criteria.Join;
import jakarta.persistence.criteria.Root;

import java.util.Arrays;
import java.util.Optional;
import java.util.function.BiFunction;

/**
 * Campos por los que se puede ordenar el listado, con el nombre que llegan en
 * {@code sort}. La valoración y la fecha de fin solo cuentan en los libros terminados,
 * como en el filtro por valoración y en la pantalla.
 */
public enum BookSortField {

    CREATED_AT("createdAt", (root, cb) -> root.get("createdAt")),
    TITLE("title", (root, cb) -> root.get("title")),
    AUTHOR("author", (root, cb) -> root.get("author")),
    PAGES("pages", (root, cb) -> root.get("pages")),
    RATING("rating", (root, cb) -> ifFinished(root, cb, "rating")),
    FINISHED("finished", (root, cb) -> ifFinished(root, cb, "endDate"));

    private final String parameter;
    private final BiFunction<Root<Book>, CriteriaBuilder, Expression<?>> value;

    BookSortField(String parameter, BiFunction<Root<Book>, CriteriaBuilder, Expression<?>> value) {
        this.parameter = parameter;
        this.value = value;
    }

    public static Optional<BookSortField> fromParameter(String parameter) {
        return Arrays.stream(values()).filter(field -> field.parameter.equals(parameter)).findFirst();
    }

    /** El dato de cada libro por el que se ordena; null si no lo tiene. */
    Expression<?> value(Root<Book> root, CriteriaBuilder cb) {
        return value.apply(root, cb);
    }

    private static Expression<?> ifFinished(Root<Book> root, CriteriaBuilder cb, String attribute) {
        Join<Book, ReadingSession> session = BookSpecifications.sessionJoin(root);
        return cb.selectCase()
                .when(cb.equal(session.get("status"), ReadingStatus.FINISHED), session.get(attribute));
    }
}
