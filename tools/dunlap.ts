// The Dungeon's racing lines driven without the brake: a driver follows each line with every
// car, the best of a few steering styles and speeds (can it be held, not how good a driver is; "flat" = the
// throttle never lifted). Prints per line how many cars
// hold it clean, the mean and lowest speed, and where the others knock (over 1.5 m/s lost in a tick on a contact).
// Usage: node --experimental-transform-types tools/dunlap.ts [--v] [--only=text] [--defs=src/sim/arenas/<module>.ts]
import { BATTLE_ARENAS } from "../src/sim/arenas/battle.ts";
import { fwdOf } from "../src/sim/car.ts";
import { CAR_IDS } from "../src/sim/cars.ts";
import { qYaw } from "../src/sim/math.ts";
import { defaultTuning } from "../src/sim/tuning.ts";
import { IDLE, World } from "../src/sim/world.ts";

const opt = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
const verbose = process.argv.includes("--v");
const defs = opt("defs");
const only = opt("only") ?? "";
const def = (defs ? (await import(new URL(defs, `file://${process.cwd()}/`).href)).BATTLE_ARENAS : BATTLE_ARENAS)
  .dungeon;

type P = [number, number];
type Line = { name: string; pts: P[]; loop: boolean };
/** Straights at z = +-r joined by half circles round x = +-c. */
const oval = (c: number, r: number): P[] =>
  Array.from({ length: 50 }, (_, i) => {
    const t = ((i % 25) / 24) * Math.PI;
    const s = i < 25 ? 1 : -1;
    return [s * (c + Math.sin(t) * r), s * Math.cos(t) * r];
  });
const rev = (l: P[]) => l.slice().reverse();
// prettier-ignore
const LINES: Line[] = [
  { name: "main loop", pts: oval(21, 43), loop: true },
  { name: "main loop, other way", pts: rev(oval(21, 43)), loop: true },
  { name: "south lip lane east", pts: [[-60, -17], [-34, -17], [-20, -13], [0, -12.5], [16, -13], [30, -17], [44, -13], [62, -12]], loop: false },
  { name: "south lip lane west", pts: [[62, -12], [44, -13], [30, -17], [16, -13], [0, -12.5], [-20, -13], [-34, -17], [-60, -17]], loop: false },
  { name: "north lip lane west", pts: [[60, 17], [34, 17], [16, 13], [0, 12.5], [-16, 13], [-34, 17], [-60, 17]], loop: false },
  { name: "bridge north", pts: [[0, -54], [0, -30], [0, 0], [0, 34], [4, 48]], loop: false },
  { name: "bridge south", pts: [[0, 54], [0, 30], [0, 0], [0, -34], [4, -48]], loop: false },
  { name: "west ramp, round the gallery, down", pts: [[-75, -48], [-75, -30], [-72, 20], [-68, 38], [-54, 50], [-40, 52], [40, 52], [54, 50], [68, 38], [73, 20], [74, -20], [72, -42], [58, -51]], loop: false },
];
/** Steering styles, each at a speed the throttle is eased at (99: never lifted). */
const HANDS = [99, 40, 37, 34, 31, 28, 25].flatMap((cap) =>
  [1.5, 3].flatMap((gain) => [0.2, 0.35].map((ahead) => ({ cap, gain, ahead }))),
);
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

function drive(L: Line, car: string, H: (typeof HANDS)[number]) {
  const w = new World({ arena: def, players: [{ team: 0, car }], seed: 1, tuning: defaultTuning() });
  const b = w.cars[0].body;
  const n = L.pts.length;
  const at = (i: number) => L.pts[L.loop ? i % n : Math.min(i, n - 1)];
  const [p0, p1] = L.pts;
  const yaw = Math.atan2(p1[0] - p0[0], p1[1] - p0[1]);
  b.pos = { x: p0[0], y: 1, z: p0[1] };
  b.q = qYaw(yaw);
  b.vel = { x: Math.sin(yaw) * 18, y: 0, z: Math.cos(yaw) * 18 };
  const goal = L.loop ? n * 2 : n;
  const knocks: string[] = [];
  let k = 1,
    t = 0,
    dist = 0,
    low = 99,
    last = 18,
    end = "";
  while (k < goal && !end) {
    // the line's segment the car is on, then a point some way down it
    while (k < goal) {
      const [ax, az] = at(k - 1),
        [bx, bz] = at(k);
      const ux = bx - ax,
        uz = bz - az;
      if ((b.pos.x - bx) * ux + (b.pos.z - bz) * uz < 0) break;
      k++;
    }
    let left = 8 + last * H.ahead;
    let [cx, cz] = [b.pos.x, b.pos.z];
    for (let i = k; i < k + 40; i++) {
      const [qx, qz] = at(i);
      const d = Math.hypot(qx - cx, qz - cz);
      if (d >= left) {
        cx += ((qx - cx) / d) * left;
        cz += ((qz - cz) / d) * left;
        break;
      }
      left -= d;
      [cx, cz] = [qx, qz];
    }
    const f = fwdOf(b.q);
    const e = wrap(Math.atan2(cx - b.pos.x, cz - b.pos.z) - Math.atan2(f.x, f.z));
    w.step([{ ...IDLE, throttle: last < H.cap ? 1 : 0, steer: Math.max(-1, Math.min(1, -e * H.gain)) }]);
    t += 1 / 60;
    const v = Math.hypot(b.vel.x, b.vel.z);
    dist += v / 60;
    if (t > 1) low = Math.min(low, v);
    if (last - v > 1.5 && b.bodyContact)
      knocks.push(`${b.pos.x.toFixed(0)},${b.pos.y.toFixed(0)},${b.pos.z.toFixed(0)} -${(last - v).toFixed(0)}`);
    last = v;
    if (!w.cars[0].alive) end = `fell at ${b.pos.x.toFixed(0)},${b.pos.z.toFixed(0)}`;
    else if (t > 30 || knocks.length > 4) end = "gave up";
  }
  return { t, mean: dist / t, low, knocks, end, score: (end ? 1000 : 0) + knocks.length * 50 - dist / t, H };
}

for (const L of LINES.filter((l) => l.name.includes(only))) {
  const best = CAR_IDS.map((car) => ({
    car,
    ...HANDS.map((H) => drive(L, car, H)).reduce((a, r) => (r.score < a.score ? r : a)),
  }));
  const ok = best.filter((r) => !r.end && !r.knocks.length);
  const mean = ok.reduce((s, r) => s + r.mean, 0) / (ok.length || 1);
  const low = Math.min(...ok.map((r) => r.low));
  console.log(
    `${L.name}: ${ok.length} / ${best.length} clean, ${ok.filter((r) => r.H.cap === 99).length} flat` +
      (ok.length ? `, mean ${mean.toFixed(1)} m/s, lowest ${low.toFixed(1)}` : ""),
  );
  for (const r of best)
    if (verbose || r.end || r.knocks.length)
      console.log(
        `   ${r.car.padEnd(12)} ${r.mean.toFixed(1)} m/s, low ${r.low.toFixed(1)}  ${r.knocks.slice(0, 4).join("  ")}  ${r.end}  (cap ${r.H.cap})`,
      );
}
