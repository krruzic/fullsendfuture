// What the main thread does in a frame, counted in instructions (Linux `perf`, user mode), not in milliseconds: the same
// frames of the same battle, so a build's numbers repeat within 1% on a busy machine, where times swing by 40%
// (docs/handoff/perf3-D.md, perf4-cpu.md). A four-CPU battle through the front end (?watch), a step of 1/60 s a frame,
// the owner's settings, next to no pixels; the page is held, `perf` attached, the frames played, the page held again.
// Prints per build and arena, a frame: million instructions of the page's main thread, of its other threads and of the
// graphics process, cycles, branch and cache misses, GL calls, kB allocated.
//   node --experimental-transform-types tools/instr.ts [arena,...|all] [--url=<build>] [--vs=<build>] [--views=4]
//     [--warm=300] [--frames=600] [--runs=1] [--q=<more query>] [--quality=high] [--eval="js"] [--plain]
//   --calls: GL calls by name (a run of its own: counting them costs instructions)
//   --profile [--top=60]: where the instructions are: by file, by function, by the parts of Game.frame
//     [--callers=<function,...>]: and from where those are called
//   --angle=gles: ANGLE on another driver than Vulkan (?draw=joined needs one)
//   --plain: no replay recorder and no announcer (they run in every battle from the menus)
import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, readFileSync } from "node:fs";
import { captureUrl, launchBrowser } from "./lib/capture.ts";
import { BATTLE_ARENAS } from "../src/sim/arenas/battle.ts";

const argv = process.argv.slice(2);
const opt = (k: string, d: string) => argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const has = (k: string) => argv.includes(`--${k}`);
const which = argv.find((a) => !a.startsWith("--")) ?? "stadium,plaza,hirise";
const arenas = which === "all" ? Object.keys(BATTLE_ARENAS) : which.split(",");
const urls = [opt("url", "") || (await captureUrl()), opt("vs", "")].filter(Boolean).map((u) => u.replace(/\/$/, ""));
const warm = Number(opt("warm", "300")),
  frames = Number(opt("frames", "600")),
  views = Number(opt("views", "4"));

const INIT = (settings: object) => `(() => {
  localStorage.setItem("rushbattle.save.v1", ${JSON.stringify(JSON.stringify({ v: 2, settings }))});
  const raf = window.requestAnimationFrame.bind(window);
  let kept = [], left = Infinity;
  window.requestAnimationFrame = (f) => (left > 0 ? raf(f) : (kept.push(f), 0));
  // (counts drawn frames, before anything else in them)
  const count = () => { left--; if (left > 0) raf(count); };
  window.__play = (n) => { left = n + 1; const k = kept; kept = []; raf(count); for (const f of k) raf(f); };
  window.__held = () => left <= 0 && kept.length > 0;
  window.__stop = () => { left = 0; };
  const wait = () => { const rb = window.rb; if (rb) rb.every = 1 / 60; if (!rb || rb.mode !== "match") setTimeout(wait, 1); };
  wait();
})()`;

type Count = Record<string, number>;
const M = 1e6;

/** `perf stat` on a thread or a process while `play` runs. */
async function stat(targets: [string, string[]][], play: () => Promise<void>): Promise<Record<string, Count>> {
  const events = "instructions:u,cycles:u,branch-misses:u,cache-misses:u";
  const jobs = targets.map(([name, to]) => {
    const p = spawn("perf", ["stat", "-x", ";", "-e", events, ...to], { stdio: ["ignore", "ignore", "pipe"] });
    let text = "";
    p.stderr.on("data", (d) => (text += String(d)));
    return { name, p, done: new Promise<string>((ok) => p.on("close", () => ok(text))) };
  });
  await new Promise((r) => setTimeout(r, 500));
  await play();
  const out: Record<string, Count> = {};
  for (const j of jobs) {
    j.p.kill("SIGINT");
    const c: Count = (out[j.name] = {});
    for (const l of (await j.done).split("\n")) {
      const [v, , e] = l.split(";");
      if (e) c[e.replace(":u", "")] = Number(v);
    }
  }
  return out;
}

