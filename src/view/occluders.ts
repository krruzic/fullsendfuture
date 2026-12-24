// The arena's big flat faces as occluders (src/view/cull.ts): drawn triangles that share whole edges in one plane are
// joined into convex polygons, and the largest are kept. Only edges shared corner for corner are joined (the GPU
// leaves no gap along those), so a polygon hides everything behind it to the pixel. Then, for the flat places made of
// many pieces (a deck round its ramps, a wall round its doors), the largest upright rectangles that fit in them.
import type { Tri } from "../sim/arena.ts";

export interface Occluder {
  /** Corners in order (counter-clockwise seen from the front), xyz each. */
  pts: Float64Array;
  /** Unit normal and plane offset: n . p = d on the face, more in front. */
  n: [number, number, number];
  d: number;
  c: [number, number, number];
  area: number;
}

type P = readonly [number, number, number];
const EPS = 1e-3;

/** The `max` largest occluders of at least `minArea` m2, largest first. */
export function buildOccluders(tris: Tri[], minArea = 12, max = 800): Occluder[] {
  // corners by their exact single-precision position (what the GPU gets)
  const f32 = new Float32Array(3),
    bits = new Int32Array(f32.buffer);
  const ids = new Map<string, number>();
  const at: P[] = [];
  const id = (p: { x: number; y: number; z: number }) => {
    // (+ 0: -0 and 0 are one place)
    f32[0] = p.x + 0;
    f32[1] = p.y + 0;
    f32[2] = p.z + 0;
    const k = `${bits[0]},${bits[1]},${bits[2]}`;
    let v = ids.get(k);
    if (v === undefined) (ids.set(k, (v = at.length)), at.push([f32[0], f32[1], f32[2]]));
    return v;
  };
  const planes = new Map<string, { n: P; d: number; polys: number[][] }>();
  for (const t of tris) {
    if (t.hidden) continue;
    const ux = t.b.x - t.a.x,
      uy = t.b.y - t.a.y,
      uz = t.b.z - t.a.z,
      vx = t.c.x - t.a.x,
      vy = t.c.y - t.a.y,
      vz = t.c.z - t.a.z;
    let nx = uy * vz - uz * vy,
      ny = uz * vx - ux * vz,
      nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz);
    // (a face under half a square metre is not worth joining up)
    if (l < 1) continue;
    nx /= l;
    ny /= l;
    nz /= l;
    const d = nx * t.a.x + ny * t.a.y + nz * t.a.z;
    const k = `${Math.round(nx * 2000)},${Math.round(ny * 2000)},${Math.round(nz * 2000)},${Math.round(d * 200)}`;
    let g = planes.get(k);
    if (!g) planes.set(k, (g = { n: [nx, ny, nz], d, polys: [] }));
    g.polys.push([id(t.a), id(t.b), id(t.c)]);
  }
  const out: Occluder[] = [];
  for (const { n, d, polys: faces } of planes.values()) {
    const polys = faces.slice(),
      from = out.length;
    const area2 = (q: number[]) => {
      let x = 0,
        y = 0,
        z = 0;
      const o = at[q[0]];
      for (let i = 1; i < q.length - 1; i++) {
        const a = at[q[i]],
          b = at[q[i + 1]];
        const ax = a[0] - o[0],
          ay = a[1] - o[1],
          az = a[2] - o[2],
          bx = b[0] - o[0],
          by = b[1] - o[1],
          bz = b[2] - o[2];
        x += ay * bz - az * by;
        y += az * bx - ax * bz;
        z += ax * by - ay * bx;
      }
      return x * n[0] + y * n[1] + z * n[2];
    };
    const turn = (i: number, j: number, k: number) => {
      const a = at[i],
        b = at[j],
        c = at[k];
      const ux = b[0] - a[0],
        uy = b[1] - a[1],
        uz = b[2] - a[2],
        vx = c[0] - b[0],
        vy = c[1] - b[1],
        vz = c[2] - b[2];
      const s = (uy * vz - uz * vy) * n[0] + (uz * vx - ux * vz) * n[1] + (ux * vy - uy * vx) * n[2];
      return s / (Math.hypot(ux, uy, uz) * Math.hypot(vx, vy, vz) || 1);
    };
    const convex = (q: number[]) => {
      for (let i = 0; i < q.length; i++)
        if (turn(q[i], q[(i + 1) % q.length], q[(i + 2) % q.length]) < -1e-5) return false;
      return true;
    };
    let live: (number[] | null)[] = polys;
    const area = polys.map((q) => area2(q) / 2);
    // join pairs along a shared edge while the union stays convex, the biggest unions first
    for (let round = 0; round < 40; round++) {
      const edge = new Map<number, number>();
      live.forEach((q, i) => {
        if (q) for (let k = 0; k < q.length; k++) edge.set(q[k] * 4194304 + q[(k + 1) % q.length], i);
      });
      const cand: { a: number; b: number; q: number[]; s: number }[] = [];
      const seen = new Set<number>();
      live.forEach((q, i) => {
        if (!q) return;
        for (let k = 0; k < q.length; k++) {
          const u = q[k],
            v = q[(k + 1) % q.length];
          const j = edge.get(v * 4194304 + u);
          if (j === undefined || j <= i || seen.has(i * 1048576 + j)) continue;
          seen.add(i * 1048576 + j);
          const r = live[j]!;
          const kr = r.indexOf(v);
          if (r[(kr + 1) % r.length] !== u) continue;
          // q from v round to u, then r from u round to v (every shared corner kept: a chain of shared edges folds
          // back on itself and is trimmed)
          const m: number[] = [];
          for (let s = 1; s <= q.length; s++) m.push(q[(k + s) % q.length]);
          for (let s = 2; s < r.length; s++) m.push(r[(kr + s) % r.length]);
          for (let s = 0; s < m.length && m.length > 3;) {
            if (m[(s + m.length - 1) % m.length] === m[(s + 1) % m.length]) {
              m.splice(s, 1);
              m.splice(s % m.length, 1);
              s = 0;
            } else s++;
          }
          if (new Set(m).size !== m.length || !convex(m)) continue;
          cand.push({ a: i, b: j, q: m, s: area[i] + area[j] });
        }
      });
      if (!cand.length) break;
      cand.sort((x, y) => y.s - x.s || x.a - y.a || x.b - y.b);
      const used = new Set<number>();
      for (const c of cand) {
        if (used.has(c.a) || used.has(c.b)) continue;
        used.add(c.a).add(c.b);
        live[c.a] = c.q;
        area[c.a] = c.s;
        live[c.b] = null;
      }
    }
    live = live.filter((q, i) => q && area[i] >= minArea);
    for (const q of live as number[][]) {
      // corners along a straight side are not needed
      const p = q.filter((v, i) => turn(q[(i + q.length - 1) % q.length], v, q[(i + 1) % q.length]) > 1e-5);
      if (p.length < 3 || p.length > 12) continue;
      if (p.some((v) => Math.abs(at[v][0] * n[0] + at[v][1] * n[1] + at[v][2] * n[2] - d) > 10 * EPS)) continue;
      const pts = new Float64Array(p.length * 3);
      const c: [number, number, number] = [0, 0, 0];
      p.forEach((v, i) => {
        pts.set(at[v], i * 3);
        for (let k = 0; k < 3; k++) c[k] += at[v][k] / p.length;
      });
      out.push({ pts, n: [n[0], n[1], n[2]], d, c, area: area2(p) / 2 });
    }
    rectangles({ n, d, polys: faces }, at, minArea, out, out.slice(from));
  }
  return out.sort((a, b) => b.area - a.area).slice(0, max);
}

