// The History page's filtering, kept free of React so it can be tested with
// node --test. Events come from a node's GET /api/events with ts in UTC ISO;
// the range is picked in the browser's local time.

export const HISTORY_CLASSES = ["person", "vehicle", "animal", "package"] as const;
export type HistoryClass = (typeof HISTORY_CLASSES)[number];

/** The fields of a node event this page reads. */
export interface HistoryEvent {
  id: number;
  ts: string;
  cls: string;
  zone: string;
  status: string;
  label: string;
  confidence: number;
  confirmed: number;
  snapshot?: string | null;
  clip?: string | null;
}

export interface HistoryFilter {
  /** Inclusive start, epoch ms. */
  from: number;
  /** Inclusive end, epoch ms. */
  to: number;
  clipsOnly: boolean;
  /** Classes to show; empty shows all. */
  classes: readonly string[];
  /** Statuses to show; empty shows all. */
  statuses: readonly string[];
}

export const DEFAULT_RANGE_HOURS = 48;
const HOUR_MS = 3_600_000;

/** The value a datetime-local input wants for this instant, in local time. */
export function toLocalInput(ms: number): string {
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** A datetime-local value read as local time; null when it is not one. */
export function fromLocalInput(value: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value);
  if (!m) return null;
  const [, y, mo, d, h, mi] = m.map(Number);
  const ms = new Date(y, mo - 1, d, h, mi).getTime();
  return Number.isNaN(ms) ? null : ms;
}

/** The default window: the last 48 hours, to the end of the current minute. */
export function defaultRange(now: number): { from: number; to: number } {
  const to = Math.floor(now / 60_000) * 60_000 + 59_999;
  return { from: to + 1 - DEFAULT_RANGE_HOURS * HOUR_MS, to };
}

export function hasClip(event: HistoryEvent): boolean {
  return typeof event.clip === "string" && event.clip.length > 0;
}

/** Events in the range, newest first, before the class/status/clip filters. */
export function inRange<T extends HistoryEvent>(events: readonly T[], from: number, to: number): T[] {
  return events
    .map((event) => ({ event, at: Date.parse(event.ts) }))
    .filter(({ at }) => !Number.isNaN(at) && at >= from && at <= to)
    .sort((a, b) => b.at - a.at || b.event.id - a.event.id)
    .map(({ event }) => event);
}

/** Everything the filter keeps, newest first. */
export function applyFilter<T extends HistoryEvent>(events: readonly T[], filter: HistoryFilter): T[] {
  return inRange(events, filter.from, filter.to).filter(
    (event) =>
      (!filter.clipsOnly || hasClip(event)) &&
      (filter.classes.length === 0 || filter.classes.includes(event.cls)) &&
      (filter.statuses.length === 0 || filter.statuses.includes(event.status)),
  );
}

export interface ClassCount {
  cls: string;
  total: number;
  clips: number;
}

/**
 * Per-class counts for a set of events: the four known classes always, in
 * a fixed order, then any other class the node reported.
 */
export function countByClass(events: readonly HistoryEvent[]): ClassCount[] {
  const counts = new Map<string, ClassCount>(
    HISTORY_CLASSES.map((cls) => [cls, { cls, total: 0, clips: 0 }]),
  );
  for (const event of events) {
    const row = counts.get(event.cls) ?? { cls: event.cls, total: 0, clips: 0 };
    counts.set(event.cls, {
      ...row,
      total: row.total + 1,
      clips: row.clips + (hasClip(event) ? 1 : 0),
    });
  }
  return [...counts.values()];
}

/** The statuses present, sorted, so the filter only offers real ones. */
export function statusesOf(events: readonly HistoryEvent[]): string[] {
  return [...new Set(events.map((event) => event.status).filter(Boolean))].sort();
}

/** One page of a list; page numbers start at 0 and are clamped. */
export function pageOf<T>(items: readonly T[], page: number, size: number): { items: T[]; page: number; pages: number } {
  const pages = Math.max(1, Math.ceil(items.length / size));
  const at = Math.min(Math.max(0, page), pages - 1);
  return { items: items.slice(at * size, at * size + size), page: at, pages };
}
