// The arena select's previews: per arena an 8 s loop of the slow orbit (CPU cars fighting), rendered by the game
// itself in clip mode (deterministic steps) at the venue window's size, encoded to public/ui2/arenas/<id>.webm (VP9)
// plus a poster <id>.webp (its first frame). Building an arena live costs 1-3 s of main thread, so the menus show
// these instead and switching arenas is instant. Rerun after an arena's look changes. Dev server on :5230.
// The Dungeon has a roof: its orbit runs inside, under the fixtures, over the chasm's east end (clear of the
// chandeliers). HIRISE stands among towers: its orbit swings round the open south-west, above the neighbour's
// helipad, looking at the decks. Melee's runs inside, under the roof. Atomic's looks across the shaft at the
// plant's towers, Road Kill's into the low sun, Downtown's up the avenue.
// Usage: node --experimental-transform-types tools/arenaloops.ts [arena...]
import { chromium } from "playwright-core";
import { captureUrl, launchBrowser } from "./lib/capture.ts";
import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync } from "node:fs";

/** The capture server of this working tree (tools/lib/capture.ts), not the playtest server. */
const RB = await captureUrl();

const ARENAS = ["stadium", "melee", "tundra", "atomic", "downtown", "plaza", "roadkill", "dungeon", "hirise"];
/** The hour each is shown at: its own character (docs/handoff/mood-*.md), with colour in the sky and the lamps on. */
export const HOURS: Record<string, number> = {
  stadium: 18.6,
  melee: 17,
  tundra: 13.5,
  atomic: 18.65,
  downtown: 17.55,
  plaza: 5.3,
  roadkill: 6.6,
  hirise: 18.8,
};
/** The night ones a little brighter (stops, as the player's own setting does it): the menu shows them small. */
const BRIGHTER: Record<string, number> = { atomic: 0.45, downtown: 0.5, plaza: 0.75, hirise: 0.35, roadkill: 0.25 };
/** The orbit: where it starts (radians), how far out (metres, or k x the arena's size), how high, looking at what. */
export const ORBIT: Record<string, { a: number; r?: number; k?: number; y?: number; at?: number[]; fov?: number }> = {
  any: { a: 0.6 },
  atomic: { a: 2.2, k: 0.6, y: 48, at: [0, 13, 0] },
  downtown: { a: -0.3, k: 0.42, y: 50, at: [0, 24, 0] },
  plaza: { a: 1.1, k: 0.56, y: 48, at: [0, 13, 0] },
  roadkill: { a: 5.0, k: 0.58, y: 46, at: [0, 14, 0] },
  melee: { a: 0.9, r: 66, y: 19, at: [0, 2, 0], fov: 62 },
  dungeon: { a: 1.35, r: 50, y: 15.5 },
  hirise: { a: 3.55, r: 98, y: 44, at: [0, 9, 0] },
};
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
      `${RB}/?arena=${id}&players=1&field=4&kills=999&weapons=gatling,grenade,missile,mine,plasma,rocket,ram&seed=29&hour=${HOURS[id] ?? "own"}&quality=ultra&cars=${cars}` +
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
    rb.renderer.setBrightness(${BRIGHTER[id] ?? 0});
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
    const tmp = `runs/arenaloops/${id}`;
    rmSync(tmp, { recursive: true, force: true });
    mkdirSync(tmp, { recursive: true });
    for (let f = 0; f < (SECS + FADE) * FPS; f++) {
      await page.evaluate(`(() => { window.__orbit.a += 0.07 / ${FPS}; window.rb.advance(1 / ${FPS}); })()`);
      await page.screenshot({ path: `${tmp}/f${String(f).padStart(3, "0")}.jpg`, type: "jpeg", quality: 94 });
    }
    await page.close();
    // seamless loop: frames [FADE, SECS + FADE), the last FADE seconds dissolving into frames [0, FADE)
    const filter =
      `[0]split[a][b];[a]trim=start=${FADE},setpts=PTS-STARTPTS[main];` +
      `[b]trim=end=${FADE},setpts=PTS-STARTPTS[head];` +
      `[main][head]xfade=transition=fade:duration=${FADE}:offset=${SECS - FADE},format=yuv420p[v]`;
    execFileSync("ffmpeg", [
      ...["-y", "-loglevel", "error", "-framerate", String(FPS), "-i", `${tmp}/f%03d.jpg`],
      ...["-filter_complex", filter, "-map", "[v]"],
      ...["-c:v", "libvpx-vp9", "-crf", "50", "-b:v", "0", "-row-mt", "1", "-an"],
      `${out}/${id}.webm`,
    ]);
    const poster = `${tmp}/f${String(FADE * FPS).padStart(3, "0")}.jpg`;
    execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-i", poster, "-quality", "84", `${out}/${id}.webp`]);
    console.log(`${out}/${id}.webm`);
  }
  await browser.close();
}
if (/arenaloops/.test(process.argv[1] ?? "")) await record();
