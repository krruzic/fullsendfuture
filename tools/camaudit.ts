// Chase camera audit, headless: CPU drivers (src/sim/bot.ts) fight in an arena while every car gets a chase camera
// per split-screen shape (16:9 = 1 or 4 players, 32:9 = 2 players stacked), rendered at a display rate that is not
// the sim's (default 144 Hz; vsync timestamps wobbling +-0.4 ms, 0.5% dropped frames) through the game's own FixedLoop and render-pose
// interpolation, with look-back pulled now and then. Every rendered frame is checked for:
//   blocked   the segment car -> camera crosses geometry (camera behind a wall / in a roof)
//   occluded  the car's centre, nose, tail and roof are all hidden from the camera
//   nearClip  the near plane's rectangle touches geometry (wall / ceiling cut open on screen)
//   inCar     the near plane is inside a car's box (own or another)
//   offFrame  the car's centre is off screen; partFrame: its nose or tail is
//   snap      camera moved > 60 m/s relative to the car or turned > 720 deg/s over a frame (not a respawn / look-back cut)
//   jitter    the car's spot on screen or the view direction deviates > 1.5 px (of 1080) from a smooth path, the
//             other way from the frame before (judder, not acceleration)
//   roll      camera roll > 3 deg; fovRate: fov changing faster than 25 deg/s; pitch: looking down > 50 / up > 15 deg
//   tiny/huge a sphere half the car's length spans < 20% / > 90% of the view's height
// Each issue is broken down by situation (air, wings, upside down, flips, landing, wall contact, under a roof,
// reversing, dead, just respawned, fast, look-back, tall / low car). Worst cases go to runs/camera/<tag>.json for
// tools/camclips.ts. --old runs runs/camera/camera_old.ts (the camera before, with runs/camera/tuning_old.json):
//   git show 9df59fd:src/view/camera.ts | sed 's#"\.\./sim/#"../../src/sim/#' > runs/camera/camera_old.ts
//   git show 9df59fd:data/tuning.json > runs/camera/tuning_old.json
//   node --experimental-transform-types tools/camaudit.ts [arena|all] [secs=120] [--old] [--hz=144] [--tag=name] [--snap]
import * as THREE from "three";
import { FixedLoop, Mulberry32 } from "@kindling/core";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import type { ArenaDef } from "../src/sim/arena.ts";
import type { Tuning } from "../src/sim/tuning.ts";
import type { Car, Command } from "../src/sim/world.ts";
import type { CollisionWorld } from "../src/sim/collide.ts";
import { ChaseCam } from "../src/view/camera.ts";
import { Poses, type Pose } from "../src/view/poses.ts";
import { heavy } from "./lib/queue.ts";

const args = process.argv.slice(2);
await heavy(`camaudit ${process.argv.slice(2).join(" ")}`);
// --snap: the sim and arenas from runs/camera/snap (a fixed copy, e.g. `git archive HEAD src/sim data`), so before /
// after runs compare the camera alone while the arenas change under them
const SIM = args.includes("--snap") ? "../runs/camera/snap/src/sim" : "../src/sim";
const { arenaTable } = (await import(`${SIM}/arenas/battle.ts`)) as typeof import("../src/sim/arenas/battle.ts");
const { TEST_ARENA } = (await import(`${SIM}/arenas/test.ts`)) as typeof import("../src/sim/arenas/test.ts");
const { Bot } = (await import(`${SIM}/bot.ts`)) as typeof import("../src/sim/bot.ts");
const { CAR_IDS } = (await import(`${SIM}/cars.ts`)) as typeof import("../src/sim/cars.ts");
const { defaultTuning } = (await import(`${SIM}/tuning.ts`)) as typeof import("../src/sim/tuning.ts");
const { World } = (await import(`${SIM}/world.ts`)) as typeof import("../src/sim/world.ts");
const ARENAS: Record<string, ArenaDef> = arenaTable({ test: TEST_ARENA });
const flag = (k: string) => args.find((a) => a.startsWith(`--${k}`))?.split("=")[1];
const pos = args.filter((a) => !a.startsWith("--"));
const which = pos[0] && pos[0] !== "all" ? pos[0].split(",") : Object.keys(ARENAS);
const SECS = Number(pos[1] ?? 120);
const OLD = args.includes("--old");
const HZ = Number(flag("hz") ?? 144);
const TAG = flag("tag") ?? (OLD ? "before" : "after");
const ASPECTS = [16 / 9, 32 / 9];
// --trace=arena,seed,car,aspect(1|2),t0,t1: print that camera's every frame in the window
const TRACE = flag("trace")?.split(",");
/** --where=snap: where in the arena that issue comes up (6 m cells). */
const WHERE = flag("where");
const LOOK_EVERY = 17;
const LOOK_FOR = 1.2;

