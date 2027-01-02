// Lightmap charts for an arena (pure TS: the bake tool and the client both run it, so the UVs never ship): the
// collision triangles grouped into flat charts (coplanar, edge-connected), each projected onto its plane (tops on
// world xz, sides horizontal x up), scaled to a texel density and shelf-packed into one square atlas. Faces nobody
// sees (buried below the ground, undersides on the ground) get no space (below-ground faces open to the sky, like a
// river bed, do); faces outside the walls get a quarter of the density.
// arenaHash() fingerprints the drawn geometry so a stale bake is ignored. Hidden (ghost, collision-only) faces are
// left out of both, so collision proxies can change without a rebake.

import { ownJoints } from "./flush.ts";
import { NumMap } from "./numMap.ts";

export interface LmTri {
  a: { x: number; y: number; z: number };
  b: { x: number; y: number; z: number };
  c: { x: number; y: number; z: number };
  /** Not drawn: no space. */
  hidden?: boolean;
  /** Own chart (curved pieces): key and corner coordinates in metres. */
  lm?: { k: number; uv: number[]; pack?: boolean };
  /** Coplanar faces that meet along part of an edge go into one chart. */
  fuse?: number;
  /** A ramp's road (with `lm`: in one chart, which the hash has to know). */
  road?: boolean;
}

export interface LmLayout {
  /** Atlas size in texels (square). */
  size: number;
  /** Texels per metre on full-density charts. */
  density: number;
  /** Per triangle corner (a, b, c): u, v in 0..1 (v from the top row). */
  uv: Float32Array;
  /** The packing order that won the search (with `density`: what `known` takes to skip it). */
  mode: number;
}

const PAD = 3;
/** Bumped when the chart layout changes, so older bakes count as stale (flat fallback) instead of mis-mapped. */
const LAYOUT = 3;

export function arenaHash(tris: LmTri[]): string {
  let h = (0x811c9dc5 ^ LAYOUT) >>> 0;
  const mix = (v: number) => {
    h ^= Math.round(v * 100) & 0xffffffff;
    h = Math.imul(h, 0x01000193) >>> 0;
  };
  let n = 0;
  for (const t of tris) {
    if (t.hidden) continue;
    for (const p of [t.a, t.b, t.c]) (mix(p.x), mix(p.y), mix(p.z));
    if (t.road && t.lm) t.lm.uv.forEach(mix);
    n++;
  }
  return (h >>> 0).toString(16).padStart(8, "0") + "-" + n;
}

type V = { x: number; y: number; z: number };
const sub = (a: V, b: V): V => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const cross = (a: V, b: V): V => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x });
const dot = (a: V, b: V) => a.x * b.x + a.y * b.y + a.z * b.z;
const norm = (a: V): V => {
  const l = Math.hypot(a.x, a.y, a.z) || 1;
  return { x: a.x / l, y: a.y / l, z: a.z / l };
};

/**
 * Below-ground faces and undersides at the ground that are buried (a wall's skirt, a slab's side, a deck's bottom on
 * the floor): everywhere just in front of the face is inside a solid, i.e. straight up the first face met is seen from
 * below its top side (normal up). Faces open to the sky or under an overhang (a river, a basin under a ramp, a pool,
 * a shaft, a coping's underside over the water) are kept. Triangles are
 * bucketed on an xz grid so each test only looks at the ones overhead.
 */
