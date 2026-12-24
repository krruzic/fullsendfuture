// The landing page's art (site/img), taken from the running game so it can be redone whenever the game changes. Every
// clip is the real game in clip mode (window.rb.advance: deterministic steps of game time, CPU drivers in every seat),
// rendered at twice the size it is shown on the page (deviceScaleFactor 2, the renderer's DPR cap lifted for the
// capture: ULTRA) and stepped at 60 fps on Playwright's virtual clock, so the sim, the cameras, the effects AND the HUD
// (which animates on the page's clock) all move exactly 1/60 s a frame. Frames are lossless PNGs; each clip is
// encoded twice (AV1 10-bit in MP4 for browsers that have it, H.264 as the fallback; one GOP per loop, faststart) with
// a WebP poster of its first frame; index.html's <source> codecs strings are stamped from the files.
//   hero     the centrepiece: four players in split screen at the Stadium (random spawn weapons, double ammo). P1 is
//            put on the bunker roof at speed and drives the roof kicker, wings out, through the scoreboard hoop; the
//            rest is the CPUs' own fight. Several seeds / start times are simulated first (no frames) and the window
//            with the most going on (rockets, mines going off, rams, kills) is the one filmed. -> hero.av1.mp4, hero.mp4,
//            hero.webp (poster)
//   wings    the same hoop run, one view, chase camera -> wings.av1.mp4, wings.mp4, wings.webp (the beats alike)
//   weapons  ROCKET ARENA, one view behind a CPU: the window of a few arenas / seeds where it fires and hits most and
//            wrecks someone mid-window (the fireball) -> weapons.mp4
//   rules    a few presets cut together (their rules are on the HUD) -> rules.mp4
//   couch    two players stacked, the brightest busy window of a few arenas / seeds -> couch.mp4
//   arenas   one still per arena from its own fixed camera (CARDS), CPUs fighting -> arena-<id>.webp
//   art      the share image (2x: 2400 x 1260) and the PNG icons (composed in the page with the site's own fonts, the
//            vector logo / mark)
// Frames go to --tmp. The pages come from this tree's capture server (tools/lib/capture.ts: no HMR, never :5230).
// Usage: node --experimental-transform-types site/tools/shots.ts [--only=hero,wings,weapons,rules,couch,arenas,art]
//        [--arenas=tundra,melee] (only those arena cards) [--encode] (re-encode the clips' frames in --tmp, no capture)
//        [--weapons=roadkill,tundra] [--couch=plaza,hirise] (the arenas searched) [--base=http://...]
//        [--tmp=/tmp/opencode/rbsite]
//        --only=arenas --probe [--cams="x,y,z,lx,ly,lz[,fov];..."] (card camera candidates into runs/site/cards/)
//        --only=peek --q="arena=tundra&players=1&field=4&watch&rules=lava&seed=4" --at=3,29.5 [--name=lava]
import { type Browser, type Page } from "playwright-core";
import { captureUrl, launchBrowser } from "../../tools/lib/capture.ts";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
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

const ARENAS = ["stadium", "tundra", "atomic", "downtown", "plaza", "roadkill", "dungeon", "hirise", "melee"];
const CARS =
  "cars=vortex,brawler,glider,inferno&paint=orange-black-gunmetal,blue-white-black,yellow-black-gunmetal,green-white-black";
const FPS = 60;

/**
 * The arena cards' cameras: where from, looking at what (metres), and optionally which second of which match. Each
 * shows its arena's mood and the thing it is known for; chosen from `--only=arenas --probe` sheets.
 */
