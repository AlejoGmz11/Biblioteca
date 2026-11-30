package com.mylibrary.integration;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.TestInstance;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Orden del listado contra un PostgreSQL real: la intercalación en español y el lugar
 * de los libros sin dato dependen de la base.
 */
@SpringBootTest
@AutoConfigureMockMvc
@RequiresPostgres
@TestInstance(TestInstance.Lifecycle.PER_CLASS)
class BookSortingIntegrationTest {

    @DynamicPropertySource
    static void dbProps(DynamicPropertyRegistry registry) {
        TestPostgres.register(registry, "sorting");
        registry.add("app.rate-limit.auth-requests-per-minute", () -> 10_000);
    }

    @Autowired
    private MockMvc mockMvc;
    @Autowired
    private ObjectMapper objectMapper;

    private String token;

    /** Creados en este orden: el id y la fecha de alta crecen de Zorro a Oso. */
    @BeforeAll
    void createLibrary() throws Exception {
        MvcResult registered = mockMvc.perform(post("/api/auth/register")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"username":"sorter","email":"sorter@test.com","password":"secret123"}
                                """))
                .andExpect(status().isCreated())
                .andReturn();
        token = body(registered).at("/data/accessToken").asText();

        createBook("Zorro", "Úrsula", 300, "[1]",
                """
                {"status":"FINISHED","rating":3,"endDate":"2026-01-10"}""");
        createBook("ana", "bruno", null, "[1]",
                """
                {"status":"FINISHED","rating":5,"endDate":"2026-03-05"}""");
        createBook("Ángel", "Ñata", 120, "[]",
                """
                {"status":"FINISHED","endDate":"2026-02-01"}""");
        // Releyéndolo: conserva una valoración que no cuenta mientras no esté terminado
        createBook("nube", "Nadia", 300, "[]",
                """
                {"status":"READING","rating":4}""");
        createBook("Ñandú", "Óscar", 80, "[]", null);
        createBook("Oso", "ana", 500, "[1,2]",
                """
                {"status":"FINISHED","rating":4.5,"endDate":"2025-12-01"}""");
    }

    @Test
    void newestFirstWhenNoOrderIsAsked() throws Exception {
        assertThat(titles(list())).containsExactly("Oso", "Ñandú", "nube", "Ángel", "ana", "Zorro");
    }

    @Test
    void sortsTitlesAndAuthorsTheSpanishWay() throws Exception {
        assertThat(titles(list().param("sort", "title,asc")))
                .containsExactly("ana", "Ángel", "nube", "Ñandú", "Oso", "Zorro");
        assertThat(titles(list().param("sort", "title,desc")))
                .containsExactly("Zorro", "Oso", "Ñandú", "nube", "Ángel", "ana");
        // Autores: ana, bruno, Nadia, Ñata, Óscar, Úrsula
        assertThat(titles(list().param("sort", "author,asc")))
                .containsExactly("Oso", "ana", "nube", "Ángel", "Ñandú", "Zorro");
    }

    @Test
    void keepsBooksWithoutPagesAtTheEndInBothDirections() throws Exception {
        assertThat(titles(list().param("sort", "pages,asc")))
                .containsExactly("Ñandú", "Ángel", "nube", "Zorro", "Oso", "ana");
        assertThat(titles(list().param("sort", "pages,desc")))
                .containsExactly("Oso", "nube", "Zorro", "Ángel", "Ñandú", "ana");
    }

    @Test
    void sortsByRatingAndEndDateOfFinishedBooksOnly() throws Exception {
        assertThat(titles(list().param("sort", "rating,desc")))
                .containsExactly("ana", "Oso", "Zorro", "Ñandú", "nube", "Ángel");
        assertThat(titles(list().param("sort", "rating,asc")))
                .containsExactly("Zorro", "Oso", "ana", "Ñandú", "nube", "Ángel");
        assertThat(titles(list().param("sort", "finished,desc")))
                .containsExactly("ana", "Ángel", "Zorro", "Oso", "Ñandú", "nube");
        assertThat(titles(list().param("sort", "finished,asc")))
                .containsExactly("Oso", "Zorro", "Ángel", "ana", "Ñandú", "nube");
    }

    @Test
    void acceptsSeveralOrdersInSequence() throws Exception {
        assertThat(titles(list().param("sort", "pages,desc").param("sort", "title,asc")))
                .containsExactly("Oso", "nube", "Zorro", "Ángel", "Ñandú", "ana");
    }

    @Test
    void combinesOrderWithEveryFilter() throws Exception {
        assertThat(titles(list().param("category", "1").param("sort", "rating,desc")))
                .containsExactly("ana", "Oso", "Zorro");
        assertThat(titles(list().param("status", "FINISHED").param("rating", "5").param("sort", "title,asc")))
                .containsExactly("ana", "Oso");
        assertThat(titles(list().param("status", "FINISHED").param("category", "1").param("sort", "finished,asc")))
                .containsExactly("Oso", "Zorro", "ana");
        assertThat(titles(list().param("type", "PHYSICAL").param("saga", "none").param("author", "Ñ")
                .param("sort", "title,asc")))
                .containsExactly("Ángel");
    }

    @Test
    void searchStillIgnoresCaseWithTheSpanishCollation() throws Exception {
        assertThat(titles(list().param("search", "ÁNG"))).containsExactly("Ángel");
        assertThat(titles(list().param("search", "zOr"))).containsExactly("Zorro");
    }

    @Test
    void pagesDoNotRepeatOrSkipBooks() throws Exception {
        List<String> seen = new ArrayList<>();
        for (int page = 0; page < 3; page++) {
            MockHttpServletRequestBuilder request = list().param("sort", "pages,asc")
                    .param("size", "2").param("page", String.valueOf(page));
            seen.addAll(titles(request));
        }

        assertThat(seen).containsExactly("Ñandú", "Ángel", "nube", "Zorro", "Oso", "ana");
        mockMvc.perform(list().param("sort", "rating,desc").param("size", "2"))
                .andExpect(jsonPath("$.data.totalElements").value(6))
                .andExpect(jsonPath("$.data.totalPages").value(3));
    }

    @Test
    void rejectsUnknownOrderFields() throws Exception {
        for (String field : List.of("foo", "user.password", "session.rating")) {
            mockMvc.perform(list().param("sort", field + ",asc"))
                    .andExpect(status().isBadRequest())
                    .andExpect(jsonPath("$.success").value(false));
        }
    }

    private MockHttpServletRequestBuilder list() {
        return get("/api/books").header("Authorization", "Bearer " + token);
    }

    private List<String> titles(MockHttpServletRequestBuilder request) throws Exception {
        JsonNode content = body(mockMvc.perform(request).andExpect(status().isOk()).andReturn())
                .at("/data/content");
        List<String> titles = new ArrayList<>();
        content.forEach(book -> titles.add(book.get("title").asText()));
        return titles;
    }

    private JsonNode body(MvcResult result) throws Exception {
        return objectMapper.readTree(result.getResponse().getContentAsString(StandardCharsets.UTF_8));
    }

    private void createBook(String title, String author, Integer pages, String categories, String session)
            throws Exception {
        MvcResult created = mockMvc.perform(post("/api/books")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"title":"%s","author":"%s","pages":%s,"type":"PHYSICAL","categoryIds":%s}
                                """.formatted(title, author, pages, categories)))
                .andExpect(status().isCreated())
                .andReturn();
        if (session != null) {
            mockMvc.perform(patch("/api/books/{id}/session", body(created).at("/data/id").asLong())
                            .header("Authorization", "Bearer " + token)
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(session))
                    .andExpect(status().isOk());
        }
    }
}
