// Where two materials of the ground meet. Only what is loose thins out over what it lies on (snow over ice and concrete, clay
// over a ramp's foot, grit and moss along a wall): that meeting is ragged. Two built things (asphalt, concrete, paving, steel)
// never run into each other: theirs stays straight and gets what a builder leaves there (`edge`: a joint, a course or a
// threshold, dirt gathered along it). For both, a top-down map of how far every place is from such a meeting, out of the arena's own
// triangles, so it follows the layout. The arena shader (arenaView.ts HAS_SEAM) reads it and lets one lie over the other
// in tongues, streaks and patches. Which layers, how far and how ragged: data/textures.json "seams".
// Zero is the meeting itself, which is also where the sim's surface changes (Tundra's grip): the drawn edge wanders to
// either side of it, or, where something built meets the ground, lies on the built side.
// No three.js, no DOM: built with the rest of the geometry in the worker (arenaGeo.ts).
import cfg from "../../data/textures.json" with { type: "json" };
import type { Tri } from "../sim/arena.ts";
import { matOf, MATS, skinOf, type Skin } from "./matNames.ts";

/** One arena's rules. Metres; `over` and `top` pairs are [shift, noise, fine noise, half the edge's softness, streaks]:
 * shift moves the drawn edge out past the line, streaks are drawn out along x, as the wind blows. */
export interface SeamRule {
  /** What lies under: these layers are covered along their meeting with `over`. */
  under: string[];
  /** The one of them that also shows through on the other side of the line (ice in snow); the others are built things. */
  natural?: string;
  /** The ground that lies over them: the first is drawn, all count as it. */
  over: string[];
  o?: number[];
  /** A third, over both. */
  top?: string;
  t?: number[];
  /** `top` gathers along the line, on both sides (1) or on the ground's side only (2), instead of being ground itself. */
  litter?: number;
  /** Both are built: nothing is laid over anything. Metres: the joint, how far dirt gathers from it, and how wide a course of
   * `strip` (a layer) runs along it on the side of `over`. */
  edge?: { joint: number; dirt: number; strip?: string; w?: number };
  /** `over` is not drawn over `under`: the line stays, only the litter crosses it. */
  crisp?: boolean;
  /** How much further `over` reaches over a built thing. */
  built?: number;
  /** Walls' feet count as meetings too. */
  feet?: boolean;
  /** Worked out here once, noise and all, instead of in every pixel (no `top`, `litter` or `edge`): the map holds what is drawn. */
  baked?: boolean;
}

export interface SeamMap {
  /** r, g: metres into `over` and into `top` (`reach` either side as 0..1); b: the height it is of; a: natural. */
  data: Uint8Array;
  n: number;
  /** What the map holds is `SeamRule.baked`'s: r: how much of `over` lies there, g: the frost on what is under it, b, a: as
   * else, b out of range where no meeting is near. */
  baked?: boolean;
  /** World x0 = z0, and 1 / size. */
  x0: number;
  k: number;
  reach: number;
}

/** The heights the map can hold: least, range. */
export const SEAM_Y = [-8, 48];
export const SEAM_N = 512;
const N = SEAM_N;
/** Trim along the edges of built things: never ground. */
const TRIM = new Set(["fascia", "coping", "lip", "edge", "beam", "railing", "rib", "cornice"]);

type ArenaTex = {
  mats: Record<string, { top?: string; side?: string }>;
  skins?: Record<string, Skin>;
  zones?: { layer: string; rect: number[]; y?: number[]; mats?: string[] }[];
  seams?: SeamRule;
};
export const seamRule = (name: string): SeamRule | undefined =>
  (cfg.arenas as unknown as Record<string, ArenaTex>)[name]?.seams;

type P = { x: number; y: number; z: number };

