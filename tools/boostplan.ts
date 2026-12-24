// Plans for placing boost pads / ramps: a height map of an arena's top surfaces (1 m samples), its pickups, spawns
// and boost pieces, as JSON for tools/boostplan.py (which draws runs/boostpads/plan/<arena>.png with a 20 m grid).
//   node --experimental-transform-types tools/boostplan.ts [arena ...|all] [--under=y] (tops below y: under decks)
import { mkdirSync, writeFileSync } from "node:fs";
import { buildArena } from "../src/sim/arena.ts";
import { BATTLE_ARENAS } from "../src/sim/arenas/battle.ts";
import { Surface } from "../src/sim/collide.ts";

const args = process.argv.slice(2);
const under = Number(args.find((a) => a.startsWith("--under="))?.slice(8) ?? 200);
const names = args.filter((a) => !a.startsWith("--"));
const list = !names.length || names[0] === "all" ? Object.keys(BATTLE_ARENAS) : names;
mkdirSync("runs/boostpads/plan", { recursive: true });
for (const name of list) {
  const def = BATTLE_ARENAS[name];
  const A = buildArena(def);
  const half = Math.ceil(def.size / 2) + 2;
  const n = half * 2 + 1;
  const h: number[] = [];
  const s: number[] = [];
  for (let iz = 0; iz < n; iz++)
    for (let ix = 0; ix < n; ix++) {
      const hit = A.world.raycast({ x: ix - half, y: under, z: iz - half }, { x: 0, y: -1, z: 0 }, under + 60);
      h.push(hit ? Math.round(hit.point.y * 10) / 10 : -99);
      s.push(hit ? (hit.normal.y < 0.5 ? 9 : hit.surface) : 0);
    }
  const boosts = def.prims
    .filter((p) => p.surf === Surface.Pad || (p.surf === Surface.Launch && p.t === "hull"))
    .map((p) => ({ p: (p as { p: number[] }).p, yaw: (p as { yaw?: number }).yaw ?? 0, ramp: p.t === "hull" }));
  writeFileSync(
    `runs/boostpads/plan/${name}${under < 200 ? `-u${under}` : ""}.json`,
    JSON.stringify({
      name,
      half,
      n,
      h,
      s,
      weapons: def.weapons,
      powerSpots: def.powerSpots,
      spawns: def.spawns,
      boosts,
    }),
  );
  console.log(name, "size", def.size, "boosts", boosts.length);
}
