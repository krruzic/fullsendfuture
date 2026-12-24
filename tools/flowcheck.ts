// Arena flow check, the owner's rule: "I should never have to back up unless I drove straight into an obvious wall".
// Headless, per arena, on the collision world and the real sim:
//   turning   every car's turning circle at 10 and 20 m/s (no handbrake), the widest one sets the radius below
//   grid      1.5 m floor samples (decks over floors), the widest car's centre must fit (rays at wheel / body height)
//   forward   a state graph (cell, heading in 45 deg steps, distance since the last turn): a car may only turn 45 deg
//             after driving R pi / 4, drop off edges and launch off lips (ballistic); never reverse. The main loop is
//             the biggest strongly connected set; TRAP = a state you can drive into but not out of, STRANDED = a state
//             a hit / respawn can leave you in (any heading) with no way out. Neither counts when a wall is within
//             R + half a car dead ahead (an obvious wall). Run at the low-speed radius (fail) and the 20 m/s one (warn).
//   pinch     gaps narrower than the widest car + 2 m between obstacles on both sides (snag), and slots a car
//             doesn't fit through that look like passages
//   spawns    facing a wall within 25 m, or not on the main loop
//   ramps     each ramp / kicker that ends in a lip: the real sim at the approach speeds its run-up allows, then
//             four recoveries (straight, brake, steer left / right): fails when every one hits a wall hard
//   walls     wall slides: along every wall at 15 m/s pressed into it, then steer away: fails when the car stops
// Writes runs/layout2/<arena>/<tag>.png (top-down map: height shaded, issues marked) and <tag>.json.
// Usage: node --experimental-transform-types tools/flowcheck.ts [arena ...|all] [--tag=now] [--no-sim]
//   [--zoom=x0,z0,x1,z1,yLo,yHi] (a close-up <tag>-zoom.png with the trapped headings as arrows)
//   [--defs=src/sim/arenas/_old.ts] (another arena set)
//   [--why=x,y,z,heading] (with --zoom: marks what a car there can reach driving forward; heading 0 = +z, 2 = +x)
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { buildArena, fenceOf, type ArenaDef } from "../src/sim/arena.ts";
import { BATTLE_ARENAS as CURRENT } from "../src/sim/arenas/battle.ts";
import { fwdOf, upOf } from "../src/sim/car.ts";
import { CAR_IDS, carTuning } from "../src/sim/cars.ts";
import type { CollisionWorld } from "../src/sim/collide.ts";
import { qYaw, type V3 } from "../src/sim/math.ts";
import { defaultTuning } from "../src/sim/tuning.ts";
import { IDLE, World, type Command } from "../src/sim/world.ts";
import { perArena } from "./lib/memo.ts";

const args = process.argv.slice(2);
const tag = args.find((a) => a.startsWith("--tag="))?.slice(6) ?? "now";
const noSim = args.includes("--no-sim");
const zoom = args
  .find((a) => a.startsWith("--zoom="))
  ?.slice(7)
  .split(",")
  .map(Number);
const why = args
  .find((a) => a.startsWith("--why="))
  ?.slice(6)
  .split(",")
  .map(Number);
const WDBG = process.env.WDBG?.split(",").map(Number);
const bits = (m: number) => {
  let k = 0;
  for (; m; m &= m - 1) k++;
  return k;
};
const names = args.filter((a) => !a.startsWith("--"));
// --defs=<module>: check another arena set (e.g. an older battle.ts copied next to the real one)
const defsArg = args.find((a) => a.startsWith("--defs="))?.slice(7);
const BATTLE_ARENAS: Record<string, ArenaDef> = defsArg
  ? (await import(new URL(defsArg, `file://${process.cwd()}/`).href)).BATTLE_ARENAS
  : CURRENT;
const list = !names.length || names[0] === "all" ? Object.keys(BATTLE_ARENAS) : names;
// one run per arena, cached while the sim and that arena are unchanged (tools/lib/memo.ts); debug views always run
await perArena({
  list,
  defs: BATTLE_ARENAS,
  files: (a) => [`runs/layout2/${a}/${tag}.png`, `runs/layout2/${a}/${tag}.json`],
  skip: !!zoom || !!why || !!defsArg || !!WDBG,
});

const CELL = 1.5;
const U = 0.75; // distance unit of the turn cooldown
const DOWN = { x: 0, y: -1, z: 0 },
  UP = { x: 0, y: 1, z: 0 };
const DIRS = Array.from({ length: 16 }, (_, i) => {
  const a = (i * Math.PI) / 8;
  return { x: Math.sin(a), y: 0, z: Math.cos(a) };
});
const D8: [number, number][] = [
  [0, 1],
  [1, 1],
  [1, 0],
  [1, -1],
  [0, -1],
  [-1, -1],
  [-1, 0],
  [-1, 1],
]; // heading h: (dc, dr) = (x, z) steps; heading 0 = +z, clockwise seen from above (+x at 2)
const RAY = 40;
/** How far ahead of a ramp's top the lane is checked for a wall. */
const LANE = 80;
const T0 = defaultTuning();
const G = T0.sim.gravity;

// ── turning circles ──

const FLAT: ArenaDef = {
  name: "flat",
  size: 600,
  prims: [{ t: "box", p: [0, -1, 0], s: [600, 2, 600] }],
  spawns: [{ p: [0, 1.2, 0], yaw: 0 }],
  weapons: [],
  powerSpots: [],
  powers: [],
};
function turnRadius(car: string, v: number): number {
  const w = new World({ arena: FLAT, players: [{ team: 0, car }], seed: 1, tuning: defaultTuning() });
  const c = w.cars[0];
  const pts: [number, number][] = [];
  for (let k = 0, n = Math.round(8 / w.dt); k < n; k++) {
    const sp = Math.hypot(c.body.vel.x, c.body.vel.z);
    const t = k * w.dt;
    w.step([
      {
        ...IDLE,
        steer: t > 3.5 ? 1 : 0,
        throttle: sp < v ? Math.min(1, (v - sp) * 0.5 + 0.2) : 0,
        brake: sp > v + 1.5 ? 0.3 : 0,
      },
    ]);
    if (t > 5.5) pts.push([c.body.pos.x, c.body.pos.z]);
  }
  // least-squares circle (Kasa)
  const mx = pts.reduce((a, p) => a + p[0], 0) / pts.length,
    mz = pts.reduce((a, p) => a + p[1], 0) / pts.length;
  let suu = 0,
    suv = 0,
    svv = 0,
    s1 = 0,
    s2 = 0;
  for (const [x, z] of pts) {
    const u = x - mx,
      q = z - mz;
    suu += u * u;
    suv += u * q;
    svv += q * q;
    s1 += (u * u * u + u * q * q) / 2;
    s2 += (q * q * q + q * u * u) / 2;
  }
  const det = suu * svv - suv * suv;
  const uc = (s1 * svv - s2 * suv) / det,
    vc = (suu * s2 - suv * s1) / det;
  return Math.sqrt(uc * uc + vc * vc + (suu + svv) / pts.length);
}

// ── grid ──

interface Edge {
  to: number;
  dir: number;
  len: number; // in U
  launch: boolean;
}
class Grid {
  cols: number;
  min: number;
  x: number[] = [];
  y: number[] = [];
  z: number[] = [];
  ny: number[] = [];
  col: number[] = [];
  free: boolean[] = [];
  /** 16 ray distances per node (min of wheel and body height), RAY = clear. */
  dist: Float32Array[] = [];
  /** Same at wheel height only. */
  low: Float32Array[] = [];
  /** Per node and heading (8): metres to a pit (no floor within 26 m below) or a quarter-pipe, RAY = none. */
  pit: Float32Array[] = [];
  cells: number[][] = [];
  out: Edge[][] = [];
  inn: { from: number; dir: number; len: number; launch: boolean }[][] = [];
  launches: { a: number; dir: number; v: number; path: [number, number][]; wall: boolean }[] = [];

