// Run: node --experimental-strip-types --test tests/history.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  applyFilter, countByClass, defaultRange, hasClip, mergeArchive, fromLocalInput, pageOf, statusesOf, toLocalInput,
  type HistoryEvent,
} from "../lib/history.ts";

const ev = (id: number, ts: string, cls: string, extra: Partial<HistoryEvent> = {}): HistoryEvent => ({
  id, ts, cls, zone: "driveway", status: "na", label: cls, confidence: 0.9, confirmed: 0,
  snapshot: null, clip: null, ...extra,
});

const EVENTS = [
  ev(1, "2026-12-01T05:00:00Z", "person", { clip: "clips/1.mp4" }),
  ev(2, "2026-12-01T06:00:00Z", "vehicle", { status: "stranger" }),
  ev(3, "2026-12-02T10:00:00Z", "animal", { clip: "clips/3.mp4", status: "stranger" }),
  ev(4, "2026-12-03T10:00:00Z", "person"),
  ev(5, "not a date", "person"),
];
const ALL = { from: Date.parse("2026-12-01T00:00:00Z"), to: Date.parse("2026-12-02T23:59:59Z"), clipsOnly: false, classes: [], statuses: [] };

test("keeps only events inside the range, newest first, and drops bad timestamps", () => {
  assert.deepEqual(applyFilter(EVENTS, ALL).map((e) => e.id), [3, 2, 1]);
});

test("range bounds are inclusive", () => {
  const at = Date.parse("2026-12-01T06:00:00Z");
  assert.deepEqual(applyFilter(EVENTS, { ...ALL, from: at, to: at }).map((e) => e.id), [2]);
});

test("clips only drops events without a clip", () => {
  assert.deepEqual(applyFilter(EVENTS, { ...ALL, clipsOnly: true }).map((e) => e.id), [3, 1]);
});

test("class and status filters combine", () => {
  assert.deepEqual(applyFilter(EVENTS, { ...ALL, classes: ["vehicle", "animal"] }).map((e) => e.id), [3, 2]);
  assert.deepEqual(applyFilter(EVENTS, { ...ALL, classes: ["animal"], statuses: ["na"] }).map((e) => e.id), []);
});

test("counts list the four classes even at zero, plus unknown ones", () => {
  const counts = countByClass([...EVENTS.slice(0, 3), ev(9, "2026-12-01T00:00:00Z", "bicycle")]);
  assert.deepEqual(counts, [
    { cls: "person", total: 1, clips: 1 },
    { cls: "vehicle", total: 1, clips: 0 },
    { cls: "animal", total: 1, clips: 1 },
    { cls: "package", total: 0, clips: 0 },
    { cls: "bicycle", total: 1, clips: 0 },
  ]);
});

test("local input round-trips and rejects junk", () => {
  const ms = new Date(2026, 11, 1, 0, 0).getTime();
  assert.equal(toLocalInput(ms), "2026-12-01T00:00");
  assert.equal(fromLocalInput("2026-12-02T12:50"), new Date(2026, 11, 2, 12, 50).getTime());
  assert.equal(fromLocalInput(""), null);
  assert.equal(fromLocalInput("12/02/2026"), null);
});

test("default range starts at 2026-11-29 00:00 and ends at the current minute", () => {
  const now = new Date(2026, 11, 3, 13, 20, 15).getTime();
  const { from, to } = defaultRange(now);
  assert.equal(toLocalInput(from), "2026-11-29T00:00");
  assert.equal(toLocalInput(to), "2026-12-03T13:20");
});

test("default range never starts later than 48 hours back", () => {
  const now = new Date(2027, 0, 10, 8, 0, 0).getTime();
  const { from } = defaultRange(now);
  assert.equal(toLocalInput(from), "2026-11-29T00:00");
});

test("an archived clip counts as a clip", () => {
  assert.equal(hasClip({ ...EVENTS[0], clip: null, archiveClip: "/api/history/archive?file=x.mp4" }), true);
  assert.equal(hasClip({ ...EVENTS[0], clip: null, archiveClip: null }), false);
});

test("statuses are distinct and sorted", () => {
  assert.deepEqual(statusesOf(EVENTS), ["na", "stranger"]);
});

test("pages clamp to the last page", () => {
  const items = Array.from({ length: 10 }, (_, i) => i);
  assert.deepEqual(pageOf(items, 5, 4), { items: [8, 9], page: 2, pages: 3 });
  assert.deepEqual(pageOf([], 0, 4), { items: [], page: 0, pages: 1 });
});

test("archived clips merge in, except near a node event that still has its clip", () => {
  const node = [{ ...EVENTS[0], id: 1, ts: "2026-11-30T06:12:20Z", clip: "a.mp4" }];
  const archive = [
    { ...EVENTS[0], id: -1, ts: "2026-11-30T06:12:18Z", clip: null, archiveClip: "/x1" },
    { ...EVENTS[0], id: -2, ts: "2026-11-29T10:00:00Z", clip: null, archiveClip: "/x2" },
  ];
  assert.deepEqual(mergeArchive(node, archive).map((e) => e.id), [1, -2]);
});
