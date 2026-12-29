// Road Kill's dressing that is baked with the arena (deco: drawn and lit, no collision; docs/handoff/polish-roadkill.md).
// The collision of every piece is the old one, prim for prim: only what is drawn over it changed.
//   wrecks      HIRISE's generated saloon / SUV (re-packed into Road Kill's atlas, models/roadkill.ts) over
//               crashedCar()'s collision hulls
//   tanker      the generated tanker (tools/rkprops.ts) over tankerTruck()'s collision
//   pump island the generated island (tools/rkprops.ts) over the gas station's two pump blocks
//   canopy      square steel shoes and heads on the canopy's columns, recessed light panels in its soffit
//   spans       the overpasses' girders and piers, their guardrails with open stretches (these collide)
//   fittings    a lamp body for every baked lamp that has something to hang from: bulkheads under the viaduct and
//               the flyover, wall packs on the perimeter wall and the warehouse fronts (data/lights.json)
import * as dm from "../dmath.ts";
import { Mat, type MeshModel, type Prim } from "../arena.ts";
import LIGHTS from "../../../data/lights.json" with { type: "json" };
import { column, deck, ngon, named, railing, xf, type DeckOpts, type P3 } from "./kit.ts";
import { crashedCar, rolledCar, tankerTruck } from "./props.ts";
import { PUMP, SEDAN, TANKER, VAN } from "./models/roadkill.ts";

type P2 = [number, number];
const rect = (w: number, d: number): P2[] => [
  [-w / 2, -d / 2],
  [w / 2, -d / 2],
  [w / 2, d / 2],
  [-w / 2, d / 2],
];
const mesh = (model: MeshModel, p: [number, number, number], o: Partial<Prim> = {}): Prim =>
  ({ t: "mesh", p, model, part: "draw", deco: true, mat: Mat.Prop, ...o }) as Prim;

/** A wreck: a burnt-out shell when it lies on its side (90) or roof (180) and for every third upright one, else an
 * abandoned saloon / SUV (HIRISE's generated cars); each collides as its own hulls. */
export function wreck(tint: string, roll = 0, suv = false, k = 0): Prim[] {
  if (roll || k % 3 === 0) return crashedCar(k, roll);
  return named("crashed car", rolledCar(suv ? VAN : SEDAN, suv ? 1.7 : 1.42, 0, tint));
}

/** The generated tanker over tankerTruck()'s collision (along z, the cab at +z). */
export function tanker(): Prim[] {
  return named("tanker truck", [...tankerTruck().filter((p) => p.ghost), mesh(TANKER, [0, 0, 0])]);
}

/** The pump island over a pump block's collision (1.2 x 3 m, 1.8 tall, long along z). */
export function pumpIsland(x: number, z: number): Prim[] {
  return named("pump island", [
    { t: "poly", p: [x, 0, z], pts: rect(1.2, 3), h: 1.8, bevel: 0.1, ghost: true },
    mesh(PUMP, [x, 0, z]),
  ]);
}

/** A canopy column: kit column()'s collision and shaft, with a square steel shoe and head for its classical
 * plinth and capital. */
export function canopyColumn(x: number, z: number, r: number, h: number): Prim[] {
  const out = column(x, z, r, h).filter((p) => !(p.deco && p.t === "lathe"));
  out.push(
    { t: "poly", p: [x, 0, z], pts: rect(r * 3.0, r * 3.0), h: 0.9, bevel: 0.14, mat: Mat.Rail, deco: true },
    { t: "box", p: [x, h - 0.26, z], s: [r * 2.9, 0.5, r * 2.9], mat: Mat.Rail, deco: true },
  );
  return named("column", out);
}

