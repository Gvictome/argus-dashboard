"use client";

/* eslint-disable @next/next/no-img-element */
// Plain <img>/<video>: both are proxied from the node with the session
// token, not static assets the image optimizer can fetch.

import { useState } from "react";
import { eventClipUrl, eventSnapshotUrl } from "@/lib/api";
import { formatTimestamp } from "@/lib/format";
import { hasClip, type HistoryEvent } from "@/lib/history";

/** One colour per detection class, shared by the cards and the counts. */
export const CLASS_COLORS: Record<string, string> = {
  person: "var(--accent)",
  vehicle: "#e3b341",
  animal: "var(--success)",
  package: "#f08fc0",
};

export function classColor(cls: string): string {
  return CLASS_COLORS[cls] ?? "var(--muted)";
}

export function HistoryCard({ event, nodeId }: { event: HistoryEvent; nodeId: string }) {
  const [stillMissing, setStillMissing] = useState(false);
  const snapshot = event.archiveClip ? (event.archiveSnapshot ?? undefined) : eventSnapshotUrl(event.id, nodeId);
  const clip = hasClip(event);

  return (
    <article className="card overflow-hidden">
      <div className="relative aspect-video bg-background">
        {clip ? (
          // preload="none": a page of cards must not pull every clip off the
          // Pi; the clip loads only when someone presses play.
          <video
            className="h-full w-full object-contain"
            controls
            preload="none"
            playsInline
            poster={stillMissing ? undefined : snapshot}
            src={event.archiveClip ?? eventClipUrl(event.id, nodeId)}
          />
        ) : stillMissing ? (
          <div className="flex h-full items-center justify-center text-xs text-muted">No snapshot</div>
        ) : (
          <img
            src={snapshot}
            alt={`Event ${event.id}: ${event.cls}`}
            loading="lazy"
            decoding="async"
            className="h-full w-full object-contain"
            onError={() => setStillMissing(true)}
          />
        )}
        <span className="pointer-events-none absolute left-2 top-2 rounded-md bg-background/80 px-2 py-0.5 font-mono text-[11px] text-foreground">
          {event.archiveClip ? "clip (PC archive)" : clip ? "clip" : "still"}
        </span>
      </div>
      <div className="space-y-1 px-3 py-2.5 text-xs">
        <div className="flex items-center justify-between gap-2">
          <span className="flex items-center gap-1.5 font-medium text-foreground">
            <span className="inline-block h-2 w-2 rounded-full" style={{ background: classColor(event.cls) }} />
            {event.cls}
          </span>
          <span className="tabular-nums text-muted">{Math.round(event.confidence * 100)}%</span>
        </div>
        <p className="tabular-nums text-foreground">{formatTimestamp(event.ts)}</p>
        <div className="flex items-center justify-between gap-2 text-muted">
          <span className="truncate" title={event.zone}>{event.zone || "no zone"}</span>
          <span className="font-mono">#{event.id}</span>
        </div>
        {event.status && event.status !== "na" && (
          <p className={event.status === "stranger" ? "text-danger" : "text-success"}>{event.status}</p>
        )}
      </div>
    </article>
  );
}
