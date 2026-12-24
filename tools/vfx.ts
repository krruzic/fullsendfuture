// Effect clips for judging the VFX: like tools/shots.ts (headless Chromium on the dev server, stepped game time),
// with scenarios that stage one effect each (weapons at a parked car, explosions, damage stages, slides, wings,
// power-ups, respawn) and can run page code at given times. Writes runs/vfx/<name>/ frames, sheet.jpg, clip.mp4.
// Usage: pnpm vfx <scenario|all> [--quad] [--out=runs/weapons2] [--tag=-before] (--quad: the same in a 4-player
// split, to judge a quarter view).
import { chromium, type Page } from "playwright-core";
import { captureUrl, launchBrowser } from "./lib/capture.ts";
import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync } from "node:fs";

/** The capture server of this working tree (tools/lib/capture.ts), not the playtest server. */
const RB = await captureUrl();

type Cmd = Record<string, number | boolean>;
const arg = (k: string, d: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const OUT = arg("out", "runs/vfx");
const TAG = arg("tag", "");
interface Step {
  t: number;
  cmd?: Cmd[];
  js?: string;
}
interface Scenario {
  url: string;
  secs: number;
  every: number;
  setup?: string;
  steps: Step[];
  /** A fixed camera for view 1 (x, y, z, look-at x, y, z) and only that view on screen. */
  cam?: [number, number, number, number, number, number];
}

const park = (i: number, x: number, z: number, yaw = 0) =>
  `rb.world.cars[${i}].body.pos={x:${x},y:1.2,z:${z}};rb.world.cars[${i}].body.vel={x:0,y:0,z:0};` +
  `rb.world.cars[${i}].body.q={x:0,y:${Math.sin(yaw / 2)},z:0,w:${Math.cos(yaw / 2)}};`;
const duel = park(0, 0, -120) + park(1, 0, -95, Math.PI);
const shoot = (w: string, secs = 4, every = 0.1, extra = ""): Scenario => ({
  url: `?players=2&weapon=${w}`,
  secs,
  every,
  setup: duel + extra,
  cam: [-4.5, 3.4, -129, 0.5, 1.2, -100],
  steps: [
    { t: 0.3, cmd: [{ fire: true }, {}] },
    { t: 0.45, cmd: [{}, {}] },
    { t: 1.6, cmd: [{ fire: true }, {}] },
    { t: 1.75, cmd: [{}, {}] },
  ],
});

const S: Record<string, Scenario> = {
  pea: shoot("pea", 2.5),
  gatling: { ...shoot("gatling", 2.5), steps: [{ t: 0.2, cmd: [{ fire: true }, {}] }] },
  plasma: shoot("plasma", 2.5),
  rocket: shoot("rocket", 3.5),
  missile: shoot("missile", 4, 0.1, park(1, 25, -80, Math.PI)),
  grenade: shoot("grenade", 4),
  mine: {
    url: "?players=2&weapon=mine",
    secs: 4,
    every: 0.1,
    setup: park(0, 0, -100, Math.PI) + park(1, 0, -130),
    steps: [
      { t: 0.2, cmd: [{ fire: true, throttle: 0.4 }, {}] },
      { t: 0.4, cmd: [{}, {}] },
      { t: 1.4, cmd: [{}, { throttle: 1 }] },
    ],
  },
  // a mine dropped, landing, arming, blinking faster as car 1 comes across, then going off (fixed camera)
  mine2: {
    url: "?players=2&weapon=mine",
    secs: 6.5,
    every: 0.1,
    setup: park(1, 0, -100) + park(0, -16, -103.2, Math.PI / 2),
    cam: [4.5, 2.2, -98.5, -0.5, 0.2, -103.4],
    steps: [
      { t: 0.1, cmd: [{}, { fire: true }] },
      { t: 0.25, cmd: [{}, { throttle: 0.7 }] },
      { t: 1.4, cmd: [{}, {}] },
      { t: 2.6, cmd: [{ throttle: 1 }, {}] },
    ],
  },
  // P1's view: their own mine (left, blue ring) reads safe green, P2's (right, red ring) blinks red
  minesplit: {
    url: "?players=2",
    secs: 2,
    every: 0.25,
    cam: [0, 3.4, -97.5, 0, 0.2, -103],
    setup:
      park(0, -5, -120) +
      park(1, 5, -120) +
      `for (const [o, x] of [[0,-1.6],[1,1.6]]) rb.world.mines.push({ id: 900 + o, owner: o,
        pos: { x, y: 2, z: -103.2 }, vel: { x: 0, y: 0, z: 0 }, born: rb.world.time, resting: false });`,
    steps: [{ t: 0, cmd: [{}, {}] }],
  },
  // pea shots at a parked car from a low side camera (round peas, a short trail, a pop on the car)
  pea2: { ...shoot("pea", 2.6, 0.04), cam: [11, 2.2, -103, 0, 1.2, -101] },
  peachase: { ...shoot("pea", 2.4, 0.1), cam: undefined },
  // pickup beams: from the spawn (far) and parked beside one (near), in two arenas
  beamsfar: { url: "?players=1&arena=stadium", secs: 0.6, every: 0.3, steps: [] },
  beamsfar2: { url: "?players=1&arena=tundra", secs: 0.6, every: 0.3, steps: [] },
  beamsnear: {
    url: "?players=1&arena=stadium",
    secs: 0.6,
    every: 0.3,
    setup:
      "const p = rb.world.pickups[1].pos; const c = rb.world.cars[0].body; c.pos = { x: p.x - 2, y: p.y + 0.4, z: p.z - 7 };" +
      "c.vel = { x: 0, y: 0, z: 0 }; c.q = { x: 0, y: 0, z: 0, w: 1 };",
    steps: [],
  },
  beamsnear2: {
    url: "?players=1&arena=tundra",
    secs: 0.6,
    every: 0.3,
    setup:
      "const p = rb.world.pickups[0].pos; const c = rb.world.cars[0].body; c.pos = { x: p.x + 1.5, y: p.y + 0.4, z: p.z - 4 };" +
      "c.vel = { x: 0, y: 0, z: 0 }; c.q = { x: 0, y: 0, z: 0, w: 1 };",
    steps: [],
  },
  beamsquad: { url: "?players=4&arena=stadium", secs: 0.6, every: 0.3, steps: [] },
  sonic: shoot("sonic", 2.5, 0.08, park(1, 0, -108, Math.PI)),
  boom: {
    url: "?players=2",
    secs: 3.5,
    every: 0.07,
    setup: duel,
    cam: [-9, 4, -104, 0, 2, -95],
    steps: [{ t: 0.3, js: "rb.world.kill(rb.world.cars[1], 0, 'rocket'); rb.fx.handle(rb.world.events)" }],
  },
  damage: {
    url: "?players=2",
    secs: 6,
    every: 0.25,
    setup: park(0, 0, -120) + park(1, 6, -112),
    steps: [
      { t: 0, js: "rb.world.cars[0].hp = rb.world.T.car.hp * 0.5", cmd: [{ throttle: 0.5 }, {}] },
      { t: 2, js: "rb.world.cars[0].hp = rb.world.T.car.hp * 0.3" },
      { t: 4, js: "rb.world.cars[0].hp = rb.world.T.car.hp * 0.12" },
    ],
  },
  slide: {
    url: "?players=1",
    secs: 6,
    every: 0.2,
    setup: "rb.world.cars[0].body.pos={x:65,y:1.2,z:-60};",
    steps: [
      { t: 0, cmd: [{ throttle: 1 }] },
      { t: 2.4, cmd: [{ throttle: 1, steer: 1, handbrake: true }] },
      { t: 3.4, cmd: [{ throttle: 1, steer: -0.6 }] },
      { t: 4.4, cmd: [{ throttle: 1, steer: 0 }] },
    ],
  },
  wings: {
    url: "?players=1",
    secs: 9,
    every: 0.25,
    setup: "rb.world.cars[0].body.pos={x:0,y:1.2,z:-120}",
    steps: [
      { t: 0, cmd: [{ throttle: 1 }] },
      { t: 3.6, cmd: [{ throttle: 1, wings: true }] },
    ],
  },
  hub: {
    url: "?players=1",
    secs: 4,
    every: 0.2,
    setup: "rb.world.cars[0].body.pos={x:0,y:1.2,z:-120};rb.world.cars[0].body.wheels[0].lost=true;",
    steps: [{ t: 0, cmd: [{ throttle: 1 }] }],
  },
  powers: {
    url: "?players=2",
    secs: 5,
    every: 0.2,
    setup: duel,
    steps: [
      { t: 0.2, js: "rb.world.cars[0].shieldUntil = rb.world.time + 10" },
      {
        t: 1,
        js: "rb.world.damage(rb.world.cars[0], 10, 1, 'pea', {x:0.8,y:1.5,z:-119}); rb.fx.handle(rb.world.events)",
      },
      {
        t: 2.0,
        js: "rb.world.cars[0].hp = 30; rb.fx.handle([{type:'pickup',car:0,kind:'repair',pos:rb.world.cars[0].body.pos}])",
      },
      { t: 3.2, js: "rb.world.cars[0].invisUntil = rb.world.time + 10" },
    ],
  },
  respawn: {
    url: "?players=2",
    secs: 7,
    every: 0.2,
    setup: duel,
    steps: [{ t: 0.2, js: "rb.world.kill(rb.world.cars[1], 0, 'rocket'); rb.fx.handle(rb.world.events)" }],
  },
};

async function open(name: string, sc: Scenario, quad: boolean): Promise<{ page: Page; close(): Promise<void> }> {
  const browser = await launchBrowser({
    executablePath: "/usr/bin/chromium",
    headless: true,
    args: ["--use-angle=vulkan", "--enable-features=Vulkan", "--ignore-gpu-blocklist"],
  });
  try {
    return await prepare(browser, name, sc, quad);
  } catch (e) {
    await browser.close();
    throw e;
  }
}

async function prepare(
  browser: Awaited<ReturnType<typeof chromium.launch>>,
  name: string,
  sc: Scenario,
  quad: boolean,
): Promise<{ page: Page; close(): Promise<void> }> {
  const page = await browser.newPage({ viewport: quad ? { width: 1920, height: 1080 } : { width: 1280, height: 720 } });
  page.on("pageerror", (e) => console.log("pageerror", name, String(e), e.stack?.split("\n").slice(0, 4).join(" | ")));
  const url = quad ? sc.url.replace(/players=\d/, "players=4") : sc.url;
  await page.goto(`${RB}/${url}&perf`);
  await page.waitForFunction(() => (window as unknown as { rb?: { world?: unknown } }).rb?.world, null, {
    timeout: 30000,
  });
  await page.evaluate(() => (window as unknown as { rb: { arenaLoaded: Promise<void> } }).rb.arenaLoaded);
  await page.evaluate(`(() => { const rb = window.rb; ${sc.setup ?? ""}; rb.clip = true; })()`);
  if (sc.cam && !quad)
    await page.evaluate(`(() => { const rb = window.rb; const c = ${JSON.stringify(sc.cam)}; rb.players = 1;
      rb.cams[0].update = function () { this.cam.position.set(c[0], c[1], c[2]); this.cam.lookAt(c[3], c[4], c[5]); }; })()`);
  return { page, close: () => browser.close() };
}

async function run(name: string, quad: boolean): Promise<void> {
  const sc = S[name];
  const out = `${OUT}/${name}${quad ? "-quad" : ""}${TAG}`;
  for (let attempt = 0; attempt < 5; attempt++) {
    rmSync(out, { recursive: true, force: true });
    mkdirSync(out, { recursive: true });
    let o: Awaited<ReturnType<typeof open>> | null = null;
    try {
      o = await open(name, sc, quad);
      const { page, close } = o;
      let frame = 0;
      const done = new Set<Step>();
      for (let t = 0; t < sc.secs; t += sc.every) {
        const due = sc.steps.filter((s) => s.t <= t + 1e-6);
        const cmdStep = [...due].reverse().find((s) => s.cmd);
        for (const s of due)
          if (s.js && !done.has(s)) {
            done.add(s);
            await page.evaluate(`(() => { const rb = window.rb; ${s.js}; })()`);
          }
        await page.evaluate(
          ([cmds, every]) => {
            const rb = (window as unknown as { rb: { override: unknown[]; advance(s: number): void } }).rb;
            const base = { steer: 0, throttle: 0, brake: 0, pitch: 0, handbrake: false, wings: false, fire: false };
            (cmds as Record<string, unknown>[]).forEach((c, i) => (rb.override[i] = { ...base, drop: false, ...c }));
            rb.advance(every as number);
          },
          [cmdStep?.cmd ?? [], sc.every] as const,
        );
        await page.waitForTimeout(40);
        await page.screenshot({ path: `${out}/f${String(frame++).padStart(3, "0")}.png` });
      }
      const perf = await page.evaluate(() => (window as unknown as { rbPerf?: unknown }).rbPerf ?? null);
      if (perf) console.log(name, "perf", JSON.stringify(perf));
      await close();
      break;
    } catch (e) {
      console.log(name, "retry:", String(e).split("\n")[0]);
      await o?.close();
    }
  }
  execFileSync("bash", ["-c", `montage ${out}/f*.png -tile 6x -geometry 480x270+2+2 ${out}/sheet.jpg`]);
  try {
    execFileSync("ffmpeg", [
      "-y",
      "-loglevel",
      "error",
      "-framerate",
      String(Math.round(1 / sc.every)),
      "-i",
      `${out}/f%03d.png`,
      "-pix_fmt",
      "yuv420p",
      `${out}/clip.mp4`,
    ]);
  } catch {
    /* optional */
  }
  console.log(`${out}/sheet.jpg`);
}

const name = process.argv[2] ?? "boom";
const quad = process.argv.includes("--quad");
for (const n of name === "all" ? Object.keys(S) : name.split(",")) await run(n, quad);
