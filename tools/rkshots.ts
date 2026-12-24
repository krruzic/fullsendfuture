// Polish review stills for one arena: free cameras given as name:x,y,z,atx,aty,atz[,fov] arguments (or the built-in
// Road Kill tour), shot from this tree's capture server into runs/polish/<arena>/<tag>/.
// Usage: node --experimental-transform-types tools/rkshots.ts <tag> [--arena=roadkill] [--mobile] [--split] [name:x,y,z,ax,ay,az[,fov] ...]
import { captureUrl, launchBrowser } from "./lib/capture.ts";
import { mkdirSync } from "node:fs";

const RB = await captureUrl();
const tag = process.argv[2] ?? "now";
const arena = process.argv.find((a) => a.startsWith("--arena="))?.slice(8) ?? "roadkill";
const mobile = process.argv.includes("--mobile");
type Cam = { name: string; v: number[] };
const TOUR: Cam[] = [
  { name: "lotNW", v: [-80, 2.6, 20, -40, 4, 50, 65] },
  { name: "gas", v: [-40, 2.6, 18, -40, 4, 50, 65] },
  { name: "gasClose", v: [-40, 2.2, 50, -40, 3, 66, 65] },
  { name: "whNE", v: [20, 2.6, 20, 50, 5, 50, 65] },
  { name: "alley", v: [53, 2.6, 20, 53, 4, 60, 65] },
  { name: "depot", v: [10, 2.6, -20, 44, 3, -44, 65] },
  { name: "tanker", v: [20, 2.2, -14, 34, 2, -24, 65] },
  { name: "whSW", v: [-15, 2.6, -20, -46, 5, -50, 65] },
  { name: "site", v: [-30, 2.6, 25, 0, 6, 39, 65] },
  { name: "underFly", v: [0, 2.6, -90, 0, 8, -20, 70] },
  { name: "underVia", v: [-70, 2.6, 0, 20, 5, 0, 70] },
  { name: "viaduct", v: [-80, 10.6, 0, 20, 10, 0, 65] },
  { name: "flyover", v: [0, 16.6, -90, 0, 15, 20, 65] },
  { name: "flyGap", v: [0, 16.6, 10, 6, 14, 60, 65] },
  { name: "stripE", v: [70, 2.6, -40, 115, 5, -82, 65] },
  { name: "stripN", v: [60, 2.6, 80, 110, 5, 114, 65] },
  { name: "wallW", v: [-70, 2.6, 0, -124, 8, 10, 70] },
  { name: "rampFoot", v: [-80, 2.6, 100, -20, 6, 116, 65] },
  { name: "outE", v: [0, 16.6, 0, 300, 30, 20, 60] },
  { name: "outN", v: [0, 16.6, -40, 20, 30, 300, 60] },
  { name: "outW", v: [0, 10.6, 0, -300, 30, -40, 60] },
  { name: "outS", v: [30, 2.6, 40, 60, 40, -300, 65] },
  { name: "up", v: [-30, 2.6, -30, 0, 60, 10, 80] },
  { name: "down", v: [0, 16.6, 30, 0, 0, 40, 75] },
  { name: "floor", v: [-70, 2.6, -70, -40, 0, -100, 60] },
  { name: "roof", v: [-46, 12.6, -62, -30, 11, -30, 65] },
  { name: "wreck", v: [-80, 2.2, 22, -85, 0.8, 31, 60] },
  { name: "cont", v: [-70, 2.6, 50, -80, 2.5, 62, 60] },
];
const extra = process.argv
  .slice(3)
  .filter((a) => /^\w+:/.test(a))
  .map((a) => ({ name: a.split(":")[0], v: a.split(":")[1].split(",").map(Number) }));
const cams = extra.length ? extra : TOUR;
const browser = await launchBrowser({
  executablePath: "/usr/bin/chromium",
  headless: true,
  args: ["--use-angle=vulkan", "--enable-features=Vulkan", "--ignore-gpu-blocklist", "--enable-gpu-rasterization"],
});
const out = `runs/polish/${arena}/${tag}`;
mkdirSync(out, { recursive: true });
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
const errors: string[] = [];
page.on("pageerror", (e) => errors.push(String(e)));
page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
await page.route("**/@vite/client", async (route) => {
  const res = await route.fetch();
  const body = (await res.text()).replace(
    /new WebSocket\(/g,
    "new (class { constructor() {} addEventListener() {} removeEventListener() {} send() {} close() {} })(",
  );
  await route.fulfill({ response: res, body });
});
await page.goto(`${RB}/?players=1&arena=${arena}${mobile ? "&quality=mobile&envlite" : ""}`);
await page.waitForFunction(() => (window as unknown as { rb?: { world?: unknown } }).rb?.world, null, {
  timeout: 90000,
});
await page.evaluate(() => (window as unknown as { rb: { arenaLoaded: Promise<void> } }).rb.arenaLoaded);
await page.evaluate(
  `(() => { const rb = window.rb; rb.clip = true; rb.hud.canvas.style.display = "none"; rb.advance(0.5); })()`,
);
for (const c of cams) {
  const [x, y, z, ax, ay, az, fov] = c.v;
  await page.evaluate(`(() => {
    const rb = window.rb;
    const cam = rb.cams[0].cam.clone();
    cam.fov = ${fov ?? 65}; cam.aspect = 1600 / 900; cam.near = 0.3; cam.far = 2400; cam.updateProjectionMatrix();
    cam.position.set(${x},${y},${z}); cam.lookAt(${ax},${ay},${az}); cam.updateMatrixWorld();
    rb.camera = () => [{ cam, rect: { x: 0, y: 0, w: rb.renderer.width, h: rb.renderer.height }, car: 0 }];
    rb.advance(0.05);
  })()`);
  await page.waitForTimeout(80);
  await page.screenshot({ path: `${out}/${c.name}.jpg`, type: "jpeg", quality: 85 });
}
// --split: the real 4-player screen from the spawns after 2.5 s flat out, then the frame rate over 4 s live
if (process.argv.includes("--split")) {
  const p4 = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  await p4.goto(`${RB}/?players=4&perf&arena=${arena}`);
  await p4.waitForFunction(() => (window as unknown as { rb?: { world?: unknown } }).rb?.world, null, {
    timeout: 90000,
  });
  await p4.evaluate(() => (window as unknown as { rb: { arenaLoaded: Promise<void> } }).rb.arenaLoaded);
  await p4.evaluate(`(() => {
    const rb = window.rb; rb.clip = true;
    const base = { steer: 0, throttle: 1, brake: 0, pitch: 0, handbrake: false, wings: false, fire: false, drop: false };
    [0.1, -0.2, 0.3, 0].forEach((s, i) => (rb.override[i] = { ...base, steer: s }));
    rb.advance(2.5);
  })()`);
  await p4.waitForTimeout(150);
  await p4.screenshot({ path: `${out}/split4.jpg`, type: "jpeg", quality: 85 });
  await p4.evaluate(() => ((window as unknown as { rb: { clip: boolean } }).rb.clip = false));
  await p4.waitForTimeout(4000);
  console.log(
    "perf",
    JSON.stringify(await p4.evaluate(() => (window as unknown as { rbPerf?: unknown }).rbPerf ?? null)),
  );
}
await browser.close();
if (errors.length) console.log("console:\n  " + [...new Set(errors)].slice(0, 8).join("\n  "));
console.log(out);
