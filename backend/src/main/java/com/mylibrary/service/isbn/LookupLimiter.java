package com.mylibrary.service.isbn;

import com.mylibrary.exception.TooManyRequestsException;
import org.springframework.stereotype.Component;

import java.time.Clock;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * Límite de búsquedas por usuario (ventana fija de un minuto). Se identifica a quien busca por su
 * sesión, no por su dirección IP: el filtro de autenticación sí usa la IP, y la cabecera
 * {@code X-Forwarded-For} que lee la puede escribir cualquiera.
 */
@Component
public class LookupLimiter {

    private static final long WINDOW_MILLIS = 60_000;
    /** A partir de cuántos usuarios distintos se descartan las ventanas ya vencidas. */
    private static final int PRUNE_ABOVE = 1_000;

    private final Clock clock;
    private final int perMinute;
    private final Map<Long, Window> windows = new ConcurrentHashMap<>();

    public LookupLimiter(Clock clock, IsbnProperties props) {
        this.clock = clock;
        this.perMinute = props.userLimitPerMinute();
    }

    /** 429 si el usuario ya hizo todas las búsquedas que le tocan en este minuto. */
    public void check(Long userId) {
        long now = clock.millis();
        long minute = now / WINDOW_MILLIS;
        Window window = windows.compute(userId, (id, existing) ->
                existing == null || existing.minute != minute ? new Window(minute) : existing);

        if (window.count.incrementAndGet() > perMinute) {
            long retryAfter = Math.max(1, (WINDOW_MILLIS - now % WINDOW_MILLIS + 999) / 1000);
            throw new TooManyRequestsException(
                    "Hiciste muchas búsquedas seguidas. Esperá un momento y probá de nuevo.", retryAfter);
        }
        if (windows.size() > PRUNE_ABOVE) {
            windows.values().removeIf(w -> w.minute != minute);
        }
    }

    private record Window(long minute, AtomicInteger count) {
        Window(long minute) {
            this(minute, new AtomicInteger());
        }
    }
}
