// Prop hitboxes vs what is drawn (pure TS: tools/hitbox.ts runs it in node, tools/hitboxview.ts in the page).
// pieces(): the set pieces of an arena, i.e. prims tagged with a prop name (Prim.tag, src/sim/arenas/kit.ts named())
// and every ghost, joined where their bounds touch (a crate pile and its ghost are one piece). measure(): rays at the
// piece from 17 directions (8 level, 8 from 40 degrees above, straight down) on a fine grid, against its collision
// faces and its drawn faces separately: where a ray hits collision first, `over` = how far that point is from the
// nearest drawn surface (the air a car or a shot stops on); where it hits a drawn face first, `pen` = how far that
// point is from the nearest collision (how deep a car sinks into something it can see before it stops; Infinity
// when the piece has no collision at all there). Glow sheets (water, lamp lenses, screens) and pickup plinths don't
// count as solid.
import { buildArena, Mat, type ArenaDef, type Prim, type Tri } from "../src/sim/arena.ts";
import * as K from "../src/sim/arenas/kit.ts";
import * as P from "../src/sim/arenas/props.ts";
import { arch } from "../src/sim/arenas/dungeonStone.ts";
import * as Y from "../src/sim/arenas/tundraYard.ts";

type V = { x: number; y: number; z: number };

export interface Piece {
  name: string;
  prims: number[];
  /** Collision faces (solid and ghost prims). */
  col: Tri[];
  /** Ghost faces only (the proxies). */
  ghost: Tri[];
  /** Drawn faces that count as solid. */
  vis: Tri[];
  lo: V;
  hi: V;
}

export interface Report {
  name: string;
  at: V;
  size: V;
  /** Worst / 95th percentile air between a collision hit and the drawn surface (m). */
  over: number;
  over95: number;
  overAt: V | null;
  /** Worst / 95th percentile depth into a drawn surface before collision (m; Infinity: drawn with no collision). */
  pen: number;
  pen95: number;
  penAt: V | null;
  /** Worst depth within 2.5 m of the piece's foot (what a car on its wheels can sink into). */
  penLow: number;
  penLowAt: V | null;
  rays: number;
  colTris: number;
  ghostTris: number;
}

export function primTris(def: ArenaDef, p: Prim): Tri[] {
  return buildArena({ ...def, prims: [{ ...p, deco: false }] }).tris;
}

function bounds(t: Tri[]): [V, V] {
  const lo = { x: Infinity, y: Infinity, z: Infinity },
    hi = { x: -Infinity, y: -Infinity, z: -Infinity };
  for (const tr of t)
    for (const v of [tr.a, tr.b, tr.c]) {
      lo.x = Math.min(lo.x, v.x);
      lo.y = Math.min(lo.y, v.y);
      lo.z = Math.min(lo.z, v.z);
      hi.x = Math.max(hi.x, v.x);
      hi.y = Math.max(hi.y, v.y);
      hi.z = Math.max(hi.z, v.z);
    }
  return [lo, hi];
}

const solidVis = (p: Prim) => !p.ghost && p.tag !== "plinth" && !(p.deco && p.mat === Mat.Glow);

