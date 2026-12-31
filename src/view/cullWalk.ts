// What a camera can see of the static scene: the walk of the trees (src/view/cullTree.ts) for src/view/cull.ts. No
// three.js and nothing of the page in here: it runs in a worker (src/view/cullWorker.ts), and on the main thread when a
// view needs an answer at once (a cut, the first frame). The answer is a short list of runs of triangles, from which the
// view's index buffer is put together: every mesh's visible triangles one after the other, in their own order, so that
// each mesh is one ordinary indexed draw. (Drawing a mesh as
// many short ranges, multi-draw or not, makes the RADV driver on Navi 10 hand the shader garbage now and then.)
import type { Tree } from "./cullTree.ts";
import type { Occluder } from "./occluders.ts";

/** Hidden triangles worth drawing to save a run. (24 draws some 5% less of the static scene, but on RADV a few pixels then
 * came out differently now and then: docs/handoff/perf4-geo.md.) */
const GAP = 128;
/** Frames a walk is meant to last. */
const AHEAD = 24;
/** Occluders used per view. */
const OCCLUDERS = 24;
/** How many times a cluster's box is halved to find it hidden by several occluders together. */
const SPLITS = 5;
/** Umbras are pulled in from the occluder's edges, and start behind its face, by this (m). */
const EDGE = 0.03,
  BEHIND = 0.1;

/** The guard volume an answer holds for, as one array: the capsule the camera may be in (0..2 one end, 3..5 the other,
 * 6 its radius); from SIDES the view's four side planes (inward normals; inside: n . p + w >= 0), wide enough for the
 * view from all of it; OCC how many umbras; from ENDS where each one's planes end; from UMBRA those planes. */
export const SIDES = 7,
  OCC = 23,
  ENDS = 24,
  UMBRA = ENDS + OCCLUDERS;
export const GUARD = UMBRA + OCCLUDERS * 13 * 4;

/** A camera, as one array: 0..15 its world matrix, 16 / 17 the tangents of half its angles across and up, 18 its near
 * plane, 19..24 last frame's position and forward, 25 1 when there was one. */
export const CAMERA = 26;

/** Boxes that are asked about one by one (src/view/herds.ts): middle and half sizes, six numbers each; and for lights,
 * which are a few pixels wide at least, half their side (0: none). */
export interface Boxes {
  box: Float64Array;
  size: Float64Array;
  /** 1: outside the building, seen through its openings alone (Openings). */
  beyond: Uint8Array;
}

/** A building shut but for some openings (the Station's hall and its windows): from inside it, what stands outside is seen
 * through one of them or not at all. */
export interface Openings {
  /** Where one is inside: boxes (least x, y, z, most x, y, z), each convex by itself. */
  inside: number[][];
  /** Each opening's corners in order (xyz each), in the plane of the wall's inner face. */
  holes: number[][];
}
/** How far (m) before that plane things outside may begin. */
const SILL = 1;
/** How often one of them is halved: they are many and small. */
const HALVES = 2;

export interface Source {
  tree: Tree;
  /** Back faces are culled by the GPU anyway (front-sided material). */
  oneSided: boolean;
  /** Drawn a little nearer than it is, or through everything: nothing hides it. */
  open?: boolean;
  /** Part of what headlights are stopped by. */
  solid?: boolean;
  /** Stands outside the building (Openings). */
  beyond?: boolean;
}

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);

/** tangent()'s answer: the plane's normal, toward the inside of the face. */
const plane = new Float64Array(3);
/** The plane through a face's edge (point a, unit direction u, i across it into the face) touching the ball of radius
 * r round e from outside the face; false when the ball round f is not on its inner side too (or e is at the edge). */
function tangent(
  ax: number,
  ay: number,
  az: number,
  ux: number,
  uy: number,
  uz: number,
  ix: number,
  iy: number,
  iz: number,
  ex: number,
  ey: number,
  ez: number,
  fx: number,
  fy: number,
  fz: number,
  r: number,
): boolean {
  // from the edge to the eye, across the edge
  let qx = ex - ax,
    qy = ey - ay,
    qz = ez - az;
  const along = qx * ux + qy * uy + qz * uz;
  qx -= along * ux;
  qy -= along * uy;
  qz -= along * uz;
  const l = Math.hypot(qx, qy, qz);
  if (l < r * 1.05) return false;
  qx /= l;
  qy /= l;
  qz /= l;
  // the plane through the edge and the eye, its normal toward the face's inside ...
  let mx = uy * qz - uz * qy,
    my = uz * qx - ux * qz,
    mz = ux * qy - uy * qx;
  if (mx * ix + my * iy + mz * iz < 0) ((mx = -mx), (my = -my), (mz = -mz));
  // ... turned about the edge until the ball is on its inner side
  const sn = r / l,
    cs = Math.sqrt(1 - sn * sn);
  mx = mx * cs + qx * sn;
  my = my * cs + qy * sn;
  mz = mz * cs + qz * sn;
  plane[0] = mx;
  plane[1] = my;
  plane[2] = mz;
  return mx * (fx - ax) + my * (fy - ay) + mz * (fz - az) >= r - 1e-9;
}

