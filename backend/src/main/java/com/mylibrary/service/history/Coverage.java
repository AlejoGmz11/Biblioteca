package com.mylibrary.service.history;

import java.util.TreeMap;

/** Partes de un libro (posiciones de 0 a 1) ya contadas en una lectura. */
final class Coverage {

    private static final double EPSILON = 1e-9;

    /** Tramos sin solaparse: inicio → fin. */
    private final TreeMap<Double, Double> intervals = new TreeMap<>();

    /** Suma el tramo y devuelve cuánto de él no estaba contado. */
    double add(double from, double to) {
        double start = from;
        double end = to;
        double overlap = 0;
        var floor = intervals.floorEntry(from);
        Double next = floor != null && floor.getValue() >= from - EPSILON ? floor.getKey() : intervals.ceilingKey(from);
        // Se unen todos los tramos que tocan o solapan el nuevo
        while (next != null && next <= to + EPSILON) {
            double existingStart = next;
            double existingEnd = intervals.remove(next);
            overlap += Math.max(0, Math.min(existingEnd, to) - Math.max(existingStart, from));
            start = Math.min(start, existingStart);
            end = Math.max(end, existingEnd);
            next = intervals.higherKey(existingStart);
        }
        intervals.put(start, end);
        double fresh = (to - from) - overlap;
        return fresh < EPSILON ? 0 : fresh;
    }
}
