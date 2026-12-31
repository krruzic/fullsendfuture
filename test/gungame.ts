// Gun Game (the ladder of src/sim/mutators.ts: promotion, demotion, the last kill, kills that land late, ties), the
// RANDOM WEAPONS deal, one pickup spot per weapon in every arena, and the phone HUD's arrows staying off the controls.
import { TOUCH_DEFAULTS, clearOf, touchDiscs, touchPlan } from "../src/app/touchMap.ts";
import type { ArenaDef } from "../src/sim/arena.ts";
import { BATTLE_ARENAS } from "../src/sim/arenas/battle.ts";
import { v3 } from "../src/sim/math.ts";
import { GUN_LADDER } from "../src/sim/mutators.ts";
import { worldHash } from "../src/sim/netcode.ts";
import { parseRules, resolveRules, ruleProblems, type Rules } from "../src/sim/rules.ts";
import { PICKUP_WEAPONS, defaultTuning } from "../src/sim/tuning.ts";
import rulesData from "../data/rules.json" with { type: "json" };
import { Book } from "../src/ui/mutators.ts";
import { cleanSave, defaultPlayer, defaultSave, matchParams } from "../src/ui/setup.ts";
import { IDLE, World, type Command, type DamageKind } from "../src/sim/world.ts";

type Test = (name: string, f: () => void) => void;
type Ok = (c: unknown, msg: string) => void;
type Eq = <T>(a: T, b: T, msg: string) => void;

const FLAT: ArenaDef = {
  name: "flat",
  size: 400,
  prims: [{ t: "box", p: [0, -1, 0], s: [400, 2, 400] }],
  spawns: [
    { p: [0, 1.2, 0], yaw: 0 },
    { p: [100, 1.2, 0], yaw: 0 },
    { p: [-100, 1.2, 0], yaw: 0 },
    { p: [0, 1.2, 100], yaw: 0 },
  ],
  weapons: PICKUP_WEAPONS.map((kind, i) => ({ p: [150, 1.2, -150 + i * 30], kind })),
  powerSpots: [],
  powers: [],
};

function make(n: number, rules: Partial<Rules>, seed = 2, arena = FLAT): World {
  const T = defaultTuning();
  T.rules.spawnShield = 0;
  T.rules.respawnDelay = 0.5;
  return new World({
    arena,
    players: Array.from({ length: n }, (_, i) => ({ team: i })),
    seed,
    tuning: T,
    spawnAt: [0, 1, 2, 3],
    rules,
  });
}
const step = (w: World, n = 1, cmd: Partial<Command> = {}) => {
  for (let k = 0; k < n; k++) w.step(w.cars.map((_, i) => ({ ...IDLE, ...(i ? {} : cmd) })));
};
/** Car `by` destroys car `v` with `weapon`, which then respawns. */
const kill = (w: World, by: number, weapon: DamageKind | "wreck", v = 1) => {
  w.kill(w.cars[v], by, weapon);
  step(w, 40);
};
const GUN: Partial<Rules> = { mode: "gungame" };
const N = GUN_LADDER.length;

