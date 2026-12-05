import { readdir, readFile } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import { cookies } from "next/headers";
import { NextResponse, type NextRequest } from "next/server";
import { nodeById } from "@/lib/nodes";
import { hasAnySession } from "@/lib/session";
import type { HistoryEvent } from "@/lib/history";

// Clips a node no longer holds, served from the PC (Gio, 2026-12-04: History
// must show footage back to 2026-11-29). Source: the cloud event store the
// nodes uploaded to (central_server/events_server.py), one folder per node and
// day: <root>/<Node X>/<YYYY-MM-DD>/<id>.mp4|.jpg|.json. Read-only.
//   GET ?node=<id>                 -> HistoryEvent[] (archived clips)
//   GET ?node=<id>&file=<day>/<f>  -> the .mp4 or .jpg

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const ROOT = process.env.ARGUS_EVENTS_DIR
  ?? path.join(homedir(), "Dropbox", "gio", "Athena Files", "03 ARGUS", "events");
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const FILE = /^[\w.-]+\.(mp4|jpg)$/;
const CLASS_OF: Record<string, string> = {
  human: "person", person: "person", vehicle: "vehicle", car: "vehicle",
  animal: "animal", pet: "animal", package: "package",
};

interface ArchiveMeta { event_id: string; started_at: string; event_type?: string; trigger?: string; confidence?: number }

function nodeDir(nodeId: string): string {
  return path.join(ROOT, nodeById(nodeId).name);
}

async function listArchive(nodeId: string): Promise<HistoryEvent[]> {
  const dir = nodeDir(nodeId);
  const days = (await readdir(dir).catch(() => [] as string[])).filter((d) => DAY.test(d));
  const out: HistoryEvent[] = [];
  let n = 0;
  for (const day of days.sort()) {
    const names = await readdir(path.join(dir, day)).catch(() => [] as string[]);
    for (const name of names.filter((f) => f.endsWith(".json")).sort()) {
      const stem = name.slice(0, -5);
      if (!names.includes(`${stem}.mp4`)) continue;
      let meta: ArchiveMeta;
      try {
        meta = JSON.parse(await readFile(path.join(dir, day, name), "utf-8")) as ArchiveMeta;
      } catch {
        continue;
      }
      const at = new Date(meta.started_at).getTime(); // naive local time, as the node wrote it
      if (Number.isNaN(at)) continue;
      const q = (f: string) => `/api/history/archive?node=${encodeURIComponent(nodeId)}&file=${encodeURIComponent(`${day}/${f}`)}`;
      n += 1;
      out.push({
        id: -n, // negative: never collides with a node event number
        ts: new Date(at).toISOString(),
        cls: CLASS_OF[(meta.event_type ?? meta.trigger ?? "").toLowerCase()] ?? (meta.event_type ?? "unknown"),
        zone: "",
        status: "archived (PC)",
        label: meta.event_id,
        confidence: Number(meta.confidence ?? 0),
        confirmed: 0,
        clip: null,
        archiveClip: q(`${stem}.mp4`),
        archiveSnapshot: names.includes(`${stem}.jpg`) ? q(`${stem}.jpg`) : null,
      });
    }
  }
  return out;
}

export async function GET(request: NextRequest) {
  if (!hasAnySession(await cookies())) {
    return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  }
  const nodeId = request.nextUrl.searchParams.get("node") ?? "";
  const file = request.nextUrl.searchParams.get("file");
  if (!nodeId || nodeById(nodeId).id !== nodeId) {
    return NextResponse.json({ error: "unknown node" }, { status: 400 });
  }
  if (file === null) {
    return NextResponse.json(await listArchive(nodeId));
  }
  const [day, name, ...rest] = file.split("/");
  if (rest.length || !day || !name || !DAY.test(day) || !FILE.test(name)) {
    return NextResponse.json({ error: "bad file" }, { status: 400 });
  }
  try {
    const body = await readFile(path.join(nodeDir(nodeId), day, name));
    return new NextResponse(new Uint8Array(body), {
      headers: {
        "Content-Type": name.endsWith(".mp4") ? "video/mp4" : "image/jpeg",
        "Content-Length": String(body.length),
        "Cache-Control": "private, max-age=86400",
      },
    });
  } catch {
    return NextResponse.json({ error: "not found" }, { status: 404 });
  }
}
