// Tests for the battle rules and mutators (src/sim/rules.ts schema, src/sim/mutators.ts hooks), one block per rule
// family (schema, match, weapons, cars, physics, chaos), plus a short CPU-driver smoke run of every preset.
import type { ArenaDef } from "../src/sim/arena.ts";
import { Bot } from "../src/sim/bot.ts";
import { newCarBody, wheelsDown } from "../src/sim/car.ts";
import { CAR_IDS } from "../src/sim/cars.ts";
import { qYaw, v3 } from "../src/sim/math.ts";
import { SPELLS } from "../src/sim/mutators.ts";
import {
  coerce,
  defaultRules,
  parseRules,
  PRESETS,
  resolveRules,
  RULE_DEFS,
  RULE_GROUPS,
  ruleProblems,
  rulesToParams,
  sameValue,
  type Rules,
} from "../src/sim/rules.ts";
import { defaultTuning, type Tuning, type WeaponKind } from "../src/sim/tuning.ts";
import { IDLE, World, type Command } from "../src/sim/world.ts";
import { TEST_ARENA } from "../src/sim/arenas/test.ts";

type Test = (name: string, f: () => void) => void;
type Ok = (c: unknown, msg: string) => void;
type Eq = <T>(a: T, b: T, msg: string) => void;

const FLAT: ArenaDef = {
  name: "flat",
  size: 400,
  prims: [
    { t: "box", p: [0, -1, 0], s: [400, 2, 400] },
    { t: "box", p: [0, 3, 60], s: [40, 6, 2] },
    { t: "box", p: [-120, 4, -120], s: [20, 8, 20] },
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
    { p: [150, 1.2, -150], kind: "mine" },
  ],
  powerSpots: [
    [150, 1.2, -170],
    [-150, 1.2, -170],
    [0, 1.2, -170],
  ],
  powers: ["repair", "shield", "invis"],
};

function make(
  n: number,
  rules: Partial<Rules> = {},
  o: { tune?: (T: Tuning) => void; teams?: number[]; cars?: string[]; powerSpots?: ArenaDef["powerSpots"] } = {},
): World {
  const T = defaultTuning();
  T.rules.respawnDelay = 1;
  T.rules.spawnShield = 0;
  o.tune?.(T);
  return new World({
    arena: o.powerSpots ? { ...FLAT, powerSpots: o.powerSpots } : FLAT,
    players: Array.from({ length: n }, (_, i) => ({ team: o.teams?.[i] ?? i, car: o.cars?.[i] })),
    seed: 3,
    tuning: T,
    spawnAt: [0, 1, 2, 3],
    rules,
  });
}
function place(w: World, i: number, x: number, z: number, yaw = 0, y = 0.95): void {
  w.cars[i].body = newCarBody(w.cars[i].T, v3(x, y, z), qYaw((yaw * Math.PI) / 180));
}
function steps(w: World, n: number, cmds: (Partial<Command> | undefined)[] = []): void {
  for (let k = 0; k < n; k++) w.step(w.cars.map((_, i) => ({ ...IDLE, ...(cmds[i] ?? {}) })));
}
function arm(w: World, i: number, kind: WeaponKind, ammo = w.T.weapons[kind].ammo): void {
  w.cars[i].weapon = kind;
  w.cars[i].ammo = ammo;
  w.cars[i].nextFire = 0;
}
const secs = (w: World, s: number) => Math.round(s / w.dt);

