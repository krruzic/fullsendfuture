// Manual gearbox tests (src/sim/gearbox.ts, docs/decisions.md "Manual gearboxes"): shifting only on the driver's
// presses, the limiter, bogging, over-rev braking, clean / sloppy shifts, auto boxes untouched by shift presses,
// determinism and the command codec, the shift light's states and the CPU drivers' shifting.
import type { ArenaDef } from "../src/sim/arena.ts";
import { botShift, redSpeed, revs, shiftCue, type Cue } from "../src/sim/gearbox.ts";
import { fwdOf } from "../src/sim/car.ts";
import { dot, len, scale } from "../src/sim/math.ts";
import { mergeCommands, packCommand, unpackCommand, worldHash } from "../src/sim/netcode.ts";
import { defaultTuning } from "../src/sim/tuning.ts";
import { TEST_ARENA } from "../src/sim/arenas/test.ts";
import { botAutopilot } from "../src/sim/bot.ts";
import { IDLE, World, type Command, type GameEvent } from "../src/sim/world.ts";

type T = (name: string, f: () => void) => void;
type Ok = (c: unknown, msg: string) => void;
type Eq = <V>(a: V, b: V, msg: string) => void;

const FLAT: ArenaDef = {
  name: "flat",
  size: 4000,
  prims: [{ t: "box", p: [0, -1, 0], s: [4000, 2, 4000] }],
  spawns: [{ p: [0, 1.2, -1800], yaw: 0 }],
  weapons: [],
  powerSpots: [[0, -100, 0]],
  powers: [],
};

function drive(trans = "manual") {
  const w = new World({
    arena: FLAT,
    players: [{ team: 0, parts: { engine: "stock", trans, tyres: "stock", frame: "stock" } }],
    seed: 1,
    tuning: defaultTuning(),
  });
  const car = w.cars[0];
  const events: GameEvent[] = [];
  const step = (c: Partial<Command> = {}) => {
    w.step([{ ...IDLE, ...c }]);
    events.push(...w.events);
  };
  const run = (c: Partial<Command>, secs: number) => {
    for (let i = 0; i < Math.round(secs * 60); i++) step(c);
  };
  run({}, 1);
  const speed = () => len(car.body.vel);
  const rev = () => revs(car.T.car, car.T.gearbox, car.body);
  const red = (g: number) => redSpeed(car.T.car, car.T.gearbox, g);
  /** Sets the car rolling straight at v m/s (a test shortcut). */
  const roll = (v: number) => {
    car.body.vel = scale(fwdOf(car.body.q), v);
  };
  /** Seconds of full throttle until v m/s (or the cap). */
  const timeTo = (v: number, c: Partial<Command> = {}, cap = 20) => {
    let t = 0;
    while (speed() < v && t < cap) {
      step({ throttle: 1, ...c });
      t += w.dt;
    }
    return t;
  };
  return { w, car, step, run, speed, rev, red, roll, timeTo, events };
}

