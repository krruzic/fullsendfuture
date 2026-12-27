// Every boost pad and boost ramp of an arena, flown in the real sim: light / stock / heavy cars from a crawl to flat
// out, on line and a metre off it, throttle held (and coasting / braking after the landing). Per run: the speed off
// the lip, the apex over the foot, where the wheels come down, anything hit in the air or hard after it, how near the
// air fence it came, the hit points lost, how it ends. A wall met in the air or after the landing is reported, not
// failed (the owner: "it's fine if you hit a wall"). Fails (exit 1) on no launch, a roof landing or a car left on its
// roof, leaving the fence, or a wreck.
//   node --experimental-transform-types tools/boostcheck.ts [arena ...|all] [--v] [--json] [--only=k]
// --json writes runs/boostpads/check/<arena>.json (paths for the sheet's side-on traces).
import { mkdirSync, writeFileSync } from "node:fs";
import { buildArena, fenceOf, type ArenaDef } from "../src/sim/arena.ts";
import { BATTLE_ARENAS } from "../src/sim/arenas/battle.ts";
import { boostPieces, type BoostPiece } from "../src/sim/arenas/kit.ts";
import { upOf, wheelsDown } from "../src/sim/car.ts";
import { qYaw } from "../src/sim/math.ts";
import { defaultTuning } from "../src/sim/tuning.ts";
import { IDLE, World, type Command } from "../src/sim/world.ts";

const args = process.argv.slice(2);
const verbose = args.includes("--v");
const json = args.includes("--json");
const only = args.find((a) => a.startsWith("--only="))?.slice(7);
const names = args.filter((a) => !a.startsWith("--"));
const list = !names.length || names[0] === "all" ? Object.keys(BATTLE_ARENAS) : names;
const CARS = ["apex", "interceptor", "stomper"];
const RAD = Math.PI / 180;

export interface Run {
  piece: number;
  car: string;
  v0: number;
  off: number;
  after: string;
  lip: number;
  apex: number;
  dist: number;
  land: [number, number, number] | null;
  landUp: number;
  airHit: number;
  hardHit: number;
  hardAt: [number, number, number] | null;
  fence: number;
  lost: number;
  end: string;
  maxV: number;
  path: [number, number, number][];
}

