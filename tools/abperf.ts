// Two builds side by side on the same frame: the battle is stepped to one moment (seed 7, clip mode, CPU drivers), then
// each page renders that moment over and over with vsync off, in turns (ABBA windows, the other page held; several page loads), so neither
// the battle nor the machine's drift decides the result. Prints per arena the frame interval and the main thread's ms
// a frame by section (src/view/prof.ts), A against B, medians over the rounds, and the GL calls of a frame. The sim, the
// bots and fx.update don't run in clip mode: measure those with tools/simperf.ts and tools/cpuprof.ts.
// Usage: node --experimental-transform-types tools/abperf.ts <urlA> <urlB> [arena ...|all] [--throttle=4] [--scale=0.5]
//   [--at=8] [--loads=3] [--rounds=4] [--ms=800] [--players=4] [--phone] [--qa=<query for A>] [--qb=<query for B>]
//   --live: the battle runs (sim, bots and effects with it; the two pages' battles drift apart): frame p50 / p90 / max
//   over all windows instead (--loads=2 --rounds=4 --ms=1500 is 12 s of battle a side and arena).
// (perf in the name: it takes the heavy-job queue exclusively.)
import type { Page } from "playwright-core";
import { launchBrowser } from "./lib/capture.ts";
import { BATTLE_ARENAS } from "../src/sim/arenas/battle.ts";

const argv = process.argv.slice(2);
const opt = (k: string, d: string) => argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const words = argv.filter((a) => !a.startsWith("--"));
const urls = words.slice(0, 2);
const list = words.slice(2);
const arenas = !list.length || list[0] === "all" ? Object.keys(BATTLE_ARENAS).filter((a) => a !== "test") : list;
const throttle = Number(opt("throttle", "1"));
const scale = Number(opt("scale", "1"));
const phone = argv.includes("--phone");
const live = argv.includes("--live");
const rounds = Number(opt("rounds", "4"));
const ms = Number(opt("ms", "800"));
const players = phone ? "1" : opt("players", "4");

const HOLD = `(() => { const raf = window.requestAnimationFrame.bind(window); let held = [], on = true;
  window.requestAnimationFrame = (f) => on ? raf((t) => on ? f(t) : held.push(f)) : held.push(f);
  window.__raf = raf;
  window.__run = (v) => { on = v; if (v) { const h = held; held = []; for (const f of h) raf(f); } }; })()`;

type Win = { times: number[]; frame: number; sections: Record<string, number>; gpu: number };
const med = (a: number[]) => a.sort((x, y) => x - y)[Math.floor(a.length / 2)];
const best = (a: number[]) => {
  const b = a.sort((x, y) => x - y).slice(0, Math.ceil(a.length / 2));
  return b.reduce((s, x) => s + x, 0) / b.length;
};

const args = ["--use-angle=vulkan", "--enable-features=Vulkan", "--ignore-gpu-blocklist"];
args.push("--disable-gpu-vsync", "--disable-frame-rate-limit");
const totals = [0, 0].map(() => ({ frame: 0, main: 0 }));
console.log(
  `A ${urls[0]}\nB ${urls[1]}\n${players} players, cpu x${throttle}, scale ${scale}${phone ? ", phone preset" : ""}`,
);
const loads = Number(opt("loads", "3"));
for (const arena of arenas) {
  // (a page keeps the luck of its load, compiler tiers and memory layout, for its whole life, up to 10% between two
  // loads of one build: several loads, the medians of each, then the better half's mean)
  const got: Win[][][] = [[], []];
  for (let l = 0; l < loads; l++) await measure(arena, l, got);
  const row = (i: number) => {
    const sec = (f: (k: string) => boolean) =>
      best(
        got[i].map((ws) => med(ws.map((w) => Object.entries(w.sections).reduce((s, [k, v]) => (f(k) ? s + v : s), 0)))),
      );
    return {
      frame: best(got[i].map((ws) => med(ws.map((w) => w.frame)))),
      main: sec(() => true),
      views: sec((k) => /^view\d/.test(k)),
      post: sec((k) => k === "post"),
      hud: sec((k) => k === "hud"),
      input: sec((k) => k === "input"),
      rest: sec((k) => !/^view\d|^post$|^hud$|^input$/.test(k)),
      gpu: best(got[i].map((ws) => med(ws.map((w) => w.gpu)))),
    };
  };
  const [a, b] = [row(0), row(1)];
  if (live) {
    const q = [0, 1].map((i) => {
      const t = got[i].flatMap((ws) => ws.flatMap((w) => w.times)).sort((x, y) => x - y);
      return [t[Math.floor(t.length * 0.5)], t[Math.floor(t.length * 0.9)], t[t.length - 1], t.length];
    });
    const f = (k: number, d = 1) => `${q[0][k].toFixed(d)} -> ${q[1][k].toFixed(d)}`;
    console.log(`| ${arena} | ${f(0)} | ${f(1)} | ${f(2, 0)} | ${a.main.toFixed(2)} -> ${b.main.toFixed(2)} |`);
  }
  for (const [i, x] of [a, b].entries()) {
    totals[i].frame += x.frame;
    totals[i].main += x.main;
  }
  console.log(
    `${arena.padEnd(9)} ${(Object.keys(a) as (keyof typeof a)[]).map((k) => `${k} ${a[k].toFixed(2)}>${b[k].toFixed(2)}${k === "frame" || k === "main" ? ` (${(100 * (b[k] / a[k] - 1)).toFixed(0)}%)` : ""}`).join("  ")}`,
  );
}

