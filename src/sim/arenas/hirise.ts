// 9. HIRISE: the top four decks of a multi-storey car park among the towers, at night (docs/arenas.md). Three covered
// levels and the open roof, 8 m floor to floor. Ways up and down: THE CORKSCREW (a two-way helix in the west block,
// a landing at every level), three straight ramps scissored along the east edge, THE LIFT (a car platform cycling
// ground <-> roof through a notch at the atrium's west end: drive across it north-south), and the holes: the atrium
// (roof to ground), the ramp wells, the lift shaft and a missing slab bay on each upper level. No kickers.
import * as dm from "../dmath.ts";
import { boostPad, Mat, type ArenaDef, type LiftDef, type Prim } from "../arena.ts";
import { boostRamp, named, railing, ramp, rect, rectProf, xf, type P2, type P3 } from "./kit.ts";
import { container, lampPost, pipe, rng } from "./props.ts";
import { BOOTH, PAYSTATION, SEDAN, VAN } from "./models/hirise.ts";
import { COVERED } from "./models/props.ts";

const RAD = Math.PI / 180;
/** Inner faces of the parapets (the air fence). */
export const HX = 66,
  HZ = 44;
/** Floor to floor, slab thickness, deck heights. */
export const FH = 8,
  SLAB = 0.8;
export const LEVELS = [0, 8, 16, 24];
const ROOF = LEVELS[3];
/** Level colours (column bands, wall stripes, signs): P1 yellow, P2 red, P3 blue, the roof green. */
export const LEVEL_TINT = ["#f0b428", "#e04a30", "#2f7df0", "#3cc070"];

/**
 * Each level's own light (the mood pass): P1 sodium amber, P2 cool white, P3 green-white; `alt` is the odd tube of
 * another batch, `accent` the level colour's lit strips (column heads, washes).
 */
export const LEVEL_LIGHT = [
  { tube: "#ffbc70", alt: "#ff9c4c", power: 7600 },
  { tube: "#dfeaff", alt: "#fff0dc", power: 5400 },
  { tube: "#c8ffd6", alt: "#a8f0e6", power: 6000 },
];
/** The corkscrew's bulkhead lights (one every quarter turn: light, dark, light up the lane). */
export const HELIX_LIGHT = "#9fd6ff";

/** The corkscrew: centre, lane centre radius, lane half width, its block (square, in the south-west corner). */
export const HELIX = { x: -47, z: -25, r: 12.5, hw: 6, half: 19, seg: 15, land: 45 };
/** The lift's deck (x0..x1, z0..z1), the atrium beside it. */
export const LIFT = { x0: -6, x1: 4, z0: -5, z1: 5, rest: 0.52, thick: 0.4 };
export const ATRIUM = { x0: 4, x1: 26, z0: -9, z1: 9 };
/** The cradle hung in the atrium (its deck's top at y). */
export const CRADLE = { x0: 11, x1: 18, z0: -2.5, z1: 2.5, y: 18.6 };
export type Rect = [number, number, number, number];
/**
 * The straight ramps, each from `lv` up to lv + 1: its rectangle and the way it rises (n: +z, w: -x); its well in the
 * slab above is the same rectangle.
 */
export const RAMPS: { lv: number; r: Rect; up: "n" | "w" }[] = [
  { lv: 0, r: [54, HX, -20, 20], up: "n" },
  // (36 m long: 26 m of level deck before ramp 2's foot to turn onto it, 9 m between its top and ramp 3's foot)
  { lv: 1, r: [4, 40, 32, HZ], up: "w" },
  { lv: 2, r: [-41, -5, 32, HZ], up: "w" },
];
/** The missing slab bays: [level whose slab is broken, x0, x1, z0, z1] (they run out through the edge). */
export const BAYS: [number, number, number, number, number][] = [
  [1, 12, 24, -HZ - 0.5, -32],
  [2, -14, -2, -HZ - 0.5, -32],
  [3, -HX - 0.5, -54, 8, 20],
];
/**
 * Columns (1 m thick: round in the atrium, square in the hall) on every level: [x, z]. The decks span from the frame outside the parapets to four columns
 * standing in the atrium's corners (inside the hole: they take no floor from a lane) and one in the west hall, on
 * P1 and P3 between the noses of an island of bays.
 */
export const HALL_COLUMN: P2 = [-47, 19];
export const COLUMNS: P2[] = [
  [ATRIUM.x0 + 0.5, ATRIUM.z1 - 0.5],
  [ATRIUM.x1 - 0.5, ATRIUM.z1 - 0.5],
  [ATRIUM.x0 + 0.5, ATRIUM.z0 + 0.5],
  [ATRIUM.x1 - 0.5, ATRIUM.z0 + 0.5],
  HALL_COLUMN,
];
/** Ramp 1 is hollow from here up (z): P1's north-east corner runs through under it. */
export const UNDER = { z0: 2, thick: 0.7 };

type Look = { skin?: string; mat?: Mat; topMat?: Mat; deco?: boolean; ghost?: boolean; tint?: string; mover?: string };
const bx = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, look: Look = {}): Prim => ({
  t: "box",
  p: [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2],
  s: [x1 - x0, y1 - y0, z1 - z0],
  ...look,
});
/** A slab x0..x1 / z0..z1 with rectangular holes, as boxes (strips merged along x). */
function slab(y: number, r: Rect, holes: Rect[], look: Look, thick = SLAB): Prim[] {
  const xs = [...new Set([r[0], r[1], ...holes.flatMap((h) => [h[0], h[1]])])]
    .filter((x) => x >= r[0] && x <= r[1])
    .sort((a, b) => a - b);
  const zs = [...new Set([r[2], r[3], ...holes.flatMap((h) => [h[2], h[3]])])]
    .filter((z) => z >= r[2] && z <= r[3])
    .sort((a, b) => a - b);
  const out: Prim[] = [];
  for (let k = 0; k < zs.length - 1; k++) {
    let run: number | null = null;
    for (let i = 0; i <= xs.length - 1; i++) {
      const cx = i < xs.length - 1 ? (xs[i] + xs[i + 1]) / 2 : 0,
        cz = (zs[k] + zs[k + 1]) / 2;
      const open = i === xs.length - 1 || holes.some((h) => cx > h[0] && cx < h[1] && cz > h[2] && cz < h[3]);
      if (!open && run === null) run = xs[i];
      if (open && run !== null) {
        out.push(bx(run, xs[i], y - thick, y, zs[k], zs[k + 1], look));
        run = null;
      }
    }
  }
  return out;
}

/** Parts of a..b not covered by the cuts. */
function spans(a: number, b: number, cuts: [number, number][]): [number, number][] {
  let out: [number, number][] = [[a, b]];
  for (const [c0, c1] of cuts)
    out = out.flatMap(([s, e]) => {
      const r: [number, number][] = [];
      if (c0 > s) r.push([s, Math.min(e, c0)]);
      if (c1 < e) r.push([Math.max(s, c1), e]);
      return r.filter(([p, q]) => q - p > 0.05);
    });
  return out;
}

/** A parapet run along an edge at level y: a concrete upstand (collision) with a galvanised rail on top (deco). */
function parapet(a: P2, b: P2, y: number, out: number): Prim[] {
  // `out`: +1 / -1, the side of the run that is outside (along x for z-runs, along z for x-runs)
  const alongX = a[1] === b[1];
  const [x0, x1] = alongX ? [Math.min(a[0], b[0]), Math.max(a[0], b[0])] : [a[0], a[0] + out * 0.5];
  const [z0, z1] = alongX ? [a[1], a[1] + out * 0.5] : [Math.min(a[1], b[1]), Math.max(a[1], b[1])];
  const X0 = Math.min(x0, x1),
    X1 = Math.max(x0, x1),
    Z0 = Math.min(z0, z1),
    Z1 = Math.max(z0, z1);
  const mid: P3[] = alongX
    ? [
        [X0, y, (Z0 + Z1) / 2],
        [X1, y, (Z0 + Z1) / 2],
      ]
    : [
        [(X0 + X1) / 2, y, Z0],
        [(X0 + X1) / 2, y, Z1],
      ];
  return [
    { ...bx(X0, X1, y, y + 0.85, Z0, Z1, { mat: Mat.Wall, topMat: Mat.Wall }), skin: "parapet" },
    { t: "sweep", path: mid, prof: rectProf(0.14, 1.0, 1.14), shut: true, mat: Mat.Rail, deco: true, skin: "railing" },
    // the collision reaches the rail's top (a car's body can't hook over the upstand)
    bx(
      X0 + (alongX ? 0 : 0.1),
      X1 - (alongX ? 0 : 0.1),
      y + 0.85,
      y + 1.14,
      Z0 + (alongX ? 0.1 : 0),
      Z1 - (alongX ? 0.1 : 0),
      {
        ghost: true,
      },
    ),
  ];
}

/** A corner stair core: a triangular tower in the building's corner (sx, sz = +-1), its diagonal face the deflector. */
function core(sx: number, sz: number, leg: number, top: number): Prim[] {
  const cx = sx * (HX + 0.5),
    cz = sz * (HZ + 0.5);
  const pts: P2[] = [
    [cx, cz],
    [cx - sx * leg, cz],
    [cx, cz - sz * leg],
  ];
  const out: Prim[] = [{ t: "poly", p: [0, 0, 0], pts, h: top, mat: Mat.Wall, topMat: Mat.Deck }];
  // on the diagonal at every level (deco): painted blockwork to 4 m (wall modules), the stair lobby's glazed doors in
  // the middle, a band in the level's colour above
  const mx = cx - sx * leg * 0.5,
    mz = cz - sz * leg * 0.5;
  const yaw = dm.atan2(-sx, -sz) / RAD;
  const W = leg * Math.SQRT2 - 1.2;
  LEVELS.forEach((y, lv) => {
    out.push(
      ...xf(
        [
          { t: "box", p: [0, 2, 0.05], s: [Math.floor(W / 4) * 4, 4, 0.1], mat: Mat.Brick, deco: true },
          { t: "box", p: [0, 2, 0.1], s: [4, 4, 0.2], mat: Mat.Ice, deco: true },
          { t: "box", p: [0, 4.3, 0.06], s: [W, 0.6, 0.12], mat: Mat.Prop, tint: LEVEL_TINT[lv], deco: true },
          { t: "box", p: [0, 4.12, 0.5], s: [4.4, 0.16, 1.0], mat: Mat.Rail, deco: true },
        ],
        mx,
        y,
        mz,
        yaw,
      ),
    );
  });
  return out;
}

/** A low 45 degree deflector in an inside corner at (x, z): legs toward (sx, 0) and (0, sz). */
const deflect = (x: number, z: number, sx: number, sz: number, y: number, leg = 6, h = 1.6): Prim => ({
  t: "poly",
  p: [0, y, 0],
  pts: [
    [x, z],
    [x + sx * leg, z],
    [x, z + sz * leg],
  ],
  h,
  inset: h * 0.37,
  mat: Mat.Trim,
});

/** A point on the helix: angle a (degrees from +x toward +z), radius r. */
const hpt = (a: number, r: number): P2 => [HELIX.x + dm.cos(a * RAD) * r, HELIX.z + dm.sin(a * RAD) * r];
/** Where the ray from the helix centre at angle a meets its square block's faces. */
function onSquare(a: number): P2 {
  const c = dm.cos(a * RAD),
    s = dm.sin(a * RAD);
  const k = HELIX.half / Math.max(Math.abs(c), Math.abs(s));
  const snap = (v: number) => (Math.abs(Math.abs(v) - HELIX.half) < 1e-6 ? Math.sign(v) * HELIX.half : v);
  return [HELIX.x + snap(c * k), HELIX.z + snap(s * k)];
}
/** Deck height of the helix lane at unwrapped angle a (0 = the ground landing's middle; 360 per level). */
export function helixY(a: number): number {
  const turn = Math.floor((a + HELIX.land) / 360);
  const local = a - turn * 360;
  const k = Math.max(0, Math.min(1, (local - HELIX.land) / (360 - 2 * HELIX.land)));
  return Math.min(ROOF, turn * FH + k * FH);
}

