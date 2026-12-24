// Arena size numbers (to compare how big / open the arenas play): the fenced footprint, the drivable area (nav nodes
// reachable on wheels from the spawns, every level), the median distance between two random drivable spots (how
// far apart cars usually are), and the median sightline (from random drivable spots, 16 horizontal rays at car
// height, capped at 150 m: how open it is), with the 90th percentile of each.
// Usage: node --experimental-transform-types tools/arenasize.ts [arena ...|all] [--defs=path/to/battle.ts]
import { buildArena, fenceOf, type ArenaDef } from "../src/sim/arena.ts";
import { BATTLE_ARENAS } from "../src/sim/arenas/battle.ts";
import { NavGrid } from "../src/sim/nav.ts";

const args = process.argv.slice(2);
const defsArg = args.find((a) => a.startsWith("--defs="))?.slice(7);
const DEFS: Record<string, ArenaDef> = defsArg
  ? (await import(new URL(defsArg, `file://${process.cwd()}/`).href)).BATTLE_ARENAS
  : BATTLE_ARENAS;
const names = args.filter((a) => !a.startsWith("--"));
const list = !names.length || names[0] === "all" ? Object.keys(DEFS) : names;

let seed = 7;
const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff), seed / 0x7fffffff);
const q = (a: number[], p: number) => a.sort((x, y) => x - y)[Math.floor((a.length - 1) * p)];

console.log("arena      fence m2   drivable m2   apart p50 / p90   sightline p50 / p90");
for (const name of list) {
  const def = DEFS[name];
  const world = buildArena(def).world;
  const g = new NavGrid(world, def.size);
  const reach = new Uint8Array(g.count);
  const stack: number[] = [];
  for (const s of def.spawns) {
    const n = g.nearest({ x: s.p[0], y: s.p[1], z: s.p[2] });
    if (n >= 0 && !reach[n]) ((reach[n] = 1), stack.push(n));
  }
  while (stack.length) {
    const a = stack.pop()!;
    for (let k = g.fStart[a]; k < g.fStart[a + 1]; k++) {
      const b = g.fTo[k];
      if (!reach[b]) ((reach[b] = 1), stack.push(b));
    }
  }
  const nodes: number[] = [];
  for (let i = 0; i < g.count; i++) if (reach[i]) nodes.push(i);
  const f = fenceOf(def);
  const fence = !f ? 0 : "r" in f ? Math.PI * f.r * f.r : 4 * f.hx * f.hz;
  const apart: number[] = [],
    sight: number[] = [];
  for (let k = 0; k < 4000; k++) {
    const a = nodes[Math.floor(rnd() * nodes.length)],
      b = nodes[Math.floor(rnd() * nodes.length)];
    apart.push(Math.hypot(g.x[a] - g.x[b], g.z[a] - g.z[b]));
  }
  for (let k = 0; k < 600; k++) {
    const a = nodes[Math.floor(rnd() * nodes.length)];
    for (let d = 0; d < 16; d++) {
      const t = (d / 16) * Math.PI * 2;
      const hit = world.raycast(
        { x: g.x[a], y: g.y[a] + 1.2, z: g.z[a] },
        { x: Math.sin(t), y: 0, z: Math.cos(t) },
        150,
      );
      sight.push(hit ? hit.t : 150);
    }
  }
  console.log(
    `${name.padEnd(9)} ${fence.toFixed(0).padStart(9)} ${(nodes.length * g.cell * g.cell).toFixed(0).padStart(13)}   ${q(apart, 0.5).toFixed(0).padStart(5)} / ${q(apart, 0.9).toFixed(0).padEnd(5)}    ${q(sight, 0.5).toFixed(0).padStart(5)} / ${q(sight, 0.9).toFixed(0)}`,
  );
}
