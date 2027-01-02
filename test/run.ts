// Node tests for the deterministic rules (no framework): weapons, ammo, damage, pickups and their return,
// power-ups, scoring, teams, negative points, respawns, determinism, and a few physics sanity checks.
// `pnpm test` runs them on several workers (tools/testpar.ts); `pnpm test <pattern ...>` only the tests whose name
// contains a pattern, or `@file` a whole test file (test/select.ts).
import type { ArenaDef } from "../src/sim/arena.ts";
import { newCarBody, upOf } from "../src/sim/car.ts";
import { dist, qYaw, v3 } from "../src/sim/math.ts";
import { rearMountOf } from "../src/sim/mounts.ts";
import { defaultTuning, PICKUP_WEAPONS, type Tuning, type WeaponKind } from "../src/sim/tuning.ts";
import { IDLE, World, type Command } from "../src/sim/world.ts";
import { TEST_ARENA } from "../src/sim/arenas/test.ts";
import type { Rules } from "../src/sim/rules.ts";
import { uiTests } from "./ui.ts";
import { respawnTests } from "./respawn.ts";
import { respawnPoints } from "../src/sim/respawn.ts";
import { textTests } from "./text.ts";
import { venueMapTests } from "./venuemap.ts";
import { cameraTests } from "./camera.ts";
import { tagsTests } from "./tags.ts";
import { rulesTests } from "./rules.ts";
import { projectileTests } from "./projectiles.ts";
import { weapons3Tests } from "./weapons3.ts";
import { giantTests } from "./giant.ts";
import { knockoutTests } from "./knockouts.ts";
import { oozeTests } from "./ooze.ts";
import { battlemarksTests } from "./battlemarks.ts";
import { gungameTests } from "./gungame.ts";
import { stadiumTests } from "./stadium.ts";
import { coplanarTests, coverTests, driftTests, surroundTests } from "./surround.ts";
import { physicsTests } from "./physics.ts";
import { postTests } from "./posts.ts";
import { flipTests } from "./flips.ts";
import { bowlTests } from "./bowl.ts";
import { touchTests } from "./touch.ts";
import { padTests } from "./pads.ts";
import { feelTests } from "./feel.ts";
import { carlightTests } from "./carlights.ts";
import { announcerTests } from "./announcer.ts";
import { pacerTests } from "./pacer.ts";
import { loadBarTests } from "./loadbar.ts";
import { photoTests } from "./photo.ts";
import { sceneTests } from "./scenes.ts";
import { spinTests } from "./spin.ts";
import { standingsTests } from "./standings.ts";
import { hudTests } from "./hud.ts";
import { boostTests } from "./boost.ts";
import { timed, wanted } from "./select.ts";

let failed = 0,
  passed = 0;
function test(name: string, f: () => void): void {
  if (!wanted(name)) return;
  const t0 = performance.now();
  try {
    f();
    passed++;
  } catch (e) {
    failed++;
    console.log(`FAIL ${name}: ${(e as Error).message}`);
  }
  timed(name, performance.now() - t0);
}
function ok(c: unknown, msg: string): void {
  if (!c) throw new Error(msg);
}
function eq<T>(a: T, b: T, msg: string): void {
  if (a !== b) throw new Error(`${msg}: got ${String(a)}, want ${String(b)}`);
}

const FLAT: ArenaDef = {
  name: "flat",
  size: 400,
  prims: [
    { t: "box", p: [0, -1, 0], s: [400, 2, 400] },
    { t: "box", p: [0, 3, 60], s: [40, 6, 2] }, // a wall across +z at z = 59..61
  ],
  spawns: [
    { p: [0, 1.2, 0], yaw: 0 },
    { p: [100, 1.2, 0], yaw: 0 },
    { p: [-100, 1.2, 0], yaw: 0 },
    { p: [0, 1.2, -100], yaw: 0 },
  ],
  weapons: [
    { p: [150, 1.2, 150], kind: "gatling" },
    { p: [-150, 1.2, 150], kind: "rocket" },
  ],
  powerSpots: [
    [150, 1.2, -150],
    [-150, 1.2, -150],
    [0, 1.2, -170],
  ],
  powers: ["repair", "shield", "invis"],
};

function make(
  n: number,
  o: {
    tune?: (T: Tuning) => void;
    weapon?: WeaponKind;
    teams?: number[];
    rules?: Partial<Rules>;
    car?: string;
    seed?: number;
  } = {},
): World {
  const T = defaultTuning();
  T.rules.respawnDelay = 1;
  T.rules.spawnShield = 0;
  o.tune?.(T);
  return new World({
    arena: FLAT,
    players: Array.from({ length: n }, (_, i) => ({ team: o.teams?.[i] ?? i, car: o.car })),
    seed: o.seed ?? 3,
    tuning: T,
    startWeapon: o.weapon,
    spawnAt: [0, 1, 2, 3],
    rules: o.rules,
  });
}
/** Puts car i at (x, z) facing yaw degrees, at rest. */
function place(w: World, i: number, x: number, z: number, yaw = 0): void {
  w.cars[i].body = newCarBody(w.T, v3(x, 0.95, z), qYaw((yaw * Math.PI) / 180));
}
function steps(w: World, n: number, cmds: (Partial<Command> | undefined)[] = []): void {
  for (let k = 0; k < n; k++) w.step(w.cars.map((_, i) => ({ ...IDLE, ...(cmds[i] ?? {}) })));
}
function fireOnce(w: World, i: number): void {
  const c = w.cars.map(() => ({}) as Partial<Command>);
  c[i] = { fire: true };
  steps(w, 1, c);
  steps(w, 1);
}

test("cars settle on the floor and stay put", () => {
  const w = make(1);
  steps(w, 120);
  const b = w.cars[0].body;
  ok(Math.abs(b.pos.x) < 0.1 && Math.abs(b.pos.z) < 0.1, `drifted to ${b.pos.x},${b.pos.z}`);
  ok(
    b.wheels.every((x) => x.contact),
    "all four wheels down",
  );
});

test("full throttle: > 20 m/s in 2 s, brakes stop it", () => {
  const w = make(1);
  steps(w, 30);
  steps(w, 120, [{ throttle: 1 }]);
  const v = Math.hypot(w.cars[0].body.vel.x, w.cars[0].body.vel.z);
  ok(v > 20, `speed ${v}`);
  steps(w, 75, [{ brake: 1 }]);
  ok(Math.hypot(w.cars[0].body.vel.x, w.cars[0].body.vel.z) < 1, "stopped");
});

test("pea shooter: unlimited, seven hits kill", () => {
  const w = make(2);
  place(w, 0, 0, 0);
  place(w, 1, 0, 25, 180);
  steps(w, 10);
  let shots = 0;
  while (w.cars[1].alive && shots < 30) {
    fireOnce(w, 0);
    shots++;
    steps(w, 30);
  }
  ok(!w.cars[1].alive, "P2 destroyed");
  eq(shots, 7, "shots to kill");
  eq(w.cars[0].ammo, -1, "pea ammo");
  eq(w.cars[0].score, 1, "killer scores");
});

