// Headless driving test: runs the manoeuvres measured in Rush 2049 (docs/rush-reference.md) on our car model on
// a flat floor and prints ours beside Rush's numbers. `pnpm drive` (MUT="car.grip=1.8" to try a change).
import { applyMut } from "@kindling/core";
import { boostPad, type ArenaDef } from "../src/sim/arena.ts";
import { fwdOf, upOf } from "../src/sim/car.ts";
import { len, dot } from "../src/sim/math.ts";
import { defaultTuning } from "../src/sim/tuning.ts";
import { IDLE, World, type Command } from "../src/sim/world.ts";

const FT = 0.3048;
const T = defaultTuning();
if (process.env.MUT) applyMut(T as unknown as Record<string, unknown>, process.env.MUT);

const FLAT: ArenaDef = {
  name: "flat",
  size: 4000,
  prims: [{ t: "box", p: [0, -1, 0], s: [4000, 2, 4000] }],
  spawns: [{ p: [0, 1.2, -1800], yaw: 0 }],
  weapons: [],
  powerSpots: [[0, -100, 0]],
  powers: [],
};

const JUMP: ArenaDef = {
  ...FLAT,
  prims: [...FLAT.prims, { t: "ramp", p: [0, 0, -1000], w: 20, d: 24, h: 5.5, shape: "kicker" }],
};

function world(arena = FLAT): World {
  return new World({ arena, players: [{ team: 0 }], seed: 1, tuning: T });
}
function run(w: World, cmd: Partial<Command>, secs: number, each?: (w: World) => void): void {
  const n = Math.round(secs / w.dt);
  for (let i = 0; i < n; i++) {
    w.step([{ ...IDLE, ...cmd }]);
    each?.(w);
  }
}
const car = (w: World) => w.cars[0].body;
const speed = (w: World) => len(car(w).vel);
const yawRate = (w: World) => (car(w).w.y * 180) / Math.PI;

const rows: [string, string, string][] = [];
const row = (what: string, ours: number | string, rush: number | string) =>
  rows.push([
    what,
    typeof ours === "number" ? ours.toFixed(2) : ours,
    typeof rush === "number" ? rush.toFixed(2) : rush,
  ]);

// settle
let w = world();
run(w, {}, 1);
// acceleration from rest (Rush stunt arena, stock car: ft/s at 0.5 s steps from a 4 m/s roll)
const rushAccel = [13.4, 36.2, 59.8, 80.1, 95.0, 109.7, 120.4, 130.5, 139.5, 149.3, 157.4, 165.0].map((v) => v * FT);
const ours: number[] = [];
run(w, { throttle: 1 }, 0.3);
for (let i = 0; i < rushAccel.length; i++) {
  ours.push(speed(w));
  run(w, { throttle: 1 }, 0.5);
}
rushAccel.forEach((r, i) => row(`speed after ${(i * 0.5).toFixed(1)} s of gas (m/s)`, ours[i], r));
run(w, { throttle: 1 }, 4);
row("speed after 10 s of gas (m/s)", speed(w), 199 * FT);
run(w, { throttle: 1 }, 20);
row("top speed, flat (m/s)", speed(w), "~70 (not reached)");
// coast
w = world();
run(w, {}, 1);
run(w, { throttle: 1 }, 30);
while (speed(w) > 42.8) run(w, {}, 1 / 60);
const c0 = speed(w);
run(w, {}, 2.25);
row("coast 42.8 m/s, decel over 2.25 s (m/s^2)", (c0 - speed(w)) / 2.25, 1.86);
// braking from 42 m/s
w = world();
run(w, {}, 1);
run(w, { throttle: 1 }, 30);
while (speed(w) > 42) run(w, {}, 1 / 60);
let t = 0;
const z0 = car(w).pos.z;
while (dot(car(w).vel, fwdOf(car(w).q)) > 0.3 && t < 10) {
  run(w, { brake: 1 }, 1 / 60);
  t += 1 / 60;
}
row("brake 42 m/s -> 0, time (s)", t, 1.55);
row("brake 42 m/s -> 0, distance (m)", Math.abs(car(w).pos.z - z0), 32.3);
// steering: yaw rate 1.5 s into a turn at full / half / quarter stick, throttle held (Rush t1-t5 runs)
for (const [v0, stick, rush] of [
  [33.5, 1, 32],
  [43.9, 1, 27],
  [33.5, 0.5, 27],
  [33.5, 0.25, 4],
  [15.5, 1, 43],
] as const) {
  w = world();
  run(w, {}, 1);
  run(w, { throttle: 1 }, 30);
  while (speed(w) > v0) run(w, { brake: 0.3 }, 1 / 60);
  run(w, { throttle: 1, steer: -stick }, 1.5);
  row(`yaw rate 1.5 s into stick ${stick} from ${v0} m/s (deg/s)`, Math.abs(yawRate(w)), rush);
}
// the test arena's kicker at full speed: the flight to the first touch of anything (wheel or body), what touched,
// and the old "range" (to two wheels down: before the flip work it included a roof landing's tumble)
w = world(JUMP);
run(w, {}, 1);
let air = 0,
  apex = 0,
  dist = 0,
  zTake = 0,
  phase = 0,
  vTake = 0,
  touch = "",
  touchAir = 0,
  touchDist = 0;
