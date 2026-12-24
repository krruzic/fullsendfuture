// HIRISE polish review: free-camera stills of the world below and around the car park (the owner's looking-down
// view first), into runs/polish/hirise/<tag>/ plus sheet.jpg.
// Usage: node --experimental-transform-types tools/hipolish.ts [tag] [--only=name,name] [--cam=x,y,z,atx,aty,atz[,fov]]
import { captureUrl, launchBrowser } from "./lib/capture.ts";
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";

const RB = await captureUrl();
const tag = process.argv.slice(2).find((a) => !a.startsWith("--")) ?? "now";
const only = process.argv
  .find((a) => a.startsWith("--only="))
  ?.slice(7)
  .split(",");
const camArgs = process.argv.filter((a) => a.startsWith("--cam=")).map((a) => a.slice(6).split(",").map(Number));
const out = `runs/polish/hirise/${tag}`;
mkdirSync(out, { recursive: true });
const browser = await launchBrowser({
  executablePath: "/usr/bin/chromium",
  headless: true,
  args: ["--use-angle=vulkan", "--enable-features=Vulkan", "--ignore-gpu-blocklist", "--enable-gpu-rasterization"],
});
const errors: string[] = [];
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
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
await page.goto(`${RB}/?players=1&arena=hirise`);
await page.waitForFunction(() => (window as unknown as { rb?: { world?: unknown } }).rb?.world, null, {
  timeout: 60000,
});
await page.evaluate(() => (window as unknown as { rb: { arenaLoaded: Promise<void> } }).rb.arenaLoaded);
await page.evaluate(() => ((window as unknown as { rb: { clip: boolean } }).rb.clip = true));
await page.waitForTimeout(600);
await page.evaluate(`(() => { const rb = window.rb; rb.hud.canvas.style.display = "none"; rb.advance(0.5); })()`);
type Cam = { name: string; p: number[]; at: number[]; fov?: number };
const cams: Cam[] = camArgs.length
  ? camArgs.map((c, i) => ({ name: `cam${i}`, p: c.slice(0, 3), at: c.slice(3, 6), fov: c[6] }))
  : [
      // chase height on each deck, looking along and across
      ...[0, 8, 16, 24].flatMap((y, lv) => [
        { name: `s${lv}-a`, p: [30, y + 2.4, 30], at: [-30, y + 1.5, 10], fov: 75 },
        { name: `s${lv}-b`, p: [-30, y + 2.4, 30], at: [30, y + 1.5, -20], fov: 75 },
        { name: `s${lv}-c`, p: [50, y + 2.4, -30], at: [0, y + 2, 0], fov: 75 },
        { name: `s${lv}-d`, p: [-10, y + 2.4, -30], at: [40, y + 3, 30], fov: 75 },
        { name: `s${lv}-e`, p: [40, y + 2.4, 0], at: [66, y + 2, 20], fov: 75 },
        { name: `s${lv}-f`, p: [-55, y + 2.4, 10], at: [-20, y + 2, -30], fov: 75 },
      ]),
      { name: "a-down-east", p: [64.6, 27.2, 30], at: [96, -40, 14], fov: 72 },
      { name: "b-down-west", p: [-65.4, 26.8, 30], at: [-104, -40, 22], fov: 78 },
      { name: "c-down-north", p: [20, 26.8, 43.4], at: [10, -40, 56], fov: 78 },
      { name: "d-down-south", p: [10, 26.8, -43.4], at: [0, -40, -62], fov: 78 },
      { name: "e-down-ne", p: [65, 27, 43], at: [130, -40, 110], fov: 70 },
      { name: "f-down-sw", p: [-65, 19, -43], at: [-130, -40, -100], fov: 70 },
      { name: "g-out-west", p: [-40, 18.6, 22], at: [-220, 4, 8], fov: 62 },
      { name: "h-out-south", p: [12, 27, -28], at: [-8, 12, -110], fov: 65 },
      { name: "i-out-east2", p: [50, 2.6, -20], at: [120, -6, 10], fov: 65 },
      { name: "j-out-north1", p: [-4, 2.6, 26], at: [14, -4, 120], fov: 68 },
      { name: "k-mid", p: [20, 27.5, 30], at: [-160, 20, 200], fov: 55 },
      { name: "l-roof-sw", p: [40, 27, 20], at: [-47, 28, -25], fov: 60 },
      { name: "m-orbit", p: [-52, 44, -83], at: [0, 9, 0], fov: 50 },
      { name: "n-orbit2", p: [-128, 40, 12], at: [0, 8, 0], fov: 50 },
      { name: "o-up", p: [30, 26.5, 10], at: [20, 90, 60], fov: 75 },
      { name: "p-street", p: [-110, -32, 60], at: [-60, -30, 0], fov: 65 },
      { name: "q-out-se", p: [50, 26.5, -30], at: [200, 10, -160], fov: 60 },
      { name: "r-out-nw", p: [-50, 26.5, 30], at: [-200, 10, 160], fov: 60 },
    ];
const want = (n: string) => !only || only.some((o) => n.includes(o));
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
if (errors.length) console.log("console:\n  " + [...new Set(errors)].slice(0, 8).join("\n  "));
if (!camArgs.length)
  execFileSync("bash", [
    "-c",
    `rm -f ${out}/sheet.jpg; montage ${out}/*.jpg -tile 3x -geometry 640x360+3+3 -background '#111' ${out}/sheet.jpg`,
  ]);
console.log(out);
await browser.close();