interface Row extends Count {
  main: number;
}

async function measure(url: string, arena: string): Promise<Row> {
  const profile = has("profile");
  const args = ["--disable-gpu-vsync", "--disable-frame-rate-limit", "--enable-precise-memory-info"];
  if (opt("angle", "")) args.push(`--use-angle=${opt("angle", "")}`);
  if (profile) args.push("--no-sandbox", "--js-flags=--perf-basic-prof");
  const browser = await launchBrowser({ args });
  try {
    const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
    page.on("pageerror", (e) => console.error("page:", e.message));
    await page.addInitScript(INIT({ quality: opt("quality", "high"), shadows: 1, ao: 2, refl: 0, fps: 1 }));
    if (has("calls"))
      await page.addInitScript(() => {
        const n: Record<string, number> = ((window as unknown as { __n: object }).__n = {});
        const P = WebGL2RenderingContext.prototype as unknown as Record<string, unknown>;
        for (const k of Object.getOwnPropertyNames(P)) {
          const f = Object.getOwnPropertyDescriptor(P, k)!.value as unknown;
          if (typeof f !== "function") continue;
          P[k] = function (this: unknown, ...a: unknown[]) {
            n[k] = (n[k] ?? 0) + 1;
            return (f as (...a: unknown[]) => unknown).apply(this, a);
          };
        }
      });
    const more = has("plain") ? "" : "&scenes&announcer=full";
    await page.goto(
      `${url}/?watch&arena=${arena}&seed=7&kills=99&over=${opt("over", "0.15")}${more}${opt("q", "") && `&${opt("q", "")}`}`,
    );
    type Rb = { world: { tick: number }; mode: string; arenaLoaded: Promise<void>; scene: unknown; local: number[] };
    type W = { rb: Rb; __play(n: number): void; __held(): boolean; __stop(): void; __n: Count };
    await page.waitForFunction(() => (window as unknown as W).rb?.mode === "match", null, { timeout: 120000 });
    await page.evaluate(
      ([v, js]) => {
        const rb = (window as unknown as W).rb;
        if (Number(v) < 4) rb.local = Array.from({ length: Number(v) }, (_, i) => i);
        if (js) (0, eval)(String(js));
      },
      [views, opt("eval", "")],
    );
    // (held on the first frame past the warm-up; the opening is not the battle)
    await page.waitForFunction(
      (w) => {
        const W = window as unknown as W;
        if (W.rb.scene || W.rb.world.tick < w) return false;
        W.__stop();
        return true;
      },
      warm,
      { timeout: 180000, polling: 1 },
    );
    const held = () =>
      page.waitForFunction(() => (window as unknown as W).__held(), null, { timeout: 60000, polling: 100 });
    const play = async (n: number) => {
      await page.evaluate((k) => (window as unknown as W).__play(k), n);
      await held();
    };
    await held();
    // (to the same tick in every run)
    const at = await page.evaluate(() => (window as unknown as W).rb.world.tick);
    if (warm + 60 > at) await play(warm + 60 - at);
    const cdp = await browser.newBrowserCDPSession();
    const { processInfo } = (await cdp.send("SystemInfo.getProcessInfo")) as unknown as {
      processInfo: { type: string; id: number; cpuTime: number }[];
    };
    const of = (t: string) => processInfo.filter((p) => p.type === t).sort((a, b) => b.cpuTime - a.cpuTime)[0].id;
    const pid = String(of("renderer")),
      gpu = String(of("GPU"));
    if (profile) {
      await record(pid, () => play(frames));
      return { main: 0 };
    }
    const heap = () =>
      page.evaluate(() => {
        const n = { ...(window as unknown as W).__n };
        return { n, tick: (window as unknown as W).rb.world.tick };
      });
    const before = await heap();
    const s = await stat(
      [
        ["main", ["-t", pid]],
        ["all", ["-p", pid]],
        ["gpu", ["-p", gpu]],
      ],
      () => play(frames),
    );
    const after = await heap();
    const row: Row = {
      main: s.main.instructions / frames / M,
      others: (s.all.instructions - s.main.instructions) / frames / M,
      gpu: s.gpu.instructions / frames / M,
      cycles: s.main.cycles / frames / M,
      "branch k": s.main["branch-misses"] / frames / 1e3,
      "cache k": s.main["cache-misses"] / frames / 1e3,
      ticks: (after.tick - before.tick) / frames,
    };
    if (has("calls")) {
      const calls = Object.entries(after.n)
        .map(([k, v]) => [k, (v - (before.n[k] ?? 0)) / frames] as const)
        .filter(([, v]) => v > 0.01)
        .sort((a, b) => b[1] - a[1]);
      row.calls = calls.reduce((a, b) => a + b[1], 0);
      console.log(`${arena} ${url}: ${row.calls.toFixed(0)} GL calls a frame`);
      console.log("  " + calls.map(([k, v]) => `${k} ${v.toFixed(1)}`).join(", "));
    }
    return row;
  } finally {
    await browser.close();
  }
}