interface Cam {
  cam: THREE.PerspectiveCamera;
  update(car: Car, dt: number, look: boolean, world: CollisionWorld, time: number, pose?: Pose): void;
  flying?: number;
}

async function makeCam(T: Tuning): Promise<Cam> {
  if (!OLD) return new ChaseCam(T);
  const { ChaseCam: Old } = await import("../runs/camera/camera_old.ts" as string);
  // with its own camera numbers (runs/camera/tuning_old.json = the tuning.json it shipped with)
  const oldT = JSON.parse(readFileSync("runs/camera/tuning_old.json", "utf8")) as Tuning;
  const c = new Old({ ...T, camera: oldT.camera });
  return {
    cam: c.cam,
    // the old camera read the raw (tick) pose, and so did the car models
    update: (car, dt, look, world, time) => c.update(car, dt, look, world, time),
  };
}

const ISSUES = [
  "blocked",
  "occluded",
  "nearClip",
  "inCar",
  "offFrame",
  "partFrame",
  "snap",
  "jitterCar",
  "jitterView",
  "roll",
  "fovRate",
  "pitch",
  "tiny",
  "huge",
] as const;
type Issue = (typeof ISSUES)[number];
const TAGS = [
  "ground",
  "air",
  "wings",
  "upside",
  "flip",
  "landing",
  "wall",
  "roof",
  "reverse",
  "dead",
  "respawn",
  "fast",
  "look",
  "tall",
  "low",
] as const;
type Tag = (typeof TAGS)[number];

interface Worst {
  issue: Issue;
  arena: string;
  seed: number;
  car: number;
  model: string;
  aspect: number;
  t: number;
  value: number;
  tags: Tag[];
}

const totals = new Map<string, Map<Issue, number>>();
const tagFrames = new Map<string, Map<Tag, number>>();
const byTag = new Map<string, Map<string, number>>();
const worst: Worst[] = [];
const frames = new Map<string, number>();
const detail = new Map<string, number>();
const bump = <K>(m: Map<K, number>, k: K, n = 1) => m.set(k, (m.get(k) ?? 0) + n);

const v = (p: { x: number; y: number; z: number }) => new THREE.Vector3(p.x, p.y, p.z);
const ndc = new THREE.Vector3();

interface Track {
  cam: Cam;
  aspect: number;
  car: number;
  prevRel: THREE.Vector3 | null;
  prevFwd: THREE.Vector3 | null;
  s: THREE.Vector2[];
  f: THREE.Vector3[];
  dts: number[];
  lastLook: boolean;
  lastAlive: boolean;
  lastFov: number;
  dc?: THREE.Vector2;
  dv?: THREE.Vector3;
}