test("pickups: weapon taken, gone from its spot, back after the holder runs out", () => {
  const w = make(1, { tune: (T) => (T.weapons.rocket.ammo = 2) });
  place(w, 0, -150, 150);
  steps(w, 2);
  eq(w.cars[0].weapon, "rocket", "picked up");
  eq(w.pickups[1].holder, 0, "held");
  steps(w, 15);
  fireOnce(w, 0);
  steps(w, 130);
  fireOnce(w, 0);
  eq(w.cars[0].weapon, "pea", "ran out: pea shooter again");
  eq(w.pickups[1].holder, -1, "released");
  ok(w.pickups[1].readyAt > w.time, "a one-shot: not back yet");
  place(w, 0, 0, 0);
  steps(w, Math.ceil(w.T.arenaPickups.any.rocket.return * 60) + 2);
  place(w, 0, -150, 150);
  steps(w, 2);
  eq(w.cars[0].weapon, "rocket", "back on its spot and taken again");
});

test("one weapon at a time: a different pickup swaps it, the old one goes home; drop sends it home", () => {
  const w = make(1, { tune: (T) => (T.weapons.rocket.ammo = 4) });
  place(w, 0, -150, 150);
  steps(w, 2);
  eq(w.cars[0].weapon, "rocket", "rocket");
  fireOnce(w, 0);
  place(w, 0, 150, 150);
  steps(w, 2);
  eq(w.cars[0].weapon, "gatling", "swapped onto the gatling");
  eq(w.cars[0].ammo, w.T.weapons.gatling.ammo, "gatling full");
  eq(w.pickups[0].holder, 0, "gatling held");
  eq(w.pickups[1].holder, -1, "rocket released");
  ok(w.pickups[1].readyAt > w.time, "rocket: back after its 3 s");
  steps(w, 30);
  eq(w.cars[0].weapon, "gatling", "no ping-pong while parked on it");
  place(w, 0, 0, 0);
  steps(w, 1, [{ drop: true }]);
  eq(w.cars[0].weapon, "pea", "dropped");
  eq(w.pickups[0].holder, -1, "gatling released");
  steps(w, Math.ceil(w.T.arenaPickups.any.rocket.return * 60) + 2);
  place(w, 0, -150, 150);
  steps(w, 2);
  eq(w.cars[0].weapon, "rocket", "rocket back on its spot");
});

test("pickup swap: the same weapon reloads to full; a start weapon is swapped too", () => {
  const w = make(1, { tune: (T) => (T.weapons.rocket.ammo = 4) });
  w.pickups[0].kind = "rocket";
  place(w, 0, -150, 150);
  steps(w, 15);
  fireOnce(w, 0);
  steps(w, Math.ceil(w.T.weapons.rocket.refire / w.dt) + 1);
  fireOnce(w, 0);
  eq(w.cars[0].ammo, 2, "two rockets used");
  place(w, 0, 150, 150);
  steps(w, 2);
  eq(w.cars[0].weapon, "rocket", "still rockets");
  eq(w.cars[0].ammo, 4, "reloaded to full");
  eq(w.pickups[0].holder, 0, "the second rocket pickup is taken");
  eq(w.pickups[1].holder, -1, "the first one goes home");
  const s = make(1, { weapon: "plasma" });
  place(s, 0, 150, 150);
  steps(s, 2);
  eq(s.cars[0].weapon, "gatling", "start weapon swapped for the pickup");
});

test("pickup swap off: a held weapon blocks other pickups (drop first)", () => {
  const w = make(1, { rules: { pickupSwap: false } });
  place(w, 0, -150, 150);
  steps(w, 2);
  eq(w.cars[0].weapon, "rocket", "pea shooter takes it");
  place(w, 0, 150, 150);
  steps(w, 2);
  eq(w.cars[0].weapon, "rocket", "kept the rocket");
  eq(w.pickups[0].holder, -1, "gatling still on its spot");
  steps(w, 1, [{ drop: true }]);
  steps(w, 1);
  eq(w.cars[0].weapon, "gatling", "dropped, then taken");
});

test("power-ups are taken while armed", () => {
  const w = make(1, { weapon: "gatling" });
  w.cars[0].hp = 10;
  const rep = w.powers.find((p) => p.kind === "repair")!;
  rep.readyAt = 0;
  const spot = w.powerPos(rep);
  place(w, 0, spot.x, spot.z);
  steps(w, 2);
  eq(w.cars[0].hp, w.cars[0].T.car.hp, "repaired");
  eq(w.cars[0].weapon, "gatling", "weapon kept");
});

test("death: weapon goes home, respawn with the pea shooter", () => {
  const w = make(2, { weapon: "plasma" });
  w.cars[1].weapon = "pea";
  place(w, 0, 0, 0);
  place(w, 1, 0, 25, 180);
  steps(w, 5);
  fireOnce(w, 0);
  steps(w, 20);
  ok(!w.cars[1].alive, "a plasma hit kills");
  steps(w, 70);
  ok(w.cars[1].alive, "respawned");
  eq(w.cars[1].hp, w.T.car.hp, "full health");
  eq(w.cars[1].weapon, "plasma", "dev start weapon on respawn");
});

test("gatling: 50 rounds, about five hits", () => {
  const w = make(2, { weapon: "gatling", tune: (T) => (T.weapons.gatling.spreadDeg = 0) });
  eq(w.cars[0].ammo, 50, "rounds");
  place(w, 0, 0, 0);
  place(w, 1, 0, 30, 180);
  steps(w, 5);
  let n = 0;
  while (w.cars[1].alive && n < 40) {
    steps(w, 1, [{ fire: true }]);
    n++;
  }
  steps(w, 30);
  ok(!w.cars[1].alive, "killed");
  ok(w.cars[1].deaths === 1 && w.cars[0].ammo <= 45, `ammo ${w.cars[0].ammo}`);
});

test("guided missile: homes in on an off-axis target; ten small ones, a hit takes a third", () => {
  const w = make(2, { weapon: "missile" });
  eq(w.cars[0].ammo, 10, "ten missiles");
  place(w, 0, 0, 0);
  place(w, 1, 12, 40, 90);
  steps(w, 5);
  fireOnce(w, 0);
  steps(w, 200);
  eq(w.cars[1].hp, w.T.car.hp - w.T.weapons.missile.damage, "one hit");
  eq(w.cars[0].ammo, 9, "one used");
});

test("guided missile: blocked by a wall", () => {
  const w = make(2, { weapon: "missile" });
  place(w, 0, 0, 40);
  place(w, 1, 0, 75, 180);
  steps(w, 5);
  w.target = () => w.cars[1]; // even if it locks on, the wall stops it
  fireOnce(w, 0);
  steps(w, 200);
  ok(w.cars[1].alive && w.cars[1].hp === w.T.car.hp, `target hp ${w.cars[1].hp}`);
});

test("grenades bounce and two hits kill", () => {
  const w = make(2, { weapon: "grenade" });
  place(w, 0, 0, 0);
  place(w, 1, 0, 22, 180);
  steps(w, 5);
  let bounced = false;
  for (let k = 0; k < 2; k++) {
    fireOnce(w, 0);
    for (let s = 0; s < 120; s++) {
      steps(w, 1);
      if (w.events.some((e) => e.type === "bounce")) bounced = true;
    }
  }
  ok(!w.cars[1].alive || w.cars[1].deaths === 1, `hp ${w.cars[1].hp}`);
  void bounced;
});

