// The way from a wreck to the place the car comes back (src/view/camera.ts flies it during the countdown). First choice:
// an arc over the scenery, eased at both ends, of the first height and steepness whose way is clear. Under roofs, where
// no arc is, a way round through the air (doors, shafts, between decks): an A* over a lattice, a slice of it per frame
// while the camera still holds on the wreck, pulled tight and rounded off. Neither: the camera fades across.
// Everything is tested against the sim's collision world. Positions in metres, angles in radians.
import type { CollisionWorld } from "../sim/collide.ts";
import { addScaled, clamp, dist, lerpV, len, scale, sub, v3, type V3 } from "../sim/math.ts";

/** A level camera: place, heading, pitch (up positive), vertical fov (deg). */
export interface CamShot {
  pos: V3;
  yaw: number;
  pitch: number;
  fov: number;
}

/** The flight: the camera at u (0..1) of its time. */
export type Flight = (u: number) => CamShot;

/** Heights to stay under in the arenas with a roof whose lamps, beams and trusses the collision world doesn't have. */
const CEILINGS: Record<string, number> = { melee: 22, dungeon: 19, station: 29 };
export const flyCeil = (arena: string): number => CEILINGS[arena] ?? Infinity;

const TAU = Math.PI * 2;
const near = (a: number, b: number) => a + ((((b - a + Math.PI) % TAU) + TAU) % TAU) - Math.PI;
const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

/** Room kept round the camera on the way (m); less near the ends, which the chase camera placed itself. */
const ROOM = 0.7;

/** Straight from a to b: nothing in the way, seen from either side. */
function sees(world: CollisionWorld, a: V3, b: V3): boolean {
  const d = sub(b, a),
    l = len(d);
  return l < 1e-4 || !world.raycast(a, scale(d, 1 / l), l, true);
}

/** Straight from a to b with room all along. */
function open(world: CollisionWorld, a: V3, b: V3, r = ROOM): boolean {
  if (!sees(world, a, b)) return false;
  const n = Math.ceil(dist(a, b) / 1.6);
  for (let i = 1; i <= n; i++) if (world.sphere(lerpV(a, b, i / n), r).length) return false;
  return true;
}

/** Heights (times the wanted rise) and how early the climb is over (share of the flight), in order of preference. */
const ARCS = [
  [1, 0.5],
  [1, 0.4],
  [1.6, 0.42],
  [0.45, 0.5],
  [1.6, 0.32],
  [2.3, 0.38],
  [2.3, 0.28],
  [0.12, 0.5],
];

/** An arc over the scenery from a (moving at vel) to b in `secs`, or null when every one is blocked. */
export function arc(
  world: CollisionWorld,
  a: CamShot,
  vel: V3,
  b: CamShot,
  secs: number,
  rise: number,
  ceil: number,
): Flight | null {
  const d = Math.hypot(b.pos.x - a.pos.x, b.pos.z - a.pos.z);
  const h0 = clamp(d * rise, 5, 24);
  const yawB = near(a.yaw, b.yaw);
  for (const [hk, w] of ARCS) {
    const h = h0 * hk;
    if (Math.max(a.pos.y, b.pos.y) + h > ceil) continue;
    const up = (u: number) => smooth(0, w, u) * (1 - smooth(1 - w, 1, u));
    const at = (u: number): V3 => {
      const e = u * u * (3 - 2 * u),
        m = u * (1 - u) * (1 - u) * secs;
      const p = addScaled(lerpV(a.pos, b.pos, e), vel, m);
      p.y += h * up(u);
      return p;
    };
    const n = Math.max(24, Math.ceil((d + h * 2) / 3));
    let clear = true;
    for (let i = 1, p = a.pos; i <= n && clear; i++) {
      const q = at(i / n);
      clear = sees(world, p, q) && (i < 2 || i > n - 2 || !world.sphere(q, ROOM).length);
      p = q;
    }
    if (!clear) continue;
    // looks down on the way over, further the steeper the arc
    const dip = Math.min(0.75, Math.atan2(h, Math.max(1, d * 0.5)));
    return (u) => ({
      pos: at(u),
      yaw: mix(a.yaw, yawB, smooth(0, 0.9, u)),
      pitch: Math.max(-1.2, mix(a.pitch, b.pitch, smooth(0, 1, u)) - dip * up(u)),
      fov: mix(a.fov, b.fov, smooth(0, 1, u)),
    });
  }
  return null;
}

