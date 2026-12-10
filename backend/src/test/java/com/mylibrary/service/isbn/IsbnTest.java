package com.mylibrary.service.isbn;

import com.mylibrary.exception.BadRequestException;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.NullSource;
import org.junit.jupiter.params.provider.ValueSource;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class IsbnTest {

    @ParameterizedTest
    @CsvSource(delimiter = '|', textBlock = """
            9780306406157                | 9780306406157
            978-0-306-40615-7            | 9780306406157
            978 0 306 40615 7            | 9780306406157
            0306406152                   | 9780306406157
            0-306-40615-2                | 9780306406157
            843760494X                   | 9788437604947
            84-376-0494-x                | 9788437604947
            080442957X                   | 9780804429573
            9791090636071                | 9791090636071
            ISBN 978-0-306-40615-7       | 9780306406157
            ISBN-13: 978 0 306 40615 7   | 9780306406157
            isbn:0306406152              | 9780306406157
            ISBN-10 0-306-40615-2        | 9780306406157
            urn:isbn:978-0-306-40615-7   | 9780306406157
            URN:ISBN:0306406152          | 9780306406157
            """)
    void normalizesToIsbn13(String raw, String expected) {
        assertThat(Isbn.parse(raw).isbn13()).isEqualTo(expected);
    }

    @Test
    void anIsbn10AndItsIsbn13AreTheSameBook() {
        assertThat(Isbn.parse("0-306-40615-2")).isEqualTo(Isbn.parse("978-0-306-40615-7"));
    }

    @Test
    void acceptsTheDashesAndSpacesThatComeFromTheWeb() {
        assertThat(Isbn.parse("978–0–306–40615–7").isbn13()).isEqualTo("9780306406157");
        assertThat(Isbn.parse("978−0306406157").isbn13()).isEqualTo("9780306406157");
        assertThat(Isbn.parse("978 0306406157").isbn13()).isEqualTo("9780306406157");
        assertThat(Isbn.parse("  9780306406157\n").isbn13()).isEqualTo("9780306406157");
    }

    @ParameterizedTest
    @NullSource
    @ValueSource(strings = {
            "", "   ", "abc",
            "123",                // corto
            "9780306406158",      // dígito de control equivocado
            "0306406153",         // ídem, ISBN-10
            "978030640615",       // doce cifras
            "97803064061570",     // catorce
            "978030640615X",      // la X solo vale al final de un ISBN-10
            "03064X6152",
            "9770306406152",      // el ISBN-13 empieza por 978 o 979
            "9780306406157 y más"
    })
    void rejectsWhatIsNotAnIsbn(String raw) {
        assertThat(Isbn.tryParse(raw)).isEmpty();
        assertThatThrownBy(() -> Isbn.parse(raw)).isInstanceOf(BadRequestException.class);
    }
}
