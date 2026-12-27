// Dungeon polish review: stills from where you drive (chase height on the floor, the galleries, the bridge) looking
// along, up and down, into runs/polish/dungeon/<tag>/ with a sheet.
// Usage: node --experimental-transform-types tools/dungeonshots.ts <tag> [name,name] [--mobile]
//   [--cam=x,y,z,atx,aty,atz[,fov]] (one still, cam.jpg) [--out=dir] [--p4] (a 4-player frame, p4.jpg)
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
const VIEWS: Cam[] = [
  { name: "hallS", p: [-20, 2.6, -50], at: [10, 4, 0] },
  { name: "bridge", p: [0, 2.6, -44], at: [0, 4, 0] },
  { name: "chasmLip", p: [18, 2.6, -14], at: [-20, -6, 2], fov: 70 },
  { name: "chasmDown", p: [0, 7.5, -7], at: [3, -30, 1], fov: 75 },
  { name: "chasmAlong", p: [-55, 2.6, -11], at: [30, -2, 0], fov: 70 },
  { name: "colonnadeW", p: [-69, 2.6, -14], at: [-68, 3, 30], fov: 70 },
  { name: "galleryN", p: [-60, 9.6, 49], at: [20, 10, 46], fov: 70 },
  { name: "galleryE", p: [69, 9.6, 36], at: [40, 4, -30], fov: 70 },
  { name: "underGallery", p: [20, 2.6, 30], at: [-10, 4, 56], fov: 70 },
  { name: "up", p: [-24, 2.6, -24], at: [0, 30, 6], fov: 80 },
  { name: "cornerSW", p: [-40, 2.6, -30], at: [-80, 6, -60], fov: 70 },
  { name: "wallS", p: [10, 2.6, -40], at: [14, 5, -60], fov: 70 },
  { name: "northBank", p: [30, 2.6, 34], at: [-20, 3, 8], fov: 70 },
  { name: "beam", p: [-30, 14.6, -40], at: [-30, 10, 10], fov: 70 },
  { name: "rampW", p: [-66, 2.6, -52], at: [-66, 8, -10], fov: 70 },
  { name: "wide", p: [70, 14, -52], at: [-30, 2, 20], fov: 75 },
  // (quality pass 2: the chasm's depths, the bridge and arches close up, the arena-select orbit, a winged car's view)
  { name: "chasmDeep", p: [20, 3, -7], at: [-10, -40, 2], fov: 75 },
  { name: "chasmFall", p: [12, -3, 1], at: [-40, -30, 0], fov: 75 },
  { name: "bridgeSide", p: [15, 2.6, -17], at: [0, 3, -5], fov: 60 },
  { name: "bridgeEnd", p: [-9, 6.5, 13], at: [1, 2, -8], fov: 65 },
  { name: "bridgeBreak", p: [10, 2.5, 3], at: [0, 0.5, -7], fov: 65 },
  { name: "bridgeUnder", p: [-13, 1.8, -19], at: [0, 1.5, -9], fov: 65 },
  { name: "archW", p: [-36, 2.6, -47], at: [-38, 7, -32], fov: 70 },
  { name: "archBroken", p: [22, 2.6, -45], at: [30, 7, -32], fov: 70 },
  { name: "orbitE", p: [49.8, 18, 4.3], at: [0, 0, 0], fov: 50 },
  { name: "orbitN", p: [0, 18, 50], at: [0, 0, 0], fov: 50 },
  // (map changes 3: the main loop's bends, the gallery's ribs, the lip lanes, the boost ramps)
  { name: "loopSE", p: [22, 2.6, -46], at: [66, 2, -8], fov: 70 },
  { name: "loopE", p: [64, 2.6, -26], at: [58, 2, 40], fov: 70 },
  { name: "loopN", p: [44, 2.6, 40], at: [-30, 3, 44], fov: 70 },
  { name: "ribs", p: [-30, 2.2, 45], at: [10, 4.6, 60], fov: 70 },
  { name: "lipS", p: [-54, 2.6, -16], at: [0, 2, -12], fov: 65 },
  { name: "lipN", p: [54, 2.6, 17], at: [0, 2, 12], fov: 65 },
  { name: "boostN", p: [-16, 2.8, -36], at: [-16, 8, 40], fov: 65 },
  { name: "boostS", p: [22, 2.8, 46], at: [22, 6, -30], fov: 65 },
  { name: "chasmEnd", p: [64, 3.4, 22], at: [44, 0, -6], fov: 70 },
  { name: "fly", p: [20, 17, -40], at: [-10, 16, 10], fov: 70 },
];

