// Coplanar faces (z-fighting): drawn triangles in the same plane facing the same way (normals within ~1 deg, planes
// within 1 mm) that overlap show two surfaces in one place and flicker. drawnTris() fixes them (fixCoplanar): a face
// the others cover entirely is hidden (Tri.hidden: a collision face still collides; never drawn, no lightmap space);
// of two that only partly overlap, the later one is drawn 1 cm proud (a deco face moves, a collision face stays
// where it is for the sim and is drawn by a moved deco copy). Deterministic (index order). tools/coplanar.ts lists
// what is left (none should be). The sim never sees this: drawnTris() works on copies.
import type { Arena, Tri } from "../sim/arena.ts";

const DRAWN = new WeakMap<Arena, Tri[]>();
const ALIAS = new WeakMap<Arena, Map<number, number[]>>();
/** For a collision triangle that drawnTris hid (covered, or moved and drawn by a copy): the drawn triangles that
 * show it (lightmap lookups under a car sample those). */
export function drawnAlias(arena: Arena): Map<number, number[]> {
  drawnTris(arena);
  return ALIAS.get(arena)!;
}
/**
 * The arena's triangles as drawn and baked (the view's mesh, its lightmap charts and the bake all use these): copies
 * of arena.tris with the z-fighting fixed. Collision triangles keep their indices (a collision hit's `tri` indexes
 * them); moved copies follow the deco ones. The sim's own triangles are untouched. HIRISE is left as built (its
 * agent runs tools/coplanar.ts).
 */
export function drawnTris(arena: Arena): Tri[] {
  let d = DRAWN.get(arena);
  if (!d) {
    const col = arena.tris.slice(0, arena.nCol).map((t) => ({ ...t })),
      deco = arena.tris.slice(arena.nCol).map((t) => ({ ...t }));
    const alias = new Map<number, number[]>();
    if (arena.def.name !== "hirise") fixCoplanar(col, deco, alias);
    d = [...col, ...deco];
    DRAWN.set(arena, d);
    ALIAS.set(arena, alias);
  }
  return d;
}

type V = { x: number; y: number; z: number };
const sub = (a: V, b: V): V => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const cross = (a: V, b: V): V => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x });

export interface Plane {
  n: V;
  d: number;
  /** Dominant axis of the normal (projection plane). */
  ax: 0 | 1 | 2;
  box: [number, number, number, number, number, number];
}
export function planeOf(t: Tri): Plane | null {
  const nr = cross(sub(t.b, t.a), sub(t.c, t.a));
  const l = Math.hypot(nr.x, nr.y, nr.z);
  if (l < 1e-6) return null;
  const n = { x: nr.x / l, y: nr.y / l, z: nr.z / l };
  const ax =
    Math.abs(n.x) >= Math.abs(n.y) && Math.abs(n.x) >= Math.abs(n.z) ? 0 : Math.abs(n.y) >= Math.abs(n.z) ? 1 : 2;
  const xs = [t.a.x, t.b.x, t.c.x],
    ys = [t.a.y, t.b.y, t.c.y],
    zs = [t.a.z, t.b.z, t.c.z];
  return {
    n,
    d: n.x * t.a.x + n.y * t.a.y + n.z * t.a.z,
    ax,
    box: [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys), Math.min(...zs), Math.max(...zs)],
  };
}
export const proj = (ax: number, p: V): [number, number] =>
  ax === 0 ? [p.y, p.z] : ax === 1 ? [p.x, p.z] : [p.x, p.y];

/** Same-facing coplanar candidates: buckets by quantised normal and plane offset (1 mm, the next offsets included),
 * big buckets (floors) on a 2D grid in their projection plane so a face only meets its neighbours. */
