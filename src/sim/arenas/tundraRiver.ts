// Tundra's river and the two ways under the ski jump (map changes 3; src/sim/arenas/battle.ts tundra()). The river is a
// wide trough: ice down the middle, snow either side of it, and banks a car drives up or down anywhere at speed, closed
// at each end by a banked bowl to come round in. Only at the two bridges do the banks steepen into abutments, the toe
// drawing back from the channel, so nothing ever sticks out into it. The bridges are low humps. THE TUNNEL goes through
// the in-run east-west (13 m wide, 6.2 m to the crown, steel ribs in a concrete arch); the landing hill's head stands on
// two columns as an avalanche gallery over the north bank's lane.
import * as dm from "../dmath.ts";
import { boostPad, Mat, type Prim } from "../arena.ts";
import { Surface } from "../collide.ts";
import { floor, named, rectProf, skinned, type P2, type P3 } from "./kit.ts";
import { AMBER, soffit } from "./tundraDeco.ts";
import { strut } from "./tundraYard.ts";

const RAD = Math.PI / 180;
/** The portals' outline: paler than the lamps, so it stays gold through the arena's lens tint. */
const GOLD = "#ffd6a0";
const STEEL = "#6a7480",
  OXIDE = "#b8482c",
  WHITE = "#dff2ff";

/** The trough: half width at the rim, half width of its flat bed, depth, where the bowls' centres are, half the ice's
 * width; the bridges' x and half width; the rim beside a bridge and under the gallery. */
export const RIVER = { rim: 24, toe: 7, deep: 2, end: 84, ice: 6, bridge: 60, bw: 7, tight: 18 };
/** Over how many metres of river the banks draw in to a bridge. */
const BLEND = 17;

/** The bank from its toe (u 0) to the rim (u 1): one long curve into the climb and one out of it, no crease a wheel or a
 * chin can strike (the foot's radius is 43 m, the crest's 29; the old bank's foot was 5 m and stopped cars dead). */
const FOOT = 0.6;
const BANK: P2[] = Array.from({ length: 16 }, (_, i): P2 => {
  const u = i / 15;
  return [u, u < FOOT ? (u * u) / FOOT : 1 - ((1 - u) * (1 - u)) / (1 - FOOT)];
});

const smooth = (t: number) => {
  const c = Math.min(1, Math.max(0, t));
  return c * c * (3 - 2 * c);
};
/** 0 at a bridge .. 1 clear of it. */
const clearOf = (x: number) => smooth((Math.abs(Math.abs(x) - RIVER.bridge) - RIVER.bw) / BLEND);

/** How far out the toe stands at x: the bed's edge, or right under the rim at a bridge. */
function toeAt(x: number): number {
  const wall = RIVER.tight - 0.7;
  return wall + (RIVER.toe - wall) * clearOf(x);
}
/** How far out the rim stands at x on side s (1 north): drawn in at the bridges and at the gallery's columns. */
function rimAt(x: number, s: number): number {
  const k = Math.min(clearOf(x), s > 0 ? smooth((Math.abs(x) - 9) / 15) : 1);
  return RIVER.tight + (RIVER.rim - RIVER.tight) * k;
}

