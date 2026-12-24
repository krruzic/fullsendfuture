// Prop hitboxes vs their drawn shapes, per arena (tools/hitboxlib.ts measures; docs/arenas.md "Prop collision").
//   node --experimental-transform-types tools/hitbox.ts [arena ...|all] [--tag=now] [--shots] [--like=tag] [--cars]
//   [--tol=0.2]
// Prints every piece whose collision stands off its drawn surface (`over`: the air a car or a shot stops on) or lets
// you sink into something solid (`pen`), a table per prop type, and writes runs/hitbox/<arena>/<tag>.json.
// --cars: a car driven into every prop type from 8 sides (where it stops vs the drawn surface).
// --shots (dev server on :5230): collision wireframes over the scene (red ghost proxies, yellow drawn collision)
// framing the worst pieces and each prop type once, runs/hitbox/<arena>/<tag>-<k>.jpg and <tag>.jpg (sheet);
// --like=before frames the views of an earlier run (before / after pairs).
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { BATTLE_ARENAS } from "../src/sim/arenas/battle.ts";
import { buildArena, type ArenaDef, type Prim, type Tri } from "../src/sim/arena.ts";
import { fwdOf } from "../src/sim/car.ts";
import { qYaw } from "../src/sim/math.ts";
import { defaultTuning } from "../src/sim/tuning.ts";
import { IDLE, World } from "../src/sim/world.ts";
import { catalog, measure, pieces, TriSet, type Report } from "./hitboxlib.ts";
import { memoJson } from "./lib/memo.ts";

const args = process.argv.slice(2);
const tag = args.find((a) => a.startsWith("--tag="))?.slice(6) ?? "now";
const tol = Number(args.find((a) => a.startsWith("--tol="))?.slice(6) ?? 0.2);
const like = args.find((a) => a.startsWith("--like="))?.slice(7);
const names = args.filter((a) => !a.startsWith("--"));
const list = !names.length || names[0] === "all" ? Object.keys(BATTLE_ARENAS) : names.filter((n) => n !== "none");
const f2 = (n: number) => (n === Infinity ? "  inf" : n.toFixed(2).padStart(5));
const pos = (p: { x: number; y: number; z: number } | null) =>
  p ? `(${p.x.toFixed(1)}, ${p.y.toFixed(1)}, ${p.z.toFixed(1)})` : "-";

const byType = new Map<string, { n: number; over: number; pen: number; penLow: number; where: string }>();
const all: Record<string, Report[]> = {};
for (const name of list) {
  const t0 = performance.now();
  // cached while the sim, the props and this arena are unchanged (tools/lib/memo.ts)
  const reps = memoJson(import.meta.filename, BATTLE_ARENAS[name], "reps", () =>
    pieces(BATTLE_ARENAS[name]).map((p) => measure(p)),
  );
  all[name] = reps;
  const bad = reps.filter((r) => r.over > tol).sort((a, b) => b.over - a.over);
  console.log(
    `\n${name}: ${reps.length} pieces, ${bad.length} over ${tol} m (${((performance.now() - t0) / 1000).toFixed(1)} s)`,
  );
  for (const r of bad.slice(0, 40))
    console.log(
      `  over ${f2(r.over)} (p95 ${f2(r.over95)})  pen ${f2(r.pen)}  ${r.name.padEnd(28)} at ${pos(r.at)} worst ${pos(r.overAt)}  ${r.ghostTris} ghost / ${r.colTris} col tris`,
    );
  const soft = reps.filter((r) => r.pen > 0.3).sort((a, b) => b.penLow - a.penLow || b.pen - a.pen);
  if (soft.length) console.log(`  drawn but not solid (pen > 0.3 m; low = within 2.5 m of the foot):`);
  for (const r of soft.slice(0, 20))
    console.log(
      `  pen  ${f2(r.pen)} low ${f2(r.penLow)}  ${r.name.padEnd(28)} at ${pos(r.at)} worst ${pos(r.penAt)} low ${pos(r.penLowAt)}`,
    );
  for (const r of reps) {
    const k = byType.get(r.name) ?? { n: 0, over: 0, pen: 0, penLow: 0, where: "" };
    k.penLow = Math.max(k.penLow, r.penLow);
    k.n++;
    if (r.over > k.over) ((k.over = r.over), (k.where = `${name} ${pos(r.at)}`));
    k.pen = Math.max(k.pen, r.pen);
    byType.set(r.name, k);
  }
  mkdirSync(`runs/hitbox/${name}`, { recursive: true });
  writeFileSync(`runs/hitbox/${name}/${tag}.json`, JSON.stringify(reps, null, 1));
}
console.log(`\nper piece type (worst over / pen / pen low in m, where the worst over is):`);
for (const [k, v] of [...byType].sort((a, b) => b[1].over - a[1].over))
  console.log(
    `  ${k.padEnd(34)} x${String(v.n).padEnd(4)} over ${f2(v.over)}  pen ${f2(v.pen)} low ${f2(v.penLow)}  ${v.where}`,
  );

