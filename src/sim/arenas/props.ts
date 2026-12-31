// Set pieces for the arenas (src/sim/arenas/battle.ts): themed obstacles whose collision hugs what is drawn (the
// drawn prim itself, ghost copies of drawn parts or tight ghost proxies; docs/arenas.md "Prop collision", checked by
// tools/hitbox.ts and test/hitbox.ts) and rich deco: shipping containers, crate stacks, tyre stacks, crashed cars,
// jersey barriers, cooling towers, tanks and pipes, domes, fountains, statues, scaffolding, arches, ruined columns,
// ice spires, pines, lamp posts, gantries. Every piece is tagged (Prim.tag). All built in local space, placed with xf().
import * as dm from "../dmath.ts";
import { Mat, type Prim } from "../arena.ts";
import { JET } from "./models/jet.ts";
import { BARRIER, CONTAINER, FOUNTAIN, PLANTER, TYRES, WRECK, WRECK2 } from "./models/props.ts";
import type { MeshModel } from "../arena.ts";
import {
  circleProf,
  jerseyProf,
  named,
  ngon,
  rect,
  rectProf,
  solidCopy,
  sq,
  turn,
  xf,
  type P2,
  type P3,
} from "./kit.ts";

const RAD = Math.PI / 180;

/** Small seeded RNG (deterministic arenas). */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A generated model's drawn mesh (deco) at p. */
const drawn = (
  model: MeshModel,
  p: P3,
  o: { yaw?: number; tilt?: P2; scale?: P3; tint?: string; mark?: number } = {},
): Prim => ({ t: "mesh", p, model, part: "draw", deco: true, mat: Mat.Prop, ...o }) as Prim;
/** Its collision mesh (ghost), placed the same way. */
const hulls = (model: MeshModel, p: P3, o: { yaw?: number; tilt?: P2; scale?: P3 } = {}): Prim =>
  ({ t: "mesh", p, model, part: "col", ghost: true, mat: Mat.Prop, ...o }) as Prim;

export const CONTAINER_TINTS = ["#c8402c", "#2c64b8", "#d89a28", "#3c8c50", "#9aa0a8", "#7a4a8c", "#c86a2c"];

/**
 * A 12 m shipping container (2.6 tall, 2.45 wide) along local z, base at y 0, doors at +z: the generated model
 * (tools/props.ts; off-white, painted by `tint`), colliding as its box. `tilt` leans it (Melee's ramp).
 */
export function container(tint: string, len = 12, tilt?: P2, mark?: number): Prim[] {
  const w = 2.45,
    h = 2.6;
  return named("container", [
    { t: "box", p: [0, h / 2, 0], s: [w, h, len], ghost: true, ...(tilt ? { tilt } : {}) },
    // (the model's origin is its base: under a tilt it turns about the box's centre like the box does)
    tilt
      ? drawn(CONTAINER, [0, (h / 2) * (1 - dm.cos(tilt[0] * RAD)), (-h / 2) * dm.sin(tilt[0] * RAD)], {
          tint,
          tilt,
          scale: [1, 1, len / 12],
          ...(mark ? { mark } : {}),
        })
      : drawn(CONTAINER, [0, 0, 0], { tint, scale: [1, 1, len / 12], ...(mark ? { mark } : {}) }),
  ]);
}

/** Containers stacked: layout = list of [x, z, level, yaw] in container units around the origin. */
/** Containers at [x, z, level, yaw?], tinted from `tints` (seeded). */
export function containerStack(
  layout: [number, number, number, number?][],
  seed = 1,
  tints: string[] = CONTAINER_TINTS,
  /** Painted markings per box (Prim mesh `mark`): the tint's number, +tints.length for every other box of a colour. */
  marks = false,
): Prim[] {
  const r = rng(seed);
  const out: Prim[] = [];
  const seen = tints.map(() => 0);
  for (const [x, z, lvl, yaw] of layout) {
    const ti = Math.floor(r() * tints.length);
    const mark = marks ? 1 + ti + tints.length * (seen[ti]++ % 2) : undefined;
    out.push(...xf(container(tints[ti], 12, undefined, mark), x, lvl * 2.62, z, (yaw ?? 0) + (r() - 0.5) * 3));
  }
  return out;
}

/** A pile item for webs(): its footprint at height y (inside what is drawn) and its height. */
type WebItem = { foot: (y: number) => P2[]; h: number; taper?: boolean };

/** Convex hull of points (x, z), counter-clockwise. */
function hull(pts: P2[]): P2[] {
  const p = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cr = (o: P2, a: P2, b: P2) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo: P2[] = [],
    hi: P2[] = [];
  for (const q of p) {
    while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop();
    lo.push(q);
  }
  for (let i = p.length - 1; i >= 0; i--) {
    while (hi.length >= 2 && cr(hi[hi.length - 2], hi[hi.length - 1], p[i]) <= 0) hi.pop();
    hi.push(p[i]);
  }
  return [...lo.slice(0, -1), ...hi.slice(0, -1)];
}

/** Distance between two convex polygons (0 when they overlap). */
function polyGap(a: P2[], b: P2[]): number {
  // separating axis: any edge normal that splits them means they don't overlap
  let apart = false;
  for (const [P, Q] of [
    [a, b],
    [b, a],
  ])
    for (let i = 0; i < P.length && !apart; i++) {
      const [x0, z0] = P[i],
        [x1, z1] = P[(i + 1) % P.length];
      const nx = z1 - z0,
        nz = x0 - x1;
      const pr = (q: P2) => q[0] * nx + q[1] * nz;
      const pa = P.map(pr),
        qa = Q.map(pr);
      if (Math.max(...pa) < Math.min(...qa) || Math.max(...qa) < Math.min(...pa)) apart = true;
    }
  if (!apart) return 0;
  const seg = (p: P2, s0: P2, s1: P2) => {
    const dx = s1[0] - s0[0],
      dz = s1[1] - s0[1];
    const t = Math.max(0, Math.min(1, ((p[0] - s0[0]) * dx + (p[1] - s0[1]) * dz) / (dx * dx + dz * dz || 1)));
    return Math.sqrt((p[0] - s0[0] - dx * t) ** 2 + (p[1] - s0[1] - dz * t) ** 2);
  };
  let best = Infinity;
  for (const [P, Q] of [
    [a, b],
    [b, a],
  ])
    for (const p of P) for (let i = 0; i < Q.length; i++) best = Math.min(best, seg(p, Q[i], Q[(i + 1) % Q.length]));
  return best;
}

