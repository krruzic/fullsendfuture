// Navigation for the CPU drivers (src/sim/bot.ts) and the arena soak tool: a grid of drivable floor samples built
// from the collision world (several levels per column: decks over floors, tunnels), joined to their 8 neighbours
// where a car can drive (slope <= ~37 deg, nothing in the way) or drop (one way, off a deck edge). Goals are
// distance fields (Dijkstra over the reversed edges), cached per goal node: a bot just walks downhill.
// Air-only places (decks with no ramp) have no path: field value Infinity.
// Boost pads and boost ramps are one-way: no edge runs against a strip's arrows, edges along them are cheap, a
// boost ramp's wedge is entered from its foot only and leaves as one launch edge to where its flight (at a
// driver's usual approach speed) comes down; `ramps` / `rampOf` let a driver line up on its axis.
import * as dm from "./dmath.ts";
import type { CollisionWorld } from "./collide.ts";
import { Surface } from "./collide.ts";
import type { V3 } from "./math.ts";
import type { Arena } from "./arena.ts";
import { SLIDE, SLIDE_GAP } from "./slide.ts";

const CELL = 3;
/** m/s a driver's approach (~20 m/s) adds to a boost ramp's launch speed (tuning boost.ramp.carry). */
const RAMP_CARRY = 4;
/** m/s at the lip a driver wants for a jump over a track (13 clears it). */
const JUMP_AT = 14;
const CLEAR_UP = 2.2;
const SLOPE = 0.75;
const MAX_DROP = 26;
const DOWN = { x: 0, y: -1, z: 0 };
const UP = { x: 0, y: 1, z: 0 };
const PROBES = [0, 1, 2, 3, 4, 5, 6, 7].map((k) => [dm.sin((k * Math.PI) / 4) * 4, dm.cos((k * Math.PI) / 4) * 4]);
/** A node this close to ooze is in it: the cell's middle, and a car's half width round it. */
const AROUND = [
  [0, 0],
  [1.4, 0],
  [-1.4, 0],
  [0, 1.4],
  [0, -1.4],
];

/** A built grid as plain arrays, to hand from one thread to another (src/view/arenaGeo.ts builds it in the arena
 * worker): everything the constructor works out. */
export interface NavData {
  nodes: [x: Float32Array, y: Float32Array, z: Float32Array];
  flags: Uint8Array;
  /** Nodes per cell: cellAt[c] .. cellAt[c + 1] of cellNode. */
  cellAt: Int32Array;
  cellNode: Int32Array;
  forward: [start: Int32Array, to: Int32Array];
  reverse: [start: Int32Array, from: Int32Array, cost: Float32Array];
  lips: NavGrid["lips"];
  ramps: NavGrid["ramps"];
  rampOf: Int16Array;
  leaps: NavGrid["leaps"];
}

export class NavGrid {
  readonly cell = CELL;
  readonly cols: number;
  readonly rows: number;
  readonly minX: number;
  readonly minZ: number;
  /** Node positions (on the floor). */
  readonly x: Float32Array;
  readonly y: Float32Array;
  readonly z: Float32Array;
  /** 1 = near a wall (cost more, bots keep off them), 2 = ice, 4 = beside a pit, 16 = in ooze, 32 = deep snow (an avalanche's), 8 = beside a drop to a floor below
   * (no extra cost: bot.ts keeps both sides of the car on the deck there). */
  readonly flags: Uint8Array;
  readonly count: number;
  /** Nodes per grid cell. */
  private cellNodes: Int32Array[];
  /** Reverse adjacency (CSR): for node b, the nodes a with an edge a -> b and its cost. */
  private rStart: Int32Array;
  private rFrom: Int32Array;
  private rCost: Float32Array;
  /** Forward adjacency (CSR). */
  readonly fStart: Int32Array;
  readonly fTo: Int32Array;
  private fields = new Map<number, Float32Array>();
  private queue: Buckets | null = null;
  /** Ramp / kicker tops that launch the car somewhere (their uphill direction): wing routes start here. */
  readonly lips: { node: number; dir: V3 }[] = [];
  /** Boost ramps: the foot and lip centres, the arrows' direction, the node the launch comes down on. */
  readonly ramps: {
    foot: V3;
    lip: V3;
    dir: V3;
    land: number;
    /** A plain kicker over a track (CollisionWorld.jumps): the speed (m/s) it takes at the lip. */
    speed?: number;
  }[] = [];
  /** Jumps over a pit, by lip node: where to, and the speed (m/s) it takes off the lip to get there. */
  readonly leaps = new Map<number, { to: number; v: number }[]>();
  /** Per node: the boost ramp whose launch edge starts there (-1: none). */
  readonly rampOf: Int16Array;