/** Recessed light panels in a canopy's soffit (its underside at y), nx x nz of them over w x d. */
export function soffitLights(x: number, y: number, z: number, w: number, d: number, nx = 3, nz = 2): Prim[] {
  const out: Prim[] = [];
  for (let i = 0; i < nx; i++)
    for (let k = 0; k < nz; k++) {
      const px = x + ((i + 0.5) / nx - 0.5) * w,
        pz = z + ((k + 0.5) / nz - 0.5) * d;
      out.push(
        { t: "box", p: [px, y - 0.05, pz], s: [5.4, 0.1, 1.7], mat: Mat.Rail, deco: true },
        { t: "box", p: [px, y - 0.11, pz], s: [5.0, 0.04, 1.3], mat: Mat.Glow, deco: true },
      );
    }
  return out;
}

/** A roof water tank (deco) on a block's roof at height h: a riveted steel drum with hoops and a conical cap on a braced
 * steel stand, a feed pipe down to the roof (the kit's was one bare lathe in the tyre material: it drew black). */
export function roofTank(x: number, h: number, z: number, r = 2.1, tint = "#a8a096"): Prim[] {
  const out: Prim[] = [];
  const leg = r * 0.66,
    stand = 2.6,
    RUST = "#6a4e40";
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) {
      out.push({
        t: "box",
        p: [x + sx * leg, h + stand / 2, z + sz * leg],
        s: [0.2, stand, 0.2],
        mat: Mat.Rail,
        deco: true,
      });
      out.push({ t: "box", p: [x + sx * leg, h + 0.04, z + sz * leg], s: [0.5, 0.08, 0.5], mat: Mat.Rail, deco: true });
    }
  for (const y of [0.9, stand - 0.1])
    for (const s of [-1, 1]) {
      out.push({ t: "box", p: [x, h + y, z + s * leg], s: [leg * 2, 0.12, 0.12], mat: Mat.Rail, deco: true });
      out.push({ t: "box", p: [x + s * leg, h + y, z], s: [0.12, 0.12, leg * 2], mat: Mat.Rail, deco: true });
    }
  const ang = dm.atan2(stand - 1.0, leg * 2) / (Math.PI / 180);
  const diag = dm.hypot(stand - 1.0, leg * 2);
  for (const s of [-1, 1]) {
    out.push({
      t: "box",
      p: [x, h + stand / 2 + 0.4, z + s * leg],
      s: [diag, 0.07, 0.07],
      tilt: [0, s * ang],
      mat: Mat.Rail,
      deco: true,
    });
    out.push({
      t: "box",
      p: [x + s * leg, h + stand / 2 + 0.4, z],
      s: [0.07, 0.07, diag],
      tilt: [s * ang, 0],
      mat: Mat.Rail,
      deco: true,
    });
  }
  out.push({ t: "cyl", p: [x, h + stand, z], r: r + 0.18, h: 0.16, seg: 16, mat: Mat.Rail, deco: true });
  out.push({
    t: "lathe",
    p: [x, h + stand + 0.16, z],
    prof: [
      [0, 0],
      [r, 0],
      [r, 3.3],
    ],
    seg: 16,
    mat: Mat.Prop,
    tint,
    deco: true,
  });
  for (const y of [0.5, 1.65, 2.8])
    out.push({
      t: "cyl",
      p: [x, h + stand + 0.16 + y, z],
      r: r + 0.05,
      h: 0.1,
      seg: 16,
      mat: Mat.Rail,
      tint: RUST,
      deco: true,
    });
  out.push({
    t: "lathe",
    p: [x, h + stand + 3.46, z],
    prof: [
      [r + 0.2, 0],
      [r + 0.2, 0.08],
      [0.25, 1.25],
      [0, 1.3],
    ],
    seg: 16,
    mat: Mat.Rail,
    tint: RUST,
    deco: true,
  });
  out.push({ t: "cyl", p: [x + r * 0.5, h, z + r * 0.3], r: 0.09, h: stand + 0.1, seg: 6, mat: Mat.Rail, deco: true });
  return named("roof tank", out);
}

/** A bulkhead lamp under a soffit at y (its lens just under p). */
function bulkhead(x: number, y: number, z: number, alongX: boolean, tint?: string): Prim[] {
  const s = (a: number, b: number): [number, number, number] => (alongX ? [a, 0, b] : [b, 0, a]);
  const [hw, , hd] = s(1.5, 0.5),
    [lw, , ld] = s(1.2, 0.3);
  return [
    { t: "box", p: [x, y - 0.09, z], s: [hw, 0.18, hd], mat: Mat.Rail, deco: true },
    { t: "box", p: [x, y - 0.2, z], s: [lw, 0.05, ld], mat: Mat.Glow, tint, deco: true },
  ];
}