function corkscrew(): Prim[] {
  const H = HELIX;
  const out: Prim[] = [];
  // (the drum ends a parapet's height over the roof: nothing up there to land on and be stranded; its crown is a
  // ring beam on posts, soft)
  const top = ROOF + 1.2;
  const crown = ROOF + 5;
  // the lane: one swept slab from the end of the ground landing to the end of the roof landing
  const path: P3[] = [];
  for (let a = H.land; a <= 3 * 360 + H.land + 1e-6; a += H.seg) {
    const [x, z] = hpt(a, H.r);
    path.push([x, helixY(a), z]);
  }
  out.push({ t: "sweep", path, prof: rectProf(H.hw * 2, -0.6, 0), shut: true, mat: Mat.Struct, topMat: Mat.Floor });
  // dressing that follows the curve (deco): a kerb at the core and at the drum wall, a painted dado on the wall with
  // a stripe in each level's colour, a conduit, and a bulkhead tube light every 30 degrees (their baked lamps are
  // added by hirise())
  const ri = H.r - H.hw + 0.14,
    rw = H.r + H.hw - 0.16;
  const along = (r: number, a0: number, a1: number, dy = 0): P3[] => {
    const pts: P3[] = [];
    for (let a = a0; a <= a1 + 1e-6; a += H.seg) {
      const [x, z] = hpt(a, r);
      pts.push([x, helixY(a) + dy, z]);
    }
    return pts;
  };
  const a1 = 3 * 360 + H.land;
  // (both walls are faceted: the bands stand a few centimetres proud of them all the way round)
  const rd = rw - 0.1,
    rc = ri + 0.12;
  const band = (r: number, a0: number, a2: number, y0: number, y1: number, tint: string, w = 0.05): Prim => ({
    t: "sweep",
    path: along(r, a0, a2),
    prof: rectProf(w, y0, y1),
    shut: true,
    mat: Mat.Prop,
    tint,
    deco: true,
  });
  // (the drum wall's dressing stops at each landing's mouth: run across it, the kerb, dado and stripe barred the way out)
  const turns: [number, number][] = [0, 1, 2].map((lv) => [lv * 360 + H.land, (lv + 1) * 360 - H.land]);
  out.push(
    {
      t: "sweep",
      path: along(ri + 0.16, H.land, a1),
      prof: rectProf(0.36, 0, 0.16),
      shut: true,
      mat: Mat.Trim,
      deco: true,
    },
    // a dark painted dado on the core (it also keeps the pale concrete from bouncing every lamp's light round the
    // whole turn)
    band(rc, H.land, a1, 0.16, 1.3, "#b8c0cc"),
  );
  for (const [t0, t1] of turns)
    out.push(
      {
        t: "sweep",
        path: along(rw - 0.16, t0, t1),
        prof: rectProf(0.36, 0, 0.16),
        shut: true,
        mat: Mat.Trim,
        deco: true,
      },
      // the same dado on the drum wall, a conduit above it
      band(rd, t0, t1, 0.16, 1.3, "#b8c0cc"),
      {
        t: "sweep",
        path: along(rd, t0, t1, 3.0),
        prof: rectProf(0.07, 0, 0.07),
        shut: true,
        mat: Mat.Rail,
        deco: true,
      },
    );
  // each turn carries the colour of the level it climbs from: a stripe over the dado on both walls
  for (let lv = 0; lv < 3; lv++) {
    const t0 = lv * 360 + H.land,
      t1 = (lv + 1) * 360 + H.land;
    out.push(
      band(rd - 0.01, t0, t1 - 2 * H.land, 1.3, 1.62, LEVEL_TINT[lv], 0.06),
      band(rc + 0.01, t0, t1, 1.3, 1.62, LEVEL_TINT[lv], 0.06),
    );
  }
  // light, dark, light up the lane: a twin-tube bulkhead on the drum wall every quarter turn (white), and half way
  // between them a lit strip in the turn's colour down the core (their baked lamps are added by hirise())
  for (const a of helixLamps()) {
    const [x, z] = hpt(a, rd - 0.1);
    const y = helixY(a) + 3.35;
    out.push(
      { t: "box", p: [x, y, z], s: [2.4, 0.2, 0.16], yaw: 90 - a, mat: Mat.Glow, tint: HELIX_LIGHT, deco: true },
      { t: "box", p: [x, y + 0.17, z], s: [2.7, 0.14, 0.26], yaw: 90 - a, mat: Mat.Rail, deco: true },
      { t: "box", p: [x, y - 0.17, z], s: [2.7, 0.06, 0.26], yaw: 90 - a, mat: Mat.Rail, deco: true },
    );
  }
  for (const a of helixMarks()) {
    const [x, z] = hpt(a, rc + 0.06);
    const y = helixY(a);
    const tint = LEVEL_TINT[Math.min(2, Math.floor((a - H.land) / 360))];
    out.push(
      { t: "box", p: [x, y + 2.5, z], s: [0.22, 1.5, 0.12], yaw: 90 - a, mat: Mat.Glow, tint, deco: true },
      { t: "box", p: [x, y + 2.5, z], s: [0.4, 1.7, 0.08], yaw: 90 - a, mat: Mat.Rail, deco: true },
    );
  }
  // level markers at the landings: a band in the level's colour round the core, facing the mouth
  LEVELS.forEach((y, lv) =>
    out.push({
      t: "lathe",
      p: [H.x, y, H.z],
      prof: [
        [H.r - H.hw + 0.16, 1.4],
        [H.r - H.hw + 0.16, 4.2],
      ],
      seg: 10,
      a0: -60,
      a1: 60,
      mat: Mat.Prop,
      tint: LEVEL_TINT[lv],
      deco: true,
    }),
  );
  // the core and the drum wall (prisms from the lane's outer edge out to the square block's faces); the mouth faces
  // east, a quarter of the turn wide, open from each landing up to the next one's slab
  out.push({ t: "cyl", p: [H.x, 0, H.z], r: H.r - H.hw + 0.12, h: top, seg: 24, mat: Mat.Wall, topMat: Mat.Deck });
  // (a steep spire on the core: a car that lands on it slides off into the lane; what is drawn over it is the cap)
  out.push({
    t: "lathe",
    p: [H.x, top, H.z],
    prof: [
      [H.r - H.hw + 0.14, -0.02],
      [2, 12],
      [0.15, 16],
    ],
    seg: 24,
    ghost: true,
  });
  // the cap (deco, the spire's shape): a plant drum with a lit band under the eaves, a ribbed metal cone, a lit
  // lantern under a small cap, a mast
  {
    const r0 = H.r - H.hw + 0.14;
    const cap = (prof: P2[], y: number, mat: Mat, tint?: string): Prim => ({
      t: "lathe",
      p: [H.x, top + y, H.z],
      prof,
      seg: 24,
      mat,
      tint,
      deco: true,
    });
    out.push(
      cap(
        [
          [r0 - 0.9, 0],
          [r0 - 0.9, 1.9],
        ],
        0,
        Mat.Prop,
        "#3a4654",
      ),
    );
    out.push(
      cap(
        [
          [r0 - 0.86, 0],
          [r0 - 0.86, 0.3],
        ],
        1.3,
        Mat.Glow,
      ),
    );
    out.push(
      cap(
        [
          [r0 - 0.9, 0],
          [r0 - 0.15, 0],
          [r0 - 0.15, 0.28],
          [2.05, 10.1],
        ],
        1.9,
        Mat.Metal,
      ),
    );
    for (let a = 0; a < 360; a += 22.5) {
      const c = dm.cos(a * RAD),
        sn = dm.sin(a * RAD);
      out.push({
        t: "sweep",
        path: [
          [H.x + c * (r0 - 0.2), top + 2.2, H.z + sn * (r0 - 0.2)],
          [H.x + c * 2.1, top + 12.02, H.z + sn * 2.1],
        ],
        prof: rectProf(0.06, 0, 0.16),
        shut: true,
        mat: Mat.Rail,
        deco: true,
      });
    }
    out.push(
      cap(
        [
          [1.35, 0],
          [1.35, 2.0],
        ],
        12,
        Mat.Glow,
      ),
    );
    for (let a = 0; a < 360; a += 45)
      out.push({
        t: "box",
        p: [H.x + dm.cos(a * RAD) * 1.4, top + 13.0, H.z + dm.sin(a * RAD) * 1.4],
        s: [0.14, 2.0, 0.14],
        mat: Mat.Rail,
        deco: true,
      });
    out.push(
      cap(
        [
          [1.35, 0],
          [1.9, 0],
          [1.9, 0.18],
          [0.12, 2.2],
        ],
        14.0,
        Mat.Metal,
      ),
    );
    out.push({ t: "box", p: [H.x, top + 18.1, H.z], s: [0.14, 4, 0.14], mat: Mat.Rail, deco: true });
  }
  const ro = H.r + H.hw / dm.cos((H.seg / 2) * RAD);
  for (let a = -H.land; a < 360 - H.land - 1e-6; a += H.seg) {
    const b = a + H.seg;
    const mouth = b <= H.land + 1e-6;
    const quad: P2[] = [hpt(a, ro - 0.25), hpt(b, ro - 0.25), onSquare(b), onSquare(a)];
    // (the block's corner lies inside this segment: out to it)
    const diag = [45, 135, 225, 315].find((d) => d > a && d < b);
    if (diag !== undefined) quad.splice(3, 0, onSquare(diag));
    // (the mouth's north jamb is a wedge: a car running wide up the lane passes outside it, one going round the deck
    // meets a slope instead of the block's corner)
    if (Math.abs(a - H.land) < 1e-6) quad.pop();
    if (!mouth) {
      out.push({ t: "poly", p: [0, 0, 0], pts: quad, h: top, mat: Mat.Wall, topMat: Mat.Deck });
      continue;
    }
    // the throat floor at each upper level (the ground one is the ground slab), and the wall over the roof's mouth
    const throat: P2[] = [hpt(a, ro), hpt(b, ro), onSquare(b), onSquare(a)];
    for (const y of LEVELS.slice(1))
      out.push({ t: "poly", p: [0, y - 0.6, 0], pts: throat, h: 0.6, mat: Mat.Struct, topMat: Mat.Ramp });
  }
  // (and the floor of the corner cut off beside it)
  for (const y of LEVELS.slice(1))
    out.push({
      t: "poly",
      p: [0, y - 0.6, 0],
      pts: [hpt(H.land, ro), onSquare(H.land), onSquare(H.land + H.seg)],
      h: 0.6,
      mat: Mat.Struct,
      topMat: Mat.Ramp,
    });
  // ground: a wall across the lane on the clockwise side of the mouth (the wedge under the first turn is shut), and
  // the roof landing's end wall
  const wallAt = (a: number, y0: number, y1: number): Prim => ({
    t: "poly",
    p: [0, y0, 0],
    pts: [hpt(a, H.r - H.hw - 0.2), hpt(a, ro + 0.4), hpt(a - 6, ro + 0.4), hpt(a - 6, H.r - H.hw - 0.2)],
    h: y1 - y0,
    mat: Mat.Wall,
    topMat: Mat.Deck,
  });
  out.push(wallAt(-H.land, 0, FH - 0.6));
  // (and the wedge itself is solid: nothing to land in or see into)
  for (let a = H.land; a < 360 - H.land - 1e-6; a += H.seg) {
    const h = helixY(a) - 0.6;
    if (h > 0.2)
      out.push({
        t: "poly",
        p: [0, 0, 0],
        pts: [hpt(a, H.r - H.hw), hpt(a + H.seg, H.r - H.hw), hpt(a + H.seg, ro), hpt(a, ro)],
        h,
        ghost: true,
      });
  }
  const end = { ...wallAt(H.land + 6, ROOF, top) };
  out.push(end);
  // a crown over the drum's top (deco): the ring beam that carries the roof sign
  out.push({
    t: "lathe",
    p: [H.x, crown, H.z],
    prof: [
      [H.r + H.hw + 0.2, 0],
      [H.r + H.hw + 0.9, 0],
      [H.r + H.hw + 0.9, 1.2],
      [H.r + H.hw + 0.2, 1.2],
      [H.r + H.hw + 0.2, 0],
    ],
    seg: 24,
    mat: Mat.Prop,
    tint: "#26364e",
    deco: true,
  });
  for (let a = 30; a < 360; a += 60) {
    const [x, z] = hpt(a, H.r + H.hw + 0.55);
    out.push({ t: "box", p: [x, (top + crown) / 2, z], s: [0.4, crown - top, 0.4], mat: Mat.Rail, deco: true });
  }
  return named("corkscrew", out);
}