  constructor(
    readonly world: CollisionWorld,
    size: number,
    /** A grid built for the same collision world elsewhere. */
    built?: NavData,
  ) {
    const half = size / 2 + CELL;
    this.minX = -half;
    this.minZ = -half;
    this.cols = this.rows = Math.ceil((half * 2) / CELL);
    if (built) {
      [this.x, this.y, this.z] = built.nodes;
      this.count = this.x.length;
      this.flags = built.flags;
      this.cellNodes = Array.from({ length: this.cols * this.rows }, (_, c) =>
        built.cellNode.subarray(built.cellAt[c], built.cellAt[c + 1]),
      );
      [this.fStart, this.fTo] = built.forward;
      [this.rStart, this.rFrom, this.rCost] = built.reverse;
      this.lips = built.lips;
      this.ramps = built.ramps;
      this.rampOf = built.rampOf;
      this.leaps = built.leaps;
      return;
    }
    const xs: number[] = [],
      ys: number[] = [],
      zs: number[] = [],
      fl: number[] = [],
      nxs: number[] = [],
      nys: number[] = [],
      nzs: number[] = [];
    const cellLists: number[][] = [];
    // per node: 0 none, 1 on an arrow strip (a pad, a ramp's strip on the floor), 2 on a boost ramp's wedge; the
    // arrows' direction
    const bk: number[] = [],
      bx: number[] = [],
      bz: number[] = [];
    for (let r = 0; r < this.rows; r++)
      for (let c = 0; c < this.cols; c++) {
        const list: number[] = [];
        cellLists.push(list);
        const px = this.minX + (c + 0.5) * CELL,
          pz = this.minZ + (r + 0.5) * CELL;
        let top = 90;
        for (let layer = 0; layer < 8; layer++) {
          const hit = world.raycast({ x: px, y: top, z: pz }, DOWN, top + 45);
          if (!hit) break;
          top = hit.point.y - 0.05;
          if (hit.normal.y < 0.7) continue;
          // (no node on a boost ramp's wedge: a car beside it would be taken for one on it)
          if (hit.surface === Surface.Launch && hit.normal.y < 0.95) continue;
          const fy = hit.point.y;
          // (the bottom of a track bed: nobody drives there)
          if (world.pits.length && !world.down({ x: px, y: fy + 0.05, z: pz }, 0.1)) continue;
          // headroom, and not inside a solid (the first thing above is a face seen from behind)
          const above = world.raycast({ x: px, y: fy + 0.15, z: pz }, UP, 120, true);
          if (above && (above.t < CLEAR_UP || above.normal.y > 0)) continue;
          const near = world.sphere({ x: px, y: fy + 1.0, z: pz }, 1.7).some((ct) => Math.abs(ct.normal.y) < 0.5);
          list.push(xs.length);
          xs.push(px);
          ys.push(fy);
          zs.push(pz);
          // (beside a pit: nothing at all under a spot 4 m off)
          const pit = PROBES.some(([ox, oz]) => {
            const o = { x: px + ox, y: fy + 0.8, z: pz + oz };
            return world.clear({ x: px, y: fy + 0.8, z: pz }, o) && !world.down(o, 12);
          });
          const ooze =
            world.ooze &&
            AROUND.some(
              ([ox, oz]) => world.raycast({ x: px + ox, y: fy + 0.5, z: pz + oz }, DOWN, 1)?.surface === Surface.Ice,
            );
          fl.push(
            (near ? 1 : 0) |
              (hit.surface === Surface.Ice ? 2 : 0) |
              (pit ? 4 : 0) |
              (ooze ? 16 : 0) |
              (hit.surface === Surface.Deep ? 32 : 0),
          );
          (nxs.push(hit.normal.x), nys.push(hit.normal.y), nzs.push(hit.normal.z));
          const boost = hit.surface === Surface.Pad || hit.surface === Surface.Launch;
          const dx = boost ? world.dirs[hit.tri * 2] : 0,
            dz = boost ? world.dirs[hit.tri * 2 + 1] : 0;
          const dl = dm.hypot(dx, dz) || 1;
          bk.push(!boost ? 0 : hit.surface === Surface.Launch && hit.normal.y < 0.95 ? 2 : 1);
          (bx.push(dx / dl), bz.push(dz / dl));
        }
      }
    this.count = xs.length;
    this.x = Float32Array.from(xs);
    this.y = Float32Array.from(ys);
    this.z = Float32Array.from(zs);
    this.flags = Uint8Array.from(fl);
    this.cellNodes = cellLists.map((l) => Int32Array.from(l));
    for (let r = 1; r < this.rows - 1; r++)
      for (let c = 1; c < this.cols - 1; c++)
        for (const a of this.cellNodes[r * this.cols + c]) {
          let drop = false;
          for (let k = 0; k < 9 && !drop; k++) {
            const near = this.cellNodes[(r + Math.floor(k / 3) - 1) * this.cols + c + (k % 3) - 1];
            let on = false,
              low = false;
            for (const b of near) {
              const dy = this.y[b] - this.y[a];
              if (Math.abs(dy) < 3.2) on = true;
              else if (dy < 0) low = true;
            }
            drop = low && !on;
          }
          if (drop) this.flags[a] |= 8;
        }
    // edges
    const from: number[] = [],
      to: number[] = [],
      cost: number[] = [];
    // an edge a -> b over a strip: 0 = not allowed (against the arrows; onto a wedge from its side or back), else
    // a cost factor (along the arrows is the quick way)
    const boostK = (a: number, b: number): number => {
      let k = 1;
      for (const n of [a, b]) {
        if (!bk[n]) continue;
        const ex = this.x[b] - this.x[a],
          ez = this.z[b] - this.z[a];
        const along = (ex * bx[n] + ez * bz[n]) / (dm.hypot(ex, ez) || 1);
        if (along < -0.2) return 0;
        if (bk[n] === 2 && along < 0.5) return 0;
        if (along > 0.5) k = 0.6;
      }
      return k;
    };
    for (let r = 0; r < this.rows; r++)
      for (let c = 0; c < this.cols; c++)
        for (const a of this.cellNodes[r * this.cols + c])
          for (let dr = -1; dr <= 1; dr++)
            for (let dc = -1; dc <= 1; dc++) {
              if (!dr && !dc) continue;
              const rr = r + dr,
                cc = c + dc;
              if (rr < 0 || cc < 0 || rr >= this.rows || cc >= this.cols) continue;
              const d = dm.hypot(dr, dc) * CELL;
              let drop = -1;
              for (const b of this.cellNodes[rr * this.cols + cc]) {
                const dy = this.y[b] - this.y[a];
                if (Math.abs(dy) <= SLOPE * d) {
                  const k = boostK(a, b);
                  if (k > 0 && this.clearBetween(a, b, 0.8)) {
                    (from.push(a), to.push(b), cost.push(this.edgeCost(a, b, d) * k));
                  }
                } else if (dy < 0 && dy > -MAX_DROP && (drop < 0 || this.y[b] > this.y[drop])) drop = b;
              }
              if (drop >= 0 && bk[a] !== 2) {
                const a0 = { x: this.x[a], y: this.y[a] + 0.8, z: this.z[a] };
                const a1 = { x: this.x[drop], y: this.y[a] + 0.8, z: this.z[drop] };
                // and open above the landing (not a floor under a deck this one is part of)
                const fall = world.down(a1, a1.y - this.y[drop] + 1);
                if (world.clear(a0, a1) && fall && Math.abs(fall.point.y - this.y[drop]) < 0.5)
                  (from.push(a),
                    to.push(drop),
                    cost.push(this.edgeCost(a, drop, d) + (this.pitBeyond(a, drop) ? 44 : 4)));
              }
            }
    // launch edges: off the top of a ramp / kicker whose uphill side drops away, at two speeds (ballistic, gravity
    // only): gap jumps, kickers onto decks
    for (let a = 0; a < this.count; a++) {
      if (nys[a] > 0.995 || nys[a] < 0.5 || bk[a] === 2) continue;
      const h = dm.hypot(nxs[a], nzs[a]);
      const ux = -nxs[a] / h,
        uz = -nzs[a] / h;
      const ahead = this.nearest({ x: this.x[a] + ux * CELL, y: this.y[a] + 2, z: this.z[a] + uz * CELL }, 3, 0);
      if (ahead >= 0 && this.y[ahead] >= this.y[a] - 0.2) continue;
      const sin = h,
        cos = nys[a];
      const seen = new Set<number>();
      for (const v of [16, 24, 32]) {
        let p = { x: this.x[a], y: this.y[a] + 0.6, z: this.z[a] };
        let vel = { x: ux * cos * v, y: sin * v, z: uz * cos * v };
        for (let t = 0; t < 5; t += 0.05) {
          const np = { x: p.x + vel.x * 0.05, y: p.y + vel.y * 0.05, z: p.z + vel.z * 0.05 };
          vel = { x: vel.x, y: vel.y - 11.8 * 0.05, z: vel.z };
          const d = { x: np.x - p.x, y: np.y - p.y, z: np.z - p.z };
          const l = dm.hypot(d.x, d.y, d.z);
          const hit = world.raycast(p, { x: d.x / l, y: d.y / l, z: d.z / l }, l);
          if (hit) {
            if (hit.normal.y > 0.7) {
              const b = this.nearest(hit.point, 1, 1);
              if (b >= 0 && b !== a && !seen.has(b)) {
                seen.add(b);
                if (seen.size === 1) this.lips.push({ node: a, dir: { x: ux, y: 0, z: uz } });
                const fd = dm.hypot(this.x[b] - this.x[a], this.z[b] - this.z[a]);
                if (fd > CELL * 1.5) {
                  // over a pit: only with speed in hand, and worth going round for
                  const pit = this.overPit(a, b);
                  // (a track is crossed by the jumps made for it, below)
                  if (pit && world.pits.length) continue;
                  if (pit) this.leaps.set(a, [...(this.leaps.get(a) ?? []), { to: b, v: v * 1.15 }]);
                  (from.push(a), to.push(b), cost.push(fd * 1.2 + 6 + v * 0.2 + (pit ? 45 : 0)));
                }
              }
            }
            break;
          }
          p = np;
        }
      }
    }
    // boost ramps (the wedges' top faces): one launch edge each, from the nodes on the strip and before its foot to
    // where the launch comes down (ballistic along its slope at the speed a driver's usual approach leaves it at)
    this.rampOf = new Int16Array(this.count).fill(-1);
    const seenLip = new Set<string>();
    const V = world.verts;
    for (let t = 0; t < world.count; t++) {
      if (world.surfaces[t] !== Surface.Launch || world.normals[t * 3 + 1] > 0.95) continue;
      const ys = [V[t * 9 + 1], V[t * 9 + 4], V[t * 9 + 7]];
      const top = Math.max(...ys),
        bot = Math.min(...ys);
      const hi = [0, 1, 2].filter((i) => ys[i] > top - 0.01);
      if (hi.length !== 2) continue;
      const lo = [0, 1, 2].find((i) => ys[i] < bot + 0.01)!;
      const lip = {
        x: (V[t * 9 + hi[0] * 3] + V[t * 9 + hi[1] * 3]) / 2,
        y: top,
        z: (V[t * 9 + hi[0] * 3 + 2] + V[t * 9 + hi[1] * 3 + 2]) / 2,
      };
      const key = `${Math.round(lip.x * 10)},${Math.round(lip.z * 10)},${Math.round(lip.y * 10)}`;
      if (seenLip.has(key)) continue;
      seenLip.add(key);
      const speed = dm.hypot(world.dirs[t * 2], world.dirs[t * 2 + 1]);
      const dir = { x: world.dirs[t * 2] / speed, y: 0, z: world.dirs[t * 2 + 1] / speed };
      const cos = world.normals[t * 3 + 1],
        sin = dm.hypot(world.normals[t * 3], world.normals[t * 3 + 2]);
      // (the foot's centre: under the lip's, back along the arrows by the wedge's run)
      const run = Math.abs((V[t * 9 + lo * 3] - lip.x) * dir.x + (V[t * 9 + lo * 3 + 2] - lip.z) * dir.z);
      const foot = { x: lip.x - dir.x * run, y: bot, z: lip.z - dir.z * run };
      let p = { x: lip.x, y: lip.y + 0.8, z: lip.z };
      const v0 = speed + RAMP_CARRY;
      let vel = { x: dir.x * cos * v0, y: sin * v0, z: dir.z * cos * v0 };
      let land = -1;
      for (let k = 0; k < 120 && land < 0; k++) {
        const np = { x: p.x + vel.x * 0.05, y: p.y + vel.y * 0.05, z: p.z + vel.z * 0.05 };
        vel = { x: vel.x, y: vel.y - 11.8 * 0.05, z: vel.z };
        const d = { x: np.x - p.x, y: np.y - p.y, z: np.z - p.z };
        const l = dm.hypot(d.x, d.y, d.z);
        const hit = world.raycast(p, { x: d.x / l, y: d.y / l, z: d.z / l }, l);
        if (hit) {
          if (hit.normal.y > 0.7) {
            land = this.nearest(hit.point, 1, 1);
            break;
          }
          // (into a wall: a metre back off it, then straight down)
          p = { x: hit.point.x - dir.x, y: hit.point.y, z: hit.point.z - dir.z };
          vel = { x: 0, y: Math.min(0, vel.y), z: 0 };
          continue;
        }
        p = np;
      }
      // (the Station's rotunda: what it comes down beside stands in the way of that cell's own node)
      if (land >= 0 && world.pits.length && Math.abs(this.y[land] - p.y) > 4) land = this.level(p);
      if (land < 0) continue;
      const id = this.ramps.length;
      this.ramps.push({ foot, lip, dir, land });
      const src = new Set<number>();
      for (const back of [2, 5, 8, 11, 14, 17]) {
        const n = this.nearest({ x: foot.x - dir.x * back, y: foot.y + 0.5, z: foot.z - dir.z * back }, 1.6, 0);
        // (on its own floor, with a clear run to the foot)
        if (n >= 0 && Math.abs(this.y[n] - foot.y) < 0.5 && this.drivable(this.pos(n), foot, 0.8, 0.5, 1.2)) src.add(n);
      }
      for (const a of src) {
        this.rampOf[a] = id;
        const fd = dm.hypot(this.x[land] - this.x[a], this.z[land] - this.z[a]);
        (from.push(a), to.push(land), cost.push(fd * 0.35 + 2));
      }
    }
    // the jumps over a track: as a boost ramp, but the driver has to bring the speed
    for (const j of world.jumps) {
      const rise = dm.hypot(j.lip.x - j.foot.x, j.lip.z - j.foot.z);
      const sin = (j.lip.y - j.foot.y) / rise + 0.1;
      let p = { x: j.lip.x, y: j.lip.y + 0.6, z: j.lip.z };
      let vel = { x: j.dir.x * JUMP_AT, y: sin * JUMP_AT, z: j.dir.z * JUMP_AT };
      let land = -1;
      for (let k = 0; k < 60 && land < 0; k++) {
        const np = { x: p.x + vel.x * 0.05, y: p.y + vel.y * 0.05, z: p.z + vel.z * 0.05 };
        vel = { x: vel.x, y: vel.y - 11.8 * 0.05, z: vel.z };
        const d = { x: np.x - p.x, y: np.y - p.y, z: np.z - p.z };
        const l = dm.hypot(d.x, d.y, d.z);
        const hit = world.raycast(p, { x: d.x / l, y: d.y / l, z: d.z / l }, l);
        if (hit) {
          land = this.nearest(hit.point, 1, 1);
          break;
        }
        p = np;
      }
      if (land < 0) continue;
      const id = this.ramps.length;
      this.ramps.push({ foot: j.foot, lip: j.lip, dir: j.dir, land, speed: JUMP_AT });
      const src = new Set<number>();
      for (const back of [2, 5, 8, 11, 14]) {
        const n = this.nearest({ x: j.foot.x - j.dir.x * back, y: 0.5, z: j.foot.z - j.dir.z * back }, 1.6, 0);
        if (n >= 0 && this.drivable(this.pos(n), j.foot, 0.8, 0.5, 1.2)) src.add(n);
      }
      for (const a of src) {
        this.rampOf[a] = id;
        const fd = dm.hypot(this.x[land] - this.x[a], this.z[land] - this.z[a]);
        (from.push(a), to.push(land), cost.push(fd * 0.22 + 1));
      }
    }
    const csr = (key: number[], other: number[]): [Int32Array, Int32Array, Float32Array] => {
      const start = new Int32Array(this.count + 1);
      for (const k of key) start[k + 1]++;
      for (let i = 0; i < this.count; i++) start[i + 1] += start[i];
      const fill = start.slice(0, this.count);
      const o = new Int32Array(key.length),
        cs = new Float32Array(key.length);
      key.forEach((k, i) => {
        const at = fill[k]++;
        o[at] = other[i];
        cs[at] = cost[i];
      });
      return [start, o, cs];
    };
    [this.fStart, this.fTo] = csr(from, to);
    [this.rStart, this.rFrom, this.rCost] = csr(to, from);
  }