/** The same edge from the other side: the plane through it that has both balls on its outer side, so that nothing seen
 * past the edge into the opening is cut. False: neither end gives one (an eye next to the edge). */
function fringe(a: number[], u: number[], i: number[], G: Float64Array): boolean {
  const r = G[6];
  for (const [e, f] of [
    [0, 3],
    [3, 0],
  ]) {
    let q = [G[e] - a[0], G[e + 1] - a[1], G[e + 2] - a[2]];
    const along = q[0] * u[0] + q[1] * u[1] + q[2] * u[2];
    q = q.map((v, k) => v - along * u[k]);
    const l = Math.hypot(q[0], q[1], q[2]);
    if (l < r * 1.05) return false;
    q = q.map((v) => v / l);
    let m = [u[1] * q[2] - u[2] * q[1], u[2] * q[0] - u[0] * q[2], u[0] * q[1] - u[1] * q[0]];
    if (m[0] * i[0] + m[1] * i[1] + m[2] * i[2] < 0) m = m.map((v) => -v);
    const sn = r / l,
      cs = Math.sqrt(1 - sn * sn);
    for (let k = 0; k < 3; k++) plane[k] = m[k] * cs - q[k] * sn;
    if (plane[0] * (G[f] - a[0]) + plane[1] * (G[f + 1] - a[1]) + plane[2] * (G[f + 2] - a[2]) <= 1e-9 - r) return true;
  }
  return false;
}

export class Walker {
  private occBox: Float64Array;
  private best = new Int32Array(OCCLUDERS);
  private bestS = new Float64Array(OCCLUDERS);
  /** Per node of the tree being walked. */
  private masks: Int32Array;
  private sides = new Float64Array(16);
  private umbra = new Float64Array(OCCLUDERS * 13 * 4);
  private ends = new Int32Array(OCCLUDERS);
  /** Runs an answer can have at most. */
  readonly most: number;

  constructor(
    readonly sources: Source[],
    private occluders: Occluder[],
    private boxes: Boxes = { box: new Float64Array(0), size: new Float64Array(0), beyond: new Uint8Array(0) },
    private openings: Openings | null = null,
  ) {
    this.most = sources.reduce((s, x) => s + x.tree.leaf.reduce((a, b) => a + b, 0), 0);
    this.masks = new Int32Array(sources.reduce((s, x) => Math.max(s, x.tree.n + 1), 1));
    this.occBox = new Float64Array(occluders.length * 6);
    occluders.forEach((o, i) => {
      for (let k = 0; k < 3; k++) {
        let lo = Infinity,
          hi = -Infinity;
        for (let j = k; j < o.pts.length; j += 3) ((lo = Math.min(lo, o.pts[j])), (hi = Math.max(hi, o.pts[j])));
        this.occBox[i * 6 + k] = lo;
        this.occBox[i * 6 + 3 + k] = hi;
      }
    });
  }

  /** Works out the guard volume round camera `C` into G, the runs (first triangle, how many) into `runs`, and into `at`
   * the number of the run each mesh's begin with (and, last, of all). `lamp`: for a lamp's depth map, where only what is
   * solid counts, and its back faces too. Into `shut` for every box whether nothing in it can be seen (1). */
  run(C: Float64Array, G: Float64Array, runs: Int32Array, at: Int32Array, shut: Uint8Array, lamp = false): void {
    this.guard(C, G);
    this.aim(G);
    this.lookOut(G, lamp);
    let n = 0;
    this.sources.forEach((s, i) => {
      at[i] = n;
      if (!lamp || s.solid) n = this.walk(s, G, runs, n, lamp);
    });
    at[this.sources.length] = n;
    if (!lamp) this.look(C, G, shut);
  }

