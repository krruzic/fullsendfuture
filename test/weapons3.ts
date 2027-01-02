// Tests for the weapons 3 pass (docs/weapons.md "Aim assist", "RPG reload", "Sonic self-righting"): RPG ammo and the
// launcher's reload state, the pea's +-15 deg yaw assist (angle, then distance, in sight, straight after), the pitch
// assist that lets a tall car's gun hit a low car at 5 / 15 / 30 m, and the sonic blast righting its own car.
import * as THREE from "three";
import type { ArenaDef } from "../src/sim/arena.ts";
import { flightPose } from "../src/view/fx/rounds.ts";
import projData from "../data/projectiles.json" with { type: "json" };
import { newCarBody, upOf, wheelsDown } from "../src/sim/car.ts";
import { qAxisAngle, qYaw, v3 } from "../src/sim/math.ts";
import { STOCK_PARTS } from "../src/sim/parts.ts";
import { defaultTuning, type Tuning, type WeaponKind } from "../src/sim/tuning.ts";
import { IDLE, rpgLoad, sonicHarm, startSpawns, World, type Command, type GameEvent } from "../src/sim/world.ts";

type Test = (name: string, f: () => void) => void;
type Ok = (c: unknown, msg: string) => void;
type Eq = <T>(a: T, b: T, msg: string) => void;