type Card = { pos: number[]; look: number[]; fov?: number; at?: number; seed?: number };
const CARDS: Record<string, Card> = {
  // the hoop, the bunker and the clay infield under the floodlights
  stadium: { pos: [23, 14, 64], look: [0, 2, 0] },
  // the yard: the drill rig and a snowcat on the snowfield, the ski jump behind
  tundra: { pos: [115, 20, 20], look: [40, 4, 70] },
  // the green shaft between two bridges, a pylon pad, the cooling towers
  atomic: { pos: [45, 20, -75], look: [0, 2, 0] },
  // Union Square at dusk: the statue, the shop fronts, the towers
  downtown: { pos: [-29, 22, -70], look: [0, 6, 10], fov: 50 },
  // the raised deck: pergolas, the armillary, the fountain, the galleria and the skyline behind
  plaza: { pos: [40, 24, -70], look: [0, 4, 0] },
  // the overpass and the filling station against the sunset, long shadows
  roadkill: { pos: [-54, 41, 117], look: [0, 2, 0] },
  // under the vault: a carved arch, the chandeliers' cones, the chasm
  dungeon: { pos: [23, 11, -49], look: [0, 2, 0] },
  // from outside and below the decks: the car park lit up among the towers, the street under it
  hirise: { pos: [-100, -14, -78], look: [-28, 4, -10], fov: 58 },
  // the gantry over the lit floor, the hangar's sign
  melee: { pos: [-23, 13, -62], look: [0, 2, 0] },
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
    // how upright P1 was at the hoop and at the end of the run, seconds the others spent lying on their side or roof
    upAt: 0,
    upEnd: 0,
    flop: 0,
    // on the bunker roof at speed, facing the roof kicker and the hoop beyond it
    hoop(i, arm) {
      // the others' weapons for the window (hero: a rocket, mines, a ram), so it has a bit of everything
      (arm ?? []).forEach((w, k) => {
        const o = rb.world.cars[k];
        if (w && k !== i && o) { o.weapon = w; o.ammo = rb.world.T.weapons[w].ammo; }
      });
      // a whole car at its ride height: one with a wheel knocked off rolls off the kicker into the ring, one put
      // lower bounces into it. 20 m/s in (26 at the lip) crosses the hoop 2.5 m above its middle, level, and comes
      // down past the north kicker
      const c = rb.world.cars[i];
      const b = c.body;
      c.hp = c.T.car.hp;
      b.pos = { x: 0, y: 5.75, z: -12 };
      b.vel = { x: 0, y: 0, z: 20 };
      b.q = { x: 0, y: 0, z: 0, w: 1 };
      b.w = { x: 0, y: 0, z: 0 };
      b.steer = 0; b.knockT = 0; b.drift = 0; b.driftOn = false; b.wingsOpen = 0; b.boostT = 0;
      for (const w of b.wheels) w.lost = false;
      this.run = { i, t0: rb.world.time, air: -1 };
      this.thru = false;
      this.flop = 0;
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
        rb.override[r.i] = t < 3.6 ? { ...IDLE, throttle: 1, wings } : null;
        if (t >= 3.6) {
          this.upEnd = this.up(c);
          this.run = null;
        }
      }
      rb.advance(dt);
      if (r) {
        const c = rb.world.cars[r.i];
        const p = c.body.pos;
        if (Math.abs(p.z - 40) < 1.5 && Math.hypot(p.x, p.y - 10) < 6.5) {
          this.thru = true;
          this.upAt = this.up(c);
        }
      }
      rb.world.cars.forEach((c, k) => {
        if (k !== (r ? r.i : 0) && c.alive && this.up(c) < 0.3) this.flop += dt;
      });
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
 * The game with `q`, in clip mode. With `dpr` the page renders at that device pixel ratio (the renderer's own cap,
 * data/render.json maxDpr, lifted) and goes onto the virtual clock: frames come only from shoot().
 */
async function open(q: string, w: number, h: number, dpr = 0): Promise<Page> {
  const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: dpr || 1 });
  page.on("pageerror", (e) => errors.push(`${q}: ${e.message}`));
  await noHmr(page);
  await page.goto(`${BASE}/?${q}`);
  await page.waitForFunction(() => (window as unknown as { rb?: { world?: unknown } }).rb?.world, null, {
    timeout: 90000,
  });
  await page.evaluate(() => (window as unknown as { rb: { arenaLoaded: Promise<void> } }).rb.arenaLoaded);
  await page.evaluate(DIRECTOR);
  if (dpr) {
    const max = (await page.evaluate(
      "fetch('/data/render.json').then((r) => r.json()).then((c) => c.maxDpr)",
    )) as number;
    await page.evaluate(`window.rb.renderer.scale = ${dpr / Math.min(dpr, max)}`);
    await page.clock.install();
    await page.waitForTimeout(100);
    await page.clock.runFor(1000 / FPS);
    const [rw, rh] = (await page.evaluate("[window.rb.renderer.width, window.rb.renderer.height]")) as number[];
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
  for (let f = 0; f < Math.round(secs * FPS); f++) await shoot(page, fname(dir, f));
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

function size(f: string): string {
  return `${(statSync(f).size / 1024).toFixed(0)} KB`;
}

/**
 * Clip budgets in MB (what the page downloads for one clip). The game's footage is dense (pixel crowds, detailed floors,
 * a fast camera at 60 fps): constant-quality encodes came out 10-30 MB a beat, so both codecs aim at a size instead,
 * spending the bits where they're needed (AV1 VBR, H.264 two-pass). Checked by eye on 100% stills (HUD text, dark
 * areas): site/tools/quality.py.
 */
const MB = { hero: 4.6, beat: 2.0 } as const;

/**
 * dir/f%04d.png -> name.av1.mp4 (SVT-AV1 10-bit 4:2:0, VBR: no banding in the dark skies) and name.mp4 (x264 High,
 * two-pass, film tuning, adaptive quantisation for the dark areas), scaled with lanczos to `w` (bt709, full chroma
 * interpolation; the hero comes down from its 2560 capture: supersampled), one GOP per loop (a keyframe at the loop
 * point), faststart; and the poster name.webp (the first frame, at the clip's size).
 */
function encode(dir: string, name: string, w: number, mb: number): void {
  const n = readdirSync(dir).filter((f) => f.endsWith(".png")).length;
  const kbps = Math.round((mb * 8000) / (n / FPS));
  const scale = `scale=${w}:-2:flags=lanczos+accurate_rnd+full_chroma_int:out_color_matrix=bt709:out_range=tv`;
  const input = ["-y", "-loglevel", "error", "-framerate", String(FPS), "-i", `${dir}/f%04d.png`];
  const tags = ["-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-color_range", "tv"];
  const tail = ["-movflags", "+faststart", "-an"];
  execFileSync("ffmpeg", [
    ...input,
    ...["-vf", `${scale},format=yuv420p10le`, "-c:v", "libsvtav1", "-preset", "4"],
    ...["-b:v", `${kbps}k`, "-g", String(n), "-svtav1-params", "tune=0:rc=1"],
    ...tags,
    ...tail,
    `${IMG}/${name}.av1.mp4`,
  ]);
  const x264 = (pass: number, out: string[]) =>
    execFileSync("ffmpeg", [
      ...input,
      ...["-vf", `${scale},format=yuv420p`, "-c:v", "libx264", "-preset", "slow", "-tune", "film"],
      ...["-b:v", `${kbps}k`, "-pass", String(pass), "-passlogfile", `${TMP}/x264-${name}`, "-profile:v", "high"],
      ...["-x264-params", `keyint=${n}:aq-mode=3:aq-strength=0.9`],
      ...tags,
      ...out,
    ]);
  x264(1, ["-an", "-f", "null", "-"]);
  x264(2, [...tail, `${IMG}/${name}.mp4`]);
  // the beats' posters only show until their loop has loaded: smaller
  still(fname(dir, 0), `${IMG}/${name}.webp`, name === "hero" ? w : 1280, name === "hero" ? 60 : 70);
  console.log(`  ${name}: av1 ${size(`${IMG}/${name}.av1.mp4`)}, h264 ${size(`${IMG}/${name}.mp4`)}`);
}

/** The codecs strings of the clips (from the files) into index.html's <source type="..."> attributes. */
function stamp(): void {
  const html = `${IMG}/../index.html`;
  let page = readFileSync(html, "utf8");
  page = page.replace(
    /<source (src|data-src)="\/site\/img\/([\w.]+\.mp4)" type=(?:"[^"]*"|'[^']*')/g,
    (all, attr: string, file: string) => {
      if (!existsSync(`${IMG}/${file}`)) return all;
      const info = Object.fromEntries(
        execFileSync("ffprobe", [
          ...["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=codec_name,profile,level,pix_fmt"],
          ...["-of", "default=nw=1", `${IMG}/${file}`],
        ])
          .toString()
          .trim()
          .split("\n")
          .map((l) => l.split("=")),
      );
      const [codec, profile, level, pix] = [info.codec_name, info.profile, info.level, info.pix_fmt];
      const lv = Number(level);
      const codecs =
        codec === "av1"
          ? `av01.${profile === "Main" ? 0 : 1}.${String(lv).padStart(2, "0")}M.${pix.includes("10") ? 10 : "08"}`
          : `avc1.${profile === "High" ? "64" : "4d"}00${lv.toString(16).padStart(2, "0")}`;
      return `<source ${attr}="/site/img/${file}" type='video/mp4; codecs="${codecs}"'`;
    },
  );
  writeFileSync(html, page);
}

function still(src: string, out: string, w: number, q = 78): void {
  execFileSync("ffmpeg", [
    "-y",
    "-loglevel",
    "error",
    "-i",
    src,
    "-vf",
    `scale=${w}:-2:flags=lanczos`,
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
): Promise<string> {
  const hoop = `window.__dir.hoop(0, ${JSON.stringify(arm)})`;
  const tries: { seed: number; at: number; score: number; what: string }[] = [];
  for (const seed of [3, 7, 11, 19, 23, 31])
    for (const at of [12, 16, 20, 24, 28, 32]) {
      const page = await open(`${q}&seed=${seed}`, 320, 180);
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
    encode(`${TMP}/${c}`, c, 1920, c === "hero" ? MB.hero : MB.beat);
  await browser.close();
  stamp();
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
    `arena=stadium&players=4&watch&kills=10&spawnWeapon=random&ammo=double&powerups=frenzy&${CARS}`,
    1280,
    720,
    7,
    0,
    ["", "rocket", "mine", "ram"],
  );
  encode(dir, "hero", 1920, MB.hero);
}

if (ONLY.includes("wings")) {
  console.log("wings");
  const dir = await hoopClip(
    "wings",
    `arena=stadium&players=1&field=4&watch&kills=10&spawnWeapon=random&${CARS}`,
    960,
    540,
    4.2,
    0,
  );
  encode(dir, "wings", 1920, MB.beat);
}

if (ONLY.includes("weapons")) {
  console.log("weapons");
  // ROCKET ARENA, one view behind a CPU: a few arenas and seeds, the 4.5 s in which P1 fires and hits most, more for
  // a wreck by its rocket in the middle of the window (the fireball in view)
  const q = (arena: string) => `arena=${arena}&players=1&field=4&watch&kills=10&rules=rockets&${CARS}`;
  let best = { arena: "", seed: 0, at: 0, score: -1, what: "" };
  for (const arena of arg("weapons", "roadkill,tundra,downtown").split(","))
    for (const seed of [2, 5, 9]) {
      const page = await open(`${q(arena)}&seed=${seed}`, 320, 180);
      await skip(page, 40);
      const ev = await events(page, 6);
      await page.close();
      for (let at = 6; at < 36; at += 0.5) {
        const win = ev.filter((e) => e.t >= at && e.t < at + 4.5);
        const s = score(win, 0);
        const mine = win.filter((e) => e.type === "fire" && e.car === 0).length;
        const kill = win.some((e) => e.type === "kill" && e.killer === 0 && e.t > at + 1.5 && e.t < at + 3.5);
        const dead = win.some((e) => e.type === "kill" && e.victim === 0);
        const total = s.score + mine + (kill ? 10 : 0) - (dead ? 20 : 0);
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
  encode(dir, "weapons", 1920, MB.beat);
}

if (ONLY.includes("rules")) {
  console.log("rules");
  // [preset, arena, skip]: each a short cut while its rules are on the HUD (the line under the scorebug shows from
  // about 3.5 to 6 s; before that the picture is still coming out of the start's red flash). The lava cut is later:
  // the tide comes up at 29 s (THE FLOOR IS LAVA in the scorebug) and P1 takes off over it
  const cuts: [string, string, number][] = [
    ["kaiju", "downtown", 4.2],
    ["moon", "atomic", 4.2],
    ["lava", "tundra", 30.6],
    ["micro", "melee", 4.2],
  ];
  const dir = `${TMP}/rules`;
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  let f = 0;
  for (const [rules, arena, at] of cuts) {
    const page = await open(
      `arena=${arena}&players=1&field=4&watch&kills=10&rules=${rules}&seed=4&${CARS}`,
      960,
      540,
      2,
    );
    await lead(page, at);
    const part = await film(page, `rules-${rules}`, 1.6);
    await page.close();
    for (const p of readdirSync(part).sort()) execFileSync("cp", [`${part}/${p}`, fname(dir, f++)]);
  }
  encode(dir, "rules", 1920, MB.beat);
}

if (ONLY.includes("couch")) {
  console.log("couch");
  // two players stacked; a few arenas and seeds are looked at every half second first, and the 4 s window that is
  // brightest (median of the frame, both views) with something going on in it is filmed
  const q = (arena: string, seed: number) =>
    `arena=${arena}&players=2&watch&kills=10&spawnWeapon=random&ammo=double&seed=${seed}&${CARS}`;
  let best = { arena: "", seed: 0, at: 0, score: -1, what: "" };
  for (const arena of arg("couch", "plaza,hirise").split(","))
    for (const seed of [5, 8]) {
      const page = await open(q(arena, seed), 640, 360);
      await skip(page, 6);
      const takes: string[] = [];
      for (let k = 0; k < 48; k++) {
        await skip(page, 0.5);
        takes.push(`${TMP}/couch-probe-${k}.png`);
        await page.screenshot({ path: takes[k] });
      }
      const ev = await events(page, 6);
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
        const win = ev.filter((e) => e.t >= at && e.t < at + 4);
        const s = score(win);
        // the sonic blast's sphere and a wreck's fireball are what the clip is for
        const sonic = win.some((e) => e.type === "fire" && e.weapon === "sonic" && e.t < at + 3);
        const kill = win.some((e) => e.type === "kill" && e.t > at + 1 && e.t < at + 3.5);
        const total = light + Math.min(s.score, 20) + (sonic ? 8 : 0) + (kill ? 8 : 0);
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
  encode(dir, "couch", 1920, MB.beat);
}

if (ONLY.includes("arenas")) {
  console.log("arenas");
  // --probe: candidates instead of cards, into runs/site/cards/: two rings of eight round the middle on one sheet
  // (<id>.jpg), or with --cams=x,y,z,lx,ly,lz[,fov];... those cameras (<id>-cam<k>.png, at the card's size)
  const probe = process.argv.includes("--probe");
  const cams = arg("cams", "")
    .split(";")
    .filter(Boolean)
    .map((c) => c.split(",").map(Number))
    .map((c) => ({ pos: c.slice(0, 3), look: c.slice(3, 6), fov: c[6] }));
  if (probe) mkdirSync("runs/site/cards", { recursive: true });
  for (const id of ARENAS.filter((a) => arg("arenas", a).split(",").includes(a))) {
    const card = CARDS[id];
    const page = await open(
      `arena=${id}&players=1&field=4&watch&kills=10&seed=${arg("seed", String(card.seed ?? 29))}&${CARS}`,
      640,
      360,
      probe && !cams.length ? 1 : 2,
    );
    // a fixed camera per arena (CARDS), HUD off, CPUs fighting
    await page.evaluate(`(() => {
      const rb = window.rb;
      rb.hud.canvas.style.display = "none";
      const cam = rb.cams[0].cam.clone();
      cam.near = 1; cam.far = 2400;
      window.__card = ${JSON.stringify(card)};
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
    await skip(page, Number(arg("at", String(card.at ?? 4))));
    if (probe) {
      const list = [...cams];
      if (!list.length) {
        const S = (await page.evaluate("window.rb.world.arena.def.size")) as number;
        for (const [rf, hf] of [
          [0.5, 0.16],
          [0.3, 0.06],
        ])
          for (let k = 0; k < 8; k++) {
            const a = (k * Math.PI) / 4 + 0.35;
            const pos = [Math.sin(a) * rf * S, hf * S, Math.cos(a) * rf * S].map((v) => Math.round(v));
            list.push({ pos, look: [0, 2, 0], fov: 55 });
          }
      }
      for (const [k, c] of list.entries()) {
        await page.evaluate(`window.__card = ${JSON.stringify({ ...c, fov: c.fov || 55 })}`);
        await skip(page, 0.2);
        await shoot(page, cams.length ? `runs/site/cards/${id}-cam${k}.png` : `${TMP}/probe-${id}-${k}.png`);
        console.log(`  ${id} ${k}: ${c.pos.join(",")} -> ${c.look.join(",")}`);
      }
      if (!cams.length)
        execFileSync("ffmpeg", [
          ...["-y", "-loglevel", "error", "-i", `${TMP}/probe-${id}-%d.png`, "-vf", "tile=4x4", "-q:v", "3"],
          `runs/site/cards/${id}.jpg`,
        ]);
      await page.close();
      continue;
    }
    const take = `${TMP}/arena-${id}.png`;
    await shoot(page, take);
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
stamp();
if (errors.length) console.log("page errors:\n" + [...new Set(errors)].join("\n"));
const total = readdirSync(IMG).reduce((s, f) => s + statSync(`${IMG}/${f}`).size, 0);
console.log(`site/img: ${(total / 1024 / 1024).toFixed(2)} MB`);
