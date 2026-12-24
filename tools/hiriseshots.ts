// HIRISE review sheet (dev server on :5230): the orbit, an overview, each level's chase view, looks out over the city
// from the open sides, the corkscrew, the lift ride (a car carried ground -> roof, a frame per level) and a 4-player
// split, into runs/hirise/<tag>/ plus sheet.jpg.
// Usage: node --experimental-transform-types tools/hiriseshots.ts [tag] [--only=name,name]
import { type Page } from "playwright-core";
import { captureUrl, launchBrowser } from "./lib/capture.ts";
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";

/** The capture server of this working tree (tools/lib/capture.ts), not the playtest server. */
const RB = await captureUrl();

const tag = process.argv.slice(2).find((a) => !a.startsWith("--")) ?? "now";
const only = process.argv
  .find((a) => a.startsWith("--only="))
  ?.slice(7)
  .split(",");
const out = `runs/hirise/${tag}`;
mkdirSync(out, { recursive: true });
const browser = await launchBrowser({
  executablePath: "/usr/bin/chromium",
  headless: true,
  args: ["--use-angle=vulkan", "--enable-features=Vulkan", "--ignore-gpu-blocklist", "--enable-gpu-rasterization"],
});
async function open(page: Page, url: string) {
  await page.route("**/@vite/client", async (route) => {
    const res = await route.fetch();
    const body = (await res.text()).replace(
      /new WebSocket\(/g,
      "new (class { constructor() {} addEventListener() {} removeEventListener() {} send() {} close() {} })(",
    );
    await route.fulfill({ response: res, body });
  });
  await page.goto(`${RB}/${url}`);
  await page.waitForFunction(() => (window as unknown as { rb?: { world?: unknown } }).rb?.world, null, {
    timeout: 60000,
  });
  await page.evaluate(() => (window as unknown as { rb: { arenaLoaded: Promise<void> } }).rb.arenaLoaded);
  await page.evaluate(() => ((window as unknown as { rb: { clip: boolean } }).rb.clip = true));
  await page.waitForTimeout(600);
}
const errors: string[] = [];
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
page.on("pageerror", (e) => errors.push(String(e)));
page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
await open(page, "?players=1&arena=hirise");
await page.evaluate(`(() => { const rb = window.rb; rb.hud.canvas.style.display = "none"; rb.advance(0.5); })()`);
type Cam = { name: string; p: number[]; at: number[]; fov?: number };
const cams: Cam[] = [
  { name: "a-orbit", p: [-52, 44, -83], at: [0, 9, 0], fov: 50 },
  { name: "b-orbit2", p: [-128, 40, 12], at: [0, 8, 0], fov: 50 },
  { name: "c-roof", p: [58, 34, -40], at: [-10, 22, 6], fov: 65 },
  { name: "d-atrium", p: [38, 30, 14], at: [6, 6, -2], fov: 70 },
  { name: "e-atrium-up", p: [22, 2.2, -7], at: [4, 22, 3], fov: 80 },
  { name: "f-out-west", p: [-40, 18.6, 22], at: [-220, 4, 8], fov: 62 },
  { name: "g-out-south", p: [12, 27, -28], at: [-8, 12, -110], fov: 65 },
  { name: "h-out-north", p: [-4, 10.6, 26], at: [14, 16, 120], fov: 68 },
  { name: "h2-out-east", p: [36, 18.4, -30], at: [120, 20, -8], fov: 62 },
  { name: "i-down-east", p: [64.6, 27.2, 30], at: [96, -40, 14], fov: 72 },
  { name: "j-helix", p: [-27, 3, -25], at: [-47, 5, -25], fov: 80 },
  { name: "j2-helix-in", p: [-58, 7.6, -17], at: [-36, 9.5, -31], fov: 80 },
  { name: "j3-helix-mouth", p: [-41, 9.8, -25], at: [-24, 9.0, -25], fov: 80 },
  { name: "j3-liftdeck", p: [-1, 9, -9], at: [-1, 0.5, 0.5], fov: 62 },
  { name: "i2-down-west", p: [-65.4, 26.8, 30], at: [-104, -40, 22], fov: 78 },
  { name: "i3-mid", p: [20, 27.5, 30], at: [-160, 20, 200], fov: 55 },
  { name: "k-bay", p: [26, 11.5, -22], at: [17, 7, -44], fov: 70 },
  { name: "l-booth", p: [-17, 2.2, -4], at: [-27, 1.4, -12.5], fov: 55 },
  { name: "m-core", p: [44, 10.2, 26], at: [60, 9.5, 38.5], fov: 55 },
];
const want = (n: string) => !only || only.some((o) => n.includes(o) || o.includes(n));
for (const c of cams) {
  if (!want(c.name)) continue;
  await page.evaluate(`(() => {
    const rb = window.rb;
    const cam = rb.cams[0].cam.clone();
    cam.fov = ${c.fov ?? 60}; cam.aspect = 1920 / 1080; cam.near = 0.5; cam.far = 2400; cam.updateProjectionMatrix();
    cam.position.set(${c.p.join(",")}); cam.lookAt(${c.at.join(",")}); cam.updateMatrixWorld();
    rb.camera = () => [{ cam, rect: { x: 0, y: 0, w: rb.renderer.width, h: rb.renderer.height }, car: 0 }];
    rb.advance(0.05);
  })()`);
  await page.waitForTimeout(80);
  await page.screenshot({ path: `${out}/${c.name}.jpg`, type: "jpeg", quality: 88 });
}
await page.evaluate(`(() => { window.rb.camera = null; window.rb.hud.canvas.style.display = ""; })()`);
const place = (x: number, y: number, z: number, yaw: number, thr: number, secs: number) => `(() => {
  const rb = window.rb, c = rb.world.cars[0];
  c.body.pos = { x: ${x}, y: ${y}, z: ${z} };
  const a = ${yaw} * Math.PI / 360; c.body.q = { x: 0, y: Math.sin(a), z: 0, w: Math.cos(a) };
  c.body.vel = { x: 0, y: 0, z: 0 }; c.body.w = { x: 0, y: 0, z: 0 }; c.safeUntil = 1e9;
  rb.override[0] = { steer: 0, throttle: ${thr}, brake: 0, pitch: 0, handbrake: false, wings: false, fire: false, drop: false };
  rb.advance(${secs});
})()`;
// chase views: each level's aisle, the roof, up a ramp, in the corkscrew
const chase: [string, number, number, number, number][] = [
  ["n-level1", -20, 1.2, 16, 90],
  ["o-level2", 36, 9.2, -24, -90],
  ["p-level3", -20, 17.2, 16, 90],
  ["q-roof", 36, 25.2, -24, -90],
  ["r-ramp", 60, 1.0, -30, 0],
  ["s-helix", -31, 9, -27, 180],
];
for (const [name, x, y, z, yaw] of chase) {
  if (!want(name)) continue;
  await page.evaluate(place(x, y, z, yaw, 0.6, 1.3));
  await page.waitForTimeout(80);
  await page.screenshot({ path: `${out}/${name}.jpg`, type: "jpeg", quality: 88 });
}
// the lift ride: wait for the deck on the ground, drive on from the north, a frame at every level
if (want("lift")) {
  await page.evaluate(`(() => { const rb = window.rb; rb.override[0] = null; rb.world.cars[0].body.pos = { x: 40, y: 1.2, z: 30 };
    for (let i = 0; i < 4000; i++) { const L = rb.world.lifts[0]; if (L.y < 0.6 && L.wait > 2.8) break; rb.advance(1 / 60); } })()`);
  await page.evaluate(place(-1, 1.5, 0.5, 180, 0, 0.6));
  for (let k = 0; k < 4; k++) {
    await page.waitForTimeout(80);
    await page.screenshot({ path: `${out}/t-lift${k}.jpg`, type: "jpeg", quality: 88 });
    await page.evaluate(`(() => { const rb = window.rb; const y0 = rb.world.lifts[0].y;
      for (let i = 0; i < 900; i++) { rb.advance(1 / 60); const L = rb.world.lifts[0]; if (L.y > y0 + 4 && L.wait > 1.2 && L.wait < 2.2) break; } })()`);
  }
  const ride = await page.evaluate(
    `(() => { const rb = window.rb, c = rb.world.cars[0]; return { y: c.body.pos.y, lift: rb.world.lifts[0].y, hp: c.hp }; })()`,
  );
  console.log("lift ride ended", JSON.stringify(ride));
}
await page.close();
if (want("quad")) {
  const p4 = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  p4.on("pageerror", (e) => errors.push(String(e)));
  await open(p4, "?players=4&arena=hirise");
  await p4.evaluate(`(() => {
    const rb = window.rb, base = { steer: 0, throttle: 1, brake: 0, pitch: 0, handbrake: false, wings: false, fire: false, drop: false };
    const at = [[-20, 1.2, 16, 90], [36, 9.2, -24, -90], [-20, 17.2, 16, 90], [36, 25.2, -24, -90]];
    at.forEach(([x, y, z, yaw], i) => { const c = rb.world.cars[i]; c.body.pos = { x, y, z }; const a = yaw * Math.PI / 360;
      c.body.q = { x: 0, y: Math.sin(a), z: 0, w: Math.cos(a) }; c.body.vel = { x: 0, y: 0, z: 0 }; rb.override[i] = { ...base, throttle: 0.7 }; });
    rb.advance(1.4);
  })()`);
  await p4.waitForTimeout(80);
  await p4.screenshot({ path: `${out}/u-quad.jpg`, type: "jpeg", quality: 88 });
  await p4.close();
}
if (errors.length) console.log("console:\n  " + [...new Set(errors)].slice(0, 8).join("\n  "));
execFileSync("bash", ["-c", `montage ${out}/*.jpg -tile 4x -geometry 640x360+3+3 -background '#111' ${out}/sheet.jpg`]);
console.log(`${out}/sheet.jpg`);
await browser.close();
