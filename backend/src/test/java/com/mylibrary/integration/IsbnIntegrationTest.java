package com.mylibrary.integration;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.MethodOrderer;
import org.junit.jupiter.api.Order;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.TestInstance;
import org.junit.jupiter.api.TestMethodOrder;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * La búsqueda por ISBN contra un PostgreSQL real y un Open Library de mentira: un servidor local
 * con respuestas grabadas (de la forma de las reales, con datos inventados) que cuenta cuántas
 * veces lo llaman. No se sale a la red.
 */
@SpringBootTest
@AutoConfigureMockMvc
@RequiresPostgres
@TestInstance(TestInstance.Lifecycle.PER_CLASS)
@TestMethodOrder(MethodOrderer.OrderAnnotation.class)
class IsbnIntegrationTest {

    /** Está en Open Library; el ISBN-10 equivalente es 843760494X. La edición responde tras una redirección absoluta. */
    private static final String FOUND = "9788437604947";
    /** Está, pero con la redirección relativa, sin portada, sin páginas y sin autores. */
    private static final String BARE = "9791090636071";
    /** No lo tiene. */
    private static final String UNKNOWN = "9780306406157";
    /** El servicio falla (503). */
    private static final String BROKEN = "9780140449136";
    /** La edición está, pero la búsqueda de autores falla. */
    private static final String NO_AUTHORS = "9780140449143";

    private static final String EDITION = """
            {"title":"El año del pingüino","number_of_pages":493,"covers":[-1,1047469],
             "authors":[{"key":"/authors/OL1A"}],"works":[{"key":"/works/OL10W"}],"key":"/books/OL20M",
             "series":["Colección de prueba ;","215"]}
            """;
    private static final String SEARCH = """
            {"numFound":1,"docs":[{"author_name":["Ana Pérez"],"cover_i":99,"key":"/works/OL10W",
              "title":"El año del pingüino"}]}
            """;

    /** Búsquedas por minuto de cada usuario: más de las que hacen los demás tests de la clase. */
    private static final int LIMIT = 20;

    private static final Map<String, AtomicInteger> HITS = new ConcurrentHashMap<>();
    private static final AtomicReference<String> USER_AGENT = new AtomicReference<>();
    private static HttpServer openLibrary;

    @DynamicPropertySource
    static void props(DynamicPropertyRegistry registry) {
        TestPostgres.register(registry, "isbn");
        String base = "http://localhost:" + startOpenLibrary().getAddress().getPort();
        registry.add("app.isbn.open-library-url", () -> base);
        registry.add("app.isbn.covers-url", () -> base);
        // Con contacto Open Library permite 3 peticiones por segundo: la prueba no espera de más
        registry.add("app.isbn.contact", () -> "integration-test");
        registry.add("app.isbn.user-limit-per-minute", () -> LIMIT);
        registry.add("app.rate-limit.auth-requests-per-minute", () -> 10_000);
    }

    @Autowired
    private MockMvc mockMvc;
    @Autowired
    private ObjectMapper objectMapper;
    @Autowired
    private JdbcTemplate jdbc;

    private String token;
    private String otherToken;

    @BeforeAll
    void registerUsers() throws Exception {
        token = register("reader");
        otherToken = register("stranger");
    }

    @AfterAll
    void stopOpenLibrary() {
        openLibrary.stop(0);
    }

