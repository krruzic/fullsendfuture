// Lighting / look review stills (docs/handoff/look.md): for each arena a few fixed cameras, player 1's chase view and
// the 4-player frame, into runs/look/<arena>/<tag>-<name>.jpg; one browser for the whole list.
// dark1 / dark2 / drop: the chase view on the darkest lines CPU drivers take and at a drop's edge (found once from the
// bake, kept in <dir>/poses.json so before and after stand in the same place).
// Usage: node --experimental-transform-types tools/looks.ts <tag> <arena[,arena]|all> [cam ...] [--q=query] [--dir=runs/look] [name:x,y,z,ax,ay,az[,fov]]
import { captureUrl, launchBrowser } from "./lib/capture.ts";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";

const CAMS: Record<string, Record<string, number[]>> = {
  stadium: {
    corner: [-70, 3.2, -70, -110, 14, -110, 70],
    bunker: [30, 3.2, -30, 0, 3, 0, 70],
    orbit: [80, 59, 116, 0, 0, 0, 50],
  },
  roadkill: {
    gas: [-40, 2.6, 18, -40, 4, 50, 65],
    underVia: [-70, 2.6, 0, 20, 5, 0, 70],
    viaduct: [-80, 10.6, 0, 20, 10, 0, 65],
  },
  melee: {
    hall: [-92, 9, -60, 30, 3, 30, 68],
    jet: [-24, 2.6, -30, -60, 4, -5, 65],
    pool: [-44, 3, 18, 0, 2, 0, 65],
    mezz: [-60, 2.6, 56, 40, 2.5, 62, 65],
  },
  tundra: {
    floorN: [-20, 2.6, -50, 10, 6, 80, 65],
    river: [20, -1.2, 0, -90, 0, 0, 65],
    station: [-70, 2.6, 40, -100, 4, 58, 65],
    lake: [36, 2.6, -30, 80, 2, -46, 65],
  },
  atomic: {
    air: [40, 34, 100, 0, -6, 0, 62],
    rim: [30, 3, 12, 0, -6, 0, 70],
    wall: [40, 2.2, 84, 88, 5, 100, 70],
    tower: [44, 2.2, 52, 69, 14, 69, 72],
  },
  downtown: {
    north: [35, 2.5, -122, 36, 3, -60, 65],
    garage: [28, 2.5, -115, 0, 3, -90, 65],
    square: [-30, 10.5, -30, 0, 11, 6, 65],
    top: [0, 18.5, 122, 0, 14, 0, 65],
  },
  plaza: {
    lotSW: [-70, 2.6, -70, 0, 6, 0, 65],
    fountain: [-2, 7.6, 16, -26, 6.5, 35, 65],
    tower: [50, 2.6, -22, 88, 14, -80, 65],
    carpark: [-58, 2.6, 62, -100, 2.5, 90, 65],
  },
  dungeon: {
    hallS: [-20, 2.6, -50, 10, 4, 0, 65],
    wide: [70, 14, -52, -30, 2, 20, 75],
    colonnade: [-69, 2.6, -14, -68, 3, 30, 70],
    chasm: [18, 2.6, -14, -20, -6, 2, 70],
  },
  hirise: {
    p1: [30, 2.4, 30, -30, 1.5, 10, 75],
    p2: [40, 10.4, -4, 66, 10, 24, 75],
    p3: [-10, 18.4, -30, 40, 19, 30, 75],
    roof: [30, 26.4, 30, -30, 25.5, 10, 75],
  },
};
const [tag = "now", which = "all", ...rest] = process.argv.slice(2);
const list = which === "all" ? Object.keys(CAMS) : which.split(",");
const q = rest.find((a) => a.startsWith("--q="))?.slice(4) ?? "";
const dir = rest.find((a) => a.startsWith("--dir="))?.slice(6) ?? "runs/look";
type Pose = { p: number[]; q: number[]; level: number };
const poseFile = `${dir}/poses.json`;
const poses: Record<string, Record<string, Pose>> = existsSync(poseFile)
  ? JSON.parse(readFileSync(poseFile, "utf8"))
  : {};