/** A wall pack: a lamp housing flush on the wall point w at height y, facing out along (nx, nz), its lens below. */
function wallPack(w: P2, y: number, nx: number, nz: number, tint?: string): Prim[] {
  const ax = Math.abs(nx) > 0.5;
  const sz = (out: number, across: number, h: number): [number, number, number] =>
    ax ? [out, h, across] : [across, h, out];
  const at = (o: number, dy: number): [number, number, number] => [w[0] + nx * o, y + dy, w[1] + nz * o];
  return [
    { t: "box", p: at(0.04, 0.2), s: sz(0.08, 1.3, 0.8), mat: Mat.Rail, deco: true },
    {
      t: "box",
      p: at(0.24, 0.3),
      s: sz(0.4, 1.0, 0.34),
      tilt: ax ? [0, nx > 0 ? 14 : -14] : [nz > 0 ? -14 : 14, 0],
      mat: Mat.Rail,
      deco: true,
    },
    { t: "box", p: at(0.26, 0.1), s: sz(0.34, 0.8, 0.06), mat: Mat.Glow, tint, deco: true },
  ];
}

/**
 * Lamp bodies for the baked lamps (data/lights.json roadkill.lamps): under the viaduct (soffit 6.8) and the flyover
 * (12.8) a bulkhead; within 4 m of the perimeter wall (half size H) or of a block's face (blocks: x, z, w, d, h),
 * a wall pack on it. Lamps in the open (the lots' fill) get none.
 */
export function lampFittings(H: number, blocks: [number, number, number, number, number][]): Prim[] {
  const out: Prim[] = [];
  const lamps = (LIGHTS as unknown as { roadkill: { lamps: { p: [number, number, number]; color: string }[] } })
    .roadkill.lamps;
  for (const { p, color } of lamps) {
    const [x, y, z] = p;
    if (Math.abs(z) < 9 && Math.abs(y - 6.6) < 0.01) {
      out.push(...bulkhead(x, 6.8, z, true, color));
      continue;
    }
    if (Math.abs(x) < 8 && y > 12 && y < 12.7) {
      out.push(...bulkhead(x, 12.8, z, false, color));
      continue;
    }
    let best: { d: number; w: P2 } | null = null;
    const tryW = (d: number, w: P2) => {
      if (d > 0.3 && d < 4 && (!best || d < best.d)) best = { d, w };
    };
    tryW(H - x, [H, z]);
    tryW(H + x, [-H, z]);
    tryW(H - z, [x, H]);
    tryW(H + z, [x, -H]);
    for (const [bx, bz, w, d, h] of blocks) {
      if (y > h - 0.8) continue;
      const x0 = bx - w / 2,
        x1 = bx + w / 2,
        z0 = bz - d / 2,
        z1 = bz + d / 2;
      if (z > z0 + 0.5 && z < z1 - 0.5) {
        tryW(x0 - x, [x0, z]);
        tryW(x - x1, [x1, z]);
      }
      if (x > x0 + 0.5 && x < x1 - 0.5) {
        tryW(z0 - z, [x, z0]);
        tryW(z - z1, [x, z1]);
      }
    }
    if (best) {
      const w = (best as { d: number; w: P2 }).w;
      const l = dm.hypot(x - w[0], z - w[1]);
      out.push(...wallPack(w, y, (x - w[0]) / l, (z - w[1]) / l, color));
    }
  }
  return named("lamp fitting", out);
}

