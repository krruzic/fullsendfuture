// Static collision world: the arena as a triangle soup binned into a uniform grid on the ground plane (cells of
// `cell` metres; a triangle sits in every cell its bounding box touches). Arena pieces are closed meshes with
// outward normals, so every query is one-sided: rays only hit front faces, spheres are only pushed out of the
// front. Queries:
//   raycast(o, d, maxT)    nearest front-face hit along a ray (2D DDA over the grid, mailboxed triangles)
//   sphere(c, r)           contacts of a sphere: face contacts push along the face normal, edge / vertex contacts
//                          along the closest-point direction
// Each triangle carries a surface id (road, wall, ice, ...) for grip and effects.
// Movers (lift platforms): the triangles from `dynFrom` on can be shifted vertically as groups (`moveTris`); they
// stay in their grid cells (the grid is on the ground plane) and report their vertical speed in hits / contacts.
import { cross, dot, len, norm, sub, type V3 } from "./math.ts";

export const enum Surface {
  Road = 0,
  Wall = 1,
  Ice = 2,
  Pad = 3,
  Dirt = 4,
  /** A boost ramp's strip: the car's speed along the slope is pushed up to the strip's launch speed (dirs' length) and more. */
  Launch = 5,
  /** A bank made to be ridden (Atomic's bowl): full grip however steep, and the car's assists follow its slope. */
  Bank = 6,
}

export interface Hit {
  t: number;
  point: V3;
  normal: V3;
  tri: number;
  surface: Surface;
  /** Vertical speed of the face hit (a mover's), else undefined. */
  vy?: number;
}

export interface Contact {
  point: V3;
  normal: V3;
  depth: number;
  surface: Surface;
  /** Vertical speed of the face touched (a mover's), else undefined. */
  vy?: number;
}

const Y_MARGIN = 1e-3;

export interface Box {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
  z0: number;
  z1: number;
}
const DOWN = { x: 0, y: -1, z: 0 };
const inBox = (b: Box, p: V3) => p.x > b.x0 && p.x < b.x1 && p.y > b.y0 && p.y < b.y1 && p.z > b.z0 && p.z < b.z1;

export class CollisionWorld {
  /** 9 floats per triangle (a, b, c). */
  readonly verts: Float64Array;
  /** 3 floats per triangle (unit normal). */
  readonly normals: Float64Array;
  readonly surfaces: Uint8Array;
  /** Boost pad direction per triangle (x, z): a unit vector on a pad, times its launch speed on a boost ramp. */
  readonly dirs: Float32Array;
  readonly count: number;
  readonly minX: number;
  readonly minZ: number;
  readonly cols: number;
  readonly rows: number;
  /** Lowest and highest vertex of each triangle (kept up to date for movers): rays skip triangles they pass over or
   * under before the intersection test (a floor's cell holds every storey above it). */
  private minY: Float64Array;
  private maxY: Float64Array;
  private cells: Int32Array[];
  private stamp: Uint32Array;
  private stampNo = 0;
  /** Solid boxes that come and go (the Station's train), set every step: rays stop at them (shots, sight, the camera). A
   * car never leans on one: touching it is the end of the car (World.trains). */
  boxes: Box[] = [];
  /** Deadly beds with a floor (the Station's tracks): to a driver that floor is no floor (`down`). */
  pits: Box[] = [];
  /** The jumps made over them, for the drivers: the foot's and the lip's middle, and the way they throw (unit, x and z). */
  jumps: { foot: V3; lip: V3; dir: V3 }[] = [];
  /** Rest heights of the movers' vertices (3 per triangle from dynFrom) and their vertical speed per triangle. */
  private restY: Float64Array;
  private dynVy: Float64Array;

