// GIANT and TINY: everything round a car goes by its size (docs/handoff/giant.md). Cars meet where they are drawn, rounds
// hit what is drawn, and a car's own rounds, mines and blasts are as big as it is. Each case is the normal one in another
// scale, so what holds at 1 must hold at 1.6 and 0.6.
import type { ArenaDef } from "../src/sim/arena.ts";
import { Bot } from "../src/sim/bot.ts";
import { newCarBody, wheelsDown } from "../src/sim/car.ts";
import { qYaw, v3 } from "../src/sim/math.ts";
import { defaultTuning, type WeaponKind } from "../src/sim/tuning.ts";
import { IDLE, sizeOf, World, type Command, type GameEvent } from "../src/sim/world.ts";

type Test = (name: string, fn: () => void) => void;
type Ok = (cond: unknown, msg: string) => void;
type Eq = (a: unknown, b: unknown, msg: string) => void;

const OPEN: ArenaDef = {
  name: "open",
  size: 400,
  prims: [{ t: "box", p: [0, -1, 0], s: [400, 2, 400] }],
  spawns: [
    { p: [0, 1.2, 0], yaw: 0 },
    { p: [0, 1.2, 60], yaw: 180 },
  ],
  weapons: [],
  powerSpots: [[0, -60, 0]],
  powers: [],
};
const SIZES = { normal: 1, giant: 1.6, tiny: 0.6 } as const;
type Size = keyof typeof SIZES;
const ALL = Object.keys(SIZES) as Size[];

function make(size: Size, weapon: WeaponKind, rules = {}): World {
  const T = defaultTuning();
  T.rules.spawnShield = 0;
  const w = new World({
    arena: OPEN,
    players: [
      { team: 0, car: "vortex" },
      { team: 1, car: "vortex" },
    ],
    seed: 3,
    tuning: T,
    startWeapon: weapon,
    rules: { size, boost: "off", ...rules },
  });
  w.step([IDLE, IDLE]);
  return w;
}
function place(w: World, i: number, x: number, z: number, yaw = 0): void {
  w.cars[i].body = newCarBody(w.cars[i].T, v3(x, 1.2, z), qYaw((yaw * Math.PI) / 180));
}
function step(w: World, cmds: Partial<Command>[] = []): readonly GameEvent[] {
  w.step(w.cars.map((_, i) => ({ ...IDLE, ...(cmds[i] ?? {}) })));
  return w.events;
}
const apart = (w: World) =>
  Math.hypot(w.cars[1].body.pos.x - w.cars[0].body.pos.x, w.cars[1].body.pos.z - w.cars[0].body.pos.z);

