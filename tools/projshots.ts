// Projectile clips (docs/weapons.md "Projectiles"), dev server running (:5230): one scripted scene per weapon in the
// test arena, P1 (top view) firing at P2 (bottom view), stepped at 30 fps of game time ->
// runs/projectiles/<weapon>.mp4, <weapon>/f*.png, <weapon>/sheet.jpg (every 6th frame).
//   node --experimental-transform-types --no-warnings tools/projshots.ts [weapon|all|weapons3|<scene>] [--sw]
// `spam`: 4 players, everyone firing their weapon without end, with the perf overlay (prints rbPerf).
import { captureUrl, launchBrowser } from "./lib/capture.ts";
import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync } from "node:fs";

/** The capture server of this working tree (tools/lib/capture.ts), not the playtest server. */
const RB = await captureUrl();

type Cmd = Record<string, number | boolean>;
type Step = { t: number; cmd: Cmd[] };
interface Scene {
  url: string;
  secs: number;
  setup: string;
  steps: Step[];
  size?: [number, number];
  every?: number;
  /** Director camera for the bottom half (offset from the action: the shooter, its target and its latest round). */
  side?: [number, number, number];
  /** The director follows this car instead of the action. */
  focus?: number;
  /** Page code run at a time (teleports between shots). */
  at?: { t: number; js: string }[];
  /** Output folder under runs/ (default projectiles). */
  dir?: string;
}

const fire = { fire: true };
const at = (i: number, x: number, z: number, yaw = 0) =>
  `rb.world.cars[${i}].body.pos={x:${x},y:1.2,z:${z}};rb.world.cars[${i}].body.vel={x:0,y:0,z:0};` +
  `rb.world.cars[${i}].body.q={x:0,y:${Math.sin((yaw * Math.PI) / 360)},z:0,w:${Math.cos((yaw * Math.PI) / 360)}};`;
const arm = (i: number, w: string) =>
  `rb.world.cars[${i}].weapon="${w}";rb.world.cars[${i}].ammo=rb.world.T.weapons["${w}"].ammo;`;
const pulses = (ts: number[], extra: Cmd[] = [{}, {}]): Step[] =>
  ts.flatMap((t) => [
    { t, cmd: [{ ...extra[0], ...fire }, ...extra.slice(1)] },
    { t: t + 0.1, cmd: extra },
  ]);