/**
 * Ghost webs across the gaps in a pile that a car can't fit through (narrower than `under` m): between each such pair
 * of items, the hull of their footprints as prisms stacked up to the lower item's top (0.5 m slabs for tapering
 * items, each one's footprints taken at its top so it stays inside both), only as high as the gap stays narrower than
 * a car. A car glances off the pile's face instead of nosing into a notch it would wedge in; wider gaps stay open.
 */
function webs(items: WebItem[], under = 2.4): Prim[] {
  const out: Prim[] = [];
  for (let i = 0; i < items.length; i++)
    for (let j = i + 1; j < items.length; j++) {
      const A = items[i],
        B = items[j];
      const top = Math.min(A.h, B.h) * (A.taper || B.taper ? 0.85 : 1);
      const step = A.taper || B.taper ? 0.5 : top;
      for (let y0 = 0; y0 < top - 0.05; y0 += step) {
        const y1 = Math.min(top, y0 + step);
        // the gap at the slab's foot decides; the prism takes the footprints at its top (inside both items)
        const g = polyGap(A.foot(y0), B.foot(y0));
        if (g >= under) break;
        if (g > 0)
          out.push({ t: "poly", p: [0, y0, 0], pts: hull([...A.foot(y1), ...B.foot(y1)]), h: y1 - y0, ghost: true });
      }
    }
  return named("gap fill", out);
}

/** A bevelled crate of size s. */
export function crate(s: number, tint = "#b08850"): Prim[] {
  return named("crate", [
    { t: "poly", p: [0, 0, 0], pts: sq(s), h: s, bevel: s * 0.06, mat: Mat.Prop2, tint },
    { t: "box", p: [0, s * 0.5, 0], s: [s + 0.04, s * 0.12, s + 0.04], mat: Mat.Rail, deco: true },
  ]);
}

/** A pile of crates around the origin (n crates, ~r metres). */
export function crates(n: number, r: number, seed = 3): Prim[] {
  const R = rng(seed);
  const out: Prim[] = [];
  const placed: [number, number, number, number][] = [];
  const ground: WebItem[] = [];
  for (let i = 0; i < n; i++) {
    const s = 1.4 + R() * 0.9;
    let x = (R() * 2 - 1) * r,
      z = (R() * 2 - 1) * r,
      y = 0;
    // stack on an earlier one sometimes
    if (i > 2 && R() < 0.4) {
      const b = placed[Math.floor(R() * placed.length)];
      if (b[3] >= s) ((x = b[0] + (R() - 0.5) * 0.3), (z = b[1] + (R() - 0.5) * 0.3), (y = b[2]));
    }
    placed.push([x, z, y + s, s]);
    const yaw = R() * 90;
    out.push(...xf(crate(s), x, y, z, yaw));
    if (y === 0) {
      const foot = sq(s)
        .map(([px, pz]) => turn(px, pz, yaw))
        .map(([px, pz]): P2 => [px + x, pz + z]);
      ground.push({ foot: () => foot, h: s });
    }
  }
  return [...out, ...webs(ground)];
}

/** A stack of n tyres (the generated stack of four, r 1.1 x 1.28 m, scaled) at local x. */
function tyres(n: number, r: number, w: number, x = 0, yaw = 0): Prim {
  return drawn(TYRES, [x, 0, 0], { yaw, scale: [r / 1.1, (n * w) / 1.28, r / 1.1] });
}

/** A stack of tyres (collision cylinder). */
export function tyreStack(n: number, r = 0.7): Prim[] {
  const w = 0.32;
  return named("tyre stack", [{ t: "cyl", p: [0, 0, 0], r: r * 0.95, h: n * w, seg: 10, ghost: true }, tyres(n, r, w)]);
}

/** A wall of tyre stacks along local x (len m), n tyres high: collision a rounded slab hugging the row. */
export function tyreWall(len: number, n = 4): Prim[] {
  const out: Prim[] = [];
  let x1 = 0,
    k = 0;
  for (let x = -len / 2 + 0.7; x <= len / 2 - 0.69; x += 1.4) (out.push(tyres(n, 0.7, 0.32, x, k++ * 77)), (x1 = x));
  // round ends on the end stacks, flat sides 0.06 inside the tyres' fronts (0.22 at the notches between them)
  const x0 = -len / 2 + 0.7,
    foot: P2[] = [];
  for (let i = 0; i <= 8; i++) {
    const a = -Math.PI / 2 + (i / 8) * Math.PI;
    foot.push([x1 + dm.cos(a) * 0.7, Math.max(-0.64, Math.min(0.64, dm.sin(a) * 0.7))]);
  }
  for (let i = 0; i <= 8; i++) {
    const a = Math.PI / 2 + (i / 8) * Math.PI;
    foot.push([x0 + dm.cos(a) * 0.7, Math.max(-0.64, Math.min(0.64, dm.sin(a) * 0.7))]);
  }
  out.unshift({ t: "poly", p: [0, 0, 0], pts: foot, h: n * 0.32, ghost: true });
  return named("tyre wall", out);
}

const WRECK_H = 1.3,
  WRECK2_H = 1.4;
/** The burnt-out wrecks (tools/props.ts): model and height (m). */
const WRECKS: [MeshModel, number][] = [
  [WRECK, WRECK_H],
  [WRECK2, WRECK2_H],
];

/**
 * A generated car wreck placed upright (roll 0), on its side (90) or on its roof (180), resting on the ground;
 * `h` its height, `w` its width. Drawn and collided by the same transform (its collision: two hulls, body and cabin).
 */
export function rolledCar(model: MeshModel, h: number, roll = 0, tint?: string, w = 1.9): Prim[] {
  const p: P3 = roll === 180 ? [0, h, 0] : roll === 90 ? [h / 2, w / 2, 0] : [0, 0, 0];
  const o = roll ? { tilt: [0, roll] as P2 } : {};
  return [hulls(model, p, o), drawn(model, p, { ...o, ...(tint ? { tint } : {}) })];
}

/** A burnt-out wreck (kind 0 the saloon, 1 the estate): upright (roll 0), on its side (90) or on its roof (180). */
export function crashedCar(kind = 0, roll = 0): Prim[] {
  const [model, h] = WRECKS[kind % WRECKS.length];
  return named("crashed car", rolledCar(model, h, roll));
}
/** A wreck's height (what a second one stacked on it stands on). */
export const wreckH = (kind = 0): number => WRECKS[kind % WRECKS.length][1];

