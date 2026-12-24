// Tundra polish review: stills from a list of cameras (chase height on every level, looking in / out / up / down)
// into runs/polish/tundra/<tag>/ with a contact sheet.
// Usage: node --experimental-transform-types tools/tundrashots.ts <tag> [name,name...] [--mobile] [--cam=x,y,z,ax,ay,az[,fov]]
import { captureUrl, launchBrowser } from "./lib/capture.ts";
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";

const RB = await captureUrl();
const tag = process.argv[2] ?? "now";
const only = process.argv[3] && !process.argv[3].startsWith("--") ? process.argv[3].split(",") : null;
const mobile = process.argv.includes("--mobile");
const camArg = process.argv
  .find((a) => a.startsWith("--cam="))
  ?.slice(6)
  .split(",")
  .map(Number);

type Cam = { name: string; p: number[]; at: number[]; fov?: number };
export const CAMS: Cam[] = [
  { name: "01-floorN", p: [-20, 2.6, -50], at: [10, 6, 80] },
  { name: "02-floorS", p: [30, 2.6, 60], at: [0, 8, -80] },
  { name: "03-riverW", p: [20, -1.2, 0], at: [-90, 0, 0] },
  { name: "04-riverE", p: [-40, -1.2, 2], at: [90, 1, 0] },
  { name: "05-bank", p: [-45, 2.6, 16], at: [-70, -2, -6] },
  { name: "06-bridge", p: [-60, 2.6, 22], at: [-60, 0, -20] },
  { name: "07-station", p: [-70, 2.6, 40], at: [-100, 4, 58] },
  { name: "08-container", p: [-88, 2.4, 40], at: [-101, 2, 45] },
  { name: "09-barriers", p: [-60, 2.6, -28], at: [-78, 0.5, -15] },
  { name: "10-tower", p: [-30, 2.6, -40], at: [0, 9, -70] },
  { name: "11-towertop", p: [4, 14.6, -74], at: [0, 6, 20] },
  { name: "12-inrun", p: [0, 4, -8], at: [0, 9, -60] },
  { name: "13-arch", p: [40, 2.6, -24], at: [22, 6, 0] },
  { name: "14-lakeSE", p: [36, 2.6, -30], at: [80, 2, -46] },
  { name: "15-qpipe", p: [80, 2.6, 30], at: [118, 6, 55] },
  { name: "16-wallN", p: [20, 2.6, 60], at: [40, 9, 82] },
  { name: "17-wallclose", p: [-10, 2.6, 72], at: [-30, 4, 82] },
  { name: "18-upN", p: [0, 2.6, 40], at: [0, 40, 90], fov: 75 },
  { name: "19-up", p: [-30, 2.6, -20], at: [0, 80, 10], fov: 80 },
  { name: "20-outW", p: [-80, 12, 0], at: [-300, 30, 20] },
  { name: "21-outE", p: [80, 12, 0], at: [300, 10, -20] },
  { name: "22-hilltop", p: [0, 8, 56], at: [-40, 0, -30] },
  { name: "23-basinW", p: [-95, -1.2, 0], at: [-124, 3, 6] },
  { name: "24-booth", p: [-30, 2.6, -44], at: [-16, 6, -30] },
  { name: "25-air", p: [0, 30, -20], at: [0, 0, 30], fov: 70 },
  { name: "26-airNW", p: [-40, 22, 10], at: [-110, 0, 60] },
  { name: "27-pines", p: [-12, 2.6, 30], at: [-25, 5, 22] },
  { name: "28-floorclose", p: [50, 2.2, 30], at: [70, 0, 44] },
  // quality pass 2: the yard
  { name: "30-rig", p: [56, 2.6, 48], at: [78, 8, 64] },
  { name: "31-pipe", p: [64, 2.6, 12], at: [78, 1, 36] },
  { name: "32-catNE", p: [104, 2.4, 28], at: [93, 1.5, 42] },
  { name: "33-train", p: [-74, 2.6, -40], at: [-92, 1, -52] },
  { name: "34-tanks", p: [-40, 2.6, 64], at: [-55, 2, 78] },
  { name: "35-driftW", p: [-34, 2.6, 20], at: [-19, 0.5, 44] },
  { name: "36-iceSE", p: [78, 2.6, -58], at: [91, 1, -70] },
  { name: "37-prow", p: [-26, -1.2, -2], at: [0, 0, 6] },
  { name: "38-fieldSW", p: [-30, 2.6, -30], at: [-90, 0, -60] },
  { name: "39-lakeAir", p: [-60, 40, 6], at: [-60, 0, 45] },
  { name: "41-fieldNE", p: [20, 2.6, 24], at: [90, 2, 56] },
  { name: "42-underRig", p: [78, 2.2, 50], at: [78, 4, 66], fov: 75 },
];

