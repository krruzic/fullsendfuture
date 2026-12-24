// Moving platforms (src/sim/world.ts stepLifts, src/sim/collide.ts movers; HIRISE's car lift): the deck cycles its
// stops, a car rides it without sinking, bouncing or sliding off, a car in the shaft below holds it up and sends it
// back, mines ride along, and two worlds fed the same commands stay bit-identical (the lift is in the state hash).
import { BATTLE_ARENAS } from "../src/sim/arenas/battle.ts";
import { LEVELS, LIFT } from "../src/sim/arenas/hirise.ts";
import { newCarBody, wheelsDown } from "../src/sim/car.ts";
import { qYaw, v3 } from "../src/sim/math.ts";
import { worldHash, worldSections } from "../src/sim/netcode.ts";
import { defaultTuning } from "../src/sim/tuning.ts";
import { IDLE, World, type Command } from "../src/sim/world.ts";

type T = (name: string, f: () => void) => void;
type Ok = (c: unknown, msg: string) => void;

const mk = (seed = 3) =>
  new World({
    arena: BATTLE_ARENAS.hirise,
    players: [{ team: 0 }, { team: 1 }],
    seed,
    tuning: defaultTuning(),
  });
const CX = (LIFT.x0 + LIFT.x1) / 2,
  CZ = (LIFT.z0 + LIFT.z1) / 2;
const put = (w: World, id: number, x: number, y: number, z: number) => {
  const c = w.cars[id];
  c.body = newCarBody(c.T, v3(x, y, z), qYaw(0));
  c.safeUntil = 1e9;
};