/**
 * Jersey barriers along a path: the collision is the sweep; drawn as precast segments (the generated 3 m barrier,
 * the same profile) butted along every leg. `kerb`: the plain sweep, drawn (a stone kerb).
 */
export function jersey(path: P3[], k = 1, tint?: string, kerb = false): Prim[] {
  const sweep: Prim = {
    t: "sweep",
    path,
    prof: jerseyProf(k),
    shut: true,
    mat: Mat.Trim,
    ...(tint ? { tint } : {}),
  };
  if (kerb) return named("jersey", [sweep]);
  const out: Prim[] = [{ ...sweep, ghost: true }];
  for (let i = 0; i + 1 < path.length; i++) {
    const [ax, ay, az] = path[i],
      [bx, , bz] = path[i + 1];
    const L = dm.hypot(bx - ax, bz - az);
    const n = Math.max(1, Math.round(L / (3 * k)));
    const yaw = dm.atan2(bx - ax, bz - az) / RAD;
    for (let j = 0; j < n; j++) {
      const u = (j + 0.5) / n;
      out.push(
        drawn(BARRIER, [ax + (bx - ax) * u, ay, az + (bz - az) * u], {
          yaw: yaw + ((i + j) % 2 ? 180 : 0),
          scale: [k, k, L / n / 3],
          ...(tint ? { tint } : {}),
        }),
      );
    }
  }
  return named("jersey", out);
}

/** A hyperboloid cooling tower (collision lathe), r at the foot, h tall, with its lip and inner face. */
export function coolingTower(r: number, h: number): Prim[] {
  const prof: P2[] = [];
  const n = 10;
  for (let i = 0; i <= n; i++) {
    const u = i / n;
    const rr = r * (0.62 + 0.38 * dm.pow(Math.abs(u - 0.72) / 0.72, 1.6) * (u < 0.72 ? 1 : 0.55));
    prof.push([rr, u * h]);
  }
  const inner: P2[] = prof.map(([rr, y]) => [rr - 0.5, y] as P2).reverse();
  const foot: Prim = {
    t: "lathe",
    p: [0, 0, 0],
    prof: [
      [r + 0.6, 0],
      [r + 0.6, 0.6],
      [r * 0.98, 1.1],
    ],
    seg: 28,
    mat: Mat.Trim,
    deco: true,
  };
  return named("cooling tower", [
    // legs ring at the foot (deco): the shell starts 2.5 m up on columns, collision is the shell to the ground
    { t: "lathe", p: [0, 0, 0], prof, seg: 28, mat: Mat.Prop },
    {
      t: "lathe",
      p: [0, 0, 0],
      prof: [
        [prof[n][0], h],
        [prof[n][0] - 0.5, h],
      ],
      seg: 28,
      mat: Mat.Trim,
      deco: true,
    },
    { t: "lathe", p: [0, 0, 0], prof: inner.slice(0, 6), seg: 28, mat: Mat.Prop, deco: true },
    foot,
    solidCopy(foot),
  ]);
}

/** A storage tank: cylinder with a domed roof, bands, a ladder. Collision: the tank and its ladder. */
export function tank(r: number, h: number, tint = "#d8d8d0"): Prim[] {
  const out: Prim[] = [
    {
      t: "lathe",
      p: [0, 0, 0],
      prof: [
        [r, 0],
        [r, h],
        [r * 0.8, h + r * 0.18],
        [r * 0.4, h + r * 0.28],
        [0, h + r * 0.3],
      ],
      seg: 20,
      mat: Mat.Prop,
      tint,
    },
  ];
  for (let y = 1.5; y < h - 0.5; y += Math.max(2, h / 4))
    out.push({
      t: "lathe",
      p: [0, y, 0],
      prof: [
        [r, 0],
        [r + 0.12, 0.05],
        [r + 0.12, 0.3],
        [r, 0.35],
      ],
      seg: 20,
      mat: Mat.Rail,
      deco: true,
    });
  const ladder: Prim = { t: "box", p: [r + 0.25, h / 2, 0], s: [0.1, h, 0.7], mat: Mat.Rail, deco: true };
  out.push(ladder, solidCopy(ladder));
  return named("tank", out);
}

/** A pipe run (collision or deco) along a path at radius r. */
export function pipe(path: P3[], r: number, collide = false, tint?: string): Prim {
  return named("pipe", {
    t: "sweep",
    path,
    prof: circleProf(r, 0, 0, 10),
    shut: true,
    mat: Mat.Rail,
    deco: !collide,
    ...(tint ? { tint } : {}),
  });
}

/** A dome (collision lathe) of radius r on a drum of height h0, with ribs. */
export function dome(r: number, h0 = 1.5, seg = 24, tint?: string): Prim[] {
  const prof: P2[] = [[r, 0]];
  prof.push([r, h0]);
  for (let i = 1; i <= 6; i++) {
    const a = (i / 6) * (Math.PI / 2);
    prof.push([dm.cos(a) * r, h0 + dm.sin(a) * r]);
  }
  const out: Prim[] = [{ t: "lathe", p: [0, 0, 0], prof, seg, mat: Mat.Prop, ...(tint ? { tint } : {}) }];
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * 360;
    out.push({
      t: "lathe",
      p: [0, 0, 0],
      prof: prof.map(([rr, y]) => [rr + 0.15, y + 0.05] as P2),
      seg: 1,
      a0: a - 1.2,
      a1: a + 1.2,
      mat: Mat.Trim,
      deco: true,
    });
  }
  const foot: Prim = {
    t: "lathe",
    p: [0, 0, 0],
    prof: [
      [r + 0.5, 0],
      [r + 0.5, 0.5],
      [r, 0.8],
    ],
    seg,
    mat: Mat.Trim,
    deco: true,
  };
  out.push(foot, solidCopy(foot));
  return named("dome", out);
}

/**
 * A round stone fountain (the generated model, tools/props.ts, made for r 5: basin 10.8 m across, bowls to 3.86 m):
 * a solid stepped disc with still water on it. Collision: a lathe just inside the model's own profile
 * (tools/blender/props_build.py --profile).
 */