/** Bed, banks, bowls and the snowfields' floor round them, out to the walls at hx, hz. */
export function riverGround(hx: number, hz: number): Prim[] {
  const { rim, toe, deep, end, ice, bridge, bw, tight } = RIVER;
  const X = hx + 4,
    Z = hz + 4;
  const out: Prim[] = [];
  const bed = (x0: number, x1: number, z0: number, z1: number, o: Partial<Prim> = {}): Prim =>
    ({
      t: "box",
      p: [(x0 + x1) / 2, -deep - 1, (z0 + z1) / 2],
      s: [x1 - x0, 2, z1 - z0],
      mat: Mat.Floor,
      ...o,
    }) as Prim;
  out.push(bed(-end, end, -ice, ice, { surf: Surface.Ice, mat: Mat.Ice }));
  const wide = bw + BLEND;
  // (the bed runs on to the foot of the take-off's table)
  out.push(bed(-12, 12, -TABLE_FOOT, -toe));
  const N = 24;
  const ang = Array.from({ length: N + 1 }, (_, i) => (-90 + (180 * i) / N) * RAD);
  for (const s of [-1, 1]) {
    const side = (x0: number, x1: number, z: number) =>
      out.push(bed(x0, x1, Math.min(s * ice, s * z), Math.max(s * ice, s * z)));
    side(-(bridge - wide), bridge - wide, toe);
    for (const sx of [-1, 1])
      side(Math.min(sx * (bridge - wide), sx * end), Math.max(sx * (bridge - wide), sx * end), tight);
    // the fields, and the strip beyond the bowl at each end
    out.push(floor(end * 2, Z - rim, 0, (s * (Z + rim)) / 2));
    for (const sz of [-1, 1]) out.push(floor(X - end, Z - rim, (s * (X + end)) / 2, (sz * (Z + rim)) / 2));
    out.push(floor(X - end - rim, rim * 2, (s * (X + end + rim)) / 2, 0));
    // the bowl's bed: half a disc that ends where the bank begins
    out.push({
      t: "poly",
      p: [s * end, -deep - 2, 0],
      pts: ang.map((a): P2 => [s * dm.cos(a) * toe, dm.sin(a) * toe]),
      h: 2,
      mat: Mat.Floor,
    });
  }
  // the banks (the south one is cut by the take-off's table, 24 m wide); their last row runs level out to the field
  const bank = (xs: number[], s: number): Prim => ({
    t: "patch",
    p: [0, 0, 0],
    rows: [
      ...BANK.map(([u, v]) =>
        xs.map((x): P3 => {
          const t = toeAt(x);
          return [x, -deep + deep * v, s * (t + (rimAt(x, s) - t) * u)];
        }),
      ),
      xs.map((x): P3 => [x, 0, s * rim]),
    ],
    mat: Mat.Trim,
    skin: "bank",
  });
  const near = Array.from({ length: 9 }, (_, i) => ((i + 1) / 9) * BLEND);
  const half = [
    bridge - wide,
    ...near.slice(0, -1).map((d) => bridge - wide + d),
    bridge - bw,
    bridge + bw,
    ...near.slice(0, -1).map((d) => bridge + bw + d),
    end,
  ];
  const east = [12, 15, 18, 21, 24, 30, ...half];
  const west = east.map((x) => -x).reverse();
  out.push(bank([...west, -9, 0, 9, ...east], 1));
  out.push(bank(east, -1), bank(west, -1));
  // the bowls, and the floor between each bowl's rim and the square round it
  for (const s of [-1, 1]) {
    out.push({
      t: "patch",
      p: [s * end, 0, 0],
      rows: BANK.map(([u, v]) =>
        ang.map((a): P3 => {
          const r = toe + (rim - toe) * u;
          return [s * dm.cos(a) * r, -deep + deep * v, dm.sin(a) * r];
        }),
      ),
      mat: Mat.Trim,
      skin: "bank",
    });
    const sq = (a: number): P3 => {
      const c = dm.cos(a),
        q = dm.sin(a);
      const k = rim / Math.max(Math.abs(c), Math.abs(q));
      return [s * c * k, 0, q * k];
    };
    // (one piece all the way round: in pieces each had its own patch of the light map, and their joints showed at night)
    out.push({
      t: "patch",
      p: [s * end, 0, 0],
      rows: [ang.map((a): P3 => [s * dm.cos(a) * rim, 0, dm.sin(a) * rim]), ang.map(sq)],
      mat: Mat.Floor,
    });
  }
  return out;
}

/** The z of the take-off table's foot. */
const TABLE_FOOT = 9;
/** The take-off table's front (24 m wide): down from the lip to the bed, its foot a curve over the first 7 m. */
export function tableFront(): Prim[] {
  const { deep } = RIVER;
  const L = -TAKEOFF.z1 - TABLE_FOOT,
    foot = 7,
    k = (LIP + deep) / (L - foot / 2);
  const at = (d: number): P2 => [-TABLE_FOOT - d, -deep + (d < foot ? (k * d * d) / (2 * foot) : k * (d - foot / 2))];
  const ds = [0, 1, 2, 3, 4, 5, 6, foot, L].map(at);
  return ds.slice(1).map((b, i): Prim => {
    const a = ds[i];
    const pts: P2[] = [[a[0], -deep - 0.5], a, b, [b[0], -deep - 0.5]];
    return {
      t: "hull",
      p: [0, 0, 0],
      faces: prismX(pts, -12, 12, false, false),
      mat: Mat.Struct,
      topMat: Mat.Ramp,
      skin: "ramp",
    };
  });
}

