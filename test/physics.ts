// Brake-turn, pivot and brake-drift tests (src/sim/car.ts, docs/decisions.md "Brake-turns and drifts"): the numbers
// Rush 2049 gives for brake + lock, a quick 180 from any speed, drifts that enter, hold and let go on command, and
// the straight-line / cornering numbers `pnpm drive` fits to Rush, pinned so these changes can't move them.
import type { ArenaDef } from "../src/sim/arena.ts";
import { fwdOf, leftOf } from "../src/sim/car.ts";
import { dot, len } from "../src/sim/math.ts";
import { defaultTuning, type Tuning } from "../src/sim/tuning.ts";
import { IDLE, World, type Command } from "../src/sim/world.ts";

type T = (name: string, f: () => void) => void;
type Ok = (c: unknown, msg: string) => void;

const FLAT: ArenaDef = {
  name: "flat",
  size: 4000,
  prims: [{ t: "box", p: [0, -1, 0], s: [4000, 2, 4000] }],
  spawns: [{ p: [0, 1.2, -1800], yaw: 0 }],
  weapons: [],
  powerSpots: [[0, -100, 0]],
  powers: [],
};

const DEG = 180 / Math.PI;

/** A car on the flat floor rolling straight at v0 (gas, then a light brake down to it). */
function rolling(v0: number, tune?: (T: Tuning) => void) {
  const T = defaultTuning();
  tune?.(T);
  const w = new World({ arena: FLAT, players: [{ team: 0 }], seed: 1, tuning: T });
  const b = () => w.cars[0].body;
  const step = (c: Partial<Command>) => w.step([{ ...IDLE, ...c }]);
  const run = (c: Partial<Command>, secs: number) => {
    for (let i = 0; i < Math.round(secs * 60); i++) step(c);
  };
  run({}, 1);
  if (v0 > 0) {
    run({ throttle: 1 }, 30);
    while (len(b().vel) > v0) step({ brake: 0.3 });
  }
  const heading = () => Math.atan2(fwdOf(b().q).x, fwdOf(b().q).z);
  let yaw = 0,
    last = heading();
  /** One tick; returns the yaw turned since `rolling` (deg, signed). */
  const tick = (c: Partial<Command>) => {
    step(c);
    const h = heading();
    yaw += Math.atan2(Math.sin(h - last), Math.cos(h - last));
    last = h;
    return yaw * DEG;
  };
  const slip = () => Math.atan2(dot(b().vel, leftOf(b().q)), Math.abs(dot(b().vel, fwdOf(b().q)))) * DEG;
  return { w, b, run, tick, slip, start: { ...b().pos } };
}

/** Brake + full lock from v0: seconds to 180 deg and the farthest the car got from where it started. */
function brake180(v0: number): { t: number; reach: number } {
  const r = rolling(v0);
  let t = 0,
    reach = 0;
  while (t < 4) {
    const yaw = r.tick({ brake: 1, steer: -1 });
    t += 1 / 60;
    reach = Math.max(reach, Math.hypot(r.b().pos.x - r.start.x, r.b().pos.z - r.start.z));
    if (Math.abs(yaw) >= 180) break;
  }
  return { t, reach };
}