export function fountain(r: number): Prim[] {
  const k = r / 5;
  const prof: P2[] = [
    [5.37, 0],
    [5.37, 0.4],
    [5.22, 0.6],
    [4.87, 0.8],
    [1.45, 0.84],
    [0.86, 0.95],
    [0.86, 1.15],
    [0.65, 1.2],
    [0.65, 1.45],
    [0.95, 1.5],
    [0.96, 1.65],
    [1.36, 1.72],
    [1.66, 1.83],
    [2.0, 1.97],
    [2.0, 2.13],
    [1.9, 2.3],
    [0.36, 2.32],
    [0.36, 2.65],
    [0.28, 2.7],
    [0.28, 2.9],
    [0.5, 3.0],
    [0.95, 3.2],
    [0.96, 3.33],
    [0.17, 3.4],
    [0.17, 3.65],
    [0, 3.84],
  ];
  const water = (y: number, rr: number): Prim => ({
    t: "lathe",
    p: [0, y * k, 0],
    prof: [
      [rr * k, 0],
      [0, 0],
    ],
    seg: 32,
    mat: Mat.Glow,
    deco: true,
  });
  return named("fountain", [
    { t: "lathe", p: [0, 0, 0], prof: prof.map(([x, y]): P2 => [x * k, y * k]), seg: 24, ghost: true },
    drawn(FOUNTAIN, [0, 0, 0], { scale: [k, k, k] }),
    water(0.9, 4.75),
    water(2.4, 1.95),
  ]);
}

/**
 * A plaza planter, 14 x 3 m along local x: two of the generated 7 m granite troughs (tools/props.ts) end to end,
 * clipped shrubs in them. Collision: the trough (0.9 m) and the bed of planting up to the shrubs' shoulders.
 */
export function planter(): Prim[] {
  return named("planter", [
    { t: "poly", p: [0, 0, 0], pts: rect(14, 2.96), h: 0.9, bevel: 0.1, ghost: true },
    { t: "box", p: [0, 1.0, 0], s: [13, 0.2, 2.1], ghost: true },
    drawn(PLANTER, [-3.5, 0, 0], { yaw: 90 }),
    drawn(PLANTER, [3.5, 0, 0], { yaw: 270 }),
  ]);
}

/** A statue on a plinth: stepped base (collision), an abstract figure (a striding torso and a raised arm). */
export function statue(h: number, tint = "#7a8a70"): Prim[] {
  const s = h / 10;
  const out: Prim[] = [
    { t: "poly", p: [0, 0, 0], pts: sq(5 * s), h: 0.6 * s, bevel: 0.2 * s, mat: Mat.Trim },
    { t: "poly", p: [0, 0.6 * s, 0], pts: sq(3.6 * s), h: 3 * s, bevel: 0.25 * s, mat: Mat.Struct },
    { t: "poly", p: [0, 3.6 * s, 0], pts: sq(4 * s), h: 0.4 * s, bevel: 0.15 * s, mat: Mat.Trim, deco: true },
    {
      t: "lathe",
      p: [0, 4 * s, 0],
      prof: [
        [0.9 * s, 0],
        [0.7 * s, 1.6 * s],
        [1.05 * s, 3.2 * s],
        [0.9 * s, 3.9 * s],
        [0.35 * s, 4.1 * s],
        [0.5 * s, 4.6 * s],
        [0.3 * s, 5.2 * s],
        [0, 5.3 * s],
      ],
      seg: 10,
      mat: Mat.Prop,
      tint,
      deco: true,
    },
    {
      t: "box",
      p: [0.9 * s, 8.4 * s, 0],
      s: [0.45 * s, 2.6 * s, 0.45 * s],
      tilt: [0, -25],
      mat: Mat.Prop,
      tint,
      deco: true,
    },
    {
      t: "box",
      p: [-0.95 * s, 6.9 * s, 0.2 * s],
      s: [0.42 * s, 2.2 * s, 0.42 * s],
      tilt: [15, 12],
      mat: Mat.Prop,
      tint,
      deco: true,
    },
  ];
  // collision: the base and exact copies of the cornice, the figure and its arms
  return named("statue", [...out, ...out.slice(2).map(solidCopy)]);
}

/**
 * Scaffolding tower w x d x h (deco poles, ledgers and plank decks). Collision (solid): a block up to the top plank
 * deck (the lattice below counts as a wall), then the poles and ledgers above it as they are drawn, so a car that
 * lands up there sits on the planks and can drive out between the poles.
 */