/** A barrier down a ramp's side (collision): along the path at deck height. */
function rampBarrier(path: P3[]): Prim[] {
  return [
    { t: "sweep", path, prof: rectProf(0.4, 0, 0.9), shut: true, mat: Mat.Wall },
    { t: "sweep", path, prof: rectProf(0.14, 1.0, 1.14), shut: true, mat: Mat.Rail, deco: true, skin: "railing" },
    { t: "sweep", path, prof: rectProf(0.2, 0.9, 1.14), shut: true, ghost: true },
  ];
}

const ease = (u: number) => u * u * (3 - 2 * u);
/** Ramp 1's deck height at z. */
const rampY = (z: number) => FH * ease((z - RAMPS[0].r[2]) / (RAMPS[0].r[3] - RAMPS[0].r[2]));

/** Ramp 1: one curved slab from floor to floor, solid under its lower half, open under the upper one. */
function hollowRamp(r: Rect): Prim[] {
  const path: P3[] = [];
  for (let i = 0; i <= 20; i++) {
    const z = r[2] + ((r[3] - r[2]) * i) / 20;
    path.push([(r[0] + r[1]) / 2, rampY(z), z]);
  }
  const out: Prim[] = [
    {
      t: "sweep",
      path,
      prof: rectProf(r[1] - r[0], -UNDER.thick, 0),
      shut: true,
      mat: Mat.Struct,
      topMat: Mat.Ramp,
    },
  ];
  // (the solid part in four pieces, their tops inside the slab's thickness)
  const n = 4;
  for (let i = 0; i < n; i++) {
    const z0 = r[2] + 3 + ((UNDER.z0 - r[2] - 3) * i) / n,
      z1 = r[2] + 3 + ((UNDER.z0 - r[2] - 3) * (i + 1)) / n;
    const x0 = r[0] + 0.05,
      x1 = r[1] + 0.45;
    const h0 = Math.max(0.02, rampY(z0) - 0.4),
      h1 = rampY(z1) - 0.4;
    const q = (x: number): P3[] => [
      [x, 0, z0],
      [x, 0, z1],
      [x, h1, z1],
      [x, h0, z0],
    ];
    const [a, b] = [q(x0), q(x1)];
    out.push({
      t: "hull",
      p: [0, 0, 0],
      faces: [a, b, ...[0, 1, 2, 3].map((k) => [a[k], a[(k + 1) % 4], b[(k + 1) % 4], b[k]])],
      mat: Mat.Struct,
      topMat: Mat.Struct,
    });
  }
  return named("ramp 1", out);
}

/** The covered decks' boost pads: [x, z, yaw, level]. */
const PADS: [number, number, number, number][] = [
  [6, -30, 90, 0],
  [24, 22, -90, 1],
  [16, -24, 90, 2],
];

/**
 * The building's edge along a ramp: louvres on posts from the outer barrier up to a parapet's height over the deck
 * above. (With only the barrier there, a car that fell down the well came to rest on top of it.)
 */
function rampScreen(r: Rect, up: "n" | "w", y: number): Prim[] {
  const L = up === "n" ? r[3] - r[2] : r[1] - r[0];
  const top = FH + 1.14;
  /** A box along the edge from u0 to u1 (of the ramp's length), `w` thick, y0..y1 over the ramp's foot. */
  const strip = (u0: number, u1: number, w: number, y0: number, y1: number, look: Look): Prim =>
    up === "n"
      ? bx(HX + 0.25 - w / 2, HX + 0.25 + w / 2, y + y0, y + y1, r[2] + L * u0, r[2] + L * u1, look)
      : bx(r[1] - L * u1, r[1] - L * u0, y + y0, y + y1, HZ + 0.25 - w / 2, HZ + 0.25 + w / 2, look);
  const out: Prim[] = [];
  const n = 9;
  for (let i = 0; i < n; i++) out.push(strip(i / n, (i + 1) / n, 0.2, FH * ease(i / n) + 0.9, top, { ghost: true }));
  for (let i = 0; i <= n; i++) {
    const u = Math.min(1 - 0.16 / L, i / n);
    out.push(strip(u, u + 0.16 / L, 0.16, FH * ease(u) + 0.8, top, { mat: Mat.Rail, deco: true }));
  }
  for (let h = 1.35; h <= top; h += 0.3425) {
    // (from the foot up to where the barrier rises through this height)
    let u1 = 1;
    while (u1 > 0 && FH * ease(u1) + 1.1 > h) u1 -= 0.01;
    if (u1 > 0.05) out.push(strip(0, u1, 0.1, h - 0.16, h, { mat: Mat.Rail, deco: true }));
  }
  return named("ramp screen", out);
}

/** Bay pitch (m). */
export const PITCH = 3.3;

/** A parked car (generated: tools/hiprops.ts sedan / van, white, tinted here), nose toward +z; collides as drawn. */
function parkedCar(tint: string, van: boolean): Prim[] {
  const model = van ? VAN : SEDAN;
  return named("parked car", [
    { t: "mesh", p: [0, 0, 0], model, part: "draw", deco: true, mat: Mat.Prop, tint },
    { t: "mesh", p: [0, 0, 0], model, part: "col", ghost: true, mat: Mat.Prop },
  ] as Prim[]);
}

/** A saloon under a fitted dust cover (generated: tools/props.ts, built to these blocks), nose toward +z; it
 * collides as the two blocks (body and cabin) the cover is stretched over. */
function coveredCar(tint: string): Prim[] {
  return named("covered car", [
    { t: "mesh", p: [0, 0, 0], model: COVERED, part: "draw", deco: true, mat: Mat.Prop, tint } as Prim,
    {
      t: "poly",
      p: [0, 0.12, 0],
      // (the corners cut as the cover rounds them)
      pts: [
        [-0.98, -1.9],
        [-0.68, -2.22],
        [0.68, -2.22],
        [0.98, -1.9],
        [0.98, 1.9],
        [0.68, 2.22],
        [-0.68, 2.22],
        [-0.98, 1.9],
      ],
      h: 0.86,
      bevel: 0.22,
      ghost: true,
    },
    { t: "poly", p: [0, 0.96, -0.3], pts: rect(1.72, 2.3), h: 0.52, inset: 0.24, ghost: true },
  ]);
}

/** The corkscrew's lamps (unwrapped angles): a white bulkhead on the drum wall every quarter turn... */
const helixLamps = (): number[] => {
  const out: number[] = [];
  for (let a = 90; a < 3 * 360; a += 90) if (a % 360) out.push(a);
  return out;
};
/** ...and half way between two of them a strip in the turn's colour on the core (none at the landings' mouths). */
const helixMarks = (): number[] => {
  const out: number[] = [];
  for (let a = 135; a < 3 * 360; a += 90) if (a % 360 !== 45) out.push(a);
  return out;
};

/** A trolley bay: a tube frame against the parapet with a row of nested trolleys (one block to cars). */
function trolleyBay(): Prim[] {
  const out: Prim[] = [bx(-1.1, 1.1, 0, 1.15, -1.9, 2.1, { ghost: true })];
  for (const sx of [-1, 1]) {
    out.push(bx(sx * 1.05 - 0.04, sx * 1.05 + 0.04, 1.05, 1.13, -1.9, 2.1, { mat: Mat.Rail, deco: true }));
    out.push(bx(sx * 1.05 - 0.04, sx * 1.05 + 0.04, 0.5, 0.56, -1.9, 2.1, { mat: Mat.Rail, deco: true }));
    for (const z of [-1.86, 0.1, 2.06])
      out.push(bx(sx * 1.05 - 0.04, sx * 1.05 + 0.04, 0, 1.13, z - 0.04, z + 0.04, { mat: Mat.Rail, deco: true }));
  }
  out.push(bx(-1.1, 1.1, 1.05, 1.13, 2.02, 2.1, { mat: Mat.Rail, deco: true }));
  out.push(bx(-1.1, 1.1, 1.3, 1.9, 2.0, 2.08, { mat: Mat.Prop, tint: "#2b78ff", deco: true }));
  for (let i = 0; i < 7; i++) {
    const z = 1.5 - i * 0.42;
    out.push(bx(-0.3, 0.3, 0.32, 0.92, z - 0.42, z + 0.05, { mat: Mat.Rail, deco: true }));
    out.push(bx(-0.32, 0.32, 0.98, 1.03, z - 0.5, z - 0.44, { mat: Mat.Prop, tint: "#e04a30", deco: true }));
  }
  for (let i = 0; i < 5; i++) {
    const z = 1.5 - i * 0.42;
    out.push(bx(0.36, 0.92, 0.32, 0.92, z - 0.42, z + 0.05, { mat: Mat.Rail, deco: true }));
    out.push(bx(0.34, 0.94, 0.98, 1.03, z - 0.5, z - 0.44, { mat: Mat.Prop, tint: "#e04a30", deco: true }));
  }
  return named("trolley bay", out);
}

/** A bike bay: a row of hoop stands against the parapet with a few bikes leaning on them (one block to cars). */
function bikeBay(): Prim[] {
  const out: Prim[] = [bx(-1.3, 1.3, 0, 1.1, -1.9, 2.1, { ghost: true })];
  for (let i = 0; i < 4; i++) {
    const x = -0.95 + i * 0.63;
    out.push(
      bx(x - 0.03, x + 0.03, 0, 0.85, 0.3, 0.36, { mat: Mat.Rail, deco: true }),
      bx(x - 0.03, x + 0.03, 0, 0.85, 1.3, 1.36, { mat: Mat.Rail, deco: true }),
      bx(x - 0.03, x + 0.03, 0.82, 0.88, 0.3, 1.36, { mat: Mat.Rail, deco: true }),
    );
    if (i === 2) continue;
    // a bike: two wheels and a frame
    const tint = ["#d04a3c", "#3a66c8", "#e0b848", "#4a9a60"][i];
    for (const z of [-0.2, 1.0])
      out.push({
        t: "lathe",
        p: [x + 0.14, 0.36, z + 0.4],
        prof: [
          [0.36, -0.02],
          [0.36, 0.02],
          [0.3, 0.02],
        ],
        seg: 10,
        tilt: [0, 90],
        mat: Mat.Prop2,
        deco: true,
      });
    out.push(
      { t: "box", p: [x + 0.14, 0.62, 0.8], s: [0.05, 0.05, 1.15], tilt: [-12, 0], mat: Mat.Prop, tint, deco: true },
      bx(x + 0.115, x + 0.165, 0.6, 1.0, 0.56, 0.62, { mat: Mat.Prop, tint, deco: true }),
      bx(x + 0.02, x + 0.26, 0.98, 1.02, 1.24, 1.3, { mat: Mat.Rail, deco: true }),
    );
  }
  out.push(bx(-1.3, 1.3, 1.3, 1.9, 2.0, 2.08, { mat: Mat.Prop, tint: "#3cc070", deco: true }));
  return named("bike bay", out);
}

/** P2's bridge across the atrium (x0..x1: the gaps in both long sides' rails; the atrium's full width in z). */
export const BRIDGE = { x0: 9, x1: 20 };
/** P2's works: the site hut against the south parapet (x0..x1). */
const WORKS = { hut: [27, 39] as P2 };

/**
 * Bays in the middle of a deck: two rows nose to nose on a column line, between two columns. `along`: the way the
 * line runs, `c` its other coordinate, `t0` where the first bay starts, `pitch` x `n` bays; `covered`: the share
 * of cars under dust covers. One in P1's west hall, one in P3's (laid-up cars under covers).
 */
