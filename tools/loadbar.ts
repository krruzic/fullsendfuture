// The loading card's bar against the clock: loads arenas through the front end, writes down where the bar stands from the
// card's coming up to the battle's first drawn frame, and fails if it lies: full (99.5%) more than 0.3 s before that
// frame, going back, short of the end when the frame is there, or not moving for too long.
//   node --experimental-transform-types tools/loadbar.ts [--arenas=all] [--url=<served build>] [--runs=1] [--cpu=4]
//     [--mbit=5] [--phone] [--cases=first,learned] [--out=runs/loading/after] [--learn] [--check]
// cases: `first` the first battle on a device, from the title; `chosen` the same with a second in the car select, where the
// arena's geometry gets a start; `cold` by a link, nothing known of the device; `learned` the same arena again after a
// reload (its files cached, its times known). --cpu, --mbit: the page's processor slowed, the line's rate. --phone: a
// small phone in landscape. --learn writes data/loading.json from the cold and learned runs of a quiet machine. --out: a
// JSON of every curve and an SVG chart an arena (runs/loading/). Exit code 1 with --check.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, devices } from "playwright-core";
import { captureUrl, GPU_ARGS } from "./lib/capture.ts";
import { heavy } from "./lib/queue.ts";

const opt = (k: string, d = "") =>
  process.argv
    .find((a) => a === `--${k}` || a.startsWith(`--${k}=`))
    ?.slice(k.length + 3)
    .replace(/^$/, "1") ?? d;
const ALL = "stadium,melee,tundra,atomic,downtown,plaza,roadkill,dungeon,hirise,station";
const arenas = opt("arenas", "all").replace("all", ALL).split(","),
  cases = opt("cases", "first,learned").split(","),
  cpu = Number(opt("cpu", "1")),
  mbit = Number(opt("mbit", "0")),
  out = opt("out");
const base = opt("url").replace(/\/$/, "") || (await captureUrl());
/** The longest it may stand still (under 0.4% of its length), s: longer in a long load, of `ms`. */
const still = (ms: number) => Math.max(1.5, ms / 10000);

interface Curve {
  arena: string;
  case: string;
  run: number;
  /** ms from the card to the battle's first drawn frame. */
  ms: number;
  /** [ms, 0..1] */
  at: [number, number][];
  log?: { ms: Record<string, number>; ticks: Record<string, number[]>; bytes: number; wired: number };
}

/** In the page: where the bar is, every frame (between two, however long, the browser moves it by itself). */
const WATCH = () => {
  localStorage.setItem(
    "rushbattle.save.v1",
    localStorage.getItem("rushbattle.save.v1") ??
      JSON.stringify({ v: 2, settings: { quality: "high", shadows: 1, ao: 2, refl: 0, fps: 1 } }),
  );
  const w = window as any;
  const at: [number, number][] = [];
  let t0 = 0,
    hooked = false;
  const look = () => {
    const now = performance.now();
    const bar = document.querySelector<HTMLElement>("#fe .loading .bar");
    if (bar && w.fe?.current === "loading") {
      t0 ||= now;
      const i = bar.firstElementChild!.getBoundingClientRect().width / Math.max(1, bar.getBoundingClientRect().width);
      const last = at[at.length - 1];
      if (!last || now - t0 - last[0] > 12) at.push([Math.round(now - t0), i]);
      if (!hooked && w.fe.game) {
        hooked = true;
        const f = w.fe.game.onRendered;
        w.fe.game.onRendered = () => {
          if (w.fe.current === "match" && !w.__load) {
            const ms = performance.now() - t0;
            f?.();
            w.__load = { ms, at, log: w.loadLog };
          } else f?.();
        };
      }
    }
    if (!w.__load) requestAnimationFrame(look);
  };
  requestAnimationFrame(look);
};

