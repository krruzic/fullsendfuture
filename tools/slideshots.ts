// The Lodge's avalanche in pictures: the same cameras at moments of one slide, and a clip of it.
//   node --experimental-transform-types tools/slideshots.ts <arena> <out dir> [--hour=H] [--clip] [--at=-7,-1,0.5,...] [--cams=field,roof]
// Times are seconds from when its front comes over the edge.
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { captureUrl, launchBrowser } from "./lib/capture.ts";

const [arena, out] = process.argv.slice(2);
const opt = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
const ALL: Record<string, number[]> = {
  // e, y, n -> e, y, n, fov
  field: [-60, 9, 44, 4, 5, 84, 66],
  face: [4, 3.2, 30, 0, 22, 130, 74],
  roof: [14, 16, -4, -4, 6, 70, 68],
  side: [74, 9, 62, 0, 4, 66, 64],
  hall: [-30, 2.6, -4, 2, 3, 16, 66],
  slope: [6, 18, 8, 0, 128, 250, 52],
  air: [-70, 46, 0, 0, 4, 78, 62],
  wide: [-8, 30, -60, 0, 50, 150, 70],
};
const cams = (opt("cams") ?? "field,face,roof").split(",");
const at = (opt("at") ?? "-7,-2.5,-0.6,0.6,1.6,3.2,8,30").split(",").map(Number);
mkdirSync(out, { recursive: true });
const RB = await captureUrl();
const browser = await launchBrowser({ executablePath: "/usr/bin/chromium", headless: true });
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
const errors: string[] = [];
page.on("pageerror", (e) => errors.push(String(e)));
page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
const bots = process.argv.includes("--watch");
await page.goto(
  `${RB}/?arena=${arena}&seed=7&${bots ? "players=4&watch" : "players=1"}${opt("hour") ? `&hour=${opt("hour")}` : ""}`,
);
await page.waitForFunction(() => (window as unknown as { rb?: { world?: unknown } }).rb?.world, null, {
  timeout: 90000,
});
await page.evaluate(() => (window as unknown as { rb: { arenaLoaded: Promise<void> } }).rb.arenaLoaded);
await page.evaluate(() => ((window as unknown as { rb: { clip: boolean } }).rb.clip = true));
await page.evaluate(`window.rb.hud.canvas.style.display = "none"`);
const to = (t: number) => page.evaluate(`(() => { const rb = window.rb; rb.run0 ??= rb.world.slideAt?.in ?? (rb.advance(0.05), rb.world.slideAt.in); const end = rb.run0 + (${t}); while (rb.world.time < end - 0.02) rb.advance(Math.min(0.05, end - rb.world.time)); return rb.world.time; })()`); // prettier-ignore
const look = (c: string) => {
  const q = ALL[c];
  return page.evaluate(`(() => {
    const rb = window.rb, cam = rb.cams[0].cam.clone();
    cam.fov = ${q[6]}; cam.aspect = 16 / 9; cam.near = 0.5; cam.far = 2400; cam.updateProjectionMatrix();
    cam.position.set(${-q[0]}, ${q[1]}, ${q[2]}); cam.lookAt(${-q[3]}, ${q[4]}, ${q[5]}); cam.updateMatrixWorld();
    rb.camera = () => [{ cam, rect: { x: 0, y: 0, w: rb.renderer.width, h: rb.renderer.height }, car: 0 }];
    rb.advance(0.001);
  })()`);
};
if (process.argv.includes("--clip")) {
  await to(-9.5);
  // (--hud: the players' own views)
  if (process.argv.includes("--hud")) await page.evaluate(`window.rb.hud.canvas.style.display = ""`);
  else await look(cams[0]);
  let n = 0;
  mkdirSync(`${out}/frames`, { recursive: true });
  for (let t = 0; t < 17; t += 1 / 30) {
    await page.evaluate(`window.rb.advance(1 / 30)`);
    await page.screenshot({ path: `${out}/frames/${String(n++).padStart(4, "0")}.jpg`, type: "jpeg", quality: 90 });
  }
} else
  for (const t of at) {
    await to(t);
    for (const c of cams) {
      await look(c);
      await page.waitForTimeout(60);
      await page.screenshot({
        path: `${out}/${c}_${String(at.indexOf(t)).padStart(2, "0")}.jpg`,
        type: "jpeg",
        quality: 90,
      });
    }
  }
await browser.close();
if (process.argv.includes("--clip"))
  execFileSync("ffmpeg", ["-v", "error", "-y", "-framerate", "30", "-i", `${out}/frames/%04d.jpg`, "-c:v", "libx264", "-crf", "21", "-pix_fmt", "yuv420p", `${out}/clip.mp4`]); // prettier-ignore
if (errors.length) console.log([...new Set(errors)].slice(0, 6).join("\n"));
