// The boost ramp's launch, measured: every car class over a ramp on a flat floor at a range of approach speeds
// (and off line / at an angle): speed off the lip, apex, distance to the first wheels down, how it lands.
//   node --experimental-transform-types tools/boostramp.ts [--launch=19] [--len=6.9] [--angle=30] [--cars=a,b]
//   [--speeds=..] [--off] [--json=path] [--mut=boost.ramp.brake=200]
import { writeFileSync } from "node:fs";
import { applyMut } from "@kindling/core";
import type { ArenaDef } from "../src/sim/arena.ts";
import { boostRamp, BOOST_RAMP } from "../src/sim/arenas/kit.ts";
import { upOf, fwdOf, wheelsDown } from "../src/sim/car.ts";
import { qYaw } from "../src/sim/math.ts";
import { defaultTuning } from "../src/sim/tuning.ts";
import { IDLE, World, type Command } from "../src/sim/world.ts";

const arg = (k: string, d: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const has = (k: string) => process.argv.includes(`--${k}`);
const T = defaultTuning();
for (const m of process.argv.filter((a) => a.startsWith("--mut="))) applyMut(T as never, m.slice(6));
const launch = Number(arg("launch", String(BOOST_RAMP.launch)));
const len = Number(arg("len", String(BOOST_RAMP.len)));
const angle = Number(arg("angle", String(BOOST_RAMP.angle)));
const cars = arg("cars", "apex,vortex,stomper").split(",");
const speeds = arg("speeds", "0,8,15,22,30,40,50").split(",").map(Number);

export interface Flight {
  car: string;
  v0: number;
  off: number;
  yaw: number;
  lip: number;
  lipAng: number;
  apex: number;
  dist: number;
  side: number;
  air: number;
  land: string;
  upMin: number;
  pitchLand: number;
  vLand: number;
  /** Hit points lost by the end of the run. */
  lost: number;
  path: [number, number][];
}

export function fly(
  car: string,
  v0: number,
  o: { off?: number; yaw?: number; launch?: number; len?: number; angle?: number; cmd?: Partial<Command> } = {},
  tune = T,
): Flight {
  const arena: ArenaDef = {
    name: "flat",
    size: 1000,
    prims: [
      { t: "box", p: [0, -1, 0], s: [1000, 2, 1000] },
      ...boostRamp(0, 0, 0, { launch: o.launch ?? launch, len: o.len ?? len, angle: o.angle ?? angle }),
    ],
    spawns: [{ p: [0, 1.2, -60], yaw: 0 }],
    weapons: [],
    powerSpots: [[0, -100, 0]],
    powers: [],
  };
  const w = new World({
    arena,
    players: [{ team: 0, car }],
    seed: 1,
    tuning: { ...tune, rules: { ...tune.rules, spawnShield: 0 } },
  });
  const b = w.cars[0].body;
  const hp = w.cars[0].hp;
  for (let i = 0; i < 60; i++) w.step([IDLE]);
  const yaw = ((o.yaw ?? 0) * Math.PI) / 180;
  const d = (o.len ?? len) * Math.cos(((o.angle ?? angle) * Math.PI) / 180);
  const lipZ = d / 2;
  // from standing: start 12 m back; else start 14 m before the strip at v0
  const back = d / 2 + BOOST_RAMP.apron + (v0 > 0 ? 14 : 4);
  b.pos = { x: (o.off ?? 0) - Math.sin(yaw) * back, y: b.pos.y, z: -Math.cos(yaw) * back };
  b.q = qYaw(yaw);
  b.vel = { x: Math.sin(yaw) * v0, y: 0, z: Math.cos(yaw) * v0 };
  const cmd = { ...IDLE, throttle: 1, ...o.cmd };
  let phase = 0,
    lip = 0,
    lipAng = 0,
    apex = 0,
    dist = 0,
    side = 0,
    air = 0,
    upMin = 1,
    land = "never",
    pitchLand = 0,
    vLand = 0;
  const path: [number, number][] = [];
  for (let i = 0; i < 60 * 12; i++) {
    w.step([cmd]);
    if (i % 2 === 0 && phase < 3) path.push([b.pos.z, b.pos.y]);
    const down = wheelsDown(b);
    if (phase === 0 && (b.boostT > 0 || b.pos.z > -d / 2)) phase = 1;
    if (phase < 3) upMin = Math.min(upMin, upOf(b.q).y);
    if (phase === 1 && down === 0 && b.pos.z > lipZ - 1.5) {
      phase = 2;
      lip = Math.hypot(b.vel.x, b.vel.y, b.vel.z);
      lipAng = (Math.atan2(b.vel.y, Math.hypot(b.vel.x, b.vel.z)) * 180) / Math.PI;
    }
    if (phase === 2) {
      air += w.dt;
      apex = Math.max(apex, b.pos.y);
      upMin = Math.min(upMin, upOf(b.q).y);
      if (air > 0.2 && (down >= 2 || b.bodyContact)) {
        phase = 3;
        dist = b.pos.z - lipZ;
        side = b.pos.x;
        const u = upOf(b.q).y;
        land = down >= 2 && u > 0.85 ? "wheels" : u < 0 ? "roof" : down ? "tilted" : "body";
        pitchLand = (Math.asin(fwdOf(b.q).y) * 180) / Math.PI;
        vLand = Math.hypot(b.vel.x, b.vel.z);
      }
    }
    if (phase === 3 && i > 60 * 11) break;
  }
  if (phase < 2) land = phase === 0 ? "missed" : "no launch";
  if (phase < 3) ((dist = b.pos.z - lipZ), (side = b.pos.x));
  if (upOf(b.q).y < 0.7) land += " (ends upset)";
  // after the landing: upright and rolling?
  return {
    car,
    v0,
    off: o.off ?? 0,
    yaw: o.yaw ?? 0,
    lip,
    lipAng,
    apex,
    dist,
    side,
    air,
    land,
    upMin,
    pitchLand,
    vLand,
    lost: w.cars[0].alive ? hp - w.cars[0].hp : hp,
    path,
  };
}

if (import.meta.main) {
  const out: Flight[] = [];
  const f1 = (n: number) => n.toFixed(1).padStart(6);
  console.log(`ramp: launch ${launch} m/s, slope ${len} m at ${angle} deg`);
  console.log("car        v0    lip m/s  angle   apex   dist   air s  side  upMin  pitch  vLand  lost  lands");
  const cases: [number, number][] = has("off")
    ? [
        [0.5, 0],
        [1.0, 0],
        [1.5, 0],
        [2.2, 0],
        [0, 10],
        [0, 20],
        [1, -15],
      ]
    : [[0, 0]];
  for (const car of cars)
    for (const [off, yaw] of cases)
      for (const v0 of has("off") ? [12, 25, 40] : speeds) {
        const f = fly(car, v0, { off, yaw });
        out.push(f);
        console.log(
          `${car.padEnd(9)}${f1(v0)}  ${f1(f.lip)} ${f1(f.lipAng)} ${f1(f.apex)} ${f1(f.dist)} ${f1(f.air)} ${f1(f.side)} ${f1(f.upMin)} ${f1(f.pitchLand)} ${f1(f.vLand)} ${f1(f.lost)}  ${f.land}${has("off") ? `  (off ${off} m, yaw ${yaw})` : ""}`,
        );
      }
  const json = arg("json", "");
  if (json) writeFileSync(json, JSON.stringify(out));
}
