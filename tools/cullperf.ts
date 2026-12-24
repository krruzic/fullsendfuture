// What the culling gives, measured so that a busy machine can't fool it: per arena one page of a served build (as
// tools/perf.ts: 4 CPU drivers, 1920x1080, vsync off, every heavy-job slot), the battle running, culling switched off
// and on in turn every --win ms (default 700) for --pairs pairs (default 12). Prints the median over the windows of
// each side: ms per frame (mean of the window), GPU ms, main-thread ms of the four views' submission, triangles; and
// the median of the pairs' frame time ratios.
// Usage: node --experimental-transform-types tools/cullperf.ts [arena ...] --url=http://127.0.0.1:5282/
//   [--throttle=4] [--scale=0.5] [--players=4] [--pairs=12] [--win=700] [--query=quality=mobile]
//   [--off="js"] [--on="js"]  (what the two sides switch; default rb.renderer.cull.on)
import { mkdirSync, writeFileSync } from "node:fs";
import { launchBrowser } from "./lib/capture.ts";
import { ALL } from "./lib/cullpage.ts";

const argv = process.argv.slice(2);
const opt = (k: string, d: string) => argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const named = argv.filter((a) => !a.startsWith("--"));
const arenas = named.length ? named : ALL;
const throttle = Number(opt("throttle", "1"));
const rows: Record<string, unknown>[] = [];
console.log(
  `off -> on, ${opt("players", "4")} players, scale ${opt("scale", "1")}, cpu x${throttle}, ${opt("pairs", "12")} pairs of ${opt("win", "700")} ms ${opt("query", "")}`,
);
console.log(
  `${"arena".padEnd(10)}${["frame ms", "fps", "gpu ms", "submit ms", "cull ms", "walks", "cuts", "k tris"].map((s) => s.padEnd(18)).join("")}frame x`,
);
for (const arena of arenas) {
  const browser = await launchBrowser({
    exclusive: true,
    args: [
      "--use-angle=vulkan",
      "--enable-features=Vulkan",
      "--ignore-gpu-blocklist",
      "--disable-gpu-vsync",
      "--disable-frame-rate-limit",
    ],
  });
  try {
    const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
    const q = opt("query", "");
    await page.goto(
      `${opt("url", "http://127.0.0.1:5282/")}?players=${opt("players", "4")}&watch&perf&arena=${arena}&cartex=4096${q ? "&" + q : ""}`,
    );
    await page.waitForFunction(() => (window as unknown as { rb?: { world?: unknown } }).rb?.world, null, {
      timeout: 120000,
    });
    await page.evaluate(
      (s) => {
        const rb = (window as unknown as { rb: { arenaLoaded: Promise<void>; renderer: { scale: number } } }).rb;
        if (s) rb.renderer.scale = Number(s);
        return rb.arenaLoaded;
      },
      opt("scale", ""),
    );
    if (throttle > 1)
      await (await page.context().newCDPSession(page)).send("Emulation.setCPUThrottlingRate", { rate: throttle });
    const r = await page.evaluate(
      async ({ pairs, win, off, on }) => {
        type Rb = {
          prof: { take(): { frames: number; sections: Record<string, number>; gpu: number } };
          stats: { snapshot: { triangles: number } | null };
          renderer: { cull: { walks: number; cuts: number } };
        };
        const rb = (window as unknown as { rb: Rb }).rb;
        const run = (ms: number) =>
          new Promise<number>((done) => {
            const t0 = performance.now();
            let n = 0;
            const f = (now: number) => {
              n++;
              if (now - t0 < ms) requestAnimationFrame(f);
              else done((performance.now() - t0) / n);
            };
            requestAnimationFrame(f);
          });
        await run(3000);
        const side = async (js: string) => {
          (0, eval)(js);
          await run(120);
          rb.prof.take();
          const { walks: w0, cuts: c0 } = rb.renderer.cull;
          const ms = await run(win);
          const p = rb.prof.take();
          const s = p.sections;
          return {
            ms,
            gpu: p.gpu,
            cull: s.cull ?? 0,
            submit: (s.view0 ?? 0) + (s.view1 ?? 0) + (s.view2 ?? 0) + (s.view3 ?? 0),
            walks: (rb.renderer.cull.walks - w0) / p.frames,
            cuts: (rb.renderer.cull.cuts - c0) / p.frames,
            tris: (rb.stats.snapshot?.triangles ?? 0) / 1000,
          };
        };
        const A = [],
          B = [];
        // (off on on off ...: a drift in the battle falls on both sides alike)
        for (let i = 0; i < pairs; i++) {
          if (i % 2) (B.push(await side(on)), A.push(await side(off)));
          else (A.push(await side(off)), B.push(await side(on)));
        }
        return { A, B };
      },
      {
        pairs: Number(opt("pairs", "12")),
        win: Number(opt("win", "700")),
        off: opt("off", "rb.renderer.cull.on = false"),
        on: opt("on", "rb.renderer.cull.on = true"),
      },
    );
    const med = (a: number[]) => {
      const s = [...a].sort((x, y) => x - y);
      return (s[(s.length - 1) >> 1] + s[s.length >> 1]) / 2;
    };
    type K = "ms" | "gpu" | "submit" | "cull" | "walks" | "cuts" | "tris";
    const f = (k: K, d: number) => `${med(r.A.map((x) => x[k])).toFixed(d)} -> ${med(r.B.map((x) => x[k])).toFixed(d)}`;
    const ratio = med(r.A.map((x, i) => x.ms / r.B[i].ms));
    const fps = `${(1000 / med(r.A.map((x) => x.ms))).toFixed(0)} -> ${(1000 / med(r.B.map((x) => x.ms))).toFixed(0)}`;
    console.log(
      `${arena.padEnd(10)}${[f("ms", 2), fps, f("gpu", 2), f("submit", 2), f("cull", 3), f("walks", 2), f("cuts", 3), f("tris", 0)].map((s) => s.padEnd(18)).join("")}${ratio.toFixed(3)}`,
    );
    rows.push({ arena, ratio, ...r });
  } finally {
    await browser.close();
  }
}
mkdirSync("runs/perf", { recursive: true });
writeFileSync(`runs/perf/cull-${opt("tag", "last")}.json`, JSON.stringify(rows));