  /** The nearest node on the floor just under p (-1: none within three cells). */
  private level(p: V3): number {
    let best = -1,
      bestD = 3.2 * CELL;
    for (let i = 0; i < this.count; i++) {
      if (this.y[i] > p.y || this.y[i] < p.y - 4) continue;
      const d = dm.hypot(this.x[i] - p.x, this.z[i] - p.z);
      if (d < bestD) [best, bestD] = [i, d];
    }
    return best;
  }

  /** Nothing under some of the straight line from a to b. */
  private overPit(a: number, b: number): boolean {
    const top = Math.max(this.y[a], this.y[b]) + 1;
    for (let t = 0.1; t < 0.95; t += 0.1) {
      const x = this.x[a] + (this.x[b] - this.x[a]) * t,
        z = this.z[a] + (this.z[b] - this.z[a]) * t;
      if (!this.world.down({ x, y: top, z }, 12 + Math.abs(this.y[a] - this.y[b]))) return true;
    }
    return false;
  }

  /** Dropping from a onto b, a pit within the 16 m a car still rolls that way. */
  private pitBeyond(a: number, b: number): boolean {
    const dx = this.x[b] - this.x[a],
      dz = this.z[b] - this.z[a];
    const l = dm.hypot(dx, dz) || 1;
    for (const d of [4, 8, 12, 16]) {
      const o = { x: this.x[b] + (dx / l) * d, y: this.y[b] + 1, z: this.z[b] + (dz / l) * d };
      if (!this.world.clear({ x: this.x[b], y: this.y[b] + 1, z: this.z[b] }, o)) return false;
      if (!this.world.down(o, 12)) return true;
    }
    return false;
  }

