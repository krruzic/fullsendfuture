// Knockouts (owner: "if you get shot 1-2 s before self-destructing or dying to the ring, the shooter gets the kill";
// rule KNOCKOUTS, default on, rules.assistTime): every self-inflicted / arena death cause within the window of an
// enemy's hit or knock is that enemy's kill (with their weapon, `forced` = the cause), no negative point; the window
// expiring, a dead attacker, team-mates and the rule off all leave it a self-wreck; the modes' hand-offs follow.
import { KillLog } from "../src/app/killLog.ts";
import type { ArenaDef } from "../src/sim/arena.ts";
import { newCarBody } from "../src/sim/car.ts";
import { qYaw, v3 } from "../src/sim/math.ts";
import type { Rules } from "../src/sim/rules.ts";
import { defaultTuning } from "../src/sim/tuning.ts";
import { IDLE, World, type GameEvent } from "../src/sim/world.ts";

type Test = (name: string, f: () => void) => void;
type Ok = (c: unknown, msg: string) => void;
type Eq = <T>(a: T, b: T, msg: string) => void;

const FLAT: ArenaDef = {
  name: "flat",
  size: 400,
  prims: [{ t: "box", p: [0, -1, 0], s: [400, 2, 400] }],
  spawns: [
    { p: [0, 1.2, 0], yaw: 0 },
    { p: [60, 1.2, 0], yaw: 0 },
    { p: [-60, 1.2, 0], yaw: 0 },
    { p: [0, 1.2, 60], yaw: 0 },
  ],
  weapons: [],
  powerSpots: [],
  powers: [],
};

function make(n: number, rules: Partial<Rules> = {}, teams?: number[]): World {
  const T = defaultTuning();
  T.rules.spawnShield = 0;
  T.rules.respawnDelay = 1;
  T.rules.negativePoints = true;
  return new World({
    arena: FLAT,
    players: Array.from({ length: n }, (_, i) => ({ team: teams?.[i] ?? i })),
    seed: 2,
    tuning: T,
    spawnAt: [0, 1, 2, 3],
    rules,
  });
}
function step(w: World, n = 1): GameEvent[] {
  const ev: GameEvent[] = [];
  for (let k = 0; k < n; k++) {
    w.step(w.cars.map(() => ({ ...IDLE })));
    ev.push(...w.events);
  }
  return ev;
}
const killOf = (ev: GameEvent[], victim: number) =>
  ev.find((e): e is Extract<GameEvent, { type: "kill" }> => e.type === "kill" && e.victim === victim);

/** Car 0 hits car 1 with a pea, then `cause` kills car 1 after `delay` s; returns the kill event. */
function after(w: World, delay: number, cause: (w: World) => void, by = 0) {
  step(w, 10);
  w.cars[1].score = 3;
  w.damage(w.cars[1], 5, by, "pea", v3());
  step(w, Math.round(delay / w.dt));
  const ev: GameEvent[] = [];
  cause(w);
  ev.push(...w.events);
  ev.push(...step(w, 90));
  return killOf(ev, 1);
}

const CAUSES: [string, (w: World) => void, string][] = [
  ["fall-out (below the kill plane)", (w) => (w.cars[1].body.pos = v3(0, -80, 0)), "wreck"],
  ["a wreck (roll-over, roof crash, stuck: wreckRules)", (w) => w.kill(w.cars[1], 1, "wreck"), "wreck"],
  ["lava", (w) => w.hazard(w.cars[1], 999, "lava"), "lava"],
  ["the ring", (w) => w.hazard(w.cars[1], 999, "ring"), "ring"],
  ["a meteor (no owner)", (w) => w.damage(w.cars[1], 999, -1, "meteor", w.cars[1].body.pos), "meteor"],
  ["a bomb with no passer", (w) => w.kill(w.cars[1], 1, "bomb"), "bomb"],
];

