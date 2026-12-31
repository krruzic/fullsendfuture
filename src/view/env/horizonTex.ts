// The horizon's textures (tools/backfac.py --cutouts; arenaTextures.ts loads them with the arena's own): mountains, as
// strips with their sky cut away, and Tundra's pines. A file of its own so that the loader needs none of the builders.
import type * as THREE from "three";

export const HORIZON = {
  ridge: { value: null as THREE.Texture | null },
  pines: { value: null as THREE.Texture | null },
  /** Trees, people and trucks' sides (data/cards.json). */
  cards: { value: null as THREE.Texture | null },
  /** The Plaza's leaves, bark and border plants (tools/green_tex.py; src/view/trees.ts). */
  green: { value: null as THREE.Texture | null },
  on: { value: 0 },
};
/** The mountains an arena looks out on. */
export function ridgeOf(arena: string): string | null {
  if (arena === "tundra") return "ridge_snow.ktx2";
  return ["atomic", "roadkill", "melee", "downtown", "stadium", "station"].includes(arena) ? "ridge_dry.ktx2" : null;
}
