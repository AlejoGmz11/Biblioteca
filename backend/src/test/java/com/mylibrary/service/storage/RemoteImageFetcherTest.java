package com.mylibrary.service.storage;

import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

import java.io.IOException;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.URI;

import static org.assertj.core.api.Assertions.assertThat;

class RemoteImageFetcherTest {

    private static final byte[] PNG = {(byte) 0x89, 'P', 'N', 'G'};

    private HttpServer server;
    private String base;

    @BeforeEach
    void startServer() throws IOException {
        server = HttpServer.create(new InetSocketAddress(InetAddress.getLoopbackAddress(), 0), 0);
        base = "http://localhost:" + server.getAddress().getPort();
        respond("/cover.png", 200, "image/png", PNG);
        respond("/page.html", 200, "text/html", PNG);
        respond("/vector.svg", 200, "image/svg+xml", PNG);
        respond("/huge.png", 200, "image/png", new byte[RemoteImageFetcher.MAX_BYTES + 1]);
        redirect("/moved", "/cover.png");
        redirect("/internal", "http://blocked.invalid/secret");
        redirect("/loop", "/loop");
        chain("/ol", 2);
        chain("/r5", 5);
        chain("/r6", 6);
        server.start();
    }

    @AfterEach
    void stopServer() {
        server.stop(0);
    }

    /** Permite solo el servidor local de la prueba. */
    private final RemoteImageFetcher fetcher =
            new RemoteImageFetcher((URI uri) -> "localhost".equals(uri.getHost()));

    @Test
    void downloadsAnImage() {
        assertThat(fetcher.fetch(base + "/cover.png")).hasValueSatisfying(cover -> {
            assertThat(cover.contentType()).isEqualTo("image/png");
            assertThat(cover.content()).isEqualTo(PNG);
        });
    }

    @Test
    void followsRedirectsToAllowedTargets() {
        assertThat(fetcher.fetch(base + "/moved")).isPresent();
    }

    /** Las portadas de Open Library pasan por dos redirecciones antes de llegar a la imagen. */
    @Test
    void followsTheTwoRedirectsOfAnOpenLibraryCover() {
        assertThat(fetcher.fetch(base + "/ol/0")).isPresent();
    }

    @Test
    void followsUpToFiveRedirects() {
        assertThat(fetcher.fetch(base + "/r5/0")).isPresent();
    }

    @ParameterizedTest
    @ValueSource(strings = {"/internal", "/loop", "/r6/0", "/page.html", "/vector.svg", "/huge.png", "/missing"})
    void rejectsUnsafeOrUnusableResponses(String path) {
        assertThat(fetcher.fetch(base + path)).isEmpty();
    }

    @Test
    void defaultRulesNeverReachTheLocalServer() {
        assertThat(new RemoteImageFetcher().fetch(base + "/cover.png")).isEmpty();
    }

    @ParameterizedTest
    @ValueSource(strings = {
            "http://127.0.0.1/a.png", "http://localhost/a.png", "http://10.0.0.5/a.png",
            "http://172.16.3.4/a.png", "http://192.168.1.1/a.png", "http://169.254.169.254/latest",
            "http://100.64.0.1/a.png", "http://0.0.0.0/a.png", "http://[::1]/a.png",
            "http://[fd00::1]/a.png", "http://[fe80::1]/a.png", "http://[2002:7f00:1::]/a.png",
            "http://[::ffff:127.0.0.1]/a.png", "ftp://93.184.216.34/a.png", "file:///etc/passwd",
            "http://93.184.216.34:8080/a.png", "http://user@93.184.216.34/a.png"
    })
    void blocksInternalAndNonWebTargets(String url) {
        assertThat(RemoteImageFetcher.isPublicTarget(URI.create(url))).isFalse();
    }

    @ParameterizedTest
    @ValueSource(strings = {"http://93.184.216.34/a.png", "https://[2606:4700:4700::1111]/a.png"})
    void allowsPublicAddresses(String url) {
        assertThat(RemoteImageFetcher.isPublicTarget(URI.create(url))).isTrue();
    }

    @Test
    void invalidUrlsGiveNoCover() {
        assertThat(fetcher.fetch("no es una url")).isEmpty();
    }

    private void respond(String path, int status, String type, byte[] body) {
        server.createContext(path, exchange -> {
            exchange.getResponseHeaders().add("Content-Type", type);
            exchange.sendResponseHeaders(status, body.length);
            try (var out = exchange.getResponseBody()) {
                out.write(body);
            } catch (IOException ignored) {
                // El cliente corta la descarga cuando supera el tamaño máximo.
            }
        });
    }

    /** Una cadena de {@code hops} redirecciones que acaba en la imagen: {@code prefix/0} es el principio. */
    private void chain(String prefix, int hops) {
        for (int i = 0; i < hops; i++) {
            redirect(prefix + "/" + i, i == hops - 1 ? "/cover.png" : prefix + "/" + (i + 1));
        }
    }

    private void redirect(String path, String location) {
        server.createContext(path, exchange -> {
            exchange.getResponseHeaders().add("Location", location);
            exchange.sendResponseHeaders(302, -1);
            exchange.close();
        });
    }
}
