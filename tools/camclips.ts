// Chase camera clips, before / after: scripted cases in the test arena (and CPU drivers in a real one) rendered in
// headless Chromium through the dev server (:5230), stepped in game time like tools/shots.ts. --old swaps in the camera
// as it was (runs/camera/camera_old.ts with runs/camera/tuning_old.json, written by hand from git). Writes
// runs/camera/<case>-<before|after>/ (frames, sheet.jpg, clip.mp4) and, when both exist, <case>-compare.mp4 (before
// on top). Usage: node --experimental-transform-types tools/camclips.ts <case|all> [--old] [--compare (only stack the clips)]
import { captureUrl, launchBrowser } from "./lib/capture.ts";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, rmSync } from "node:fs";

/** The capture server of this working tree (tools/lib/capture.ts), not the playtest server. */
const RB = await captureUrl();

type Cmd = Record<string, number | boolean>;
interface Case {
  url: string;
  secs: number;
  every: number;
  setup?: string;
  steps: { t: number; cmd: Cmd[]; run?: string }[];
  size?: [number, number];
  bots?: boolean;
}

const gas = { throttle: 1 };
const C: Record<string, Case> = {
  // under the two-level deck on pillars, the kicker, the flight over the trench, the landing
  jump: {
    url: "?players=1&arena=test",
    secs: 9,
    every: 0.1,
    setup: "rb.world.cars[0].body.pos={x:0,y:1.2,z:-120}",
    steps: [{ t: 0, cmd: [gas] }],
  },
  // the same with wings out, a barrel roll and a glide
  wingflip: {
    url: "?players=1&arena=test",
    secs: 10,
    every: 0.1,
    setup: "rb.world.cars[0].body.pos={x:0,y:1.2,z:-120}",
    steps: [
      { t: 0, cmd: [gas] },
      { t: 3.6, cmd: [{ throttle: 1, wings: true }] },
      { t: 4.2, cmd: [{ wings: true, steer: 1 }] },
      { t: 5.2, cmd: [{ wings: true }] },
    ],
  },
  // the monster truck backs into the south wall, turns and drives out past a pillar
  wall: {
    url: "?players=1&arena=test&cars=stomper",
    secs: 8,
    every: 0.1,
    setup: "rb.world.cars[0].body.pos={x:20,y:1.4,z:-122}",
    steps: [
      { t: 0, cmd: [{ brake: 1 }] },
      { t: 3.2, cmd: [{ brake: 1, steer: 1 }] },
      { t: 4.2, cmd: [{ throttle: 1, steer: -0.5 }] },
      { t: 5.5, cmd: [{ throttle: 1, steer: 0.4 }] },
    ],
  },
  // the formula car swerves round the pillar under the deck
  pillar: {
    url: "?players=1&arena=test&cars=apex",
    secs: 6,
    every: 0.1,
    setup: "rb.world.cars[0].body.pos={x:22,y:1.2,z:-125}",
    steps: [
      { t: 0, cmd: [{ throttle: 0.8, steer: 0.25 }] },
      { t: 1.6, cmd: [{ throttle: 0.8, steer: -0.6 }] },
      { t: 3, cmd: [{ throttle: 0.8, steer: 0.5 }] },
    ],
  },
  // wrecked at speed, the wreck cam, the respawn
  death: {
    url: "?players=1&arena=test",
    secs: 6,
    every: 0.1,
    setup: "rb.world.cars[0].body.pos={x:-60,y:1.2,z:-120}",
    steps: [
      { t: 0, cmd: [gas] },
      { t: 1.5, cmd: [gas], run: "rb.world.kill(rb.world.cars[0], -1, 'wreck')" },
    ],
  },
  // two players stacked (each view 32:9) over the kicker
  duo: {
    url: "?players=2&arena=test",
    secs: 7,
    every: 0.1,
    setup: "rb.world.cars[0].body.pos={x:0,y:1.2,z:-120};rb.world.cars[1].body.pos={x:-12,y:1.2,z:-120}",
    steps: [{ t: 0, cmd: [gas, { throttle: 1, steer: 0.15 }] }],
    size: [1280, 720],
  },
  // four CPU drivers fighting in the Stadium, 4-way split
  bots: {
    url: "?players=4&arena=stadium&seed=3",
    secs: 12,
    every: 0.1,
    bots: true,
    steps: [{ t: 0, cmd: [] }],
    size: [1280, 720],
  },
};