export function buildSeams(tris: Tri[], name: string, size: number): SeamMap | null {
  const a = (cfg.arenas as unknown as Record<string, ArenaTex>)[name],
    rule = a?.seams;
  if (!rule) return null;
  const skins = Object.values(a.skins ?? {}),
    names = new Map(Object.keys(a.skins ?? {}).map((n, i) => [n, i]));
  const zones = (a.zones ?? []).map((z) => ({
    ...z,
    y: z.y ?? [-0.5, 0.5],
    mats: z.mats ?? ["floor", "deck", "struct", "trim"],
  }));
  /** 1 under, 2 over, 3 top, 0 none of them. */
  const kind = (layer: string | undefined): number =>
    !layer
      ? 0
      : rule.under.includes(layer)
        ? 1
        : rule.over.includes(layer)
          ? 2
          : layer === rule.top && !rule.litter
            ? 3
            : 0;
  const up = new Float32Array(tris.length);
  const own = tris.map((t, i) => {
    const ux = t.b.x - t.a.x,
      uy = t.b.y - t.a.y,
      uz = t.b.z - t.a.z,
      vx = t.c.x - t.a.x,
      vy = t.c.y - t.a.y,
      vz = t.c.z - t.a.z;
    const ny = uz * vx - ux * vz;
    up[i] = ny / (Math.hypot(uy * vz - uz * vy, ny, ux * vy - uy * vx) || 1);
    if (t.hidden || t.tex || TRIM.has(t.part?.[0] ?? "")) return undefined;
    const s = skins[skinOf(names, t.part, t.mat)] as Skin | undefined;
    const m = matOf(a.mats, MATS[t.mat]);
    return (typeof s === "string" ? s : s?.top) ?? m.top ?? m.side;
  });
  const at = (i: number, x: number, y: number, z: number): number => {
    let l = own[i];
    for (const q of zones)
      if (
        x >= q.rect[0] &&
        x < q.rect[2] &&
        z >= q.rect[1] &&
        z < q.rect[3] &&
        y > q.y[0] &&
        y < q.y[1] &&
        q.mats.includes(MATS[tris[i].mat])
      )
        l = q.layer;
    return kind(l);
  };
  // the tops, by place
  // (cells of two metres: some arenas have hundreds of small pieces in four)
  const C = 2,
    grid = new Map<number, number[]>(),
    cell = (v: number) => Math.floor(v / C) + 4096;
  tris.forEach((t, i) => {
    if (up[i] < 0.5 || !own[i]) return;
    for (let x = cell(Math.min(t.a.x, t.b.x, t.c.x)); x <= cell(Math.max(t.a.x, t.b.x, t.c.x)); x++)
      for (let z = cell(Math.min(t.a.z, t.b.z, t.c.z)); z <= cell(Math.max(t.a.z, t.b.z, t.c.z)); z++) {
        const k = x * 8192 + z,
          g = grid.get(k);
        if (g) g.push(i);
        else grid.set(k, [i]);
      }
  });
  const low = tris.map((t) => Math.min(t.a.y, t.b.y, t.c.y)),
    tall = tris.map((t) => Math.max(t.a.y, t.b.y, t.c.y));
  /** What the top at a place is (the highest within reach of y); -1: there is none. */
  const top = (x: number, y: number, z: number, tol = 0.15): number => {
    let best = -1e9,
      k = -1;
    const here = grid.get(cell(x) * 8192 + cell(z));
    if (!here) return k;
    for (let c = 0; c < here.length; c++) {
      const i = here[c];
      if (low[i] > y + tol || tall[i] < y - tol) continue;
      const t = tris[i];
      const det = (t.b.x - t.a.x) * (t.c.z - t.a.z) - (t.c.x - t.a.x) * (t.b.z - t.a.z);
      if (Math.abs(det) < 1e-9) continue;
      const u = ((x - t.a.x) * (t.c.z - t.a.z) - (t.c.x - t.a.x) * (z - t.a.z)) / det,
        v = ((t.b.x - t.a.x) * (z - t.a.z) - (x - t.a.x) * (t.b.z - t.a.z)) / det;
      if (u < -1e-6 || v < -1e-6 || u + v > 1 + 1e-6) continue;
      const h = t.a.y + u * (t.b.y - t.a.y) + v * (t.c.y - t.a.y);
      if (Math.abs(h - y) > tol || h <= best) continue;
      best = h;
      k = at(i, x, y, z);
    }
    return k;
  };

  const x0 = -size / 2 - 4,
    M = (size + 8) / N,
    R = rule.edge ? 2 : 6;
  const dist = [new Float32Array(N * N).fill(1e9), new Float32Array(N * N).fill(1e9)],
    side = [new Float32Array(N * N), new Float32Array(N * N)],
    turn = [new Float32Array(N * N), new Float32Array(N * N)];
  const near = new Float32Array(N * N).fill(1e9),
    high = new Float32Array(N * N),
    soft = new Uint8Array(N * N);
  /** A piece of a meeting p -> q; (ox, oz) points into what lies over. */
  const add = (c: 0 | 1, p: P, q: P, ox: number, oz: number, natural: boolean) => {
    const dx = q.x - p.x,
      dz = q.z - p.z,
      l2 = dx * dx + dz * dz;
    if (l2 < 1e-8) return;
    const lo = (v: number, w: number) => Math.max(0, Math.floor((Math.min(v, w) - R - x0) / M)),
      hi = (v: number, w: number) => Math.min(N - 1, Math.ceil((Math.max(v, w) + R - x0) / M));
    for (let j = lo(p.z, q.z); j <= hi(p.z, q.z); j++)
      for (let i = lo(p.x, q.x); i <= hi(p.x, q.x); i++) {
        const x = x0 + (i + 0.5) * M - p.x,
          z = x0 + (j + 0.5) * M - p.z;
        const f = Math.min(1, Math.max(0, (x * dx + z * dz) / l2));
        const d = Math.hypot(x - dx * f, z - dz * f);
        if (d > R) continue;
        const o = j * N + i,
          s = x * ox + z * oz;
        // (round a corner two pieces are equally near: the one that faces the place more squarely knows the side)
        if (d < dist[c][o] - 1e-3 || (d < dist[c][o] + 1e-3 && Math.abs(s) > turn[c][o])) {
          dist[c][o] = d;
          side[c][o] = s >= 0 ? 1 : -1;
          turn[c][o] = Math.abs(s);
          if (c === 0) soft[o] = natural ? 255 : 0;
        }
        if (d < near[o]) ((near[o] = d), (high[o] = p.y + (q.y - p.y) * f));
      }
  };
  /** Along p -> q in steps, (ox, oz) out of the face `mine` is of: a piece wherever the kinds differ. */
  const walk = (p: P, q: P, ox: number, oz: number, mine: (x: number, y: number, z: number) => number) => {
    const n = Math.max(1, Math.ceil(Math.hypot(q.x - p.x, q.z - p.z) / 1));
    const pt = (f: number): P => ({ x: p.x + (q.x - p.x) * f, y: p.y + (q.y - p.y) * f, z: p.z + (q.z - p.z) * f });
    for (let i = 0; i < n; i++) {
      const c = pt((i + 0.5) / n);
      const k = mine(c.x - ox * 0.04, c.y, c.z - oz * 0.04);
      if (!k) continue;
      const b = top(c.x + ox * 0.04, c.y, c.z + oz * 0.04);
      if (b <= 0 || b === k) continue;
      // (the bed runs on under the bank: a line nobody sees)
      if (top(c.x - ox * 0.04, c.y + 1.05, c.z - oz * 0.04, 1) >= 0) continue;
      if (top(c.x + ox * 0.04, c.y + 1.17, c.z + oz * 0.04, 1) >= 0) continue;
      const u = pt(i / n),
        v = pt((i + 1) / n);
      const under = k === 1 ? own1(c.x - ox * 0.04, c.y, c.z - oz * 0.04) : own1(c.x + ox * 0.04, c.y, c.z + oz * 0.04);
      if ((k === 1) !== (b === 1)) add(0, u, v, k === 1 ? ox : -ox, k === 1 ? oz : -oz, under);
      if ((k === 3) !== (b === 3)) add(1, u, v, k === 3 ? -ox : ox, k === 3 ? -oz : oz, true);
    }
  };
  /** Whether the top there is the natural one of `under`. */
  const own1 = (x: number, y: number, z: number): boolean => {
    if (!rule.natural) return false;
    for (const i of grid.get(cell(x) * 8192 + cell(z)) ?? []) {
      if (own[i] !== rule.natural) continue;
      const t = tris[i];
      const s = (p: P, q: P) => (q.x - p.x) * (z - p.z) - (q.z - p.z) * (x - p.x);
      const e = [s(t.a, t.b), s(t.b, t.c), s(t.c, t.a)];
      if ((e.every((v) => v >= 0) || e.every((v) => v <= 0)) && Math.abs(t.a.y - y) < 0.5) return true;
    }
    return false;
  };
  tris.forEach((t, i) => {
    if (!own[i] && !(rule.feet && !t.hidden && !t.tex)) return;
    const v = [t.a, t.b, t.c];
    if (up[i] >= 0.5) {
      const zoned = zones.length > 0;
      if (!zoned && !kind(own[i])) return;
      for (let e = 0; e < 3; e++) {
        const p = v[e],
          q = v[(e + 1) % 3],
          r = v[(e + 2) % 3];
        const dx = q.x - p.x,
          dz = q.z - p.z,
          l = Math.hypot(dx, dz);
        if (l < 1e-3) continue;
        const s = Math.sign((r.x - p.x) * dz - (r.z - p.z) * dx) || 1;
        walk(p, q, (-dz / l) * s, (dx / l) * s, (x, y, z) => at(i, x, y, z));
      }
    } else if (rule.feet && Math.abs(up[i]) < 0.5) {
      const lo = Math.min(t.a.y, t.b.y, t.c.y),
        f = v.filter((p) => p.y < lo + 0.02);
      // (a floor slab's own sides, sunk in the ground, are no wall)
      if (f.length !== 2 || tall[i] < Math.max(lo, 0) + 0.25) return;
      const [p, q] = f,
        l = Math.hypot(q.x - p.x, q.z - p.z);
      if (l < 0.05) return;
      // (away from the wall, whichever side its ground is on)
      for (const s of [-1, 1]) {
        const ox = (-(q.z - p.z) / l) * s,
          oz = ((q.x - p.x) / l) * s;
        const m = { x: (p.x + q.x) / 2, z: (p.z + q.z) / 2 };
        if (top(m.x + ox * 0.06, Math.max(lo, 0), m.z + oz * 0.06, 0.3) === 2) {
          const g = (a: P): P => ({ x: a.x, y: Math.max(a.y, 0), z: a.z });
          add(0, g(p), g(q), ox, oz, false);
        }
      }
    }
  });
  // the paving plan's own edges, which run across faces
  for (const z of zones) {
    if (!kind(z.layer)) continue;
    const y = Math.max(z.y[0], Math.min(z.y[1], 0)),
      [ax, az, bx, bz] = z.rect;
    const m = (x: number, h: number, w: number) => Math.max(0, top(x, h, w, 0.5));
    walk({ x: ax, y, z: az }, { x: bx, y, z: az }, 0, -1, m);
    walk({ x: ax, y, z: bz }, { x: bx, y, z: bz }, 0, 1, m);
    walk({ x: ax, y, z: az }, { x: ax, y, z: bz }, -1, 0, m);
    walk({ x: bx, y, z: az }, { x: bx, y, z: bz }, 1, 0, m);
  }

  const data = new Uint8Array(N * N * 4);
  for (const c of [0, 1] as const) {
    // (places out of reach take the side of what is next to them, or the map would swing through zero there)
    const s = side[c],
      queue: number[] = [];
    for (let o = 0; o < N * N; o++) if (s[o]) queue.push(o);
    for (let h = 0; h < queue.length; h++) {
      const o = queue[h],
        i = o % N;
      for (const w of [i > 0 ? o - 1 : -1, i < N - 1 ? o + 1 : -1, o - N, o + N])
        if (w >= 0 && w < N * N && !s[w]) ((s[w] = s[o]), queue.push(w));
    }
    for (let o = 0; o < N * N; o++)
      data[o * 4 + c] = Math.round((((s[o] || -1) * Math.min(dist[c][o], R)) / R) * 127.5 + 127.5);
  }
  for (let o = 0; o < N * N; o++) {
    data[o * 4 + 2] = Math.round(Math.min(1, Math.max(0, (high[o] - SEAM_Y[0]) / SEAM_Y[1])) * 255);
    data[o * 4 + 3] = soft[o];
  }
  if (rule.baked) return bakeSeams(data, rule, x0, size + 8, R);
  return { data, n: N, x0, k: 1 / (size + 8), reach: R };
}

