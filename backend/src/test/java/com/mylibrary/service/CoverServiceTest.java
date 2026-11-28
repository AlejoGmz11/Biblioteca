package com.mylibrary.service;

import com.mylibrary.domain.Book;
import com.mylibrary.domain.PhysicalBook;
import com.mylibrary.exception.ResourceNotFoundException;
import com.mylibrary.repository.BookRepository;
import com.mylibrary.service.storage.CoverImage;
import com.mylibrary.service.storage.RemoteImageFetcher;
import com.mylibrary.service.storage.StoredImageReader;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.core.io.ByteArrayResource;

import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class CoverServiceTest {

    @Mock
    private BookRepository bookRepository;
    @Mock
    private StoredImageReader imageReader;
    @Mock
    private RemoteImageFetcher remoteImages;
    @InjectMocks
    private CoverService coverService;

    private void owns(Book book) {
        when(bookRepository.findByIdAndUserId(5L, 1L)).thenReturn(Optional.of(book));
    }

    @Test
    void prefersTheUploadedFile() {
        owns(PhysicalBook.builder().id(5L).imagePath("portada.png").imageUrl("https://x.test/a.png").build());
        when(imageReader.load("portada.png")).thenReturn(new ByteArrayResource(new byte[]{1, 2}) {
            @Override
            public String getFilename() {
                return "portada.png";
            }
        });

        CoverImage cover = coverService.load(1L, 5L);

        assertThat(cover.contentType()).isEqualTo("image/png");
        assertThat(cover.content()).containsExactly(1, 2);
        verifyNoInteractions(remoteImages);
    }

    @Test
    void downloadsTheExternalCover() {
        owns(PhysicalBook.builder().id(5L).imageUrl("https://x.test/a.jpg").build());
        CoverImage remote = new CoverImage(new byte[]{3}, "image/jpeg");
        when(remoteImages.fetch("https://x.test/a.jpg")).thenReturn(Optional.of(remote));

        assertThat(coverService.load(1L, 5L)).isSameAs(remote);
    }

    @Test
    void failsWhenTheBookHasNoCover() {
        owns(PhysicalBook.builder().id(5L).build());

        assertThatThrownBy(() -> coverService.load(1L, 5L)).isInstanceOf(ResourceNotFoundException.class);
    }

    @Test
    void neverServesSomeoneElsesBook() {
        when(bookRepository.findByIdAndUserId(5L, 2L)).thenReturn(Optional.empty());

        assertThatThrownBy(() -> coverService.load(2L, 5L)).isInstanceOf(ResourceNotFoundException.class);
        verifyNoInteractions(imageReader, remoteImages);
    }
}
