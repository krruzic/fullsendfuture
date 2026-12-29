// Speed kept over the lip of Tundra's river and on its ice. Every car, coasting and flat out, is sent across the bank at
// 15-45 m/s, square on to nearly along it, in (field to the middle of the ice), out (ice to field) and right across, at
// several places round the river; the loss is against the same car, same input, same time on flat road. Then the ice
// itself: a straight run, coasting, a weave and a standing start on a long sheet of ice against road.
// Usage: node --experimental-transform-types tools/lipcheck.ts [--json=out.json] [--trace=x,z,deg,v] [--cars=a,b]
import { writeFileSync } from "node:fs";
import { Mat, buildArena, type Prim } from "../src/sim/arena.ts";
import { Surface, type CollisionWorld } from "../src/sim/collide.ts";
import { BATTLE_ARENAS } from "../src/sim/arenas/battle.ts";
import { ramp } from "../src/sim/arenas/kit.ts";
import { newCarBody, NO_INPUT, stepCar, type CarBody, type DriveInput } from "../src/sim/car.ts";
import { CAR_IDS, carTuning } from "../src/sim/cars.ts";
import { qYaw } from "../src/sim/math.ts";
import { defaultTuning } from "../src/sim/tuning.ts";
import { LIP, RIVER, riverGround } from "../src/sim/arenas/tundraRiver.ts";

const opt = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
const T = defaultTuning();
const cars = opt("cars")?.split(",") ?? CAR_IDS;
const DT = 1 / (T.sim.tickHz * T.sim.substeps);
const sheet = (surf: Surface): CollisionWorld =>
  buildArena({
    ...BATTLE_ARENAS.tundra,
    prims: [{ t: "box", p: [0, -1, 0], s: [4000, 2, 4000], surf, mat: Mat.Floor } as Prim],
    rink: true,
  }).world;
const road = sheet(Surface.Road),
  ice = sheet(Surface.Ice);
// (the ground alone unless --props: what stands in the way of a path isn't the lip's fault)
const jumpFront = (RIVER as { tight?: number }).tight
  ? (await import("../src/sim/arenas/tundraRiver.ts")).tableFront()
  : ramp(0, -17.25, 180, 24, 13.5, LIP + 3, { y: -3, shape: "linear" });
const river = buildArena(
  process.argv.includes("--props")
    ? BATTLE_ARENAS.tundra
    : { ...BATTLE_ARENAS.tundra, prims: riverGround(120, 88).concat(jumpFront) },
).world;

function put(car: string, w: CollisionWorld, x: number, z: number, yaw: number, v: number) {
  const CT = carTuning(T, car);
  const y = (w.raycast({ x, y: 4, z }, { x: 0, y: -1, z: 0 }, 20)?.point.y ?? 0) + CT.car.wheelRadius + 0.5;
  const b = newCarBody(CT, { x, y, z }, qYaw(yaw));
  const hold = () => {
    b.vel.x = Math.sin(yaw) * v;
    b.vel.z = Math.cos(yaw) * v;
  };
  return { b, CT, hold };
}
const hs = (b: CarBody) => Math.hypot(b.vel.x, b.vel.z);
const go = (o: Partial<DriveInput>): DriveInput => ({ ...NO_INPUT, ...o });

/** A straight run of `dist` m from (x, z): speed at the end, seconds, body hits (m/s), s off the ground. */
function run(
  car: string,
  w: CollisionWorld,
  x: number,
  z: number,
  yaw: number,
  v: number,
  dist: number,
  throttle: number,
  secs = 0,
  log?: (b: CarBody, t: number) => void,
) {
  // prettier-ignore
  const { b, CT, hold } = put(car, w, x, z, yaw, v);
  // (settled on its springs before it counts: held at the start's height field by not letting it move)
  for (let i = 0; i < 90; i++) {
    const p = { ...b.pos };
    stepCar(b, NO_INPUT, w, CT, DT);
    ((b.pos.x = p.x), (b.pos.z = p.z), (b.vel.x = 0), (b.vel.z = 0));
  }
  hold();
  let t = 0,
    hit = 0,
    air = 0;
  while (t < 6 && (secs ? t < secs : (b.pos.x - x) * Math.sin(yaw) + (b.pos.z - z) * Math.cos(yaw) < dist)) {
    stepCar(b, go({ throttle }), w, CT, DT);
    t += DT;
    hit = Math.max(hit, b.impact);
    if (b.airTime > 0) air += DT;
    b.impact = 0;
    log?.(b, t);
  }
  return { v: hs(b), t, hit, air };
}