  constructor(
    readonly world: CollisionWorld,
    size: number,
    readonly halfW: number,
    fence: { hx: number; hz: number } | { r: number } | null,
    killY: number,
    qpipes: { x: number; z: number; yaw: number; w: number; d: number }[] = [],
  ) {
    const inside = (x: number, z: number) =>
      !fence ||
      ("r" in fence ? Math.hypot(x, z) < fence.r - 0.5 : Math.abs(x) < fence.hx - 0.5 && Math.abs(z) < fence.hz - 0.5);
    const half = size / 2 + CELL;
    this.min = -half;
    this.cols = Math.ceil((half * 2) / CELL);
    for (let r = 0; r < this.cols; r++)
      for (let c = 0; c < this.cols; c++) {
        const list: number[] = [];
        this.cells.push(list);
        const px = this.min + (c + 0.5) * CELL,
          pz = this.min + (r + 0.5) * CELL;
        let top = 90;
        for (let layer = 0; layer < 8; layer++) {
          const hit = world.raycast({ x: px, y: top, z: pz }, DOWN, top + 45);
          if (!hit) break;
          top = hit.point.y - 0.05;
          if (hit.normal.y < 0.7) continue;
          const fy = hit.point.y;
          const above = world.raycast({ x: px, y: fy + 0.15, z: pz }, UP, 120, true);
          if (above && (above.t < 2.2 || above.normal.y > 0)) continue;
          if (fy < killY + 0.5 || !inside(px, pz)) continue;
          // not inside a solid (coplanar faces can hide its top from the headroom ray): seen from behind both ways
          const o = { x: px, y: fy + 1, z: pz };
          const hx = world.raycast(o, { x: 1, y: 0, z: 0 }, 200, true),
            hz = world.raycast(o, { x: 0, y: 0, z: -1 }, 200, true);
          if (hx && hx.normal.x > 0.5 && hz && hz.normal.z < -0.5) continue;
          list.push(this.x.length);
          this.x.push(px);
          this.y.push(fy);
          this.z.push(pz);
          this.ny.push(hit.normal.y);
          this.col.push(r * this.cols + c);
        }
      }
    const n = this.x.length;
    for (let i = 0; i < n; i++) {
      const d = new Float32Array(16),
        lo = new Float32Array(16);
      for (let k = 0; k < 16; k++) {
        lo[k] = this.ray(i, k, 0.5);
        d[k] = Math.min(lo[k], this.ray(i, k, 1.25));
      }
      this.dist.push(d);
      this.low.push(lo);
      this.free.push(d.every((v) => v > halfW));
      this.out.push([]);
      this.inn.push([]);
    }
    for (let a = 0; a < n; a++) if (this.free[a]) this.edges(a);
    // quarter-pipes count as walls you ride (and come back from): a pit-like stop in the heading's view
    const qp = qpipes.map((q) => ({
      ...q,
      c: Math.cos((q.yaw * Math.PI) / 180),
      s: Math.sin((q.yaw * Math.PI) / 180),
    }));
    const onQp = (x: number, z: number) =>
      qp.some((q) => {
        const dx = x - q.x,
          dz = z - q.z;
        const lx = dx * q.c - dz * q.s,
          lz = dx * q.s + dz * q.c;
        return Math.abs(lx) < q.w / 2 && Math.abs(lz) < q.d / 2;
      });
    for (let a = 0; a < n; a++) {
      const p = new Float32Array(8).fill(RAY);
      for (let h = 0; h < 8; h++) {
        const [dc, dr] = D8[h];
        const l = Math.hypot(dc, dr);
        for (let t = CELL; t < Math.min(RAY, this.dist[a][h * 2]); t += CELL) {
          const col = this.at(this.x[a] + (dc / l) * t, this.z[a] + (dr / l) * t);
          if (
            onQp(this.x[a] + (dc / l) * t, this.z[a] + (dr / l) * t) ||
            !col.some((k) => this.y[k] > this.y[a] - 26 && this.y[k] < this.y[a] + 3)
          ) {
            p[h] = t;
            break;
          }
        }
      }
      this.pit.push(p);
    }
  }

  private ray(i: number, k: number, h: number): number {
    const o = { x: this.x[i], y: this.y[i] + h, z: this.z[i] };
    const hit = this.world.raycast(o, DIRS[k], RAY);
    if (!hit || hit.normal.y > 0.5) return RAY;
    return hit.t;
  }

  at(x: number, z: number): number[] {
    const c = Math.floor((x - this.min) / CELL),
      r = Math.floor((z - this.min) / CELL);
    if (c < 0 || r < 0 || c >= this.cols || r >= this.cols) return [];
    return this.cells[r * this.cols + c];
  }
  /** The node under p (highest at most `up` above p). */
  nearest(p: V3, up = 1.6): number {
    let best = -1,
      bd = Infinity;
    for (let dr = -1; dr <= 1; dr++)
      for (let dc = -1; dc <= 1; dc++)
        for (const k of this.at(p.x + dc * CELL, p.z + dr * CELL)) {
          const dy = p.y - this.y[k];
          if (dy < -up) continue;
          const d = Math.hypot(this.x[k] - p.x, this.z[k] - p.z) + Math.max(0, dy) * 2 + (this.free[k] ? 0 : 3);
          if (d < bd) [best, bd] = [k, d];
        }
    return best;
  }

  private add(a: number, b: number, dir: number, len: number, launch: boolean) {
    if (this.out[a].some((e) => e.to === b && e.dir === dir)) return;
    this.out[a].push({ to: b, dir, len, launch });
    this.inn[b].push({ from: a, dir, len, launch });
  }

  private drivable(a: number, b: number): boolean {
    const ax = this.x[a],
      ay = this.y[a],
      az = this.z[a],
      bx = this.x[b],
      by = this.y[b],
      bz = this.z[b];
    if (!this.world.clear({ x: ax, y: ay + 0.6, z: az }, { x: bx, y: by + 0.6, z: bz })) return false;
    let prev = ay;
    for (let i = 1; i < 4; i++) {
      const t = i / 4;
      const hit = this.world.raycast(
        { x: ax + (bx - ax) * t, y: Math.max(ay, by) + 1.2, z: az + (bz - az) * t },
        DOWN,
        3.5,
      );
      if (!hit || hit.normal.y < 0.6 || Math.abs(hit.point.y - prev) > 0.42) return false;
      prev = hit.point.y;
    }
    return Math.abs(by - prev) <= 0.42;
  }

  private edges(a: number) {
    const c0 = this.col[a] % this.cols,
      r0 = Math.floor(this.col[a] / this.cols);
    for (let h = 0; h < 8; h++) {
      const [dc, dr] = D8[h];
      const c = c0 + dc,
        r = r0 + dr;
      if (c < 0 || r < 0 || c >= this.cols || r >= this.cols) continue;
      const d = Math.hypot(dc, dr) * CELL;
      const len = h % 2 ? 3 : 2;
      let walked = false,
        drop = -1;
      for (const b of this.cells[r * this.cols + c]) {
        const dy = this.y[b] - this.y[a];
        if (Math.abs(dy) <= 0.75 * d) {
          if (this.free[b] && this.drivable(a, b)) {
            this.add(a, b, h, len, false);
            walked = true;
          }
        } else if (dy < 0 && (drop < 0 || this.y[b] > this.y[drop])) drop = b;
      }
      if (walked) continue;
      // nothing level ahead: drop off / launch, if not into a wall
      const o = { x: this.x[a], y: this.y[a] + 0.8, z: this.z[a] };
      if (!this.world.clear(o, { x: o.x + dc * CELL * 1.5, y: o.y, z: o.z + dr * CELL * 1.5 })) continue;
      if (drop >= 0 && this.free[drop] && this.y[a] - this.y[drop] < 26) this.add(a, drop, h, len, false);
      this.launch(a, h);
    }
  }