export function giantTests(test: Test, ok: Ok, eq: Eq): void {
  test("giant, rams only: two cars driven at each other meet, and the ram kills (they went through each other)", () => {
    for (const size of ALL)
      for (const off of [0, 0.5, 0.9]) {
        const k = SIZES[size];
        const w = make(size, "ram", { only: "ram", spawnWeapon: "ram" });
        const wide = w.cars[0].T.car.width;
        place(w, 0, 0, 0);
        place(w, 1, off * wide, 40, 180);
        for (const c of w.cars) c.body.vel = v3(0, 0, c.id ? -12 : 12);
        let killed = false,
          near = 99;
        for (let i = 0; i < 150 && !killed; i++) {
          near = Math.min(near, apart(w));
          killed = step(w, [{ throttle: 1 }, { throttle: 1 }]).some((e) => e.type === "kill" && e.weapon === "ram");
        }
        ok(killed, `${size}, ${off} of a width off: no ram kill`);
        ok(near > 3.2 * k, `${size}, ${off} off: centres ${near.toFixed(2)} m apart`);
      }
  });

  test("giant / tiny: cars never get further into each other than normal ones do, from any side", () => {
    const worst = (size: Size) => {
      const k = SIZES[size];
      let least = 99;
      for (const yaw of [0, 45, 90, 135, 180])
        for (const off of [0, 0.4, 0.8]) {
          const w = make(size, "pea");
          place(w, 0, 0, 0);
          place(w, 1, off * 2 * k, 18 * k, yaw);
          w.cars[0].body.vel = v3(0, 0, 20);
          for (let i = 0; i < 90; i++) {
            step(w, [{ throttle: 1 }]);
            least = Math.min(least, apart(w) / k);
          }
        }
      return least;
    };
    const at1 = worst("normal");
    for (const size of ["giant", "tiny"] as const) {
      const d = worst(size);
      ok(d > at1 * 0.9, `${size}: ${d.toFixed(2)} of its size apart at the least, normal ${at1.toFixed(2)}`);
    }
  });

  test("giant / tiny: a round of every kind hits the car as drawn, and passes just beside it", () => {
    for (const size of ALL)
      for (const kind of ["pea", "gatling", "plasma", "rocket", "missile", "grenade"] as const)
        for (const [off, want] of [
          [0, true],
          [0.9, true],
          [1.45, false],
        ] as const) {
          const k = SIZES[size];
          const w = make(size, kind, { boost: "off" });
          // (a grenade goes off beside a car as well: only the touch is meant here)
          w.spec.tuning.weapons.grenade.proximity = 0;
          place(w, 0, -60, -60);
          place(w, 1, 0, 0, 0);
          for (let i = 0; i < 30; i++) step(w);
          const c = w.cars[1].body.pos;
          const s = w.spawnShot(
            0,
            kind,
            v3(c.x + off * 1.7 * k, c.y + 0.1, c.z - 8 * k),
            v3(0, kind === "grenade" ? 2 : 0, 60),
          );
          eq(sizeOf(s), k, "the round is its shooter's size");
          let hit = false;
          for (let i = 0; i < 20 && !hit; i++) hit = step(w).some((e) => e.type === "hit" && e.car === 1);
          eq(hit, want, `${size} ${kind}, ${off} of the hit radius off its middle`);
        }
  });

  test("giant / tiny: mines go off by the mine's and the car's size, blasts reach by theirs", () => {
    for (const size of ALL) {
      const k = SIZES[size];
      for (const [d, want] of [
        [2.9, true],
        [3.25, false],
      ] as const) {
        const w = make(size, "mine");
        place(w, 0, -60, -60);
        place(w, 1, 0, 0);
        for (let i = 0; i < 30; i++) step(w);
        const c = w.cars[1].body.pos;
        const y = c.y;
        w.layMine(0, v3(c.x + Math.sqrt((d * k) ** 2 - y * y), 0.1, c.z), v3(), k);
        for (let i = 0; i < 70; i++) step(w);
        eq(w.mines.length === 0, want, `${size}: a mine at ${d} x its size`);
      }
      // a blast's rim: its radius, and the car's own size on top
      for (const [d, want] of [
        [0.95, true],
        [1.05, false],
      ] as const) {
        const w = make(size, "rocket");
        place(w, 0, -60, -60);
        place(w, 1, 0, 0);
        for (let i = 0; i < 30; i++) step(w);
        const R = w.T.weapons.rocket.radius * k;
        const c = w.cars[1].body.pos;
        w.explode(v3(c.x + (R + k) * d, c.y, c.z), R, 50, 15, 0, "rocket", undefined, { size: k });
        eq(w.events.some((e) => e.type === "hit") || w.cars[1].hp < w.cars[1].T.car.hp, want, `${size}: blast at ${d}`);
      }
    }
  });

  test("giant / tiny: the sonic kills who touches its car, and not one a car's length off", () => {
    for (const size of ALL)
      for (const [d, dead] of [
        [4.6, true],
        [9, false],
      ] as const) {
        const k = SIZES[size];
        const w = make(size, "sonic");
        place(w, 0, 0, 0);
        place(w, 1, 0, d * k, 180);
        step(w, [{ fire: true }]);
        for (let i = 0; i < 40; i++) step(w);
        eq(!w.cars[1].alive, dead, `${size}: centres ${d} x its size apart`);
      }
  });

  test("giant / tiny: cars of two sizes meet half way between, and each keeps its own rounds", () => {
    const w = make("normal", "pea");
    const tune = w.mods.carTune.bind(w.mods);
    // (no rule mixes sizes yet: the giant's tuning put on car 1 alone)
    const big = make("giant", "pea").cars[1].T;
    w.mods.carTune = (CT, car, ...rest) => (car.id === 1 ? big : tune(CT, car, ...rest));
    w.step([IDLE, IDLE]);
    eq(w.cars.map((c) => c.T.car.size).join(), "1,1.6", "one of each");
    place(w, 0, 0, 0);
    place(w, 1, 0, 20, 180);
    w.cars[0].body.vel = v3(0, 0, 12);
    let near = 99;
    for (let i = 0; i < 120; i++) {
      step(w, [{ throttle: 1 }]);
      near = Math.min(near, apart(w));
    }
    ok(near > 4.9 && near < 6.2, `centres ${near.toFixed(2)} m apart (4.5 and 7.2 among their own)`);
    step(w, [{ fire: true }, { fire: true }]);
    eq(
      w.shots
        .map((s) => `${s.owner}:${sizeOf(s)}`)
        .sort()
        .join(),
      "0:1,1:1.6",
      "rounds",
    );
  });

  test("giant / tiny: they stand on their wheels at every start, and CPU drivers fight", () => {
    for (const size of ["giant", "tiny"] as const) {
      const w = make(size, "rocket");
      for (let i = 0; i < 60; i++) step(w);
      for (const c of w.cars) ok(c.alive && wheelsDown(c.body) === 4 && !c.body.bodyContact, `${size}: on its wheels`);
      const bots = w.cars.map((c) => new Bot(c.id, w, 5));
      let kills = 0;
      for (let i = 0; i < 60 * 60; i++) {
        w.step(bots.map((b) => b.command(w)));
        kills += w.events.filter((e) => e.type === "kill" && e.killer >= 0 && e.killer !== e.victim).length;
      }
      ok(kills > 0, `${size}: a minute of rockets and nobody hit`);
    }
  });
}
