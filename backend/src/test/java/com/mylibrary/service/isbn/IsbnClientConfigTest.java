package com.mylibrary.service.isbn;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.NullAndEmptySource;
import org.junit.jupiter.params.provider.ValueSource;

import static org.assertj.core.api.Assertions.assertThat;

class IsbnClientConfigTest {

    @ParameterizedTest
    @NullAndEmptySource
    @ValueSource(strings = {"   ", "\r\n"})
    void withoutContactTheClientNameIsGeneric(String contact) {
        assertThat(IsbnClientConfig.userAgent(contact)).isEqualTo("isbn-lookup/1.0");
    }

    @Test
    void withContactItIsAppendedAsWritten() {
        assertThat(IsbnClientConfig.userAgent("  me@example.test ")).isEqualTo("isbn-lookup/1.0 (me@example.test)");
    }

    @Test
    void whatCannotGoInAHeaderIsDropped() {
        String agent = IsbnClientConfig.userAgent("Línea\r\nInyección: x");

        assertThat(agent).doesNotContain("\r").doesNotContain("\n").isEqualTo("isbn-lookup/1.0 (LneaInyeccin: x)");
    }

    @Test
    void aVeryLongContactIsCut() {
        assertThat(IsbnClientConfig.userAgent("a".repeat(500))).hasSize("isbn-lookup/1.0 ()".length() + 200);
    }
}
