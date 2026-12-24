// Tests for the projectiles' flight (src/sim/world.ts updateShots / grenadeStep / updateWaves): the RPG round homes
// gently, burns out and falls (still exploding on impact), the missile spools up fast and homes hard, grenades
// bounce a bounded number of times, roll, and go off on their fuse, the sonic field reaches a car when its front
// (sonicRadius) does, and all of it is deterministic.
import type { ArenaDef } from "../src/sim/arena.ts";
import { newCarBody } from "../src/sim/car.ts";
import { qYaw, v3 } from "../src/sim/math.ts";
import { defaultTuning, type Tuning, type WeaponKind } from "../src/sim/tuning.ts";
import { IDLE, sonicRadius, World, type Command, type GameEvent, type Shot } from "../src/sim/world.ts";

type Test = (name: string, f: () => void) => void;
type Ok = (c: unknown, msg: string) => void;
type Eq = <T>(a: T, b: T, msg: string) => void;

const OPEN: ArenaDef = {
  name: "open",
  size: 600,
  prims: [
    { t: "box", p: [0, -1, 0], s: [600, 2, 600] },
    { t: "box", p: [0, 3, 120], s: [60, 6, 2] }, // a wall across +z at z = 119..121
  ],
  spawns: [
    { p: [0, 1.2, 0], yaw: 0 },
    { p: [200, 1.2, 0], yaw: 0 },
    { p: [-200, 1.2, 0], yaw: 0 },
  ],
  weapons: [],
  powerSpots: [],
  powers: [],
};

function make(n: number, weapon: WeaponKind, tune?: (T: Tuning) => void): World {
  const T = defaultTuning();
  T.rules.spawnShield = 0;
  tune?.(T);
  return new World({
    arena: OPEN,
    players: Array.from({ length: n }, (_, i) => ({ team: i })),
    seed: 5,
    tuning: T,
    startWeapon: weapon,
    spawnAt: [0, 1, 2],
  });
}
function place(w: World, i: number, x: number, z: number, yaw = 0): void {
  w.cars[i].body = newCarBody(w.T, v3(x, 0.95, z), qYaw((yaw * Math.PI) / 180));
}
function step(w: World, cmds: (Partial<Command> | undefined)[] = []): GameEvent[] {
  w.step(w.cars.map((_, i) => ({ ...IDLE, ...(cmds[i] ?? {}) })));
  return w.events;
}
function fire(w: World, i = 0): Shot | undefined {
  const c: Partial<Command>[] = [];
  c[i] = { fire: true };
  step(w, c);
  return w.shots[w.shots.length - 1];
}