const RIM = RIVER.rim;
/** Places: a point on the rim and the way out of the river there (deg from +z toward +x). */
const PLACES: [string, number, number, number][] = [
  ["north bank", 27, RIM, 0],
  ["south bank", -27, -RIM, 180],
  ["by a bridge", 42, -RIM, 180],
  ["bowl 45", RIVER.end + RIM * Math.SQRT1_2, -RIM * Math.SQRT1_2, 135],
  ["bowl end", RIVER.end + RIM, 0, 90],
];
const SPEEDS = [15, 25, 35, 45],
  ANGLES = [0, 30, 60, 75];
const D = Math.PI / 180;
const tr = opt("trace")?.split(",").map(Number);
if (tr) {
  const [pi, deg, v, dir] = tr;
  const [, px, pz, out] = PLACES[pi];
  const h = (out + (dir ? 0 : 180) + deg) * D;
  const off = (dir ? RIM : 8) / Math.cos(deg * D);
  let n = 0;
  run(cars[0], river, px - Math.sin(h) * off, pz - Math.cos(h) * off, h, v, off + 34, 1, 0, (b, t) => {
    if (n++ % 6 === 0)
      console.log(t.toFixed(2), b.pos.x.toFixed(1), b.pos.y.toFixed(2), b.pos.z.toFixed(1), "v", hs(b).toFixed(1), "vy", b.vel.y.toFixed(1), b.bodyContact ? "BODY" : "", b.wheels.map((w) => (w.contact ? w.comp.toFixed(2) : "-")).join(" ")); // prettier-ignore
  });
  process.exit(0);
}
type Cell = { place: string; way: string; deg: number; v: number; car: string; gas: number; loss: number; hit: number; air: number }; // prettier-ignore
const cells: Cell[] = [];
for (const [place, px, pz, out] of PLACES)
  for (const way of ["in", "out", "across"])
    for (const deg of ANGLES) {
      if (!place.endsWith("bank") && deg > (place.startsWith("bowl") ? 60 : 30)) continue;
      // (at 75 degrees the south bank ends at the take-off's table)
      if (place === "south bank" && deg === 75) continue;
      if (way === "across" && (deg > 0 || !place.endsWith("bank"))) continue;
      const h = (out + (way === "out" ? 0 : 180) + deg) * D,
        c = Math.cos(deg * D);
      // in: from 8 m outside the rim to the river's middle; out: from the middle to 10 m outside it
      // (at 75 degrees from 4 m outside to 4 m into the bed, or the path would run into the bridges' abutments)
      const near = deg === 75,
        inner = near ? RIM - RIVER.toe + 4 : RIM;
      const back = (way === "out" ? inner : near ? 4 : 8) / c,
        on = (way === "out" ? (near ? 4 : 10) : way === "in" ? inner : RIM * 2 + 10) / c;
      // (its middle of the bank at the place's x, so a shallow angle doesn't run on into a bridge)
      const mid = ((RIM - RIVER.toe) / 2 / c) * (way === "out" ? -1 : 1);
      const x = px - Math.sin(h) * (back + (place.startsWith("bowl") ? 0 : mid)),
        z = pz - Math.cos(h) * back;
      for (const v of SPEEDS)
        for (const car of cars)
          for (const gas of [0, 1]) {
            const r = run(car, river, x, z, h, v, back + on, gas);
            const f = run(car, road, 0, 0, h, v, 0, gas, r.t);
            cells.push({ place, way, deg, v, car, gas, loss: f.v - r.v, hit: r.hit, air: r.air });
          }
    }
