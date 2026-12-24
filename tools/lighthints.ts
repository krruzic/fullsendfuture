// data/lightmaps.json: per arena the chart density and packing order the lightmap layout's search finds, with the
// geometry hash they belong to, so the client packs once instead of searching (src/view/lightmap.ts; ~0.5 s of
// main-thread time per arena build on a desktop). `pnpm bake` keeps it up to date; this rewrites it without a bake.
// Usage: node --experimental-transform-types tools/lighthints.ts [arena ...]
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { buildArena } from "../src/sim/arena.ts";
import { BATTLE_ARENAS } from "../src/sim/arenas/battle.ts";
import { TEST_ARENA } from "../src/sim/arenas/test.ts";
import { drawnTris } from "../src/view/coplanar.ts";
import { arenaHash, layoutLightmap, THIN_CHARTS } from "../src/view/lightmapUV.ts";

const ARENAS = { test: TEST_ARENA, ...BATTLE_ARENAS };
const FILE = "data/lightmaps.json";
const hints = existsSync(FILE) ? (JSON.parse(readFileSync(FILE, "utf8")) as Record<string, unknown>) : {};
const names = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(ARENAS);
for (const name of names) {
  const def = ARENAS[name as keyof typeof ARENAS];
  const tris = drawnTris(buildArena(def));
  const lay = layoutLightmap(tris, def.size / 2, 2048, THIN_CHARTS.has(name));
  hints[name] = { hash: arenaHash(tris), density: lay.density, mode: lay.mode };
  console.log(`${name}: ${lay.density.toFixed(4)} texels/m, order ${lay.mode}`);
}
writeFileSync(FILE, JSON.stringify(hints, null, 1) + "\n");
