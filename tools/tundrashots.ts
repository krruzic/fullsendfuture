// Tundra polish review: stills from a list of cameras (chase height on every level, looking in / out / up / down)
// into runs/polish/tundra/<tag>/ with a contact sheet.
// Usage: node --experimental-transform-types tools/tundrashots.ts <tag> [name,name...] [--mobile] [--cam=x,y,z,ax,ay,az[,fov]]
import { captureUrl, launchBrowser } from "./lib/capture.ts";
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";

const RB = await captureUrl();
const tag = process.argv[2] ?? "now";
const only = process.argv[3] && !process.argv[3].startsWith("--") ? process.argv[3].split(",") : null;
const hour = process.argv.find((a) => a.startsWith("--hour="))?.slice(7);
const mobile = process.argv.includes("--mobile");
const camArg = process.argv
  .find((a) => a.startsWith("--cam="))
  ?.slice(6)
  .split(",")
  .map(Number);

type Cam = { name: string; p: number[]; at: number[]; fov?: number };
export const CAMS: Cam[] = [
  // map changes 3: the tunnel, the gallery, the river
  { name: "50-tunnelW", p: [-48, 2.8, -58], at: [0, 3, -58] },
  { name: "51-tunnelE", p: [46, 2.8, -50], at: [0, 4, -58] },
  { name: "52-tunnelIn", p: [-9, 2.6, -58], at: [20, 1.8, -57] },
  { name: "53-tunnelMid", p: [3, 2.4, -56], at: [-14, 1.8, -59] },
  { name: "54-galleryW", p: [-34, 2.8, 25], at: [0, 2.5, 23] },
  { name: "55-galleryE", p: [30, 2.8, 27], at: [0, 2.5, 23] },
  { name: "56-riverW", p: [44, -0.4, -4], at: [-90, 0, 0] },
  { name: "57-riverE", p: [-48, -0.4, 4], at: [90, 1, 0] },
  { name: "58-underBridge", p: [-42, -0.4, 2], at: [-70, -1.5, 0] },
  { name: "59-bowl", p: [74, 0, -4], at: [104, -1, 2] },
  { name: "60-bank", p: [-30, 2.6, 30], at: [-60, -2, -4] },
  { name: "61-bridge", p: [60, 2.6, 34], at: [60, 1, -10] },
  { name: "62-jump", p: [0, 16, -72], at: [0, 4, 10] },
  { name: "63-hill", p: [8, 6, -30], at: [0, 3, 30] },
  { name: "64-horn", p: [92, 2.6, 14], at: [116, 4, 50] },
  { name: "65-station", p: [-70, 2.6, 34], at: [-95, 4, 70] },
  { name: "66-air", p: [-70, 60, -84], at: [0, 0, 6], fov: 70 },
  { name: "67-airE", p: [100, 50, 84], at: [10, 0, -10], fov: 70 },
  { name: "68-fieldNE", p: [20, 2.6, 34], at: [90, 2, 60] },
  { name: "70-wallN", p: [-30, 3, 8], at: [-30, 6, 88] },
  { name: "71-wallS", p: [-60, 3, 10], at: [-60, 6, -88] },
  { name: "72-wallClose", p: [-22, 2.6, 66], at: [-42, 4.5, 88] },
  { name: "73-boothUp", p: [-34, 5, -22], at: [-16, 7.4, -36], fov: 50 },
  { name: "69-fieldSE", p: [24, 2.6, -34], at: [90, 0, -60] },
  // tundra2: the walls from across the arena and close up, the jump, bridges, floor
  { name: "80-northFar", p: [-20, 4, -20], at: [-20, 7, 88] },
  { name: "81-southFar", p: [-60, 4, 30], at: [-60, 7, -88] },
  { name: "82-eastFar", p: [40, 4, -30], at: [120, 6, -40] },
  { name: "83-westFar", p: [-50, 4, 0], at: [-120, 6, -6] },
  { name: "84-northClose", p: [-20, 2.8, 70], at: [-52, 5, 88] },
  { name: "85-northEast", p: [30, 2.8, 70], at: [66, 5, 88] },
  { name: "86-southClose", p: [-60, 2.8, -68], at: [-92, 5, -88] },
  { name: "87-southEast", p: [66, 2.8, -66], at: [100, 5, -88] },
  { name: "88-westClose", p: [-104, 2.8, 14], at: [-120, 5, -16] },
  { name: "89-eastClose", p: [104, 2.8, -4], at: [120, 5, -34] },
  { name: "90-cornerSW", p: [-92, 3, -60], at: [-120, 5, -88] },
  { name: "91-tower", p: [-44, 3, -62], at: [-4, 7, -78] },
  { name: "92-towerE", p: [40, 3, -58], at: [6, 7, -78] },
  { name: "93-inrun", p: [-34, 3, -20], at: [0, 3, -44] },
  { name: "94-hill", p: [-36, 3, 56], at: [0, 3, 44] },
  { name: "95-floor", p: [-40, 2.8, 40], at: [-100, 0, 20] },
  { name: "96-floorS", p: [-20, 2.8, -52], at: [-90, 0, -44] },
  { name: "97-rig", p: [54, 3, 56], at: [80, 6, 74] },
  { name: "98-bridgeW", p: [-60, 3, 34], at: [-60, 1, 0] },
  { name: "arch-river", p: [52, -0.2, 3], at: [28, 3, -1], fov: 62 },
  { name: "arch-close", p: [41, 0.6, 6], at: [30, 3.4, 14], fov: 62 },
  { name: "arch-top", p: [30, 10, 30], at: [30, 6, 0], fov: 62 },
  // tundra3: the sheds' roofs
  { name: "roof-northFar", p: [-30, 5, -50], at: [-10, 14, 100], fov: 60 },
  { name: "roof-southFar", p: [20, 5, 50], at: [10, 14, -100], fov: 60 },
  { name: "roof-northLane", p: [-2, 3.4, 58], at: [-70, 13, 96] },
  { name: "roof-southLane", p: [-16, 3.4, -58], at: [-84, 13, -96] },
  { name: "roof-eave", p: [14, 4.5, 76], at: [2, 13.5, 92], fov: 55 },
  { name: "roof-air", p: [-60, 30, 30], at: [10, 14, 104], fov: 60 },
  { name: "99-horn", p: [90, 3, 30], at: [118, 4, 64] },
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
await page.goto(`${RB}/?players=1&arena=tundra${mobile ? "&quality=mobile" : ""}${hour ? `&hour=${hour}` : ""}`);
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
  await page.goto(`${RB}/?players=4&arena=tundra&seed=7&watch${hour ? `&hour=${hour}` : ""}`);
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
