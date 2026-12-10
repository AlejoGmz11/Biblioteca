package com.mylibrary.service.isbn;

import java.util.Optional;

/** Un servicio externo que sabe de libros por su ISBN. */
public interface IsbnProvider {

    /**
     * @return vacío si el servicio no tiene ese ISBN
     * @throws com.mylibrary.exception.ExternalServiceException si no responde o responde mal
     */
    Optional<Result> find(Isbn isbn);

    /**
     * @param complete falso si faltó parte de los datos porque una de las consultas falló
     *                 (p. ej. los autores): sirve para mostrarlo, pero no para guardarlo en la caché
     */
    record Result(IsbnBook book, boolean complete) {
    }
}
