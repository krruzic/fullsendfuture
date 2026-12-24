// Mat ids (src/sim/arena.ts) by name, in order, and where a material an arena's data/textures.json doesn't map
// falls back to (shared by the renderer and the bake tool, so both pick the same layer).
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

type MatMap = { top?: string; side?: string; base?: string; baseH?: number; zone?: { r: number; layer: string } };

/** The arena's mapping for a material, following the fallbacks. */
export function matOf(mats: Record<string, MatMap>, name: string): MatMap {
  let n: string | undefined = name;
  while (n && !mats[n]) n = MAT_FALLBACK[n];
  return (n && mats[n]) || {};
}
