// Edge markers: small lamps along the open edges you can drive off (docs/handoff/dim.md), as car parks, quays and ramps
// have them: amber where there is floor below, red where there is none. Found once per arena from the collision faces: a
// top's edge with a drivable floor behind it, nothing beyond it for 2 m down and no kerb or rail on it; the pieces of an
// edge are joined first, so the lamps along it are evenly spaced. Which model stands where: flush studs on slopes (driven
// over), kerb markers on level edges, hazard beacons over pits and long drops (every other or every third lamp). The
// arenas' own (`fixture` prims, the Plaza's in-ground lights) are drawn with them.
// Drawn per view (as src/view/wheelBatch.ts): each model near and far, and one draw for all pools and halos.
import * as THREE from "three";
import { wear } from "./wear.ts";
import { Mat, type Arena } from "../sim/arena.ts";
import { arenaGeo } from "./arenaPrep.ts";
import { Surface } from "../sim/collide.ts";
import { navFor } from "../sim/nav.ts";
import type { DayState } from "./day/state.ts";
import { glowMaterial, glowShape, KINDS, LAMP, lampMaterial, lampShapes, STRIDE } from "./edgeLamps.ts";
import type { LampKind, LampUniforms } from "./edgeLamps.ts";
import { blockersIn, ownKeys, type KeyLight } from "./gfx/keys.ts";
import type { Lightmap } from "./lightmap.ts";
import { plazaMarks } from "./plazaDress.ts";
import type { Theme } from "./themes.ts";

const STEP = 5;
const DOWN = { x: 0, y: -1, z: 0 };
const UP = { x: 0, y: 1, z: 0 };
type V3 = [number, number, number];

export interface Spot {
  kind: LampKind;
  p: V3;
  up: V3;
  out: V3;
  /** From the foot to where the surface ends (negative: it ends as near on the other side), and down to the floor. */
  edge: number;
  drop: number;
  color: THREE.Color;
  pulse: boolean;
  /** Lit by day too. */
  always?: boolean;
  size: number;
  /** Its pool's reach (0: none). */
  pool: number;
}
const AMBER = new THREE.Color(1, 0.33, 0.022),
  RED = new THREE.Color(1, 0.05, 0.018);

const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (a: V3): V3 => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

interface Edge {
  a: V3;
  b: V3;
  /** Along it, out over it, and the face's normal. */
  d: V3;
  out: V3;
  n: V3;
  len: number;
  used: boolean;
}

/** The outer edges of the tops, joined end to end where they run on. */
function runs(arena: Arena): Edge[][] {
  const at = (p: V3) => p.map((v) => Math.round(v * 50)).join();
  const all = new Map<string, Edge | null>();
  for (const t of arena.col) {
    if (t.surface === Surface.Pad) continue;
    const P = [t.a, t.b, t.c].map((q): V3 => [q.x, q.y, q.z]);
    const u = sub(P[1], P[0]),
      v = sub(P[2], P[0]);
    const n = unit([u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]);
    if (n[1] < 0.8) continue;
    for (let e = 0; e < 3; e++) {
      const a = P[e],
        b = P[(e + 1) % 3],
        r = sub(P[(e + 2) % 3], a);
      const len = Math.hypot(b[0] - a[0], b[2] - a[2]);
      if (len < 0.05) continue;
      const key = [at(a), at(b)].sort().join("|");
      // (between two faces: no edge)
      if (all.has(key)) {
        all.set(key, null);
        continue;
      }
      const d = unit(sub(b, a));
      let out: V3 = [d[1] * n[2] - d[2] * n[1], d[2] * n[0] - d[0] * n[2], d[0] * n[1] - d[1] * n[0]];
      if (dot(out, r) > 0) out = [-out[0], -out[1], -out[2]];
      all.set(key, { a, b, d, out, n, len: Math.hypot(...sub(b, a)), used: false });
    }
  }
  const ends = new Map<string, Edge[]>();
  const edges = [...all.values()].filter((e) => e !== null);
  for (const e of edges)
    for (const p of [e.a, e.b]) {
      const k = at(p);
      ends.set(k, [...(ends.get(k) ?? []), e]);
    }
  const flip = (e: Edge): Edge => ({ ...e, a: e.b, b: e.a, d: [-e.d[0], -e.d[1], -e.d[2]] });
  /** The edge that carries on from the end of `e`. */
  const next = (e: Edge): Edge | null => {
    let best: Edge | null = null,
      most = 0.9;
    for (const o of ends.get(at(e.b)) ?? []) {
      if (o.used || dot(o.out, e.out) < 0.8 || dot(o.n, e.n) < 0.985) continue;
      const f = at(o.a) === at(e.b) ? o : flip(o),
        c = dot(f.d, e.d);
      if (c > most) ((most = c), (best = o));
    }
    if (!best) return null;
    best.used = true;
    return at(best.a) === at(e.b) ? best : flip(best);
  };
  const out: Edge[][] = [];
  for (const e of edges) {
    if (e.used) continue;
    e.used = true;
    const run = [e];
    for (let k = next(e); k; k = next(k)) run.push(k);
    const back: Edge[] = [];
    for (let k = next(flip(e)); k; k = next(k)) back.push(flip(k));
    out.push([...back.reverse(), ...run]);
  }
  return out;
}

