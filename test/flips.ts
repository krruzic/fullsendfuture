// Flips, landings, righting and the wing boost (src/sim/car.ts stability(), docs/decisions.md "Flips and
// righting"): driving on its own doesn't roll a car over (tools/flips.ts scenarios), big jumps land on the wheels,
// weapons still can, a car on its roof / side is back on its wheels quickly, jump distances are unchanged, and the
// wing boost fires once a flight and helps light builds more.
import type { ArenaDef } from "../src/sim/arena.ts";
import { jersey } from "../src/sim/arenas/props.ts";
import { upOf, wheelsDown } from "../src/sim/car.ts";
import { qAxisAngle, qYaw, qMul, v3 } from "../src/sim/math.ts";
import { CAR_IDS } from "../src/sim/cars.ts";
import { STOCK_PARTS } from "../src/sim/parts.ts";
import { defaultTuning } from "../src/sim/tuning.ts";
import { IDLE, World, type Command } from "../src/sim/world.ts";
import { runFlip } from "../tools/flips.ts";

type T = (name: string, f: () => void) => void;
type Ok = (c: unknown, msg: string) => void;

const JUMP: ArenaDef = {
  name: "jump",
  size: 4000,
  prims: [
    { t: "box", p: [0, -1, 0], s: [4000, 2, 4000] },
    { t: "ramp", p: [0, 0, -1000], w: 20, d: 24, h: 5.5, shape: "kicker" },
  ],
  spawns: [{ p: [0, 1.2, -1800], yaw: 0 }],
  weapons: [],
  powerSpots: [[0, -100, 0]],
  powers: [],
};

/** Off the kicker at v0 m/s (gas up the ramp; `wings` from 0.3 s into the flight): distance to the first touch. */
function kicker(
  car: string,
  v0: number,
  wings: (air: number) => boolean,
  frame = "stock",
  boost = true,
  assists = true,
) {
  const T = defaultTuning();
  if (!boost) T.wings.boostAccel = 0;
  if (!assists) Object.assign(T.car, { airAssist: 0, tipAssist: 0, bellyFlat: 0, tripLift: 0, rightLift: 0 });
  const w = new World({
    arena: JUMP,
    players: [{ team: 0, car, parts: { ...STOCK_PARTS, frame } }],
    seed: 1,
    tuning: T,
  });
  const b = w.cars[0].body;
  for (let i = 0; i < 60; i++) w.step([IDLE]);
  b.pos = { x: 0, y: 1, z: -1080 };
  b.vel = { x: 0, y: 0, z: v0 };
  let phase = 0,
    z0 = 0,
    air = 0,
    boosts = 0,
    up = 1;
  for (let i = 0; i < 60 * 30 && phase < 2; i++) {
    const cmd: Command = { ...IDLE, throttle: phase === 0 ? 1 : 0, wings: phase === 1 && wings(air) };
    w.step([cmd]);
    boosts += w.events.filter((e) => e.type === "wingboost").length;
    if (phase === 0 && b.airTime > 0.05 && b.pos.z > -1010) [phase, z0] = [1, b.pos.z];
    else if (phase === 1) {
      air += w.dt;
      if (b.wheels.some((x) => x.contact) || b.bodyContact) [phase, up] = [2, upOf(b.q).y];
    }
  }
  return { d: b.pos.z - z0, air, boosts, up, w };
}

/** A floor with a jersey barrier or a 1.1 m rail (Atomic's pit rail, Stadium's jerseys) along z. */
function barrier(kind: "jersey" | "rail"): ArenaDef {
  return {
    ...JUMP,
    name: kind,
    prims: [
      { t: "box", p: [0, -1, 0], s: [400, 2, 400] },
      ...(kind === "jersey"
        ? jersey(
            [
              [0, 0, -30],
              [0, 0, 30],
            ],
            1.1,
          )
        : [
            {
              t: "box" as const,
              p: [0, 0.55, 0] as [number, number, number],
              s: [0.4, 1.1, 60] as [number, number, number],
            },
          ]),
    ],
    spawns: [{ p: [0, 1.2, -100], yaw: 0 }],
  };
}

/** Dropped onto the barrier at x0 (rolled 15 deg), `gas` held: seconds until it stands clear on its wheels. */
function unhang(kind: "jersey" | "rail", car: string, x0: number, gas: number): { t: number; deaths: number } {
  const w = new World({ arena: barrier(kind), players: [{ team: 0, car }], seed: 1, tuning: defaultTuning() });
  const b = w.cars[0].body;
  for (let i = 0; i < 20; i++) w.step([IDLE]);
  b.pos = v3(x0, 2.2, 0);
  b.q = qMul(qYaw(0), qAxisAngle(v3(0, 0, 1), (15 * Math.PI) / 180));
  b.vel = v3(0, 0, 0);
  b.w = v3(0, 0, 0);
  let deaths = 0;
  for (let i = 0; i < 10 * 60; i++) {
    w.step([{ ...IDLE, throttle: gas }]);
    deaths += w.events.filter((e) => e.type === "kill").length;
    const t = (i + 1) * w.dt;
    if (t > 0.5 && wheelsDown(b) >= 3 && upOf(b.q).y > 0.9 && !b.bodyContact) return { t, deaths };
  }
  return { t: -1, deaths };
}

