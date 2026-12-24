// Balance audit (docs/decisions.md "Parts and car profiles"): drives a car with parts through short scripted runs on
// a flat floor and prints what each option really does: 0-20 / 0-30 m/s, speed after 8 s, braking from 30, cornering
// at 25 m/s, a brake-turn 180 from 25, cornering on ice, a kicker without / with wings, plus the battle numbers
// (hp, mass, knockback taken, crash damage dealt / taken against the stock car at 20 m/s, wheel-loss hit).
//   node --experimental-transform-types tools/balance.ts parts            the base car with each part option
//   node --experimental-transform-types tools/balance.ts cars [parts]     every car (stock parts, or a parts key)
//   node --experimental-transform-types tools/balance.ts matrix           every car x a few loadouts (JSON in runs/)
//   node --experimental-transform-types tools/balance.ts pareto           which part options dominate another
//   node --experimental-transform-types tools/balance.ts bars             the car select's bars (1-10) per car / part
import { mkdirSync, writeFileSync } from "node:fs";
import { applyMut } from "@kindling/core";
import { Surface } from "../src/sim/collide.ts";
import type { ArenaDef } from "../src/sim/arena.ts";
import { fwdOf } from "../src/sim/car.ts";
import { CAR_DEFS, CAR_IDS, carTuning } from "../src/sim/cars.ts";
import { len, scale } from "../src/sim/math.ts";
import { PARTS, PART_SLOTS, STOCK_PARTS, carStats, parseParts, type Parts, type Stats } from "../src/sim/parts.ts";
import { crashShares, knockScale, wheelLossHit } from "../src/sim/stats.ts";
import { defaultTuning } from "../src/sim/tuning.ts";
import { IDLE, World, type Command } from "../src/sim/world.ts";

const T = defaultTuning();
if (process.env.MUT) applyMut(T as unknown as Record<string, unknown>, process.env.MUT);
// manual boxes are measured shifting by themselves like the autos (their numbers without the driver's shifting)
for (const p of PARTS.trans) delete p.add?.manual;
const floor = (surf?: Surface): ArenaDef => ({
  name: "flat",
  size: 700,
  prims: [{ t: "box", p: [0, -1, 0], s: [700, 2, 700], ...(surf !== undefined ? { surf } : {}) }],
  spawns: [{ p: [0, 1.2, -320], yaw: 0 }],
  weapons: [],
  powerSpots: [[0, -100, 0]],
  powers: [],
});
const FLAT = floor();
const ICE = floor(Surface.Ice);
const JUMP: ArenaDef = {
  ...FLAT,
  prims: [...FLAT.prims, { t: "ramp", p: [0, 0, -240], w: 20, d: 12, h: 2.6, shape: "kicker" }],
};

export interface Row {
  car: string;
  parts: string;
  t3050: number;
  t30: number;
  v8: number;
  v16: number;
  brake30: number;
  corner: number;
  bt180: number;
  ice: number;
  jump: number;
  glide: number;
  hp: number;
  mass: number;
  knock: number;
  dealt: number;
  taken: number;
  wheelHit: number;
}

function world(arena: ArenaDef, car: string, parts: Parts): World {
  return new World({ arena, players: [{ team: 0, car, parts }], seed: 1, tuning: T });
}
const run = (w: World, cmd: Partial<Command>, secs: number, each?: () => boolean | void) => {
  for (let i = 0; i < Math.round(secs / w.dt); i++) {
    w.step([{ ...IDLE, ...cmd }]);
    if (each?.()) return;
  }
};
/** A settled car rolling straight at v0. */
function rolling(arena: ArenaDef, car: string, parts: Parts, v0: number): World {
  const w = world(arena, car, parts);
  run(w, {}, 0.6);
  const b = w.cars[0].body;
  b.vel = scale(fwdOf(b.q), v0);
  run(w, { throttle: 0.4 }, 0.15);
  return w;
}
const heading = (w: World) => {
  const f = fwdOf(w.cars[0].body.q);
  return Math.atan2(f.x, f.z);
};