const curves: Curve[] = [];
for (const arena of arenas)
  for (let run = 0; run < Number(opt("runs", "1")); run++) {
    await heavy(`loadbar ${arena}`, { gpu: true });
    // (a profile of its own that keeps files and shaders, as a player's does)
    const home = mkdtempSync(join(tmpdir(), "loadbar-"));
    const context = await chromium.launchPersistentContext(home, {
      executablePath: process.env.CHROMIUM ?? "/usr/bin/chromium",
      headless: true,
      ...(opt("phone")
        ? { ...devices["iPhone SE landscape"], viewport: { width: 568, height: 320 } }
        : { viewport: { width: 1280, height: 720 } }),
      args: GPU_ARGS,
    });
    for (const c of cases) {
      const page = await context.newPage();
      page.on("pageerror", (e) => console.log(`  page: ${e}`));
      await page.addInitScript(WATCH);
      const cdp = await context.newCDPSession(page);
      // (the page itself comes as it comes: from the title on it is slow)
      if (mbit) {
        await cdp.send("Network.enable");
        await cdp.send("Network.emulateNetworkConditions", {
          offline: false,
          latency: 40,
          downloadThroughput: (mbit * 1e6) / 8,
          uploadThroughput: (mbit * 1e6) / 8,
          connectionType: "cellular4g",
        });
      }
      if (cpu > 1) await cdp.send("Emulation.setCPUThrottlingRate", { rate: cpu });
      if (c === "first" || c === "chosen") {
        await page.goto(`${base}/play`, { timeout: 600000 });
        await page.waitForFunction(() => (window as any).fe?.attractOn, null, { timeout: 600000, polling: 100 });
        if (c === "chosen") {
          await page.evaluate(
            (a) => void (window as any).fe.game.prepareGeometry(new URLSearchParams({ arena: a })),
            arena,
          );
          await page.waitForTimeout(1000);
        }
        await page.evaluate((a) => {
          (window as any).fe.bootWatch(new URLSearchParams(`watch&arena=${a}&seed=7`));
        }, arena);
      } else await page.goto(`${base}/play?watch&arena=${arena}&seed=7`, { timeout: 600000 });
      await page.waitForFunction(() => (window as any).__load, null, { timeout: 600000, polling: 100 });
      const r = (await page.evaluate(() => (window as any).__load)) as Curve;
      const curve = { ...r, arena, case: c, run };
      curves.push(curve);
      const v = judge(curve);
      console.log(
        `${v.bad.length ? "LIES" : "ok  "} ${arena.padEnd(9)} ${c.padEnd(8)} ${(r.ms / 1000).toFixed(2)} s; full ${v.full.toFixed(2)} s before the battle; ` +
          `at the end ${(v.end * 100).toFixed(0)}%; furthest from the truth ${(v.off * 100).toFixed(0)}%; stood ${v.still.toFixed(1)} s${v.bad.length ? `: ${v.bad.join(", ")}` : ""}`,
      );
      if (r.log && opt("steps"))
        console.log(
          `       ${Object.entries(r.log.ms)
            .map(([k, x]) => `${k} ${x}`)
            .join("  ")}  ${(r.log.bytes / 1e6).toFixed(1)} MB, wired ${(r.log.wired / 1e6).toFixed(1)}`,
        );
      await page.close();
    }
    await context.close();
    rmSync(home, { recursive: true, force: true });
  }

function judge(c: Curve) {
  const a = c.at;
  const end = a[a.length - 1]?.[1] ?? 0;
  const first = a.find((x) => x[1] >= 0.995)?.[0] ?? c.ms;
  const full = Math.max(0, (c.ms - first) / 1000);
  let stood = 0,
    from = 0,
    back = 0,
    off = 0;
  for (let i = 1; i < a.length; i++) {
    back = Math.max(back, a[i - 1][1] - a[i][1]);
    off = Math.max(off, Math.abs(a[i][1] - a[i][0] / c.ms));
    if (a[i][1] - a[from][1] > 0.004) from = i;
    else stood = Math.max(stood, (a[i][0] - a[from][0]) / 1000);
  }
  stood = Math.max(stood, (c.ms - a[from][0]) / 1000);
  const bad = [];
  if (full > 0.3) bad.push(`full ${full.toFixed(1)} s early`);
  if (back > 0.002) bad.push(`went back ${(back * 100).toFixed(1)}%`);
  if (stood > still(c.ms)) bad.push(`stood still ${stood.toFixed(1)} s`);
  if (end < 0.8) bad.push(`the battle came at ${(end * 100).toFixed(0)}%`);
  return { full, end, still: stood, off, bad };
}

