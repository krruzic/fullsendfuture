// A tileable value-noise texture (256 x 256 RGBA, made once): R / G / B are fBm at 4 / 12 / 40 cells per tile, A a
// cellular-ish blotch field. The arena shader samples it in world space to vary colour, roughness and grime and to
// pick between texture samples (no visible repeats); decals use it to roughen their edges.
import * as THREE from "three";
import { art, uploadOnce } from "./art.ts";
import { N } from "./noisePixels.ts";

let tex: THREE.DataTexture | null = null;

export function noiseTexture(): THREE.DataTexture {
  if (tex) return tex;
  tex = new THREE.DataTexture(art().noise, N, N, THREE.RGBAFormat);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  uploadOnce(tex);
  return tex;
}
