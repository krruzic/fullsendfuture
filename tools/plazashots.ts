// Plaza polish review stills: free cameras at chase height round the arena (floor, tunnel, deck, car park, tower
// roof, air) into runs/polish/plaza/<tag>/, with a sheet.
// Usage: node --experimental-transform-types tools/plazashots.ts <tag> [name,name...] [--mobile] [--arena=plaza]
//   [--cam=x,y,z,atx,aty,atz[,fov]]
import { captureUrl, launchBrowser } from "./lib/capture.ts";
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";

const RB = await captureUrl();
const tag = process.argv[2] ?? "now";
const only = process.argv[3] && !process.argv[3].startsWith("--") ? process.argv[3].split(",") : null;
const mobile = process.argv.includes("--mobile");
const arena = process.argv.find((a) => a.startsWith("--arena="))?.slice(8) ?? "plaza";
const camArg = process.argv
  .find((a) => a.startsWith("--cam="))
  ?.slice(6)
  .split(",")
  .map(Number);

type Cam = { name: string; p: number[]; at: number[]; fov?: number };
export const CAMS: Cam[] = [
  { name: "lotSW", p: [-70, 2.6, -70], at: [0, 6, 0] },
  { name: "paving", p: [-60, 2.6, -20], at: [-40, 0, -10] },
  { name: "tunnelW", p: [-70, 2.6, 0], at: [0, 2.5, 0] },
  { name: "tunnelIn", p: [-20, 2.6, 2], at: [40, 2.2, -2] },
  { name: "deckFountain", p: [-44, 7.4, -8], at: [-20, 6.5, 6] },
  { name: "deckCourtW", p: [-62, 4.2, 30], at: [40, 3.5, 28] },
  { name: "deckCourtN", p: [0, 5.4, 47], at: [0, 4, 0] },
  { name: "deckSlope", p: [0, 7.4, -8], at: [6, 2, 60] },
  { name: "deckPergola", p: [44, 7.4, -30], at: [0, 7, -32] },
  { name: "deckLaneS", p: [-54, 7.2, -22], at: [40, 5.5, -22] },
  { name: "deckDiag", p: [-54, 7, -18], at: [50, 3, 24] },
  { name: "deckArm", p: [44, 7.2, -10], at: [28, 9, 6] },
  { name: "deckN", p: [0, 7.2, -46], at: [0, 5.5, 0] },
  { name: "deckHigh", p: [-52, 30, -58], at: [0, 4, 0] },
  { name: "deckHigh2", p: [48, 26, 58], at: [0, 4, 0] },
  { name: "rampS", p: [8, 2.6, -80], at: [0, 4, -40] },
  { name: "carparkUnder", p: [-58, 2.6, 62], at: [-100, 2.5, 90] },
  { name: "carparkL1", p: [-66, 7.6, 60], at: [-100, 8, 100] },
  { name: "carparkRoofN", p: [-80, 12.6, 60], at: [-40, 20, 180] },
  { name: "carparkRoofSE", p: [-90, 12.6, 95], at: [60, 10, -60] },
  { name: "stairTower", p: [-80, 2.6, 30], at: [-102, 8, 43] },
  { name: "canopy", p: [50, 2.6, -40], at: [85, 7, -60] },
  { name: "tower", p: [40, 2.6, -30], at: [90, 26, -85] },
  { name: "containers", p: [70, 2.6, 20], at: [104, 4, 0] },
  { name: "lotNE", p: [40, 2.6, 40], at: [80, 2, 75] },
  { name: "planterN", p: [18, 2.6, 80], at: [-10, 3, 100] },
  { name: "wallN", p: [0, 2.6, 60], at: [10, 24, 106] },
  { name: "wallCornerNE", p: [60, 2.6, 60], at: [106, 14, 106] },
  { name: "towerRoofN", p: [85, 35, -85], at: [-20, 10, 170] },
  { name: "towerRoofW", p: [85, 35, -85], at: [-200, 0, -40] },
  { name: "towerRoofE", p: [90, 35, -80], at: [215, 60, -215] },
  { name: "towerRoofDownS", p: [85, 35, -98], at: [60, 0, -150] },
  { name: "airMall", p: [0, 26, 60], at: [-10, 14, 172] },
  { name: "airBridge", p: [60, 24, 20], at: [140, 14, 40] },
  { name: "airSW", p: [-40, 28, -40], at: [-170, 4, -170] },
  { name: "airFountainW", p: [-70, 24, 0], at: [-200, 0, 0] },
  { name: "sky", p: [0, 7.6, 0], at: [-60, 90, 40], fov: 80 },
  { name: "deckOverN", p: [0, 7.6, 30], at: [0, 22, 172] },
  { name: "deckOverE", p: [20, 7.6, 10], at: [160, 22, 0] },
  { name: "deckOverS", p: [0, 7.6, -20], at: [0, 22, -170] },
  { name: "roofStreetE", p: [103, 35, -70], at: [140, 0, -20] },
  { name: "roofStreetS", p: [70, 35, -103], at: [20, 0, -135] },
  { name: "airCorner", p: [70, 30, 70], at: [130, 0, 130] },
  { name: "airDownN", p: [0, 30, 95], at: [-20, 0, 135] },
  { name: "skyW", p: [20, 7.6, 0], at: [-200, 60, 60], fov: 75 },
  { name: "upTower", p: [50, 2.6, -50], at: [80, 40, -80], fov: 80 },
  { name: "upN", p: [0, 2.6, 80], at: [0, 40, 110], fov: 80 },
  { name: "wingHigh", p: [-30, 45, -30], at: [60, 0, 120], fov: 70 },
  { name: "wingHighS", p: [30, 45, 30], at: [-80, 0, -160], fov: 70 },
  { name: "wingE", p: [40, 22, 0], at: [200, 20, -20], fov: 65 },
  { name: "wingW", p: [-40, 22, 0], at: [-200, 10, 0], fov: 65 },
  { name: "cLamp", p: [62, 2.6, 60], at: [70, 6, 68] },
  { name: "cWreck", p: [44, 2.2, 49], at: [50, 0.8, 55] },
  { name: "cFountain", p: [-17, 7.2, -6], at: [-26, 6, 0] },
  { name: "cContainer", p: [92, 2.6, 6], at: [103, 2.5, -8] },
  { name: "cPlanter", p: [-28, 5.2, 28], at: [-38, 3.6, 38] },
  { name: "cDeckSide", p: [-30, 2.6, 50], at: [-20, 2.5, 40] },
  { name: "cWallLamp", p: [90, 2.6, -30], at: [105, 6, -36] },
  { name: "cRail", p: [-48, 7.2, 30], at: [-40, 6, 38] },
];