  /** Ballistic flights off an edge along heading h at a few speeds (pitch from the floor behind). */
  private launch(a: number, h: number) {
    const [dc, dr] = D8[h];
    const l = Math.hypot(dc, dr);
    const ux = dc / l,
      uz = dr / l;
    const back = this.nearest({ x: this.x[a] - ux * CELL * 2, y: this.y[a] + 1, z: this.z[a] - uz * CELL * 2 }, 2);
    const slope =
      back >= 0
        ? (this.y[a] - this.y[back]) / Math.max(1, Math.hypot(this.x[a] - this.x[back], this.z[a] - this.z[back]))
        : 0;
    const pitch = Math.atan(Math.max(0, Math.min(1.2, slope)));
    for (const v of [12, 20, 28]) {
      let p = { x: this.x[a], y: this.y[a] + 0.6, z: this.z[a] };
      let vel = { x: ux * Math.cos(pitch) * v, y: Math.sin(pitch) * v, z: uz * Math.cos(pitch) * v };
      const path: [number, number][] = [[p.x, p.z]];
      for (let t = 0; t < 6; t += 0.04) {
        const np = { x: p.x + vel.x * 0.04, y: p.y + vel.y * 0.04, z: p.z + vel.z * 0.04 };
        vel = { x: vel.x, y: vel.y - G * 0.04, z: vel.z };
        const dx = np.x - p.x,
          dy = np.y - p.y,
          dz = np.z - p.z;
        const ll = Math.hypot(dx, dy, dz);
        const hit = this.world.raycast(p, { x: dx / ll, y: dy / ll, z: dz / ll }, ll);
        path.push([np.x, np.z]);
        if (hit) {
          if (hit.normal.y > 0.7) {
            const b = this.nearest(hit.point, 1);
            if (
              b >= 0 &&
              b !== a &&
              this.free[b] &&
              Math.hypot(this.x[b] - this.x[a], this.z[b] - this.z[a]) > CELL * 1.5
            )
              this.add(a, b, h, 2, true);
            this.launches.push({ a, dir: h, v, path, wall: false });
          } else this.launches.push({ a, dir: h, v, path, wall: true });
          break;
        }
        if (np.y < -60) break;
        p = np;
      }
    }
  }
}

// ── forward state graph ──

interface Flow {
  K: number;
  main: Uint8Array; // per state: 1 forward-reachable from the main loop, 2 can reach it, 3 both
  trapped: Map<number, number>; // node -> bitmask of headings trapped
  stranded: Map<number, number>;
  visited: Uint8Array;
  /** Nodes forward-reachable from one state (debugging a trap: --why). */
  reach: (n: number, h: number) => Set<number>;
}
function flow(g: Grid, R: number, seeds: [number, number][], D0: number, extraVisit: number[]): Flow {
  const N = g.x.length;
  const K = Math.ceil((R * Math.PI) / 4 / U);
  const C = K + 1;
  const S = N * 8 * C;
  const id = (n: number, h: number, c: number) => (n * 8 + h) * C + c;
  const succ = (s: number, f: (t: number) => void) => {
    const c = s % C,
      h = Math.floor(s / C) % 8,
      a = Math.floor(s / C / 8);
    for (const e of g.out[a]) {
      if (e.launch) {
        if (e.dir === h) f(id(e.to, h, 0));
        else if (c === 0 && (e.dir === ((h + 1) & 7) || e.dir === ((h + 7) & 7))) f(id(e.to, e.dir, 0));
      } else if (e.dir === h) f(id(e.to, h, Math.max(0, c - e.len)));
      else if (c === 0 && (e.dir === ((h + 1) & 7) || e.dir === ((h + 7) & 7)))
        f(id(e.to, e.dir, Math.max(0, K - e.len)));
    }
  };
  const pred = (s: number, f: (t: number) => void) => {
    const c = s % C,
      h = Math.floor(s / C) % 8,
      b = Math.floor(s / C / 8);
    for (const e of g.inn[b]) {
      if (e.dir !== h) continue;
      if (e.launch) {
        if (c !== 0) continue;
        for (let k = 0; k < C; k++) f(id(e.from, h, k));
        f(id(e.from, (h + 1) & 7, 0));
        f(id(e.from, (h + 7) & 7, 0));
        continue;
      }
      if (c > 0) {
        if (c + e.len <= K) f(id(e.from, h, c + e.len));
      } else for (let k = 0; k <= Math.min(e.len, K); k++) f(id(e.from, h, k));
      if (c === Math.max(0, K - e.len)) {
        f(id(e.from, (h + 1) & 7, 0));
        f(id(e.from, (h + 7) & 7, 0));
      }
    }
  };
  const bfs = (start: number[], next: typeof succ): Uint8Array => {
    const seen = new Uint8Array(S);
    const q = new Int32Array(S);
    let qh = 0,
      qt = 0;
    for (const s of start) if (!seen[s]) ((seen[s] = 1), (q[qt++] = s));
    while (qh < qt) {
      const s = q[qh++];
      next(s, (t) => {
        if (!seen[t]) ((seen[t] = 1), (q[qt++] = t));
      });
    }
    return seen;
  };
  // the main loop: the biggest F & B among the seeds
  let best: { F: Uint8Array; B: Uint8Array; n: number } | null = null;
  const tried = new Set<number>();
  for (const [n, h] of seeds) {
    if (n < 0) continue;
    const s = id(n, h, 0);
    if (best && best.F[s] && best.B[s]) continue;
    if (tried.has(s)) continue;
    tried.add(s);
    const F = bfs([s], succ),
      B = bfs([s], pred);
    let cnt = 0;
    for (let i = 0; i < S; i++) if (F[i] && B[i]) cnt++;
    if (!best || cnt > best.n) best = { F, B, n: cnt };
  }
  const main = new Uint8Array(S);
  const visited = new Uint8Array(N);
  const trapped = new Map<number, number>(),
    stranded = new Map<number, number>();
  const reach = (n: number, h: number) => {
    const F = bfs([id(n, h, 0)], succ);
    const out = new Set<number>();
    for (let i = 0; i < S; i++) if (F[i]) out.add(Math.floor(i / C / 8));
    return out;
  };
  if (!best) return { K, main, trapped, stranded, visited, reach };
  for (let i = 0; i < S; i++) {
    main[i] = (best.F[i] ? 1 : 0) | (best.B[i] ? 2 : 0);
    if (best.F[i]) visited[Math.floor(i / C / 8)] = 1;
  }
  // places a car reaches by air (pickup decks) count as visited too: their undirected component
  const stack = extraVisit.filter((n) => n >= 0);
  for (const n of stack) visited[n] = 1;
  while (stack.length) {
    const a = stack.pop()!;
    for (const e of g.out[a]) if (!visited[e.to]) ((visited[e.to] = 1), stack.push(e.to));
    for (const e of g.inn[a]) if (!visited[e.from]) ((visited[e.from] = 1), stack.push(e.from));
  }
  for (let n = 0; n < N; n++) {
    if (!visited[n] || !g.free[n]) continue;
    for (let h = 0; h < 8; h++) {
      // an obvious wall: dead ahead (or 22.5 deg either side: into a corner) or a pit within D0
      const dd = g.dist[n];
      if (Math.min(dd[h * 2], dd[(h * 2 + 1) % 16], dd[(h * 2 + 15) % 16], g.pit[n][h]) <= D0) continue;
      let inF = false;
      for (let c = 0; c < C; c++) if (main[id(n, h, c)] & 1) inF = true;
      const tr = inF && !(main[id(n, h, 0)] & 2);
      if (tr) trapped.set(n, (trapped.get(n) ?? 0) | (1 << h));
      else if (!(main[id(n, h, 0)] & 2)) stranded.set(n, (stranded.get(n) ?? 0) | (1 << h));
    }
  }
  return { K, main, trapped, stranded, visited, reach };
}

