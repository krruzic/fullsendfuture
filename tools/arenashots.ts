// Arena review shots (dev server on :5230): per arena, a few free-camera views (high overview, low three-quarter
// views from the corners, the signature spot from data in VIEWS) and chase views at 1 and 4 players with the cars
// placed at the arena's spawns, into runs/shots/arenas2/<tag>/<arena>/ plus a contact sheet per arena.
// Usage: node --experimental-transform-types tools/arenashots.ts <tag> [arena ...|all] [--perf]
import { type Page } from "playwright-core";
import { captureUrl, launchBrowser } from "./lib/capture.ts";
import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync } from "node:fs";
import { BATTLE_ARENAS } from "../src/sim/arenas/battle.ts";

/** The capture server of this working tree (tools/lib/capture.ts), not the playtest server. */
const RB = await captureUrl();

const args = process.argv.slice(2);
const tag = args[0] ?? "now";
const names = args.slice(1).filter((a) => !a.startsWith("--"));
const list = !names.length || names[0] === "all" ? Object.keys(BATTLE_ARENAS) : names;
const perfOnly = args.includes("--perf");

type Cam = { p: [number, number, number]; at: [number, number, number]; fov?: number };

/** Free-camera views per arena: an overview and corner three-quarter views from its size, plus extra ones. */
function cams(name: string): Cam[] {
  const def = BATTLE_ARENAS[name];
  const h = def.size / 2;
  const f = (def.boards?.r ?? Math.min(def.boards?.hx ?? h, def.boards?.hz ?? h)) * 0.8;
  const out: Cam[] = [
    { p: [0, h * 1.25, -h * 0.95], at: [0, 0, -h * 0.05], fov: 60 },
    { p: [f * 0.7, h * 0.3, f * 0.7], at: [0, 2, 0], fov: 70 },
    { p: [-f * 0.7, h * 0.12, -f * 0.7], at: [0, 4, 0], fov: 70 },
  ];
  // close looks at the repair spot and a few weapon spots, from 20 m toward the middle and 6 m up
  const spots = [def.powerSpots[0], def.weapons[0].p, def.weapons[2].p, def.weapons[5].p];
  for (const [x, y, z] of spots) {
    const l = Math.hypot(x, z) || 1;
    const d = Math.min(22, l);
    out.push({ p: [x - (x / l) * d + 4, y + 6, z - (z / l) * d + 3], at: [x, y, z], fov: 70 });
  }
  // under the roof in the covered vault
  if (name === "dungeon") for (const c of out) c.p[1] = Math.min(c.p[1], 21);
  return [...out, ...(EXTRA[name] ?? [])];
}
/** The signature moment of each arena (docs/arenas.md), and a close look at a wall foot. */
const EXTRA: Record<string, Cam[]> = {
  stadium: [
    { p: [0, 8, -4], at: [0, 10, 40], fov: 70 },
    { p: [-8, 2.2, 96], at: [0, 1, 109], fov: 60 },
  ],
  melee: [{ p: [0, 10, -34], at: [0, 8, 10], fov: 70 }],
  tundra: [{ p: [0, 16, -66], at: [0, 3, 20], fov: 70 }],
  atomic: [{ p: [34, 20, -34], at: [0, 0, 0], fov: 70 }],
  downtown: [{ p: [57, 21, 40], at: [57, 10, -60], fov: 70 }],
  plaza: [{ p: [-70, 15, 58], at: [-20, 2, -5], fov: 70 }],
  roadkill: [{ p: [3, 19, -2], at: [0, 12, 45], fov: 70 }],
  dungeon: [{ p: [0, 9, -34], at: [0, 3, 8], fov: 70 }],
};

async function shoot(page: Page, file: string) {
  await page.waitForTimeout(80);
  await page.screenshot({ path: file, type: "jpeg", quality: 88 });
}

async function open(page: Page, url: string) {
  await page.goto(`${RB}/${url}&hour=own`);
  await page.waitForFunction(() => (window as unknown as { rb?: { world?: unknown } }).rb?.world, null, {
    timeout: 60000,
  });
  await page.evaluate(() => (window as unknown as { rb: { arenaLoaded: Promise<void> } }).rb.arenaLoaded);
  await page.evaluate(() => ((window as unknown as { rb: { clip: boolean } }).rb.clip = true));
}