export function gungameTests(test: Test, ok: Ok, eq: Eq): void {
  test("gun game: every weapon once, a rung a kill, no pickups, the last kill wins", () => {
    eq([...GUN_LADDER].sort().join(), [...PICKUP_WEAPONS, "pea"].sort().join(), "the ladder has every weapon once");
    eq(GUN_LADDER[N - 1], "pea", "the pea shooter last");
    const w = make(2, GUN);
    eq(w.pickups.length, 0, "no weapon pickups");
    eq(w.T.rules.killsToWin, N, "first to the end of the ladder, whatever FIRST TO says");
    GUN_LADDER.forEach((kind, i) => {
      eq(w.cars[0].weapon, kind, `rung ${i + 1}`);
      eq(w.cars[1].weapon, GUN_LADDER[0], "the victim stays where it was");
      ok(!w.over, "not over yet");
      kill(w, 0, kind);
    });
    eq(w.over?.team, 0, "won");
    eq(w.cars[0].kills, N, "a kill a rung");
  });

  test("gun game: the weapon never runs out, can't be dropped, and comes back after a respawn", () => {
    const w = make(2, GUN);
    kill(w, 0, "gatling");
    // (wherever it came back: not another rung for a stray missile)
    w.cars[1].hp = 1e9;
    step(w, Math.round(15 / w.dt), { fire: true });
    eq(w.cars[0].weapon, "missile", "still missiles after 15 s of firing");
    step(w, 2, { drop: true });
    eq(w.cars[0].weapon, "missile", "not dropped");
    kill(w, 1, "gatling", 0);
    eq(w.cars[0].weapon, "missile", "and after being destroyed");
    eq(w.cars[0].score, 1, "being destroyed costs nothing");
  });

  test("gun game: wrecking yourself is a rung down (unless the rule is off), never below the first", () => {
    const w = make(2, GUN);
    kill(w, 0, "gatling");
    kill(w, 0, "missile");
    kill(w, 0, "wreck", 0);
    eq(w.cars[0].score, 1, "down one");
    eq(w.cars[0].weapon, "missile", "with that rung's weapon");
    w.hazard(w.cars[0], 9999, "lava");
    step(w, 40);
    w.kill(w.cars[0], -1, "meteor");
    step(w, 40);
    eq(w.cars[0].score, 0, "the arena too; not below the first");
    eq(w.cars[0].weapon, "gatling", "back at the start");
    const off = make(2, { ...GUN, gunDemote: false, neg: true });
    kill(off, 0, "gatling");
    kill(off, 0, "wreck", 0);
    eq(off.cars[0].score, 1, "demotion off (and negative points don't count here)");
  });

  test("gun game: late kills and other weapons don't climb; bodywork does, but not on the last rung", () => {
    const w = make(3, GUN);
    kill(w, 0, "rocket");
    eq(w.cars[0].score, 0, "not this rung's weapon");
    eq(w.cars[0].kills, 1, "still a kill");
    kill(w, 0, "gatling");
    kill(w, 0, "gatling");
    eq(w.cars[0].score, 1, "a round fired before the promotion");
    // two cars in one blast: one rung
    w.cars[0].score = 6;
    const a = w.cars[1],
      b = w.cars[2];
    a.hp = b.hp = 5;
    a.body.pos = v3(50, 1, 50);
    b.body.pos = v3(52, 1, 50);
    w.explode(v3(51, 1, 50), 5, 100, 50, 0, "mine");
    ok(!a.alive && !b.alive, "both gone");
    eq(w.cars[0].score, 7, "one blast, one rung");
    eq(w.cars[0].weapon, "ram", "on to the ram");
    step(w, 40);
    kill(w, 0, "crash");
    eq(w.cars[0].score, 8, "a crash counts for the rung");
    kill(w, 0, "crash");
    kill(w, 0, "ram");
    ok(!w.over && w.cars[0].score === 8, "but not for the last one");
    kill(w, 0, "pea");
    eq(w.over?.team, 0, "that takes the pea shooter");
  });

  test("gun game: a mine laid on its rung counts from beyond the grave; a knockout counts with its hit's weapon", () => {
    const w = make(2, GUN);
    w.cars[0].score = GUN_LADDER.indexOf("mine");
    w.kill(w.cars[0], 1, "gatling");
    w.kill(w.cars[1], 0, "mine");
    eq(w.cars[0].score, GUN_LADDER.indexOf("ram"), "promoted while wrecked");
    eq(w.cars[0].weapon, "ram", "its plate says so");
    step(w, 40);
    eq(w.cars[0].weapon, "ram", "and respawns with the next weapon");
    const k = make(2, GUN);
    k.damage(k.cars[1], 5, 0, "gatling", v3());
    k.kill(k.cars[1], 1, "wreck");
    eq(k.cars[0].score, 1, "hit, then wrecked itself: the hitter climbs");
    eq(k.cars[1].score, 0, "no demotion for it");
  });

  test("gun game: ties: the first last kill to land wins; at the clock the highest rung, else overtime", () => {
    const w = make(2, GUN);
    w.cars[0].score = w.cars[1].score = N - 1;
    w.kill(w.cars[0], 1, "pea");
    w.kill(w.cars[1], 0, "pea");
    eq(w.over?.team, 1, "both in one tick: the first one");
    const t = make(2, { ...GUN, time: 1 });
    t.cars[0].score = t.cars[1].score = 3;
    step(t, Math.round(61 / t.dt));
    ok(t.match.overtime && !t.over, "level at the clock: overtime");
    kill(t, 0, GUN_LADDER[3]);
    eq(t.over?.team, 0, "the next rung wins it");
  });

  test("mines: a 65th takes the oldest away, nothing goes off, two worlds agree", () => {
    const run = () => {
      const w = make(2, {});
      const cap = w.T.weapons.mine.live;
      // (two a tick: the first two were laid at the same moment)
      for (let i = 0; i < cap; i++) {
        w.layMine(i % 3 ? -1 : 0, v3(-60 + (i % 8) * 4, 0.5, 40 + Math.floor(i / 8) * 4), v3());
        if (i % 2) step(w);
      }
      step(w, 60);
      eq(w.mines.length, cap, "all of them live");
      const ids = w.mines.map((m) => m.id);
      // (whatever order they are kept in)
      w.mines.reverse();
      const seen: string[] = [];
      const hp = w.cars.map((c) => c.hp);
      const watch = (n: number, cmd = {}) => {
        for (let k = 0; k < n; k++) {
          step(w, 1, cmd);
          seen.push(...w.events.map((e) => e.type));
        }
      };
      w.give(w.cars[0], "mine");
      watch(35, { fire: true });
      eq(w.mines.length, cap, "still as many");
      ok(!w.mines.some((m) => m.id === ids[0]), "the first laid is gone");
      ok(
        w.mines.some((m) => m.id === ids[1]),
        "the one of the same tick stays",
      );
      w.layMine(-1, v3(80, 0.5, 80), v3());
      ok(!w.mines.some((m) => m.id === ids[1]) && w.mines.some((m) => m.id === ids[2]), "then the next oldest");
      watch(60);
      eq(seen.filter((t) => t === "fizzle").length, 1, "one fizzle for the one laid in a step");
      ok(!seen.includes("explode"), "nothing goes off");
      eq(w.cars.map((c) => c.hp).join(), hp.join(), "nobody is hurt");
      return worldHash(w);
    };
    eq(JSON.stringify(run()), JSON.stringify(run()), "the same twice");
  });

  test("mines: a car at Gun Game's limit gives up its own oldest, not the match's", () => {
    const w = make(2, GUN);
    w.cars[0].score = GUN_LADDER.indexOf("mine");
    w.give(w.cars[0], "mine");
    const { live } = w.T.weapons.mine,
      own = w.T.modes.gunMines;
    for (let i = 0; i < live; i++) w.layMine(i < live - own ? 1 : 0, v3(-60 + (i % 8) * 4, 0.5, 40 + i), v3());
    const [first, mine] = [w.mines[0].id, w.mines[live - own].id];
    step(w, 35, { fire: true });
    eq(w.mines.length, live, "as many as before");
    eq(w.mines.filter((m) => m.owner === 0).length, own, "its own at the limit");
    ok(w.mines.some((m) => m.id === first) && !w.mines.some((m) => m.id === mine), "its own oldest went");
  });

  test("gun game: mines out are capped, the WEAPONS list trims the ladder, teams are refused", () => {
    const w = make(2, GUN);
    w.cars[0].score = GUN_LADDER.indexOf("mine");
    w.give(w.cars[0], "mine");
    step(w, Math.round(8 / w.dt), { fire: true, throttle: 1 });
    const own = w.mines.filter((m) => m.owner === 0).length;
    eq(own, w.T.modes.gunMines, "live mines");
    const s = make(2, { ...GUN, weapons: ["rocket", "ram"] });
    eq(s.match.gun?.ladder.join(), "rocket,ram,pea", "only the enabled weapons, in order");
    eq(ruleProblems(resolveRules({ ...GUN, teams: true })).length, 1, "every car for itself");
    eq(ruleProblems(resolveRules({ ...GUN, kills: 0 })).length, 0, "FIRST TO isn't in play");
  });

  test("random weapons: the same deal on every machine, one of each to start, never three of a kind", () => {
    const R: Partial<Rules> = { randomWeapons: true };
    const deals = new Set<string>();
    for (let seed = 1; seed <= 6; seed++) {
      const a = make(2, R, seed),
        b = make(2, R, seed);
      const kinds = () => a.pickups.map((p) => p.kind);
      deals.add(kinds().join());
      eq(new Set(kinds()).size, PICKUP_WEAPONS.length, "one of each");
      let changed = 0;
      for (let k = 0; k < 60; k++) {
        const i = (k * 5 + seed) % a.pickups.length;
        const was = a.pickups[i].kind;
        for (const w of [a, b]) {
          w.cars[0].pickup = i;
          w.pickups[i].holder = 0;
          w.kill(w.cars[0], 1, "pea");
          step(w, 35);
        }
        if (a.pickups[i].kind !== was) changed++;
        for (const kind of kinds()) ok(kinds().filter((x) => x === kind).length <= 2, `three of ${kind}`);
      }
      eq(changed, 60, "another weapon each time");
      eq(worldHash(a), worldHash(b), "both machines agree");
    }
    ok(deals.size >= 5, "another layout per seed");
  });

  test("random weapons: respects the WEAPONS list; the old MYSTERY param still means it", () => {
    const w = make(1, { randomWeapons: true, weapons: ["mine", "ram"] });
    eq(w.pickups.length, FLAT.weapons.length, "every spot stays");
    ok(
      w.pickups.every((p) => p.kind === "mine" || p.kind === "ram"),
      "enabled weapons only",
    );
    eq(make(1, { randomWeapons: true, weapons: [] }).pickups.length, 0, "none enabled: none");
    const { rules, given } = parseRules(new URLSearchParams("only=random"));
    ok(rules.randomWeapons && rules.only === "off" && given.includes("randomWeapons"), "?only=random");
    // the menus' save -> the match's params (what an online host sends its guests)
    const save = cleanSave({ rules: { mutators: { mode: "gungame", only: "random", gunDemote: false } } });
    const back = parseRules(matchParams([defaultPlayer(0)], save.rules, save.cheats, 1)).rules;
    ok(back.mode === "gungame" && back.randomWeapons && !back.gunDemote, "all three reach the match");
    // the build where Gun Game was a switch of its own
    const old = cleanSave({ rules: { mutators: { gunGame: true } } }).rules.mutators;
    eq(JSON.stringify(old), '{"mode":"gungame"}', "its save");
    for (const v of ["1", "true"])
      eq(parseRules(new URLSearchParams(`gunGame=${v}`)).rules.mode, "gungame", `its link, ?gunGame=${v}`);
    eq(parseRules(new URLSearchParams("gunGame=0")).rules.mode, "frag", "switched off");
    ok(parseRules(new URLSearchParams("gunGame=1")).given.includes("mode"), "and the World is told");
  });

  test("gun game in the rulebook: a choice of GAME; refuses teams, greys out what it overrides and says so", () => {
    const save = defaultSave();
    const book = new Book(() => save, [rulesData]);
    const at = (id: string) => book.entries.find((e) => e.id === id)!;
    ok(
      at("mode").choices?.some((c) => c.value === "gungame" && c.name === "GUN GAME"),
      "beside Juggernaut and Tag",
    );
    ok(!at("gunGame"), "no switch");
    ok(!book.active(at("gunDemote")), "demotion is greyed out in the other games");
    at("mode").set("gungame");
    ok(book.active(at("gunDemote")), "and in play here");
    for (const id of ["randomWeapons", "only", "spawnWeapon", "ammo", "kills", "neg"])
      ok(!book.active(at(id)) && book.whyOff(at(id)) === "Off in Gun Game", `${id}: greyed, with the reason`);
    eq(book.current()?.id, "gungame", "the same as its preset");
    at("teams").set(true);
    eq(book.problems().length, 1, "teams clash, as with Juggernaut and Tag");
  });

  test("arenas: one pickup spot per weapon, and power-ups that start on spots of their own", () => {
    for (const [id, a] of Object.entries(BATTLE_ARENAS)) {
      eq(
        a.weapons
          .map((p) => p.kind)
          .sort()
          .join(),
        [...PICKUP_WEAPONS].sort().join(),
        `${id}: every weapon exactly once`,
      );
      const w = make(1, {}, 2, { ...FLAT, powers: a.powers, powerSpots: a.powerSpots });
      eq(new Set(w.powers.map((p) => p.spot)).size, a.powers.length, `${id}: power-ups stacked on one spot`);
    }
  });

  test("touch: the HUD's edge arrows stop short of the controls, whichever way they point", () => {
    for (const [W, H] of [
      [844, 390],
      [667, 375],
      [1180, 820],
    ])
      for (const lefty of [false, true])
        for (const classic of [false, true]) {
          const o = { ...TOUCH_DEFAULTS, lefty, classic };
          const discs = touchDiscs(touchPlan(W, H, { l: 0, t: 0, r: 0, b: 0 }, o, true));
          for (let k = 0; k < 72; k++) {
            const a = (k / 72) * Math.PI * 2;
            const sc = 1 / Math.max(Math.abs(Math.cos(a)) / (W / 2 - 18), Math.abs(Math.sin(a)) / (H / 2 - 18));
            const [x, y] = [W / 2 + Math.cos(a) * sc, H / 2 + Math.sin(a) * sc];
            const c = clearOf(W / 2, H / 2, x, y, 13, 26, discs);
            const [px, py] = [W / 2 + (x - W / 2) * c, H / 2 + (y - H / 2) * c];
            for (const d of discs)
              ok(Math.hypot(px - d.x, py - d.y) > d.r + 12.9, `${W}x${H} ${k * 5} deg: on a control`);
          }
        }
  });
}