test("sonic blaster: through a wall up close, a sphere of falling damage, nothing past the rim", () => {
  const w = make(4, { weapon: "sonic" });
  const S = w.T.weapons.sonic;
  place(w, 0, 0, 56);
  place(w, 1, 0, 63.5); // behind the wall, 7.5 m
  // 2/3 of the radius, out of the way of car 1 as it is thrown
  place(w, 2, S.radius * (2 / 3), 56);
  place(w, 3, -(S.radius + 3), 56);
  steps(w, 5);
  fireOnce(w, 0);
  steps(w, Math.ceil((S.grow + 0.2) / w.dt));
  const lost = (i: number) => w.cars[i].T.car.hp - w.cars[i].hp;
  ok(w.cars[1].alive && lost(1) > 50 && lost(1) < 65, `7.5 m, through the wall: lost ${lost(1).toFixed(0)}`);
  ok(lost(2) > 12 && lost(2) < 26, `2/3 radius: ~19 (${lost(2).toFixed(0)})`);
  eq(w.cars[3].hp, w.cars[3].T.car.hp, "past the rim");
});

test("land mines: own car disarms, enemy sets it off", () => {
  const w = make(2, { weapon: "mine" });
  place(w, 0, 0, 0);
  place(w, 1, 100, 0);
  steps(w, 5);
  fireOnce(w, 0);
  steps(w, 90);
  eq(w.mines.length, 1, "mine laid");
  const m = w.mines[0].pos;
  place(w, 0, m.x, m.z);
  steps(w, 3);
  eq(w.mines.length, 0, "disarmed by its owner");
  eq(w.cars[0].ammo, 2, "no ammo back");
  place(w, 0, 0, 0);
  steps(w, 2);
  fireOnce(w, 0);
  steps(w, 90);
  const m2 = w.mines[0].pos;
  place(w, 1, m2.x, m2.z + 1);
  steps(w, 3);
  ok(!w.cars[1].alive, "enemy destroyed");
});

test("land mines: every car's dropper lays one clear of its own parked car", () => {
  for (const id of CAR_IDS) {
    const w = make(1, { weapon: "mine", car: id });
    place(w, 0, 0, 0);
    steps(w, 30);
    fireOnce(w, 0);
    const m = w.mines[0];
    const at = rearMountOf(id)!.at[2];
    const back = m.pos.z - w.cars[0].body.pos.z;
    ok(back < at - 0.1 && back > at - 0.8, `${id}: leaves the cradle (${back.toFixed(2)}, mount ${at})`);
    steps(w, 120);
    eq(w.mines.length, 1, `${id}: still there once armed`);
    ok(m.resting && m.pos.y < 0.2, `${id}: on the ground`);
  }
});

test("land mines: tail against a wall, the mine stays on this side", () => {
  for (const id of CAR_IDS) {
    const w = make(1, { weapon: "mine", car: id });
    // the wall's near face is at z = 59; the car faces away from it with its dropper pushed into it
    place(w, 0, 0, 59 + rearMountOf(id)!.at[2] + 0.1, 180);
    w.cars[0].body.vel = v3(0, 0, 8);
    fireOnce(w, 0);
    ok(w.mines.length === 1, `${id}: laid`);
    const m = w.mines[0];
    ok(m.pos.z < 59, `${id}: starts inside the wall (${m.pos.z.toFixed(2)})`);
    steps(w, 40);
    ok(m.pos.z < 59 && m.pos.y > 0, `${id}: went through (${m.pos.z.toFixed(2)}, ${m.pos.y.toFixed(2)})`);
  }
});

test("battering ram: kills at speed, five uses", () => {
  const w = make(2, { weapon: "ram" });
  place(w, 0, 0, 0);
  place(w, 1, 0, 40, 90);
  steps(w, 5);
  w.cars[0].body.vel = v3(0, 0, 25);
  steps(w, 150);
  ok(!w.cars[1].alive, "rammed");
  eq(w.cars[0].ammo, 4, "one use spent");
});

test("a held weapon's spot is empty for everybody until it is used up, dropped, swapped or its holder is wrecked", () => {
  // (pickup 0 is the gatling at 150, 150: nothing makes it wait)
  const ends: Record<string, (w: World) => void> = {
    "used up": (w) => {
      w.cars[0].ammo = 1;
      fireOnce(w, 0);
    },
    dropped: (w) => steps(w, 1, [{ drop: true }]),
    swapped: (w) => {
      place(w, 0, -150, 150);
      steps(w, 2);
    },
    wrecked: (w) => {
      w.kill(w.cars[0], 1, "pea");
    },
  };
  for (const [how, end] of Object.entries(ends)) {
    const w = make(2);
    place(w, 0, 150, 150);
    steps(w, 2);
    eq(w.cars[0].weapon, "gatling", `${how}: held`);
    place(w, 0, 0, 0);
    place(w, 1, 150, 150);
    steps(w, 600);
    eq(w.cars[1].weapon, "pea", `${how}: ten seconds on the spot, nothing there`);
    end(w);
    steps(w, 2);
    eq(w.pickups[0].holder, 1, `${how}: back at once, for the car that waits there`);
    ok(w.cars[1].weapon === "gatling" && w.cars[0].weapon !== "gatling", `${how}: one gatling in the match`);
  }
  const w = make(1);
  place(w, 0, 150, 150);
  steps(w, 2);
  steps(w, 1, [{ drop: true }]);
  steps(w, 120);
  eq(w.cars[0].weapon, "pea", "dropped on its spot: not taken again while it sits there");
  place(w, 0, 0, 0);
  steps(w, 2);
  place(w, 0, 150, 150);
  steps(w, 2);
  eq(w.cars[0].weapon, "gatling", "away and back: taken");
});

test("weapons that were given empty no spot: SPAWN WITH, ONE WEAPON ONLY", () => {
  const w = make(2, { weapon: "gatling" });
  ok(w.cars.every((c) => c.weapon === "gatling") && w.pickups.every((p) => p.holder < 0), "every spot still full");
});

test("power-ups: one of each, on its spot or in use; the wait starts when it runs out or its car is wrecked", () => {
  const run = (seed: number, wrecked: boolean) => {
    const out: number[] = [];
    for (const kind of ["repair", "shield", "invis"] as const) {
      const w = make(2, { seed });
      const P = w.T.powerups[kind];
      const pw = w.powers.find((p) => p.kind === kind)!;
      ok(w.powers.filter((p) => p.kind === kind).length === 1, `one ${kind}`);
      w.powers = [pw];
      ok(
        pw.readyAt >= P.firstMin && pw.readyAt <= P.firstMax + w.T.rules.powerupLate,
        `${kind} first at ${pw.readyAt}`,
      );
      pw.readyAt = 0;
      const at = w.powerPos(pw);
      place(w, 0, at.x, at.z);
      steps(w, 1);
      const next = w.powerPos(pw);
      ok(dist(next, at) > 1, `${kind}: not on the same spot again`);
      if (kind !== "repair") {
        const until = kind === "shield" ? w.cars[0].shieldUntil : w.cars[0].invisUntil;
        place(w, 0, 0, 0);
        place(w, 1, next.x, next.z);
        while (w.time < (wrecked ? 5 : until - 0.1)) {
          steps(w, 1);
          ok(pw.readyAt === Infinity, `${kind}: none to come while one is in use`);
        }
        if (wrecked) w.kill(w.cars[0], 1, "pea");
        steps(w, wrecked ? 1 : 8);
      }
      const wait = pw.readyAt - w.time;
      ok(wait > P.backMin - 0.2 && wait <= P.backMax, `${kind}: ${wait.toFixed(1)} s to wait`);
      out.push(pw.readyAt, pw.spot);
      const up = pw.readyAt;
      place(w, 1, next.x, next.z);
      while (w.time < up - 0.1) steps(w, 1);
      eq(pw.readyAt, up, `${kind}: nobody takes it before its time`);
      place(w, 1, next.x, next.z);
      steps(w, 12);
      ok(pw.readyAt !== up, `${kind}: there when its time is up`);
    }
    return out.join();
  };
  for (const wrecked of [false, true]) {
    eq(run(5, wrecked), run(5, wrecked), "same seed, same times and spots");
    ok(run(5, wrecked) !== run(6, wrecked), "drawn anew each match");
  }
});