/** The open edges' lamps, on the drawn surface. */
function openEdges(arena: Arena): Spot[] {
  const W = arena.world,
    nav = navFor(W, arena.def.size);
  // (what can be driven to from the spawns: not the roofs over it)
  const open = new Uint8Array(nav.count);
  const todo = arena.def.spawns
    .map((s) => nav.nearest({ x: s.p[0], y: s.p[1], z: s.p[2] }, 1.6, 2))
    .filter((n) => n >= 0);
  for (const n of todo) open[n] = 1;
  for (let n = todo.pop(); n !== undefined; n = todo.pop())
    for (let k = nav.fStart[n]; k < nav.fStart[n + 1]; k++) {
      const m = nav.fTo[k];
      if (!open[m]) ((open[m] = 1), todo.push(m));
    }
  const kill = arena.def.killY;
  // (where the arena has its own on the edge)
  const own = arena.def.prims.flatMap((q) => (q.fixture && !q.fixture.wall && q.t === "box" ? [q.p] : []));
  const found: { p: V3; e: Edge; kind: LampKind; pit: boolean }[] = [];
  for (const run of runs(arena)) {
    const total = run.reduce((s, e) => s + e.len, 0);
    if (total < 2) continue;
    const n = Math.max(1, Math.round(total / STEP));
    let i = 0,
      from = 0;
    for (const e of run) {
      for (; i < n && ((i + 0.5) / n) * total <= from + e.len; i++) {
        const k = ((i + 0.5) / n) * total - from;
        const [x, y, z] = [e.a[0] + e.d[0] * k, e.a[1] + e.d[1] * k, e.a[2] + e.d[2] * k];
        const l = Math.hypot(e.out[0], e.out[2]) || 1,
          ox = e.out[0] / l,
          oz = e.out[2] / l;
        if (found.some((f) => Math.hypot(f.p[0] - x, f.p[2] - z) < 2.2 && Math.abs(f.p[1] - y) < 1.5)) continue;
        if (own.some((q) => Math.hypot(q[0] - x, q[2] - z) < 1.3 && Math.abs(q[1] - y) < 0.6)) continue;
        if (W.raycast({ x: x + ox * 0.6, y: y + 0.5, z: z + oz * 0.6 }, DOWN, 2.5)) continue;
        const inside = { x: x - ox * 2.5, y: y + 1, z: z - oz * 2.5 };
        const node = nav.nearest(inside, 1, 0);
        if (node < 0 || !open[node] || Math.abs(nav.y[node] - y) > 1.6) continue;
        // (a rail, a kerb or a wall on the edge already shows it; something close overhead: not a floor)
        if (W.raycast({ x: inside.x, y: Math.max(y, nav.y[node]) + 0.45, z: inside.z }, { x: ox, y: 0, z: oz }, 3.3))
          continue;
        // (two-sided at the Station: its beams' tops lie inside the hall's floor)
        if (W.raycast({ x: x - ox * 0.4, y: y + 0.1, z: z - oz * 0.4 }, UP, 1.6, !!arena.def.trains)) continue;
        const below = W.raycast({ x: x + ox * 0.6, y, z: z + oz * 0.6 }, DOWN, 80);
        const pit = !below || (kill !== undefined && below.point.y < kill + 1);
        // (a beacon where a floor ends over a shaft or a long way down; not on a wall's or a rail's top, nor all round
        // the outside of the arena)
        const floor = Math.abs(nav.y[node] - y) < 0.6;
        const shaft = pit && kill !== undefined,
          deep = !!below && y - below.point.y > 9;
        const kind =
          e.n[1] < 0.985 ? "stud" : floor && ((shaft && i % 2 === 0) || (deep && i % 3 === 1)) ? "beacon" : "marker";
        found.push({ p: [x, y, z], e, kind, pit });
      }
      from += e.len;
    }
  }
  // the drawn tops by each (from the arena worker's list: in the release build the drawn meshes themselves are only
  // there): a coping or a lip that is only drawn may lie over the edge, and the lamp stands on it
  const { mat, xyz } = arenaGeo(arena.def).floor;
  const near: number[][] = found.map(() => []);
  for (let f = 0; f < mat.length; f++) {
    const o = f * 9;
    const lo = [0, 1, 2].map((k) => Math.min(xyz[o + k], xyz[o + 3 + k], xyz[o + 6 + k])),
      hi = [0, 1, 2].map((k) => Math.max(xyz[o + k], xyz[o + 3 + k], xyz[o + 6 + k]));
    found.forEach(({ p }, i) => {
      if (hi[1] < p[1] - 0.8 || lo[1] > p[1] + 1.4) return;
      if (p[0] > lo[0] - 1.4 && p[0] < hi[0] + 1.4 && p[2] > lo[2] - 1.4 && p[2] < hi[2] + 1.4) near[i].push(o);
    });
  }
  return found.map(({ p, e, kind, pit }, i): Spot => {
    /** The drawn surface at (x, z): height, normal, material; the solid one where nothing is drawn over it. */
    const top = (x: number, z: number) => {
      const y0 = p[1] - (e.n[0] * (x - p[0]) + e.n[2] * (z - p[2])) / e.n[1];
      let y = y0,
        n = e.n,
        m = -1;
      for (const o of near[i]) {
        const ux = xyz[o + 3] - xyz[o],
          uy = xyz[o + 4] - xyz[o + 1],
          uz = xyz[o + 5] - xyz[o + 2],
          vx = xyz[o + 6] - xyz[o],
          vy = xyz[o + 7] - xyz[o + 1],
          vz = xyz[o + 8] - xyz[o + 2];
        const den = ux * vz - vx * uz;
        if (Math.abs(den) < 1e-9) continue;
        const dx = x - xyz[o],
          dz = z - xyz[o + 2];
        const s = (dx * vz - vx * dz) / den,
          t = (ux * dz - dx * uz) / den;
        if (s < 0 || t < 0 || s + t > 1) continue;
        const h = xyz[o + 1] + s * uy + t * vy;
        if (h < y - 1e-4 || h > y0 + 0.8) continue;
        const c = unit([uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx]);
        if (Math.abs(c[1]) < 0.8) continue;
        ((y = h), (n = c[1] < 0 ? [-c[0], -c[1], -c[2]] : c), (m = mat[o / 9]));
      }
      return { y, n, m };
    };
    const L = LAMP[kind];
    let best = { cost: Infinity, inset: 0, y: 0, n: e.n, x: 0, z: 0 };
    // the nearest place to the edge where its whole foot is on one level
    for (const more of [0.04, 0.14, 0.28, 0.45, 0.65]) {
      const inset = L.hz + more;
      const x = p[0] - e.out[0] * inset,
        z = p[2] - e.out[2] * inset;
      const c = top(x, z);
      let high = 0,
        cost = c.m === Mat.Glow ? 1 : 0;
      for (const [a, b] of [
        [-1, -1],
        [1, -1],
        [-1, 1],
        [1, 1],
      ]) {
        const X = x + e.d[0] * a * L.hx * 0.85 + e.out[0] * b * L.hz * 0.85,
          Z = z + e.d[2] * a * L.hx * 0.85 + e.out[2] * b * L.hz * 0.85;
        const q = top(X, Z),
          off = q.y - (c.y - (c.n[0] * (X - x) + c.n[2] * (Z - z)) / c.n[1]);
        high = Math.max(high, off);
        cost = Math.max(cost, Math.abs(off), q.m === Mat.Glow ? 1 : 0);
      }
      if (cost < best.cost - 0.004) best = { cost, inset, y: c.y + high, n: c.n, x, z };
      if (cost < 0.012) break;
    }
    // (what its light falls on: what is drawn just behind it, which may be lower than what it stands on)
    const by = L.hz + 0.2,
      bx = best.x - e.out[0] * by,
      bz = best.z - e.out[2] * by;
    const drop = best.y - (best.n[0] * (bx - best.x) + best.n[2] * (bz - best.z)) / best.n[1] - top(bx, bz).y;
    const up = best.n,
      k = dot(e.out, up);
    const out = unit([e.out[0] - up[0] * k, e.out[1] - up[1] * k, e.out[2] - up[2] * k]);
    return {
      kind,
      p: [best.x, best.y, best.z],
      up,
      out,
      edge: best.inset,
      drop: Math.min(0.3, Math.max(0, drop)),
      color: pit ? RED : AMBER,
      pulse: pit && kind === "beacon",
      size: 1,
      pool: L.pool,
    };
  });
}