/** A street lamp's head on a wall bracket (the wall at the origin, the arm 1.8 m toward +z), its lens in `tint`. */
export function bracketLamp(tint: string): Prim[] {
  return named("bracket lamp", [
    { t: "box", p: [0, -0.1, 0.05], s: [0.4, 0.9, 0.1], mat: Mat.Rail, deco: true },
    { t: "box", p: [0, -0.1, 0.9], s: [0.12, 0.12, 1.8], mat: Mat.Rail, deco: true },
    { t: "poly", p: [0, -0.35, 1.8], pts: rect(0.5, 0.9), h: 0.3, inset: -0.05, mat: Mat.Rail, deco: true },
    { t: "box", p: [0, -0.37, 1.8], s: [0.4, 0.05, 0.8], mat: Mat.Glow, tint, deco: true },
  ]);
}

// ── the overpasses ──

/** A convex profile (a, y) extruded over |b| <= hb: along x (a = x, b = z) or along z (a = z, b = x). */
function prism(prof: P2[], hb: number, alongX: boolean, p: P3, skin: string): Prim {
  const v = ([a, y]: P2, b: number): P3 => (alongX ? [a, y, b] : [b, y, a]);
  const faces = [prof.map((q) => v(q, -hb)), prof.map((q) => v(q, hb))];
  prof.forEach((q, i) => {
    const r = prof[(i + 1) % prof.length];
    faces.push([v(q, -hb), v(r, -hb), v(r, hb), v(q, hb)]);
  });
  return { t: "hull", p, faces, mat: Mat.Struct, skin };
}

const octagon = (r: number): P2[] => ngon(8, r / dm.cos(Math.PI / 8), 0.5);

/** An overpass deck without the kit's legs: it spans between the piers below. */
export const spanDeck = (x: number, z: number, w: number, d: number, h: number, lips?: DeckOpts["lips"]): Prim[] =>
  deck(x, z, w, d, h, { legs: true, lips }).filter((p) => !["leg", "foot", "beam"].includes(p.skin ?? ""));

/**
 * Two girders under a soffit (y), `g` deep, `off` either side of the deck's middle line, from a to b along x or z; at
 * every pier position they haunch down to `deep`.
 */
export function girders(alongX: boolean, a: number, b: number, y: number, off: number, g: number, piers: P2[]): Prim[] {
  const out: Prim[] = [];
  for (const s of [-off, off]) {
    const at = (u: number): P3 => (alongX ? [u, y, s] : [s, y, u]);
    const m = at((a + b) / 2);
    out.push({
      t: "box",
      p: [m[0], y - g / 2, m[2]],
      s: alongX ? [b - a, g, 1.1] : [1.1, g, b - a],
      mat: Mat.Struct,
      skin: "beam",
    });
    for (const [u, deep] of piers) {
      const l0 = Math.max(a - u, -9),
        l1 = Math.min(b - u, 9);
      const prof: P2[] = [
        [l0, -0.02],
        [l0, -g],
        [Math.max(l0, -1.4), -deep],
        [Math.min(l1, 1.4), -deep],
        [l1, -g],
        [l1, -0.02],
      ];
      out.push(prism(prof, 0.62, alongX, at(u), "beam"));
    }
  }
  return named("girder", out);
}

/** One big pier on the deck's middle line: an octagonal shaft and a hammerhead `w` wide up to the soffit y (the deck
 * runs along x or z). */
export function hammerhead(x: number, z: number, y: number, w: number, r: number, alongX: boolean): Prim[] {
  const lo = y - 2.3;
  return named("pier", [
    { t: "poly", p: [x, 0, z], pts: octagon(r), h: lo + 0.1, mat: Mat.Struct, skin: "pier" },
    { t: "poly", p: [x, 0, z], pts: octagon(r + 0.22), h: 0.5, bevel: 0.2, mat: Mat.Trim, skin: "foot" },
    prism(
      [
        [-w / 2, y],
        [w / 2, y],
        [w / 2, y - 0.9],
        [r + 0.5, lo],
        [-r - 0.5, lo],
        [-w / 2, y - 0.9],
      ],
      r * 0.8,
      !alongX,
      [x, 0, z],
      "pier",
    ),
  ]);
}

