// Culling of what is drawn many times over: streets' cars, their lamps, tree cards, the crowd's front rows. Each view gets
// the instances it can see, in their own order, in a buffer of its own (one draw as before, no shader changed); a mesh with
// none in view is not drawn.
// Where instances are is known from the numbers they are drawn with (`Herd`, given by who makes the mesh as
// `userData.herd`): a place, or a line or arc driven along by the clock. That is cut into cells some 24 m long whose boxes
// never change, so the culler's walker (src/view/cullWalk.ts, in its worker) looks at them once for each guard volume; which cell an
// instance is in is worked out every few frames, once for all views. Boxes hold what a cell's instances cover until
// they are asked about again.
// Conservative, like the culler. tools/culltest.ts compares; `?nocull` draws all.
import * as THREE from "three";
import { wear, type Dress } from "./wear.ts";

export interface Herd {
  /** How far an instance reaches across from its place, and how far down and up. Not given: by its own size (`size`). */
  r?: number;
  y0?: number;
  y1?: number;
  /** Lights: squares facing the eye, `aC.w` half a side, a few pixels at least (kit.ts sparks). */
  spark?: boolean;
  /** Pictures of trees: `aAt` foot and height, `aW` width over height (ranges.ts cards). */
  card?: boolean;
  /** The attribute with its place, when it stands still. */
  at?: string;
  /** Or it drives from aP0 to aP1 by aA (speed, phase) on this clock. */
  time?: { value: number };
  /** ... or, where aA.z is over a half, round an arc: aP0 its middle, aP1 radius and both angles. */
  arcs?: boolean;
  /** One that has no speed stands at its phase, not at aP0. */
  phased?: boolean;
  /** Metres added to its height at z. */
  lift?: (z: number) => number;
  /** Not drawn past this depth (its shader sees to it). */
  far?: number;
}

const CELL = 24;
/** Seconds a cell's box holds for, and how old the answer may be when it is used. */
const HOLD = 0.2,
  AGE = 0.12;

interface View {
  geo: THREE.InstancedBufferGeometry;
  buf: THREE.InstancedInterleavedBuffer;
  /** Instance k of the draw is this one. */
  ids: Int32Array;
  n: number;
  /** Per cell: 1 shows; the same, and within reach now. */
  open: Uint8Array;
  near: Uint8Array;
  any: boolean;
  turn: number;
  epoch: number;
}

const num = (g: THREE.BufferGeometry, k: string) => g.attributes[k] as THREE.InstancedBufferAttribute;

export class Herding {
  private base: THREE.InstancedBufferGeometry;
  private all: Dress;
  private n: number;
  /** All the instances' numbers, one after the other. */
  private rows: Float32Array;
  private stride = 0;
  private parts: { name: string; size: number; at: number }[] = [];
  /** Per cell: middle, half sizes; the largest light in it (cullWalk.ts Boxes). */
  readonly box: Float64Array;
  readonly size: Float64Array;
  /** Where its cells begin among all that the walker is asked about. */
  at = 0;
  private cells: number;
  /** Per instance: where its cells begin in `road`, and how many. */
  private from: Int32Array;
  private len: Int32Array;
  private road: Int32Array;
  /** Per instance: the cell it is in, and another it may be in by now (-1: none). */
  private in0: Int32Array;
  private in1: Int32Array;
  private speed: Float64Array;
  private phase: Float64Array;
  private moves = false;
  private seen = NaN;
  private epoch = 0;
  private views: View[] = [];

