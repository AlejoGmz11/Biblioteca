package com.mylibrary.integration;

import org.springframework.test.context.DynamicPropertyRegistry;
import org.testcontainers.DockerClientFactory;
import org.testcontainers.containers.PostgreSQLContainer;

import java.net.URI;

/**
 * PostgreSQL de los tests de integración. Con la variable {@code IT_DB_URL} usa esa
 * base (usuario y clave en {@code IT_DB_USER} / {@code IT_DB_PASSWORD}); sin ella
 * levanta un contenedor con Testcontainers.
 *
 * <p>La base externa tiene que ser desechable: se exige que su nombre termine en
 * {@code _test} y cada clase de test trabaja en un esquema nuevo.
 */
final class TestPostgres {

    private static final String EXTERNAL_URL = System.getenv("IT_DB_URL");

    private TestPostgres() {
    }

    static boolean isAvailable() {
        return hasExternalDatabase() || DockerClientFactory.instance().isDockerAvailable();
    }

    static void register(DynamicPropertyRegistry registry, String suite) {
        if (hasExternalDatabase()) {
            registerExternal(registry, suite);
        } else {
            registerContainer(registry);
        }
        // Estos tests no usan ebooks: nunca deben tocar el bucket de desarrollo
        registry.add("app.ebook.storage.create-bucket", () -> false);
        registry.add("app.ebook.storage.bucket", () -> "mylibrary-ebooks-it");
    }

    private static boolean hasExternalDatabase() {
        return EXTERNAL_URL != null && !EXTERNAL_URL.isBlank();
    }

    private static void registerExternal(DynamicPropertyRegistry registry, String suite) {
        String database = databaseName(EXTERNAL_URL);
        if (!database.endsWith("_test")) {
            throw new IllegalStateException(
                    "IT_DB_URL debe apuntar a una base desechable cuyo nombre termine en _test, no a '"
                            + database + "'");
        }
        String schema = "it_" + suite + "_" + System.currentTimeMillis();
        String separator = EXTERNAL_URL.contains("?") ? "&" : "?";
        String url = EXTERNAL_URL + separator + "currentSchema=" + schema;
        registry.add("spring.datasource.url", () -> url);
        registry.add("spring.datasource.username", () -> env("IT_DB_USER", "mylibrary"));
        registry.add("spring.datasource.password", () -> env("IT_DB_PASSWORD", "mylibrary"));
        registry.add("spring.flyway.schemas", () -> schema);
    }

    private static void registerContainer(DynamicPropertyRegistry registry) {
        // Un contenedor por clase, igual que antes; Testcontainers lo elimina al terminar
        PostgreSQLContainer<?> postgres = new PostgreSQLContainer<>("postgres:16-alpine");
        postgres.start();
        registry.add("spring.datasource.url", postgres::getJdbcUrl);
        registry.add("spring.datasource.username", postgres::getUsername);
        registry.add("spring.datasource.password", postgres::getPassword);
    }

    /** {@code jdbc:postgresql://host:5432/nombre?x=y} → {@code nombre}. */
    static String databaseName(String jdbcUrl) {
        String path = URI.create(jdbcUrl.substring("jdbc:".length())).getPath();
        return path == null ? "" : path.replaceFirst("^/", "");
    }

    private static String env(String name, String fallback) {
        String value = System.getenv(name);
        return value == null || value.isBlank() ? fallback : value;
    }
}
