// Who the results screen says won (src/ui/standings.ts), against how the battle really ended: by points, on the clock, in
// overtime after a tie, in Last Car Standing (on lives, not kills), and with a side that has more cars.
import type { ArenaDef } from "../src/sim/arena.ts";
import type { Rules } from "../src/sim/rules.ts";
import { defaultTuning } from "../src/sim/tuning.ts";
import { IDLE, World } from "../src/sim/world.ts";
import { standings, wonWith } from "../src/ui/standings.ts";

type Test = (name: string, f: () => void) => void;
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
  weapons: [],
  powerSpots: [],
  powers: [],
};

function make(teams: number[], rules: Partial<Rules>): World {
  const T = defaultTuning();
  T.rules.spawnShield = 0;
  T.rules.respawnDelay = 0.2;
  const players = teams.map((team) => ({ team }));
  return new World({
    arena: FLAT,
    players,
    seed: 2,
    tuning: T,
    spawnAt: [0, 1, 2, 3],
    rules: { teams: true, ...rules },
  });
}
const step = (w: World, n = 1) => {
  for (let k = 0; k < n; k++) w.step(w.cars.map(() => IDLE));
};
const kill = (w: World, by: number, v: number) => {
  w.kill(w.cars[v], by, "missile");
  step(w, 30);
};
const order = (w: World) =>
  standings(
    w,
    w.cars.map((c, car) => ({ car, team: c.team, score: w.mods.shown(c), kills: c.kills, deaths: c.deaths, acc: 0 })),
  );
/** The winning side's cars, as the screen shows them. */
const shown = (w: World) =>
  order(w)
    .filter((l) => l.team === w.over?.team)
    .map((l) => l.car)
    .join();

export function standingsTests(test: Test, eq: Eq): void {
  test("results: the side with the points won, not the first or the bigger one", () => {
    const w = make([1, 1, 1, 0], { kills: 3 });
    kill(w, 0, 3);
    for (const v of [0, 1, 2]) kill(w, 3, v);
    eq(w.over?.team, 0, "blue, one car, wins 3 to 1");
    eq(order(w)[0].car, 3, "its car leads");
    eq(shown(w), "3", "and is the only one shown");
    eq(wonWith(w).join(" "), "3 point", "with its points");
    kill(w, 0, 3);
    eq(w.teamScore(1), 1, "kills after the end count for nothing");
  });
  test("results: three on the winning side, the top scorer first", () => {
    const w = make([1, 1, 1, 0], { kills: 4 });
    for (const by of [1, 0, 1, 2]) kill(w, by, 3);
    eq(w.over?.team, 1, "red wins");
    eq(shown(w).split(",")[0], "1", "its top scorer leads");
    eq(shown(w).length, 5, "all three shown");
  });
  test("results: a tie on the clock is nobody's until overtime settles it", () => {
    const w = make([0, 1, 0, 1], { kills: 0, time: 1 });
    kill(w, 0, 1);
    kill(w, 1, 0);
    step(w, 61 * 60);
    eq(w.over, null, "1 to 1: overtime");
    kill(w, 3, 2);
    eq(w.over!.team, 1, "red's next kill wins it");
    eq(shown(w), "3,1", "red's cars, on equal points and kills the one with fewer deaths first");
  });
  test("results: Last Car Standing goes to who is left, with fewer kills too", () => {
    const w = make([0, 1, 0, 1], { mode: "stock", lives: 2 });
    kill(w, 0, 1);
    kill(w, 2, 3);
    kill(w, 0, 3);
    for (const v of [0, 2, 0, 2]) kill(w, v === 0 ? -1 : 1, v);
    eq(w.over?.team, 1, "red has a car left");
    eq(w.teamScore(1) < w.teamScore(0), true, "on fewer points");
    eq(shown(w), "1,3", "red's cars are the ones shown, first");
    eq(wonWith(w).join(" "), "1 life left", "for the life it has left");
  });
}