    @Test
    @Order(1)
    void looksAnIsbnUpAndReturnsTheBookData() throws Exception {
        JsonNode book = data(send(get("/api/isbn/{isbn}", "978-84-376-0494-7"), token).andExpect(status().isOk()));

        assertThat(book.get("isbn13").asText()).isEqualTo(FOUND);
        assertThat(book.get("found").asBoolean()).isTrue();
        assertThat(book.get("title").asText()).isEqualTo("El año del pingüino");
        assertThat(book.get("author").asText()).isEqualTo("Ana Pérez");
        assertThat(book.get("pages").asInt()).isEqualTo(493);
        assertThat(book.get("imageUrl").asText()).endsWith("/b/id/1047469-L.jpg");
        assertThat(book.get("source").asText()).isEqualTo("Open Library");
        assertThat(book.get("sourceUrl").asText()).endsWith("/books/OL20M");
        assertThat(book.hasNonNull("existingBookId")).isFalse();
        // El servicio externo recibe un nombre genérico más el contacto configurado, nada de la app ni del usuario
        assertThat(USER_AGENT.get()).isEqualTo("isbn-lookup/1.0 (integration-test)");
        assertThat(hits("/isbn/" + FOUND + ".json")).isEqualTo(1);
        assertThat(hits("/books/OL20M.json")).isEqualTo(1);
        assertThat(hits("/search.json?" + FOUND)).isEqualTo(1);
    }

    @Test
    @Order(2)
    void theSecondSearchComesFromTheCacheAndTheIsbn10IsTheSameBook() throws Exception {
        JsonNode again = data(send(get("/api/isbn/{isbn}", FOUND), token).andExpect(status().isOk()));
        JsonNode viaIsbn10 = data(send(get("/api/isbn/{isbn}", "843760494X"), token).andExpect(status().isOk()));

        assertThat(again.get("title").asText()).isEqualTo("El año del pingüino");
        assertThat(viaIsbn10.get("isbn13").asText()).isEqualTo(FOUND);
        assertThat(viaIsbn10.get("title").asText()).isEqualTo("El año del pingüino");
        assertThat(hits("/isbn/" + FOUND + ".json")).isEqualTo(1);
        assertThat(jdbc.queryForObject("select found from isbn_cache where isbn13 = ?", Boolean.class, FOUND)).isTrue();
    }

    @Test
    @Order(3)
    void warnsWhenTheUserAlreadyHasTheBookAndOnlyThem() throws Exception {
        long mine = createBook("Mi copia", "978-84-376-0494-7");
        createBook("Otra copia", "843760494X");

        JsonNode mineLookup = data(send(get("/api/isbn/{isbn}", FOUND), token).andExpect(status().isOk()));
        JsonNode strangerLookup = data(send(get("/api/isbn/{isbn}", FOUND), otherToken).andExpect(status().isOk()));

        // La copia más antigua, aunque la otra esté escrita como ISBN-10
        assertThat(mineLookup.get("existingBookId").asLong()).isEqualTo(mine);
        assertThat(strangerLookup.hasNonNull("existingBookId")).isFalse();
    }

    @Test
    @Order(4)
    void aBookWithLittleDataFollowsARelativeRedirectAndLeavesTheRestEmpty() throws Exception {
        JsonNode book = data(send(get("/api/isbn/{isbn}", BARE), token).andExpect(status().isOk()));

        assertThat(book.get("found").asBoolean()).isTrue();
        assertThat(book.get("title").asText()).isEqualTo("Segundo volumen");
        assertThat(book.hasNonNull("author")).isFalse();
        assertThat(book.hasNonNull("pages")).isFalse();
        assertThat(book.hasNonNull("imageUrl")).isFalse();
    }

    @Test
    @Order(5)
    void anUnknownIsbnIsNotAnErrorAndIsRememberedWithoutAskingAgain() throws Exception {
        JsonNode first = data(send(get("/api/isbn/{isbn}", UNKNOWN), token).andExpect(status().isOk()));
        JsonNode second = data(send(get("/api/isbn/{isbn}", UNKNOWN), token).andExpect(status().isOk()));

        assertThat(first.get("found").asBoolean()).isFalse();
        assertThat(first.get("isbn13").asText()).isEqualTo(UNKNOWN);
        assertThat(first.hasNonNull("title")).isFalse();
        assertThat(second.get("found").asBoolean()).isFalse();
        assertThat(hits("/isbn/" + UNKNOWN + ".json")).isEqualTo(1);
        assertThat(jdbc.queryForObject("select found from isbn_cache where isbn13 = ?", Boolean.class, UNKNOWN)).isFalse();
    }

