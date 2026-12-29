// Atomic's ooze (src/view/ooze.ts) in pictures, by day and at night: from above, from the chase camera, a car crossing
// (chase and side), just out of it, coming down in it, four views.
//   node --experimental-transform-types tools/oozeshots.ts [--dir=runs/ooze] [--quality=high] [--hours=12.5,0.5] [name,name]
import { mkdirSync } from "node:fs";
import { captureUrl, launchBrowser } from "./lib/capture.ts";

const argv = process.argv.slice(2);
const opt = (k: string, d: string) => argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const only = argv.find((a) => !a.startsWith("--"))?.split(",");
const dir = opt("dir", "runs/ooze"),
  hours = opt("hours", "12.5,0.5").split(",").map(Number),
  quality = opt("quality", "high");
mkdirSync(dir, { recursive: true });
const base = await captureUrl();
const browser = await launchBrowser();
const errors = new Set<string>();
const X = 55.15,
  Z = -55.15;
/** Name; speed, height, metres before the pool's middle at the start; seconds; the camera: chase, or place and target
 * from the car ("car") or the pool ("pool"). */
type Shot = [string, number, number, number, number, null | ["car" | "pool", number[], number[]]];
const SHOTS: Shot[] = [
  ["above", 0, 0, 40, 0.2, ["pool", [1, 13, 15], [0, 0, 0]]],
  ["near", 0, 0, 40, 0.2, ["pool", [-8.5, 1.7, 5], [2, 0, -2]]],
  ["chase", 14, 0, 26, 0.35, null],
  ["cross", 22, 0, 17, 0.95, null],
  ["cross-side", 22, 0, 17, 0.92, ["car", [2.5, 2.6, 8.5], [-2, 0.3, 0]]],
  ["wake", 22, 0, 17, 1.35, ["pool", [2, 7, 13], [1, 0, 0]]],
  ["out", 22, 0, 12, 1.25, null],
  ["out-side", 22, 0, 12, 1.25, ["car", [-4.5, 1.8, 6], [0.2, 0.2, 0]]],
  ["land", 9, 5, 9, 1.12, ["pool", [1, 3.2, 12], [0, 0.6, 0]]],
];
const open = async (players: number, w: number, h: number) => {
  const page = await browser.newPage({ viewport: { width: w, height: h } });
  page.on("pageerror", (e) => errors.add(String(e)));
  page.on("console", (m) => (m.type() === "error" || /GL_|WebGL/.test(m.text())) && errors.add(m.text().slice(0, 900)));
  await page.goto(`${base}/?players=${players}&field=4&arena=atomic&quality=${quality}`);
  await page.waitForFunction("window.rb?.world", null, { timeout: 120000 });
  await page.evaluate("window.rb.arenaLoaded");
  await page.evaluate(`(() => { const rb = window.rb; rb.clip = true;
    const idle = { steer: 0, throttle: 0, brake: 0, pitch: 0, handbrake: false, wings: false, fire: false, drop: false };
    rb.cmd = (i, o) => (rb.override[i] = { ...idle, ...o });
    rb.world.cars.forEach((_, i) => rb.cmd(i, {}));
    // (a frame drawn for every tick: the effects' buffers are sent as they are written)
    rb.go = async (secs) => { for (let t = 0; t < secs; t += rb.world.dt) { rb.advance(rb.world.dt); await new Promise(requestAnimationFrame); } };
    rb.put = (i, x, z, deg, v, up) => { const c = rb.world.cars[i], b = c.body, h = (deg * Math.PI) / 180; c.hp = 100;
      Object.assign(b.pos, { x, y: 0.62 + up, z }); Object.assign(b.w, { x: 0, y: 0, z: 0 });
      Object.assign(b.q, { x: 0, y: Math.sin(h / 2), z: 0, w: Math.cos(h / 2) });
      Object.assign(b.vel, { x: Math.sin(h) * v, y: 0, z: Math.cos(h) * v }); }; })()`);
  return page;
};
const settle = (h: number) => `(async () => { const rb = window.rb, raf = () => new Promise(requestAnimationFrame);
  if (rb.day) rb.day.hold = ${h}; for (let i = 0; i < 8; i++) { rb.advance(0.02); await raf(); } })()`;
const page = await open(1, 1280, 720);
for (const h of hours)
  for (const [name, v, up, from, secs, cam] of SHOTS) {
    if (only && !only.includes(name)) continue;
    await page.evaluate(
      `(() => { const rb = window.rb; rb.camera = null; rb.put(0, ${X - from}, ${Z}, 90, 0, 0); rb.advance(6); })()`,
    );
    await page.evaluate(settle(h));
    await page.evaluate(`(async () => { const rb = window.rb; rb.put(0, ${X - from}, ${Z}, 90, ${v}, ${up});
      rb.cmd(0, { throttle: ${v ? 0.55 : 0} }); await rb.go(${secs}); rb.cmd(0, {});
      rb.hud.canvas.style.display = ${name === "out" ? '""' : '"none"'}; })()`);
    if (cam)
      await page.evaluate(`(() => { const rb = window.rb, b = rb.world.cars[0].body.pos, cam = rb.cams[0].cam.clone();
        const o = ${cam[0] === "car" ? "[b.x, b.y, b.z]" : `[${X}, 0, ${Z}]`}, p = ${JSON.stringify(cam[1])}, t = ${JSON.stringify(cam[2])};
        cam.fov = 55; cam.aspect = 16 / 9; cam.updateProjectionMatrix();
        cam.position.set(o[0] + p[0], o[1] + p[1], o[2] + p[2]); cam.lookAt(o[0] + t[0], o[1] + t[1], o[2] + t[2]); cam.updateMatrixWorld();
        rb.camera = () => [{ cam, rect: { x: 0, y: 0, w: rb.renderer.width, h: rb.renderer.height }, car: 0 }]; })()`);
    await page.waitForTimeout(200);
    await page.screenshot({
      path: `${dir}/${name}-${h > 6 && h < 18 ? "day" : "night"}.jpg`,
      type: "jpeg",
      quality: 90,
    });
  }
await page.close();
if (!only || only.includes("four")) {
  const page = await open(4, 1920, 1080);
  for (const h of hours) {
    await page.evaluate(settle(h));
    await page.evaluate(`(async () => { const rb = window.rb;
      rb.put(0, ${X - 17}, ${Z}, 90, 22, 0); rb.put(1, ${X + 3}, ${Z + 24}, 180, 20, 0);
      rb.put(2, ${-X - 3}, ${-Z - 26}, 0, 20, 0); rb.put(3, ${-X + 14}, ${-Z - 1}, 270, 20, 0);
      [0, 1, 2, 3].forEach((i) => rb.cmd(i, { throttle: 0.6 })); await rb.go(1.05); })()`);
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${dir}/four-${h > 6 && h < 18 ? "day" : "night"}.jpg`, type: "jpeg", quality: 90 });
  }
  await page.close();
}
await browser.close();
if (errors.size) console.log("console:\n  " + [...errors].slice(0, 6).join("\n  "));