const mean = (a: number[]) => a.reduce((s, v) => s + v, 0) / (a.length || 1);
const table = (title: string, rows: [string, (c: Cell) => boolean][]) => {
  console.log(`${title.padEnd(22)}${SPEEDS.map((v) => `${v} m/s`.padStart(14)).join("")}   (mean / worst m/s lost)`);
  for (const [name, f] of rows)
    console.log(
      name.padEnd(22) +
        SPEEDS.map((v) => {
          const l = cells.filter((c) => c.v === v && f(c)).map((c) => c.loss);
          return `${mean(l).toFixed(1)} / ${Math.max(...l).toFixed(1)}`.padStart(14);
        }).join(""),
    );
};
for (const gas of [0, 1])
  table(gas ? "flat out" : "coasting", ["in", "out", "across"].flatMap((w) => ANGLES.filter((a) => cells.some((c) => c.way === w && c.deg === a)).map((a): [string, (c: Cell) => boolean] => [`${w} ${a} deg`, (c) => c.gas === gas && c.way === w && c.deg === a]))); // prettier-ignore
table(
  "by place",
  PLACES.map(([p]) => [p, (c) => c.place === p]),
);
table(
  "by car",
  cars.map((k) => [k, (c) => c.car === k]),
);

console.log("\non the flat (stock grip of each car; mean of the cars [worst car])");
const line = (name: string, f: (car: string, w: CollisionWorld) => number, worst: "min" | "max") => {
  const s = [road, ice].map((w) => {
    const a = cars.map((c) => f(c, w));
    return `${mean(a).toFixed(1)} [${(worst === "min" ? Math.min(...a) : Math.max(...a)).toFixed(1)}]`;
  });
  console.log(name.padEnd(44), "road", s[0].padEnd(14), "ice", s[1]);
};
const weave = (car: string, w: CollisionWorld, amp: number, secs: number, v: number) => {
  const { b, CT, hold } = put(car, w, 0, 0, 0, v);
  hold();
  for (let t = 0; t < secs; t += DT)
    stepCar(b, go({ throttle: 1, steer: amp * Math.sign(Math.sin(t * Math.PI * 2)) }), w, CT, DT);
  return hs(b);
};
line("coasting 3 s from 40 m/s: m/s lost", (c, w) => 40 - run(c, w, 0, 0, 0, 40, 0, 0, 3).v, "max");
for (const v of [0, 15, 30, 45]) line(`flat out 2 s from ${v} m/s: speed`, (c, w) => run(c, w, 0, 0, 0, v, 0, 1, 2).v, "min"); // prettier-ignore
for (const a of [0.4, 0.7, 1]) line(`flat out 3 s from 30, weaving, stick ${a}: speed`, (c, w) => weave(c, w, a, 3, 30), "min"); // prettier-ignore
line(
  "braking 1 s from 30 m/s: m/s lost",
  (c, w) => {
    const { b, CT, hold } = put(c, w, 0, 0, 0, 30);
    hold();
    for (let t = 0; t < 1; t += DT) stepCar(b, go({ brake: 1 }), w, CT, DT);
    return 30 - hs(b);
  },
  "min",
);
line(
  "full lock 1 s from 25 m/s: deg turned",
  (c, w) => {
    const { b, CT, hold } = put(c, w, 0, 0, 0, 25);
    hold();
    for (let t = 0; t < 1; t += DT) stepCar(b, go({ steer: 1, throttle: 0.5 }), w, CT, DT);
    return Math.abs(Math.atan2(b.vel.x, b.vel.z)) / D;
  },
  "min",
);
const js = opt("json");
if (js) writeFileSync(js, JSON.stringify(cells));