/** Lamps along the rim (x, z), set flush in the snow: they draw the river's line from anywhere. */
export function rimLights(): P2[] {
  const out: P2[] = [];
  const r = RIVER.rim + 0.9;
  for (const s of [-1, 1]) {
    for (let x = -80; x <= 80; x += 10) {
      const bridge = Math.abs(Math.abs(x) - RIVER.bridge) < RIVER.bw,
        table = s < 0 && Math.abs(x) < 14,
        gallery = s > 0 && Math.abs(x) < 9,
        arch = Math.abs(x - 30) < 4;
      if (!bridge && !table && !gallery && !arch) out.push([x, s * (rimAt(x, s) + 0.9)]);
    }
    for (const a of [-67.5, -22.5, 22.5, 67.5]) out.push([s * (RIVER.end + dm.cos(a * RAD) * r), dm.sin(a * RAD) * r]);
  }
  return out;
}

export function rimFittings(): Prim[] {
  return named(
    "fitting",
    rimLights().flatMap(([x, z]): Prim[] => [
      { t: "cyl", p: [x, 0, z], r: 0.42, h: 0.05, seg: 12, mat: Mat.Rail, tint: "#5a6470", deco: true },
      {
        t: "box",
        p: [x, 0.05, z],
        s: [0.68, 0.18, 0.68],
        tint: GOLD,
        deco: true,
        fixture: { kind: "stud", size: 1.9 },
      },
    ]),
  );
}

/** A bridge's crown over the bank tops, and its height along z. */
export const HUMP = 2;
const humpY = (z: number) => {
  const c = dm.cos((Math.PI * z) / (RIVER.tight * 2));
  return HUMP * c * c;
};

/** A bridge over the river at x: a low hump you can leave over either side (no railings), 4 m clear in the middle. */
export function humpBridge(x: number): Prim[] {
  const { tight: rim, bw } = RIVER;
  const n = 12,
    th = 0.6;
  const out: Prim[] = [];
  const zs = Array.from({ length: n + 1 }, (_, i) => -rim + (2 * rim * i) / n);
  for (let i = 0; i < n; i++) {
    const [a, b] = [zs[i], zs[i + 1]],
      [ya, yb] = [humpY(a), humpY(b)];
    out.push({
      t: "hull",
      p: [x, 0, 0],
      faces: prismX(
        [
          [a, ya],
          [b, yb],
          [b, yb - th],
          [a, ya - th],
        ],
        -bw,
        bw,
        i > 0,
        i < n - 1,
      ),
      mat: Mat.Struct,
      topMat: Mat.Deck,
      skin: "slab",
    });
  }
  for (const s of [-1, 1]) {
    const path = zs.map((z): P3 => [x + s * bw, humpY(z), z]);
    out.push({
      t: "sweep",
      path,
      prof: rectProf(0.24, -0.72, 0.08, -s * 0.12),
      shut: true,
      mat: Mat.Trim,
      deco: true,
      skin: "fascia",
    });
    // marker lamps down both edges
    for (const z of [-15, -9, -3, 3, 9, 15])
      out.push({
        t: "box",
        p: [x + s * (bw + 0.24), humpY(z) - 0.32, z],
        s: [0.7, 0.26, 0.14],
        yaw: s * 90,
        tint: GOLD,
        deco: true,
        fixture: { kind: "marker", wall: true, size: 1.3, edge: -0.36, pool: 1.1 },
      });
  }
  for (const z of [-7, 0, 7]) out.push(...named("fitting", soffit(x, humpY(z) - th, z, "x")));
  return out;
}

/** A convex outline in (z, y) drawn out along x, as a hull's faces; `endA` / `endB` false leave out the outline's last /
 * second side (against a neighbour). */