async function run(name: string, old: boolean): Promise<void> {
  const sc = C[name];
  const out = `runs/camera/${name}-${old ? "before" : "after"}`;
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  const browser = await launchBrowser({
    executablePath: "/usr/bin/chromium",
    headless: true,
    args: ["--use-angle=vulkan", "--enable-features=Vulkan", "--ignore-gpu-blocklist"],
  });
  const [w, h] = sc.size ?? [960, 540];
  const page = await browser.newPage({ viewport: { width: w, height: h } });
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  // no HMR socket: other agents' edits would reload the page mid-clip
  await page.routeWebSocket(/./, () => {});
  await page.goto(`${RB}/${sc.url}`);
  await page.waitForFunction(() => (window as unknown as { rb?: { world?: unknown } }).rb?.world, null, {
    timeout: 30000,
  });
  await page.evaluate(() => (window as unknown as { rb: { arenaLoaded: Promise<void> } }).rb.arenaLoaded);
  await page.evaluate(
    async ([setup, old, bots]) => {
      const rb = (window as unknown as { rb: Record<string, any> }).rb; // eslint-disable-line
      rb.clip = true;
      if (old) {
        const m = await import(/* @vite-ignore */ "/runs/camera/camera_old.ts" as string);
        const oldT = await (await fetch("/runs/camera/tuning_old.json")).json();
        rb.cams = rb.cams.map(() => new m.ChaseCam({ ...rb.world.T, camera: oldT.camera }));
      }
      if (bots) {
        const { Bot } = await import(/* @vite-ignore */ "/src/sim/bot.ts" as string);
        const list = rb.world.cars.map((c: { id: number }) => new Bot(c.id, rb.world, 7));
        rb.autopilot = (wd: unknown, i: number) => list[i].command(wd);
      }
      new Function("rb", setup as string)(rb);
    },
    [sc.setup ?? "", old, !!sc.bots] as const,
  );
  let frame = 0;
  let ran = -1;
  for (let t = 0; t < sc.secs - 1e-6; t += sc.every) {
    let si = -1;
    sc.steps.forEach((s, k) => s.t <= t + 1e-6 && (si = k));
    const step = sc.steps[si];
    const run = si !== ran ? (step?.run ?? "") : "";
    ran = si;
    await page.evaluate(
      ([cmds, every, run, bots]) => {
        const rb = (window as unknown as { rb: Record<string, any> }).rb; // eslint-disable-line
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
        if (!bots) (cmds as Cmd[]).forEach((c, i) => (rb.override[i] = { ...base, ...c }));
        if (run) new Function("rb", run as string)(rb);
        rb.advance(every as number);
      },
      [step?.cmd ?? [], sc.every, run, !!sc.bots] as const,
    );
    await page.waitForTimeout(30);
    await page.screenshot({ path: `${out}/f${String(frame++).padStart(3, "0")}.png` });
  }
  await browser.close();
  if (errors.length) console.log("ERRORS:\n" + errors.join("\n"));
  execFileSync("bash", ["-c", `montage ${out}/f*[05].png -tile 6x -geometry 320x+2+2 ${out}/sheet.jpg`]);
  const fps = String(Math.round(1 / sc.every));
  execFileSync("ffmpeg", [
    "-y",
    "-loglevel",
    "error",
    "-framerate",
    fps,
    "-i",
    `${out}/f%03d.png`,
    "-pix_fmt",
    "yuv420p",
    `${out}/clip.mp4`,
  ]);
  console.log(`${out}/sheet.jpg`);
}

/** Before over after, once both clips exist. */
function compare(name: string): void {
  const b = `runs/camera/${name}-before/clip.mp4`,
    a = `runs/camera/${name}-after/clip.mp4`;
  if (existsSync(b) && existsSync(a))
    execFileSync("ffmpeg", [
      "-y",
      "-loglevel",
      "error",
      "-i",
      b,
      "-i",
      a,
      "-filter_complex",
      "vstack=inputs=2",
      "-pix_fmt",
      "yuv420p",
      `runs/camera/${name}-compare.mp4`,
    ]);
}

const name = process.argv[2] ?? "jump";
const old = process.argv.includes("--old");
if (!process.argv.includes("--compare")) for (const n of name === "all" ? Object.keys(C) : [name]) await run(n, old);
for (const n of name === "all" ? Object.keys(C) : [name]) compare(n);