export function scaffold(w: number, d: number, h: number, solid = true): Prim[] {
  const top = h >= 4 ? Math.floor(h / 4) * 4 : h;
  const out: Prim[] = solid ? [{ t: "box", p: [0, top / 2, 0], s: [w, top, d], ghost: true }] : [];
  const nx = Math.max(1, Math.round(w / 2.5)),
    nz = Math.max(1, Math.round(d / 2.5));
  const STEEL = "#8a8e96",
    WOOD = ["#b8bcc4", "#9ca0a8", "#c8ccd2", "#a8acb4"];
  // standards: galvanised tubes on base plates and sole plates, a coupler at every lift
  const pole = (x: number, z: number) => {
    out.push({ t: "cyl", p: [x, 0, z], r: 0.05, h, seg: 6, mat: Mat.Rail, tint: STEEL, deco: true });
    out.push({ t: "box", p: [x, 0.03, z], s: [0.5, 0.06, 0.24], mat: Mat.Prop, tint: WOOD[1], deco: true });
    out.push({ t: "box", p: [x, 0.075, z], s: [0.18, 0.03, 0.18], mat: Mat.Rail, deco: true });
    for (let y = 2; y <= h; y += 2)
      out.push({ t: "box", p: [x, y, z], s: [0.15, 0.13, 0.15], mat: Mat.Rail, tint: "#5a4a3c", deco: true });
    if (solid && h > top) out.push({ t: "box", p: [x, (top + h) / 2, z], s: [0.1, h - top, 0.1], ghost: true });
  };
  for (let i = 0; i <= nx; i++) for (const z of [-d / 2, d / 2]) pole(-w / 2 + (w * i) / nx, z);
  for (let k = 1; k < nz; k++) for (const x of [-w / 2, w / 2]) pole(x, -d / 2 + (d * k) / nz);
  for (let y = 2; y <= h; y += 2) {
    const ledgers: Prim[] = [
      { t: "box", p: [0, y, -d / 2], s: [w, 0.08, 0.08], mat: Mat.Rail, tint: STEEL, deco: true },
      { t: "box", p: [0, y, d / 2], s: [w, 0.08, 0.08], mat: Mat.Rail, tint: STEEL, deco: true },
      { t: "box", p: [-w / 2, y, 0], s: [0.08, 0.08, d], mat: Mat.Rail, tint: STEEL, deco: true },
      { t: "box", p: [w / 2, y, 0], s: [0.08, 0.08, d], mat: Mat.Rail, tint: STEEL, deco: true },
    ];
    out.push(...ledgers);
    if (solid && y > top) out.push(...ledgers.map(solidCopy));
    if (y % 4 === 0) {
      // the deck: transoms under it, steel deck boards (WOOD: their greys) laid across them, toe boards round the edge
      for (let k = 1; k < nz; k++)
        out.push({
          t: "box",
          p: [0, y - 0.12, -d / 2 + (d * k) / nz],
          s: [w, 0.07, 0.07],
          mat: Mat.Rail,
          tint: STEEL,
          deco: true,
        });
      const nb = Math.max(1, Math.round(w / 0.45));
      for (let i = 0; i < nb; i++)
        out.push({
          t: "box",
          p: [-w / 2 + ((i + 0.5) * w) / nb, y - 0.05, 0],
          s: [w / nb - 0.025, 0.06, d - (i % 3 ? 0 : 0.3)],
          mat: Mat.Prop,
          tint: WOOD[(i * 7 + y) % WOOD.length],
          deco: true,
        });
      for (const sz of [-1, 1])
        out.push({
          t: "box",
          p: [0, y + 0.06, sz * (d / 2 - 0.08)],
          s: [w - 0.2, 0.16, 0.04],
          mat: Mat.Prop,
          tint: WOOD[0],
          deco: true,
        });
      for (const sx of [-1, 1])
        out.push({
          t: "box",
          p: [sx * (w / 2 - 0.08), y + 0.06, 0],
          s: [0.04, 0.16, d - 0.2],
          mat: Mat.Prop,
          tint: WOOD[2],
          deco: true,
        });
    }
  }
  // site hoarding on the short faces up to the first lift (painted sheet between the standards) and a ladder
  // up one long face (all inside the block's faces)
  if (solid && h >= 4)
    for (const sx of [-1, 1])
      for (let k = 0; k < nz; k++)
        out.push({
          t: "box",
          p: [sx * (w / 2 - 0.09), 1.02, -d / 2 + ((k + 0.5) * d) / nz],
          s: [0.04, 1.9, d / nz - 0.16],
          mat: Mat.Prop,
          tint: k % 2 ? "#d8c8a0" : "#e89030",
          deco: true,
        });
  if (h >= 4) {
    const lx = w / 2 - (w / nx) * 0.5,
      lz = -d / 2 + 0.12;
    for (const dx of [-0.22, 0.22])
      out.push({
        t: "box",
        p: [lx + dx, top / 2 + 0.5, lz],
        s: [0.05, top + 1, 0.05],
        mat: Mat.Rail,
        tint: "#c8a030",
        deco: true,
      });
    for (let y = 0.3; y < top + 0.9; y += 0.3)
      out.push({ t: "box", p: [lx, y, lz], s: [0.44, 0.03, 0.03], mat: Mat.Rail, tint: "#c8a030", deco: true });
  }
  // diagonal braces on the long faces
  const L = dm.hypot(w, h);
  for (const z of [-d / 2 - 0.06, d / 2 + 0.06]) {
    const brace: Prim = {
      t: "box",
      p: [0, h / 2, z],
      s: [0.07, L, 0.07],
      tilt: [0, (dm.atan2(w, h) / RAD) * (z > 0 ? 1 : -1)],
      mat: Mat.Rail,
      tint: STEEL,
      deco: true,
    };
    out.push(brace, ...(solid ? [solidCopy(brace)] : []));
  }
  return named("scaffold", out);
}

/**
 * A tower crane's mast, h tall, with its jib along local +x (len m) and a short counter-jib: a lattice of yellow
 * steel angles on a concrete foot, a slewing ring and cab at the top, a hook hanging from the jib. Collision: the
 * foot and the mast as one square prism (the lattice is a wall to a car); everything above is out of reach.
 */
export function towerCrane(h: number, len: number): Prim[] {
  const a = 0.75,
    Y = "#e0a428",
    bay = 1.5;
  const out: Prim[] = [
    { t: "poly", p: [0, 0, 0], pts: sq(2.6), h: 0.7, bevel: 0.12, mat: Mat.Struct },
    { t: "box", p: [0, h / 2 + 0.35, 0], s: [2 * a + 0.12, h - 0.7, 2 * a + 0.12], ghost: true },
  ];
  const bar = (p: P3, s: P3, tilt?: P2, tint = Y): void => {
    out.push({ t: "box", p, s, ...(tilt ? { tilt } : {}), mat: Mat.Prop, tint, deco: true });
  };
  for (const sx of [-a, a]) for (const sz of [-a, a]) bar([sx, h / 2 + 0.35, sz], [0.14, h - 0.7, 0.14]);
  const n = Math.round((h - 0.7) / bay);
  const dy = (h - 0.7) / n,
    L = dm.hypot(2 * a, dy),
    ang = dm.atan2(2 * a, dy) / RAD;
  for (let i = 0; i < n; i++) {
    const y = 0.7 + (i + 0.5) * dy,
      f = i % 2 ? 1 : -1;
    for (const sz of [-a, a]) {
      bar([0, y, sz], [0.08, L, 0.08], [0, f * ang]);
      bar([0, y + dy / 2, sz], [2 * a, 0.08, 0.08]);
    }
    for (const sx of [-a, a]) {
      bar([sx, y, 0], [0.08, L, 0.08], [f * ang, 0]);
      bar([sx, y + dy / 2, 0], [0.08, 0.08, 2 * a]);
    }
  }
  // slewing ring, cab, the tower head; the jib and counter-jib (triangular lattices), counterweights, trolley and hook
  out.push({ t: "cyl", p: [0, h, 0], r: 1.25, h: 0.5, seg: 12, mat: Mat.Rail, tint: "#50545c", deco: true });
  out.push({
    t: "poly",
    p: [0.2, h + 0.5, 1.5],
    pts: rect(1.5, 1.7),
    h: 1.9,
    bevel: 0.2,
    mat: Mat.Rail,
    tint: Y,
    deco: true,
  });
  out.push({ t: "box", p: [0.2, h + 1.55, 2.37], s: [1.2, 0.9, 0.04], mat: Mat.Glow, deco: true });
  bar([0, h + 3, 0], [0.3, 5, 0.3]);
  const jib = (x0: number, x1: number, tip: number) => {
    const l = Math.abs(x1 - x0),
      mid = (x0 + x1) / 2,
      nb = Math.max(2, Math.round(l / 2));
    for (const sz of [-0.55, 0.55]) bar([mid, h + 0.9, sz], [l, 0.12, 0.12]);
    const rise = 1.3 - tip;
    bar(
      [mid, h + 0.9 + (1.3 + tip) / 2, 0],
      [dm.hypot(l, rise), 0.12, 0.12],
      [0, ((x1 > x0 ? -1 : 1) * dm.atan2(rise, l)) / RAD],
    );
    for (let i = 0; i <= nb; i++) {
      const x = x0 + ((x1 - x0) * i) / nb,
        top = 1.3 - (rise * i) / nb;
      bar([x, h + 0.9, 0], [0.07, 0.07, 1.1]);
      for (const sz of [-1, 1])
        bar(
          [x, h + 0.9 + top / 2, sz * 0.275],
          [0.07, dm.hypot(top, 0.55), 0.07],
          [(-sz * dm.atan2(0.55, top)) / RAD, 0],
        );
    }
  };
  jib(1, len, 0.5);
  jib(-1, -len * 0.32, 0.9);
  for (let i = 0; i < 3; i++)
    out.push({
      t: "box",
      p: [-len * 0.32 + 0.6 + i * 0.75, h + 0.35, 0],
      s: [0.6, 1.5, 1.5],
      mat: Mat.Struct,
      deco: true,
    });
  // tie bars from the tower head, the trolley, its cable and the hook block
  for (const [x1, y1] of [
    [len * 0.72, 1.5],
    [-len * 0.3, 1.9],
  ]) {
    const dyy = 5.3 - y1;
    bar(
      [x1 / 2, h + (5.5 + y1) / 2, 0],
      [dm.hypot(x1, dyy), 0.05, 0.05],
      [0, ((x1 > 0 ? -1 : 1) * dm.atan2(dyy, Math.abs(x1))) / RAD],
      "#50545c",
    );
  }
  const tx = len * 0.62;
  bar([tx, h + 0.75, 0], [1.0, 0.25, 1.0], undefined, "#50545c");
  bar([tx, h - 3.2, 0], [0.04, 7.6, 0.04], undefined, "#2c2e34");
  out.push({
    t: "poly",
    p: [tx, h - 7.7, 0],
    pts: rect(0.5, 0.3),
    h: 0.7,
    bevel: 0.1,
    mat: Mat.Rail,
    tint: Y,
    deco: true,
  });
  return named("crane", out);
}

