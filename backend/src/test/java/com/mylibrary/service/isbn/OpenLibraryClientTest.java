package com.mylibrary.service.isbn;

import com.mylibrary.exception.ExternalServiceException;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.test.web.client.MockRestServiceServer;
import org.springframework.web.client.RestClient;

import java.io.IOException;
import java.net.URI;
import java.time.Clock;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.requestTo;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withException;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withStatus;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withSuccess;

/**
 * El cliente contra respuestas grabadas, sin salir a la red. Los datos son inventados pero con la
 * forma de los reales: la edición responde tras una redirección, con la ñ y la ü descompuestas
 * (letra + tilde suelta) y una portada «-1» que no sirve, y la búsqueda trae los autores.
 */
class OpenLibraryClientTest {

    private static final String BASE = "http://ol.test";
    private static final String COVERS = "http://covers.test";
    private static final Isbn ISBN = Isbn.parse("9780306406157");

    private static final String EDITION_URL = BASE + "/isbn/9780306406157.json";
    private static final String BOOK_URL = BASE + "/books/OL20M.json";
    private static final String SEARCH_URL =
            BASE + "/search.json?isbn=9780306406157&fields=key,title,author_name,cover_i&limit=5";

    private static final String EDITION = """
            {"title":"El año del pingüino","number_of_pages":493,"covers":[-1,1047469],
             "authors":[{"key":"/authors/OL1A"}],"works":[{"key":"/works/OL10W"}],"key":"/books/OL20M",
             "series":["Colección de prueba ;","215"],"isbn_13":["9780306406157"]}
            """;
    private static final String SEARCH = """
            {"numFound":1,"start":0,"docs":[{"author_name":["Ana Pérez","Luis Gómez"],"cover_i":99,
              "key":"/works/OL10W","title":"El año del pingüino"}]}
            """;

    private MockRestServiceServer server;
    private CountingThrottle throttle;
    private OpenLibraryClient client;

    /** Cuenta los turnos que pide el cliente, sin esperar. */
    private static final class CountingThrottle extends ProviderThrottle {
        int calls;

        CountingThrottle() {
            super(Clock.systemUTC(), 0, 0, millis -> { });
        }

        @Override
        void acquire() {
            calls++;
        }
    }

    @BeforeEach
    void setUp() {
        RestClient.Builder builder = RestClient.builder();
        server = MockRestServiceServer.bindTo(builder).build();
        throttle = new CountingThrottle();
        client = new OpenLibraryClient(builder.build(), new IsbnProperties(BASE, COVERS, "", 90, 7, 5, 30), throttle);
    }

    // --- el camino feliz ---

    @Test
    void combinesTheEditionWithTheAuthorsOfTheSearch() {
        IsbnProvider.Result result = lookup(EDITION, SEARCH);

        assertThat(result.complete()).isTrue();
        IsbnBook book = result.book();
        // Unicode compuesto: la «ñ» y la «ü» ya no son dos caracteres
        assertThat(book.title()).isEqualTo("El año del pingüino");
        assertThat(book.author()).isEqualTo("Ana Pérez, Luis Gómez");
        assertThat(book.pages()).isEqualTo(493);
        // La portada se guarda por identificador, saltando la «-1»
        assertThat(book.imageUrl()).isEqualTo(COVERS + "/b/id/1047469-L.jpg");
        assertThat(book.description()).isNull();
        assertThat(book.source()).isEqualTo("Open Library");
        assertThat(book.sourceUrl()).isEqualTo(BASE + "/books/OL20M");
        server.verify();
    }

    @Test
    void waitsItsTurnBeforeEveryRequest() {
        lookup(EDITION, SEARCH);

        // El ISBN, la ficha de la edición a la que redirige y la búsqueda
        assertThat(throttle.calls).isEqualTo(3);
    }