const S: Record<string, Scene> = {
  grenade: {
    url: "?players=2&arena=test&weapon=grenade",
    secs: 6,
    setup: at(0, -20, -78) + at(1, -20, -36, 180),
    side: [11, 5, -7],
    steps: [{ t: 0, cmd: [{}, {}] }, ...pulses([0.3, 1.0, 1.7])],
  },
  rocket: {
    url: "?players=2&arena=test&weapon=rocket",
    secs: 6.5,
    // P2 crosses ahead: the round leads it and homes gently; the second one finds nobody, burns out and falls
    setup: at(0, -20, -78) + at(1, -42, -38, 90),
    side: [32, 14, 0],
    steps: [
      { t: 0, cmd: [{}, { throttle: 0.5 }] },
      { t: 0.4, cmd: [fire, { throttle: 0.5 }] },
      { t: 0.5, cmd: [{}, { throttle: 0.5 }] },
      { t: 2.6, cmd: [{ steer: 1 }, { throttle: 0 }] },
      { t: 3.0, cmd: [{ ...fire }, {}] },
      { t: 3.1, cmd: [{}, {}] },
    ],
  },
  missile: {
    url: "?players=2&arena=test&weapon=missile",
    secs: 4,
    setup: at(0, -20, -78) + at(1, -42, -40, 90),
    side: [36, 16, 0],
    steps: [{ t: 0, cmd: [{}, { throttle: 1 }] }, ...pulses([0.4], [{}, { throttle: 1 }])],
  },
  sonic: {
    url: "?players=2&arena=test&weapon=sonic",
    secs: 2.5,
    setup: at(0, -20, -68) + at(1, -16, -59, 200),
    side: [16, 13, 14],
    steps: [{ t: 0, cmd: [{}, {}] }, ...pulses([0.5])],
  },
  sonic2: {
    url: "?players=4&arena=test&weapon=sonic",
    secs: 3,
    setup: at(0, -20, -68) + at(1, -20, -49, 90) + at(2, -31, -68, 0) + at(3, 7, -68, 180),
    side: [40, 34, 6],
    steps: [{ t: 0, cmd: [{}, {}, {}, {}] }, ...pulses([0.5], [{}, {}, {}, {}])],
  },
  gatling: {
    url: "?players=2&arena=test&weapon=gatling",
    secs: 3,
    setup: at(0, -20, -78) + at(1, -17, -50, 180),
    side: [11, 4, -4],
    steps: [
      { t: 0.3, cmd: [fire, {}] },
      { t: 2.3, cmd: [{}, {}] },
    ],
  },
  plasma: {
    url: "?players=2&arena=test&weapon=plasma",
    secs: 3,
    setup: at(0, -20, -78) + at(1, -18, -43, 180),
    side: [16, 5, 0],
    steps: pulses([0.3, 1.0, 1.7]),
  },
  ram: {
    url: "?players=2&arena=test&weapon=ram",
    secs: 4,
    setup: at(0, -20, -83) + at(1, -20, -43, 90),
    side: [14, 5, 0],
    steps: [{ t: 0, cmd: [{ throttle: 1 }, {}] }],
  },
  // weapons 3 (runs/weapons3/): the RPG reloading on the roof, the pea's yaw assist from above, a tall car's plasma
  // into a low car at 5 / 15 / 30 m, the sonic dome from the rival's view, the sonic righting its own car, a
  // ripple of small missiles
  rpg: {
    dir: "weapons3",
    url: "?players=2&arena=test&weapon=rocket&cars=vortex,apex",
    secs: 6.6,
    setup: at(0, -20, -78) + at(1, 30, -40, 180),
    side: [5.5, 2.4, -1.5],
    focus: 0,
    steps: pulses([0.5, 2.6, 4.7]),
  },
  pea: {
    dir: "weapons3",
    url: "?players=2&arena=test&weapon=pea&cars=vortex,apex",
    secs: 3,
    setup: at(0, -20, -78) + at(1, -27, -45, 180),
    side: [0, 34, -14],
    steps: pulses([0.3, 0.8, 1.3, 1.8]),
  },
  tall: {
    dir: "weapons3",
    url: "?players=2&arena=test&weapon=plasma&cars=stomper,apex",
    secs: 3.2,
    setup: at(0, -20, -78) + at(1, -20, -71, 90),
    side: [11, 2.5, 0],
    focus: 1,
    at: [
      { t: 1.0, js: at(1, -20, -61, 90) },
      { t: 2.0, js: at(1, -20, -46, 90) },
    ],
    steps: pulses([0.3, 1.3, 2.3]),
  },
  sonicRival: {
    dir: "weapons3",
    url: "?players=2&arena=test&weapon=sonic&cars=stomper,vortex",
    secs: 2.5,
    setup: at(0, -20, -78) + at(1, -20, -58, 180),
    steps: pulses([0.5]),
  },
  // the throw (runs/sonic/): P1 is hit side-on at 6 m and 12 m, head-on at 20 m; its chase view over a side view, and a
  // quarter view
  throw6: {
    dir: "sonic",
    url: "?players=2&arena=test&weapon=sonic&cars=vortex,stomper",
    secs: 2.8,
    setup: at(0, -20, -89, 90) + at(1, -20, -95),
    side: [24, 5, 4],
    focus: 0,
    steps: [
      { t: 0.4, cmd: [{ throttle: 0 }, { fire: true }] },
      { t: 0.5, cmd: [{ throttle: 0 }, {}] },
      { t: 1.6, cmd: [{ throttle: 1 }, {}] },
    ],
  },
  throw12: {
    dir: "sonic",
    url: "?players=2&arena=test&weapon=sonic&cars=vortex,stomper",
    secs: 2.8,
    setup: at(0, -20, -83, 90) + at(1, -20, -95),
    side: [24, 5, 4],
    focus: 0,
    steps: [
      { t: 0.4, cmd: [{ throttle: 0 }, { fire: true }] },
      { t: 0.5, cmd: [{ throttle: 0 }, {}] },
      { t: 1.6, cmd: [{ throttle: 1 }, {}] },
    ],
  },
  throw20: {
    dir: "sonic",
    url: "?players=2&arena=test&weapon=sonic&cars=vortex,stomper",
    secs: 2.8,
    setup: at(0, -20, -75, 180) + at(1, -20, -95),
    side: [24, 5, 4],
    focus: 0,
    steps: [
      { t: 0.4, cmd: [{ throttle: 0 }, { fire: true }] },
      { t: 0.5, cmd: [{ throttle: 0 }, {}] },
      { t: 1.6, cmd: [{ throttle: 1 }, {}] },
    ],
  },
  throwQuad: {
    dir: "sonic",
    url: "?players=4&arena=test&weapon=sonic&cars=vortex,stomper,apex,pip",
    secs: 2.8,
    setup: at(0, -20, -89, 90) + at(1, -20, -95) + at(2, 30, -95) + at(3, 40, -95),

    steps: [
      { t: 0.4, cmd: [{ throttle: 0 }, { fire: true }] },
      { t: 0.5, cmd: [{ throttle: 0 }, {}] },
      { t: 1.6, cmd: [{ throttle: 1 }, {}] },
    ],
  },
  // the three sizes side by side (runs/giant/): nose to nose, a rocket and its blast, a mine, a grenade, the sonic
  nose_normal: {
    dir: "giant",
    url: "?players=2&arena=test&weapon=ram&cars=vortex,apex",
    secs: 3.2,
    setup: at(0, -20, -84) + at(1, -19, -66, 180),
    side: [11, 4, 0],
    steps: [{ t: 0, cmd: [{ throttle: 0.25 }, { throttle: 0.25 }] }],
  },
  rocket_normal: {
    dir: "giant",
    url: "?players=2&arena=test&weapon=rocket&cars=vortex,apex",
    secs: 2.6,
    setup: at(0, -20, -95) + at(1, -20, -58, 90),
    side: [13, 4, 4],
    steps: pulses([0.3]),
  },
  mine_normal: {
    dir: "giant",
    url: "?players=2&arena=test&weapon=mine&cars=vortex,apex",
    secs: 1.8,
    setup: at(0, -20, -80) + at(1, 10, -60, 180),
    side: [7, 3, -6],
    focus: 0,
    steps: [
      { t: 0.2, cmd: [{ throttle: 0.5, fire: true }, {}] },
      { t: 0.3, cmd: [{ throttle: 0.35 }, {}] },
    ],
  },
  sonic_normal: {
    dir: "giant",
    url: "?players=2&arena=test&weapon=sonic&cars=vortex,apex",
    secs: 1.6,
    setup: at(0, -20, -80) + at(1, -12, -72, 90),
    side: [30, 9, 4],
    focus: 0,
    steps: pulses([0.2]),
  },
  nose_giant: {
    dir: "giant",
    url: "?players=2&arena=test&weapon=ram&cars=vortex,apex&size=giant",
    secs: 3.2,
    setup: at(0, -20, -84) + at(1, -19, -66, 180),
    side: [11, 4, 0],
    steps: [{ t: 0, cmd: [{ throttle: 0.25 }, { throttle: 0.25 }] }],
  },
  rocket_giant: {
    dir: "giant",
    url: "?players=2&arena=test&weapon=rocket&cars=vortex,apex&size=giant",
    secs: 2.6,
    setup: at(0, -20, -95) + at(1, -20, -58, 90),
    side: [13, 4, 4],
    steps: pulses([0.3]),
  },
  mine_giant: {
    dir: "giant",
    url: "?players=2&arena=test&weapon=mine&cars=vortex,apex&size=giant",
    secs: 1.8,
    setup: at(0, -20, -80) + at(1, 10, -60, 180),
    side: [7, 3, -6],
    focus: 0,
    steps: [
      { t: 0.2, cmd: [{ throttle: 0.5, fire: true }, {}] },
      { t: 0.3, cmd: [{ throttle: 0.35 }, {}] },
    ],
  },
  sonic_giant: {
    dir: "giant",
    url: "?players=2&arena=test&weapon=sonic&cars=vortex,apex&size=giant",
    secs: 1.6,
    setup: at(0, -20, -80) + at(1, -12, -72, 90),
    side: [30, 9, 4],
    focus: 0,
    steps: pulses([0.2]),
  },
  nose_tiny: {
    dir: "giant",
    url: "?players=2&arena=test&weapon=ram&cars=vortex,apex&size=tiny",
    secs: 3.2,
    setup: at(0, -20, -84) + at(1, -19, -66, 180),
    side: [11, 4, 0],
    steps: [{ t: 0, cmd: [{ throttle: 0.25 }, { throttle: 0.25 }] }],
  },
  rocket_tiny: {
    dir: "giant",
    url: "?players=2&arena=test&weapon=rocket&cars=vortex,apex&size=tiny",
    secs: 2.6,
    setup: at(0, -20, -95) + at(1, -20, -58, 90),
    side: [13, 4, 4],
    steps: pulses([0.3]),
  },
  mine_tiny: {
    dir: "giant",
    url: "?players=2&arena=test&weapon=mine&cars=vortex,apex&size=tiny",
    secs: 1.8,
    setup: at(0, -20, -80) + at(1, 10, -60, 180),
    side: [7, 3, -6],
    focus: 0,
    steps: [
      { t: 0.2, cmd: [{ throttle: 0.5, fire: true }, {}] },
      { t: 0.3, cmd: [{ throttle: 0.35 }, {}] },
    ],
  },
  sonic_tiny: {
    dir: "giant",
    url: "?players=2&arena=test&weapon=sonic&cars=vortex,apex&size=tiny",
    secs: 1.6,
    setup: at(0, -20, -80) + at(1, -12, -72, 90),
    side: [30, 9, 4],
    focus: 0,
    steps: pulses([0.2]),
  },
  // the slower, travelling dome (1.1 s) from the rival's view at ~25 m (runs/weapons4/)
  sonicWave: {
    dir: "weapons4",
    url: "?players=2&arena=test&weapon=sonic&cars=stomper,vortex",
    secs: 3,
    setup: at(0, -20, -78) + at(1, -20, -50, 180),
    steps: pulses([0.5]),
  },
  // the sphere (runs/weapons6/): from a rival 20 m away, from the shooter's own chase cam, and fired in the air
  // over a car below (the director camera from the side)
  sphereRival: {
    dir: "weapons6",
    url: "?players=2&arena=test&weapon=sonic&cars=vortex,stomper",
    secs: 2.6,
    setup: at(0, -20, -78) + at(1, -20, -55, 180),
    steps: pulses([0.5]),
  },
  sphereAir: {
    dir: "weapons6",
    url: "?players=2&arena=test&weapon=sonic&cars=vortex,apex",
    secs: 3,
    setup: at(0, -20, -78) + at(1, -14, -66, 90),
    side: [26, 6, 6],
    focus: 1,
    at: [{ t: 0.4, js: "rb.world.cars[0].body.pos={x:-20,y:12,z:-70};rb.world.cars[0].body.vel={x:0,y:2,z:0}" }],
    steps: pulses([0.5]),
  },
  // weapons 7 (runs/weapons7/): the RPG round and the missiles in flight from beside (the camera rides with the
  // newest round) under P1's chase view; the plasma's one-shot bolt
  rpgSide: {
    dir: "weapons7",
    url: "?players=2&arena=test&weapon=rocket&cars=vortex,apex",
    secs: 3.4,
    setup: at(0, -20, -90) + at(1, 40, -30, 180),
    side: [7, 1.5, 2],
    focus: -2,
    steps: pulses([0.3]),
  },
  missilesSide: {
    dir: "weapons7",
    url: "?players=2&arena=test&weapon=missile&cars=vortex,apex",
    secs: 3.2,
    setup: at(0, -20, -90) + at(1, -28, -40, 90),
    side: [6, 1.6, 2],
    focus: -2,
    steps: [
      { t: 0, cmd: [{}, { throttle: 0.6 }] },
      { t: 0.3, cmd: [fire, { throttle: 0.6 }] },
      { t: 2.4, cmd: [{}, { throttle: 0.6 }] },
    ],
  },
  plasma1: {
    dir: "weapons7",
    url: "?players=2&arena=test&weapon=plasma&cars=vortex,stomper",
    secs: 2.5,
    setup: at(0, -20, -90) + at(1, -19.5, -52, 90),
    side: [16, 4, 0],
    focus: 1,
    steps: pulses([0.4]),
  },
  sonicRight: {
    dir: "weapons3",
    url: "?players=2&arena=test&weapon=sonic&cars=vortex,apex",
    secs: 3.5,
    setup:
      at(0, -20, -78) +
      "rb.world.cars[0].body.pos.y=1.5;rb.world.cars[0].body.q={x:0,y:0,z:1,w:0};" +
      at(1, 30, -40, 180),
    side: [8, 3, 2],
    focus: 0,
    steps: pulses([0.8]),
  },
  missiles: {
    dir: "weapons3",
    url: "?players=2&arena=test&weapon=missile&cars=vortex,apex",
    secs: 5,
    setup: at(0, -20, -78) + at(1, -42, -40, 90),
    side: [32, 14, 0],
    steps: [
      { t: 0, cmd: [{}, { throttle: 0.8 }] },
      { t: 0.3, cmd: [fire, { throttle: 0.8 }] },
      { t: 4.3, cmd: [{}, { throttle: 0.8 }] },
    ],
  },
  spam: {
    url: "?players=4&perf",
    secs: 10,
    every: 0.5,
    size: [1920, 1080],
    setup:
      at(0, -32, -68) +
      at(1, -8, -68, 0) +
      at(2, -32, -28, 180) +
      at(3, -8, -28, 180) +
      "rb.world.T.weapons.rocket.refire=0.5;rb.world.T.weapons.grenade.refire=0.3;rb.world.T.weapons.missile.refire=0.6;" +
      ["rocket", "grenade", "missile", "gatling"].map((w, i) => arm(i, w)).join("") +
      "setInterval(()=>rb.world.cars.forEach((c,i)=>{c.weapon=['rocket','grenade','missile','gatling'][i];c.ammo=99;c.hp=c.T.car.hp}),100);" +
      "window.maxShots=0;setInterval(()=>(window.maxShots=Math.max(window.maxShots,rb.world.shots.length)),50);",
    steps: [
      {
        t: 0,
        cmd: [
          { ...fire, steer: 0.3 },
          { ...fire, steer: -0.3 },
          { ...fire, steer: 0.2 },
          { ...fire, steer: -0.2 },
        ],
      },
    ],
  },
};

