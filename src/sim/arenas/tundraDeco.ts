// Tundra's dressing (the polish pass; src/sim/arenas/battle.ts tundra()): everything here is deco (drawn and baked,
// no collision) and either flush on something that collides or above / outside the play space: snow-laden pines over
// the same collision trunk, the light fittings that carry data/lights.json's lamps (river bank floods and bulkheads,
// soffit lights under the bridges and the ice arch, beacons on the barrier runs, floods on the station mast),
// icicles under copings, bridge and arch edges, and the station's fittings.
import * as dm from "../dmath.ts";
import { Mat, type Prim } from "../arena.ts";
import { named, xf, type P2 } from "./kit.ts";
import { rng } from "./props.ts";

const steel = "#5a6470";
/** Lens colours (the arena shader tints a lamp lens by its prim's tint: themes.ts `lensTint`), as data/lights.json's
 * lamps: sodium amber on the banks and the station, warm white floods, the ice arch cold. */
const AMBER = "#ffa24a",
  WARM = "#ffd6a0",
  COLD = "#bfeeff",
  RED = "#ff3020";

/** A snow-laden spruce: the same collision trunk as props.ts pine(), five drooping skirts of boughs. */
export function snowPine(h: number, seed = 1): Prim[] {
  const R = rng(seed * 7 + 3);
  const r = h * 0.3;
  const out: Prim[] = [
    { t: "cyl", p: [0, 0, 0], r: 0.35, h: h * 0.4, seg: 8, ghost: true },
    {
      t: "lathe",
      p: [0, 0, 0],
      prof: [
        [0.34, 0],
        [0.24, h * 0.34],
      ],
      seg: 8,
      mat: Mat.Rail,
      tint: "#6a4c36",
      deco: true,
    },
  ];
  const tiers = 5;
  for (let i = 0; i < tiers; i++) {
    const t = i / (tiers - 1);
    const y0 = h * (0.16 + 0.62 * t ** 0.9),
      rr = r * (1 - 0.74 * t) * (0.94 + 0.12 * R()),
      th = h * (0.3 - 0.07 * t);
    out.push({
      t: "lathe",
      p: [0, y0, 0],
      // a drooping hem, the skirt, a shoulder under the next tier
      prof: [
        [rr * 0.55, 0.1 * th],
        [rr, -0.06 * th],
        [rr * 0.62, 0.34 * th],
        [rr * 0.2, 0.92 * th],
        [0.02, i === tiers - 1 ? 1.25 * th : th],
      ],
      seg: 9,
      yaw: R() * 360,
      tilt: [(R() - 0.5) * 3, (R() - 0.5) * 3],
      mat: Mat.Brick,
      deco: true,
    });
  }
  return named("pine", out);
}

/** A flood on a wall: housing and lens, on the wall face at (x, y, z) whose outward normal is (nx, nz). */
function flood(x: number, y: number, z: number, nx: number, nz: number, w = 1.0): Prim[] {
  const yaw = nx !== 0 ? 90 : 0;
  const at = (d: number, dy: number, s: [number, number, number], mat: Mat, tint?: string): Prim => ({
    t: "box",
    p: [x + nx * d, y + dy, z + nz * d],
    s,
    yaw,
    mat,
    deco: true,
    ...(tint ? { tint } : {}),
  });
  return [
    at(0.05, 0.3, [0.5, 0.5, 0.14], Mat.Rail, steel),
    at(0.2, 0.12, [w, 0.3, 0.44], Mat.Rail, steel),
    at(0.22, -0.045, [w - 0.14, 0.05, 0.36], Mat.Glow, WARM),
    at(0.425, 0.08, [w - 0.14, 0.16, 0.03], Mat.Glow, WARM),
  ];
}

/** A bulkhead light flush on a wall. */
function bulkhead(x: number, y: number, z: number, nx: number, nz: number): Prim[] {
  const yaw = nx !== 0 ? 90 : 0;
  return [
    {
      t: "box",
      p: [x + nx * 0.04, y, z + nz * 0.04],
      s: [0.72, 0.34, 0.12],
      yaw,
      mat: Mat.Rail,
      tint: steel,
      deco: true,
    },
    {
      t: "box",
      p: [x + nx * 0.09, y, z + nz * 0.09],
      s: [0.56, 0.2, 0.08],
      yaw,
      mat: Mat.Glow,
      tint: AMBER,
      deco: true,
    },
  ];
}