export function coplanarGroups(
  tris: Tri[],
  use: (i: number) => boolean,
): { planes: (Plane | null)[]; near: (i: number) => number[] } {
  const planes = tris.map((t, i) => (use(i) ? planeOf(t) : null));
  // (a normal's three steps of -60..60 in one number, the plane's offset in millimetres under it: up to 2 km)
  const D = 2 ** 22;
  const nkey = (p: Plane) =>
    ((Math.round(p.n.x * 60) + 64) * 16384 + (Math.round(p.n.y * 60) + 64) * 128 + Math.round(p.n.z * 60) + 64) * D +
    D / 2;
  const buckets = new Map<number, number[]>();
  const keys = new Float64Array(tris.length);
  planes.forEach((p, i) => {
    if (!p) return;
    const k = (keys[i] = nkey(p)) + Math.round(p.d * 1000);
    let b = buckets.get(k);
    if (!b) buckets.set(k, (b = []));
    b.push(i);
  });
  const CELL = 8;
  const range = (p: Plane) => {
    const b = p.box;
    const lo = proj(p.ax, { x: b[0], y: b[2], z: b[4] }),
      hi = proj(p.ax, { x: b[1], y: b[3], z: b[5] });
    return [Math.floor(lo[0] / CELL), Math.floor(hi[0] / CELL), Math.floor(lo[1] / CELL), Math.floor(hi[1] / CELL)];
  };
  const grids = new Map<number, Map<number, number[]>>();
  for (const [k, list] of buckets) {
    if (list.length < 32) continue;
    const g = new Map<number, number[]>();
    for (const i of list) {
      const [u0, u1, v0, v1] = range(planes[i]!);
      for (let u = u0; u <= u1; u++)
        for (let v = v0; v <= v1; v++) {
          const c = u * 100003 + v;
          let l = g.get(c);
          if (!l) g.set(c, (l = []));
          l.push(i);
        }
    }
    grids.set(k, g);
  }
  const stamp = new Int32Array(tris.length);
  let gen = 0;
  const cache = new Map<number, number[]>();
  const near = (i: number) => {
    const hit = cache.get(i);
    if (hit) return hit;
    const p = planes[i]!;
    const out: number[] = [];
    gen++;
    stamp[i] = gen;
    const d0 = Math.round(p.d * 1000);
    const a = p.box;
    const test = (j: number) => {
      if (stamp[j] === gen) return;
      stamp[j] = gen;
      const q = planes[j];
      if (!q) return;
      if (p.n.x * q.n.x + p.n.y * q.n.y + p.n.z * q.n.z < 0.9998 || Math.abs(p.d - q.d) > 0.001) return;
      const b = q.box;
      if (a[1] < b[0] - 1e-3 || b[1] < a[0] - 1e-3 || a[3] < b[2] - 1e-3 || b[3] < a[2] - 1e-3) return;
      if (a[5] < b[4] - 1e-3 || b[5] < a[4] - 1e-3) return;
      out.push(j);
    };
    let r: number[] | null = null;
    for (const dd of [-1, 0, 1]) {
      const k = keys[i] + d0 + dd;
      const g = grids.get(k);
      if (g) {
        r ??= range(p);
        for (let u = r[0]; u <= r[1]; u++)
          for (let v = r[2]; v <= r[3]; v++) {
            const l = g.get(u * 100003 + v);
            if (l) for (let m = 0; m < l.length; m++) test(l[m]);
          }
      } else {
        const l = buckets.get(k);
        if (l) for (let m = 0; m < l.length; m++) test(l[m]);
      }
    }
    cache.set(i, out);
    return out;
  };
  return { planes, near };
}

/** Sample points inside a triangle (barycentric grid, kept off the edges). */
const SAMPLES: [number, number][] = [];
for (let i = 0; i <= 4; i++) for (let j = 0; j <= 4 - i; j++) SAMPLES.push([(i + 0.15) / 4.45, (j + 0.15) / 4.45]);

const same = (u: { x: number; y: number; z: number }, v: { x: number; y: number; z: number }) =>
  u.x === v.x && u.y === v.y && u.z === v.z;
