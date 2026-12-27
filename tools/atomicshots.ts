// Polish review stills of Atomic: named free-camera views from where a player can be (rim, bridges, apex, pads,
// over the shaft, looking out / up / down). Usage: node --experimental-transform-types tools/atomicshots.ts <tag>
//   [name,name...] [--mobile] [--arena=atomic]  -> runs/polish/atomic/<tag>/<name>.jpg + sheet.jpg
import { captureUrl, launchBrowser } from "./lib/capture.ts";
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";

const RB = await captureUrl();
const tag = process.argv[2] ?? "now";
const only = process.argv[3] && !process.argv[3].startsWith("--") ? process.argv[3].split(",") : null;
const mobile = process.argv.includes("--mobile");

type Cam = { name: string; p: number[]; at: number[]; fov?: number };
const CAMS: Cam[] = [
  { name: "rimN", p: [0, 2.2, 70], at: [0, 4, 0], fov: 70 },
  { name: "rimOutE", p: [40, 2.2, 10], at: [120, 14, 30], fov: 70 },
  { name: "rimOutN", p: [10, 2.2, 50], at: [-30, 20, 130], fov: 70 },
  { name: "rimOutW", p: [-50, 2.2, -10], at: [-130, 16, -60], fov: 70 },
  { name: "rimOutS", p: [-10, 2.2, -50], at: [20, 18, -130], fov: 70 },
  { name: "wallNear", p: [60, 2.2, 80], at: [85, 5, 110], fov: 70 },
  { name: "floorDown", p: [50, 4, 30], at: [58, 0, 42], fov: 70 },
  { name: "pitEdge", p: [30, 3, 12], at: [0, -6, 0], fov: 70 },
  { name: "pitDown", p: [14, 12, 6], at: [6, -40, 0], fov: 75 },
  { name: "apexOut", p: [0, 13, -4], at: [60, 8, 60], fov: 70 },
  { name: "apexUp", p: [0, 12, 0], at: [-40, 60, 60], fov: 80 },
  { name: "bridge", p: [0, 12.5, 40], at: [0, 10, 0], fov: 70 },
  { name: "underBridge", p: [10, 2.2, 36], at: [-20, 5, 24], fov: 70 },
  { name: "pad", p: [58, 11, 58], at: [0, 6, 0], fov: 70 },
  { name: "padOut", p: [40, 11, 40], at: [110, 20, 110], fov: 70 },
  { name: "tower", p: [50, 2.2, 50], at: [69, 14, 69], fov: 70 },
  { name: "tanks", p: [-45, 2.2, 55], at: [-66, 5, 66], fov: 70 },
  { name: "spill", p: [-45, 3, 45], at: [-55, 0, 55], fov: 70 },
  { name: "kicker", p: [70, 2.5, 20], at: [84, 2, 40], fov: 70 },
  { name: "airN", p: [0, 22, -30], at: [0, 26, 200], fov: 65 },
  { name: "airW", p: [30, 22, 0], at: [-200, 30, -60], fov: 65 },
  { name: "airS", p: [0, 22, 30], at: [30, 26, -200], fov: 65 },
  { name: "airE", p: [-30, 22, 0], at: [200, 26, 0], fov: 65 },
  { name: "airDownOut", p: [90, 26, 30], at: [170, 0, 70], fov: 65 },
  { name: "up", p: [-40, 2.2, -40], at: [0, 70, 20], fov: 80 },
  { name: "paintCore", p: [40, 5, 34], at: [22, 0, 22], fov: 70 },
  { name: "paintBay", p: [28, 4, 78], at: [40, 0, 97], fov: 70 },
  { name: "wallText", p: [20, 3, 90], at: [28, 4.5, 112], fov: 70 },
  { name: "rampFoot", p: [0, 5, 76], at: [0, 0, 60], fov: 70 },
  { name: "padFloor", p: [36, 5, 36], at: [48, 0, 48], fov: 70 },
  { name: "shaftIn", p: [12, 4, 10], at: [-16, -22, -10], fov: 75 },
  { name: "tankFloor", p: [-50, 6, 50], at: [-62, 0, 62], fov: 70 },
  { name: "poolNear", p: [12, -28, 9], at: [-6, -42, -4], fov: 75 },
  { name: "poolA", p: [12, -12, 9], at: [-2, -42, -1], fov: 75 },
  { name: "poolB", p: [13, -2, 9], at: [-2, -42, -1], fov: 75 },
  { name: "poolC", p: [13, 4, 9], at: [-2, -42, -1], fov: 75 },
  { name: "cLamp", p: [20, 5, 104], at: [20, 7.2, 114], fov: 55 },
  { name: "cTowerFoot", p: [56, 2.2, 56], at: [62, 2, 62], fov: 70 },
  { name: "cSpill", p: [-46, 3.5, 52], at: [-52, 0, 58], fov: 70 },
  { name: "cKicker", p: [60, 3, 38], at: [72, 1, 44], fov: 70 },
  { name: "cRampSide", p: [16, 2.2, 52], at: [5, 4, 46], fov: 70 },
  { name: "cGantry", p: [-40, 2.2, 30], at: [-50, 5, 50], fov: 70 },
  { name: "cPadUnder", p: [42, 1.8, 50], at: [47, 7, 47], fov: 75 },
  { name: "cBoost", p: [70, 4, 5], at: [84, 0, -8], fov: 70 },
  { name: "ramRamp", p: [-30, 2.2, -70], at: [-47, 8, -47], fov: 70 },
  { name: "pumpIn", p: [0, 2.2, 62], at: [0, 2.5, 90], fov: 70 },
  { name: "pumpFace", p: [-12, 2.5, 68], at: [5, 3, 84], fov: 65 },
  { name: "pumpBack", p: [14, 2.5, 108], at: [0, 3, 88], fov: 70 },
  { name: "tunnel", p: [0, 1.8, 78], at: [0, 2, 100], fov: 75 },
  { name: "sumpA", p: [60, 2.5, -8], at: [81, 2, 13], fov: 70 },
  { name: "sumpAir", p: [55, 16, 30], at: [81, 1, 13], fov: 60 },
  { name: "wallWear", p: [30, 2.5, 92], at: [38, 4.5, 113], fov: 70 },
  { name: "bowlIn", p: [30, 2.6, 96], at: [70, 6, 100], fov: 75 },
  { name: "bowlOn", p: [52, 8, 103], at: [96, 7, 72], fov: 75 },
  { name: "bowlFar", p: [-30, 6, 40], at: [40, 6, 118], fov: 70 },
  { name: "bowlLip", p: [20, 13, 108], at: [60, 12, 106], fov: 65 },
  { name: "bowlOut", p: [60, 34, 40], at: [90, 10, 90], fov: 65 },
  { name: "rimEdge", p: [27, 2.4, 14], at: [10, -2, 20], fov: 75 },
  { name: "jump", p: [-22, 3, 55], at: [-8, 5, 20], fov: 70 },
  { name: "under", p: [22, 2.4, 40], at: [-10, 3, 34], fov: 75 },
  { name: "strut", p: [20, 5, 26], at: [2, 2, 14], fov: 70 },
  { name: "bankSpot", p: [66, 4, -70], at: [84, 4, -84], fov: 70 },
  { name: "orbit", p: [130.7, 62, -69.5], at: [0, 0, 0], fov: 50 },
];