/** Top: P1's chase camera; bottom: a camera off to the side following the action (runs in the page). */
function director(rb: any, off: [number, number, number], focus = -1): void {
  const sm = { x: 0, y: 0, z: 0, init: false };
  rb.camera = (dt: number) => {
    const W = rb.renderer.width,
      H = rb.renderer.height,
      hh = Math.floor(H / 2);
    const w = rb.world;
    const c0 = w.cars[0];
    if (dt > 0) rb.cams[0].update(c0, dt, false, w.arena.world, w.time);
    rb.cams[0].cam.aspect = W / hh;
    rb.cams[0].cam.updateProjectionMatrix();
    const a = c0.body.pos,
      b = w.cars[1].body.pos;
    let x = (a.x + b.x) / 2,
      y = (a.y + b.y) / 2,
      z = (a.z + b.z) / 2;
    const s = w.shots.filter((q: any) => q.kind !== "pea");
    if (focus === -2 && s.length) {
      // ride beside the newest round
      const q = s[s.length - 1].pos;
      x = q.x;
      y = q.y;
      z = q.z;
    } else if (focus >= 0) {
      const f = w.cars[focus].body.pos;
      x = f.x;
      y = f.y;
      z = f.z;
    } else if (s.length) {
      const q = s[s.length - 1].pos;
      x = (x + q.x * 4) / 5;
      y = (y + q.y * 4) / 5;
      z = (z + q.z * 4) / 5;
    }
    if (!sm.init) Object.assign(sm, { x, y, z, init: true });
    const k = focus === -2 ? 1 : Math.min(1, dt * 4);
    sm.x += (x - sm.x) * k;
    sm.y += (y - sm.y) * k;
    sm.z += (z - sm.z) * k;
    const c = rb.cams[1].cam;
    c.position.set(sm.x + off[0], sm.y + off[1], sm.z + off[2]);
    c.lookAt(sm.x, sm.y, sm.z);
    c.aspect = W / (H - hh);
    c.updateProjectionMatrix();
    return [
      { cam: rb.cams[0].cam, rect: { x: 0, y: 0, w: W, h: hh }, car: 0 },
      { cam: c, rect: { x: 0, y: hh, w: W, h: H - hh }, car: 1 },
    ];
  };
}