async function audit(name: string, seed: number): Promise<void> {
  const def = ARENAS[name];
  const T = defaultTuning();
  T.rules.killsToWin = 999;
  // the tall monster truck and the low formula car in every run, two others rotating
  const models = ["stomper", "apex", CAR_IDS[(seed * 3) % CAR_IDS.length], CAR_IDS[(seed * 7 + 4) % CAR_IDS.length]];
  const w = new World({
    arena: def,
    players: models.map((car, i) => ({ team: i, car })),
    seed,
    tuning: T,
  });
  const bots = w.cars.map((c) => new Bot(c.id, w, seed * 31));
  const poses = new Poses();
  const loop = new FixedLoop({
    dt: w.dt,
    step: () => {
      const cmds: Command[] = bots.map((b) => b.command(w));
      poses.before(w);
      w.step(cmds);
    },
  });
  const tracks: Track[] = [];
  for (const aspect of ASPECTS)
    for (let i = 0; i < w.cars.length; i++) {
      const cam = await makeCam(T);
      cam.cam.aspect = aspect;
      cam.cam.updateProjectionMatrix();
      tracks.push({
        cam,
        aspect,
        car: i,
        prevRel: null,
        prevFwd: null,
        s: [],
        f: [],
        dts: [],
        lastLook: false,
        lastAlive: true,
        lastFov: cam.cam.fov,
      });
    }
  const rng = new Mulberry32(seed * 977);
  const airT = w.cars.map(() => 0);
  const landT = w.cars.map(() => 99);
  const respT = w.cars.map(() => 99);
  let wall = 0;
  const raw: Pose[] = w.cars.map(() => ({
    pos: new THREE.Vector3(),
    q: new THREE.Quaternion(),
    vel: new THREE.Vector3(),
  }));
  while (w.time < SECS) {
    // vsync: the nominal refresh with +-0.4 ms of timestamp wobble, and now and then a dropped frame (two refreshes)
    const refreshes = rng.next() < 0.005 ? 2 : 1;
    const fdt = refreshes / HZ + (rng.next() - 0.5) * 0.0008;
    wall += fdt;
    loop.advance(fdt);
    for (const e of w.events) if (e.type === "respawn") respT[e.car] = 0;
    const alpha = loop.alpha;
    const rendered = OLD
      ? w.cars.map((c, i) => {
          const b = c.body;
          raw[i].pos.set(b.pos.x, b.pos.y, b.pos.z);
          raw[i].q.set(b.q.x, b.q.y, b.q.z, b.q.w);
          raw[i].vel.set(b.vel.x, b.vel.y, b.vel.z);
          return raw[i];
        })
      : poses.at(w, alpha);
    w.cars.forEach((c, i) => {
      const b = c.body;
      if (b.airTime > 0.15) airT[i] += fdt;
      else {
        if (airT[i] > 0.5) landT[i] = 0;
        airT[i] = 0;
      }
      landT[i] += fdt;
      respT[i] += fdt;
    });
    for (const tr of tracks) {
      const car = w.cars[tr.car];
      const p = rendered[tr.car];
      const look = wall % LOOK_EVERY > LOOK_EVERY - LOOK_FOR;
      tr.cam.update(car, fdt, look, w.arena.world, w.time, p);
      // (the flight to a respawn point: its way is tested as it is planned)
      if (tr.cam.flying) continue;
      const cam = tr.cam.cam;
      cam.aspect = tr.aspect;
      cam.updateProjectionMatrix();
      cam.updateMatrixWorld();
      const key = `${tr.aspect > 2 ? "2p" : "1p/4p"}`;
      bump(frames, key);
      // situation
      const b = car.body;
      const up = new THREE.Vector3(0, 1, 0).applyQuaternion(p.q);
      const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(p.q);
      const speed = p.vel.length();
      const tags: Tag[] = [];
      const air = b.airTime > 0.15;
      tags.push(air ? "air" : "ground");
      if (b.wingsOpen > 0.5) tags.push("wings");
      if (up.y < 0) tags.push("upside");
      if (air && Math.hypot(b.w.x, b.w.z) > 2.5) tags.push("flip");
      if (landT[tr.car] < 0.6) tags.push("landing");
      if (b.bodyContact) tags.push("wall");
      const roofHit = w.arena.world.raycast(
        { x: p.pos.x, y: p.pos.y + 0.5, z: p.pos.z },
        { x: 0, y: 1, z: 0 },
        7,
        true,
      );
      if (roofHit) tags.push("roof");
      if (b.reversing) tags.push("reverse");
      if (!car.alive) tags.push("dead");
      if (respT[tr.car] < 1.5) tags.push("respawn");
      if (speed > 45) tags.push("fast");
      if (look) tags.push("look");
      if (car.model === "stomper") tags.push("tall");
      if (car.model === "apex") tags.push("low");
      const tm = tagFrames.get(key) ?? new Map<Tag, number>();
      tagFrames.set(key, tm);
      for (const t of tags) bump(tm, t);
      const issues: [Issue, number][] = [];
      const cp = cam.position.clone();
      const world = w.arena.world;
      const c = car.T.car;
      const centre = p.pos.clone().addScaledVector(up, 0.2);
      const dead = !car.alive;
      if (!dead) {
        if (!segClearTwoSided(world, centre, cp)) issues.push(["blocked", 1]);
        const pts = [
          centre,
          p.pos.clone().addScaledVector(fwd, c.length * 0.45),
          p.pos.clone().addScaledVector(fwd, -c.length * 0.45),
          p.pos.clone().addScaledVector(up, c.height * 0.7),
        ];
        if (pts.every((q) => !segClearTwoSided(world, cp, q))) issues.push(["occluded", 1]);
      }
      // near plane rectangle radius
      const th = Math.tan(THREE.MathUtils.degToRad(cam.fov / 2));
      const nr = cam.near * Math.sqrt(1 + th * th * (1 + tr.aspect * tr.aspect));
      const camFwd = new THREE.Vector3();
      cam.getWorldDirection(camFwd);
      const nc = cp.clone().addScaledVector(camFwd, cam.near);
      const contacts = world.sphere(nc, nr * 0.8);
      if (contacts.some((k) => k.depth > 0.02)) issues.push(["nearClip", 1]);
      for (const o of w.cars) {
        if (!o.alive && o !== car) continue;
        const local = nc
          .clone()
          .sub(v(o.body.pos))
          .applyQuaternion(new THREE.Quaternion(o.body.q.x, o.body.q.y, o.body.q.z, o.body.q.w).invert());
        const oc = o.T.car;
        if (
          Math.abs(local.x) < oc.width / 2 + nr * 0.5 &&
          Math.abs(local.z) < oc.length / 2 + nr * 0.5 &&
          local.y > -0.7 &&
          local.y < oc.height * 0.8 + nr * 0.5
        ) {
          issues.push(["inCar", 1]);
          bump(detail, `inCar ${o === car ? "own" : "other"} ${key}`);
          break;
        }
      }
      // framing
      const bi0 = (tr.cam as unknown as { boomInfo?: { full: number; now: number } }).boomInfo;
      if (bi0 && !dead) bump(detail, `boom ${(Math.min(0.99, bi0.now / bi0.full) * 10) | 0}0% ${key}`);
      const proj = (q: THREE.Vector3) => {
        ndc.copy(q).project(cam);
        const behind = q.clone().sub(cp).dot(camFwd) < 0;
        return { x: ndc.x, y: ndc.y, out: behind || Math.abs(ndc.x) > 1 || Math.abs(ndc.y) > 1 };
      };
      const sc = proj(centre);
      if (!dead) {
        if (sc.out) issues.push(["offFrame", 1]);
        else {
          const n = proj(p.pos.clone().addScaledVector(fwd, c.length * 0.5));
          const t = proj(p.pos.clone().addScaledVector(fwd, -c.length * 0.5));
          if (n.out || t.out) {
            issues.push(["partFrame", 1]);
            const e = n.out ? n : t;
            const side = Math.abs(e.y) > 1 ? (e.y > 0 ? "top" : "bottom") : "side";
            bump(detail, `partFrame ${n.out ? "nose" : "tail"} ${side} ${look ? "look" : ""} ${key}`);
            const bi = (tr.cam as unknown as { boomInfo?: { full: number; now: number } }).boomInfo;
            if (bi) bump(detail, `partFrame boom ${(Math.min(0.99, bi.now / bi.full) * 10) | 0}0% ${key}`);
          }
          // the car's size on screen: a sphere half its length, whatever its orientation
          const dcar = cp.distanceTo(p.pos);
          const hgt = Math.atan((c.length * 0.5) / Math.max(0.1, dcar)) / THREE.MathUtils.degToRad(cam.fov / 2);
          if (hgt < 0.2) issues.push(["tiny", hgt]);
          if (hgt > 0.9) issues.push(["huge", hgt]);
        }
      }
      // snaps (relative to the car), cuts excluded
      const rel = cp.clone().sub(p.pos);
      const cut = look !== tr.lastLook || car.alive !== tr.lastAlive || respT[tr.car] < 0.05;
      if (tr.prevRel && tr.prevFwd && !cut) {
        const dm = rel.distanceTo(tr.prevRel);
        const da = THREE.MathUtils.radToDeg(camFwd.angleTo(tr.prevFwd));
        const rate = 1 / fdt;
        if (dm * rate > 60 || da * rate > 720) issues.push(["snap", Math.max((dm * rate) / 60, (da * rate) / 720)]);
      }
      // jitter: deviation from a smooth (linearly extrapolated) path over the last frames, in px of a 1080-high view
      const pxPer = (tr.aspect > 2 ? 540 : 1080) / 2;
      ndc.copy(p.pos).project(cam);
      tr.s.push(new THREE.Vector2(ndc.x, ndc.y));
      tr.f.push(camFwd.clone());
      tr.dts.push(refreshes);
      if (tr.s.length > 3) {
        tr.s.shift();
        tr.f.shift();
        tr.dts.shift();
      }
      if (cut) {
        tr.s.length = 0;
        tr.f.length = 0;
        tr.dts.length = 0;
      }
      if (tr.s.length === 3 && !dead && !sc.out) {
        // a deviation from the extrapolated path that reverses the previous frame's: back-and-forth (judder), not
        // a smooth acceleration
        const [a0, a1, a2] = tr.s;
        const k = tr.dts[2] / tr.dts[1];
        const dc = a2
          .clone()
          .sub(a1.clone().add(a1.clone().sub(a0).multiplyScalar(k)))
          .multiplyScalar(pxPer);
        if (dc.length() > 1.5 && tr.dc && dc.dot(tr.dc) < 0) issues.push(["jitterCar", dc.length()]);
        tr.dc = dc;
        const [f0, f1, f2] = tr.f;
        const fp = f1.clone().add(f1.clone().sub(f0).multiplyScalar(k)).normalize();
        const dv = f2
          .clone()
          .sub(fp)
          .multiplyScalar((pxPer * 2) / THREE.MathUtils.degToRad(cam.fov));
        if (dv.length() > 1.5 && tr.dv && dv.dot(tr.dv) < 0) issues.push(["jitterView", dv.length()]);
        tr.dv = dv;
      }
      // motion: roll, fov, pitch
      const right = new THREE.Vector3(1, 0, 0).applyQuaternion(cam.quaternion);
      const roll = Math.abs(THREE.MathUtils.radToDeg(Math.asin(THREE.MathUtils.clamp(right.y, -1, 1))));
      if (roll > 3) issues.push(["roll", roll]);
      const fovRate = Math.abs(cam.fov - tr.lastFov) / fdt;
      if (fovRate > 25) issues.push(["fovRate", fovRate]);
      const pitch = THREE.MathUtils.radToDeg(Math.asin(THREE.MathUtils.clamp(camFwd.y, -1, 1)));
      if (pitch < -50 || pitch > 15) issues.push(["pitch", Math.abs(pitch)]);
      if (
        TRACE &&
        TRACE[0] === name &&
        Number(TRACE[1]) === seed &&
        Number(TRACE[2]) === tr.car &&
        (TRACE[3] === "2") === tr.aspect > 2 &&
        w.time >= Number(TRACE[4]) &&
        w.time <= Number(TRACE[5])
      ) {
        const f = (x: number) => x.toFixed(2);
        console.log(
          `t ${w.time.toFixed(3)} car ${f(p.pos.x)} ${f(p.pos.y)} ${f(p.pos.z)} v ${f(speed)} rel ${f(rel.x)} ${f(rel.y)} ${f(rel.z)} ` +
            `back ${f(Math.hypot(rel.x, rel.z))} fwd ${f(camFwd.x)} ${f(camFwd.y)} ${f(camFwd.z)} fov ${f(cam.fov)} ndc ${f(sc.x)} ${f(sc.y)} ` +
            `${tags.join(",")} | ${issues.map(([i, v]) => `${i}:${v.toFixed(1)}`).join(" ")}`,
        );
      }
      if (WHERE)
        for (const [is] of issues)
          if (is === WHERE)
            bump(
              detail,
              `at ${key} ${[p.pos.x, p.pos.y, p.pos.z].map((v) => Math.round(v / 6) * 6).join(",")} ${tags[0]}`,
            );
      tr.prevRel = rel;
      tr.prevFwd = camFwd.clone();
      tr.lastLook = look;
      tr.lastAlive = car.alive;
      tr.lastFov = cam.fov;
      const tot = totals.get(key) ?? new Map<Issue, number>();
      totals.set(key, tot);
      const bt = byTag.get(key) ?? new Map<string, number>();
      byTag.set(key, bt);
      for (const [is, val] of issues) {
        bump(tot, is);
        for (const t of tags) bump(bt, `${is}|${t}`);
        if (is !== "tiny" && is !== "huge")
          worst.push({
            issue: is,
            arena: name,
            seed,
            car: tr.car,
            model: car.model,
            aspect: tr.aspect,
            t: w.time,
            value: val,
            tags,
          });
      }
      if (worst.length > 20000) prune();
    }
  }
}

