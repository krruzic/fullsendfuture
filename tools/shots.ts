// Browser clips for judging feel: opens the dev server (:5230) in headless Chromium (GPU through ANGLE/Vulkan when
// it works, SwiftShader otherwise), drives cars by script through window.rb.override, grabs a frame every `every`
// seconds of game time and writes PNGs plus a contact sheet (ImageMagick montage) and an mp4 (ffmpeg) to
// runs/shots/<scenario>/. Usage: pnpm shots <scenario> [--sw]   (scenarios below; `all` runs each).
import { captureUrl, launchBrowser } from "./lib/capture.ts";
import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync } from "node:fs";

/** The capture server of this working tree (tools/lib/capture.ts), not the playtest server. */
const RB = await captureUrl();

/** Inputs from time t on; `js` runs once in the page when the step starts (rb = the Game). */
type Step = { t: number; cmd: Record<string, number | boolean>[]; js?: string };
interface Scenario {
  url: string;
  secs: number;
  every: number;
  steps: Step[];
  /** Teleport / setup code run in the page before the script (rb = the Game). */
  setup?: string;
  size?: [number, number];
}

const gas = { throttle: 1 };
/** Plaza's deck kicker (-68, 10, 50, yaw 172): the car 35 m before it at 42 m/s. */
const PLAZA_KICK =
  "const b=rb.world.cars[0].body;const y=172*Math.PI/180;b.pos={x:-68-Math.sin(y)*35,y:11.2,z:50-Math.cos(y)*35};" +
  "b.q={x:0,y:Math.sin(y/2),z:0,w:Math.cos(y/2)};b.vel={x:Math.sin(y)*42,y:0,z:Math.cos(y)*42};";
/** The flip-work assists off (the build before it), for before / after clips. */
const ASSISTS_OFF =
  "const off={airAssist:0,tipAssist:0,rightLift:0,bellyFlat:0,tripLift:0,roofCrashSpeed:8,flipWreckTime:1.4,stuckWreckTime:4};Object.assign(rb.world.spec.tuning.car,off);rb.world.cars.forEach((c)=>Object.assign(c.T.car,off));";