if (args.includes("--cars")) cars();
if (args.includes("--shots")) await shots();

/**
 * Car vs prop: a car rolls at 8 m/s into each catalog prop from 8 sides; where it stops, how far its drawn nose
 * (length / 2 ahead of the centre, rays at 0.4 / 0.8 / 1.2 m up across its width) is from the prop's drawn surface.
 * Positive: it stopped in the air short of the prop; negative: it sank in. (The car's own spheres reach ~0.1 m short
 * of its nose.)
 */
function cars(): void {
  console.log(
    `\ncar vs prop (8 m/s, 8 sides): nose to drawn surface where the car stops, m (worst short / worst sunk)`,
  );
  for (const [name, prims] of Object.entries(catalog())) {
    const def: ArenaDef = {
      name: "hitbox",
      size: 200,
      prims: [{ t: "box", p: [0, -1, 0], s: [200, 2, 200] }, ...prims],
      spawns: [{ p: [0, 1.2, -30], yaw: 0 }],
      weapons: [],
      powerSpots: [],
      powers: [],
    };
    const vis: Tri[] = [];
    for (const p of prims as Prim[])
      if (!p.ghost && !(p.deco && p.mat === 5))
        vis.push(...buildArena({ ...def, prims: [{ ...p, deco: false }] }).tris);
    const VS = new TriSet(vis);
    const lo = { x: Infinity, z: Infinity },
      hi = { x: -Infinity, z: -Infinity };
    for (const t of vis)
      for (const v of [t.a, t.b, t.c])
        ((lo.x = Math.min(lo.x, v.x)),
          (hi.x = Math.max(hi.x, v.x)),
          (lo.z = Math.min(lo.z, v.z)),
          (hi.z = Math.max(hi.z, v.z)));
    const cx = (lo.x + hi.x) / 2,
      cz = (lo.z + hi.z) / 2;
    const R = Math.hypot(hi.x - lo.x, hi.z - lo.z) / 2 + 8;
    let short = -Infinity,
      sunk = Infinity;
    const out: string[] = [];
    for (let k = 0; k < 8; k++) {
      const yaw = k * 45;
      const a = (yaw * Math.PI) / 180;
      const T = defaultTuning();
      const w = new World({ arena: def, players: [{ team: 0, car: "vortex" }], seed: 1, tuning: T, spawnAt: [0] });
      const b = w.cars[0].body;
      b.pos = { x: cx - Math.sin(a) * R, y: 0.9, z: cz - Math.cos(a) * R };
      b.q = qYaw(a);
      b.vel = { x: Math.sin(a) * 8, y: 0, z: Math.cos(a) * 8 };
      let stopped = false;
      for (let i = 0; i < 6 / w.dt && !stopped; i++) {
        const sp = Math.hypot(b.vel.x, b.vel.z);
        w.step([{ ...IDLE, throttle: sp < 8 ? 0.6 : 0 }]);
        if (b.bodyContact && i > 5) stopped = true;
      }
      if (!stopped) continue;
      const f = fwdOf(b.q);
      const side = { x: f.z, z: -f.x };
      let best = Infinity;
      for (const y of [0.4, 0.8, 1.2])
        for (const s of [-0.8, 0, 0.8]) {
          const o = { x: b.pos.x + side.x * s - f.x * 3, y: y, z: b.pos.z + side.z * s - f.z * 3 };
          const t = rayFirst(vis, o, { x: f.x, y: 0, z: f.z });
          if (t < Infinity) best = Math.min(best, t - 3 - w.cars[0].T.car.length / 2);
        }
      // the clearance between the car's drawn box (length x width x height round its centre) and the prop
      const C = w.cars[0].T.car;
      let clear = Infinity;
      for (let i = 0; i <= 10; i++)
        for (let j = 0; j <= 6; j++)
          for (let m = 0; m <= 4; m++) {
            if (i % 10 && j % 6 && m % 4) continue;
            const lz = (i / 10 - 0.5) * C.length,
              lx = (j / 6 - 0.5) * C.width,
              ly = (m / 4 - 0.5) * C.height;
            const p = { x: b.pos.x + side.x * lx + f.x * lz, y: b.pos.y + ly, z: b.pos.z + side.z * lx + f.z * lz };
            clear = Math.min(clear, VS.dist(p));
          }
      if (best === Infinity) best = clear;
      short = Math.max(short, Math.min(best, clear));
      sunk = Math.min(sunk, best);
      out.push(`${best.toFixed(2)}/${clear.toFixed(2)}`);
    }
    console.log(
      `  ${name.padEnd(20)} short ${short === -Infinity ? "  -  " : short.toFixed(2).padStart(5)}  sunk ${sunk === Infinity ? "  -  " : sunk.toFixed(2).padStart(5)}   [${out.join(" ")}]`,
    );
  }
}

