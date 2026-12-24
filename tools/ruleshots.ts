// Clips of the rules presets (data/rules.json) with CPU drivers in every seat (?watch): opens the dev server (:5230)
// in headless Chromium, skips into the match, grabs a frame every `every` s of game time, writes PNGs, a contact
// sheet and an mp4 to runs/rules/<name>/. Usage: node --experimental-transform-types tools/ruleshots.ts [name|all]
// [--sw] (names below).
import { captureUrl, launchBrowser } from "./lib/capture.ts";
import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync } from "node:fs";

/** The capture server of this working tree (tools/lib/capture.ts), not the playtest server. */
const RB = await captureUrl();

interface Clip {
  url: string;
  skip: number;
  secs: number;
  every: number;
  size?: [number, number];
}

const C: Record<string, Clip> = {
  chaos: { url: "rules=chaos&arena=stadium&players=2", skip: 14, secs: 10, every: 0.5, size: [1280, 1080] },
  moon: { url: "rules=moon&arena=atomic&players=1", skip: 6, secs: 8, every: 0.4 },
  kaiju: { url: "rules=kaiju&arena=plaza&players=1", skip: 5, secs: 8, every: 0.4 },
  micro: { url: "rules=micro&arena=melee&players=1", skip: 5, secs: 6, every: 0.4 },
  lava: { url: "rules=lava&arena=tundra&players=2", skip: 27, secs: 10, every: 0.5, size: [1280, 1080] },
  survivor: { url: "rules=survivor&arena=stadium&players=1&time=1", skip: 40, secs: 8, every: 0.5 },
  hill: { url: "rules=hill&arena=melee&players=2", skip: 8, secs: 8, every: 0.5, size: [1280, 1080] },
  tag: { url: "rules=tag&arena=downtown&players=4", skip: 6, secs: 8, every: 0.5, size: [1920, 1080] },
  pinball: { url: "rules=pinball&arena=atomic&players=1", skip: 6, secs: 8, every: 0.4 },
  derby: { url: "rules=derby&arena=stadium&players=4", skip: 8, secs: 8, every: 0.5, size: [1920, 1080] },
  bomb: { url: "bomb=1&arena=melee&players=2&knockouts=1", skip: 8, secs: 10, every: 0.5, size: [1280, 1080] },
  meteors: { url: "meteors=heavy&arena=stadium&players=1", skip: 6, secs: 6, every: 0.3 },
};

async function run(name: string, sw: boolean): Promise<void> {
  const c = C[name];
  const out = `runs/rules/${name}`;
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  const args = sw
    ? ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"]
    : ["--use-angle=vulkan", "--enable-features=Vulkan", "--ignore-gpu-blocklist", "--enable-gpu-rasterization"];
  const browser = await launchBrowser({ executablePath: "/usr/bin/chromium", headless: true, args });
  const [w, h] = c.size ?? [1280, 720];
  const page = await browser.newPage({ viewport: { width: w, height: h } });
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  await page.goto(`${RB}/?watch&bots=4&seed=3&${c.url}`);
  await page.waitForFunction(() => (window as unknown as { rb?: { world?: unknown } }).rb?.world, null, {
    timeout: 30000,
  });
  await page.evaluate(() => (window as unknown as { rb: { arenaLoaded: Promise<void> } }).rb.arenaLoaded);
  const adv = (s: number) =>
    page.evaluate((s) => (window as unknown as { rb: { advance(s: number): void } }).rb.advance(s), s);
  await adv(c.skip);
  let frame = 0;
  for (let t = 0; t < c.secs; t += c.every) {
    await adv(c.every);
    await page.waitForTimeout(60);
    await page.screenshot({ path: `${out}/f${String(frame++).padStart(3, "0")}.jpg`, quality: 85 });
  }
  await browser.close();
  if (errors.length) console.log(`${name} ERRORS:\n` + errors.slice(0, 8).join("\n"));
  const tile = w > 1300 ? "4x" : "5x";
  execFileSync("bash", ["-c", `montage ${out}/f*.jpg -tile ${tile} -geometry ${w / 4}x${h / 4}+2+2 ${out}/sheet.jpg`]);
  try {
    execFileSync("ffmpeg", [
      "-y",
      "-loglevel",
      "error",
      "-framerate",
      String(Math.round(1 / c.every)),
      "-i",
      `${out}/f%03d.jpg`,
      "-pix_fmt",
      "yuv420p",
      "-vf",
      "scale=trunc(iw/2)*2:trunc(ih/2)*2",
      `${out}/clip.mp4`,
    ]);
  } catch {
    /* optional */
  }
  console.log(`${out}/sheet.jpg`);
}

const name = process.argv[2] ?? "chaos";
const sw = process.argv.includes("--sw");
for (const n of name === "all" ? Object.keys(C) : [name]) await run(n, sw);
