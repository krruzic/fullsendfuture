// First-use hitches: every shader program the game links, when, and how long the main thread was blocked on it, and
// the long frames of a battle's first seconds. A program linked after the battle is on screen is a hitch: it belongs
// in the warm-up (src/view/warmup.ts).
//   node --experimental-transform-types tools/hitches.ts <arena|all> [--url=<served build>] [--secs=40] [--throttle=4]
//     [--weapons] [--max=0]
// Loads a 4-player battle of CPU drivers in a fresh browser profile (no shader cache). --weapons makes cars fire every
// weapon, blow up, deploy wings and go invisible in turn. Exit 1 when more than --max programs linked after the start.
import { launchBrowser, captureUrl } from "./lib/capture.ts";
import { BATTLE_ARENAS } from "../src/sim/arenas/battle.ts";

const argv = process.argv.slice(2);
const opt = (k: string, d: string) => argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const which = argv.find((a) => !a.startsWith("--")) ?? "all";
const arenas = which === "all" ? Object.keys(BATTLE_ARENAS).filter((a) => a !== "test") : [which];

const INIT = `(() => {
  const P = WebGL2RenderingContext.prototype;
  const log = (window.__links = []);
  const src = new WeakMap(), of = new Map();
  const ss = P.shaderSource; P.shaderSource = function (s, t) { src.set(s, t); return ss.call(this, s, t); };
  const at = P.attachShader; P.attachShader = function (p, s) { const e = of.get(p) ?? { p, src: "", gl: this }; e.src += "\\n" + src.get(s); of.set(p, e); return at.call(this, p, s); };
  const lk = P.linkProgram; P.linkProgram = function (p) { const e = of.get(p); if (e) { e.t = performance.now(); e.ms = 0; log.push(e); } return lk.call(this, p); };
  for (const k of ["getProgramParameter", "getProgramInfoLog", "getActiveUniform", "getAttribLocation", "getUniformLocation", "useProgram", "getActiveAttrib"]) {
    const f = P[k];
    P[k] = function (p, ...a) { const t = performance.now(); const r = f.call(this, p, ...a); const e = of.get(p); if (e && e.ms !== undefined) e.ms += performance.now() - t; return r; };
  }
  window.__frames = [];
  let last = 0; const raf = window.requestAnimationFrame.bind(window);
  const f = (t) => { if (last) window.__frames.push([t, t - last]); last = t; raf(f); }; raf(f);
})()`;

const base = argv.some((a) => a.startsWith("--url=")) ? opt("url", "").replace(/\/$/, "") : await captureUrl();
let bad = 0;
for (const arena of arenas) {
  const browser = await launchBrowser({ label: `hitches ${arena}`, args: ["--disable-gpu-shader-disk-cache"] });
  try {
    const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
    await page.addInitScript(INIT);
    const cdp = await page.context().newCDPSession(page);
    if (Number(opt("throttle", "1")) > 1)
      await cdp.send("Emulation.setCPUThrottlingRate", { rate: Number(opt("throttle", "1")) });
    await page.goto(`${base}/?players=4&watch&arena=${arena}&seed=7&lazycars`);
    await page.waitForFunction(() => (window as unknown as { rb?: { world?: unknown } }).rb?.world, null, {
      timeout: 120000,
    });
    const t0 = await page.evaluate(async () => {
      const rb = (window as unknown as { rb: { arenaLoaded: Promise<void> } }).rb;
      await rb.arenaLoaded;
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      return performance.now();
    });
    if (argv.includes("--weapons"))
      await page.evaluate(() => {
        type Car = { id: number; alive: boolean; weapon: string; ammo: number; hp: number; invisUntil: number };
        const rb = (
          window as unknown as {
            rb: { world: { time: number; cars: Car[]; step(c: unknown): void }; paused: boolean };
          }
        ).rb;
        const W = ["gatling", "grenade", "missile", "sonic", "mine", "plasma", "rocket", "ram"];
        let n = 0;
        setInterval(() => {
          rb.world.cars.forEach((c, i) => {
            if (!c.alive) return;
            c.weapon = W[(n + i * 2) % W.length];
            c.ammo = 3;
            if (n % 6 === 5 && i === Math.floor(n / 6) % 4) c.hp = 1;
            if (n % 9 === 4 && i === 1) c.invisUntil = rb.world.time + 2;
          });
          n++;
        }, 1200);
      });
    await page.evaluate((ms) => new Promise((r) => setTimeout(r, ms)), Number(opt("secs", "40")) * 1000);
    const r = await page.evaluate((t0) => {
      const W = window as unknown as {
        __links: { t: number; ms: number; src: string }[];
        __frames: [number, number][];
      };
      const name = (s: string) =>
        s.match(/#define SHADER_NAME (\S+)/)?.[1] +
        " " +
        ([...s.matchAll(/uniform \w+ (\w+)/g)]
          .map((m) => m[1])
          .filter((u) => !/Matrix|cameraPosition|isOrtho|toneMapping/.test(u))
          .slice(-6)
          .join(",") || "");
      return {
        before: W.__links.filter((l) => l.t < t0).map((l) => ({ ms: l.ms, name: name(l.src) })),
        after: W.__links.filter((l) => l.t >= t0).map((l) => ({ at: (l.t - t0) / 1000, ms: l.ms, name: name(l.src) })),
        frames: W.__frames
          .filter((f) => f[0] > t0 + 200 && f[1] > 25)
          .map((f) => [(f[0] - t0) / 1000, f[1]] as [number, number]),
      };
    }, t0);
    const sum = (a: { ms: number }[]) => a.reduce((s, x) => s + x.ms, 0);
    console.log(
      `${arena}: ${r.before.length} programs while loading (${sum(r.before).toFixed(0)} ms blocked), ${r.after.length} after the start (${sum(r.after).toFixed(0)} ms); ${r.frames.length} frames over 25 ms${
        r.frames.length
          ? `: ${r.frames
              .slice(0, 12)
              .map(([t, d]) => `${d.toFixed(0)} ms at ${t.toFixed(1)} s`)
              .join(", ")}`
          : ""
      }`,
    );
    for (const l of [...r.before].sort((a, b) => b.ms - a.ms).slice(0, Number(opt("top", "4"))))
      console.log(`  loading ${l.ms.toFixed(0).padStart(5)} ms  ${l.name}`);
    for (const l of r.after)
      console.log(`  LATE ${l.at.toFixed(1).padStart(6)} s ${l.ms.toFixed(0).padStart(4)} ms  ${l.name}`);
    if (r.after.length > Number(opt("max", "0"))) bad++;
  } finally {
    await browser.close();
  }
}
if (bad) process.exitCode = 1;
