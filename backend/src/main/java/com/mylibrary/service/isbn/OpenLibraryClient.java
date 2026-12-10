package com.mylibrary.service.isbn;

import com.fasterxml.jackson.databind.JsonNode;
import com.mylibrary.exception.ExternalServiceException;
import lombok.extern.slf4j.Slf4j;
import org.springframework.http.HttpStatusCode;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;
import org.springframework.web.util.UriComponentsBuilder;

import java.net.URI;
import java.text.Normalizer;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Optional;
import java.util.regex.Pattern;

/**
 * Busca un ISBN en Open Library combinando dos consultas: {@code /isbn/{isbn}.json}, la edición
 * (título, páginas, portada), y {@code /search.json?isbn=}, que trae los nombres de los autores.
 * Cada una puede apuntar a otra edición del mismo libro: manda la de {@code /isbn/}.
 *
 * <p>Al servicio solo viaja el ISBN, ya validado. Las direcciones salen de la configuración, y las
 * redirecciones (el {@code /isbn/} responde 302 a la ficha de la edición) solo se siguen si quedan
 * en el mismo servidor.
 */
@Component
@Slf4j
public class OpenLibraryClient implements IsbnProvider {

    static final String SOURCE = "Open Library";
    private static final String UNAVAILABLE =
            "La búsqueda por ISBN no está disponible ahora. Probá de nuevo en un momento o cargá el libro a mano.";

    private static final int MAX_REDIRECTS = 2;
    // Los mismos límites que BookRequest
    private static final int MAX_TITLE = 255;
    private static final int MAX_AUTHOR = 255;
    private static final int MAX_DESCRIPTION = 5000;
    private static final int MAX_PAGES = 100_000;

    private static final Pattern EDITION_KEY = Pattern.compile("^/books/OL[0-9]+M$");
    private static final Pattern DIGITS = Pattern.compile("^[0-9]{1,9}$");

    private final RestClient client;
    private final ProviderThrottle throttle;
    private final String baseUrl;
    private final String coversUrl;
    private final String origin;

    public OpenLibraryClient(RestClient openLibraryRestClient, IsbnProperties props, ProviderThrottle throttle) {
        this.client = openLibraryRestClient;
        this.throttle = throttle;
        this.baseUrl = trimTrailingSlash(props.openLibraryUrl());
        this.coversUrl = trimTrailingSlash(props.coversUrl());
        this.origin = originOf(URI.create(baseUrl));
    }

    @Override
    public Optional<Result> find(Isbn isbn) {
        Optional<JsonNode> edition = get(UriComponentsBuilder.fromUriString(baseUrl)
                .path("/isbn/{isbn}.json").buildAndExpand(isbn.isbn13()).toUri());
        if (edition.isEmpty()) {
            return Optional.empty();
        }

        JsonNode doc = null;
        boolean complete = true;
        try {
            doc = pickDoc(get(searchUri(isbn)).orElse(null), edition.get());
        } catch (ExternalServiceException e) {
            // La edición ya está: se muestra sin autores y no se guarda, para no recordar un dato a medias
            complete = false;
            log.warn("Open Library: sin autores para el ISBN {} ({})", isbn.isbn13(), e.getMessage());
        }
        Optional<IsbnBook> book = toBook(isbn, edition.get(), doc);
        return book.isPresent() ? Optional.of(new Result(book.get(), complete)) : Optional.empty();
    }

    private URI searchUri(Isbn isbn) {
        return UriComponentsBuilder.fromUriString(baseUrl)
                .path("/search.json")
                .queryParam("isbn", isbn.isbn13())
                .queryParam("fields", "key,title,author_name,cover_i")
                .queryParam("limit", 5)
                .build().toUri();
    }

    // --- HTTP ---

    private record Reply(int status, URI location, JsonNode body) {
    }

    /** El JSON de la respuesta; vacío si el servicio contesta 404. Cualquier otro fallo es una excepción. */
    private Optional<JsonNode> get(URI start) {
        URI uri = start;
        for (int hop = 0; hop <= MAX_REDIRECTS; hop++) {
            throttle.acquire();
            Reply reply = send(uri);
            if (reply.status() == 404) {
                return Optional.empty();
            }
            if (reply.body() != null) {
                return Optional.of(reply.body());
            }
            if (reply.status() >= 300 && reply.status() < 400 && reply.location() != null) {
                uri = sameServer(uri, reply.location());
                continue;
            }
            throw new ExternalServiceException(UNAVAILABLE, new IllegalStateException("HTTP " + reply.status()));
        }
        throw new ExternalServiceException(UNAVAILABLE, new IllegalStateException("Demasiadas redirecciones"));
    }

    private Reply send(URI uri) {
        try {
            return client.get().uri(uri).exchange((request, response) -> {
                HttpStatusCode status = response.getStatusCode();
                if (status.is2xxSuccessful()) {
                    return new Reply(status.value(), null, response.bodyTo(JsonNode.class));
                }
                return new Reply(status.value(), response.getHeaders().getLocation(), null);
            });
        } catch (RestClientException e) {
            throw new ExternalServiceException(UNAVAILABLE, e);
        }
    }

    /** Resuelve la redirección y comprueba que sigue en el servidor configurado. */
    private URI sameServer(URI from, URI location) {
        URI target = from.resolve(location);
        if (!origin.equals(originOf(target))) {
            throw new ExternalServiceException(UNAVAILABLE, new IllegalStateException("Redirección a otro servidor"));
        }
        return target;
    }