export function islands(): {
  lv: number;
  along: "x" | "z";
  c: number;
  t0: number;
  pitch: number;
  n: number;
  covered: number;
}[] {
  const of = (lv: number, a: P2, b: P2, covered: number) => {
    const along = a[1] === b[1] ? ("x" as const) : ("z" as const);
    const [s, e] = along === "x" ? [a[0], b[0]] : [a[1], b[1]];
    const L = e - s - 1.6;
    const n = Math.round(L / 3.2);
    return { lv, along, c: along === "x" ? a[1] : a[0], t0: s + 0.8, pitch: L / n, n, covered };
  };
  return [of(0, [-47, 10], [-47, 28], 0), of(2, [-47, 10], [-47, 28], 1)];
}

/** A rooftop chiller, 3 x 9 m along z, 2.6 m: a louvred casing on a plinth, three fan cowls, a control box. */
function chiller(): Prim[] {
  const out: Prim[] = [
    bx(-1.5, 1.5, 0.18, 2.6, -4.5, 4.5, { mat: Mat.Prop, topMat: Mat.Prop, tint: "#8a929c" }),
    bx(-1.62, 1.62, 0, 0.18, -4.62, 4.62, { mat: Mat.Trim, topMat: Mat.Trim }),
    bx(-1.56, 1.56, 2.42, 2.66, -4.56, 4.56, { mat: Mat.Rail, deco: true }),
  ];
  for (const sx of [-1, 1]) {
    for (let y = 0.62; y < 2.2; y += 0.2)
      out.push({
        t: "box",
        p: [sx * 1.52, y, 0],
        s: [0.07, 0.035, 8.2],
        tilt: [0, sx * 35],
        mat: Mat.Rail,
        deco: true,
      });
    for (const z of [-4.2, -1.4, 1.4, 4.2])
      out.push(bx(sx * 1.5 - 0.05, sx * 1.5 + 0.05, 0.4, 2.3, z - 0.06, z + 0.06, { mat: Mat.Rail, deco: true }));
  }
  for (const z of [-2.9, 0, 2.9])
    out.push(
      {
        t: "lathe",
        p: [0, 2.6, z],
        prof: [
          [1.15, 0],
          [1.15, 0.28],
          [1.0, 0.28],
          [1.0, 0.1],
        ],
        seg: 14,
        mat: Mat.Rail,
        deco: true,
      },
      { t: "cyl", p: [0, 2.6, z], r: 0.98, h: 0.12, seg: 14, mat: Mat.Prop2, deco: true },
      { t: "box", p: [0, 2.84, z], s: [2.1, 0.05, 0.1], mat: Mat.Rail, deco: true },
      { t: "box", p: [0, 2.84, z], s: [0.1, 0.05, 2.1], mat: Mat.Rail, deco: true },
    );
  // the control box on the south end, a status lamp, the flow / return pipes into the deck
  out.push(
    bx(-0.5, 0.5, 0.7, 1.9, -4.72, -4.5, { mat: Mat.Prop, tint: "#c8ccd0", deco: true }),
    bx(0.22, 0.34, 1.62, 1.74, -4.75, -4.72, { mat: Mat.Glow, tint: "#3cff8a", deco: true }),
  );
  for (const x of [-0.9, 0.9])
    out.push({ t: "cyl", p: [x, 0, 4.72], r: 0.11, h: 1.5, seg: 8, mat: Mat.Prop, tint: "#2f7df0", deco: true });
  return named("chiller", out);
}

const inRect = (r: Rect, x: number, z: number, pad = 0) =>
  x > r[0] - pad && x < r[1] + pad && z > r[2] - pad && z < r[3] + pad;

