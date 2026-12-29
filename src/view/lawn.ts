// Lawns and flower beds in the arena's own floor: a top-down map of distances (src/sim/arenas/plazaGreen.ts) the arena
// shader reads to pick the grass or the bed in place of the paving. The outline's own sides lie in a table under the map: the
// kerb is drawn along them, stone by stone, so it cannot drift from the lawn (arenaView.ts HAS_LAWN). It is only drawn: flush. No geometry and no draw: grass costs what the paving under it did, and takes the same light.
// The map is a file (public/textures/lawn_plaza.webp): a million places worked out while the loading card waits took
// seconds. After a change of the layout: node --experimental-transform-types tools/lawnmap.ts (test/surround.ts says so).
import * as THREE from "three";
import { bedAt, DECK, LAWN_EDGES, lawnAt, lawnEdgeAt, PLAZA_POST } from "../sim/arenas/plazaGreen.ts";
import { loadImage } from "./images.ts";

export interface LawnMap {
  tex: Promise<THREE.Texture>;
  /** World x0, z0 and 1 / size (m). */
  rect: THREE.Vector3;
  /** The raised lawn's outline: half its x, z0, z1. */
  deck: THREE.Vector3;
  /** The landmarks' paved rings: x (either side), z, from, to. */
  post: THREE.Vector4;
}

export const LAWN_SIZE = 1024;
const HALF = 106;
/** Metres either side of an edge the map holds. */
export const LAWN_REACH = 1.2;

/** Rows under the map: the outline's sides themselves (LAWN_EDGES), five texels each, a number in the three colours of one. */
const TABLE = 2;
export const LAWN_ROWS = LAWN_SIZE + TABLE;

/** The map's pixels (tools and tests only: slow), or every `step`th of them each way, with the table under them. r: metres
 * inside a lawn, g: inside a bed (LAWN_REACH either side as 0..1), b: which side of the outline is nearest (255: none near). */
export function lawnPixels(step = 1): Uint8Array {
  const n = LAWN_SIZE / step,
    px = new Uint8Array(n * n * 3 + TABLE * LAWN_SIZE * 3);
  const byte = (d: number) => Math.round(Math.min(1, Math.max(0, d / (2 * LAWN_REACH) + 0.5)) * 255);
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const x = ((i * step + 0.5) / LAWN_SIZE) * 2 * HALF - HALF,
        z = ((j * step + 0.5) / LAWN_SIZE) * 2 * HALF - HALF,
        o = (j * n + i) * 3;
      const d = lawnAt(x, z);
      px[o] = byte(d);
      px[o + 2] = Math.abs(d) < LAWN_REACH ? lawnEdgeAt(x, z) : 255;
      if (d > -LAWN_REACH) px[o + 1] = byte(bedAt(x, z));
    }
  LAWN_EDGES.forEach((e, i) => {
    const at = n * n * 3 + i * 15;
    [e.a[0], e.a[1], e.ring ? e.r : e.b[0], e.b[1]].forEach((v, k) => {
      const q = Math.round(((v + 128) / 256) * 16777215);
      px.set([q >> 16, (q >> 8) & 255, q & 255], at + k * 3);
    });
    px.set([e.ring + (e.wall ? 4 : 0) + (e.reflex ? 8 : 0), e.next, e.prev], at + 12);
  });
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
    post: new THREE.Vector4(PLAZA_POST.x, PLAZA_POST.z, PLAZA_POST.inner, PLAZA_POST.outer),
  };
}
