// Where the main thread's time goes: a Chrome CPU profile (CDP Profiler, 100 us sampling) of a 4-player split-screen
// match of CPU drivers (?watch) at 1920x1080 with vsync off, on this tree's capture server (unminified modules, so
// self time is attributed by source file) or a served build (--url). Prints self time by part (sim, bots / nav, HUD,
// sound, the views, three.js, GC, idle, ...) as ms per frame and %, the top functions, and the frame p50 / p90 / max.
// The .cpuprofile is saved in runs/cpuprof/ (open it in Chrome DevTools > Performance).
// Also timers round the frame's parts (sim step per tick, bots, HUD, sound, input, render): ms per frame and per call;
// --timers prints only those (no profiler running: the numbers to quote).
// Usage: node --experimental-transform-types tools/cpuprof.ts [arena|all] [--secs=8] [--throttle=1] [--top=25]
//   [--players=4] [--url=...] [--q=<extra query>] [--vsync]
// --hud [--at=8]: the HUD alone on one fixed frame (a new match stepped --at seconds in clip mode, so two trees draw
// the same thing): ms per Hud.draw over 7 x 400 draws (the fastest set) and its canvas calls per draw by method.
// --bounds: no profile; instead the frame rate with one part of the frame switched off at a time (interleaved 1.5 s
// windows, several rounds, medians): the most a perfect optimisation of that part could give.
import { mkdirSync, writeFileSync } from "node:fs";
import { captureUrl, launchBrowser } from "./lib/capture.ts";
import { BATTLE_ARENAS as ARENAS } from "../src/sim/arenas/battle.ts";

const argv = process.argv.slice(2);
const opt = (k: string, d: string) => argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const which = argv.find((a) => !a.startsWith("--")) ?? "stadium";
const arenas = which === "all" ? Object.keys(ARENAS) : [which];
const secs = Number(opt("secs", "8"));
const throttle = Number(opt("throttle", "1"));
const url = opt("url", "") || `${await captureUrl()}/`;
const args = ["--use-angle=vulkan", "--enable-features=Vulkan", "--ignore-gpu-blocklist"];
if (!argv.includes("--vsync")) args.push("--disable-gpu-vsync", "--disable-frame-rate-limit");

interface Node {
  id: number;
  callFrame: { functionName: string; url: string; lineNumber: number };
  children?: number[];
}
interface Profile {
  nodes: Node[];
  samples: number[];
  timeDeltas: number[];
}

/** The part of the game a script belongs to. */
function partOf(n: Node): string {
  const f = n.callFrame.functionName,
    u = n.callFrame.url;
  if (f === "(garbage collector)") return "GC";
  if (f === "(idle)") return "idle";
  if (f === "(program)") return "program (browser / GL)";
  if (!u) return "native / other";
  const m = /\/src\/(sim|view|app|ui)\/([^?]+)/.exec(u);
  if (m) {
    if (m[1] === "sim") return /bot|nav/.test(m[2]) ? "sim: bots / nav" : "sim: step";
    if (m[1] === "app")
      return /hud/i.test(m[2])
        ? "app: HUD"
        : /sound/.test(m[2])
          ? "app: sound"
          : /net/.test(m[2])
            ? "app: net"
            : "app: loop / input";
    return `${m[1]}: ${m[2].replace(/\.ts$/, "")}`;
  }
  if (/kindling.*audio/.test(u)) return "kindling audio";
  if (/kindling/.test(u)) return "kindling other";
  if (/three/.test(u)) return "three.js";
  return "other js";
}

/** In the page: the HUD's draw of one fixed frame, timed in a loop, and its canvas calls. */
async function hudLoop(at: number): Promise<{ ms: number[]; total: number; calls: string }> {
  type Fn = (...a: unknown[]) => unknown;
  const rb = (window as unknown as { rb: Record<string, unknown> & { hud: Record<string, Fn> } }).rb;
  rb.clip = true;
  (rb.newMatch as Fn)();
  await rb.arenaLoaded;
  (rb.advance as Fn)(at);
  let args: unknown[] = [];
  const d = rb.hud.draw.bind(rb.hud);
  rb.hud.draw = (...a: unknown[]) => ((args = a), d(...a));
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  rb.hud.draw = d;
  rb.paused = true;
  const draw = () => d(args[0], args[1], 0, args[3]);
  const ms: number[] = [];
  for (let rep = 0; rep < 7; rep++) {
    const t0 = performance.now();
    for (let i = 0; i < 400; i++) draw();
    ms.push((performance.now() - t0) / 400);
    await new Promise((r) => setTimeout(r, 30));
  }
  const g = (rb.hud as unknown as { g: Record<string, Fn> }).g;
  const proto = CanvasRenderingContext2D.prototype as unknown as Record<string, Fn>;
  const counts: Record<string, number> = {};
  // (the WebGL HUD makes no canvas calls: &hud2d for the 2D one's)
  for (const k of (g as unknown) instanceof CanvasRenderingContext2D ? Object.getOwnPropertyNames(proto) : []) {
    if (typeof Object.getOwnPropertyDescriptor(proto, k)!.value !== "function") continue;
    const f = proto[k];
    g[k] = function (this: unknown, ...a: unknown[]) {
      counts[k] = (counts[k] ?? 0) + 1;
      return f.apply(this, a);
    };
  }
  draw();
  const rows = Object.entries(counts).sort((a, b) => b[1] - a[1]);
  return { ms, total: rows.reduce((a, b) => a + b[1], 0), calls: rows.map(([k, v]) => `${k} ${v}`).join(", ") };
}

