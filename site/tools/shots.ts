// The landing page's art (site/img), taken from the running game so it can be redone whenever the game changes. Every
// clip is the real game in clip mode (window.rb.advance: deterministic steps of game time, CPU drivers in every seat),
// rendered at twice the size it is shown on the page (deviceScaleFactor 2, the renderer's DPR cap lifted for the
// capture: ULTRA) and stepped at 60 fps on Playwright's virtual clock, so the sim, the cameras, the effects AND the HUD
// (which animates on the page's clock) all move exactly 1/60 s a frame. Frames are lossless PNGs; each clip is
// encoded once, H.264 Main at 30 fps at about the size it is shown (see MB), with a WebP poster of its first frame; the
// hero also upright for phones (hero.tall).
//   hero     the centrepiece: four players in split screen at the Stadium (random spawn weapons, double ammo). P1 is
//            put on the bunker's south ramp at speed and drives over the roof's crown, wings out, through the scoreboard hoop; the
//            rest is the CPUs' own fight. Several seeds / start times are simulated first (no frames) and the window
//            with the most going on (rockets, mines going off, rams, kills) is the one filmed. -> hero.mp4,
//            hero.webp (poster)
//   wings    one view, chase camera: the boost ramp over the Lodge's roof (Tundra), then the hoop run by daylight, cut
//            together -> wings.mp4, wings.webp (the beats alike)
//   weapons  ROCKET ARENA, one view behind a CPU: the window of a few arenas / seeds where it fires and hits most and
//            wrecks someone mid-window (the fireball) -> weapons.mp4
//   rules    a few presets cut together (their rules are on the HUD) -> rules.mp4
//   couch    two team-mates stacked (team underglow) against two CPUs, a busy window of a few arenas / seeds -> couch.mp4
//   arenas   one still per arena: a car on a scripted ride (RIDES), the camera beside it (CARDS) -> arena-<id>.webp
// The hour is pinned for every shot (day, dusk and night across the page), several cars wear their special liveries.
//   art      the share image (2x: 2400 x 1260) and the PNG icons (composed in the page with the site's own fonts, the
//            vector logo / mark)
// Frames go to --tmp. The pages come from this tree's capture server (tools/lib/capture.ts: no HMR, never :5230).
// Usage: node --experimental-transform-types site/tools/shots.ts [--only=hero,wings,weapons,rules,couch,arenas,art]
//        [--arenas=tundra,melee] (only those arena cards) [--encode] (re-encode the clips' frames in --tmp, no capture)
//        [--weapons=roadkill,tundra] [--couch=plaza,hirise] (the arenas searched) [--base=http://...]
//        [--tmp=/tmp/opencode/rbsite]
//        --only=arenas --probe [--cams="x,y,z,lx,ly,lz[,fov];..."] [--ride=square --t=1.9] [--hour=18]
//        (card camera candidates round the car into runs/site/cards/)
//        --only=peek --q="arena=tundra&players=1&field=4&watch&rules=lava&seed=4" --at=3,29.5 [--name=lava]
import { type Browser, type Page } from "playwright-core";
import { captureUrl, launchBrowser } from "../../tools/lib/capture.ts";
import { execFileSync } from "node:child_process";
import { mkdirSync, readdirSync, rmSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";

/** The capture server of this working tree (tools/lib/capture.ts), not the playtest server. */
const RB = await captureUrl();

const arg = (k: string, d: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const BASE = arg("base", RB).replace(/\/+$/, "");
const TMP = arg("tmp", "/tmp/opencode/rbsite");
const ONLY = arg("only", "hero,wings,weapons,rules,couch,arenas,art").split(",");
const IMG = fileURLToPath(new URL("../img", import.meta.url));
mkdirSync(IMG, { recursive: true });
mkdirSync(TMP, { recursive: true });

const ARENAS = [
  "stadium",
  "tundra",
  "atomic",
  "downtown",
  "plaza",
  "roadkill",
  "dungeon",
  "hirise",
  "melee",
  "station",
];
/** Four seats: car and livery (special, special2, special3: a car's own skins, docs/cars.md). */
const seats = (...c: [string, string][]) =>
  `cars=${c.map((x) => x[0]).join()}&livery=${c.map((x) => x[1]).join()}` +
  "&paint=orange-black-gunmetal,blue-white-black,yellow-black-gunmetal,green-white-black";
const CARS = seats(["vortex", "stripes"], ["brawler", "special3"], ["glider", "special3"], ["inferno", "special2"]);
const FPS = 60;

/**
 * Scripted rides (P1 put down at speed, the CPUs' fight going on round it): where, heading (degrees, 0 = +z), m/s, and
 * the driving: `fly` over a boost ramp with the wings out and the nose held level, `hoop` wings out and hands off,
 * `bank` held up Atomic's bowl.
 */
type Ride = { pos: number[]; yaw: number; v: number; drive: "fly" | "hoop" | "bank" };
const ramp = (x: number, y: number, z: number, yaw: number): Ride => {
  const a = (yaw * Math.PI) / 180;
  return { pos: [x - Math.sin(a) * 12, y + 1, z - Math.cos(a) * 12], yaw, v: 22, drive: "fly" };
};
const RIDES: Record<string, Ride> = {
  // the Stadium's hoop, from the bunker's south ramp (hoop() below)
  hoop: { pos: [0, 3.4, -32], yaw: 0, v: 28, drive: "hoop" },
  // boost ramps (src/sim/arenas): over Melee's gantry, the Lodge's roof (Tundra), Atomic's core, Union Square from the west roof,
  // off Plaza's south side, over Road Kill's viaduct, the Dungeon's chasm, HIRISE's atrium from the roof
  gantry: ramp(-17, 0, 24, 90),
  lodge: ramp(60, 0, 15, -90),
  core: ramp(36.96, 0, 15.31, 247.5),
  square: ramp(-48.6, 16, -12, 90),
  plaza: ramp(40, 0, -58, 90),
  viaduct: ramp(-76, 0, 34, 180),
  chasm: ramp(22, 0, 31, 180),
  roof: ramp(32, 24, 7, -90),
  // onto the Station's clock
  clock: ramp(0, 8, 47, 180),
  // Atomic's bowl, 6 m up the bank
  bowl: { pos: [104, 1, -30], yaw: 14, v: 38, drive: "bank" },
};

/**
 * The arena cards: the hour, P1's car, the ride it is on `t` seconds after it starts, and the camera beside it: `ring`
 * is [degrees round the car, metres out, metres over it], looking at a point just under it, so a card follows its ride
 * when an arena changes; `up`: a dark place brighter by so many stops. Each shows the thing its arena is known for; chosen from `--only=arenas --probe` sheets.
 */
type Card = { hour: number; car: [string, string]; ride: string; t: number; ring: number[]; fov?: number; up?: number };
const CARDS: Record<string, Card> = {
  // just through the hoop, the crowd and the screens behind
  stadium: { hour: 19.2, car: ["vortex", "special"], ride: "hoop", t: 2.65, ring: [11, 11, -1.5], up: 0.75 },
  // over the gantry gap and the lit pool, first light in the hangar's roof
  melee: { hour: 6.8, car: ["brawler", "special3"], ride: "gantry", t: 2.3, ring: [56, 9, 2.5] },
  // off the ramp at the west gable, over the lodge's roof, the mountain behind
  tundra: { hour: 16.3, car: ["sandstorm", "special3"], ride: "lodge", t: 2.3, ring: [326, 9, 2.5] },
  // riding the bowl, a cooling tower over the rim
  atomic: { hour: 18.4, car: ["inferno", "special"], ride: "bowl", t: 1.9, ring: [191, 11, -1.5], up: 0.3 },
  // a taxi over Union Square
  downtown: { hour: 17.3, car: ["cabbie", "special"], ride: "square", t: 2.4, ring: [281, 11, -1.5] },
  // off the south side's ramp, the lawns and trees behind
  plaza: { hour: 7.6, car: ["glider", "special3"], ride: "plaza", t: 2, ring: [101, 9, 2.5] },
  // over the viaduct at sunrise
  roadkill: { hour: 6.6, car: ["hauler", "special"], ride: "viaduct", t: 2.3, ring: [281, 11, -1.5], up: 0.3 },
  // over the chasm, the bridge behind (no sky, no hour)
  dungeon: { hour: 0, car: ["hauler", "special2"], ride: "chasm", t: 2.1, ring: [101, 9, 2.5], up: 0.7 },
  // off the roof's ramp at nightfall, the city round it
  hirise: { hour: 18.6, car: ["freighter", "special"], ride: "roof", t: 2.2, ring: [11, 11, -1.5], up: 0.4 },
  // in the hall, on the way to the clock's top
  station: { hour: 17.6, car: ["monarch", "special"], ride: "clock", t: 2.2, ring: [56, 9, 2.5] },
};

const browser: Browser = await launchBrowser({
  executablePath: process.env.CHROMIUM ?? "/usr/bin/chromium",
  headless: true,
  args: ["--use-angle=vulkan", "--enable-features=Vulkan", "--ignore-gpu-blocklist", "--mute-audio"],
});
const errors: string[] = [];

/** In the page, once: the event log and the director (the scripted hoop run on top of the CPU drivers). */
const DIRECTOR = `(() => {
  const rb = window.rb;
  rb.clip = true;
  window.__ev = [];
  const prev = rb.onEvents;
  rb.onEvents = (w, ev) => {
    prev?.(w, ev);
    for (const e of ev) window.__ev.push({ ...e, t: w.time });
  };
  const IDLE = { steer: 0, throttle: 0, brake: 0, pitch: 0, handbrake: false, wings: false, fire: false, drop: false };
  window.__dir = {
    run: null,
    thru: false,
    // nobody whose view is on screen has a shield bubble or cloak
    bare: false,
    // per tick, per car: [cars in front within 45 m, m/s, up, alive] (what its view has to show)
    log: [],
    // how upright P1 was at the hoop and at the end of the run, seconds the others spent lying on their side or roof
    upAt: 0,
    upEnd: 0,
    flop: 0,
    // on the south ramp at speed, facing the crown on the bunker's roof and the hoop beyond it
    hoop(i, arm) {
      // the others' weapons for the window (hero: a rocket, mines, a ram), so it has a bit of everything
      (arm ?? []).forEach((w, k) => {
        const o = rb.world.cars[k];
        if (w && k !== i && o) { o.weapon = w; o.ammo = rb.world.T.weapons[w].ammo; }
      });
      // a whole car at its ride height (one with a wheel knocked off rolls into the ring). 28 m/s up the ramp crosses the
      // hoop 1.5 m under its middle after 2.15 s, level, and comes down past the north kicker
      this.ride(i, { pos: [0, 3.4, -32], yaw: 0, v: 28, drive: "hoop" }, 3.2);
      rb.world.cars[i].body.vel.y = 3.4;
      this.thru = false;
      this.flop = 0;
    },
    ride(i, r, secs) {
      const c = rb.world.cars[i];
      const b = c.body;
      const a = (r.yaw * Math.PI) / 180;
      c.hp = c.T.car.hp;
      b.pos = { x: r.pos[0], y: r.pos[1], z: r.pos[2] };
      b.vel = { x: Math.sin(a) * r.v, y: 0, z: Math.cos(a) * r.v };
      b.q = { x: 0, y: Math.sin(a / 2), z: 0, w: Math.cos(a / 2) };
      b.w = { x: 0, y: 0, z: 0 };
      b.steer = 0; b.knockT = 0; b.drift = 0; b.driftOn = false; b.wingsOpen = 0; b.boostT = 0;
      for (const w of b.wheels) w.lost = false;
      this.run = { i, t0: rb.world.time, air: -1, secs, drive: r.drive };
    },
    // the nose a little up through a flight
    level(q) {
      const nose = 2 * (q.y * q.z - q.w * q.x);
      return Math.max(-1, Math.min(1, (nose - 0.14) * 2.5));
    },
    // steering that holds a car 6 m up Atomic's bank at 40 m/s (tools/bowlshots.ts)
    bank(b) {
      const { pos: p, vel: v, q } = b;
      const s = Math.hypot(v.x, v.y, v.z);
      const lx = 1 - 2 * (q.y * q.y + q.z * q.z), lz = 2 * (q.x * q.z - q.w * q.y), ly = 2 * (q.x * q.y + q.w * q.z);
      const out = (lx * p.x + lz * p.z) / Math.hypot(p.x, p.z) + ly;
      const e = Math.max(-0.3, Math.min(0.3, (6.6 - p.y) * 0.06)) - v.y / Math.max(5, s);
      return { ...IDLE, throttle: s < 40 ? 1 : 0, steer: Math.sign(-e * out) * Math.min(1, Math.abs(e) * 5) ** 0.5 };
    },
    up(c) {
      const q = c.body.q;
      return 1 - 2 * (q.x * q.x + q.z * q.z);
    },
    step(dt) {
      const r = this.run;
      if (r) {
        const c = rb.world.cars[r.i];
        const t = rb.world.time - r.t0;
        if (r.air < 0 && c.body.airTime > 0.1) r.air = rb.world.time;
        const wings = r.air >= 0 && rb.world.time - r.air > 0.2;
        rb.override[r.i] =
          t >= r.secs ? null : r.drive === "bank" ? this.bank(c.body) : { ...IDLE, throttle: 1, wings, pitch: r.air >= 0 && r.drive === "fly" ? this.level(c.body.q) : 0 };
        if (t >= r.secs) {
          this.upEnd = this.up(c);
          this.run = null;
        }
      }
      if (this.bare) for (const c of rb.world.cars.slice(0, rb.players)) c.shieldUntil = c.invisUntil = 0;
      rb.advance(dt);
      if (r) {
        const c = rb.world.cars[r.i];
        const p = c.body.pos;
        if (Math.abs(p.z - 40) < 1.5 && Math.hypot(p.x, p.y - 12.5) < 7) {
          this.thru = true;
          this.upAt = this.up(c);
        }
      }
      rb.world.cars.forEach((c, k) => {
        if (k !== (r ? r.i : 0) && c.alive && this.up(c) < 0.3) this.flop += dt;
      });
      this.log.push([rb.world.time, ...rb.world.cars.map((c) => {
        const { pos: p, q, vel: v } = c.body;
        const fx = 2 * (q.x * q.z + q.w * q.y), fz = 1 - 2 * (q.x * q.x + q.y * q.y);
        const see = rb.world.cars.filter((o) => {
          const x = o.body.pos.x - p.x, z = o.body.pos.z - p.z, d = Math.hypot(x, z);
          return o !== c && o.alive && d < 45 && Math.abs(o.body.pos.y - p.y) < 8 && x * fx + z * fz > d * 0.8;
        }).length;
        return [see, Math.hypot(v.x, v.y, v.z), this.up(c), c.alive ? 1 : 0];
      })]);
    },
  };
})()`;

/** Other agents edit files while this runs: no HMR reloads mid-run. */
async function noHmr(page: Page): Promise<void> {
  await page.route("**/@vite/client", async (route) => {
    const res = await route.fetch();
    const body = (await res.text()).replace(
      /new WebSocket\(/g,
      "new (class { constructor() {} addEventListener() {} removeEventListener() {} send() {} close() {} })(",
    );
    await route.fulfill({ response: res, body });
  });
}

/**
 * The game with `q`, in clip mode. With `dpr` the page renders at that device pixel ratio on the ULTRA preset
 * (anti-aliasing, shadows, reflections, more pixels than it saves) and goes onto the virtual clock: frames come only from shoot().
 */
async function open(q: string, w: number, h: number, dpr = 0): Promise<Page> {
  const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: dpr || 1 });
  page.on("pageerror", (e) => errors.push(`${q}: ${e.message}`));
  await noHmr(page);
  await page.goto(`${BASE}/?${q}&quality=${dpr ? "ultra" : "low"}${/\b(hour|daytime)=/.test(q) ? "" : "&hour=own"}`);
  await page.waitForFunction(() => (window as unknown as { rb?: { world?: unknown } }).rb?.world, null, {
    timeout: 90000,
  });
  await page.evaluate(() => (window as unknown as { rb: { arenaLoaded: Promise<void> } }).rb.arenaLoaded);
  await page.evaluate(DIRECTOR);
  // (the match ran on by itself until now, longer on a slower load: again from its first tick, so that a search and the
  // film of its pick see the same battle)
  await page.evaluate("(window.rb.newMatch(), window.rb.arenaLoaded)");
  if (dpr) {
    // (the special liveries' sheets and models come after the arena)
    await page.waitForLoadState("networkidle");
    await page.waitForTimeout(1500);
    await page.clock.install();
    await page.waitForTimeout(100);
    await page.clock.runFor(1000 / FPS);
    const [rw, rh] = (await page.evaluate(
      "(({ width, height }) => [width, height])(window.rb.renderer.gl.domElement)",
    )) as number[];
    if (rw !== w * dpr || rh !== h * dpr) console.log(`  WARNING rendering ${rw} x ${rh}, not ${w * dpr} x ${h * dpr}`);
  }
  return page;
}

/** One frame: the sim (and director) a 60th of a second on, the page's clock too (it renders), a lossless PNG. */
async function shoot(page: Page, path: string): Promise<void> {
  await page.evaluate(`window.__dir.step(${1 / FPS})`);
  await page.clock.runFor(1000 / FPS);
  await page.screenshot({ path });
}
const fname = (dir: string, f: number) => `${dir}/f${String(f).padStart(4, "0")}.png`;

/** Game seconds without frames. */
const skip = (page: Page, secs: number) =>
  page.evaluate(`(() => { for (let k = 0; k < ${Math.round(secs * FPS)}; k++) window.__dir.step(${1 / FPS}); })()`);

/**
 * Game seconds without frames, the last half second on the page's clock too: what fades on that clock (a hit's red
 * flash, a HUD card) and began during the skip has gone by the first frame.
 */
async function lead(page: Page, secs: number): Promise<void> {
  const warm = Math.min(Math.round(secs * FPS), FPS / 2);
  await skip(page, secs - warm / FPS);
  for (let k = 0; k < warm; k++) {
    await page.evaluate(`window.__dir.step(${1 / FPS})`);
    await page.clock.runFor(1000 / FPS);
  }
}

/** Frames of `secs` game seconds into dir/f0000.png... */
async function film(page: Page, name: string, secs: number): Promise<string> {
  const dir = `${TMP}/${name}`;
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const t0 = await now(page);
  for (let f = 0; f < Math.round(secs * FPS); f++) await shoot(page, fname(dir, f));
  if (wrecked(await logOf(page), t0, 1e9)) console.log(`  ${name}: WARNING P1 is wrecked in it`);
  return dir;
}

type Ev = { type: string; t: number; [k: string]: unknown };
const events = (page: Page, from: number): Promise<Ev[]> =>
  page.evaluate(`window.__ev.filter((e) => e.t >= ${from})`) as Promise<Ev[]>;
const now = (page: Page) => page.evaluate("window.rb.world.time") as Promise<number>;

/** How much happens in a window: rockets and missiles fired, mines going off, rams, kills, hits. */
function score(ev: Ev[], car?: number): { score: number; what: string } {
  const n = (f: (e: Ev) => boolean) => ev.filter(f).length;
  const mine = n((e) => e.type === "explode" && e.kind === "mine");
  const rockets = n(
    (e) => e.type === "fire" && ["rocket", "missile", "grenade", "plasma"].includes(e.weapon as string),
  );
  const rams = n((e) => e.type === "crash" && (e.speed as number) > 10);
  const kills = n((e) => e.type === "kill" && (car === undefined || e.killer === car));
  const hits = n((e) => e.type === "hit" && (car === undefined || e.by === car));
  const booms = n((e) => e.type === "explode");
  const s =
    Math.min(mine, 2) * 8 + Math.min(rockets, 10) + Math.min(rams, 3) * 4 + kills * 4 + Math.min(hits, 6) + booms * 0.5;
  return {
    score: s,
    what: `${mine} mines, ${rockets} shots, ${rams} rams, ${kills} kills, ${hits} hits, ${booms} booms`,
  };
}

/**
 * How well a car's view fills a window of the log: rivals in front of it, less for standing still (stuck on a wall),
 * lying on its roof or being a wreck.
 */
type Log = [number, ...[number, number, number, number][]][];
const logOf = (page: Page) => page.evaluate("window.__dir.log") as Promise<Log>;
function view(log: Log, from: number, to: number, car = 0): number {
  const win = log.filter((l) => l[0] >= from && l[0] < to).map((l) => l[car + 1] as number[]);
  const mean = (f: (c: number[]) => number) => win.reduce((a, c) => a + f(c), 0) / Math.max(1, win.length);
  return (
    mean((c) => Math.min(2, c[0])) * 10 -
    mean((c) => (c[1] < 5 ? 1 : 0)) * 25 -
    mean((c) => (c[2] < 0.4 ? 1 : 0)) * 20 -
    mean((c) => 1 - c[3]) * 50
  );
}

/** The car is a wreck at some point of the window: not the car to watch. */
const wrecked = (log: Log, from: number, to: number, car = 0) =>
  log.some((l) => l[0] >= from && l[0] < to && !(l[car + 1] as number[])[3]);

function size(f: string): string {
  return `${(statSync(f).size / 1024).toFixed(0)} KB`;
}

/**
 * Clip budgets in MB, and the width each is shown at (the hero about 1060 px on a 1920 screen, a beat 860). Several
 * 1080p60 clips at 2.5-8 Mbit/s side by side made the page choppy (owner): one small file each now, for every screen.
 */
const MB = { hero: 1.6, beat: 1.1 } as const;
const WIDE = { hero: 1280, beat: 960 } as const;

/**
 * dir/f%04d.png -> name.mp4: H.264 Main, level 3.1, 8-bit 4:2:0, 30 fps, a keyframe a second, the index at the front
 * (faststart): what every phone's and computer's decoder chip takes. Two-pass, lanczos from the 2x frames.
 */
function h264(dir: string, name: string, vf: string, mb: number): void {
  const n = readdirSync(dir).filter((f) => f.endsWith(".png")).length;
  const scale = `${vf}:flags=lanczos+accurate_rnd+full_chroma_int:out_color_matrix=bt709:out_range=tv`;
  const pass = (k: number, out: string[]) =>
    execFileSync("ffmpeg", [
      ...["-y", "-loglevel", "error", "-framerate", String(FPS), "-i", `${dir}/f%04d.png`],
      ...["-vf", `${scale},fps=30,format=yuv420p`],
      ...["-c:v", "libx264", "-preset", "slow", "-tune", "film", "-profile:v", "main", "-level", "3.1"],
      ...["-b:v", `${Math.round((mb * 8000) / (n / FPS))}k`, "-maxrate", "5M", "-bufsize", "8M", "-g", "30"],
      ...["-pass", String(k), "-passlogfile", `${TMP}/x264-${name}`],
      ...["-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-color_range", "tv", "-an"],
      ...out,
    ]);
  pass(1, ["-f", "null", "-"]);
  pass(2, ["-movflags", "+faststart", `${IMG}/${name}.mp4`]);
  console.log(`  ${name}: ${size(`${IMG}/${name}.mp4`)}`);
}

/** A clip's file and its poster (the first frame); the hero also upright for phones. */
function encode(dir: string, name: string): void {
  const kind = name === "hero" ? "hero" : "beat";
  h264(dir, name, `scale=${WIDE[kind]}:-2`, MB[kind]);
  still(fname(dir, 0), `${IMG}/${name}.webp`, kind === "hero" ? 1920 : 1280, kind === "hero" ? 60 : 70);
  if (kind !== "hero") return;
  // the left half of the split: two whole views, one over the other
  h264(dir, "hero.tall", "crop=iw/2:ih:0:0,scale=720:-2", MB.beat);
  still(fname(dir, 0), `${IMG}/hero.tall.webp`, 900, 60, "crop=iw/2:ih:0:0,");
}

function still(src: string, out: string, w: number, q = 78, crop = ""): void {
  execFileSync("ffmpeg", [
    "-y",
    "-loglevel",
    "error",
    "-i",
    src,
    "-vf",
    `${crop}scale=${w}:-2:flags=lanczos`,
    "-quality",
    String(q),
    out,
  ]);
  console.log(`  ${out}: ${size(out)}`);
}

/** Search seeds x start times for the busiest window with the hoop run, then film the winner. */
async function hoopClip(
  name: string,
  q: string,
  w: number,
  h: number,
  secs: number,
  leadIn: number,
  arm: string[] = [],
  // brighter by so many stops (a night picture shown small)
  up = 0,
): Promise<string> {
  const hoop = `window.__dir.hoop(0, ${JSON.stringify(arm)})`;
  const tries: { seed: number; at: number; score: number; what: string }[] = [];
  for (const seed of [3, 7, 11, 19, 23, 29, 31, 37, 41, 43, 47, 53, 59, 61])
    for (const at of [10, 13, 16, 19, 22, 25, 28]) {
      const page = await open(`${q}&seed=${seed}`, 320, 180);
      await page.evaluate("window.__dir.bare = true");
      await skip(page, at);
      // everyone in play when the loop starts (its first frame is the poster and the share image)
      if (!(await page.evaluate("window.rb.world.cars.every((c) => c.alive)"))) {
        await page.close();
        continue;
      }
      const t0 = await now(page);
      await page.evaluate(hoop);
      await skip(page, secs - leadIn);
      const s = score(await events(page, t0 - leadIn));
      const d = (await page.evaluate(
        "(({ thru, upAt, upEnd, flop }) => ({ thru, upAt, upEnd, flop }))(window.__dir)",
      )) as { thru: boolean; upAt: number; upEnd: number; flop: number };
      const alive = (await page.evaluate("window.rb.world.cars[0].alive")) as boolean;
      // (every view of a split screen counts, and so does a fight: a quiet stretch with four tidy views is no hero)
      if (/players=4/.test(q)) s.score *= 2.5;
      const log = await logOf(page);
      const views = Number(/players=(\d)/.exec(q)?.[1] ?? 1);
      // (and P1 has to drive on after it, not into a wall)
      s.score += view(log, t0 - leadIn, t0 - leadIn + secs) * 2;
      for (let c = 1; c < views; c++) s.score += view(log, t0 - leadIn, t0 - leadIn + secs, c) / 2;
      await page.close();
      // a clean run: level through the hoop, on its wheels after; less for rivals lying on their roofs
      const thru = d.thru && d.upAt > 0.9 && d.upEnd > 0.8 && alive;
      s.score -= d.flop * 2;
      if (thru) tries.push({ seed, at, ...s });
      console.log(
        `  seed ${seed} at ${at}: ${thru ? "through the hoop" : d.thru ? "through, not clean" : "MISSED the hoop"}` +
          ` (up ${d.upAt.toFixed(2)} / ${d.upEnd.toFixed(2)}, flopped ${d.flop.toFixed(1)} s), ${s.score.toFixed(1)} (${s.what})`,
      );
    }
  if (!tries.length) throw new Error(`${name}: the hoop run never went through (did the Stadium change?)`);
  const best = tries.sort((a, b) => b.score - a.score)[0];
  console.log(`  ${name}: seed ${best.seed} at ${best.at} (${best.what})`);
  const page = await open(`${q}&seed=${best.seed}`, w, h, 2);
  await page.evaluate(`(window.__dir.bare = true, window.rb.renderer.setBrightness(${up}))`);
  await lead(page, best.at - leadIn);
  // lead seconds before the run starts, then the run; same steps as the search, so the same match
  const dir = `${TMP}/${name}`;
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  for (let k = 0; k < Math.round(secs * FPS); k++) {
    if (k === Math.round(leadIn * FPS)) await page.evaluate(hoop);
    await shoot(page, fname(dir, k));
  }
  if (!(await page.evaluate("window.__dir.thru"))) console.log(`  ${name}: WARNING the filmed run missed the hoop`);
  await page.close();
  return dir;
}

// --encode: no capture, the clips' frames already in --tmp encoded again (after changing MB or the settings)
if (process.argv.includes("--encode")) {
  for (const c of ["hero", "wings", "weapons", "rules", "couch"].filter((c) => ONLY.includes(c)))
    encode(`${TMP}/${c}`, c);
  await browser.close();
  process.exit(0);
}

// --only=peek --q="arena=tundra&players=1&field=4&watch&rules=lava&seed=4" --at=3,29.5,31: what a clip would start on,
// small, into runs/site/peek/ (to choose a cut's arena, seed and second)
if (ONLY.includes("peek")) {
  mkdirSync("runs/site/peek", { recursive: true });
  const page = await open(`${arg("q", "")}&${CARS}`, 960, 540, 1);
  let t = 0;
  for (const at of arg("at", "3").split(",").map(Number)) {
    await lead(page, at - t);
    t = at;
    await shoot(page, `runs/site/peek/${arg("name", "peek")}-${at}.png`);
    t += 1 / FPS;
  }
  await page.close();
}

if (ONLY.includes("hero")) {
  console.log("hero");
  // the search skips straight to the run (lead 0); the film starts at the same tick
  const dir = await hoopClip(
    "hero",
    `arena=stadium&hour=19&players=4&watch&kills=10&spawnWeapon=random&ammo=double&${CARS}`,
    1280,
    720,
    // (then the north wall: it stops there)
    3.6,
    0,
    ["", "rocket", "mine", "ram"],
    0.6,
  );
  encode(dir, "hero");
}

/** Cuts filmed one by one into one clip's frames. */
function join(name: string, parts: string[]): string {
  const dir = `${TMP}/${name}`;
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  let f = 0;
  for (const part of parts)
    for (const p of readdirSync(part).sort()) execFileSync("cp", [`${part}/${p}`, fname(dir, f++)]);
  return dir;
}

if (ONLY.includes("wings")) {
  console.log("wings");
  // the boost ramp at the Lodge's gable (Tundra) and away over its roof, wings out; the first seed whose P1 stays whole
  const q = `arena=tundra&hour=16.3&players=1&field=4&watch&kills=10&spawnWeapon=random&${seats(["vortex", "special2"], ["sandstorm", "special3"], ["freighter", "special2"], ["pip", "special3"])}`;
  const fly = `window.__dir.ride(0, ${JSON.stringify(RIDES.lodge)}, 4)`;
  const secs = 2.8;
  let flight = "";
  for (const seed of [4, 9, 13, 21, 27, 33]) {
    const probe = await open(`${q}&seed=${seed}`, 320, 180);
    await skip(probe, 12);
    await probe.evaluate(fly);
    await skip(probe, secs);
    const [hp, y] = (await probe.evaluate(
      "(({ hp, T, body }) => [hp / T.car.hp, body.pos.y])(window.rb.world.cars[0])",
    )) as number[];
    await probe.close();
    console.log(`  lodge: seed ${seed}, ${(hp * 100).toFixed(0)}% whole, ${y.toFixed(0)} m up`);
    if (hp < 0.99 || y < 15) continue;
    const page = await open(`${q}&seed=${seed}`, 960, 540, 2);
    await lead(page, 12);
    await page.evaluate(fly);
    flight = await film(page, "wings-lodge", secs);
    await page.close();
    break;
  }
  if (!flight) throw new Error("wings: no clean flight over the lodge (did the ramp move?)");
  const hoop = await hoopClip(
    "wings-hoop",
    `arena=stadium&hour=10.5&players=1&field=4&watch&kills=10&spawnWeapon=random&${seats(["vortex", "stripes"], ["stomper", "special"], ["monarch", "special2"], ["apex", "special3"])}`,
    960,
    540,
    3.6,
    0,
  );
  encode(join("wings", [flight, hoop]), "wings");
}

if (ONLY.includes("weapons")) {
  console.log("weapons");
  // ROCKET ARENA, one view behind a CPU: a few arenas and seeds, the 4.5 s in which P1 fires and hits most, more for
  // a wreck by its rocket in the middle of the window (the fireball in view)
  const hour: Record<string, number> = { roadkill: 6.6, downtown: 17.2, atomic: 18.4, plaza: 7.6 };
  const q = (arena: string) =>
    `arena=${arena}&hour=${hour[arena] ?? "own"}&players=1&field=4&watch&kills=10&rules=rockets&` +
    seats(["interceptor", "special"], ["stomper", "special3"], ["freighter", "special2"], ["cabbie", "special"]);
  let best = { arena: "", seed: 0, at: 0, score: -1, what: "" };
  for (const arena of arg("weapons", "roadkill,downtown,atomic,plaza").split(","))
    for (const seed of [2, 5, 9]) {
      const page = await open(`${q(arena)}&seed=${seed}`, 320, 180);
      await skip(page, 40);
      const ev = await events(page, 6);
      const log = await logOf(page);
      await page.close();
      for (let at = 6; at < 36; at += 0.5) {
        const win = ev.filter((e) => e.t >= at && e.t < at + 4.5);
        const s = score(win, 0);
        const mine = win.filter((e) => e.type === "fire" && e.car === 0).length;
        const kill = win.some((e) => e.type === "kill" && e.killer === 0 && e.t > at + 1.5 && e.t < at + 3.5);
        if (wrecked(log, at, at + 4.5)) continue;
        const total = s.score + mine + (kill ? 10 : 0) + view(log, at, at + 4.5);
        if (total > best.score)
          best = {
            arena,
            seed,
            at,
            score: total,
            what: `${mine} shots by P1, ${kill ? "a wreck mid-window, " : ""}${s.what}`,
          };
      }
    }
  console.log(`  weapons: ${best.arena} seed ${best.seed} at ${best.at} (${best.what})`);
  const page = await open(`${q(best.arena)}&seed=${best.seed}`, 960, 540, 2);
  await lead(page, best.at);
  const dir = await film(page, "weapons", 4.5);
  await page.close();
  encode(dir, "weapons");
}

if (ONLY.includes("rules")) {
  console.log("rules");
  // [preset, arena, skip]: each a short cut, the moon while its rules are on the HUD (the line under the scorebug shows from
  // about 3.5 to 6 s; before that the picture is still coming out of the start's red flash). The lava cut is later:
  // the tide comes up at 29 s (THE FLOOR IS LAVA in the scorebug) and P1 takes off over it
  const cuts: {
    rules: string;
    arena: string;
    hour: number;
    at: number;
    car: [string, string];
    ride?: string;
    free?: boolean;
  }[] = [
    { rules: "kaiju", arena: "downtown", hour: 16.9, at: 4.2, car: ["stomper", "special"], free: true },
    { rules: "moon", arena: "atomic", hour: 18.4, at: 4.2, car: ["glider", "special"], ride: "core" },
    { rules: "lava", arena: "tundra", hour: 16.8, at: 30.6, car: ["inferno", "special"] },
    { rules: "micro", arena: "melee", hour: 13, at: 4.2, car: ["pip", "special"], free: true },
  ];
  const parts: string[] = [];
  for (const { rules, arena, hour, at, car, ride, free } of cuts) {
    // (a second and a half before the cut starts: it is in the air by then)
    const early = ride ? 1.5 : 0;
    const go = `window.__dir.ride(0, ${JSON.stringify(RIDES[ride ?? "hoop"])}, 9)`;
    const q = (seed: number) =>
      `arena=${arena}&hour=${hour}&players=1&field=4&watch&kills=10&rules=${rules}&seed=${seed}&` +
      seats(car, ["brawler", "special3"], ["freighter", "special2"], ["vortex", "special"]);
    // the seed with the most in front of P1 while the cut runs; without a fixed second (`free`), the best one too
    let best = { seed: 0, at, score: -1e9 };
    for (const seed of [2, 4, 5, 8, 11, 14, 17, 20, 23, 26]) {
      const page = await open(q(seed), 320, 180);
      await skip(page, at - early);
      if (ride) await page.evaluate(go);
      await skip(page, early + 1.6 + (free ? 20 : 0));
      const log = await logOf(page);
      const ev = await events(page, at);
      await page.close();
      for (let t = at; t <= at + (free ? 20 : 0); t += 0.4) {
        const win = ev.filter((e) => e.t >= t && e.t < t + 1.6);
        const total =
          (wrecked(log, t, t + 1.6) ? -1000 : 0) +
          view(log, t, t + 1.6) +
          Math.min(10, score(win).score) +
          (win.some((e) => e.type === "kill" && e.killer === 0) ? 8 : 0);
        if (total > best.score) best = { seed, at: t, score: total };
      }
    }
    console.log(`  ${rules}: seed ${best.seed} at ${best.at.toFixed(1)} (${best.score.toFixed(1)})`);
    const page = await open(q(best.seed), 960, 540, 2);
    await lead(page, best.at - early);
    if (ride) {
      await page.evaluate(go);
      await lead(page, early);
    }
    parts.push(await film(page, `rules-${rules}`, 1.6));
    await page.close();
  }
  const dir = join("rules", parts);
  encode(dir, "rules");
}

if (ONLY.includes("couch")) {
  console.log("couch");
  // two team-mates stacked, against two CPU cars (the light under every car is its team's); a few arenas and seeds are looked at every half second first, and the 4 s window that is
  // brightest (median of the frame, both views) with something going on in it is filmed
  const q = (arena: string, seed: number) =>
    `arena=${arena}&hour=${{ plaza: 18.9, hirise: 18.6 }[arena] ?? "own"}&players=2&field=4&watch&teams=1&team=0,0,1,1` +
    `&kills=10&spawnWeapon=random&ammo=double&seed=${seed}&cars=hauler,apex,monarch,sandstorm&livery=special2,flames,special2,chevrons`;
  let best = { arena: "", seed: 0, at: 0, score: -1, what: "" };
  for (const arena of arg("couch", "plaza,hirise").split(","))
    for (const seed of [5, 8, 12]) {
      const page = await open(q(arena, seed), 640, 360);
      await skip(page, 6);
      const takes: string[] = [];
      for (let k = 0; k < 48; k++) {
        await skip(page, 0.5);
        takes.push(`${TMP}/couch-probe-${k}.png`);
        await page.screenshot({ path: takes[k] });
      }
      const ev = await events(page, 6);
      const log = await logOf(page);
      await page.close();
      const lum = execFileSync("python3", [
        "-c",
        "import sys\nfrom PIL import Image, ImageStat\n" +
          "print(' '.join(str(ImageStat.Stat(Image.open(f).convert('L')).median[0]) for f in sys.argv[1:]))",
        ...takes,
      ])
        .toString()
        .trim()
        .split(" ")
        .map(Number);
      for (let k = 0; k + 8 <= lum.length; k++) {
        const at = 6.5 + k * 0.5;
        const light = lum.slice(k, k + 8).reduce((a, b) => a + b, 0) / 8;
        if (wrecked(log, at, at + 4, 0) || wrecked(log, at, at + 4, 1)) continue;
        const win = ev.filter((e) => e.t >= at && e.t < at + 4);
        const s = score(win);
        // the sonic blast's sphere and a wreck's fireball are what the clip is for
        const sonic = win.some((e) => e.type === "fire" && e.weapon === "sonic" && e.t < at + 3);
        const kill = win.some((e) => e.type === "kill" && e.t > at + 1 && e.t < at + 3.5);
        const seen = view(log, at, at + 4, 0) + view(log, at, at + 4, 1);
        const total = Math.min(light, 45) + Math.min(s.score, 20) + (sonic ? 8 : 0) + (kill ? 8 : 0) + seen;
        if (total > best.score)
          best = {
            arena,
            seed,
            at,
            score: total,
            what: `median ${light.toFixed(0)}, ${sonic ? "sonic, " : ""}${s.what}`,
          };
      }
    }
  console.log(`  couch: ${best.arena} seed ${best.seed} at ${best.at} (${best.what})`);
  const page = await open(q(best.arena, best.seed), 960, 540, 2);
  await lead(page, best.at);
  const dir = await film(page, "couch", 4);
  await page.close();
  encode(dir, "couch");
}

if (ONLY.includes("arenas")) {
  console.log("arenas");
  // --probe: candidates instead of cards, into runs/site/cards/: two rings of eight round the car on one sheet
  // (<id>.jpg, eight from above and eight from below), or with --cams=x,y,z,lx,ly,lz[,fov];... those cameras (<id>-cam<k>.png, at the card's size)
  const probe = process.argv.includes("--probe");
  const cams = arg("cams", "")
    .split(";")
    .filter(Boolean)
    .map((c) => c.split(",").map(Number))
    .map((c) => ({ pos: c.slice(0, 3), look: c.slice(3, 6), fov: c[6] }));
  if (probe) mkdirSync("runs/site/cards", { recursive: true });
  for (const id of ARENAS.filter((a) => arg("arenas", a).split(",").includes(a))) {
    const card = CARDS[id];
    const hour = arg("hour", String(card.hour));
    const page = await open(
      `arena=${id}&hour=${hour}&players=1&field=4&watch&kills=10&seed=${arg("seed", "29")}&` +
        seats(card.car, ["vortex", "stripes"], ["freighter", "special2"], ["stomper", "special"]),
      640,
      360,
      probe && !cams.length ? 1 : 2,
    );
    // the card's camera (CARDS), HUD off, CPUs fighting
    await page.evaluate(`(() => {
      const rb = window.rb;
      rb.hud.canvas.style.display = "none";
      rb.renderer.setBrightness(${card.up ?? 0});
      const cam = rb.cams[0].cam.clone();
      cam.near = 1; cam.far = 2400;
      window.__card = { pos: [0, 40, 80], look: [0, 0, 0] };
      rb.camera = () => {
        const c = window.__card;
        cam.fov = c.fov ?? 55;
        cam.aspect = innerWidth / innerHeight;
        cam.position.set(...c.pos);
        cam.lookAt(...c.look);
        cam.updateProjectionMatrix();
        return [{ cam, rect: { x: 0, y: 0, w: rb.renderer.width, h: rb.renderer.height }, car: 0 }];
      };
    })()`);
    await skip(page, Number(arg("at", "4")));
    const ride = arg("ride", card.ride);
    await page.evaluate(
      ride === "hoop" ? "window.__dir.hoop(0)" : `window.__dir.ride(0, ${JSON.stringify(RIDES[ride])}, 9)`,
    );
    await skip(page, Number(arg("t", String(card.t))));
    const [x, y, z, hp] = (await page.evaluate(
      "(({ hp, body: { pos: p } }) => [p.x, p.y, p.z, hp])(window.rb.world.cars[0])",
    )) as number[];
    if (hp <= 0) console.log(`  ${id}: WARNING P1 is a wreck`);
    const round = ([deg, r, h]: number[]) => {
      const a = (deg * Math.PI) / 180;
      const pos = [x + Math.sin(a) * r, Math.max(1.2, y + h), z + Math.cos(a) * r];
      return { pos, look: [x, y - 1, z], fov: card.fov ?? 65 };
    };
    // (the light on the cars, the exposure and the sky settle over rendered frames; the battle stands still)
    const settle = (n: number) => page.clock.runFor((n * 1000) / FPS);
    const aim = (c: object) => page.evaluate(`window.__card = ${JSON.stringify(c)}`);
    await aim(round(card.ring));
    await settle(30);
    if (probe) {
      const list = [...cams];
      if (!list.length)
        for (const [r, h] of [
          [9, 2.5],
          [11, -1.5],
        ])
          for (let k = 0; k < 8; k++) list.push(round([k * 45 + 11, r, h]));
      for (const [k, c] of list.entries()) {
        await aim({ ...c, fov: c.fov || 55 });
        await settle(6);
        await page.screenshot({
          path: cams.length ? `runs/site/cards/${id}-cam${k}.png` : `${TMP}/probe-${id}-${k}.png`,
        });
        console.log(
          `  ${id} ${k}: ${c.pos.map((v) => v.toFixed(1)).join(",")} -> ${c.look.map((v) => v.toFixed(1)).join(",")}`,
        );
      }
      if (!cams.length)
        execFileSync("ffmpeg", [
          ...[
            "-y",
            "-loglevel",
            "error",
            "-i",
            `${TMP}/probe-${id}-%d.png`,
            "-vf",
            "scale=480:-1,tile=4x4",
            "-q:v",
            "3",
          ],
          "-frames:v",
          "1",
          `runs/site/cards/${id}.jpg`,
        ]);
      await page.close();
      continue;
    }
    const take = `${TMP}/arena-${id}.png`;
    await page.screenshot({ path: take });
    await page.close();
    // dark or blown-out frames are not cards
    const [median, white] = execFileSync("python3", [
      "-c",
      "import sys\nfrom PIL import Image, ImageStat\ng = Image.open(sys.argv[1]).convert('L'); h = g.histogram()\n" +
        "print(ImageStat.Stat(g).median[0], sum(h[235:]) / sum(h))",
      take,
    ])
      .toString()
      .trim()
      .split(" ")
      .map(Number);
    console.log(
      `  ${id}: median ${median}, ${(white * 100).toFixed(1)}% white${median < 40 || white > 0.08 ? "  LOOK AT IT" : ""}`,
    );
    still(take, `${IMG}/arena-${id}.webp`, 1280, 62);
  }
}

if (ONLY.includes("art")) {
  console.log("art");
  // the logo and the mark are vector (site/img/logo.svg, mark.svg: python3 tools/brand.py)
  // share image and icons, laid out in a page with the site's fonts
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 2 });
  await noHmr(page);
  await page.goto(`${BASE}/site/tools/art.html`);
  await page.evaluate("document.fonts.ready");
  await page.waitForTimeout(300);
  await page.locator("#og").screenshot({ path: `${TMP}/og.png` });
  execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-i", `${TMP}/og.png`, "-q:v", "2", `${IMG}/og.jpg`]);
  console.log(`  ${IMG}/og.jpg: ${size(`${IMG}/og.jpg`)}`);
  for (const [id, file] of [
    ["#icon", "favicon.png"],
    ["#touch", "touch-icon.png"],
  ] as const) {
    // the icons at their own size (1x)
    await page.locator(id).screenshot({ path: `${TMP}/${file}`, omitBackground: true });
    execFileSync("ffmpeg", [
      "-y",
      "-loglevel",
      "error",
      "-i",
      `${TMP}/${file}`,
      "-vf",
      "scale=iw/2:-1:flags=lanczos",
      `${IMG}/${file}`,
    ]);
    console.log(`  ${IMG}/${file}: ${size(`${IMG}/${file}`)}`);
  }
  await page.close();
}

await browser.close();
if (errors.length) console.log("page errors:\n" + [...new Set(errors)].join("\n"));
const total = readdirSync(IMG).reduce((s, f) => s + statSync(`${IMG}/${f}`).size, 0);
console.log(`site/img: ${(total / 1024 / 1024).toFixed(2)} MB`);