/** A column ruin: plinth, shaft (fluted look: 16 sides), a broken top; collision cylinder. */
export function ruinedColumn(r: number, h: number, seed = 1): Prim[] {
  const R = rng(seed);
  const out: Prim[] = [
    { t: "poly", p: [0, 0, 0], pts: sq(r * 3), h: 0.7, bevel: 0.2, mat: Mat.Trim },
    { t: "cyl", p: [0, 0.7, 0], r, h: h - 0.7, seg: 16, mat: Mat.Struct, topMat: Mat.Struct },
    {
      t: "poly",
      p: [0, h - 0.2, 0],
      pts: ngon(7, r * 0.95, R()),
      h: 0.9,
      inset: r * 0.5,
      tilt: [(R() - 0.5) * 30, (R() - 0.5) * 30],
      mat: Mat.Struct,
      deco: true,
    },
  ];
  out.push(solidCopy(out[2]));
  return named("ruined column", out);
}

/** A fallen column drum lying along local x. */
export function fallenDrum(r: number, len: number): Prim[] {
  const drum: Prim = {
    t: "lathe",
    p: [0, r * 0.9, 0],
    prof: [
      [0, -len / 2],
      [r, -len / 2],
      [r, len / 2],
      [0, len / 2],
    ],
    seg: 14,
    tilt: [0, 90],
    mat: Mat.Struct,
    deco: true,
  };
  return named("fallen drum", [solidCopy(drum), drum]);
}

/** A cluster of ice spires (collision prisms) around the origin within radius r. */
export function iceSpires(n: number, r: number, hmax: number, seed = 5): Prim[] {
  const R = rng(seed);
  const out: Prim[] = [];
  const items: WebItem[] = [];
  for (let i = 0; i < n; i++) {
    const a = R() * Math.PI * 2,
      d = Math.sqrt(R()) * r;
    const h = hmax * (0.35 + 0.65 * R()) * (1 - (d / r) * 0.5);
    const rr = 0.8 + R() * 1.6;
    const sides = 5 + Math.floor(R() * 3);
    const spire: Prim & { t: "poly" } = {
      t: "poly",
      p: [dm.cos(a) * d, -0.2, dm.sin(a) * d],
      pts: ngon(sides, rr, R()),
      h,
      inset: rr * (0.75 + R() * 0.2),
      tilt: [(R() - 0.5) * 22, (R() - 0.5) * 22],
      yaw: R() * 360,
      mat: Mat.Ice,
      topMat: Mat.Ice,
    };
    out.push(spire);
    // footprint for the webs: a circle inside the tapering prism at height y, shrunk for its lean
    const ri = (y: number) =>
      Math.max(0.1, rr * dm.cos(Math.PI / sides) * (1 - (y + 0.2) / h) - 0.05 - 0.1 * (y + 0.2));
    items.push({
      foot: (y) => ngon(6, ri(y)).map(([px, pz]): P2 => [px + spire.p[0], pz + spire.p[2]]),
      h: h - 0.2,
      taper: true,
    });
  }
  return [...named("ice spire", out), ...webs(items)];
}

/** A snowy pine: trunk (collision) and three cones. */
export function pine(h: number): Prim[] {
  const r = h * 0.28;
  return named("pine", [
    { t: "cyl", p: [0, 0, 0], r: 0.35, h: h * 0.4, seg: 8, ghost: true },
    {
      t: "lathe",
      p: [0, 0, 0],
      prof: [
        [0.3, 0],
        [0.25, h * 0.3],
      ],
      seg: 8,
      mat: Mat.Prop2,
      tint: "#6a4a30",
      deco: true,
    },
    ...[0, 1, 2].map((i): Prim => ({
      t: "lathe",
      p: [0, h * (0.18 + i * 0.25), 0],
      prof: [
        [r * (1 - i * 0.25), 0],
        [r * (1 - i * 0.25) * 0.15, h * 0.42],
        [0, h * 0.44],
      ],
      seg: 10,
      mat: Mat.Prop,
      deco: true,
    })),
    {
      t: "lathe",
      p: [0, h * 0.18, 0],
      prof: [
        [0, -0.01],
        [r, -0.01],
      ],
      seg: 10,
      mat: Mat.Prop,
      deco: true,
    },
  ]);
}