/** A lamp's colour as its glass has it: deep, its strongest part 1. */
export function glass(c: string): THREE.Color {
  const g = new THREE.Color(c),
    m = Math.max(g.r, g.g, g.b);
  return g.setRGB((g.r / m) ** 1.35, (g.g / m) ** 1.35, (g.b / m) ** 1.35);
}

/** The arena's own (`fixture` prims). */
function fixtures(arena: Arena): Spot[] {
  const out: Spot[] = [];
  for (const q of arena.def.prims) {
    const F = q.fixture;
    if (!F || q.t !== "box") continue;
    const a = ((q.yaw ?? 0) * Math.PI) / 180;
    const ahead: V3 = [Math.sin(a), 0, Math.cos(a)];
    const size = F.size ?? 1;
    out.push({
      kind: F.kind,
      p: q.p,
      up: F.wall ? ahead : [0, 1, 0],
      out: F.wall ? [0, -1, 0] : ahead,
      edge: F.edge ?? 99,
      drop: F.drop ?? 0,
      color: glass(q.tint ?? "#ffb020"),
      pulse: !!F.pulse,
      always: F.always,
      size,
      pool: F.pool ?? LAMP[F.kind].pool * size,
    });
  }
  return out;
}

const ATTRS = ["i0", "i1", "i2", "i3", "i4", "i5"];
interface View {
  geo: THREE.InstancedBufferGeometry;
  buf: THREE.InstancedInterleavedBuffer;
}
/** One shape's draw, with a buffer per view. */
export class Batch {
  readonly mesh: THREE.Mesh;
  private views: View[] = [];
  private v: View;
  private n = 0;