const S: Record<string, Scenario> = {
  // run-up and the big kicker over the trench, no wings
  jump: {
    url: "?players=1",
    secs: 9,
    every: 0.25,
    setup: "rb.world.cars[0].body.pos={x:0,y:1.2,z:-120}",
    steps: [{ t: 0, cmd: [gas] }],
  },
  // same jump, wings out at takeoff, nose held level-ish, then a bank right
  wings: {
    url: "?players=1",
    secs: 10,
    every: 0.25,
    setup: "rb.world.cars[0].body.pos={x:0,y:1.2,z:-120}",
    steps: [
      { t: 0, cmd: [gas] },
      { t: 3.6, cmd: [{ throttle: 1, wings: true }] },
      { t: 5.6, cmd: [{ wings: true }] },
      { t: 7.2, cmd: [{ throttle: 1, wings: true }] },
    ],
  },
  // powerslide: speed, then handbrake + full lock, then counter-steer
  slide: {
    url: "?players=1",
    secs: 7,
    every: 0.2,
    setup: "rb.world.cars[0].body.pos={x:65,y:1.2,z:-60};",
    steps: [
      { t: 0, cmd: [gas] },
      { t: 2.6, cmd: [{ throttle: 1, steer: 1, handbrake: true }] },
      { t: 3.4, cmd: [{ throttle: 1, steer: -0.6 }] },
      { t: 4.4, cmd: [{ throttle: 1, steer: 0 }] },
    ],
  },
  // brake-turn: speed, then brake + full lock (the car whips round, then pivots), then gas back the way it came
  braketurn: {
    url: "?players=1&arena=plaza",
    secs: 6.5,
    every: 0.05,
    setup: "rb.world.cars[0].body.pos={x:-85,y:1.2,z:-68};rb.world.cars[0].body.q={x:0,y:0,z:0,w:1};",
    steps: [
      { t: 0, cmd: [gas] },
      { t: 3.0, cmd: [{ brake: 1, steer: -1 }] },
      { t: 4.45, cmd: [gas] },
    ],
  },
  // brake drift: speed, a short brake + lock to swing the tail out, then gas holding the slide, then let go
  brakedrift: {
    url: "?players=1&arena=plaza",
    secs: 6.5,
    every: 0.05,
    setup: "rb.world.cars[0].body.pos={x:-85,y:1.2,z:-68};rb.world.cars[0].body.q={x:0,y:0,z:0,w:1};",
    steps: [
      { t: 0, cmd: [gas] },
      { t: 2.8, cmd: [{ brake: 1, steer: -1 }] },
      { t: 3.2, cmd: [{ throttle: 1, steer: -0.5 }] },
      { t: 4.8, cmd: [{ throttle: 1, steer: 0 }] },
    ],
  },
  // physics3 (flips): the Plaza deck kicker at 42 m/s, hands off: before (the stability assists off) and after
  "landing-before": {
    url: "?players=1&arena=plaza&cars=vortex",
    secs: 5,
    every: 0.05,
    setup: `${PLAZA_KICK}${ASSISTS_OFF}`,
    steps: [{ t: 0, cmd: [gas] }],
  },
  "landing-after": {
    url: "?players=1&arena=plaza&cars=vortex",
    secs: 5,
    every: 0.05,
    setup: PLAZA_KICK,
    steps: [{ t: 0, cmd: [gas] }],
  },
  // a rocket goes off under the car (it flips: weapons still do), then the stick rolls it back onto its wheels
  "flip-recover": {
    url: "?players=1&arena=plaza&cars=vortex",
    secs: 5,
    every: 0.05,
    setup: "rb.world.cars[0].body.pos={x:-85,y:1.2,z:-68};rb.world.cars[0].body.q={x:0,y:0,z:0,w:1};",
    steps: [
      { t: 0, cmd: [gas] },
      {
        t: 1.6,
        cmd: [gas],
        js: "const b=rb.world.cars[0].body;const W=rb.world.T.weapons.rocket;rb.world.explode({x:b.pos.x+0.6,y:b.pos.y-0.3,z:b.pos.z},W.radius,0,0,1,'rocket')",
      },
      { t: 2.6, cmd: [{ steer: 1 }] },
      { t: 3.4, cmd: [gas] },
    ],
  },
  // wing boost: off the Plaza kicker, wings opened in the air (the flare and push at the tips)
  wingboost: {
    url: "?players=1&arena=plaza&cars=vortex",
    secs: 5,
    every: 0.05,
    setup: PLAZA_KICK,
    steps: [
      { t: 0, cmd: [gas] },
      { t: 1.0, cmd: [{ throttle: 1, wings: true }] },
      { t: 2.4, cmd: [gas] },
    ],
  },
  // two cars, P1 fires each weapon at P2 parked ahead
  weapons: {
    url: "?players=2&weapon=rocket",
    secs: 6,
    every: 0.2,
    setup:
      "rb.world.cars[0].body.pos={x:0,y:1.2,z:-120};rb.world.cars[1].body.pos={x:0,y:1.2,z:-75};rb.world.cars[1].body.q={x:0,y:1,z:0,w:0};",
    steps: [
      { t: 0.5, cmd: [{ fire: true }, {}] },
      { t: 0.7, cmd: [{}, {}] },
      { t: 2.6, cmd: [{ fire: true }, {}] },
      { t: 2.8, cmd: [{}, {}] },
    ],
  },
  split4: {
    url: "?players=4&perf",
    secs: 6,
    every: 1,
    steps: [
      { t: 0, cmd: [gas, { throttle: 1, steer: 0.4 }, { throttle: 1, steer: -0.3 }, { throttle: 0.7, fire: true }] },
    ],
    size: [1920, 1080],
  },
};

// HUD at 1, 2 and 4 players (1920 x 1080; P2 damaged so the bar colours show)
for (const n of [1, 2, 4])
  S[`hud${n}`] = {
    url: `?players=${n}&arena=stadium&weapon=missile`,
    secs: 3,
    every: 1.5,
    setup: "rb.world.cars.forEach((c, i) => (c.hp = rb.world.T.car.hp * [1, 0.4, 0.2, 0.7][i]))",
    steps: [{ t: 0, cmd: [gas, gas, gas, gas] }],
    size: [1920, 1080],
  };

