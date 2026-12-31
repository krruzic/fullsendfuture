// The arena select's previews: per arena an 8 s loop of the slow orbit (CPU cars fighting), rendered by the game
// itself in clip mode (deterministic steps) at the venue window's size, encoded to public/ui2/arenas/<id>.webm (VP9)
// plus a poster <id>.webp (its first frame). Building an arena live costs 1-3 s of main thread, so the menus show
// these instead and switching arenas is instant. Rerun after an arena's look changes. Dev server on :5230.
// The Dungeon has a roof: its orbit runs inside, under the fixtures, over the chasm's east end (clear of the
// chandeliers). HIRISE stands among towers: its orbit swings round the open south-west, above the neighbour's
// helipad, looking at the decks. Melee's and the Stadium's stand off outside. Atomic's looks across the shaft
// at the plant's towers, Road Kill's into the low sun, Downtown's up the avenue.
// The Station's is two shots, dissolved into each other: the hall over a ramp's mouth, then the dark platforms under it as a
// train comes in (UNDER).
// Usage: node --experimental-transform-types tools/arenaloops.ts [arena...]
import { chromium } from "playwright-core";
import { captureUrl, launchBrowser } from "./lib/capture.ts";
import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync, statSync } from "node:fs";

/** The capture server of this working tree (tools/lib/capture.ts), not the playtest server. */
const RB = await captureUrl();

const ARENAS = [
  "stadium",
  "melee",
  "tundra",
  "atomic",
  "downtown",
  "plaza",
  "roadkill",
  "dungeon",
  "hirise",
  "station",
];
/** The hour each is shown at: its own character (docs/handoff/mood-*.md), with colour in the sky and the lamps on. */
export const HOURS: Record<string, number> = {
  stadium: 18.65,
  melee: 9,
  tundra: 16.3,
  atomic: 18.65,
  downtown: 17.6,
  plaza: 5.3,
  roadkill: 6.55,
  hirise: 18.7,
  station: 17.7,
};
/** Bytes a loop. */
const BUDGET = 720e3;
/** The set is one brightness: a picture darker than this (mean of its 8-bit luma) is lifted to it, by MOST stops at the
 * most, the way the player's own BRIGHTNESS setting does it. */
const LEVEL = 76,
  MOST = 1.4;
/** The orbit: where it starts (radians), how far out (metres, or k x the arena's size), how high, looking at what. */
export const ORBIT: Record<
  string,
  { a: number; r?: number; k?: number; y?: number; at?: number[]; fov?: number; turn?: number }
> = {
  any: { a: 0.6 },
  // (far enough out for the place it stands in; the name on the drum)
  stadium: { a: 5.1, r: 240, y: 122, at: [0, 4, 0], fov: 50 },
  // (over the south hall's end toward the lettering on the north one)
  tundra: { a: 4.95, k: 0.62, y: 60, at: [0, 6, 0] },
  atomic: { a: 2.2, k: 0.6, y: 48, at: [0, 13, 0] },
  downtown: { a: -0.3, k: 0.42, y: 50, at: [0, 24, 0] },
  // (the fountain, the lawns, the galleria)
  plaza: { a: 4.1, k: 0.56, y: 48, at: [0, 11, 0] },
  // (the PULSE station against the low sun)
  roadkill: { a: 5.15, k: 0.58, y: 46, at: [0, 14, 0] },
  // (from the runway's side: the aircraft at the doors, the terminal and the town behind, the battle through the roof)
  melee: { a: 2.05, r: 215, y: 92, at: [30, 2, 26], fov: 52 },
  // (in the hall: the clock, the evening windows, a ramp going down into the dark; slower, there are piers)
  station: { a: 0.69, r: 62.8, y: 22, at: [15, 3, 4], fov: 60, turn: -0.03 },
  dungeon: { a: 1.95, r: 50, y: 15.5 },
  // (the open side: all the decks, the roof, the neighbours)
  hirise: { a: 2.45, r: 98, y: 46, at: [0, 11, 0] },
};
/** A second shot, for the other half of the loop: the camera's way (from, to), what it looks at, stops brighter; it waits for
 * the next train on `track`. `cars`: put down driving (x, z, heading in degrees from +z, m/s). */
