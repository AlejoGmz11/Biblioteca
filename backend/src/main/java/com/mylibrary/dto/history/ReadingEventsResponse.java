package com.mylibrary.dto.history;

import java.util.List;
import java.util.UUID;

/** Qué avances quedaron guardados (o ya lo estaban) y cuáles no se pueden aceptar. */
public record ReadingEventsResponse(List<UUID> accepted, List<Rejected> rejected) {

    public record Rejected(UUID clientId, String reason) {
    }
}