/** In the page: frame time with parts of the frame switched off in turn. */
async function bounds(rounds: number): Promise<{ name: string; ms: number }[]> {
  type Fn = (...a: unknown[]) => unknown;
  type Obj = Record<string, Fn>;
  const rb = (window as unknown as { rb: Record<string, unknown> }).rb;
  const hud = rb.hud as Obj & { canvas: HTMLCanvasElement };
  const off = (o: Obj, k: string, ret?: unknown) => {
    const was = o[k];
    o[k] = () => ret;
    return () => void (o[k] = was);
  };
  const cases: { name: string; on: () => () => void }[] = [
    { name: "all on", on: () => () => {} },
    {
      name: "HUD (draw + its canvas)",
      on: () => {
        const u = off(hud, "draw");
        hud.canvas.style.display = "none";
        return () => (u(), (hud.canvas.style.display = ""));
      },
    },
    { name: "HUD draw only (stale)", on: () => off(hud, "draw") },
    {
      name: "sim + bots (frozen)",
      on: () => {
        const loop = rb.loop as { paused: boolean; advance: Fn };
        return off(loop as unknown as Obj, "advance");
      },
    },
    { name: "input poll", on: () => off(rb.controls as Obj, "poll") },
    { name: "sound update", on: () => off(rb.sound as Obj, "update") },
    { name: "perf overlay (stats)", on: () => off(rb.stats as Obj, "frame", null) },
    { name: "3D render", on: () => off(rb.renderer as Obj, "render") },
  ];
  const window_ = (ms: number) =>
    new Promise<number>((done) => {
      let n = 0;
      const t0 = performance.now();
      const f = (now: number) => {
        n++;
        if (now - t0 < ms) requestAnimationFrame(f);
        else done((now - t0) / n);
      };
      requestAnimationFrame(f);
    });
  // paired: every window with a part off sits between two windows with everything on (the machine drifts)
  const got = cases.map(() => [] as number[]);
  const base: number[] = [];
  let prev = await window_(1000);
  for (let r = 0; r < rounds; r++)
    for (let i = 1; i < cases.length; i++) {
      const undo = cases[i].on();
      await window_(150);
      const ms = await window_(1000);
      undo();
      await window_(150);
      const next = await window_(1000);
      got[i].push(ms / ((prev + next) / 2));
      base.push(next);
      prev = next;
    }
  const med = (a: number[]) => a.sort((x, y) => x - y)[Math.floor(a.length / 2)];
  const all = med(base);
  return cases.map((c, i) => ({ name: c.name, ms: i ? med(got[i]) * all : all }));
}