export function measure(car: string, parts: Parts): Row {
  const b = (w: World) => w.cars[0].body;
  // acceleration
  let w = world(FLAT, car, parts);
  run(w, {}, 0.6);
  let t = 0,
    t3050 = 0,
    t50 = 0,
    t30 = 0;
  run(w, { throttle: 1 }, 8, () => {
    t += w.dt;
    const v = len(b(w).vel);
    if (!t3050 && v >= 30) t3050 = t;
    if (!t50 && v >= 50) t50 = t;
    if (!t30 && v >= 30) t30 = t;
  });
  const v8 = len(b(w).vel);
  run(w, { throttle: 1 }, 8);
  const v16 = len(b(w).vel);
  // braking from 30
  w = rolling(FLAT, car, parts, 30);
  const z0 = b(w).pos.z;
  run(w, { brake: 1 }, 3, () => len(b(w).vel) < 0.3);
  const brake30 = b(w).pos.z - z0;
  // cornering: the path's turn rate x speed over the second second at full lock on the gas (lateral m/s^2)
  const corner = (arena: ArenaDef, v0: number) => {
    const w = rolling(arena, car, parts, v0);
    const dir = () => Math.atan2(b(w).vel.x, b(w).vel.z);
    run(w, { throttle: 1, steer: -1 }, 1);
    let turned = 0,
      last = dir(),
      v = 0;
    run(w, { throttle: 1, steer: -1 }, 1, () => {
      const d = dir();
      turned += Math.atan2(Math.sin(d - last), Math.cos(d - last));
      last = d;
      v += len(b(w).vel) * w.dt;
    });
    return Math.abs(turned) * v;
  };
  // brake-turn 180 from 25 m/s
  w = rolling(FLAT, car, parts, 25);
  let yaw = 0,
    last = heading(w),
    bt180 = 0;
  run(w, { brake: 1, steer: -1 }, 4, () => {
    bt180 += w.dt;
    const h = heading(w);
    yaw += Math.atan2(Math.sin(h - last), Math.cos(h - last));
    last = h;
    return Math.abs(yaw) >= Math.PI;
  });
  // a 2.6 m kicker taken at 32 m/s with the gas held: range to the first wheel down
  const jump = () => {
    const w = world(JUMP, car, parts);
    run(w, {}, 0.6);
    b(w).pos = { ...b(w).pos, z: -262 };
    b(w).vel = scale(fwdOf(b(w).q), 32);
    let zTake = 0,
      flying = false,
      range = 0;
    run(w, { throttle: 1 }, 12, () => {
      const c = b(w);
      if (!flying && c.airTime > 0.05) [flying, zTake] = [true, c.pos.z];
      if (flying && c.wheels.some((x) => x.contact)) {
        range = c.pos.z - zTake;
        return true;
      }
    });
    return range;
  };
  // wings: let go 20 m up at 32 m/s, wings open, stick centred: range to the floor
  const glide = () => {
    const w = world(FLAT, car, parts);
    run(w, {}, 0.6);
    const z0 = b(w).pos.z;
    b(w).pos = { ...b(w).pos, y: b(w).pos.y + 20 };
    b(w).vel = scale(fwdOf(b(w).q), 32);
    let range = 0;
    run(w, { wings: true }, 12, () => {
      if (b(w).wheels.some((x) => x.contact)) {
        range = b(w).pos.z - z0;
        return true;
      }
    });
    return range;
  };
  const CT = carTuning(T, car, parts);
  const base = carTuning(T, "base");
  const sh = crashShares(T, CT, base);
  const crash = T.rules.carDamage * (20 - T.rules.carDamageMin);
  return {
    car,
    parts: PART_SLOTS.map((s) => parts[s]).join("."),
    t3050: t50 - t3050,
    t30,
    v8,
    v16,
    brake30,
    corner: corner(FLAT, 25),
    bt180,
    ice: corner(ICE, 15),
    jump: jump(),
    glide: glide(),
    hp: CT.car.hp,
    mass: CT.car.mass,
    knock: knockScale(T, CT),
    dealt: crash * sh.dealt,
    taken: crash * T.rules.carDamageAggressor * sh.taken,
    wheelHit: wheelLossHit(T, CT),
  };
}