  /** The eye is inside the building, wherever in its guard volume; then per opening it may see through, planes (inward) round
   * what shows there, and where each one's end. */
  private within = false;
  private outs: number[] = [];
  private outEnds: number[] = [];
  private lookOut(G: Float64Array, lamp: boolean): void {
    const O = this.openings,
      r = G[6];
    this.outs = [];
    this.outEnds = [];
    this.within =
      !lamp &&
      !!O?.inside.some((b) =>
        [0, 1, 2].every((k) => Math.min(G[k], G[3 + k]) - r > b[k] && Math.max(G[k], G[3 + k]) + r < b[3 + k]),
      );
    if (!O || !this.within) return;
    for (const P of O.holes) {
      const n = P.length / 3,
        lo = [Infinity, Infinity, Infinity],
        hi = [-Infinity, -Infinity, -Infinity],
        c = [0, 0, 0];
      for (let j = 0; j < P.length; j++) {
        const k = j % 3;
        lo[k] = Math.min(lo[k], P[j]);
        hi[k] = Math.max(hi[k], P[j]);
        c[k] += P[j] / n;
      }
      const h = lo.map((v, k) => (hi[k] - v) / 2 + 0.02);
      if (
        this.covered((lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2, h[0], h[1], h[2], this.all, SPLITS)
      )
        continue;
      const a = P.slice(0, 3),
        e = P.slice(3, 6).map((v, k) => v - a[k]),
        f = P.slice(6, 9).map((v, k) => v - a[k]);
      let N = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]];
      const l = Math.hypot(N[0], N[1], N[2]);
      // (away from the eye)
      const s = N[0] * (a[0] - G[0]) + N[1] * (a[1] - G[1]) + N[2] * (a[2] - G[2]) < 0 ? -1 / l : 1 / l;
      N = N.map((v) => v * s);
      this.outs.push(N[0], N[1], N[2], SILL - (N[0] * a[0] + N[1] * a[1] + N[2] * a[2]));
      for (let j = 0; j < n; j++) {
        const p = P.slice(j * 3, j * 3 + 3),
          q = P.slice(((j + 1) % n) * 3, ((j + 1) % n) * 3 + 3);
        let u = q.map((v, k) => v - p[k]);
        const ul = Math.hypot(u[0], u[1], u[2]);
        u = u.map((v) => v / ul);
        let i = [N[1] * u[2] - N[2] * u[1], N[2] * u[0] - N[0] * u[2], N[0] * u[1] - N[1] * u[0]];
        if (i[0] * (c[0] - p[0]) + i[1] * (c[1] - p[1]) + i[2] * (c[2] - p[2]) < 0) i = i.map((v) => -v);
        // (no plane: that side is left open)
        if (!fringe(p, u, i, G)) continue;
        this.outs.push(plane[0], plane[1], plane[2], -(plane[0] * p[0] + plane[1] * p[1] + plane[2] * p[2]));
      }
      this.outEnds.push(this.outs.length);
    }
  }

  /** Whether none of the openings shows anything of a box that stands outside. */
  private unseen(cx: number, cy: number, cz: number, hx: number, hy: number, hz: number): boolean {
    if (!this.within) return false;
    const { outs: U, outEnds: E } = this;
    let p = 0;
    for (let o = 0; o < E.length; o++) {
      let shows = true;
      for (; p < E[o]; p += 4) {
        const a = U[p],
          b = U[p + 1],
          c = U[p + 2];
        const h = (a < 0 ? -a : a) * hx + (b < 0 ? -b : b) * hy + (c < 0 ? -c : c) * hz;
        if (a * cx + b * cy + c * cz + U[p + 3] >= -h) continue;
        shows = false;
        break;
      }
      if (shows) return false;
      p = E[o];
    }
    return true;
  }

  private look(C: Float64Array, G: Float64Array, shut: Uint8Array): void {
    const { box, size, beyond } = this.boxes;
    // (kit.ts sparks: 1.6 pixels of 540. The view's angle may open by as much as the guard's sides are turned out before
    // the answer is another)
    const wide = 1.42 * 0.0063 * Math.tan(Math.min(1.5, Math.atan(C[17]) + 0.25));
    for (let c = 0; c < size.length; c++) {
      const k = c * 6,
        x = box[k],
        y = box[k + 1],
        z = box[k + 2],
        hx = box[k + 3],
        hy = box[k + 4],
        hz = box[k + 5];
      let grow = 0;
      if (size[c]) {
        const far = Math.max(Math.hypot(x - G[0], y - G[1], z - G[2]), Math.hypot(x - G[3], y - G[4], z - G[5]));
        grow = Math.max(1.42 * size[c], wide * (far + G[6] + Math.hypot(hx, hy, hz)));
      }
      shut[c] =
        (beyond[c] && this.unseen(x, y, z, hx + grow, hy + grow, hz + grow)) ||
        this.covered(x, y, z, hx + grow, hy + grow, hz + grow, this.all, HALVES)
          ? 1
          : 0;
    }
  }

  /** Takes guard volume G as the one covered() is about. */
  private aim(G: Float64Array): void {
    this.sides.set(G.subarray(SIDES, SIDES + 16));
    this.umbra.set(G.subarray(UMBRA));
    for (let i = 0; i < OCCLUDERS; i++) this.ends[i] = G[ENDS + i];
    this.all = 15 | (((1 << G[OCC]) - 1) << 4);
  }
  private all = 15;

  /** A guard volume a few frames of the camera's present motion wide, and its umbras. */
  private guard(e: Float64Array, G: Float64Array): void {
    const tx = e[16],
      ty = e[17];
    const mv = Math.hypot(e[12] - e[19], e[13] - e[20], e[14] - e[21]);
    const dot = -(e[8] * e[22] + e[9] * e[23] + e[10] * e[24]);
    const cut = !e[25] || mv > 5 || dot < 0.9;
    const r = (G[6] = cut ? 0.3 : clamp(mv * 4, 0.12, 0.4));
    const th = cut ? 0.04 : clamp(Math.acos(Math.min(1, dot)) * AHEAD, 0.02, 0.2);
    // on along the way it is going, for as many frames
    const go = cut || mv < 1e-4 ? 0 : Math.min(mv * AHEAD, 4) / mv;
    for (let k = 0; k < 3; k++) {
      G[k] = e[12 + k];
      G[3 + k] = e[12 + k] + (e[12 + k] - e[19 + k]) * go;
    }
    for (let i = 0; i < 4; i++) {
      // side planes: +-right, +-up, turned out by the margin
      const o = i < 2 ? 0 : 4,
        s = i & 1 ? 1 : -1;
      const a = Math.min(1.55, Math.atan(i < 2 ? tx : ty) + th);
      const ca = s * Math.cos(a),
        sa = Math.sin(a);
      const nx = ca * e[o] - sa * e[8],
        ny = ca * e[o + 1] - sa * e[9],
        nz = ca * e[o + 2] - sa * e[10];
      const q = SIDES + i * 4;
      G[q] = nx;
      G[q + 1] = ny;
      G[q + 2] = nz;
      G[q + 3] = r - Math.min(nx * G[0] + ny * G[1] + nz * G[2], nx * G[3] + ny * G[4] + nz * G[5]);
    }
    this.umbras(G, e[18] * Math.sqrt(1 + tx * tx + ty * ty) * 1.2);
  }

  private umbras(G: Float64Array, near: number): void {
    const x = G[0],
      y = G[1],
      z = G[2],
      X = G[3],
      Y = G[4],
      Z = G[5],
      r = G[6];
    const S = G.subarray(SIDES, SIDES + 16);
    const B = this.occBox,
      best = this.best,
      bestS = this.bestS;
    let n = 0;
    for (let i = 0; i < this.occluders.length; i++) {
      const o = this.occluders[i];
      const h = Math.min(o.n[0] * x + o.n[1] * y + o.n[2] * z, o.n[0] * X + o.n[1] * Y + o.n[2] * Z) - o.d;
      // seen from its front by the whole capsule, and nowhere cut by the near plane
      if (h < r + near) continue;
      const b = i * 6;
      const dx = clamp(x, B[b], B[b + 3]) - x,
        dy = clamp(y, B[b + 1], B[b + 4]) - y,
        dz = clamp(z, B[b + 2], B[b + 5]) - z;
      const d2 = dx * dx + dy * dy + dz * dz;
      // roughly the solid angle it fills
      const s = (h * o.area) / (Math.sqrt(d2) * (d2 + o.area * 0.32));
      if (n === OCCLUDERS && s <= bestS[n - 1]) continue;
      let out = false;
      for (let p = 0; p < 16 && !out; p += 4)
        out =
          S[p] * B[b + (S[p] > 0 ? 3 : 0)] +
            S[p + 1] * B[b + (S[p + 1] > 0 ? 4 : 1)] +
            S[p + 2] * B[b + (S[p + 2] > 0 ? 5 : 2)] +
            S[p + 3] <
          0;
      if (out) continue;
      let k = n < OCCLUDERS ? n++ : n - 1;
      for (; k > 0 && bestS[k - 1] < s; k--) ((bestS[k] = bestS[k - 1]), (best[k] = best[k - 1]));
      bestS[k] = s;
      best[k] = i;
    }
    const U = G.subarray(UMBRA);
    let w = 0,
      m = 0;
    for (let i = 0; i < n; i++) {
      const o = this.occluders[best[i]];
      const P = o.pts,
        [nx, ny, nz] = o.n;
      const from = w;
      U[w++] = -nx;
      U[w++] = -ny;
      U[w++] = -nz;
      U[w++] = o.d - BEHIND;
      let good = true;
      for (let k = 0; k < P.length && good; k += 3) {
        const j = (k + 3) % P.length;
        let ux = P[j] - P[k],
          uy = P[j + 1] - P[k + 1],
          uz = P[j + 2] - P[k + 2];
        const ul = 1 / Math.hypot(ux, uy, uz);
        ux *= ul;
        uy *= ul;
        uz *= ul;
        // inward in the face, across this edge (corners run counter-clockwise seen from the front)
        const ix = ny * uz - nz * uy,
          iy = nz * ux - nx * uz,
          iz = nx * uy - ny * ux;
        const ax = P[k] + ix * EDGE,
          ay = P[k + 1] + iy * EDGE,
          az = P[k + 2] + iz * EDGE;
        // the plane through the edge that has the whole capsule on its inner side, as far in as it must go: no point
        // of the capsule sees past it. It touches one end's ball; try both
        good = tangent(ax, ay, az, ux, uy, uz, ix, iy, iz, x, y, z, X, Y, Z, r);
        if (!good) good = tangent(ax, ay, az, ux, uy, uz, ix, iy, iz, X, Y, Z, x, y, z, r);
        if (!good) break;
        const mx = plane[0],
          my = plane[1],
          mz = plane[2];
        U[w++] = mx;
        U[w++] = my;
        U[w++] = mz;
        U[w++] = -(mx * ax + my * ay + mz * az);
      }
      if (!good) w = from;
      else G[ENDS + m++] = w;
    }
    G[OCC] = m;
  }

  /** Writes what tree `it` shows as runs from number `at` on; returns where they end. */
  private walk(it: Source, G: Float64Array, runs: Int32Array, at: number, lamp: boolean): number {
    const { n, box, cone, skip, first, count, leaf } = it.tree;
    const ex = G[0],
      ey = G[1],
      ez = G[2],
      fx = G[3],
      fy = G[4],
      fz = G[5],
      R = G[6],
      one = it.oneSided && !lamp,
      through = !!it.beyond && this.within;
    if (through && !this.outEnds.length) return at;
    const occ = it.open ? 0 : G[OCC];
    const P = this.sides,
      U = this.umbra,
      ends = this.ends;
    let end = -1e9;
    // what can still matter below a node, handed down from its parent: bits 0..3 the frustum's sides it is not wholly
    // inside of, bits 4.. the occluders whose umbra it is not wholly outside of
    const M = this.masks;
    M[0] = 15 | (((1 << occ) - 1) << 4);
    for (let i = 0; i < n;) {
      if (one) {
        const k = i * 8,
          cut = cone[k + 6];
        if (cut < 1) {
          const ax = cone[k + 3],
            ay = cone[k + 4],
            az = cone[k + 5],
            b = R * cone[k + 7];
          const px = cone[k] - ax * b,
            py = cone[k + 1] - ay * b,
            pz = cone[k + 2] - az * b;
          let dx = px - ex,
            dy = py - ey,
            dz = pz - ez;
          let dot = dx * ax + dy * ay + dz * az;
          if (dot > 0 && dot * dot > cut * cut * (dx * dx + dy * dy + dz * dz)) {
            dx = px - fx;
            dy = py - fy;
            dz = pz - fz;
            dot = dx * ax + dy * ay + dz * az;
            if (dot > 0 && dot * dot > cut * cut * (dx * dx + dy * dy + dz * dz)) {
              i = skip[i];
              continue;
            }
          }
        }
      }
      const k = i * 6;
      const cx = box[k],
        cy = box[k + 1],
        cz = box[k + 2],
        hx = box[k + 3],
        hy = box[k + 4],
        hz = box[k + 5];
      let mask = M[i],
        out = false;
      for (let m = mask & 15; m; m &= m - 1) {
        const bit = m & -m,
          p = (31 - Math.clz32(bit)) * 4;
        const a = P[p],
          b = P[p + 1],
          c = P[p + 2];
        const d = a * cx + b * cy + c * cz + P[p + 3];
        const h = (a < 0 ? -a : a) * hx + (b < 0 ? -b : b) * hy + (c < 0 ? -c : c) * hz;
        if (d < -h) {
          out = true;
          break;
        }
        if (d >= h) mask ^= bit;
      }
      if (!out && through) out = this.unseen(cx, cy, cz, hx, hy, hz);
      if (!out)
        for (let m = mask >> 4; m; m &= m - 1) {
          const o = 31 - Math.clz32(m & -m),
            e = ends[o];
          let p = o ? ends[o - 1] : 0,
            all = true;
          for (; p < e; p += 4) {
            const a = U[p],
              b = U[p + 1],
              c = U[p + 2];
            const d = a * cx + b * cy + c * cz + U[p + 3];
            const h = (a < 0 ? -a : a) * hx + (b < 0 ? -b : b) * hy + (c < 0 ? -c : c) * hz;
            if (d >= h) continue;
            all = false;
            if (d < -h) {
              mask ^= 16 << o;
              break;
            }
          }
          if (all) {
            out = true;
            break;
          }
        }
      if (out) {
        i = skip[i];
        continue;
      }
      // (hidden by several together, or partly outside: cut up, each part may be hidden by one)
      if (leaf[i] && mask >> 4 && this.covered(cx, cy, cz, hx, hy, hz, mask, SPLITS)) {
        i = skip[i];
        continue;
      }
      if (leaf[i]) {
        const f = first[i],
          c = count[i];
        if (f - end <= GAP) runs[at * 2 - 1] += f - end + c;
        else {
          runs[at * 2] = f;
          runs[at++ * 2 + 1] = c;
        }
        end = f + c;
      } else {
        M[i + 1] = mask;
        M[skip[i + 1]] = mask;
      }
      i++;
    }
    return at;
  }

  /** Whether every part of a box is out of sight: outside the frustum or in one of the umbras, halving it `deep` times. */
  private covered(
    cx: number,
    cy: number,
    cz: number,
    hx: number,
    hy: number,
    hz: number,
    mask: number,
    deep: number,
  ): boolean {
    const P = this.sides,
      U = this.umbra,
      ends = this.ends;
    for (let m = mask & 15; m; m &= m - 1) {
      const p = (31 - Math.clz32(m & -m)) * 4;
      const a = P[p],
        b = P[p + 1],
        c = P[p + 2];
      const d = a * cx + b * cy + c * cz + P[p + 3];
      const h = (a < 0 ? -a : a) * hx + (b < 0 ? -b : b) * hy + (c < 0 ? -c : c) * hz;
      if (d < -h) return true;
      if (d >= h) mask ^= m & -m;
    }
    for (let m = mask >> 4; m; m &= m - 1) {
      const o = 31 - Math.clz32(m & -m),
        e = ends[o];
      let all = true;
      for (let p = o ? ends[o - 1] : 0; p < e; p += 4) {
        const a = U[p],
          b = U[p + 1],
          c = U[p + 2];
        const d = a * cx + b * cy + c * cz + U[p + 3];
        const h = (a < 0 ? -a : a) * hx + (b < 0 ? -b : b) * hy + (c < 0 ? -c : c) * hz;
        if (d >= h) continue;
        all = false;
        if (d < -h) {
          mask ^= 16 << o;
          break;
        }
      }
      if (all) return true;
    }
    if (!deep || !(mask >> 4)) return false;
    deep--;
    if (hx >= hy && hx >= hz) {
      hx /= 2;
      return (
        this.covered(cx - hx, cy, cz, hx, hy, hz, mask, deep) && this.covered(cx + hx, cy, cz, hx, hy, hz, mask, deep)
      );
    }
    if (hy >= hz) {
      hy /= 2;
      return (
        this.covered(cx, cy - hy, cz, hx, hy, hz, mask, deep) && this.covered(cx, cy + hy, cz, hx, hy, hz, mask, deep)
      );
    }
    hz /= 2;
    return (
      this.covered(cx, cy, cz - hz, hx, hy, hz, mask, deep) && this.covered(cx, cy, cz + hz, hx, hy, hz, mask, deep)
    );
  }
}
