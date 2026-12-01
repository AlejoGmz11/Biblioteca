import { localDay } from '../../core/utils/local-date';

/** Una parte del libro, con posiciones de 0 a 1. */
export interface Span {
  from: number;
  to: number;
}

/** Una parte leída y el día (local) en que se leyó. */
export interface ReadStretch extends Span {
  day: string;
}

/** Tiempo que tiene que estar a la vista para contar como leída. */
export const DWELL_MS = 5000;
/** Separación por debajo de la cual dos tramos se consideran seguidos. */
const GAP = 1e-6;

/**
 * Anota qué partes del libro se leen. Una cuenta si estuvo a la vista al menos
 * cinco segundos: pasar hojas, saltar por el índice o buscar no suma.
 */
export class ReadingTracker {
  private span: Span | null = null;
  /** Desde cuándo está a la vista; null mientras la pestaña no se ve. */
  private since: number | null = null;
  /** Tiempo a la vista antes de la última pausa. */
  private seenMs = 0;
  private counted = false;
  private hidden = false;
  private pending: ReadStretch[] = [];
  private anyRead = false;

  constructor(private readonly now: () => number = () => Date.now()) {}

  /** Si ya se leyó algo desde que se abrió el libro. */
  get hasRead(): boolean {
    return this.anyRead;
  }

  /** Cambia lo que está en pantalla; null si no se sabe qué es. */
  show(span: Span | null): void {
    if (span && this.span && span.from === this.span.from && span.to === this.span.to) return;
    this.count();
    this.span = span && span.to > span.from ? span : null;
    this.seenMs = 0;
    this.counted = false;
    this.since = this.hidden ? null : this.now();
  }

  /** La pestaña dejó de verse: el tiempo deja de correr. */
  pause(): void {
    if (this.since !== null) this.seenMs += this.now() - this.since;
    this.since = null;
    this.hidden = true;
    this.count();
  }

  resume(): void {
    this.hidden = false;
    this.since ??= this.now();
  }

  /** Lo leído desde la entrega anterior, con los tramos seguidos de cada día unidos. */
  drain(): ReadStretch[] {
    this.count();
    const merged = merge(this.pending);
    this.pending = [];
    return merged;
  }

  private count(): void {
    if (!this.span || this.counted) return;
    const now = this.now();
    if (this.seenMs + (this.since === null ? 0 : now - this.since) < DWELL_MS) return;
    this.counted = true;
    this.anyRead = true;
    this.pending.push({ ...this.span, day: localDay(new Date(now)) });
  }
}

function merge(stretches: ReadStretch[]): ReadStretch[] {
  const sorted = [...stretches].sort((a, b) => a.day.localeCompare(b.day) || a.from - b.from);
  const merged: ReadStretch[] = [];
  for (const stretch of sorted) {
    const last = merged.at(-1);
    if (last && last.day === stretch.day && stretch.from <= last.to + GAP) {
      last.to = Math.max(last.to, stretch.to);
    } else {
      merged.push({ ...stretch });
    }
  }
  return merged;
}
