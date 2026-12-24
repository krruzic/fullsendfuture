// Flip matrix: scripted situations that can roll a car over (hard cornering, brake-turns, drifts, kerbs, ramp
// edges, kicker landings, car hits, blasts, the sonic, wall rides), run on every car on a flat test floor. Prints
// per scenario how many cars rolled over (went past 90 deg), wrecked, landed on the nose / roof, and how long it took
// to get back on the wheels. `node --experimental-transform-types tools/flips.ts [car,car] [--mut="car.x=1"]`.
// The tests (test/physics.ts) run a subset.
import { pathToFileURL } from "node:url";
import { applyMut } from "@kindling/core";
import type { ArenaDef } from "../src/sim/arena.ts";
import { CAR_IDS } from "../src/sim/cars.ts";
import { upOf, wheelsDown } from "../src/sim/car.ts";
import { qAxisAngle, qMul, qYaw, v3 } from "../src/sim/math.ts";
import { defaultTuning, type Tuning } from "../src/sim/tuning.ts";
import { IDLE, World, type Command } from "../src/sim/world.ts";

/** The floor: a kicker (z 0, aimed +z), a kerb strip (x 60), a low wedge (x -60), a wall (x 150). */
export const FLIP_FLOOR: ArenaDef = {
  name: "flips",
  size: 1200,
  prims: [
    { t: "box", p: [0, -1, 0], s: [1200, 2, 1200] },
    { t: "ramp", p: [0, 0, 0], w: 20, d: 24, h: 5.5, shape: "kicker" },
    { t: "box", p: [60, 0.12, 0], s: [1, 0.24, 300] },
    { t: "ramp", p: [-60, 0, 0], w: 40, d: 8, h: 1.4 },
    { t: "box", p: [150, 5, 0], s: [4, 10, 600] },
  ],
  spawns: [
    { p: [0, 1.2, -400], yaw: 0 },
    { p: [20, 1.2, -400], yaw: 0 },
  ],
  weapons: [],
  powerSpots: [[0, -100, 0]],
  powers: [],
};

type Cmd = Partial<Command>;
interface Scenario {
  /** Place the car(s): pos, heading (deg), speed; a second car if `other`. */
  at: { p: [number, number, number]; yaw: number; v: number; roll?: number };
  other?: { p: [number, number, number]; yaw: number; v: number };
  /** Inputs by time for the test car (and the other car). */
  script: (t: number) => Cmd;
  otherScript?: (t: number) => Cmd;
  /** Something done once at time `at` (a blast...). */
  event?: { t: number; run: (w: World) => void };
  secs: number;
  /** Driving on its own (counts toward "driving flips"), or a hit (weapons / cars may flip you). */
  hit?: boolean;
}

