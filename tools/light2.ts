// Readability survey (docs/decisions.md "Readability light"): per arena, car 0 is put on a grid of drivable spots
// (nav nodes on every level: decks, tunnels, the river, under the viaducts), the chase cam settles and the view is
// measured: display luma (Rec.709 on the graded sRGB frame) of the arena's pixels (floor + sides; sky, surroundings
// and effects masked out) and of the car. Four headings per spot (to the middle, across, away; views with the camera
// squashed on a wall dropped); the spot's score is the worst view's 10th percentile. Writes
// runs/light2/<arena>/<tag>.json, a top-down heatmap <tag>-map.jpg (dots by p10, ringed when under the target; lower
// levels left, upper right when the arena has levels) and the views at fixed check spots (spots.json, picked from the
// first run's darkest spots) <tag>-spots.jpg.
// Fast (docs/tooling.md "Brightness survey"): the views are rendered at 320 x 180 and read back in the page (a
// 4-player quarter is 960 x 540: the percentiles agree), the car settles once per spot and is turned in place for the
// other headings, 25 spots a call: the same grid, targets and outputs as before at a twentieth of the time.
// Usage: node --experimental-transform-types tools/light2.ts <tag> [arena ...|all] [--every=N] [--hour=H]
// (no arena: the arenas whose bake / lights / grade changed since their last survey; runs on this tree's capture
// server, tools/lib/capture.ts). Compare: tools/light2.ts --compare <before> <after> [arena ...].
import { type Page } from "playwright-core";
import { captureUrl, launchBrowser } from "./lib/capture.ts";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";

/** The capture server of this working tree (tools/lib/capture.ts), not the playtest server. */
const RB = await captureUrl();

const ARENAS = ["stadium", "melee", "tundra", "atomic", "downtown", "plaza", "roadkill", "dungeon", "hirise"];
/**
 * Readability target, calibrated on the arenas the owner is happy with (Stadium / Melee: their middle spots read
 * p10 11-24, median 29-84; a spot under the targets there is one of their dark corners): in the worst view at a spot,
 * 90% of the arena's pixels at display luma >= TARGET and half of them >= MED (0-255).
 */
export const TARGET = 8;
export const MED = 20;
const bad = (s: { p10: number; med: number }) => s.p10 >= 0 && (s.p10 < TARGET || s.med < MED);
/** --hour=0.5: at that hour of the arena's day (src/view/day); else its own. */
const HOUR = process.argv.find((a) => a.startsWith("--hour="))?.replace("--", "&") ?? "&hour=own";
const args = process.argv.slice(2).filter((a) => !a.startsWith("--hour="));
const opt = (k: string, d: number) => Number(args.find((a) => a.startsWith(`--${k}=`))?.split("=")[1] ?? d);
const pos = args.filter((a) => !a.startsWith("--"));
const PORT = opt("port", 0);
const W = 960,
  H = 540;
/** The survey itself renders small: the numbers are percentiles over the view, the same at a ninth of the pixels. */
const SW = 320,
  SH = 180;

type Sample = {
  at: number[];
  boom: number;
  cover: number;
  carPx: number;
  play: number[];
  floor: number[];
  side: number[];
  car: number[];
};
type Spot = { p: number[]; views: Sample[]; p10: number; med: number; level: number; yaw: number };

function levelOf(spots: number[][]): number[] {
  // a spot is "upper" when another spot within 4 m in x / z sits 3.5 m+ below it
  return spots.map(([x, y, z]) =>
    spots.some(([x2, y2, z2]) => Math.abs(x2 - x) < 4 && Math.abs(z2 - z) < 4 && y - y2 > 3.5) ? 1 : 0,
  );
}

