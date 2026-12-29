// The Plaza's planting, as numbers (docs/handoff/plazagreen.md): where the lawns, the flower beds and the trees are. The
// sim takes the trunks from it (solid), the view everything else: src/view/lawn.ts paints the lawns and beds into the
// arena's own floor (flush: no geometry, no other surface: grass drives as the paving does), src/view/trees.ts draws the
// trees and the border plants. The deck's lawns are what its racing lines leave over: the lines are the paved paths
// (tools/plazalines.ts drives them), so a line that moves takes its path along.
import { Mat, type Prim } from "../arena.ts";
import { rect } from "./kit.ts";

/** Half width, south and north edge of the deck, and where its height is that of the ground's map. */
export const DECK = { hx: 45, z0: -40, z1: 40 };

export interface PlazaTree {
  x: number;
  y: number;
  z: number;
  /** Height, radius of the crown, height of the crown's foot over the ground. */
  h: number;
  r: number;
  foot: number;
  /** 0 plane, 1 maple, 2 oak, 3 linden (the four sprays of the leaf sheet). */
  kind: number;
  /** Radius of the trunk. */
  trunk: number;
  /** It stands in a planter: no bed of its own. */
  pot?: boolean;
}

const tree = (x: number, z: number, h: number, r: number, kind: number, o: Partial<PlazaTree> = {}): PlazaTree => ({
  x,
  y: 0,
  z,
  h,
  r,
  foot: 4.5,
  kind,
  trunk: 0.032 * h,
  ...o,
});

/** Trunks stand where no line passes: in the verge, at the noses of parked cars, in the panels at the deck's corners. */
export const PLAZA_TREES: PlazaTree[] = [
  // the verge at the foot of the walls: on the ribs, 14 m apart, a long planter in place of every third
  ...[-56, -42, -14, 14, 42, 56, 70, 84].map((x, i) => tree(x, 100.1, 10.6 + (i % 3) * 0.5, 4, 0)),
  ...[-42, -14, 14, 42].map((x, i) => tree(x, -100.1, 10.6 + (i % 3) * 0.5, 4, 0)),
  // (behind the south-west lot: between its bays, a lamp in place of one)
  ...[-90.5, -72.5, -54.5].map((x, i) => tree(x, -100.1, 10.4 + (i % 2) * 0.5, 3.9, 0)),
  ...[-76, -62, -48, -34, -20].map((z, i) => tree(-100.1, z, 10.2 + (i % 3) * 0.5, 3.9, 0)),
  ...[35, 49, 63, 77].map((z, i) => tree(100.1, z, 10.2 + (i % 3) * 0.5, 3.9, 0)),
  tree(100.1, -35, 10.2, 3.9, 0),
  // the medians at the heads of the parking rows: at the cars' noses, three bays apart (a lamp in
  // place of one, none where a wreck lies across)
  ...[50, 59, 86].map((x, i) => tree(x, 51.3, 9 + (i % 2) * 0.4, 3.3, 3)),
  ...[50, 68, 77].map((x, i) => tree(x, 84.1, 9 + (i % 2) * 0.4, 3.3, 3)),
  ...[-59, -68, -77].map((x, i) => tree(x, -65.2, 9 + (i % 2) * 0.4, 3.3, 3)),
  // the panels at the deck's corners: their crowns stand over its edge
  ...[-1, 1].flatMap((s) => [
    tree(s * 19, -47, 11.4, 4, 1, { foot: 6.2 }),
    tree(s * 33, -45, 11, 3.8, 1, { foot: 6.2 }),
    tree(s * 55, -38.5, 10.2, 3.6, 1, { foot: 5.4 }),
    tree(s * 20, 45.8, 10.4, 3.7, 1),
    tree(s * 31, 45.2, 10, 3.5, 1),
    tree(s * 52, 14.2, 9.4, 3.4, 1, { foot: 5.6 }),
  ]),
  // the grove by the tower's lobby
  tree(53, -94, 11, 4.1, 2),
  tree(54.5, -83.5, 10.4, 3.8, 2),
  // small ones in the court's two seat planters
  ...[-41.6, -34.4, 34.4, 41.6].map((x) => tree(x, 37.6, 6.4, 2.1, 1, { y: 3, foot: 3.6, trunk: 0.13, pot: true })),
];

