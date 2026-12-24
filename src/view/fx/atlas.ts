// The effects atlas: one 1024 x 1024 RGBA texture of 4 x 4 procedural sprites (made once at start-up, no files:
// atlasPixels.ts),
// so every particle, decal and projectile sprite can share one texture and one draw per blend mode. RGB carries
// shading (smoke puffs are lit from above, fire tongues are hot at the root), A the coverage.
import * as THREE from "three";
import { art, uploadOnce } from "../art.ts";
import { G, S } from "./atlasPixels.ts";

export const enum Tile {
  Glow = 0,
  Core = 1,
  Streak = 2,
  Star = 3,
  Puff0 = 4,
  Puff1 = 5,
  Puff2 = 6,
  Puff3 = 7,
  Ring = 8,
  Shock = 9,
  Scorch = 10,
  Shard = 11,
  Arc = 12,
  Plus = 13,
  Flame = 14,
  Disc = 15,
}

let atlas: THREE.DataTexture | null = null;

export function fxAtlas(): THREE.DataTexture {
  if (atlas) return atlas;
  const W = S * G;
  atlas = new THREE.DataTexture(art().atlas, W, W, THREE.RGBAFormat);
  atlas.generateMipmaps = true;
  atlas.minFilter = THREE.LinearMipmapLinearFilter;
  atlas.magFilter = THREE.LinearFilter;
  atlas.anisotropy = 1;
  atlas.needsUpdate = true;
  uploadOnce(atlas);
  return atlas;
}

/** GLSL: the uv of tile `t` (float) in the atlas for a quad uv in [0,1]. Half-texel inset against mip bleed. */
export const ATLAS_GLSL = /* glsl */ `
vec2 atlasUv(float t, vec2 uv) {
  float tx = mod(t, ${G}.0), ty = floor(t / ${G}.0);
  uv = clamp(vec2(uv.x, 1.0 - uv.y), 0.004, 0.996);
  return (vec2(tx, ty) + uv) / ${G}.0;
}`;
