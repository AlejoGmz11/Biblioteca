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
import java.util.ArrayList;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** Sagas contra un PostgreSQL real: progreso, siguiente a leer, edición, unir y eliminar. */
@SpringBootTest
@AutoConfigureMockMvc
@RequiresPostgres
@TestInstance(TestInstance.Lifecycle.PER_CLASS)
@TestMethodOrder(MethodOrderer.OrderAnnotation.class)
class SagaIntegrationTest {

    @DynamicPropertySource
    static void dbProps(DynamicPropertyRegistry registry) {
        TestPostgres.register(registry, "sagas");
        registry.add("app.rate-limit.auth-requests-per-minute", () -> 10_000);
    }

    @Autowired
    private MockMvc mockMvc;
    @Autowired
    private ObjectMapper objectMapper;

    private String token;
    private String otherToken;
    private long duneId;
    private long dune1;
    private long dune3;
    private long foundationId;
    private long soloId;

    @BeforeAll
    void createLibrary() throws Exception {
        token = register("sagas");
        otherToken = register("stranger");

        // Dune: tiene el 1 (leído) y el 3 (pendiente); falta el 2
        dune1 = createBook("Dune", 1, "Zorro");
        dune3 = createBook("Dune: Hijos", 3, "Zorro");
        patchSession(dune1, "{\"status\":\"FINISHED\",\"rating\":4}");
        duneId = sagaIdOf(dune1);
        // Fundación: el 1 en lectura y el 2 pendiente
        long foundation1 = createBook("Fundación", 1, "ángel");
        createBook("Fundación e Imperio", 2, "ángel");
        patchSession(foundation1, "{\"status\":\"READING\"}");
        foundationId = sagaIdOf(foundation1);
        // Un libro suelto en una saga sin número
        long solo = createBook("Solo", null, "Alfa");
        soloId = sagaIdOf(solo);
    }

    @Test
    @Order(1)
    void listsTheSagasByNameWithTheirProgress() throws Exception {
        JsonNode list = data(send(get("/api/sagas"), null));

        // Orden alfabético en español, sin importar acentos ni mayúsculas
        assertThat(texts(list, "name")).containsExactly("Alfa", "ángel", "Zorro");
        JsonNode zorro = list.get(2);
        assertThat(zorro.get("bookCount").asInt()).isEqualTo(2);
        assertThat(zorro.get("ownedCount").asInt()).isEqualTo(2);
        assertThat(zorro.get("finishedCount").asInt()).isEqualTo(1);
        assertThat(zorro.get("readingCount").asInt()).isZero();
        assertThat(zorro.hasNonNull("totalBooks")).isFalse();
        // Falta el 2: se avisa en vez de saltar al 3
        assertThat(zorro.get("nextBook").get("kind").asText()).isEqualTo("MISSING");
        assertThat(zorro.get("nextBook").get("missingOrder").asInt()).isEqualTo(2);
        assertThat(zorro.get("covers")).hasSize(2);

        JsonNode angel = list.get(1);
        assertThat(angel.get("nextBook").get("kind").asText()).isEqualTo("CONTINUE");
        assertThat(angel.get("readingCount").asInt()).isEqualTo(1);
        assertThat(list.get(0).get("nextBook").get("kind").asText()).isEqualTo("NEXT");
    }

    @Test
    @Order(2)
    void theDetailListsTheBooksInOrderWithTheirState() throws Exception {
        JsonNode saga = data(send(get("/api/sagas/{id}", duneId), null));

        assertThat(saga.get("name").asText()).isEqualTo("Zorro");
        assertThat(texts(saga.get("books"), "title")).containsExactly("Dune", "Dune: Hijos");
        assertThat(saga.get("books").get(0).get("status").asText()).isEqualTo("FINISHED");
        assertThat(saga.get("books").get(0).get("timesRead").asInt()).isEqualTo(1);
        assertThat(saga.get("books").get(1).get("timesRead").asInt()).isZero();
        assertThat(saga.get("finishedCount").asInt()).isEqualTo(1);
    }

    @Test
    @Order(3)
    void aBookBeingReadAgainStillCountsAsRead() throws Exception {
        send(post("/api/books/{id}/reads/restart", dune1), null).andExpect(status().isOk());

        JsonNode saga = data(send(get("/api/sagas/{id}", duneId), null));
        assertThat(saga.get("finishedCount").asInt()).isEqualTo(1);
        assertThat(saga.get("readingCount").asInt()).isEqualTo(1);
        assertThat(saga.get("nextBook").get("kind").asText()).isEqualTo("CONTINUE");
        assertThat(saga.get("books").get(0).get("timesRead").asInt()).isEqualTo(1);
        assertThat(saga.get("books").get(0).get("status").asText()).isEqualTo("READING");

        // Se vuelve a dejar terminado, como al principio
        patchSession(dune1, "{\"status\":\"FINISHED\"}");
        assertThat(data(send(get("/api/sagas/{id}", duneId), null)).get("books").get(0).get("timesRead").asInt())
                .isEqualTo(2);
    }