for (const arena of arenas) {
  const browser = await launchBrowser({ executablePath: "/usr/bin/chromium", headless: true, args, exclusive: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
    await page.goto(
      `${url}?players=${opt("players", "4")}&watch&perf&arena=${arena}${opt("q", "") ? `&${opt("q", "")}` : ""}`,
    );
    await page.waitForFunction(() => (window as unknown as { rb?: { world?: unknown } }).rb?.world, null, {
      timeout: 120000,
    });
    await page.evaluate(() => (window as unknown as { rb: { arenaLoaded: Promise<void> } }).rb.arenaLoaded);
    const cdp = await page.context().newCDPSession(page);
    if (throttle > 1) await cdp.send("Emulation.setCPUThrottlingRate", { rate: throttle });
    await page.waitForTimeout(3000);
    if (argv.includes("--hud")) {
      const r = await page.evaluate(hudLoop, Number(opt("at", "8")));
      console.log(
        `\n${arena}: Hud.draw ${Math.min(...r.ms).toFixed(4)} ms (sets: ${r.ms.map((x) => x.toFixed(3)).join(" ")}), ${r.total} canvas calls: ${r.calls}`,
      );
      continue;
    }
    if (argv.includes("--bounds")) {
      const rows = await page.evaluate(bounds, Number(opt("rounds", "4")));
      console.log(`\n${arena}: frame ms (median of windows) with a part switched off, cpu x${throttle}`);
      const base = rows.find((r) => r.name === "all on")!.ms;
      for (const r of rows)
        console.log(
          `  ${r.name.padEnd(26)} ${r.ms.toFixed(3)} ms  ${(1000 / r.ms).toFixed(0).padStart(5)} fps  ${r.name === "all on" ? "" : `${(((base - r.ms) / base) * 100).toFixed(1)}% of the frame`}`,
        );
      continue;
    }
    const noProfile = argv.includes("--timers") || argv.includes("--gc") || argv.includes("--alloc");
    // --alloc: V8's sampling heap profiler, garbage included: bytes allocated per frame by part and by function
    if (argv.includes("--alloc")) {
      await cdp.send("HeapProfiler.enable");
      await cdp.send("HeapProfiler.startSampling", {
        samplingInterval: 2048,
        includeObjectsCollectedByMajorGC: true,
        includeObjectsCollectedByMinorGC: true,
      });
    }
    // --gc: a trace instead of the profile; V8's collections on the main thread by kind (count, ms, longest)
    const traced: {
      name: string;
      ph: string;
      dur?: number;
      ts: number;
      args?: { usedHeapSizeBefore?: number; usedHeapSizeAfter?: number };
    }[] = [];
    if (argv.includes("--gc")) {
      cdp.on("Tracing.dataCollected", (e) => traced.push(...(e.value as unknown as typeof traced)));
      await cdp.send("Tracing.start", { traceConfig: { includedCategories: ["devtools.timeline", "v8"] } });
    }
    if (!noProfile) {
      await cdp.send("Profiler.enable");
      await cdp.send("Profiler.setSamplingInterval", { interval: 100 });
      await cdp.send("Profiler.start");
    }
    const fr = await page.evaluate(async (secs) => {
      // timers round the frame's parts (performance.now is coarse here: sums over thousands of calls)
      type Fn = (...a: unknown[]) => unknown;
      const rb = (window as unknown as { rb: Record<string, Record<string, Fn>> }).rb;
      const acc: Record<string, { ms: number; n: number; max: number }> = {};
      const wrap = (o: Record<string, Fn> | null | undefined, k: string, name: string) => {
        if (!o || typeof o[k] !== "function") return;
        const f = o[k].bind(o);
        const a = (acc[name] = { ms: 0, n: 0, max: 0 });
        o[k] = (...args: unknown[]) => {
          const t = performance.now();
          const r = f(...args);
          const d = performance.now() - t;
          a.ms += d;
          a.n++;
          if (d > a.max) a.max = d;
          return r;
        };
      };
      wrap(rb.world, "step", "sim step (per tick)");
      wrap(rb as unknown as Record<string, Fn>, "bots", "bots (per car per tick)");
      wrap(rb as unknown as Record<string, Fn>, "step", "tick: sim + events out");
      wrap(rb.loop, "advance", "ticks in the frame");
      wrap(rb.controls, "poll", "input poll");
      wrap(rb.hud, "draw", "HUD draw");
      wrap(rb.sound, "update", "sound update");
      wrap(rb.fx, "update", "fx update");
      wrap(rb as unknown as Record<string, Fn>, "views", "poses + cameras");
      wrap(rb.renderer, "render", "3D render");
      const times: number[] = [];
      let last = performance.now();
      const t0 = last;
      await new Promise<void>((done) => {
        const f = (now: number) => {
          times.push(now - last);
          last = now;
          if (now - t0 < secs * 1000) requestAnimationFrame(f);
          else done();
        };
        requestAnimationFrame(f);
      });
      times.sort((a, b) => a - b);
      const pct = (p: number) => times[Math.min(times.length - 1, Math.floor(times.length * p))];
      return { n: times.length, p50: pct(0.5), p90: pct(0.9), p99: pct(0.99), max: times[times.length - 1], acc };
    }, secs);
    console.log(
      `\n${arena}: ${fr.n} frames in ${secs} s (${(fr.n / secs).toFixed(1)} fps), frame p50 ${fr.p50.toFixed(2)} p90 ${fr.p90.toFixed(2)} p99 ${fr.p99.toFixed(2)} max ${fr.max.toFixed(1)} ms, cpu x${throttle}`,
    );
    console.log("  timers                        ms/frame   ms/call      max    calls");
    for (const [k, a] of Object.entries(fr.acc))
      console.log(
        `  ${k.padEnd(28)} ${(a.ms / fr.n).toFixed(3).padStart(8)} ${(a.ms / Math.max(1, a.n)).toFixed(3).padStart(9)} ${a.max.toFixed(1).padStart(8)} ${String(a.n).padStart(8)}`,
      );
    if (argv.includes("--gc")) {
      const done = new Promise((r) => cdp.once("Tracing.tracingComplete", r));
      await cdp.send("Tracing.end");
      await done;
      const kinds = new Map<string, { n: number; ms: number; max: number; freed: number }>();
      for (const e of traced) {
        if (e.ph !== "X" || !/^(MinorGC|MajorGC|V8\.GC_[A-Z_]+)$/.test(e.name)) continue;
        const k = kinds.get(e.name) ?? { n: 0, ms: 0, max: 0, freed: 0 };
        k.n++;
        k.ms += (e.dur ?? 0) / 1000;
        k.max = Math.max(k.max, (e.dur ?? 0) / 1000);
        k.freed += Math.max(0, (e.args?.usedHeapSizeBefore ?? 0) - (e.args?.usedHeapSizeAfter ?? 0));
        kinds.set(e.name, k);
      }
      console.log("  GC (trace)            count   total ms   longest ms   ms/s   MB freed/s");
      for (const [name, k] of [...kinds.entries()].sort((a, b) => b[1].ms - a[1].ms).slice(0, 8))
        console.log(
          `  ${name.padEnd(22)} ${String(k.n).padStart(4)} ${k.ms.toFixed(1).padStart(10)} ${k.max.toFixed(2).padStart(12)} ${(k.ms / secs).toFixed(2).padStart(6)} ${(k.freed / 1e6 / secs).toFixed(1).padStart(10)}`,
        );
    }
    if (argv.includes("--alloc")) {
      type HN = { callFrame: Node["callFrame"]; selfSize: number; children: HN[] };
      const { profile: hp } = (await cdp.send("HeapProfiler.stopSampling")) as unknown as { profile: { head: HN } };
      const parts = new Map<string, number>(),
        fns = new Map<string, number>();
      let total = 0;
      const visit = (n: HN) => {
        if (n.selfSize) {
          total += n.selfSize;
          const p = partOf({ id: 0, callFrame: n.callFrame });
          parts.set(p, (parts.get(p) ?? 0) + n.selfSize);
          const file = n.callFrame.url.split("/").pop()?.split("?")[0] ?? "";
          const key = `${n.callFrame.functionName || "(anon)"} ${file}:${n.callFrame.lineNumber + 1}`;
          fns.set(key, (fns.get(key) ?? 0) + n.selfSize);
        }
        n.children.forEach(visit);
      };
      visit(hp.head);
      console.log(
        `  allocation: ${(total / fr.n / 1024).toFixed(1)} kB per frame, ${(total / secs / 1e6).toFixed(1)} MB/s`,
      );
      for (const [p, b] of [...parts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12))
        console.log(
          `  ${p.padEnd(28)} ${(b / fr.n / 1024).toFixed(2).padStart(8)} kB/frame ${((100 * b) / total).toFixed(1).padStart(6)}%`,
        );
      console.log("  top allocating functions:");
      for (const [k, b] of [...fns.entries()].sort((a, b) => b[1] - a[1]).slice(0, Number(opt("top", "25"))))
        console.log(
          `  ${(b / fr.n / 1024).toFixed(2).padStart(8)} kB/frame ${((100 * b) / total).toFixed(1).padStart(5)}%  ${k}`,
        );
    }
    if (noProfile) continue;
    const { profile } = (await cdp.send("Profiler.stop")) as unknown as { profile: Profile };
    mkdirSync("runs/cpuprof", { recursive: true });
    writeFileSync(`runs/cpuprof/${arena}.cpuprofile`, JSON.stringify(profile));
    const byId = new Map(profile.nodes.map((n) => [n.id, n]));
    const parts = new Map<string, number>();
    const fns = new Map<string, number>();
    let total = 0;
    profile.samples.forEach((id, i) => {
      const n = byId.get(id)!;
      const dt = profile.timeDeltas[i] / 1000;
      total += dt;
      const p = partOf(n);
      parts.set(p, (parts.get(p) ?? 0) + dt);
      const file = n.callFrame.url.split("/").pop()?.split("?")[0] ?? "";
      const key = `${n.callFrame.functionName || "(anon)"} ${file}:${n.callFrame.lineNumber + 1}`;
      fns.set(key, (fns.get(key) ?? 0) + dt);
    });
    const f1 = (x: number) => x.toFixed(1);
    console.log("  profile: self time by part    ms/frame      %");
    for (const [p, t] of [...parts.entries()].sort((a, b) => b[1] - a[1]))
      if (t / total > 0.002)
        console.log(`  ${p.padEnd(28)} ${(t / fr.n).toFixed(3).padStart(8)} ${f1((100 * t) / total).padStart(6)}`);
    console.log(`  top functions (self):`);
    for (const [k, t] of [...fns.entries()].sort((a, b) => b[1] - a[1]).slice(0, Number(opt("top", "25"))))
      console.log(`  ${(t / fr.n).toFixed(3).padStart(8)} ${f1((100 * t) / total).padStart(5)}%  ${k}`);
  } finally {
    await browser.close();
  }
}
