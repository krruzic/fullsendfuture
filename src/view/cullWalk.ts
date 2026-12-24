// What a camera can see of the static scene: the walk of the trees (src/view/cullTree.ts) for src/view/cull.ts. No
// three.js and nothing of the page in here: it runs in a worker (src/view/cullWorker.ts), and on the main thread when a
// view needs an answer at once (a cut, the first frame). The answer is a short list of runs of triangles, from which the
// view's index buffer is put together: every mesh's visible triangles one after the other, in their own order, so that
// each mesh is one ordinary indexed draw. (Drawing a mesh as
// many short ranges, multi-draw or not, makes the RADV driver on Navi 10 hand the shader garbage now and then.)
import type { Tree } from "./cullTree.ts";
import type { Occluder } from "./occluders.ts";

/** Hidden triangles worth drawing to save a run. */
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

export interface Source {
  tree: Tree;
  /** Back faces are culled by the GPU anyway (front-sided material). */
  oneSided: boolean;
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
   * the number of the run each mesh's begin with (and, last, of all). */
  run(C: Float64Array, G: Float64Array, runs: Int32Array, at: Int32Array): void {
    this.guard(C, G);
    this.sides.set(G.subarray(SIDES, SIDES + 16));
    this.umbra.set(G.subarray(UMBRA));
    for (let i = 0; i < OCCLUDERS; i++) this.ends[i] = G[ENDS + i];
    let n = 0;
    this.sources.forEach((s, i) => {
      at[i] = n;
      n = this.walk(s, G, runs, n);
    });
    at[this.sources.length] = n;
  }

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
  private walk(it: Source, G: Float64Array, runs: Int32Array, at: number): number {
    const { n, box, cone, skip, first, count, leaf } = it.tree;
    const ex = G[0],
      ey = G[1],
      ez = G[2],
      fx = G[3],
      fy = G[4],
      fz = G[5],
      R = G[6],
      one = it.oneSided;
    const occ = G[OCC];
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