/** The set pieces of an arena (tagged prims and ghosts, grouped by touching bounds). */
export function pieces(def: ArenaDef, only?: (p: Prim) => boolean): Piece[] {
  const idx: number[] = [];
  const tris: Tri[][] = [];
  const box: [V, V][] = [];
  def.prims.forEach((p, i) => {
    // (an avalanche's snow is drawn by src/view/slideView.ts, and lies under the ground between two of them)
    if (p.mover?.startsWith("slide")) return;
    if (p.fixture || !(p.tag || p.ghost) || (only && !only(p))) return;
    const t = primTris(def, p);
    if (!t.length) return;
    const [lo, hi] = bounds(t);
    idx.push(i);
    tris.push(t);
    box.push([lo, hi]);
  });
  const n = idx.length;
  const parent = Array.from({ length: n }, (_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const e = 0.35;
  const order = Array.from({ length: n }, (_, i) => i).sort((a, b) => box[a][0].x - box[b][0].x);
  for (let a = 0; a < n; a++) {
    const i = order[a];
    for (let b = a + 1; b < n; b++) {
      const j = order[b];
      if (box[j][0].x > box[i][1].x + e) break;
      const [l1, h1] = box[i],
        [l2, h2] = box[j];
      if (l2.y > h1.y + e || l1.y > h2.y + e || l2.z > h1.z + e || l1.z > h2.z + e) continue;
      parent[find(i)] = find(j);
    }
  }
  const groups = new Map<number, number[]>();
  // an untagged ghost (a proxy written inline in battle.ts) also owns the untagged drawn prims inside its bounds
  const free: { i: number; t: Tri[]; lo: V; hi: V }[] = [];
  def.prims.forEach((p, i) => {
    if (p.fixture || p.tag || p.ghost || (only && !only(p))) return;
    const t = primTris(def, p);
    const [lo, hi] = bounds(t);
    if (t.length) free.push({ i, t, lo, hi });
  });
  for (let k = 0; k < n; k++) {
    const p = def.prims[idx[k]];
    if (p.tag || !p.ghost) continue;
    const [lo, hi] = box[k];
    const m = Math.max(1, 0.2 * Math.max(hi.x - lo.x, hi.z - lo.z));
    for (const f of free)
      if (
        f.lo.x >= lo.x - m &&
        f.hi.x <= hi.x + m &&
        f.lo.z >= lo.z - m &&
        f.hi.z <= hi.z + m &&
        f.lo.y >= lo.y - m &&
        f.hi.y <= hi.y + m
      ) {
        idx.push(f.i);
        tris.push(f.t);
        box.push([f.lo, f.hi]);
        parent.push(parent.length);
        parent[find(parent.length - 1)] = find(k);
      }
  }
  for (let i = 0; i < parent.length; i++) {
    const r = find(i);
    if (!groups.has(r)) groups.set(r, []);
    groups.get(r)!.push(i);
  }
  const out: Piece[] = [];
  for (const g of groups.values()) {
    const names = new Set<string>();
    let loose = false;
    const pc: Piece = {
      name: "",
      prims: [],
      col: [],
      ghost: [],
      vis: [],
      lo: { x: Infinity, y: Infinity, z: Infinity },
      hi: { x: -Infinity, y: -Infinity, z: -Infinity },
    };
    for (const k of g) {
      const p = def.prims[idx[k]];
      if (p.tag) names.add(p.tag);
      else loose = true;
      pc.prims.push(idx[k]);
      if (!p.deco) pc.col.push(...tris[k]);
      if (p.ghost) pc.ghost.push(...tris[k]);
      if (solidVis(p)) pc.vis.push(...tris[k]);
      for (const ax of ["x", "y", "z"] as const) {
        pc.lo[ax] = Math.min(pc.lo[ax], box[k][0][ax]);
        pc.hi[ax] = Math.max(pc.hi[ax], box[k][1][ax]);
      }
    }
    pc.name = [...names].sort().join(" + ") + (loose ? (names.size ? " + ghost" : "ghost") : "");
    if (pc.col.length || pc.vis.length) out.push(pc);
  }
  return out;
}

// ── geometry ──

const ckey = (x: number, y: number, z: number) => ((x + 4096) * 8192 + (y + 4096)) * 8192 + (z + 4096);

export class TriSet {
  readonly n: number;
  readonly v: Float64Array;
  private grid = new Map<number, number[]>();
  private seen: Uint32Array;
  private no = 0;
  constructor(
    tris: Tri[],
    readonly cell = 0.5,
  ) {
    this.n = tris.length;
    this.v = new Float64Array(this.n * 9);
    this.seen = new Uint32Array(this.n);
    tris.forEach((t, i) => {
      [t.a, t.b, t.c].forEach((p, k) => this.v.set([p.x, p.y, p.z], i * 9 + k * 3));
      const lo = [0, 1, 2].map((a) => Math.min(this.v[i * 9 + a], this.v[i * 9 + 3 + a], this.v[i * 9 + 6 + a]));
      const hi = [0, 1, 2].map((a) => Math.max(this.v[i * 9 + a], this.v[i * 9 + 3 + a], this.v[i * 9 + 6 + a]));
      const c0 = lo.map((x) => Math.floor(x / cell)),
        c1 = hi.map((x) => Math.floor(x / cell));
      for (let x = c0[0]; x <= c1[0]; x++)
        for (let y = c0[1]; y <= c1[1]; y++)
          for (let z = c0[2]; z <= c1[2]; z++) {
            const key = ckey(x, y, z);
            let l = this.grid.get(key);
            if (!l) this.grid.set(key, (l = []));
            l.push(i);
          }
    });
  }
  /** Distance from p to the nearest face (searching up to `cap` m; cap when none is nearer). */
  dist(p: V, cap = 4): number {
    if (!this.n) return Infinity;
    const c = this.cell;
    const cx = Math.floor(p.x / c),
      cy = Math.floor(p.y / c),
      cz = Math.floor(p.z / c);
    let best = Infinity;
    const stamp = ++this.no;
    const rings = Math.ceil(cap / c);
    for (let r = 0; r <= rings; r++) {
      for (let x = cx - r; x <= cx + r; x++)
        for (let y = cy - r; y <= cy + r; y++)
          for (let z = cz - r; z <= cz + r; z++) {
            if (Math.max(Math.abs(x - cx), Math.abs(y - cy), Math.abs(z - cz)) !== r) continue;
            const l = this.grid.get(ckey(x, y, z));
            if (!l) continue;
            for (const i of l) {
              if (this.seen[i] === stamp) continue;
              this.seen[i] = stamp;
              const d = pointTri(p, this.v, i);
              if (d < best) best = d;
            }
          }
      if (best <= r * c) break;
    }
    return Math.min(best, cap);
  }
}

function pointTri(p: V, v: Float64Array, i: number): number {
  const o = i * 9;
  const ax = v[o],
    ay = v[o + 1],
    az = v[o + 2];
  const abx = v[o + 3] - ax,
    aby = v[o + 4] - ay,
    abz = v[o + 5] - az;
  const acx = v[o + 6] - ax,
    acy = v[o + 7] - ay,
    acz = v[o + 8] - az;
  const apx = p.x - ax,
    apy = p.y - ay,
    apz = p.z - az;
  const d1 = abx * apx + aby * apy + abz * apz,
    d2 = acx * apx + acy * apy + acz * apz;
  const q = (s: number, t: number) =>
    Math.hypot(apx - abx * s - acx * t, apy - aby * s - acy * t, apz - abz * s - acz * t);
  if (d1 <= 0 && d2 <= 0) return q(0, 0);
  const bpx = p.x - v[o + 3],
    bpy = p.y - v[o + 4],
    bpz = p.z - v[o + 5];
  const d3 = abx * bpx + aby * bpy + abz * bpz,
    d4 = acx * bpx + acy * bpy + acz * bpz;
  if (d3 >= 0 && d4 <= d3) return q(1, 0);
  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) return q(d1 / (d1 - d3), 0);
  const cpx = p.x - v[o + 6],
    cpy = p.y - v[o + 7],
    cpz = p.z - v[o + 8];
  const d5 = abx * cpx + aby * cpy + abz * cpz,
    d6 = acx * cpx + acy * cpy + acz * cpz;
  if (d6 >= 0 && d5 <= d6) return q(0, 1);
  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) return q(0, d2 / (d2 - d6));
  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) {
    const w = (d4 - d3) / (d4 - d3 + (d5 - d6));
    return q(1 - w, w);
  }
  const den = 1 / (va + vb + vc);
  return q(vb * den, vc * den);
}

