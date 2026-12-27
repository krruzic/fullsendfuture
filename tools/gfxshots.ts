// Split-screen stills for the picture itself (docs/handoff/gfx-image.md): four players in one arena, each looking down
// a long clear line at the next car, 80-150 m ahead, so distant cars, edges and glare can be judged. Writes
// <dir>/<arena>/<tag>-far.jpg (the whole 1920x1080 frame), <tag>-far-zoom.png (the middle of player 1's view, 4x) and,
// with --clip, <tag>-far.mp4 (the cars driving off: edge crawl and ghosting show only in motion).
// The places are found once per arena by CPU drivers and kept in <dir>/far.json, so before and after match.
// Usage: node --experimental-transform-types tools/gfxshots.ts <tag> <arena[,arena]|all> [--q=query] [--dsf=1]
//   [--dir=runs/gfx-image] [--clip] [--eval="js, rb = the Game"]
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { captureUrl, encodeFrames, launchBrowser } from "./lib/capture.ts";
import { ARENA_IDS } from "../src/ui/setup.ts";

const [tag = "now", which = "all", ...rest] = process.argv.slice(2);
const opt = (k: string, d = "") => rest.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const list = which === "all" ? ARENA_IDS : which.split(",");
const dir = opt("dir", "runs/gfx-image");
const q = opt("q");
const js = opt("eval");
const dsf = Number(opt("dsf", "1"));
type Spot = { a: number[]; b: number[]; q: number[]; d: number };
const file = `${dir}/far.json`;
const spots: Record<string, Spot[]> = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {};
const RB = await captureUrl();
const browser = await launchBrowser({ headless: true });
const errors = new Set<string>();

/** Pairs of standing places with a clear view between them: the chase line of CPU drivers, probed by raycasts. */
const FIND = `(async () => {
  const rb = window.rb, w = rb.world, W = w.arena.world;
  const { botAutopilot } = await import("/src/sim/bot.ts");
  const bot = botAutopilot(0, 0.75), DOWN = { x: 0, y: -1, z: 0 }, seen = [];
  for (let t = 0; t < 7000; t++) {
    w.step(w.cars.map((_, i) => bot(w, i)));
    if (t % 6) continue;
    for (const c of w.cars) {
      const b = c.body, k = b.q;
      if (!c.alive || b.wheels.filter((x) => x.contact).length < 4) continue;
      const f = { x: 2 * (k.x * k.z + k.w * k.y), y: 2 * (k.y * k.z - k.w * k.x), z: 1 - 2 * (k.x * k.x + k.y * k.y) };
      if (Math.abs(f.y) > 0.03) continue;
      const eye = { x: b.pos.x, y: b.pos.y + 1.6, z: b.pos.z };
      for (const d of [120, 105, 90, 78]) {
        if (W.raycast(eye, f, d + 6)) continue;
        const at = { x: eye.x + f.x * d, y: eye.y + f.y * d, z: eye.z + f.z * d };
        const hit = W.raycast(at, DOWN, 3.5);
        if (!hit || hit.normal.y < 0.98 || Math.abs(hit.point.y + 0.6 - b.pos.y) > 1.2) continue;
        seen.push({ a: [b.pos.x, b.pos.y, b.pos.z], b: [at.x, hit.point.y + (b.pos.y - (W.raycast(eye, DOWN, 4)?.point.y ?? b.pos.y - 0.6)), at.z], q: [k.x, k.y, k.z, k.w], d });
        break;
      }
    }
  }
  seen.sort((x, y) => y.d - x.d);
  const out = [];
  for (const s of seen) {
    if (out.length === 2) break;
    if (out.some((o) => Math.hypot(o.a[0] - s.a[0], o.a[2] - s.a[2]) < 35)) continue;
    out.push(s);
  }
  return out;
})()`;