/** Two triangles sharing an edge with their third corners on opposite sides of it (a mesh's neighbours: no
 * overlap). Sharing an edge on the same side, they do overlap. */
function edgeMates(s: Tri, t: Tri, n: { x: number; y: number; z: number }): boolean {
  // (which corner of t each of s's is, as bits)
  const at = (u: V): number => (same(u, t.a) ? 1 : same(u, t.b) ? 2 : same(u, t.c) ? 4 : 0);
  const a = at(s.a),
    b = at(s.b),
    c = at(s.c);
  if ((a ? 1 : 0) + (b ? 1 : 0) + (c ? 1 : 0) !== 2) return false;
  const u = a ? s.a : s.b,
    v = c ? s.c : s.b,
    ws = !a ? s.a : !b ? s.b : s.c,
    left = 7 & ~(a | b | c),
    wt = left & 1 ? t.a : left & 2 ? t.b : t.c;
  const side = (w: V) => {
    const ex = v.x - u.x,
      ey = v.y - u.y,
      ez = v.z - u.z,
      fx = w.x - u.x,
      fy = w.y - u.y,
      fz = w.z - u.z;
    return (ey * fz - ez * fy) * n.x + (ez * fx - ex * fz) * n.y + (ex * fy - ey * fx) * n.z;
  };
  return side(ws) * side(wt) < 0;
}

// scratch polygons for the clipper (a triangle clipped by a triangle has at most 9 corners)
const PA = new Float64Array(24),
  PB = new Float64Array(24);
const coord = (ax: number, v: { x: number; y: number; z: number }, k: 0 | 1) =>
  ax === 0 ? (k ? v.z : v.y) : ax === 1 ? (k ? v.z : v.x) : k ? v.y : v.x;

/** Area of the overlap of two coplanar triangles (projected on the plane's dominant axis, Sutherland-Hodgman). */
export function overlapArea(p: Plane, s: Tri, c: Tri): number {
  const ax = p.ax;
  const sx0 = coord(ax, s.a, 0),
    sy0 = coord(ax, s.a, 1),
    sx1 = coord(ax, s.b, 0),
    sy1 = coord(ax, s.b, 1);
  const sx2 = coord(ax, s.c, 0),
    sy2 = coord(ax, s.c, 1);
  const cx = [coord(ax, c.a, 0), coord(ax, c.b, 0), coord(ax, c.c, 0)],
    cy = [coord(ax, c.a, 1), coord(ax, c.b, 1), coord(ax, c.c, 1)];
  // quick reject on the 2D boxes
  if (Math.max(sx0, sx1, sx2) <= Math.min(...cx) + 1e-6 || Math.min(sx0, sx1, sx2) >= Math.max(...cx) - 1e-6) return 0;
  if (Math.max(sy0, sy1, sy2) <= Math.min(...cy) + 1e-6 || Math.min(sy0, sy1, sy2) >= Math.max(...cy) - 1e-6) return 0;
  let n = 3;
  const sa = (sx1 - sx0) * (sy2 - sy0) - (sx2 - sx0) * (sy1 - sy0);
  if (sa >= 0) PA.set([sx0, sy0, sx1, sy1, sx2, sy2]);
  else PA.set([sx0, sy0, sx2, sy2, sx1, sy1]);
  const ca = (cx[1] - cx[0]) * (cy[2] - cy[0]) - (cx[2] - cx[0]) * (cy[1] - cy[0]);
  const order = ca >= 0 ? [0, 1, 2] : [0, 2, 1];
  let src = PA,
    dst = PB;
  for (let e = 0; e < 3 && n; e++) {
    const i0 = order[e],
      i1 = order[(e + 1) % 3];
    const ex0 = cx[i0],
      ey0 = cy[i0],
      ex1 = cx[i1],
      ey1 = cy[i1];
    let m = 0;
    for (let k = 0; k < n; k++) {
      const ax_ = src[k * 2],
        ay = src[k * 2 + 1];
      const k1 = (k + 1) % n;
      const bx = src[k1 * 2],
        by = src[k1 * 2 + 1];
      const da = (ex1 - ex0) * (ay - ey0) - (ey1 - ey0) * (ax_ - ex0);
      const db = (ex1 - ex0) * (by - ey0) - (ey1 - ey0) * (bx - ex0);
      if (da >= -1e-9) ((dst[m * 2] = ax_), (dst[m * 2 + 1] = ay), m++);
      if (da >= -1e-9 !== db >= -1e-9) {
        const t = da / (da - db);
        dst[m * 2] = ax_ + (bx - ax_) * t;
        dst[m * 2 + 1] = ay + (by - ay) * t;
        m++;
      }
    }
    n = m;
    const tmp = src;
    src = dst;
    dst = tmp;
  }
  if (n < 3) return 0;
  let ar = 0;
  for (let k = 0; k < n; k++) {
    const k1 = (k + 1) % n;
    ar += src[k * 2] * src[k1 * 2 + 1] - src[k1 * 2] * src[k * 2 + 1];
  }
  const nn = Math.abs(ax === 0 ? p.n.x : ax === 1 ? p.n.y : p.n.z);
  return Math.abs(ar / 2) / nn;
}