/** A soffit light under a slab whose underside is at y. */
function soffit(x: number, y: number, z: number, along: "x" | "z" = "x", tint = AMBER): Prim[] {
  const s = (a: number, b: number): [number, number, number] => (along === "x" ? [a, 0, b] : [b, 0, a]);
  const fr = s(1.5, 0.6),
    ln = s(1.3, 0.4);
  return [
    { t: "box", p: [x, y - 0.05, z], s: [fr[0], 0.1, fr[2]], mat: Mat.Rail, tint: steel, deco: true },
    { t: "box", p: [x, y - 0.12, z], s: [ln[0], 0.06, ln[2]], mat: Mat.Glow, tint, deco: true },
  ];
}

/** Lamp positions shared with data/lights.json (tools: the fittings below stand where its lamps are). */
export const TUNDRA_LAMPS = {
  /** River floods: x, bank side (lamp at z = side * 8.6, y -1.2). */
  river: [
    [-83, -1],
    [-97, 1],
    [-53, -1],
    [-67, 1],
    [-23, -1],
    [-37, 1],
    [37, -1],
    [23, 1],
    [67, -1],
    [53, 1],
    [97, -1],
    [83, 1],
  ] as [number, number][],
  basinX: [97, 107, 112],
  endZ: [-12, 0, 12],
  barrier: [-84, -74, -46, 40],
  /** The cutwater's beacon (x, z; on its top at y 1.6). */
  prow: [0, 6.4] as [number, number],
  mast: [-84.5, 20.6, 52] as [number, number, number],
  /** Yard floods high on both end walls (x = +-120, y 5.2): z. */
  yard: [-60, -36, 36, 60],
};

/** The bank bulkheads: x, bank side (lights.json's y -0.6 row at z = side * 9). */
export const TUNDRA_BULKHEADS: [number, number][] = [
  [-120, -1],
  [-110, 1],
  [-110, -1],
  [-100, 1],
  [-100, -1],
  [-90, 1],
  [-90, -1],
  [-80, -1],
  [-70, 1],
  [-70, -1],
  [-50, 1],
  [-50, -1],
  [-40, 1],
  [-40, -1],
  [-30, 1],
  [-20, 1],
  [-20, -1],
  [-10, 1],
  [10, 1],
  [20, 1],
  [20, -1],
  [30, -1],
  [40, 1],
  [40, -1],
  [50, 1],
  [50, -1],
  [70, 1],
  [70, -1],
  [80, 1],
  [90, 1],
  [90, -1],
  [100, 1],
  [100, -1],
  [110, 1],
  [110, -1],
  [120, 1],
];

