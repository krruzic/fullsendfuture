// Anti-tiling review stills: free cameras (chase height, deck, air) over any arena into runs/antitile/<tag>/<arena>/.
// Usage: node --experimental-transform-types tools/tileshots.ts <arena|all> <tag> [--cam=name:x,y,z:atx,aty,atz[:fov] ...]
//   [--mobile] [--w=1600]
import { captureUrl, launchBrowser } from "./lib/capture.ts";
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";

const RB = await captureUrl();
const which = process.argv[2] ?? "all";
const tag = process.argv[3] ?? "now";
const mobile = process.argv.includes("--mobile");
type Cam = { name: string; p: number[]; at: number[]; fov?: number };
const extra: Cam[] = process.argv
  .filter((a) => a.startsWith("--cam="))
  .map((a) => {
    const [name, p, at, fov] = a.slice(6).split(":");
    return { name, p: p.split(",").map(Number), at: at.split(",").map(Number), fov: fov ? +fov : undefined };
  });
const GEN: Cam[] = [
  { name: "airA", p: [-30, 45, -30], at: [60, 0, 90], fov: 70 },
  { name: "airB", p: [30, 40, 30], at: [-70, 0, -90], fov: 70 },
  { name: "deckA", p: [-20, 12, 10], at: [-70, 0, 50] },
  { name: "deckB", p: [15, 12, -15], at: [70, 0, -60] },
  { name: "chaseA", p: [-50, 2.6, -40], at: [10, 0, 10] },
  { name: "chaseB", p: [45, 2.6, 50], at: [-10, 0, -10] },
  { name: "chaseC", p: [10, 2.6, -60], at: [60, 2, -20] },
  { name: "wallA", p: [20, 2.6, 30], at: [100, 6, 60] },
];
export const CAMS: Record<string, Cam[]> = {
  plaza: [
    { name: "ownerDeck", p: [-30, 9.5, -22], at: [-75, 0, -62], fov: 62 },
    { name: "deckRamp", p: [-6, 9, -30], at: [10, 0, -75] },
    { name: "towerRoof", p: [85, 35, -85], at: [-20, 0, 60] },
    { name: "carparkRoof", p: [-90, 12.6, 95], at: [0, 0, 0] },
    { name: "deckTop", p: [-30, 7.6, -20], at: [30, 6, 30] },
    { name: "air", p: [-30, 45, -30], at: [60, 0, 90], fov: 70 },
    { name: "chase", p: [-50, 2.6, -40], at: [10, 0, 10] },
    { name: "rampS", p: [8, 2.6, -80], at: [0, 4, -40] },
    { name: "wallN", p: [0, 2.6, 60], at: [10, 14, 106] },
  ],
  stadium: [
    { name: "air", p: [-30, 45, -30], at: [60, 0, 90], fov: 70 },
    { name: "deck", p: [-20, 12, 10], at: [-70, 0, 50] },
    { name: "chase", p: [-50, 2.6, -40], at: [10, 0, 10] },
    { name: "chaseB", p: [45, 2.6, 50], at: [-10, 0, -10] },
    { name: "wall", p: [20, 2.6, 60], at: [60, 5, 100] },
    { name: "plat", p: [-12, 9, -12], at: [10, 5, 10] },
  ],
  melee: [
    { name: "air", p: [30, 22, 30], at: [-70, 0, -60], fov: 70 },
    { name: "chase", p: [-20, 2.6, 30], at: [40, 0, 10] },
    { name: "down", p: [20, 6, 30], at: [36, 0, 46], fov: 70 },
    { name: "mezz", p: [-70, 8.6, 62], at: [20, 6, 60] },
    { name: "mezzDown", p: [-30, 9.5, 56], at: [-10, 0, 20] },
    { name: "wallW", p: [-70, 2.6, 20], at: [-100, 6, 0] },
    { name: "rampE", p: [80, 2.6, 16], at: [95, 4, 45] },
  ],
  tundra: [
    { name: "air", p: [-30, 45, -30], at: [60, 0, 90], fov: 70 },
    { name: "floorN", p: [-20, 2.6, -50], at: [10, 0, 80] },
    { name: "river", p: [20, -1.2, 0], at: [-90, -2, 0] },
    { name: "bridge", p: [-60, 2.6, 22], at: [-60, 0, -20] },
    { name: "towertop", p: [4, 14.6, -74], at: [0, 0, 20] },
    { name: "lake", p: [36, 4, -30], at: [80, 0, -46] },
    { name: "wall", p: [30, 2.6, 60], at: [80, 4, 100] },
  ],
  atomic: [
    { name: "air", p: [-30, 45, -30], at: [60, 0, 90], fov: 70 },
    { name: "apexOut", p: [0, 13, -4], at: [60, 0, 60], fov: 70 },
    { name: "chase", p: [45, 2.6, 50], at: [-10, 0, -10] },
    { name: "floorDown", p: [50, 4, 30], at: [58, 0, 42], fov: 70 },
    { name: "bridge", p: [0, 12.5, 40], at: [0, 10, 0], fov: 70 },
    { name: "wallNear", p: [60, 2.2, 80], at: [85, 5, 110], fov: 70 },
    { name: "pad", p: [58, 11, 58], at: [0, 2, 0], fov: 70 },
    { name: "ramp", p: [30, 2.6, 34], at: [10, 6, 10] },
  ],
  downtown: [
    { name: "air", p: [-30, 50, -30], at: [20, 8, 60], fov: 70 },
    { name: "square", p: [-30, 10.5, -30], at: [0, 8, 6] },
    { name: "squareDown", p: [-20, 16, -10], at: [0, 8, 10] },
    { name: "north", p: [35, 10.5, -14], at: [36, 8, 50] },
    { name: "bNorth", p: [35, 2.5, -122], at: [36, 0, -60] },
    { name: "bRamp", p: [31, 2.5, -80], at: [20, 6, -45] },
    { name: "garage", p: [0, 2.2, -103], at: [4, 3, -70] },
    { name: "south", p: [0, 10.5, 30], at: [0, 6, -80] },
    { name: "roofs", p: [0, 30, 60], at: [40, 12, 0], fov: 70 },
  ],
  roadkill: [
    { name: "air", p: [-30, 45, -30], at: [60, 0, 90], fov: 70 },
    { name: "lotNW", p: [-80, 2.6, 20], at: [-40, 0, 50] },
    { name: "depot", p: [10, 2.6, -20], at: [44, 0, -44] },
    { name: "viaduct", p: [-80, 10.6, 0], at: [20, 8, 0] },
    { name: "flyover", p: [0, 16.6, -90], at: [0, 13, 20] },
    { name: "flyDown", p: [0, 18, -20], at: [40, 0, 30] },
    { name: "underVia", p: [-70, 2.6, 0], at: [20, 5, 0], fov: 70 },
    { name: "wall", p: [60, 2.6, 60], at: [110, 6, 100] },
  ],
  dungeon: [
    { name: "hallS", p: [-20, 2.6, -50], at: [10, 0, 0] },
    { name: "bridge", p: [0, 2.6, -44], at: [0, 1, 0] },
    { name: "galleryN", p: [-60, 9.6, 49], at: [20, 8, 46], fov: 70 },
    { name: "galleryE", p: [69, 9.6, 36], at: [40, 0, -30], fov: 70 },
    { name: "beam", p: [-30, 14.6, -40], at: [-30, 0, 10], fov: 70 },
    { name: "wallS", p: [10, 2.6, -40], at: [14, 5, -60], fov: 70 },
    { name: "northBank", p: [30, 2.6, 34], at: [-20, 1, 8], fov: 70 },
    { name: "up", p: [-24, 2.6, -24], at: [0, 30, 6], fov: 80 },
  ],
  hirise: [
    { name: "orbit", p: [-52, 44, -83], at: [0, 9, 0], fov: 50 },
    { name: "roof", p: [58, 34, -40], at: [-10, 22, 6], fov: 65 },
    { name: "roofChase", p: [30, 25, -10], at: [-20, 22, 10] },
    { name: "atrium", p: [38, 30, 14], at: [6, 6, -2], fov: 70 },
    { name: "helix", p: [-27, 3, -25], at: [-47, 5, -25], fov: 80 },
    { name: "deckA", p: [15, 12, -15], at: [70, 8, -60] },
    { name: "deckB", p: [-20, 2.6, 10], at: [40, 0, -10] },
    { name: "wallA", p: [20, 10.6, 20], at: [60, 12, 40] },
  ],
};
const ARENAS = ["stadium", "melee", "tundra", "atomic", "downtown", "plaza", "roadkill", "dungeon", "hirise"];
const browser = await launchBrowser({
  executablePath: "/usr/bin/chromium",
  headless: true,
  args: ["--use-angle=vulkan", "--enable-features=Vulkan", "--ignore-gpu-blocklist", "--enable-gpu-rasterization"],
});
const errors: string[] = [];
for (const arena of which === "all" ? ARENAS : which.split(",")) {
  const out = `runs/antitile/${tag}/${arena}`;
  mkdirSync(out, { recursive: true });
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
  const cams = extra.length ? extra : (CAMS[arena] ?? GEN);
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
  const names = cams.map((c) => `${out}/${c.name}.jpg`).join(" ");
  execFileSync("bash", ["-c", `montage ${names} -tile 3x -geometry 800x450+2+2 -background '#111' ${out}/sheet.jpg`]);
  console.log(out);
}
await browser.close();
if (errors.length) console.log("console:\n  " + [...new Set(errors)].slice(0, 8).join("\n  "));