/** Fixes z-fighting among the drawn triangles (collision first, then deco; a moved copy of a collision face is
 * appended to deco). Returns how many faces were hidden and how many moved. */
export function fixCoplanar(
  col: Tri[],
  deco: Tri[],
  alias = new Map<number, number[]>(),
): { hidden: number; moved: number } {
  const nCol = col.length;
  const tris = [...col, ...deco];
  const { planes, near } = coplanarGroups(tris, (i) => !tris[i].hidden);
  const hidden = hideCovered(tris, planes, near, (i, cov) => {
    if (i < nCol) alias.set(i, cov);
  });
  let moved = 0;
  // offset levels (1.2 cm apart): a face moves to the lowest level none of the faces it overlaps is at
  const level = new Int32Array(tris.length);
  const pc = new Map<number, number[]>();
  const partners = (i: number) => {
    const hit = pc.get(i);
    if (hit) return hit;
    const p = planes[i]!,
      t = tris[i];
    const out = near(i).filter((j) =>
      !tris[j].hidden || level[j] > 0 ? !edgeMates(t, tris[j], p.n) && overlapArea(p, t, tris[j]) > 1e-3 : false,
    );
    pc.set(i, out);
    return out;
  };
  // (packed arenas: a piece's whole face moves, not one triangle of it: the step between the two was a line across a wall)
  const pieces = new Map<number, number[]>();
  tris.forEach((t, i) => {
    if (!t.fuse || !planes[i] || t.hidden) return;
    const g = pieces.get(t.fuse);
    if (g) g.push(i);
    else pieces.set(t.fuse, [i]);
  });
  const faceOf = (i: number): number[] => {
    const p = planes[i]!;
    return (pieces.get(tris[i].fuse!) ?? [i]).filter((j) => {
      const q = planes[j]!;
      return Math.abs(q.d - p.d) < 0.002 && q.n.x * p.n.x + q.n.y * p.n.y + q.n.z * p.n.z > 0.99999;
    });
  };
  const fix = (i: number) => {
    if (!planes[i] || tris[i].hidden) return;
    if (!tris[i].fuse) return fixOne(i);
    if (!partners(i).some((j) => level[j] === level[i])) return;
    const all = faceOf(i);
    if (all.length < 2) return fixOne(i);
    const ps = all.flatMap((q) => partners(q));
    let k = 1;
    while (ps.some((j) => level[j] === k)) k++;
    for (const q of all) if (!tris[q].hidden) raise(q, k);
  };
  const fixOne = (i: number) => {
    if (!planes[i] || tris[i].hidden) return;
    const ps = partners(i);
    if (!ps.some((j) => level[j] === level[i])) return;
    let k = 1;
    while (ps.some((j) => level[j] === k)) k++;
    raise(i, k);
  };
  const raise = (i: number, k: number) => {
    level[i] = k;
    const p = planes[i]!,
      t = tris[i];
    const e = 0.012 * k;
    const mv = (v: { x: number; y: number; z: number }) => ({
      x: v.x + p.n.x * e,
      y: v.y + p.n.y * e,
      z: v.z + p.n.z * e,
    });
    if (i < nCol) {
      t.hidden = true;
      alias.set(i, [nCol + deco.length]);
      deco.push({ ...t, a: mv(t.a), b: mv(t.b), c: mv(t.c), hidden: false });
    } else {
      t.a = mv(t.a);
      t.b = mv(t.b);
      t.c = mv(t.c);
    }
    moved++;
  };
  // deco faces move first (trim and dressing stand proud of what they sit on); then, of two collision faces that
  // still overlap, the later one is drawn proud by a copy (it stays where it is for the sim)
  for (let i = nCol; i < tris.length; i++) fix(i);
  for (let i = 0; i < nCol; i++) fix(i);
  return { hidden, moved };
}

