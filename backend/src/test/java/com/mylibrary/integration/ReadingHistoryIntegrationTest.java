package com.mylibrary.integration;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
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
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.within;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Relecturas, tramos leídos y todo lo que depende de ellos (estadísticas, 3D, orden,
 * exportación), contra un PostgreSQL real.
 */
@SpringBootTest
@AutoConfigureMockMvc
@RequiresPostgres
@TestInstance(TestInstance.Lifecycle.PER_CLASS)
@TestMethodOrder(MethodOrderer.OrderAnnotation.class)
class ReadingHistoryIntegrationTest {

    @DynamicPropertySource
    static void dbProps(DynamicPropertyRegistry registry) {
        TestPostgres.register(registry, "history");
        registry.add("app.rate-limit.auth-requests-per-minute", () -> 10_000);
    }

    @Autowired
    private MockMvc mockMvc;
    @Autowired
    private ObjectMapper objectMapper;

    private final LocalDate today = LocalDate.now();
    private final LocalDate lastYear = today.minusYears(1);

    private String token;
    private String otherToken;
    private long dune;
    private long formula;

    @BeforeAll
    void createLibrary() throws Exception {
        token = register("rereader");
        otherToken = register("stranger");
        dune = createBook("Dune", 200);
        formula = createBook("=SUMA(A1)", null);
    }

    @Test
    @Order(1)
    void rereadingArchivesTheFinishedRead() throws Exception {
        patchSession(dune, """
                {"status":"FINISHED","rating":4,"notes":"Primera","startDate":"%s","endDate":"%s"}
                """.formatted(lastYear.minusDays(9), lastYear))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.progress").value(1.0));

        send(post("/api/books/{id}/reads/restart", dune), "{\"localDate\":\"%s\"}".formatted(today))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status").value("READING"))
                .andExpect(jsonPath("$.data.readNumber").value(2))
                .andExpect(jsonPath("$.data.progress").value(0.0))
                .andExpect(jsonPath("$.data.rating").value(4.0))
                .andExpect(jsonPath("$.data.endDate").doesNotExist());

        send(post("/api/books/{id}/reads/restart", dune), null).andExpect(status().isConflict());

        send(get("/api/books/{id}/reads", dune), null)
                .andExpect(jsonPath("$.data.currentReadNumber").value(2))
                .andExpect(jsonPath("$.data.reads.length()").value(1))
                .andExpect(jsonPath("$.data.reads[0].current").value(false))
                .andExpect(jsonPath("$.data.reads[0].endDate").value(lastYear.toString()))
                .andExpect(jsonPath("$.data.reads[0].notes").value("Primera"));
    }

    @Test
    @Order(2)
    void aBookBeingRereadStillCountsAsRead() throws Exception {
        send(get("/api/books").param("rating", "4"), null)
                .andExpect(jsonPath("$.data.totalElements").value(1));
        assertThat(titles(get("/api/books").param("sort", "finished,asc"))).containsExactly("Dune", "=SUMA(A1)");
        assertThat(titles(get("/api/books").param("sort", "rating,desc"))).containsExactly("Dune", "=SUMA(A1)");

        send(get("/api/books/shelf"), null)
                .andExpect(jsonPath("$.data.length()").value(1))
                .andExpect(jsonPath("$.data[0].endDate").value(lastYear.toString()))
                .andExpect(jsonPath("$.data[0].rating").value(4.0));

        send(get("/api/stats/dashboard"), null)
                .andExpect(jsonPath("$.data.booksByStatus.FINISHED").value(0))
                .andExpect(jsonPath("$.data.totalPagesRead").value(200))
                .andExpect(jsonPath("$.data.ratingDistribution['4']").value(1))
                .andExpect(jsonPath("$.data.recentlyFinished.length()").value(1));
    }

    @Test
    @Order(3)
    void readingSegmentsCountOnceAndResendingIsHarmless() throws Exception {
        String batch = """
                {"events":[
                  {"clientId":"%s","bookId":%d,"readNumber":2,"day":"%s","from":0.0,"to":0.10},
                  {"clientId":"%s","bookId":%d,"readNumber":2,"day":"%s","from":0.05,"to":0.20},
                  {"clientId":"%s","bookId":%d,"day":"%s","from":0.9,"to":0.1}
                ]}
                """.formatted(UUID.randomUUID(), dune, today.minusDays(1),
                UUID.randomUUID(), dune, today, UUID.randomUUID(), dune, today);

        for (int attempt = 0; attempt < 2; attempt++) {
            send(post("/api/reading-events"), batch)
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.data.accepted.length()").value(2))
                    .andExpect(jsonPath("$.data.rejected[0].reason").value("Tramo no válido"));
        }

        JsonNode events = data(send(get("/api/books/{id}/reading-events", dune), null));
        assertThat(events).hasSize(2);
        assertThat(events.get(0).get("pages").asDouble()).isCloseTo(20, within(1e-9));
        assertThat(events.get(1).get("pages").asDouble()).isCloseTo(20, within(1e-9));

        send(get("/api/stats/activity").param("today", today.toString()), null)
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.since").value(today.minusDays(1).toString()))
                .andExpect(jsonPath("$.data.currentStreak").value(2))
                .andExpect(jsonPath("$.data.longestStreak").value(2));
        send(get("/api/stats/activity").param("today", today.plusDays(9).toString()), null)
                .andExpect(status().isBadRequest());
    }