/** A portal across a deck along z: two legs outside the deck's edges (the lane under it stays open), a beam at y. */
export function portal(z: number, leg: number, y: number, r: number): Prim[] {
  const out: Prim[] = [
    { t: "box", p: [0, y - 0.9, z], s: [leg * 2 + r * 2 + 0.6, 1.8, 1.9], mat: Mat.Struct, skin: "pier" },
  ];
  for (const x of [-leg, leg])
    out.push(
      { t: "poly", p: [x, 0, z], pts: octagon(r), h: y - 1.7, mat: Mat.Struct, skin: "pier" },
      { t: "poly", p: [x, 0, z], pts: octagon(r + 0.22), h: 0.5, bevel: 0.2, mat: Mat.Trim, skin: "foot" },
    );
  return named("pier", out);
}

/** An open stretch of an edge, from a to b: how it came to be open. */
export type Gap = [from: number, to: number, kind: "crash" | "works" | "stub"];
/** A guardrail from a to b at height y on a deck's edge, along x or z; `out`: the side it falls to (+1 / -1). */
export interface OpenRail {
  alongX: boolean;
  edge: number;
  out: number;
  a: number;
  b: number;
  y: number;
  gaps: Gap[];
}
const rails = (alongX: boolean, edge: number, a: number, b: number, y: number, gaps: Gap[]): OpenRail => ({
  alongX,
  edge,
  out: Math.sign(edge),
  a,
  b,
  y,
  gaps,
});
/** The overpasses' rails: every opening has open floor below it (tools/rkdrops.ts drives off each). */
export const OPEN_RAILS: OpenRail[] = [
  // the viaduct, north and south, and the outer edges of its end platforms (the wall lanes, the plasma)
  rails(true, 9, -92, 92, 8, [
    [-83, -67, "crash"],
    [-48, -32, "works"],
    [45, 61, "stub"],
  ]),
  rails(true, -9, -92, 92, 8, [
    [-46, -30, "stub"],
    [13, 29, "crash"],
    [58, 74, "works"],
  ]),
  rails(false, 107, -8.7, 8.7, 8, [[-5, 5, "works"]]),
  rails(false, -107, -8.7, 8.7, 8, [[-5, 5, "works"]]),
  // the flyover's south span, east and west (the middle ones drop onto the viaduct), and its north span
  rails(false, 8, -109, 31.7, 14, [
    [-98, -82, "crash"],
    [-54, -36, "stub"],
    [-6, 6, "works"],
  ]),
  rails(false, -8, -109, 31.7, 14, [
    [-94, -78, "works"],
    [-58, -42, "crash"],
    [-6, 6, "works"],
  ]),
  rails(false, 8, 46.3, 109, 14, [[92, 106, "works"]]),
  rails(false, -8, 46.3, 109, 14, [[57, 71, "crash"]]),
];

/**
 * A guardrail with open stretches a car can drop through. Every gap has a striped edge, a lit post at both ends, and
 * torn rail (crash), chevron boards (works) or an unfinished slip road's stub (stub).
 */
export function openRail({ alongX, edge, out, a, b, y, gaps }: OpenRail): Prim[] {
  const prims: Prim[] = [];
  const line = edge - out * 0.3;
  const rail = (u: number, v: number) => {
    if (v - u > 0.5)
      prims.push(
        ...railing(
          alongX
            ? [
                [u, line],
                [v, line],
              ]
            : [
                [line, u],
                [line, v],
              ],
          y,
        ),
      );
  };
  let from = a;
  for (const [g0, g1, kind] of gaps) {
    rail(from, g0);
    from = g1;
    const c = (g0 + g1) / 2;
    prims.push(
      ...xf(gapDress(g1 - g0, kind), alongX ? c : edge, y, alongX ? edge : c, alongX ? -90 * out : out > 0 ? 0 : 180),
    );
  }
  rail(from, b);
  return prims;
}

const YELLOW = "#ffc81e",
  BLACK = "#17181c",
  RED = "#ff5a3c";