    @Test
    @Order(6)
    void aFailingServiceIsABadGatewayAndIsNeverCached() throws Exception {
        for (int attempt = 1; attempt <= 2; attempt++) {
            send(get("/api/isbn/{isbn}", BROKEN), token).andExpect(status().isBadGateway());
            assertThat(hits("/isbn/" + BROKEN + ".json")).isEqualTo(attempt);
        }

        assertThat(jdbc.queryForObject("select count(*) from isbn_cache where isbn13 = ?", Integer.class, BROKEN)).isZero();
    }

    @Test
    @Order(7)
    void whenOnlyTheAuthorsFailTheBookIsShownButNotCached() throws Exception {
        JsonNode book = data(send(get("/api/isbn/{isbn}", NO_AUTHORS), token).andExpect(status().isOk()));
        data(send(get("/api/isbn/{isbn}", NO_AUTHORS), token).andExpect(status().isOk()));

        assertThat(book.get("found").asBoolean()).isTrue();
        assertThat(book.get("title").asText()).isEqualTo("El año del pingüino");
        assertThat(book.hasNonNull("author")).isFalse();
        // Se vuelve a pedir: no se recuerda un dato a medias
        assertThat(hits("/isbn/" + NO_AUTHORS + ".json")).isEqualTo(2);
        assertThat(jdbc.queryForObject("select count(*) from isbn_cache where isbn13 = ?", Integer.class, NO_AUTHORS)).isZero();
    }

    @Test
    @Order(8)
    void aMalformedIsbnIsRejectedWithoutBotheringTheService() throws Exception {
        int before = totalHits();

        send(get("/api/isbn/{isbn}", "123"), token).andExpect(status().isBadRequest());
        send(get("/api/isbn/{isbn}", "9780306406158"), token).andExpect(status().isBadRequest());
        send(get("/api/isbn/{isbn}", "no-es-un-isbn"), token).andExpect(status().isBadRequest());

        assertThat(totalHits()).isEqualTo(before);
    }

    @Test
    @Order(9)
    void requiresALogin() throws Exception {
        mockMvc.perform(get("/api/isbn/{isbn}", FOUND)).andExpect(status().isUnauthorized());
    }

    @Test
    @Order(10)
    void limitsTheSearchesOfEachUser() throws Exception {
        String limited = register("impatient");
        for (int i = 0; i < LIMIT; i++) {
            send(get("/api/isbn/{isbn}", FOUND), limited).andExpect(status().isOk());
        }

        send(get("/api/isbn/{isbn}", FOUND), limited)
                .andExpect(status().isTooManyRequests())
                .andExpect(header().exists("Retry-After"));
        // Otro usuario no se ve afectado
        send(get("/api/isbn/{isbn}", FOUND), otherToken).andExpect(status().isOk());
    }

    // --- un Open Library de mentira ---