const hold = (c: Cmd) => () => c;
export const SCENARIOS: Record<string, Scenario> = {
  "corner 30": { at: { p: [0, 0, -400], yaw: 0, v: 30 }, script: hold({ throttle: 1, steer: 1 }), secs: 3 },
  "corner 45": { at: { p: [0, 0, -400], yaw: 0, v: 45 }, script: hold({ throttle: 1, steer: 1 }), secs: 3 },
  "corner 60": { at: { p: [0, 0, -400], yaw: 0, v: 60 }, script: hold({ throttle: 1, steer: 1 }), secs: 3 },
  "slalom 45": {
    at: { p: [0, 0, -400], yaw: 0, v: 45 },
    script: (t) => ({ throttle: 1, steer: Math.sin(t * 5) > 0 ? 1 : -1 }),
    secs: 4,
  },
  "brake-turn 40": { at: { p: [0, 0, -400], yaw: 0, v: 40 }, script: hold({ brake: 1, steer: 1 }), secs: 3 },
  "brake-turn 55": { at: { p: [0, 0, -400], yaw: 0, v: 55 }, script: hold({ brake: 1, steer: 1 }), secs: 3.5 },
  "drift 35": {
    at: { p: [0, 0, -400], yaw: 0, v: 35 },
    script: (t) => (t < 0.4 ? { brake: 1, steer: -1 } : { throttle: 1, steer: -1 }),
    secs: 3,
  },
  "slide 30": {
    at: { p: [0, 0, -400], yaw: 0, v: 30 },
    script: (t) => (t < 0.8 ? { throttle: 1, steer: 1, handbrake: true } : { throttle: 1, steer: -0.6 }),
    secs: 3,
  },
  "kerb 35 @30": { at: { p: [30, 0, -60], yaw: 30, v: 35 }, script: hold({ throttle: 1 }), secs: 3 },
  "kerb 45 turning": {
    at: { p: [35, 0, -60], yaw: 40, v: 45 },
    script: hold({ throttle: 1, steer: -1 }),
    secs: 3,
  },
  "wedge 35 @45": { at: { p: [-30, 0, -40], yaw: -45, v: 35 }, script: hold({ throttle: 1 }), secs: 3 },
  "wedge 50 side": { at: { p: [-20, 0, 2], yaw: -80, v: 50 }, script: hold({ throttle: 1 }), secs: 3 },
  "kicker 25": { at: { p: [0, 0, -60], yaw: 0, v: 25 }, script: hold({ throttle: 1 }), secs: 6 },
  "kicker 40": { at: { p: [0, 0, -60], yaw: 0, v: 40 }, script: hold({ throttle: 1 }), secs: 8 },
  "kicker 55": { at: { p: [0, 0, -80], yaw: 0, v: 55 }, script: hold({ throttle: 1 }), secs: 9 },
  "kicker 40 steer": {
    at: { p: [0, 0, -60], yaw: 0, v: 40 },
    script: (t) => ({ throttle: 1, steer: t > 1.3 ? 1 : 0 }),
    secs: 8,
  },
  "kicker 40 off-line": { at: { p: [-9, 0, -60], yaw: 8, v: 40 }, script: hold({ throttle: 1 }), secs: 8 },
  "kicker 40 @25": { at: { p: [16, 0, -40], yaw: -25, v: 40 }, script: hold({ throttle: 1 }), secs: 8 },
  "kicker 40 lift-off": {
    at: { p: [0, 0, -60], yaw: 0, v: 40 },
    script: (t) => (t < 1.3 ? { throttle: 1 } : { brake: 1 }),
    secs: 8,
  },
  "wall 40 @15": {
    at: { p: [120, 0, -100], yaw: 15, v: 40 },
    script: hold({ throttle: 1, steer: 0.4 }),
    secs: 3,
  },
  "wall 55 @30": { at: { p: [110, 0, -100], yaw: 30, v: 55 }, script: hold({ throttle: 1 }), secs: 3 },
  "roof, hands off": { at: { p: [0, 0, -300], yaw: 0, v: 0, roll: 180 }, script: hold({}), secs: 4, hit: true },
  "roof, steer": { at: { p: [0, 0, -300], yaw: 0, v: 0, roll: 180 }, script: hold({ steer: 1 }), secs: 4, hit: true },
  "side, gas": { at: { p: [0, 0, -300], yaw: 0, v: 0, roll: 95 }, script: hold({ throttle: 1 }), secs: 4, hit: true },
  "t-bone 30": {
    at: { p: [0, 0, -300], yaw: 0, v: 12 },
    other: { p: [-40, 0, -292], yaw: 90, v: 32 },
    script: hold({ throttle: 0.4 }),
    otherScript: hold({ throttle: 1 }),
    secs: 4,
    hit: true,
  },
  "rocket side": {
    at: { p: [0, 0, -300], yaw: 0, v: 20 },
    script: hold({ throttle: 1 }),
    event: { t: 0.5, run: (w) => blastBeside(w, 2.5) },
    secs: 4,
    hit: true,
  },
  "rocket under": {
    at: { p: [0, 0, -300], yaw: 0, v: 20 },
    script: hold({ throttle: 1 }),
    event: { t: 0.5, run: (w) => blastBeside(w, 0.6) },
    secs: 4,
    hit: true,
  },
  sonic: {
    at: { p: [0, 0, -300], yaw: 0, v: 15 },
    other: { p: [8, 0, -310], yaw: 0, v: 15 },
    script: hold({ throttle: 1 }),
    otherScript: (t) => ({ throttle: 1, fire: t > 0.3 && t < 0.4 }),
    event: {
      t: 0,
      run: (w) => {
        w.cars[1].weapon = "sonic";
        w.cars[1].ammo = 3;
      },
    },
    secs: 4,
    hit: true,
  },
  // the sonic beside a parked car (the moving pair above mostly outruns the slower, travelling wave since 1.1 s grow)
  "sonic parked": {
    at: { p: [0, 0, -300], yaw: 0, v: 0 },
    other: { p: [8, 0, -306], yaw: 0, v: 0 },
    script: hold({}),
    otherScript: (t) => ({ fire: t > 0.3 && t < 0.4 }),
    event: {
      t: 0,
      run: (w) => {
        w.cars[1].weapon = "sonic";
        w.cars[1].ammo = 3;
      },
    },
    secs: 4,
    hit: true,
  },
};