run(w, { throttle: 1 }, 40, (ww) => {
  const b = car(ww);
  if (phase === 0 && b.airTime > 0.05) {
    phase = 1;
    zTake = b.pos.z;
    vTake = len(b.vel);
  }
  if (phase === 1) {
    air += ww.dt;
    apex = Math.max(apex, b.pos.y);
    dist = b.pos.z - zTake;
    const down = b.wheels.filter((x) => x.contact).length;
    if (!touch && (down > 0 || b.bodyContact)) {
      const u = upOf(b.q).y;
      touch = u > 0.9 && down >= 2 ? "wheels" : u < 0 ? "roof" : "nose / side";
      [touchAir, touchDist] = [air, dist];
    }
    if (down >= 2) phase = 2;
  }
});
row(`kicker at ${vTake.toFixed(0)} m/s: flight to first touch (s)`, touchAir, "-");
row("kicker: apex (m), first touch at (m), lands on", `${apex.toFixed(1)}, ${touchDist.toFixed(0)}, ${touch}`, "-");
row("kicker: to two wheels down (s, m)", `${air.toFixed(2)}, ${dist.toFixed(0)}`, "-");
row("gravity in the air (m/s^2)", T.sim.gravity, 38.8 * FT);
// an arrow strip (boost pad) 14 m long, the length Rush's measured gains imply, crossed flat out (as in the s1 run)
for (const [v0, rush] of [
  [126 * FT, 167 * FT],
  [169 * FT, 201 * FT],
] as const) {
  w = world({ ...FLAT, prims: [...FLAT.prims, boostPad(0, -1700, 0, 12, 14)] });
  run(w, {}, 1);
  car(w).pos = { ...car(w).pos, z: -1720 };
  car(w).vel = { x: 0, y: 0, z: v0 };
  let on = false;
  while (!on || car(w).boostT > 0) {
    run(w, { throttle: 1 }, 1 / 60);
    on ||= car(w).boostT > 0;
  }
  row(`arrow strip from ${v0.toFixed(1)} m/s (m/s as it ends)`, car(w).vel.z, rush);
}
// brake-turns: brake + stick from a straight run (Rush bt1-bt8 runs: yaw when the car stops; our pivot is off here,
// Rush has none)
const yawOf = (w: World) => Math.atan2(fwdOf(car(w).q).x, fwdOf(car(w).q).z);
for (const [v0, stick, rush] of [
  [19.7, 1, 28],
  [26.6, 1, 71],
  [31.8, 0.5, 132],
  [39.4, 1, 182],
  [46.5, 0.3, 173],
  [46.3, 0.5, 204],
] as const) {
  const pivotSpeed = T.car.pivotSpeed;
  T.car.pivotSpeed = 1e-3;
  w = world();
  run(w, {}, 1);
  run(w, { throttle: 1 }, 30);
  while (speed(w) > v0) run(w, { brake: 0.3 }, 1 / 60);
  let yaw = 0,
    last = yawOf(w),
    t = 0;
  while (speed(w) > 0.5 && t < 4) {
    run(w, { brake: 1, steer: -stick }, 1 / 60);
    t += 1 / 60;
    yaw += Math.atan2(Math.sin(yawOf(w) - last), Math.cos(yawOf(w) - last));
    last = yawOf(w);
  }
  T.car.pivotSpeed = pivotSpeed;
  row(`brake + stick ${stick} from ${v0} m/s: yaw at the stop (deg)`, Math.abs((yaw * 180) / Math.PI), rush);
}

const wid = Math.max(...rows.map((r) => r[0].length));
console.log(`${"".padEnd(wid)}  ${"ours".padStart(10)}  rush`);
for (const [a, b, c] of rows) console.log(`${a.padEnd(wid)}  ${b.padStart(10)}  ${c}`);