export function projectileTests(test: Test, ok: Ok, eq: Eq): void {
  test("rocket: no target -> flies straight, burns out after `burn`, falls and still explodes on impact", () => {
    const w = make(1, "rocket");
    place(w, 0, 0, -100);
    for (let k = 0; k < 10; k++) step(w);
    const s = fire(w)!;
    eq(s.kind, "rocket", "a rocket");
    const R = w.T.weapons.rocket;
    let burnAt = -1,
      boomAt = -1,
      boomY = 99,
      vy = 0;
    for (let k = 0; k < 60 * 8 && boomAt < 0; k++) {
      for (const e of step(w)) {
        if (e.type === "burnout") burnAt = w.time - s.born;
        if (e.type === "explode" && e.kind === "rocket") {
          boomAt = w.time - s.born;
          boomY = e.pos.y;
        }
      }
      if (w.shots.includes(s)) vy = s.vel.y;
      if (burnAt < 0) ok(Math.abs(s.vel.y) < 0.5, `level while burning: vy ${s.vel.y}`);
    }
    ok(Math.abs(burnAt - R.burn) < 0.05, `burnout at ${burnAt}`);
    ok(vy < -5, `falling at impact: vy ${vy}`);
    ok(boomAt > R.burn && boomAt < R.life, `exploded on impact at ${boomAt}`);
    ok(boomY < 1, `on the ground: y ${boomY}`);
  });

  test("rocket: locks the nearest enemy in its cone, leads it gently, hits a crossing car", () => {
    const w = make(3, "rocket");
    place(w, 0, 0, 0);
    place(w, 1, -12, 40, 90); // ~17 deg off the nose, driving across
    place(w, 2, 30, 45); // outside the cone
    for (let k = 0; k < 10; k++) step(w);
    const s = fire(w)!;
    eq(s.target, 1, "locked the car in its cone");
    let hit = false;
    for (let k = 0; k < 60 * 4 && !hit; k++)
      for (const e of step(w, [{}, { throttle: 0.6 }]))
        if (e.type === "hit" && e.car === 1 && e.weapon === "rocket") hit = true;
    ok(hit, "the crossing car was hit");
    const wide = make(2, "rocket");
    place(wide, 0, 0, 0);
    place(wide, 1, 30, 30); // 45 deg
    for (let k = 0; k < 10; k++) step(wide);
    eq(fire(wide)!.target, -1, "no lock outside the cone");
  });

  test("rocket: the turn rate is gentle (a car well off its line at launch isn't caught)", () => {
    const w = make(2, "rocket", (T) => (T.weapons.rocket.lockDeg = 89));
    place(w, 0, 0, 0);
    place(w, 1, -20, 12); // ~60 deg off the nose, close: it can't turn that tight
    for (let k = 0; k < 10; k++) step(w);
    const s = fire(w)!;
    eq(s.target, 1, "locked");
    for (let k = 0; k < 60 * 4; k++) step(w);
    eq(w.cars[1].hp, w.T.car.hp, "missed");
  });

  test("missile: spools up to its speed and homes onto an off-axis target", () => {
    const w = make(2, "missile");
    place(w, 0, 0, 0);
    place(w, 1, 14, 45, 90);
    for (let k = 0; k < 10; k++) step(w);
    const s = fire(w)!;
    const M = w.T.weapons.missile;
    ok(Math.hypot(s.vel.x, s.vel.y, s.vel.z) < M.speed * 0.6, "leaves the pod slow");
    for (let k = 0; k < 30; k++) step(w);
    if (w.shots.includes(s)) ok(Math.hypot(s.vel.x, s.vel.y, s.vel.z) > M.speed * 0.99, "at full speed in 0.5 s");
    let t = -1;
    for (let k = 0; k < 60 * 3 && t < 0; k++)
      for (const e of step(w)) if (e.type === "hit" && e.car === 1 && e.weapon === "missile") t = w.time - s.born;
    ok(t > 0 && t < 1.6, `hit in ${t} s`);
  });

  test("grenade: bounces at most `bounces` times, rolls, goes off on its fuse", () => {
    const w = make(1, "grenade");
    place(w, 0, 0, -150);
    for (let k = 0; k < 10; k++) step(w);
    const s = fire(w)!;
    const G = w.T.weapons.grenade;
    let bounces = 0,
      rolled = false,
      boom = -1;
    for (let k = 0; k < 60 * 6 && boom < 0; k++) {
      for (const e of step(w)) {
        if (e.type === "bounce") bounces++;
        if (e.type === "explode" && e.kind === "grenade") boom = w.time - s.born;
      }
      if (w.shots.includes(s) && s.rolling) {
        rolled = true;
        ok(Math.abs(s.pos.y - G.ball) < 0.05, `rolls on the floor: y ${s.pos.y}`);
      }
    }
    ok(bounces >= 1 && bounces <= G.bounces, `bounces ${bounces}`);
    ok(rolled, "it rolled");
    ok(Math.abs(boom - G.fuse) < 0.05, `fuse ${boom}`);
  });

  test("grenade: the N+1th hard contact sets it off (a box of walls)", () => {
    const w = make(1, "grenade", (T) => {
      T.weapons.grenade.bounce = 1;
      T.weapons.grenade.friction = 1;
      T.weapons.grenade.fuse = 30;
    });
    place(w, 0, 0, 100);
    for (let k = 0; k < 10; k++) step(w);
    const s = fire(w)!;
    let bounces = 0,
      boom = false;
    for (let k = 0; k < 60 * 10 && !boom; k++)
      for (const e of step(w)) {
        if (e.type === "bounce") bounces++;
        if (e.type === "explode" && e.kind === "grenade") boom = true;
      }
    ok(boom, "went off");
    eq(bounces, w.T.weapons.grenade.bounces, "after exactly `bounces` bounces");
    void s;
  });

  test("grenade: bounces off its own car instead of passing through", () => {
    const w = make(1, "grenade");
    place(w, 0, 0, 0);
    for (let k = 0; k < 10; k++) step(w);
    const s = w.spawnShot(0, "grenade", v3(0, 4, 0), v3(0, -6, 0));
    s.born -= 1;
    let bounced = false;
    for (let k = 0; k < 30; k++) for (const e of step(w)) if (e.type === "bounce") bounced = true;
    ok(bounced && s.pos.y > 1.5, `bounced off the roof: y ${s.pos.y.toFixed(2)}`);
  });

  test("grenade: an enemy close by sets it off (a direct hit)", () => {
    const w = make(2, "grenade");
    place(w, 0, 0, 0);
    place(w, 1, 0, 38, 180);
    for (let k = 0; k < 10; k++) step(w);
    fire(w);
    for (let k = 0; k < 60 * 3; k++) step(w);
    ok(w.cars[1].hp <= w.T.car.hp - w.T.weapons.grenade.damage || !w.cars[1].alive, `hp ${w.cars[1].hp}`);
  });

  test("sonic: the field reaches a car when its front does (eases out over `grow`)", () => {
    const w = make(2, "sonic");
    const S = w.T.weapons.sonic;
    place(w, 0, 0, 0);
    place(w, 1, 0, 10);
    for (let k = 0; k < 10; k++) step(w);
    fire(w);
    const born = w.waves[0].born;
    // r(t) = R (1 - (1 - t/grow)^2) = d  ->  t = grow (1 - sqrt(1 - d / R))
    const d = Math.hypot(w.cars[1].body.pos.x - w.waves[0].pos.x, w.cars[1].body.pos.z - w.waves[0].pos.z);
    const want = S.grow * (1 - Math.sqrt(1 - d / S.radius));
    let at = -1;
    for (let k = 0; k < 120 && at < 0; k++)
      for (const e of step(w)) if (e.type === "hit" && e.weapon === "sonic") at = w.time - born;
    ok(Math.abs(at - want) <= w.dt + 1e-6, `hit at ${at.toFixed(3)} s, front at ${want.toFixed(3)} s`);
    ok(Math.abs(sonicRadius(S, S.grow) - S.radius) < 1e-9 && sonicRadius(S, 0) === 0, "0 -> radius");
    ok(sonicRadius(S, S.grow / 2) > S.radius / 2, "eases out (fast first)");
    for (let k = 0; k < Math.ceil((S.grow + 0.2) / w.dt); k++) step(w);
    eq(w.waves.length, 0, "gone after it peaks");
  });

  test("projectiles are deterministic (rockets, missiles, grenades in flight)", () => {
    const run = () => {
      const w = make(3, "rocket");
      place(w, 0, 0, 0);
      place(w, 1, -10, 50, 90);
      place(w, 2, 15, 60, 270);
      w.cars[1].weapon = "missile";
      w.cars[1].ammo = 3;
      w.cars[2].weapon = "grenade";
      w.cars[2].ammo = 20;
      const out: number[] = [];
      for (let k = 0; k < 60 * 6; k++) {
        step(w, [
          { fire: true, throttle: 0.3 },
          { fire: true, throttle: 0.6, steer: 0.4 },
          { fire: true, throttle: 0.5 },
        ]);
        for (const s of w.shots) out.push(s.pos.x, s.pos.y, s.pos.z);
      }
      return out.length + ":" + out.reduce((a, b) => a + b * 1.000001, 0).toFixed(6);
    };
    eq(run(), run(), "same run twice");
  });
}
