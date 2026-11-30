package com.mylibrary.repository;

/** Un criterio de orden del listado de libros. */
public record BookOrder(BookSortField field, boolean ascending) {
}