/** Connected groups of flagged nodes (8-neighbour cells, similar height). */
function clusters(
  g: Grid,
  nodes: Iterable<number>,
  min: number,
): { nodes: number[]; x: number; y: number; z: number }[] {
  const set = new Set(nodes);
  const out: { nodes: number[]; x: number; y: number; z: number }[] = [];
  const done = new Set<number>();
  for (const s of set) {
    if (done.has(s)) continue;
    const grp: number[] = [];
    const st = [s];
    done.add(s);
    while (st.length) {
      const a = st.pop()!;
      grp.push(a);
      for (let dr = -1; dr <= 1; dr++)
        for (let dc = -1; dc <= 1; dc++)
          for (const b of g.at(g.x[a] + dc * CELL, g.z[a] + dr * CELL))
            if (set.has(b) && !done.has(b) && Math.abs(g.y[b] - g.y[a]) < 2) (done.add(b), st.push(b));
    }
    if (grp.length < min) continue;
    const m = (k: number[]) => k.reduce((a, b) => a + b, 0) / k.length;
    out.push({ nodes: grp, x: m(grp.map((k) => g.x[k])), y: m(grp.map((k) => g.y[k])), z: m(grp.map((k) => g.z[k])) });
  }
  return out.sort((a, b) => b.nodes.length - a.nodes.length);
}

// ── real-sim tests ──

function simWorld(def: ArenaDef, car: string): World {
  return new World({ arena: def, players: [{ team: 0, car }], seed: 1, tuning: defaultTuning() });
}
function place(w: World, p: V3, yawDeg: number, v: number) {
  const b = w.cars[0].body;
  b.pos = { ...p };
  b.q = qYaw((yawDeg * Math.PI) / 180);
  const a = (yawDeg * Math.PI) / 180;
  b.vel = { x: Math.sin(a) * v, y: 0, z: Math.cos(a) * v };
  b.w = { x: 0, y: 0, z: 0 };
}
const hsp = (w: World) => Math.hypot(w.cars[0].body.vel.x, w.cars[0].body.vel.z);

interface RampRes {
  x: number;
  z: number;
  yaw: number;
  y: number;
  runup: number;
  /** Runs onto a level (not a lip). */
  joins: boolean;
  /** The approach speed at the top, the wall across the lane ahead of the top / landing and the stopping distance. */
  vApp: number;
  wall: number;
  stop: number;
  from?: [number, number, number];
  vDown?: number;
  wallDown?: number;
  stopDown?: number;
  speeds: {
    v: number;
    ok: string | null;
    crash: number;
    land: [number, number] | null;
    why: string;
    counts: boolean;
  }[];
  bad: boolean;
}
const POLICIES: [string, Partial<Command>][] = [
  ["straight", { throttle: 0.6 }],
  ["brake", { brake: 1 }],
  ["left", { steer: -1, throttle: 0.5 }],
  ["right", { steer: 1, throttle: 0.5 }],
  ["veer left", { steer: -0.35, throttle: 0.4 }],
  ["veer right", { steer: 0.35, throttle: 0.4 }],
  ["brake left", { steer: -0.5, brake: 0.6 }],
  ["brake right", { steer: 0.5, brake: 0.6 }],
];
/** A wall across the car's lane (3 rays 3 m apart) from p along (dx, dz): the farthest head-on hit, LANE if any ray
 * is clear or meets a glancing face (a deflector) first. The air fence over the perimeter counts. */
function laneWall(W: CollisionWorld, def: ArenaDef, from: V3, dx: number, dz: number): number {
  const fence = fenceOf(def);
  const lane = [-3, 0, 3].map((o) => {
    let best = LANE,
      glance = LANE;
    const px = from.x + dz * o,
      pz = from.z - dx * o;
    for (const hy of [0.5, 0.9]) {
      const hit = W.raycast({ x: px, y: from.y + hy, z: pz }, { x: dx, y: 0, z: dz }, LANE);
      if (!hit || hit.normal.y >= 0.5) continue;
      // head-on walls only: one at 40+ degrees to the lane (a deflector) steers you along it
      if (-(hit.normal.x * dx + hit.normal.z * dz) > 0.77) best = Math.min(best, hit.t);
      else glance = Math.min(glance, hit.t);
    }
    if (fence && "hx" in fence) {
      if (dx > 0.77) best = Math.min(best, (fence.hx - px) / dx);
      if (dx < -0.77) best = Math.min(best, (-fence.hx - px) / dx);
      if (dz > 0.77) best = Math.min(best, (fence.hz - pz) / dz);
      if (dz < -0.77) best = Math.min(best, (-fence.hz - pz) / dz);
    }
    return glance < best ? LANE : best;
  });
  return Math.max(...lane);
}
/** Room to brake to 10 m/s (after a 0.4 s reaction) and then turn away at that speed's radius. */
const stopRoom = (v: number) => Math.max(0, v * v - 100) / (2 * BRAKE) + 0.4 * v + turnLow + longest / 2;