/** Straight in over the last few metres to b: what is seen after a fade. */
export function settle(world: CollisionWorld, b: CamShot): Flight {
  const f = { x: Math.sin(b.yaw), z: Math.cos(b.yaw) };
  const from = [
    [5, 2.5],
    [2.5, 1.2],
    [0, 1],
  ]
    .map(([back, up]) => v3(b.pos.x - f.x * back, b.pos.y + up, b.pos.z - f.z * back))
    .find((p) => open(world, b.pos, p, 0.4));
  return (u) => ({ ...b, pos: from ? lerpV(from, b.pos, smooth(0, 1, u)) : b.pos });
}

const H = 3.2,
  V = 2.6,
  /** Metres between the points of a finished way. */
  STEP = 1.5,
  ROUNDS = 12;
const STEPS: [number, number, number, number][] = [];
for (let x = -1; x <= 1; x++)
  for (let y = -1; y <= 1; y++)
    for (let z = -1; z <= 1; z++)
      if (x * x + y * y + z * z === 1 || x * x + y * y + z * z === 2)
        STEPS.push([x, y, z, Math.hypot(x * H, y * V, z * H)]);

interface Node {
  x: number;
  y: number;
  z: number;
  g: number;
  f: number;
  from: Node | null;
}

/** The search for a way round, done in slices: step() until `state` is "ready" or "none". */
export class Route {
  state: "search" | "round" | "ready" | "none" = "search";
  private heap: Node[] = [];
  private seen = new Set<number>();
  private pts: V3[] = [];
  private rounds = 0;

  constructor(
    private world: CollisionWorld,
    private a: V3,
    private b: V3,
    /** Longest way worth flying (m). */
    private reach: number,
    private ceil: number,
  ) {
    if (dist(a, b) > reach) this.state = "none";
    else this.push({ x: 0, y: 0, z: 0, g: 0, f: 0, from: null });
  }

  /** `n` lattice points, or one round of rounding off. */
  step(n: number): void {
    if (this.state === "search") this.search(n);
    else if (this.state === "round") {
      this.round();
      if (++this.rounds >= ROUNDS) this.state = "ready";
    }
  }

