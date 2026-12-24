// Tundra snowfall clip (dev server on :5230): a few seconds of game time from a low chase-height camera looking
// across a lamp-lit stretch and out over the wall, stepped at 30 fps, into runs/env3/tundra-snow/<tag>/clip.mp4 plus a
// still and a 2x crop of the middle (flake shapes).
// Usage: node --experimental-transform-types tools/snowclip.ts <tag> [--mobile]
import { captureUrl, launchBrowser } from "./lib/capture.ts";
import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync } from "node:fs";

/** The capture server of this working tree (tools/lib/capture.ts), not the playtest server. */
const RB = await captureUrl();

const tag = process.argv[2] ?? "now";
const mobile = process.argv.includes("--mobile");
const out = `runs/env3/tundra-snow/${tag}`;
rmSync(out, { recursive: true, force: true });
mkdirSync(`${out}/f`, { recursive: true });
const browser = await launchBrowser({
  executablePath: "/usr/bin/chromium",
  headless: true,
  args: ["--use-angle=vulkan", "--enable-features=Vulkan", "--ignore-gpu-blocklist"],
});
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
await page.route("**/@vite/client", async (route) => {
  const res = await route.fetch();
  const body = (await res.text()).replace(
    /new WebSocket\(/g,
    "new (class { constructor() {} addEventListener() {} removeEventListener() {} send() {} close() {} })(",
  );
  await route.fulfill({ response: res, body });
});
await page.goto(`${RB}/?players=1&arena=tundra${mobile ? "&envlite" : ""}`);
await page.waitForFunction(() => (window as unknown as { rb?: { world?: unknown } }).rb?.world, null, {
  timeout: 60000,
});
await page.evaluate(() => (window as unknown as { rb: { arenaLoaded: Promise<void> } }).rb.arenaLoaded);
await page.evaluate(`(() => {
  const rb = window.rb; rb.clip = true; rb.hud.canvas.style.display = "none";
  const cam = rb.cams[0].cam.clone(); cam.fov = 60; cam.aspect = 1280 / 720; cam.near = 0.3; cam.far = 2400;
  cam.position.set(-40, 3.2, 40); cam.lookAt(10, 6, 76); cam.updateProjectionMatrix(); cam.updateMatrixWorld();
  rb.camera = () => [{ cam, rect: { x: 0, y: 0, w: rb.renderer.width, h: rb.renderer.height }, car: 0 }];
  rb.advance(1);
})()`);
const N = 120;
for (let f = 0; f < N; f++) {
  await page.evaluate(`window.rb.advance(1 / 30)`);
  await page.screenshot({ path: `${out}/f/${String(f).padStart(3, "0")}.png` });
}
await browser.close();
execFileSync("ffmpeg", [
  ...["-y", "-loglevel", "error", "-framerate", "30", "-i", `${out}/f/%03d.png`],
  ...["-c:v", "libx264", "-crf", "18", "-pix_fmt", "yuv420p", `${out}/clip.mp4`],
]);
execFileSync("bash", [
  "-c",
  `cp ${out}/f/060.png ${out}/still.png && convert ${out}/f/060.png -crop 480x270+400+225 -resize 200% ${out}/crop.png`,
]);
console.log(`${out}/clip.mp4`);