  /** This grid for another thread (`built` above). */
  data(): NavData {
    const cellAt = new Int32Array(this.cellNodes.length + 1);
    this.cellNodes.forEach((l, i) => (cellAt[i + 1] = cellAt[i] + l.length));
    const cellNode = new Int32Array(this.count);
    this.cellNodes.forEach((l, i) => cellNode.set(l, cellAt[i]));
    return {
      nodes: [this.x, this.y, this.z],
      flags: this.flags,
      cellAt,
      cellNode,
      forward: [this.fStart, this.fTo],
      reverse: [this.rStart, this.rFrom, this.rCost],
      lips: this.lips,
      ramps: this.ramps,
      rampOf: this.rampOf,
      leaps: this.leaps,
    };
  }

  /** Nothing in the way at bumper height, and the floor between is continuous (no steps: ramp sides, kerbs). */
  private clearBetween(a: number, b: number, h: number): boolean {
    return this.drivable(this.pos(a), this.pos(b), h, 0.5);
  }

  /** Can a car drive straight from floor point a to floor point b (bumper height h, floor sampled every `step` m;
   * `half` > 0: also along both sides of a car that wide, low down, so it doesn't clip a rail end or a ramp side)? */
  drivable(a: V3, b: V3, h = 0.8, step = 0.5, half = 0): boolean {
    if (!this.world.clear({ x: a.x, y: a.y + h, z: a.z }, { x: b.x, y: b.y + h, z: b.z })) return false;
    if (half > 0) {
      const l = dm.hypot(b.x - a.x, b.z - a.z) || 1;
      const px = (-(b.z - a.z) / l) * half,
        pz = ((b.x - a.x) / l) * half;
      for (const s of [-1, 1]) {
        const o = (p: V3) => ({ x: p.x + px * s, y: p.y + 0.35, z: p.z + pz * s });
        if (!this.world.clear(o(a), o(b))) return false;
      }
    }
    const n = Math.ceil(dm.hypot(b.x - a.x, b.z - a.z) / step);
    const maxStep = 0.42;
    let prev = a.y;
    for (let i = 1; i < n; i++) {
      const t = i / n;
      const top = Math.max(a.y, b.y) + 1.2;
      const hit = this.world.down({ x: a.x + (b.x - a.x) * t, y: top, z: a.z + (b.z - a.z) * t }, 3.5);
      if (!hit || hit.normal.y < 0.6 || Math.abs(hit.point.y - prev) > maxStep) return false;
      prev = hit.point.y;
    }
    return Math.abs(b.y - prev) <= maxStep;
  }