export function knockoutTests(test: Test, ok: Ok, eq: Eq): void {
  test("kill log: who destroyed whom agrees with the world's kills and deaths, up to the deciding kill", () => {
    const w = make(4, { teams: true, friendlyFire: true, kills: 99 }, [0, 0, 1, 1]);
    const log = new KillLog();
    const go = (f: () => void) => {
      const n = w.events.length;
      f();
      log.step(w, w.events.slice(n));
      for (let k = 0; k < 90; k++) {
        w.step(w.cars.map(() => ({ ...IDLE })));
        log.step(w, w.events);
      }
    };
    go(() => {});
    for (let k = 0; k < 3; k++) go(() => w.damage(w.cars[2], 9999, 0, "rocket", v3()));
    go(() => w.damage(w.cars[1], 9999, 0, "rocket", v3()));
    go(() => w.damage(w.cars[0], 9999, 3, "mine", v3()));
    go(() => w.damage(w.cars[0], 9999, 2, "mine", v3()));
    // knocked off the edge: the hitter's kill
    go(() => {
      w.damage(w.cars[3], 5, 1, "pea", v3());
      w.hazard(w.cars[3], 9999, "lava");
    });
    for (let k = 0; k < 200; k++) w.step(w.cars.map(() => ({ ...IDLE })));
    go(() => w.hazard(w.cars[2], 9999, "lava"));
    go(() => (w.cars[2].body.pos = v3(0, -80, 0)));
    go(() => w.kill(w.cars[3], 3, "wreck"));
    eq(log.grid[0].join(), "0,1,3,0", "car 1's row, the team-mate too");
    eq(log.grid[1][3], 1, "a knockout is the hitter's");
    eq(log.arena.join(), "0,0,2,0", "lava and a fall are the arena's");
    eq([...log.causes].join(), "lava,falls", "and it says which");
    eq(log.grid[3][3], 1, "a wreck is its own");
    w.cars.forEach((c, i) => {
      eq(log.kills(i), c.kills, `car ${i + 1}: the row adds up to its kills`);
      eq(log.deaths(i), c.deaths, `car ${i + 1}: the column adds up to its deaths`);
    });
    eq(log.nemesis(2)?.car, 0, "nemesis: the most kills");
    eq(log.nemesis(0)?.car, 2, "a tie: the last to do it");
    w.over = { team: 0 };
    go(() => {});
    go(() => w.kill(w.cars[1], 0, "rocket"));
    eq(log.kills(0), 4, "nothing after the end counts");
  });

  for (const [name, cause, forced] of CAUSES)
    test(`knockouts: ${name} soon after an enemy's hit is the hitter's kill, no negative point`, () => {
      const w = make(2);
      const s0 = w.cars[0].score;
      const e = after(w, 0.8, cause);
      ok(e, "killed");
      eq(e!.killer, 0, "credited to the hitter");
      eq(e!.weapon, "pea", "with the hitter's weapon");
      eq(e!.forced, forced, "forced: the cause");
      eq(w.cars[0].score, s0 + 1, "the hitter scores");
      eq(w.cars[0].kills, 1, "a kill");
      eq(w.cars[1].score, 3, "no negative point");
    });

  test("knockouts: past the window it's a self-wreck (and a negative point)", () => {
    const w = make(2);
    const e = after(w, w.T.rules.assistTime + 0.2, (w) => w.kill(w.cars[1], 1, "wreck"));
    eq(e!.killer, 1, "self");
    eq(e!.forced, undefined, "not forced");
    eq(w.cars[0].score, 0, "no score");
    eq(w.cars[1].score, 2, "negative point");
  });

  test("knockouts: a dead attacker gets nothing; the rule off gives nothing", () => {
    const w = make(2);
    const e = after(w, 0.5, (w) => {
      w.kill(w.cars[0], 0, "wreck");
      w.kill(w.cars[1], 1, "wreck");
    });
    eq(e!.killer, 1, "attacker dead: self-wreck");
    const off = make(2, { knockouts: false });
    eq(after(off, 0.5, (w) => w.kill(w.cars[1], 1, "wreck"))!.killer, 1, "rule off");
  });

  test("knockouts: team-mates' hits and knocks never count; an enemy's earlier hit still does", () => {
    const w = make(3, { teams: true, friendlyFire: true }, [0, 0, 1]);
    // 0 and 1 are team-mates: 0 hits 1, 1 wrecks -> its own fault
    eq(after(w, 0.5, (w) => w.kill(w.cars[1], 1, "wreck"))!.killer, 1, "team-mate: self-wreck");
    const v = make(3, { teams: true, friendlyFire: true }, [0, 0, 1]);
    step(v, 10);
    v.damage(v.cars[1], 5, 2, "plasma", v3()); // the enemy
    step(v, 20);
    v.damage(v.cars[1], 5, 0, "pea", v3()); // then the team-mate
    v.markHit(v.cars[1], 0, "crash");
    step(v, 20);
    v.kill(v.cars[1], 1, "wreck");
    const e = killOf(v.events, 1)!;
    eq(e.killer, 2, "the enemy's kill");
    eq(e.weapon, "plasma", "with the enemy's weapon");
  });

  test("knockouts: a sonic hit and a car shove mark the attacker", () => {
    const w = make(2);
    step(w, 10);
    w.cars[0].weapon = "sonic";
    w.cars[0].ammo = 3;
    w.cars[1].body = newCarBody(w.cars[1].T, v3(25, 0.95, 0), qYaw(0)); // near the rim: a scratch and a shove
    w.step([{ ...IDLE, fire: true }, { ...IDLE }]);
    step(w, 60);
    ok(w.cars[1].hp > w.cars[1].T.car.hp - 15, "a scratch");
    eq(w.cars[1].lastHitBy, 0, "marked");
    w.kill(w.cars[1], 1, "wreck");
    eq(killOf(w.events, 1)!.weapon, "sonic", "a sonic knockout");
    const c = make(2);
    step(c, 10);
    c.cars[0].body = newCarBody(c.cars[0].T, v3(0, 0.95, 0), qYaw(0));
    c.cars[1].body = newCarBody(c.cars[1].T, v3(0, 0.95, 8), qYaw(0));
    c.cars[0].body.vel = v3(0, 0, 20);
    step(c, 30);
    eq(c.cars[1].lastHitBy, 0, "rammed at 20 m/s: marked");
  });

  test("knockouts: modes: the juggernaut's knockout hands it over; IT passes to the hitter", () => {
    const j = make(3, { mode: "juggernaut" });
    step(j, 5);
    j.match.jugg = 1;
    const e = after(j, 0.5, (w) => w.kill(w.cars[1], 1, "wreck"));
    eq(e!.killer, 0, "credited");
    eq(j.match.jugg, 0, "the hitter is the juggernaut");
    eq(j.cars[0].score, 1, "and scores");
    const t = make(3, { mode: "tag" });
    step(t, 5);
    t.match.it = 1;
    after(t, 0.5, (w) => w.kill(w.cars[1], 1, "wreck"));
    eq(t.match.it, 0, "IT passes to the hitter");
  });
}
