// HIRISE lighting-mood review: chase-height stills on every deck, the atrium, the corkscrew and the roof, plus a
// 4-player frame, into runs/mood/hirise/<tag>/ plus sheet.jpg.
// Usage: node --experimental-transform-types tools/himood.ts [tag] [--only=name,name] [--cam=x,y,z,atx,aty,atz[,fov]]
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
const out = `runs/mood/hirise/${tag}`;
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
      ...[0, 8, 16].flatMap((y, lv) => [
        { name: `p${lv + 1}-a-aisle`, p: [30, y + 2.4, 30], at: [-30, y + 1.5, 10], fov: 75 },
        { name: `p${lv + 1}-b-edge`, p: [40, y + 2.4, -4], at: [66, y + 2, 24], fov: 75 },
        { name: `p${lv + 1}-c-core`, p: [-10, y + 2.4, -30], at: [40, y + 3, 30], fov: 75 },
        { name: `p${lv + 1}-d-west`, p: [-55, y + 2.4, 10], at: [-20, y + 2, -30], fov: 75 },
      ]),
      { name: "q-atrium-up", p: [30, 2.4, -14], at: [12, 16, 2], fov: 80 },
      { name: "q-atrium-p2", p: [36, 10.6, 14], at: [8, 12, -4], fov: 75 },
      { name: "q-lift", p: [-26, 2.4, 2], at: [0, 3, 0], fov: 70 },
      { name: "r-cork-in", p: [-47, 6.6, -12.5], at: [-58, 7.5, -19], fov: 80 },
      { name: "r-cork-mouth", p: [-18, 10.4, -25], at: [-40, 11, -25], fov: 70 },
      { name: "s-roof-a", p: [30, 26.4, 30], at: [-30, 25.5, 10], fov: 75 },
      { name: "s-roof-b", p: [40, 27, 20], at: [-47, 28, -25], fov: 60 },
      { name: "s-roof-c", p: [-50, 26.4, 30], at: [20, 27, -20], fov: 75 },
      { name: "t-orbit", p: [-52, 44, -83], at: [0, 9, 0], fov: 50 },
      { name: "t-orbit2", p: [120, 30, 70], at: [0, 10, 0], fov: 50 },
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
if (!camArgs.length && !only) {
  // the 4-player frame: the game's own chase cameras from the spawns
  const p4 = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  await p4.goto(`${RB}/?players=4&arena=hirise`);
  await p4.waitForFunction(() => (window as unknown as { rb?: { world?: unknown } }).rb?.world, null, {
    timeout: 60000,
  });
  await p4.evaluate(() => (window as unknown as { rb: { arenaLoaded: Promise<void> } }).rb.arenaLoaded);
  await p4.evaluate(() => ((window as unknown as { rb: { clip: boolean } }).rb.clip = true));
  await p4.waitForTimeout(600);
  await p4.evaluate(`window.rb.advance(4.5)`);
  await p4.waitForTimeout(200);
  await p4.screenshot({ path: `${out}/u-split4.jpg`, type: "jpeg", quality: 88 });
}
if (!camArgs.length)
  execFileSync("bash", [
    "-c",
    `rm -f ${out}/sheet.jpg; montage ${out}/*.jpg -tile 4x -geometry 640x360+3+3 -background '#111' ${out}/sheet.jpg`,
  ]);
console.log(out);
await browser.close();
