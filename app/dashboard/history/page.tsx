"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/hooks/useAuth";
import { useNodes } from "@/hooks/useNodes";
import { useNodeHealth, type NodeState } from "@/hooks/useNodeHealth";
import { DashboardNav } from "@/components/DashboardNav";
import { NodeSignIn } from "@/components/NodeSignIn";
import { StatusDot } from "@/components/StatusDot";
import { HistoryCard, classColor } from "@/components/history/HistoryCard";
import { HistoryFilters, type FilterState } from "@/components/history/HistoryFilters";
import { ApiError, fetchEventHistory } from "@/lib/api";
import type { NodeOption } from "@/lib/nodes";
import {
  applyFilter, countByClass, defaultRange, fromLocalInput, hasClip, inRange, mergeArchive, pageOf, statusesOf,
  toLocalInput, type HistoryEvent,
} from "@/lib/history";

// Every event each node has recorded, one node per tab, filtered by a local
// time range, class, status and "clips only". The node returns its whole log
// in one answer; it is fetched once per node and filtered here, and the grid
// is paged so thousands of events stay quick. Clips load only on play.

const PAGE_SIZE = 24;
const MINUTE_END_MS = 59_999;

function initialFilters(now: number): FilterState {
  const { from, to } = defaultRange(now);
  return { fromInput: toLocalInput(from), toInput: toLocalInput(to), clipsOnly: false, classes: [], statuses: [] };
}

export default function HistoryPage() {
  const { status } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (status === "unauthenticated") router.replace("/login");
  }, [status, router]);

  if (status !== "authenticated") {
    return (
      <div className="flex min-h-screen flex-1 items-center justify-center">
        <p className="text-xs text-muted first-letter:uppercase">
          {status === "loading" ? "Checking session…" : "Redirecting…"}
        </p>
      </div>
    );
  }
  return <HistoryContent />;
}

function HistoryContent() {
  const { nodes, selected } = useNodes();
  const [tab, setTab] = useState<string | null>(null);
  const [filters, setFilters] = useState<FilterState>(() => initialFilters(Date.now()));
  const [page, setPage] = useState(0);
  const active = nodes.find((node) => node.id === (tab ?? selected)) ?? nodes[0];

  const changeFilters = (next: FilterState) => {
    setFilters(next);
    setPage(0);
  };

  return (
    <div className="mx-auto flex min-h-screen w-full max-w-7xl flex-1 flex-col px-4 py-6 sm:px-8">
      <DashboardNav title="Event History" />

      <div role="tablist" aria-label="Node" className="mb-4 flex flex-wrap gap-2">
        {nodes.map((node) => (
          <NodeTab
            key={node.id}
            node={node}
            active={node.id === active?.id}
            onPick={() => {
              setTab(node.id);
              setPage(0);
            }}
          />
        ))}
      </div>

      {active ? (
        <NodeHistory
          key={active.id}
          node={active}
          filters={filters}
          onFilters={changeFilters}
          onReset={() => changeFilters({ ...filters, ...initialFilters(Date.now()), clipsOnly: filters.clipsOnly, classes: filters.classes, statuses: filters.statuses })}
          page={page}
          onPage={setPage}
        />
      ) : (
        <div className="skeleton h-64 w-full" />
      )}
    </div>
  );
}

const TONE: Record<NodeState, "live" | "idle" | "down"> = {
  online: "live",
  connecting: "idle",
  signin: "idle",
  offline: "down",
};

function NodeTab({ node, active, onPick }: { node: NodeOption; active: boolean; onPick: () => void }) {
  const { state } = useNodeHealth(node.id);
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      onClick={onPick}
      className={`flex min-h-11 items-center gap-2 rounded-full border px-5 text-sm transition-colors ${
        active ? "border-accent bg-surface-raised text-foreground" : "border-border text-muted hover:text-foreground"
      }`}
    >
      <StatusDot tone={TONE[state]} pulse={false} />
      {node.name}
      {state === "offline" && <span className="text-xs text-danger">offline</span>}
    </button>
  );
}

// Fetched logs survive tab switches, so going back to a node is instant.
// Refresh fetches again.
const historyCache = new Map<string, { events: HistoryEvent[]; at: number }>();