function run(def: ArenaDef, k: number, P: BoostPiece, car: string, v0: number, off: number, after: string): Run {
  const T = defaultTuning();
  T.rules.spawnShield = 0;
  const w = new World({ arena: def, players: [{ team: 0, car }], seed: 1, tuning: T });
  const b = w.cars[0].body;
  const hp = w.cars[0].hp;
  const a = P.yaw * RAD;
  const fx = Math.sin(a),
    fz = Math.cos(a);
  const back = P.d / 2 + (P.kind === "ramp" ? 3 : 0) + (v0 > 0 ? 6 : 3.5);
  b.pos = { x: P.p[0] - fx * back + fz * off, y: P.p[1] + 1.0, z: P.p[2] - fz * back - fx * off };
  b.q = qYaw(a);
  b.vel = { x: fx * v0, y: 0, z: fz * v0 };
  const f = fenceOf(def)!;
  const fenceD = () =>
    "r" in f ? f.r - Math.hypot(b.pos.x, b.pos.z) : Math.min(f.hx - Math.abs(b.pos.x), f.hz - Math.abs(b.pos.z));
  const R: Run = {
    piece: k,
    car,
    v0,
    off,
    after,
    lip: 0,
    apex: 0,
    dist: 0,
    land: null,
    landUp: 1,
    airHit: 0,
    hardHit: 0,
    hardAt: null,
    fence: 999,
    lost: 0,
    end: "",
    maxV: 0,
    path: [],
  };
  let phase = 0,
    air = 0,
    tLand = -1;
  const hist: number[] = [];
  const lipX = P.p[0] + fx * (P.d / 2),
    lipZ = P.p[2] + fz * (P.d / 2);
  for (let i = 0; i < 60 * 14; i++) {
    const t = i / 60;
    let cmd: Command = { ...IDLE, throttle: 1 };
    if (phase === 3 && after === "coast") cmd = { ...IDLE };
    if (phase === 3 && after === "brake") cmd = { ...IDLE, brake: b.vel.x * fx + b.vel.z * fz > 1 ? 1 : 0 };
    if (P.kind === "pad" && after === "left") cmd.steer = -0.5;
    if (P.kind === "pad" && after === "right") cmd.steer = 0.5;
    w.step([cmd]);
    // (on its side or roof: up to 7 s to right itself)
    if (phase === 3 && t - tLand > (after === "throttle" ? 2 : 4) && (upOf(b.q).y > 0.5 || t - tLand > 7)) break;
    if (P.kind === "pad" && t > 5) break;
    if (!w.cars[0].alive) {
      R.end = "wrecked";
      break;
    }
    const sp = Math.hypot(b.vel.x, b.vel.y, b.vel.z);
    const hs = Math.hypot(b.vel.x, b.vel.z);
    R.maxV = Math.max(R.maxV, hs);
    hist.push(hs);
    if (i % 2 === 0) R.path.push([b.pos.x, b.pos.y, b.pos.z]);
    R.fence = Math.min(R.fence, fenceD());
    const along = (b.pos.x - lipX) * fx + (b.pos.z - lipZ) * fz;
    const down = wheelsDown(b);
    if (phase === 0 && b.boostT > 0) phase = 1;
    if (phase === 1 && down === 0 && (P.kind === "pad" || along > -1.5)) {
      phase = 2;
      R.lip = sp;
    }
    if (phase === 1 && P.kind === "pad" && b.boostT <= 0) R.lip = Math.max(R.lip, sp);
    // (the launcher's own drag is not a hit)
    const drop = hist.length > 4 && b.boostT <= 0 ? hist[hist.length - 4] - hs : 0;
    if (phase === 2) {
      air += 1 / 60;
      R.apex = Math.max(R.apex, b.pos.y - P.p[1]);
      if (b.bodyContact && down === 0 && air > 0.25) R.airHit = Math.max(R.airHit, drop, 0.1);
      if (air > 0.25 && down >= 2) {
        phase = 3;
        tLand = t;
        R.dist = along;
        R.land = [b.pos.x, b.pos.y, b.pos.z];
        R.landUp = upOf(b.q).y;
      }
    }
    const window = after === "throttle" ? 1.2 : after === "coast" ? 1.6 : 4;
    // (after the landing: within 15 m of it, or at any distance while braking)
    const near = R.land && (after === "brake" || Math.hypot(b.pos.x - R.land[0], b.pos.z - R.land[2]) < 15);
    if (
      ((phase === 3 && t - tLand < window && near) || (P.kind === "pad" && phase >= 1 && t < 4)) &&
      drop > R.hardHit
    ) {
      R.hardHit = drop;
      R.hardAt = [b.pos.x, b.pos.y, b.pos.z];
    }
  }
  R.lost = w.cars[0].alive ? hp - w.cars[0].hp : hp;
  if (!R.end) R.end = upOf(b.q).y < 0.5 ? "upset" : phase < 2 && P.kind === "ramp" ? "no launch" : "ok";
  return R;
}