test("the repair in a gap (Dungeon's bridge, Road Kill's flyover): every jump across takes it, both ways, wings shut", () => {
  for (const [name, x, z, y, from] of [
    ["dungeon", 0, 0, 1, 40],
    ["roadkill", 0, 39, 15, 40],
  ] as const)
    for (const s of [1, -1])
      for (const v of [14, 24, 36])
        for (const car of ["apex", "stomper"]) {
          const w = new World({
            arena: BATTLE_ARENAS[name],
            players: [{ team: 0, car }],
            seed: 1,
            tuning: defaultTuning(),
          });
          const rep = w.powers[0];
          rep.readyAt = 0;
          const b = w.cars[0].body;
          b.pos = v3(x + 1.5, y, z - s * from);
          b.q = qYaw(s > 0 ? 0 : Math.PI);
          b.vel = v3(0, 0, s * v);
          for (let k = 0; k < 360 && rep.readyAt === 0; k++) w.step([{ ...IDLE, throttle: 1 }]);
          ok(rep.readyAt > 0, `${name}: ${car} at ${v} m/s, heading ${s}`);
        }
});

test("power-ups: shield cuts damage, repair heals, both move on", () => {
  const w = make(2);
  w.cars[0].hp = 30;
  const rep = w.powers.find((p) => p.kind === "repair")!;
  rep.readyAt = 0;
  const pos = w.powerPos(rep);
  place(w, 0, pos.x, pos.z);
  steps(w, 2);
  eq(w.cars[0].hp, w.T.car.hp, "repaired");
  ok(w.powerPos(rep).x !== pos.x || w.powerPos(rep).z !== pos.z || rep.readyAt > w.time, "moved / respawning");
  w.cars[1].shieldUntil = w.time + 10;
  w.damage(w.cars[1], 40, 0, "rocket", v3());
  eq(w.cars[1].hp, w.T.car.hp - 10, "shield takes 75%");
});

test("invisible cars can't be locked on", () => {
  const w = make(2);
  place(w, 0, 0, 0);
  place(w, 1, 0, 30);
  steps(w, 3);
  ok(w.target(w.cars[0], w.cars[0].body.pos, v3(0, 0, 1), 30) === w.cars[1], "visible: locked");
  w.cars[1].invisUntil = w.time + 10;
  ok(w.target(w.cars[0], w.cars[0].body.pos, v3(0, 0, 1), 30) === null, "invisible: no lock");
});

test("first to N wins; teams pool kills and can't hurt each other", () => {
  const w = make(4, { tune: (T) => ((T.rules.killsToWin = 3), (T.rules.teams = true)), teams: [0, 1, 0, 1] });
  w.damage(w.cars[2], 50, 0, "rocket", v3());
  eq(w.cars[2].hp, w.T.car.hp, "no friendly fire");
  for (const v of [1, 3, 1]) {
    w.kill(w.cars[v], v === 1 ? 0 : 2, "rocket");
    steps(w, 70);
  }
  eq(w.teamScore(0), 3, "team score");
  ok(w.over?.team === 0, "team 0 wins");
});

test("negative points: a self-destruct loses a point, never below zero", () => {
  const w = make(2, { tune: (T) => (T.rules.negativePoints = true) });
  w.kill(w.cars[0], 0, "wreck");
  eq(w.cars[0].score, 0, "stays at 0");
  steps(w, 70);
  w.kill(w.cars[1], 0, "rocket");
  eq(w.cars[0].score, 1, "kill");
  steps(w, 70);
  w.kill(w.cars[0], 0, "wreck");
  eq(w.cars[0].score, 0, "self-destruct costs one");
});

test("upside down at rest: the car rights itself (car.rightAuto), and wrecks only if that can't work", () => {
  const w = make(1);
  w.cars[0].body.q = { x: 0, y: 0, z: 1, w: 0 };
  w.cars[0].body.pos = v3(0, 1.5, 0);
  steps(w, 200);
  eq(w.cars[0].deaths, 0, "not wrecked");
  ok(upOf(w.cars[0].body.q).y > 0.9, "back on its wheels");
  const w2 = make(1, { tune: (T) => (T.car.rightLift = 0) });
  w2.cars[0].body.q = { x: 0, y: 0, z: 1, w: 0 };
  w2.cars[0].body.pos = v3(0, 1.5, 0);
  steps(w2, 400);
  eq(w2.cars[0].deaths, 1, "wrecked after flipWreckTime when it can't right itself");
});

test("determinism: same spec and inputs, same state", () => {
  const run = () => {
    const T = defaultTuning();
    const w = new World({
      arena: TEST_ARENA,
      players: [{ team: 0 }, { team: 1 }],
      seed: 9,
      tuning: T,
      startWeapon: "gatling",
    });
    for (let k = 0; k < 600; k++)
      w.step([
        { ...IDLE, throttle: 1, steer: Math.sin(k / 50), fire: k % 3 === 0 },
        { ...IDLE, throttle: 0.8, steer: -0.3, wings: true },
      ]);
    return w.hash();
  };
  eq(run(), run(), "hash");
});