interface LoadResult {
  request: number;
  events: HistoryEvent[] | null;
  at: number;
  error: string | null;
}

function loadError(error: unknown): string {
  if (error instanceof ApiError && error.status === 401) return "Sign-in for this node expired. Sign in again on Controls.";
  if (error instanceof DOMException && error.name === "TimeoutError") return "The node took too long to send its events.";
  return error instanceof Error ? error.message : "Could not load events.";
}

function useHistory(nodeId: string, enabled: boolean) {
  const [request, setRequest] = useState(0);
  const [result, setResult] = useState<LoadResult | null>(() => {
    const cached = historyCache.get(nodeId);
    return cached ? { request: 0, events: cached.events, at: cached.at, error: null } : null;
  });
  const loadedFor = result?.request;

  useEffect(() => {
    if (!enabled || loadedFor === request) return;
    const controller = new AbortController();
    Promise.all([
      fetchEventHistory<HistoryEvent>(nodeId, controller.signal),
      // PC-archived clips are optional: a failure here never hides node events.
      fetch(`/api/history/archive?node=${encodeURIComponent(nodeId)}`, { signal: controller.signal })
        .then((r) => (r.ok ? (r.json() as Promise<HistoryEvent[]>) : []))
        .catch(() => [] as HistoryEvent[]),
    ])
      .then(([nodeEvents, archive]) => {
        const events = mergeArchive(nodeEvents, archive);
        const at = Date.now();
        historyCache.set(nodeId, { events, at });
        setResult({ request, events, at, error: null });
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        setResult((current) => ({
          request,
          events: current?.events ?? null,
          at: current?.at ?? 0,
          error: loadError(error),
        }));
      });
    return () => controller.abort();
  }, [nodeId, enabled, request, loadedFor]);

  return {
    events: result?.events ?? null,
    at: result?.at ?? 0,
    error: result?.error ?? null,
    loading: enabled && loadedFor !== request,
    reload: () => setRequest((n) => n + 1),
  };
}