/** Every fitting. `small` = the bank bulkheads' [x, side] list (from lights.json: the y -0.6 row). */
export function tundraFittings(small: [number, number][]): Prim[] {
  const out: Prim[] = [];
  const L = TUNDRA_LAMPS;
  // the bank is at |z| = 10 along the river (|x| < 90), 20 round the basins
  const bank = (x: number) => (Math.abs(x) < 90 ? 10 : 20);
  for (const [x, s] of L.river) out.push(...flood(x, -1.2, s * bank(x), 0, -s));
  for (const [x, s] of small) if (Math.abs(x) < 119) out.push(...bulkhead(x, -0.6, s * bank(x), 0, -s));
  for (const sx of [-1, 1]) {
    for (const x of L.basinX) for (const s of [-1, 1]) out.push(...flood(sx * x, -1.0, s * 20, 0, -s));
    for (const z of L.endZ) out.push(...flood(sx * 120, -1.2, z, -sx, 0, 1.4));
    for (const z of L.yard) out.push(...flood(sx * 120, 5.2, z, -sx, 0, 1.4));
    // under the bridges
    for (const z of [-7, 0, 7]) out.push(...soffit(sx * 60, -0.6, z, "z"));
  }
  // under the ice arch
  for (const z of [-6, 6]) out.push(...soffit(22, 5.8, z, "x", COLD));
  // beacons on the barrier runs
  for (const x of L.barrier)
    out.push(
      { t: "box", p: [x, 0.84, -16], s: [0.5, 0.08, 0.2], mat: Mat.Rail, tint: steel, deco: true },
      { t: "cyl", p: [x, 0.88, -16], r: 0.11, h: 0.3, seg: 8, mat: Mat.Glow, tint: AMBER, deco: true },
      { t: "cyl", p: [x, 1.18, -16], r: 0.14, h: 0.05, seg: 8, mat: Mat.Rail, tint: steel, deco: true },
    );
  out.push(
    { t: "cyl", p: [L.prow[0], 1.6, L.prow[1]], r: 0.09, h: 1.0, seg: 6, mat: Mat.Rail, tint: steel, deco: true },
    { t: "cyl", p: [L.prow[0], 2.6, L.prow[1]], r: 0.13, h: 0.3, seg: 8, mat: Mat.Glow, tint: AMBER, deco: true },
    { t: "cyl", p: [L.prow[0], 2.9, L.prow[1]], r: 0.16, h: 0.05, seg: 8, mat: Mat.Rail, tint: steel, deco: true },
  );
  // the station mast's floods (on the truss arm, 20 m up)
  const [mx, my, mz] = L.mast;
  for (const dx of [-1.6, 1.6])
    out.push(
      { t: "box", p: [mx + dx, my + 0.35, mz], s: [1.3, 0.5, 0.7], mat: Mat.Rail, tint: steel, deco: true },
      { t: "box", p: [mx + dx, my + 0.08, mz], s: [1.1, 0.06, 0.54], mat: Mat.Glow, tint: WARM, deco: true },
    );
  return named("fitting", out);
}

/** One icicle hanging from (x, y, z). */
function icicle(x: number, y: number, z: number, len: number, r: number): Prim {
  return {
    t: "lathe",
    p: [x, y, z],
    prof: [
      [0.005, -len],
      [r, 0],
    ] as P2[],
    seg: 3,
    mat: Mat.Ice,
    deco: true,
  };
}

/** Icicles in ragged clusters along an edge from a to b (xz), hanging from y. */
function icicleRun(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  y: number,
  R: () => number,
  o: { len?: number; gap?: number; fill?: number } = {},
): Prim[] {
  const out: Prim[] = [];
  const L = dm.hypot(bx - ax, bz - az);
  const gap = o.gap ?? 0.34,
    maxLen = o.len ?? 0.8,
    fill = o.fill ?? 0.5;
  let u = R() * 2;
  while (u < L) {
    // a cluster: a long one in the middle, shorter to the sides; then a bare stretch
    const n = 2 + Math.floor(R() * 6);
    for (let i = 0; i < n && u < L; i++) {
      const k = 1 - Math.abs((i + 0.5) / n - 0.5) * 1.5;
      const len = maxLen * (0.25 + 0.75 * R()) * Math.max(0.25, k);
      const t = u / L;
      out.push(icicle(ax + (bx - ax) * t, y, az + (bz - az) * t, len, 0.035 + len * 0.07));
      u += gap * (0.6 + 0.8 * R());
    }
    u += (gap * n * (1 - fill)) / fill + R() * 3;
  }
  return out;
}

/** Icicles: under the bank copings along the river and round the basins, under the bridges' edges and the arch. */
export function tundraIcicles(): Prim[] {
  const R = rng(77);
  const out: Prim[] = [];
  for (const s of [-1, 1]) {
    // (the north bank's run breaks at the cutwater under the landing hill)
    if (s > 0) {
      out.push(...icicleRun(-89, 9.86, -8.4, 9.86, -0.06, R, { len: 0.75, fill: 0.3 }));
      out.push(...icicleRun(8.4, 9.86, 89, 9.86, -0.06, R, { len: 0.75, fill: 0.3 }));
    } else out.push(...icicleRun(-89, s * 9.86, 89, s * 9.86, -0.06, R, { len: 0.75, fill: 0.3 }));
    for (const sx of [-1, 1]) {
      out.push(...icicleRun(sx * 91, s * 19.86, sx * 119, s * 19.86, -0.06, R, { len: 0.7, fill: 0.3 }));
      out.push(...icicleRun(sx * 89.86, s * 11, sx * 89.86, s * 19, -0.06, R, { len: 0.6, fill: 0.3 }));
      // bridge edges (the slab's underside at -0.6)
      out.push(...icicleRun(sx * 60 + s * 6.9, -9, sx * 60 + s * 6.9, 9, -0.6, R, { len: 0.7, fill: 0.55 }));
    }
    // the ice arch: long ones along both edges of the slab (underside 5.8)
    out.push(...icicleRun(22 + s * 4.4, -13.5, 22 + s * 4.4, 13.5, 5.8, R, { len: 1.5, gap: 0.4, fill: 0.7 }));
  }
  return named("icicle", out);
}