/** The trunks as the cars meet them (drawn by src/view/trees.ts): up into the crown's foot. */
export function plazaTrunks(): Prim[] {
  return PLAZA_TREES.map((t): Prim => {
    const r = t.trunk * 1.12;
    const oct: [number, number][] = [
      [r, r * 0.41],
      [r * 0.41, r],
      [-r * 0.41, r],
      [-r, r * 0.41],
      [-r, -r * 0.41],
      [-r * 0.41, -r],
      [r * 0.41, -r],
      [r, -r * 0.41],
    ];
    return { t: "poly", p: [t.x, t.y, t.z], pts: oct, h: t.foot + 0.6, ghost: true, tag: "tree" };
  });
}

/** Benches in the strips under the wall trees, their backs to the wall: x, z, yaw. Drawn only: behind the trees' line. */
const BENCHES: [number, number, number][] = [
  [-49, 101.8, 180],
  [49, 101.8, 180],
  [63, 101.8, 180],
  [77, 101.8, 180],
  [-63.5, -101.8, 0],
  [-101.8, -41, 90],
  [-101.8, -55, 90],
  [-101.8, -69, 90],
  [101.8, 42, -90],
  [101.8, 56, -90],
  // along the walk through the grove, facing it
  [57.2, -98, 90],
  [57.2, -88.5, 90],
];
export function plazaBenches(place: (p: Prim[], x: number, y: number, z: number, yaw: number) => Prim[]): Prim[] {
  const slat = (y: number, z: number, h: number, d: number): Prim => ({
    t: "box",
    p: [0, y, z],
    s: [2.4, h, d],
    mat: Mat.Rail,
    deco: true,
    tag: "bench",
  });
  const leg = (x: number): Prim => ({
    t: "poly",
    p: [x, 0, 0],
    pts: rect(0.16, 0.62),
    h: 0.44,
    bevel: 0.02,
    mat: Mat.Trim,
    deco: true,
    tag: "bench",
  });
  const one = [
    leg(-0.85),
    leg(0.85),
    slat(0.48, 0.2, 0.06, 0.2),
    slat(0.48, -0.04, 0.06, 0.2),
    slat(0.78, -0.3, 0.3, 0.06),
  ];
  return BENCHES.flatMap(([x, z, yaw]) => place(one, x, 0, z, yaw));
}

// ── the map of the lawns ── distances in metres, positive inside

type Box = [x0: number, z0: number, x1: number, z1: number, round: number];
type Panel = [x: number, z: number][];
/** The rise of the deck's diagonals: the panels at its foot are cut along the same two directions. */
const SLANT = 35.5 / 90;
/** Where the planted verge ends (m from the middle; the wall is at 105). */
const VERGE = 97.7;
/** The parking rows (src/view/plazaDress.ts paints them): the first and the last line, the middle of the bays, which way
 * the cars' noses and the median lie. Rows stop where the lap of the ground floor sweeps past their ends. */