  constructor(
    readonly mesh: THREE.Mesh,
    private h: Herd,
    /** Stands outside a building the culler knows the windows of (userData.beyond). */
    readonly beyond = false,
  ) {
    const g = (this.base = mesh.geometry as THREE.InstancedBufferGeometry);
    // (three.js sorts by the ball's middle: the same one for every view's)
    if (!g.boundingSphere) g.computeBoundingSphere();
    this.all = { geo: g };
    const n = (this.n = g.instanceCount);
    for (const [name, a] of Object.entries(g.attributes))
      if ((a as THREE.InstancedBufferAttribute).isInstancedBufferAttribute) {
        this.parts.push({ name, size: a.itemSize, at: this.stride });
        this.stride += a.itemSize;
      }
    this.rows = new Float32Array(n * this.stride);
    for (const { name, size, at } of this.parts) {
      const from = num(g, name).array;
      for (let i = 0; i < n; i++)
        for (let k = 0; k < size; k++) this.rows[i * this.stride + at + k] = from[i * size + k];
    }
    this.from = new Int32Array(n);
    this.len = new Int32Array(n);
    this.in0 = new Int32Array(n);
    this.in1 = new Int32Array(n).fill(-1);
    this.speed = new Float64Array(n);
    this.phase = new Float64Array(n);
    const road: number[] = [],
      lo: number[] = [],
      hi: number[] = [],
      size: number[] = [];
    const keys = new Map<string, number>();
    const put = (pts: number[][], r: number, y0: number, y1: number, s: number): void => {
      const mid = pts[pts.length >> 1];
      const key = `${Math.floor(mid[0] / CELL)},${Math.floor(mid[1] / 12)},${Math.floor(mid[2] / CELL)}`;
      let c = keys.get(key);
      if (c === undefined) {
        keys.set(key, (c = size.length));
        size.push(0);
        lo.push(Infinity, Infinity, Infinity);
        hi.push(-Infinity, -Infinity, -Infinity);
      }
      size[c] = Math.max(size[c], s);
      for (const p of pts) {
        for (const [k, a, b] of [
          [0, -r, r],
          [1, y0, y1],
          [2, -r, r],
        ]) {
          lo[c * 3 + k] = Math.min(lo[c * 3 + k], p[k] + a);
          hi[c * 3 + k] = Math.max(hi[c * 3 + k], p[k] + b);
        }
      }
      road.push(c);
    };
    const lifted = (p: number[], r: number): number[][] => {
      if (!h.lift) return [p];
      const out: number[][] = [];
      for (let z = -r; z <= r + 1e-6; z += r / 4) out.push([p[0], p[1] + h.lift(p[2] + z), p[2]]);
      return out;
    };
    for (let i = 0; i < n; i++) {
      this.from[i] = road.length;
      let { r = 0, y0 = 0, y1 = 0 } = h,
        s = 0;
      if (h.spark) s = num(g, "aC").getW(i);
      if (h.card) {
        const a = num(g, "aAt");
        y1 = a.getW(i);
        // (half its width, and what it leans back)
        r = (0.5 * num(g, "aW").getX(i) + 0.5) * y1;
      }
      if (h.at) {
        const a = num(g, h.at);
        put([[a.getX(i), a.getY(i), a.getZ(i)]], r, y0, y1, s);
        this.len[i] = 1;
        continue;
      }
      const a = num(g, "aP0"),
        b = num(g, "aP1"),
        A = num(g, "aA");
      const p = [a.getX(i), a.getY(i), a.getZ(i)],
        q = [b.getX(i), b.getY(i), b.getZ(i)];
      const speed = (this.speed[i] = A.getX(i)),
        phase = (this.phase[i] = A.getY(i));
      const arc = !!h.arcs && A.getZ(i) > 0.5;
      const at = (t: number): number[] => {
        if (!arc) return p.map((v, k) => v + (q[k] - v) * t);
        const w = q[1] + (q[2] - q[1]) * t;
        return [p[0] + Math.cos(w) * q[0], p[1], p[2] + Math.sin(w) * q[0]];
      };
      // (what a light's lift is taken at is its place; a car's every corner has its own)
      const wide = Math.max(1, r);
      if (!speed) {
        put(lifted(at(h.phased ? phase - Math.floor(phase) : 0), wide), r, y0, y1, s);
        this.len[i] = 1;
        continue;
      }
      this.moves = true;
      const L = arc ? Math.abs(q[2] - q[1]) * q[0] : Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]);
      const m = (this.len[i] = Math.max(1, Math.ceil(L / CELL)));
      const drift = Math.abs(speed) * HOLD;
      for (let k = 0; k < m; k++) {
        const pts: number[][] = [];
        for (let e = 0; e <= 8; e++) pts.push(...lifted(at((k + e / 8) / m + (e / 4 - 1) * drift), wide));
        // (between two of the points an arc bulges by centimetres)
        put(pts, r + 0.3, y0 - 0.3, y1 + 0.3, s);
      }
    }
    this.road = Int32Array.from(road);
    this.size = Float64Array.from(size);
    this.cells = size.length;
    this.box = new Float64Array(this.cells * 6);
    for (let c = 0; c < this.cells; c++)
      for (let k = 0; k < 3; k++) {
        this.box[c * 6 + k] = (lo[c * 3 + k] + hi[c * 3 + k]) / 2;
        this.box[c * 6 + 3 + k] = (hi[c * 3 + k] - lo[c * 3 + k]) / 2 + 0.05;
      }
    for (let i = 0; i < n; i++) this.in0[i] = this.road[this.from[i]];
    g.addEventListener("dispose", () => {
      const all = this.views;
      this.views = [];
      all.forEach((v) => v?.geo.dispose());
    });
  }

  /** Which cell everything is in now. */
  private find(): void {
    const time = this.h.time!.value;
    // (backwards, too: a replay)
    if (Math.abs(time - this.seen) <= AGE) return;
    this.seen = time;
    const { speed, phase, len, from, road, in0, in1 } = this;
    let same = true;
    for (let i = 0; i < this.n; i++) {
      if (!speed[i]) continue;
      const m = len[i],
        f = from[i];
      const x = time * speed[i] + phase[i],
        t = x - Math.floor(x),
        d = Math.abs(speed[i]) * HOLD;
      const a = road[f + Math.min(m - 1, Math.floor(t * m))];
      // (about to begin anew at the other end)
      const b = t + d >= 1 ? road[f] : t - d <= 0 ? road[f + m - 1] : -1;
      if (in0[i] !== a) ((in0[i] = a), (same = false));
      if (in1[i] !== b) ((in1[i] = b), (same = false));
    }
    if (!same) this.epoch++;
  }

  private view(i: number): View {
    let v = this.views[i];
    if (v) return v;
    const buf = new THREE.InstancedInterleavedBuffer(new Float32Array(this.n * this.stride), this.stride, 1);
    buf.setUsage(THREE.DynamicDrawUsage);
    const geo = new THREE.InstancedBufferGeometry();
    geo.index = this.base.index;
    for (const [k, a] of Object.entries(this.base.attributes)) {
      const p = this.parts.find((q) => q.name === k);
      geo.setAttribute(k, p ? new THREE.InterleavedBufferAttribute(buf, p.size, p.at) : a);
    }
    geo.boundingSphere = this.base.boundingSphere;
    this.views[i] = v = {
      geo,
      buf,
      ids: new Int32Array(this.n).fill(-1),
      n: 0,
      open: new Uint8Array(this.cells),
      near: new Uint8Array(this.cells),
      any: false,
      turn: -1,
      epoch: -1,
    };
    return v;
  }

  /** For view `i`: `shut`, the walker's answer about every cell, which `turn` numbers; `C`: its camera (cullWalk.ts
   * CAMERA). */
  show(i: number, turn: number, shut: Uint8Array, C: Float64Array): void {
    if (!this.mesh.visible) return;
    const v = this.view(i),
      { box, cells, h } = this;
    let changed = false;
    if (v.turn !== turn) {
      v.turn = turn;
      v.any = false;
      for (let c = 0, a = this.at; c < cells; c++, a++) {
        const on = shut[a] ^ 1;
        if (on) v.any = true;
        if (v.open[c] !== on) ((v.open[c] = on), (changed = true));
      }
    }
    if (!v.any) {
      this.mesh.layers.mask = 0;
      return;
    }
    let show = v.open;
    if (h.far !== undefined) {
      show = v.near;
      for (let c = 0; c < cells; c++) {
        const k = c * 6;
        const d = -(C[8] * (box[k] - C[12]) + C[9] * (box[k + 1] - C[13]) + C[10] * (box[k + 2] - C[14]));
        const e = Math.abs(C[8]) * box[k + 3] + Math.abs(C[9]) * box[k + 4] + Math.abs(C[10]) * box[k + 5];
        const on = v.open[c] && d - e <= h.far + 0.1 ? 1 : 0;
        if (show[c] !== on) ((show[c] = on), (changed = true));
      }
    }
    if (this.moves) this.find();
    if (changed || v.epoch !== this.epoch) this.fill(v, show);
    this.mesh.layers.mask = v.n ? 1 : 0;
    wear(this.mesh, v);
  }

  /** For a view that draws them whole: not at all where none can be seen. */
  none(shut: Uint8Array): void {
    let c = this.at;
    while (c < this.at + this.cells && shut[c]) c++;
    if (c === this.at + this.cells) this.mesh.layers.mask = 0;
  }

  private fill(v: View, show: Uint8Array): void {
    v.epoch = this.epoch;
    const { in0, in1, rows, stride } = this,
      { ids } = v,
      to = v.buf.array;
    let n = 0,
      first = -1,
      last = 0;
    for (let i = 0; i < this.n; i++) {
      if (!show[in0[i]] && (in1[i] < 0 || !show[in1[i]])) continue;
      if (ids[n] !== i) {
        ids[n] = i;
        for (let k = 0, a = i * stride, b = n * stride; k < stride; k++) to[b + k] = rows[a + k];
        if (first < 0) first = n;
        last = n + 1;
      }
      n++;
    }
    v.n = n;
    v.geo.instanceCount = n;
    if (first < 0) return;
    v.buf.addUpdateRange(first * stride, (last - first) * stride);
    v.buf.needsUpdate = true;
  }

  /** All of them again, for whoever draws the scene next. */
  whole(): void {
    wear(this.mesh, this.all);
    this.mesh.layers.mask = 1;
  }
}