  /** The flight along the way found, from `a` (near where the search began) to `b`; null: none, or not found in time. */
  flight(a: CamShot, b: CamShot): Flight | null {
    if (this.state !== "ready" && !(this.state === "round" && this.rounds >= 4)) return null;
    // bend its start to where the camera has got to since
    const off = sub(a.pos, this.a);
    const m = Math.min(8, this.pts.length - 1);
    const pts = this.pts.map((p, i) => (i < m ? addScaled(p, off, (1 - i / m) ** 2) : p));
    for (let i = 1; i <= m; i++) if (!sees(this.world, pts[i - 1], pts[i])) return null;
    const n = pts.length;
    // looks along the way, some 10 m ahead
    const yaw: number[] = [],
      pitch: number[] = [];
    for (let i = 0; i < n; i++) {
      const d = sub(pts[Math.min(n - 1, i + 7)], pts[Math.max(0, Math.min(i, n - 4))]);
      const flat = Math.hypot(d.x, d.z);
      const last = yaw[i - 1] ?? a.yaw;
      yaw.push(flat > Math.abs(d.y) * 0.5 && flat > 0.5 ? near(last, Math.atan2(d.x, d.z)) : last);
      pitch.push(clamp(Math.atan2(d.y, Math.max(flat, 1)), -0.6, 0.4) * 0.7);
    }
    for (let k = 0; k < 3; k++)
      for (const l of [yaw, pitch]) {
        const was = [...l];
        for (let i = 1; i < n - 1; i++) l[i] = (was[i - 1] + was[i] * 2 + was[i + 1]) / 4;
      }
    const yawB = near(yaw[n - 1], b.yaw);
    const yawA = near(yaw[0], a.yaw);
    return (u) => {
      const s = smooth(0, 1, u) * (n - 1);
      const i = Math.min(n - 2, Math.floor(s)),
        t = s - i;
      const p0 = pts[Math.max(0, i - 1)],
        p1 = pts[i],
        p2 = pts[i + 1],
        p3 = pts[Math.min(n - 1, i + 2)];
      const cr = (k: "x" | "y" | "z") =>
        p1[k] +
        0.5 *
          t *
          (p2[k] - p0[k] + t * (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k] + t * (3 * (p1[k] - p2[k]) + p3[k] - p0[k])));
      const w1 = smooth(0, 0.35, u),
        w2 = smooth(0.6, 0.97, u);
      return {
        pos: v3(cr("x"), cr("y"), cr("z")),
        yaw: mix(mix(yawA, mix(yaw[i], yaw[i + 1], t), w1), yawB, w2),
        pitch: mix(mix(a.pitch, mix(pitch[i], pitch[i + 1], t), w1), b.pitch, w2),
        fov: mix(a.fov, b.fov, smooth(0, 1, u)),
      };
    };
  }

  private at(n: Node): V3 {
    return n.from ? v3(this.a.x + n.x * H, this.a.y + n.y * V, this.a.z + n.z * H) : this.a;
  }

  private search(n: number): void {
    for (let k = 0; k < n; k++) {
      const c = this.pop();
      if (!c) {
        this.state = "none";
        return;
      }
      const key = ((c.x + 512) * 1024 + (c.y + 512)) * 1024 + c.z + 512;
      if (this.seen.has(key)) continue;
      const p = this.at(c);
      // (tested as it comes up, not as it goes in: most never come up)
      if (c.from) {
        if (p.y > this.ceil || this.world.sphere(p, ROOM + 0.2).length) {
          this.seen.add(key);
          continue;
        }
        if (!sees(this.world, this.at(c.from), p)) continue;
      }
      this.seen.add(key);
      if (dist(p, this.b) < H * 1.6 && sees(this.world, p, this.b)) {
        const way = [this.b];
        for (let q: Node | null = c; q; q = q.from) way.push(this.at(q));
        this.pull(way.reverse());
        return;
      }
      for (const [x, y, z, d] of STEPS) {
        const q: Node = { x: c.x + x, y: c.y + y, z: c.z + z, g: c.g + d, f: 0, from: c };
        const to = dist(this.at(q), this.b);
        if (q.g + to > this.reach) continue;
        q.f = q.g + to * 1.3;
        this.push(q);
      }
    }
  }

  /** The lattice's way pulled tight, then as points STEP apart. */
  private pull(way: V3[]): void {
    const tight = [way[0]];
    let i = 0;
    while (i < way.length - 1) {
      let j = i + 1;
      while (j + 1 < way.length && open(this.world, way[i], way[j + 1])) j++;
      tight.push(way[j]);
      i = j;
    }
    this.pts = [tight[0]];
    for (let k = 1; k < tight.length; k++) {
      const n = Math.max(1, Math.round(dist(tight[k - 1], tight[k]) / STEP));
      for (let q = 1; q <= n; q++) this.pts.push(lerpV(tight[k - 1], tight[k], q / n));
    }
    this.state = this.pts.length > 2 ? "round" : "none";
  }

  private round(): void {
    const P = this.pts;
    for (let i = 1; i < P.length - 1; i++) {
      const mid = lerpV(P[i - 1], P[i + 1], 0.5);
      if (dist(mid, P[i]) < 0.02) continue;
      const q = lerpV(P[i], mid, 0.7);
      if (!this.world.sphere(q, ROOM).length && sees(this.world, P[i - 1], q) && sees(this.world, q, P[i + 1]))
        P[i] = q;
    }
  }

  private push(n: Node): void {
    const h = this.heap;
    let i = h.length;
    h.push(n);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (h[p].f <= n.f) break;
      h[i] = h[p];
      i = p;
    }
    h[i] = n;
  }

  private pop(): Node | undefined {
    const h = this.heap;
    const top = h[0];
    const last = h.pop();
    if (!last || !h.length) return top;
    let i = 0;
    for (;;) {
      let c = i * 2 + 1;
      if (c >= h.length) break;
      if (c + 1 < h.length && h[c + 1].f < h[c].f) c++;
      if (h[c].f >= last.f) break;
      h[i] = h[c];
      i = c;
    }
    h[i] = last;
    return top;
  }
}
