"use client";

import type { ReactNode } from "react";
import { HISTORY_CLASSES } from "@/lib/history";

export interface FilterState {
  /** datetime-local values, local time. */
  fromInput: string;
  toInput: string;
  clipsOnly: boolean;
  classes: string[];
  statuses: string[];
}

function toggle(list: readonly string[], value: string): string[] {
  return list.includes(value) ? list.filter((item) => item !== value) : [...list, value];
}

function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={`rounded-lg border px-3 py-1.5 text-xs transition-colors ${
        on ? "border-accent/60 bg-surface-raised text-foreground" : "border-border text-muted hover:text-foreground"
      }`}
    >
      {children}
    </button>
  );
}

const INPUT =
  "rounded-lg border border-border bg-surface px-2 py-1.5 text-xs text-foreground [color-scheme:dark] focus:border-accent focus:outline-none";

export function HistoryFilters({
  value,
  statuses,
  rangeError,
  onChange,
  onReset,
}: {
  value: FilterState;
  /** The statuses the node's events actually use. */
  statuses: string[];
  rangeError: string | null;
  onChange: (next: FilterState) => void;
  onReset: () => void;
}) {
  return (
    <section className="card mb-4 flex flex-col gap-3 p-4" aria-label="Filters">
      <div className="flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1 text-xs text-muted">
          From (local)
          <input
            type="datetime-local"
            className={INPUT}
            value={value.fromInput}
            onChange={(e) => onChange({ ...value, fromInput: e.target.value })}
          />
        </label>
        <label className="flex flex-col gap-1 text-xs text-muted">
          To (local)
          <input
            type="datetime-local"
            className={INPUT}
            value={value.toInput}
            onChange={(e) => onChange({ ...value, toInput: e.target.value })}
          />
        </label>
        <button
          type="button"
          onClick={onReset}
          className="rounded-lg px-3 py-1.5 text-xs text-muted transition-colors hover:text-foreground"
        >
          Last 48 h
        </button>
        <label className="ml-auto flex cursor-pointer items-center gap-2 text-xs text-foreground">
          <input
            type="checkbox"
            className="accent-[var(--accent)]"
            checked={value.clipsOnly}
            onChange={(e) => onChange({ ...value, clipsOnly: e.target.checked })}
          />
          Clips only
        </label>
      </div>
      {rangeError && <p className="text-xs text-danger">{rangeError}</p>}
      <div className="flex flex-wrap items-center gap-2">
        <span className="mr-1 text-xs text-muted">Class</span>
        {HISTORY_CLASSES.map((cls) => (
          <Chip key={cls} on={value.classes.includes(cls)} onClick={() => onChange({ ...value, classes: toggle(value.classes, cls) })}>
            {cls}
          </Chip>
        ))}
        {statuses.length > 0 && <span className="ml-3 mr-1 text-xs text-muted">Status</span>}
        {statuses.map((status) => (
          <Chip
            key={status}
            on={value.statuses.includes(status)}
            onClick={() => onChange({ ...value, statuses: toggle(value.statuses, status) })}
          >
            {status}
          </Chip>
        ))}
      </div>
    </section>
  );
}
