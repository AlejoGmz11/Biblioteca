package com.mylibrary.service.history;

import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.within;

class CoverageTest {

    private final Coverage coverage = new Coverage();

    @Test
    void separateStretchesCountInFull() {
        assertFresh(0.0, 0.2, 0.2);
        assertFresh(0.5, 0.6, 0.1);
    }

    @Test
    void onlyTheUnreadPartOfAnOverlapCounts() {
        coverage.add(0.2, 0.4);

        assertFresh(0.3, 0.5, 0.1);
        assertFresh(0.1, 0.3, 0.1);
    }

    @Test
    void readingAgainCountsNothing() {
        coverage.add(0.0, 0.5);

        assertFresh(0.1, 0.4, 0.0);
        assertFresh(0.0, 0.5, 0.0);
    }

    @Test
    void jumpingAroundCountsEachPartOnce() {
        coverage.add(0.1, 0.2);
        coverage.add(0.4, 0.5);
        coverage.add(0.8, 0.9);

        // Cubre los tres tramos y los huecos entre ellos
        assertFresh(0.0, 1.0, 0.7);
        assertFresh(0.0, 1.0, 0.0);
    }

    @Test
    void touchingStretchesAreMerged() {
        coverage.add(0.0, 0.2);
        coverage.add(0.2, 0.4);

        assertFresh(0.1, 0.3, 0.0);
        assertFresh(0.4, 0.45, 0.05);
    }

    private void assertFresh(double from, double to, double expected) {
        assertThat(coverage.add(from, to)).isCloseTo(expected, within(1e-9));
    }
}
