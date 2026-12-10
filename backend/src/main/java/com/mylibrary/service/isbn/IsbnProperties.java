package com.mylibrary.service.isbn;

import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.bind.DefaultValue;

/**
 * Búsqueda por ISBN (app.isbn.*). Las direcciones son de configuración, nunca salen de
 * lo que escribe el usuario.
 *
 * @param openLibraryUrl   base de la API de Open Library
 * @param coversUrl        base de las portadas de Open Library (el navegador las pide ahí)
 * @param contact          lo que se quiera publicar como contacto: va en la cabecera
 *                         {@code User-Agent} y Open Library sube el límite de 1 a 3 peticiones por
 *                         segundo a quien se identifica. Vacío = anónimo
 * @param cacheDays        días que se reutiliza un libro ya encontrado
 * @param missCacheDays    días que se recuerda que un ISBN no existe
 * @param timeoutSeconds   espera máxima de conexión y de lectura
 * @param userLimitPerMinute búsquedas por minuto de cada usuario
 */
@ConfigurationProperties(prefix = "app.isbn")
public record IsbnProperties(
        @DefaultValue("https://openlibrary.org") String openLibraryUrl,
        @DefaultValue("https://covers.openlibrary.org") String coversUrl,
        @DefaultValue("") String contact,
        @DefaultValue("90") int cacheDays,
        @DefaultValue("7") int missCacheDays,
        @DefaultValue("5") int timeoutSeconds,
        @DefaultValue("30") int userLimitPerMinute
) {
}