function NodeHistory({
  node,
  filters,
  onFilters,
  onReset,
  page,
  onPage,
}: {
  node: NodeOption;
  filters: FilterState;
  onFilters: (next: FilterState) => void;
  onReset: () => void;
  page: number;
  onPage: (page: number) => void;
}) {
  const { state, recheck } = useNodeHealth(node.id);
  const { events, at, error, loading, reload } = useHistory(node.id, state === "online");

  const from = fromLocalInput(filters.fromInput);
  const toStart = fromLocalInput(filters.toInput);
  const to = toStart === null ? null : toStart + MINUTE_END_MS;
  const rangeError =
    from === null || to === null ? "Pick both a start and an end." : from > to ? "The start is after the end." : null;

  const all = useMemo(() => events ?? [], [events]);
  const statuses = useMemo(() => statusesOf(all), [all]);
  const ranged = useMemo(() => (from === null || to === null ? [] : inRange(all, from, to)), [all, from, to]);
  const counts = useMemo(() => countByClass(ranged), [ranged]);
  const shown = useMemo(
    () => (from === null || to === null ? [] : applyFilter(all, { ...filters, from, to })),
    [all, filters, from, to],
  );
  const view = pageOf(shown, page, PAGE_SIZE);

  if (!events) {
    if (state === "offline") return <OfflineNote name={node.name} />;
    if (state === "signin") {
      return (
        <section className="card rise mx-auto w-full max-w-md">
          <NodeSignIn nodeId={node.id} nodeName={node.name} onSignedIn={recheck} />
        </section>
      );
    }
    if (error) return <ErrorNote message={error} onRetry={reload} />;
    return (
      <>
        <p className="mb-3 text-xs text-muted">
          {state === "connecting" ? `Connecting to ${node.name}…` : `Loading every event from ${node.name}…`}
        </p>
        <div className="skeleton h-64 w-full" />
      </>
    );
  }

  const toggleClass = (cls: string) =>
    onFilters({
      ...filters,
      classes: filters.classes.includes(cls) ? filters.classes.filter((c) => c !== cls) : [...filters.classes, cls],
    });

  return (
    <>
      {state === "offline" && (
        <p className="mb-3 rounded-xl border border-danger/30 bg-danger/10 px-4 py-2 text-xs text-danger">
          {node.name} stopped answering. Showing the events loaded at {new Date(at).toLocaleTimeString()}.
        </p>
      )}
      {error && <ErrorNote message={error} onRetry={reload} />}

      <HistoryFilters value={filters} statuses={statuses} rangeError={rangeError} onChange={onFilters} onReset={onReset} />

      <section aria-label="Counts per class" className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        <div className="card px-4 py-3">
          <p className="text-xs text-muted">In range</p>
          <p className="mt-1 text-2xl font-medium tabular-nums">{ranged.length}</p>
          <p className="mt-1 text-xs text-muted">{ranged.filter(hasClip).length} with clips</p>
        </div>
        {counts.map(({ cls, total, clips }) => (
          <button
            key={cls}
            type="button"
            aria-pressed={filters.classes.includes(cls)}
            onClick={() => toggleClass(cls)}
            className={`card card-lift px-4 py-3 text-left ${filters.classes.includes(cls) ? "border-accent/60" : ""}`}
          >
            <p className="flex items-center gap-1.5 text-xs text-muted">
              <span className="inline-block h-2 w-2 rounded-full" style={{ background: classColor(cls) }} />
              {cls}
            </p>
            <p className="mt-1 text-2xl font-medium tabular-nums">{total}</p>
            <p className="mt-1 text-xs text-muted">{clips} clips</p>
          </button>
        ))}
      </section>

      <div className="mb-3 flex flex-wrap items-center justify-between gap-3 text-xs text-muted">
        <span>
          Showing {shown.length} of {all.length} events on {node.name}
          {at > 0 && ` · loaded ${new Date(at).toLocaleTimeString()}`}
        </span>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={reload}
            disabled={loading}
            className="rounded-lg border border-border px-3 py-1.5 text-muted hover:text-foreground disabled:opacity-50"
          >
            {loading ? "Refreshing…" : "Refresh"}
          </button>
          <Pager page={view.page} pages={view.pages} onPage={onPage} />
        </div>
      </div>

      {view.items.length === 0 ? (
        <div className="card flex h-40 items-center justify-center text-sm text-muted">No events match these filters.</div>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {view.items.map((event) => (
            <HistoryCard key={event.id} event={event} nodeId={node.id} />
          ))}
        </div>
      )}

      {view.pages > 1 && (
        <div className="mt-4 flex justify-end">
          <Pager page={view.page} pages={view.pages} onPage={onPage} />
        </div>
      )}
    </>
  );
}

function Pager({ page, pages, onPage }: { page: number; pages: number; onPage: (page: number) => void }) {
  const btn = "rounded-lg border border-border px-3 py-1.5 text-xs text-muted hover:text-foreground disabled:opacity-40";
  return (
    <nav aria-label="Pages" className="flex items-center gap-2">
      <button type="button" className={btn} disabled={page === 0} onClick={() => onPage(page - 1)}>
        Newer
      </button>
      <span className="text-xs tabular-nums text-muted">
        Page {page + 1} of {pages}
      </span>
      <button type="button" className={btn} disabled={page >= pages - 1} onClick={() => onPage(page + 1)}>
        Older
      </button>
    </nav>
  );
}

function OfflineNote({ name }: { name: string }) {
  return (
    <section className="card rise mx-auto w-full max-w-md border-danger/40 p-8 text-center">
      <p className="flex items-center justify-center gap-3 text-lg text-foreground">
        <StatusDot tone="down" pulse={false} />
        {name} is offline
      </p>
      <p className="mt-3 text-sm text-muted">
        Its history cannot be read until it is powered and on this network. This tab loads by itself when it answers.
      </p>
    </section>
  );
}

function ErrorNote({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-danger/30 bg-danger/10 px-4 py-3 font-mono text-xs text-danger">
      <span>{message}</span>
      <button type="button" onClick={onRetry} className="rounded-lg border border-danger/40 px-3 py-1 hover:bg-danger/10">
        Try again
      </button>
    </div>
  );
}