if (opt("learn")) {
  const file = "data/loading.json",
    old = JSON.parse(readFileSync(file, "utf8")) as Record<string, any>;
  const mid = (x: number[]) => [...x].sort((p, q) => p - q)[(x.length - 1) >> 1] ?? 0;
  const table: Record<string, any> = {};
  for (const arena of arenas) {
    const l = curves.filter((c) => c.arena === arena && c.case === "cold" && c.log).map((c) => c.log!);
    const later = curves.filter((c) => c.arena === arena && c.case === "learned" && c.log).map((c) => c.log!);
    const steps = Object.keys(l[0].ms);
    const of = (list: typeof l) => Object.fromEntries(steps.map((s) => [s, Math.round(mid(list.map((x) => x.ms[s])))]));
    const ms = of(l),
      again = of(later);
    const ticks: Record<string, number[]> = {};
    for (const s of steps) {
      const n = Math.min(...l.map((x) => x.ticks[s]?.length ?? 0));
      if (n > 1 && ms[s] > 40)
        ticks[s] = Array.from({ length: n }, (_, k) =>
          Number(mid(l.map((x) => (x.ticks[s][k] ?? 0) / Math.max(1, x.ms[s]))).toFixed(3)),
        );
    }
    table[arena] = { ms, again, ticks, bytes: Math.round(mid(l.map((x) => x.bytes))) };
  }
  delete old.any;
  const every = Object.values({ ...old, ...table });
  const names = Object.keys((every[0] as any).ms);
  const all = (k: string) =>
    Object.fromEntries(names.map((s) => [s, Math.round(mid(every.map((e: any) => e[k][s] ?? 0)))]));
  const any = {
    ms: all("ms"),
    again: all("again"),
    ticks: {},
    bytes: Math.round(mid(every.map((e: any) => e.bytes))),
  };
  writeFileSync(file, `${JSON.stringify({ ...old, ...table, any }, null, 1)}\n`);
  console.log(`${file} written: run prettier over it`);
}

if (out) {
  mkdirSync(dirname(`${out}.json`), { recursive: true });
  writeFileSync(`${out}.json`, JSON.stringify(curves.map((c) => ({ ...c, at: c.at.filter((_, i) => i % 3 === 0) }))));
  writeFileSync(`${out}.svg`, chart());
}

/** A small picture an arena: the truth is the diagonal. */
function chart(): string {
  const W = 230,
    H = 130,
    col: Record<string, string> = { cold: "#d2420f", learned: "#1769aa" };
  const cell = (arena: string, k: number) => {
    const x0 = 20 + (k % 5) * (W + 20),
      y0 = 40 + Math.floor(k / 5) * (H + 50);
    const mine = curves.filter((c) => c.arena === arena),
      most = Math.max(...mine.map((c) => c.ms));
    const X = (ms: number) => (x0 + (ms / most) * W).toFixed(1),
      Y = (p: number) => (y0 + H - p * H).toFixed(1);
    return (
      `<rect x="${x0}" y="${y0}" width="${W}" height="${H}" fill="#f4f2ec"/><text x="${x0}" y="${y0 - 8}">${arena}: ${mine.map((c) => `${c.case} ${(c.ms / 1000).toFixed(1)} s`).join(", ")}</text>` +
      mine
        .map(
          (c) =>
            `<path d="M${X(0)} ${Y(0)}L${X(c.ms)} ${Y(1)}" stroke="#999" stroke-dasharray="3 3" fill="none"/>` +
            `<path d="M${c.at.map(([t, p]) => `${X(t)} ${Y(p)}`).join("L")}" stroke="${col[c.case] ?? "#333"}" stroke-width="1.6" fill="none"/>`,
        )
        .join("")
    );
  };
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1290" height="${60 + Math.ceil(arenas.length / 5) * (H + 50)}" font-family="sans-serif" font-size="11"><rect width="100%" height="100%" fill="#fff"/><text x="20" y="18" font-size="13">The loading card's bar against time, to the battle's first frame (dashed: the truth)${cpu > 1 ? `; processor ${cpu}x slower` : ""}${mbit ? `; ${mbit} Mbit/s` : ""}</text>${arenas.map(cell).join("")}</svg>\n`;
}
const lies = curves.filter((c) => judge(c).bad.length).length;
console.log(lies ? `${lies} of ${curves.length} loads with a bar that lies` : `${curves.length} loads, the bar holds`);
process.exit(lies && opt("check") ? 1 : 0);
