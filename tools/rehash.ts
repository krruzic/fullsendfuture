// One-off migration for public/light/<arena>.json: arenaHash() no longer counts hidden (ghost) faces, so a bake
// whose hash matches the old formula on the current geometry gets the new hash (the chart layout of the drawn faces
// is the same; the bake never saw ghosts). Bakes that were already stale stay stale. Run it on bakes made by a
// build from before the change (any LAYOUT).
// Usage: node --experimental-transform-types tools/rehash.ts [arena ...|all]
import { readFileSync, writeFileSync } from "node:fs";
import { buildArena, type ArenaDef } from "../src/sim/arena.ts";
import { BATTLE_ARENAS } from "../src/sim/arenas/battle.ts";
import { TEST_ARENA } from "../src/sim/arenas/test.ts";
import { arenaHash, type LmTri } from "../src/view/lightmapUV.ts";

/** arenaHash before hidden faces were left out (at chart layout `layout`). */
function legacyHash(tris: LmTri[], layout: number): string {
  let h = (0x811c9dc5 ^ layout) >>> 0;
  const mix = (v: number) => {
    h ^= Math.round(v * 100) & 0xffffffff;
    h = Math.imul(h, 0x01000193) >>> 0;
  };
  for (const t of tris) {
    for (const p of [t.a, t.b, t.c]) (mix(p.x), mix(p.y), mix(p.z));
    if (t.hidden) mix(7);
  }
  return (h >>> 0).toString(16).padStart(8, "0") + "-" + tris.length;
}

const ARENAS: Record<string, ArenaDef> = { test: TEST_ARENA, ...BATTLE_ARENAS };
const names = process.argv.slice(2).filter((a) => a !== "all");
for (const name of names.length ? names : Object.keys(ARENAS)) {
  const file = `public/light/${name}.json`;
  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch {
    continue;
  }
  const meta = JSON.parse(text) as { hash: string };
  const tris = buildArena(ARENAS[name]).tris;
  const now = arenaHash(tris);
  if (meta.hash === now) console.log(`${name}: current`);
  else if ([1, 2, 3, 4, 5].some((l) => meta.hash === legacyHash(tris, l))) {
    writeFileSync(file, text.replace(`"${meta.hash}"`, `"${now}"`));
    console.log(`${name}: ${meta.hash} -> ${now}`);
  } else console.log(`${name}: stale (rebake)`);
}