  constructor(
    private base: THREE.BufferGeometry,
    mat: THREE.Material,
    private cap: number,
  ) {
    this.v = this.view(0);
    this.mesh = new THREE.Mesh(this.v.geo, mat);
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
    this.mesh.visible = false;
  }

  private view(i: number): View {
    let v = this.views[i];
    if (v) return v;
    const buf = new THREE.InstancedInterleavedBuffer(new Float32Array(this.cap * STRIDE), STRIDE, 1);
    buf.setUsage(THREE.DynamicDrawUsage);
    const geo = new THREE.InstancedBufferGeometry();
    geo.index = this.base.index;
    for (const [k, a] of Object.entries(this.base.attributes)) geo.setAttribute(k, a);
    ATTRS.forEach((k, j) => geo.setAttribute(k, new THREE.InterleavedBufferAttribute(buf, 4, j * 4)));
    // (the match's teardown disposes the one the mesh holds then: the other views' go with it)
    geo.addEventListener("dispose", () => {
      const rest = this.views;
      this.views = [];
      rest.forEach((o) => o.geo !== geo && o.geo.dispose());
    });
    this.views[i] = v = { geo, buf };
    return v;
  }

  begin(i: number): void {
    this.v = this.view(i);
    this.n = 0;
  }

  put(from: Float32Array, i: number): void {
    const to = this.v.buf.array as Float32Array,
      o = this.n++ * STRIDE;
    for (let k = 0, f = i * STRIDE; k < STRIDE; k++) to[o + k] = from[f + k];
  }