for (const arena of list) {
  const out = `${dir}/${arena}`;
  mkdirSync(out, { recursive: true });
  const open = async (w: number, h: number, scale = 1) => {
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: scale });
    const page = await ctx.newPage();
    page.on("pageerror", (e) => errors.add(String(e)));
    page.on("console", (m) => m.type() === "error" && errors.add(m.text().slice(0, 1500)));
    await page.goto(`${RB}/?players=4&arena=${arena}&paint=blue-white-gunmetal,red-black-gunmetal${q ? "&" + q : ""}`);
    await page.waitForFunction("window.rb?.world", null, { timeout: 90000 });
    await page.evaluate("window.rb.arenaLoaded");
    await page.evaluate("window.rb.clip = true");
    return page;
  };
  if (!spots[arena]) {
    const p = await open(640, 360);
    spots[arena] = (await p.evaluate(FIND)) as Spot[];
    writeFileSync(file, JSON.stringify(spots, null, 1));
    await p.context().close();
  }
  const S = spots[arena];
  if (!S.length) {
    console.log(`${arena}: no clear line`);
    continue;
  }
  const page = await open(1920, 1080, dsf);
  await page.evaluate(`(() => {
    const rb = window.rb, S = ${JSON.stringify(S)}, two = S[1] ?? S[0];
    window.put = [[S[0].a, S[0].q], [S[0].b, S[0].q], [two.a, two.q], [two.b, two.q]];
    if (two === S[0]) window.put.length = 2;
    window.step = (n) => { for (let i = 0; i < n; i++) {
      window.put.forEach(([p, k], c) => { const b = rb.world.cars[c].body;
        b.pos = { x: p[0], y: p[1], z: p[2] }; b.q = { x: k[0], y: k[1], z: k[2], w: k[3] }; b.vel = { x: 0, y: 0, z: 0 }; });
      rb.advance(0.05); } };
    const idle = { steer: 0, throttle: 0, brake: 0, pitch: 0, handbrake: true, wings: false, fire: false, drop: false };
    for (let i = 0; i < 4; i++) rb.override[i] = idle;
    window.step(50);
    ${js};
  })()`);
  await page.waitForTimeout(250);
  await page.screenshot({ path: `${out}/${tag}-far.jpg`, type: "jpeg", quality: 92 });
  // the middle of player 1's view, four times as large (nearest: the pixels as they are)
  const w = 240,
    h = 135;
  const buf = await page.screenshot({ clip: { x: 480 - w / 2, y: 245 - h / 2, width: w, height: h } });
  const z = await browser.newPage({ viewport: { width: w * 4, height: h * 4 } });
  await z.setContent(
    `<body style="margin:0"><img style="width:${w * 4}px;${dsf === 1 ? "image-rendering:pixelated" : ""}" src="data:image/png;base64,${buf.toString("base64")}">`,
  );
  await z.screenshot({ path: `${out}/${tag}-far-zoom.png` });
  await z.close();
  if (rest.includes("--clip")) {
    const frames = `${out}/${tag}-frames`;
    mkdirSync(frames, { recursive: true });
    await page.evaluate(`(() => { const rb = window.rb;
      const go = { steer: 0.03, throttle: 1, brake: 0, pitch: 0, handbrake: false, wings: false, fire: false, drop: false };
      for (let i = 0; i < 4; i++) rb.override[i] = go; })()`);
    for (let i = 0; i < 120; i++) {
      await page.evaluate("window.rb.advance(1 / 60)");
      await page.screenshot({ path: `${frames}/${String(i).padStart(4, "0")}.jpg`, type: "jpeg", quality: 92 });
    }
    await encodeFrames(`${frames}/%04d.jpg`, `${out}/${tag}-far.mp4`, { fps: 60 });
  }
  await page.context().close();
  console.log(`${out} ${S.map((s) => s.d + " m").join(", ")}`);
}
await browser.close();
if (errors.size) console.log("console:\n  " + [...errors].slice(0, 6).join("\n  "));