/** A street lamp (deco, collision pole) with an arm toward local +z; lamp head at (0, h, arm). */
export function lampPost(h = 7, arm = 1.6): Prim[] {
  const base: Prim = {
    t: "lathe",
    p: [0, 0, 0],
    prof: [
      [0.4, 0],
      [0.4, 0.5],
      [0.2, 0.9],
    ],
    seg: 8,
    mat: Mat.Rail,
    deco: true,
  };
  return named("lamp post", [
    { t: "cyl", p: [0, 0, 0], r: 0.18, h, seg: 8, mat: Mat.Rail, topMat: Mat.Rail },
    base,
    solidCopy(base),
    { t: "box", p: [0, h - 0.1, arm / 2], s: [0.12, 0.12, arm], mat: Mat.Rail, deco: true },
    { t: "poly", p: [0, h - 0.35, arm], pts: rect(0.5, 0.9), h: 0.3, inset: -0.05, mat: Mat.Rail, deco: true },
    { t: "box", p: [0, h - 0.37, arm], s: [0.4, 0.05, 0.8], mat: Mat.Glow, deco: true },
  ]);
}

/** A steel truss beam (deco) from a to b: two chords and zig-zag diagonals, depth dh below. */
export function truss(a: P3, b: P3, dh = 1.4, w = 1.2): Prim[] {
  const out: Prim[] = [];
  const dx = b[0] - a[0],
    dz = b[2] - a[2],
    dy = b[1] - a[1];
  const L = dm.hypot(dx, dz);
  const yaw = dm.atan2(dx, dz) / RAD;
  const local: Prim[] = [];
  for (const sx of [-w / 2, w / 2]) {
    local.push({
      t: "sweep",
      path: [
        [sx, 0, 0],
        [sx, dy, L],
      ],
      prof: rectProf(0.2, -0.2, 0),
      shut: true,
      mat: Mat.Rail,
    });
    local.push({
      t: "sweep",
      path: [
        [sx, -dh, 0],
        [sx, dy - dh, L],
      ],
      prof: rectProf(0.2, 0, 0.2),
      shut: true,
      mat: Mat.Rail,
    });
  }
  const n = Math.max(2, Math.round(L / 2.4));
  for (let i = 0; i < n; i++) {
    const z0 = (L * i) / n,
      z1 = (L * (i + 1)) / n;
    const y0 = (dy * i) / n,
      y1 = (dy * (i + 1)) / n;
    const up = i % 2 === 0;
    for (const sx of [-w / 2, w / 2]) {
      const p0: P3 = [sx, up ? y0 - dh : y0, z0],
        p1: P3 = [sx, up ? y1 : y1 - dh, z1];
      const len = dm.hypot(p1[1] - p0[1], p1[2] - p0[2]);
      local.push({
        t: "box",
        p: [sx, (p0[1] + p1[1]) / 2, (z0 + z1) / 2],
        s: [0.1, 0.1, len],
        tilt: [(-dm.atan2(p1[1] - p0[1], z1 - z0) / RAD) * 1, 0],
        mat: Mat.Rail,
      });
    }
  }
  for (const p of xf(local, a[0], a[1], a[2], yaw)) out.push({ ...p, deco: true });
  return named("truss", out);
}

/** A billboard tower: a pole (collision) and a framed, lit board (Glow) facing local -z at height h. */
export function billboardTower(h: number, w = 12, bh = 5): Prim[] {
  const out: Prim[] = [
    { t: "cyl", p: [0, 0, 0], r: 0.6, h: h, seg: 10, mat: Mat.Rail, topMat: Mat.Rail },
    { t: "box", p: [0, h + bh / 2, 0.4], s: [w + 0.6, bh + 0.6, 0.5], mat: Mat.Rail, deco: true },
    { t: "box", p: [0, h + bh / 2, 0.1], s: [w, bh, 0.2], mat: Mat.Glow, deco: true },
    { t: "box", p: [0, h - 0.1, -0.6], s: [w, 0.15, 1.2], mat: Mat.Rail, deco: true },
  ];
  // the board (frame and screen) collides as drawn
  return named("billboard tower", [...out, solidCopy(out[1]), solidCopy(out[2])]);
}

/** A small lit pickup plinth (deco): a disc with a glowing ring, for pickups worth fighting over. */
export function plinth(r = 3): Prim[] {
  return named("plinth", [
    {
      t: "lathe",
      p: [0, 0, 0],
      prof: [
        [r, 0],
        [r, 0.12],
        [r - 0.3, 0.18],
        [0, 0.18],
      ],
      seg: 20,
      mat: Mat.Trim,
      deco: true,
    },
    {
      t: "lathe",
      p: [0, 0.181, 0],
      prof: [
        [r - 0.5, 0],
        [r - 0.8, 0],
      ],
      seg: 20,
      mat: Mat.Glow,
      deco: true,
    },
  ]);
}

/**
 * The parked jet (Melee): the Tripo model (tools/jetgen.ts, tools/blender/jet_build.py; src/sim/arenas/models/jet.ts)
 * at the game's size, nose at -z: 30 m long, 30 m span, the low wings' tops flat at 2.85 m (driven on), fin top at
 * 9.8. Drawn as generated (its own texture, baked light); collides with its decimated twin.
 */
export function jet(): Prim[] {
  return [
    ...named("jet", [
      { t: "mesh", p: [0, 0, 0], model: JET, part: "draw", deco: true, mat: Mat.Prop },
      { t: "mesh", p: [0, 0, 0], model: JET, part: "col", ghost: true, mat: Mat.Prop },
    ] as Prim[]),
    // a thin keel under the belly (1.5 m up, 0.8 m wide) so a car can't wedge its roof under the fuselage
    { t: "box", p: [0, 0.75, 0], s: [0.8, 1.5, 16], ghost: true, tag: "keel" },
  ];
}

/**
 * A city building w x d x h on its base (local, centred): collision box, a cornice round the roof, a parapet
 * (deco unless solid), pilasters on the faces, shop awnings at street level, an optional water tower on the roof.
 */
