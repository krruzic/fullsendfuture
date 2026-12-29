// Tundra's dressing (the polish pass; src/sim/arenas/battle.ts tundra()): everything here is deco (drawn and baked,
// no collision) and either flush on something that collides or above / outside the play space: snow-laden pines over
// the same collision trunk, the light fittings that carry data/lights.json's lamps (river bank floods and bulkheads,
// soffit lights under the bridges and the ice arch, beacons on the barrier runs, floods on the station mast),
// icicles under copings, bridge and arch edges, and the station's fittings.
import * as dm from "../dmath.ts";
import { Mat, type Prim } from "../arena.ts";
import { named, rect, xf, type P2 } from "./kit.ts";
import { rng } from "./props.ts";

const steel = "#5a6470";
/** Lens colours (the arena shader tints a lamp lens by its prim's tint: themes.ts `lensTint`), as data/lights.json's
 * lamps: sodium amber on the banks and the station, warm white floods, the ice arch cold. */
export const AMBER = "#ffa24a",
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

/** Pines where no car stands: on the steep-topped snow beds that cut the open corners, three to a bed, clear of the lane
 * in front (drawn only: nothing gets up there but a flyer sliding off). [corner x, z, the way the bed's legs turn] */
export function cornerPines(corners: [number, number, number, number][]): Prim[] {
  const out: Prim[] = [];
  corners.forEach(([x, z, sx, sz], i) => {
    for (const [a, b, h] of [
      [1.5, 1.5, 9.5],
      [4.4, 1.2, 6.4],
      [1.2, 4.3, 5.2 + (i % 2)],
    ])
      out.push(...xf(snowPine(h + (i % 3) * 0.6, i * 9 + Math.round(h)).filter((p) => p.deco), x + sx * a, 1.35, z + sz * b)); // prettier-ignore
  });
  return named("pine", out);
}

/** Snow lying on the station's huts and its two fuel tanks' tops (tundra(), tundraYard()). */
export function tundraRoofSnow(): Prim[] {
  const lump = (x: number, y: number, z: number, w: number, d: number, h: number): Prim => ({
    t: "poly",
    p: [x, y, z],
    pts: rect(w, d),
    h,
    inset: h * 0.9,
    mat: Mat.Trim,
    skin: "drift",
    deco: true,
  });
  return named("station", [lump(-101.4, 5.2, 52, 3.1, 2.2, 0.34), lump(-98.4, 5.2, 52, 2.8, 2.3, 0.24)]);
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

/** Where the ice arch crosses the river. */
export const ARCH_X = 30;

/** A soffit light under a slab whose underside is at y. */
export function soffit(x: number, y: number, z: number, along: "x" | "z" = "x", tint = AMBER): Prim[] {
  const s = (a: number, b: number): [number, number, number] => (along === "x" ? [a, 0, b] : [b, 0, a]);
  const fr = s(1.5, 0.6),
    ln = s(1.3, 0.4);
  return [
    { t: "box", p: [x, y - 0.05, z], s: [fr[0], 0.1, fr[2]], mat: Mat.Rail, tint: steel, deco: true },
    { t: "box", p: [x, y - 0.12, z], s: [ln[0], 0.06, ln[2]], mat: Mat.Glow, tint, deco: true },
  ];
}

/** Lamp positions shared with data/lights.json (tools/tundralamps.py: the fittings below stand where its lamps are). */
export const TUNDRA_LAMPS = {
  mast: [-84.5, 20.6, 60] as [number, number, number],
  /** Yard floods high on the west and east end walls (x = -+120, y 5.2): z (the quarter-pipe has the rest). */
  yard: [
    [-68, -44, 44, 68],
    [-68, -44, 28],
  ],
};

/** Every fitting. The river's rim lights, the bridges', the tunnel's and the gallery's are in tundraRiver.ts. */
export function tundraFittings(): Prim[] {
  const out: Prim[] = [];
  const L = TUNDRA_LAMPS;
  for (const sx of [-1, 1]) for (const z of L.yard[sx < 0 ? 0 : 1]) out.push(...flood(sx * 120, 5.2, z, -sx, 0, 1.4));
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
    skin: "icicle",
    deco: true,
  };
}

/** Icicles in ragged clusters along an edge from a to b (xz), hanging from y. */
export function icicleRun(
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

/** Icicles under the gallery's roof (the ice arch has its own: tundraArch.ts). */
export function tundraIcicles(): Prim[] {
  const R = rng(77);
  const out: Prim[] = [];
  for (const s of [-1, 1]) {
    out.push(...icicleRun(s * 7.9, 0, s * 7.9, 17.5, 5.1, R, { len: 1.0, fill: 0.5 }));
  }
  out.push(...icicleRun(-7.5, -0.88, 7.5, -0.88, 5.1, R, { len: 1.1, fill: 0.6 }));
  return named("icicle", out);
}

/** The research station's fittings (flush on the domes, the mast and the container huts). */
export function tundraStation(): Prim[] {
  const out: Prim[] = [];
  // dome airlocks: a framed door with a lit porthole, facing the middle of the arena
  for (const [x, z, r, yaw] of [
    [-100, 68, 6.5, 115],
    [-81, 72, 5, 150],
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
    out.push({ t: "cyl", p: [-88, y, 60], r: 0.68, h: 0.16, seg: 8, mat: Mat.Rail, tint: steel, deco: true });
  out.push(
    {
      t: "lathe",
      p: [-88.75, 15.2, 60],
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
    { t: "cyl", p: [-88, 22, 60], r: 0.16, h: 1.6, seg: 6, mat: Mat.Rail, tint: steel, deco: true },
    { t: "cyl", p: [-88, 23.6, 60], r: 0.22, h: 0.3, seg: 6, mat: Mat.Glow, tint: RED, deco: true },
  );
  // container huts (long along x at z 52): a door and a lit window on the south face, a vent on the upper one
  for (const [y, x0] of [
    [0, -103],
    [2.62, -97.5],
  ])
    out.push(
      { t: "box", p: [x0, y + 1.12, 50.755], s: [1.1, 2.1, 0.06], mat: Mat.Rail, tint: "#8a96a4", deco: true },
      { t: "box", p: [x0, y + 1.6, 50.72], s: [0.5, 0.4, 0.03], mat: Mat.Glow, tint: AMBER, deco: true },
      { t: "box", p: [x0 + 3.4, y + 1.55, 50.755], s: [1.6, 0.7, 0.05], mat: Mat.Rail, tint: steel, deco: true },
      { t: "box", p: [x0 + 3.4, y + 1.55, 50.725], s: [1.4, 0.5, 0.03], mat: Mat.Glow, tint: AMBER, deco: true },
    );
  return named("station", out);
}