function rayFirst(tris: Tri[], o: { x: number; y: number; z: number }, d: { x: number; y: number; z: number }): number {
  let best = Infinity;
  for (const t of tris) {
    const e1 = { x: t.b.x - t.a.x, y: t.b.y - t.a.y, z: t.b.z - t.a.z };
    const e2 = { x: t.c.x - t.a.x, y: t.c.y - t.a.y, z: t.c.z - t.a.z };
    const p = { x: d.y * e2.z - d.z * e2.y, y: d.z * e2.x - d.x * e2.z, z: d.x * e2.y - d.y * e2.x };
    const det = e1.x * p.x + e1.y * p.y + e1.z * p.z;
    if (Math.abs(det) < 1e-12) continue;
    const s = { x: o.x - t.a.x, y: o.y - t.a.y, z: o.z - t.a.z };
    const u = (s.x * p.x + s.y * p.y + s.z * p.z) / det;
    if (u < 0 || u > 1) continue;
    const q = { x: s.y * e1.z - s.z * e1.y, y: s.z * e1.x - s.x * e1.z, z: s.x * e1.y - s.y * e1.x };
    const v = (d.x * q.x + d.y * q.y + d.z * q.z) / det;
    if (v < 0 || u + v > 1) continue;
    const tt = (e2.x * q.x + e2.y * q.y + e2.z * q.z) / det;
    if (tt > 0 && tt < best) best = tt;
  }
  return best;
}

