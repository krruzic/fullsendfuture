// An arena from above, measured: the height of its top surface and of the lowest floor under it, its items, spawns and boost
// pieces, for tools/arenaplan.py to draw to scale.
//   node --experimental-transform-types tools/arenaplan.ts <out dir> <arena ...>
import { mkdirSync, writeFileSync } from "node:fs";
import { buildArena, fenceOf } from "../src/sim/arena.ts";
import { arenaTable } from "../src/sim/arenas/battle.ts";
import { boostPieces } from "../src/sim/arenas/kit.ts";

const [out, ...names] = process.argv.slice(2);
const ARENAS = arenaTable();
const STEP = 0.5;
mkdirSync(out, { recursive: true });
for (const name of names) {
  const def = ARENAS[name];
  const w = buildArena(def).world;
  const f = fenceOf(def)!;
  const [hx, hz] = "r" in f ? [f.r, f.r] : [f.hx, f.hz];
  const E = Math.round((hx * 2) / STEP),
    N = Math.round((hz * 2) / STEP);
  const top: number[] = [],
    low: number[] = [];
  const DOWN = { x: 0, y: -1, z: 0 };
  // rows from the south, columns from the west (east is -x)
  for (let j = 0; j < N; j++)
    for (let i = 0; i < E; i++) {
      const p = { x: hx - (i + 0.5) * STEP, y: 60, z: -hz + (j + 0.5) * STEP };
      const a = w.raycast(p, DOWN, 90);
      top.push(a ? Math.round(a.point.y * 20) / 20 : -99);
      let b = a;
      for (let y = a ? a.point.y - 2.5 : -99, k = 0; k < 3 && a; k++) {
        const c = w.raycast({ ...p, y }, DOWN, 40);
        if (!c) break;
        const up = w.raycast({ x: p.x, y: c.point.y + 0.1, z: p.z }, { x: 0, y: 1, z: 0 }, 60, true);
        if (c.normal.y > 0.6 && up && up.normal.y < 0 && up.t > 2.2) b = c;
        y = c.point.y - 0.5;
      }
      low.push(b ? Math.round(b.point.y * 20) / 20 : -99);
    }
  const P = (p: [number, number, number]) => [-p[0], p[2], p[1]];
  writeFileSync(
    `${out}/${name}.json`,
    JSON.stringify({
      name,
      hx,
      hz,
      r: "r" in f ? f.r : 0,
      step: STEP,
      cols: E,
      rows: N,
      top,
      low,
      spawns: def.spawns.map((s) => [...P(s.p), -s.yaw]),
      weapons: def.weapons.map((q) => [...P(q.p), q.kind]),
      powers: def.powerSpots.map(P),
      boosts: boostPieces(def.prims).map((b) => [...P(b.p), -b.yaw, b.kind, b.d, b.w]),
    }),
  );
}
