// The bounding volume tree over a mesh's triangles that src/view/cull.ts walks. The triangles stay in the order they
// were made: every node is a run of consecutive ones. (Where surfaces meet at the same depth the later triangle shows,
// so any other order changes pixels.) Meshes are built piece by piece, so what is next in the list is mostly next in
// space; where it is not, the tree cuts there. No three.js in here: the arena's is built in its worker
// (src/view/arenaGeo.ts).

/** Triangles in a cluster at most. */
export const LEAF = 64;
/** A run is cut below LEAF, down to this, where it falls into far apart parts. */
const SMALL = 12;
/** Bounds are grown by this (m): rounding in the vertex shader and in the planes. */
export const PAD = 0.02;

/** Nodes in depth-first order (a node's children follow it; `skip` is the node after its subtree). */
export interface Tree {
  n: number;
  /** Triangles of the mesh. */
  tris: number;
  /** Per node: box centre xyz, half size xyz. */
  box: Float32Array;
  /** Per node: back-face cone apex xyz, axis xyz, cutoff (2 = never culled), 1 / the least cosine to the axis. */
  cone: Float32Array;
  skip: Int32Array;
  /** Per node: first triangle and triangle count. */
  first: Int32Array;
  count: Int32Array;
  leaf: Uint8Array;
}

