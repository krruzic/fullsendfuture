// Looks for steps in the light of a whole day on the picture itself (test/day.ts does it on the numbers): the camera and
// the car stand still, the day goes by at its own speed, and every frame is compared with the one before it.
// A frame counts when it changes far more than its neighbours do.
// Usage: node --experimental-transform-types tools/daysteps.ts <arena[,arena]|all> [--from=0] [--to=420] [--fps=30]
//   [--dir=runs/daynight/steps] [--q=quality=high] [--over=1.2]
// --see=338.37: instead, the frame before and at that second and their difference (times 8), <dir>/<arena>-<second>.jpg.
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { captureUrl, launchBrowser } from "./lib/capture.ts";
import { clockOf, DAY_SECS, hourAt, PLANS } from "../src/view/day/plan.ts";
import { VIEW } from "./lib/dayviews.ts";

const argv = process.argv.slice(2);
const opt = (k: string, d: string) => argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const arenas = (argv[0] ?? "all") === "all" ? Object.keys(PLANS) : argv[0].split(",");
const dir = opt("dir", "runs/daynight/steps"),
  fps = Number(opt("fps", "30")),
  from = Number(opt("from", "0")),
  to = Number(opt("to", String(DAY_SECS))),
  over = Number(opt("over", "1.2"));
mkdirSync(dir, { recursive: true });
const base = await captureUrl();
const browser = await launchBrowser({
  executablePath: "/usr/bin/chromium",
  headless: true,
  args: ["--mute-audio", "--disable-gpu-vsync", "--disable-frame-rate-limit"],
});
let bad = 0;
for (const arena of arenas) {
  const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
  const v = VIEW[arena];
  await page.goto(`${base}/?players=1&field=1&seed=5&kills=999&arena=${arena}&${opt("q", "quality=high")}`);
  await page.waitForFunction("window.rb?.world", null, { timeout: 90000 });
  await page.evaluate("window.rb.arenaLoaded");
  await page.evaluate(`(async () => {
    const rb = window.rb; rb.clip = true; rb.hud.canvas.style.display = "none";
    // (a gamepad on this machine must not stop the clock)
    rb.onPause = () => {};
    rb.override[0] = { steer: 0, throttle: 0, brake: 0, pitch: 0, handbrake: true, wings: false, fire: false, drop: false };
    const cam = rb.cams[0].cam.clone();
    cam.fov = ${v[6]}; cam.aspect = 16 / 9; cam.near = 0.3; cam.far = 2400; cam.updateProjectionMatrix();
    cam.position.set(${v.slice(0, 3)}); cam.lookAt(${v.slice(3, 6)}); cam.updateMatrixWorld();
    rb.camera = () => [{ cam, rect: { x: 0, y: 0, w: rb.renderer.width, h: rb.renderer.height }, car: 0 }];
    // (falling snow is another picture every frame)
    rb.renderer.scene.traverse((o) => { if (o.isPoints || o.userData.snowfall) o.visible = false; });
    const { hourAt } = await import("/src/view/day/plan.ts");
    const c = new OffscreenCanvas(96, 54), g = c.getContext("2d", { willReadFrequently: true });
    let last = null;
    window.__step = async (t) => {
      rb.day.hold = hourAt(0, t);
      rb.advance(${1 / fps});
      await new Promise(requestAnimationFrame);
      g.drawImage(rb.renderer.gl.domElement, 0, 0, 96, 54);
      const p = g.getImageData(0, 0, 96, 54).data;
      let all = 0, sky = 0;
      if (last) for (let k = 0; k < p.length; k += 4) {
        const d = Math.abs(p[k] - last[k]) + Math.abs(p[k + 1] - last[k + 1]) + Math.abs(p[k + 2] - last[k + 2]);
        all += d; if (k < p.length / 3) sky += d;
      }
      last = p;
      return [all / (p.length / 4) / 3, sky / (p.length / 12) / 3];
    };
    for (let i = 0; i < 90; i++) await window.__step(${from});
  })()`);
  for (const see of opt("see", "").split(",").filter(Boolean).map(Number)) {
    // (from the same start as the run that found it, so that the match is as old)
    const k = Math.round((see - from) * fps),
      f = (x: string) => `${dir}/${arena}-${see}${x}`;
    await page.evaluate(
      `(async () => { for (let i = 0; i < ${k - 1}; i++) await window.__step(${from} + i / ${fps}); })()`,
    );
    for (const i of [k - 1, k]) {
      const by = await page.evaluate(`window.__step(${from} + ${i} / ${fps})`);
      console.log(`${arena} ${(from + i / fps).toFixed(2)} s: ${by}`);
      await page.screenshot({ path: f(`-${i - k + 1}.png`) });
    }
    execFileSync("magick", [
      f("-0.png"),
      f("-1.png"),
      "(",
      "-clone",
      "0,1",
      "-compose",
      "difference",
      "-composite",
      "-evaluate",
      "multiply",
      "8",
      ")",
      "+append",
      f(".jpg"),
    ]);
    execFileSync("rm", [f("-0.png"), f("-1.png")]);
  }
  if (opt("see", "")) {
    await page.close();
    continue;
  }
  const d: [number, number][] = [];
  const n = Math.round((to - from) * fps);
  const t0 = Date.now();
  for (let i = 0; i < n; i += 300)
    d.push(
      ...((await page.evaluate(
        `(async () => { const o = []; for (let i = ${i}; i < ${Math.min(n, i + 300)}; i++) o.push(await window.__step(${from} + i / ${fps})); return o; })()`,
      )) as [number, number][]),
    );
  await page.close();
  const steps: { at: number; hour: string; by: number; sky: number; round: number }[] = [];
  for (let i = 8; i < d.length - 8; i++) {
    const near = [...d.slice(i - 8, i - 1), ...d.slice(i + 2, i + 9)].map((x) => x[0]).sort((a, b) => a - b);
    const nearSky = [...d.slice(i - 8, i - 1), ...d.slice(i + 2, i + 9)].map((x) => x[1]).sort((a, b) => a - b);
    const by = d[i][0] - near[10],
      sky = d[i][1] - nearSky[10];
    if (by > over || sky > over)
      steps.push({ at: from + i / fps, hour: clockOf(hourAt(0, from + i / fps)), by, sky, round: near[7] });
  }
  steps.sort((a, b) => Math.max(b.by, b.sky) - Math.max(a.by, a.sky));
  bad += steps.length;
  writeFileSync(`${dir}/${arena}.json`, JSON.stringify(d.map((x) => x.map((y) => Number(y.toFixed(2))))));
  const mean = d.reduce((a, x) => a + x[0], 0) / d.length;
  console.log(
    `${arena}: ${d.length} frames (${((Date.now() - t0) / 1000).toFixed(0)} s), ${mean.toFixed(2)} of 255 a frame, the most ${Math.max(...d.map((x) => x[0])).toFixed(2)}; ${steps.length} steps over ${over}`,
  );
  for (const s of steps.slice(0, 12))
    console.log(
      `   ${s.at.toFixed(2)} s ${s.hour}: ${s.by.toFixed(2)} all, ${s.sky.toFixed(2)} top third (round it ${s.round.toFixed(2)})`,
    );
}
await browser.close();
process.exit(bad ? 1 : 0);