const SPOTS = ["dark1", "dark2", "drop"];
const free = rest.filter((a) => a.includes(":"));
const only = rest.filter((a) => !a.startsWith("--") && !a.includes(":"));
const want = (n: string) => (!only.length && !free.length) || only.includes(n);
const RB = await captureUrl();
const browser = await launchBrowser({ executablePath: "/usr/bin/chromium", headless: true });
const errors = new Set<string>();
async function open(arena: string, players: number, w: number, h: number) {
  const page = await browser.newPage({ viewport: { width: w, height: h } });
  page.on("pageerror", (e) => errors.add(String(e)));
  page.on("console", (m) => m.type() === "error" && errors.add(m.text().slice(0, 1500)));
  await page.goto(`${RB}/?players=${players}&arena=${arena}&hour=own${q ? "&" + q : ""}`);
  await page.waitForFunction("window.rb?.world", null, { timeout: 90000 });
  await page.evaluate("window.rb.arenaLoaded");
  await page.evaluate(`(() => {
    const rb = window.rb; rb.clip = true;
    const base = { steer: 0, throttle: 1, brake: 0, pitch: 0, handbrake: false, wings: false, fire: false, drop: false };
    [0.1, -0.2, 0.3, 0].forEach((s, i) => (rb.override[i] = { ...base, steer: s }));
    rb.advance(2);
  })()`);
  return page;
}
/** Where to stand: 100 s of CPU drivers, the baked light on the floor 6 to 28 m ahead of each. */
async function findSpots(arena: string): Promise<Record<string, Pose>> {
  const page = await open(arena, 4, 640, 360);
  const r = await page.evaluate(`(async () => {
    const rb = window.rb, w = rb.world, W = w.arena.world, lm = rb.lighting.am.lightmap, tmp = rb.lighting.tmp;
    const { botAutopilot } = await import("/src/sim/bot.ts");
    const bot = botAutopilot(0, 0.75), DOWN = { x: 0, y: -1, z: 0 }, seen = [], drops = [];
    for (let t = 0; t < 6000; t++) {
      w.step(w.cars.map((_, i) => bot(w, i)));
      if (t % 8) continue;
      for (const c of w.cars) {
        const b = c.body, q = b.q;
        if (!c.alive || b.wheels.filter((k) => k.contact).length < 4) continue;
        const f = { x: 2 * (q.x * q.z + q.w * q.y), y: 2 * (q.y * q.z - q.w * q.x), z: 1 - 2 * (q.x * q.x + q.y * q.y) };
        if (Math.abs(f.y) > 0.1) continue;
        const eye = { x: b.pos.x, y: b.pos.y + 1, z: b.pos.z };
        const at = (d) => ({ x: b.pos.x + f.x * d, y: b.pos.y + f.y * d + 0.5, z: b.pos.z + f.z * d });
        const lv = (d) => { const g = lm.lightAt(at(d), tmp); return g ? 0.3 * g.r + 0.5 * g.g + 0.2 * g.b : null; };
        const pose = { p: [b.pos.x, b.pos.y, b.pos.z], q: [q.x, q.y, q.z, q.w] };
        const blocked = W.raycast(eye, f, 24);
        const gap = [7, 10, 13].filter((d) => !W.raycast(at(d), DOWN, 5)).length;
        if (gap >= 2 && !W.raycast(eye, f, 14)) drops.push({ ...pose, level: lv(3) ?? 9 });
        if (blocked || gap) continue;
        const l = [0, 6, 12, 20, 28].map(lv);
        if (l.some((x) => x === null)) continue;
        seen.push({ ...pose, level: l.reduce((a, x) => a + x, 0) / l.length });
      }
    }
    const by = (a, b) => a.level - b.level;
    seen.sort(by); drops.sort(by);
    const far = seen.find((s) => Math.hypot(s.p[0] - seen[0].p[0], s.p[2] - seen[0].p[2]) > 45);
    const out = {};
    if (seen[0]) out.dark1 = seen[0];
    if (far) out.dark2 = far;
    if (drops[0]) out.drop = drops[Math.floor(drops.length * 0.2)];
    return out;
  })()`);
  await page.close();
  return r as Record<string, Pose>;
}
for (const arena of list) {
  const out = `${dir}/${arena}`;
  mkdirSync(out, { recursive: true });
  const cams = Object.entries(CAMS[arena]).filter(([n]) => want(n));
  for (const f of free) cams.push([f.split(":")[0], f.split(":")[1].split(",").map(Number)]);
  if (cams.length || want("chase")) {
    const page = await open(arena, 1, 1600, 900);
    if (want("chase")) {
      await page.waitForTimeout(120);
      await page.screenshot({ path: `${out}/${tag}-chase.jpg`, type: "jpeg", quality: 90 });
    }
    await page.evaluate(`window.rb.hud.canvas.style.display = "none"`);
    for (const [name, v] of cams) {
      await page.evaluate(`(() => {
        const rb = window.rb, cam = rb.cams[0].cam.clone();
        cam.fov = ${v[6] ?? 65}; cam.aspect = 16 / 9; cam.near = 0.3; cam.far = 2400; cam.updateProjectionMatrix();
        cam.position.set(${v.slice(0, 3)}); cam.lookAt(${v.slice(3, 6)}); cam.updateMatrixWorld();
        rb.camera = () => [{ cam, rect: { x: 0, y: 0, w: rb.renderer.width, h: rb.renderer.height }, car: 0 }];
        rb.advance(0.05);
      })()`);
      await page.waitForTimeout(80);
      await page.screenshot({ path: `${out}/${tag}-${name}.jpg`, type: "jpeg", quality: 90 });
    }
    await page.close();
  }
  const spots = SPOTS.filter((n) => want(n));
  if (spots.length) {
    if (!poses[arena]) {
      poses[arena] = await findSpots(arena);
      writeFileSync(poseFile, JSON.stringify(poses, null, 1));
    }
    const page = await open(arena, 1, 1600, 900);
    for (const n of spots) {
      const s = poses[arena][n];
      if (!s) continue;
      await page.evaluate(`(() => {
        const rb = window.rb, b = rb.world.cars[0].body, s = ${JSON.stringify(s)};
        const idle = { steer: 0, throttle: 0, brake: 0, pitch: 0, handbrake: true, wings: false, fire: false, drop: false };
        rb.override[0] = idle;
        const put = () => {
          b.pos = { x: s.p[0], y: s.p[1], z: s.p[2] };
          b.q = { x: s.q[0], y: s.q[1], z: s.q[2], w: s.q[3] };
          b.vel = { x: 0, y: 0, z: 0 };
        };
        for (let i = 0; i < 40; i++) { put(); rb.advance(0.05); }
      })()`);
      await page.waitForTimeout(150);
      await page.screenshot({ path: `${out}/${tag}-${n}.jpg`, type: "jpeg", quality: 90 });
    }
    await page.close();
  }
  if (want("split")) {
    const p4 = await open(arena, 4, 1920, 1080);
    await p4.waitForTimeout(150);
    await p4.screenshot({ path: `${out}/${tag}-split.jpg`, type: "jpeg", quality: 90 });
    await p4.close();
  }
  console.log(out);
}
await browser.close();
if (errors.size) console.log("console:\n  " + [...errors].slice(0, 6).join("\n  "));
