// Parts and car profiles (docs/decisions.md "Parts and car profiles"): no part option beats another of its slot
// everywhere, every car has a strength and a weakness, stock parts on the base car are neutral (the drive numbers
// stay), and the World applies knockback by mass, crash damage by mass and bash, and the wheel-loss hit per car.
import type { ArenaDef } from "../src/sim/arena.ts";
import { CAR_DEFS, CAR_IDS, carTuning } from "../src/sim/cars.ts";
import { v3 } from "../src/sim/math.ts";
import { PARTS, PART_SLOTS, STOCK_PARTS, applyParts, rawStats } from "../src/sim/parts.ts";
import { crashShares, knockScale, wheelLossHit } from "../src/sim/stats.ts";
import { defaultTuning, type Tuning } from "../src/sim/tuning.ts";
import { IDLE, World } from "../src/sim/world.ts";

type T = (name: string, f: () => void) => void;
type Ok = (c: unknown, msg: string) => void;
type Eq = (a: unknown, b: unknown, msg: string) => void;

/** Better-is-higher numbers of a car section: the bars plus the hidden battle stats. */
function axes(c: Tuning["car"]): number[] {
  const s = rawStats(c);
  return [
    s.speed,
    s.accel,
    s.handling,
    s.armor,
    s.weight,
    -c.mass,
    c.wingLift,
    c.wingControl,
    c.iceGrip,
    c.wheelHold,
    c.bash,
    c.pivotRate,
    1 / c.brakeTurnGrip,
    c.brakeForce / c.mass,
  ];
}
const dominates = (a: number[], b: number[]) =>
  a.every((x, i) => x >= b[i] - 1e-9 * Math.abs(b[i])) && a.some((x, i) => x > b[i] + 1e-9 * Math.abs(b[i]));

const FLAT: ArenaDef = {
  name: "flat",
  size: 400,
  prims: [{ t: "box", p: [0, -1, 0], s: [400, 2, 400] }],
  spawns: [
    { p: [-60, 1.2, 0], yaw: 0 },
    { p: [60, 1.2, 0], yaw: 0 },
  ],
  weapons: [],
  powerSpots: [[0, -100, 0]],
  powers: [],
};

export function balanceTests(test: T, ok: Ok, eq: Eq): void {
  const T0 = defaultTuning();

  test("parts: no option of a slot beats another everywhere (on every car)", () => {
    for (const def of [{ id: "base", tune: {} }, ...CAR_DEFS])
      for (const slot of PART_SLOTS)
        for (const a of PARTS[slot])
          for (const b of PARTS[slot]) {
            if (a === b) continue;
            const car = { ...T0.car, ...def.tune };
            const A = axes(applyParts(car, { ...STOCK_PARTS, [slot]: a.id }));
            const B = axes(applyParts(car, { ...STOCK_PARTS, [slot]: b.id }));
            ok(!dominates(A, B), `${def.id}: ${slot} ${a.id} beats ${b.id} everywhere`);
          }
  });

  test("parts: every option has a one-line description", () => {
    for (const slot of PART_SLOTS)
      for (const p of PARTS[slot]) ok(p.desc && p.desc.length <= 80, `${slot} ${p.id}: desc (<= 80 chars)`);
  });

  test("cars: every car has a strength and a weakness, and no car beats another everywhere", () => {
    const cars = CAR_DEFS.map((d) => ({ d, a: axes(carTuning(T0, d.id).car) }));
    for (const { d, a } of cars) {
      ok(d.strong && d.weak && d.strong.length + d.weak.length <= 64, `${d.id}: strong / weak (short)`);
      for (const o of cars) if (o !== cars.find((x) => x.d === d)) ok(!dominates(a, o.a), `${d.id} beats ${o.d.id}`);
    }
    const hp = CAR_DEFS.map((d) => carTuning(T0, d.id).car.hp);
    ok(Math.max(...hp) > Math.min(...hp), "health differs between cars");
  });

  test("stock: the base car on stock parts is neutral (drive numbers, knockback, crash damage, wheel loss)", () => {
    const base = carTuning(T0, "base", STOCK_PARTS);
    eq(JSON.stringify(base.car), JSON.stringify(T0.car), "stock parts change nothing");
    eq(knockScale(T0, base), 1, "knockback x1");
    const sh = crashShares(T0, base, base);
    eq(sh.dealt, 1, "equal cars deal what they did");
    eq(sh.taken, 1, "equal cars take what they did");
    eq(wheelLossHit(T0, base), T0.wheels.loseHit, "wheel-loss hit unchanged");
  });

  test("weight: light cars take more knockback and lose crashes; bash adds to what a car deals", () => {
    const apex = carTuning(T0, "apex"),
      stomper = carTuning(T0, "stomper");
    ok(knockScale(T0, apex) > 1 && knockScale(T0, stomper) < 1, "knockback by mass");
    const a = crashShares(T0, stomper, apex);
    ok(a.dealt > 1 && a.taken < 1, "the truck hitting the formula car deals more, takes less");
    const heavy = carTuning(T0, "base", { ...STOCK_PARTS, frame: "heavy" });
    ok(knockScale(T0, heavy) < 1 && wheelLossHit(T0, heavy) > T0.wheels.loseHit, "heavy frame: steadier, wheels hold");
  });

  test("the World applies knockback by mass (blasts) the same for every car of a model, deterministically", () => {
    const shove = (car: string) => {
      const T = defaultTuning();
      const w = new World({
        arena: FLAT,
        players: [
          { team: 0, car },
          { team: 1, car: "base" },
        ],
        seed: 3,
        tuning: T,
      });
      for (let i = 0; i < 30; i++) w.step([IDLE, IDLE]);
      const c = w.cars[0];
      const v0 = { ...c.body.vel };
      w.explode(v3(c.body.pos.x + 3, c.body.pos.y, c.body.pos.z), 6, 0, 0, 1, "grenade");
      return Math.hypot(c.body.vel.x - v0.x, c.body.vel.y - v0.y, c.body.vel.z - v0.z);
    };
    const light = shove("apex"),
      heavy = shove("stomper");
    ok(light > heavy * 1.25, `the formula car flies further (${light.toFixed(2)} vs ${heavy.toFixed(2)} m/s)`);
    eq(shove("apex"), light, "deterministic");
    const ratio = knockScale(T0, carTuning(T0, "apex")) / knockScale(T0, carTuning(T0, "stomper"));
    ok(Math.abs(light / heavy - ratio) < 0.02 * ratio, "ratio = knockScale ratio");
    ok(CAR_IDS.length === 13, "13 cars");
  });
}