async function open(page: Page, arena: string) {
  await page.route("**/@vite/client", async (route) => {
    const res = await route.fetch();
    const body = (await res.text()).replace(
      /new WebSocket\(/g,
      "new (class { constructor() {} addEventListener() {} removeEventListener() {} send() {} close() {} })(",
    );
    await route.fulfill({ response: res, body });
  });
  await page.goto(`${PORT ? `http://localhost:${PORT}` : RB}/?players=1&arena=${arena}&kills=999&seed=3${HOUR}`);
  await page.waitForFunction(() => (window as unknown as { rb?: { world?: unknown } }).rb?.world, null, {
    timeout: 60000,
  });
  await page.evaluate(() => (window as unknown as { rb: { arenaLoaded: Promise<void> } }).rb.arenaLoaded);
  await page.evaluate(`(async () => {
    const rb = window.rb; rb.clip = true; rb.hud.canvas.style.display = "none";
    for (const c of document.querySelectorAll("canvas")) if (c !== rb.renderer.gl.domElement) c.style.display = "none";
    window.__p = await import("/tools/light2probe.ts");
    rb.advance(0.3);
  })()`);
}

const save = (file: string, dataUrl: string) => writeFileSync(file, Buffer.from(dataUrl.split(",")[1], "base64"));

async function survey(page: Page, arena: string, tag: string) {
  const out = `runs/light2/${arena}`;
  mkdirSync(out, { recursive: true });
  const every = opt("every", 3);
  const fine = (await page.evaluate(`window.__p.spots(${every})`)) as number[][];
  const lvAll = levelOf(fine);
  const res: Spot[] = [];
  const t0 = Date.now();
  /** Measures fine-grid spots (by index), 25 a call. */
  const run = async (idx: number[]) => {
    for (let o = 0; o < idx.length; o += 25) {
      const part = idx.slice(o, o + 25);
      const got = (await page.evaluate(
        `window.__p.measureSpots(${JSON.stringify(part.map((i) => fine[i]))})`,
      )) as Sample[][];
      for (const [j, views] of got.entries()) {
        const i = part[j];
        const [x, y, z] = fine[i];
        const yaw = Math.atan2(-x, -z);
        // views whose camera is squashed against a wall (a car parked nose-out) are not how you play: keep the open ones
        let ok = views.map((v, i) => ({ v, i })).filter(({ v }) => v.cover > 0.05 && v.boom > 0.6);
        if (!ok.length) ok = views.map((v, i) => ({ v, i })).filter(({ v }) => v.cover > 0.05);
        const worst = ok.length ? ok.reduce((a, b) => (b.v.play[0] < a.v.play[0] ? b : a)) : null;
        const p10 = worst ? worst.v.play[0] : -1;
        const med = ok.length ? Math.min(...ok.map(({ v }) => v.play[1])) : -1;
        const wy = yaw + ((worst?.i ?? 0) * Math.PI) / 2;
        res.push({ p: [x, y, z], views, p10, med, level: lvAll[i], yaw: wy });
      }
    }
  };
  await run(fine.map((_, i) => i));
  console.log(`${arena}: ${res.length} spots in ${((Date.now() - t0) / 1000).toFixed(0)} s`);
  writeFileSync(`${out}/${tag}.json`, JSON.stringify({ arena, tag, target: TARGET, spots: res }));
  // the check-spot pictures and the map at the old size
  await page.setViewportSize({ width: W, height: H });
  await page.evaluate("new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))");
  // check spots: the darkest 10 of the first run (spread out) + 2 typical ones, reused by later runs
  const sf = `${out}/spots.json`;
  if (!existsSync(sf)) {
    const sorted = res.filter((s) => s.p10 >= 0).sort((a, b) => a.p10 - b.p10);
    const pick: Spot[] = [];
    for (const s of sorted)
      if (
        pick.length < 10 &&
        pick.every((q) => Math.hypot(q.p[0] - s.p[0], q.p[2] - s.p[2]) > 22 || q.level !== s.level)
      )
        pick.push(s);
    pick.push(sorted[Math.floor(sorted.length / 2)], sorted[Math.floor(sorted.length * 0.8)]);
    writeFileSync(sf, JSON.stringify(pick.map((s) => [...s.p, s.yaw])));
  }
  // check spots follow layout changes: each goes to the nearest drivable spot now (within 6 m, the closest height),
  // else to the darkest spot of this run not near another check spot; the label says when it moved
  const all = (await page.evaluate(`window.__p.spots(1)`)) as number[][];
  const worst = res.filter((r) => r.p10 >= 0).sort((a, b) => a.p10 - b.p10);
  const check = (JSON.parse(readFileSync(sf, "utf8")) as number[][]).map(([x, y, z, yaw]) => {
    let best: number[] | null = null,
      bd = 6;
    for (const p of all) {
      const d = Math.hypot(p[0] - x, p[2] - z) + Math.abs(p[1] - y) * 0.5;
      if (d < bd) [best, bd] = [p, d];
    }
    if (best) return { p: [best[0], best[1], best[2], yaw], moved: bd > 1.5 ? "moved" : "" };
    const r = worst.shift()!;
    return { p: [...r.p, r.yaw], moved: "replaced (old spot is inside geometry now)" };
  });
  const files: string[] = [];
  for (const [
    k,
    {
      p: [x, y, z, yaw],
      moved,
    },
  ] of check.entries()) {
    const s = (await page.evaluate(`window.__p.measure(${x}, ${y}, ${z}, ${yaw}, 0.8)`)) as Sample;
    const f = `${out}/${tag}-spot${String(k).padStart(2, "0")}.jpg`;
    save(f, (await page.evaluate(`window.__p.snap()`)) as string);
    execFileSync("magick", [
      f,
      ...["-fill", "#000a", "-draw", "rectangle 0,0 960,34", "-fill", "white", "-pointsize", "22"],
      ...[
        "-annotate",
        "+10+25",
        `${tag} #${k} (${x.toFixed(0)}, ${y.toFixed(1)}, ${z.toFixed(0)})  p10 ${s.play[0].toFixed(0)}  med ${s.play[1].toFixed(0)}  car ${s.car[1].toFixed(0)}${moved ? "  " + moved : ""}`,
      ],
      f,
    ]);
    files.push(f);
  }
  execFileSync("montage", [
    ...files,
    "-tile",
    "3x",
    "-geometry",
    "640x360+2+2",
    "-background",
    "#111",
    `${out}/${tag}-spots.jpg`,
  ]);
  await drawMap(page, arena, tag, res);
  return res;
}

/** Top-down heatmap of the spots' scores over the arena seen from above. */
async function drawMap(page: Page, arena: string, tag: string, res: Spot[]) {
  const out = `runs/light2/${arena}`;
  const half = ((await page.evaluate("window.rb.world.spec.arena.size")) as number) / 2;
  const topY = arena === "dungeon" ? 19 : 70;
  const levels = res.some((s) => s.level === 1) ? 2 : 1;
  const map = (await page.evaluate(
    `(async () => {
      const half = ${half}, levels = ${levels}, S = 900;
      const res = ${JSON.stringify(res.map((s) => [s.p[0], s.p[2], s.p10 < 0 ? -1 : Math.min(s.p10 / TARGET, s.med / MED), s.level]))};
      const img = new Image(); img.src = window.__p.top(${half + 6}, ${topY}); await img.decode();
      const cv = document.createElement("canvas"); cv.width = S * levels; cv.height = S + 60;
      const c = cv.getContext("2d"); c.fillStyle = "#111"; c.fillRect(0, 0, cv.width, cv.height);
      const col = (v) => { if (v < 0) return "#444"; const t = Math.max(0, Math.min(1, v / 2.5));
        const h = t * 120; return "hsl(" + h + ",95%," + (35 + t * 20) + "%)"; };
      for (let L = 0; L < levels; L++) {
        c.globalAlpha = 0.55; c.drawImage(img, L * S, 60, S, S); c.globalAlpha = 1;
        const k = S / (2 * (half + 6));
        for (const [x, z, v, lv] of res) {
          if (levels > 1 && lv !== L) continue;
          const px = L * S + (x + half + 6) * k, py = 60 + (z + half + 6) * k;
          c.fillStyle = col(v); c.beginPath(); c.arc(px, py, 5.5, 0, 7); c.fill();
          if (v >= 0 && v < 1) { c.strokeStyle = "#fff"; c.lineWidth = 1.5; c.stroke(); }
        }
        c.fillStyle = "#fff"; c.font = "22px sans-serif";
        c.fillText(levels > 1 ? (L ? "upper levels" : "lower / ground level") : "all levels", L * S + 10, 50);
      }
      const n = res.filter((r) => r[2] >= 0), bad = n.filter((r) => r[2] < 1).length;
      c.font = "26px sans-serif"; c.fillText("${arena} ${tag}: worst view per spot, min(p10 / ${TARGET}, median / ${MED}): red 0 .. green >= 2.5, ringed under: " + bad + " / " + n.length, 10, 26);
      return cv.toDataURL("image/jpeg", 0.88);
    })()`,
  )) as string;
  save(`${out}/${tag}-map.jpg`, map);
}

function summary(arena: string, res: Spot[]) {
  const ok = res.filter((s) => s.p10 >= 0);
  const p = (a: number[], q: number) => [...a].sort((x, y) => x - y)[Math.floor(a.length * q)] ?? -1;
  const p10s = ok.map((s) => s.p10),
    meds = ok.map((s) => s.med);
  const cars = ok.flatMap((s) => s.views.filter((v) => v.carPx > 50).map((v) => v.car[1] - v.floor[1]));
  const below = ok.filter(bad);
  return {
    arena,
    spots: ok.length,
    below: below.length,
    worst: Math.min(...p10s),
    p10_of_p10: p(p10s, 0.1),
    median_p10: p(p10s, 0.5),
    median_med: p(meds, 0.5),
    car_vs_floor: p(cars.map(Math.abs), 0.5),
    zones: clusters(below),
  };
}

/** Below-target spots grouped (12 m, same level) into zones: centre, level, count, worst p10. */
function clusters(bad: Spot[]) {
  const zones: { c: number[]; y: number; level: number; n: number; worst: number }[] = [];
  const seen = new Set<Spot>();
  for (const s of bad) {
    if (seen.has(s)) continue;
    const group = [s];
    seen.add(s);
    for (let i = 0; i < group.length; i++)
      for (const t of bad)
        if (
          !seen.has(t) &&
          t.level === group[i].level &&
          Math.hypot(t.p[0] - group[i].p[0], t.p[2] - group[i].p[2]) < 13
        ) {
          seen.add(t);
          group.push(t);
        }
    const m = (k: number) => group.reduce((a, g) => a + g.p[k], 0) / group.length;
    zones.push({
      c: [Math.round(m(0)), Math.round(m(2))],
      y: Math.round(m(1) * 10) / 10,
      level: s.level,
      n: group.length,
      worst: Math.min(...group.map((g) => g.p10)),
    });
  }
  return zones.sort((a, b) => b.n - a.n);
}

if (args[0] === "--remap") {
  const browser = await launchBrowser({
    executablePath: "/usr/bin/chromium",
    headless: true,
    args: ["--use-angle=vulkan", "--enable-features=Vulkan", "--ignore-gpu-blocklist", "--mute-audio"],
  });
  for (const a of pos.length > 1 ? pos.slice(1) : ARENAS) {
    const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
    await open(page, a);
    await drawMap(page, a, pos[0], JSON.parse(readFileSync(`runs/light2/${a}/${pos[0]}.json`, "utf8")).spots);
    await page.close();
  }
  await browser.close();
} else if (args[0] === "--compare") {
  const [, before, after, ...rest] = args;
  for (const a of rest.length ? rest : ARENAS) {
    const out = `runs/light2/${a}`;
    if (!existsSync(`${out}/${before}-map.jpg`) || !existsSync(`${out}/${after}-map.jpg`)) continue;
    execFileSync("magick", [
      `${out}/${before}-map.jpg`,
      `${out}/${after}-map.jpg`,
      "-append",
      `${out}/compare-map.jpg`,
    ]);
    const files: string[] = [];
    for (let k = 0; k < 12; k++) {
      const b = `${out}/${before}-spot${String(k).padStart(2, "0")}.jpg`,
        f = `${out}/${after}-spot${String(k).padStart(2, "0")}.jpg`;
      if (existsSync(b) && existsSync(f)) files.push(b, f);
    }
    execFileSync("montage", [
      ...files,
      "-tile",
      "2x",
      "-geometry",
      "800x450+2+2",
      "-background",
      "#111",
      `${out}/compare-spots.jpg`,
    ]);
    const sb = summary(a, JSON.parse(readFileSync(`${out}/${before}.json`, "utf8")).spots);
    const sa = summary(a, JSON.parse(readFileSync(`${out}/${after}.json`, "utf8")).spots);
    const keys = ["below", "worst", "p10_of_p10", "median_p10", "median_med", "car_vs_floor"] as const;
    console.log(a, keys.map((k) => `${k} ${sb[k]} -> ${sa[k]}`).join(", "));
  }
} else {
  const tag = pos[0] ?? "now";
  // no arena given: the ones whose look changed since their last survey (bake, lights, grade); `all` = every arena
  const stamp = (a: string) =>
    createHash("sha1")
      .update(
        [
          `public/light/${a}.png`,
          `public/light/${a}.json`,
          "data/render.json",
          "data/textures.json",
          "src/view/themes.ts",
        ]
          .map((f) => (existsSync(f) ? createHash("sha1").update(readFileSync(f)).digest("hex") : "-"))
          .join(),
      )
      .digest("hex");
  const seen = (a: string) =>
    existsSync(`runs/light2/${a}/last`) && readFileSync(`runs/light2/${a}/last`, "utf8") === stamp(a);
  const list = pos[1] === "all" ? ARENAS : pos.length > 1 ? pos.slice(1) : ARENAS.filter((a) => !seen(a));
  if (pos.length < 2 && list.length < ARENAS.length)
    console.log(
      `surveying ${list.join(", ") || "nothing"}: the others look the same as at their last survey (\`${tag} all\` for every arena)`,
    );
  if (!list.length) process.exit(0);
  const browser = await launchBrowser({ args: ["--mute-audio"] });
  const all = [];
  for (const a of list) {
    const page = await browser.newPage({ viewport: { width: SW, height: SH }, deviceScaleFactor: 1 });
    page.on("pageerror", (e) => console.log(a, "error:", String(e).split("\n")[0]));
    await open(page, a);
    const res = await survey(page, a, tag);
    await page.close();
    writeFileSync(`runs/light2/${a}/last`, stamp(a));
    const s = summary(a, res);
    all.push(s);
    console.log(JSON.stringify({ ...s, zones: s.zones.slice(0, 8) }));
  }
  writeFileSync(`runs/light2/${tag}-summary.json`, JSON.stringify(all, null, 1));
  await browser.close();
}
