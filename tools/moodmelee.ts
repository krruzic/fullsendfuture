// Melee lighting-mood review stills (docs/handoff/mood-melee.md): fixed cameras on the floor, under and on the
// mezzanines, up at the roof, plus a 4-player frame, into runs/mood/melee/<tag>/ with a contact sheet.
// Usage: node --experimental-transform-types tools/moodmelee.ts <tag> [name,name...] [--mobile] [--no4]
//   node --experimental-transform-types tools/moodmelee.ts sheet <before> <after>  -> runs/mood/melee/sheet.jpg
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";

const tag = process.argv[2] ?? "now";
type Cam = { name: string; p: number[]; at: number[]; fov?: number };
const CAMS: Cam[] = [
  { name: "hall", p: [-92, 9, -60], at: [30, 3, 30], fov: 68 },
  { name: "floor-east", p: [-20, 2.6, 30], at: [60, 5, 4] },
  { name: "floor-jet", p: [-24, 2.6, -30], at: [-60, 4, -5] },
  { name: "pool", p: [-44, 3, 18], at: [0, 2, 0] },
  { name: "under-mezz", p: [-60, 2.6, 56], at: [40, 2.5, 62] },
  { name: "bays", p: [-30, 2.6, 34], at: [-6, 3, 66] },
  { name: "mezz-out", p: [-30, 8.6, 64], at: [10, 4, -20] },
  { name: "containers", p: [30, 2.6, -22], at: [60, 4, 4] },
  { name: "wall-west", p: [-50, 2.6, 24], at: [-100, 10, 0] },
  { name: "up", p: [-30, 2.6, -20], at: [-10, 40, 0], fov: 80 },
  { name: "corner", p: [70, 2.6, -36], at: [100, 4, -70] },
  // (plan view with the roof hidden: where the light falls)
  { name: "top", p: [0, 150, 1], at: [0, 0, 0], fov: 56 },
];
const SHEET = ["hall", "floor-east", "floor-jet", "pool", "under-mezz", "mezz-out", "wall-west", "up", "quad"];

if (tag === "sheet") {
  const [a, b] = [process.argv[3], process.argv[4]];
  const dir = "runs/mood/melee";
  const rows = SHEET.map((n) => `${dir}/${a}/${n}.jpg ${dir}/${b}/${n}.jpg`).join(" ");
  execFileSync("bash", [
    "-c",
    `montage ${rows} -tile 2x -geometry 800x450+3+3 -background '#111' -quality 86 ${dir}/sheet.jpg`,
  ]);
  console.log(`${dir}/sheet.jpg`);
  process.exit(0);
}

const { captureUrl, launchBrowser } = await import("./lib/capture.ts");
const RB = await captureUrl();
const only = process.argv[3] && !process.argv[3].startsWith("--") ? process.argv[3].split(",") : null;
const mobile = process.argv.includes("--mobile");
const browser = await launchBrowser({
  executablePath: "/usr/bin/chromium",
  headless: true,
  args: ["--use-angle=vulkan", "--enable-features=Vulkan", "--ignore-gpu-blocklist", "--enable-gpu-rasterization"],
});
const out = `runs/mood/melee/${tag}`;
mkdirSync(out, { recursive: true });
const errors: string[] = [];
async function open(w: number, h: number, url: string) {
  const page = await browser.newPage({ viewport: { width: w, height: h } });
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
  await page.goto(`${RB}/${url}`);
  await page.waitForFunction(() => (window as unknown as { rb?: { world?: unknown } }).rb?.world, null, {
    timeout: 60000,
  });
  await page.evaluate(() => (window as unknown as { rb: { arenaLoaded: Promise<void> } }).rb.arenaLoaded);
  await page.evaluate(() => ((window as unknown as { rb: { clip: boolean } }).rb.clip = true));
  return page;
}
const page = await open(1600, 900, `?players=1&arena=melee${mobile ? "&quality=mobile" : ""}`);
await page.evaluate(`(() => { const rb = window.rb; rb.hud.canvas.style.display = "none"; rb.advance(0.5); })()`);
for (const c of CAMS) {
  if (only && !only.includes(c.name)) continue;
  await page.evaluate(`(() => {
    const rb = window.rb;
    rb.renderer.scene.traverse((o) => { if (o.userData.env || o.userData.air) o.visible = ${c.name !== "top"}; });
    const cam = rb.cams[0].cam.clone();
    cam.fov = ${c.fov ?? 62}; cam.aspect = 1600 / 900; cam.near = 0.3; cam.far = 2400; cam.updateProjectionMatrix();
    cam.position.set(${c.p.join(",")}); cam.lookAt(${c.at.join(",")}); cam.updateMatrixWorld();
    rb.camera = () => [{ cam, rect: { x: 0, y: 0, w: rb.renderer.width, h: rb.renderer.height }, car: 0 }];
    rb.advance(0.05);
  })()`);
  await page.waitForTimeout(80);
  await page.screenshot({ path: `${out}/${c.name}.jpg`, type: "jpeg", quality: 88 });
}
await page.close();
if (!process.argv.includes("--no4") && (!only || only.includes("quad"))) {
  const p4 = await open(1600, 900, `?players=4&arena=melee`);
  await p4.evaluate(`(() => {
    const rb = window.rb, base = { steer: 0, throttle: 1, brake: 0, pitch: 0, handbrake: false, wings: false, fire: false, drop: false };
    [0.1, -0.2, 0.3, 0].forEach((s, i) => (rb.override[i] = { ...base, steer: s }));
    rb.advance(2.5);
  })()`);
  await p4.waitForTimeout(80);
  await p4.screenshot({ path: `${out}/quad.jpg`, type: "jpeg", quality: 88 });
  await p4.close();
}
if (errors.length) console.log("errors:", [...new Set(errors)].slice(0, 5).join("\n"));
await browser.close();
const names = [...CAMS.map((c) => c.name), ...(process.argv.includes("--no4") ? [] : ["quad"])]
  .map((n) => `${out}/${n}.jpg`)
  .join(" ");
if (!only)
  execFileSync("bash", ["-c", `montage ${names} -tile 4x -geometry 640x360+2+2 -background '#111' ${out}/all.jpg`]);
console.log(out);
process.exit(0);