function prismX(pts: P2[], x0: number, x1: number, dropA = false, dropB = false): P3[][] {
  const faces: P3[][] = [pts.map(([z, y]): P3 => [x0, y, z]), pts.map(([z, y]): P3 => [x1, y, z])];
  pts.forEach(([z, y], i) => {
    if ((dropA && i === pts.length - 1) || (dropB && i === 1)) return;
    const [z2, y2] = pts[(i + 1) % pts.length];
    faces.push([
      [x0, y, z],
      [x1, y, z],
      [x1, y2, z2],
      [x0, y2, z2],
    ]);
  });
  return faces;
}

/** THE TUNNEL: its axis (z), half width, half length; the in-run over it (its foot and head, heights). */
export const TUNNEL = { z: -58, w: 6.5, len: 11, foot: -30, head: -69, y0: 3, y1: 12 };
/** The lining's outline from one springing to the other (across, up). */
const LINING: P2[] = [
  [-6.5, 3.2],
  [-5.5, 4.75],
  [-3.4, 5.8],
  [0, 6.2],
  [3.4, 5.8],
  [5.5, 4.75],
  [6.5, 3.2],
];

/** The take-off: the run's slope bends up over its last 13 m to 21 degrees at the lip. */
const TAKEOFF = { z0: -37, z1: -24, slope: 0.38 };
/** The in-run's height at z, the take-off's curve included. */
function runY(z: number): number {
  const T = TUNNEL;
  const k = (T.y1 - T.y0) / (T.foot - T.head);
  const y = T.y0 + k * (T.foot - Math.min(z, TAKEOFF.z0));
  const s = Math.max(0, z - TAKEOFF.z0);
  return y - k * s + (((TAKEOFF.slope + k) / (TAKEOFF.z1 - TAKEOFF.z0)) * s * s) / 2;
}
/** The lip's height over the snow. */
export const LIP = runY(TAKEOFF.z1);

/** The boost strip on the in-run: down the west lane, the east one is the way up. */
export function inRunPad(): Prim[] {
  const T = TUNNEL;
  const x = -4.6,
    z = -45,
    len = 13;
  const tilt: P2 = [dm.atan2(T.y1 - T.y0, T.foot - T.head) / RAD, 0];
  return [{ ...boostPad(0, z, 0, 5, len, 0, 30), p: [x, runY(z) + 0.02, z], tilt } as Prim];
}

/** The in-run's top at z: straight from the tower down, then the take-off's curve. */
export const runTop = (z: number): number => runY(Math.max(TUNNEL.head, z));