  end(): void {
    this.mesh.visible = this.n > 0;
    if (!this.n) return;
    const { geo, buf } = this.v;
    geo.instanceCount = this.n;
    buf.clearUpdateRanges();
    buf.addUpdateRange(0, this.n * STRIDE);
    buf.needsUpdate = true;
    wear(this.mesh, this.v);
  }
}

const pv = new THREE.Matrix4(),
  frustum = new THREE.Frustum(),
  ball = new THREE.Sphere();

export class EdgeMarks {
  readonly root = new THREE.Group();
  readonly spots: Spot[];
  private data: Float32Array;
  private shapes: [Batch, Batch][];
  private glow: Batch;
  /** Round each lamp's model, for the culler. */
  readonly balls: Float32Array;
  private u: LampUniforms;
  private keys: KeyLight[];
  private at = 0;
  /** Lamps whose light is still to be looked up in a hurry. */
  private due = 0;
  private lm: Lightmap | null = null;
  private hour = -1;
  private tmp = new THREE.Color();
  private grey = new THREE.Color();
  private fill: THREE.Color;

  constructor(
    private arena: Arena,
    private th: Theme,
    /** How far the models are drawn, as a share of what HIGH has. */
    private reach = 1,
  ) {
    const spots = (this.spots = [...openEdges(arena), ...fixtures(arena)]);
    if (arena.def.name === "plaza") spots.push(...plazaMarks());
    this.keys = ownKeys(arena.def);
    const deep = (c: string) => new THREE.Color(c).convertSRGBToLinear();
    this.fill = deep(th.fillColor).multiplyScalar(th.fill);
    this.u = {
      time: { value: 0 },
      uLevel: { value: 1 / th.exposure },
      uPx: { value: 0.0012 },
      keyCol: { value: new THREE.Color(0, 0, 0) },
      keyDir: { value: new THREE.Vector3(0, 1, 0) },
      fogCol: { value: deep(th.fog) },
      fogDensity: { value: th.fogDensity },
    };
    const D = (this.data = new Float32Array(spots.length * STRIDE));
    spots.forEach((s, i) => {
      const turn = ((i * 7) % 16) / 16;
      const c = s.color;
      D.set(
        [...s.p, s.size, ...s.up, turn, ...s.out, s.edge, c.r, c.g, c.b, (s.pulse ? 1 : 0) + (s.always ? 2 : 0)],
        i * STRIDE,
      );
      D.set([0.05, 0.05, 0.05, 0, KINDS.indexOf(s.kind), s.drop, s.pool, LAMP[s.kind].y], i * STRIDE + 16);
    });
    this.balls = Float32Array.from(spots.flatMap((s) => [...s.p, 1.2 * s.size + 0.2]));
    const metal = new THREE.Color(arena.def.name === "dungeon" ? "#4c4036" : "#666a70");
    const mat = lampMaterial(this.u, metal);
    const S = lampShapes();
    this.shapes = KINDS.map((k) => {
      const n = Math.max(1, spots.filter((s) => s.kind === k).length);
      return [new Batch(S[k][0], mat, n), new Batch(S[k][1], mat, n)];
    });
    this.glow = new Batch(glowShape(), glowMaterial(this.u), Math.max(1, spots.length));
    this.glow.mesh.renderOrder = 3;
    this.root.add(...this.shapes.flat().map((b) => b.mesh), this.glow.mesh);
    this.root.matrixAutoUpdate = false;
  }

