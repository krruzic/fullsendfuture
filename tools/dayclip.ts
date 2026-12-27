// A whole day over an arena in some twenty seconds, CPU cars driving under it: runs/daynight/<arena>.mp4, and the
// largest change of the picture's mean between two frames (a jump in the light shows there).
// Usage: node --experimental-transform-types tools/dayclip.ts <arena[,arena]|all> [--dir=runs/daynight] [--secs=20] [--q=quality=low]
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { captureUrl, encodeFrames, launchBrowser } from "./lib/capture.ts";
import { DAY_SECS, PLANS } from "../src/view/day/plan.ts";

/** Where each is seen from: position, what it looks at, field of view. */
export const VIEW: Record<string, number[]> = {
  stadium: [70, 14, 78, -20, 9, -30, 68],
  melee: [-92, 9, -60, 30, 5, 30, 68],
  tundra: [-8, 13, -64, 20, 8, 60, 70],
  atomic: [40, 15, 100, -10, 6, 0, 66],
  downtown: [28, 20, 122, -4, 14, 0, 68],
  plaza: [-80, 9, -80, 20, 9, 20, 68],
  roadkill: [-80, 11.6, -20, 30, 10, 10, 68],
  hirise: [40, 28.4, 34, -40, 26, -10, 74],
};
const argv = process.argv.slice(2);
const opt = (k: string, d: string) => argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const arenas = (argv[0] ?? "all") === "all" ? Object.keys(PLANS) : argv[0].split(",");
const dir = opt("dir", "runs/daynight"),
  FPS = 30,
  n = Number(opt("secs", "20")) * FPS,
  q = opt("q", "");
mkdirSync(dir, { recursive: true });
const base = await captureUrl();
const browser = await launchBrowser({ executablePath: "/usr/bin/chromium", headless: true });
for (const arena of arenas) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const v = VIEW[arena];
  await page.goto(`${base}/?players=1&field=4&watch&seed=5&kills=99&arena=${arena}${q ? "&" + q : ""}`);
  await page.waitForFunction("window.rb?.world", null, { timeout: 90000 });
  await page.evaluate("window.rb.arenaLoaded");
  await page.evaluate(`(() => {
    const rb = window.rb; rb.clip = true;
    rb.hud.canvas.style.display = "none";
    const cam = rb.cams[0].cam.clone();
    cam.fov = ${v[6]}; cam.aspect = 16 / 9; cam.near = 0.3; cam.far = 2400; cam.updateProjectionMatrix();
    cam.position.set(${v.slice(0, 3)}); cam.lookAt(${v.slice(3, 6)}); cam.updateMatrixWorld();
    rb.camera = () => [{ cam, rect: { x: 0, y: 0, w: rb.renderer.width, h: rb.renderer.height }, car: 0 }];
    rb.advance(1);
  })()`);
  const tmp = mkdtempSync(join(tmpdir(), "dayclip"));
  let last = -1,
    most = 0,
    at = 0;
  for (let i = 0; i < n; i++) {
    const mean = (await page.evaluate(`(async () => {
      const rb = window.rb, d = rb.day, { hourAt } = await import("/src/view/day/plan.ts");
      d.hold = hourAt(${PLANS[arena].start}, ${(i / n) * DAY_SECS});
      d.last = -1e9;
      if (${i} % 3 === 0) for (let k = 0; k < 3; k++) rb.renderer.gfx.screen.without(() => { rb.renderer.once.begin(); rb.renderer.probeCam?.step(); });
      rb.advance(${1 / FPS});
      await new Promise(requestAnimationFrame);
      await new Promise(requestAnimationFrame);
      const c = (window.__c ??= new OffscreenCanvas(64, 36)), g = (window.__g ??= c.getContext("2d", { willReadFrequently: true }));
      g.drawImage(rb.renderer.gl.domElement, 0, 0, 64, 36);
      const p = g.getImageData(0, 0, 64, 36).data;
      let s = 0;
      for (let k = 0; k < p.length; k += 4) s += 0.3 * p[k] + 0.6 * p[k + 1] + 0.1 * p[k + 2];
      return s / (p.length / 4);
    })()`)) as number;
    if (last >= 0 && Math.abs(mean - last) > most) ((most = Math.abs(mean - last)), (at = i));
    last = mean;
    writeFileSync(join(tmp, `${String(i).padStart(4, "0")}.jpg`), await page.screenshot({ type: "jpeg", quality: 90 }));
  }
  await page.close();
  await encodeFrames(join(tmp, "%04d.jpg"), `${dir}/${arena}.mp4`, { fps: FPS, crf: 22 });
  rmSync(tmp, { recursive: true, force: true });
  console.log(
    `${dir}/${arena}.mp4: the largest step between two frames ${most.toFixed(2)} of 255 at ${((at / n) * DAY_SECS).toFixed(0)} s of match`,
  );
}
await browser.close();