    @Test
    @Order(4)
    void deletingASegmentRecountsTheOthers() throws Exception {
        JsonNode events = data(send(get("/api/books/{id}/reading-events", dune), null));
        // El más antiguo (0 a 0,10) va al final: la lista es de la más reciente a la más antigua
        long oldest = events.get(1).get("id").asLong();

        send(delete("/api/reading-events/{id}", oldest), null).andExpect(status().isOk());

        // El que queda (0,05 a 0,20) pasa a contar entero
        JsonNode left = data(send(get("/api/books/{id}/reading-events", dune), null));
        assertThat(left).hasSize(1);
        assertThat(left.get(0).get("pages").asDouble()).isCloseTo(30, within(1e-9));
    }

    @Test
    @Order(5)
    void finishingTheRereadCountsItAgain() throws Exception {
        patchSession(dune, """
                {"status":"FINISHED","rating":5,"countPages":true,"localDate":"%s"}
                """.formatted(today))
                .andExpect(status().isOk());

        send(get("/api/stats/dashboard"), null)
                .andExpect(jsonPath("$.data.totalPagesRead").value(400))
                .andExpect(jsonPath("$.data.ratingDistribution['5']").value(1))
                .andExpect(jsonPath("$.data.ratingDistribution['4']").value(0))
                .andExpect(jsonPath("$.data.recentlyFinished.length()").value(1))
                .andExpect(jsonPath("$.data.recentlyFinished[0].endDate").value(today.toString()));
        send(get("/api/books/shelf"), null)
                .andExpect(jsonPath("$.data[0].endDate").value(today.toString()));
        send(get("/api/books/{id}/reads", dune), null)
                .andExpect(jsonPath("$.data.reads.length()").value(2))
                .andExpect(jsonPath("$.data.reads[0].current").value(true));
        JsonNode events = data(send(get("/api/books/{id}/reading-events", dune), null));
        assertThat(events).hasSize(2);
        assertThat(events.get(0).get("source").asText()).isEqualTo("MANUAL");
    }

    @Test
    @Order(6)
    void pastReadsCanBeAddedEditedAndRemoved() throws Exception {
        send(post("/api/books/{id}/reads", formula),
                "{\"startDate\":\"%s\",\"endDate\":\"%s\"}".formatted(today, lastYear))
                .andExpect(status().isBadRequest());
        send(post("/api/books/{id}/reads", formula), "{\"endDate\":\"%s\"}".formatted(today.plusDays(5)))
                .andExpect(status().isBadRequest());
        send(post("/api/books/{id}/reads", formula), "{}").andExpect(status().isBadRequest());

        long read = data(send(post("/api/books/{id}/reads", formula),
                "{\"endDate\":\"2020-02-29\",\"rating\":2.7}")
                .andExpect(status().isCreated())).get("id").asLong();
        send(get("/api/books/{id}/session", formula), null)
                .andExpect(jsonPath("$.data.status").value("PENDING"))
                .andExpect(jsonPath("$.data.rating").value(2.5));

        send(put("/api/books/{id}/reads/{read}", formula, read), "{\"endDate\":\"2020-03-01\",\"rating\":3}")
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.endDate").value("2020-03-01"));
        assertThat(titles(get("/api/books").param("sort", "finished,desc"))).containsExactly("Dune", "=SUMA(A1)");
        send(get("/api/books").param("rating", "3"), null)
                .andExpect(jsonPath("$.data.totalElements").value(1));

        send(delete("/api/books/{id}/reads/{read}", formula, read), null).andExpect(status().isOk());
        send(get("/api/books/{id}/session", formula), null)
                .andExpect(jsonPath("$.data.rating").doesNotExist());
        send(get("/api/books/shelf"), null).andExpect(jsonPath("$.data.length()").value(1));
    }

    @Test
    @Order(7)
    void exportIncludesTheHistoryAndNeutralisesFormulas() throws Exception {
        JsonNode books = objectMapper.readTree(body(send(get("/api/export/json"), null)));
        JsonNode exported = find(books, "Dune");
        assertThat(exported.get("session").get("status").asText()).isEqualTo("FINISHED");
        assertThat(exported.get("pastReads")).hasSize(1);
        assertThat(exported.get("readingEvents")).hasSize(2);
        assertThat(find(books, "=SUMA(A1)").get("pastReads")).isEmpty();

        String csv = body(send(get("/api/export/csv"), null));
        assertThat(csv.lines().findFirst().orElseThrow()).endsWith("notes,timesRead,lastFinished");
        assertThat(csv).contains(",'=SUMA(A1),");
        assertThat(csv.lines().filter(line -> line.contains(",Dune,")).findFirst().orElseThrow())
                .endsWith(",2," + today);
    }