const browser = await launchBrowser({
  executablePath: "/usr/bin/chromium",
  headless: true,
  args: ["--use-angle=vulkan", "--enable-features=Vulkan", "--ignore-gpu-blocklist", "--enable-gpu-rasterization"],
});
const out = `runs/polish/plaza/${tag}`;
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
await page.goto(`${RB}/?players=1&arena=${arena}${mobile ? "&quality=mobile" : ""}`);
await page.waitForFunction(() => (window as unknown as { rb?: { world?: unknown } }).rb?.world, null, {
  timeout: 60000,
});
await page.evaluate(() => (window as unknown as { rb: { arenaLoaded: Promise<void> } }).rb.arenaLoaded);
await page.evaluate(
  `(() => { const rb = window.rb; rb.clip = true; rb.hud.canvas.style.display = "none"; rb.advance(0.5); })()`,
);
const cams = camArg
  ? [{ name: "cam", p: camArg.slice(0, 3), at: camArg.slice(3, 6), fov: camArg[6] ?? 60 }]
  : CAMS.filter((c) => !only || only.includes(c.name));
for (const c of cams) {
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
await page.close();
await browser.close();
if (errors.length) console.log("console:\n  " + [...new Set(errors)].slice(0, 8).join("\n  "));
if (!camArg) {
  const names = cams.map((c) => `${out}/${c.name}.jpg`).join(" ");
  execFileSync("bash", ["-c", `montage ${names} -tile 4x -geometry 800x450+2+2 -background '#111' ${out}/sheet.jpg`]);
}
console.log(out);