export function liftTests(test: T, ok: Ok): void {
  test("lift: cycles ground -> roof -> ground, stopping on every level exactly", () => {
    const w = mk();
    put(w, 0, 40, 1.2, -30);
    put(w, 1, 40, 1.2, 30);
    const L = w.lifts[0];
    const stops = w.spec.arena.lifts![0].stops;
    const seen: number[] = [];
    let maxV = 0,
      maxA = 0,
      v0 = 0;
    for (let i = 0; i < 60 * 45; i++) {
      w.step([IDLE, IDLE]);
      maxV = Math.max(maxV, Math.abs(L.v));
      maxA = Math.max(maxA, Math.abs(L.v - v0) * 60);
      v0 = L.v;
      if (L.wait > 0 && L.v === 0 && seen[seen.length - 1] !== L.y) seen.push(L.y);
      ok(L.y >= stops[0] - 1e-9 && L.y <= stops[3] + 1e-9, `deck at ${L.y}`);
    }
    const want = [stops[0], stops[1], stops[2], stops[3], stops[2], stops[1], stops[0], stops[1]];
    ok(
      want.every((y, i) => seen[i] === y),
      `stops seen ${seen.join(" ")}`,
    );
    ok(maxV <= w.T.lift.speed + 1e-9, `speed ${maxV}`);
    ok(maxA <= w.T.lift.accel * 2.2, `accel ${maxA}`);
  });

  test("lift: a car rides it to the roof (no sinking, no bouncing off, carried all the way) and can drive off", () => {
    const w = mk();
    put(w, 0, CX, LIFT.rest + 1, CZ);
    put(w, 1, 40, 1.2, 30);
    const L = w.lifts[0];
    const b = w.cars[0].body;
    let worst = 0,
      air = 0,
      top = 0,
      rest = 0;
    for (let i = 0; i < 60 * 20 && !(L.y === LEVELS[3] && L.wait > 0 && L.wait < 2.5); i++) {
      w.step([IDLE, IDLE]);
      const h = b.pos.y - L.y;
      if (i < 120) {
        rest = h;
        continue;
      }
      worst = Math.max(worst, Math.abs(h - rest));
      if (wheelsDown(b) < 4) air++;
      top = Math.max(top, L.y);
      ok(Math.abs(b.pos.x - CX) < 0.5 && Math.abs(b.pos.z - CZ) < 0.5, `slid to ${b.pos.x}, ${b.pos.z}`);
    }
    ok(top === LEVELS[3], `the lift got to ${top}`);
    ok(worst < 0.2, `ride height off by ${worst.toFixed(2)} m`);
    ok(air < 6, `${air} ticks with a wheel off the deck`);
    ok(w.cars[0].alive && w.cars[0].hp === w.cars[0].T.car.hp, "the ride hurt");
    // off the deck northwards onto the roof
    const go: Command = { ...IDLE, throttle: 1 };
    for (let i = 0; i < 90; i++) w.step([go, IDLE]);
    ok(b.pos.z > LIFT.z1 + 3 && Math.abs(b.pos.y - LEVELS[3] - rest) < 0.3, `drove off to z ${b.pos.z}, y ${b.pos.y}`);
  });

  test("lift: a car in the shaft under it holds it up, unhurt, and it goes back up", () => {
    const w = mk();
    put(w, 0, 40, 1.2, -30);
    put(w, 1, 40, 1.2, 30);
    const L = w.lifts[0];
    // run until it is on its way down from level 1 to the ground, then park a car on the podium
    let i = 0;
    for (; i < 60 * 60 && !(L.dir < 0 && L.stop === 0 && L.wait === 0 && L.y < LEVELS[1] - 1); i++)
      w.step([IDLE, IDLE]);
    ok(i < 60 * 60, "never came down");
    put(w, 0, CX, LIFT.rest + 1, CZ);
    const car = w.cars[0];
    car.safeUntil = 0;
    let low = Infinity,
      wentUp = false;
    for (let k = 0; k < 60 * 8; k++) {
      w.step([IDLE, IDLE]);
      low = Math.min(low, L.y - LIFT.thick - car.body.pos.y);
      if (L.v > 0) wentUp = true;
    }
    ok(low > 1.2, `the deck came within ${low.toFixed(2)} m of the car`);
    ok(wentUp, "it never went back up");
    ok(car.alive && car.hp === car.T.car.hp, "the car under the lift was hurt");
    ok(Math.abs(car.body.pos.y - LIFT.rest - 0.93) < 0.2, `the car was pushed to y ${car.body.pos.y}`);
  });

  test("lift: a car that falls down the shaft onto the deck lands on it; one dropped in the empty shaft lands below", () => {
    const w = mk();
    put(w, 1, 40, 1.2, 30);
    const L = w.lifts[0];
    for (let i = 0; i < 60 * 60 && !(L.y === LEVELS[1] && L.wait > 2); i++) w.step([IDLE, IDLE]);
    put(w, 0, CX, LEVELS[2] + 1, CZ);
    for (let i = 0; i < 100; i++) w.step([IDLE, IDLE]);
    const b = w.cars[0].body;
    ok(b.pos.y > L.y + 0.5 && b.pos.y < L.y + 1.3, `fell to ${b.pos.y} with the deck at ${L.y}`);
  });

  test("lift: a mine on the deck rides with it", () => {
    const w = mk();
    put(w, 0, 40, 1.2, -30);
    put(w, 1, 40, 1.2, 30);
    const L = w.lifts[0];
    w.mines.push({ id: 99, owner: 0, pos: v3(CX, L.y + 0.12, CZ), vel: v3(), born: 0, resting: true });
    let off = 0;
    for (let i = 0; i < 60 * 9; i++) {
      w.step([IDLE, IDLE]);
      if (w.mines.length) off = Math.max(off, Math.abs(w.mines[0].pos.y - L.y - 0.12));
    }
    ok(L.y > 5, "the lift did not move");
    ok(off < 1e-6, `the mine drifted ${off} m off the deck`);
  });

  test("lift: deterministic and part of the state hash", () => {
    const a = mk(11),
      b = mk(11);
    const cmd = (t: number, k: number): Command => ({
      ...IDLE,
      throttle: 1,
      steer: Math.sin(t * 0.013 + k) * 0.6,
      fire: t % 50 === 0,
    });
    for (let t = 0; t < 60 * 14; t++) {
      const c = [cmd(t, 0), cmd(t, 2)];
      a.step(c);
      b.step(c);
    }
    ok(a.lifts[0].y !== LIFT.rest || a.lifts[0].wait !== b.T.lift.wait, "the lift never ran");
    ok(worldHash(a) === worldHash(b), "two identical runs diverged");
    const before = worldSections(a).sections.match;
    a.lifts[0].y += 1e-9;
    ok(worldSections(a).sections.match !== before, "the lift is not in the hash");
  });
}