    @Test
    @Order(8)
    void aPositionFromAClosedReadIsIgnored() throws Exception {
        patchSession(dune, "{\"status\":\"PENDING\"}")
                .andExpect(jsonPath("$.data.readNumber").value(3));

        patchSession(dune, "{\"currentPage\":150,\"readNumber\":2}")
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.currentPage").doesNotExist());

        // La lectura actual se descarta; la archivada sigue contando
        send(get("/api/stats/dashboard"), null)
                .andExpect(jsonPath("$.data.totalPagesRead").value(200));
    }

    @Test
    @Order(9)
    void anotherUserCannotSeeNorTouchTheHistory() throws Exception {
        long event = data(send(get("/api/books/{id}/reading-events", dune), null)).get(0).get("id").asLong();

        for (MockHttpServletRequestBuilder request : List.of(
                get("/api/books/{id}/reads", dune),
                get("/api/books/{id}/reading-events", dune),
                post("/api/books/{id}/reads/restart", dune),
                delete("/api/reading-events/{id}", event))) {
            mockMvc.perform(request.header("Authorization", "Bearer " + otherToken))
                    .andExpect(status().isNotFound());
        }
        mockMvc.perform(post("/api/reading-events")
                        .header("Authorization", "Bearer " + otherToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"events":[{"clientId":"%s","bookId":%d,"day":"%s","from":0,"to":1}]}
                                """.formatted(UUID.randomUUID(), dune, today)))
                .andExpect(jsonPath("$.data.rejected[0].reason").value("Libro no encontrado"));
        mockMvc.perform(get("/api/stats/activity").header("Authorization", "Bearer " + otherToken))
                .andExpect(jsonPath("$.data.days.length()").value(0));
    }

    @Test
    @Order(10)
    void deletingABookDeletesItsHistory() throws Exception {
        send(delete("/api/books/{id}", dune), null).andExpect(status().isOk());

        send(get("/api/stats/activity"), null)
                .andExpect(jsonPath("$.data.days.length()").value(0))
                .andExpect(jsonPath("$.data.currentStreak").value(0));
    }

    @Test
    @Order(11)
    void rereadingTwiceKeepsEveryRead() throws Exception {
        long emma = createBook("Emma", 100);
        for (int read = 1; read <= 2; read++) {
            patchSession(emma, "{\"status\":\"FINISHED\"}").andExpect(jsonPath("$.data.readNumber").value(read));
            send(post("/api/books/{id}/reads/restart", emma), null).andExpect(status().isOk());
        }
        patchSession(emma, "{\"status\":\"FINISHED\"}").andExpect(jsonPath("$.data.readNumber").value(3));

        send(get("/api/books/{id}/reads", emma), null).andExpect(jsonPath("$.data.reads.length()").value(3));
        send(get("/api/stats/dashboard"), null)
                .andExpect(jsonPath("$.data.totalPagesRead").value(300))
                .andExpect(jsonPath("$.data.booksFinishedThisYear").value(3))
                .andExpect(jsonPath("$.data.recentlyFinished.length()").value(1));
    }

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

    private long createBook(String title, Integer pages) throws Exception {
        return data(send(post("/api/books"),
                "{\"title\":\"%s\",\"author\":\"Anon\",\"pages\":%s,\"type\":\"PHYSICAL\"}".formatted(title, pages))
                .andExpect(status().isCreated())).get("id").asLong();
    }

    private ResultActions patchSession(long id, String content) throws Exception {
        return send(patch("/api/books/{id}/session", id), content);
    }

    /** La petición como el dueño de los libros. */
    private ResultActions send(MockHttpServletRequestBuilder request, String content) throws Exception {
        request.header("Authorization", "Bearer " + token);
        if (content != null) {
            request.contentType(MediaType.APPLICATION_JSON).content(content);
        }
        return mockMvc.perform(request);
    }

    private static String body(ResultActions result) throws Exception {
        return result.andReturn().getResponse().getContentAsString(StandardCharsets.UTF_8);
    }

    private JsonNode data(ResultActions result) throws Exception {
        return objectMapper.readTree(body(result)).get("data");
    }

    private List<String> titles(MockHttpServletRequestBuilder request) throws Exception {
        List<String> titles = new ArrayList<>();
        data(send(request, null).andExpect(status().isOk())).get("content")
                .forEach(book -> titles.add(book.get("title").asText()));
        return titles;
    }

    private static JsonNode find(JsonNode books, String title) {
        for (JsonNode book : books) {
            if (book.get("title").asText().equals(title)) {
                return book;
            }
        }
        throw new AssertionError("No está " + title);
    }
}