async function run(name: string, sw: boolean): Promise<void> {
  const sc = S[name];
  const every = sc.every ?? 1 / 30;
  const out = `runs/${sc.dir ?? "projectiles"}/${name}`;
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  const args = sw
    ? ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"]
    : ["--use-angle=vulkan", "--enable-features=Vulkan", "--ignore-gpu-blocklist", "--enable-gpu-rasterization"];
  const browser = await launchBrowser({ executablePath: "/usr/bin/chromium", headless: true, args });
  const [w, h] = sc.size ?? [1600, 900];
  const page = await browser.newPage({ viewport: { width: w, height: h } });
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  await page.goto(`${RB}/${sc.url}`);
  // vite may reload the page once while it optimises deps: settle first
  await page.waitForTimeout(2500);
  await page.waitForFunction(() => (window as unknown as { rb?: { world?: unknown } }).rb?.world, null, {
    timeout: 30000,
  });
  await page.evaluate(() => (window as unknown as { rb: { arenaLoaded: Promise<void> } }).rb.arenaLoaded);
  await page.evaluate(`(() => { const rb = window.rb; rb.advance(0.5); ${sc.setup}; rb.clip = true; })()`);
  if (sc.side)
    await page.evaluate(`(${director.toString()})(window.rb, ${JSON.stringify(sc.side)}, ${sc.focus ?? -1})`);
  const pending = [...(sc.at ?? [])];
  await page.waitForTimeout(800);
  let frame = 0;
  if (name === "spam") {
    // live (not stepped): the real frame loop with the perf overlay, everyone firing without end
    await page.evaluate((cmds) => {
      const rb = (window as unknown as { rb: { override: unknown[]; clip: boolean } }).rb;
      const base = {
        steer: 0,
        throttle: 0,
        brake: 0,
        pitch: 0,
        handbrake: false,
        wings: false,
        fire: false,
        drop: false,
      };
      cmds.forEach((c, i) => (rb.override[i] = { ...base, ...c }));
      rb.clip = false;
    }, sc.steps[0].cmd);
    for (; frame < 20; frame++) {
      await page.waitForTimeout(500);
      await page.screenshot({ path: `${out}/f${String(frame).padStart(3, "0")}.jpg`, type: "jpeg", quality: 88 });
    }
  }
  for (let t = 0; t < sc.secs && name !== "spam"; t += every) {
    while (pending.length && pending[0].t <= t + 1e-6)
      await page.evaluate(`(() => { const rb = window.rb; ${pending.shift()!.js}; })()`);
    const step = [...sc.steps].reverse().find((s) => s.t <= t + 1e-6);
    await page.evaluate(
      ([cmds, dt]) => {
        const rb = (window as unknown as { rb: { override: unknown[]; advance(s: number): void } }).rb;
        const base = {
          steer: 0,
          throttle: 0,
          brake: 0,
          pitch: 0,
          handbrake: false,
          wings: false,
          fire: false,
          drop: false,
        };
        (cmds as Record<string, unknown>[]).forEach((c, i) => (rb.override[i] = { ...base, ...c }));
        rb.advance(dt as number);
      },
      [step?.cmd ?? [], every] as const,
    );
    if (name === "spam") await page.waitForTimeout(450);
    await page.screenshot({ path: `${out}/f${String(frame++).padStart(3, "0")}.jpg`, type: "jpeg", quality: 88 });
  }
  const perf = await page.evaluate(() => (window as unknown as { rbPerf?: unknown }).rbPerf ?? null);
  if (perf) console.log(name, "perf", JSON.stringify(perf));
  if (name === "spam") console.log("max shots in flight", await page.evaluate("window.maxShots"));
  await browser.close();
  if (errors.length) console.log("ERRORS:\n" + errors.join("\n"));
  const step = name === "spam" ? 1 : 6;
  const pick = Array.from(
    { length: Math.ceil(frame / step) },
    (_, i) => `${out}/f${String(i * step).padStart(3, "0")}.jpg`,
  );
  execFileSync("magick", ["montage", ...pick, "-tile", "6x", "-geometry", "426x240+2+2", `${out}/sheet.jpg`]);
  execFileSync("ffmpeg", [
    "-y",
    "-loglevel",
    "error",
    "-framerate",
    String(Math.round(1 / every)),
    "-i",
    `${out}/f%03d.jpg`,
    "-pix_fmt",
    "yuv420p",
    `runs/${sc.dir ?? "projectiles"}/${name}.mp4`,
  ]);
  console.log(name, frame, "frames");
}

const which = process.argv[2] ?? "all";
const sw = process.argv.includes("--sw");
// other agents' edits make vite reload the page mid-clip: try a scene again
const pick =
  which === "all"
    ? Object.keys(S).filter((k) => k !== "spam" && !S[k].dir)
    : which === "weapons3"
      ? Object.keys(S).filter((k) => S[k].dir === "weapons3")
      : [which];
for (const n of pick)
  for (let k = 0; ; k++)
    try {
      await run(n, sw);
      break;
    } catch (e) {
      if (k >= 3) throw e;
      console.log(n, "retry:", String(e).split("\n")[0]);
    }