function buriedSet(tris: LmTri[], normals: V[]): Set<number> {
  const below: number[] = [];
  for (let i = 0; i < tris.length; i++) {
    const t = tris[i];
    const maxY = Math.max(t.a.y, t.b.y, t.c.y);
    if (!t.hidden && (maxY < -0.05 || (normals[i].y < -0.5 && maxY <= 0.05))) below.push(i);
  }
  const out = new Set<number>();
  if (!below.length) return out;
  // (small cells, a finger wider than the face: the edge test below lets a hair's breadth past it)
  const C = 1,
    ROUND = 0.01;
  const grid = new Map<number, number[]>();
  const cell = (x: number) => Math.floor(x / C);
  for (let j = 0; j < tris.length; j++) {
    const q = tris[j];
    if (q.hidden) continue;
    // (an upright one is over nothing: the test below passes it by)
    if (Math.abs((q.b.x - q.a.x) * (q.c.z - q.a.z) - (q.b.z - q.a.z) * (q.c.x - q.a.x)) < 1e-9) continue;
    const x0 = cell(Math.min(q.a.x, q.b.x, q.c.x) - ROUND),
      x1 = cell(Math.max(q.a.x, q.b.x, q.c.x) + ROUND),
      z0 = cell(Math.min(q.a.z, q.b.z, q.c.z) - ROUND),
      z1 = cell(Math.max(q.a.z, q.b.z, q.c.z) + ROUND);
    for (let x = x0; x <= x1; x++)
      for (let z = z0; z <= z1; z++) {
        const k = x * 65536 + z;
        let g = grid.get(k);
        if (!g) grid.set(k, (g = []));
        g.push(j);
      }
  }
  /** Is the point inside a solid (straight up, the first face met is seen from below its top side) or under the world? */
  const inside = (o: V): boolean => {
    let best = Infinity,
      up = false,
      floorBelow = false;
    for (const j of grid.get(cell(o.x) * 65536 + cell(o.z)) ?? []) {
      const q = tris[j];
      const ax = q.b.x - q.a.x,
        az = q.b.z - q.a.z,
        bx = q.c.x - q.a.x,
        bz = q.c.z - q.a.z;
      const det = ax * bz - az * bx;
      if (Math.abs(det) < 1e-9) continue;
      const px = o.x - q.a.x,
        pz = o.z - q.a.z;
      const u = (px * bz - pz * bx) / det,
        v = (ax * pz - az * px) / det;
      if (u < -1e-6 || v < -1e-6 || u + v > 1 + 1e-6) continue;
      const y = q.a.y + u * (q.b.y - q.a.y) + v * (q.c.y - q.a.y);
      if (y <= o.y) {
        floorBelow = true;
        continue;
      }
      // the nearest face above; on a tie (a slab lying flush on the floor) the top side wins
      const isUp = az * bx - ax * bz > 0;
      if (y < best - 1e-3) {
        best = y;
        up = isUp;
      } else if (y < best + 1e-3 && isUp) up = true;
    }
    // under the world (a floor slab's bottom) counts as buried too
    return (best < Infinity && up) || !floorBelow;
  };
  // buried when every sample over the face (middle, near each corner, edge middles) is just in front of a solid
  const W = [
    [1 / 3, 1 / 3, 1 / 3],
    [0.8, 0.1, 0.1],
    [0.1, 0.8, 0.1],
    [0.1, 0.1, 0.8],
    [0.45, 0.45, 0.1],
    [0.1, 0.45, 0.45],
    [0.45, 0.1, 0.45],
  ];
  for (const i of below) {
    const t = tris[i],
      n = normals[i];
    const all = W.every(([wa, wb, wc]) =>
      inside({
        x: t.a.x * wa + t.b.x * wb + t.c.x * wc + n.x * 0.05,
        y: t.a.y * wa + t.b.y * wb + t.c.y * wc + n.y * 0.05,
        z: t.a.z * wa + t.b.z * wb + t.c.z * wc + n.z * 0.05,
      }),
    );
    if (all) out.add(i);
  }
  return out;
}

interface Chart {
  tris: number[];
  /** Own coordinates (curved charts): corner u, v per triangle in metres instead of a plane projection. */
  own?: boolean;
  u: V;
  v: V;
  min: [number, number];
  max: [number, number];
  weight: number;
  w: number;
  h: number;
  x: number;
  y: number;
}

/** Charts and their packing for an arena of half-extent `half` (m), atlas `size` texels square. */
/** Arenas whose thin pieces (lattices, scaffold tubes, stencilled digits, icicles) get whole texels, and how many: see
 * `thin` below. */
export const THIN_CHARTS = new Map([
  ["roadkill", 1],
  ["tundra", 3],
  ["atomic", 3],
  ["station", 3],
]);

/**
 * `thin` (0: none): a chart narrower than that many texels is stretched to span them on that axis, so a texel centre lies
 * inside it and the bake reaches it (a 0.1 m bar covered half a texel beside the centre, was never baked and drew
 * black). Three where the arena has a day: its sky and bounce are baked at half the size, and only three texels are sure
 * to have the middle of one of those among them. Opt-in per arena (THIN_CHARTS): the packing is the same, only those charts' uvs move.
 */