/** Hides every drawn triangle that other drawn, same-facing coplanar triangles cover entirely. Returns how many. */
export function hideCovered(
  tris: Tri[],
  planes: (Plane | null)[],
  near: (i: number) => number[],
  onHide?: (i: number, covers: number[]) => void,
): number {
  let n = 0;
  for (let i = 0; i < tris.length; i++) {
    const p = planes[i];
    if (!p || tris[i].hidden) continue;
    const cov = near(i).filter((j) => !tris[j].hidden && planes[j] && !edgeMates(tris[i], tris[j], p.n));
    if (!cov.length) continue;
    const t = tris[i];
    const A = proj(p.ax, t.a),
      B = proj(p.ax, t.b),
      C = proj(p.ax, t.c);
    const inside = (j: number, x: number, y: number): boolean => {
      const q = tris[j];
      const ax = coord(p.ax, q.a, 0),
        ay = coord(p.ax, q.a, 1),
        bx = coord(p.ax, q.b, 0),
        by = coord(p.ax, q.b, 1),
        cx = coord(p.ax, q.c, 0),
        cy = coord(p.ax, q.c, 1);
      const d1 = (bx - ax) * (y - ay) - (by - ay) * (x - ax),
        d2 = (cx - bx) * (y - by) - (cy - by) * (x - bx),
        d3 = (ax - cx) * (y - cy) - (ay - cy) * (x - cx);
      const e = 1e-7;
      return (d1 >= -e && d2 >= -e && d3 >= -e) || (d1 <= e && d2 <= e && d3 <= e);
    };
    const covered = SAMPLES.every(([u, v]) => {
      const w = 1 - u - v;
      const x = A[0] * w + B[0] * u + C[0] * v,
        y = A[1] * w + B[1] * u + C[1] * v;
      return cov.some((j) => inside(j, x, y));
    });
    if (covered) {
      onHide?.(i, cov);
      t.hidden = true;
      n++;
    }
  }
  return n;
}

/** Drawn same-facing coplanar faces that still overlap (> 1 cm2 each pair): what fixCoplanar left. */
export function remaining(tris: Tri[]): { i: number; j: number; area: number }[] {
  const { planes, near } = coplanarGroups(tris, (i) => !tris[i].hidden);
  const out: { i: number; j: number; area: number }[] = [];
  for (let i = 0; i < tris.length; i++) {
    const p = planes[i];
    if (!p) continue;
    for (const j of near(i)) {
      if (j <= i) continue;
      const a = overlapArea(p, tris[i], tris[j]);
      if (a > 1e-4 && !edgeMates(tris[i], tris[j], p.n)) out.push({ i, j, area: a });
    }
  }
  return out;
}
