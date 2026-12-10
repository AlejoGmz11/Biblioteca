package com.mylibrary.service.isbn;

import com.mylibrary.exception.TooManyRequestsException;
import org.junit.jupiter.api.Test;

import java.time.Duration;
import java.time.Instant;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class LookupLimiterTest {

    /** Diez segundos dentro del minuto. */
    private final MutableClock clock = new MutableClock(Instant.parse("2026-12-10T12:00:10Z"));

    private LookupLimiter limiter(int perMinute) {
        return new LookupLimiter(clock, new IsbnProperties("", "", "", 90, 7, 5, perMinute));
    }

    @Test
    void allowsTheConfiguredNumberAndThenAsksToWait() {
        LookupLimiter limiter = limiter(3);
        limiter.check(1L);
        limiter.check(1L);
        limiter.check(1L);

        assertThatThrownBy(() -> limiter.check(1L))
                .isInstanceOfSatisfying(TooManyRequestsException.class,
                        e -> assertThat(e.getRetryAfterSeconds()).isEqualTo(50));
    }

    @Test
    void startsAgainInTheNextMinute() {
        LookupLimiter limiter = limiter(1);
        limiter.check(1L);
        assertThatThrownBy(() -> limiter.check(1L)).isInstanceOf(TooManyRequestsException.class);

        clock.advance(Duration.ofSeconds(51));

        assertThatCode(() -> limiter.check(1L)).doesNotThrowAnyException();
    }

    @Test
    void eachUserHasTheirOwnAllowance() {
        LookupLimiter limiter = limiter(1);
        limiter.check(1L);

        assertThatCode(() -> limiter.check(2L)).doesNotThrowAnyException();
        assertThatThrownBy(() -> limiter.check(1L)).isInstanceOf(TooManyRequestsException.class);
    }

    @Test
    void neverAsksToWaitLessThanASecond() {
        LookupLimiter limiter = limiter(1);
        clock.advance(Duration.ofMillis(49_900));   // 59,9 s dentro del minuto
        limiter.check(1L);

        assertThatThrownBy(() -> limiter.check(1L))
                .isInstanceOfSatisfying(TooManyRequestsException.class,
                        e -> assertThat(e.getRetryAfterSeconds()).isEqualTo(1));
    }
}