  /** Floor under both sides of a car (half its width out) all the way from a to b: no wheel over an edge. */
  sides(a: V3, b: V3, half: number): boolean {
    const l = dm.hypot(b.x - a.x, b.z - a.z) || 1;
    const px = (-(b.z - a.z) / l) * half,
      pz = ((b.x - a.x) / l) * half;
    const n = Math.ceil(l / 1.5);
    for (let i = 1; i <= n; i++) {
      const t = i / n;
      const x = a.x + (b.x - a.x) * t,
        y = Math.max(a.y, b.y) + 0.5,
        z = a.z + (b.z - a.z) * t;
      for (const s of [-1, 1])
        if (!this.world.down({ x: x + px * s, y, z: z + pz * s }, Math.abs(a.y - b.y) + 1.5)) return false;
    }
    return true;
  }

  private edgeCost(a: number, b: number, d: number): number {
    const f = this.flags[a] | this.flags[b];
    // (a steep climb needs a run at it, on ice even a gentler one: a car at a crawl slides back down)
    const up = (this.y[b] - this.y[a]) / d;
    const steep = up > 0.45 || (up > 0.25 && f & 2) ? 5 : 1;
    return d * steep * (f & 1 ? 1.6 : 1) * (f & 2 ? 1.3 : 1) * (f & 4 ? 2 : 1) * (f & 16 ? 5 : 1) * (f & 32 ? 1.7 : 1);
  }

