package com.mylibrary.service.isbn;

import com.mylibrary.exception.ExternalServiceException;

import java.time.Clock;

/**
 * Freno global hacia el servicio externo: separa sus peticiones por un tiempo mínimo, sean de
 * quien sean, para no pasar el límite que fija el servicio. Quien llega y encuentra el turno
 * cerca espera; si el turno queda demasiado lejos, se rinde.
 */
class ProviderThrottle {

    @FunctionalInterface
    interface Sleeper {
        void sleep(long millis) throws InterruptedException;
    }

    private final Clock clock;
    private final long intervalMillis;
    private final long maxWaitMillis;
    private final Sleeper sleeper;
    /** Primer instante en que se puede hacer la siguiente petición. */
    private long nextFree;

    ProviderThrottle(Clock clock, long intervalMillis, long maxWaitMillis, Sleeper sleeper) {
        this.clock = clock;
        this.intervalMillis = intervalMillis;
        this.maxWaitMillis = maxWaitMillis;
        this.sleeper = sleeper;
    }

    /** Espera el turno de la próxima petición; falla si hay que esperar más de lo razonable. */
    void acquire() {
        long wait;
        synchronized (this) {
            long now = clock.millis();
            long start = Math.max(now, nextFree);
            wait = start - now;
            if (wait > maxWaitMillis) {
                throw new ExternalServiceException(
                        "La búsqueda por ISBN está ocupada. Probá de nuevo en unos segundos.", null);
            }
            nextFree = start + intervalMillis;
        }
        if (wait > 0) {
            try {
                sleeper.sleep(wait);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                throw new ExternalServiceException("La búsqueda por ISBN se interrumpió.", e);
            }
        }
    }
}