/** Two-sided ray vs triangle i: t or -1. */
function rayTri(o: V, d: V, v: Float64Array, i: number): number {
  const k = i * 9;
  const e1x = v[k + 3] - v[k],
    e1y = v[k + 4] - v[k + 1],
    e1z = v[k + 5] - v[k + 2];
  const e2x = v[k + 6] - v[k],
    e2y = v[k + 7] - v[k + 1],
    e2z = v[k + 8] - v[k + 2];
  const px = d.y * e2z - d.z * e2y,
    py = d.z * e2x - d.x * e2z,
    pz = d.x * e2y - d.y * e2x;
  const det = e1x * px + e1y * py + e1z * pz;
  if (Math.abs(det) < 1e-12) return -1;
  const inv = 1 / det;
  const sx = o.x - v[k],
    sy = o.y - v[k + 1],
    sz = o.z - v[k + 2];
  const u = (sx * px + sy * py + sz * pz) * inv;
  if (u < 0 || u > 1) return -1;
  const qx = sy * e1z - sz * e1y,
    qy = sz * e1x - sx * e1z,
    qz = sx * e1y - sy * e1x;
  const w = (d.x * qx + d.y * qy + d.z * qz) * inv;
  if (w < 0 || u + w > 1) return -1;
  const t = (e2x * qx + e2y * qy + e2z * qz) * inv;
  return t > 0 ? t : -1;
}

