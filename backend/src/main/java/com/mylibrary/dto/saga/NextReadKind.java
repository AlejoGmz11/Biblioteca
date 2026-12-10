package com.mylibrary.dto.saga;

/** Qué se le propone al lector de una saga. */
public enum NextReadKind {
    /** Hay un libro en «Leyendo»: se sigue con ese. */
    CONTINUE,
    /** El primero que todavía no leyó. */
    NEXT,
    /** Falta un libro que todavía no se tiene: no se salta al siguiente. */
    MISSING
}
