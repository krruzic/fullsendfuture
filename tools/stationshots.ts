// The Station, photographed: named views (tools/lib/stationViews.ts) at an hour and a moment of its timetable, from a free
// camera or a car's own, one player or a quarter of a split screen. Pictures go to runs/station/<tag>/ of the main tree.
//   node --experimental-transform-types tools/stationshots.ts <tag> [view ...|all] [--hour=17.5] [--quality=high] [--url=...]
import { mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { captureUrl, launchBrowser } from "./lib/capture.ts";
import { VIEWS } from "./lib/stationViews.ts";

const args = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const flag = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
const tag = args[0] ?? "now";
const want = args.slice(1);
const list = VIEWS.filter((v) => !want.length || want[0] === "all" || want.some((w) => v.name.startsWith(w)));
const out = `${homedir()}/Projects/rushbattle/runs/station/${tag}`;
mkdirSync(out, { recursive: true });
const RB = await captureUrl();
const browser = await launchBrowser({ executablePath: "/usr/bin/chromium", headless: true });
const groups = new Map<string, typeof list>();
for (const v of list) {
  const k = `${v.players ?? 1}|${flag("hour") ?? v.hour ?? "own"}|${v.size?.join("x") ?? "1600x900"}`;
  groups.set(k, [...(groups.get(k) ?? []), v]);
}
for (const [k, views] of groups) {
  const [players, hour, size] = k.split("|");
  const [width, height] = size.split("x").map(Number);
  const page = await browser.newPage({ viewport: { width, height } });
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  await page.goto(`${RB}/?players=${players}&arena=station&hour=${hour}&seed=1&quality=${flag("quality") ?? "high"}`);
  await page.waitForFunction(() => (window as unknown as { rb?: { world?: unknown } }).rb?.world, null, {
    timeout: 90000,
  });
  await page.evaluate(() => (window as unknown as { rb: { arenaLoaded: Promise<void> } }).rb.arenaLoaded);
  await page.evaluate("window.rb.clip = true; window.rb.advance(0.5)");
  // (in the order of their moments: the battle only runs forward)
  for (const v of views.sort((a, b) => (a.t ?? 0) - (b.t ?? 0))) {
    await page.evaluate(`(() => {
      const rb = window.rb, v = ${JSON.stringify(v)}, w = rb.world;
      const idle = { steer: 0, throttle: 0, brake: 0, pitch: 0, handbrake: false, wings: false, fire: false, drop: false };
      const place = (i, c) => {
        const b = w.cars[i].body, a = (-c.to * Math.PI) / 360, s = Math.sin(2 * a), k = Math.cos(2 * a);
        b.pos = { x: -c.e, y: c.y + 0.9, z: c.n };
        b.q = { x: 0, y: Math.sin(a), z: 0, w: Math.cos(a) };
        b.vel = { x: s * (c.v ?? 0), y: 0, z: k * (c.v ?? 0) };
        b.w = { x: 0, y: 0, z: 0 };
      };
      rb.camera = null;
      const lead = v.run ?? 1;
      if (v.t !== undefined) while (w.time < v.t - lead) {
        w.cars.forEach((_, i) => { place(i, (v.cars ?? [])[i] ?? { e: 6 + 3 * i, y: 0, n: 5, to: 0 }); rb.override[i] = idle; });
        rb.advance(Math.min(0.5, Math.max(1 / 60, v.t - lead - w.time)));
      }
      w.cars.forEach((c, i) => {
        const at = (v.cars ?? [])[i];
        if (!at) return;
        place(i, at);
        rb.override[i] = { ...idle, throttle: at.v || at.go ? (at.throttle ?? 0.6) : 0, steer: at.steer ?? 0 };
      });
      rb.advance(v.t !== undefined ? Math.max(0.02, v.t - w.time) : lead);
      if (v.cam) {
        const cam = rb.cams[0].cam.clone(), [e, y, n] = v.cam.p, [ae, ay, an] = v.cam.at;
        cam.fov = v.cam.fov ?? 62; cam.aspect = ${width} / ${height}; cam.near = v.cam.near ?? 0.1; cam.far = 3000;
        cam.updateProjectionMatrix();
        if (v.cam.up) cam.up.set(-v.cam.up[0], v.cam.up[1], v.cam.up[2]);
        cam.position.set(-e, y, n); cam.lookAt(-ae, ay, an); cam.updateMatrixWorld();
        rb.camera = () => [{ cam, rect: { x: 0, y: 0, w: rb.renderer.width, h: rb.renderer.height }, car: 0 }];
        rb.advance(1 / 60);
      }
    })()`);
    if (v.cam) await page.evaluate("window.rb.hud.canvas.style.display = 'none'");
    else await page.evaluate("window.rb.hud.canvas.style.display = ''");
    await page.waitForTimeout(120);
    await page.screenshot({ path: `${out}/${v.name}.jpg`, type: "jpeg", quality: 92 });
    console.log(`${out}/${v.name}.jpg`);
  }
  if (errors.length) console.log("console:\n  " + [...new Set(errors)].slice(0, 8).join("\n  "));
  await page.close();
}
await browser.close();
