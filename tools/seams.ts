// Every joint between two faces of one surface in an arena, and what shows there: a step in the light map (its two sides in
// different charts), a jump in the texture (walls count their courses from each face's own foot).
//   node --experimental-transform-types --no-warnings tools/seams.ts station [--json out.json]   (light: python3 tools/stitch.py --check)
import { writeFileSync } from "node:fs";
import { buildArena, type Tri } from "../src/sim/arena.ts";
import { arenaTable } from "../src/sim/arenas/battle.ts";
import { drawnTris } from "../src/view/coplanar.ts";
import { joints, lightSeams } from "../src/view/flush.ts";
import { layoutLightmap, THIN_CHARTS } from "../src/view/lightmapUV.ts";

const name = process.argv[2] ?? "station";
const def = arenaTable({})[name];
const tris = drawnTris(buildArena(def)) as Tri[];
const lay = layoutLightmap(tris, def.size / 2, 2048, THIN_CHARTS.get(name));
const all = joints(tris, () => true);
const what = (t: Tri) => t.part?.[0] ?? t.part?.[1] ?? `mat ${t.mat}`;
const count = (
  list: { i: number; j: number; p: { x: number; y: number; z: number }; q: { x: number; y: number; z: number } }[],
) => {
  const by = new Map<string, [number, number]>();
  for (const j of list) {
    const k = [what(tris[j.i]), what(tris[j.j])].sort().join(" | ");
    const e = by.get(k) ?? [0, 0];
    by.set(k, [e[0] + 1, e[1] + Math.hypot(j.p.x - j.q.x, j.p.y - j.q.y, j.p.z - j.q.z)]);
  }
  const rows = [...by].sort((a, b) => b[1][1] - a[1][1]);
  console.log(`  ${list.length} joints, ${rows.reduce((s, r) => s + r[1][1], 0).toFixed(0)} m`);
  for (const [k, [n, m]] of rows.slice(0, 22)) console.log(`    ${k}: ${n}, ${m.toFixed(0)} m`);
};
const light = lightSeams(tris, lay.uv, lay.size, all);
console.log(
  `${name}: ${all.length} joints, density ${lay.density.toFixed(2)}\nlight map: the two sides in different places`,
);
count(light.map((s) => s.j));
const foot = (t: Tri) => {
  if (t.wrap || (t.lm && !t.lm.pack)) return NaN;
  const y = [t.a.y, t.b.y, t.c.y];
  return Math.max(t.span?.[0] ?? Math.min(...y), Math.min(0, t.span?.[1] ?? Math.max(...y)));
};
const steep = (t: Tri) => {
  const u = [t.b.x - t.a.x, t.b.y - t.a.y, t.b.z - t.a.z],
    v = [t.c.x - t.a.x, t.c.y - t.a.y, t.c.z - t.a.z];
  const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
  return Math.abs(n[1]) / Math.hypot(...n) < 0.5;
};
console.log("texture: courses that do not meet");
count(
  all.filter(
    (j) =>
      what(tris[j.i]) === what(tris[j.j]) && steep(tris[j.i]) && Math.abs(foot(tris[j.i]) - foot(tris[j.j])) > 0.005,
  ),
);
const k = process.argv.indexOf("--json");
if (k > 0) writeFileSync(process.argv[k + 1], JSON.stringify({ size: lay.size, seams: light.map((s) => s.uv) }));