  /** Whether the straight way from a to b leads through ooze. */
  oozes(a: V3, b: V3): boolean {
    if (!this.world.ooze) return false;
    const n = Math.max(1, Math.ceil(dm.hypot(b.x - a.x, b.z - a.z) / (CELL * 0.7)));
    for (let i = 0; i <= n; i++) {
      const x = a.x + ((b.x - a.x) * i) / n,
        z = a.z + ((b.z - a.z) * i) / n;
      const c = Math.floor((x - this.minX) / CELL),
        r = Math.floor((z - this.minZ) / CELL);
      if (c < 0 || r < 0 || c >= this.cols || r >= this.rows) continue;
      for (const k of this.cellNodes[r * this.cols + c])
        if (this.flags[k] & 16 && Math.abs(this.y[k] - a.y) < 2) return true;
    }
    return false;
  }

  pos(i: number): V3 {
    return { x: this.x[i], y: this.y[i], z: this.z[i] };
  }

  /** The node under p (the highest floor sample at most `up` above p's height within `reach` cells). */
  nearest(p: V3, up = 1.6, reach = 2): number {
    const c0 = Math.floor((p.x - this.minX) / CELL),
      r0 = Math.floor((p.z - this.minZ) / CELL);
    let best = -1,
      bestD = Infinity;
    for (let ring = 0; ring <= reach && best < 0; ring++)
      for (let dr = -ring; dr <= ring; dr++)
        for (let dc = -ring; dc <= ring; dc++) {
          if (Math.max(Math.abs(dr), Math.abs(dc)) !== ring) continue;
          const r = r0 + dr,
            c = c0 + dc;
          if (r < 0 || c < 0 || r >= this.rows || c >= this.cols) continue;
          for (const n of this.cellNodes[r * this.cols + c]) {
            const dy = p.y - this.y[n];
            if (dy < -up) continue;
            const d = dm.hypot(this.x[n] - p.x, this.z[n] - p.z) + Math.max(0, dy) * 2;
            if (d < bestD) [best, bestD] = [n, d];
          }
        }
    return best;
  }

