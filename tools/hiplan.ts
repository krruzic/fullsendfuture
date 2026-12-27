// HIRISE deck by deck, from the collision world: what a car meets on each of the four decks (obstacles, holes, low
// kerbs), items, spawns and boost pieces, with a bots2 run's stuck spots on top. JSON for tools/hiplan.py.
//   node --experimental-transform-types tools/hiplan.ts [tag] [--defs=file.ts] [--stuck=runs/bots2/<tag>.json]
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { buildArena, type ArenaDef } from "../src/sim/arena.ts";
import { Surface } from "../src/sim/collide.ts";

const args = process.argv.slice(2);
const opt = (n: string) => args.find((a) => a.startsWith(`--${n}=`))?.slice(n.length + 3);
const tag = args.find((a) => !a.startsWith("--")) ?? "now";
const { hirise } = (await import(opt("defs") ?? "../src/sim/arenas/hirise.ts")) as { hirise: () => ArenaDef };
const def = hirise();
const world = buildArena(def).world;
const C = 0.5,
  X = 67,
  Z = 45;
const nx = (2 * X) / C,
  nz = (2 * Z) / C;
const decks = def.storeys!.map((y) => {
  const h: number[] = [];
  for (let k = 0; k < nz; k++)
    for (let i = 0; i < nx; i++) {
      const o = { x: -X + (i + 0.5) * C, y: y + 5.8, z: -Z + (k + 0.5) * C };
      const hit = world.raycast(o, { x: 0, y: -1, z: 0 }, 60);
      h.push(hit ? Math.round((hit.point.y - y) * 100) / 100 : -99);
    }
  return { y, h };
});
const boosts = def.prims
  .filter((p) => p.surf === Surface.Pad || (p.surf === Surface.Launch && p.t === "hull"))
  .map((p) => ({ p: (p as { p: number[] }).p, yaw: (p as { yaw?: number }).yaw ?? 0, ramp: p.t === "hull" }));
const stuck = opt("stuck") ? JSON.parse(readFileSync(opt("stuck")!, "utf8")).episodes : [];
mkdirSync("runs/hiplan", { recursive: true });
const { weapons, powerSpots, spawns } = def;
writeFileSync(
  `runs/hiplan/${tag}.json`,
  JSON.stringify({ C, X, Z, nx, nz, decks, weapons, powerSpots, spawns, boosts, stuck }),
);