export function physicsTests(test: T, ok: Ok): void {
  test("brake-turn: brake + full lock turns the car round (180 deg) quickly from any speed", () => {
    for (const [v0, maxT, maxReach] of [
      [0, 1.5, 1.5],
      [8, 1.7, 4],
      [25, 1.9, 15],
      [39.4, 1.6, 32],
    ] as const) {
      const { t, reach } = brake180(v0);
      ok(t <= maxT, `from ${v0} m/s: 180 deg took ${t.toFixed(2)} s (max ${maxT})`);
      ok(reach <= maxReach, `from ${v0} m/s: travelled ${reach.toFixed(1)} m (max ${maxReach})`);
    }
  });

  test("brake-turn: yaw at the stop within 25% of Rush's (brake + stick from a straight run, no pivot)", () => {
    for (const [v0, stick, rush] of [
      [19.7, 1, 28],
      [26.6, 1, 71],
      [31.8, 0.5, 132],
      [39.4, 1, 182],
      [46.3, 0.5, 204],
    ] as const) {
      const r = rolling(v0, (T) => (T.car.pivotSpeed = 1e-3));
      let yaw = 0,
        n = 0;
      while (len(r.b().vel) > 0.5 && n++ < 300) yaw = r.tick({ brake: 1, steer: -stick });
      ok(
        Math.abs(Math.abs(yaw) / rush - 1) < 0.25,
        `stick ${stick} from ${v0}: ${Math.abs(yaw).toFixed(0)} vs ${rush}`,
      );
    }
  });

  test("brake straight: still stops straight, and reverses after a stop (wheel straight)", () => {
    const r = rolling(30);
    let yaw = 0;
    for (let i = 0; i < 90; i++) yaw = r.tick({ brake: 1 });
    ok(Math.abs(yaw) < 1, `braking straight turned ${yaw.toFixed(1)} deg`);
    r.run({ brake: 1 }, 1.5);
    ok(dot(r.b().vel, fwdOf(r.b().q)) < -3, "holding the brake at a stop reverses");
    r.run({ brake: 1, steer: -1 }, 0.5);
    ok(r.b().reversing, "steering once reversing keeps reversing (no pivot)");
  });

  test("brake drift: a short brake + lock breaks the tail loose, gas holds the stick's angle, letting go recovers", () => {
    const r = rolling(33);
    for (let i = 0; i < 24; i++) r.tick({ brake: 1, steer: -1 });
    ok(Math.abs(r.slip()) > 10, `brake + lock 0.4 s: ${r.slip().toFixed(0)} deg of slip`);
    // hold: half stick into the slide
    const held: number[] = [];
    for (let i = 0; i < 90; i++) {
      r.tick({ throttle: 1, steer: -0.5 });
      if (i >= 45) held.push(Math.abs(r.slip()));
    }
    const lo = Math.min(...held),
      hi = Math.max(...held);
    ok(lo > 18 && hi < 36 && hi - lo < 6, `held slip ${lo.toFixed(0)}..${hi.toFixed(0)} deg`);
    ok(r.b().drift > 0.9, "drifting");
    ok(len(r.b().vel) > 18, `kept speed: ${len(r.b().vel).toFixed(1)} m/s`);
    // let go of everything: straight within 0.6 s, not spinning
    let t = 0;
    while (Math.abs(r.slip()) > 3 && t < 2) (r.tick({}), (t += 1 / 60));
    ok(t < 0.6, `let go: slip under 3 deg after ${t.toFixed(2)} s`);
    r.run({}, 0.3);
    ok(Math.abs(r.b().w.y) * DEG < 10 && Math.abs(r.slip()) < 3, "settled after letting go");
  });

  test("brake drift: the stick sets the angle; countersteer straightens it without a swing the other way", () => {
    const angle = (stick: number) => {
      const r = rolling(33);
      for (let i = 0; i < 24; i++) r.tick({ brake: 1, steer: -1 });
      for (let i = 0; i < 60; i++) r.tick({ throttle: 1, steer: -stick });
      return Math.abs(r.slip());
    };
    const a0 = angle(0),
      a5 = angle(0.5),
      a1 = angle(1);
    ok(a0 < a5 && a5 < a1, `more stick, more angle: ${a0.toFixed(0)} / ${a5.toFixed(0)} / ${a1.toFixed(0)}`);
    ok(a1 < 42, `full stick stays under ~driftAngle: ${a1.toFixed(0)}`);
    const r = rolling(33);
    for (let i = 0; i < 24; i++) r.tick({ brake: 1, steer: -1 });
    for (let i = 0; i < 60; i++) r.tick({ throttle: 1, steer: -0.5 });
    const side = Math.sign(r.slip());
    let t = 0,
      over = 0;
    while (t < 1.2) {
      r.tick({ throttle: 1, steer: 1 });
      t += 1 / 60;
      over = Math.max(over, -side * r.slip());
    }
    ok(over < 8, `countersteer swung ${over.toFixed(1)} deg the other way`);
  });

  test("normal driving never drifts: full-lock cornering on the gas, braking straight", () => {
    for (const v0 of [15, 33, 45]) {
      const r = rolling(v0);
      let maxSlip = 0;
      for (let i = 0; i < 180; i++) {
        r.tick({ throttle: 1, steer: -1 });
        maxSlip = Math.max(maxSlip, Math.abs(r.slip()));
        ok(!r.b().driftOn, `drift on while cornering at ${v0} m/s`);
      }
      ok(maxSlip < 8, `cornering at ${v0} m/s slipped ${maxSlip.toFixed(1)} deg`);
    }
  });

  test("Rush fit unchanged: acceleration, top speed, coasting, braking, cornering yaw rates (pnpm drive)", () => {
    const near = (v: number, want: number, what: string) =>
      ok(Math.abs(v - want) <= Math.abs(want) * 0.005 + 0.01, `${what}: ${v.toFixed(2)} (was ${want})`);
    let r = rolling(0);
    r.run({ throttle: 1 }, 5.8);
    near(len(r.b().vel), 50.06, "speed after 5.5 s of gas");
    r.run({ throttle: 1 }, 24.5);
    near(len(r.b().vel), 67.32, "top speed");
    r = rolling(42);
    let n = 0;
    while (dot(r.b().vel, fwdOf(r.b().q)) > 0.3 && n < 600) (r.tick({ brake: 1 }), n++);
    near(n / 60, 1.48, "brake 42 -> 0 (s)");
    for (const [v0, stick, want] of [
      [33.5, 1, 33.33],
      [43.9, 1, 28.19],
      [33.5, 0.5, 25.49],
      [15.5, 1, 52.26],
    ] as const) {
      r = rolling(v0);
      r.run({ throttle: 1, steer: -stick }, 1.5);
      near(Math.abs(r.b().w.y) * DEG, want, `yaw rate at stick ${stick} from ${v0}`);
    }
  });

  test("brake-turns and drifts are deterministic", () => {
    const go = () => {
      const r = rolling(33);
      for (let i = 0; i < 24; i++) r.tick({ brake: 1, steer: -1 });
      for (let i = 0; i < 60; i++) r.tick({ throttle: 1, steer: -0.5 });
      for (let i = 0; i < 90; i++) r.tick({ brake: 1, steer: 1 });
      return JSON.stringify(r.b());
    };
    ok(go() === go(), "same inputs, same car");
  });
}