    @Test
    void followsARelativeRedirect() {
        server.expect(requestTo(EDITION_URL)).andRespond(withStatus(HttpStatus.FOUND).location(URI.create("/books/OL20M.json")));
        server.expect(requestTo(BOOK_URL)).andRespond(withSuccess(EDITION, MediaType.APPLICATION_JSON));
        server.expect(requestTo(SEARCH_URL)).andRespond(withSuccess(SEARCH, MediaType.APPLICATION_JSON));

        assertThat(client.find(ISBN)).isPresent();
        server.verify();
    }

    @Test
    void takesTheCoverOfTheWorkWhenTheEditionHasNone() {
        IsbnBook book = lookup("""
                {"title":"Sin portada","covers":[-1],"works":[{"key":"/works/OL10W"}]}
                """, SEARCH).book();

        assertThat(book.imageUrl()).isEqualTo(COVERS + "/b/id/99-L.jpg");
    }

    @Test
    void anEditionWithoutAnyDataBeyondTheTitleIsStillUseful() {
        IsbnBook book = lookup("""
                {"title":"Solo el título","key":"/books/OL20M"}
                """, """
                {"numFound":0,"docs":[]}
                """).book();

        assertThat(book.title()).isEqualTo("Solo el título");
        assertThat(book.author()).isNull();
        assertThat(book.pages()).isNull();
        assertThat(book.imageUrl()).isNull();
        assertThat(book.description()).isNull();
    }

    // --- páginas, descripción y enlaces ---

    @Test
    void readsThePagesOfTheEditionAndNeverGuessesThemFromAnotherOne() {
        assertThat(lookup("{\"title\":\"T\",\"number_of_pages\":\"300\"}", SEARCH).book().pages()).isEqualTo(300);
    }

    @ParameterizedTest
    @ValueSource(strings = {"0", "-5", "100001", "\"abc\"", "1.5", "null", "[]"})
    void ignoresPagesThatCannotBeRight(String pages) {
        assertThat(lookup("{\"title\":\"T\",\"number_of_pages\":" + pages + "}", SEARCH).book().pages()).isNull();
    }

    @Test
    void theDescriptionComesAsTextOrAsAnObject() {
        assertThat(lookup("{\"title\":\"T\",\"description\":\"Una novela.\\n\\n\\n\\nCon dos párrafos.\"}", SEARCH)
                .book().description()).isEqualTo("Una novela.\n\nCon dos párrafos.");
    }

    @Test
    void theDescriptionAsAnObjectAndABlankOne() {
        assertThat(lookup("{\"title\":\"T\",\"description\":{\"type\":\"/type/text\",\"value\":\"Texto\"}}", SEARCH)
                .book().description()).isEqualTo("Texto");
        assertThat(lookup("{\"title\":\"T\",\"description\":\"   \"}", SEARCH).book().description()).isNull();
    }

    @Test
    void theEditionKeyIsOnlyUsedForTheLinkWhenItLooksLikeOne() {
        assertThat(lookup("{\"title\":\"T\",\"key\":\"/x/../admin\"}", SEARCH).book().sourceUrl())
                .isEqualTo(BASE + "/isbn/9780306406157");
        assertThat(lookup("{\"title\":\"T\"}", SEARCH).book().sourceUrl()).isEqualTo(BASE + "/isbn/9780306406157");
    }

    // --- los autores ---

    @Test
    void takesTheAuthorsOfTheWorkOfTheEditionAmongSeveralResults() {
        IsbnBook book = lookup(EDITION, """
                {"numFound":2,"docs":[
                  {"author_name":["Otro Autor"],"key":"/works/OL99W","title":"Otro libro"},
                  {"author_name":["Ana Pérez"],"key":"/works/OL10W","title":"El año del pingüino"}]}
                """).book();

        assertThat(book.author()).isEqualTo("Ana Pérez");
    }

    @Test
    void doesNotGuessTheAuthorWhenSeveralResultsDoNotMatch() {
        IsbnProvider.Result result = lookup(EDITION, """
                {"numFound":2,"docs":[
                  {"author_name":["Otro Autor"],"key":"/works/OL98W"},
                  {"author_name":["Alguien Más"],"key":"/works/OL99W"}]}
                """);

        assertThat(result.book().author()).isNull();
        assertThat(result.complete()).isTrue();
    }