export function flipTests(test: T, ok: Ok): void {
  test("hung: a car beached on a jersey barrier or a rail (two wheels or none gripping) gets itself off", () => {
    for (const kind of ["jersey", "rail"] as const)
      for (const car of ["interceptor", "pip", "hauler"])
        for (const [x0, gas] of [
          [0, 0],
          [0.4, 1],
          [0.7, 0],
        ] as const) {
          const r = unhang(kind, car, x0, gas);
          ok(r.t > 0 && r.t < 6, `${kind}, ${car}, x ${x0}, gas ${gas}: clear after ${r.t.toFixed(2)} s`);
          ok(r.deaths === 0, `${kind}, ${car}: wrecked instead`);
        }
  });

  test("flips: driving alone doesn't roll a car over (jumps, kerbs, ramp edges, wall rides, hard turns)", () => {
    for (const name of [
      "corner 60",
      "brake-turn 55",
      "kerb 45 turning",
      "kicker 40",
      "kicker 55",
      "kicker 40 steer",
      "kicker 40 @25",
      "wall 40 @15",
    ])
      for (const car of ["pip", "interceptor", "stomper", "apex"]) {
        const r = runFlip(name, car);
        ok(!r.rolled && !r.wrecked, `${name}, ${car}: rolled over`);
      }
  });

  test("flips: every car lands the big kicker (55 m/s, hands off) on its wheels", () => {
    for (const car of CAR_IDS) {
      const r = runFlip("kicker 55", car);
      ok(!r.badLanding && !r.tipped, `${car}: landed crooked`);
    }
  });

  test("flips: weapons still flip cars (a rocket under the car, the sonic)", () => {
    let n = 0;
    for (const car of ["pip", "interceptor", "stomper"]) n += +runFlip("rocket under", car).rolled;
    ok(n >= 2, `rocket under the car rolled ${n} / 3`);
    for (const car of ["pip", "interceptor", "stomper"]) {
      const r = runFlip("sonic parked", car);
      ok(r.rolled && !r.wrecked, `the sonic sends a parked ${car} over itself`);
    }
  });

  test("righting: steering or gas puts a car on its roof / side back on its wheels in ~1 s, hands off in < 3 s", () => {
    for (const car of ["pip", "interceptor", "stomper", "hauler"]) {
      // (each starts 0.6 m up, upside down: ~0.4 s of the time is the fall onto the roof)
      const steer = runFlip("roof, steer", car);
      ok(steer.rightT > 0 && steer.rightT < 1.6, `${car}: roof + steer ${steer.rightT.toFixed(2)} s`);
      const gas = runFlip("side, gas", car);
      ok(gas.rightT > 0 && gas.rightT < 1.6, `${car}: side + gas ${gas.rightT.toFixed(2)} s`);
      const idle = runFlip("roof, hands off", car);
      ok(idle.rightT > 1.5 && idle.rightT < 3.2, `${car}: roof, hands off ${idle.rightT.toFixed(2)} s`);
      ok(!idle.wrecked, `${car}: wrecked on its roof`);
    }
  });

  test("jumps: the kicker flight is unchanged by the assists (first touch within 2%), now landing on the wheels", () => {
    for (const [car, v0] of [
      ["pip", 60],
      ["interceptor", 40],
      ["stomper", 60],
    ] as const) {
      const on = kicker(car, v0, () => false),
        off = kicker(car, v0, () => false, "stock", true, false);
      ok(Math.abs(on.d / off.d - 1) < 0.02, `${car} ${v0} m/s: ${on.d.toFixed(1)} vs ${off.d.toFixed(1)} m`);
      ok(on.up > 0.95, `${car} ${v0} m/s: landed with up.y ${on.up.toFixed(2)}`);
    }
  });

  test("wing boost: once a flight, only from shut wings, re-armed on landing", () => {
    // flapping the wings open / shut three times in one flight: one boost
    const r = kicker("interceptor", 40, (a) => (a > 0.3 && a < 0.8) || (a > 1.2 && a < 1.6) || (a > 2 && a < 2.4));
    ok(r.boosts === 1, `${r.boosts} boosts in one flight`);
    const b = r.w.cars[0].body;
    ok(b.wingArmed, "re-armed after landing");
  });

  test("wing boost: a noticeable push, more for light builds (light > stock > heavy), modest for all", () => {
    const gain = (car: string, frame: string) =>
      kicker(car, 35, (a) => a > 0.3, frame).d / kicker(car, 35, (a) => a > 0.3, frame, false).d - 1;
    const light = gain("apex", "light"),
      stock = gain("interceptor", "stock"),
      heavy = gain("stomper", "heavy");
    ok(light > stock && stock > heavy, `gains ${light.toFixed(3)} / ${stock.toFixed(3)} / ${heavy.toFixed(3)}`);
    ok(stock > 0.04 && stock < 0.12, `stock +${(stock * 100).toFixed(0)}%`);
    ok(light < 0.2 && heavy > 0.02, `light +${(light * 100).toFixed(0)}%, heavy +${(heavy * 100).toFixed(0)}%`);
  });
}