/** The in-run (16 m wide) with the tunnel through it: concrete the full width of the portals round the bore. */
export function inRun(): Prim[] {
  const T = TUNNEL;
  const top = (z: number) => T.y0 + ((T.y1 - T.y0) * (T.foot - z)) / (T.foot - T.head);
  const out: Prim[] = [];
  const piece = (pts: P2[], hw: number, mat = Mat.Trim) =>
    out.push({
      t: "hull",
      p: [0, 0, 0],
      faces: prismX(pts, -hw, hw),
      mat,
      topMat: Mat.Ramp,
      skin: mat === Mat.Trim ? "portal" : "ramp",
    });
  const zn = -49,
    n = T.z + T.w,
    s = T.z - T.w;
  piece([[TAKEOFF.z0, 0], [TAKEOFF.z0, runY(TAKEOFF.z0)], [zn, top(zn)], [zn, 0]], 8, Mat.Struct); // prettier-ignore
  const curve = Array.from({ length: 11 }, (_, i) => TAKEOFF.z0 + ((TAKEOFF.z1 - TAKEOFF.z0) * i) / 10);
  for (let i = 0; i < 10; i++) {
    const [a, b] = [curve[i], curve[i + 1]];
    out.push({
      t: "hull",
      p: [0, 0, 0],
      faces: prismX([[a, 0], [a, runY(a)], [b, runY(b)], [b, 0]], -8, 8, false, false), // prettier-ignore
      mat: Mat.Struct,
      topMat: Mat.Ramp,
      skin: "ramp",
    });
  }
  piece([[zn, 0], [zn, top(zn)], [n, top(n)], [n, 0]], T.len); // prettier-ignore
  piece([[s, 0], [s, top(s)], [T.head, T.y1], [T.head, 0]], T.len); // prettier-ignore
  for (let i = 0; i < LINING.length - 1; i++) {
    const [a, ya] = LINING[i],
      [b, yb] = LINING[i + 1];
    const za = T.z + a,
      zb = T.z + b;
    out.push({
      t: "hull",
      p: [0, 0, 0],
      faces: prismX([[za, ya], [zb, yb], [zb, top(zb)], [za, top(za)]], -T.len, T.len, true, true), // prettier-ignore
      mat: Mat.Trim,
      topMat: Mat.Ramp,
      skin: "portal",
    });
  }
  // the step from the in-run's side to the portal's, and from the portal's to the tower's, as a slant
  for (const sx of [-1, 1]) {
    const wedge = (P: P2[]): Prim => ({
      t: "hull",
      p: [0, 0, 0],
      faces: [
        P.map(([x, z]): P3 => [sx * x, 0, z]),
        P.map(([x, z]): P3 => [sx * x, top(z), z]),
        ...P.map(([x, z], i): P3[] => {
          const [x2, z2] = P[(i + 1) % P.length];
          return [
            [sx * x, 0, z],
            [sx * x2, 0, z2],
            [sx * x2, top(z2), z2],
            [sx * x, top(z), z],
          ];
        }),
      ],
      mat: Mat.Trim,
      topMat: Mat.Ramp,
      skin: "portal",
    });
    out.push(wedge([[8, -42.5], [8, zn], [T.len, zn]])); // prettier-ignore
    // (beside the tower the top is level; on the east it fills in to the access ramp)
    out.push({
      t: "poly",
      p: [0, 0, 0],
      pts:
        sx < 0
          ? [
              [-8, T.head],
              [-T.len, T.head],
              [-8, T.head - 4],
            ]
          : [
              [8, T.head],
              [T.len, T.head],
              [T.len, -74.5],
              [8, -74.5],
            ],
      h: sx < 0 ? T.y1 : T.y1 - 0.3,
      mat: Mat.Trim,
      topMat: Mat.Ramp,
      skin: "portal",
    });
  }
  // edge beams along the bare part of the run
  for (const sx of [-1, 1])
    out.push({
      t: "sweep",
      path: [[sx * 8, top(-42.5), -42.5], ...curve.map((z): P3 => [sx * 8, runY(z), z])],
      prof: rectProf(0.28, -0.7, 0.1, -sx * 0.14),
      shut: true,
      mat: Mat.Trim,
      deco: true,
      skin: "edge",
    });
  return [...out, ...lining()];
}

/** Lamps in the tunnel (x along it): one each side at the haunches, for data/lights.json. */
export const TUNNEL_LAMPS = [-8.4, -2.8, 2.8, 8.4];

function lining(): Prim[] {
  const T = TUNNEL;
  const out: Prim[] = [];
  const line: P2[] = [[-T.w, 0], ...LINING, [T.w, 0]];
  const mid: P2 = [0, 2.6];
  // steel ribs, 12 cm proud of the concrete
  for (const x of [-10.6, -5.6, 0, 5.6, 10.6])
    for (let i = 0; i < line.length - 1; i++) {
      const o = ([z, y]: P2, d: number): P3 => {
        const l = dm.hypot(z - mid[0], y === 0 ? 0 : y - mid[1]) || 1;
        return [x, y + (y === 0 ? 0 : ((y - mid[1]) / l) * d), T.z + z + ((z - mid[0]) / l) * d];
      };
      out.push(strut(o(line[i], 0.08), o(line[i + 1], 0.08), 0.4, { tint: OXIDE, deco: true }));
    }
  // the lamps: a trough at each haunch, a strip down the crown
  for (const s of [-1, 1])
    for (const x of TUNNEL_LAMPS)
      out.push(
        {
          t: "box",
          p: [x, 4.02, T.z + s * 5.9],
          s: [3.4, 0.34, 0.2],
          tilt: [s * 33, 0],
          mat: Mat.Rail,
          tint: STEEL,
          deco: true,
        },
        {
          t: "box",
          p: [x, 3.98, T.z + s * 5.8],
          s: [3.1, 0.2, 0.12],
          tilt: [s * 33, 0],
          mat: Mat.Glow,
          tint: GOLD,
          deco: true,
        },
      );
  for (const x of TUNNEL_LAMPS)
    out.push({ t: "box", p: [x, 6.14, T.z], s: [2.6, 0.08, 0.5], mat: Mat.Glow, tint: WHITE, deco: true });
  // the roadway, a hand's breadth of kerb at each wall
  out.push({
    t: "box",
    p: [0, 0.015, T.z],
    s: [T.len * 2 + 3, 0.03, 12.7],
    mat: Mat.Ramp,
    topMat: Mat.Ramp,
    deco: true,
  });
  // the portals: the bore's outline in light, a steel hood over it
  for (const sx of [-1, 1]) {
    const x = sx * (T.len + 0.06);
    for (let i = 0; i < line.length - 1; i++) {
      const k = 1.06;
      const q = ([z, y]: P2): P3 => [x, y === 0 ? 0 : 2.6 + (y - 2.6) * k, T.z + z * k];
      out.push(strut(q(line[i]), q(line[i + 1]), 0.24, { mat: Mat.Glow, tint: GOLD, deco: true }));
    }
    for (let i = 0; i < LINING.length - 1; i++) {
      const k = 1.17;
      const q = ([z, y]: P2): P3 => [sx * (T.len + 0.2), 2.6 + (y - 2.6) * (k + 0.03), T.z + z * k];
      out.push(strut(q(LINING[i]), q(LINING[i + 1]), 0.42, { tint: OXIDE, deco: true }));
    }
  }
  return named("tunnel", out);
}

