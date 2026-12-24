// A CPU driver getting itself out of trouble, filmed in the game (dev server on :5230, headless Chromium): car 0 is
// a bot put nose-first against a wall (or wherever a case says), the game is stepped by hand, a frame every 1/30 s.
// Writes runs/bots2/clip-<case>/ (frames, sheet.jpg, clip.mp4) and prints the car's track.
//   node --experimental-transform-types tools/botclip.ts [case|all] [--sw]
import { chromium } from "playwright-core";
import { captureUrl, launchBrowser } from "./lib/capture.ts";
import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync } from "node:fs";

/** The capture server of this working tree (tools/lib/capture.ts), not the playtest server. */
const RB = await captureUrl();

let browser: Awaited<ReturnType<typeof chromium.launch>> | null = null;

/** Where car 0 starts: arena, position, yaw (deg, 0 = +z), seconds to film. */
const CASES: Record<string, { arena: string; p: [number, number, number]; yaw: number; secs: number }> = {
  // nose on Plaza's south wall, everything worth having behind it
  wall: { arena: "plaza", p: [20, 1.0, -102.3], yaw: 180, secs: 6 },
  // into the side of the Plaza deck's east ramp (the low end: a step too tall to climb)
  ramp: { arena: "plaza", p: [52, 1.0, -16.8], yaw: 160, secs: 6 },
};

async function film(name: string, sw: boolean): Promise<void> {
  // (the dev server reloads the page whenever a source file changes: other agents work in parallel; start over)
  for (let tries = 0; tries < 6; tries++) {
    try {
      return await take(name, sw);
    } catch (e) {
      if (!String(e).includes("destroyed")) throw e;
      console.log(name, "page reloaded, again");
    }
  }
}

async function take(name: string, sw: boolean): Promise<void> {
  const c = CASES[name];
  const out = `runs/bots2/clip-${name}`;
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  const args = sw
    ? ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"]
    : ["--use-angle=vulkan", "--enable-features=Vulkan", "--ignore-gpu-blocklist", "--enable-gpu-rasterization"];
  browser?.close();
  browser = await launchBrowser({ executablePath: "/usr/bin/chromium", headless: true, args });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto(`${RB}/?players=1&bots=1&watch&arena=${c.arena}`);
  await page.waitForFunction(() => (window as unknown as { rb?: { world?: unknown } }).rb?.world, null, {
    timeout: 30000,
  });
  await page.evaluate(() => (window as unknown as { rb: { arenaLoaded: Promise<void> } }).rb.arenaLoaded);
  const h = (c.yaw * Math.PI) / 360;
  await page.evaluate(
    `(() => { const rb = window.rb; const b = rb.world.cars[0].body;
      b.pos = { x: ${c.p[0]}, y: ${c.p[1]}, z: ${c.p[2]} }; b.vel = { x: 0, y: 0, z: 0 }; b.w = { x: 0, y: 0, z: 0 };
      b.q = { x: 0, y: ${Math.sin(h)}, z: 0, w: ${Math.cos(h)} }; rb.clip = true; })()`,
  );
  const dt = 1 / 30;
  const track: string[] = [];
  let frame = 0;
  for (let t = 0; t < c.secs; t += dt) {
    const s = await page.evaluate((dt) => {
      const rb = (
        window as unknown as {
          rb: { advance(s: number): void; world: { cars: { body: { pos: { x: number; z: number } } }[] } };
        }
      ).rb;
      rb.advance(dt);
      const p = rb.world.cars[0].body.pos;
      return `${p.x.toFixed(1)},${p.z.toFixed(1)}`;
    }, dt);
    if (frame % 15 === 0) track.push(`t${t.toFixed(1)} ${s}`);
    await page.waitForTimeout(20);
    await page.screenshot({ path: `${out}/f${String(frame++).padStart(3, "0")}.png` });
  }
  await browser.close();
  browser = null;
  if (errors.length) console.log("ERRORS:\n" + errors.join("\n"));
  console.log(name, track.join("  "));
  execFileSync("bash", [
    "-c",
    `montage $(ls ${out}/f*.png | awk 'NR%15==1') -tile 4x -geometry 400x225+2+2 ${out}/sheet.jpg`,
  ]);
  execFileSync("ffmpeg", [
    "-y",
    "-loglevel",
    "error",
    "-framerate",
    "30",
    "-i",
    `${out}/f%03d.png`,
    "-pix_fmt",
    "yuv420p",
    `${out}/clip.mp4`,
  ]);
  execFileSync("bash", ["-c", `rm ${out}/f*.png`]);
  console.log(`${out}/clip.mp4`);
}

const which = process.argv[2] ?? "wall";
const sw = process.argv.includes("--sw");
for (const n of which === "all" ? Object.keys(CASES) : [which]) await film(n, sw);
