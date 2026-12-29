// Vertices sent once (docs/handoff/perf3-day.md). Everything built here is lists of triangles with three vertices each, and
// integrated graphics are slower at vertices than at anything else: `weld` keeps one of every set of equal vertices (equal
// to the bit in every attribute) and an index in the triangles' own order; the picture is the same. `spots`: the same for
// passes that only want to know where things are (depth, shadows): the first vertex at every vertex's position, so an
// index over the buffers a mesh has already. No three.js objects in `spots`: the arena's is worked out in its worker.
import * as THREE from "three";

/** For every vertex the first that is equal to it in all of `cols` (each `n` runs of whole 32-bit words). */
function firsts(cols: { w: Uint32Array; size: number }[], n: number): Uint32Array {
  let bits = 4;
  while (1 << bits < n * 2) bits++;
  const mask = (1 << bits) - 1,
    table = new Int32Array(1 << bits).fill(-1),
    out = new Uint32Array(n);
  const same = (a: number, b: number): boolean => {
    for (const { w, size } of cols)
      for (let k = 0; k < size; k++) if (w[a * size + k] !== w[b * size + k]) return false;
    return true;
  };
  for (let i = 0; i < n; i++) {
    let h = 0;
    for (const { w, size } of cols)
      for (let k = i * size, e = k + size; k < e; k++) {
        h = Math.imul(h ^ w[k], 0x9e3779b1);
        h ^= h >>> 15;
      }
    h &= mask;
    while (table[h] >= 0 && !same(table[h], i)) h = (h + 1) & mask;
    out[i] = table[h] < 0 ? (table[h] = i) : table[h];
  }
  return out;
}

const words = (a: ArrayBufferView): Uint32Array => new Uint32Array(a.buffer, a.byteOffset, a.byteLength >> 2);

/** The first vertex at every vertex's position, or at every number's of `index`. */
export function spots(pos: Float32Array, index: ArrayLike<number> | null = null): Uint32Array {
  const first = firsts([{ w: words(pos), size: 3 }], pos.length / 3);
  return index ? Uint32Array.from(index, (v) => first[v]) : first;
}

/** One of every set of equal vertices, and an index. Leaves alone what has one, what is written to while the game runs
 * and what this does not know. An instanced thing's own numbers stay as they are. */
export function weld(g: THREE.BufferGeometry): void {
  const p = g.attributes.position;
  if (g.index || !p || g.groups.length || Object.keys(g.morphAttributes).length) return;
  const mine = Object.entries(g.attributes).filter(
    ([, a]) => !(a as THREE.InstancedBufferAttribute).isInstancedBufferAttribute,
  );
  const n = p.count,
    cols: { w: Uint32Array; size: number }[] = [];
  const own = new Set<unknown>();
  for (const [, a] of mine) {
    const b = a as THREE.BufferAttribute;
    const each = b.array.BYTES_PER_ELEMENT * b.itemSize;
    // (interleaved: its buffer is one column; every view of it is found again by its name)
    const at = a instanceof THREE.InterleavedBufferAttribute ? a.data : b;
    if (own.has(at)) continue;
    own.add(at);
    if (at instanceof THREE.InterleavedBuffer) {
      if (at instanceof THREE.InstancedInterleavedBuffer) return;
      if (!(at.array instanceof Float32Array) || at.usage !== THREE.StaticDrawUsage) return;
      cols.push({ w: words(at.array), size: at.stride });
      continue;
    }
    if (b.usage !== THREE.StaticDrawUsage || b.count !== n || b.array.length !== n * b.itemSize) return;
    if (each % 4 === 0 && b.array.byteOffset % 4 === 0) cols.push({ w: words(b.array), size: each / 4 });
    else cols.push({ w: Uint32Array.from(b.array), size: b.itemSize });
  }
  const first = firsts(cols, n);
  const keep: number[] = [],
    to = new Uint32Array(n);
  for (let i = 0; i < n; i++) to[i] = first[i] === i ? keep.push(i) - 1 : to[first[i]];
  if (keep.length > n * 0.95) return;
  const pick = <T extends THREE.TypedArray>(a: T, size: number): T => {
    const out = new (a.constructor as new (n: number) => T)(keep.length * size);
    keep.forEach((v, i) => {
      for (let k = 0; k < size; k++) out[i * size + k] = a[v * size + k];
    });
    return out;
  };
  const made = new Map<THREE.InterleavedBuffer, THREE.InterleavedBuffer>();
  for (const [name, a] of mine) {
    if (a instanceof THREE.InterleavedBufferAttribute) {
      let d = made.get(a.data);
      if (!d) made.set(a.data, (d = new THREE.InterleavedBuffer(pick(a.data.array, a.data.stride), a.data.stride)));
      g.setAttribute(name, new THREE.InterleavedBufferAttribute(d, a.itemSize, a.offset, a.normalized));
      continue;
    }
    const b = a as THREE.BufferAttribute;
    const c = new THREE.BufferAttribute(pick(b.array, b.itemSize), b.itemSize, b.normalized);
    c.gpuType = b.gpuType;
    g.setAttribute(name, c);
  }
  g.setIndex(new THREE.BufferAttribute(keep.length > 65535 ? to : Uint16Array.from(to), 1));
}
