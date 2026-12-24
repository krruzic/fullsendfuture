// Car explosion clips (docs/decisions.md "Car explosions"), dev server running (:5230): one full-frame camera per
// scene, stepped at 30 fps of game time -> runs/boomfx/<tag>/<scene>-<arena>.mp4, <scene>-<arena>/f*.jpg, sheet.jpg.
//   node --experimental-transform-types --no-warnings tools/boomshots.ts <scene,...|all> [--arena=stadium,tundra,melee]
//     [--tag=after] [--size=1600x900] [--url=http://localhost:5230] [--noboom: without this layer, the before]
// Scenes: near / far (P1's chase cam, P2 parked 10 / 40 m ahead and killed by an RPG), pileup (four cars nose to nose
// all wrecked at once, a camera off to the side), causes (plasma / roof crash / stuck self-wreck side by side), perf
// (4 players 1080p, the four cars blown up together over and over: frame ms with the explosions vs without; --lite
// for the mobile preset).
import { type Page } from "playwright-core";
import { captureUrl, encodeFrames, launchBrowser } from "./lib/capture.ts";
import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync } from "node:fs";

/** The capture server of this working tree (tools/lib/capture.ts), not the playtest server. */
const RB = await captureUrl();

const arg = (k: string, d: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const which = process.argv[2] ?? "all";
const arenas = arg("arena", "stadium,tundra,melee").split(",");
const tag = arg("tag", "after");
const url = arg("url", RB);
const [W, H] = arg("size", "1600x900").split("x").map(Number);

interface Scene {
  players: number;
  secs: number;
  /** Page code that places the cars (window.__sc gets the frame). */
  place: string;
  /** [time, page code run inside a sim tick: kills] */
  kills: [number, string][];
  /** A car's chase cam, or a fixed camera offset (right, up, back) from the scene centre. */
  cam: number | [number, number, number];
}

const PLACE = (gaps: [number, number][]) => `
  const w = rb.world, sp = w.spec.arena.spawns[0];
  const yaw = sp.yaw, fx = Math.sin(yaw), fz = Math.cos(yaw), rx = fz, rz = -fx;
  const ground = (x, z) => { const h = w.arena.world.raycast({x, y: 60, z}, {x: 0, y: -1, z: 0}, 120); return h ? h.point.y : 0; };
  const put = (c, x, z, yw) => { const b = c.body; b.pos = {x, y: ground(x, z) + 1.2, z}; b.vel = {x: 0, y: 0, z: 0};
    b.q = {x: 0, y: Math.sin(yw / 2), z: 0, w: Math.cos(yw / 2)}; };
  ${JSON.stringify(gaps)}.forEach(([ahead, side], i) => put(w.cars[i], sp.p[0] + fx * ahead + rx * side,
    sp.p[2] + fz * ahead + rz * side, yaw + (i ? Math.PI * (0.5 + 0.37 * i) : 0)));
  const n = w.cars.length, cx = w.cars.reduce((a, c) => a + c.body.pos.x, 0) / n;
  window.__sc = { x: cx, z: w.cars.reduce((a, c) => a + c.body.pos.z, 0) / n, fx, fz };`;

const kill = (car: number, killer: number, weapon: string, pre = "") =>
  `{ const w = rb.world, c = w.cars[${car}]; ${pre} w.kill(c, ${killer}, "${weapon}"); }`;

const S: Record<string, Scene> = {
  near: {
    players: 2,
    secs: 3.5,
    place: PLACE([
      [0, 0],
      [10, 0],
    ]),
    kills: [[0.4, kill(1, 0, "rocket")]],
    cam: 0,
  },
  far: {
    players: 2,
    secs: 3.5,
    place: PLACE([
      [0, 0],
      [40, 0],
    ]),
    kills: [[0.4, kill(1, 0, "rocket")]],
    cam: 0,
  },
  pileup: {
    players: 4,
    secs: 4,
    place: PLACE([
      [16, -3],
      [19, 3],
      [22, -2],
      [18, 7],
    ]),
    kills: [0, 1, 2, 3].map((i) => [0.4 + i * 0.05, kill(i, (i + 1) % 4, ["plasma", "gatling", "rocket", "mine"][i])]),
    cam: [22, 8, 2],
  },
  causes: {
    players: 4,
    secs: 4,
    place: PLACE([
      [18, -12],
      [18, -4],
      [18, 4],
      [18, 12],
    ]),
    kills: [
      [0.4, kill(0, 1, "plasma")],
      [0.4, kill(1, 0, "gatling")],
      [0.4, kill(2, 2, "wreck", "c.body.roofHit = 99;")],
      [0.4, kill(3, 3, "wreck", "c.stuckT = 99;")],
    ],
    cam: [0, 11, 28],
  },
};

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
    const ground = w.arena.world.raycast({ x: s.x, y: 60, z: s.z }, { x: 0, y: -1, z: 0 }, 120);
    const my = ground ? ground.point.y : 0;
    const c = rb.__dirCam ?? (rb.__dirCam = new rb.cams[0].cam.constructor(55, 1, 0.3, 1200));
    // right of P1's facing, up, and back along it
    c.position.set(s.x + s.fz * cam[0] - s.fx * cam[2], my + cam[1], s.z - s.fx * cam[0] - s.fz * cam[2]);
    c.lookAt(s.x, my + 2.5, s.z);
    c.aspect = R.w / R.h;
    c.updateProjectionMatrix();
    return [{ cam: c, rect: R, car: -1 }];
  };
}

