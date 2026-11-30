package com.mylibrary.integration;

import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

class TestPostgresTest {

    @Test
    void readsTheDatabaseNameFromAJdbcUrl() {
        assertThat(TestPostgres.databaseName("jdbc:postgresql://localhost:55432/mylibrary_test"))
                .isEqualTo("mylibrary_test");
        assertThat(TestPostgres.databaseName("jdbc:postgresql://localhost:5433/mylibrary?ssl=false"))
                .isEqualTo("mylibrary");
    }
}