export function layoutLightmap(
  tris: LmTri[],
  half: number,
  size = 2048,
  thin = 0,
  /** The density and packing order an earlier run on the same triangles found (data/lightmaps.json, written by the
   * bake): one packing instead of the search's eighty-odd, the same uvs. */
  known?: { density: number; mode: number },
): LmLayout {
  const n = tris.length;
  const normals: V[] = tris.map((t) => norm(cross(sub(t.b, t.a), sub(t.c, t.a))));
  // group by plane, then by shared edges inside a plane. Corners (rounded to the centimetre) and planes (normal to
  // 1/1000, offset to 5 cm) get a number each and an edge is (plane, corner, corner): the grouping that keying on the
  // rounded values' text gave, without building a dozen strings a triangle. (A coordinate past 655 m or an offset
  // past 3.2 km would collide: checked below.)
  const number = (ids: NumMap, k: number) => ids.id(k);
  const corners = new NumMap(n),
    planes = new NumMap(n / 4);
  // (the rounded values packed into one exact integer: 17 bits a coordinate in cm, 12 a normal component, 17 the
  // offset; an arena is a few hundred metres across)
  const key = (p: V) =>
    number(
      corners,
      ((Math.round(p.x * 100) + 65536) * 131072 + Math.round(p.y * 100) + 65536) * 131072 +
        Math.round(p.z * 100) +
        65536,
    );
  const planeOf = (i: number) => {
    const nn = normals[i];
    const d = dot(nn, tris[i].a);
    return number(
      planes,
      (((Math.round(nn.x * 1000) + 2048) * 4096 + Math.round(nn.y * 1000) + 2048) * 4096 +
        Math.round(nn.z * 1000) +
        2048) *
        131072 +
        Math.round(d * 20) +
        65536,
    );
  };
  for (const t of tris)
    for (const p of [t.a, t.b, t.c])
      if (Math.abs(p.x) > 650 || Math.abs(p.y) > 650 || Math.abs(p.z) > 650) throw new Error("lightmap: arena too big");
  const parent = Array.from({ length: n }, (_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const edges = new NumMap(n * 2);
  for (let i = 0; i < n; i++) {
    const t = tris[i];
    if (t.hidden) continue;
    const pl = planeOf(i);
    const ks = [key(t.a), key(t.b), key(t.c)];
    for (let e = 0; e < 3; e++) {
      const k0 = ks[e],
        k1 = ks[(e + 1) % 3];
      // (planes under 2^17, corners under 2^18: one exact integer)
      const j = edges.take((pl * 262144 + Math.min(k0, k1)) * 262144 + Math.max(k0, k1), i);
      if (j >= 0) parent[find(i)] = find(j);
    }
  }
  if (corners.size >= 262144 || planes.size >= 131072) throw new Error("lightmap: arena too fine for the edge keys");
  if (tris.some((t) => t.fuse))
    for (const j of ownJoints(tris))
      if (j.cos > 0.99999 && !tris[j.i].lm && !tris[j.j].lm) parent[find(j.i)] = find(j.j);
  const groups = new Map<number, number[]>();
  const deep = buriedSet(tris, normals);
  const visible: boolean[] = tris.map((t, i) => {
    if (t.hidden) return false;
    const maxY = Math.max(t.a.y, t.b.y, t.c.y);
    if (normals[i].y < -0.5 && maxY <= 0.05) return !deep.has(i);
    // below the ground: buried (a wall's skirt, a floor slab's side) unless open to the sky (a river, a pool, a shaft)
    if (maxY < -0.05) return !deep.has(i);
    return true;
  });
  const own = new Map<number, number[]>();
  for (let i = 0; i < n; i++) {
    if (!visible[i]) continue;
    const lk = tris[i].lm?.k;
    if (lk !== undefined) {
      let g = own.get(lk);
      if (!g) own.set(lk, (g = []));
      g.push(i);
      continue;
    }
    const r = find(i);
    let g = groups.get(r);
    if (!g) groups.set(r, (g = []));
    g.push(i);
  }
  const charts: Chart[] = [];
  for (const g of groups.values()) {
    const nn = normals[g[0]];
    let u: V, v: V;
    if (Math.abs(nn.y) > 0.7) {
      u = { x: 1, y: 0, z: 0 };
      v = { x: 0, y: 0, z: 1 };
    } else {
      u = norm(cross({ x: 0, y: 1, z: 0 }, nn));
      v = cross(nn, u);
    }
    const min: [number, number] = [Infinity, Infinity],
      max: [number, number] = [-Infinity, -Infinity];
    let cx = 0,
      cz = 0;
    for (const i of g)
      for (const p of [tris[i].a, tris[i].b, tris[i].c]) {
        const pu = dot(p, u),
          pv = dot(p, v);
        min[0] = Math.min(min[0], pu);
        min[1] = Math.min(min[1], pv);
        max[0] = Math.max(max[0], pu);
        max[1] = Math.max(max[1], pv);
        cx += p.x / (g.length * 3);
        cz += p.z / (g.length * 3);
      }
    // outside the arena: outward-facing faces far out (the perimeter walls' backs, roofs out there)
    const out = Math.max(Math.abs(cx), Math.abs(cz)) > half * 0.97 && nn.x * cx + nn.z * cz > 0;
    charts.push({ tris: g, u, v, min, max, weight: out ? 0.25 : 1, w: 0, h: 0, x: 0, y: 0 });
  }
  for (const g of own.values()) {
    const min: [number, number] = [Infinity, Infinity],
      max: [number, number] = [-Infinity, -Infinity];
    for (const i of g)
      for (let k = 0; k < 3; k++) {
        const uv = tris[i].lm!.uv;
        min[0] = Math.min(min[0], uv[k * 2]);
        min[1] = Math.min(min[1], uv[k * 2 + 1]);
        max[0] = Math.max(max[0], uv[k * 2]);
        max[1] = Math.max(max[1], uv[k * 2 + 1]);
      }
    const X = { x: 1, y: 0, z: 0 };
    // (packed arenas: the narrowest band of a curved piece gets three texels, or in the half-size maps it lay between two of
    // them and was never baked: a brass rim went black)
    let band = Infinity;
    if (thin && tris[g[0]].fuse && !tris[g[0]].lm!.pack)
      for (const i of g) {
        const q = tris[i].lm!.uv;
        for (const k of [0, 1]) {
          const e = Math.max(q[k], q[k + 2], q[k + 4]) - Math.min(q[k], q[k + 2], q[k + 4]);
          if (e > 0.12) band = Math.min(band, e);
        }
      }
    const weight = band < 1.4 ? Math.min(2.4, 1.4 / band) : 1;
    charts.push({ tris: g, own: true, u: X, v: X, min, max, weight, w: 0, h: 0, x: 0, y: 0 });
  }
  // largest density that fits: binary search on texels per metre
  const pack = (dens: number, mode = 0): boolean => {
    for (const c of charts) {
      const d = dens * c.weight;
      c.w = Math.max(2, Math.ceil((c.max[0] - c.min[0]) * d)) + PAD * 2;
      c.h = Math.max(2, Math.ceil((c.max[1] - c.min[1]) * d)) + PAD * 2;
    }
    // guillotine packing: best short-side fit into free rectangles, split along the shorter leftover
    const order = charts
      .map((_, i) => i)
      .sort((i, j) =>
        mode & 1
          ? charts[j].h - charts[i].h || charts[j].w - charts[i].w || i - j
          : charts[j].w * charts[j].h - charts[i].w * charts[i].h || i - j,
      );
    const free: [number, number, number, number][] = [[0, 4, size, size - 4]];
    for (const i of order) {
      const c = charts[i];
      let best = -1,
        score = Infinity;
      for (let f = 0; f < free.length; f++) {
        const [, , fw, fh] = free[f];
        if (c.w > fw || c.h > fh) continue;
        const s = Math.min(fw - c.w, fh - c.h);
        if (s < score) ((score = s), (best = f));
      }
      if (best < 0) return false;
      const [fx, fy, fw, fh] = free[best];
      free.splice(best, 1);
      c.x = fx;
      c.y = fy;
      const rw = fw - c.w,
        rh = fh - c.h;
      if (mode & 2 ? rw >= rh : rw < rh) {
        if (rw > 0) free.push([fx + c.w, fy, rw, c.h]);
        if (rh > 0) free.push([fx, fy + c.h, fw, rh]);
      } else {
        if (rw > 0) free.push([fx + c.w, fy, rw, fh]);
        if (rh > 0) free.push([fx, fy + c.h, c.w, rh]);
      }
    }
    return true;
  };
  let lo = 0.05,
    mode = 0;
  const hinted = !!known && pack(known.density, known.mode);
  if (hinted) ((lo = known!.density), (mode = known!.mode));
  for (let md = 0; md < 4 && !hinted; md++) {
    let a = lo,
      b = 64;
    if (!pack(a, md)) continue;
    for (let k = 0; k < 20; k++) {
      const mid = (a + b) / 2;
      if (pack(mid, md)) a = mid;
      else b = mid;
    }
    if (a > lo) ((lo = a), (mode = md));
  }
  pack(lo, mode);
  const uv = new Float32Array(n * 6);
  // hidden faces: all corners on the reserved black texel at (1, 1)
  uv.fill(1.5 / size);
  for (const c of charts) {
    const d = lo * c.weight;
    for (const i of c.tris) {
      const t = tris[i];
      if (c.own) {
        for (let k = 0; k < 3; k++) {
          uv[i * 6 + k * 2] = (c.x + PAD + (t.lm!.uv[k * 2] - c.min[0]) * d) / size;
          uv[i * 6 + k * 2 + 1] = (c.y + PAD + (t.lm!.uv[k * 2 + 1] - c.min[1]) * d) / size;
        }
        continue;
      }
      const eu = c.max[0] - c.min[0],
        ev = c.max[1] - c.min[1];
      const du = thin && eu > 1e-4 && eu * d < thin ? thin / eu : d,
        dv = thin && ev > 1e-4 && ev * d < thin ? thin / ev : d;
      [t.a, t.b, t.c].forEach((p, k) => {
        uv[i * 6 + k * 2] = (c.x + PAD + (dot(p, c.u) - c.min[0]) * du) / size;
        uv[i * 6 + k * 2 + 1] = (c.y + PAD + (dot(p, c.v) - c.min[1]) * dv) / size;
      });
    }
  }
  return { size, density: lo, uv, mode };
}
