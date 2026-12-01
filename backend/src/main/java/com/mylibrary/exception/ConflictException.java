package com.mylibrary.exception;

/** La operación no corresponde al estado actual del recurso (409). */
public class ConflictException extends RuntimeException {

    public ConflictException(String message) {
        super(message);
    }
}