  /**
   * An item hung in a jump line (Melee's repair in the gantry gap): the lip whose launch passes through p, or -1 when
   * p stands over a floor of its own that a car can drive to it on.
   */
  through(p: V3): number {
    const under = this.nearest(p, 1.6, 1);
    if (under >= 0 && p.y - this.y[under] < 2) return -1;
    let best = -1,
      bestD = 1.6;
    for (const l of this.lips) {
      const dx = p.x - this.x[l.node],
        dz = p.z - this.z[l.node],
        dy = p.y - this.y[l.node];
      const on = dx * l.dir.x + dz * l.dir.z,
        off = Math.abs(dx * l.dir.z - dz * l.dir.x);
      if (on < 3 || on > 14 || dy < 1 || dy > 4) continue;
      if (off < bestD) [best, bestD] = [l.node, off];
    }
    return best;
  }

  private spentTick = -1;
  private spent = 0;

  /** The cached field for goal, or computed now if this tick's budget (one new field per tick) allows; else null. */
  fieldBudgeted(goal: number, tick: number): Float32Array | null {
    if (this.fields.has(goal)) return this.field(goal);
    if (tick !== this.spentTick) [this.spentTick, this.spent] = [tick, 0];
    if (this.spent >= 1) return null;
    this.spent++;
    return this.field(goal);
  }

  /** Path cost from every node to `goal` (Infinity: no way there on wheels). Cached per goal. */
  field(goal: number): Float32Array {
    let f = this.fields.get(goal);
    if (f) return f;
    f = new Float32Array(this.count).fill(Infinity);
    if (goal >= 0)
      (this.queue ??= new Buckets(this.count, this.rCost)).fill(goal, f, this.rStart, this.rFrom, this.rCost);
    if (this.fields.size > 160) this.fields.delete(this.fields.keys().next().value!);
    this.fields.set(goal, f);
    return f;
  }

  /** From node a, the next node toward the field's goal (or -1 at the goal / no way). */
  next(a: number, f: Float32Array): number {
    let best = -1,
      bestV = f[a];
    for (let k = this.fStart[a]; k < this.fStart[a + 1]; k++) {
      const b = this.fTo[k];
      if (f[b] < bestV) [best, bestV] = [b, f[b]];
    }
    return best;
  }
}