  constructor(
    tris: { a: V3; b: V3; c: V3; surface: Surface; dir?: [number, number] }[],
    readonly cell = 4,
    /** Index of the first mover triangle (they come last). */
    readonly dynFrom = tris.length,
    /** ArenaDef.rink. */
    readonly rink = false,
    /** ArenaDef.ooze: its ice is ooze. */
    readonly ooze = false,
  ) {
    const n = tris.length;
    this.count = n;
    this.restY = new Float64Array((n - dynFrom) * 3);
    this.dynVy = new Float64Array(n - dynFrom);
    this.verts = new Float64Array(n * 9);
    this.normals = new Float64Array(n * 3);
    this.surfaces = new Uint8Array(n);
    this.dirs = new Float32Array(n * 2);
    this.stamp = new Uint32Array(n);
    this.minY = new Float64Array(n);
    this.maxY = new Float64Array(n);
    let minX = Infinity,
      minZ = Infinity,
      maxX = -Infinity,
      maxZ = -Infinity;
    tris.forEach((t, i) => {
      const v = this.verts;
      [t.a, t.b, t.c].forEach((p, k) => {
        v[i * 9 + k * 3] = p.x;
        v[i * 9 + k * 3 + 1] = p.y;
        v[i * 9 + k * 3 + 2] = p.z;
        minX = Math.min(minX, p.x);
        maxX = Math.max(maxX, p.x);
        minZ = Math.min(minZ, p.z);
        maxZ = Math.max(maxZ, p.z);
      });
      this.minY[i] = Math.min(t.a.y, t.b.y, t.c.y);
      this.maxY[i] = Math.max(t.a.y, t.b.y, t.c.y);
      const nn = norm(cross(sub(t.b, t.a), sub(t.c, t.a)));
      this.normals[i * 3] = nn.x;
      this.normals[i * 3 + 1] = nn.y;
      this.normals[i * 3 + 2] = nn.z;
      this.surfaces[i] = t.surface;
      if (t.dir) this.dirs.set(t.dir, i * 2);
    });
    this.minX = minX - cell;
    this.minZ = minZ - cell;
    this.cols = Math.ceil((maxX - this.minX) / cell) + 2;
    this.rows = Math.ceil((maxZ - this.minZ) / cell) + 2;
    const lists: number[][] = Array.from({ length: this.cols * this.rows }, () => []);
    for (let i = 0; i < n; i++) {
      const v = this.verts;
      const x0 = Math.min(v[i * 9], v[i * 9 + 3], v[i * 9 + 6]);
      const x1 = Math.max(v[i * 9], v[i * 9 + 3], v[i * 9 + 6]);
      const z0 = Math.min(v[i * 9 + 2], v[i * 9 + 5], v[i * 9 + 8]);
      const z1 = Math.max(v[i * 9 + 2], v[i * 9 + 5], v[i * 9 + 8]);
      const c0 = this.col(x0 - 0.01),
        c1 = this.col(x1 + 0.01),
        r0 = this.row(z0 - 0.01),
        r1 = this.row(z1 + 0.01);
      for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) lists[r * this.cols + c].push(i);
    }
    this.cells = lists.map((l) => Int32Array.from(l));
    for (let i = dynFrom; i < n; i++)
      for (let k = 0; k < 3; k++) this.restY[(i - dynFrom) * 3 + k] = this.verts[i * 9 + k * 3 + 1];
  }

  /** Puts mover triangles first..first+count-1 at their rest height + dy, moving at vy (m/s). */
  moveTris(first: number, count: number, dy: number, vy: number): void {
    for (let i = first; i < first + count; i++) {
      const j = i - this.dynFrom;
      for (let k = 0; k < 3; k++) this.verts[i * 9 + k * 3 + 1] = this.restY[j * 3 + k] + dy;
      const v = this.verts;
      this.minY[i] = Math.min(v[i * 9 + 1], v[i * 9 + 4], v[i * 9 + 7]);
      this.maxY[i] = Math.max(v[i * 9 + 1], v[i * 9 + 4], v[i * 9 + 7]);
      this.dynVy[j] = vy;
    }
  }

  private col(x: number): number {
    return Math.max(0, Math.min(this.cols - 1, Math.floor((x - this.minX) / this.cell)));
  }
  private row(z: number): number {
    return Math.max(0, Math.min(this.rows - 1, Math.floor((z - this.minZ) / this.cell)));
  }

  normal(i: number): V3 {
    return { x: this.normals[i * 3], y: this.normals[i * 3 + 1], z: this.normals[i * 3 + 2] };
  }

  /** Ray-triangle (Möller-Trumbore), front faces only. Returns t or -1. */
  private rayTri(i: number, o: V3, d: V3, maxT: number, twoSided: boolean): number {
    const v = this.verts;
    const ax = v[i * 9],
      ay = v[i * 9 + 1],
      az = v[i * 9 + 2];
    const e1x = v[i * 9 + 3] - ax,
      e1y = v[i * 9 + 4] - ay,
      e1z = v[i * 9 + 5] - az;
    const e2x = v[i * 9 + 6] - ax,
      e2y = v[i * 9 + 7] - ay,
      e2z = v[i * 9 + 8] - az;
    if (!twoSided && d.x * this.normals[i * 3] + d.y * this.normals[i * 3 + 1] + d.z * this.normals[i * 3 + 2] >= 0)
      return -1;
    const px = d.y * e2z - d.z * e2y,
      py = d.z * e2x - d.x * e2z,
      pz = d.x * e2y - d.y * e2x;
    const det = e1x * px + e1y * py + e1z * pz;
    if (Math.abs(det) < 1e-12) return -1;
    const inv = 1 / det;
    const tx = o.x - ax,
      ty = o.y - ay,
      tz = o.z - az;
    const u = (tx * px + ty * py + tz * pz) * inv;
    if (u < 0 || u > 1) return -1;
    const qx = ty * e1z - tz * e1y,
      qy = tz * e1x - tx * e1z,
      qz = tx * e1y - ty * e1x;
    const w = (d.x * qx + d.y * qy + d.z * qz) * inv;
    if (w < 0 || u + w > 1) return -1;
    const t = (e2x * qx + e2y * qy + e2z * qz) * inv;
    return t >= 0 && t <= maxT ? t : -1;
  }

  /** Nearest front-face hit of the ray o + d t (d unit), t in [0, maxT]. */
  raycast(o: V3, d: V3, maxT: number, twoSided = false): Hit | null {
    const stamp = ++this.stampNo;
    let best = maxT,
      bestI = -1;
    // 2D DDA over the grid
    const cs = this.cell;
    let c = this.col(o.x),
      r = this.row(o.z);
    const stepC = d.x > 0 ? 1 : -1,
      stepR = d.z > 0 ? 1 : -1;
    const nextX = this.minX + (c + (stepC > 0 ? 1 : 0)) * cs;
    const nextZ = this.minZ + (r + (stepR > 0 ? 1 : 0)) * cs;
    let tMaxX = Math.abs(d.x) > 1e-12 ? (nextX - o.x) / d.x : Infinity;
    let tMaxZ = Math.abs(d.z) > 1e-12 ? (nextZ - o.z) / d.z : Infinity;
    const tDX = Math.abs(d.x) > 1e-12 ? cs / Math.abs(d.x) : Infinity;
    const tDZ = Math.abs(d.z) > 1e-12 ? cs / Math.abs(d.z) : Infinity;
    let tEnter = 0;
    // the heights the ray covers up to the nearest hit so far (a margin far above the intersection's rounding)
    const stamps = this.stamp,
      minY = this.minY,
      maxY = this.maxY;
    let yEnd = o.y + d.y * best;
    let yLo = (o.y < yEnd ? o.y : yEnd) - Y_MARGIN,
      yHi = (o.y > yEnd ? o.y : yEnd) + Y_MARGIN;
    for (let guard = 0; guard < 4096; guard++) {
      const list = this.cells[r * this.cols + c];
      for (let k = 0; k < list.length; k++) {
        const i = list[k];
        if (stamps[i] === stamp) continue;
        stamps[i] = stamp;
        if (maxY[i] < yLo || minY[i] > yHi) continue;
        const t = this.rayTri(i, o, d, best, twoSided);
        if (t >= 0 && t < best) {
          best = t;
          bestI = i;
          yEnd = o.y + d.y * best;
          yLo = (o.y < yEnd ? o.y : yEnd) - Y_MARGIN;
          yHi = (o.y > yEnd ? o.y : yEnd) + Y_MARGIN;
        }
      }
      const tExit = Math.min(tMaxX, tMaxZ);
      if (bestI >= 0 && best <= tExit) break;
      if (tExit > maxT) break;
      tEnter = tExit;
      if (tMaxX < tMaxZ) {
        c += stepC;
        tMaxX += tDX;
      } else {
        r += stepR;
        tMaxZ += tDZ;
      }
      if (c < 0 || r < 0 || c >= this.cols || r >= this.rows) break;
    }
    void tEnter;
    if (this.boxes.length) {
      const b = this.rayBoxes(o, d, best);
      if (b) return b;
    }
    if (bestI < 0) return null;
    return {
      t: best,
      point: { x: o.x + d.x * best, y: o.y + d.y * best, z: o.z + d.z * best },
      normal: this.normal(bestI),
      tri: bestI,
      surface: this.surfaces[bestI] as Surface,
      ...(bestI >= this.dynFrom ? { vy: this.dynVy[bestI - this.dynFrom] } : null),
    };
  }

  /** Nearest of `boxes` on the ray before maxT (from outside: a ray that starts in one leaves it freely). */
  private rayBoxes(o: V3, d: V3, maxT: number): Hit | null {
    let out: Hit | null = null;
    for (const b of this.boxes) {
      let t0 = 0,
        t1 = maxT,
        axis = -1;
      const lo = [b.x0, b.y0, b.z0],
        hi = [b.x1, b.y1, b.z1],
        p = [o.x, o.y, o.z],
        v = [d.x, d.y, d.z];
      for (let k = 0; k < 3 && t0 <= t1; k++) {
        if (Math.abs(v[k]) < 1e-12) {
          if (p[k] < lo[k] || p[k] > hi[k]) t1 = -1;
          continue;
        }
        const a = ((v[k] > 0 ? lo[k] : hi[k]) - p[k]) / v[k],
          c = ((v[k] > 0 ? hi[k] : lo[k]) - p[k]) / v[k];
        if (a > t0) [t0, axis] = [a, k];
        t1 = Math.min(t1, c);
      }
      if (axis < 0 || t0 > t1 || t0 >= maxT) continue;
      maxT = t0;
      const s = (k: number) => (axis === k ? (v[k] > 0 ? -1 : 1) : 0);
      out = {
        t: t0,
        point: { x: o.x + d.x * t0, y: o.y + d.y * t0, z: o.z + d.z * t0 },
        normal: { x: s(0), y: s(1), z: s(2) },
        tri: -1,
        surface: Surface.Wall,
      };
    }
    return out;
  }

  /** The floor under a point, as a driver sees it: none over a deadly bed. */
  down(o: V3, maxT: number): Hit | null {
    const h = this.raycast(o, DOWN, maxT);
    if (h && this.pits.length && this.pits.some((b) => inBox(b, h.point))) return null;
    return h;
  }

  /** Is the segment a -> b clear of geometry? */
  clear(a: V3, b: V3): boolean {
    const d = sub(b, a);
    const l = len(d);
    if (l < 1e-6) return true;
    return !this.raycast(a, { x: d.x / l, y: d.y / l, z: d.z / l }, l);
  }

  /** Contacts of a sphere with the world, appended to `out`. (Scalars until there is a contact: this runs 48 times
   * a tick over every triangle of the cells under the car.) */
  sphere(c: V3, r: number, out: Contact[] = []): Contact[] {
    const stamp = ++this.stampNo;
    const c0 = this.col(c.x - r),
      c1 = this.col(c.x + r),
      r0 = this.row(c.z - r),
      r1 = this.row(c.z + r);
    const v = this.verts,
      nm = this.normals,
      stamps = this.stamp;
    const cx = c.x,
      cy = c.y,
      cz = c.z;
    const deep = -r * 0.9;
    for (let row = r0; row <= r1; row++)
      for (let col = c0; col <= c1; col++) {
        const list = this.cells[row * this.cols + col];
        for (let k = 0; k < list.length; k++) {
          const i = list[k];
          if (stamps[i] === stamp) continue;
          stamps[i] = stamp;
          const nx = nm[i * 3],
            ny = nm[i * 3 + 1],
            nz = nm[i * 3 + 2];
          const s = (cx - v[i * 9]) * nx + (cy - v[i * 9 + 1]) * ny + (cz - v[i * 9 + 2]) * nz;
          if (s > r || s < deep) continue;
          closestAt(cx, cy, cz, v, i * 9);
          const dx = cx - qx,
            dy = cy - qy,
            dz = cz - qz;
          const d2 = dx * dx + dy * dy + dz * dz;
          const inside = d2 < 1e-10 || Math.abs(Math.sqrt(d2) - Math.abs(s)) < 1e-6;
          const n0 = out.length;
          if (inside) {
            // the centre projects onto the face: push along the face normal
            out.push({
              point: { x: qx, y: qy, z: qz },
              normal: { x: nx, y: ny, z: nz },
              depth: r - s,
              surface: this.surfaces[i] as Surface,
            });
          } else if (s > 0 && d2 < r * r) {
            const dl = Math.sqrt(d2);
            const ex = dx / dl,
              ey = dy / dl,
              ez = dz / dl;
            // only edge contacts that face outward (avoid snagging on seams between coplanar faces)
            if (ex * nx + ey * ny + ez * nz > 0.05)
              out.push({
                point: { x: qx, y: qy, z: qz },
                normal: { x: ex, y: ey, z: ez },
                depth: r - dl,
                surface: this.surfaces[i] as Surface,
              });
          }
          if (i >= this.dynFrom && out.length > n0) out[n0].vy = this.dynVy[i - this.dynFrom];
        }
      }
    return out;
  }
}