    @Test
    @Order(4)
    void renamingAndSettingTheTotal() throws Exception {
        send(put("/api/sagas/{id}", duneId), "{\"name\":\"  alfa \"}").andExpect(status().isConflict());
        send(put("/api/sagas/{id}", duneId), "{\"name\":\"\"}").andExpect(status().isBadRequest());
        send(put("/api/sagas/{id}", duneId), "{\"name\":\"Dune\",\"totalBooks\":101}").andExpect(status().isBadRequest());
        // Tiene el número 3: el total no puede ser menor
        send(put("/api/sagas/{id}", duneId), "{\"name\":\"Dune\",\"totalBooks\":2}").andExpect(status().isBadRequest());

        send(put("/api/sagas/{id}", duneId), "{\"name\":\" Crónicas de Dune \",\"totalBooks\":6}")
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.name").value("Crónicas de Dune"))
                .andExpect(jsonPath("$.data.totalBooks").value(6))
                .andExpect(jsonPath("$.data.books.length()").value(2));
        // El libro sigue mostrando el nombre nuevo
        send(get("/api/books/{id}", dune3), null).andExpect(jsonPath("$.data.sagaName").value("Crónicas de Dune"));

        // Solo cambiar mayúsculas del propio nombre se permite, y sin total se borra
        send(put("/api/sagas/{id}", duneId), "{\"name\":\"CRÓNICAS DE DUNE\"}")
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.totalBooks").doesNotExist());
    }

    @Test
    @Order(5)
    void theTotalMakesTheMissingBooksVisible() throws Exception {
        send(put("/api/sagas/{id}", soloId), "{\"name\":\"Alfa\",\"totalBooks\":3}")
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.nextBook.kind").value("NEXT"));
        // Leído el único libro que tiene, falta lo que todavía no consiguió
        long solo = data(send(get("/api/sagas/{id}", soloId), null)).get("books").get(0).get("id").asLong();
        patchSession(solo, "{\"status\":\"FINISHED\"}");

        send(get("/api/sagas/{id}", soloId), null)
                .andExpect(jsonPath("$.data.nextBook.kind").value("MISSING"))
                .andExpect(jsonPath("$.data.nextBook.missingOrder").value(2))
                .andExpect(jsonPath("$.data.finishedCount").value(1));
    }

    @Test
    @Order(6)
    void reorderingNumbersTheBooksFromOne() throws Exception {
        send(put("/api/sagas/{id}/order", duneId), "{\"bookIds\":[" + dune3 + "]}").andExpect(status().isBadRequest());
        send(put("/api/sagas/{id}/order", duneId), "{\"bookIds\":[" + dune3 + "," + dune3 + "]}")
                .andExpect(status().isBadRequest());
        send(put("/api/sagas/{id}/order", duneId), "{\"bookIds\":[]}").andExpect(status().isBadRequest());

        JsonNode saga = data(send(put("/api/sagas/{id}/order", duneId),
                "{\"bookIds\":[" + dune3 + "," + dune1 + "]}").andExpect(status().isOk()));

        assertThat(texts(saga.get("books"), "title")).containsExactly("Dune: Hijos", "Dune");
        assertThat(saga.get("books").get(0).get("order").asInt()).isEqualTo(1);
        assertThat(saga.get("books").get(1).get("order").asInt()).isEqualTo(2);
        // Ya no hay huecos: no falta ningún número
        assertThat(saga.get("nextBook").get("kind").asText()).isEqualTo("NEXT");
        send(get("/api/books/{id}", dune3), null).andExpect(jsonPath("$.data.sagaOrder").value(1));
    }