export function rulesTests(test: Test, ok: Ok, eq: Eq): void {
  // ── schema ──
  test("rules schema: every rule well formed, defaults in range, groups and presets valid", () => {
    const groups = new Set(RULE_GROUPS.map((g) => g.id));
    const ids = new Set<string>();
    for (const d of RULE_DEFS) {
      ok(!ids.has(d.id), `duplicate ${d.id}`);
      ids.add(d.id);
      ok(groups.has(d.group), `${d.id}: group ${d.group}`);
      ok(d.label && d.desc && d.desc.length < 140, `${d.id}: label / short desc`);
      ok(sameValue(coerce(d, d.default), d.default), `${d.id}: default ${String(d.default)} fits its own type`);
      if (d.type === "enum")
        ok(
          d.options?.some((o) => o.value === d.default),
          `${d.id}: default among options`,
        );
      for (const c of [...(d.conflicts ?? []), ...[d.needs ?? []].flat()])
        ok(
          RULE_DEFS.some((o) => o.id === c.rule),
          `${d.id}: refers to ${c.rule}`,
        );
    }
    ok(RULE_DEFS.length >= 40, `${RULE_DEFS.length} rules`);
    eq(Object.keys(defaultRules()).length, RULE_DEFS.length, "defaultRules covers every rule");
    for (const p of PRESETS)
      for (const [k, v] of Object.entries(p.rules)) {
        const d = RULE_DEFS.find((x) => x.id === k);
        ok(d, `preset ${p.id}: unknown rule ${k}`);
        ok(sameValue(coerce(d!, v), v), `preset ${p.id}: ${k} = ${String(v)} out of range`);
      }
    for (const p of PRESETS) eq(ruleProblems(resolveRules(p.rules)).length, 0, `preset ${p.id} has no conflicts`);
    for (const s of SPELLS)
      for (const k of Object.keys(s.rules))
        ok(RULE_DEFS.find((d) => d.id === k)?.live, `roulette spell ${s.label}: ${k} is marked live`);
  });

  test("rules params: presets, aliases, legacy params, round trip", () => {
    const { rules, given } = parseRules(
      new URLSearchParams("rules=chaos&ammo=inf&wheels=0&gravity=0.5&weapons=rocket,ram"),
    );
    eq(rules.roulette, 20, "preset applied");
    eq(rules.ammo, "infinite", "?ammo=inf");
    eq(rules.wheels, "off", "legacy ?wheels=0");
    eq(rules.gravity, 0.5, "?gravity");
    eq(rules.weapons.join(","), "rocket,ram", "?weapons");
    ok(given.includes("roulette") && given.includes("ammo") && !given.includes("hp"), "given ids");
    eq(parseRules(new URLSearchParams("gravity=99")).rules.gravity, 2.5, "clamped to max");
    eq(parseRules(new URLSearchParams("mode=bogus")).rules.mode, "frag", "bad enum -> default");
    const back = parseRules(rulesToParams(rules)).rules;
    for (const d of RULE_DEFS)
      ok(sameValue((back as never)[d.id], (rules as never)[d.id]), `${d.id} survives rulesToParams`);
    eq(rulesToParams(defaultRules()).toString(), "", "defaults give no params");
    ok(ruleProblems(resolveRules({ mode: "tag", teams: true })).length > 0, "tag + teams is a conflict");
    ok(ruleProblems(resolveRules({ kills: 0 })).length > 0, "no limit at all is a conflict");
    eq(ruleProblems(resolveRules({ kills: 0, mode: "stock" })).length, 0, "stock needs no limit");
  });

  test("rules: default rules (given or not) play exactly like no rules", () => {
    const run = (rules?: Partial<Rules>) => {
      const T = defaultTuning();
      const w = new World({
        arena: TEST_ARENA,
        players: [0, 1, 2].map((i) => ({ team: i, car: CAR_IDS[i * 4] })),
        seed: 9,
        tuning: T,
        rules,
      });
      const bots = w.cars.map((c) => new Bot(c.id, w, 5));
      for (let k = 0; k < 600; k++) w.step(bots.map((b) => b.command(w)));
      return w.hash();
    };
    const a = run();
    eq(run({}), a, "empty rules");
    eq(run({ kills: 10, wings: "on", gravity: 1, ammo: "normal" }), a, "explicit defaults");
  });

  // ── match ──
  test("match: time limit, the leader wins; a tie goes to overtime and the next point wins", () => {
    const w = make(2, { time: 1, kills: 0 });
    w.cars[0].score = 2;
    steps(w, secs(w, 61));
    eq(w.over?.team, 0, "leader wins at the clock");
    const t = make(2, { time: 1, kills: 0, suddenDeath: true });
    steps(t, secs(t, 61));
    ok(!t.over && t.match.overtime, "tie: overtime");
    arm(t, 0, "pea");
    place(t, 0, 0, 0);
    place(t, 1, 0, 25, 180);
    steps(t, 1, [{ fire: true }]);
    steps(t, 40);
    eq(t.cars[1].alive, false, "sudden death: one pea kills");
    eq(t.over?.team, 0, "next point wins");
  });

  test("match: last car standing, lives run out, out cars stay out", () => {
    const w = make(3, { mode: "stock", lives: 2 });
    for (let life = 0; life < 2; life++) {
      w.kill(w.cars[1], 0, "pea");
      w.kill(w.cars[2], 0, "pea");
      steps(w, secs(w, 1.2));
    }
    eq(w.match.lives.join(","), "2,0,0", "lives");
    ok(!w.cars[1].alive && !w.cars[2].alive, "out of lives: no respawn");
    eq(w.over?.team, 0, "the last car wins");
  });

  test("match: king of the hill scores only alone in the zone", () => {
    const w = make(2, { mode: "koth", kills: 3 });
    const H = w.match.hill!;
    ok(H, "a hill");
    place(w, 0, H.pos.x, H.pos.z);
    place(w, 1, H.pos.x + 150, H.pos.z + 50);
    steps(w, secs(w, 2.1));
    eq(w.cars[0].score, 2, "alone: a point a second");
    place(w, 1, H.pos.x + 4, H.pos.z);
    steps(w, secs(w, 2));
    eq(w.match.hill!.holder, -2, "contested");
    eq(w.cars[0].score, 2, "contested: no points");
    w.kill(w.cars[1], 0, "pea");
    eq(w.cars[0].score, 2, "kills don't score");
  });

  test("match: juggernaut is tough, only it scores kills, killing it takes the crown", () => {
    const w = make(3, { mode: "juggernaut", kills: 5 });
    const j = w.match.jugg;
    ok(j >= 0, "a juggernaut");
    steps(w, 1);
    eq(w.cars[j].T.car.hp, w.spec.tuning.car.hp * w.T.modes.juggHp, "4x health");
    const others = w.cars.filter((c) => c.id !== j);
    w.kill(others[1], others[0].id, "pea");
    eq(others[0].score, 0, "a kill of a non-juggernaut scores nothing");
    w.kill(w.cars[j], others[0].id, "pea");
    eq(others[0].score, 1, "killing the juggernaut scores");
    eq(w.match.jugg, others[0].id, "and makes you it");
    eq(others[0].hp, w.spec.tuning.car.hp * w.T.modes.juggHp, "at full juggernaut health");
  });

  test("match: tag: IT can't be hurt or shoot, a hit tags the shooter, IT scores while it lasts", () => {
    const w = make(2, { mode: "tag", kills: 99 });
    w.match.it = 1;
    w.match.itSafe = 0;
    place(w, 0, 0, 0);
    place(w, 1, 0, 25, 180);
    arm(w, 0, "plasma");
    arm(w, 1, "plasma");
    steps(w, 1, [{ fire: true }, { fire: true }]);
    ok(!w.shots.some((s) => s.owner === 1), "IT can't shoot");
    steps(w, 30);
    eq(w.cars[1].hp, w.cars[1].T.car.hp, "IT unhurt");
    eq(w.match.it, 0, "the shooter is IT now");
    steps(w, secs(w, 4.2));
    ok(w.cars[0].score >= 2, `IT scores (${w.cars[0].score})`);
  });

  test("match: friendly fire, handicap, underdog, knockouts", () => {
    const shoot = (rules: Partial<Rules>) => {
      const w = make(2, { teams: true, ...rules }, { teams: [0, 0] });
      place(w, 0, 0, 0);
      place(w, 1, 0, 25, 180);
      arm(w, 0, "plasma");
      steps(w, 1, [{ fire: true }]);
      steps(w, 30);
      return w.cars[1].hp;
    };
    eq(shoot({}), 100, "teams: no friendly fire");
    ok(shoot({ friendlyFire: true }) < 100, "friendly fire hurts");
    const h = make(2, { handicap: [50, 200, 100, 100] });
    steps(h, 1);
    eq(h.cars[0].T.car.hp, 50, "handicap 50%");
    eq(h.cars[1].hp, 200, "handicap 200%");
    const u = make(2, { underdog: true });
    u.cars[1].score = 4;
    u.damage(u.cars[1], 10, 0, "pea", v3());
    eq(Math.round(100 - u.cars[1].hp), 16, "4 points behind: +60%");
    const k = make(2, { knockouts: true });
    k.damage(k.cars[1], 5, 0, "pea", v3());
    k.kill(k.cars[1], 1, "wreck");
    eq(k.cars[0].score, 1, "knockout: the wreck is the hitter's kill");
    const nk = make(2, { knockouts: false });
    nk.damage(nk.cars[1], 5, 0, "pea", v3());
    nk.kill(nk.cars[1], 1, "wreck");
    eq(nk.cars[0].score, 0, "knockouts off: a wreck is your own fault (Rush)");
  });

  // ── weapons ──
  test("weapons: unlimited / double ammo, one weapon only, mystery pickups, spawn weapon", () => {
    const w = make(2, { ammo: "infinite" });
    arm(w, 0, "rocket");
    place(w, 0, 0, 0, 90);
    for (let k = 0; k < 30; k++) steps(w, secs(w, w.T.weapons.rocket.refire) + 1, [{ fire: true }]);
    eq(w.cars[0].weapon, "rocket", "still holding rockets after 30");
    eq(make(1, { ammo: "double" }).T.weapons.missile.ammo, defaultTuning().weapons.missile.ammo * 2, "double ammo");
    ok(
      make(1, { only: "rocket" }).pickups.every((p) => p.kind === "rocket"),
      "rockets only",
    );
    eq(make(1, { only: "pea" }).pickups.length, 0, "pea shooters only: no pickups");
    eq(make(1, { weapons: ["mine"] }).pickups.length, 1, "weapons set");
    const m = make(1, { only: "random" });
    const kinds = new Set<string>();
    for (let k = 0; k < 20; k++) {
      kinds.add(m.pickups[0].kind);
      m.cars[0].pickup = 0;
      m.pickups[0].holder = 0;
      m.kill(m.cars[0], 0, "wreck");
      steps(m, secs(m, 1.1));
    }
    ok(kinds.size >= 3, `mystery pickups re-roll (${[...kinds]})`);
    const s = make(2, { spawnWeapon: "missile" });
    eq(s.cars[1].weapon, "missile", "spawn with a missile");
    s.kill(s.cars[1], 0, "pea");
    steps(s, secs(s, 1.2));
    eq(s.cars[1].weapon, "missile", "and respawn with one");
  });

  test("weapons: damage x, one-hit kills, fire rate, blast size", () => {
    const hit = (rules: Partial<Rules>) => {
      const w = make(2, rules);
      w.damage(w.cars[1], 10, 0, "pea", v3());
      return w.cars[1].hp;
    };
    eq(hit({ damage: 2 }), 80, "double damage");
    eq(hit({ instagib: true }), 0, "one-hit kills");
    const c = make(2, { instagib: true });
    c.damage(c.cars[1], 10, 0, "crash", v3());
    eq(c.cars[1].hp, 90, "crashes don't one-shot");
    eq(make(1, { refire: 2 }).T.weapons.pea.refire, defaultTuning().weapons.pea.refire / 2, "fire rate");
    eq(make(1, { blast: 2 }).T.weapons.rocket.radius, defaultTuning().weapons.rocket.radius * 2, "blast size");
  });

  test("weapons: homing pea shots curve onto a target off to the side", () => {
    const run = (homing: boolean) => {
      const w = make(2, { homing });
      place(w, 0, 0, 0);
      place(w, 1, 12, 45);
      steps(w, 1, [{ fire: true }]);
      ok(w.shots.length === 1, "one pea");
      steps(w, 90);
      return w.cars[1].hp < 100;
    };
    ok(!run(false), "a plain pea misses (15 deg off, outside the aim cone)");
    ok(run(true), "a homing pea hits");
  });

  test("weapons: ricochets come off walls, explosive rounds splash", () => {
    const w = make(2, { ricochet: true });
    place(w, 0, 0, 40);
    place(w, 1, 0, 0, 180);
    arm(w, 0, "plasma");
    steps(w, 1, [{ fire: true }]);
    steps(w, 50);
    ok(w.cars[1].hp < 100, "a plasma bolt off the wall at z 59 comes back and hits the car behind");
    const e = make(3, { explosive: true });
    place(e, 0, 0, 0);
    place(e, 1, 0, 30, 180);
    place(e, 2, 2.5, 31.5, 180);
    arm(e, 0, "plasma");
    steps(e, 1, [{ fire: true }]);
    steps(e, 30);
    ok(e.cars[1].hp < 60, "direct hit");
    ok(e.cars[2].hp < 100, "the neighbour takes splash");
  });

  test("weapons: minefield mines fall from the sky and hurt anyone; power-ups off / frenzy", () => {
    const w = make(2, { mineField: true });
    steps(w, secs(w, 3));
    const mines = w.mines.filter((m) => m.owner === -1);
    eq(mines.length, w.T.modes.mineStart, "starting mines");
    ok(
      mines.every((m) => m.resting),
      "landed",
    );
    const m = mines[0];
    w.cars[0].body = newCarBody(w.cars[0].T, v3(m.pos.x, 0.95, m.pos.z - 8), qYaw(0));
    steps(w, secs(w, 2), [{ throttle: 1 }]);
    ok(w.cars[0].deaths === 1, "a world mine kills");
    eq(make(1, { powerups: "off" }).powers.length, 0, "power-ups off");
    const fr = make(1, { powerups: "frenzy" });
    eq(fr.T.powerups.shield.backMax, 0, "frenzy");
    ok(
      fr.powers.every((p) => p.readyAt === 0),
      "frenzy: all up from the start",
    );
  });

  test("rules: no preset writes into the match's tuning (the game hands the same one to every match)", () => {
    const fresh = JSON.stringify(defaultTuning());
    for (const p of PRESETS) {
      const T = defaultTuning();
      const w = new World({
        arena: FLAT,
        players: [0, 1].map((team) => ({ team })),
        seed: 3,
        tuning: T,
        rules: p.rules,
      });
      steps(w, 2);
      ok(JSON.stringify(T) === fresh, p.id);
    }
  });

  test("power-ups: frenzy brings one back at once while others run; the rule changing mid-match", () => {
    const spots: [number, number, number][] = [...FLAT.powerSpots, [60, 1.2, -170]];
    const w = make(2, { powerups: "frenzy" }, { powerSpots: spots });
    const pw = w.powers.find((p) => p.kind === "shield")!;
    const take = (i: number) => {
      const at = w.powerPos(pw);
      place(w, i, at.x, at.z);
      steps(w, 1);
      place(w, i, i * 30, 0);
    };
    const set = (powerups: "normal" | "off" | "frenzy") => (w.mods.r = { ...w.mods.r, powerups });
    const up = () => pw.readyAt <= w.time;
    take(0);
    ok(up() && w.cars[0].shieldUntil > w.time, "frenzy: up again with one in use");
    take(1);
    ok(up() && w.cars[1].shieldUntil > w.time, "two in use and one up");
    set("normal");
    steps(w, 1);
    ok(pw.readyAt === Infinity, "out of frenzy: none up while two are in use");
    ok(
      w.cars.every((c) => c.shieldUntil > w.time),
      "what is running goes on",
    );
    w.kill(w.cars[0], 1, "pea");
    steps(w, 1);
    ok(pw.readyAt === Infinity, "one is still in use");
    w.cars[1].shieldUntil = w.time;
    steps(w, 1);
    const wait = pw.readyAt - w.time;
    const P = w.spec.tuning.powerups.shield;
    ok(wait >= P.backMin - 0.1 && wait <= P.backMax, `the last one gone: ${wait} s`);
    set("frenzy");
    steps(w, 1);
    ok(up(), "into frenzy: up at once");
    set("off");
    steps(w, 1);
    ok(
      w.powers.every((p) => p.readyAt === Infinity),
      "off: none up",
    );
    set("normal");
    steps(w, 1);
    ok(pw.readyAt > w.time + P.backMin - 0.1 && pw.readyAt < Infinity, "on again: after its wait");
    const f = make(1, { powerups: "frenzy" });
    const one = f.powers.find((p) => p.kind === "shield")!;
    const at = f.powerPos(one);
    let took = 0;
    for (let k = 0; k < 30; k++) {
      place(f, 0, at.x, at.z);
      steps(f, 1);
      took += f.events.filter((e) => e.type === "pickup").length;
    }
    eq(took, 1, "frenzy, no other spot free: once while the car sits on it");
    place(f, 0, 0, 0);
    steps(f, 1);
    ok(one.readyAt <= f.time, "and up as soon as it is off");
    ok(!make(2, { ghosts: true }).powers.some((p) => p.kind === "invis"), "ghost cars: no invisibility to pick up");
  });

  // ── cars ──
  test("cars: toughness, same / random cars, giant and tiny, weight, wheel loss, wings off, ghosts", () => {
    const h = make(1, { hp: 2 });
    steps(h, 1);
    eq(h.cars[0].hp, 200, "toughness 2x");
    const s = make(3, { carMode: "same" }, { cars: ["vortex", "stomper", "brawler"] });
    eq(s.cars.map((c) => c.model).join(), "vortex,vortex,vortex", "all the same");
    const r = make(4, { carMode: "random" }, { cars: ["vortex", "vortex", "vortex", "vortex"] });
    ok(
      r.cars.every((c) => CAR_IDS.includes(c.model)),
      "random cars are real cars",
    );
    const g = make(1, { size: "giant" }, { cars: ["vortex"] });
    const n = make(1, {}, { cars: ["vortex"] });
    steps(g, 60);
    steps(n, 60);
    ok(Math.abs(g.cars[0].T.car.length / n.cars[0].T.car.length - 1.6) < 1e-6, "giant: 1.6x long");
    ok(g.cars[0].body.pos.y > n.cars[0].body.pos.y + 0.3, "and rides higher");
    eq(wheelsDown(g.cars[0].body), 4, "on its wheels");
    const t = make(1, { size: "tiny" }, { cars: ["vortex"] });
    steps(t, 60);
    eq(wheelsDown(t.cars[0].body), 4, "tiny: on its wheels");
    eq(make(1, { mass: 2 }).cars[0].T.car.mass, 2500, "weight");
    eq(make(1, { wheels: "off" }).T.wheels.loseWheels, false, "wheel loss off");
    const a = make(2, { wheels: "always" });
    a.damage(a.cars[1], 9, 0, "pea", a.cars[1].body.pos);
    eq(a.cars[1].body.wheels.filter((x) => x.lost).length, 1, "wheel loss always: any solid hit");
    const wo = make(1, { wings: "off" });
    place(wo, 0, 0, 0, 0, 20);
    steps(wo, 40, [{ wings: true }]);
    eq(wo.cars[0].body.wingsOpen, 0, "wings off");
    const gh = make(2, { ghosts: true });
    steps(gh, 2);
    ok(gh.invisible(gh.cars[0]) && gh.invisible(gh.cars[1]), "ghost cars are invisible");
  });

  // ── physics ──
  test("physics: gravity, car speed, game speed, grip, rubber, pinball, boost pads, crash damage", () => {
    const fall = (rules: Partial<Rules>) => {
      const w = make(1, rules);
      place(w, 0, 0, 0, 0, 30);
      let k = 0;
      while (wheelsDown(w.cars[0].body) === 0 && k < 2000) (steps(w, 1), k++);
      return w.time;
    };
    ok(fall({ gravity: 0.25 }) > fall({}) * 1.8, "low gravity: a longer fall");
    const run = (rules: Partial<Rules>) => {
      const w = make(1, rules);
      steps(w, secs(w, 5), [{ throttle: 1 }]);
      return Math.hypot(w.cars[0].body.vel.x, w.cars[0].body.vel.z);
    };
    ok(run({ speed: 1.5 }) > run({}) * 1.2, "car speed");
    const gs = make(1, { gameSpeed: 0.5 });
    steps(gs, 60);
    ok(Math.abs(gs.time - 0.5) < 1e-6, "game speed 0.5: half a second a second");
    const turn = (rules: Partial<Rules>) => {
      const w = make(1, rules);
      w.cars[0].body.vel = v3(0, 0, 30);
      steps(w, secs(w, 1.5), [{ throttle: 1, steer: 1 }]);
      return Math.abs(w.cars[0].body.vel.x);
    };
    ok(turn({ grip: "ice" }) < turn({}) * 0.7, "ice: the car can't turn as hard");
    const bounce = (rules: Partial<Rules>) => {
      const w = make(1, rules);
      place(w, 0, 0, 0, 0, 12);
      let up = 0;
      for (let k = 0; k < 120; k++) {
        steps(w, 1);
        up = Math.max(up, k > 30 ? w.cars[0].body.vel.y : 0);
      }
      return up;
    };
    ok(bounce({ rubber: true }) > bounce({}) + 2, "rubber: cars bounce off the floor");
    const bump = (rules: Partial<Rules>) => {
      const w = make(2, rules);
      place(w, 0, 0, 0);
      place(w, 1, 0, 5, 180);
      w.cars[0].body.vel = v3(0, 0, 12);
      steps(w, 20);
      return w.cars[1].body.vel.z;
    };
    ok(bump({ pinball: true }) > bump({}) + 4, "pinball: bumpers");
    eq(make(1, { boostPads: "off" }).T.boost.accel, 0, "boost pads off");
    eq(make(1, { crashDamage: 0 }).T.rules.carDamage, 0, "bumper cars");
  });

  // ── chaos ──
  test("chaos: the roulette casts spells in turn", () => {
    const w = make(2, { roulette: 10 });
    const seen: string[] = [];
    for (let k = 0; k < secs(w, 45); k++) {
      steps(w, 1);
      for (const e of w.events) if (e.type === "rule" && e.what === "mutator") seen.push(e.text);
    }
    ok(seen.length >= 4, `spells ${seen.join(", ")}`);
    ok(
      seen.every((s, i) => i === 0 || s !== seen[i - 1]),
      "never the same twice in a row",
    );
    ok(w.match.spell && w.live !== w.rules, "a spell in force");
  });

  test("chaos: meteors land where the ring said and blow up", () => {
    const w = make(2, { meteors: "heavy" });
    let warns = 0,
      booms = 0;
    for (let k = 0; k < secs(w, 20); k++) {
      steps(w, 1);
      for (const e of w.events) {
        if (e.type === "rule" && e.what === "meteor") warns++;
        if (e.type === "explode" && e.kind === "rocket") booms++;
      }
    }
    ok(warns > 10 && booms >= warns - 3, `${warns} warnings, ${booms} impacts`);
    ok(
      w.cars.some((c) => c.deaths > 0 || c.hp < c.T.car.hp),
      "they hurt (sitting ducks)",
    );
  });

  test("chaos: the floor is lava (high ground is safe), the ring closes and burns", () => {
    const w = make(2, { lava: true });
    place(w, 1, -120, -120, 0, 9);
    const M = w.T.modes;
    steps(w, secs(w, M.lavaCalm + M.lavaWarn + 2));
    eq(w.match.lava!.phase, "up", "lava up");
    ok(w.cars[0].hp < 100 || w.cars[0].deaths > 0, "the car on the floor burns");
    eq(w.cars[1].hp, 100, "the car on the block is safe");
    const r = make(2, { shrink: true });
    const r0 = r.match.ring!.r;
    place(r, 1, 190, 0);
    steps(r, secs(r, M.shrinkDelay + 60));
    ok(r.match.ring!.r < r0, "the ring closes");
    ok(r.cars[1].hp < 100 || r.cars[1].deaths > 0, "outside burns");
    eq(r.cars[0].hp, 100, "the centre is safe");
  });

  test("chaos: hot potato passes on a bump and blows up its carrier, the passer scores", () => {
    const w = make(2, { bomb: true });
    steps(w, secs(w, 6));
    const B = w.match.bomb!;
    ok(B, "a bomb");
    const a = B.car,
      b = 1 - a;
    place(w, a, 0, 0);
    place(w, b, 0, 5.5, 180);
    w.cars[a].body.vel = v3(0, 0, 10);
    steps(w, 20);
    eq(w.match.bomb?.car, b, "passed on the bump");
    steps(w, secs(w, w.T.modes.bombFuse));
    ok(!w.cars[b].alive || w.cars[b].deaths === 1, "the carrier blew up");
    eq(w.cars[a].score, 1, "the passer scores");
  });

  test("chaos: everyone's a ram, chain reaction, vampire", () => {
    const w = make(2, { ramAll: true });
    place(w, 0, 0, 0);
    place(w, 1, 0, 6, 90);
    w.cars[0].body.vel = v3(0, 0, 20);
    steps(w, 20);
    eq(w.cars[1].alive, false, "a pea-shooter car rams to kill");
    const c = make(3, { chainWrecks: true });
    place(c, 1, 0, 30);
    place(c, 2, 3, 30);
    c.cars[2].hp = 30;
    c.kill(c.cars[1], 0, "pea");
    eq(c.cars[2].alive, false, "the neighbour goes up with it");
    eq(c.cars[0].score, 2, "both kills to the original killer");
    const v = make(2, { vampire: true });
    v.cars[0].hp = 50;
    v.damage(v.cars[1], 40, 0, "plasma", v3());
    eq(v.cars[0].hp, 70, "half the damage back");
  });

  // ── bots under every preset ──
  test("bots: every preset runs 12 s with four CPU drivers, no errors, deterministic", () => {
    const run = (id: string) => {
      const p = PRESETS.find((x) => x.id === id)!;
      const w = new World({
        arena: TEST_ARENA,
        players: [0, 1, 2, 3].map((i) => ({ team: p.rules.teams ? i % 2 : i, car: CAR_IDS[i * 3] })),
        seed: 4,
        tuning: defaultTuning(),
        rules: p.rules,
      });
      const bots = w.cars.map((c) => new Bot(c.id, w, 2));
      for (let k = 0; k < 12 * 60; k++) w.step(bots.map((b) => b.command(w)));
      for (const c of w.cars) ok([c.body.pos.x, c.body.pos.y, c.hp].every(Number.isFinite), `${id}: NaN`);
      return w.hash();
    };
    for (const p of PRESETS) run(p.id);
    eq(run("chaos"), run("chaos"), "chaos twice, same match");
  });

  test("bots: tag IT runs and never fires; derby bots ram", () => {
    const w = new World({
      arena: TEST_ARENA,
      players: [0, 1, 2, 3].map((i) => ({ team: i, car: CAR_IDS[i * 3] })),
      seed: 6,
      tuning: defaultTuning(),
      rules: { mode: "tag", kills: 99, spawnWeapon: "gatling", ammo: "infinite" },
    });
    const bots = w.cars.map((c) => new Bot(c.id, w, 2));
    let itShots = 0,
      tags = 0;
    for (let k = 0; k < 40 * 60; k++) {
      const it = w.match.it;
      w.step(bots.map((b) => b.command(w)));
      for (const e of w.events) {
        if (e.type === "fire" && e.car === it) itShots++;
        if (e.type === "rule" && e.what === "tag") tags++;
      }
    }
    eq(itShots, 0, "IT never fires");
    ok(tags >= 2, `tags ${tags}`);
    const d = new World({
      arena: TEST_ARENA,
      players: [0, 1, 2, 3].map((i) => ({ team: i, car: CAR_IDS[i * 3] })),
      seed: 6,
      tuning: defaultTuning(),
      rules: PRESETS.find((p) => p.id === "derby")!.rules,
    });
    const db = d.cars.map((c) => new Bot(c.id, d, 2));
    let rams = 0;
    for (let k = 0; k < 40 * 60; k++) {
      d.step(db.map((b) => b.command(d)));
      for (const e of d.events) if (e.type === "kill" && e.weapon === "ram") rams++;
    }
    ok(rams >= 2, `derby ram kills ${rams}`);
  });
}
