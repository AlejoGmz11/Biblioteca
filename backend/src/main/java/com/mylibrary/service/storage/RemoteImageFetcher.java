package com.mylibrary.service.storage;

import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;

import java.io.IOException;
import java.io.InputStream;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.URI;
import java.net.UnknownHostException;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.Arrays;
import java.util.Locale;
import java.util.Optional;
import java.util.Set;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import java.util.function.Predicate;

/**
 * Descarga una portada externa en nombre del usuario. Como la URL la escribe el
 * usuario, se protege contra SSRF: solo http/https en los puertos estándar, solo
 * hosts que resuelven a direcciones públicas (también tras cada redirección), solo
 * imágenes rasterizadas, con tamaño y tiempo acotados.
 *
 * <p>La conexión vuelve a resolver el nombre; la JVM guarda en caché la resolución
 * unos segundos, así que usa las mismas direcciones que se validaron.
 */
@Component
@Slf4j
public class RemoteImageFetcher {

    static final int MAX_BYTES = 5 * 1024 * 1024;
    /** Las portadas de Open Library dan 2 saltos (covers → archive.org → su servidor de archivos): queda margen. */
    private static final int MAX_REDIRECTS = 5;
    private static final Duration CONNECT_TIMEOUT = Duration.ofSeconds(3);
    private static final Duration TOTAL_TIMEOUT = Duration.ofSeconds(8);
    private static final Set<String> IMAGE_TYPES =
            Set.of("image/jpeg", "image/png", "image/webp", "image/gif");

    private final Predicate<URI> allowed;
    private final HttpClient client = HttpClient.newBuilder()
            .connectTimeout(CONNECT_TIMEOUT)
            .followRedirects(HttpClient.Redirect.NEVER)
            .build();

    @Autowired
    public RemoteImageFetcher() {
        this(RemoteImageFetcher::isPublicTarget);
    }

    /** Permite sustituir la regla de destinos en los tests, que usan un servidor local. */
    RemoteImageFetcher(Predicate<URI> allowed) {
        this.allowed = allowed;
    }

    /** Vacío si la URL no está permitida, no es una imagen o no se pudo descargar. */
    public Optional<CoverImage> fetch(String url) {
        long deadline = System.nanoTime() + TOTAL_TIMEOUT.toNanos();
        try {
            URI uri = URI.create(url.trim());
            for (int hop = 0; hop <= MAX_REDIRECTS; hop++) {
                if (!allowed.test(uri)) {
                    log.debug("Portada rechazada: destino no permitido");
                    return Optional.empty();
                }
                HttpRequest request = HttpRequest.newBuilder(uri)
                        .timeout(TOTAL_TIMEOUT)
                        .header("Accept", String.join(",", IMAGE_TYPES))
                        .header("User-Agent", "MyLibrary-cover/1.0")
                        .GET()
                        .build();
                HttpResponse<InputStream> response =
                        client.send(request, HttpResponse.BodyHandlers.ofInputStream());
                try (InputStream body = response.body()) {
                    int status = response.statusCode();
                    if (status >= 300 && status < 400) {
                        Optional<String> location = response.headers().firstValue("Location");
                        if (location.isEmpty()) {
                            return Optional.empty();
                        }
                        uri = uri.resolve(location.get());
                        continue;
                    }
                    String type = response.headers().firstValue("Content-Type")
                            .map(value -> value.split(";")[0].trim().toLowerCase(Locale.ROOT))
                            .orElse("");
                    if (status != 200 || !IMAGE_TYPES.contains(type)) {
                        return Optional.empty();
                    }
                    return read(body, deadline).map(bytes -> new CoverImage(bytes, type));
                }
            }
            return Optional.empty();
        } catch (IOException | IllegalArgumentException e) {
            log.debug("No se pudo descargar la portada: {}", e.toString());
            return Optional.empty();
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            return Optional.empty();
        }
    }

    /** Lee el cuerpo sin pasar del tamaño máximo ni del plazo total. */
    private Optional<byte[]> read(InputStream body, long deadline) throws IOException, InterruptedException {
        CompletableFuture<byte[]> download = CompletableFuture.supplyAsync(() -> {
            try {
                return body.readNBytes(MAX_BYTES + 1);
            } catch (IOException e) {
                return null;
            }
        });
        try {
            byte[] bytes = download.get(Math.max(1, deadline - System.nanoTime()), TimeUnit.NANOSECONDS);
            return Optional.ofNullable(bytes).filter(b -> b.length > 0 && b.length <= MAX_BYTES);
        } catch (TimeoutException e) {
            // Cerrar el flujo destraba la lectura pendiente.
            body.close();
            return Optional.empty();
        } catch (ExecutionException e) {
            return Optional.empty();
        }
    }

    static boolean isPublicTarget(URI uri) {
        String scheme = uri.getScheme() == null ? "" : uri.getScheme().toLowerCase(Locale.ROOT);
        int expectedPort = switch (scheme) {
            case "http" -> 80;
            case "https" -> 443;
            default -> -1;
        };
        if (expectedPort < 0 || uri.getHost() == null || uri.getUserInfo() != null
                || (uri.getPort() != -1 && uri.getPort() != expectedPort)) {
            return false;
        }
        try {
            return Arrays.stream(InetAddress.getAllByName(uri.getHost()))
                    .allMatch(RemoteImageFetcher::isPublicAddress);
        } catch (UnknownHostException e) {
            return false;
        }
    }

    static boolean isPublicAddress(InetAddress address) {
        if (address.isAnyLocalAddress() || address.isLoopbackAddress() || address.isLinkLocalAddress()
                || address.isSiteLocalAddress() || address.isMulticastAddress()) {
            return false;
        }
        byte[] raw = address.getAddress();
        int first = raw[0] & 0xff;
        int second = raw[1] & 0xff;
        if (address instanceof Inet4Address) {
            return first != 0                                      // "esta red"
                    && !(first == 100 && second >= 64 && second < 128)  // NAT del operador
                    && !(first == 192 && second == 0 && (raw[2] & 0xff) == 0)
                    && !(first == 198 && (second == 18 || second == 19)) // pruebas de red
                    && first < 240;                                // reservadas y difusión
        }
        // En IPv6 solo se aceptan direcciones globales (2000::/3), salvo 6to4 (2002::/16),
        // que puede encapsular una IPv4 interna.
        return (first & 0xe0) == 0x20 && !(first == 0x20 && second == 0x02);
    }
}