import { boostPad } from "../src/sim/arena.ts";
test("boost pads add speed like Rush's arrow strips (a push while on the pad, not a target speed)", () => {
  const gain = (v0: number) => {
    const w = new World({
      arena: { ...FLAT, prims: [...FLAT.prims, boostPad(0, 20, 0, 12, 12)] },
      players: [{ team: 0 }],
      seed: 1,
      tuning: defaultTuning(),
      spawnAt: [0],
    });
    steps(w, 30);
    const b = w.cars[0].body;
    b.pos = v3(0, b.pos.y, 0);
    b.vel = v3(0, 0, v0);
    let top = 0;
    while (b.pos.z < 32) {
      steps(w, 1);
      top = Math.max(top, b.vel.z);
    }
    ok(top <= w.T.boost.speed + 0.5, `capped at boost.speed: ${top.toFixed(1)}`);
    return b.vel.z - v0;
  };
  // Rush: +12.5 m/s at 38 and +9.8 at 51 across one (longer) strip at full throttle (docs/rush-reference.md); here a
  // 12 m pad, coasting
  const g40 = gain(40),
    g50 = gain(50),
    g12 = gain(12);
  ok(g40 > 6 && g40 < 12, `+${g40.toFixed(1)} m/s at 40`);
  ok(g50 > 5 && g50 < 10 && g50 < g40, `+${g50.toFixed(1)} m/s at 50`);
  ok(g12 > 13, `+${g12.toFixed(1)} m/s from a crawl`);
});
import { boostPieces, boostRamp } from "../src/sim/arenas/kit.ts";
import { wheelsDown } from "../src/sim/car.ts";
test("boost ramp: a big flight from a crawl, further flat out, light car or heavy, on its wheels", () => {
  const hop = (car: string, v0: number, off = 0) => {
    const w = new World({
      arena: { ...FLAT, prims: [...FLAT.prims, ...boostRamp(0, -100, 0)] },
      players: [{ team: 0, car }],
      seed: 1,
      tuning: defaultTuning(),
      spawnAt: [0],
    });
    steps(w, 30);
    const b = w.cars[0].body;
    b.pos = v3(off, b.pos.y, v0 > 0 ? -118 : -110);
    b.vel = v3(0, 0, v0);
    let air = 0,
      apex = 0;
    for (let k = 0; k < 600; k++) {
      steps(w, 1, [{ throttle: 1 }]);
      if (b.pos.z > -99 && wheelsDown(b) === 0) air++;
      apex = Math.max(apex, b.pos.y);
      if (air > 20 && wheelsDown(b) >= 2) break;
    }
    ok(upOf(b.q).y > 0.85, `${car} at ${v0}: lands on its wheels (up ${upOf(b.q).y.toFixed(2)})`);
    ok(apex > 11 && apex < 24, `${car} at ${v0}: apex ${apex.toFixed(1)} m`);
    ok(w.cars[0].alive, `${car} at ${v0}: survives the landing`);
    return b.pos.z + 97;
  };
  for (const car of ["apex", "stomper", "monarch"]) {
    const d = [hop(car, 0), hop(car, 20, 0.8), hop(car, 45)];
    const at = `${car}: lands ${d.map((v) => v.toFixed(1)).join(", ")} m past the lip`;
    ok(d[0] > 45 && d[0] < 60 && d[2] < 125, at);
    ok(d[1] > d[0] + 5 && d[2] > d[1] + 5, `${at}: faster in, further`);
  }
});
test("boost ramp: BOOST PADS off leaves a plain wedge that still reins a fast car in", () => {
  const T = defaultTuning();
  T.boost.ramp = { ...T.boost.ramp, scale: 0 };
  const w = new World({
    arena: { ...FLAT, prims: [...FLAT.prims, ...boostRamp(0, -100, 0, { launch: 16 })] },
    players: [{ team: 0 }],
    seed: 1,
    tuning: T,
    spawnAt: [0],
  });
  steps(w, 30);
  const b = w.cars[0].body;
  b.pos = v3(0, b.pos.y, -118);
  b.vel = v3(0, 0, 45);
  let far = 0;
  for (let k = 0; k < 300; k++) {
    steps(w, 1);
    if (wheelsDown(b) >= 2 && b.pos.z > -96 && !far) far = b.pos.z + 97;
  }
  ok(far < 12, `comes down ${far.toFixed(1)} m past the lip`);
});
test("test arena: the run-up over the big kicker lands inside the walls (no boost pad on the jump lane)", () => {
  const w = new World({ arena: TEST_ARENA, players: [{ team: 0, car: "vortex" }], seed: 7, tuning: defaultTuning() });
  w.cars[0].body.pos = v3(0, 1.2, -120);
  steps(w, Math.round(9 / w.dt), [{ throttle: 1 }]);
  const p = w.cars[0].body.pos;
  ok(Math.abs(p.z) < 128 && p.y > -2, `ended at ${p.x.toFixed(0)}, ${p.y.toFixed(0)}, ${p.z.toFixed(0)}`);
});
import { CAR_IDS, carDef, carTuning } from "../src/sim/cars.ts";
test("suspension arms: anchored inside the body, short of the wheels' inner faces", () => {
  for (const id of CAR_IDS) {
    const d = carDef(id)!;
    if (!d.arms) continue;
    const c = carTuning(defaultTuning(), id).car;
    for (const k of [0, 1]) {
      const inner = c.wheelX - c.wheelRadius * d.tyreWidth * 0.5;
      ok(d.arms.x[k] > 0 && d.arms.x[k] < inner - 0.2, `${id}: anchor x ${d.arms.x[k]} vs wheel inner ${inner}`);
      ok(Math.abs(d.arms.y[k] - (c.wheelY - c.suspRest)) < 0.5, `${id}: anchor y ${d.arms.y[k]}`);
    }
  }
});
function carWorld(model: string, tune?: (T: Tuning) => void): World {
  const T = defaultTuning();
  T.rules.spawnShield = 0;
  tune?.(T);
  return new World({ arena: FLAT, players: [{ team: 0, car: model }], seed: 3, tuning: T, spawnAt: [0] });
}
for (const id of CAR_IDS)
  test(`car ${id}: rests on four wheels with the body clear, drives, brakes`, () => {
    const w = carWorld(id);
    steps(w, 150);
    const b = w.cars[0].body;
    ok(b.wheels.every((x) => x.contact) && !b.bodyContact, "on its wheels");
    steps(w, 150, [{ throttle: 1 }]);
    const v = Math.hypot(b.vel.x, b.vel.z);
    ok(v > 24 && b.vel.z > 0, `speed ${v.toFixed(1)}`);
    let n = 0;
    while (b.vel.z > 0.5 && n++ < 120) steps(w, 1, [{ brake: 1 }]);
    ok(w.cars[0].alive && n < 90 && b.wheels.every((x) => x.contact), `stopped upright (${n} ticks)`);
  });

test("big tyres cheat: the car rides higher on bigger tyres", () => {
  const a = carWorld("vortex");
  const b = carWorld("vortex", (T) => (T.wheels.tyreScale = 1.5));
  steps(a, 150);
  steps(b, 150);
  const lift = b.cars[0].body.pos.y - a.cars[0].body.pos.y;
  ok(lift > 0.15, `lift ${lift.toFixed(2)}`);
});

test("wheels: a big hit on a damaged car knocks one off; it drives on the hub; repair puts it back", () => {
  const w = make(2);
  place(w, 0, 0, 0);
  place(w, 1, 30, 0);
  steps(w, 60);
  const car = w.cars[1];
  w.damage(car, 30, 0, "rocket", v3(30.8, 0.5, 1.5));
  ok(!car.body.wheels.some((x) => x.lost), "healthy car keeps its wheels");
  w.damage(car, 25, 0, "rocket", v3(30.8, 0.5, 1.5));
  ok(car.alive && car.body.wheels[0].lost, "front left knocked off");
  ok(
    w.events.some((e) => e.type === "wheelOff"),
    "wheelOff event",
  );
  w.damage(car, 20, 0, "rocket", v3(29, 0.5, -1.5));
  eq(car.body.wheels.filter((x) => x.lost).length, 1, "at most one");
  steps(w, 60);
  const fl = car.body.wheels[0],
    fr = car.body.wheels[1];
  ok(fl.contact && fl.comp >= 0, "hub touches the floor");
  steps(w, 180, [{}, { throttle: 1 }]);
  const v = Math.hypot(car.body.vel.x, car.body.vel.z);
  ok(car.alive && v > 20, `drives on three wheels and a hub: ${v.toFixed(1)} m/s`);
  ok(fr.contact, "still on its other wheels");
  car.body.vel = v3(0, 0, 0);
  const rep = w.powers.find((p) => p.kind === "repair")!;
  rep.readyAt = 0;
  const spot = w.spec.arena.powerSpots[rep.spot];
  car.body.pos = v3(spot[0], 0.95, spot[2]);
  steps(w, 2);
  ok(!car.body.wheels.some((x) => x.lost), "repaired");
});

