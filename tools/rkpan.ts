// Road Kill's moving-camera clips: free cameras on a straight path at the game's own near plane (rkshots.ts stands still
// at 0.3 m, which hides depth fighting), at a held hour. Per clip: <name>.mp4, six frames of it as <name>.jpg and, with
// `look`, the frames cropped round the point looked at, enlarged, as <name>-crop.mp4 / -crop.jpg.
//   node --experimental-transform-types tools/rkpan.ts <outdir> [name=substring] [--quality=low]
import { captureUrl, launchBrowser } from "./lib/capture.ts";
import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync } from "node:fs";

type V = [number, number, number];
interface Clip {
  name: string;
  hour: number;
  from: V;
  to: V;
  /** Looks at this point all the way, or (dir) along a fixed offset from the camera. */
  look?: V;
  dir?: V;
  /** Half width of the crop round `look`, in screen pixels. */
  crop?: number;
}
const board = (name: string, hour: number, look: V, from: V, to: V, crop: number): Clip => ({
  name: `${name}-${hour}h`,
  hour,
  look,
  from,
  to,
  crop,
});
const CLIPS: Clip[] = [
  ...[12.5, 17.5].flatMap((h): Clip[] => [
    { name: `ramp-via-${h}h`, hour: h, from: [99.5, 3.2, -56], to: [99.5, 10.4, -14], dir: [0, -1.5, 10] },
    { name: `ramp-fly-${h}h`, hour: h, from: [-64, 3.2, 116.5], to: [-22, 15.4, 116.5], dir: [10, -0.6, 0] },
    { name: `via-end-${h}h`, hour: h, from: [70, 10.4, 2], to: [104, 10.4, 2], dir: [10, -3, 0] },
    { name: `flyover-${h}h`, hour: h, from: [2, 16.4, -114], to: [2, 16.4, 26], dir: [0, -2.2, 10] },
    { name: `fly-end-${h}h`, hour: h, from: [-26, 15.4, 114], to: [6, 16.4, 114], dir: [10, -3, 0] },
  ]),
  ...[12.5, 0.5].flatMap((h): Clip[] => [
    board("aerovance", h, [-30, 20.75, 135], [-3, 17, -95], [-3, 17, -65], 120),
    board("aerovance-near", h, [-30, 20.75, 135], [-60, 10.6, -4], [-30, 10.6, 4], 180),
    board("pitstop", h, [-150, 38, 238], [3, 17, -95], [3, 17, -65], 90),
    board("catwalk", h, [18, 22, 59.2], [4, 17, -100], [4, 17, -70], 90),
    board("price", h, [-56, 12, 60], [-85, 2.6, -90], [-85, 2.6, -60], 60),
  ]),
];
const out = process.argv[2];
const only = process.argv.find((a) => a.startsWith("name="))?.slice(5);
const quality = process.argv.find((a) => a.startsWith("--quality="))?.slice(10);
mkdirSync(out, { recursive: true });
const url = await captureUrl();
const browser = await launchBrowser({
  executablePath: "/usr/bin/chromium",
  headless: true,
  args: ["--use-angle=vulkan", "--enable-features=Vulkan", "--ignore-gpu-blocklist", "--enable-gpu-rasterization"],
});
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
page.on("pageerror", (e) => console.log("page:", String(e)));
await page.goto(`${url}/?players=1&arena=roadkill${quality ? `&quality=${quality}` : ""}`);
await page.waitForFunction("window.rb?.world", null, { timeout: 90000 });
await page.evaluate("window.rb.arenaLoaded");
await page.evaluate(`rb.clip = true; rb.hud.canvas.style.display = "none"; rb.advance(0.5)`);
const FRAMES = 45;
for (const c of CLIPS) {
  if (only && !c.name.includes(only)) continue;
  const tmp = `${out}/.f`;
  rmSync(tmp, { recursive: true, force: true });
  mkdirSync(tmp, { recursive: true });
  await page.evaluate(`rb.day.hold = ${c.hour}`);
  for (let i = -12; i < FRAMES; i++) {
    const t = Math.max(0, i) / (FRAMES - 1);
    const p = c.from.map((v, k) => v + (c.to[k] - v) * t);
    const at = c.look ?? p.map((v, k) => v + c.dir![k]);
    await page.evaluate(`(() => {
      const cam = rb.cams[0].cam.clone();
      cam.fov = 65; cam.aspect = 1600 / 900; cam.updateProjectionMatrix();
      cam.position.set(${p}); cam.lookAt(${at}); cam.updateMatrixWorld();
      rb.camera = () => [{ cam, rect: { x: 0, y: 0, w: rb.renderer.width, h: rb.renderer.height }, car: 0 }];
      rb.advance(${i < 0 ? 0.5 : 0.05});
    })()`);
    await page.waitForTimeout(30);
    if (i >= 0) await page.screenshot({ path: `${tmp}/${String(i).padStart(3, "0")}.png` });
  }
  const ff = (...a: string[]) => execFileSync("ffmpeg", ["-y", "-loglevel", "error", ...a]);
  const save = (name: string, vf: string, tile: string) => {
    const input = ["-framerate", "20", "-i", `${tmp}/%03d.png`];
    ff(...input, "-vf", vf, "-pix_fmt", "yuv420p", "-crf", "18", `${out}/${name}.mp4`);
    ff(
      ...input,
      "-vf",
      `${vf},select='not(mod(n,8))',tile=${tile}`,
      "-frames:v",
      "1",
      "-q:v",
      "3",
      `${out}/${name}.jpg`,
    );
  };
  if (c.crop) {
    const w = c.crop * 2,
      h = Math.round((w * 9) / 32) * 2;
    save(`${c.name}-crop`, `crop=${w}:${h}:(iw-${w})/2:(ih-${h})/2,scale=960:-2:flags=neighbor`, "2x3");
  } else save(c.name, "scale=960:-2", "2x3");
  rmSync(tmp, { recursive: true, force: true });
  console.log(c.name);
}
await browser.close();