/**
 * Shortest path costs by buckets of the smallest edge's cost instead of a heap: ~5000 nodes a field, in the bots' tick,
 * so nothing is allocated per node. The costs are the only ones for which every node is the smallest of its neighbours'
 * plus the edge (rounded to float), so the order the nodes are taken in cannot show in them.
 */
class Buckets {
  private width: number;
  /** A ring of buckets longer than the longest edge: the first entry of each, the entries' node and next entry. */
  private head: Int32Array;
  private node: Int32Array;
  private link: Int32Array;
  /** The cost a node was last expanded at. */
  private done: Float32Array;

  constructor(count: number, cost: Float32Array) {
    let lo = Infinity,
      hi = 0;
    for (const c of cost) {
      if (c < lo) lo = c;
      if (c > hi) hi = c;
    }
    this.width = Math.max(lo === Infinity ? 1 : lo, hi / 4000, 1e-3);
    this.head = new Int32Array(Math.ceil(hi / this.width) + 3).fill(-1);
    this.node = new Int32Array(count * 2);
    this.link = new Int32Array(count * 2);
    this.done = new Float32Array(count);
  }

  /** `f` (all Infinity) becomes the cost from every node to `goal`; edges into node b: rStart[b] .. rStart[b + 1]. */
  fill(goal: number, f: Float32Array, rStart: Int32Array, rFrom: Int32Array, rCost: Float32Array): void {
    const { head, done } = this;
    const ring = head.length,
      inv = 1 / this.width;
    let { node, link } = this;
    done.fill(-1);
    // free entries are chained too, so the pool stays as long as the most that wait at once
    let free = -1,
      top = 0,
      live = 1;
    f[goal] = 0;
    node[top] = goal;
    link[top] = -1;
    head[0] = top++;
    for (let k = 0; live; k = k + 1 === ring ? 0 : k + 1)
      while (head[k] >= 0) {
        const e = head[k];
        head[k] = link[e];
        link[e] = free;
        free = e;
        live--;
        const b = node[e],
          db = f[b];
        if (done[b] === db) continue;
        done[b] = db;
        for (let j = rStart[b], end = rStart[b + 1]; j < end; j++) {
          const a = rFrom[j];
          const nd = db + rCost[j];
          if (nd >= f[a]) continue;
          f[a] = nd;
          let n = free;
          if (n >= 0) free = link[n];
          else {
            n = top++;
            if (n >= node.length) {
              const nn = new Int32Array(node.length * 2),
                nl = new Int32Array(node.length * 2);
              nn.set(node);
              nl.set(link);
              this.node = node = nn;
              this.link = link = nl;
            }
          }
          const at = Math.floor(f[a] * inv) % ring;
          node[n] = a;
          link[n] = head[at];
          head[at] = n;
          live++;
        }
      }
  }
}

const cache = new WeakMap<CollisionWorld, NavGrid>();
const made = new WeakMap<CollisionWorld, NavData>();
/** A grid built elsewhere for this very arena: navFor takes it instead of building one (0.1-0.3 s, x4 on a phone). */
export function giveNav(world: CollisionWorld, data: NavData): void {
  made.set(world, data);
}
/** The arena's nav grid (built once per collision world), with the fields to its fixed places (`spots`) ready. */
export function navFor(world: CollisionWorld, size: number, spots: V3[] = []): NavGrid {
  let g = cache.get(world);
  if (!g) {
    cache.set(world, (g = new NavGrid(world, size, made.get(world))));
    for (const p of spots) g.field(g.nearest(p, 1.6, 1));
  }
  return g;
}

const piles = new WeakMap<CollisionWorld, NavGrid>();
const madePiles = new WeakMap<CollisionWorld, NavData>();
/** The grid of an arena with an avalanche while its snow lies there (src/sim/slide.ts): over the mound, at its full height. */
export function giveMoundNav(world: CollisionWorld, data: NavData): void {
  madePiles.set(world, data);
}
export function moundNav(a: Arena): NavGrid | null {
  if (!a.def.slide) return null;
  let g = piles.get(a.world);
  if (!g) {
    const parts = a.movers.filter((q) => q.id === SLIDE || q.id === SLIDE_GAP);
    const was = parts.map((m) => a.world.liftOf(m.first));
    for (const m of parts) a.world.moveTris(m.first, m.count, 0, 0);
    piles.set(a.world, (g = new NavGrid(a.world, a.def.size, madePiles.get(a.world))));
    parts.forEach((m, i) => a.world.moveTris(m.first, m.count, was[i].dy, was[i].vy));
  }
  return g;
}