/** The research station's fittings (flush on the domes, the mast and the container huts). */
export function tundraStation(): Prim[] {
  const out: Prim[] = [];
  // dome airlocks: a framed door with a lit porthole, facing the middle of the arena
  for (const [x, z, r, yaw] of [
    [-102, 60, 6.5, 115],
    [-84, 70, 5, 150],
  ] as [number, number, number, number][]) {
    const door: Prim[] = [
      { t: "box", p: [0, 1.25, r + 0.12], s: [2.2, 2.5, 0.5], mat: Mat.Rail, tint: steel, deco: true },
      { t: "box", p: [0, 1.15, r + 0.38], s: [1.5, 2.1, 0.06], mat: Mat.Prop, deco: true },
      { t: "box", p: [0, 1.75, r + 0.42], s: [0.7, 0.45, 0.04], mat: Mat.Glow, tint: AMBER, deco: true },
      { t: "box", p: [0, 2.62, r + 0.3], s: [1.2, 0.14, 0.3], mat: Mat.Glow, tint: AMBER, deco: true },
    ];
    out.push(...xf(door, x, 0, z, yaw));
    // a vent stack on the crown
    out.push(
      {
        t: "cyl",
        p: [x, r + (r > 6 ? 1.5 : 1.2) - 0.1, z],
        r: 0.45,
        h: 0.9,
        seg: 8,
        mat: Mat.Rail,
        tint: steel,
        deco: true,
      },
      {
        t: "cyl",
        p: [x, r + (r > 6 ? 1.5 : 1.2) + 0.8, z],
        r: 0.62,
        h: 0.14,
        seg: 8,
        mat: Mat.Rail,
        tint: steel,
        deco: true,
      },
    );
  }
  // the mast: climbing rungs' cage bands, a dish, guy collars, a beacon
  for (let y = 3; y < 21; y += 3)
    out.push({ t: "cyl", p: [-88, y, 52], r: 0.68, h: 0.16, seg: 8, mat: Mat.Rail, tint: steel, deco: true });
  out.push(
    {
      t: "lathe",
      p: [-88.75, 15.2, 52],
      prof: [
        [0.05, 0],
        [0.7, 0.12],
        [1.0, 0.38],
      ],
      seg: 10,
      tilt: [0, 78],
      mat: Mat.Canvas,
      deco: true,
    },
    { t: "cyl", p: [-88, 22, 52], r: 0.16, h: 1.6, seg: 6, mat: Mat.Rail, tint: steel, deco: true },
    { t: "cyl", p: [-88, 23.6, 52], r: 0.22, h: 0.3, seg: 6, mat: Mat.Glow, tint: RED, deco: true },
  );
  // container huts (long along x at z 44): a door and a lit window on the south face, a vent on the upper one
  for (const [y, x0] of [
    [0, -103],
    [2.62, -97.5],
  ])
    out.push(
      { t: "box", p: [x0, y + 1.12, 42.755], s: [1.1, 2.1, 0.06], mat: Mat.Rail, tint: "#8a96a4", deco: true },
      { t: "box", p: [x0, y + 1.6, 42.72], s: [0.5, 0.4, 0.03], mat: Mat.Glow, tint: AMBER, deco: true },
      { t: "box", p: [x0 + 3.4, y + 1.55, 42.755], s: [1.6, 0.7, 0.05], mat: Mat.Rail, tint: steel, deco: true },
      { t: "box", p: [x0 + 3.4, y + 1.55, 42.725], s: [1.4, 0.5, 0.03], mat: Mat.Glow, tint: AMBER, deco: true },
    );
  return named("station", out);
}
