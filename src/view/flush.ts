// Where two drawn faces carry on into each other: edges that lie along one another (whole or in part) with faces on either
// side that look nearly the same way. Such a line is a joint in one surface: it must not show as a step in the light map
// (lightmapUV.ts puts coplanar ones in one chart, tools/stitch.py evens out the rest after the bake), nor as a worn edge
// (arenaGeo.ts boundaryDistances). For arenas with ArenaDef.packed.
import type { LmTri } from "./lightmapUV.ts";

type V = { x: number; y: number; z: number };
export interface Joint {
  /** The two faces, and the edge of each (0: a-b, 1: b-c, 2: c-a). */
  i: number;
  ei: number;
  j: number;
  ej: number;
  /** The ends of what they share, and how alike the faces look (cosine). */
  p: V;
  q: V;
  cos: number;
}
const sub = (a: V, b: V): V => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const dot = (a: V, b: V) => a.x * b.x + a.y * b.y + a.z * b.z;
const cross = (a: V, b: V): V => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x });
const along = (o: V, d: V, t: number): V => ({ x: o.x + d.x * t, y: o.y + d.y * t, z: o.z + d.z * t });

/** `least`: joints shorter than this (m) are left out; `turn`: the cosine down to which two faces are one surface. */
export function joints(tris: LmTri[], use: (i: number) => boolean, least = 0.3, turn = 0.9): Joint[] {
  interface E {
    i: number;
    e: number;
    d: V;
    /** The line's point nearest the origin; the edge's reach along the line. */
    o: V;
    t0: number;
    t1: number;
    /** From the edge into its face. */
    into: V;
    n: V;
    /** The last edge that looked at it (an edge lies in up to eight cells of the other's). */
    by: number;
  }
  let edge = 0;
  const C = 0.1,
    near = (v: number, c0: number) => (v / C + 0.5 - c0 < 0.5 ? c0 - 1 : c0 + 1);
  // (cells of 10 cm in one exact number: 14 bits a coordinate)
  const cell = (x: number, y: number, z: number) => ((x + 8192) * 16384 + y + 8192) * 16384 + z + 8192;
  const grid = new Map<number, E[]>();
  const out: Joint[] = [];
  for (let i = 0; i < tris.length; i++) {
    if (tris[i].hidden || !use(i)) continue;
    const { a: A, b: B, c: D } = tris[i];
    const long = (u: V, v: V) => (u.x - v.x) ** 2 + (u.y - v.y) ** 2 + (u.z - v.z) ** 2 >= least * least;
    if (!long(A, B) && !long(B, D) && !long(D, A)) continue;
    const ux = B.x - A.x,
      uy = B.y - A.y,
      uz = B.z - A.z,
      vx = D.x - A.x,
      vy = D.y - A.y,
      vz = D.z - A.z;
    const cx = uy * vz - uz * vy,
      cy = uz * vx - ux * vz,
      cz = ux * vy - uy * vx,
      l = Math.sqrt(cx * cx + cy * cy + cz * cz);
    if (l < 1e-6) continue;
    const n = { x: cx / l, y: cy / l, z: cz / l };
    for (let e = 0; e < 3; e++) {
      const a = e === 0 ? A : e === 1 ? B : D,
        b = e === 0 ? B : e === 1 ? D : A;
      let d = sub(b, a);
      const len = Math.sqrt(dot(d, d));
      if (len < least) continue;
      d = { x: d.x / len, y: d.y / len, z: d.z / len };
      const into0 = cross(n, d);
      const s = Math.abs(d.x) > 1e-4 ? d.x : Math.abs(d.y) > 1e-4 ? d.y : d.z;
      if (s < 0) d = { x: -d.x, y: -d.y, z: -d.z };
      const o = along(a, d, -dot(a, d));
      const ta = dot(a, d),
        tb = dot(b, d);
      const E: E = { i, e, d, o, t0: Math.min(ta, tb), t1: Math.max(ta, tb), into: into0, n, by: -1 };
      edge++;
      const x = Math.floor(o.x / C + 0.5),
        y = Math.floor(o.y / C + 0.5),
        z = Math.floor(o.z / C + 0.5);
      const x1 = near(o.x, x),
        y1 = near(o.y, y),
        z1 = near(o.z, z);
      for (let gx = x, kx = 0; kx < 2; kx++, gx = x1)
        for (let gy = y, ky = 0; ky < 2; ky++, gy = y1)
          for (let gz = z, kz = 0; kz < 2; kz++, gz = z1) {
            const there = grid.get(cell(gx, gy, gz));
            if (!there) continue;
            for (const F of there) {
              if (F.i === i || F.by === edge) continue;
              F.by = edge;
              const cos = dot(F.n, n);
              if (cos < turn || dot(F.d, d) < 0.99999 || dot(F.into, into0) > -0.8) continue;
              const w = sub(F.o, o);
              if (dot(w, w) > 0.02 * 0.02) continue;
              const t0 = Math.max(F.t0, E.t0),
                t1 = Math.min(F.t1, E.t1);
              if (t1 - t0 < least) continue;
              out.push({ i, ei: e, j: F.i, ej: F.e, p: along(o, d, t0), q: along(o, d, t1), cos });
            }
          }
      const k = cell(x, y, z);
      const g = grid.get(k);
      if (g) g.push(E);
      else grid.set(k, [E]);
    }
  }
  return out;
}

const FOUND = new WeakMap<LmTri[], Joint[]>();
/** The joints of a packed arena's own pieces (looked for once: the light map's layout and the worn edges both ask). */
export function ownJoints(tris: LmTri[]): Joint[] {
  let l = FOUND.get(tris);
  if (!l) FOUND.set(tris, (l = joints(tris, (i) => !!tris[i].fuse && !(tris[i] as { tex?: object }).tex, 0.6)));
  return l;
}

/** Where a point of face i lies in the light map. */
export function lmAt(t: LmTri, uv: Float32Array, i: number, p: V): [number, number] {
  const e1 = sub(t.b, t.a),
    e2 = sub(t.c, t.a),
    w = sub(p, t.a);
  const d11 = dot(e1, e1),
    d12 = dot(e1, e2),
    d22 = dot(e2, e2),
    w1 = dot(w, e1),
    w2 = dot(w, e2);
  const det = d11 * d22 - d12 * d12 || 1;
  const s = (d22 * w1 - d12 * w2) / det,
    r = (d11 * w2 - d12 * w1) / det;
  const at = (k: number) =>
    uv[i * 6 + k] + (uv[i * 6 + 2 + k] - uv[i * 6 + k]) * s + (uv[i * 6 + 4 + k] - uv[i * 6 + k]) * r;
  return [at(0), at(1)];
}

/** The joints whose two sides lie in different places of the light map: [u0 v0 u1 v1 of the one side, and of the other]. */
export function lightSeams(tris: LmTri[], uv: Float32Array, size: number, list: Joint[]): { j: Joint; uv: number[] }[] {
  const out: { j: Joint; uv: number[] }[] = [];
  for (const j of list) {
    const q = [
      lmAt(tris[j.i], uv, j.i, j.p),
      lmAt(tris[j.i], uv, j.i, j.q),
      lmAt(tris[j.j], uv, j.j, j.p),
      lmAt(tris[j.j], uv, j.j, j.q),
    ];
    const off = Math.max(
      Math.hypot(q[0][0] - q[2][0], q[0][1] - q[2][1]),
      Math.hypot(q[1][0] - q[3][0], q[1][1] - q[3][1]),
    );
    if (off * size > 0.05) out.push({ j, uv: q.flat() });
  }
  return out;
}