/** THE GALLERY: the landing hill's head on two columns over the north bank's lane (z 18 to 31), 5.1 m clear. */
export const GALLERY = { z0: -1, z1: 31, y: 6, w: 8, th: 0.9 };
export function gallery(): Prim[] {
  const G = GALLERY;
  const u = G.y - G.th;
  const out: Prim[] = [
    {
      t: "box",
      p: [0, G.y - G.th / 2, (G.z0 + G.z1) / 2],
      s: [G.w * 2, G.th, G.z1 - G.z0],
      mat: Mat.Trim,
      topMat: Mat.Ramp,
      skin: "portal",
    },
    // the back wall's foot: a car that comes up from the river head-on is turned along the lane
    {
      t: "poly",
      p: [0, 0, 0],
      pts: [
        [-8, G.z1],
        [8, G.z1],
        [0, 28],
      ],
      h: 1.6,
      inset: 0.6,
      mat: Mat.Trim,
      skin: "deflector",
    },
  ];
  for (const s of [-1, 1]) {
    out.push({ t: "box", p: [s * 7.3, (u - 0.5) / 2, 18.3], s: [1.2, u + 0.5, 1.6], mat: Mat.Trim, skin: "portal" });
    // the raking struts that carry the overhang (from above a car's roof)
    out.push(strut([s * 7.3, 2.9, 17.8], [s * 7.3, u + 0.1, 5], 0.6, { tint: OXIDE, tag: "tunnel" }));
    out.push({
      t: "box",
      p: [s * (G.w + 0.05), u + 0.2, (G.z0 + G.z1) / 2],
      s: [0.12, 0.24, G.z1 - G.z0 - 1],
      mat: Mat.Glow,
      tint: GOLD,
      deco: true,
    });
    out.push({
      t: "box",
      p: [s * (G.w + 0.05), u / 2 - 0.1, G.z1 - 0.3],
      s: [0.12, u - 0.2, 0.24],
      mat: Mat.Glow,
      tint: GOLD,
      deco: true,
    });
    out.push({
      t: "box",
      p: [s * 7.96, u / 2 - 0.1, 18.3],
      s: [0.12, u - 0.2, 0.24],
      mat: Mat.Glow,
      tint: GOLD,
      deco: true,
    });
  }
  out.push({ t: "box", p: [0, u + 0.2, G.z0 - 0.05], s: [16, 0.24, 0.12], mat: Mat.Glow, tint: GOLD, deco: true });
  for (const x of [-6, 0, 6])
    out.push({
      t: "box",
      p: [x, u - 0.12, (G.z0 + G.z1) / 2],
      s: [0.45, 0.3, G.z1 - G.z0 - 0.3],
      mat: Mat.Rail,
      tint: OXIDE,
      deco: true,
    });
  for (const x of [-3, 3]) for (const z of [21, 27]) out.push(...soffit(x, u, z, "z"));
  return named("tunnel", out);
}
