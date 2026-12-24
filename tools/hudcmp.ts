// The HUD through WebGL (src/app/hudGl.ts) against the HUD through the 2D canvas, pixel for pixel: a CPU battle is
// stepped, and at every step the same HUD state is drawn both ways in the same page and the two canvases compared (as
// they look over a mid grey). Cases: 1-4 players, 720p / 1080p / 4K, touch layout, rules with rings and straps, the winner.
// Usage: node --experimental-transform-types tools/hudcmp.ts [case ...] [--steps=60] [--dt=0.4] [--tol=2] [--soft]
// The slanted edges of the rivals' markers and the damage arcs differ on purpose: the GPU canvas takes about 8 samples a
// pixel there (rms error 14-32 levels against the true area), the shader computes the area (rms 1). Pixels inside those
// shapes' boxes are counted apart. Everything else (text, panels, bars, lines) is equal but for single pixels at the
// corners of rects at fractional places (a shielded car's health segments), which the canvas draws up to 28 levels
// brighter than the edges they end: more than 300 pixels in a step or 40 levels is an error (exit code 1).
// --soft: the 2D canvases on the CPU (another approximation: rms 9-22).
// Prints per case the worst step; pictures of it (2D | WebGL | difference x8) in runs/hudcmp/.
import { mkdirSync, writeFileSync } from "node:fs";
import { captureUrl, launchBrowser } from "./lib/capture.ts";