for (const a of ["test", "stadium", "melee", "tundra", "atomic", "downtown", "plaza", "roadkill", "dungeon"]) {
  S[`arena-${a}`] = {
    url: `?players=4&perf&arena=${a}`,
    secs: 8,
    every: 1,
    steps: [
      {
        t: 0,
        cmd: [
          gas,
          { throttle: 1, steer: 0.25 },
          { throttle: 1, steer: -0.2 },
          { throttle: 0.8, steer: 0.1, fire: true },
        ],
      },
      {
        t: 3,
        cmd: [
          { throttle: 1, wings: true },
          { throttle: 1, steer: -0.6 },
          { throttle: 1, wings: true },
          { throttle: 1, fire: true },
        ],
      },
    ],
    size: [1920, 1080],
  };
  // two players stacked at 960 x 960: each view is 960 x 480, the size of the ROM stills (runs/shots/compare-*.jpg)
  S[`duo-${a}`] = {
    url: `?players=2&arena=${a}`,
    secs: 4,
    every: 2,
    steps: [{ t: 0, cmd: [gas, { throttle: 1, steer: 0.2 }] }],
    size: [960, 960],
  };
  S[`solo-${a}`] = { url: `?players=1&arena=${a}`, secs: 4, every: 2, steps: [{ t: 0, cmd: [gas] }] };
}

async function run(name: string, sw: boolean): Promise<void> {
  const sc = S[name];
  const out = `runs/shots/${name}`;
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  const args = sw
    ? ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"]
    : ["--use-angle=vulkan", "--enable-features=Vulkan", "--ignore-gpu-blocklist", "--enable-gpu-rasterization"];
  const browser = await launchBrowser({ executablePath: "/usr/bin/chromium", headless: true, args });
  const [w, h] = sc.size ?? [1280, 720];
  const page = await browser.newPage({ viewport: { width: w, height: h } });
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  await page.goto(`${RB}/${sc.url}&hour=own`);
  await page.waitForFunction(() => (window as unknown as { rb?: { world?: unknown } }).rb?.world, null, {
    timeout: 30000,
  });
  await page.evaluate(() => (window as unknown as { rb: { arenaLoaded: Promise<void> } }).rb.arenaLoaded);
  await page.evaluate(`(() => { const rb = window.rb; ${sc.setup ?? ""}; rb.clip = true; })()`);
  const renderer = await page.evaluate(() => {
    const gl = (
      window as unknown as { rb: { renderer: { gl: { getContext(): WebGL2RenderingContext } } } }
    ).rb.renderer.gl.getContext();
    const ext = gl.getExtension("WEBGL_debug_renderer_info");
    return ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : "?";
  });
  console.log(name, "renderer:", renderer);
  // step the game manually: deterministic frames regardless of how fast the headless page renders
  let frame = 0;
  for (let t = 0; t < sc.secs; t += sc.every) {
    const step = [...sc.steps].reverse().find((s) => s.t <= t + 1e-6);
    if (step?.js && step.t > t - sc.every + 1e-6)
      await page.evaluate(`(() => { const rb = window.rb; ${step.js}; })()`);
    await page.evaluate(
      ([cmds, every]) => {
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
        rb.advance(every as number);
      },
      [step?.cmd ?? [], sc.every] as const,
    );
    await page.waitForTimeout(60);
    await page.screenshot({ path: `${out}/f${String(frame++).padStart(3, "0")}.png` });
  }
  const perf = await page.evaluate(() => (window as unknown as { rbPerf?: unknown }).rbPerf ?? null);
  if (perf) console.log("perf", JSON.stringify(perf));
  await browser.close();
  if (errors.length) console.log("ERRORS:\n" + errors.join("\n"));
  execFileSync("bash", ["-c", `montage ${out}/f*.png -tile 6x -geometry 320x180+2+2 ${out}/sheet.jpg`]);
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

const name = process.argv[2] ?? "jump";
const sw = process.argv.includes("--sw");
for (const n of name === "all" ? Object.keys(S) : [name]) await run(n, sw);