const OPEN: ArenaDef = {
  name: "open",
  size: 600,
  prims: [
    { t: "box", p: [0, -1, 0], s: [600, 2, 600] },
    { t: "box", p: [0, 3, 150], s: [80, 6, 2] }, // a wall across +z at z = 149..151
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

function make(
  cars: string[],
  weapon: WeaponKind,
  tune?: (T: Tuning) => void,
  rules = {},
  frames: string[] = [],
): World {
  const T = defaultTuning();
  T.rules.spawnShield = 0;
  tune?.(T);
  return new World({
    arena: OPEN,
    players: cars.map((car, i) => ({
      team: i,
      car,
      parts: frames[i] ? { ...STOCK_PARTS, frame: frames[i] } : undefined,
    })),
    seed: 9,
    tuning: T,
    startWeapon: weapon,
    spawnAt: [0, 1, 2],
    rules,
  });
}
function place(w: World, i: number, x: number, z: number, yaw = 0): void {
  w.cars[i].body = newCarBody(w.cars[i].T, v3(x, 1.2, z), qYaw((yaw * Math.PI) / 180));
}
function step(w: World, cmds: (Partial<Command> | undefined)[] = []): readonly GameEvent[] {
  w.step(w.cars.map((_, i) => ({ ...IDLE, ...(cmds[i] ?? {}) })));
  return w.events;
}
function settle(w: World, n = 60): void {
  for (let k = 0; k < n; k++) step(w);
}

export function weapons3Tests(test: Test, ok: Ok, eq: Eq): void {
  test("RPG: 3 rounds a pickup (6 with DOUBLE AMMO); the launcher's round is gone after a shot, slides back in before the refire, none when empty", () => {
    const w = make(["vortex"], "rocket");
    eq(w.cars[0].ammo, 3, "3 rounds");
    eq(make(["vortex"], "rocket", undefined, { ammo: "double" }).cars[0].ammo, 6, "double ammo");
    const T = w.T.weapons.rocket;
    place(w, 0, 0, 0);
    settle(w, 10);
    eq(rpgLoad(w.cars[0], w.time, T.reloadSlide), 1, "loaded before the first shot");
    step(w, [{ fire: true }]);
    eq(w.cars[0].ammo, 2, "one fired");
    eq(rpgLoad(w.cars[0], w.time, T.reloadSlide), 0, "gone just after");
    const ready = w.cars[0].nextFire;
    while (w.time < ready - T.reloadSlide - 0.02) step(w);
    eq(rpgLoad(w.cars[0], w.time, T.reloadSlide), 0, "still gone until the slide starts");
    while (w.time < ready - T.reloadSlide / 2) step(w);
    const mid = rpgLoad(w.cars[0], w.time, T.reloadSlide);
    ok(mid > 0.3 && mid < 0.7, `half way in: ${mid}`);
    while (w.time < ready) step(w);
    eq(rpgLoad(w.cars[0], w.time, T.reloadSlide), 1, "loaded when it can fire");
    eq(rpgLoad({ weapon: "rocket", ammo: 0, nextFire: 0 }, 99, T.reloadSlide), 0, "empty: none");
    eq(rpgLoad({ weapon: "rocket", ammo: -1, nextFire: 0 }, 99, T.reloadSlide), 1, "unlimited: loaded");
  });

  test("pea: angled at fire time toward the best enemy within +-15 deg of the heading (angle, then distance; in sight), straight after", () => {
    const w = make(["vortex", "vortex", "vortex"], "pea");
    place(w, 0, 0, 0);
    place(w, 1, -6, 40, 180); // ~8.5 deg off the nose
    place(w, 2, 30, 30, 180); // 45 deg: outside
    settle(w);
    step(w, [{ fire: true }]);
    const s = w.shots.find((x) => x.owner === 0)!;
    const yaw = (Math.atan2(s.vel.x, s.vel.z) * 180) / Math.PI;
    ok(Math.abs(yaw - -8.5) < 1.5, `angled at P2: ${yaw.toFixed(1)} deg`);
    const v0 = { ...s.vel };
    let hit = false;
    for (let k = 0; k < 90 && !hit; k++) {
      for (const e of step(w)) if (e.type === "hit" && e.car === 1) hit = true;
      if (!hit && w.shots.includes(s)) ok(s.vel.x === v0.x && s.vel.z === v0.z, "no homing in flight");
    }
    ok(hit, "hit P2");
    // angle first: the one closer to the nose wins, even if farther
    const w2 = make(["vortex", "vortex", "vortex"], "pea");
    place(w2, 0, 0, 0);
    place(w2, 1, 3, 60, 180); // ~3 deg, far
    place(w2, 2, -5, 20, 180); // ~14 deg, near
    settle(w2);
    eq(w2.aimAssist(w2.cars[0], w2.cars[0].body.pos, v3(0, 0, 1), 15, 78).target?.id, 1, "smaller angle first");
    // near-equal angles: the nearer
    place(w2, 1, 4, 80, 180);
    place(w2, 2, 2, 40, 180);
    settle(w2, 5);
    eq(w2.aimAssist(w2.cars[0], w2.cars[0].body.pos, v3(0, 0, 1), 15, 78).target?.id, 2, "tie: nearer");
    // outside the cone or behind a wall: straight ahead
    const w3 = make(["vortex", "vortex"], "pea");
    place(w3, 0, 0, 0);
    place(w3, 1, 14, 40, 180); // ~19 deg
    settle(w3);
    step(w3, [{ fire: true }]);
    const s3 = w3.shots.find((x) => x.owner === 0)!;
    ok(Math.abs(s3.vel.x) < 1e-6 * Math.abs(s3.vel.z) + 0.05, `straight: vx ${s3.vel.x}`);
    const w4 = make(["vortex", "vortex"], "pea");
    place(w4, 0, 0, 140);
    place(w4, 1, -3, 160, 180); // behind the wall
    settle(w4);
    eq(w4.aimAssist(w4.cars[0], w4.cars[0].body.pos, v3(0, 0, 1), 15, 78).target, null, "no target through a wall");
  });

  for (const shooter of ["stomper", "freighter"])
    for (const kind of ["plasma", "pea", "gatling"] as const)
      test(`pitch assist: a ${shooter} hits a low Apex with the ${kind} at 5, 15 and 30 m on flat ground`, () => {
        for (const d of [5, 15, 30]) {
          const w = make([shooter, "apex"], kind, (T) => (T.weapons.gatling.spreadDeg = 0));
          place(w, 0, 0, 0);
          place(w, 1, 0, d + 2, 90);
          settle(w);
          const hp = w.cars[1].hp;
          let hit = false;
          step(w, [{ fire: true }]);
          for (let k = 0; k < 60 && !hit; k++) for (const e of step(w)) if (e.type === "hit" && e.car === 1) hit = true;
          ok(hit && w.cars[1].hp < hp, `${d} m: missed`);
        }
      });

  test("pitch assist: level with no target; capped at aim.pitchDeg", () => {
    const w = make(["stomper", "apex"], "plasma");
    place(w, 0, 0, 0);
    place(w, 1, 60, 0, 90); // off to the side: no target
    settle(w);
    const a = w.aimAssist(w.cars[0], w.cars[0].body.pos, v3(0, 0, 1), 2.2, 150);
    ok(a.target === null && Math.abs(a.dir.y) < 1e-9, "level");
    place(w, 1, 0, 3, 90); // very close and low: wants more than the cap
    settle(w, 5);
    const from = v3(0, 4, 0);
    const b = w.aimAssist(w.cars[0], from, v3(0, 0, 1), 2.2, 150);
    const deg = (Math.asin(b.dir.y) * 180) / Math.PI;
    ok(Math.abs(deg + w.T.aim.pitchDeg) < 0.01, `capped down: ${deg}`);
  });

  for (const [name, axis, ang, z, y, gas] of [
    ["on its roof", v3(0, 0, 1), Math.PI, 0, 1.4, 0],
    ["on its side", v3(0, 0, 1), Math.PI / 2, 0, 1.4, 0],
    ["nose up a wall (driving into it)", v3(1, 0, 0), -1.2, 147.2, 2.2, 0.3],
    ["tail up a wall", v3(1, 0, 0), 1.2, 147.2, 2.2, 0.3],
  ] as const)
    test(`sonic: firing it ${name} rights the car onto its wheels`, () => {
      // the car's own righting and tip assist off: this tests the sonic's (car.rightLift, docs/decisions.md Flips)
      const w = make(["vortex"], "sonic", (T) => Object.assign(T.car, { rightLift: 0, tipAssist: 0 }));
      const c = w.cars[0];
      c.body = newCarBody(c.T, v3(0, y, z), qAxisAngle(axis, ang));
      for (let k = 0; k < 40; k++) step(w, [{ throttle: gas }]);
      ok(upOf(c.body.q).y < 0.8, `starts off its wheels: up.y ${upOf(c.body.q).y.toFixed(2)}`);
      step(w, [{ fire: true }]);
      let maxY = 0;
      for (let k = 0; k < 150; k++) {
        step(w);
        maxY = Math.max(maxY, c.body.pos.y);
      }
      ok(c.alive, "not wrecked");
      ok(upOf(c.body.q).y > 0.9 && wheelsDown(c.body) >= 3, `upright: up.y ${upOf(c.body.q).y.toFixed(2)}`);
      ok(maxY < 4, `not launched absurdly: peak ${maxY.toFixed(1)} m`);
    });

  for (const [frame, hits] of [
    ["light", 3],
    ["stock", 4],
    ["heavy", 4],
  ] as const)
    test(`missiles: ten a pickup, ${hits} direct hits kill a ${frame} frame`, () => {
      const w = make(["interceptor", "interceptor"], "missile", undefined, {}, ["stock", frame]);
      eq(w.cars[0].ammo, 10, "ten");
      place(w, 0, 0, 0);
      place(w, 1, 0, 30, 90);
      settle(w, 20);
      let n = 0;
      while (w.cars[1].alive && n < 8) {
        const before = w.cars[1].hp;
        step(w, [{ fire: true }]);
        n++;
        for (let k = 0; k < 60; k++) step(w);
        ok(!w.cars[1].alive || w.cars[1].hp < before, `missile ${n} hit`);
        place(w, 1, 0, 30, 90); // undo the shove
        settle(w, 10);
      }
      eq(n, hits, "hits to kill");
    });

  test("missiles: a sustained stream (about one a second), small blast and shove", () => {
    const w = make(["vortex", "vortex"], "missile");
    const M = w.T.weapons.missile;
    ok(
      M.refire >= 0.85 && M.refire <= 1.1 && M.radius <= 2.5 && M.damage >= 25 && M.damage <= 34,
      "small, ~1 a second",
    );
    place(w, 0, 0, 0);
    settle(w, 10);
    let shots = 0;
    for (let k = 0; k < 60 * 2; k++) for (const e of step(w, [{ fire: true }])) if (e.type === "fire") shots++;
    ok(shots >= 2 && shots <= 3, `${shots} in 2 s`);
  });

  test("missiles: lose the lock behind cover and don't re-lock", () => {
    const w = make(["vortex", "vortex"], "missile");
    place(w, 0, 0, 100);
    place(w, 1, -12, 135, 270); // ahead-left (inside the lock cone), then moved behind the wall at z 149-151
    settle(w, 10);
    step(w, [{ fire: true }]);
    const s = w.shots.find((x) => x.kind === "missile")!;
    eq(s.target, 1, "locked");
    place(w, 1, -10, 160, 90); // now behind the wall
    for (let k = 0; k < 40 && w.shots.includes(s); k++) step(w);
    ok(!w.shots.includes(s) || s.target === -2, `lost: target ${s.target}`);
    eq(w.cars[1].hp, w.cars[1].T.car.hp, "unhurt behind cover");
  });

  test("missiles: a target that turns inside it (past breakDeg) breaks the lock", () => {
    const w = make(["vortex", "vortex"], "missile");
    place(w, 0, 0, 0);
    place(w, 1, 0, 40, 90);
    settle(w, 10);
    step(w, [{ fire: true }]);
    const s = w.shots.find((x) => x.kind === "missile")!;
    eq(s.target, 1, "locked");
    place(w, 1, 0, s.pos.z - 6, 90); // jumps behind the missile (a pass)
    step(w);
    eq(s.target, -2, "broken");
  });

  test("start spawns: random per match seed (same seed same spawns), far apart, teammates apart, spawnAt overrides", () => {
    const sp = Array.from({ length: 8 }, (_, i) => ({
      p: [Math.cos((i * Math.PI) / 4) * 100, 1.2, Math.sin((i * Math.PI) / 4) * 100],
    }));
    const runs = new Set<string>();
    for (let seed = 1; seed <= 40; seed++) {
      const a = startSpawns(sp, 4, seed);
      eq(a.join(), startSpawns(sp, 4, seed).join(), "same seed");
      eq(new Set(a).size, 4, "distinct");
      let min = Infinity;
      for (const i of a)
        for (const j of a)
          if (i !== j) min = Math.min(min, Math.hypot(sp[i].p[0] - sp[j].p[0], sp[i].p[2] - sp[j].p[2]));
      ok(min > 100, `seed ${seed}: min spacing ${min.toFixed(0)} m`); // an 8-spot ring: never neighbours
      runs.add(a.join());
    }
    ok(runs.size >= 10, `${runs.size} different starts in 40 seeds`);
    const two = new Set<string>();
    for (let seed = 1; seed <= 20; seed++) {
      const [a, b] = startSpawns(sp, 2, seed);
      ok(Math.abs(a - b) === 4, "two players start opposite");
      two.add(`${a}`);
    }
    ok(two.size >= 4, "player 1 doesn't always start on the same spot");
    // the world uses it, spawnAt still wins
    const w = new World({
      arena: OPEN,
      players: [{ team: 0 }, { team: 1 }, { team: 2 }],
      seed: 4,
      tuning: defaultTuning(),
    });
    const want = startSpawns(OPEN.spawns, 3, 4);
    w.cars.forEach((c, i) => ok(Math.abs(c.body.pos.x - OPEN.spawns[want[i]].p[0]) < 0.5, `car ${i} on its spawn`));
    const f = make(["vortex", "vortex"], "pea");
    ok(Math.abs(f.cars[1].body.pos.x - 200) < 0.5, "spawnAt overrides");
  });

  test("sonic: a sphere: fired in the air it hits the car below, slamming it down and away; a car on a deck above is hit and thrown up", () => {
    const w = make(["vortex", "apex", "apex"], "sonic");
    place(w, 1, 4, 0); // on the floor, 4 m to the side
    place(w, 2, -40, 0);
    settle(w, 30);
    // the shooter 12 m up, about to fire
    w.cars[0].body = newCarBody(w.cars[0].T, v3(0, 13, 0), qYaw(0));
    w.cars[0].body.vel = v3(0, 0, 0);
    step(w, [{ fire: true }]);
    const v0 = { ...w.cars[1].body.vel };
    let hitAt = -1;
    for (let k = 0; k < 60 && hitAt < 0; k++)
      for (const e of step(w)) if (e.type === "hit" && e.car === 1 && e.weapon === "sonic") hitAt = k;
    ok(hitAt >= 0, "the car below was hit");
    const dv = { x: w.cars[1].body.vel.x - v0.x, y: w.cars[1].body.vel.y - v0.y };
    ok(dv.x > 1, `pushed away from under the blast: dvx ${dv.x.toFixed(1)}`);
    // above: a car on top of a tower block, the shooter at its foot
    const u = make(["vortex", "apex"], "sonic");
    place(u, 0, 0, 0);
    settle(u, 30);
    u.cars[1].body = newCarBody(u.cars[1].T, v3(3, 10, 0), qYaw(0));
    u.cars[1].body.vel = v3(0, 0, 0);
    step(u, [{ fire: true }]);
    let up = -1;
    for (let k = 0; k < 40; k++) {
      for (const e of step(u)) if (e.type === "hit" && e.car === 1) up = u.cars[1].body.vel.y;
      if (up !== -1) break;
    }
    ok(up > 2, `the car above is thrown up: vy ${up.toFixed(1)}`);
  });

  test("sonic: the knock is radial in 3D (beside: up and out; below the centre: out and down, no lift)", () => {
    for (const above of [0, 7]) {
      const w = make(["vortex", "apex"], "sonic");
      place(w, 0, 0, 0);
      place(w, 1, 8, 0);
      settle(w, 30);
      if (above) w.cars[0].body = newCarBody(w.cars[0].T, v3(0, 1.2 + above, 0), qYaw(0));
      step(w, [{ fire: true }]);
      let dv: { x: number; y: number } | null = null;
      for (let k = 0; k < 40 && !dv; k++) {
        const v0 = { ...w.cars[1].body.vel };
        for (const e of step(w))
          if (e.type === "hit" && e.car === 1) dv = { x: w.cars[1].body.vel.x - v0.x, y: w.cars[1].body.vel.y - v0.y };
      }
      ok(dv && dv.x > 2, `out: ${dv?.x.toFixed(1)}`);
      if (!above) ok(dv!.y > 2, `level: up (${dv!.y.toFixed(1)})`);
      else ok(dv!.y < 0, `below the centre: down (${dv!.y.toFixed(1)})`);
    }
  });

  test("sonic: a hit throws the car out, over itself and back onto its wheels, out of the next blast's best reach, whichever way it stood", () => {
    const S = defaultTuning().weapons.sonic;
    for (const car of ["apex", "vortex", "stomper"])
      for (const yaw of [0, 60, 90, 180])
        for (const d of [6, 15]) {
          const w = make(["vortex", car], "sonic");
          place(w, 0, 0, 0);
          place(w, 1, d, 0);
          settle(w, 30);
          const b = w.cars[1].body;
          b.q = qYaw((yaw * Math.PI) / 180);
          step(w, [{ fire: true }]);
          let over = false,
            landed = -1,
            fastest = 0;
          for (let k = 0; k < Math.round(S.refire / w.dt); k++) {
            step(w);
            if (upOf(b.q).y < -0.9) over = true;
            if (landed < 0 && over && (wheelsDown(b) > 0 || b.bodyContact)) landed = upOf(b.q).y;
            fastest = Math.max(fastest, b.vel.x);
          }
          const at = `${car}, yaw ${yaw}, ${d} m`;
          ok(over, `${at}: goes over itself`);
          ok(landed > 0.9, `${at}: comes down on its wheels (${landed.toFixed(2)})`);
          ok(fastest > (d === 6 ? 20 : 14), `${at}: thrown at ${fastest.toFixed(0)} m/s`);
          ok(b.pos.x - d > (d === 6 ? 22 : 15), `${at}: ${(b.pos.x - d).toFixed(0)} m by the next blast`);
          // (a light car is still on its landing's bounce)
          settle(w, 20);
          ok(wheelsDown(b) >= 3 && upOf(b.q).y > 0.9, `${at}: on its wheels`);
        }
  });

  test("sonic: right beside the shooter it is a kill from full health, then it falls off without a step", () => {
    const S = defaultTuning().weapons.sonic;
    for (const hp of [83, 100, 127]) {
      eq(sonicHarm(S, 0, hp), hp, `${hp}: all of it at the centre`);
      eq(sonicHarm(S, S.core, hp), hp, `${hp}: and to the core's edge`);
      let last = hp;
      for (let d = S.core; d <= S.harmRadius + 1; d += 0.1) {
        const h = sonicHarm(S, d, hp);
        ok(h <= last + 1e-9 && last - h < 7, `${hp}, ${d.toFixed(1)} m: ${last.toFixed(1)} -> ${h.toFixed(1)}`);
        last = h;
      }
      eq(last, 0, "nothing past the rim");
    }
    const near = (d: number) => Math.round(sonicHarm(S, d, 100));
    eq([3, 4, 6, 10, 15, 20, 28].map(near).join(), "100,100,75,49,35,22,5", "the curve for a car of 100");
    eq(sonicHarm(S, 0, 400), S.coreMax, "a Juggernaut lives");
    // in the world: side by side, nose to tail (4.5 m, touching), a car's length between them; the toughest build; a shield
    const hit = (d: number, yaw: number, car: string, frame: string, shield = false) => {
      const w = make(["vortex", car], "sonic", undefined, {}, ["stock", frame]);
      place(w, 0, 0, 0);
      place(w, 1, d, 0, yaw);
      settle(w, 20);
      w.cars[1].shieldUntil = shield ? w.time + 30 : 0;
      const hp = w.cars[1].hp;
      step(w, [{ fire: true }]);
      for (let k = 0; k < 30; k++) step(w);
      return { alive: w.cars[1].alive, lost: (hp - w.cars[1].hp) / hp };
    };
    for (const [car, frame] of [
      ["pip", "stock"],
      ["vortex", "stock"],
      ["stomper", "heavy"],
    ]) {
      ok(!hit(2.3, 0, car, frame).alive, `${car}: side by side`);
      ok(!hit(4.6, 90, car, frame).alive, `${car}: nose to tail`);
      ok(hit(9, 90, car, frame).alive, `${car}: a car's length off`);
      const s = hit(3, 0, car, frame, true);
      ok(s.alive && Math.abs(s.lost - 0.25) < 0.01, `${car}: a shield lets a quarter through (${s.lost.toFixed(2)})`);
    }
  });

  test("sonic: twice over close in, once further off, end over end when hit from the front or behind, a tilt at its far end", () => {
    const S = defaultTuning().weapons.sonic;
    const turns = (d: number, yaw: number) => {
      const w = make(["vortex", "vortex"], "sonic");
      place(w, 0, 0, 0);
      place(w, 1, d, 0, yaw);
      settle(w, 30);
      step(w, [{ fire: true }]);
      for (let k = 0; k < 40; k++)
        if (step(w).some((e) => e.type === "hit" && e.weapon === "sonic")) {
          const b = w.cars[1].body;
          return `${Math.round(Math.abs(b.tumble) / (2 * Math.PI))}${b.tumbleEnd ? "e" : ""}`;
        }
      return "missed";
    };
    eq([turns(6, 0), turns(14, 0), turns(6, 90), turns(14, 270), turns(25, 0)].join(), `${S.rolls},1,1e,1e,0`, "turns");
  });

  test("sonic: a shooter at speed throws harder, and nobody is thrown faster than `most`", () => {
    const S = defaultTuning().weapons.sonic;
    const thrown = (speed: number) => {
      const w = make(["vortex", "apex"], "sonic");
      place(w, 0, 0, 0);
      place(w, 1, 8, 0);
      settle(w, 30);
      w.cars[0].body.q = qYaw(Math.PI / 2);
      w.cars[0].body.vel = v3(speed, 0, 0);
      step(w, [{ fire: true }]);
      // (as the blast leaves it: a fast shooter runs into it right after)
      for (let k = 0; k < 30; k++)
        if (step(w).some((e) => e.type === "hit" && e.weapon === "sonic")) return w.cars[1].body.vel.x;
      return 0;
    };
    const [still, chased] = [thrown(0), thrown(30)];
    ok(chased > still + 5, `standing ${still.toFixed(0)}, at 30 m/s ${chased.toFixed(0)}`);
    ok(thrown(70) < S.most + 1, "capped");
  });

  test("RPG round / missile in flight: the nose exactly along the velocity at any roll, the nozzle straight behind", () => {
    const dirs = [
      [0, 0, 1],
      [1, 0, 0],
      [0.6, -0.2, Math.sqrt(0.6)],
      [-0.3, 0.9, -Math.sqrt(1 - 0.9)],
      [0, 0, -1],
    ];
    for (const kind of ["rocket", "missile"] as const) {
      const pts = (projData.items as Record<string, { points: Record<string, number[]> }>)[kind].points;
      for (const d of dirs) {
        const n = new THREE.Vector3(...d).normalize();
        for (const roll of [0, 1.1, 4]) {
          const q = flightPose(new THREE.Quaternion(), n.x, n.y, n.z, roll);
          const nose = new THREE.Vector3(0, 0, 1).applyQuaternion(q);
          ok(nose.distanceTo(n) < 1e-6, `${kind} nose off by ${nose.distanceTo(n)}`);
          const tail = new THREE.Vector3(...pts.nozzle).applyQuaternion(q);
          ok(
            tail.dot(n) < -0.4 && tail.clone().addScaledVector(n, -tail.dot(n)).length() < 0.05,
            `${kind}: nozzle behind`,
          );
        }
      }
    }
  });

  test("missiles: lock only inside the shooter's forward cone (in sight); none: straight", () => {
    const L = defaultTuning().weapons.missile.lockDeg;
    for (const [x, z, want] of [
      [10, 40, 1], // 14 deg
      [25, 40, -1], // 32 deg: outside
    ] as const) {
      const w = make(["vortex", "vortex"], "missile");
      place(w, 0, 0, 0);
      place(w, 1, x, z, 90);
      settle(w, 10);
      step(w, [{ fire: true }]);
      const s = w.shots.find((q) => q.kind === "missile")!;
      eq(s.target, want, `${((Math.atan2(x, z) * 180) / Math.PI).toFixed(0)} deg vs ${L}`);
      if (want < 0) {
        const v0 = { ...s.vel };
        for (let k = 0; k < 30 && w.shots.includes(s); k++) step(w);
        ok(Math.abs(s.vel.x / Math.hypot(s.vel.x, s.vel.z) - v0.x / Math.hypot(v0.x, v0.z)) < 1e-6, "straight");
      }
    }
  });

  test("missiles: follow a target roughly ahead but can't U-turn; a hard turn past it breaks the lock", () => {
    const M = defaultTuning().weapons.missile;
    // turning circle at speed: no hairpins inside ~30 m
    ok(M.speed / M.turn > 30, `turning radius ${(M.speed / M.turn).toFixed(0)} m`);
    const w = make(["vortex", "vortex"], "missile");
    place(w, 0, 0, 0);
    place(w, 1, 0, 30, 90);
    settle(w, 10);
    step(w, [{ fire: true }]);
    const s = w.shots.find((q) => q.kind === "missile")!;
    eq(s.target, 1, "locked");
    // the target jumps 10 m behind the missile's flank: it would need a near U-turn
    for (let k = 0; k < 8; k++) step(w);
    place(w, 1, 8, s.pos.z - 8, 90);
    for (let k = 0; k < 120 && w.shots.includes(s); k++) step(w);
    eq(w.cars[1].hp, w.cars[1].T.car.hp, "dodged");
  });

  test("plasma: 5 bolts, a hit kills any car (light to heavy frames); a shield or the respawn shield blocks it", () => {
    for (const frame of ["light", "heavy"]) {
      const w = make(["vortex", "freighter"], "plasma", undefined, {}, ["stock", frame]);
      eq(w.cars[0].ammo, 5, "five bolts");
      place(w, 0, 0, 0);
      place(w, 1, 0, 30, 90);
      settle(w, 10);
      step(w, [{ fire: true }]);
      for (let k = 0; k < 40; k++) step(w);
      ok(!w.cars[1].alive, `${frame}: one hit`);
    }
    const sh = make(["vortex", "vortex"], "plasma");
    place(sh, 0, 0, 0);
    place(sh, 1, 0, 30, 90);
    settle(sh, 10);
    sh.cars[1].shieldUntil = sh.time + 10;
    step(sh, [{ fire: true }]);
    for (let k = 0; k < 40; k++) step(sh);
    ok(sh.cars[1].alive && sh.cars[1].hp > 80, `shielded: hp ${sh.cars[1].hp}`);
    const sp = make(["vortex", "vortex"], "plasma");
    place(sp, 0, 0, 0);
    place(sp, 1, 0, 30, 90);
    settle(sp, 10);
    sp.cars[1].safeUntil = sp.time + 10;
    step(sp, [{ fire: true }]);
    for (let k = 0; k < 40; k++) step(sp);
    eq(sp.cars[1].hp, sp.cars[1].T.car.hp, "spawn-protected");
    const P = defaultTuning().weapons.plasma;
    ok(P.speed <= 110, `dodgeable: ${P.speed} m/s (${(40 / P.speed).toFixed(2)} s over 40 m)`);
  });

  test("rocket: a direct hit does what a plasma bolt does (any frame, shields, damage rules); a near miss doesn't kill", () => {
    const hit = (
      kind: "plasma" | "rocket",
      frame: string,
      rules: Record<string, number>,
      prep?: (w: World) => void,
    ) => {
      const w = make(["vortex", "freighter"], kind, undefined, rules, ["stock", frame]);
      place(w, 0, 0, 0);
      place(w, 1, 0, 30, 90);
      settle(w, 10);
      prep?.(w);
      let dmg = 0;
      for (let k = 0; k < 90 && !dmg; k++)
        for (const e of step(w, [{ fire: k === 0 }]))
          if (e.type === "hit" && e.car === 1 && e.weapon === kind) dmg = e.dmg;
      return { dmg, alive: w.cars[1].alive };
    };
    for (const frame of ["light", "stock", "heavy"])
      for (const rules of [{}, { damage: 0.5 }, { hp: 2 }] as Record<string, number>[]) {
        const r = hit("rocket", frame, rules);
        const p = hit("plasma", frame, rules);
        ok(!r.alive && !p.alive, `${frame} ${JSON.stringify(rules)}: one shot`);
        eq(r.dmg, p.dmg, `${frame} ${JSON.stringify(rules)}: the same damage`);
      }
    const shield = (w: World) => void (w.cars[1].shieldUntil = w.time + 10);
    const r = hit("rocket", "stock", {}, shield);
    ok(r.alive && r.dmg > 0, "a shield stops it");
    eq(r.dmg, hit("plasma", "stock", {}, shield).dmg, "shielded: the same damage");
    const safe = hit("rocket", "stock", {}, (w) => void (w.cars[1].safeUntil = w.time + 10));
    ok(safe.alive && safe.dmg === 0, "spawn-protected");
    const w = make(["vortex", "vortex", "vortex"], "rocket");
    const R = w.T.weapons.rocket;
    place(w, 0, 0, -60);
    place(w, 1, 0, 0);
    place(w, 2, 3, 0);
    settle(w, 10);
    w.explode(w.cars[1].body.pos, R.radius, R.damage, R.edgeDamage, 0, "rocket", w.cars[1], { hit: 9999 });
    ok(!w.cars[1].alive && w.cars[2].alive, "the car beside it only takes the splash");
    ok(w.cars[2].hp >= w.cars[2].T.car.hp - R.damage && w.cars[2].hp < w.cars[2].T.car.hp, `splash: ${w.cars[2].hp}`);
  });

  test("sonic: an upright car isn't hopped by its own blast", () => {
    const w = make(["vortex"], "sonic");
    place(w, 0, 0, 0);
    settle(w);
    step(w, [{ fire: true }]);
    ok(Math.abs(w.cars[0].body.vel.y) < 0.5, `vy ${w.cars[0].body.vel.y}`);
  });
}