let bad = 0;
if (json) mkdirSync("runs/boostpads/check", { recursive: true });
for (const name of list) {
  const def = BATTLE_ARENAS[name];
  const pieces = boostPieces(def.prims);
  const all: Run[] = [];
  console.log(
    `\n${name}: ${pieces.filter((p) => p.kind === "pad").length} pads, ${pieces.filter((p) => p.kind === "ramp").length} boost ramps`,
  );
  pieces.forEach((P, k) => {
    if (only !== undefined && Number(only) !== k) return;
    const runs: Run[] = [];
    for (const car of CARS)
      for (const v0 of P.kind === "ramp" ? [0, 12, 25, 45] : [10, 30, 45]) {
        for (const off of P.kind === "ramp" ? [0, 1, -1] : [0])
          for (const after of P.kind === "pad"
            ? ["throttle", "left", "right"]
            : off === 0 && v0 >= 12
              ? ["throttle", "coast", "brake"]
              : ["throttle"])
            runs.push(run(def, k, P, car, v0, off, after));
      }
    all.push(...runs);
    const on = runs.filter((r) => r.off === 0 && r.after === "throttle");
    const rng = (f: (r: Run) => number, rs = on) => {
      const v = rs.map(f);
      return `${Math.min(...v).toFixed(1)}-${Math.max(...v).toFixed(1)}`;
    };
    const fails = runs.filter((r) =>
      P.kind === "pad"
        ? r.fence < 0 || r.end === "wrecked" || r.maxV > 75
        : r.end !== "ok" || r.fence < -0.5 || r.landUp < 0,
    );
    bad += fails.length;
    const walls = runs.filter((r) => r.airHit > 5 || r.hardHit > 8);
    console.log(
      `  ${k} ${P.kind} at (${P.p.map((v) => v.toFixed(0)).join(", ")}) yaw ${P.yaw.toFixed(0)}` +
        (P.kind === "ramp"
          ? ` launch ${P.launch}: lip ${rng((r) => r.lip)} m/s, apex ${rng((r) => r.apex)} m, lands ${rng((r) => r.dist)} m on (all ${rng((r) => r.dist, runs)}), into a wall ${walls.length} of ${runs.length} (hardest ${Math.max(...runs.map((r) => Math.max(r.airHit, r.hardHit))).toFixed(0)} m/s), hp lost ${rng((r) => r.lost, runs)}, fence >= ${Math.min(...runs.map((r) => r.fence)).toFixed(1)} m`
          : `: leaves at ${rng((r) => r.lip)} m/s, top ${rng((r) => r.maxV)} m/s, hardest hit ${rng((r) => r.hardHit, runs)}, fence >= ${Math.min(...runs.map((r) => r.fence)).toFixed(1)} m`) +
        `  ${fails.length ? `FAIL ${fails.length}` : "ok"}`,
    );
    for (const car of CARS) {
      const rs = on.filter((r) => r.car === car);
      if (P.kind === "ramp")
        console.log(
          `      ${car.padEnd(12)} lip ${rng((r) => r.lip, rs)}  apex ${rng((r) => r.apex, rs)}  dist ${rng((r) => r.dist, rs)}`,
        );
    }
    for (const r of verbose ? runs : fails.slice(0, 8))
      console.log(
        `      ${r.car} v0 ${r.v0} off ${r.off} ${r.after}: lip ${r.lip.toFixed(1)} apex ${r.apex.toFixed(1)} dist ${r.dist.toFixed(1)} land ${r.land?.map((v) => v.toFixed(0)).join(",")} up ${r.landUp.toFixed(2)} airHit ${r.airHit.toFixed(1)} hard ${r.hardHit.toFixed(1)}${r.hardAt ? ` at ${r.hardAt.map((v) => v.toFixed(0)).join(",")}` : ""} lost ${r.lost.toFixed(0)} fence ${r.fence.toFixed(1)} ${r.end}`,
      );
  });
  if (json) {
    // the ground under each piece's line (1 m samples from 15 m before it, seen from 14 m over its foot)
    const A = buildArena(def);
    const profiles = pieces.map((P) => {
      const a = P.yaw * RAD;
      const out: number[] = [];
      for (let s = -15; s <= 150; s++) {
        const hit = A.world.raycast(
          { x: P.p[0] + Math.sin(a) * s, y: P.p[1] + 14, z: P.p[2] + Math.cos(a) * s },
          { x: 0, y: -1, z: 0 },
          60,
        );
        out.push(hit ? Math.round((hit.point.y - P.p[1]) * 10) / 10 : -99);
      }
      return out;
    });
    const slim = all
      .filter((r) => r.off === 0 && r.after === "throttle")
      .map((r) => ({ ...r, path: r.path.map((q) => q.map((v) => Math.round(v * 10) / 10)) }));
    writeFileSync(`runs/boostpads/check/${name}.json`, JSON.stringify({ name, pieces, profiles, runs: slim }));
  }
}
if (bad) {
  console.log(`\n${bad} failing runs`);
  process.exitCode = 1;
}
