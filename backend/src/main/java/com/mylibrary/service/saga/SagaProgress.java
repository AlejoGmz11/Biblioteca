package com.mylibrary.service.saga;

import com.mylibrary.dto.saga.NextReadKind;
import com.mylibrary.dto.saga.NextReadResponse;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.Set;
import java.util.stream.Collectors;
import java.util.stream.IntStream;

/**
 * Cómo va una saga y qué sigue. Es lógica pura: no toca la base de datos.
 *
 * <p>Los libros con el mismo número (ediciones de lo mismo) cuentan como uno; los que
 * no tienen número van al final y cada uno cuenta por separado.
 */
public final class SagaProgress {

    private SagaProgress() {
    }

    public record Summary(long ownedCount, long finishedCount, long readingCount, NextReadResponse next) {
    }

    /** Los libros que cuentan como uno. */
    private record Volume(Integer order, List<SagaBook> books) {

        boolean read() {
            return books.stream().anyMatch(SagaBook::read);
        }

        Optional<SagaBook> reading() {
            return books.stream().filter(SagaBook::reading).findFirst();
        }

        SagaBook first() {
            return books.get(0);
        }
    }

    public static Summary summarize(Integer totalBooks, List<SagaBook> books) {
        List<Volume> volumes = volumes(books);
        return new Summary(
                volumes.size(),
                volumes.stream().filter(Volume::read).count(),
                volumes.stream().filter(volume -> volume.reading().isPresent()).count(),
                next(totalBooks, volumes));
    }

    private static List<Volume> volumes(List<SagaBook> books) {
        Map<Integer, List<SagaBook>> numbered = new LinkedHashMap<>();
        List<Volume> loose = new ArrayList<>();
        for (SagaBook book : books) {
            if (book.order() == null) {
                loose.add(new Volume(null, List.of(book)));
            } else {
                numbered.computeIfAbsent(book.order(), order -> new ArrayList<>()).add(book);
            }
        }
        List<Volume> volumes = numbered.entrySet().stream()
                .sorted(Map.Entry.comparingByKey())
                .map(entry -> new Volume(entry.getKey(), entry.getValue()))
                .collect(Collectors.toCollection(ArrayList::new));
        volumes.addAll(loose);
        return volumes;
    }

    private static NextReadResponse next(Integer totalBooks, List<Volume> volumes) {
        // 1. Si hay uno en «Leyendo», se sigue con ese
        for (Volume volume : volumes) {
            Optional<SagaBook> reading = volume.reading();
            if (reading.isPresent()) {
                return pointing(NextReadKind.CONTINUE, reading.get());
            }
        }

        List<Integer> missing = missingNumbers(totalBooks, volumes);
        Volume candidate = volumes.stream().filter(volume -> !volume.read()).findFirst().orElse(null);
        if (candidate != null) {
            if (candidate.order() != null) {
                // 3. Si falta un número anterior se avisa en vez de saltar al siguiente
                Optional<Integer> gap = missing.stream().filter(number -> number < candidate.order()).findFirst();
                if (gap.isPresent()) {
                    return absent(gap.get());
                }
            }
            // 2. El primero que todavía no se leyó
            return pointing(NextReadKind.NEXT, candidate.first());
        }
        // Todo lo que hay está leído, pero puede faltar lo que todavía no se tiene
        return missing.isEmpty() ? null : absent(missing.get(0));
    }

    /**
     * Los números que faltan hasta el mayor que se tiene o hasta el total indicado. Los libros
     * sin número pueden ser los que faltan, así que ocupan los primeros huecos.
     */
    private static List<Integer> missingNumbers(Integer totalBooks, List<Volume> volumes) {
        Set<Integer> numbers = volumes.stream().map(Volume::order).filter(Objects::nonNull)
                .collect(Collectors.toSet());
        long loose = volumes.stream().filter(volume -> volume.order() == null).count();
        int highest = Math.max(totalBooks == null ? 0 : totalBooks,
                numbers.stream().mapToInt(Integer::intValue).max().orElse(0));
        List<Integer> gaps = IntStream.rangeClosed(1, highest)
                .filter(number -> !numbers.contains(number))
                .boxed()
                .toList();
        return gaps.subList((int) Math.min(loose, gaps.size()), gaps.size());
    }

    private static NextReadResponse pointing(NextReadKind kind, SagaBook book) {
        return new NextReadResponse(kind, book.id(), book.title(), book.order(), null);
    }

    private static NextReadResponse absent(int number) {
        return new NextReadResponse(NextReadKind.MISSING, null, null, null, number);
    }
}