/** The two-sided segment test (walls seen from behind count too). */
function segClearTwoSided(world: CollisionWorld, a: THREE.Vector3, b: THREE.Vector3): boolean {
  const d = b.clone().sub(a);
  const l = d.length();
  if (l < 1e-4) return true;
  d.multiplyScalar(1 / l);
  return !world.raycast(a, d, l, true);
}

/** Keep the worst few per issue, at least 3 s apart per arena / car. */
function prune(): void {
  const keep: Worst[] = [];
  for (const is of ISSUES) {
    const list = worst.filter((x) => x.issue === is).sort((a, b) => b.value - a.value);
    const picked: Worst[] = [];
    for (const x of list) {
      if (picked.length >= 12) break;
      if (picked.some((p) => p.arena === x.arena && p.car === x.car && p.seed === x.seed && Math.abs(p.t - x.t) < 3))
        continue;
      picked.push(x);
    }
    keep.push(...picked);
  }
  worst.length = 0;
  worst.push(...keep);
}

for (const a of which) {
  for (const seed of [1, 2]) await audit(a, seed);
  console.error(`${a} done`);
}
prune();

const pct = (n: number, d: number) => (d ? ((100 * n) / d).toFixed(2) : "0") + "%";
const out: Record<string, unknown> = { tag: TAG, old: OLD, hz: HZ, secs: SECS, arenas: which, layouts: {} };
for (const [key, tot] of totals) {
  const n = frames.get(key) ?? 0;
  console.log(
    `\n== ${key}: ${n} camera-frames (${TAG}, ${HZ} Hz, ${which.length} arenas x 2 seeds x ${SECS} s x 4 cars)`,
  );
  const tf = tagFrames.get(key)!;
  console.log(
    "situations: " +
      TAGS.map((t) => `${t} ${pct(tf.get(t) ?? 0, n)}`)
        .filter((s) => !s.endsWith(" 0.00%"))
        .join("  "),
  );
  const bt = byTag.get(key)!;
  const rows: Record<string, unknown> = {};
  for (const is of ISSUES) {
    const c = tot.get(is) ?? 0;
    const parts = TAGS.map((t) => [t, bt.get(`${is}|${t}`) ?? 0] as const)
      .filter(([t, k]) => k > 0 && (tf.get(t) ?? 0) > 0)
      .map(([t, k]) => `${t} ${pct(k, tf.get(t) ?? 1)}`);
    console.log(`${is.padEnd(10)} ${String(c).padStart(7)}  ${pct(c, n).padStart(7)}   ${parts.join("  ")}`);
    rows[is] = { frames: c, pct: n ? c / n : 0 };
  }
  (out.layouts as Record<string, unknown>)[key] = { frames: n, issues: rows };
}
console.log("\ndetail:");
for (const [k, n] of [...detail].sort()) console.log(`  ${k.padEnd(34)} ${n}`);
out.worst = worst;
mkdirSync("runs/camera", { recursive: true });
writeFileSync(`runs/camera/${TAG}.json`, JSON.stringify(out, null, 1));
console.log(`\nruns/camera/${TAG}.json`);