/** Samples of the main thread every so many instructions, with their stacks; the tables from them. */
async function record(pid: string, play: () => Promise<void>): Promise<void> {
  const EVERY = 250007;
  mkdirSync("runs/instr", { recursive: true });
  const file = "runs/instr/perf.data";
  const p = spawn(
    "perf",
    ["record", "-q", "-e", "instructions:u", "-c", String(EVERY), "-g", "--user-callchains", "-t", pid, "-o", file],
    { stdio: "ignore" },
  );
  const closed = new Promise((r) => p.on("close", r));
  await new Promise((r) => setTimeout(r, 800));
  await play();
  p.kill("SIGINT");
  await closed;
  const map = readFileSync(`/tmp/perf-${pid}.map`, "utf8");
  // (code moves and is thrown away: the last at an address wins, which is right for what is hot by now)
  const syms: { at: number; end: number; name: string }[] = [];
  for (const l of map.split("\n")) {
    const m = /^([0-9a-f]+) ([0-9a-f]+) (.*)$/.exec(l);
    if (m) syms.push({ at: parseInt(m[1], 16), end: parseInt(m[1], 16) + parseInt(m[2], 16), name: m[3] });
  }
  const order = syms.map((s, i) => ({ ...s, i })).sort((a, b) => a.at - b.at || a.i - b.i);
  const starts = order.map((s) => s.at);
  const find = (ip: number): string | null => {
    let lo = 0,
      hi = starts.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (starts[mid] <= ip) lo = mid + 1;
      else hi = mid;
    }
    let best: (typeof order)[number] | null = null;
    for (let k = lo - 1; k >= Math.max(0, lo - 40); k--)
      if (order[k].end > ip && (!best || order[k].i > best.i)) best = order[k];
    return best?.name ?? null;
  };
  const text = execFileSync("perf", ["script", "-i", file, "-F", "ip,sym,dso", "--no-inline"], {
    maxBuffer: 2 ** 31 - 1,
    stdio: ["ignore", "pipe", "ignore"],
  }).toString();
  const self = new Map<string, number>(),
    byFile = new Map<string, number>(),
    incl = new Map<string, number>(),
    parts = new Map<string, number>(),
    called = new Map<string, number>();
  const callers = opt("callers", "").split(",").filter(Boolean);
  const add = (m: Map<string, number>, k: string) => m.set(k, (m.get(k) ?? 0) + 1);
  let n = 0;
  const js = (name: string) => {
    const m = /^JS:[*~^+']*(\S*) (\S+?)(?::(\d+):\d+)?$/.exec(name);
    if (!m) return null;
    const f = m[2].replace(/\?.*$/, "").replace(/^https?:\/\/[^/]+\//, "");
    return {
      fn: m[1] || "(anon)",
      file: f.replace(/^.*\/node_modules\//, "").replace(/^node_modules\//, ""),
      line: m[3] ?? "",
    };
  };
  for (const block of text.split("\n\n")) {
    const lines = block.trim().split("\n").filter(Boolean);
    if (!lines.length) continue;
    n++;
    const stack = lines.map((l) => {
      const m = /^\s*([0-9a-f]+) (.*?) \(([^)]*)\)$/.exec(l) ?? /^\s*([0-9a-f]+)\s*(.*)$/.exec(l)!;
      const jit = find(parseInt(m[1], 16));
      return { name: jit ?? m[2] ?? "?", dso: m[3] ?? "", js: jit ? js(jit) : null };
    });
    const top = stack[0],
      near = stack.find((s) => s.js)?.js;
    const label = near ? `${near.fn} ${near.file}:${near.line}` : "(no script on the stack)";
    add(
      self,
      top.js
        ? label
        : `${label}  <- ${/^(Builtin|Bytecode|Load|Store|Keyed|Compare|Call)/.test(top.name) ? top.name.slice(0, 40) : /libGLES|libGL/.test(top.dso) ? "GL" : "browser"}`,
    );
    add(byFile, near?.file ?? "(no script)");
    const seen = new Set<string>();
    for (const s of stack) {
      if (!s.js) continue;
      const k = `${s.js.fn} ${s.js.file}:${s.js.line}`;
      if (!seen.has(k)) (seen.add(k), add(incl, k));
    }
    // (what Game.frame, picture or render called)
    for (const name of callers) {
      const at = stack.findIndex((s) => s.js?.fn === name);
      if (at < 0) continue;
      const above = stack
        .slice(at + 1)
        .flatMap((s) => (s.js && s.js.fn !== name ? [`${s.js.fn} ${s.js.file.split("/").pop()}`] : []));
      add(called, `${name} < ${above.slice(0, 5).join(" < ")}`);
    }
    const path = stack.filter((s) => s.js).map((s) => s.js!);
    const g = path.findIndex(
      (s) => /^(frame|picture|render|tick|step)$/.test(s.fn) && /game\.ts|renderer\.ts/.test(s.file),
    );
    add(
      parts,
      g < 0 ? "(outside the frame)" : `${path[g].fn} > ${g ? `${path[g - 1].fn} ${path[g - 1].file}` : "itself"}`,
    );
  }
  const per = (c: number) => (c * EVERY) / frames / M;
  const table = (title: string, m: Map<string, number>, top: number) => {
    console.log(`\n${title} (million instructions a frame, %)`);
    for (const [k, c] of [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, top))
      console.log(`  ${per(c).toFixed(3).padStart(7)} ${((100 * c) / n).toFixed(1).padStart(5)}  ${k}`);
  };
  const top = Number(opt("top", "60"));
  console.log(`main thread: ${per(n).toFixed(2)} million instructions a frame, ${n} samples`);
  if (callers.length) table("who calls them", called, 60);
  table("called from the frame", parts, 45);
  table("by file, natives with their caller", byFile, 45);
  table("self", self, top);
  table("with what it calls", incl, top);
}

const med = (a: number[]) => a.sort((x, y) => x - y)[Math.floor(a.length / 2)];
const lines: string[] = [];
const all: Row[][] = urls.map(() => []);
for (const arena of arenas) {
  const got: Row[][] = urls.map(() => []);
  for (let r = 0; r < Number(opt("runs", "1")); r++)
    for (let u = 0; u < urls.length; u++) got[u].push(await measure(urls[u], arena));
  if (has("profile")) continue;
  got.forEach((rows, u) => {
    const m = Object.fromEntries(Object.keys(rows[0]).map((k) => [k, med(rows.map((r) => r[k]))])) as Row;
    all[u].push(m);
    const l =
      `${arena.padEnd(9)} ${u ? "vs  " : "this"} ` +
      Object.entries(m)
        .map(([k, v]) => `${k} ${v.toFixed(k === "calls" ? 0 : 2)}`)
        .join("  ");
    lines.push(l);
    console.log(l);
  });
}
if (urls.length > 1 && !has("profile")) {
  const sum = (u: number, k: string) => all[u].reduce((s, r) => s + r[k], 0);
  for (const k of ["main", "others", "gpu", "cycles"])
    console.log(`all: ${k} ${((sum(0, k) / sum(1, k) - 1) * 100).toFixed(1)}%`);
}