/** Faces binned on a grid in the plane across a ray direction (u, v): each ray only tests its own bin. */
class Binned {
  private bins = new Map<number, number[]>();
  constructor(
    readonly s: TriSet,
    readonly u: V,
    readonly w: V,
    readonly cell: number,
  ) {
    for (let i = 0; i < s.n; i++) {
      let lu = Infinity,
        hu = -Infinity,
        lv = Infinity,
        hv = -Infinity;
      for (let k = 0; k < 3; k++) {
        const x = s.v[i * 9 + k * 3],
          y = s.v[i * 9 + k * 3 + 1],
          z = s.v[i * 9 + k * 3 + 2];
        const pu = x * u.x + y * u.y + z * u.z,
          pv = x * w.x + y * w.y + z * w.z;
        lu = Math.min(lu, pu);
        hu = Math.max(hu, pu);
        lv = Math.min(lv, pv);
        hv = Math.max(hv, pv);
      }
      for (let a = Math.floor(lu / cell); a <= Math.floor(hu / cell); a++)
        for (let b = Math.floor(lv / cell); b <= Math.floor(hv / cell); b++) {
          const key = (a + 1e6) * 4e6 + b;
          let l = this.bins.get(key);
          if (!l) this.bins.set(key, (l = []));
          l.push(i);
        }
    }
  }
  cast(o: V, d: V): number {
    const pu = o.x * this.u.x + o.y * this.u.y + o.z * this.u.z,
      pv = o.x * this.w.x + o.y * this.w.y + o.z * this.w.z;
    const l = this.bins.get((Math.floor(pu / this.cell) + 1e6) * 4e6 + Math.floor(pv / this.cell));
    let best = Infinity;
    if (l)
      for (const i of l) {
        const t = rayTri(o, d, this.s.v, i);
        if (t > 0 && t < best) best = t;
      }
    return best;
  }
}

const norm = (a: V): V => {
  const l = Math.hypot(a.x, a.y, a.z) || 1;
  return { x: a.x / l, y: a.y / l, z: a.z / l };
};
const cross = (a: V, b: V): V => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x });

/** Ray directions: 8 level, 8 from 40 degrees above, straight down. */
export const DIRS: V[] = [
  ...Array.from({ length: 8 }, (_, i) => ({ x: Math.cos((i * Math.PI) / 4), y: 0, z: Math.sin((i * Math.PI) / 4) })),
  ...Array.from({ length: 8 }, (_, i) =>
    norm({
      x: Math.cos(((i + 0.5) * Math.PI) / 4),
      y: -Math.tan((40 * Math.PI) / 180),
      z: Math.sin(((i + 0.5) * Math.PI) / 4),
    }),
  ),
  { x: 0, y: -1, z: 0 },
];

const pct = (a: number[], q: number) => {
  if (!a.length) return 0;
  const s = a.slice().sort((x, y) => x - y);
  return s[Math.min(s.length - 1, Math.floor(q * s.length))];
};

