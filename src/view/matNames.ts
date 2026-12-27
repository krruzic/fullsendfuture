// Mat ids (src/sim/arena.ts) by name, in order, and where a material an arena's data/textures.json doesn't map
// falls back to (shared by the renderer and the bake tool, so both pick the same layer).
import type { Tri } from "../sim/arena.ts";

export const MATS = [
  "floor",
  "wall",
  "ramp",
  "metal",
  "ice",
  "glow",
  "deck",
  "brick",
  "boost",
  "trim",
  "struct",
  "prop",
  "prop2",
  "rail",
  "canvas",
  "canopy",
];

export const MAT_FALLBACK: Record<string, string> = {
  trim: "wall",
  struct: "wall",
  prop: "metal",
  prop2: "brick",
  rail: "metal",
  canvas: "prop2",
  canopy: "struct",
};

type MatMap = {
  top?: string;
  side?: string;
  under?: string;
  base?: string;
  baseH?: number;
  zone?: { r: number; layer: string };
};

/** The arena's mapping for a material, following the fallbacks. */
export function matOf(mats: Record<string, MatMap>, name: string): MatMap {
  let n: string | undefined = name;
  while (n && !mats[n]) n = MAT_FALLBACK[n];
  return (n && mats[n]) || {};
}

/** Faces of a skin: a layer for all of them, or by where they look; what is left out draws the material's own. */
export type Skin =
  string | { top?: string; side?: string; under?: string; /** Keep the piece's tint. */ tint?: boolean; kind?: number };

/** Which of the arena's skins (textures.json "skins", in order) a face wears: the first of skin/mat, skin, tag/mat,
 * tag that has an entry; -1 none. */
export function skinOf(names: ReadonlyMap<string, number>, part: Tri["part"], mat: number): number {
  if (!part) return -1;
  for (const n of part) {
    if (!n) continue;
    const i = names.get(`${n}/${MATS[mat]}`) ?? names.get(n);
    if (i !== undefined) return i;
  }
  return -1;
}