export function hirise(): ArenaDef {
  const prims: Prim[] = [];
  const lights: NonNullable<ArenaDef["lights"]> = [];
  const R = rng(49);
  const E = 0.5; // the slabs run this far past the parapets' inner faces
  const full: Rect = [-HX - E, HX + E, -HZ - E, HZ + E];
  const block: Rect = [HELIX.x - HELIX.half, HELIX.x + HELIX.half, HELIX.z - HELIX.half, HELIX.z + HELIX.half];
  const notch: Rect = [LIFT.x0, LIFT.x1, LIFT.z0, LIFT.z1];
  const atrium: Rect = [ATRIUM.x0, ATRIUM.x1, ATRIUM.z0, ATRIUM.z1];
  /** A ramp's rectangle run out through the building's edge (its well in the slab above). */
  const wellOf = (r: Rect): Rect => [r[0], r[1] >= HX ? HX + E : r[1], r[2], r[3] >= HZ ? HZ + E : r[3]];
  const bayOf = (lv: number): Rect | null => {
    const b = BAYS.find((q) => q[0] === lv);
    return b ? [b[1], b[2], b[3], b[4]] : null;
  };
  /** Holes in level lv's slab. */
  const holesOf = (lv: number): Rect[] => {
    const holes = [block, notch, atrium];
    const rp = RAMPS.find((q) => q.lv === lv - 1);
    if (rp) holes.push(wellOf(rp.r));
    const bay = bayOf(lv);
    if (bay) holes.push(bay);
    return holes;
  };

  // ── slabs ──
  prims.push(...slab(0, full, [], { mat: Mat.Struct, topMat: Mat.Floor }, 1.2));
  for (let lv = 1; lv <= 3; lv++)
    prims.push(...slab(LEVELS[lv], full, holesOf(lv), { mat: Mat.Struct, topMat: lv === 3 ? Mat.Deck : Mat.Floor }));

  // ── the corkscrew ──
  prims.push(...corkscrew());

  // ── the straight ramps (solid underneath but for ramp 1's upper half), a barrier on the building's edge ──
  for (const { lv, r, up } of RAMPS) {
    const y = LEVELS[lv];
    const cx = (r[0] + r[1]) / 2,
      cz = (r[2] + r[3]) / 2;
    const len = up === "n" ? r[3] - r[2] : r[1] - r[0],
      wid = up === "n" ? r[1] - r[0] : r[3] - r[2];
    if (lv === 0) prims.push(...hollowRamp(r));
    else prims.push(...ramp(cx, cz, -90, wid, len, FH, { y, shape: "ease" }).filter((p) => p.t === "ramp"));
    // a barrier on the outer side only (the building's edge). The inner side is open, a painted edge beam: off the
    // side of a ramp you drop into the lane below, and nothing stands in its foot or its mouth
    const along = (off: number, dy: number, u0: number, u1: number): P3[] =>
      Array.from({ length: 11 }, (_, i) => {
        const u = u0 + ((u1 - u0) * i) / 10;
        const h = y + FH * ease(u) + dy;
        return up === "n"
          ? [off < 0 ? r[0] + 0.1 : HX + 0.25, h, r[2] + len * u]
          : [r[1] - len * u, h, off < 0 ? r[2] + 0.1 : HZ + 0.25];
      });
    prims.push(...named("ramp barrier", rampBarrier(along(1, -0.05, 0, 1))));
    prims.push({
      t: "sweep",
      path: along(-1, 0, 0.24, 0.98),
      prof: rectProf(0.3, -0.5, 0.03),
      shut: true,
      mat: Mat.Trim,
      deco: true,
    });
    prims.push(...rampScreen(r, up, y));
    // the foot's inner side: a skirt from the floor up to the ramp's edge and down again
    // along it, so a car cutting the corner onto the ramp rides up, and one sliding down the side rides over
    const at = (u: number, out: number, h: number): P3 =>
      up === "n" ? [r[0] - out, y + h, r[2] + len * u] : [r[1] - len * u, y + h, r[2] - out];
    const F = at(0.04, 0, 0),
      T = at(0.23, 0, FH * ease(0.23)),
      G = at(0.25, 6.5, 0),
      H = at(0.31, 0, 0);
    // a wall from there up to where the deck above meets the ramp (under that deck's edge there is no room to fall off
    // the side: cars jammed), outside the ramp's edge; its near end rises out of the skirt
    {
      const pts: [number, number, number][] = [
        // u, metres out from the ramp's edge, the floor's height there (sunk by its own height at the near end)
        [0.18, 0.15, FH * ease(0.18) - 1.1],
        [0.24, 0.15, FH * ease(0.24)],
      ];
      for (let i = 1; i <= 8; i++) {
        const u = 0.24 + (0.52 * i) / 8;
        pts.push([u, 0.15, FH * ease(u)]);
      }
      const wall = (lo: number, hi: number, w: number, look: Look): Prim =>
        ({
          t: "sweep",
          path: pts.map(([u, off, h]) => at(u, off, h)),
          prof: rectProf(w, lo, hi),
          shut: true,
          ...look,
        }) as Prim;
      prims.push(
        ...named("ramp guard", [
          wall(-0.5, 1.15, 0.3, { mat: Mat.Wall, topMat: Mat.Trim }),
          wall(0.62, 0.86, 0.34, { mat: Mat.Prop, tint: LEVEL_TINT[lv], deco: true }),
        ]),
      );
    }
    prims.push({
      t: "hull",
      p: [0, 0, 0],
      faces: [
        [F, T, G],
        [T, H, G],
        [F, H, T],
        [F, G, H],
      ],
      mat: Mat.Struct,
      topMat: Mat.Ramp,
    });
  }
  // under ramp 1: the parapet along the open edge, a deflector in the inside corner, two bulkheads on the edge side
  // and a lit strip in P1's colour round the way in from the lane
  prims.push(...parapet([HX, UNDER.z0], [HX, RAMPS[0].r[3]], 0, 1));
  prims.push(deflect(HX, UNDER.z0, -1, 1, 0, 5, 2.4));
  for (const z of [8, 15.5]) {
    const yf = rampY(z) - UNDER.thick - 0.25;
    prims.push(
      bx(58.6, 61.4, yf, yf + 0.25, z - 0.2, z + 0.2, { skin: "lamp", mat: Mat.Rail, deco: true }),
      bx(58.75, 61.25, yf - 0.07, yf, z - 0.06, z + 0.06, { mat: Mat.Glow, tint: LEVEL_LIGHT[0].alt, deco: true }),
    );
    lights.push({
      p: [60, yf - 0.25, z],
      at: [60, 0, z],
      angle: 120,
      color: LEVEL_LIGHT[0].alt,
      power: 5200,
      r: 0.4,
      tag: "tube",
    });
  }
  {
    const x = RAMPS[0].r[0] - 0.05;
    const y1 = rampY(UNDER.z0 + 1) - UNDER.thick;
    prims.push(
      bx(x - 0.04, x + 0.04, 0.2, y1, UNDER.z0 - 0.25, UNDER.z0 - 0.1, {
        mat: Mat.Glow,
        tint: LEVEL_TINT[0],
        deco: true,
      }),
      {
        t: "sweep",
        path: Array.from({ length: 13 }, (_, i) => {
          const z = UNDER.z0 + 0.5 + ((RAMPS[0].r[3] - UNDER.z0 - 1) * i) / 12;
          return [x, rampY(z) - 0.42, z] as P3;
        }),
        prof: rectProf(0.08, 0, 0.14),
        shut: true,
        mat: Mat.Glow,
        tint: LEVEL_TINT[0],
        deco: true,
      },
    );
    for (const z of [6, 11, 16])
      lights.push({ p: [x - 1, rampY(z) - 1.2, z], color: LEVEL_TINT[0], power: 260, r: 0.4, tag: "column" });
  }

  // ── parapets round every level, cut at the block, the edge ramps (their own level and the one above) and the
  // missing bays ──
  for (let lv = 0; lv <= 3; lv++) {
    const y = LEVELS[lv];
    const gone: Rect[] = [block, ...RAMPS.filter((q) => q.lv === lv || q.lv === lv - 1).map((q) => wellOf(q.r))];
    const bay = bayOf(lv);
    if (bay) gone.push(bay);
    for (const sz of [-1, 1]) {
      const cuts = gone
        .filter((g) => g[2] < sz * HZ + 0.1 && g[3] > sz * HZ - 0.1)
        .map((g) => [g[0], g[1]] as [number, number]);
      for (const [a, b] of spans(-HX - E, HX + E, cuts)) prims.push(...parapet([a, sz * HZ], [b, sz * HZ], y, sz));
    }
    for (const sx of [-1, 1]) {
      const cuts = gone
        .filter((g) => g[0] < sx * HX + 0.1 && g[1] > sx * HX - 0.1)
        .map((g) => [g[2], g[3]] as [number, number]);
      for (const [a, b] of spans(-HZ, HZ, cuts)) prims.push(...parapet([sx * HX, a], [sx * HX, b], y, sx));
    }
  }

  // ── corner stair cores (the corners' deflectors) and a low deflector where the block meets the west edge ──
  prims.push(...named("stair core", core(1, 1, 13, ROOF + 4.5)));
  prims.push(...named("stair core", core(1, -1, 10, ROOF + 3.4)));
  prims.push(...named("stair core", core(-1, 1, 13, ROOF + 3.4)));
  for (const y of LEVELS) prims.push(deflect(-HX, block[3], 1, 1, y));

  // ── columns: 1 m square with a chamfered foot (collide as drawn), a level-colour band (deco) ──
  for (let lv = 0; lv < 3; lv++) {
    const y = LEVELS[lv];
    for (const [x, z] of COLUMNS) {
      // (the atrium's run on through the slab's edge from deck to deck; the hall's stands on the floor, with a foot
      // where no cars are parked round it)
      const hall = x === HALL_COLUMN[0];
      /** A piece of the column, `out` proud of its face. */
      const part = (out: number, y0: number, y1: number, look: Look): Prim =>
        hall
          ? bx(x - 0.5 - out, x + 0.5 + out, y + y0, y + y1, z - 0.5 - out, z + 0.5 + out, look)
          : ({ t: "cyl", p: [x, y + y0, z], r: 0.5 + out, h: y1 - y0, seg: 16, ...look } as Prim);
      const col: Prim[] = [
        part(0, 0, hall ? FH - SLAB : FH, { mat: Mat.Struct, topMat: hall ? Mat.Struct : Mat.Deck }),
        part(0.03, 1.5, 2.7, { mat: Mat.Prop, tint: LEVEL_TINT[lv], deco: true }),
        // a lit strip in the level's colour at the band's head and foot (its baked light: a lamp each side)
        part(0.06, 2.7, 2.84, { mat: Mat.Glow, tint: LEVEL_TINT[lv], deco: true }),
        part(0.06, 1.38, 1.5, { mat: Mat.Glow, tint: LEVEL_TINT[lv], deco: true }),
      ];
      if (hall)
        col.push({
          t: "poly",
          p: [x, y + FH - SLAB - 0.6, z],
          pts: rect(1, 1),
          h: 0.6,
          inset: -0.5,
          mat: Mat.Struct,
          deco: true,
        });
      if (hall && lv === 1)
        col.push(
          // (its chamfered foot is drawn; cars meet a plain block: they beached on the chamfer)
          { t: "poly", p: [x, y, z], pts: rect(1.5, 1.5), h: 0.9, bevel: 0.25, mat: Mat.Trim, deco: true },
          bx(x - 0.75, x + 0.75, y, y + 0.72, z - 0.75, z + 0.75, { ghost: true }),
        );
      prims.push(...named("column", col));
      for (const [dx, dz] of [
        [1.3, 0],
        [-1.3, 0],
        [0, 1.3],
        [0, -1.3],
      ])
        lights.push({ p: [x + dx, y + 2.2, z + dz], color: LEVEL_TINT[lv], power: 120, r: 0.4, tag: "column" });
    }
  }

  // ── open edges: the atrium and the ramp wells have no rails (hatching on the floor: drop through anywhere); the
  // lift shaft keeps the one on its closed west side ──
  for (let lv = 1; lv <= 3; lv++)
    prims.push(
      ...railing(
        [
          [LIFT.x0 - 0.3, LIFT.z0],
          [LIFT.x0 - 0.3, LIFT.z1],
        ],
        LEVELS[lv],
      ),
    );
  // the shaft's side walls, from the mast to the atrium's two west columns (a 3 m slot there wedged cars): blockwork
  // with the level's band
  for (const sz of [-1, 1]) {
    const z0 = Math.min(sz * LIFT.z1, sz * (ATRIUM.z1 - 1)),
      z1 = Math.max(sz * LIFT.z1, sz * (ATRIUM.z1 - 1));
    prims.push(
      ...named("lift wall", [
        bx(LIFT.x1, LIFT.x1 + 0.5, 0, ROOF, z0, z1, { mat: Mat.Wall, topMat: Mat.Deck }),
        ...LEVELS.slice(0, 3).map((y, lv) =>
          bx(LIFT.x1 - 0.03, LIFT.x1 + 0.53, y + 1.5, y + 2.7, z0 + 0.02, z1 - 0.02, {
            mat: Mat.Prop,
            tint: LEVEL_TINT[lv],
            deco: true,
          }),
        ),
      ]),
    );
  }
  // the atrium's edges are sloped off into the hole: a car half over one slides down instead of hanging on it
  for (let lv = 1; lv <= 3; lv++) {
    const y = LEVELS[lv],
      A = ATRIUM;
    const nose = (a: P2, b: P2, nx: number, nz: number): Prim => {
      const end = ([x, z]: P2): P3[] => [
        [x, y, z],
        [x + nx, y - SLAB, z + nz],
        [x, y - SLAB, z],
      ];
      const [p, q] = [end(a), end(b)];
      return {
        t: "hull",
        p: [0, 0, 0],
        faces: [p, q, ...[0, 1, 2].map((k) => [p[k], p[(k + 1) % 3], q[(k + 1) % 3], q[k]])],
        mat: Mat.Struct,
        topMat: Mat.Trim,
      };
    };
    prims.push(nose([A.x1, A.z0 + 1], [A.x1, A.z1 - 1], -1, 0));
    for (const [x0, x1] of spans(A.x0 + 1, A.x1 - 1, lv === 1 ? [[BRIDGE.x0, BRIDGE.x1]] : []))
      prims.push(nose([x0, A.z1], [x1, A.z1], 0, -1), nose([x0, A.z0], [x1, A.z0], 0, 1));
  }
  // the lift's mast on the atrium side: two columns and a braced lattice between (a wall to cars), a header on top
  {
    const x = LIFT.x1 + 0.25;
    const top = ROOF + 7;
    const mast: Prim[] = [
      bx(x - 0.25, x + 0.25, 0, top, LIFT.z0, LIFT.z0 + 0.5, { mat: Mat.Metal, topMat: Mat.Metal }),
      bx(x - 0.25, x + 0.25, 0, top, LIFT.z1 - 0.5, LIFT.z1, { mat: Mat.Metal, topMat: Mat.Metal }),
      bx(x - 0.12, x + 0.12, 0, top, LIFT.z0 + 0.5, LIFT.z1 - 0.5, { ghost: true }),
      bx(x - 0.3, x + 0.3, top - 0.8, top, LIFT.z0 - 0.3, LIFT.z1 + 0.3, { mat: Mat.Metal, deco: true }),
    ];
    for (let y = 0; y < top - 1; y += 2) {
      mast.push(bx(x - 0.1, x + 0.1, y + 1.9, y + 2.1, LIFT.z0 + 0.5, LIFT.z1 - 0.5, { mat: Mat.Rail, deco: true }));
      const up = (Math.round(y / 2) & 1) === 0 ? 1 : -1;
      mast.push({
        t: "box",
        p: [x, y + 1, 0],
        s: [0.12, 0.12, dm.hypot(LIFT.z1 - LIFT.z0 - 1, 2)],
        tilt: [(-up * dm.atan2(2, LIFT.z1 - LIFT.z0 - 1)) / RAD, 0],
        mat: Mat.Rail,
        deco: true,
      });
    }
    prims.push(...named("lift mast", mast));
  }
  // the lift: its podium on the ground (the deck's lowest stop sits on it) and the deck (a mover)
  prims.push({
    t: "poly",
    p: [(LIFT.x0 + LIFT.x1) / 2, 0, 0],
    pts: rect(LIFT.x1 - LIFT.x0 + 6, LIFT.z1 - LIFT.z0 + 6),
    h: LIFT.rest - 0.02,
    inset: 3,
    mat: Mat.Trim,
    topMat: Mat.Trim,
  });
  prims.push(
    bx(LIFT.x0 + 0.03, LIFT.x1 - 0.03, LIFT.rest - LIFT.thick, LIFT.rest, LIFT.z0 + 0.03, LIFT.z1 - 0.03, {
      mover: "lift",
    }),
  );
  // THE CRADLE: a maintenance platform hung in the atrium under the roof opening (repair: glide down to it from the
  // roof, or a precise drop off the east edge); the gantry and hangers are soft (deco)
  {
    const C = CRADLE;
    const g = ROOF + 6;
    const cradle: Prim[] = [
      bx(C.x0, C.x1, C.y - 0.3, C.y, C.z0, C.z1, { mat: Mat.Metal, topMat: Mat.Metal }),
      ...[C.z0 + 0.08, C.z1 - 0.08].map((z) =>
        bx(C.x0, C.x1, C.y, C.y + 0.25, z - 0.08, z + 0.08, { mat: Mat.Rail, topMat: Mat.Rail }),
      ),
    ];
    for (const x of [C.x0 + 0.3, C.x1 - 0.3]) {
      for (const z of [C.z0 + 0.1, C.z1 - 0.1])
        cradle.push(bx(x - 0.05, x + 0.05, C.y, g, z - 0.05, z + 0.05, { mat: Mat.Rail, deco: true }));
      // the gantry: a beam over the atrium on legs at the roof's edge
      cradle.push(
        bx(x - 0.25, x + 0.25, g, g + 0.7, ATRIUM.z0 - 2, ATRIUM.z1 + 2, { mat: Mat.Metal, deco: true }),
        bx(x - 0.2, x + 0.2, ROOF, g, ATRIUM.z0 - 2, ATRIUM.z0 - 1.6, { mat: Mat.Metal, deco: true }),
        bx(x - 0.2, x + 0.2, ROOF, g, ATRIUM.z1 + 1.6, ATRIUM.z1 + 2, { mat: Mat.Metal, deco: true }),
      );
    }
    prims.push(...named("cradle", cradle));
    lights.push({ p: [(C.x0 + C.x1) / 2, g - 0.5, 0], color: "#ffdcae", power: 14000, r: 0.4, tag: "gantry" });
  }
  // (the cage's kerb rails on its closed sides and its corner posts, as drawn: tools/blender/hirise_greybox.py)
  {
    const cx = (LIFT.x0 + LIFT.x1) / 2;
    for (const sx of [-1, 1]) {
      prims.push(
        bx(cx + sx * 4.8 - 0.15, cx + sx * 4.8 + 0.15, LIFT.rest, LIFT.rest + 1.05, -4.6, 4.6, { mover: "lift" }),
      );
      for (const sz of [-1, 1])
        prims.push(
          bx(
            cx + sx * 4.75 - 0.21,
            cx + sx * 4.75 + 0.21,
            LIFT.rest,
            LIFT.rest + 3.8,
            sz * 4.75 - 0.21,
            sz * 4.75 + 0.21,
            {
              mover: "lift",
            },
          ),
        );
    }
  }
  // the ticket booth (generated: tools/hiprops.ts) by the north parapet, a raised barrier arm beside it (soft: deco)
  prims.push(
    ...named(
      "ticket booth",
      xf(
        [
          { t: "mesh", p: [0, 0, 0], model: BOOTH, part: "draw", deco: true, mat: Mat.Prop },
          { t: "mesh", p: [0, 0, 0], model: BOOTH, part: "col", ghost: true, mat: Mat.Prop },
        ] as Prim[],
        -36.5,
        0,
        HZ - 1.36,
        90,
      ),
    ),
    ...xf(
      [
        { t: "box", p: [0, 0.55, 0], s: [0.45, 1.1, 0.45], mat: Mat.Prop, tint: "#e8b020", deco: true },
        {
          t: "box",
          p: [0, 1.0 + dm.sin(55 * RAD) * 2.5, dm.cos(55 * RAD) * 2.5],
          s: [0.1, 0.14, 5],
          tilt: [-55, 0],
          mat: Mat.Prop,
          tint: "#e04030",
          deco: true,
        },
      ] as Prim[],
      -32.9,
      0,
      HZ - 1.4,
      180,
    ),
  );
  lights.push({ p: [-36.5, 1.9, HZ - 3.6], color: "#ffe0b0", power: 360, r: 0.4 });
  // broken bays: rebar out of the slab's broken edges and chunks of concrete left on the lip (deco)
  for (const [lv, x0, x1, z0, z1] of BAYS) {
    const y = LEVELS[lv] - SLAB / 2;
    const edges: [number, number, number, number, number, number][] = [];
    if (x0 > -HX) edges.push([x0, Math.max(z0, -HZ), x0, Math.min(z1, HZ), 1, 0]);
    if (x1 < HX) edges.push([x1, Math.max(z0, -HZ), x1, Math.min(z1, HZ), -1, 0]);
    if (z0 > -HZ) edges.push([Math.max(x0, -HX), z0, Math.min(x1, HX), z0, 0, 1]);
    if (z1 < HZ) edges.push([Math.max(x0, -HX), z1, Math.min(x1, HX), z1, 0, -1]);
    for (const [ax, az, bxx, bz, nx, nz] of edges) {
      const L = dm.hypot(bxx - ax, bz - az);
      for (let d = 0.5; d < L - 0.3; d += 0.9 + R() * 0.7) {
        const px = ax + ((bxx - ax) * d) / L,
          pz = az + ((bz - az) * d) / L;
        const len = 0.5 + R() * 1.1;
        const droop = 8 + R() * 30;
        prims.push({
          t: "box",
          p: [px + nx * len * 0.45, y + (R() - 0.5) * 0.4 - len * 0.1, pz + nz * len * 0.45],
          s: nx ? [len, 0.035, 0.035] : [0.035, 0.035, len],
          tilt: nx ? [0, -nx * droop] : [nz * droop, 0],
          mat: Mat.Rail,
          tint: "#8a5030",
          deco: true,
        });
        if (R() < 0.35)
          prims.push({
            t: "poly",
            p: [px + nx * 0.15, LEVELS[lv] - SLAB, pz + nz * 0.15],
            pts: rect(0.5 + R() * 0.7, 0.5 + R() * 0.7),
            h: SLAB * (0.3 + R() * 0.6),
            inset: 0.12,
            yaw: R() * 90,
            mat: Mat.Struct,
            deco: true,
          });
      }
    }
  }
  const lifts: LiftDef[] = [
    { id: "lift", stops: [LIFT.rest, LEVELS[1], LEVELS[2], LEVELS[3]], ...LIFT, thick: LIFT.thick },
  ];

  // ── parked cars (cover): nose to the parapets, clear of the bays and their landings and of the ramps ──
  // (light paints: a generated model draws at 0.4 of its albedo x the tint; dark ones went black beside the lit floor)
  const tints = ["#e86a58", "#6a9cf4", "#ecc860", "#6cc488", "#c4c4cc", "#f8f8f4", "#9a9ca8", "#b88ad8", "#f0e8d8"];
  const noPark = (lv: number, x: number, z: number) =>
    BAYS.some(([b, x0, x1, bz0, bz1]) => (b === lv || b === lv + 1) && inRect([x0, x1, bz0, bz1], x, z, 18)) ||
    RAMPS.some(
      (q) =>
        (q.lv === lv || q.lv === lv - 1) &&
        inRect(
          [
            q.r[0] - (q.up === "w" ? 18 : 14),
            q.r[1] + (q.up === "w" ? 18 : 5),
            q.r[2] - (q.up === "n" ? 26 : 5),
            q.r[3] + (q.up === "n" ? 26 : 5),
          ],
          x,
          z,
        ),
    ) ||
    inRect(block, x, z, 9) ||
    // (the second ticket booth)
    (lv === 0 && z > 30 && x > -45 && x < -28);
  const parkedAt: [number, number, number, number][] = [];
  // (the old placement made 151 draws from R; the same number is made here so everything seeded after it, the
  // dead and flickering tubes above all, stays where the lighting pass left it)
  for (let i = 0; i < 151; i++) R();
  // Cars stand in few, longer runs (two to four neighbouring bays) with at least four bays open between them: 13 m
  // you can swing through. The slot between two neighbours is filled.
  const PR = rng(2051);
  const aCar = (covered: number, vans = 0.4): Prim[] =>
    PR() < covered
      ? coveredCar(PR() < 0.5 ? "#c4ccd4" : "#dcd4c0")
      : parkedCar(tints[Math.floor(PR() * tints.length)], PR() < vans);
  /** The filled slot between two cars side by side at a and b (world x, z), `alongX`: the way the row runs. */
  const between = (a: P2, b: P2, y: number, alongX: boolean, h = 1.3, d = 3.6): Prim => {
    const gap = (alongX ? Math.abs(b[0] - a[0]) : Math.abs(b[1] - a[1])) - 1.8;
    return named("gap fill", {
      t: "box",
      // (to the roofs' height: a slot between two cabins is nothing a car should come to rest in)
      p: [(a[0] + b[0]) / 2, y + 0.05 + (h - 0.05) / 2, (a[1] + b[1]) / 2],
      s: alongX ? [gap, h - 0.05, d] : [d, h - 0.05, gap],
      ghost: true,
    } as Prim);
  };
  const place = (x: number, y: number, z: number, yaw: number, covered: number, vans?: number) => {
    const car = aCar(covered, vans);
    const yw = yaw + (PR() - 0.5) * 4;
    prims.push(...xf(car, x, y, z, yw));
    if (car[0].tag === "parked car") parkedAt.push([x, y, z, yw]);
  };
  const row = (
    lv: number,
    slots: P2[],
    yaw: number,
    o: { run: number; gap: number; covered?: number; skip?: (i: number) => boolean },
  ) => {
    const y = LEVELS[lv];
    const alongX = slots[0][1] === slots[1][1];
    let i = Math.floor(PR() * 3);
    while (i < slots.length) {
      const n = 2 + Math.floor(PR() * o.run);
      let prev: P2 | null = null;
      for (let k = 0; k < n && i < slots.length; k++, i++) {
        const [x, z] = slots[i];
        if (noPark(lv, x, z) || o.skip?.(i)) {
          prev = null;
          continue;
        }
        place(x, y, z, yaw, o.covered ?? 0.08);
        if (prev) prims.push(between(prev, slots[i], y, alongX));
        prev = slots[i];
      }
      i += 4 + Math.floor(PR() * o.gap);
    }
  };
  for (let lv = 0; lv <= 3; lv++) {
    const y = LEVELS[lv];
    // P1 is the busy long-stay deck, the roof the emptiest; P3 is where cars are laid up under covers
    const o = [
      { run: 3, gap: 2 },
      { run: 3, gap: 3 },
      { run: 3, gap: 3, covered: 0.55 },
      { run: 2, gap: 4 },
    ][lv];
    for (const sz of [-1, 1]) {
      const z = sz * (HZ - 2.6);
      const slots: P2[] = [];
      for (let x = -46; x <= 47; x += PITCH) slots.push([x, z]);
      // a trolley bay in two fixed spots a level and a bike bay instead of a car (their neighbours stay empty)
      const special: number[] = [];
      slots.forEach(([x], i) => {
        if (noPark(lv, x, z)) return;
        const trolley = (sz > 0 && Math.abs(x + 19.6) < 1) || (sz < 0 && Math.abs(x - 39.8) < 1 && lv !== 0);
        const bikes = sz > 0 && Math.abs(x - 33.2) < 1;
        if (trolley) prims.push(...xf(trolleyBay(), x, y, z + sz * 0.4, sz > 0 ? 0 : 180));
        else if (bikes) prims.push(...xf(bikeBay(), x, y, z + 0.4, 0));
        if (trolley || bikes) special.push(i);
      });
      row(lv, slots, sz > 0 ? 0 : 180, {
        ...o,
        skip: (i) =>
          special.some((q) => Math.abs(q - i) <= 1) ||
          // (P2's site hut stands against the south parapet: nothing within two bays of it)
          // (nor by the roof's chiller and boost ramp there)
          (lv === 3 && sz < 0 && slots[i][0] < 23) ||
          (lv === 1 && sz < 0 && slots[i][0] > WORKS.hut[0] - 9 && slots[i][0] < WORKS.hut[1] + 7),
      });
    }
    // (the west hall's edge bays only where no island stands in the hall: the lane round it is 14 m)
    if (lv === 1 || lv === 3) {
      const slots: P2[] = [];
      for (let z = 8; z <= 30; z += PITCH) slots.push([-HX + 2.6, z]);
      row(lv, slots, -90, o);
    }
    // the east edge is free on P3 and the roof (ramp 1 and its well fill it below)
    if (lv >= 2) {
      const slots: P2[] = [];
      for (let z = -23.1; z <= 23.2; z += PITCH) slots.push([HX - 2.6, z]);
      row(lv, slots, 90, o);
    }
  }
  // islands: two rows nose to nose on a column line, every bay taken (no nooks), a different one on each deck
  for (const I of islands()) {
    const y = LEVELS[I.lv];
    const alongX = I.along === "x";
    const at = (i: number, side: number): P2 =>
      alongX ? [I.t0 + I.pitch * (i + 0.5), I.c + side * 2.7] : [I.c + side * 2.7, I.t0 + I.pitch * (i + 0.5)];
    for (const side of [-1, 1]) {
      let prev: P2 | null = null;
      for (let i = 0; i < I.n; i++) {
        const [x, z] = at(i, side);
        // (saloons only: one height, so the island's top is as good as flat and a car thrown onto it drives off)
        place(x, y, z, alongX ? (side > 0 ? 180 : 0) : side > 0 ? -90 : 90, I.covered, 0);
        if (prev) prims.push(between(prev, [x, z], y, alongX, I.covered ? 1.5 : 1.36, 4.3));
        prev = [x, z];
      }
    }
    // (between the noses, column to column)
    const t1 = I.t0 + I.pitch * I.n;
    const top = I.covered ? 1.5 : 1.36;
    prims.push(
      named(
        "gap fill",
        alongX
          ? bx(I.t0 + 0.75, t1 - 0.75, y, y + top, I.c - 0.5, I.c + 0.5, { ghost: true })
          : bx(I.c - 0.5, I.c + 0.5, y, y + top, I.t0 + 0.75, t1 - 0.75, { ghost: true }),
      ),
    );
  }

  // ── P2: the bridge across the atrium (the only deck with a way straight over it), and the works by the broken
  // bay: a site hut and a store against the parapet ──
  {
    const y = LEVELS[1];
    const B = BRIDGE;
    const A = ATRIUM;
    const br: Prim[] = [bx(B.x0, B.x1, y - 0.35, y, A.z0, A.z1, { mat: Mat.Metal, topMat: Mat.Metal })];
    for (const x of [B.x0 + 0.2, B.x1 - 0.2]) {
      br.push(bx(x - 0.2, x + 0.2, y - 1.3, y - 0.35, A.z0, A.z1, { mat: Mat.Metal, deco: true }));
      br.push(bx(x - 0.32, x + 0.32, y - 1.42, y - 1.3, A.z0, A.z1, { mat: Mat.Rail, deco: true }));
      br.push(bx(x - 0.2, x + 0.2, y, y + 0.14, A.z0, A.z1, { mat: Mat.Trim, deco: true }));
    }
    for (let z = A.z0 + 1.5; z < A.z1; z += 3)
      br.push(bx(B.x0 + 0.4, B.x1 - 0.4, y - 0.8, y - 0.35, z - 0.1, z + 0.1, { mat: Mat.Rail, deco: true }));
    // a marker lamp in the level's colour at each corner
    for (const x of [B.x0 + 0.2, B.x1 - 0.2])
      for (const z of [A.z0 + 0.6, A.z1 - 0.6]) {
        br.push({
          t: "box",
          p: [x, y + 0.14, z],
          s: [0.4, 0.32, 0.4],
          yaw: x > (B.x0 + B.x1) / 2 ? 90 : -90,
          tint: LEVEL_TINT[1],
          deco: true,
          fixture: { kind: "beacon", edge: -0.2, pool: 1 },
        });
        lights.push({ p: [x, y + 0.9, z], color: LEVEL_TINT[1], power: 200, r: 0.3, tag: "mark" });
      }
    prims.push(...named("bridge", br));

    const [hx0, hx1] = WORKS.hut;
    prims.push(...xf(container("#d89a28", hx1 - hx0), (hx0 + hx1) / 2, y, -HZ + 1.3, 90));
    // (a store: a short container at its end)
    prims.push(...xf(container("#ece8dc", 6), hx1 + 3.4, y, -HZ + 1.3, 90));
    // cones along the broken bay's east lip (soft)
    for (const [x, z] of [
      [25.6, -33.5],
      [25.6, -36.5],
      [25.6, -39.5],
      [26, -35.6],
    ])
      prims.push(
        {
          t: "lathe",
          p: [x, y, z],
          prof: [
            [0.2, 0],
            [0.2, 0.04],
            [0.13, 0.05],
            [0.035, 0.62],
            [0, 0.62],
          ],
          seg: 8,
          mat: Mat.Prop,
          tint: "#f06a1c",
          deco: true,
        },
        { t: "cyl", p: [x, y + 0.3, z], r: 0.092, h: 0.12, seg: 8, mat: Mat.Prop, tint: "#f4f4ec", deco: true },
      );
  }
  // ── the roof: two chiller units, one against the south parapet, one end on to the south lane ──
  prims.push(...xf(chiller(), 14, ROOF, -HZ + 2.2, 90), ...xf(chiller(), 34, ROOF, -21, 90));
  // the roof's boost ramps, one each way over the atrium (a loop of flights): west along its north half, clear of the
  // lift's mast, and east along the south parapet from the corkscrew's mouth; no ceiling up here
  prims.push(
    ...boostRamp(32, 7, -90, { y: ROOF, tint: "#2b78ff" }),
    ...boostRamp(-19, -35.5, 90, { y: ROOF, tint: "#2b78ff" }),
  );
  // ── the covered decks' boost pads (flat: 6.4 m under the beams), one on a long lane of each, along the loop ──
  for (const [x, z, yaw, lv] of PADS) prims.push(boostPad(x, z, yaw, 5, 8, LEVELS[lv], 32));

  // ── under the ceilings (deco, above car height): downstand beams, pendant tube fittings (their baked light a
  // downward spot each: pools on the floor, the soffit lit by the bounce), cable trays, sprinkler mains, jet fans ──
  for (let lv = 0; lv < 3; lv++) {
    const yc = LEVELS[lv] + FH - SLAB;
    const up = holesOf(lv + 1);
    const wedge = RAMPS.find((q) => q.lv === lv)!.r;
    const noGo = [...up, wedge];
    const beam = { mat: Mat.Struct, deco: true };
    // (the girders on the atrium's lines carry the long spans to the frame: deeper and wider than the rest)
    const lines: [number, number, number][] = [-31.5, -20, 20, 31.5].map((z) => [z, 0.3, 0.6]);
    for (const [z, w, d] of [...lines, [ATRIUM.z0 - 0.5, 0.5, 0.88], [ATRIUM.z1 + 0.5, 0.5, 0.88]])
      prims.push(...slab(yc, [-HX, HX, z - w, z + w], noGo, beam, d).filter((q) => q.t === "box" && q.s[0] > 1));
    for (const x of [-47, -34.5, -22, -10, ATRIUM.x0 - 0.5, 14, ATRIUM.x1 + 0.5, 36, 46, 57]) {
      const main = x === -47 || x === ATRIUM.x0 - 0.5 || x === ATRIUM.x1 + 0.5;
      const w = main ? 0.45 : 0.25;
      prims.push(
        ...slab(yc, [x - w, x + w, -HZ, HZ], noGo, beam, main ? 0.8 : 0.5).filter((q) => q.t === "box" && q.s[2] > 1),
      );
    }
    for (const z of [-29, 14, 28.5])
      prims.push(
        pipe(
          [
            [block[1] + 1, yc - 0.95, z],
            [52, yc - 0.95, z],
          ],
          0.1,
          false,
          "#b03a2c",
        ),
      );
    // cable trays with their hangers
    for (const z of [-20.5, 17]) {
      prims.push(
        bx(block[1] + 0.5, 52, yc - 1.12, yc - 1.04, z - 0.25, z + 0.25, { skin: "tray", mat: Mat.Rail, deco: true }),
      );
      prims.push(
        bx(block[1] + 0.5, 52, yc - 1.04, yc - 0.94, z - 0.27, z - 0.23, { skin: "tray", mat: Mat.Rail, deco: true }),
      );
      prims.push(
        bx(block[1] + 0.5, 52, yc - 1.04, yc - 0.94, z + 0.23, z + 0.27, { skin: "tray", mat: Mat.Rail, deco: true }),
      );
      for (let x = block[1] + 4; x < 52; x += 8)
        prims.push(bx(x - 0.03, x + 0.03, yc - 1.12, yc, z - 0.3, z - 0.24, { mat: Mat.Rail, deco: true }));
    }
    // jet fans (the car park's ventilation) slung under the soffit along the aisles
    for (const [x, z, yaw] of [
      [-16, -24, 90],
      [32, -26, 90],
      [-16, 19.5, 90],
      [34, 20, 90],
      [-47, 20, 0],
    ]) {
      if (noGo.some((h) => inRect(h, x, z, 2))) continue;
      prims.push(
        ...xf(
          [
            {
              t: "lathe",
              p: [0, yc - 1.35, 0],
              prof: [
                [0.42, -1.5],
                [0.5, -1.3],
                [0.5, 1.3],
                [0.42, 1.5],
              ],
              seg: 12,
              tilt: [90, 0],
              mat: Mat.Rail,
              deco: true,
            },
            { t: "box", p: [0, yc - 0.42, -0.8], s: [0.9, 0.84, 0.08], mat: Mat.Rail, deco: true },
            { t: "box", p: [0, yc - 0.42, 0.8], s: [0.9, 0.84, 0.08], mat: Mat.Rail, deco: true },
            { t: "box", p: [0, yc - 1.35, 1.52], s: [0.5, 0.5, 0.04], mat: Mat.Prop2, deco: true },
            { t: "box", p: [0, yc - 1.35, -1.52], s: [0.5, 0.5, 0.04], mat: Mat.Prop2, deco: true },
          ] as Prim[],
          x,
          0,
          z,
          yaw,
        ),
      );
    }
    // pendant tube fittings: rows along x, each level's tubes its own colour (LEVEL_LIGHT); one in six is dead (a
    // dark bay), a few are on their way out (dim in the bake; the view flickers them: src/view/hiriseMood.ts)
    const LL = LEVEL_LIGHT[lv];
    for (let z = -38; z <= 38.1; z += 12.67)
      for (let x = -58; x <= 60; x += 13) {
        if (noGo.some((h) => inRect(h, x, z, 1.5))) continue;
        const k = R();
        const dead = k < 0.1 || (k > 0.5 && k < 0.56),
          flicker = !dead && k > 0.4 && k < 0.47,
          alt = k > 0.8;
        const color = alt ? LL.alt : LL.tube;
        const yf = yc - 1.75;
        prims.push(
          bx(x - 1.35, x + 1.35, yf, yf + 0.1, z - 0.13, z + 0.13, { skin: "lamp", mat: Mat.Rail, deco: true }),
          // the reflector (a shallow tray wider than the body) and the tube under it; two drop rods
          bx(x - 1.38, x + 1.38, yf - 0.03, yf, z - 0.3, z + 0.3, { skin: "lamp", mat: Mat.Rail, deco: true }),
          bx(x - 1.25, x + 1.25, yf - 0.1, yf - 0.03, z - 0.05, z + 0.05, {
            mat: dead || flicker ? Mat.Prop2 : Mat.Glow,
            tint: dead || flicker ? undefined : color,
            deco: true,
          }),
          bx(x - 0.03, x + 0.03, yf + 0.1, yc, z - 0.03, z + 0.03, { mat: Mat.Rail, deco: true }),
        );
        if (!dead)
          lights.push({
            p: [x, yf - 0.25, z],
            at: [x, yf - 6, z],
            angle: 102,
            color,
            power: flicker ? LL.power * 0.3 : LL.power,
            r: 0.4,
            tag: flicker ? "flicker" : "tube",
          });
      }
  }
  // in the corkscrew: the baked light of its bulkheads (a pool each, dark between) and of the colour strips
  for (const a of helixLamps()) {
    const [lx, lz] = hpt(a, HELIX.r + HELIX.hw - 1.0);
    lights.push({ p: [lx, helixY(a) + 3.0, lz], color: HELIX_LIGHT, power: 1500, r: 0.4, tag: "helix" });
  }
  for (const a of helixMarks()) {
    const [lx, lz] = hpt(a, HELIX.r - HELIX.hw + 0.9);
    const tint = LEVEL_TINT[Math.min(2, Math.floor((a - HELIX.land) / 360))];
    lights.push({ p: [lx, helixY(a) + 2.5, lz], color: tint, power: 420, r: 0.3, tag: "mark" });
  }
  // ── walls: painted blockwork (modules) to 4 m on the corkscrew block's north face, a band and a wash of light
  // in the level's colour above; wheel-stop kerbs along the parked rows; height bars at the ramps' feet ──
  LEVELS.forEach((y, lv) => {
    const faces: [number, number, number, number, number][] = [
      // x0, x1, z0, z1 of the cladding slab (0.1 thick) and the way it faces (0: +z, 1: +x)
      [block[0] + 6, block[1] - 9, block[3], block[3] + 0.1, 0],
    ];
    for (const [x0, x1, z0, z1, f] of faces) {
      const len = f ? z1 - z0 : x1 - x0;
      const n = Math.floor(len / 4) * 4;
      const c = f ? (z0 + z1) / 2 : (x0 + x1) / 2;
      prims.push(
        f
          ? bx(x0, x1, y, y + 4, c - n / 2, c + n / 2, { mat: Mat.Brick, deco: true })
          : bx(c - n / 2, c + n / 2, y, y + 4, z0, z1, { mat: Mat.Brick, deco: true }),
        f
          ? bx(x0, x1 + 0.02, y + 4, y + 4.6, z0, z1, { mat: Mat.Prop, tint: LEVEL_TINT[lv], deco: true })
          : bx(x0, x1, y + 4, y + 4.6, z0, z1 + 0.02, { mat: Mat.Prop, tint: LEVEL_TINT[lv], deco: true }),
      );
    }
    if (lv < 3) {
      lights.push({ p: [HELIX.x, y + 5.6, block[3] + 2.2], color: LEVEL_TINT[lv], power: 2200, r: 1.2 });
      lights.push({ p: [block[1] + 2.2, y + 5.6, HELIX.z + 13], color: LEVEL_TINT[lv], power: 1200, r: 1 });
      lights.push({ p: [block[1] + 2.2, y + 5.6, HELIX.z - 13], color: LEVEL_TINT[lv], power: 1200, r: 1 });
    }
    // kerbs
    for (const sz of [-1, 1])
      for (const [a, b] of spans(-56, 54, [
        ...BAYS.filter((q) => q[0] === lv && Math.sign(q[3] + q[4]) === sz).map(
          (q) => [q[1] - 1, q[2] + 1] as [number, number],
        ),
        ...RAMPS.filter((q) => (q.lv === lv || q.lv === lv - 1) && q.up === "w" && sz > 0).map(
          (q) => [q.r[0] - 1, q.r[1] + 1] as [number, number],
        ),
        ...(sz < 0 ? [[block[0] - 1, block[1] + 1] as [number, number]] : []),
      ]))
        prims.push(
          bx(a, b, y, y + 0.14, sz * (HZ - 0.9) - 0.12, sz * (HZ - 0.9) + 0.12, { mat: Mat.Trim, deco: true }),
        );
  });
  for (const rp of RAMPS) {
    // a height bar across the foot of each ramp, hung from the soffit on chains (soft)
    const [x0, x1, z0, z1] = rp.r;
    const y = LEVELS[rp.lv];
    const yc = y + FH - SLAB;
    if (rp.up === "n") {
      prims.push(bx(x0 + 0.6, x1 - 0.6, y + 3.6, y + 3.85, z0 - 2.1, z0 - 1.9, { mat: Mat.Trim, deco: true }));
      for (const x of [x0 + 1.2, x1 - 1.2])
        prims.push(bx(x - 0.02, x + 0.02, y + 3.85, yc, z0 - 2.02, z0 - 1.98, { mat: Mat.Rail, deco: true }));
    } else {
      prims.push(bx(x1 + 1.9, x1 + 2.1, y + 3.6, y + 3.85, z0 + 0.6, z1 - 0.6, { mat: Mat.Trim, deco: true }));
      for (const z of [z0 + 1.2, z1 - 1.2])
        prims.push(bx(x1 + 1.98, x1 + 2.02, y + 3.85, yc, z - 0.02, z + 0.02, { mat: Mat.Rail, deco: true }));
    }
  }
  for (let lv = 0; lv < 3; lv++) {
    const y = LEVELS[lv];
    const x = block[1] + 2.5;
    prims.push(bx(x - 0.1, x + 0.1, y + 3.6, y + 3.85, HELIX.z - 8.5, HELIX.z + 8.5, { mat: Mat.Trim, deco: true }));
    for (const z of [HELIX.z - 7.6, HELIX.z + 7.6])
      prims.push(bx(x - 0.02, x + 0.02, y + 3.85, y + FH - SLAB, z - 0.02, z + 0.02, { mat: Mat.Rail, deco: true }));
  }
  // small things that make the decks used (baked): two fire hose reels on the hall's column
  for (let lv = 0; lv < 3; lv++) {
    const y = LEVELS[lv];
    for (const [cx, cz, sx] of [
      [HALL_COLUMN[0], HALL_COLUMN[1], 1],
      [HALL_COLUMN[0], HALL_COLUMN[1], -1],
    ])
      prims.push(
        bx(cx + sx * 0.5, cx + sx * 0.78, y + 1.0, y + 1.9, cz - 0.42, cz + 0.42, {
          skin: "hose",
          mat: Mat.Prop,
          tint: "#d0281c",
          deco: true,
        }),
        {
          t: "lathe",
          p: [cx + sx * 0.8, y + 1.45, cz],
          prof: [
            [0.34, 0],
            [0.34, 0.1],
            [0.1, 0.12],
          ],
          seg: 12,
          tilt: [0, -90 * sx],
          skin: "hose",
          mat: Mat.Prop,
          tint: "#b02016",
          deco: true,
        },
      );
  }
  // pay stations (generated) beside every stair core door, backs to the wall
  for (const [sx, sz, leg] of [
    [1, 1, 13],
    [1, -1, 10],
    [-1, 1, 13],
  ])
    for (const y of LEVELS) {
      const mx = sx * (HX + 0.5) - sx * leg * 0.5,
        mz = sz * (HZ + 0.5) - sz * leg * 0.5;
      // at the diagonal's end against the parapet (no pocket behind it), 0.5 m off the wall, facing out of the corner
      const al = leg * Math.SQRT1_2 - 0.85;
      const x = mx + -sz * al * Math.SQRT1_2 * sx * sz - sx * 0.5 * Math.SQRT1_2,
        z = mz + sx * al * Math.SQRT1_2 * sx * sz - sz * 0.5 * Math.SQRT1_2;
      prims.push(
        ...named(
          "pay station",
          xf(
            [
              { t: "mesh", p: [0, 0, 0], model: PAYSTATION, part: "draw", deco: true, mat: Mat.Prop },
              { t: "mesh", p: [0, 0, 0], model: PAYSTATION, part: "col", ghost: true, mat: Mat.Prop },
            ] as Prim[],
            x,
            y,
            z,
            dm.atan2(-sx, -sz) / RAD,
          ),
        ),
      );
    }
  // the stair cores' doorways spill warm light
  for (const [sx, sz, leg] of [
    [1, 1, 13],
    [1, -1, 10],
    [-1, 1, 13],
  ])
    for (const y of LEVELS) {
      const mx = sx * (HX + 0.5) - sx * leg * 0.5 - sx * 1.1,
        mz = sz * (HZ + 0.5) - sz * leg * 0.5 - sz * 1.1;
      lights.push({ p: [mx, y + 2.2, mz], color: "#ffb06a", power: 3400, r: 0.8, tag: "lobby" });
    }

  // ── the roof: pole lamps against the parapets (none in a lane), four floodlights on the lift mast's head ──
  for (const [x, z, yaw] of [
    [-1.5, HZ - 0.5, 180],
    [24, HZ - 0.5, 180],
    [44, HZ - 0.5, 180],
    [HX - 0.5, 10, -90],
    [HX - 0.5, -14, -90],
    [48, -HZ + 0.5, 0],
    [24, -HZ + 0.5, 0],
    [-8, -HZ + 0.5, 0],
    [-HX + 0.5, 26, 90],
  ]) {
    prims.push(
      ...xf(
        lampPost(7.5, 1.8).map((q) => (q.mat === Mat.Glow ? { ...q, tint: "#c6f6ea" } : q)),
        x,
        ROOF,
        z,
        yaw,
      ),
    );
    const lx = x + dm.sin(yaw * RAD) * 1.8,
      lz = z + dm.cos(yaw * RAD) * 1.8;
    lights.push({
      p: [lx, ROOF + 6.9, lz],
      // (from the edge in over the lanes)
      at: [lx + dm.sin(yaw * RAD) * 7, ROOF, lz + dm.cos(yaw * RAD) * 7],
      angle: 130,
      color: "#c6f6ea",
      power: 75000,
      r: 0.3,
      tag: "pole",
    });
  }
  for (const [dx, dz] of [
    [-1, -1],
    [-1, 1],
    [1, -1],
    [1, 1],
  ]) {
    const x = LIFT.x1 + 0.25 + dx * 0.55,
      z = dz * (LIFT.z1 - 0.6),
      y = ROOF + 6.6;
    prims.push(
      { t: "box", p: [x, y, z], s: [0.5, 0.7, 1.1], tilt: [0, dx * 35], mat: Mat.Rail, deco: true },
      {
        t: "box",
        p: [x + dx * 0.24, y - 0.16, z],
        s: [0.06, 0.56, 0.96],
        tilt: [0, dx * 35],
        mat: Mat.Glow,
        tint: "#c6f6ea",
        deco: true,
      },
    );
    lights.push({
      p: [x + dx * 0.6, y - 0.3, z],
      at: [x + dx * 15, ROOF, z + dz * 13],
      angle: 100,
      color: "#c6f6ea",
      power: 190000,
      r: 0.3,
      tag: "flood",
    });
  }
  // aviation lights on the stair cores' heads (a red lantern each; the view pulses them)
  for (const [sx, sz, leg] of [
    [1, 1, 13],
    [1, -1, 10],
    [-1, 1, 13],
  ]) {
    const mx = sx * (HX + 0.5) - sx * leg * 0.5,
      mz = sz * (HZ + 0.5) - sz * leg * 0.5;
    prims.push(
      bx(mx - 0.12, mx + 0.12, ROOF + 3.4, ROOF + 4.1, mz - 0.12, mz + 0.12, { mat: Mat.Rail, deco: true }),
      bx(mx - 0.22, mx + 0.22, ROOF + 4.1, ROOF + 4.5, mz - 0.22, mz + 0.22, {
        mat: Mat.Glow,
        tint: "#ff2a1c",
        deco: true,
      }),
    );
    lights.push({ p: [mx, ROOF + 4.9, mz], color: "#ff2414", power: 5200, r: 0.3, tag: "avi" });
  }
  // the crown's letters and the drum's lit band spill onto the roof round the corkscrew block
  lights.push({ p: [block[1] + 3, ROOF + 5.5, HELIX.z], color: "#8fc0ff", power: 9000, r: 1.5, tag: "sign" });
  lights.push({ p: [HELIX.x, ROOF + 5.5, block[3] + 3], color: "#8fc0ff", power: 9000, r: 1.5, tag: "sign" });

  // ── the city through the open sides (levels 1-3): the neighbours' light raking in over the parapets. North the
  // office tower's blue-white floors, east the hotel sign's pink on the flats, south the helipad block's green,
  // west the avenue's sodium coming up from the street onto the soffits ──
  for (let lv = 0; lv < 3; lv++) {
    const y = LEVELS[lv];
    // (from above the opening's head, so the soffit's edge cuts each one off ~15 m in: the core stays tube-lit)
    const side = (x: number, z: number, nx: number, nz: number, color: string, power: number) =>
      lights.push({
        p: [x + nx * 10, y + 12, z + nz * 10],
        at: [x - nx * 6, y, z - nz * 6],
        angle: 46,
        color,
        power,
        r: 2.5,
        tag: "city",
      });
    for (const x of [-40, -14, 12, 38]) side(x, HZ, 0, 1, "#4f86ff", 26000);
    for (const z of [-26, 0, 26]) side(HX, z, 1, 0, "#ff4f9a", 22000);
    for (const x of [-12, 14, 40]) side(x, -HZ, 0, -1, "#3fe0a8", 16000);
    lights.push({
      p: [-HX - 14, y - 4, 18],
      at: [-HX + 10, y + FH - SLAB, 18],
      angle: 60,
      color: "#ff9a3c",
      power: 30000,
      r: 3,
      tag: "city",
    });
  }

  // ── a few parked cars left with their lights on: headlights on the parapet, tail lights red across the aisle ──
  {
    const Q = rng(2049);
    const byLevel = LEVELS.map((y) => parkedAt.filter((q) => q[1] === y));
    byLevel.forEach((list, lv) => {
      const n = lv === 1 ? 3 : 2;
      for (let i = 0; i < n && list.length; i++) {
        const [x, y, z, yaw] = list.splice(Math.floor(Q() * list.length), 1)[0];
        const fx = dm.sin(yaw * RAD),
          fz = dm.cos(yaw * RAD);
        lights.push({
          p: [x + fx * 2.3, y + 0.7, z + fz * 2.3],
          at: [x + fx * 8, y + 0.3, z + fz * 8],
          angle: 100,
          color: "#fff2d6",
          power: 2600,
          r: 0.3,
          tag: "head",
        });
        lights.push({ p: [x - fx * 2.5, y + 0.8, z - fz * 2.5], color: "#ff1e10", power: 900, r: 0.3, tag: "tail" });
      }
    });
  }

  return {
    name: "hirise",
    size: 2 * HX + 8,
    prims,
    lights,
    lifts,
    storeys: LEVELS,
    fence: { hx: HX, hz: HZ },
    boards: { y: ROOF + 1.2, hx: HX + 1, hz: HZ + 1, band: false },
    spawns: [
      { p: [-14, 1.2, 16], yaw: 90 },
      { p: [36, 1.2, -24], yaw: -90 },
      { p: [-14, 9.2, -24], yaw: 90 },
      { p: [36, 9.2, 16], yaw: -90 },
      { p: [-14, 17.2, 16], yaw: 90 },
      { p: [36, 17.2, -24], yaw: -90 },
      { p: [-14, 25.2, -24], yaw: 90 },
      { p: [36, 25.2, 16], yaw: -90 },
    ],
    weapons: [
      { p: [-34, 25.2, 14], kind: "missile" },
      { p: [34, 25.2, -28], kind: "rocket" },
      { p: [HELIX.x - HELIX.r, helixY(360 + 180) + 1.2, HELIX.z], kind: "sonic" },
      { p: [-2, 1.2, -30], kind: "grenade" },
      { p: [57, 9.2, 27], kind: "mine" },
      { p: [-37, 1.2, 26], kind: "gatling" },
      { p: [44, 17.2, 2], kind: "plasma" },
      { p: [-38, 9.2, 4], kind: "ram" },
    ],
    // three things a deck, in different bays from deck to deck, none under a hole in the slab above; the atrium's
    // column holds only the cradle
    // (the cradle: rolled into off the roof's edge, slowly)
    powerReach: [4],
    powerSpots: [
      [(CRADLE.x0 + CRADLE.x1) / 2, CRADLE.y + 1.2, 0],
      [60, 1.2, 12],
      [40, 9.2, -10],
      [17, 17.2, 21],
      [2, 25.2, 20],
    ],
    powers: ["repair", "shield", "invis"],
  };
}
