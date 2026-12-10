package com.mylibrary.service.isbn;

import com.mylibrary.exception.BadRequestException;

import java.util.Locale;
import java.util.Optional;
import java.util.regex.Pattern;

/**
 * Un ISBN válido, llevado siempre a ISBN-13 sin guiones ni espacios para poder
 * compararlo y usarlo como clave: el ISBN-10 «0-306-40615-2» y el ISBN-13
 * «978-0-306-40615-7» son el mismo libro.
 */
public record Isbn(String isbn13) {

    /** «ISBN», «ISBN:», «ISBN-13:», «urn:isbn:»… al principio, como se copia de una contraportada, una web o un EPUB. */
    private static final Pattern PREFIX = Pattern.compile("^(?:urn:)?isbn(?:-1[03])?\\s*:?\\s*", Pattern.CASE_INSENSITIVE);
    /** Espacios (también los de no separar) y las distintas rayas que aparecen al copiar un ISBN. */
    private static final Pattern SEPARATORS = Pattern.compile("[\\s\\p{Z}\\p{Pd}\\u2212]");
    private static final Pattern ISBN_13 = Pattern.compile("^97[89][0-9]{10}$");
    private static final Pattern ISBN_10 = Pattern.compile("^[0-9]{9}[0-9X]$");

    /** Valida y normaliza; 400 si no es un ISBN-10 o un ISBN-13 con su dígito de control correcto. */
    public static Isbn parse(String raw) {
        return tryParse(raw).orElseThrow(() -> new BadRequestException("El ISBN no es válido. Revisá los números."));
    }

    /** Vacío si no es un ISBN válido: los libros ya guardados pueden traer cualquier cosa. */
    public static Optional<Isbn> tryParse(String raw) {
        if (raw == null) {
            return Optional.empty();
        }
        String withoutPrefix = PREFIX.matcher(raw.strip()).replaceFirst("");
        String compact = SEPARATORS.matcher(withoutPrefix).replaceAll("").toUpperCase(Locale.ROOT);

        if (ISBN_13.matcher(compact).matches()) {
            return checkDigit13(compact) == compact.charAt(12) - '0' ? Optional.of(new Isbn(compact)) : Optional.empty();
        }
        if (ISBN_10.matcher(compact).matches() && hasValidCheckDigit10(compact)) {
            String body = "978" + compact.substring(0, 9);
            return Optional.of(new Isbn(body + checkDigit13(body)));
        }
        return Optional.empty();
    }

    /** Dígito de control de un ISBN-13 a partir de sus primeras doce cifras. */
    private static int checkDigit13(String digits) {
        int sum = 0;
        for (int i = 0; i < 12; i++) {
            sum += (digits.charAt(i) - '0') * (i % 2 == 0 ? 1 : 3);
        }
        return (10 - sum % 10) % 10;
    }

    /** En un ISBN-10 la suma ponderada, con la «X» valiendo 10, es múltiplo de 11. */
    private static boolean hasValidCheckDigit10(String digits) {
        int sum = 0;
        for (int i = 0; i < 10; i++) {
            char c = digits.charAt(i);
            sum += (c == 'X' ? 10 : c - '0') * (10 - i);
        }
        return sum % 11 == 0;
    }
}