function rampTests(def: ArenaDef, g: Grid, car: string, canGoOn: (p: V3, heading: number) => boolean): RampRes[] {
  const res: RampRes[] = [];
  const W = buildArena(def).world;
  for (const p of def.prims) {
    if (p.t !== "ramp" || p.deco || p.ghost) continue;
    const shape = p.shape ?? "ease";
    if (shape === "qpipe") continue;
    const yaw = p.yaw ?? 0;
    const a = (yaw * Math.PI) / 180;
    const fx = Math.sin(a),
      fz = Math.cos(a);
    const topY = p.p[1] + (p.base ?? 0) + p.h;
    const end = p.d / 2 + (p.top ?? 0);
    const lip = { x: p.p[0] + fx * end, y: topY, z: p.p[2] + fz * end };
    // a lip, or does it run onto a level (a floor at the top's height just beyond)? Both are driven: a ramp onto a
    // narrow roof that faces a wall is as bad as a kicker into one; on a level the run-out starts at the top
    const beyond = g.nearest({ x: lip.x + fx * 2.5, y: topY + 0.5, z: lip.z + fz * 2.5 }, 1.2);
    const joins = shape !== "kicker" && beyond >= 0 && Math.abs(g.y[beyond] - topY) < 0.8;
    if (p.h < 0.4) continue;
    const foot = { x: p.p[0] - fx * (p.d / 2), z: p.p[2] - fz * (p.d / 2) };
    const fy = W.raycast({ x: foot.x - fx, y: p.p[1] + 3, z: foot.z - fz }, DOWN, 10)?.point.y ?? p.p[1];
    // the run-up: walk back along the floor from the foot (slopes too) while it stays drivable
    let runup = 0,
      yStart = fy;
    {
      let px = foot.x,
        py = fy,
        pz = foot.z;
      while (runup < 120) {
        const nx = px - fx * CELL,
          nz = pz - fz * CELL;
        const n = g.nearest({ x: nx, y: py + 1.2, z: nz }, 1.6);
        if (n < 0 || Math.abs(g.y[n] - py) > 0.75 * CELL || !g.free[n]) break;
        if (!W.clear({ x: px, y: py + 0.8, z: pz }, { x: nx, y: g.y[n] + 0.8, z: nz })) break;
        [px, py, pz] = [nx, g.y[n], nz];
        runup += CELL;
      }
      yStart = py;
    }
    // speed at the lip: accelerating over the run-up and the ramp itself, plus the drop from the start of the run-up
    // to the lip (minus when it climbs)
    const vReach = Math.min(
      45,
      Math.sqrt(Math.max(16, 2 * 9 * (Math.max(4, runup - 4) + p.d) + 2 * G * (yStart - topY))),
    );
    const speeds = [14, 22, 30, 38].filter((v) => v <= Math.max(14, vReach + 4));
    const r: RampRes = {
      joins,
      vApp: 0,
      wall: LANE,
      stop: 0,
      x: p.p[0],
      z: p.p[2],
      yaw,
      y: topY,
      runup,
      speeds: [],
      bad: false,
    };
    for (const v of speeds) {
      let best: string | null = null,
        why = "",
        worst = 0,
        land: [number, number] | null = null;
      for (const [pname, pol] of POLICIES) {
        const w = simWorld(def, car);
        const start = Math.min(10, Math.max(2, Math.min(runup - 4, 10)));
        const sx0 = foot.x - fx * start,
          sz0 = foot.z - fz * start;
        const sn = g.nearest({ x: sx0, y: fy + 1.2 + start * 0.45, z: sz0 }, 0.5);
        place(w, { x: sx0, y: (sn >= 0 ? g.y[sn] : fy) + 1.0, z: sz0 }, yaw, v);
        let touch: [number, number] | null = null;
        let air = false,
          landed = -1,
          crash = 0,
          dead = false,
          crashAt = "";
        const hist: number[] = [];
        const track: [number, number][] = [];
        const n = Math.round(9 / w.dt);
        for (let k = 0; k < n; k++) {
          const b = w.cars[0].body;
          const down = b.wheels.filter((q) => q.contact).length;
          const sp = hsp(w);
          let cmd: Command = { ...IDLE, throttle: sp < v ? 1 : 0.3 };
          if (landed >= 0) cmd = { ...IDLE, ...pol };
          // in the air a player levels the car with the pitch stick (+1 = nose down)
          if (down === 0) {
            const f = fwdOf(b.q);
            cmd = {
              ...cmd,
              pitch: Math.max(-1, Math.min(1, (f.y - Math.max(-0.35, Math.min(0.1, b.vel.y / 40))) * 5)),
            };
          }
          w.step([cmd]);
          if (w.cars[0].hp <= 0 || w.events.some((e) => e.type === "kill")) dead = true;
          const nd = w.cars[0].body.wheels.filter((q) => q.contact).length;
          if (!air && nd === 0 && k > 10) air = true;
          if (air && !touch && nd >= 1) touch = [b.pos.x, b.pos.z];
          if (air && landed < 0 && nd >= 3) {
            landed = k;
            land = touch ?? [b.pos.x, b.pos.z];
          }
          // over the top of a ramp onto a level without leaving the ground: the run-out starts here
          if (joins && landed < 0 && !air && (b.pos.x - lip.x) * fx + (b.pos.z - lip.z) * fz > 1) {
            landed = k;
            land = [b.pos.x, b.pos.z];
          }
          hist.push(hsp(w));
          track.push([w.cars[0].body.pos.x, w.cars[0].body.pos.z]);
          if ((air || landed >= 0) && hist.length > 6) {
            const loss = hist[hist.length - 7] - hist[hist.length - 1];
            if (loss > 7 && b.bodyContact) {
              if (!crash) crashAt = `${b.pos.x.toFixed(0)},${b.pos.y.toFixed(0)},${b.pos.z.toFixed(0)}`;
              crash = Math.max(crash, loss);
            }
          }
          if (landed >= 0 && k - landed > 4 / w.dt) break;
          if (dead) break;
          void down;
        }
        worst = Math.max(worst, crash);
        const up = upOf(w.cars[0].body.q).y;
        // a knock that leaves the car going (12 m in the last 2 s) is a deflection, not a stop
        const going =
          track.length > 2 / w.dt &&
          Math.hypot(
            track[track.length - 1][0] - track[track.length - Math.round(2 / w.dt)][0],
            track[track.length - 1][1] - track[track.length - Math.round(2 / w.dt)][1],
          ) > 12;
        // and then: still rolling, or stopped where it can drive on forward (not nose to a wall it must back off)
        const eb = w.cars[0].body;
        const ef = fwdOf(eb.q);
        const onward = hsp(w) > 5 || canGoOn(eb.pos, Math.atan2(ef.x, ef.z));
        if (!onward && !why.includes("stuck")) why += (why ? ", " : "") + `${pname} stuck facing a wall`;
        if ((!crash || going) && onward && !dead && up > 0.5 && landed >= 0) {
          best = pname;
          break;
        }
        why +=
          (why ? ", " : "") +
          `${pname} ` +
          (crash ? `hit ${crash.toFixed(0)} at ${crashAt}` : dead ? "fell" : landed < 0 ? "no landing" : "flipped");
      }
      // speeds up to 30 m/s (or what the run-up allows) count; faster ones are listed only
      const counts = v <= Math.max(14, Math.min(30, vReach));
      r.speeds.push({ v, ok: best, crash: worst, land, why: best ? "" : why, counts });
      if (!best && counts) r.bad = true;
    }
    // the top (or where it lands at the approach speed) must not face a wall across the lane closer than the car
    // can stop from the approach speed (an approach that swings in from the side gets 30 m of run-up)
    const runup2 = Math.max(runup, 30);
    r.vApp = Math.min(30, Math.sqrt(Math.max(16, 2 * 9 * (runup2 - 4 + p.d) + 2 * G * (yStart - topY))));
    let from = { x: lip.x, y: topY, z: lip.z };
    if (!joins) {
      const at = r.speeds.filter((q) => q.land && q.v <= r.vApp + 4).pop();
      if (at?.land) {
        const n = g.nearest({ x: at.land[0], y: topY + 1, z: at.land[1] }, 30);
        from = { x: at.land[0], y: n >= 0 ? g.y[n] : topY, z: at.land[1] };
      }
    }
    r.wall = laneWall(W, def, from, fx, fz);
    // a ramp whose top faces a wall closer than it takes to brake and turn leaves you stopped nose to it (reversing)
    r.stop = stopRoom(r.vApp);
    // and down it: over the top at 15 m/s, gaining the drop, the foot must not face a wall closer either
    if (joins) {
      r.vDown = Math.min(30, Math.sqrt(225 + 2 * G * p.h));
      r.wallDown = laneWall(W, def, { x: foot.x, y: fy, z: foot.z }, -fx, -fz);
      r.stopDown = stopRoom(r.vDown);
      if (r.wallDown < r.stopDown) r.bad = true;
    }
    r.from = [from.x, from.y, from.z];
    // (lips: the landing and its run-out are what the sims above judge)
    if (joins && r.wall < r.stop) r.bad = true;
    res.push(r);
  }
  return res;
}

/** Slide along every wall (15 m/s, pressed in), then steer away: where the car stops. */
function wallTests(def: ArenaDef, g: Grid, f: Flow, car: string): { x: number; y: number; z: number; yaw: number }[] {
  const W = g.world;
  const bad: { x: number; y: number; z: number; yaw: number }[] = [];
  const picked: number[] = [];
  for (let n = 0; n < g.x.length; n++) {
    if (!f.visited[n] || !g.free[n] || g.ny[n] < 0.98) continue;
    const d = g.dist[n];
    // a wall on one side (within 2.4 m) at 90 deg of a clear run of 20 m along it
    let side = -1;
    for (let k = 0; k < 16; k += 4) if (d[k] < 2.4) side = k;
    if (side < 0) continue;
    if (picked.some((m) => Math.hypot(g.x[m] - g.x[n], g.z[m] - g.z[n]) < 12 && Math.abs(g.y[m] - g.y[n]) < 2))
      continue;
    picked.push(n);
  }
  for (const n of picked) {
    const d = g.dist[n];
    let side = 0;
    for (let k = 0; k < 16; k += 4) if (d[k] < 2.4) side = k;
    for (const along of [(side + 4) % 16, (side + 12) % 16]) {
      // clear far enough ahead that the turn-out starts well before any end wall (that one would be obvious)
      if (d[along] < 15 + turnLow + longest / 2 + 3) continue;
      // a real wall: still there 4.5 m behind and ahead along the slide
      const run = [-4.5, 4.5].every((t) => {
        const m = g.nearest({ x: g.x[n] + DIRS[along].x * t, y: g.y[n] + 0.5, z: g.z[n] + DIRS[along].z * t });
        return m >= 0 && g.dist[m][side] < 3.2;
      });
      if (!run) continue;
      const yaw = along * 22.5;
      const into = along === (side + 4) % 16 ? 1 : -1; // steer toward the wall side (steer + turns toward lower angles)
      let okAny = false;
      // turn-outs: hard (52 deg), soft (26 deg), a lane change (26 deg out, then parallel again), straight on, and a
      // turn toward the wall's side once it ends (an exit beside the wall: a ramp, an open lip)
      for (const [turnTo, back, toward] of [
        [0.9, false, false],
        [0.45, false, false],
        [0.45, true, false],
        [0, false, false],
        [0.9, false, true],
      ] as const) {
        const w = simWorld(def, car);
        place(w, { x: g.x[n], y: g.y[n] + 1.0, z: g.z[n] }, yaw, 15);
        let stopped = 0;
        const y0 = (yaw * Math.PI) / 180;
        let away = false,
          parallel = false;
        for (let k = 0, m = Math.round(4 / w.dt); k < m; k++) {
          const t = k * w.dt;
          const fw = fwdOf(w.cars[0].body.q);
          const hd = Math.atan2(fw.x, fw.z) - y0;
          const dev = Math.abs(Math.atan2(Math.sin(hd), Math.cos(hd)));
          if (t >= 1 && dev >= turnTo) away = true;
          if (back && away && dev < 0.06) parallel = true;
          // the turn toward the wall's side waits for the wall to end (nothing there within 4 m)
          let gone = !toward;
          if (toward && t >= 1) {
            const b = w.cars[0].body;
            const sd = DIRS[(along + (into > 0 ? 12 : 4)) % 16];
            gone = !W.raycast({ x: b.pos.x, y: b.pos.y, z: b.pos.z }, sd, 4);
          }
          const thr = hsp(w) < 15 ? 1 : 0;
          const out = toward ? -1 : 1;
          const steer = t < 1 ? 0.2 * into : !gone ? 0 : !away ? -into * out : back && !parallel ? into * out * 0.6 : 0;
          const cmd: Command = { ...IDLE, throttle: thr, steer };
          w.step([cmd]);
          if (t > 1.7 && hsp(w) < 3) stopped += w.dt;
          if (WDBG && Math.hypot(g.x[n] - WDBG[0], g.z[n] - WDBG[1]) < 1.2 && k % 15 === 0) {
            const bp = w.cars[0].body.pos;
            console.log(
              `wdbg along ${along} turn ${turnTo} t ${t.toFixed(2)} ${bp.x.toFixed(1)} ${bp.y.toFixed(1)} ${bp.z.toFixed(1)} v ${hsp(w).toFixed(1)}`,
            );
          }
        }
        if (stopped < 1 && w.cars[0].body.pos.y > (def.killY ?? T0.sim.killY) + 1) {
          okAny = true;
          break;
        }
      }
      if (!okAny) bad.push({ x: g.x[n], y: g.y[n], z: g.z[n], yaw });
    }
  }
  return bad;
}

