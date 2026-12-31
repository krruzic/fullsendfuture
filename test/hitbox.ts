// Prop collision hugs what is drawn (tools/hitbox.ts, docs/arenas.md "Prop collision"): in every arena no set
// piece's collision bounds reach past its drawn bounds by more than the tolerance, and each prop type, built on its
// own, has no collision face standing off its drawn surface by more than the tolerance (rays from 17 directions).
import { BATTLE_ARENAS } from "../src/sim/arenas/battle.ts";
import { TEST_ARENA } from "../src/sim/arenas/test.ts";
import type { ArenaDef, Prim } from "../src/sim/arena.ts";
import { catalog, measure, pieces } from "../tools/hitboxlib.ts";

type T = (name: string, f: () => void) => void;
type Ok = (c: unknown, msg: string) => void;

const TOL = 0.2;

/**
 * Allowed air over the tolerance, by prop type, and why. Gap fills (webs across the notches in a pile a car can't
 * fit through, src/sim/arenas/props.ts webs()) and the jet's keel are checked on their own below.
 */
const ALLOW: Record<string, number> = {
  // the open hole in the top tyre (the collision closes it; 1.3 m across, no car fits)
  "tyre stack": 0.65,
  "tyre wall": 0.4,
  // a lattice: below the top planks it is a wall between poles 2.7 m apart and ledgers 2 m apart
  scaffold: 1.4,
  // the gaps between top, mid and bottom rails
  railing: 0.3,
  // HIRISE's lift mast: a braced lattice between two columns, a wall to cars (bays 2 m tall, 9 m wide)
  "lift mast": 1.5,
  // the tyres are open on their inner side (you can see into them from under the chassis)
  "tanker truck": 0.35,
  // the tower crane's mast: a lattice of angles 1.5 m square, a wall to cars
  crane: 0.5,
  // burnt-out shells: the window openings and the gap under the sills (the collision hulls close them)
  "crashed car": 0.4,
  // Tundra's vehicles (convex hulls): the tunnel under the snowcat between its tracks, the gaps between the sledge's
  // drums and runners, under the tank's belly between its saddles and skids (no car fits in any of them)
  snowcat: 0.5,
  sledge: 0.45,
  "fuel tank": 0.6,
};

/** Pieces the bounds say nothing about. The Station's machines: their boxes are the size of the cabinets drawn
 * (stationGoods.ts machine()), which carry no tag, so pieces() does not see them. */
const UNTOLD: Record<string, RegExp> = { station: /\bmachine\b/ };

const solo = (prims: Prim[]): ArenaDef => ({
  name: "hitbox",
  size: 200,
  prims,
  spawns: [],
  weapons: [],
  powerSpots: [],
  powers: [],
});

export function hitboxTests(test: T, ok: Ok): void {
  for (const [name, def] of Object.entries({ test: TEST_ARENA, ...BATTLE_ARENAS }))
    test(`${name}: prop collision stays inside the drawn bounds (+${TOL} m)`, () => {
      const bad: string[] = [];
      for (const pc of pieces(def)) {
        if (!pc.col.length || !pc.vis.length || UNTOLD[name]?.test(pc.name)) continue;
        const lo = { x: Infinity, y: Infinity, z: Infinity },
          hi = { x: -Infinity, y: -Infinity, z: -Infinity };
        const vlo = { ...lo },
          vhi = { ...hi };
        for (const [ts, l, h] of [
          [pc.col, lo, hi],
          [pc.vis, vlo, vhi],
        ] as const)
          for (const t of ts)
            for (const v of [t.a, t.b, t.c])
              for (const ax of ["x", "y", "z"] as const) {
                l[ax] = Math.min(l[ax], v[ax]);
                h[ax] = Math.max(h[ax], v[ax]);
              }
        for (const ax of ["x", "y", "z"] as const) {
          const d = Math.max(vlo[ax] - lo[ax], hi[ax] - vhi[ax]);
          if (d > TOL) bad.push(`${pc.name} at (${pc.lo.x.toFixed(0)}, ${pc.lo.z.toFixed(0)}) ${ax} +${d.toFixed(2)}`);
        }
      }
      ok(!bad.length, bad.slice(0, 6).join("; "));
    });
  test(`every prop type: no collision face more than ${TOL} m off the drawn surface`, () => {
    const bad: string[] = [];
    for (const [name, prims] of Object.entries(catalog())) {
      const tag = prims[0].tag ?? name;
      const own = prims.filter((p) => p.tag !== "gap fill" && p.tag !== "keel");
      for (const pc of pieces(solo(own))) {
        if (!pc.col.length) continue;
        const r = measure(pc, 40);
        if (r.over > (ALLOW[tag] ?? TOL)) bad.push(`${name} ${r.over.toFixed(2)} m`);
      }
      // a gap fill spans less than a car's width: never more than half that (+ the tolerance) from the pile
      if (own.length < prims.length)
        for (const pc of pieces(solo(prims))) {
          const r = measure(pc, 40);
          if (r.over > (pc.name.includes("keel") ? 1.6 : 1.2 + TOL))
            bad.push(`${name} with its fills ${r.over.toFixed(2)} m`);
        }
    }
    ok(!bad.length, bad.join(", "));
  });
}