/** Smooth noise 0..1 with a cell of one. */
function soft(x: number, z: number, seed: number): number {
  const xi = Math.floor(x),
    zi = Math.floor(z);
  const at = (i: number, j: number) => {
    let h = Math.imul(i, 374761393) ^ Math.imul(j, 668265263) ^ Math.imul(seed, 1274126177);
    h = Math.imul(h ^ (h >>> 13), 1103515245);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  };
  const u = x - xi,
    v = z - zi,
    p = u * u * (3 - 2 * u),
    q = v * v * (3 - 2 * v);
  const a = at(xi, zi) * (1 - p) + at(xi + 1, zi) * p,
    b = at(xi, zi + 1) * (1 - p) + at(xi + 1, zi + 1) * p;
  return a * (1 - q) + b * q;
}

/** The shader's reading of the map (arenaView.ts HAS_SEAM: shift, noise, streaks along the wind, softness), done once at twice
 * the map's fineness: the edges are half a metre soft and more, so a quarter of a metre is fine enough. */
function bakeSeams(d: Uint8Array, rule: SeamRule, x0: number, w: number, reach: number): SeamMap {
  const n = N * 2,
    out = new Uint8Array(n * n * 4);
  const [shift, big, small, edge, streak] = rule.o ?? [0, 0, 0, 1, 0];
  const step = (a: number, b: number, x: number) => {
    const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
  };
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const o = (j * n + i) * 4,
        near = ((j >> 1) * N + (i >> 1)) * 4;
      const fx = Math.min(N - 1.001, Math.max(0, i / 2 - 0.25)),
        fz = Math.min(N - 1.001, Math.max(0, j / 2 - 0.25));
      const ix = Math.floor(fx),
        iz = Math.floor(fz),
        u = fx - ix,
        v = fz - iz,
        k = (iz * N + ix) * 4;
      const r = (d[k] * (1 - u) + d[k + 4] * u) * (1 - v) + (d[k + N * 4] * (1 - u) + d[k + N * 4 + 4] * u) * v;
      const m = (r / 127.5 - 1) * reach;
      out[o + 3] = d[near + 3];
      if (Math.abs(m) > reach * 0.97) {
        out[o] = m > 0 ? 255 : 0;
        out[o + 2] = 255;
        continue;
      }
      const x = x0 + ((i + 0.5) / n) * w,
        z = x0 + ((j + 0.5) / n) * w;
      const slow = soft(x / 4.3, z / 4.3, 1) * 0.6 + soft(x / 9, z / 9, 2) * 0.4 - 0.5;
      const fine = soft(x / 0.9, z / 0.9, 3) - 0.5;
      const blown = soft(x / 6.5, z / 0.85, 4) * 0.6 + soft(x / 2.6, z / 0.5, 5) * 0.4 - 0.5;
      // (over something built only its own side is asked for, and which side that is the map does not always know: it may
      // stand over other ground)
      const at =
        (d[near + 3] < 128 ? -Math.abs(m) : m) +
        shift +
        slow * big +
        fine * small +
        blown * streak +
        (d[near + 3] < 128 ? (rule.built ?? 0) : 0);
      out[o] = Math.round(step(-edge, edge, at) * 255);
      out[o + 1] = Math.round(step(-5.5, 0.5, m + slow * 2.5 - 1) * 255);
      out[o + 2] = d[near + 2];
    }
  return { data: out, n, baked: true, x0, k: 1 / w, reach };
}