let qx = 0,
  qy = 0,
  qz = 0;

/** closestOnTri for the point (px, py, pz) and the triangle at v[o..o+8], into qx / qy / qz (the same arithmetic). */
function closestAt(px: number, py: number, pz: number, v: Float64Array, o: number): void {
  const ax = v[o],
    ay = v[o + 1],
    az = v[o + 2],
    bx = v[o + 3],
    by = v[o + 4],
    bz = v[o + 5],
    cx = v[o + 6],
    cy = v[o + 7],
    cz = v[o + 8];
  const abx = bx - ax,
    aby = by - ay,
    abz = bz - az;
  const acx = cx - ax,
    acy = cy - ay,
    acz = cz - az;
  const apx = px - ax,
    apy = py - ay,
    apz = pz - az;
  const d1 = abx * apx + aby * apy + abz * apz;
  const d2 = acx * apx + acy * apy + acz * apz;
  if (d1 <= 0 && d2 <= 0) {
    qx = ax;
    qy = ay;
    qz = az;
    return;
  }
  const bpx = px - bx,
    bpy = py - by,
    bpz = pz - bz;
  const d3 = abx * bpx + aby * bpy + abz * bpz;
  const d4 = acx * bpx + acy * bpy + acz * bpz;
  if (d3 >= 0 && d4 <= d3) {
    qx = bx;
    qy = by;
    qz = bz;
    return;
  }
  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) {
    const t = d1 / (d1 - d3);
    qx = ax + abx * t;
    qy = ay + aby * t;
    qz = az + abz * t;
    return;
  }
  const cpx = px - cx,
    cpy = py - cy,
    cpz = pz - cz;
  const d5 = abx * cpx + aby * cpy + abz * cpz;
  const d6 = acx * cpx + acy * cpy + acz * cpz;
  if (d6 >= 0 && d5 <= d6) {
    qx = cx;
    qy = cy;
    qz = cz;
    return;
  }
  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) {
    const w = d2 / (d2 - d6);
    qx = ax + acx * w;
    qy = ay + acy * w;
    qz = az + acz * w;
    return;
  }
  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) {
    const w = (d4 - d3) / (d4 - d3 + (d5 - d6));
    qx = bx + (cx - bx) * w;
    qy = by + (cy - by) * w;
    qz = bz + (cz - bz) * w;
    return;
  }
  const denom = 1 / (va + vb + vc);
  const t = vb * denom;
  const w = vc * denom;
  qx = ax + abx * t + acx * w;
  qy = ay + aby * t + acy * w;
  qz = az + abz * t + acz * w;
}