/** A rocket's blast beside the car's left side, `off` m from its centre, at wheel height. */
function blastBeside(w: World, off: number): void {
  const b = w.cars[0].body;
  const l = { x: 1, y: 0, z: 0 };
  const W = w.T.weapons.rocket;
  const p = v3(b.pos.x + l.x * off, b.pos.y - 0.3, b.pos.z);
  w.explode(p, W.radius, 0, 0, 1, "rocket");
}

export interface FlipResult {
  /** Went past 90 deg (up.y < 0) at some point. */
  rolled: boolean;
  /** Up axis below 45 deg off vertical at some point (a near roll). */
  tipped: boolean;
  wrecked: boolean;
  /** Touched down (from >0.6 s of air) on the nose / roof / side: body before two wheels, or up.y < 0.7. */
  badLanding: boolean;
  landings: number;
  /** Seconds from the first roll-over to standing on 3+ wheels upright again (-1: not back by the end). */
  rightT: number;
  maxAir: number;
}

export function place(
  w: World,
  i: number,
  a: { p: [number, number, number]; yaw: number; v: number; roll?: number },
): void {
  const b = w.cars[i].body;
  const y = (a.yaw * Math.PI) / 180;
  b.pos = v3(a.p[0], a.roll ? 1.6 : 1.0, a.p[2]);
  b.q = a.roll ? qMul(qYaw(y), qAxisAngle(v3(0, 0, 1), (a.roll * Math.PI) / 180)) : qYaw(y);
  b.vel = v3(Math.sin(y) * a.v, 0, Math.cos(y) * a.v);
  b.w = v3(0, 0, 0);
}