    @Test
    void takesTheOnlyResultEvenIfItsWorkWasMerged() {
        assertThat(lookup(EDITION, """
                {"numFound":1,"docs":[{"author_name":["Ana Pérez"],"key":"/works/OL77W"}]}
                """).book().author()).isEqualTo("Ana Pérez");
    }

    @Test
    void cutsTheAuthorsWithoutSplittingANameAndRemovesRepeats() {
        StringBuilder names = new StringBuilder("\"Repetido\",\"Repetido\"");
        for (int i = 0; i < 30; i++) {
            names.append(",\"Autor número ").append(String.format("%02d", i)).append("\"");
        }
        String author = lookup(EDITION, "{\"docs\":[{\"author_name\":[" + names + "],\"key\":\"/works/OL10W\"}]}")
                .book().author();

        assertThat(author).hasSizeLessThanOrEqualTo(255).startsWith("Repetido, Autor número 00, ")
                .doesNotContain("Repetido, Repetido").doesNotEndWith(",").doesNotEndWith(" ");
        assertThat(author.split(", ")).allSatisfy(name -> assertThat(name).matches("Repetido|Autor número \\d\\d"));
    }

    // --- límites de BookRequest ---

    @Test
    void cutsEverythingToTheLimitsOfTheBookForm() {
        String edition = "{\"title\":\"" + "t".repeat(300) + "\",\"description\":\"" + "d".repeat(6000) + "\"}";

        IsbnBook book = lookup(edition, SEARCH).book();

        assertThat(book.title()).hasSize(255);
        assertThat(book.description()).hasSize(5000);
    }

    @Test
    void neverSplitsACharacterMadeOfTwoUnits() {
        // 254 letras y un emoji (dos unidades): el corte en 255 lo partiría por la mitad
        String edition = "{\"title\":\"" + "a".repeat(254) + "😀\"}";

        assertThat(lookup(edition, SEARCH).book().title()).isEqualTo("a".repeat(254));
    }

    // --- título ---

    @Test
    void usesTheTitleOfTheWorkWhenTheEditionHasNone() {
        assertThat(lookup("{\"key\":\"/books/OL20M\"}", SEARCH).book().title()).isEqualTo("El año del pingüino");
    }

    @Test
    void anEditionWithoutAnyTitleIsNotAUsefulResult() {
        server.expect(requestTo(EDITION_URL)).andRespond(withSuccess("{\"key\":\"/books/OL20M\"}", MediaType.APPLICATION_JSON));
        server.expect(requestTo(SEARCH_URL)).andRespond(withSuccess("{\"docs\":[]}", MediaType.APPLICATION_JSON));

        assertThat(client.find(ISBN)).isEmpty();
    }

    // --- lo que no existe y lo que falla ---

    @Test
    void anIsbnTheServiceDoesNotHaveIsNotFoundAndNothingElseIsAsked() {
        // Open Library contesta 404 con una página HTML, no con JSON: el cuerpo no se lee
        server.expect(requestTo(EDITION_URL)).andRespond(withStatus(HttpStatus.NOT_FOUND)
                .contentType(MediaType.TEXT_HTML).body("<!DOCTYPE html><html><body>Not found</body></html>"));

        assertThat(client.find(ISBN)).isEmpty();
        server.verify();
    }

    @ParameterizedTest
    @ValueSource(ints = {429, 500, 502, 503, 403, 400})
    void failuresAndLimitsAreReportedWithoutRetrying(int status) {
        server.expect(requestTo(EDITION_URL)).andRespond(withStatus(HttpStatus.valueOf(status)));

        assertThatThrownBy(() -> client.find(ISBN))
                .isInstanceOf(ExternalServiceException.class)
                .hasMessageContaining("no está disponible");
        server.verify();
    }

    @Test
    void aNetworkFailureIsReported() {
        server.expect(requestTo(EDITION_URL)).andRespond(withException(new IOException("sin red")));

        assertThatThrownBy(() -> client.find(ISBN)).isInstanceOf(ExternalServiceException.class);
    }