/** A gap's dressing, local: the edge along z through the origin (`len` long), +x outward, the deck at y 0. */
function gapDress(len: number, kind: Gap[2]): Prim[] {
  const out: Prim[] = [];
  const h = len / 2;
  const reach = kind === "stub" ? 3.2 : 0;
  const bit = (p: P3, s: P3, tint: string, tilt?: P2, yaw = 0): Prim => ({
    t: "box",
    p,
    s,
    yaw,
    ...(tilt ? { tilt } : {}),
    mat: Mat.Prop,
    tint,
    deco: true,
  });
  if (reach) {
    out.push({
      t: "box",
      p: [reach / 2, -0.45, 0],
      s: [reach, 0.9, len],
      mat: Mat.Struct,
      topMat: Mat.Deck,
      skin: "slab",
    });
    for (let z = -h + 0.4; z < h; z += 0.8) out.push(bit([reach + 0.35, -0.35, z], [0.9, 0.05, 0.05], "#7a4a34"));
  }
  // stripes on the edge and down its face
  const n = Math.round(len);
  for (let i = 0; i < n; i++) {
    const z = -h + ((i + 0.5) * len) / n,
      tint = i % 2 ? BLACK : YELLOW;
    out.push(bit([reach - 0.2, 0.02, z], [0.4, 0.04, len / n], tint));
    out.push(bit([reach + (reach ? 0.03 : 0.16), -0.24, z], [0.06, 0.4, len / n], tint));
  }
  for (const s of [-1, 1]) {
    const z = s * (h + 0.25);
    // the lit end post
    out.push({ t: "box", p: [-0.3, 0.6, z], s: [0.46, 1.2, 0.46], mat: Mat.Prop, tint: YELLOW });
    out.push(bit([-0.3, 0.75, z], [0.48, 0.3, 0.48], BLACK));
    out.push({
      t: "box",
      p: [-0.3, 1.2, z],
      s: [0.44, 0.34, 0.44],
      tint: RED,
      deco: true,
      fixture: { kind: "beacon", size: 1.1, pool: 0, pulse: true },
    });
    if (kind === "crash") {
      // the torn rail bent over the edge, hanging down the deck's face (nothing of it stands in the opening)
      for (const [y, l, k] of [
        [-0.35, 2.4, 0],
        [-0.75, 1.9, 0.5],
      ])
        out.push({
          t: "box",
          p: [0.3 + k * 0.1, y, z - s * (0.7 + k)],
          s: [0.1, 0.1, l],
          tilt: [s * (58 - k * 16), 0],
          mat: Mat.Rail,
          deco: true,
        });
    } else {
      // chevron boards on the rail beside the opening
      for (let i = 0; i < 6; i++)
        out.push(bit([-0.56, 0.62, z + s * (0.5 + i * 0.4)], [0.06, 0.7, 0.4], i % 2 ? "#f2ede2" : "#e8641c"));
    }
  }
  return named("rail gap", out);
}

/** Where the overpasses' cover plates sit: over the parapets' joints, at a rhythm nobody kept to (x along the viaduct, z
 * along the flyover; the stains under them: src/view/roadkillWalls.ts). */
export const PLATES = {
  viaductN: [-88, -61.5, -52, -24, -7.5, 14, 33.5, 64, 81],
  viaductS: [-79, -57, -21, -2, 8.5, 38, 49.5, 84],
  flyoverE: [-103, -76, -62, -28, -12, 12.5, 24, 53, 80],
  flyoverW: [-99, -71, -33, -19, 9, 21.5, 77, 88, 101],
};
/** Drain pipes down the structure: foot (x, z), the way they face, from and to (a stub that ends high has lost the rest). */
export const PIPES: { x: number; z: number; out: P2; y0: number; y1: number }[] = [
  { x: -71, z: 1.3, out: [0, 1], y0: 0.5, y1: 4.5 },
  { x: 26, z: -1.3, out: [0, -1], y0: 2.7, y1: 4.5 },
  { x: 71, z: 1.3, out: [0, 1], y0: 0.5, y1: 4.5 },
  { x: -9.5, z: -68.85, out: [0, 1], y0: 0.5, y1: 8.8 },
  { x: 9.5, z: -27.15, out: [0, -1], y0: 3.4, y1: 8.8 },
  { x: -92.5, z: 20.4, out: [1, 0], y0: 0.2, y1: 5.2 },
  { x: 92.5, z: -26.6, out: [-1, 0], y0: 1.9, y1: 4.0 },
  { x: 92.5, z: 17.6, out: [-1, 0], y0: 0.2, y1: 6.0 },
  { x: 19.2, z: 109, out: [0, -1], y0: 0.2, y1: 11.2 },
  { x: -27.6, z: 109, out: [0, -1], y0: 3.2, y1: 8.6 },
  { x: -15.6, z: -109, out: [0, 1], y0: 0.2, y1: 12.2 },
  { x: 31, z: -109, out: [0, 1], y0: 0.2, y1: 7.2 },
];