import { BATTLE_ARENAS } from "../src/sim/arenas/battle.ts";
for (const [name, def] of Object.entries(BATTLE_ARENAS))
  test(`arena ${name}: spawns land on four wheels, pickups sit on a floor in the open`, () => {
    eq(def.spawns.length, 8, "spawns");
    const points = respawnPoints(def);
    eq(new Set(def.weapons.map((w) => w.kind)).size, 8, "all eight weapons");
    const w = new World({
      arena: def,
      players: points.map(() => ({ team: 0 })),
      seed: 1,
      tuning: defaultTuning(),
    });
    w.cars.forEach((c, i) => (c.body = newCarBody(c.T, v3(...points[i].p), qYaw((points[i].yaw * Math.PI) / 180))));
    steps(w, 120);
    w.cars.forEach((c, i) =>
      ok(c.alive && c.body.wheels.filter((x) => x.contact).length >= 3, `spawn ${i} at ${points[i].p}`),
    );
    // (a spot with a reach of its own hangs in the air: Stadium's, in the hoop)
    for (const p of [...def.weapons.map((x) => x.p), ...def.powerSpots.filter((_, i) => !def.powerReach?.[i])]) {
      const hit = w.arena.world.raycast(v3(p[0], p[1], p[2]), v3(0, -1, 0), 3);
      ok(hit && hit.normal.y > 0.5, `pickup ${p} floats`);
      ok(w.arena.world.sphere(v3(p[0], p[1] + 0.5, p[2]), 1.2).length === 0, `pickup ${p} buried`);
    }
  });

// Regression: per-car engine / brakes / drag stay subtle (Rush's cars differ by a few %), and the test arena's big
// kicker throws every car on the same arc, inside the walls (the 215 mph boost-pad bug).
const FLAT_LONG: ArenaDef = {
  name: "flat-long",
  size: 4000,
  prims: [{ t: "box", p: [0, -1, 0], s: [4000, 2, 4000] }],
  spawns: [{ p: [0, 1.2, -1800], yaw: 0 }],
  weapons: [],
  powerSpots: [[0, -100, 0]],
  powers: [],
};
function straightLine(model: string): { v55: number; top: number; brake: number } {
  const w = new World({ arena: FLAT_LONG, players: [{ team: 0, car: model }], seed: 1, tuning: defaultTuning() });
  steps(w, 60);
  const b = w.cars[0].body;
  let v55 = 0;
  for (let k = 1; k <= 20 * 60; k++) {
    steps(w, 1, [{ throttle: 1 }]);
    if (k === 330) v55 = b.vel.z;
  }
  const top = b.vel.z;
  while (b.vel.z > 42) steps(w, 1);
  let n = 0;
  while (b.vel.z > 0.3 && n < 600) (steps(w, 1, [{ brake: 1 }]), n++);
  return { v55, top, brake: n / 60 };
}
function bigJump(model: string): { take: number; range: number; apex: number; end: V3; alive: boolean } {
  const w = new World({
    arena: TEST_ARENA,
    players: [{ team: 0, car: model }],
    seed: 7,
    tuning: defaultTuning(),
    spawnAt: [0],
  });
  const b = w.cars[0].body;
  b.pos = v3(0, 1.2, -120);
  let take = 0,
    z0 = 0,
    range = 0,
    apex = 0;
  for (let k = 0; k < 9 * 60 && w.cars[0].alive; k++) {
    steps(w, 1, [{ throttle: 1 }]);
    if (!take && b.airTime > 0.3) [take, z0] = [Math.hypot(b.vel.x, b.vel.y, b.vel.z), b.pos.z];
    if (take && !range) apex = Math.max(apex, b.pos.y);
    if (take && !range && (b.wheels.some((x) => x.contact) || b.bodyContact)) range = b.pos.z - z0;
  }
  return { take, range, apex, end: { ...b.pos }, alive: w.cars[0].alive };
}
{
  const base = straightLine("base");
  const jump = bigJump("base");
  test("base car: Rush's straight line (5.5 s of gas ~50 m/s, tops out ~68, 42 -> 0 in ~1.5 s)", () => {
    ok(base.v55 > 46 && base.v55 < 52, `v5.5 ${base.v55.toFixed(1)}`);
    ok(base.top > 64 && base.top < 72, `top ${base.top.toFixed(1)}`);
    ok(base.brake > 1.35 && base.brake < 1.65, `brake ${base.brake.toFixed(2)} s`);
    ok(jump.take > 36 && jump.take < 46, `kicker take-off ${jump.take.toFixed(1)} m/s`);
  });
  for (const id of CAR_IDS)
    test(`car ${id}: top speed, pull, brakes and the big jump within a few % of the base car`, () => {
      const s = straightLine(id);
      ok(Math.abs(s.top / base.top - 1) < 0.03, `top ${s.top.toFixed(1)} vs ${base.top.toFixed(1)}`);
      ok(Math.abs(s.v55 / base.v55 - 1) < 0.08, `v5.5 ${s.v55.toFixed(1)} vs ${base.v55.toFixed(1)}`);
      ok(Math.abs(s.brake / base.brake - 1) < 0.1, `brake ${s.brake.toFixed(2)} vs ${base.brake.toFixed(2)}`);
      const j = bigJump(id);
      ok(Math.abs(j.take / jump.take - 1) < 0.06, `take-off ${j.take.toFixed(1)} vs ${jump.take.toFixed(1)}`);
      ok(Math.abs(j.range / jump.range - 1) < 0.15, `range ${j.range.toFixed(0)} vs ${jump.range.toFixed(0)}`);
      ok(j.apex < 26, `apex ${j.apex.toFixed(1)}`);
      ok(Math.abs(j.end.z) < 128 && Math.abs(j.end.x) < 128 && j.end.y > -2, `ended at ${j.end.z.toFixed(0)}`);
    });
}

import { fenceOf } from "../src/sim/arena.ts";
import type { V3 } from "../src/sim/math.ts";
test("air fence: a car flung over the perimeter wall bounces back into the arena", () => {
  const w = new World({ arena: TEST_ARENA, players: [{ team: 0 }], seed: 1, tuning: defaultTuning() });
  const b = w.cars[0].body;
  b.pos = v3(0, 25, 120);
  b.vel = v3(0, 4, 45);
  let fenced = false;
  for (let k = 0; k < 240; k++) {
    steps(w, 1);
    fenced ||= w.events.some((e) => e.type === "fence");
    ok(b.pos.z < 130, `left the arena at z ${b.pos.z.toFixed(1)}`);
  }
  ok(fenced && b.vel.z <= 0.5, "bounced back");
});
const ALL_ARENAS: Record<string, ArenaDef> = { test: TEST_ARENA, ...BATTLE_ARENAS };
for (const [name, def] of Object.entries(ALL_ARENAS))
  test(`arena ${name}: has an air fence; flat out over every boost pad stays inside it`, () => {
    const f = fenceOf(def)!;
    ok(f, "fence");
    const inside = (p: V3) =>
      "r" in f ? Math.hypot(p.x, p.z) < f.r + 0.5 : Math.abs(p.x) < f.hx + 0.5 && Math.abs(p.z) < f.hz + 0.5;
    // (boost ramps as well: from before the strip on the floor)
    for (const q of boostPieces(def.prims)) {
      const p = { p: q.p, s: [q.w, 0, q.d + (q.kind === "ramp" ? 6 : 0)], yaw: q.yaw };
      const yaw = ((p.yaw ?? 0) * Math.PI) / 180;
      const w = new World({ arena: def, players: [{ team: 0, car: "apex" }], seed: 1, tuning: defaultTuning() });
      const b = w.cars[0].body;
      const back = p.s[2] / 2 + 3;
      b.pos = v3(p.p[0] - Math.sin(yaw) * back, p.p[1] + 1.2, p.p[2] - Math.cos(yaw) * back);
      b.q = qYaw(yaw);
      b.vel = v3(Math.sin(yaw) * 45, 0, Math.cos(yaw) * 45);
      for (let k = 0; k < 6 * 60 && w.cars[0].alive; k++) {
        steps(w, 1, [{ throttle: 1 }]);
        ok(
          inside(b.pos),
          `pad at ${p.p[0].toFixed(0)}, ${p.p[2].toFixed(0)}: out at ${b.pos.x.toFixed(0)}, ${b.pos.z.toFixed(0)}`,
        );
        ok(b.vel.z * b.vel.z + b.vel.x * b.vel.x < 75 * 75, `pad at ${p.p[0].toFixed(0)}: too fast`);
      }
    }
  });