async function measure(arena: string, load: number, out: Win[][][]): Promise<void> {
  const browser = await launchBrowser({ executablePath: "/usr/bin/chromium", headless: true, args, exclusive: true });
  try {
    const pages: Page[] = [];
    for (const i of load % 2 ? [1, 0] : [0, 1]) {
      const url = urls[i];
      const ctx = await browser.newContext(
        phone
          ? { viewport: { width: 915, height: 412 }, deviceScaleFactor: 2.625, hasTouch: true, isMobile: true }
          : { viewport: { width: 1920, height: 1080 } },
      );
      const page = await ctx.newPage();
      await page.addInitScript(HOLD);
      const extra = opt(i ? "qb" : "qa", "");
      await page.goto(
        `${url}?players=${players}&bots=${4 - Number(players)}&watch&perf&seed=7&arena=${arena}&quality=${phone ? "mobile" : "high"}${extra ? `&${extra}` : ""}`,
      );
      await page.waitForFunction(() => (window as unknown as { rb?: { world?: unknown } }).rb?.world, null, {
        timeout: 120000,
      });
      await page.evaluate(
        async ([at, scale, live]) => {
          type Rb = {
            clip: boolean;
            arenaLoaded: Promise<void>;
            advance(s: number): void;
            renderer: { scale: number };
            loop: { paused: boolean };
          };
          const rb = (window as unknown as { rb: Rb }).rb;
          rb.clip = true;
          await rb.arenaLoaded;
          if (scale !== 1) rb.renderer.scale = scale;
          rb.advance(at);
          if (live) {
            rb.clip = false;
            rb.loop.paused = false;
          }
        },
        [Number(opt("at", "8")), scale, live ? 1 : 0],
      );
      const cdp = await ctx.newCDPSession(page);
      if (throttle > 1) await cdp.send("Emulation.setCPUThrottlingRate", { rate: throttle });
      await page.waitForTimeout(1500);
      await page.evaluate(() => (window as unknown as { __run(v: boolean): void }).__run(false));
      pages[i] = page;
    }
    const run = (i: number) =>
      pages[i].evaluate(async (ms: number) => {
        type W = {
          __run(v: boolean): void;
          __raf(f: (t: number) => void): void;
          rb: { prof: { take(): { frames: number; sections: Record<string, number>; gpu: number } } };
        };
        const w = window as unknown as W;
        w.__run(true);
        await new Promise((r) => setTimeout(r, 200));
        w.rb.prof.take();
        const t0 = performance.now();
        const times: number[] = [];
        await new Promise<void>((done) => {
          const f = (t: number) => (times.push(t), performance.now() - t0 < ms ? w.__raf(f) : done());
          w.__raf(f);
        });
        const p = w.rb.prof.take();
        const el = performance.now() - t0;
        w.__run(false);
        await new Promise((r) => setTimeout(r, 100));
        return {
          times: times.slice(1).map((t, i) => t - times[i]),
          frame: el / p.frames,
          sections: p.sections,
          gpu: p.gpu,
        };
      }, ms) as Promise<Win>;
    const got: Win[][] = [[], []];
    for (let r = 0; r < rounds; r++) for (const i of (r + load) % 2 ? [1, 0] : [0, 1]) got[i].push(await run(i));
    out[0].push(got[0]);
    out[1].push(got[1]);
  } finally {
    await browser.close();
  }
}
const pc = (k: "frame" | "main") => `${(100 * (totals[1][k] / totals[0][k] - 1)).toFixed(1)}%`;
console.log(`all: frame ${pc("frame")}, main thread ${pc("main")}`);