/** Rays at a piece: air over its drawn surface where collision stops you, depth into it where it doesn't. */
export function measure(pc: Piece, maxRays = 90): Report {
  const C = new TriSet(pc.col),
    Vs = new TriSet(pc.vis);
  const size = { x: pc.hi.x - pc.lo.x, y: pc.hi.y - pc.lo.y, z: pc.hi.z - pc.lo.z };
  const ctr = { x: (pc.lo.x + pc.hi.x) / 2, y: (pc.lo.y + pc.hi.y) / 2, z: (pc.lo.z + pc.hi.z) / 2 };
  const R = Math.hypot(size.x, size.y, size.z) / 2 + 1;
  const overs: number[] = [],
    pens: number[] = [];
  let over = 0,
    pen = 0,
    overAt: V | null = null,
    penAt: V | null = null,
    penLow = 0,
    penLowAt: V | null = null,
    rays = 0;
  for (const d of DIRS) {
    const up = Math.abs(d.y) > 0.9 ? { x: 1, y: 0, z: 0 } : { x: 0, y: 1, z: 0 };
    const u = norm(cross(d, up)),
      w = cross(u, d);
    // extent of the piece across the ray
    let lu = Infinity,
      hu = -Infinity,
      lw = Infinity,
      hw = -Infinity;
    for (const x of [pc.lo.x, pc.hi.x])
      for (const y of [pc.lo.y, pc.hi.y])
        for (const z of [pc.lo.z, pc.hi.z]) {
          const a = (x - ctr.x) * u.x + (y - ctr.y) * u.y + (z - ctr.z) * u.z,
            b = (x - ctr.x) * w.x + (y - ctr.y) * w.y + (z - ctr.z) * w.z;
          lu = Math.min(lu, a);
          hu = Math.max(hu, a);
          lw = Math.min(lw, b);
          hw = Math.max(hw, b);
        }
    const res = Math.max(0.05, Math.max(hu - lu, hw - lw) / maxRays);
    const bc = new Binned(C, u, w, res),
      bv = new Binned(Vs, u, w, res);
    for (let a = lu + res / 2; a < hu; a += res)
      for (let b = lw + res / 2; b < hw; b += res) {
        const o = {
          x: ctr.x - d.x * R + u.x * a + w.x * b,
          y: ctr.y - d.y * R + u.y * a + w.y * b,
          z: ctr.z - d.z * R + u.z * a + w.z * b,
        };
        // the bins are in absolute (u, w): o's projection is the ray's
        const tc = bc.cast(o, d),
          tv = bv.cast(o, d);
        if (tc === Infinity && tv === Infinity) continue;
        rays++;
        if (tc <= tv) {
          const p = { x: o.x + d.x * tc, y: o.y + d.y * tc, z: o.z + d.z * tc };
          // the drawn face just behind along the ray bounds the gap: only search when it could matter
          const g = tv - tc < 0.04 ? tv - tc : Vs.dist(p);
          overs.push(g);
          if (g > over) ((over = g), (overAt = p));
        } else {
          const p = { x: o.x + d.x * tv, y: o.y + d.y * tv, z: o.z + d.z * tv };
          const g = tc - tv < 0.04 ? tc - tv : C.dist(p);
          pens.push(g);
          if (g > pen) ((pen = g), (penAt = p));
          if (p.y < pc.lo.y + 2.5 && g > penLow) ((penLow = g), (penLowAt = p));
        }
      }
  }
  return {
    name: pc.name,
    at: ctr,
    size,
    over,
    over95: pct(overs, 0.95),
    overAt,
    pen,
    pen95: pct(pens, 0.95),
    penAt,
    penLow,
    penLowAt,
    rays,
    colTris: pc.col.length,
    ghostTris: pc.ghost.length,
  };
}

/** Every prop type as the arenas use it. */
export const catalog = (): Record<string, Prim[]> => ({
  container: P.container("#c8402c"),
  crates: P.crates(6, 3, 7),
  "tyre stack": P.tyreStack(4, 1.1),
  "tyre wall": P.tyreWall(16, 3),
  "crashed car": P.crashedCar(0),
  "crashed car side": P.crashedCar(0, 90),
  "crashed car roof": P.crashedCar(1, 180),
  "crashed estate": P.crashedCar(1),
  planter: P.planter(),
  crane: P.towerCrane(22, 24),
  "leaning container": P.container("#c8402c", 12.2, [-25, 0]),
  jersey: P.jersey([K.P(0, 0, 0), K.P(0, 0, 12), K.P(6, 0, 18)], 1.1),
  "cooling tower": P.coolingTower(11, 30),
  tank: P.tank(3.2, 6),
  dome: P.dome(6.5, 1.5, 24),
  fountain: P.fountain(5),
  statue: P.statue(10),
  scaffold: P.scaffold(16, 16, 6),
  arch: arch(10, 6, 3, 2.4),
  "broken arch": arch(10, 6, 3, 2.4, true),
  "ruined column": P.ruinedColumn(1.6, 7, 3),
  "fallen drum": P.fallenDrum(1.5, 6),
  "ice spires": P.iceSpires(6, 5, 7, 3),
  snowcat: Y.snowcat(),
  sledge: Y.sledge(),
  "fuel tank": Y.fuelTank(),
  pine: P.pine(9),
  "lamp post": P.lampPost(8, 1.8),
  "billboard tower": P.billboardTower(10, 16, 6),
  jet: P.jet(),
  "tanker truck": P.tankerTruck(),
  column: K.column(0, 0, 1.4, 6.8),
  railing: K.railing(
    [
      [0, 0],
      [12, 0],
      [12, 8],
    ],
    0,
  ),
});