    private static String originOf(URI uri) {
        String scheme = uri.getScheme() == null ? "" : uri.getScheme().toLowerCase(Locale.ROOT);
        int port = uri.getPort() != -1 ? uri.getPort() : "https".equals(scheme) ? 443 : 80;
        return scheme + "://" + (uri.getHost() == null ? "" : uri.getHost().toLowerCase(Locale.ROOT)) + ":" + port;
    }

    private static String trimTrailingSlash(String url) {
        return url.endsWith("/") ? url.substring(0, url.length() - 1) : url;
    }

    // --- del formato de Open Library al nuestro ---

    /**
     * De la búsqueda, la obra a la que pertenece la edición. Si no hay forma de reconocerla, solo se
     * usa cuando es el único resultado: una obra equivocada pondría el autor de otro libro.
     */
    private static JsonNode pickDoc(JsonNode search, JsonNode edition) {
        JsonNode docs = search == null ? null : search.path("docs");
        if (docs == null || !docs.isArray() || docs.isEmpty()) {
            return null;
        }
        String workKey = edition.path("works").path(0).path("key").asText("");
        if (!workKey.isEmpty()) {
            for (JsonNode doc : docs) {
                if (workKey.equals(doc.path("key").asText())) {
                    return doc;
                }
            }
        }
        return docs.size() == 1 ? docs.get(0) : null;
    }

    private Optional<IsbnBook> toBook(Isbn isbn, JsonNode edition, JsonNode doc) {
        String title = line(text(edition.path("title")), MAX_TITLE);
        if (title.isEmpty() && doc != null) {
            title = line(text(doc.path("title")), MAX_TITLE);
        }
        if (title.isEmpty()) {
            return Optional.empty();
        }
        return Optional.of(new IsbnBook(
                title,
                author(doc),
                pages(edition),
                cover(edition, doc),
                description(edition),
                SOURCE,
                sourceUrl(isbn, edition)));
    }

    /** Los nombres de la obra, separados por comas, sin pasar del límite: los que no caben se descartan. */
    private static String author(JsonNode doc) {
        if (doc == null) {
            return null;
        }
        List<String> names = new ArrayList<>();
        for (JsonNode node : doc.path("author_name")) {
            String name = line(text(node), MAX_AUTHOR);
            if (!name.isEmpty() && !names.contains(name)) {
                names.add(name);
            }
        }
        StringBuilder joined = new StringBuilder();
        for (String name : names) {
            int extra = joined.isEmpty() ? name.length() : name.length() + 2;
            if (joined.length() + extra > MAX_AUTHOR) {
                break;
            }
            joined.append(joined.isEmpty() ? "" : ", ").append(name);
        }
        return joined.isEmpty() ? null : joined.toString();
    }

    /** Solo las páginas de la edición: las de otra edición del libro cambiarían el avance de lectura. */
    private static Integer pages(JsonNode edition) {
        JsonNode node = edition.path("number_of_pages");
        String digits = node.isIntegralNumber() ? node.asText() : text(node);
        if (!DIGITS.matcher(digits).matches()) {
            return null;
        }
        int pages = Integer.parseInt(digits);
        return pages >= 1 && pages <= MAX_PAGES ? pages : null;
    }

    /** La portada de la edición y, si no tiene, la de la obra. Se guarda el enlace por identificador. */
    private String cover(JsonNode edition, JsonNode doc) {
        long id = 0;
        for (JsonNode node : edition.path("covers")) {
            if (node.isIntegralNumber() && node.asLong() > 0) {
                id = node.asLong();
                break;
            }
        }
        if (id == 0 && doc != null && doc.path("cover_i").isIntegralNumber()) {
            id = Math.max(0, doc.path("cover_i").asLong());
        }
        return id > 0 ? coversUrl + "/b/id/" + id + "-L.jpg" : null;
    }

    /** Puede venir como texto o como {@code {"type": "/type/text", "value": "…"}}. */
    private static String description(JsonNode edition) {
        JsonNode node = edition.path("description");
        String raw = node.isTextual() ? node.asText() : text(node.path("value"));
        String text = block(raw, MAX_DESCRIPTION);
        return text.isEmpty() ? null : text;
    }

    private String sourceUrl(Isbn isbn, JsonNode edition) {
        String key = text(edition.path("key"));
        return baseUrl + (EDITION_KEY.matcher(key).matches() ? key : "/isbn/" + isbn.isbn13());
    }

    // --- texto ---

    private static String text(JsonNode node) {
        return node.isTextual() ? node.asText() : "";
    }

    /** Una línea: unicode compuesto (Open Library trae «n» + tilde sueltos), espacios juntos y recortada. */
    static String line(String raw, int max) {
        return clip(Normalizer.normalize(raw, Normalizer.Form.NFC).replaceAll("\\s+", " ").strip(), max);
    }

    /** Varias líneas: igual, pero conservando los saltos de línea. */
    static String block(String raw, int max) {
        String normalized = Normalizer.normalize(raw, Normalizer.Form.NFC)
                .replace("\r\n", "\n").replace('\r', '\n')
                .replaceAll("[^\\S\\n]+", " ")
                .replaceAll("\\n{3,}", "\n\n")
                .strip();
        return clip(normalized, max);
    }

    /** Recorta sin partir un carácter formado por dos unidades (emoji, caracteres raros). */
    private static String clip(String text, int max) {
        if (text.length() <= max) {
            return text;
        }
        int end = Character.isHighSurrogate(text.charAt(max - 1)) ? max - 1 : max;
        return text.substring(0, end).strip();
    }
}