export function gearboxTests(test: T, ok: Ok, eq: Eq): void {
  test("manual box: gears change only on shift presses, one per press, within 1..gears", () => {
    const d = drive();
    eq(d.car.body.gear, 1, "starts in 1st");
    d.run({ throttle: 1 }, 4);
    eq(d.car.body.gear, 1, "no upshift by itself");
    d.step({ throttle: 1, shiftUp: true });
    eq(d.car.body.gear, 2, "up");
    d.step({ throttle: 1, shiftUp: true });
    d.step({ throttle: 1, shiftUp: true });
    d.step({ throttle: 1, shiftUp: true });
    eq(d.car.body.gear, 4, "top gear is the last");
    d.step({ shiftDown: true });
    eq(d.car.body.gear, 3, "down");
    d.step({ shiftUp: true, shiftDown: true });
    eq(d.car.body.gear, 3, "both at once: nothing");
    for (let i = 0; i < 5; i++) d.step({ shiftDown: true });
    eq(d.car.body.gear, 1, "1st is the first");
    const shifts = d.events.filter((e) => e.type === "shift");
    eq(shifts.length, 6, "a shift event per gear change");
  });

  test("manual box: the limiter holds the speed at the gear's redline; auto keeps pulling", () => {
    const m = drive();
    m.run({ throttle: 1 }, 8);
    const red1 = m.red(1);
    ok(Math.abs(m.speed() - red1) < red1 * 0.03, `1st holds ${m.speed().toFixed(1)} at a ${red1.toFixed(1)} redline`);
    ok(m.rev() > 0.97 && m.rev() < 1.03, `on the limiter (${m.rev().toFixed(3)})`);
    eq(shiftCue(m.car.T.car, m.car.T.gearbox, m.car.body), "limit" as Cue, "the light shows the limiter");
    const a = drive("auto");
    a.run({ throttle: 1 }, 8);
    ok(a.speed() > red1 * 1.4, `auto at ${a.speed().toFixed(1)}`);
  });

  test("manual box: too high a gear bogs (2nd+ from a crawl), 1st never does", () => {
    const g1 = drive();
    const t1 = g1.timeTo(20, {});
    const g3 = drive();
    g3.car.body.gear = 3;
    const t3 = g3.timeTo(20, {});
    ok(t3 > t1 * 1.6, `0-20 m/s in 3rd ${t3.toFixed(2)} s vs 1st ${t1.toFixed(2)} s`);
    const b = drive();
    b.car.body.gear = 3;
    b.run({ throttle: 1 }, 0.5);
    eq(shiftCue(b.car.T.car, b.car.T.gearbox, b.car.body, 1), "bog" as Cue, "the light says shift down");
    ok(botShift(b.car.T.car, b.car.T.gearbox, b.car.body).shiftDown, "a CPU driver shifts down");
  });

  test("manual box: an early downshift over-revs and brakes the car (more than coasting)", () => {
    const coast = drive();
    coast.car.body.gear = 3;
    coast.roll(50);
    coast.step({});
    coast.run({}, 1);
    const hot = drive();
    hot.car.body.gear = 3;
    hot.roll(50);
    hot.step({ shiftDown: true });
    hot.step({ shiftDown: true });
    eq(hot.car.body.gear, 1, "in 1st at 50 m/s");
    hot.run({}, 1);
    ok(hot.speed() < coast.speed() - 4, `1st ${hot.speed().toFixed(1)} vs 3rd coasting ${coast.speed().toFixed(1)}`);
  });

  test("manual box: a shift at the light is clean (no torque cut), an early one is sloppy and slower", () => {
    const d = drive();
    while (d.rev() < d.car.T.gearbox.cleanRev) d.step({ throttle: 1 });
    d.step({ throttle: 1, shiftUp: true });
    const e = d.events.find((x) => x.type === "shift");
    ok(e && e.type === "shift" && e.clean && e.up && e.gear === 2, "clean upshift event");
    eq(d.car.body.shiftT, 0, "no cut");
    const s = drive();
    while (s.rev() < 0.6) s.step({ throttle: 1 });
    s.step({ throttle: 1, shiftUp: true });
    const e2 = s.events.find((x) => x.type === "shift");
    ok(e2 && e2.type === "shift" && !e2.clean, "sloppy upshift event");
    ok(s.car.body.shiftT > 0, "a torque cut");
    // shifting at the light gets to 45 m/s sooner than shifting early
    const race = (shiftAt: number) => {
      const r = drive();
      let t = 0;
      while (r.speed() < 45 && t < 20) {
        r.step({ throttle: 1, shiftUp: r.rev() >= shiftAt });
        t += r.w.dt;
      }
      return t;
    };
    const clean = race(0.93),
      early = race(0.6);
    ok(clean < early - 0.15, `0-45 m/s shifting at 0.93 ${clean.toFixed(2)} s, at 0.6 ${early.toFixed(2)} s`);
  });

  test("manual box: the revs follow road speed, so a drift keeps its gear's revs", () => {
    const d = drive();
    d.car.body.gear = 2;
    const v = 40;
    const f = fwdOf(d.car.body.q);
    // 30 degrees of slip: forward speed is 0.87 of road speed
    d.car.body.vel = { x: f.x * v * 0.866 + 0.5 * v, y: 0, z: f.z * v * 0.866 };
    const r = d.rev();
    ok(Math.abs(r - v / d.red(2)) < 0.02, `revs ${r.toFixed(3)} from road speed`);
    ok(dot(d.car.body.vel, f) < v * 0.9, "the car is sliding");
  });

  test("auto boxes ignore shift presses (bit-identical runs)", () => {
    for (const trans of ["auto", "autopro"]) {
      const a = drive(trans);
      const b = drive(trans);
      for (let i = 0; i < 60 * 8; i++) {
        const steer = Math.sin(i / 40) * 0.6;
        a.step({ throttle: 1, steer });
        b.step({ throttle: 1, steer, shiftUp: i % 7 === 0, shiftDown: i % 11 === 0 });
      }
      eq(worldHash(a.w), worldHash(b.w), `${trans}: same world`);
      ok(!b.events.some((e) => e.type === "shift"), `${trans}: no shift events`);
    }
  });

  test("manual boxes stay deterministic (shifting cars and CPU drivers, same seed, same hash)", () => {
    const run = () => {
      const w = new World({
        arena: TEST_ARENA,
        players: ["manual", "manualsport", "manualpro", "auto"].map((trans, i) => ({
          team: i,
          parts: { engine: "stock", trans, tyres: "stock", frame: "stock" },
        })),
        seed: 9,
        tuning: defaultTuning(),
      });
      const ap = botAutopilot(2, 0.7);
      let shifts = 0;
      for (let i = 0; i < 60 * 12; i++) {
        w.step(
          w.cars.map((c, j) => {
            const bot = ap(w, j);
            if (bot) return bot;
            const steer = Math.sin(i / (30 + j * 7)) * 0.7;
            return { ...IDLE, throttle: i % 400 < 330 ? 1 : 0, steer, ...botShift(c.T.car, c.T.gearbox, c.body) };
          }),
        );
        shifts += w.events.filter((e) => e.type === "shift").length;
      }
      return { h: worldHash(w), shifts };
    };
    const a = run(),
      b = run();
    eq(a.h, b.h, "same hash");
    ok(a.shifts >= 2, `the cars shift (${a.shifts})`);
  });

  test("CPU drivers' commands carry their shifts (a bot in 3rd at a standstill shifts down)", () => {
    const w = new World({
      arena: TEST_ARENA,
      players: [0, 1].map((i) => ({
        team: i,
        parts: { engine: "stock", trans: "manual", tyres: "stock", frame: "stock" },
      })),
      seed: 2,
      tuning: defaultTuning(),
    });
    w.cars[0].body.gear = 3;
    const c = botAutopilot(0, 0.7)(w, 0)!;
    ok(c.shiftDown && !c.shiftUp, "shift down");
  });

  test("CPU drivers shift a manual box close to the best a driver can do", () => {
    const bot = drive();
    let t = 0;
    while (bot.speed() < 50 && t < 20) {
      bot.step({ throttle: 1, ...botShift(bot.car.T.car, bot.car.T.gearbox, bot.car.body) });
      t += bot.w.dt;
    }
    const auto = drive("auto").timeTo(50);
    ok(t < auto * 1.1, `bot 0-50 m/s ${t.toFixed(2)} s, auto ${auto.toFixed(2)} s`);
  });

  test("shift presses go through the command codec and merge like drops", () => {
    const c: Command = { ...IDLE, steer: -1, throttle: 1, brake: 1, pitch: 1, drop: true, shiftUp: true };
    const n = packCommand(c);
    ok(Number.isSafeInteger(n), "safe integer");
    const u = unpackCommand(n);
    ok(u.shiftUp && !u.shiftDown && u.drop && u.steer === -1 && u.pitch === 1, "round trip");
    ok(unpackCommand(packCommand({ ...IDLE, shiftDown: true })).shiftDown, "down");
    const m = mergeCommands([{ ...IDLE, shiftUp: true }, { ...IDLE }], IDLE);
    ok(m.shiftUp, "a press in any merged input counts");
    ok(!mergeCommands([], { ...IDLE, shiftUp: true }).shiftUp, "a held-over command drops its press");
  });

  test("the shift light: off, green, amber, SHIFT, limiter (manual); off for auto and in top gear", () => {
    const d = drive();
    const cue = (gear: number, v: number, thr = 1) => {
      d.car.body.gear = gear;
      d.roll(v);
      return shiftCue(d.car.T.car, d.car.T.gearbox, d.car.body, thr);
    };
    const G = d.car.T.gearbox;
    const r1 = d.red(1);
    eq(cue(1, r1 * 0.3), "off" as Cue, "low revs");
    eq(cue(1, r1 * (G.greenRev + 0.02)), "green" as Cue, "green");
    eq(cue(1, r1 * (G.amberRev + 0.02)), "amber" as Cue, "amber");
    eq(cue(1, r1 * (G.cleanRev + 0.02)), "shift" as Cue, "shift");
    eq(cue(1, r1 * 1.01), "limit" as Cue, "limiter");
    eq(cue(3, 5), "bog" as Cue, "bogging");
    eq(cue(3, 5, 0), "off" as Cue, "bogging off the throttle: no nag");
    eq(cue(4, d.red(4) * 0.95), "off" as Cue, "no upshift light in top gear");
    const a = drive("auto");
    a.roll(30);
    eq(shiftCue(a.car.T.car, a.car.T.gearbox, a.car.body), "off" as Cue, "auto: no cue");
    const ra = revs(a.car.T.car, a.car.T.gearbox, a.car.body);
    ok(ra > 0 && ra <= 1, `auto revs ${ra.toFixed(2)}`);
  });
}