// ── the map ──

class Img {
  px: Uint8Array;
  constructor(
    readonly w: number,
    readonly h: number,
  ) {
    this.px = new Uint8Array(w * h * 3);
  }
  set(x: number, y: number, c: [number, number, number], a = 1) {
    x = Math.round(x);
    y = Math.round(y);
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return;
    const i = (y * this.w + x) * 3;
    for (let k = 0; k < 3; k++) this.px[i + k] = Math.round(this.px[i + k] * (1 - a) + c[k] * a);
  }
  line(x0: number, y0: number, x1: number, y1: number, c: [number, number, number], th = 1) {
    const n = Math.ceil(Math.hypot(x1 - x0, y1 - y0)) + 1;
    for (let i = 0; i <= n; i++) {
      const x = x0 + ((x1 - x0) * i) / n,
        y = y0 + ((y1 - y0) * i) / n;
      for (let dy = -th + 1; dy < th; dy++) for (let dx = -th + 1; dx < th; dx++) this.set(x + dx, y + dy, c);
    }
  }
  disc(x: number, y: number, r: number, c: [number, number, number], a = 1) {
    for (let dy = -r; dy <= r; dy++)
      for (let dx = -r; dx <= r; dx++) if (dx * dx + dy * dy <= r * r) this.set(x + dx, y + dy, c, a);
  }
  save(file: string, labels: { x: number; y: number; t: string; c: string }[]) {
    const ppm = file.replace(/\.png$/, ".ppm");
    writeFileSync(ppm, Buffer.concat([Buffer.from(`P6 ${this.w} ${this.h} 255\n`), Buffer.from(this.px)]));
    const draw: string[] = [];
    for (const l of labels) draw.push("-fill", l.c, "-annotate", `+${Math.round(l.x)}+${Math.round(l.y)}`, l.t);
    execFileSync("magick", [ppm, "-pointsize", "13", "-stroke", "none", ...draw, file]);
    execFileSync("rm", [ppm]);
  }
}

// ── per arena ──

const PREFIX: Record<string, string> = {
  trap: "T",
  stranded: "S",
  pinch: "P",
  slot: "N",
  wallstop: "W",
  ramp: "R",
  spawn: "O",
  corner: "C",
  air: "A",
};

const turnLow = Math.max(...CAR_IDS.map((c) => turnRadius(c, 10)));
const turnMid = Math.max(...CAR_IDS.map((c) => turnRadius(c, 20)));
const dims = CAR_IDS.map((c) => carTuning(defaultTuning(), c).car);
const widest = Math.max(...dims.map((d) => d.width));
const longest = Math.max(...dims.map((d) => d.length));
const wideCar = CAR_IDS[dims.findIndex((d) => d.width === widest)];
const slowCar = CAR_IDS.reduce((a, c) => (turnRadius(c, 10) > turnRadius(a, 10) ? c : a), CAR_IDS[0]);
/** Braking deceleration (m/s^2): the weakest car, full brake from 25 m/s on the flat (arcade brakes: ~26). */
const BRAKE = Math.min(
  ...CAR_IDS.map((car) => {
    const w = new World({ arena: FLAT, players: [{ team: 0, car }], seed: 1, tuning: defaultTuning() });
    const b = w.cars[0].body;
    b.vel = { x: 0, y: 0, z: 25 };
    for (let k = 0; k < 60; k++) w.step([{ ...IDLE, throttle: 1 }]);
    const v0 = hsp(w),
      z0 = b.pos.z;
    for (let k = 0; k < 600 && hsp(w) > 1; k++) w.step([{ ...IDLE, brake: 1 }]);
    return (v0 * v0) / (2 * Math.max(1, b.pos.z - z0));
  }),
);
console.log(
  `turning circle (widest of ${CAR_IDS.length} cars): R ${turnLow.toFixed(1)} m at 10 m/s, ${turnMid.toFixed(1)} m at 20 m/s; widest car ${widest} m (${wideCar}), longest ${longest} m; sim car ${slowCar}; braking ${BRAKE.toFixed(1)} m/s^2`,
);