    @Test
    void aReplyThatIsNotJsonIsReported() {
        server.expect(requestTo(EDITION_URL)).andRespond(withSuccess("<html>mantenimiento</html>", MediaType.TEXT_HTML));

        assertThatThrownBy(() -> client.find(ISBN)).isInstanceOf(ExternalServiceException.class);
    }

    @Test
    void brokenJsonIsReported() {
        server.expect(requestTo(EDITION_URL)).andRespond(withSuccess("{\"title\":", MediaType.APPLICATION_JSON));

        assertThatThrownBy(() -> client.find(ISBN)).isInstanceOf(ExternalServiceException.class);
    }

    @Test
    void anEmptyReplyIsReported() {
        server.expect(requestTo(EDITION_URL)).andRespond(withSuccess("", MediaType.APPLICATION_JSON));

        assertThatThrownBy(() -> client.find(ISBN)).isInstanceOf(ExternalServiceException.class);
    }

    @Test
    void showsTheEditionWithoutAuthorsWhenOnlyTheSearchFailsAndSaysItIsIncomplete() {
        server.expect(requestTo(EDITION_URL)).andRespond(withStatus(HttpStatus.FOUND).location(URI.create(BOOK_URL)));
        server.expect(requestTo(BOOK_URL)).andRespond(withSuccess(EDITION, MediaType.APPLICATION_JSON));
        server.expect(requestTo(SEARCH_URL)).andRespond(withStatus(HttpStatus.SERVICE_UNAVAILABLE));

        IsbnProvider.Result result = client.find(ISBN).orElseThrow();

        assertThat(result.complete()).isFalse();
        assertThat(result.book().title()).isEqualTo("El año del pingüino");
        assertThat(result.book().author()).isNull();
        assertThat(result.book().pages()).isEqualTo(493);
        server.verify();
    }

    // --- redirecciones ---

    @ParameterizedTest
    @ValueSource(strings = {"http://evil.test/books/OL20M.json", "https://ol.test/books/OL20M.json",
            "http://ol.test:8080/books/OL20M.json", "http://169.254.169.254/latest/meta-data"})
    void doesNotFollowARedirectToAnotherServer(String location) {
        server.expect(requestTo(EDITION_URL)).andRespond(withStatus(HttpStatus.FOUND).location(URI.create(location)));

        assertThatThrownBy(() -> client.find(ISBN)).isInstanceOf(ExternalServiceException.class);
        server.verify();
    }

    @Test
    void givesUpAfterTwoRedirects() {
        server.expect(requestTo(EDITION_URL)).andRespond(withStatus(HttpStatus.FOUND).location(URI.create("/a")));
        server.expect(requestTo(BASE + "/a")).andRespond(withStatus(HttpStatus.FOUND).location(URI.create("/b")));
        server.expect(requestTo(BASE + "/b")).andRespond(withStatus(HttpStatus.FOUND).location(URI.create("/c")));

        assertThatThrownBy(() -> client.find(ISBN)).isInstanceOf(ExternalServiceException.class);
        server.verify();
    }

    @Test
    void aRedirectWithoutDestinationIsReported() {
        server.expect(requestTo(EDITION_URL)).andRespond(withStatus(HttpStatus.FOUND));

        assertThatThrownBy(() -> client.find(ISBN)).isInstanceOf(ExternalServiceException.class);
    }

    /** Pide la edición (con su redirección) y la búsqueda, y devuelve lo que sale. */
    private IsbnProvider.Result lookup(String edition, String search) {
        server.reset();   // algunos tests piden varias veces
        server.expect(requestTo(EDITION_URL)).andRespond(withStatus(HttpStatus.FOUND).location(URI.create(BOOK_URL)));
        server.expect(requestTo(BOOK_URL)).andRespond(withSuccess(edition, MediaType.APPLICATION_JSON));
        server.expect(requestTo(SEARCH_URL)).andRespond(withSuccess(search, MediaType.APPLICATION_JSON));

        Optional<IsbnProvider.Result> result = client.find(ISBN);

        server.verify();
        return result.orElseThrow();
    }
}