const browser = await launchBrowser({
  executablePath: "/usr/bin/chromium",
  headless: true,
  args: ["--use-angle=vulkan", "--enable-features=Vulkan", "--ignore-gpu-blocklist", "--enable-gpu-rasterization"],
});
async function arena(name: string): Promise<void> {
  const out = `runs/shots/arenas2/${tag}/${name}`;
  if (!perfOnly) {
    rmSync(out, { recursive: true, force: true });
    mkdirSync(out, { recursive: true });
  }
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => (m.type() === "error" || m.type() === "warning") && errors.push(m.text()));
  if (!perfOnly) {
    await open(page, `?players=1&arena=${name}`);
    await page.evaluate(`(() => { const rb = window.rb; rb.advance(0.5); })()`);
    let k = 0;
    for (const c of cams(name)) {
      await page.evaluate(`(() => {
        const rb = window.rb;
        const cam = rb.cams[0].cam.clone();
        cam.fov = ${c.fov ?? 60}; cam.aspect = 1600 / 900; cam.far = 3000; cam.updateProjectionMatrix();
        cam.position.set(${c.p.join(",")}); cam.lookAt(${c.at.join(",")}); cam.updateMatrixWorld();
        rb.camera = () => [{ cam, rect: { x: 0, y: 0, w: rb.renderer.width, h: rb.renderer.height }, car: 0 }];
        rb.advance(0.05);
      })()`);
      await shoot(page, `${out}/cam${k++}.jpg`);
    }
    // chase views at spawns 0..3 (1 player), facing the arena
    await page.evaluate(`(() => { window.rb.camera = null; })()`);
    for (let s = 0; s < 3; s++) {
      await page.evaluate(`(() => {
        const rb = window.rb, sp = rb.world.spec.arena.spawns[${s * 2}];
        const c = rb.world.cars[0]; c.body.pos = { x: sp.p[0], y: sp.p[1], z: sp.p[2] };
        const a = sp.yaw * Math.PI / 360; c.body.q = { x: 0, y: Math.sin(a), z: 0, w: Math.cos(a) };
        c.body.vel = { x: 0, y: 0, z: 0 };
        rb.override[0] = { steer: 0, throttle: 0.6, brake: 0, pitch: 0, handbrake: false, wings: false, fire: false, drop: false };
        rb.advance(1.2);
      })()`);
      await shoot(page, `${out}/solo${s}.jpg`);
    }
  }
  await page.close();
  // 4 players at 1920 x 1080, perf overlay
  const p4 = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  await open(p4, `?players=4&perf&arena=${name}`);
  await p4.evaluate(`(() => {
    const rb = window.rb, base = { steer: 0, throttle: 1, brake: 0, pitch: 0, handbrake: false, wings: false, fire: false, drop: false };
    [0.1, -0.2, 0.3, 0].forEach((s, i) => (rb.override[i] = { ...base, steer: s }));
    rb.advance(2.5);
  })()`);
  if (!perfOnly) await shoot(p4, `${out}/quad.jpg`);
  // let it run live for a while for the perf numbers
  await p4.evaluate(() => ((window as unknown as { rb: { clip: boolean } }).rb.clip = false));
  await p4.waitForTimeout(4000);
  const perf = await p4.evaluate(() => (window as unknown as { rbPerf?: unknown }).rbPerf ?? null);
  const info = await p4.evaluate(() => {
    const r = (
      window as unknown as { rb: { renderer: { gl: { info: { render: { calls: number; triangles: number } } } } } }
    ).rb.renderer.gl.info.render;
    return { calls: r.calls, tris: r.triangles };
  });
  console.log(name, "perf", JSON.stringify(perf), JSON.stringify(info));
  await p4.close();
  if (errors.length) console.log(name, "console:\n  " + [...new Set(errors)].slice(0, 8).join("\n  "));
  if (!perfOnly)
    execFileSync("bash", [
      "-c",
      `montage ${out}/cam*.jpg ${out}/solo*.jpg ${out}/quad.jpg -tile 3x -geometry 640x360+3+3 -background '#111' ${out}/../${name}.jpg`,
    ]);
  console.log(`runs/shots/arenas2/${tag}/${name}.jpg`);
}

// the dev server reloads the page when other files change: retry an arena a few times
for (const name of list)
  for (let k = 0; k < 4; k++) {
    try {
      await arena(name);
      break;
    } catch (e) {
      console.log(name, "retry:", String(e).split("\n")[0]);
    }
  }
await browser.close();