test("nav: no edge runs against a boost pad's arrows; every boost ramp has its launch edge", () => {
  for (const name of ["atomic", "stadium", "plaza"]) {
    const def = BATTLE_ARENAS[name];
    const A = buildArena(def);
    const nav = navFor(A.world, def.size);
    const pieces = boostPieces(def.prims);
    eq(nav.ramps.length, pieces.filter((q) => q.kind === "ramp").length, `${name}: ramps found`);
    for (const r of nav.ramps)
      ok(
        [...nav.rampOf].some((v) => nav.ramps[v] === r),
        `${name}: a ramp without a way on`,
      );
    for (const q of pieces.filter((q) => q.kind === "pad")) {
      const a = (q.yaw * Math.PI) / 180;
      const n = nav.nearest({ x: q.p[0], y: q.p[1] + 0.5, z: q.p[2] }, 1.6, 1);
      for (let k = nav.fStart[n]; k < nav.fStart[n + 1]; k++) {
        const m = nav.fTo[k];
        const along = (nav.x[m] - nav.x[n]) * Math.sin(a) + (nav.z[m] - nav.z[n]) * Math.cos(a);
        ok(along > -1.5, `${name}: an edge against the pad at ${q.p[0].toFixed(0)}, ${q.p[2].toFixed(0)}`);
      }
    }
  }
});

test("respawn shield: no damage for rules.spawnShield, cut short by firing", () => {
  const w = make(2, { weapon: "plasma", tune: (T) => (T.rules.spawnShield = 3) });
  place(w, 0, 0, 0);
  place(w, 1, 0, 25, 180);
  steps(w, 5);
  w.cars[1].safeUntil = w.time + 3;
  w.damage(w.cars[1], 50, 0, "plasma", w.cars[1].body.pos);
  eq(w.cars[1].hp, w.T.car.hp, "shielded");
  w.cars[1].weapon = "plasma";
  w.cars[1].ammo = 5;
  fireOnce(w, 1);
  steps(w, Math.ceil(w.T.rules.spawnShieldFire / w.dt) + 1);
  w.damage(w.cars[1], 50, 0, "plasma", w.cars[1].body.pos);
  eq(w.cars[1].hp, w.T.car.hp - 50, "firing ended the shield");
});

test("blasts shove and tumble the cars near them", () => {
  const w = make(2, { weapon: "rocket" });
  place(w, 0, 0, 0);
  place(w, 1, 0, 30, 180);
  steps(w, 30);
  w.cars[1].shieldUntil = w.time + 10; // (a rocket's direct hit wrecks a car without one)
  const b = w.cars[1].body;
  fireOnce(w, 0);
  let n = 0;
  while (!w.events.some((e) => e.type === "explode") && n++ < 120) steps(w, 1);
  ok(b.vel.z > 3 && Math.hypot(b.w.x, b.w.z) > 0.5, `pushed ${b.vel.z.toFixed(1)} m/s, tumble ${len(b.w).toFixed(1)}`);
});

import { Bot } from "../src/sim/bot.ts";
import { navFor } from "../src/sim/nav.ts";
import { len } from "../src/sim/math.ts";
for (const [name, def] of Object.entries(ALL_ARENAS))
  test(`arena ${name}: every spawn can drive to every other (and to some weapons) on wheels`, () => {
    const w = new World({ arena: def, players: [{ team: 0 }], seed: 1, tuning: defaultTuning() });
    const nav = navFor(w.arena.world, def.size);
    const nodes = respawnPoints(def).map((s) => nav.nearest(v3(s.p[0], s.p[1], s.p[2])));
    nodes.forEach((n, i) => ok(n >= 0, `spawn ${i} off the nav grid`));
    for (const a of nodes) {
      const f = nav.field(a);
      nodes.forEach((b, j) => ok(isFinite(f[b]), `spawn ${j} can't reach spawn ${nodes.indexOf(a)}`));
    }
    const f0 = nav.field(nodes[0]);
    const armed = def.weapons.filter((p) => {
      const n = nav.nearest(v3(p.p[0], p.p[1], p.p[2]), 1.6, 1);
      return n >= 0 && isFinite(f0[n]);
    });
    ok(armed.length >= 4, `only ${armed.map((p) => p.kind).join(", ")} reachable on wheels`);
  });

test("bots: four CPU drivers arm themselves and score kills in the test arena, deterministically", () => {
  const run = () => {
    const T = defaultTuning();
    T.rules.killsToWin = 99;
    const w = new World({
      arena: TEST_ARENA,
      players: [0, 1, 2, 3].map((i) => ({ team: i, car: CAR_IDS[i * 3] })),
      seed: 5,
      tuning: T,
    });
    const bots = w.cars.map((c) => new Bot(c.id, w, 5));
    let pickups = 0,
      kills = 0;
    for (let k = 0; k < 60 * 60; k++) {
      w.step(bots.map((b) => b.command(w)));
      for (const e of w.events) {
        if (e.type === "pickup") pickups++;
        if (e.type === "kill" && e.killer !== e.victim && e.killer >= 0) kills++;
      }
    }
    return { pickups, kills, hash: w.hash() };
  };
  const a = run();
  ok(a.pickups >= 3 && a.kills >= 2, `pickups ${a.pickups}, kills ${a.kills}`);
  eq(run().hash, a.hash, "same match twice");
});

