// How findable is each pickup: every weapon and power-up put on one clear lane of an arena, seen at chase height in a
// quarter view of a 1080p screen (960 x 540) from 80 and 30 m, tiled into runs/pickups/glow/<tag>-<arena>.jpg.
// Usage: node --experimental-transform-types tools/pickupglow.ts [arena ...] [--tag=after]   (default: dungeon plaza)
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { captureUrl, launchBrowser } from "./lib/capture.ts";

const RB = await captureUrl();
const tag = process.argv.find((a) => a.startsWith("--tag="))?.slice(6) ?? "after";
const names = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const W = 960,
  H = 540;
const out = "runs/pickups/glow";
mkdirSync(`${out}/raw`, { recursive: true });
const browser = await launchBrowser({ headless: true });
for (const name of names.length ? names : ["dungeon", "plaza"]) {
  const page = await browser.newPage({ viewport: { width: W, height: H } });
  await page.goto(`${RB}/?players=1&arena=${name}`);
  await page.waitForFunction(() => (window as unknown as { rb?: { world?: unknown } }).rb?.world, null, {
    timeout: 60000,
  });
  await page.evaluate(() => (window as unknown as { rb: { arenaLoaded: Promise<void> } }).rb.arenaLoaded);
  const found = (await page.evaluate(`(() => {
    const rb = window.rb; rb.clip = true; rb.advance(0.5);
    const cw = rb.world.arena.world, D = { x: 0, y: -1, z: 0 };
    const floor = (x, z) => cw.raycast({ x, y: 6, z }, D, 9);
    let best = null;
    for (let x = -100; x <= 100 && !best; x += 5) for (let z = -100; z <= 100 && !best; z += 5) for (let a = 0; a < 360; a += 15) {
      const s = Math.sin(a * Math.PI / 180), c = Math.cos(a * Math.PI / 180);
      const g = floor(x, z), e = floor(x + s * 86, z + c * 86);
      if (!g || !e || Math.abs(g.point.y - e.point.y) > 0.3 || g.normal.y < 0.99 || e.normal.y < 0.99) continue;
      let ok = true;
      for (const o of [-3, 0, 3]) for (const h of [0.6, 3.5])
        if (cw.raycast({ x: x + c * o, y: g.point.y + h, z: z - s * o }, { x: s, y: 0, z: c }, 95)) ok = false;
      if (ok) { best = { x, y: g.point.y, z, s, c }; break; }
    }
    window.lane = best;
    return best && { ...best, kinds: [...rb.world.pickups.map((p, i) => ["w", i, p.kind]), ...rb.world.powers.map((p, i) => ["p", i, p.kind])] };
  })()`)) as { kinds: [string, number, string][] } | null;
  if (!found) {
    console.log(`${name}: no clear lane`);
    continue;
  }
  const seen = new Set<string>();
  const kinds = found.kinds.filter(([, , k]) => !seen.has(k) && seen.add(k));
  const files: string[] = [];
  for (const d of [80, 30])
    for (const [set, i, kind] of kinds) {
      await page.evaluate(`(() => {
        const rb = window.rb, L = window.lane, w = rb.world;
        const at = { x: L.x + L.s * ${d}, y: L.y + 1.2, z: L.z + L.c * ${d} };
        w.pickups.forEach((p, i) => { const on = "${set}" === "w" && i === ${i}; p.readyAt = on ? 0 : 1e9; if (on) p.pos = { ...at }; });
        w.powerPos0 ??= w.powerPos.bind(w);
        w.powers.forEach((p, i) => (p.readyAt = "${set}" === "p" && i === ${i} ? 0 : 1e9));
        w.powerPos = () => at;
        const b = w.cars[0].body;
        b.pos = { x: L.x, y: b.pos.y, z: L.z }; b.vel = { x: 0, y: 0, z: 0 };
        const cam = rb.cams[0].cam.clone();
        cam.fov = 65; cam.aspect = ${W / H}; cam.far = 3000; cam.updateProjectionMatrix();
        cam.position.set(L.x, L.y + 3, L.z); cam.lookAt(at.x, L.y + 3, at.z); cam.updateMatrixWorld();
        rb.camera = () => [{ cam, rect: { x: 0, y: 0, w: rb.renderer.width, h: rb.renderer.height }, car: 0 }];
        for (let k = 0; k < 40; k++) rb.advance(0.05);
      })()`);
      await page.waitForTimeout(80);
      const f = `${out}/raw/${tag}-${name}-${d}-${kind}.png`;
      await page.screenshot({ path: f });
      execFileSync("magick", [
        ...[f, "-gravity", "center", "-crop", "200x300+0-20", "+repage", "-resize", "150%", "-gravity", "NorthWest"],
        ...["-pointsize", "22", "-fill", "white", "-annotate", "+8+6", `${kind} ${d} m`, f.replace(".png", ".jpg")],
      ]);
      files.push(f.replace(".png", ".jpg"));
    }
  await page.close();
  const sheet = `${out}/${tag}-${name}.jpg`;
  execFileSync("magick", ["montage", ...files, "-tile", `${kinds.length}x`, "-geometry", "+2+2", sheet]);
  console.log(sheet, kinds.map((k) => k[2]).join(" "));
}
await browser.close();
process.exit(0);
