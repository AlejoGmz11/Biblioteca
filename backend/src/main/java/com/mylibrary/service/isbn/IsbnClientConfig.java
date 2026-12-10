package com.mylibrary.service.isbn;

import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.web.client.RestClient;

import java.io.IOException;
import java.net.HttpURLConnection;
import java.time.Clock;
import java.time.Duration;

/** Cliente HTTP de Open Library: tiempos de espera cortos, identificado y sin seguir redirecciones solo. */
@Configuration
class IsbnClientConfig {

    private static final String CLIENT_NAME = "isbn-lookup/1.0";
    /** Open Library permite 1 petición por segundo a un cliente anónimo y 3 a uno identificado. */
    private static final long ANONYMOUS_INTERVAL_MS = 1_000;
    private static final long IDENTIFIED_INTERVAL_MS = 340;
    private static final long MAX_WAIT_MS = 3_000;

    @Bean
    RestClient openLibraryRestClient(RestClient.Builder builder, IsbnProperties props) {
        int timeoutMs = (int) Duration.ofSeconds(props.timeoutSeconds()).toMillis();
        SimpleClientHttpRequestFactory factory = new SimpleClientHttpRequestFactory() {
            @Override
            protected void prepareConnection(HttpURLConnection connection, String httpMethod) throws IOException {
                super.prepareConnection(connection, httpMethod);
                // Las redirecciones las sigue OpenLibraryClient, comprobando adónde llevan
                connection.setInstanceFollowRedirects(false);
            }
        };
        factory.setConnectTimeout(timeoutMs);
        factory.setReadTimeout(timeoutMs);
        return builder
                .requestFactory(factory)
                .defaultHeader(HttpHeaders.ACCEPT, MediaType.APPLICATION_JSON_VALUE)
                .defaultHeader(HttpHeaders.USER_AGENT, userAgent(props.contact()))
                .build();
    }

    @Bean
    ProviderThrottle openLibraryThrottle(Clock clock, IsbnProperties props) {
        long interval = props.contact() == null || props.contact().isBlank() ? ANONYMOUS_INTERVAL_MS : IDENTIFIED_INTERVAL_MS;
        return new ProviderThrottle(clock, interval, MAX_WAIT_MS, Thread::sleep);
    }

    /**
     * Sin contacto, un nombre genérico. Con contacto, se añade tal cual lo escribió quien instala la
     * app, limpiado de lo que no puede ir en una cabecera.
     */
    static String userAgent(String contact) {
        String clean = contact == null ? "" : contact.replaceAll("[^\\x20-\\x7E]", "").strip();
        if (clean.length() > 200) {
            clean = clean.substring(0, 200).strip();
        }
        return clean.isEmpty() ? CLIENT_NAME : CLIENT_NAME + " (" + clean + ")";
    }
}