const COLS: [keyof Row, string, number][] = [
  ["t3050", "30-50 s", 2],
  ["t30", "0-30 s", 2],
  ["v8", "v@8s", 1],
  ["v16", "v@16s", 1],
  ["brake30", "brk30 m", 1],
  ["corner", "lat m/s2", 1],
  ["bt180", "180 s", 2],
  ["ice", "ice lat", 2],
  ["jump", "jump m", 1],
  ["glide", "wings m", 1],
  ["hp", "hp", 0],
  ["mass", "kg", 0],
  ["knock", "knock x", 2],
  ["dealt", "ram dealt", 1],
  ["taken", "ram taken", 1],
  ["wheelHit", "wheel hit", 0],
];
export function table(rows: Row[], label: (r: Row) => string): string {
  const lw = Math.max(...rows.map((r) => label(r).length), 4);
  const head = "".padEnd(lw) + COLS.map(([, h]) => h.padStart(10)).join("");
  return [
    head,
    ...rows.map((r) => label(r).padEnd(lw) + COLS.map(([k, , d]) => (r[k] as number).toFixed(d).padStart(10)).join("")),
  ].join("\n");
}

/** Better-is-higher axis values for the dominance check. */
const AXES: [keyof Row, number][] = [
  ["t30", -1],
  ["t3050", -1],
  ["v8", 1],
  ["v16", 1],
  ["brake30", -1],
  ["corner", 1],
  ["bt180", -1],
  ["ice", 1],
  ["jump", 1],
  ["glide", 1],
  ["hp", 1],
  ["knock", -1],
  ["dealt", 1],
  ["taken", -1],
  ["wheelHit", 1],
];
/** a dominates b: at least as good everywhere (within eps) and better somewhere. */
export function dominates(a: Row, b: Row, eps = 0.005): boolean {
  let better = false;
  for (const [k, s] of AXES) {
    const x = (a[k] as number) * s,
      y = (b[k] as number) * s;
    const tol = eps * Math.max(Math.abs(x), Math.abs(y), 1e-9);
    if (x < y - tol) return false;
    if (x > y + tol) better = true;
  }
  return better;
}

const mode = process.argv[1]?.endsWith("balance.ts") ? (process.argv[2] ?? "parts") : "";
if (mode === "parts" || mode === "pareto") {
  const out: string[] = [];
  for (const slot of PART_SLOTS) {
    const rows = PARTS[slot].map((p) => measure("base", { ...STOCK_PARTS, [slot]: p.id }));
    if (mode === "parts")
      out.push(`${slot.toUpperCase()}\n${table(rows, (r) => r.parts.split(".")[PART_SLOTS.indexOf(slot)])}`);
    for (const a of rows)
      for (const b of rows) if (a !== b && dominates(a, b)) out.push(`${slot}: ${a.parts} dominates ${b.parts}`);
  }
  console.log(out.join("\n\n"));
} else if (mode === "cars") {
  const parts = parseParts(process.argv[3]);
  const rows = ["base", ...CAR_IDS].map((c) => measure(c, parts));
  console.log(table(rows, (r) => r.car));
  for (const a of rows)
    for (const b of rows) if (a !== b && dominates(a, b)) console.log(`${a.car} dominates ${b.car}`);
} else if (mode === "bars") {
  const all = CAR_DEFS.map((c) => ({ ...T.car, ...c.tune }));
  const f = (st: Stats) =>
    Object.values(st)
      .map((v) => String(Math.max(1, Math.round(v * 10))).padStart(4))
      .join("");
  console.log(`${"".padEnd(18)} SPD ACC HND ARM WGT`);
  for (const c of CAR_DEFS) console.log(c.id.padEnd(18) + f(carStats({ ...T.car, ...c.tune }, STOCK_PARTS, all)));
  for (const slot of PART_SLOTS)
    for (const p of PARTS[slot])
      console.log(`${slot} ${p.id}`.padEnd(18) + f(carStats(T.car, { ...STOCK_PARTS, [slot]: p.id }, all)));
} else if (mode === "matrix") {
  const loadouts = process.argv.slice(3).length
    ? process.argv.slice(3)
    : [
        "stock.auto.stock.stock",
        "v10.autopro.proslicks.light",
        "t500.manualpro.offroad.heavy",
        "v6.autosport.slicks.standard",
      ];
  const rows: Row[] = [];
  for (const c of CAR_IDS) for (const l of loadouts) rows.push(measure(c, parseParts(l)));
  console.log(table(rows, (r) => `${r.car} ${r.parts}`));
  mkdirSync("runs/balance", { recursive: true });
  writeFileSync("runs/balance/matrix.json", JSON.stringify(rows, null, 1));
}
