// Chase-camera stills at the places the layout pass changed (docs/arenas.md "Never back up"): per arena a few
// scripted starts (position, heading, speed, a steer), the car driven for a moment, the 1-player chase view shot
// into runs/layout2/shots/<tag>/<arena>-<n>.jpg and a sheet per arena. Dev server on :5230.
// Usage: node --experimental-transform-types tools/layoutshots.ts <tag> [arena ...]
import { type Page } from "playwright-core";
import { captureUrl, launchBrowser } from "./lib/capture.ts";
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";

/** The capture server of this working tree (tools/lib/capture.ts), not the playtest server. */
const RB = await captureUrl();

type Shot = { p: [number, number, number]; yaw: number; v: number; t: number; steer?: number; note: string };
const SHOTS: Record<string, Shot[]> = {
  downtown: [
    { p: [35, 1.2, -100], yaw: 0, v: 14, t: 1.6, note: "bottom street north to the ramps (the old alley was right)" },
    { p: [0, 9.2, -100], yaw: 0, v: 22, t: 2.6, note: "garage roof kicker up the middle street" },
    { p: [56, 17.2, 30], yaw: 180, v: 24, t: 2.6, note: "rooftop run: middle roof drop onto the bottom roof" },
    { p: [31, 9.2, -10], yaw: 180, v: 16, t: 2, note: "down the east street past the bastion" },
  ],
  tundra: [
    { p: [-34, 1.2, -58], yaw: 90, v: 20, t: 1.4, note: "into the tunnel from the west" },
    { p: [-34, 1.2, 23], yaw: 90, v: 20, t: 1.5, note: "under the gallery on the north bank" },
    { p: [-40, -1.8, -8], yaw: 90, v: 28, t: 1.0, note: "river east past the jump" },
    { p: [70, -1.8, -8], yaw: 90, v: 24, t: 1.1, steer: -0.6, note: "round the east bowl" },
    { p: [-4.6, 13, -72], yaw: 0, v: 8, t: 4.6, note: "the ski jump, over the river" },
  ],
  melee: [
    { p: [0, 7.2, 40], yaw: 180, v: 24, t: 2.8, note: "gantry gap jump, no pad" },
    { p: [60, 7.2, 61], yaw: 90, v: 15, t: 2.5, note: "north mezzanine to the east end and its ramp" },
    { p: [-20, -0.3, 0], yaw: -90, v: 14, t: 2.2, note: "pool, out by its west ramp" },
  ],
  stadium: [
    { p: [55, 1.2, -69], yaw: 259.5, v: 26, t: 2.2, note: "outer kicker aimed 12 deg in" },
    { p: [0, 1.2, 92], yaw: 180, v: 22, t: 2.1, note: "north kicker through the lowered hoop" },
  ],
  atomic: [{ p: [30, 1.2, 10], yaw: 0, v: 14, t: 2, note: "round the rim under a bridge" }],
  plaza: [
    { p: [-70, 1.2, -24], yaw: 90, v: 14, t: 2, note: "new ramp up the deck's west end" },
    { p: [-70, 11.2, 70], yaw: 172, v: 26, t: 3, note: "the dive" },
  ],
  roadkill: [
    { p: [0, 15.2, 100], yaw: 180, v: 28, t: 3, note: "flyover gap southbound (new kicker)" },
    { p: [-30, 1.2, -150], yaw: 90, v: 14, t: 2, note: "south wall: no corridor behind the flyover ramp" },
  ],
  dungeon: [
    { p: [8, 1.2, 30], yaw: 180, v: 14, t: 1.8, note: "beside the bridge ramp: kerb at the chasm" },
    { p: [57, 1.2, -25], yaw: 180, v: 14, t: 1.8, note: "colonnade exit, arch / blocks moved" },
  ],
};

const args = process.argv.slice(2);
const tag = args[0] ?? "now";
const list = args.slice(1).length ? args.slice(1) : Object.keys(SHOTS);
const out = `runs/layout2/shots/${tag}`;
mkdirSync(out, { recursive: true });

const browser = await launchBrowser({
  executablePath: "/usr/bin/chromium",
  headless: true,
  args: ["--use-angle=vulkan", "--enable-features=Vulkan", "--ignore-gpu-blocklist", "--mute-audio"],
});
async function open(page: Page, arena: string) {
  // other agents edit files while this runs: no HMR reloads mid-run
  await page.route("**/@vite/client", async (route) => {
    const res = await route.fetch();
    const body = (await res.text()).replace(
      /new WebSocket\(/g,
      "new (class { constructor() {} addEventListener() {} removeEventListener() {} send() {} close() {} })(",
    );
    await route.fulfill({ response: res, body });
  });
  await page.goto(`${RB}/?players=1&arena=${arena}`);
  await page.waitForFunction(() => (window as unknown as { rb?: { world?: unknown } }).rb?.world, null, {
    timeout: 60000,
  });
  await page.evaluate(() => (window as unknown as { rb: { arenaLoaded: Promise<void> } }).rb.arenaLoaded);
  await page.evaluate(() => ((window as unknown as { rb: { clip: boolean } }).rb.clip = true));
}
for (const arena of list) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  await open(page, arena);
  const files: string[] = [];
  for (const [i, s] of SHOTS[arena].entries()) {
    await page.evaluate(`(() => {
      const rb = window.rb, c = rb.world.cars[0], a = ${s.yaw} * Math.PI / 180;
      c.body.pos = { x: ${s.p[0]}, y: ${s.p[1]}, z: ${s.p[2]} };
      c.body.q = { x: 0, y: Math.sin(a / 2), z: 0, w: Math.cos(a / 2) };
      c.body.vel = { x: Math.sin(a) * ${s.v}, y: 0, z: Math.cos(a) * ${s.v} };
      c.body.w = { x: 0, y: 0, z: 0 };
      rb.override[0] = { steer: ${s.steer ?? 0}, throttle: 0.7, brake: 0, pitch: 0, handbrake: false, wings: false, fire: false, drop: false };
      rb.advance(${s.t});
    })()`);
    await page.waitForTimeout(80);
    const f = `${out}/${arena}-${i}.jpg`;
    await page.screenshot({ path: f, type: "jpeg", quality: 85 });
    execFileSync("magick", [
      f,
      "-fill",
      "#fff",
      "-undercolor",
      "#0008",
      "-pointsize",
      "22",
      "-annotate",
      "+12+30",
      s.note,
      f,
    ]);
    files.push(f);
  }
  await page.close();
  execFileSync("montage", [
    ...files,
    "-tile",
    "2x",
    "-geometry",
    "640x360+3+3",
    "-background",
    "#111",
    `${out}/${arena}.jpg`,
  ]);
  console.log(`${out}/${arena}.jpg`);
}
await browser.close();