/** `reach`: how far (m) the vertex shader moves a vertex from its place at most. */
export function buildTree(
  pos: ArrayLike<number>,
  nTris: number,
  index: ArrayLike<number> | null,
  leaf = LEAF,
  reach = 0,
): Tree {
  const pad = PAD + reach;
  const V = (t: number, k: number) => (index ? index[t * 3 + k] : t * 3 + k) * 3;
  // per triangle: unit normal (zero for one with no area: it covers nothing and counts for nothing), box
  const nor = new Float32Array(nTris * 3);
  const box = new Float32Array(nTris * 6);
  for (let t = 0; t < nTris; t++) {
    const a = V(t, 0),
      b = V(t, 1),
      c = V(t, 2);
    const ux = pos[b] - pos[a],
      uy = pos[b + 1] - pos[a + 1],
      uz = pos[b + 2] - pos[a + 2];
    const vx = pos[c] - pos[a],
      vy = pos[c + 1] - pos[a + 1],
      vz = pos[c + 2] - pos[a + 2];
    const nx = uy * vz - uz * vy,
      ny = uz * vx - ux * vz,
      nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz);
    const o = t * 6;
    if (l === 0 && !reach) {
      box.fill(Infinity, o, o + 3);
      box.fill(-Infinity, o + 3, o + 6);
      continue;
    }
    nor[t * 3] = nx / (l || 1);
    nor[t * 3 + 1] = ny / (l || 1);
    nor[t * 3 + 2] = nz / (l || 1);
    for (let k = 0; k < 3; k++) {
      const p = pos[a + k],
        q = pos[b + k],
        r = pos[c + k];
      box[o + k] = Math.min(p, q, r);
      box[o + 3 + k] = Math.max(p, q, r);
    }
  }
  const nBox: number[] = [],
    nCone: number[] = [],
    skip: number[] = [],
    first: number[] = [],
    count: number[] = [],
    isLeaf: number[] = [];
  const B = [0, 0, 0, 0, 0, 0];
  const empty = () => {
    B[0] = B[1] = B[2] = Infinity;
    B[3] = B[4] = B[5] = -Infinity;
  };
  const grow = (t: number) => {
    const o = t * 6;
    if (box[o] < B[0]) B[0] = box[o];
    if (box[o + 1] < B[1]) B[1] = box[o + 1];
    if (box[o + 2] < B[2]) B[2] = box[o + 2];
    if (box[o + 3] > B[3]) B[3] = box[o + 3];
    if (box[o + 4] > B[4]) B[4] = box[o + 4];
    if (box[o + 5] > B[5]) B[5] = box[o + 5];
  };
  const area = () => {
    const x = B[3] - B[0],
      y = B[4] - B[1],
      z = B[5] - B[2];
    return x < 0 ? 0 : x * y + y * z + z * x;
  };

  const node = (s: number, e: number): number => {
    empty();
    let ax = 0,
      ay = 0,
      az = 0;
    for (let t = s; t < e; t++) {
      grow(t);
      ax += nor[t * 3];
      ay += nor[t * 3 + 1];
      az += nor[t * 3 + 2];
    }
    const none = B[3] < B[0];
    const cx = none ? 0 : (B[0] + B[3]) / 2,
      cy = none ? 0 : (B[1] + B[4]) / 2,
      cz = none ? 0 : (B[2] + B[5]) / 2;
    if (none) nBox.push(0, 0, 0, 0, 0, 0);
    else nBox.push(cx, cy, cz, (B[3] - B[0]) / 2 + pad, (B[4] - B[1]) / 2 + pad, (B[5] - B[2]) / 2 + pad);
    // the cone: every triangle faces away from an eye e when the direction from e to the apex is within
    // (90 deg - spread) of the axis; the apex lies behind every triangle's plane
    const l = Math.hypot(ax, ay, az);
    let cut = 2,
      back = 0,
      far = 0;
    if (l > 1e-6) {
      ax /= l;
      ay /= l;
      az /= l;
      let min = 1;
      for (let o = s * 3; o < e * 3; o += 3) {
        const d = nor[o] * ax + nor[o + 1] * ay + nor[o + 2] * az;
        if (d < min && (nor[o] || nor[o + 1] || nor[o + 2])) min = d;
      }
      if (min > 0.2) {
        for (let t = s; t < e; t++) {
          const o = t * 3;
          if (!nor[o] && !nor[o + 1] && !nor[o + 2]) continue;
          const p = V(t, 0);
          const h = nor[o] * (cx - pos[p]) + nor[o + 1] * (cy - pos[p + 1]) + nor[o + 2] * (cz - pos[p + 2]);
          const q = h / (nor[o] * ax + nor[o + 1] * ay + nor[o + 2] * az);
          if (q > back) back = q;
        }
        back += PAD / min;
        cut = Math.sqrt(Math.max(0, 1 - min * min)) + 0.003;
        far = 1 / min;
      }
    }
    nCone.push(cx - ax * back, cy - ay * back, cz - az * back, ax, ay, az, cut, far);
    skip.push(0);
    first.push(s);
    count.push(e - s);
    isLeaf.push(0);
    return skip.length - 1;
  };

  const right = new Float64Array(nTris + 1);
  const split = (s: number, e: number): void => {
    const id = node(s, e);
    const whole = area() * (e - s);
    // where to cut the run: the least surface x triangles on both sides (every place tried; of a long run not its
    // ends, so the depth stays logarithmic)
    const edge = e - s > 4 * leaf ? (e - s) >> 4 : 0;
    let best = Infinity,
      at = -1;
    if (e - s > SMALL) {
      empty();
      for (let t = e - 1; t > s; t--) {
        grow(t);
        right[t] = area() * (e - t);
      }
      empty();
      for (let t = s; t < e - 1; t++) {
        grow(t);
        const c = area() * (t + 1 - s) + right[t + 1];
        if (c < best && t + 1 - s >= edge && e - t - 1 >= edge) ((best = c), (at = t + 1));
      }
    }
    if (at < 0 || (e - s <= leaf && best > whole * 0.6)) isLeaf[id] = 1;
    else {
      split(s, at);
      split(at, e);
    }
    skip[id] = skip.length;
  };
  split(0, nTris);
  return {
    n: skip.length,
    tris: nTris,
    box: new Float32Array(nBox),
    cone: new Float32Array(nCone),
    skip: new Int32Array(skip),
    first: new Int32Array(first),
    count: new Int32Array(count),
    leaf: new Uint8Array(isLeaf),
  };
}