/** What is fixed to the overpasses (drawn only, 20 cm proud at most): bearing plates, drain pipes, conduit to the lamps,
 * cover plates over the joints, bird spikes on one portal (the other has the birds). */
export function structureDetail(): Prim[] {
  const out: Prim[] = [];
  const bit = (p: P3, s: P3, tilt?: P2): void => {
    out.push({ t: "box", p, s, ...(tilt ? { tilt } : {}), mat: Mat.Rail, deco: true });
  };
  for (const z of [-70, -26])
    for (const x of [-5, 5]) {
      bit([x, 10.62, z], [1.7, 0.16, 2.1]);
      bit([x, 10.78, z], [1.4, 0.16, 1.5]);
    }
  for (const q of PIPES) {
    const [nx, nz] = q.out;
    const at = (o: number, y: number): P3 => [q.x + nx * o, y, q.z + nz * o];
    out.push({ t: "cyl", p: at(0.13, q.y0), r: 0.085, h: q.y1 - q.y0, seg: 8, mat: Mat.Rail, deco: true });
    for (let y = q.y1 - 0.3; y > q.y0 + 0.1; y -= 1.9) bit(at(0.1, y), nx ? [0.2, 0.09, 0.3] : [0.3, 0.09, 0.2]);
    bit(at(0.13, q.y1), [0.3, 0.24, 0.3]);
  }
  // the lamps on the viaduct's ramps: a box behind each bracket, conduit up from the ground, on along the wall from two
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) {
      const x = sx * 92.44;
      bit([sx * 92.25, 5.4, sz * 14], [0.5, 0.8, 0.36]);
      bit([x, 2.65, sz * 14.1], [0.07, 5.1, 0.07]);
      if (sx === sz) {
        bit([x, 4.1, sz * 18.6], [0.06, 0.06, 9]);
        bit([sx * 92.4, 4.1, sz * 23.1], [0.2, 0.46, 0.34]);
      }
    }
  // and on the flyover's
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) {
      const z = sz * 108.94;
      bit([sx * 13.1, 3.9, z], [0.07, 7.4, 0.07]);
      const y = sx > 0 ? 5.3 : 6.4,
        l = sx * sz > 0 ? 10 : 5;
      bit([sx * (13.1 + l / 2), y, z], [l, 0.06, 0.06]);
      bit([sx * (13.1 + l), y, sz * 108.9], [0.4, 0.5, 0.2]);
    }
  for (const x of PLATES.viaductN) bit([x, 7.72, 9.15], [0.55, 0.56, 0.05]);
  for (const x of PLATES.viaductS) bit([x, 7.72, -9.15], [0.55, 0.56, 0.05]);
  for (const z of PLATES.flyoverE) bit([8.15, 13.72, z], [0.05, 0.56, 0.55]);
  for (const z of PLATES.flyoverW) bit([-8.15, 13.72, z], [0.05, 0.56, 0.55]);
  for (const s of [-1, 1]) {
    bit([0, 10.61, -26 + s * 0.8], [7.6, 0.03, 0.1]);
    for (let k = 0; k <= 20; k++) bit([-3.7 + k * 0.37, 10.72, -26 + s * 0.8], [0.02, 0.24, 0.02], [s * 24, 0]);
  }
  return named("structure detail", out);
}