export function building(
  w: number,
  d: number,
  h: number,
  o: {
    mat?: Mat;
    tank?: boolean;
    parapet?: boolean;
    awnings?: ("n" | "s" | "e" | "w")[];
    seed?: number;
    /** A shop row's bay (m): piers stand on the shop party lines of the `awnings` faces only, and the awnings
     * themselves are left to the arena's dressing (per shop: src/view/downtownFronts.ts). */
    shopBay?: number;
    /** The party lines themselves (local, along the `awnings` faces), where the shops don't fill the face. */
    shopLines?: number[];
  } = {},
): Prim[] {
  const mat = o.mat ?? Mat.Metal;
  const out: Prim[] = [{ t: "box", p: [0, h / 2, 0], s: [w, h, d], mat, topMat: Mat.Deck }];
  const loop: P3[] = [
    [-w / 2, h, -d / 2],
    [w / 2, h, -d / 2],
    [w / 2, h, d / 2],
    [-w / 2, h, d / 2],
  ];
  // cornice: outward overhang round the roof edge (the path's right side faces inward, so the profile goes s < 0)
  const ring = (y: number) => {
    let a = 0;
    for (let i = 0; i < 4; i++) a += loop[i][0] * loop[(i + 1) % 4][2] - loop[(i + 1) % 4][0] * loop[i][2];
    const pts = loop.map(([x, , z]) => [x, y, z] as P3);
    return a > 0 ? pts : pts.reverse();
  };
  out.push({
    t: "sweep",
    path: ring(h - 0.9),
    prof: [
      [0.05, 0],
      [-0.25, 0.15],
      [-0.55, 0.55],
      [-0.6, 0.9],
      [0.05, 0.9],
    ],
    closed: true,
    shut: true,
    skin: "cornice",
    mat: Mat.Trim,
    deco: true,
  });
  if (o.parapet)
    out.push({
      t: "sweep",
      path: ring(h),
      prof: rectProf(0.35, 0, 0.9, 0.2),
      closed: true,
      shut: true,
      skin: "parapet",
      mat: Mat.Trim,
      deco: true,
    });
  // a band between storeys and pilasters every ~8 m on the long faces
  out.push({
    t: "sweep",
    path: ring(4.6),
    prof: [
      [0.05, 0],
      [-0.2, 0.05],
      [-0.2, 0.4],
      [0.05, 0.45],
    ],
    closed: true,
    shut: true,
    skin: "cornice",
    mat: Mat.Trim,
    deco: true,
  });
  for (const [fx, fz, len, yaw] of [
    [0, -d / 2, w, 0],
    [0, d / 2, w, 180],
    [-w / 2, 0, d, 90],
    [w / 2, 0, d, -90],
  ] as const) {
    const shopSide = (o.awnings ?? []).includes(yaw === 0 ? "s" : yaw === 180 ? "n" : yaw === 90 ? "w" : "e");
    if (o.shopBay && !shopSide) continue;
    // (the shader fits whole shop bays to the face the same way: floor(len / bay + 0.5))
    const n = o.shopBay ? Math.max(1, Math.floor(len / o.shopBay + 0.5)) : Math.max(1, Math.round(len / 8));
    const along = o.shopLines
      ? o.shopLines.filter((s) => Math.abs(s) < len / 2 - 0.5).map((s) => (yaw === 90 ? -s : s) / len)
      : Array.from({ length: n - 1 }, (_, k) => (k + 1) / n - 0.5);
    for (const t of along) {
      const [lx, lz] = [dm.cos(yaw * RAD) * t * len, -dm.sin(yaw * RAD) * t * len];
      out.push(
        ...xf(
          [
            {
              t: "box",
              p: [0, (h - 5.5) / 2 + 5, -0.15],
              s: [0.7, h - 5.5, 0.3],
              mat: Mat.Trim,
              deco: true,
              skin: "pilaster",
            },
          ],
          fx + lx,
          0,
          fz + lz,
          yaw,
        ),
      );
    }
  }
  for (const side of o.shopBay ? [] : (o.awnings ?? [])) {
    const [fx, fz, len, yaw] =
      side === "s"
        ? [0, -d / 2, w, 0]
        : side === "n"
          ? [0, d / 2, w, 180]
          : side === "w"
            ? [-w / 2, 0, d, 90]
            : [w / 2, 0, d, -90];
    out.push(
      ...xf(
        [
          {
            t: "box",
            p: [0, 3.4, -0.9],
            s: [len - 2, 0.12, 1.8],
            tilt: [-14, 0],
            mat: Mat.Canvas,
            deco: true,
          },
        ],
        fx,
        0,
        fz,
        yaw,
      ),
    );
  }
  if (o.tank) {
    const r = 2.2;
    out.push(
      ...[-1, 1].flatMap((sx) =>
        [-1, 1].map((sz): Prim => ({
          t: "box",
          p: [sx * 1.4, h + 1.5, sz * 1.4],
          s: [0.25, 3, 0.25],
          mat: Mat.Rail,
          deco: true,
        })),
      ),
      {
        t: "lathe",
        p: [0, h + 3, 0],
        prof: [
          [0, 0],
          [r, 0],
          [r, 3.2],
          [r * 0.4, 4.4],
          [0, 4.5],
        ],
        seg: 14,
        mat: Mat.Prop2,
        tint: "#8a6a48",
        deco: true,
      },
    );
  }
  return out;
}

/** A tanker truck along local z (cab at +z): chassis, cab, the tank on its trailer, wheels. Collision boxes. */
export function tankerTruck(tint = "#c8ccd0", cab = "#b83028"): Prim[] {
  const out: Prim[] = [
    { t: "box", p: [0, 0.9, 0], s: [2.2, 0.4, 17], mat: Mat.Rail, deco: true },
    { t: "poly", p: [0, 1.1, 6.6], pts: rect(2.5, 3.2), h: 2.3, bevel: 0.25, mat: Mat.Prop, tint: cab, deco: true },
    {
      t: "lathe",
      p: [0, 2.3, -2],
      prof: [
        [0, -6.4],
        [1.0, -6.3],
        [1.3, -5.8],
        [1.3, 5.8],
        [1.0, 6.3],
        [0, 6.4],
      ],
      seg: 16,
      tilt: [90, 0],
      mat: Mat.Prop,
      tint,
      deco: true,
    },
  ];
  for (const z of [-7, -5.6, 1.5, 6.6])
    for (const sx of [-1, 1])
      out.push({
        t: "lathe",
        p: [sx * 1.1, 0.5, z],
        prof: [
          [0.5, -0.18],
          [0.5, 0.18],
          [0, 0.2],
        ],
        seg: 10,
        tilt: [0, -90 * sx],
        mat: Mat.Prop2,
        tint: "#2a2a2e",
        deco: true,
      });
  // collision: copies of the chassis, cab and tank, a block in each wheel (its corners 0.14 outside the tyre)
  out.push(...out.slice(0, 3).map(solidCopy));
  for (const z of [-7, -5.6, 1.5, 6.6])
    for (const sx of [-1, 1]) out.push({ t: "box", p: [sx * 1.11, 0.5, z], s: [0.38, 0.9, 0.9], ghost: true });
  return named("tanker truck", out);
}
