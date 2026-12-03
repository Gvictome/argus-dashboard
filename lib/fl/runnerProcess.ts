import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

// Starts the federated round runner (fl_own/live_runner.py) with the dashboard,
// so nobody has to open a separate runner window. Only when ARGUS_RUNNER_CMD is
// set (the PC/laptop that hosts the console). Restarts it if it exits, stops it
// when the dashboard stops, and never runs two copies (a second runner would
// fight over the Flower port 8080).

const g = globalThis as unknown as { __argusRunner?: { child: ChildProcess | null; stopping: boolean } };

function pidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

export function startRunner(): void {
  const cmd = process.env.ARGUS_RUNNER_CMD?.trim();
  if (!cmd || g.__argusRunner) return;
  const cwd = process.env.ARGUS_RUNNER_CWD?.trim() || process.cwd();
  const dir = path.join(process.cwd(), "data", "runner");
  fs.mkdirSync(dir, { recursive: true });
  const pidFile = path.join(dir, "runner.pid");
  const state: { child: ChildProcess | null; stopping: boolean } = { child: null, stopping: false };
  g.__argusRunner = state;

  const launch = () => {
    if (state.stopping) return;
    try {
      const old = Number(fs.readFileSync(pidFile, "utf8"));
      if (old && pidAlive(old)) {
        console.log(`[runner] already running (pid ${old}); not starting another`);
        setTimeout(launch, 30_000);
        return;
      }
    } catch {
      /* no pid file */
    }
    const [exe, ...args] = cmd.match(/"[^"]+"|\S+/g)!.map((part) => part.replace(/^"|"$/g, ""));
    const log = fs.openSync(path.join(dir, "runner.log"), "a");
    const child = spawn(exe, args, { cwd, stdio: ["ignore", log, log], windowsHide: true, env: { ...process.env, PYTHONUNBUFFERED: "1" } });
    state.child = child;
    if (child.pid) fs.writeFileSync(pidFile, String(child.pid));
    console.log(`[runner] started pid ${child.pid}, log data/runner/runner.log`);
    child.on("exit", (code) => {
      fs.closeSync(log);
      state.child = null;
      try {
        fs.unlinkSync(pidFile);
      } catch {
        /* already gone */
      }
      if (!state.stopping) {
        console.log(`[runner] exited (${code}); restarting in 10 s`);
        setTimeout(launch, 10_000);
      }
    });
    child.on("error", (err) => console.log(`[runner] could not start: ${err.message}`));
  };

  const stop = () => {
    state.stopping = true;
    state.child?.kill();
  };
  process.once("exit", stop);
  process.once("SIGINT", () => { stop(); process.exit(0); });
  process.once("SIGTERM", () => { stop(); process.exit(0); });

  launch();
}
