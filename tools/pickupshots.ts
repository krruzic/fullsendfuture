// A look at every pickup / power-up spot (is it clear of props, lamps, paint, deco?): per arena one free-camera shot
// per spot from 13 m away toward the arena's middle and 6 m up, tiled into runs/pickups/spots/<arena>.jpg (the
// spot's name and position on each tile; the game's own pickup beam marks it).
// Usage: node --experimental-transform-types tools/pickupshots.ts [arena ...|all]
import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync } from "node:fs";
import { BATTLE_ARENAS } from "../src/sim/arenas/battle.ts";
import { captureUrl, launchBrowser } from "./lib/capture.ts";

const RB = await captureUrl();
const names = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const list = !names.length || names[0] === "all" ? Object.keys(BATTLE_ARENAS) : names;
const browser = await launchBrowser({
  executablePath: "/usr/bin/chromium",
  headless: true,
  args: ["--use-angle=vulkan", "--enable-features=Vulkan", "--ignore-gpu-blocklist", "--enable-gpu-rasterization"],
});
for (const name of list) {
  const def = BATTLE_ARENAS[name];
  const out = `runs/pickups/spots/${name}`;
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  const page = await browser.newPage({ viewport: { width: 800, height: 450 } });
  await page.goto(`${RB}/?players=1&arena=${name}`);
  await page.waitForFunction(() => (window as unknown as { rb?: { world?: unknown } }).rb?.world, null, {
    timeout: 60000,
  });
  await page.evaluate(() => (window as unknown as { rb: { arenaLoaded: Promise<void> } }).rb.arenaLoaded);
  await page.evaluate(() => ((window as unknown as { rb: { clip: boolean } }).rb.clip = true));
  await page.evaluate(`window.rb.advance(0.5)`);
  const spots = [
    ...def.weapons.map((w) => ({ what: w.kind as string, p: w.p })),
    ...def.powerSpots.map((p, i) => ({ what: `power${i}`, p })),
  ];
  const files: string[] = [];
  for (const [k, s] of spots.entries()) {
    const [x, y, z] = s.p;
    const l = Math.hypot(x, z);
    // from the middle's side; a spot at the middle is seen from the south
    const [dx, dz] = l > 8 ? [-x / l, -z / l] : [0, -1];
    await page.evaluate(`(() => {
      const rb = window.rb;
      const cam = rb.cams[0].cam.clone();
      cam.fov = 65; cam.aspect = 800 / 450; cam.far = 3000; cam.updateProjectionMatrix();
      cam.position.set(${x + dx * 13}, ${y + 5}, ${z + dz * 13}); cam.lookAt(${x}, ${y - 0.6}, ${z}); cam.updateMatrixWorld();
      rb.camera = () => [{ cam, rect: { x: 0, y: 0, w: rb.renderer.width, h: rb.renderer.height }, car: 0 }];
      rb.advance(0.05);
    })()`);
    await page.waitForTimeout(80);
    const f = `${out}/${String(k).padStart(2, "0")}.jpg`;
    await page.screenshot({ path: f, type: "jpeg", quality: 85 });
    execFileSync("magick", [
      f,
      "-gravity",
      "NorthWest",
      "-pointsize",
      "22",
      "-fill",
      "white",
      "-stroke",
      "black",
      "-strokewidth",
      "1",
      "-annotate",
      "+8+6",
      `${s.what} ${s.p.map((v) => +v.toFixed(1)).join(", ")}`,
      f,
    ]);
    files.push(f);
  }
  await page.close();
  execFileSync("magick", ["montage", ...files, "-tile", "4x", "-geometry", "+2+2", `runs/pickups/spots/${name}.jpg`]);
  console.log(`runs/pickups/spots/${name}.jpg`);
}
await browser.close();
process.exit(0);