export interface BayRow {
  x0: number;
  x1: number;
  z: number;
  head: 1 | -1;
}
export const BAY = { w: 3, half: 2.7, median: 4.2 };
export const BAY_ROWS: BayRow[] = [
  { x0: 45.5, x1: 90.5, z: 55, head: -1 },
  { x0: 45.5, x1: 78.5, z: 81, head: 1 },
  // (backs onto the verge)
  { x0: -96.5, x1: -54.5, z: -95, head: -1 },
  { x0: -78.5, x1: -54.5, z: -69, head: 1 },
];
const mirror = (p: Panel): Panel[] => [p, p.map(([x, z]) => [-x, z])];
/** The ground's planting, in few pieces, each with something real on its sides. */
const PANELS: Panel[] = [
  // the verge at the foot of the walls: from the car park right round to the dock; from the tower to the stair tower,
  // the lot's end island grown out of it
  [
    [-60.4, 104.4],
    [104.4, 104.4],
    [104.4, 25.5],
    [VERGE, 25.5],
    [VERGE, 85.5],
    [85.5, VERGE],
    [-60.4, VERGE],
  ],
  [
    [64.2, -104.4],
    [-104.4, -104.4],
    [-104.4, 38.6],
    [-VERGE, 38.6],
    [-VERGE, -VERGE],
    [-54.5, -VERGE],
    [-54.5, -92.3],
    [-51.5, -92.3],
    [-51.5, -VERGE],
    [42, -VERGE],
    // (the grove in the corner by the tower, cut back well clear of the lap)
    [58, -77.5],
    [61.9, -76],
    [64.2, -76],
  ],
  [
    [104.4, -21.5],
    [104.4, -50],
    [VERGE, -50],
    [VERGE, -21.5],
  ],
  // the medians along the rows' heads, an island at the end by the way in
  [
    [42.5, 57.7],
    [45.5, 57.7],
    [45.5, 52.3],
    [90.5, 52.3],
    [90.5, 52.3 - BAY.median],
    [42.5, 52.3 - BAY.median],
  ],
  [
    [42.5, 78.3],
    [45.5, 78.3],
    [45.5, 83.7],
    [78.5, 83.7],
    [78.5, 83.7 + BAY.median],
    [42.5, 83.7 + BAY.median],
  ],
  [
    [-51.5, -71.7],
    [-54.5, -71.7],
    [-54.5, -66.3],
    [-78.5, -66.3],
    [-78.5, -66.3 + BAY.median],
    [-51.5, -66.3 + BAY.median],
  ],
  // the deck's four corners: from ramp to ramp along its walls, the outer edge along its diagonals
  ...mirror([
    [-11.4, -41],
    [-46, -41],
    [-46, -34.4],
    [-67, -34.4],
    [-11.4, -34.4 - 55.6 * SLANT],
  ]),
  ...mirror([
    [-11.4, 41],
    [-46, 41],
    [-46, 41.6],
    [-28, 48.7],
    [-11.4, 48.7],
  ]),
  // and its sides: between the lanes' ramps and the road through the tunnel
  ...mirror([
    [-46, 9.4],
    [-46, 18.8],
    [-64, 18.8],
    [-64 + 9.4 * SLANT, 9.4],
  ]),
];
/** The walk through the grove: x0, z0, x1, z1, half width. */
const PATHS: [number, number, number, number, number][] = [[60, -97, 60, -40, 1.9]];
/** The deck's racing lines (tools/plazalines.ts) and how much paving each keeps to either side. */
const LINES: [number, number, number, number, number][] = [
  [0, -60, 0, 60, 8.6],
  [-60, -22, 60, -22, 9.4],
  [-60, 30, 60, 30, 9.6],
  [-45, -13.5, 45, 22, 5],
  [-45, 22, 45, -13.5, 5],
];
/** The fountain and the armillary: middle, the radius they stand on, the flower ring round them. */
const POSTS: [number, number, number, number][] = [
  [-30, 2.5, 5.5, 7],
  [30, 2.5, 3.1, 5],
];