const argv = process.argv.slice(2);
const opt = (k: string, d: string) => argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const CASES: Record<string, { q: string; size?: [number, number]; dpr?: number; steps?: number; js?: string }> = {
  p1: { q: "players=1&bots=3&watch&arena=melee" },
  p2: { q: "players=2&bots=2&watch&arena=stadium" },
  p3: { q: "players=3&bots=1&watch&arena=tundra" },
  p4: { q: "players=4&watch&arena=melee" },
  p4small: { q: "players=4&watch&arena=atomic", size: [1280, 720] },
  p4odd: { q: "players=4&watch&arena=plaza", size: [1531, 863] },
  p4uhd: { q: "players=4&watch&arena=dungeon", size: [3840, 2160], steps: 20 },
  low: { q: "players=4&watch&arena=stadium&quality=low" },
  chaos: { q: "players=4&watch&arena=melee&rules=chaos" },
  koth: { q: "players=4&watch&arena=stadium&mode=koth&meteors=heavy" },
  tag: { q: "players=2&bots=2&watch&arena=melee&mode=tag&time=3" },
  stock: { q: "players=4&watch&arena=melee&mode=stock&lives=2", steps: 100 },
  win: { q: "players=4&watch&arena=melee&kills=1", steps: 100 },
  touch: {
    q: "players=1&bots=3&watch&arena=melee",
    size: [915, 412],
    dpr: 2.625,
    js: "rb.hud.touch = { l: 40, t: 0, r: 40, b: 20, corner: 60, lefty: false }",
  },
  touchlefty: {
    q: "players=1&bots=3&watch&arena=stadium",
    size: [844, 390],
    dpr: 3,
    js: "rb.hud.touch = { l: 47, t: 0, r: 47, b: 21, corner: 60, lefty: true }",
  },
};
const names = argv.filter((a) => !a.startsWith("--"));
const base = await captureUrl();
const browser = await launchBrowser();
let bad = 0;
mkdirSync("runs/hudcmp", { recursive: true });
try {
  for (const name of names.length ? names : Object.keys(CASES)) {
    const c = CASES[name];
    const [width, height] = c.size ?? [1920, 1080];
    const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: c.dpr ?? 1 });
    page.on("pageerror", (e) => console.log("PAGE ERROR", String(e)));
    if (argv.includes("--soft"))
      await page.addInitScript(() => {
        const was = HTMLCanvasElement.prototype.getContext as (...a: unknown[]) => unknown;
        HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, k: string, o?: object) {
          return was.call(this, k, k === "2d" ? { ...o, willReadFrequently: true } : o);
        } as never;
      });
    await page.goto(`${base}/?${c.q}&seed=7&lazycars`);
    await page.waitForFunction(() => (window as unknown as { rb?: { world?: unknown } }).rb?.world, null, {
      timeout: 120000,
    });
    const r = await page.evaluate(
      async ([steps, dt, tol, js]) => {
        type Fn = (...a: unknown[]) => unknown;
        type Gl = { n: number; data: Float32Array; flush(): void };
        const slant: number[][] = [];
        const rb = (window as unknown as { rb: Record<string, never> }).rb as unknown as {
          clip: boolean;
          paused: boolean;
          arenaLoaded: Promise<void>;
          advance(s: number): void;
          hud: { draw: Fn; mount(gl: boolean): void; canvas: HTMLElement; gl: Gl | null };
          world: unknown;
        };
        rb.clip = true;
        await rb.arenaLoaded;
        await document.fonts.ready;
        const hud = rb.hud;
        let args: unknown[] = [];
        const draw = hud.draw.bind(hud);
        hud.draw = (...a: unknown[]) => void (args = a);
        const frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        const read = (gl: boolean) => {
          hud.mount(gl);
          // (twice: the second draws from a warm atlas, as nearly every frame does)
          draw(args[0], args[1], 0, args[3]);
          const h = hud.gl;
          if (h) {
            slant.length = 0;
            const flush = h.flush.bind(h);
            h.flush = () => {
              for (let o = 0; o < h.n * 21; o += 21)
                if (h.data[o + 20] === 2 || h.data[o + 20] === 4) slant.push([...h.data.subarray(o, o + 4)]);
              flush();
            };
          }
          draw(args[0], args[1], 0, args[3]);
          const out = document.createElement("canvas");
          for (const cv of hud.canvas.querySelectorAll("canvas")) {
            if (cv.style.display === "none") continue;
            out.width ||= cv.width;
            if (out.width !== cv.width || out.height !== cv.height) ((out.width = cv.width), (out.height = cv.height));
          }
          const g = out.getContext("2d", { willReadFrequently: true })!;
          g.fillStyle = "#808080";
          g.fillRect(0, 0, out.width, out.height);
          for (const cv of hud.canvas.querySelectorAll("canvas"))
            if (cv.style.display !== "none") g.drawImage(cv, 0, 0);
          return { out, d: g.getImageData(0, 0, out.width, out.height) };
        };
        let worst = { n: -1, max: 0, at: 0, url: "", spots: "" };
        let total = 0,
          peak = 0,
          edges = 0,
          edgePeak = 0;
        for (let s = 0; s < steps; s++) {
          rb.advance(dt);
          await frame();
          if (js) new Function("rb", js)(rb);
          const A = read(false),
            B = read(true);
          const w = A.d.width,
            h = A.d.height;
          let n = 0,
            max = 0;
          const mask = new Uint8Array(w * h);
          for (const [x0, y0, x1, y1] of slant) for (let y = y0; y < y1; y++) mask.fill(1, y * w + x0, y * w + x1);
          const cells = new Map<string, number>();
          for (let i = 0; i < A.d.data.length; i += 4) {
            const m = Math.max(
              Math.abs(A.d.data[i] - B.d.data[i]),
              Math.abs(A.d.data[i + 1] - B.d.data[i + 1]),
              Math.abs(A.d.data[i + 2] - B.d.data[i + 2]),
            );
            if (mask[i / 4]) {
              if (m > tol) edges++;
              edgePeak = Math.max(edgePeak, m);
              continue;
            }
            if (m > max) max = m;
            if (m > tol) {
              n++;
              const x = (i / 4) % w,
                y = Math.floor(i / 4 / w);
              const k = `${Math.floor(x / 40) * 40},${Math.floor(y / 40) * 40}`;
              cells.set(k, (cells.get(k) ?? 0) + 1);
            }
          }
          total += n;
          peak = Math.max(peak, max);
          if (n > worst.n) {
            const sheet = document.createElement("canvas");
            sheet.width = w;
            sheet.height = h * 3;
            const g = sheet.getContext("2d")!;
            g.drawImage(A.out, 0, 0);
            g.drawImage(B.out, 0, h);
            const D = g.createImageData(w, h);
            for (let i = 0; i < D.data.length; i++)
              D.data[i] = i % 4 === 3 ? 255 : Math.min(255, Math.abs(A.d.data[i] - B.d.data[i]) * 8);
            g.putImageData(D, 0, h * 2);
            worst = {
              n,
              max,
              at: s,
              url: sheet.toDataURL("image/png").split(",")[1],
              spots: [...cells.entries()]
                .sort((a, b) => b[1] - a[1])
                .slice(0, 6)
                .map(([k, v]) => `${k}:${v}`)
                .join(" "),
            };
          }
        }
        return { worst, total, peak, edges, edgePeak };
      },
      [c.steps ?? Number(opt("steps", "60")), Number(opt("dt", "0.4")), Number(opt("tol", "2")), c.js ?? ""] as [
        number,
        number,
        number,
        string,
      ],
    );
    writeFileSync(`runs/hudcmp/${name}.png`, Buffer.from(r.worst.url, "base64"));
    if (r.worst.n > 300 || r.peak > 40) bad++;
    console.log(
      `${name.padEnd(11)} pixels over tolerance: ${r.total} in all steps, worst step ${r.worst.at}: ${r.worst.n} (max ${r.worst.max}); largest difference ${r.peak}${r.worst.n ? `; at ${r.worst.spots}` : ""}; marker / arc boxes: ${r.edges}, up to ${r.edgePeak}`,
    );
    await page.close();
  }
} finally {
  await browser.close();
}
if (bad) process.exitCode = 1;
