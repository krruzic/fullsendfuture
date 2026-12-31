// One mesh with several geometries in turn: a batch with a buffer for every view, a stand-in that a shadow map and a
// depth pass want differently. Our three.js (vite.three.ts) remembers on the object which vertex array and which program
// its last draw had, and looks both up at length when the geometry is another one than then: so each geometry's are kept
// with it, and put back with it.
import type * as THREE from "three";

/** What vite.three.ts keeps on an object. */
type Kept = { __vao?: unknown; __program?: unknown };

export interface Dress {
  geo: THREE.BufferGeometry;
  vao?: unknown;
  program?: unknown;
}

const worn = new WeakMap<THREE.Mesh, Dress>();

/** From now on `m` is drawn with `d.geo`, as it was the last time it wore it. */
export function wear(m: THREE.Mesh, d: Dress): void {
  const was = worn.get(m),
    k = m as THREE.Mesh & Kept;
  if (was !== d) {
    if (was) ((was.vao = k.__vao), (was.program = k.__program));
    k.__vao = d.vao;
    k.__program = d.program;
    worn.set(m, d);
  }
  m.geometry = d.geo;
}