async function open(players: number, arena: string, w: number, h: number, extra = "") {
  const args = [
    "--use-angle=vulkan",
    "--enable-features=Vulkan",
    "--ignore-gpu-blocklist",
    "--enable-gpu-rasterization",
  ];
  const browser = await launchBrowser({ executablePath: "/usr/bin/chromium", headless: true, args });
  const page = await browser.newPage({ viewport: { width: w, height: h } });
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  await page.goto(`${url}/?players=${players}&arena=${arena}&weapon=gatling${extra}`);
  await page.waitForTimeout(2500);
  await page.waitForFunction(() => (window as any).rb?.world, null, { timeout: 30000 });
  await page.evaluate(() => (window as any).rb.arenaLoaded);
  return { browser, page, errors };
}

/** Runs `js` inside the next sim tick (after the world steps, before the game reads its events). */
const inTick = (page: Page, js: string) =>
  page.evaluate(`(() => { const rb = window.rb, w = rb.world, st = w.step;
    w.step = function (c) { st.call(w, c); w.step = st; ${js} }; })()`);

async function run(name: string, arena: string): Promise<void> {
  const sc = S[name];
  const out = `runs/boomfx/${tag}/${name}-${arena}`;
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  const { browser, page, errors } = await open(
    sc.players,
    arena,
    W,
    H,
    process.argv.includes("--noboom") ? "&noboom" : "",
  );
  await page.evaluate(`(() => { const rb = window.rb; rb.advance(0.5); ${sc.place}; rb.clip = true; })()`);
  await page.evaluate(`(${director.toString()})(window.rb, ${JSON.stringify(sc.cam)})`);
  await page.evaluate("window.rb.advance(0.3)");
  await page.waitForTimeout(600);
  const every = 1 / 30;
  const pending = [...sc.kills].sort((a, b) => a[0] - b[0]);
  let frame = 0;
  for (let t = 0; t < sc.secs; t += every) {
    const now = pending.filter((k) => k[0] <= t + 1e-6);
    if (now.length) {
      await inTick(page, now.map((k) => k[1]).join(""));
      pending.splice(0, now.length);
    }
    await page.evaluate((dt) => {
      const rb = (window as any).rb;
      const base = {
        steer: 0,
        throttle: 0,
        brake: 0,
        pitch: 0,
        handbrake: false,
        wings: false,
        drop: false,
        fire: false,
      };
      rb.world.cars.forEach((_: unknown, i: number) => (rb.override[i] = base));
      rb.advance(dt);
    }, every);
    await page.screenshot({ path: `${out}/f${String(frame++).padStart(3, "0")}.jpg`, type: "jpeg", quality: 90 });
  }
  await browser.close();
  if (errors.length) console.log("ERRORS:\n" + errors.slice(0, 5).join("\n"));
  const pick = Array.from({ length: Math.ceil(frame / 5) }, (_, i) => `${out}/f${String(i * 5).padStart(3, "0")}.jpg`);
  execFileSync("magick", ["montage", ...pick, "-tile", "6x", "-geometry", "480x270+2+2", `${out}/sheet.jpg`]);
  await encodeFrames(`${out}/f%03d.jpg`, `runs/boomfx/${tag}/${name}-${arena}.mp4`);
  console.log(name, arena, frame, "frames");
}