const browser = await launchBrowser({
  executablePath: "/usr/bin/chromium",
  headless: true,
  args: ["--use-angle=vulkan", "--enable-features=Vulkan", "--ignore-gpu-blocklist", "--enable-gpu-rasterization"],
});
const out = (process.argv.find((a) => a.startsWith("--out="))?.slice(6) ?? "runs/polish/tundra") + `/${tag}`;
const split = process.argv.includes("--split");
mkdirSync(out, { recursive: true });
const errors: string[] = [];
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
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
await page.goto(`${RB}/?players=1&arena=tundra${mobile ? "&quality=mobile" : ""}`);
await page.waitForFunction(() => (window as unknown as { rb?: { world?: unknown } }).rb?.world, null, {
  timeout: 90000,
});
await page.evaluate(() => (window as unknown as { rb: { arenaLoaded: Promise<void> } }).rb.arenaLoaded);
await page.evaluate(() => ((window as unknown as { rb: { clip: boolean } }).rb.clip = true));
await page.evaluate(`(() => { const rb = window.rb; rb.hud.canvas.style.display = "none"; rb.advance(0.5); })()`);
const cams = camArg
  ? [{ name: "cam", p: camArg.slice(0, 3), at: camArg.slice(3, 6), fov: camArg[6] ?? 62 }]
  : CAMS.filter((c) => !only || only.some((o) => c.name.includes(o)));
for (const c of cams) {
  await page.evaluate(`(() => {
    const rb = window.rb;
    const cam = rb.cams[0].cam.clone();
    cam.fov = ${c.fov ?? 62}; cam.aspect = 1600 / 900; cam.near = 0.5; cam.far = 2400; cam.updateProjectionMatrix();
    cam.position.set(${c.p.join(",")}); cam.lookAt(${c.at.join(",")}); cam.updateMatrixWorld();
    rb.camera = () => [{ cam, rect: { x: 0, y: 0, w: rb.renderer.width, h: rb.renderer.height }, car: 0 }];
    rb.advance(0.05);
  })()`);
  await page.waitForTimeout(80);
  await page.screenshot({ path: `${out}/${c.name}.jpg`, type: "jpeg", quality: 88 });
}
if (split) {
  // the 4-player frame: CPU drivers from a fixed seed, 8 s in
  await page.goto(`${RB}/?players=4&arena=tundra&seed=7&watch`);
  await page.waitForFunction(() => (window as unknown as { rb?: { world?: unknown } }).rb?.world, null, {
    timeout: 90000,
  });
  await page.evaluate(() => (window as unknown as { rb: { arenaLoaded: Promise<void> } }).rb.arenaLoaded);
  await page.evaluate(() => ((window as unknown as { rb: { clip: boolean } }).rb.clip = true));
  await page.evaluate(`(() => { const rb = window.rb; for (let i = 0; i < 160; i++) rb.advance(0.05); })()`);
  await page.waitForTimeout(120);
  await page.screenshot({ path: `${out}/40-split4.jpg`, type: "jpeg", quality: 88 });
}
await browser.close();
if (errors.length) console.log("console:\n  " + [...new Set(errors)].slice(0, 8).join("\n  "));
if (!camArg && !only) {
  const names = cams.map((c) => `${out}/${c.name}.jpg`).join(" ");
  execFileSync("bash", ["-c", `montage ${names} -tile 4x -geometry 640x360+2+2 -background '#111' ${out}/sheet.jpg`]);
}
console.log(out);
