// Lawns and flower beds in the arena's own floor: a top-down map of distances (src/sim/arenas/plazaGreen.ts) the arena
// shader reads to pick the grass, the bed or the worn layer in place of the paving, with a flush kerb round each
// (arenaView.ts HAS_LAWN). No geometry and no draw: grass costs what the paving under it did, and takes the same light.
// The map is a file (public/textures/lawn_plaza.webp): a million places worked out while the loading card waits took
// seconds. After a change of the layout: node --experimental-transform-types tools/lawnmap.ts (test/surround.ts says so).
import * as THREE from "three";
import { bedAt, DECK, lawnAt, wearAt } from "../sim/arenas/plazaGreen.ts";
import { loadImage } from "./images.ts";

export interface LawnMap {
  tex: Promise<THREE.Texture>;
  /** World x0, z0 and 1 / size (m). */
  rect: THREE.Vector3;
  /** The raised lawn's outline: half its x, z0, z1. */
  deck: THREE.Vector3;
}

export const LAWN_SIZE = 1024;
const HALF = 106;
/** Metres either side of an edge the map holds. */
export const LAWN_REACH = 1.2;

/** The map's pixels (tools and tests only: slow), or every `step`th of them each way. r: metres inside a lawn, g: inside a bed (LAWN_REACH either side as 0..1), b: wear. */
export function lawnPixels(step = 1): Uint8Array {
  const n = LAWN_SIZE / step,
    px = new Uint8Array(n * n * 3);
  const byte = (d: number) => Math.round(Math.min(1, Math.max(0, d / (2 * LAWN_REACH) + 0.5)) * 255);
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const x = ((i * step + 0.5) / LAWN_SIZE) * 2 * HALF - HALF,
        z = ((j * step + 0.5) / LAWN_SIZE) * 2 * HALF - HALF,
        o = (j * n + i) * 3;
      const d = lawnAt(x, z);
      px[o] = byte(d);
      if (d < -LAWN_REACH) continue;
      px[o + 1] = byte(bedAt(x, z));
      px[o + 2] = Math.round(wearAt(x, z) * 255);
    }
  return px;
}

export function lawnMap(arena: string): LawnMap | null {
  if (arena !== "plaza") return null;
  return {
    tex: loadImage("textures/lawn_plaza.webp", { arena: true }).then((t) => {
      t.generateMipmaps = false;
      return t;
    }),
    rect: new THREE.Vector3(-HALF, -HALF, 1 / (2 * HALF)),
    deck: new THREE.Vector3(DECK.hx, DECK.z0, DECK.z1),
  };
}