/** Closest point on triangle abc to p (Ericson, Real-Time Collision Detection 5.1.5). */
export function closestOnTri(p: V3, a: V3, b: V3, c: V3): V3 {
  const abx = b.x - a.x,
    aby = b.y - a.y,
    abz = b.z - a.z;
  const acx = c.x - a.x,
    acy = c.y - a.y,
    acz = c.z - a.z;
  const apx = p.x - a.x,
    apy = p.y - a.y,
    apz = p.z - a.z;
  const d1 = abx * apx + aby * apy + abz * apz;
  const d2 = acx * apx + acy * apy + acz * apz;
  if (d1 <= 0 && d2 <= 0) return { ...a };
  const bpx = p.x - b.x,
    bpy = p.y - b.y,
    bpz = p.z - b.z;
  const d3 = abx * bpx + aby * bpy + abz * bpz;
  const d4 = acx * bpx + acy * bpy + acz * bpz;
  if (d3 >= 0 && d4 <= d3) return { ...b };
  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) {
    const v = d1 / (d1 - d3);
    return { x: a.x + abx * v, y: a.y + aby * v, z: a.z + abz * v };
  }
  const cpx = p.x - c.x,
    cpy = p.y - c.y,
    cpz = p.z - c.z;
  const d5 = abx * cpx + aby * cpy + abz * cpz;
  const d6 = acx * cpx + acy * cpy + acz * cpz;
  if (d6 >= 0 && d5 <= d6) return { ...c };
  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) {
    const w = d2 / (d2 - d6);
    return { x: a.x + acx * w, y: a.y + acy * w, z: a.z + acz * w };
  }
  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) {
    const w = (d4 - d3) / (d4 - d3 + (d5 - d6));
    return { x: b.x + (c.x - b.x) * w, y: b.y + (c.y - b.y) * w, z: b.z + (c.z - b.z) * w };
  }
  const denom = 1 / (va + vb + vc);
  const v = vb * denom;
  const w = vc * denom;
  return { x: a.x + abx * v + acx * w, y: a.y + aby * v + acy * w, z: a.z + abz * v + acz * w };
}
