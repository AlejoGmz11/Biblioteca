package com.mylibrary.service.isbn;

import com.mylibrary.exception.ExternalServiceException;
import org.junit.jupiter.api.Test;

import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class ProviderThrottleTest {

    private final MutableClock clock = new MutableClock(Instant.parse("2026-12-10T12:00:00Z"));
    private final List<Long> sleeps = new ArrayList<>();

    /** Esperar de verdad: pasa el tiempo en el reloj de la prueba. */
    private ProviderThrottle realWaiting(long interval, long maxWait) {
        return new ProviderThrottle(clock, interval, maxWait, millis -> {
            sleeps.add(millis);
            clock.advance(Duration.ofMillis(millis));
        });
    }

    @Test
    void theFirstRequestGoesThroughAtOnce() {
        realWaiting(1000, 3000).acquire();

        assertThat(sleeps).isEmpty();
    }

    @Test
    void spacesConsecutiveRequestsByTheInterval() {
        ProviderThrottle throttle = realWaiting(1000, 3000);

        throttle.acquire();
        throttle.acquire();
        throttle.acquire();

        assertThat(sleeps).containsExactly(1000L, 1000L);
    }

    @Test
    void doesNotWaitOnceTheIntervalHasPassed() {
        ProviderThrottle throttle = realWaiting(1000, 3000);

        throttle.acquire();
        clock.advance(Duration.ofMillis(1500));
        throttle.acquire();

        assertThat(sleeps).isEmpty();
    }

    @Test
    void givesUpWhenItsTurnIsTooFarAway() {
        // Varios que llegan a la vez, sin que pase el tiempo: el tercero tendría que esperar 2 s
        ProviderThrottle throttle = new ProviderThrottle(clock, 1000, 1500, millis -> { });

        throttle.acquire();
        throttle.acquire();

        assertThatThrownBy(throttle::acquire)
                .isInstanceOf(ExternalServiceException.class)
                .hasMessageContaining("ocupada");
    }

    @Test
    void anInterruptedWaitIsReportedAndKeepsTheInterruption() {
        ProviderThrottle throttle = new ProviderThrottle(clock, 1000, 3000, millis -> {
            throw new InterruptedException();
        });
        throttle.acquire();

        try {
            assertThatThrownBy(throttle::acquire).isInstanceOf(ExternalServiceException.class);
            assertThat(Thread.currentThread().isInterrupted()).isTrue();
        } finally {
            Thread.interrupted();
        }
    }
}
