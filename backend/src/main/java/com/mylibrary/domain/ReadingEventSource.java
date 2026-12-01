package com.mylibrary.domain;

/** De dónde sale un avance de lectura. */
public enum ReadingEventSource {
    /** Medido por el lector integrado. */
    READER,
    /** Cargado a mano, por ejemplo en un libro en papel. */
    MANUAL
}