/**
 * 4 players at 1080p, the four cars wrecked together every 1.5 s (respawned in place), each view near the blasts:
 * frames timed with a 1-pixel readback, explosions on vs a run without any kills.
 */
async function perf(arena: string): Promise<void> {
  const lite = process.argv.includes("--lite");
  const { browser, page } = await open(
    4,
    arena,
    1920,
    1080,
    (lite ? "&fxlite" : "") + (process.argv.includes("--noboom") ? "&noboom" : ""),
  );
  const r = await page.evaluate(`(() => {
    const rb = window.rb; rb.advance(0.5); ${PLACE([
      [12, -3],
      [15, 3],
      [18, -2],
      [14, 7],
    ])}; rb.clip = true;
    const gl = rb.renderer.gl.getContext(), px = new Uint8Array(4);
    const base = { steer: 0, throttle: 0, brake: 0, pitch: 0, handbrake: false, wings: false, drop: false, fire: false };
    w.cars.forEach((_, i) => (rb.override[i] = base));
    const run = (boom) => {
      const t = [], cpu = [];
      for (let k = 0; k < 360; k++) {
        if (boom && k % 90 === 0) {
          const st = w.step;
          w.step = function (c) { st.call(w, c); w.step = st;
            w.cars.forEach((car, i) => { car.alive = true; car.hp = car.T.car.hp; w.kill(car, (i + 1) % 4, "rocket"); }); };
        }
        const t0 = performance.now();
        rb.advance(1 / 60);
        const t1 = performance.now();
        rb.frame();
        gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
        t.push(performance.now() - t0);
        cpu.push(t1 - t0);
      }
      const spikes = [0, 90, 180, 270].map((i) => Math.max(t[i], t[i + 1], t[i + 2]).toFixed(1)).join("/");
      t.sort((a, b) => a - b);
      cpu.sort((a, b) => a - b);
      return { median: t[180], p90: t[324], max: t[359], cpu: cpu[180], spikes };
    };
    run(false);
    return { off: run(false), on: run(true), sprites: rb.fx.particles.live };
  })()`);
  await page.screenshot({ path: `runs/boomfx/${tag}/perf-${arena}${lite ? "-lite" : ""}.jpg`, type: "jpeg" });
  await browser.close();
  const o = r as any;
  const f = (x: any) =>
    `${x.median.toFixed(1)} ms (p90 ${x.p90.toFixed(1)}, max ${x.max.toFixed(1)}, kill frames ${x.spikes}, sim+fx ${x.cpu.toFixed(1)})`;
  console.log(`perf ${arena}${lite ? " lite" : ""}: no booms ${f(o.off)} | four cars every 1.5 s ${f(o.on)}`);
}

mkdirSync(`runs/boomfx/${tag}`, { recursive: true });
if (which === "perf") {
  for (const a of arenas) await perf(a);
  process.exit(0);
}
const names = which === "all" ? ["near", "far", "pileup", "causes"] : which.split(",");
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
