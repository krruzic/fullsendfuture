// Heavy-job queue shared by every agent on this machine (AGENTS.md "Working alongside other agents"): bakes, headless-
// browser captures and long sims take one of SLOTS slots (lock files in /tmp/opencode/locks, one per slot, holding the
// owner's pid / label / start time; a dead owner's lock is taken over), so six of them never run at once. Perf
// measurements ask for `exclusive`: they wait for every slot and hold them all, so the numbers aren't noise.
//   import { heavy } from "./lib/queue.ts";  await heavy("bake melee");          // released when the process exits
//   node tools/lib/queue.ts [--exclusive] <label> -- <command ...>               // for shell / python tools
//   node tools/lib/queue.ts status
// A job started by a slot holder (a tool that runs another tool) does not queue again. RB_HEAVY=0 skips the queue,
// RB_HEAVY_SLOTS=n changes the slot count (default 2).
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { basename } from "node:path";

const DIR = process.env.RB_HEAVY_DIR ?? "/tmp/opencode/locks";
// Three lanes (2026-12-27, after an audit found agents spending most of their time queued):
//   gpu      headless-browser captures: heavy-0..3, four at once (RB_HEAVY_SLOTS); they wait while a bake runs
//   cpu      sim tools and anything else that never touches the graphics card: cpu-0..5, six at once
//            (RB_CPU_SLOTS); a bake does not hold them up
//   machine  GPU bakes only: the `exclusive` lock plus every gpu slot (two bakes at once reset the card)
// Frame-rate tools no longer take the machine: `exclusive` from anything but a bake is an ordinary slot.
const SLOTS = Math.max(1, Number(process.env.RB_HEAVY_SLOTS ?? 4));
const CPU_SLOTS = Math.max(1, Number(process.env.RB_CPU_SLOTS ?? 6));
type Lock = { pid: number; label: string; since: number; cwd: string };

const file = (name: string) => `${DIR}/${name}.lock`;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "EPERM";
  }
};

function read(name: string): Lock | null {
  try {
    return JSON.parse(readFileSync(file(name), "utf8")) as Lock;
  } catch {
    return null;
  }
}

/** The live holder of a lock; a dead holder's lock is removed (renamed away first, so only one waiter clears it). */
function holder(name: string): Lock | null {
  const l = read(name);
  if (!l) return null;
  if (alive(l.pid)) return l;
  const gone = `${file(name)}.${process.pid}.stale`;
  try {
    renameSync(file(name), gone);
    rmSync(gone, { force: true });
  } catch {
    // another waiter cleared it
  }
  return null;
}

function take(name: string, label: string): boolean {
  holder(name);
  try {
    const l: Lock = { pid: process.pid, label, since: Date.now(), cwd: process.cwd() };
    writeFileSync(file(name), JSON.stringify(l), { flag: "wx" });
    return true;
  } catch {
    return false;
  }
}

const mine = new Set<string>();
function release(): void {
  for (const n of mine) if (read(n)?.pid === process.pid) rmSync(file(n), { force: true });
  mine.clear();
}

const who = (l: Lock) =>
  `${l.label} (pid ${l.pid}, ${basename(l.cwd)}, ${Math.round((Date.now() - l.since) / 1000)} s)`;

export function status(): { slot: string; lock: Lock }[] {
  mkdirSync(DIR, { recursive: true });
  const names = [
    ...Array.from({ length: SLOTS }, (_, i) => `heavy-${i}`),
    ...Array.from({ length: CPU_SLOTS }, (_, i) => `cpu-${i}`),
    "exclusive",
  ];
  return names.flatMap((n) => {
    const l = holder(n);
    return l ? [{ slot: n, lock: l }] : [];
  });
}

/**
 * Wait for a slot in this job's lane and hold it until the process exits: `gpu` for browser captures, `machine` for
 * a GPU bake (every gpu slot), the cpu lane otherwise. Prints who holds the slots while waiting and how long the wait
 * was. `exclusive` is the old name: it no longer takes the machine.
 */
export async function heavy(
  label: string,
  opts: { exclusive?: boolean; gpu?: boolean; machine?: boolean } = {},
): Promise<void> {
  if (process.env.RB_HEAVY === "0" || mine.size) return;
  // a tool run by a slot holder rides on its slot
  const parent = Number(process.env.RB_HEAVY_HELD ?? 0);
  if (parent && alive(parent) && status().some((s) => s.lock.pid === parent)) return;
  mkdirSync(DIR, { recursive: true });
  const t0 = Date.now();
  let said = 0;
  const waitMsg = () => {
    if (Date.now() - said < 30000) return;
    said = Date.now();
    const held = status()
      .filter((s) => s.lock.pid !== process.pid)
      .map((s) => who(s.lock));
    console.error(`[queue] ${label}: waiting for a slot (held by ${held.join("; ") || "?"})`);
  };
  process.once("exit", release);
  for (const sig of ["SIGINT", "SIGTERM", "SIGHUP"] as const)
    process.once(sig, () => {
      release();
      process.exit(130);
    });
  if (opts.machine) {
    // announce first (new jobs then stay out), then collect every slot as it frees up
    while (!take("exclusive", label)) (waitMsg(), await sleep(500));
    mine.add("exclusive");
    for (let i = 0; i < SLOTS; i++) {
      while (!take(`heavy-${i}`, label)) (waitMsg(), await sleep(500));
      mine.add(`heavy-${i}`);
    }
  } else if (!opts.gpu) {
    for (;;) {
      let got = "";
      for (let i = 0; i < CPU_SLOTS && !got; i++) if (take(`cpu-${i}`, label)) got = `cpu-${i}`;
      if (got) {
        mine.add(got);
        break;
      }
      waitMsg();
      await sleep(500);
    }
  } else {
    for (;;) {
      if (!holder("exclusive")) {
        let got = "";
        for (let i = 0; i < SLOTS && !got; i++) if (take(`heavy-${i}`, label)) got = `heavy-${i}`;
        if (got) {
          // an exclusive job announced itself while we were taking the slot: give way
          if (holder("exclusive")) rmSync(file(got), { force: true });
          else {
            mine.add(got);
            break;
          }
        }
      }
      waitMsg();
      await sleep(500);
    }
  }
  process.env.RB_HEAVY_HELD = String(process.pid);
  const waited = (Date.now() - t0) / 1000;
  if (waited > 1)
    console.error(`[queue] ${label}: got ${opts.machine ? "every slot" : "a slot"} after ${waited.toFixed(0)} s`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const a = process.argv.slice(2);
  if (a[0] === "status" || !a.length) {
    const s = status();
    console.log(
      s.length
        ? s.map((x) => `${x.slot}: ${who(x.lock)}`).join("\n")
        : `idle (${SLOTS} capture slots, ${CPU_SLOTS} sim slots)`,
    );
  } else {
    const exclusive = a[0] === "--exclusive";
    const rest = exclusive ? a.slice(1) : a;
    const dd = rest.indexOf("--");
    if (dd < 1 || dd === rest.length - 1) {
      console.error("usage: node tools/lib/queue.ts [--exclusive] <label> -- <command ...> | status");
      process.exit(2);
    }
    await heavy(rest.slice(0, dd).join(" "), { machine: exclusive });
    const r = spawnSync(rest[dd + 1], rest.slice(dd + 2), { stdio: "inherit" });
    process.exit(r.status ?? 1);
  }
}