  /** The light on lamp i: the baked map's, the key's where that reaches it. */
  private light(i: number, S: DayState | null): void {
    const { p, up } = this.spots[i],
      D = this.data,
      o = i * STRIDE + 16;
    const at = { x: p[0] + up[0] * 0.15, y: p[1] + up[1] * 0.15, z: p[2] + up[2] * 0.15 };
    const got = this.lm?.lightAt(at, this.tmp);
    const c = got ? got.multiplyScalar(this.lm!.exposure) : this.tmp.setRGB(0.05, 0.05, 0.05);
    c.add(S ? S.fill : this.fill);
    D[o + 3] = 0;
    const W = this.arena.world,
      ex = this.lm?.exposure ?? 1;
    if (S && S.floods > 0) {
      // (the Stadium's towers)
      for (const k of this.keys) {
        if (!k.pos) continue;
        const d = new THREE.Vector3(k.pos.x - at.x, k.pos.y - at.y, k.pos.z - at.z),
          r = d.length();
        d.divideScalar(r);
        let e = 0;
        for (const q of k.cones) {
          const t = Math.min(1, Math.max(0, (-d.dot(q.axis) - q.cos) * q.soft));
          e += (q.power * t * t * (3 - 2 * t)) / (r * r);
        }
        e *= Math.max(0, d.x * up[0] + d.y * up[1] + d.z * up[2]) * S.floods * ex;
        if (e < 0.002 || W.raycast(at, d, r - 1)) continue;
        ((c.r += k.color.r * e), (c.g += k.color.g * e), (c.b += k.color.b * e));
      }
    } else {
      const dir = S ? S.key.dir : this.keys[0]?.dir;
      if (dir && !W.raycast(at, dir, 260) && !blockersIn(this.arena.def, at, dir)) D[o + 3] = 1;
    }
    // (bare metal by a strong coloured lamp is not to burn out in its colour)
    const l = 0.3 * c.r + 0.5 * c.g + 0.2 * c.b,
      most = Math.min(1, (0.8 * this.u.uLevel.value) / Math.max(l, 1e-4));
    c.lerp(this.grey.setRGB(l, l, l), 0.45).multiplyScalar(most);
    ((D[o] = c.r), (D[o + 1] = c.g), (D[o + 2] = c.b));
  }

  /** Once a frame: the clock, the hour's key light, the light on a few of them. */
  update(time: number, lm: Lightmap | null, S: DayState | null): void {
    const n = this.spots.length;
    if (!n) return;
    this.u.time.value = time;
    const jump = !!S && Math.abs(S.hour - this.hour) > 0.12;
    if (S) this.hour = S.hour;
    if (lm !== this.lm || jump) ((this.lm = lm), (this.due = n));
    const key = S ? S.key : this.keys[0]?.dir ? this.keys[0] : null;
    if (key?.dir) {
      this.u.keyDir.value.copy(key.dir);
      this.u.keyCol.value.copy(key.color).multiplyScalar(lm?.exposure ?? 1);
    }
    for (let k = Math.min(n, this.due > 0 ? 60 : S ? 3 : 0); k > 0; k--) {
      this.light(this.at, S);
      this.at = (this.at + 1) % n;
      this.due--;
    }
  }

  /** Before view i is drawn (`h` pixels high): what it shows, near and far; `hidden`: whose models it cannot see. */
  beforeView(cam: THREE.PerspectiveCamera, i: number, h: number, hidden: Uint8Array | null = null): void {
    cam.updateMatrixWorld();
    frustum.setFromProjectionMatrix(pv.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
    const px = 2 / (cam.projectionMatrix.elements[5] * h);
    this.u.uPx.value = px;
    // (a lamp some 14 pixels wide is worth its bolts, one of 3 its shape)
    const near = Math.min(45, 0.027 / px) * this.reach,
      far = Math.min(130, 0.12 / px) * this.reach;
    const e = cam.matrixWorld.elements,
      D = this.data;
    for (const b of this.shapes) (b[0].begin(i), b[1].begin(i));
    this.glow.begin(i);
    for (let k = 0; k < this.spots.length; k++) {
      const o = k * STRIDE;
      ball.center.set(D[o], D[o + 1], D[o + 2]);
      const x = D[o] - e[12],
        y = D[o + 1] - e[13],
        z = D[o + 2] - e[14],
        d = Math.sqrt(x * x + y * y + z * z);
      ball.radius = 2;
      if (!frustum.intersectsSphere(ball)) continue;
      if (d < far && !hidden?.[k]) this.shapes[D[o + 20]][d < near ? 0 : 1].put(D, k);
      if (d < 420) this.glow.put(D, k);
    }
    for (const b of this.shapes) (b[0].end(), b[1].end());
    this.glow.end();
  }
}