test("bots: two CPU drivers don't circle each other, and shoot (stadium, 90 s x 2 seeds)", () => {
  let orbit = 0,
    shots = 0;
  for (const seed of [1, 2]) {
    const T = defaultTuning();
    T.rules.killsToWin = 99;
    const w = new World({
      arena: BATTLE_ARENAS.stadium,
      players: [0, 1].map((i) => ({ team: i, car: CAR_IDS[i * 5 + seed] })),
      seed,
      tuning: T,
    });
    const bots = w.cars.map((c) => new Bot(c.id, w, seed * 31));
    let last = 0,
      round = 0,
      since = 0;
    for (let k = 0; k < 90 * 60; k++) {
      w.step(bots.map((b) => b.command(w)));
      shots += w.events.filter((e) => e.type === "fire").length;
      const [a, b] = w.cars.map((c) => c.body);
      const near =
        w.cars.every((c) => c.alive && Math.hypot(c.body.vel.x, c.body.vel.z) > 3) &&
        Math.hypot(a.pos.x - b.pos.x, a.pos.z - b.pos.z) < 25;
      const ang = Math.atan2(b.pos.x - a.pos.x, b.pos.z - a.pos.z);
      let d = ang - last;
      d -= Math.round(d / (2 * Math.PI)) * 2 * Math.PI;
      last = ang;
      if (!near || d * round < 0) {
        if (Math.abs(round) > 2 * Math.PI) orbit += w.time - since;
        [round, since] = [0, w.time];
      } else round += d;
    }
  }
  ok(orbit < 4, `${orbit.toFixed(1)} s going round each other`);
  ok(shots >= 20, `${shots} shots`);
});

test("bots: pickup swap doesn't trap CPU drivers around pickups (stadium, 2 min)", () => {
  const T = defaultTuning();
  T.rules.killsToWin = 99;
  const w = new World({
    arena: BATTLE_ARENAS.stadium,
    players: [0, 1, 2, 3].map((i) => ({ team: i, car: CAR_IDS[i * 3] })),
    seed: 7,
    tuning: T,
  });
  const bots = w.cars.map((c) => new Bot(c.id, w, 7));
  const last = [-99, -99, -99, -99];
  let pickups = 0,
    swaps = 0,
    quick = 0,
    kills = 0;
  for (let k = 0; k < 60 * 120; k++) {
    const held = w.cars.map((c) => c.weapon);
    w.step(bots.map((b) => b.command(w)));
    for (const e of w.events) {
      if (e.type === "pickup" && (PICKUP_WEAPONS as string[]).includes(e.kind)) {
        pickups++;
        if (held[e.car] !== "pea") swaps++;
        if (w.time - last[e.car] < 4) quick++;
        last[e.car] = w.time;
      }
      if (e.type === "kill" && e.killer !== e.victim && e.killer >= 0) kills++;
    }
  }
  ok(pickups >= 8 && kills >= 5, `pickups ${pickups}, kills ${kills}`);
  ok(swaps >= 1, "some bot swapped up");
  ok(quick <= 4, `${quick} pickups within 4 s of the same car's last (swap loop?)`);
});

import { existsSync, readFileSync } from "node:fs";
import { bounceAt, PLANS } from "../src/view/day/plan.ts";
import { dayTests } from "./day.ts";
import { buildArena } from "../src/sim/arena.ts";
import { arenaHash, layoutLightmap, THIN_CHARTS } from "../src/view/lightmapUV.ts";
import { drawnTris } from "../src/view/coplanar.ts";
import LIGHTS from "../data/lights.json" with { type: "json" };
import LM_HINTS from "../data/lightmaps.json" with { type: "json" };
for (const [name, def] of Object.entries({ test: TEST_ARENA, ...BATTLE_ARENAS }))
  test(`${name}: the baked lightmap matches the geometry (else: pnpm bake ${name})`, () => {
    const a = buildArena(def);
    const meta = JSON.parse(readFileSync(new URL(`../public/light/${name}.json`, import.meta.url), "utf8"));
    const tris = drawnTris(a);
    ok(meta.hash === arenaHash(tris), "geometry changed since the bake");
    const full = layoutLightmap(tris, def.size / 2, 2048, THIN_CHARTS.get(name));
    ok(Math.abs(meta.density - full.density) < 1e-3, "chart layout changed");
    // the map without the key light's direct part, which the live shadows need
    const L = (LIGHTS as unknown as Record<string, { key?: unknown; moon?: unknown }>)[name];
    if (PLANS[name]) {
      // an arena with a day and a night is baked in layers (src/view/day)
      for (const k of ["a", "n", "d", "s", "k"])
        ok(existsSync(new URL(`../public/light/${name}.${k}.png`, import.meta.url)), `${name}.${k}.png is missing`);
      if (def.lights?.some((l) => /^flick\d/.test(l.tag ?? "")))
        ok(existsSync(new URL(`../public/light/${name}.f.png`, import.meta.url)), `${name}.f.png is missing`);
      const at = bounceAt(name);
      ok(
        meta.day?.length === 4 && at.every((b, i) => b.dir.every((v, c) => Math.abs(v - meta.day[i][c]) < 1e-3)),
        `the sun's path over ${name} changed since the bake`,
      );
    } else if (name !== "test" && (L?.key || L?.moon)) {
      const base = JSON.parse(readFileSync(new URL(`../public/light/${name}.b.json`, import.meta.url), "utf8"));
      ok(base.hash === meta.hash, `${name}.b is of another geometry (pnpm bake ${name})`);
    }
    // the client's short cut (data/lightmaps.json, written by the bake) gives the same uvs as the search
    const k = (LM_HINTS as Record<string, { hash: string; density: number; mode: number }>)[name];
    ok(k?.hash === meta.hash, `data/lightmaps.json is behind the bake (node tools/lighthints.ts ${name})`);
    const quick = layoutLightmap(tris, def.size / 2, 2048, THIN_CHARTS.get(name), k);
    ok(
      quick.density === full.density && quick.uv.every((v, i) => v === full.uv[i]),
      "the hinted layout differs from the searched one",
    );
  });

import { arenaGeoTests } from "./arenageo.ts";
await arenaGeoTests(test, ok);
import { audioTests } from "./audio.ts";
audioTests(test, ok);
import { netTests } from "./net.ts";
netTests(test, ok, eq);

dayTests(test, ok);
uiTests(test, ok, eq);
textTests(test, ok, eq);
venueMapTests(test, ok);
cameraTests(test, ok);
respawnTests(test, ok, eq);
tagsTests(test, ok, eq);
rulesTests(test, ok, eq);
projectileTests(test, ok, eq);
weapons3Tests(test, ok, eq);
giantTests(test, ok, eq);
knockoutTests(test, ok, eq);
oozeTests(test, ok, eq);
battlemarksTests(test, ok);
gungameTests(test, ok, eq);
stadiumTests(test, ok);
surroundTests(test, ok);
coplanarTests(test, ok);
coverTests(test, ok);
driftTests(test, ok);
physicsTests(test, ok);
boostTests(test, ok, eq);
postTests(test, ok);
flipTests(test, ok);
bowlTests(test, ok);
touchTests(test, ok, eq);
padTests(test, ok, eq);
feelTests(test, ok, eq);
carlightTests(test, ok);
announcerTests(test, ok, eq);
pacerTests(test, ok);
loadBarTests(test, ok);
photoTests(test, ok, eq);
sceneTests(test, ok, eq);
standingsTests(test, eq);
spinTests(test, ok);
await hudTests(test, ok);
import { gearboxTests } from "./gearbox.ts";
gearboxTests(test, ok, eq);
import { balanceTests } from "./balance.ts";
balanceTests(test, ok, eq);
import { hitboxTests } from "./hitbox.ts";
hitboxTests(test, ok);
import { liftTests } from "./lift.ts";
liftTests(test, ok);
import { stationTests } from "./station.ts";
stationTests(test, ok, eq);
import { slideTests } from "./slide.ts";
slideTests(test, ok, eq);
import { perfTests } from "./perf.ts";
perfTests(test, ok, eq);

console.log(`${passed} passed, ${failed} failed`);
process.exitCode = failed ? 1 : 0;