const boxAt = ([x0, z0, x1, z1, r]: Box, x: number, z: number): number => {
  const dx = Math.abs(x - (x0 + x1) / 2) - (x1 - x0) / 2 + r,
    dz = Math.abs(z - (z0 + z1) / 2) - (z1 - z0) / 2 + r;
  const ox = Math.max(dx, 0),
    oz = Math.max(dz, 0);
  return r - Math.sqrt(ox * ox + oz * oz) - Math.min(Math.max(dx, dz), 0);
};
/** From (x, z) to a segment. */
const segDist = (ax: number, az: number, bx: number, bz: number, x: number, z: number): number => {
  const ux = bx - ax,
    uz = bz - az;
  const t = Math.min(1, Math.max(0, ((x - ax) * ux + (z - az) * uz) / (ux * ux + uz * uz)));
  const dx = x - ax - ux * t,
    dz = z - az - uz * t;
  return Math.sqrt(dx * dx + dz * dz);
};
const segAt = (s: readonly number[], x: number, z: number): number => segDist(s[0], s[1], s[2], s[3], x, z);
/** Inside a panel (any simple outline), to its nearest edge. */
const panelAt = (p: Panel, x: number, z: number): number => {
  let d = Infinity,
    inside = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    const [ax, az] = p[i],
      [bx, bz] = p[j];
    d = Math.min(d, segDist(ax, az, bx, bz, x, z));
    if (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax) inside = !inside;
  }
  return inside ? d : -d;
};
const onDeck = (x: number, z: number) => Math.abs(x) < DECK.hx && z > DECK.z0 && z < DECK.z1;

/** How far inside a lawn (m) a place is: on the deck inside its outline, on the ground elsewhere. */
export function lawnAt(x: number, z: number): number {
  if (onDeck(x, z)) {
    let d = boxAt([-DECK.hx + 1.3, DECK.z0 + 1.3, DECK.hx - 1.3, DECK.z1 - 1.3, 1], x, z);
    for (const l of LINES) d = Math.min(d, segAt(l, x, z) - l[4]);
    return d;
  }
  let d = -99;
  for (const p of PANELS) d = Math.max(d, panelAt(p, x, z));
  for (const p of PATHS) d = Math.min(d, segAt(p, x, z) - p[4]);
  return d;
}
/** How far inside a flower bed: round the two landmarks, at the foot of the walls, round the garden trees. */
export function bedAt(x: number, z: number): number {
  if (onDeck(x, z)) {
    let d = -99;
    for (const [px, pz, r0, r1] of POSTS) {
      const r = Math.sqrt((x - px) ** 2 + (z - pz) ** 2);
      d = Math.max(d, Math.min(r - r0 + 0.4, r1 - r));
    }
    return d;
  }
  let d = Math.max(Math.abs(x), Math.abs(z)) - 102.4;
  for (const t of PLAZA_TREES)
    if (!t.y && Math.max(Math.abs(t.x), Math.abs(t.z)) < 95)
      d = Math.max(d, 1.25 - Math.sqrt((x - t.x) ** 2 + (z - t.z) ** 2));
  return Math.min(d, lawnAt(x, z) - 0.25);
}
/** How worn the grass is (0..1): beside the lines and paths, where cars run wide. */
export function wearAt(x: number, z: number): number {
  const near = (d: number, w: number) => Math.max(0, 1 - Math.max(0, d) / w);
  let k = 0;
  if (onDeck(x, z)) {
    for (const l of LINES) k = Math.max(k, near(segAt(l, x, z) - l[4], 1.5) * 0.7);
    // (the loop turns round the landmarks: tools/plazalines.ts)
    const r = Math.sqrt((Math.abs(x) - 14.5) ** 2 + (z - 4) ** 2);
    if (Math.abs(x) > 14.5) k = Math.max(k, near(Math.abs(r - 26) - 0.8, 2) * 0.85);
  } else for (const p of PATHS) k = Math.max(k, near(segAt(p, x, z) - p[4], 1.6) * 0.8);
  return k;
}
/** Whether there is grass or a bed under a wheel at (x, y, z). */
export const onGrass = (x: number, y: number, z: number): boolean =>
  (onDeck(x, z) ? y > 2.5 && y < 5.4 : y < 0.4) && lawnAt(x, z) > 0;