const browser = await launchBrowser({
  executablePath: "/usr/bin/chromium",
  headless: true,
  args: ["--use-angle=vulkan", "--enable-features=Vulkan", "--ignore-gpu-blocklist", "--enable-gpu-rasterization"],
});
const outArg = process.argv.find((a) => a.startsWith("--out="))?.slice(6);
const out = `${outArg ?? "runs/polish/dungeon"}/${tag}`;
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
await page.goto(`${RB}/?players=1&arena=dungeon${mobile ? "&quality=mobile" : ""}`);
await page.waitForFunction(() => (window as unknown as { rb?: { world?: unknown } }).rb?.world, null, {
  timeout: 60000,
});
await page.evaluate(() => (window as unknown as { rb: { arenaLoaded: Promise<void> } }).rb.arenaLoaded);
await page.evaluate(
  `(() => { const rb = window.rb; rb.clip = true; rb.hud.canvas.style.display = "none"; rb.advance(0.5); })()`,
);
const cams = camArg
  ? [{ name: "cam", p: camArg.slice(0, 3), at: camArg.slice(3, 6), fov: camArg[6] ?? 65 }]
  : VIEWS.filter((v) => !only || only.includes(v.name));
for (const c of cams) {
  await page.evaluate(`(() => {
    const rb = window.rb;
    const cam = rb.cams[0].cam.clone();
    cam.fov = ${c.fov ?? 65}; cam.aspect = 1600 / 900; cam.near = 0.3; cam.far = 2400; cam.updateProjectionMatrix();
    cam.position.set(${c.p.join(",")}); cam.lookAt(${c.at.join(",")}); cam.updateMatrixWorld();
    rb.camera = () => [{ cam, rect: { x: 0, y: 0, w: rb.renderer.width, h: rb.renderer.height }, car: 0 }];
    rb.advance(0.05);
  })()`);
  await page.waitForTimeout(80);
  await page.screenshot({ path: `${out}/${c.name}.jpg`, type: "jpeg", quality: 88 });
}
await page.close();
if (process.argv.includes("--p4")) {
  // a 4-player frame after a few seconds of everybody driving
  const p4 = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  await p4.goto(`${RB}/?players=4&perf&arena=dungeon`);
  await p4.waitForFunction(() => (window as unknown as { rb?: { world?: unknown } }).rb?.world, null, {
    timeout: 60000,
  });
  await p4.evaluate(() => (window as unknown as { rb: { arenaLoaded: Promise<void> } }).rb.arenaLoaded);
  await p4.evaluate(
    `(() => { const rb = window.rb; rb.clip = true; for (let i = 0; i < 80; i++) rb.advance(0.05); })()`,
  );
  await p4.waitForTimeout(120);
  await p4.screenshot({ path: `${out}/p4.jpg`, type: "jpeg", quality: 88 });
  await p4.close();
}
await browser.close();
if (errors.length) console.log("console:\n  " + [...new Set(errors)].slice(0, 8).join("\n  "));
if (!camArg && !only) {
  const names = cams.map((c) => `${out}/${c.name}.jpg`).join(" ");
  execFileSync("bash", ["-c", `montage ${names} -tile 4x -geometry 800x450+2+2 -background '#111' ${out}/sheet.jpg`]);
}
console.log(out);
