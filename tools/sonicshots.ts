// Sonic blast clips (docs/decisions.md "Sonic FX"), dev server running (:5230): one full-frame camera per scene,
// stepped at 30 fps of game time -> runs/sonicfx/<tag>/<scene>-<arena>.mp4, <scene>-<arena>/f*.jpg, sheet.jpg.
//   node --experimental-transform-types --no-warnings tools/sonicshots.ts <scene|all> [--arena=test,stadium,...]
//     [--tag=restore] [--look=orig] [--size=1600x900] [--url=http://localhost:5230]
// Scenes: rival (P2's chase view, the shooter 20 m ahead), shooter (P1's own chase view), air (P1 fires 12 m up over
// P2, a camera off to the side), close (P2 parked 8 m away, its view), perf (4 players at 1080p firing on repeat,
// blasts frozen in flight, frame times with the domes shown vs hidden).
import { captureUrl, encodeFrames, launchBrowser } from "./lib/capture.ts";
import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync } from "node:fs";

/** The capture server of this working tree (tools/lib/capture.ts), not the playtest server. */
const RB = await captureUrl();

const arg = (k: string, d: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const which = process.argv[2] ?? "all";
const arenas = arg("arena", "test").split(",");
const tag = arg("tag", "restore");
const url = arg("url", RB);
const look = arg("look", "");
const [W, H] = arg("size", "1600x900").split("x").map(Number);

interface Scene {
  players: number;
  secs: number;
  /** Seconds at which P1 fires. */
  fire: number[];
  /** P2's distance ahead of P1 (m) and P1's height over the floor when it fires. */
  gap: number;
  air?: number;
  /** Camera: a car's chase cam, or an offset from the midpoint (right, up, back in P1's frame). */
  cam: number | [number, number, number];
}

const S: Record<string, Scene> = {
  rival: { players: 2, secs: 2.4, fire: [0.4], gap: 20, cam: 1 },
  shooter: { players: 2, secs: 2.2, fire: [0.4], gap: 20, cam: 0 },
  air: { players: 2, secs: 2.4, fire: [0.5], gap: 9, air: 12, cam: [34, 8, 4] },
  close: { players: 2, secs: 2, fire: [0.4], gap: 8, cam: 1 },
  wide: { players: 2, secs: 2.2, fire: [0.4], gap: 20, cam: [0, 46, 44] },
};

/** Puts P1 on its spawn (or up in the air) and P2 `gap` m ahead facing it; returns the page-side setup code. */
const setup = (sc: Scene) => `(() => {
  const rb = window.rb, w = rb.world, sp = w.spec.arena.spawns[0];
  const yaw = sp.yaw, fx = Math.sin(yaw), fz = Math.cos(yaw);
  const ground = (x, z) => { const h = w.arena.world.raycast({x, y: 60, z}, {x: 0, y: -1, z: 0}, 120); return h ? h.point.y : 0; };
  const put = (c, x, z, yw, up) => { const b = c.body; b.pos = {x, y: ground(x, z) + 1.2 + (up || 0), z}; b.vel = {x: 0, y: 0, z: 0};
    b.q = {x: 0, y: Math.sin(yw / 2), z: 0, w: Math.cos(yw / 2)}; };
  put(w.cars[0], sp.p[0], sp.p[2], yaw);
  put(w.cars[1], sp.p[0] + fx * ${sc.gap}, sp.p[2] + fz * ${sc.gap}, yaw + Math.PI);
  for (const c of w.cars) { c.weapon = "sonic"; c.ammo = 99; }
  window.__sc = { x: sp.p[0], z: sp.p[2], fx, fz, air: ${sc.air ?? 0} };
})()`;

function director(rb: any, cam: number | number[]): void {
  rb.camera = (dt: number) => {
    const w = rb.world;
    const R = { x: 0, y: 0, w: rb.renderer.width, h: rb.renderer.height };
    if (typeof cam === "number") {
      const cc = rb.cams[cam];
      cc.cam.aspect = R.w / R.h;
      if (dt > 0) cc.update(w.cars[cam], dt, false, w.arena.world, w.time);
      cc.cam.updateProjectionMatrix();
      return [{ cam: cc.cam, rect: R, car: cam }];
    }
    const s = (window as any).__sc;
    const a = w.cars[0].body.pos,
      b = w.cars[1].body.pos;
    const mx = (a.x + b.x) / 2,
      my = Math.min(a.y, b.y),
      mz = (a.z + b.z) / 2;
    // right of P1's facing, up, and back along it
    const rx = s.fz,
      rz = -s.fx;
    const c = rb.__dirCam ?? (rb.__dirCam = new rb.cams[0].cam.constructor(55, 1, 0.3, 1200));
    c.position.set(mx + rx * cam[0] - s.fx * cam[2], my + cam[1], mz + rz * cam[0] - s.fz * cam[2]);
    c.lookAt(mx, my + 3, mz);
    c.aspect = R.w / R.h;
    c.updateProjectionMatrix();
    return [{ cam: c, rect: R, car: -1 }];
  };
}

async function run(name: string, arena: string): Promise<void> {
  const sc = S[name];
  const out = `runs/sonicfx/${tag}/${name}-${arena}`;
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  const args = [
    "--use-angle=vulkan",
    "--enable-features=Vulkan",
    "--ignore-gpu-blocklist",
    "--enable-gpu-rasterization",
  ];
  const browser = await launchBrowser({ executablePath: "/usr/bin/chromium", headless: true, args });
  const page = await browser.newPage({ viewport: { width: W, height: H } });
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  const lk = look ? `&sonicfx=${look}` : "";
  await page.goto(`${url}/?players=${sc.players}&arena=${arena}&weapon=sonic&cars=vortex,stomper${lk}`);
  await page.waitForTimeout(2500);
  await page.waitForFunction(() => (window as any).rb?.world, null, { timeout: 30000 });
  await page.evaluate(() => (window as any).rb.arenaLoaded);
  await page.evaluate(`(() => { const rb = window.rb; rb.advance(0.5); ${setup(sc)}; rb.clip = true; })()`);
  await page.evaluate(`(${director.toString()})(window.rb, ${JSON.stringify(sc.cam)})`);
  await page.evaluate("window.rb.advance(0.3)");
  await page.waitForTimeout(600);
  const every = 1 / 30;
  let frame = 0;
  for (let t = 0; t < sc.secs; t += every) {
    const firing = sc.fire.some((f) => t >= f - 1e-6 && t < f + 0.1);
    // the air scene: P1 is held up there until it fires
    if (sc.air && t < (sc.fire[0] ?? 0))
      await page.evaluate(`(() => { const w = window.rb.world, s = window.__sc, b = w.cars[0].body;
        b.pos = {x: s.x, y: b.pos.y < s.air ? s.air + 1 : b.pos.y, z: s.z}; b.vel = {x: 0, y: 1, z: 0}; })()`);
    await page.evaluate(
      ([f, dt]) => {
        const rb = (window as any).rb;
        const base = { steer: 0, throttle: 0, brake: 0, pitch: 0, handbrake: false, wings: false, drop: false };
        rb.override[0] = { ...base, fire: f };
        rb.override[1] = { ...base, fire: false };
        rb.advance(dt);
      },
      [firing, every] as const,
    );
    await page.screenshot({ path: `${out}/f${String(frame++).padStart(3, "0")}.jpg`, type: "jpeg", quality: 90 });
  }
  await browser.close();
  if (errors.length) console.log("ERRORS:\n" + errors.slice(0, 5).join("\n"));
  const pick = Array.from({ length: Math.ceil(frame / 4) }, (_, i) => `${out}/f${String(i * 4).padStart(3, "0")}.jpg`);
  execFileSync("magick", ["montage", ...pick, "-tile", "6x", "-geometry", "480x270+2+2", `${out}/sheet.jpg`]);
  await encodeFrames(`${out}/f%03d.jpg`, `runs/sonicfx/${tag}/${name}-${arena}.mp4`);
  console.log(name, arena, frame, "frames");
}

/**
 * GPU / frame cost at 4 players 1080p: four blasts in flight at once (ages 0.15-0.9 s, frozen), every view inside or
 * near one; N renders timed with a 1-pixel readback each, the domes shown vs hidden (sprites included either way).
 */
async function perf(arena: string): Promise<void> {
  const args = [
    "--use-angle=vulkan",
    "--enable-features=Vulkan",
    "--ignore-gpu-blocklist",
    "--enable-gpu-rasterization",
  ];
  const browser = await launchBrowser({ executablePath: "/usr/bin/chromium", headless: true, args });
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  await page.goto(`${url}/?players=4&arena=${arena}&weapon=sonic`);
  await page.waitForTimeout(2500);
  await page.waitForFunction(() => (window as any).rb?.world, null, { timeout: 30000 });
  await page.evaluate(() => (window as any).rb.arenaLoaded);
  const r = await page.evaluate(() => {
    const rb = (window as any).rb;
    rb.advance(0.5);
    rb.clip = true;
    const w = rb.world;
    for (const c of w.cars) {
      c.weapon = "sonic";
      c.ammo = 99;
    }
    const base = { steer: 0, throttle: 0, brake: 0, pitch: 0, handbrake: false, wings: false, drop: false };
    // staggered: car 0 first, car 3 last
    for (let i = 0; i < 4; i++) {
      w.cars.forEach((_: unknown, j: number) => (rb.override[j] = { ...base, fire: j === i }));
      rb.advance(0.05);
      w.cars.forEach((_: unknown, j: number) => (rb.override[j] = { ...base, fire: false }));
      rb.advance(0.2);
    }
    const gl = rb.renderer.gl.getContext();
    const px = new Uint8Array(4);
    const time = (n: number) => {
      const t: number[] = [];
      for (let k = 0; k < n; k++) {
        const t0 = performance.now();
        rb.frame();
        gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
        t.push(performance.now() - t0);
      }
      t.sort((a, b) => a - b);
      return { median: t[Math.floor(n / 2)], p90: t[Math.floor(n * 0.9)] };
    };
    const live = rb.world.waves.length;
    const show = (on: boolean) => (rb.fx.sonic.root.visible = on);
    time(30);
    const on: any[] = [],
      off: any[] = [];
    for (let k = 0; k < 4; k++) {
      show(true);
      on.push(time(60));
      show(false);
      off.push(time(60));
    }
    show(true);
    rb.frame();
    return { live, on, off };
  });
  mkdirSync(`runs/sonicfx/${tag}`, { recursive: true });
  await page.screenshot({ path: `runs/sonicfx/${tag}/perf-${arena}.jpg`, type: "jpeg", quality: 90 });
  await browser.close();
  const med = (xs: { median: number; p90: number }[], k: "median" | "p90") =>
    xs.map((x) => x[k]).sort((a, b) => a - b)[Math.floor(xs.length / 2)];
  console.log(
    `perf ${arena}: ${r.live} blasts, frame ms on ${med(r.on, "median").toFixed(2)} (p90 ${med(r.on, "p90").toFixed(2)})` +
      ` vs off ${med(r.off, "median").toFixed(2)} (p90 ${med(r.off, "p90").toFixed(2)})`,
  );
}

if (which === "perf") {
  for (const a of arenas) await perf(a);
  process.exit(0);
}
const names = which === "all" ? ["rival", "shooter", "air"] : which.split(",");
for (const a of arenas)
  for (const n of names)
    for (let k = 0; ; k++)
      try {
        await run(n, a);
        break;
      } catch (e) {
        if (k >= 2) throw e;
        console.log(n, "retry:", String(e).split("\n")[0]);
      }
