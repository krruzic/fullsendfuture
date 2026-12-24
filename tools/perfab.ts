// GPU time of the same picture on two or more builds (or URL flags): the battle standing still at the moments
// tools/pixdiff.ts shoots (tools/lib/still.ts: the same cars, particles and cameras on every build), drawn over and
// over in alternating rounds, so clocks and drift hit every variant alike. Resolves ~1%, which tools/perf.ts (a live
// battle) does not.
//   node --experimental-transform-types tools/perfab.ts <name=url[?flags]> <name=url[?flags]> ... [--arenas=a,b|all]
//     [--views=quad-a,quad-b] [--rounds=8] [--frames=60] [--parts] [--scale=2]
// Prints per arena and view the median GPU ms of a whole frame (all four views, bloom, grade) and of the arena
// mesh's own draws (colour pass), then the difference to the first variant. --parts times the scene's top subtrees
// too. At 1080p a fast card waits for the draw calls, and a frame's time is mostly theirs: --scale=2 renders four
// times the pixels, so the frame is the GPU's. Takes the heavy-job queue exclusively.
import { launchBrowser } from "./lib/capture.ts";
import { gpuTime, median } from "./lib/gputime.ts";
import { goTo, openStill, VIEWS, type View } from "./lib/still.ts";
import { BATTLE_ARENAS } from "../src/sim/arenas/battle.ts";
import type { Page } from "playwright-core";

const argv = process.argv.slice(2);
const opt = (k: string, d: string) => argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const variants = argv
  .filter((a) => !a.startsWith("--"))
  .map((a) => {
    const i = a.indexOf("=");
    const [base, query = ""] = a.slice(i + 1).split("?");
    return { name: a.slice(0, i), base: base.replace(/\/$/, ""), query };
  });
const list = opt("arenas", "all");
const arenas = list === "all" ? Object.keys(BATTLE_ARENAS).filter((a) => a !== "test") : list.split(",");
const views = opt("views", "quad-a,quad-b").split(",") as View[];
const rounds = Number(opt("rounds", "8")),
  frames = Number(opt("frames", "60"));
const parts = argv.includes("--parts");

const browser = await launchBrowser({ exclusive: true });
const total = variants.map(() => ({ frame: 0, arena: 0, n: 0 }));
try {
  for (const arena of arenas) {
    const pages: Page[] = [];
    for (const v of variants) pages.push((await openStill(browser, v.base, arena, { query: v.query })).page);
    for (const p of pages)
      await p.evaluate(
        (s) => {
          (window as unknown as { rb: { renderer: { scale: number } } }).rb.renderer.scale = s;
        },
        Number(opt("scale", "1")),
      );
    for (const view of VIEWS.slice(0, Math.max(...views.map((v) => VIEWS.indexOf(v))) + 1)) {
      for (const p of pages) await goTo(p, view);
      if (!views.includes(view)) continue;
      const whats = ["frame", "arena", ...(parts ? Array.from({ length: 12 }, (_, i) => String(i)) : [])];
      const got = whats.map(() => variants.map(() => [] as number[]));
      for (let r = 0; r < rounds; r++)
        for (let k = 0; k < pages.length; k++) {
          // (each round starts with another variant)
          const i = (k + r) % pages.length;
          await pages[i].bringToFront();
          await gpuTime(pages[i], "frame", 10);
          for (let w = 0; w < whats.length; w++) got[w][i].push(...(await gpuTime(pages[i], whats[w], frames)));
        }
      whats.forEach((w, j) => {
        const m = got[j].map(median);
        if (!m.some((x) => x > 0.004)) return;
        if (w === "frame" || w === "arena")
          m.forEach((x, i) => ((total[i][w] += x), (total[i].n += w === "frame" ? 1 : 0)));
        console.log(
          `${arena.padEnd(9)} ${view} ${w.padEnd(6)} ${variants
            .map(
              (v, i) =>
                `${v.name} ${m[i].toFixed(3)}${i ? ` (${(m[i] - m[0] >= 0 ? "+" : "") + (m[i] - m[0]).toFixed(3)})` : ""}`,
            )
            .join("  ")}`,
        );
      });
    }
    for (const p of pages) await p.close();
  }
  console.log(
    `mean      frame  ${variants.map((v, i) => `${v.name} ${(total[i].frame / total[i].n).toFixed(3)}`).join("  ")}   arena  ${variants.map((v, i) => `${v.name} ${(total[i].arena / total[i].n).toFixed(3)}`).join("  ")}`,
  );
} finally {
  await browser.close();
}