    @Test
    @Order(7)
    void mergingMovesTheBooksAndRemovesTheOtherSaga() throws Exception {
        send(post("/api/sagas/{id}/merge", foundationId), "{\"sagaId\":" + foundationId + "}")
                .andExpect(status().isBadRequest());
        send(post("/api/sagas/{id}/merge", foundationId), "{}").andExpect(status().isBadRequest());

        JsonNode merged = data(send(post("/api/sagas/{id}/merge", duneId), "{\"sagaId\":" + foundationId + "}")
                .andExpect(status().isOk()));

        assertThat(merged.get("name").asText()).isEqualTo("CRÓNICAS DE DUNE");
        assertThat(merged.get("books")).hasSize(4);
        send(get("/api/sagas/{id}", foundationId), null).andExpect(status().isNotFound());
        assertThat(texts(data(send(get("/api/sagas"), null)), "name")).containsExactly("Alfa", "CRÓNICAS DE DUNE");
    }

    @Test
    @Order(8)
    void deletingMakesTheBooksStandalone() throws Exception {
        send(delete("/api/sagas/{id}", duneId), null).andExpect(status().isOk());

        send(get("/api/sagas/{id}", duneId), null).andExpect(status().isNotFound());
        send(get("/api/books/{id}", dune1), null)
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.sagaId").doesNotExist())
                .andExpect(jsonPath("$.data.sagaOrder").doesNotExist());
        // Los cuatro de Zorro y Fundación (ya unidas), más ninguno de «Alfa», que sigue siendo saga
        send(get("/api/books").param("saga", "none").param("size", "50"), null)
                .andExpect(jsonPath("$.data.totalElements").value(4));
    }

    @Test
    @Order(9)
    void anotherUserCannotSeeNorTouchTheSagas() throws Exception {
        for (MockHttpServletRequestBuilder request : List.of(
                get("/api/sagas/{id}", soloId),
                delete("/api/sagas/{id}", soloId))) {
            mockMvc.perform(request.header("Authorization", "Bearer " + otherToken)).andExpect(status().isNotFound());
        }
        for (MockHttpServletRequestBuilder request : List.of(
                put("/api/sagas/{id}", soloId),
                put("/api/sagas/{id}/order", soloId),
                post("/api/sagas/{id}/merge", soloId))) {
            mockMvc.perform(request.header("Authorization", "Bearer " + otherToken)
                            .contentType(MediaType.APPLICATION_JSON)
                            .content("{\"name\":\"X\",\"bookIds\":[1],\"sagaId\":1}"))
                    .andExpect(status().isNotFound());
        }
        mockMvc.perform(get("/api/sagas").header("Authorization", "Bearer " + otherToken))
                .andExpect(jsonPath("$.data.length()").value(0));
    }

    @Test
    @Order(10)
    void aSagaThatEndsUpEmptyDisappearsByItself() throws Exception {
        long onlyChild = createBook("Efímero", 1, "Efímera");
        long mover = createBook("Mudanza", 1, "Transitoria");
        assertThat(texts(data(send(get("/api/sagas"), null)), "name")).contains("Efímera", "Transitoria");

        // Borrar su único libro la elimina; sacar de ella a su único libro, también
        send(delete("/api/books/{id}", onlyChild), null).andExpect(status().isOk());
        send(put("/api/books/{id}", mover), """
                {"title":"Mudanza","author":"Autora","type":"PHYSICAL","saga":""}
                """).andExpect(status().isOk());

        assertThat(texts(data(send(get("/api/sagas"), null)), "name")).doesNotContain("Efímera", "Transitoria");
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

    private long createBook(String title, Integer order, String saga) throws Exception {
        return data(send(post("/api/books"), """
                {"title":"%s","author":"Autora","pages":100,"type":"PHYSICAL","saga":"%s","sagaOrder":%s,
                 "imageUrl":"https://example.test/%s.jpg"}
                """.formatted(title, saga, order, title.replace(' ', '-')))
                .andExpect(status().isCreated())).get("id").asLong();
    }

    private long sagaIdOf(long bookId) throws Exception {
        return data(send(get("/api/books/{id}", bookId), null)).get("sagaId").asLong();
    }

    private void patchSession(long id, String content) throws Exception {
        send(patch("/api/books/{id}/session", id), content).andExpect(status().isOk());
    }

    private ResultActions send(MockHttpServletRequestBuilder request, String content) throws Exception {
        request.header("Authorization", "Bearer " + token);
        if (content != null) {
            request.contentType(MediaType.APPLICATION_JSON).content(content);
        }
        return mockMvc.perform(request);
    }

    private JsonNode data(ResultActions result) throws Exception {
        return objectMapper.readTree(result.andReturn().getResponse().getContentAsString(StandardCharsets.UTF_8))
                .get("data");
    }

    private static List<String> texts(JsonNode array, String field) {
        List<String> values = new ArrayList<>();
        array.forEach(node -> values.add(node.get(field).asText()));
        return values;
    }
}
