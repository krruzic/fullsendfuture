// Tests for the performance pass's caches and shortcuts (docs/handoff/perf-cpu.md): what they return must be what the
// slow path returned, also right after the things they were built from change.
import { carTuning } from "../src/sim/cars.ts";
import { navFor } from "../src/sim/nav.ts";
import { parseParts } from "../src/sim/parts.ts";
import { presetRules } from "../src/sim/rules.ts";
import { defaultTuning, leaves, sameLeaves, type Tuning } from "../src/sim/tuning.ts";
import { IDLE, World } from "../src/sim/world.ts";
import { TEST_ARENA } from "../src/sim/arenas/test.ts";

type Test = (name: string, f: () => void) => void;
type Ok = (c: unknown, msg: string) => void;
type Eq = <T>(a: T, b: T, msg: string) => void;

export function perfTests(test: Test, ok: Ok, eq: Eq): void {
  const json = (o: unknown) => JSON.stringify(o);
  const world = (T: Tuning, rules?: Parameters<typeof presetRules>[0]) =>
    new World({
      arena: TEST_ARENA,
      players: [
        { team: 0, car: "vortex", parts: parseParts("v8.manual.slicks.light") },
        { team: 1, car: "stomper" },
      ],
      seed: 3,
      tuning: T,
      rules: rules ? presetRules(rules) : undefined,
    });
  const cmds = [IDLE, IDLE];

  test("perf: a nav field is the shortest path cost from every node", () => {
    const w = world(defaultTuning());
    const nav = navFor(w.arena.world, TEST_ARENA.size);
    // (the reverse edges with their costs, as the field is built from)
    const { rStart, rFrom, rCost } = nav as unknown as Record<string, Int32Array | Float32Array>;
    let reached = 0;
    for (const goal of [0, Math.floor(nav.count / 3), nav.count - 1]) {
      const f = nav.field(goal);
      const best = new Float32Array(nav.count).fill(Infinity);
      best[goal] = 0;
      for (let b = 0; b < nav.count; b++)
        for (let k = rStart[b]; k < rStart[b + 1]; k++) best[rFrom[k]] = Math.min(best[rFrom[k]], f[b] + rCost[k]);
      let off = 0;
      for (let i = 0; i < nav.count; i++) if (!Object.is(best[i], f[i])) off++;
      eq(off, 0, `goal ${goal}: every node is its best neighbour plus the edge`);
      reached = Math.max(reached, f.filter(isFinite).length);
    }
    ok(reached > nav.count / 2, "most of the arena has a way to one of them");
  });

  test("perf: leaves / sameLeaves see any changed, added or removed value", () => {
    const o = { a: 1, b: { c: [1, 2, { d: "x" }], e: false }, f: NaN };
    const snap = leaves(o);
    eq(snap.length, 6, "six leaves");
    ok(sameLeaves(o, snap), "unchanged (NaN equals itself here)");
    o.b.c[1] = 3;
    ok(!sameLeaves(o, snap), "a nested number changed");
    o.b.c[1] = 2;
    (o as Record<string, unknown>).g = 0;
    ok(!sameLeaves(o, snap), "a value added");
    delete (o as Record<string, unknown>).g;
    delete (o as Record<string, unknown>).f;
    ok(!sameLeaves(o, snap), "a value removed");
  });

  test("perf: the tick's cached car tunings are the uncached ones, and follow live tuning edits", () => {
    const T = defaultTuning();
    const w = world(T);
    const fresh = (i: number) => json(carTuning(w.T, w.cars[i].model, w.cars[i].parts).car);
    w.step(cmds);
    const first = w.cars.map((c) => c.T);
    for (const i of [0, 1]) eq(json(w.cars[i].T.car), fresh(i), `car ${i} as carTuning builds it`);
    w.step(cmds);
    ok(
      w.cars.every((c, i) => c.T === first[i]),
      "the same objects the next tick (nothing rebuilt)",
    );
    T.car.mass *= 1.5;
    w.step(cmds);
    ok(w.cars[0].T !== first[0], "rebuilt after an edit of the car section");
    for (const i of [0, 1]) eq(json(w.cars[i].T.car), fresh(i), `car ${i} after the edit`);
    T.sim.gravity = 5;
    w.step(cmds);
    eq(w.cars[0].T.sim.gravity, 5, "other sections are read live");
    T.wings = { ...T.wings, liftG: 9 };
    w.step(cmds);
    eq(w.cars[1].T.wings.liftG, 9, "a replaced section is seen");
    w.cars[0].parts!.frame = "heavy";
    w.step(cmds);
    eq(json(w.cars[0].T.car), fresh(0), "parts edited in place");
  });

  test("perf: cached rule tunings (tune / carTune) match a world that never cached, through edits and spells", () => {
    for (const preset of ["chaos", "moon", "juggernaut", "kaiju", "icecapades"] as const) {
      const T = defaultTuning();
      const w = world(T, preset);
      // the reference: a new world's mutators build everything from scratch
      const ref = () => {
        const r = world(T, preset);
        r.mods.r = w.mods.r;
        r.match.jugg = w.match.jugg;
        const RT = r.mods.tune(T);
        return { T: json(RT), cars: w.cars.map((c) => json(r.mods.carTune(carTuning(RT, c.model, c.parts), c).car)) };
      };
      const same = (what: string) => {
        const r = ref();
        eq(json(w.T), r.T, `${preset}: world tuning ${what}`);
        w.cars.forEach((c, i) => eq(json(c.T.car), r.cars[i], `${preset}: car ${i} ${what}`));
      };
      for (let k = 0; k < 5; k++) w.step(cmds);
      same("after a few ticks");
      const held = w.T;
      w.step(cmds);
      ok(w.T === held || preset === "chaos", `${preset}: not rebuilt while nothing changes`);
      T.weapons.rocket.radius *= 2;
      T.modes.juggMass *= 1.3;
      T.car.grip *= 0.9;
      w.step(cmds);
      same("after tuning edits");
      w.mods.r = { ...w.mods.r, gravity: 0.5, speed: 1.2 };
      w.step(cmds);
      same("after the rules in force change");
    }
  });
}