async function shots(): Promise<void> {
  const { captureUrl, launchBrowser } = await import("./lib/capture.ts");
  const RB = await captureUrl();
  const browser = await launchBrowser({
    executablePath: "/usr/bin/chromium",
    headless: true,
    args: ["--use-angle=vulkan", "--enable-features=Vulkan", "--ignore-gpu-blocklist", "--enable-gpu-rasterization"],
  });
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

  async function arena(name: string): Promise<void> {
    // --like=<tag>: the same views as an earlier run (its saved reports), labelled with the piece there now
    const framing = like
      ? (JSON.parse(readFileSync(`runs/hitbox/${name}/${like}.json`, "utf8")) as Report[])
      : all[name];
    // the worst pieces, then one of each type not shown yet
    const pick: Report[] = [];
    const seen = new Set<string>();
    for (const r of framing.filter((r) => r.over > tol).sort((a, b) => b.over - a.over))
      if (pick.length < 6 && !seen.has(r.name)) (pick.push(r), seen.add(r.name));
    for (const r of framing)
      if (pick.length < 12 && !seen.has(r.name) && Math.max(r.size.x, r.size.z) < 40) (pick.push(r), seen.add(r.name));
    const near = (r: Report) =>
      like
        ? all[name].reduce((b, q) =>
            Math.hypot(q.at.x - r.at.x, q.at.z - r.at.z) < Math.hypot(b.at.x - r.at.x, b.at.z - r.at.z) ? q : b,
          )
        : r;
    const out = `runs/hitbox/${name}`;
    for (const f of [`${out}/${tag}.jpg`]) rmSync(f, { force: true });
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    await page.goto(`${RB}/?players=1&arena=${name}`);
    await page.waitForFunction(() => (window as unknown as { rb?: { world?: unknown } }).rb?.world, null, {
      timeout: 60000,
    });
    await page.evaluate(() => (window as unknown as { rb: { arenaLoaded: Promise<void> } }).rb.arenaLoaded);
    await page.evaluate(`(async () => {
      const rb = window.rb; rb.clip = true;
      const m = await import("/tools/hitboxview.ts");
      rb.renderer.scene.add(m.hitboxOverlay(rb.world.spec.arena));
      rb.hud.canvas.style.display = "none";
      rb.advance(0.05);
    })()`);
    const files: string[] = [];
    for (const [k, r] of pick.entries()) {
      const s = Math.max(r.size.x, r.size.y, r.size.z);
      const d = Math.max(5, s * 0.9);
      const at = [r.at.x, r.at.y, r.at.z];
      // from the arena's middle side of the piece, so the camera stays inside the walls
      const l = Math.hypot(r.at.x, r.at.z) || 1;
      const [ox, oz] = l > 1 ? [-r.at.x / l, -r.at.z / l] : [0.6, 0.8];
      const eye = [r.at.x + (ox * 0.8 + oz * 0.35) * d, r.at.y + d * 0.6, r.at.z + (oz * 0.8 - ox * 0.35) * d];
      await page.evaluate(`(() => {
        const rb = window.rb;
        const cam = rb.cams[0].cam.clone();
        cam.fov = 55; cam.aspect = 1280 / 720; cam.near = 0.1; cam.far = 3000; cam.updateProjectionMatrix();
        cam.position.set(${eye.join(",")}); cam.lookAt(${at.join(",")}); cam.updateMatrixWorld();
        rb.camera = () => [{ cam, rect: { x: 0, y: 0, w: rb.renderer.width, h: rb.renderer.height }, car: 0 }];
        rb.advance(0.05);
      })()`);
      await page.waitForTimeout(80);
      const file = `${out}/${tag}-${k}.jpg`;
      await page.screenshot({ path: file, type: "jpeg", quality: 85 });
      const q = near(r);
      const label = `${q.name}  over ${q.over.toFixed(2)} m  pen ${q.pen === Infinity ? "inf" : q.pen.toFixed(2)} m`;
      execFileSync("mogrify", [
        "-gravity",
        "north",
        "-fill",
        "white",
        "-undercolor",
        "#000a",
        "-pointsize",
        "26",
        "-annotate",
        "+0+8",
        label,
        file,
      ]);
      files.push(file);
    }
    await page.close();
    if (files.length)
      execFileSync("montage", [
        ...files,
        "-tile",
        "3x",
        "-geometry",
        "640x360+3+3",
        "-background",
        "#111",
        `${out}/${tag}.jpg`,
      ]);
    console.log(`${out}/${tag}.jpg`);
  }
}