const summary: Record<string, unknown> = {};
for (const name of list) {
  const t0 = performance.now();
  const def = BATTLE_ARENAS[name];
  const arena = buildArena(def);
  const qpipes = def.prims.flatMap((p) =>
    p.t === "ramp" && p.shape === "qpipe" && !p.deco ? [{ x: p.p[0], z: p.p[2], yaw: p.yaw ?? 0, w: p.w, d: p.d }] : [],
  );
  const g = new Grid(arena.world, def.size, widest / 2 + 0.1, fenceOf(def), def.killY ?? T0.sim.killY, qpipes);
  const yawH = (y: number) => (((Math.round(y / 45) % 8) + 8) % 8) as number;
  const spawnNodes = def.spawns.map((s) => g.nearest({ x: s.p[0], y: s.p[1], z: s.p[2] }));
  const seeds: [number, number][] = [];
  spawnNodes.forEach((n, i) => {
    for (let h = 0; h < 8; h++) seeds.push([n, (yawH(def.spawns[i].yaw) + h) & 7]);
  });
  const spots = [...def.weapons.map((w) => w.p), ...def.powerSpots].map((p) =>
    g.nearest({ x: p[0], y: p[1], z: p[2] }),
  );
  const D0 = turnLow + longest / 2;
  const low = flow(g, turnLow, seeds, D0, spots);
  const mid = flow(g, turnMid, seeds, turnMid + longest / 2, spots);
  // a trapped group whose every state has a wall within 24 m dead ahead is a corner you drove into (reported, not a
  // failure); one with a longer view ahead (24 m) is a dead end / funnel
  const farAhead = (m: Map<number, number>, nodes: number[]) =>
    Math.max(
      ...nodes.map((n) =>
        Math.max(...[0, 1, 2, 3, 4, 5, 6, 7].map((h) => (m.get(n)! & (1 << h) ? g.dist[n][h * 2] : 0))),
      ),
    );
  const trapAll = clusters(g, low.trapped.keys(), 3);
  const trap = trapAll.filter((c) => farAhead(low.trapped, c.nodes) >= 24);
  const corner = trapAll.filter((c) => !trap.includes(c));
  const strandAll = clusters(g, low.stranded.keys(), 3);
  const strand = strandAll.filter((c) => farAhead(low.stranded, c.nodes) >= 24);
  const trapMid = clusters(g, mid.trapped.keys(), 6);
  // pinches and slots
  const pinchN: number[] = [],
    slotN: number[] = [];
  for (let n = 0; n < g.x.length; n++) {
    if (!low.visited[n] && !g.free[n]) {
      // a slot: a node next to visited ground a car doesn't fit
      let near = false;
      for (let dr = -1; dr <= 1 && !near; dr++)
        for (let dc = -1; dc <= 1 && !near; dc++)
          for (const b of g.at(g.x[n] + dc * CELL, g.z[n] + dr * CELL)) if (low.visited[b]) near = true;
      if (!near) continue;
    } else if (!low.visited[n]) continue;
    const d = g.low[n];
    for (let k = 0; k < 8; k++) {
      const wid = d[k] + d[k + 8];
      if (d[k] > 3.5 || d[k + 8] > 3.5) continue;
      const o1 = d[(k + 4) % 16],
        o2 = d[(k + 12) % 16];
      if (o1 < 6 || o2 < 6) continue;
      if (wid < widest + 0.15 && wid > 0.8) slotN.push(n);
      else if (wid < widest + 2) pinchN.push(n);
      break;
    }
  }
  const pinch = clusters(g, pinchN, 1),
    slot = clusters(g, slotN, 1);
  // spawns
  const spawnBad: { i: number; ahead: number; onLoop: boolean }[] = [];
  def.spawns.forEach((s, i) => {
    const a = (s.yaw * Math.PI) / 180;
    const hit = arena.world.raycast(
      { x: s.p[0], y: s.p[1] + 0.2, z: s.p[2] },
      { x: Math.sin(a), y: 0, z: Math.cos(a) },
      40,
    );
    const ahead = hit && hit.normal.y < 0.5 ? hit.t : 40;
    const n = spawnNodes[i];
    const C = low.K + 1;
    const onLoop = n >= 0 && (low.main[(n * 8 + yawH(s.yaw)) * C] & 2) > 0;
    if (ahead < 25 || !onLoop) spawnBad.push({ i, ahead, onLoop });
  });
  const canGoOn = (p: V3, heading: number) => {
    const n = g.nearest({ x: p.x, y: p.y + 0.5, z: p.z });
    if (n < 0) return false;
    const h = (((Math.round(heading / (Math.PI / 4)) % 8) + 8) % 8) as number;
    const C = low.K + 1;
    return [h, (h + 1) & 7, (h + 7) & 7].some((k) => (low.main[(n * 8 + k) * C] & 2) > 0);
  };
  const ramps = noSim ? [] : rampTests(def, g, slowCar, canGoOn);
  const walls = noSim ? [] : wallTests(def, g, low, wideCar);
  const wallC = clusters(
    g,
    walls.map((w) => g.nearest({ x: w.x, y: w.y + 0.5, z: w.z })).filter((n) => n >= 0),
    1,
  );

  // ── draw ──
  const S = 4;
  const Wpx = g.cols * S;
  const img = new Img(Wpx, Wpx);
  const top = new Map<number, number>();
  for (let n = 0; n < g.x.length; n++) {
    const c = g.col[n];
    if (!top.has(c) || g.y[n] > g.y[top.get(c)!]) top.set(c, n);
  }
  let ymin = Infinity,
    ymax = -Infinity;
  for (const n of top.values()) if (low.visited[n]) ((ymin = Math.min(ymin, g.y[n])), (ymax = Math.max(ymax, g.y[n])));
  // a true view from above with +z up: +x is to the left
  const toPx = (x: number, z: number): [number, number] => [
    Wpx - (x - g.min) * (S / CELL),
    Wpx - (z - g.min) * (S / CELL),
  ];
  for (const [c, n] of top) {
    const r = Math.floor(c / g.cols),
      cc = c % g.cols;
    const t = (g.y[n] - ymin) / Math.max(1, ymax - ymin);
    let col: [number, number, number];
    if (!low.visited[n]) col = [38, 38, 44];
    else if (!g.free[n]) col = [90, 84, 80];
    else col = [Math.round(70 + 120 * t), Math.round(95 + 110 * t), Math.round(120 + 40 * t)];
    if (g.ny[n] < 0.995 && low.visited[n]) col = [col[0] + 30, col[1] + 20, col[2] - 30] as [number, number, number];
    for (let dy = 0; dy < S; dy++)
      for (let dx = 0; dx < S; dx++) img.set(Wpx - 1 - (cc * S + dx), Wpx - 1 - (r * S + dy), col);
  }
  // walls: cells with no free node and visited neighbours drawn dark already; launches
  const mark = (m: Map<number, number>, c: [number, number, number]) => {
    for (const [n, k] of m) {
      const [px, py] = toPx(g.x[n], g.z[n]);
      img.disc(px, py, 1, c, Math.min(1, 0.35 + bits(k) * 0.15));
    }
  };
  for (const n of trapMid.flatMap((c) => c.nodes)) {
    const [px, py] = toPx(g.x[n], g.z[n]);
    img.disc(px, py, 1, [230, 200, 60], 0.45);
  }
  mark(low.stranded, [255, 140, 30]);
  mark(low.trapped, [255, 40, 40]);
  for (const c of [...pinch, ...slot])
    for (const n of c.nodes) {
      const [px, py] = toPx(g.x[n], g.z[n]);
      img.disc(px, py, 1, slot.includes(c) ? [255, 0, 255] : [255, 255, 0]);
    }
  for (const r of ramps) {
    const a = (r.yaw * Math.PI) / 180;
    const [x0, y0] = toPx(r.x, r.z);
    for (const s of r.speeds)
      if (s.land) {
        const [x1, y1] = toPx(s.land[0], s.land[1]);
        img.line(
          x0,
          y0,
          x1,
          y1,
          s.ok ? [80, 230, 120] : s.counts ? [255, 30, 30] : [255, 150, 40],
          s.ok || !s.counts ? 1 : 2,
        );
      }
    const [x2, y2] = toPx(r.x + Math.sin(a) * 8, r.z + Math.cos(a) * 8);
    img.line(x0, y0, x2, y2, r.bad ? [255, 30, 30] : [255, 255, 255], 2);
  }
  for (const wb of walls) {
    const [px, py] = toPx(wb.x, wb.z);
    img.disc(px, py, 4, [0, 220, 255], 0.8);
  }
  def.spawns.forEach((s, i) => {
    const a = (s.yaw * Math.PI) / 180;
    const [x0, y0] = toPx(s.p[0], s.p[2]);
    const [x1, y1] = toPx(s.p[0] + Math.sin(a) * 10, s.p[2] + Math.cos(a) * 10);
    const bad = spawnBad.some((b) => b.i === i);
    img.line(x0, y0, x1, y1, bad ? [255, 40, 40] : [60, 255, 90], 2);
    img.disc(x0, y0, 3, bad ? [255, 40, 40] : [60, 255, 90]);
  });
  const labels: { x: number; y: number; t: string; c: string }[] = [];
  const issues: { id: string; kind: string; at: [number, number, number]; size: number; note?: string }[] = [];
  // places only reached through the air (off a lip at speed, by wing): issues there are listed as "air", not failures
  const ground = new Uint8Array(g.x.length);
  {
    const st = spawnNodes.filter((n) => n >= 0);
    for (const n of st) ground[n] = 1;
    while (st.length) {
      const a = st.pop()!;
      for (const e of g.out[a]) if (!e.launch && !ground[e.to]) ((ground[e.to] = 1), st.push(e.to));
    }
  }
  const addIssue = (
    kind0: string,
    c: { x: number; y: number; z: number; nodes: number[] },
    color: string,
    note?: string,
  ) => {
    const near = (n: number) => {
      for (let dr = -1; dr <= 1; dr++)
        for (let dc = -1; dc <= 1; dc++)
          for (const b of g.at(g.x[n] + dc * CELL, g.z[n] + dr * CELL))
            if (ground[b] && Math.abs(g.y[b] - g.y[n]) < 2) return true;
      return false;
    };
    const air = kind0 !== "ramp" && kind0 !== "spawn" && c.nodes.every((n) => !near(n));
    const kind = air ? "air" : kind0;
    if (air) note = `${kind0}${note ? ", " + note : ""}`;
    const idn = `${PREFIX[kind]}${issues.filter((i) => i.kind === kind).length + 1}`;
    issues.push({ id: idn, kind, at: [+c.x.toFixed(0), +c.y.toFixed(1), +c.z.toFixed(0)], size: c.nodes.length, note });
    const [px, py] = toPx(c.x, c.z);
    labels.push({ x: px + 6, y: py - 4, t: idn, c: color });
  };
  trap.forEach((c) => addIssue("trap", c, "#ff5050"));
  corner.forEach((c) => addIssue("corner", c, "#c08080"));
  strand.forEach((c) => addIssue("stranded", c, "#ffa040"));
  pinch.forEach((c) => addIssue("pinch", c, "#ffff40"));
  slot.forEach((c) => addIssue("slot", c, "#ff40ff"));
  wallC.forEach((c) => addIssue("wallstop", c, "#40e0ff"));
  ramps
    .filter((r) => r.bad)
    .forEach((r) =>
      addIssue(
        "ramp",
        { x: r.x, y: r.y, z: r.z, nodes: [0] },
        "#ff3030",
        `run-up ${r.runup.toFixed(0)} m, top at ${r.vApp.toFixed(0)} m/s: wall ${r.wall < LANE ? r.wall.toFixed(0) + " m" : "none"} vs stop ${r.stop.toFixed(0)} m${r.joins && r.wall < r.stop ? " (INTO A WALL)" : ""}${r.wallDown !== undefined && r.wallDown < r.stopDown! ? `, down it at ${r.vDown!.toFixed(0)} m/s: wall ${r.wallDown.toFixed(0)} m vs ${r.stopDown!.toFixed(0)} m (INTO A WALL)` : ""}; ` +
          r.speeds.map((s) => `${s.v}:${s.ok ?? s.why}`).join(" | "),
      ),
    );
  spawnBad.forEach((b) => {
    const s = def.spawns[b.i];
    addIssue(
      "spawn",
      { x: s.p[0], y: s.p[1], z: s.p[2], nodes: [0] },
      "#ff3030",
      `#${b.i} wall ${b.ahead.toFixed(0)} m${b.onLoop ? "" : ", off the loop"}`,
    );
  });
  labels.push(
    { x: 8, y: 16, t: `${name} [${tag}]  (+z up, +x left)`, c: "#ffffff" },
    {
      x: 8,
      y: 32,
      t: "red trap  orange stranded  rose corner  yellow pinch  magenta slot  cyan wall-stop",
      c: "#ffffff",
    },
    { x: 8, y: 48, t: "pale: trap at 20 m/s  jumps: green ok, red crash, orange crash over 30 m/s", c: "#ffffff" },
  );
  const outDir = `runs/layout2/${name}`;
  mkdirSync(outDir, { recursive: true });
  img.save(`${outDir}/${tag}.png`, labels);
  if (zoom) {
    // close-up: cells at 12 px, trapped (red) / stranded (orange) headings as arrows, pinch / slot dots
    const [x0, z0, x1, z1, yLo, yHi] = zoom;
    const Z = 12 / CELL;
    const zw = Math.round((x1 - x0) * Z),
      zh = Math.round((z1 - z0) * Z);
    const zi = new Img(zw, zh);
    const zp = (x: number, z: number): [number, number] => [(x1 - x) * Z, (z1 - z) * Z];
    const zt = new Map<number, number>();
    for (let n = 0; n < g.x.length; n++) {
      if (g.y[n] < yLo || g.y[n] > yHi || g.x[n] < x0 || g.x[n] > x1 || g.z[n] < z0 || g.z[n] > z1) continue;
      const c = g.col[n];
      if (!zt.has(c) || g.y[n] > g.y[zt.get(c)!]) zt.set(c, n);
    }
    for (const n of zt.values()) {
      const t = (g.y[n] - ymin) / Math.max(1, ymax - ymin);
      const col: [number, number, number] = !low.visited[n]
        ? [38, 38, 44]
        : !g.free[n]
          ? [90, 84, 80]
          : [Math.round(70 + 120 * t), Math.round(95 + 110 * t), Math.round(120 + 40 * t)];
      const [px, py] = zp(g.x[n], g.z[n]);
      for (let dy = -6; dy < 6; dy++) for (let dx = -6; dx < 6; dx++) zi.set(px + dx, py + dy, col);
    }
    if (why) {
      const n0 = g.nearest({ x: why[0], y: why[1], z: why[2] });
      const r = low.reach(n0, why[3]);
      const C = low.K + 1;
      const st = [0, 1, 2, 3, 4, 5, 6, 7].map((h) => low.main[(n0 * 8 + h) * C]).join("");
      let mainN = 0;
      for (let i = 0; i < low.main.length; i++) if (low.main[i] === 3) mainN++;
      console.log(
        `why: node ${n0} (${g.x[n0]}, ${g.y[n0]}, ${g.z[n0]}) heading ${why[3]}: ${r.size} nodes reachable; trapped mask ${low.trapped.get(n0) ?? 0}, main bits per heading (c 0) ${st}; main loop ${mainN} states`,
      );
      for (const n of r) {
        if (zt.get(g.col[n]) !== n) continue;
        const [px, py] = zp(g.x[n], g.z[n]);
        zi.disc(px, py, 2, [60, 255, 120]);
      }
    }
    for (const [m, c] of [
      [low.stranded, [255, 150, 30]],
      [low.trapped, [255, 30, 30]],
    ] as const)
      for (const [n, bm] of m) {
        if (zt.get(g.col[n]) !== n) continue;
        const [px, py] = zp(g.x[n], g.z[n]);
        for (let h = 0; h < 8; h++)
          if (bm & (1 << h)) {
            const [dc, dr] = D8[h];
            const l = Math.hypot(dc, dr);
            zi.line(px, py, px - (dc / l) * 6, py - (dr / l) * 6, c as [number, number, number]);
          }
      }
    zi.save(`${outDir}/${tag}-zoom.png`, [
      { x: 4, y: 14, t: `x ${x1}..${x0} (left..right), z ${z1}..${z0} (top..bottom), y ${yLo}..${yHi}`, c: "#ffffff" },
    ]);
  }
  const counts: Record<string, number> = {};
  for (const i of issues) counts[i.kind] = (counts[i.kind] ?? 0) + 1;
  const rep = {
    arena: name,
    turnLow,
    turnMid,
    widest,
    nodes: g.x.length,
    counts,
    trapMidCells: trapMid.reduce((a, c) => a + c.nodes.length, 0),
    issues,
    ramps,
  };
  writeFileSync(`${outDir}/${tag}.json`, JSON.stringify(rep, null, 1));
  summary[name] = counts;
  console.log(
    `${name.padEnd(9)} ${((performance.now() - t0) / 1000).toFixed(1)} s  ${JSON.stringify(counts)}  (trap at 20 m/s: ${rep.trapMidCells} cells)  ${outDir}/${tag}.png`,
  );
  for (const i of issues)
    if (i.kind !== "pinch" || i.size > 2)
      console.log(
        `   ${i.id.padEnd(4)} ${i.kind.padEnd(9)} at ${i.at.join(", ")}  ${i.size}${i.note ? "  " + i.note : ""}`,
      );
}