const UNDER: Record<string, { from: number[]; to: number[]; at: number[]; fov: number; up: number; track: number; cars: number[][] }> = {
  station: { from: [-32.4, 3.3, 37], to: [-31.2, 3.5, 32], at: [-28.5, 2.6, -20], fov: 60, up: 0.2, track: 1, cars: [[-31, 24, 180, 11], [-27, -34, -8, 10]] },
}; // prettier-ignore
const only = process.argv.slice(2);
const W = 1320,
  H = 600,
  FPS = 24,
  SECS = 8,
  /** Seconds crossfaded from the end into the start, so the loop has no cut. */
  FADE = 1;
const out = "public/ui2/arenas";
mkdirSync(out, { recursive: true });

async function record(): Promise<void> {
  const browser = await launchBrowser({
    executablePath: "/usr/bin/chromium",
    headless: true,
    args: ["--use-angle=vulkan", "--enable-features=Vulkan", "--ignore-gpu-blocklist", "--mute-audio"],
  });
  for (const id of ARENAS.filter((a) => !only.length || only.includes(a))) {
    const page = await browser.newPage({ viewport: { width: W, height: H } });
    // other agents edit files while this runs: no HMR reloads mid-run
    await page.route("**/@vite/client", async (route) => {
      const res = await route.fetch();
      const body = (await res.text()).replace(
        /new WebSocket\(/g,
        "new (class { constructor() {} addEventListener() {} removeEventListener() {} send() {} close() {} })(",
      );
      await route.fulfill({ response: res, body });
    });
    const cars = ["vortex", "brawler", "glider", "inferno"].join(",");
    // (no sonic: its blast is a dome that hides half the arena from up here)
    await page.goto(
      `${RB}/?arena=${id}&players=1&field=4&kills=999&weapons=gatling,grenade,missile,mine,plasma,rocket,ram&seed=29&boost=0&hour=${HOURS[id] ?? "own"}&quality=ultra&cars=${cars}` +
        `&paint=orange-black-gunmetal,blue-white-black,yellow-black-gunmetal,green-white-black`,
    );
    await page.waitForFunction(() => (window as unknown as { rb?: { world?: unknown } }).rb?.world, null, {
      timeout: 60000,
    });
    await page.evaluate(() => (window as unknown as { rb: { arenaLoaded: Promise<void> } }).rb.arenaLoaded);
    await page.evaluate(`(async () => {
    const rb = window.rb;
    const { botAutopilot } = await import("/src/sim/bot.ts");
    rb.autopilot = botAutopilot(0, 0.75);
    rb.mode = "attract";
    rb.hud.canvas.style.display = "none";
    const cam = rb.cams[0].cam.clone();
    cam.fov = 50; cam.near = 1; cam.far = 2400;
    const o = ${JSON.stringify(ORBIT[id] ?? ORBIT.any)};
    cam.fov = o.fov ?? 50;
    window.__orbit = { cam, a: o.a };
    rb.camera = () => {
      const { cam, a } = window.__orbit, r = o.r ?? rb.world.arena.def.size * (o.k ?? 0.62);
      cam.aspect = innerWidth / innerHeight;
      cam.position.set(Math.sin(a) * r, o.y ?? r * 0.42, Math.cos(a) * r);
      cam.lookAt(...(o.at ?? [0, 0, 0]));
      cam.updateProjectionMatrix();
      return [{ cam, rect: { x: 0, y: 0, w: rb.renderer.width, h: rb.renderer.height }, car: 0 }];
    };
    rb.advance(3);
  })()`);
    let stops = 0;
    const luma = async () => {
      await page.waitForTimeout(400);
      const shot = await page.screenshot({ type: "jpeg", quality: 90 });
      const grey = execFileSync(
        "ffmpeg",
        ["-loglevel", "error", "-i", "-", "-vf", "scale=64:32,format=gray", "-f", "rawvideo", "-"],
        {
          input: shot,
        },
      );
      return grey.reduce((sum, v) => sum + v, 0) / grey.length;
    };
    const was = await luma();
    for (let k = 0, l = was; k < 4 && l < LEVEL - 1; k++) {
      stops = Math.min(MOST, stops + Math.log2(LEVEL / l) * 1.2);
      await page.evaluate(`window.rb.renderer.setBrightness(${stops})`);
      l = await luma();
    }
    console.log(`  ${id}: luma ${was.toFixed(0)}, ${stops.toFixed(2)} stops up`);
    const tmp = `runs/arenaloops/${id}`;
    rmSync(tmp, { recursive: true, force: true });
    mkdirSync(tmp, { recursive: true });
    const two = UNDER[id],
      all = (SECS + FADE) * FPS,
      cut = two ? (all + FADE * FPS) / 2 : all;
    for (let f = 0; f < cut; f++) {
      await page.evaluate(
        `(() => { window.__orbit.a += ${ORBIT[id]?.turn ?? 0.07} / ${FPS}; window.rb.advance(1 / ${FPS}); })()`,
      );
      await page.screenshot({ path: `${tmp}/f${String(f).padStart(3, "0")}.jpg`, type: "jpeg", quality: 94 });
    }
    if (two) {
      await page.evaluate(`(() => {
        const rb = window.rb, w = rb.world, S = ${JSON.stringify(two)}, cam = window.__orbit.cam;
        rb.autopilot = null;
        const due = () => w.trainWarning(S.track).run.in - w.time;
        while (due() > 0.1 || due() < -1) rb.advance(1 / 30);
        S.cars.forEach(([x, z, to, v], i) => {
          const b = w.cars[i].body, a = (to * Math.PI) / 180;
          b.pos = { x, y: 0.9, z }; b.q = { x: 0, y: Math.sin(a / 2), z: 0, w: Math.cos(a / 2) };
          b.vel = { x: Math.sin(a) * v, y: 0, z: Math.cos(a) * v }; b.w = { x: 0, y: 0, z: 0 };
          w.cars[i].hp = w.cars[i].T.car.hp;
          rb.override[i] = { steer: 0, throttle: 0.3, brake: 0, pitch: 0, handbrake: false, wings: false, fire: false, drop: false };
        });
        window.__k = 0;
        cam.fov = S.fov;
        rb.renderer.setBrightness(S.up);
        rb.camera = () => {
          cam.aspect = innerWidth / innerHeight;
          cam.position.set(...S.from.map((v, i) => v + (S.to[i] - v) * window.__k));
          cam.lookAt(...S.at);
          cam.updateProjectionMatrix();
          return [{ cam, rect: { x: 0, y: 0, w: rb.renderer.width, h: rb.renderer.height }, car: 0 }];
        };
        rb.advance(0.4);
      })()`);
      await page.waitForTimeout(400);
      // (the first of them dissolve out of the last of the first shot)
      const from = cut - FADE * FPS;
      for (let f = from; f < all; f++) {
        await page.evaluate(`(() => { window.__k = ${(f - from) / (all - from)}; window.rb.advance(1 / ${FPS}); })()`);
        const to = `${tmp}/f${String(f).padStart(3, "0")}.jpg`,
          b = `${tmp}/b.jpg`;
        await page.screenshot({ path: f < cut ? b : to, type: "jpeg", quality: 94 });
        if (f < cut)
          execFileSync("magick", [to, b, "-define", `compose:args=${Math.round((100 * (f - from + 1)) / (cut - from + 1))}`, "-compose", "blend", "-composite", "-quality", "94", to]); // prettier-ignore
      }
      rmSync(`${tmp}/b.jpg`);
    }
    await page.close();
    // seamless loop: frames [FADE, SECS + FADE), the last FADE seconds dissolving into frames [0, FADE)
    const filter =
      `[0]split[a][b];[a]trim=start=${FADE},setpts=PTS-STARTPTS[main];` +
      `[b]trim=end=${FADE},setpts=PTS-STARTPTS[head];` +
      `[main][head]xfade=transition=fade:duration=${FADE}:offset=${SECS - FADE},format=yuv420p[v]`;
    // (dense ones, a full Stadium, a little coarser: a loop has a budget)
    for (let crf = 50; crf <= 60; crf += 2) {
      execFileSync("ffmpeg", [
        ...["-y", "-loglevel", "error", "-framerate", String(FPS), "-i", `${tmp}/f%03d.jpg`],
        ...["-filter_complex", filter, "-map", "[v]"],
        ...["-c:v", "libvpx-vp9", "-crf", String(crf), "-b:v", "0", "-row-mt", "1", "-an"],
        `${out}/${id}.webm`,
      ]);
      if (statSync(`${out}/${id}.webm`).size < BUDGET) break;
    }
    const poster = `${tmp}/f${String(FADE * FPS).padStart(3, "0")}.jpg`;
    execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-i", poster, "-quality", "84", `${out}/${id}.webp`]);
    console.log(`${out}/${id}.webm`);
  }
  await browser.close();
}
if (/arenaloops/.test(process.argv[1] ?? "")) await record();
