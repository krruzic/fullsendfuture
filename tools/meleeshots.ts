// Melee polish review stills: fixed cameras at chase height on every level, looking along, up, out and down.
// Usage: node --experimental-transform-types tools/meleeshots.ts <tag> [name,name...] [--mobile] [--t=secs]
//   [--cam=name,x,y,z,atx,aty,atz[,fov]]...  -> runs/polish/melee/<tag>/
import { captureUrl, launchBrowser } from "./lib/capture.ts";
import { mkdirSync } from "node:fs";

const RB = await captureUrl();
const tag = process.argv[2] ?? "now";
const only = process.argv[3] && !process.argv[3].startsWith("--") ? process.argv[3].split(",") : null;
if (only) for (const a of process.argv) if (a.startsWith("--cam=")) only.push(a.slice(6).split(",")[0]);
const mobile = process.argv.includes("--mobile");

type Cam = { name: string; p: number[]; at: number[]; fov?: number };
export const CAMS: Cam[] = [
  { name: "floor-east", p: [-20, 2.6, 30], at: [40, 3, 10] },
  { name: "floor-jet", p: [-30, 2.6, -24], at: [-60, 3, -5] },
  { name: "floor-pool", p: [-40, 3, 16], at: [0, 0, 0] },
  { name: "floor-down", p: [20, 3.2, 30], at: [26, 0, 36], fov: 70 },
  { name: "bays-north", p: [-30, 2.6, 40], at: [-10, 3, 66] },
  { name: "under-mezz", p: [-60, 2.6, 60], at: [40, 3, 62] },
  { name: "wall-west", p: [-70, 2.6, 20], at: [-100, 6, 0] },
  { name: "wall-east", p: [70, 2.6, -20], at: [100, 6, 10] },
  { name: "containers", p: [36, 2.6, -18], at: [60, 3, 4] },
  { name: "crates", p: [-58, 2.6, -30], at: [-70, 1.5, -36] },
  { name: "tanks", p: [78, 2.6, 2], at: [91, 3, 9] },
  { name: "ramp-east", p: [80, 2.6, 16], at: [95, 4, 45] },
  { name: "jet-ramp", p: [-86, 2.6, -22], at: [-66, 2.5, -12] },
  { name: "mezz-along", p: [-70, 8.6, 62], at: [20, 8, 60] },
  { name: "mezz-out", p: [-30, 8.6, 64], at: [10, 4, -20] },
  { name: "gantry", p: [0, 8.6, 46], at: [0, 8, 0] },
  { name: "crane", p: [20, 9, 20], at: [4, 15, 0] },
  { name: "up", p: [-30, 2.6, -20], at: [-10, 40, 0], fov: 80 },
  { name: "column", p: [-30, 2.6, 18], at: [-40, 4, 26] },
  { name: "corner-se", p: [70, 2.6, -40], at: [100, 3, -70] },
  { name: "pool-in", p: [-20, 0.8, 0], at: [20, 0.5, 2] },
  { name: "wing", p: [-74, 5.2, -22], at: [-56, 3.5, -8] },
];

// --cam=name,x,y,z,atx,aty,atz[,fov] (repeatable): extra stills
for (const a of process.argv.filter((a) => a.startsWith("--cam="))) {
  const [name, ...v] = a.slice(6).split(",");
  const n = v.map(Number);
  CAMS.push({ name, p: n.slice(0, 3), at: n.slice(3, 6), fov: n[6] });
}
const browser = await launchBrowser({
  executablePath: "/usr/bin/chromium",
  headless: true,
  args: ["--use-angle=vulkan", "--enable-features=Vulkan", "--ignore-gpu-blocklist", "--enable-gpu-rasterization"],
});
const out = `runs/polish/melee/${tag}`;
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
await page.goto(`${RB}/?players=1&arena=melee${mobile ? "&quality=mobile" : ""}`);
await page.waitForFunction(() => (window as unknown as { rb?: { world?: unknown } }).rb?.world, null, {
  timeout: 60000,
});
await page.evaluate(() => (window as unknown as { rb: { arenaLoaded: Promise<void> } }).rb.arenaLoaded);
await page.evaluate(() => ((window as unknown as { rb: { clip: boolean } }).rb.clip = true));
// --t=secs: let the match run on first (CPU cars move)
const t0 = Number(process.argv.find((a) => a.startsWith("--t="))?.slice(4) ?? 0.5);
await page.evaluate(`(() => { const rb = window.rb; rb.hud.canvas.style.display = "none"; rb.advance(${t0}); })()`);
for (const c of CAMS) {
  if (only && !only.includes(c.name)) continue;
  await page.evaluate(`(() => {
    const rb = window.rb;
    const cam = rb.cams[0].cam.clone();
    cam.fov = ${c.fov ?? 62}; cam.aspect = 1600 / 900; cam.near = 0.3; cam.far = 2400; cam.updateProjectionMatrix();
    cam.position.set(${c.p.join(",")}); cam.lookAt(${c.at.join(",")}); cam.updateMatrixWorld();
    rb.camera = () => [{ cam, rect: { x: 0, y: 0, w: rb.renderer.width, h: rb.renderer.height }, car: 0 }];
    rb.advance(0.05);
  })()`);
  await page.waitForTimeout(80);
  await page.screenshot({ path: `${out}/${c.name}.jpg`, type: "jpeg", quality: 88 });
}
if (errors.length) console.log("errors:", errors.slice(0, 5).join("\n"));
await browser.close();
console.log(out);
process.exit(0);
