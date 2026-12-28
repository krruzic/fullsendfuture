// The arenas from the air, for the fog and the hour: the arena select's orbit (orbit@2: from another angle) and the
// top of a boost-ramp flight in the chase camera, at a list of hours (own: the arena select's): one sheet per arena, runs/arenapics/work/<tag>-<arena>.jpg.
// Usage: node --experimental-transform-types tools/arenapics.ts <tag> <arena,...> [--hours=6.9,18] [--cams=orbit,flight]
//   [--full] [--js=code run before the frames (rb)]
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { captureUrl, launchBrowser } from "./lib/capture.ts";
import { HOURS, ORBIT } from "./arenaloops.ts";

const argv = process.argv.slice(2);
const opt = (k: string, d: string) => argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const [tag, which] = argv;
const dir = "runs/arenapics/work";
mkdirSync(dir, { recursive: true });
/** A boost ramp's run-up: where, heading (degrees), and the seconds to the top of the flight. */
const FLIGHT: Record<string, number[]> = {
  roadkill: [-76, 1, 46, 180, 3],
  atomic: [48, 1, 19.9, 247.5, 3],
  downtown: [-60.6, 17, -12, 90, 3.2],
  plaza: [28, 1, -58, 90, 2.4],
};
const base = await captureUrl();
const browser = await launchBrowser({ headless: true });
for (const arena of which.split(",")) {
  const page = await browser.newPage({ viewport: { width: 1320, height: 600 } });
  page.on("pageerror", (e) => console.log("page:", String(e)));
  page.on("console", (m) => m.type() === "error" && console.log(m.text().slice(0, 600)));
  await page.goto(`${base}/?arena=${arena}&players=1&field=4&seed=29&hour=12&quality=ultra`);
  await page.waitForFunction("window.rb?.world", null, { timeout: 90000 });
  await page.evaluate("window.rb.arenaLoaded");
  const files: string[] = [];
  for (const h of opt("hours", "own").split(","))
    for (const cam of opt("cams", "orbit,flight").split(",")) {
      // (orbit@1.5: from another angle)
      const o = { ...(ORBIT[arena] ?? ORBIT.any) };
      if (cam.includes("@")) o.a = Number(cam.split("@")[1]);
      const v = cam === "flight" ? FLIGHT[arena] : null;
      if (cam === "flight" && !v) continue;
      await page.evaluate(`(async () => {
        const rb = window.rb, raf = () => new Promise(requestAnimationFrame);
        rb.clip = true;
        ${opt("js", "")}
        const v = ${JSON.stringify(v)}, o = ${JSON.stringify(o)};
        if (rb.day) rb.day.hold = ${h === "own" ? (HOURS[arena] ?? "null") : h};
        rb.mode = v ? "match" : "attract";
        rb.hud.canvas.style.display = v ? "" : "none";
        if (v) {
          // flown for real, seen by the chase camera
          rb.camera = window.__chase;
          const c = rb.world.cars[0], b = c.body, a = (v[3] * Math.PI) / 180, w = { steer: 0, brake: 0, handbrake: false, fire: false, drop: false };
          c.hp = c.T.car.hp;
          Object.assign(b, { pos: { x: v[0], y: v[1], z: v[2] }, vel: { x: Math.sin(a) * 22, y: 0, z: Math.cos(a) * 22 }, q: { x: 0, y: Math.sin(a / 2), z: 0, w: Math.cos(a / 2) }, w: { x: 0, y: 0, z: 0 } });
          for (let k = 0; k < v[4] * 60; k++) {
            const nose = 2 * (b.q.y * b.q.z - b.q.w * b.q.x), up = k > 45;
            rb.override[0] = { ...w, throttle: 1, wings: up, pitch: up ? Math.max(-1, Math.min(1, (nose + 0.1) * 2.5)) : 0 };
            rb.advance(1 / 60);
          }
          for (let i = 0; i < 8; i++) await raf();
          return;
        }
        const cam = (window.__cam ??= rb.cams[0].cam.clone()), size = rb.world.arena.def.size;
        cam.near = 1; cam.far = 2400; cam.aspect = innerWidth / innerHeight; cam.fov = o.fov ?? 50;
        const r = o.r ?? size * (o.k ?? 0.62);
        cam.position.set(Math.sin(o.a) * r, o.y ?? r * 0.42, Math.cos(o.a) * r);
        cam.lookAt(...(o.at ?? [0, 0, 0]));
        cam.updateProjectionMatrix(); cam.updateMatrixWorld();
        window.__chase ??= rb.camera;
        rb.camera = () => [{ cam, rect: { x: 0, y: 0, w: rb.renderer.width, h: rb.renderer.height }, car: 0 }];
        for (let i = 0; i < 4; i++) await raf();
        if (rb.day?.cost.probes) rb.renderer.gfx.screen.without(() => { rb.renderer.once.begin(); rb.renderer.probeCam?.all(); });
        for (let i = 0; i < 25; i++) { rb.advance(0.02); await raf(); }
      })()`);
      const f = `${dir}/${tag}-${arena}-${cam}-${h}.png`;
      await page.screenshot({ path: f });
      files.push(f);
    }
  execFileSync("magick", [
    "montage",
    "-label",
    "%t",
    ...files,
    "-resize",
    argv.includes("--full") ? "1320x" : "900x",
    "-tile",
    `${opt("cams", "orbit,flight").split(",").length}x`,
    "-geometry",
    "+3+3",
    "-quality",
    "90",
    `${dir}/${tag}-${arena}.jpg`,
  ]);
  console.log(`${dir}/${tag}-${arena}.jpg`);
  await page.close();
}
await browser.close();