const browser = await launchBrowser({
  executablePath: "/usr/bin/chromium",
  headless: true,
  args: ["--use-angle=vulkan", "--enable-features=Vulkan", "--ignore-gpu-blocklist", "--enable-gpu-rasterization"],
});
const out = `runs/polish/atomic/${tag}`;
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
await page.goto(`${RB}/?players=1&arena=atomic${mobile ? "&quality=mobile" : ""}`);
await page.waitForFunction(() => (window as unknown as { rb?: { world?: unknown } }).rb?.world, null, {
  timeout: 60000,
});
await page.evaluate(() => (window as unknown as { rb: { arenaLoaded: Promise<void> } }).rb.arenaLoaded);
await page.evaluate(
  `(() => { const rb = window.rb; rb.clip = true; rb.hud.canvas.style.display = "none"; rb.advance(0.5); })()`,
);
const cams = CAMS.filter((c) => !only || only.includes(c.name));
for (const c of cams) {
  await page.evaluate(`(() => {
    const rb = window.rb;
    const cam = rb.cams[0].cam.clone();
    cam.fov = ${c.fov ?? 60}; cam.aspect = 1600 / 900; cam.near = 0.5; cam.far = 2400; cam.updateProjectionMatrix();
    cam.position.set(${c.p.join(",")}); cam.lookAt(${c.at.join(",")}); cam.updateMatrixWorld();
    rb.camera = () => [{ cam, rect: { x: 0, y: 0, w: rb.renderer.width, h: rb.renderer.height }, car: 0 }];
    rb.advance(0.05);
  })()`);
  await page.waitForTimeout(80);
  await page.screenshot({ path: `${out}/${c.name}.jpg`, type: "jpeg", quality: 88 });
}
await browser.close();
if (errors.length) console.log("console:\n  " + [...new Set(errors)].slice(0, 8).join("\n  "));
const names = cams.map((c) => `${out}/${c.name}.jpg`).join(" ");
execFileSync("bash", ["-c", `montage ${names} -tile 4x -geometry 800x450+2+2 -background '#111' ${out}/sheet.jpg`]);
console.log(`${out}/sheet.jpg`);