/** The biggest rectangles wholly covered by a plane's faces, sides level and upright (x and z on the flat); each next
 * one is the one that covers most of what the ones before left. */
function rectangles(
  g: { n: P; d: number; polys: number[][] },
  at: P[],
  minArea: number,
  out: Occluder[],
  joined: Occluder[],
): void {
  const { n, d, polys } = g;
  if (polys.length < 3) return;
  const flat = Math.abs(n[1]) > 0.999;
  if (!flat && Math.abs(n[1]) > 0.001) return;
  // two directions in the plane, U x V = n
  const l = Math.hypot(n[0], n[2]);
  const U: P = flat ? [1, 0, 0] : [n[2] / l, 0, -n[0] / l],
    V: P = flat ? [0, 0, n[1] > 0 ? -1 : 1] : [0, 1, 0];
  const dot = (a: P, b: P) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const t2 = polys.map((q) => q.map((v) => [dot(at[v], U), dot(at[v], V)] as const));
  const lines = (k: 0 | 1) => {
    const all = t2.flatMap((t) => t.map((p) => p[k])).sort((a, b) => a - b);
    return all.filter((v, i) => !i || v - all[i - 1] > 1e-3);
  };
  const us = lines(0),
    vs = lines(1),
    W = us.length - 1,
    H = vs.length - 1;
  if (W < 1 || H < 1 || W * H > 90000) return;
  // how much of each cell the faces cover (the lines go through every corner; a sloping side leaves a cell partly bare)
  const cov = new Float64Array(W * H);
  const lower = (a: number[], v: number) => {
    let lo = 0,
      hi = a.length;
    while (lo < hi) {
      const m = (lo + hi) >> 1;
      if (a[m] < v - 1e-3) lo = m + 1;
      else hi = m;
    }
    return lo;
  };
  for (const [a, b, c] of t2) {
    const i0 = lower(us, Math.min(a[0], b[0], c[0])),
      i1 = lower(us, Math.max(a[0], b[0], c[0])),
      j0 = lower(vs, Math.min(a[1], b[1], c[1])),
      j1 = lower(vs, Math.max(a[1], b[1], c[1]));
    for (let j = j0; j < j1; j++)
      for (let i = i0; i < i1; i++) cov[j * W + i] += clipArea(a, b, c, us[i], vs[j], us[i + 1], vs[j + 1]);
  }
  const full = new Uint8Array(W * H),
    left = new Float64Array(W * H);
  for (let j = 0; j < H; j++)
    for (let i = 0; i < W; i++) {
      const A = (us[i + 1] - us[i]) * (vs[j + 1] - vs[j]);
      // (much over: faces lie over each other here, and the sum says nothing)
      const k = cov[j * W + i] / A;
      full[j * W + i] = k > 0.99999 && k < 1.001 ? 1 : 0;
      left[j * W + i] = full[j * W + i] ? A : 0;
    }
  const high = new Int32Array(W);
  for (let round = 0; round < 24; round++) {
    // sums of what is left, then every largest rectangle ending in each row (the histogram's)
    const sum = new Float64Array((W + 1) * (H + 1));
    for (let j = 0; j < H; j++)
      for (let i = 0; i < W; i++)
        sum[(j + 1) * (W + 1) + i + 1] =
          left[j * W + i] + sum[j * (W + 1) + i + 1] + sum[(j + 1) * (W + 1) + i] - sum[j * (W + 1) + i];
    const rest = (i0: number, j0: number, i1: number, j1: number) =>
      sum[j1 * (W + 1) + i1] - sum[j0 * (W + 1) + i1] - sum[j1 * (W + 1) + i0] + sum[j0 * (W + 1) + i0];
    let best = 0,
      R: number[] | null = null;
    high.fill(0);
    const stack: number[] = [];
    for (let j = 0; j < H; j++) {
      for (let i = 0; i < W; i++) high[i] = full[j * W + i] ? high[i] + 1 : 0;
      stack.length = 0;
      for (let i = 0; i <= W; i++) {
        const h = i < W ? high[i] : 0;
        while (stack.length && high[stack[stack.length - 1]] >= h) {
          const top = high[stack.pop()!],
            i0 = stack.length ? stack[stack.length - 1] + 1 : 0;
          if (!top) continue;
          const area = (us[i] - us[i0]) * (vs[j + 1] - vs[j + 1 - top]);
          // (its size, and what of it is new)
          const s = area < minArea ? 0 : rest(i0, j + 1 - top, i, j + 1) + area * 0.05;
          if (s > best && rest(i0, j + 1 - top, i, j + 1) > minArea) ((best = s), (R = [i0, j + 1 - top, i, j + 1]));
        }
        if (i < W) stack.push(i);
      }
    }
    if (!R) return;
    const [i0, j0, i1, j1] = R;
    for (let j = j0; j < j1; j++) left.fill(0, j * W + i0, j * W + i1);
    const area = (us[i1] - us[i0]) * (vs[j1] - vs[j0]);
    if (
      joined.some(
        (o) =>
          o.area > area * 0.98 &&
          Math.abs(o.c[0] * U[0] + o.c[1] * U[1] + o.c[2] * U[2] - (us[i0] + us[i1]) / 2) < 0.1 &&
          Math.abs(o.c[0] * V[0] + o.c[1] * V[1] + o.c[2] * V[2] - (vs[j0] + vs[j1]) / 2) < 0.1,
      )
    )
      continue;
    const pt = (u: number, v: number) => [0, 1, 2].map((k) => U[k] * u + V[k] * v + n[k] * d);
    const [u0, v0, u1, v1] = [us[i0], vs[j0], us[i1], vs[j1]];
    out.push({
      pts: Float64Array.from([...pt(u0, v0), ...pt(u1, v0), ...pt(u1, v1), ...pt(u0, v1)]),
      n: [n[0], n[1], n[2]],
      d,
      c: pt((u0 + u1) / 2, (v0 + v1) / 2) as [number, number, number],
      area: (u1 - u0) * (v1 - v0),
    });
  }
}

type P2 = readonly [number, number];
/** Area of a triangle inside an upright rectangle. */
function clipArea(a: P2, b: P2, c: P2, u0: number, v0: number, u1: number, v1: number): number {
  let q: P2[] = [a, b, c];
  for (const [k, lim, sg] of [
    [0, u0, 1],
    [0, u1, -1],
    [1, v0, 1],
    [1, v1, -1],
  ] as const) {
    const r: P2[] = [];
    for (let i = 0; i < q.length; i++) {
      const p = q[i],
        o = q[(i + 1) % q.length],
        dp = (p[k] - lim) * sg,
        dq = (o[k] - lim) * sg;
      if (dp >= 0) r.push(p);
      if (dp >= 0 !== dq >= 0) {
        const t = dp / (dp - dq);
        r.push([p[0] + (o[0] - p[0]) * t, p[1] + (o[1] - p[1]) * t]);
      }
    }
    q = r;
    if (q.length < 3) return 0;
  }
  let s = 0;
  for (let i = 0; i < q.length; i++) {
    const p = q[i],
      o = q[(i + 1) % q.length];
    s += p[0] * o[1] - o[0] * p[1];
  }
  return Math.abs(s) / 2;
}