export function runFlip(name: string, car: string, T: Tuning = defaultTuning()): FlipResult {
  const sc = SCENARIOS[name];
  const players = sc.other
    ? [
        { team: 0, car },
        { team: 1, car: "interceptor" },
      ]
    : [{ team: 0, car }];
  const w = new World({ arena: FLIP_FLOOR, players, seed: 1, tuning: T });
  for (const c of w.cars) c.safeUntil = 0;
  // settle on the wheels, then place at speed
  for (let i = 0; i < 30; i++) w.step(w.cars.map(() => IDLE));
  place(w, 0, sc.at);
  if (sc.other) place(w, 1, sc.other);
  const r: FlipResult = {
    rolled: false,
    tipped: false,
    wrecked: false,
    badLanding: false,
    landings: 0,
    rightT: -1,
    maxAir: 0,
  };
  let t = 0,
    rolledAt = -1,
    air = 0,
    done = false;
  const n = Math.round((sc.secs + 4) / w.dt);
  for (let k = 0; k < n && !done; k++) {
    if (sc.event && Math.abs(t - sc.event.t) < w.dt / 2) sc.event.run(w);
    const inScript = t < sc.secs;
    const cmds: Command[] = [{ ...IDLE, ...(inScript ? sc.script(t) : {}) }];
    if (sc.other) cmds.push({ ...IDLE, ...(inScript && sc.otherScript ? sc.otherScript(t) : {}) });
    const wasAir = air;
    w.step(cmds);
    t += w.dt;
    for (const e of w.events) if (e.type === "kill" && e.victim === 0) ((r.wrecked = true), (done = true));
    const b = w.cars[0].body;
    const up = upOf(b.q);
    const down = wheelsDown(b);
    air = down === 0 && !b.bodyContact ? air + w.dt : 0;
    r.maxAir = Math.max(r.maxAir, air);
    if (wasAir > 0.6 && air === 0) {
      r.landings++;
      if (up.y < 0.8 || (b.bodyContact && down < 2)) r.badLanding = true;
    }
    if (up.y < 0.7071) r.tipped = true;
    if (up.y < 0 && !r.rolled) [r.rolled, rolledAt] = [true, t];
    if (r.rolled && r.rightT < 0 && up.y > 0.8 && down >= 3) r.rightT = t - rolledAt;
  }
  return r;
}

export interface MatrixRow {
  name: string;
  hit: boolean;
  cars: number;
  rolled: number;
  tipped: number;
  wrecked: number;
  bad: number;
  landings: number;
  rightMean: number;
  notRighted: number;
}

export function flipMatrix(cars: readonly string[] = CAR_IDS, T?: () => Tuning, names = Object.keys(SCENARIOS)) {
  const rows: MatrixRow[] = [];
  for (const name of names) {
    const row: MatrixRow = {
      name,
      hit: !!SCENARIOS[name].hit,
      cars: 0,
      rolled: 0,
      tipped: 0,
      wrecked: 0,
      bad: 0,
      landings: 0,
      rightMean: 0,
      notRighted: 0,
    };
    let rightSum = 0,
      rightN = 0;
    for (const car of cars) {
      const r = runFlip(name, car, T?.());
      row.cars++;
      row.rolled += +r.rolled;
      row.tipped += +r.tipped;
      row.wrecked += +r.wrecked;
      row.bad += +r.badLanding;
      row.landings += r.landings;
      if (r.rolled && !r.wrecked) {
        if (r.rightT >= 0) ((rightSum += r.rightT), rightN++);
        else row.notRighted++;
      }
    }
    row.rightMean = rightN ? rightSum / rightN : 0;
    rows.push(row);
  }
  return rows;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  const mut = args.find((a) => a.startsWith("--mut="))?.slice(6);
  const only = args.find((a) => !a.startsWith("--"));
  const cars = only ? only.split(",") : CAR_IDS;
  const make = () => {
    const T = defaultTuning();
    if (mut) applyMut(T as unknown as Record<string, unknown>, mut);
    return T;
  };
  const rows = flipMatrix(cars, make);
  const pad = Math.max(...rows.map((r) => r.name.length));
  console.log(`${"scenario".padEnd(pad)}  rolled  tipped  wrecked  bad landings  righting (s)`);
  let drv = 0,
    drvN = 0;
  for (const r of rows) {
    if (!r.hit) ((drv += r.rolled), (drvN += r.cars));
    console.log(
      `${r.name.padEnd(pad)}  ${`${r.rolled}/${r.cars}`.padStart(6)}  ${String(r.tipped).padStart(6)}  ${String(r.wrecked).padStart(7)}  ${`${r.bad}/${r.landings}`.padStart(12)}  ${r.rightMean ? r.rightMean.toFixed(2) : "-"}${r.notRighted ? ` (${r.notRighted} never)` : ""}`,
    );
  }
  console.log(`driving roll-overs: ${drv}/${drvN}`);
}
