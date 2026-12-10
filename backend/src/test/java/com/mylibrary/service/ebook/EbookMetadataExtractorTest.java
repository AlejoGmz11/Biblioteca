package com.mylibrary.service.ebook;

import com.mylibrary.domain.EbookFormat;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import java.nio.file.Path;

import static org.assertj.core.api.Assertions.assertThat;

class EbookMetadataExtractorTest {

    private final EbookMetadataExtractor extractor = new EbookMetadataExtractor();

    @TempDir
    Path dir;

    @Test
    void readsTitleAuthorAndPagesFromPdf() throws Exception {
        Path pdf = EbookFixtures.pdf(dir, "  Dune ", "Frank  Herbert", 3);

        EbookMetadata metadata = extractor.extract(pdf, EbookFormat.PDF);

        assertThat(metadata.title()).isEqualTo("Dune");
        assertThat(metadata.author()).isEqualTo("Frank Herbert");
        assertThat(metadata.pages()).isEqualTo(3);
    }

    @Test
    void readsDublinCoreMetadataFromEpub() throws Exception {
        Path epub = EbookFixtures.epub(dir, "El nombre del viento", "Patrick Rothfuss");

        EbookMetadata metadata = extractor.extract(epub, EbookFormat.EPUB);

        assertThat(metadata.title()).isEqualTo("El nombre del viento");
        assertThat(metadata.author()).isEqualTo("Patrick Rothfuss");
        assertThat(metadata.pages()).isNull();
    }

    @Test
    void readsTheIsbnOfAnEpubSkippingTheOtherIdentifiers() throws Exception {
        Path epub = EbookFixtures.epub(dir, "T", "A", "urn:uuid:5d1a7c6e", "urn:isbn:978-0-306-40615-7");

        assertThat(extractor.extract(epub, EbookFormat.EPUB).isbn()).isEqualTo("9780306406157");
    }

    @Test
    void anIsbn10WithoutPrefixBecomesAnIsbn13() throws Exception {
        Path epub = EbookFixtures.epub(dir, "T", "A", "0-306-40615-2");

        assertThat(extractor.extract(epub, EbookFormat.EPUB).isbn()).isEqualTo("9780306406157");
    }

    @Test
    void identifiersThatAreNotValidIsbnsAreIgnored() throws Exception {
        Path epub = EbookFixtures.epub(dir, "T", "A", "urn:uuid:5d1a7c6e", "doi:10.1000/182", "urn:isbn:9780306406158");

        EbookMetadata metadata = extractor.extract(epub, EbookFormat.EPUB);

        assertThat(metadata.isbn()).isNull();
        assertThat(metadata.hasIsbn()).isFalse();
        assertThat(metadata.title()).isEqualTo("T");
    }

    @Test
    void aPdfHasNoIsbnToRead() throws Exception {
        assertThat(extractor.extract(EbookFixtures.pdf(dir, "T", "A", 1), EbookFormat.PDF).isbn()).isNull();
    }

    @Test
    void neverFailsOnUnreadableContent() throws Exception {
        Path garbage = EbookFixtures.garbage(dir);

        assertThat(extractor.extract(garbage, EbookFormat.PDF)).isEqualTo(EbookMetadata.EMPTY);
        assertThat(extractor.extract(garbage, EbookFormat.EPUB)).isEqualTo(EbookMetadata.EMPTY);
    }

    @Test
    void emptyPdfInfoYieldsNullFields() throws Exception {
        Path pdf = EbookFixtures.pdf(dir, "", null, 1);

        EbookMetadata metadata = extractor.extract(pdf, EbookFormat.PDF);

        assertThat(metadata.hasTitle()).isFalse();
        assertThat(metadata.hasAuthor()).isFalse();
    }
}