    private static synchronized HttpServer startOpenLibrary() {
        if (openLibrary == null) {
            try {
                openLibrary = HttpServer.create(new InetSocketAddress(InetAddress.getLoopbackAddress(), 0), 0);
            } catch (IOException e) {
                throw new UncheckedIOException(e);
            }
            String base = "http://localhost:" + openLibrary.getAddress().getPort();
            openLibrary.createContext("/isbn/", exchange -> {
                String path = exchange.getRequestURI().getPath();
                count(exchange, path);
                switch (path) {
                    case "/isbn/" + FOUND + ".json" -> redirect(exchange, base + "/books/OL20M.json");
                    case "/isbn/" + BARE + ".json" -> redirect(exchange, "/books/OL21M.json");
                    case "/isbn/" + NO_AUTHORS + ".json" -> reply(exchange, 200, EDITION);
                    case "/isbn/" + BROKEN + ".json" -> reply(exchange, 503, "{}");
                    default -> notFoundPage(exchange);
                }
            });
            openLibrary.createContext("/books/OL20M.json", exchange -> {
                count(exchange, exchange.getRequestURI().getPath());
                reply(exchange, 200, EDITION);
            });
            openLibrary.createContext("/books/OL21M.json", exchange -> {
                count(exchange, exchange.getRequestURI().getPath());
                reply(exchange, 200, "{\"title\":\"Segundo volumen\",\"key\":\"/books/OL21M\",\"covers\":[]}");
            });
            openLibrary.createContext("/search.json", exchange -> {
                String query = exchange.getRequestURI().getQuery();
                count(exchange, "/search.json?" + query.replaceAll(".*isbn=([0-9]+).*", "$1"));
                if (query.contains("isbn=" + NO_AUTHORS)) {
                    reply(exchange, 503, "{}");
                } else if (query.contains("isbn=" + FOUND)) {
                    reply(exchange, 200, SEARCH);
                } else {
                    reply(exchange, 200, "{\"numFound\":0,\"docs\":[]}");
                }
            });
            openLibrary.start();
        }
        return openLibrary;
    }

    private static void count(HttpExchange exchange, String key) {
        HITS.computeIfAbsent(key, k -> new AtomicInteger()).incrementAndGet();
        USER_AGENT.set(exchange.getRequestHeaders().getFirst("User-Agent"));
    }

    private static void redirect(HttpExchange exchange, String location) throws IOException {
        exchange.getResponseHeaders().add("Location", location);
        exchange.sendResponseHeaders(302, -1);
        exchange.close();
    }

    /** Así contesta Open Library a un ISBN que no tiene: 404 con una página HTML, no con JSON. */
    private static void notFoundPage(HttpExchange exchange) throws IOException {
        byte[] body = "<!DOCTYPE html><html><body>Not found</body></html>".getBytes(StandardCharsets.UTF_8);
        exchange.getResponseHeaders().add("Content-Type", "text/html; charset=utf-8");
        exchange.sendResponseHeaders(404, body.length);
        try (var out = exchange.getResponseBody()) {
            out.write(body);
        }
    }

    private static void reply(HttpExchange exchange, int status, String json) throws IOException {
        byte[] body = json.getBytes(StandardCharsets.UTF_8);
        exchange.getResponseHeaders().add("Content-Type", "application/json; charset=utf-8");
        exchange.sendResponseHeaders(status, body.length);
        try (var out = exchange.getResponseBody()) {
            out.write(body);
        }
    }

    private static int hits(String key) {
        AtomicInteger counter = HITS.get(key);
        return counter == null ? 0 : counter.get();
    }

    private static int totalHits() {
        return HITS.values().stream().mapToInt(AtomicInteger::get).sum();
    }

    // --- ayudas ---

    private String register(String username) throws Exception {
        MvcResult result = mockMvc.perform(post("/api/auth/register")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"username":"%s","email":"%s@test.com","password":"secret123"}
                                """.formatted(username, username)))
                .andExpect(status().isCreated())
                .andReturn();
        return objectMapper.readTree(result.getResponse().getContentAsString()).at("/data/accessToken").asText();
    }

    private long createBook(String title, String isbn) throws Exception {
        MockHttpServletRequestBuilder request = post("/api/books")
                .contentType(MediaType.APPLICATION_JSON)
                .content("""
                        {"title":"%s","author":"Alguien","type":"PHYSICAL","isbn":"%s"}
                        """.formatted(title, isbn));
        return data(send(request, token).andExpect(status().isCreated())).get("id").asLong();
    }

    private ResultActions send(MockHttpServletRequestBuilder request, String bearer) throws Exception {
        return mockMvc.perform(request.header("Authorization", "Bearer " + bearer));
    }

    private JsonNode data(ResultActions result) throws Exception {
        return objectMapper.readTree(result.andReturn().getResponse().getContentAsString(StandardCharsets.UTF_8))
                .get("data");
    }
}
