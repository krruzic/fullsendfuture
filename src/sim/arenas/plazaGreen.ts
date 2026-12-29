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
/** (A side that lies on a wall is `WALLS`: no kerb there but a strip of paving at its foot.) */
const PANELS: Panel[] = [
  // the verge at the foot of the walls: from the car park right round to the dock; from the tower to the stair tower,
  // the lot's end island grown out of it
  [
    [-60.4, 105],
    [105, 105],
    [105, 25.5],
    [VERGE, 25.5],
    [VERGE, 85.5],
    [85.5, VERGE],
    [-60.4, VERGE],
  ],
  [
    [65, -105],
    [-105, -105],
    [-105, 38.6],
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
    [65, -76],
  ],
  [
    [105, -21.5],
    [105, -50],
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
    [-10.5, -40.3],
    [-45.3, -40.3],
    [-45.3, -33.4],
    [-67, -33.4],
    [-10.5, -33.4 - 56.5 * SLANT],
  ]),
  ...mirror([
    [-10.5, 40.3],
    [-46.6, 40.3],
    [-46.6, 41.4],
    [-28, 48.7],
    [-10.5, 48.7],
  ]),
  // and its sides: between the lanes' ramps and the road through the tunnel
  ...mirror([
    [-45.3, 9.4],
    [-45.3, 19.6],
    [-64, 19.6],
    [-64 + 10.2 * SLANT, 9.4],
  ]),
];
/** The walk through the grove: x0, z0, x1, z1, half width. */
const PATHS: [number, number, number, number, number][] = [[60, -106, 60, -70, 1.9]];
/** The deck's racing lines (tools/plazalines.ts) and how much paving each keeps to either side. */
const LINES: [number, number, number, number, number][] = [
  [0, -60, 0, 60, 8.6],
  [-60, -22, 60, -22, 9.4],
  [-60, 30, 60, 30, 9.6],
  [-45, -13.5, 45, 22, 5],
  [-45, 22, 45, -13.5, 5],
];
/** The fountain (-x) and the armillary (+x) stand on the axis of their panels, half way between the diagonals. Round each,
 * the same: a paved ring from `inner` (the basin; the edge of the armillary's flower bed) to `outer`, the lawn cut back to
 * it, flowers along the lawn's side of it. The ring reaches over the diagonals' paving a little: a round place on the way. */
export const PLAZA_POST = { x: 31, z: 4.25, inner: 5.5, outer: 7.7 };
const BED = { from: 0.3, to: 1.5 };

/** One side of the lawns' outline, the lawn on its left: a line from a to b (its kerb stones are counted from a), or a
 * circle round a with the lawn outside (`ring` 1) or inside (2). */
export interface LawnEdge {
  a: [number, number];
  b: [number, number];
  ring: 0 | 1 | 2;
  /** The radius of a ring. */
  r: number;
  /** It lies at the foot of a wall. */
  wall: boolean;
  /** The sides before and after it, and whether the lawn turns inward there (the corner is the paving's). */
  prev: number;
  next: number;
  reflex: boolean;
}
const line = (ax: number, az: number, bx: number, bz: number, o: Partial<LawnEdge> = {}): LawnEdge => ({
  a: [ax, az],
  b: [bx, bz],
  ring: 0,
  r: 0,
  wall: false,
  prev: 255,
  next: 255,
  reflex: false,
  ...o,
});
const ring = (x: number, z: number, r: number, kind: 1 | 2): LawnEdge => ({ ...line(x, z, x, z), ring: kind, r });

/** Every side, by number: the map (src/view/lawn.ts) says which is nearest, the shader draws the kerb along it. */
export const LAWN_EDGES: LawnEdge[] = [];
const add = (e: LawnEdge): number => LAWN_EDGES.push(e) - 1;
/** Both sides of a strip of paving `half` wide to either side of a line: the lawn is out beyond them. Counted from the
 * strip's middle, so that the two halves of the deck mirror each other. */
const strip = ([x0, z0, x1, z1, half]: readonly number[]): [number, number] => {
  const l = Math.sqrt((x1 - x0) ** 2 + (z1 - z0) ** 2),
    ux = (x1 - x0) / l,
    uz = (z1 - z0) / l,
    mx = (x0 + x1) / 2,
    mz = (z0 + z1) / 2;
  const side = (s: number): number =>
    add(line(mx - uz * half * s, mz + ux * half * s, mx - uz * half * s + ux * s, mz + ux * half * s + uz * s));
  return [side(1), side(-1)];
};
const RIM = 1.3;
const DECK_WAYS = LINES.map(strip);
const DECK_SIDES = [
  add(line(0, DECK.z0 + RIM, 1, DECK.z0 + RIM)),
  add(line(0, DECK.z1 - RIM, -1, DECK.z1 - RIM)),
  add(line(DECK.hx - RIM, 0, DECK.hx - RIM, 1)),
  add(line(RIM - DECK.hx, 0, RIM - DECK.hx, -1)),
  ...[-1, 1].map((s) => add(ring(s * PLAZA_POST.x, PLAZA_POST.z, PLAZA_POST.outer, 1))),
];
/** The armillary's bed: planted right up to its plinth. */
const DRUM = add(ring(PLAZA_POST.x, PLAZA_POST.z, PLAZA_POST.inner, 2));
/** Whether a side lies on a wall: the arena's, the tower's, the deck's own and its ramps'. */
const walled = ([ax, az]: [number, number], [bx, bz]: [number, number]): boolean =>
  (ax === bx && [105, 65, 45.3, 10.5].includes(Math.abs(ax))) ||
  (az === bz && [105, 40.3, 33.4, 19.6].includes(Math.abs(az)));
const PANEL_SIDES = PANELS.map((p) => {
  let area = 0;
  p.forEach(([x, z], i) => {
    const [nx, nz] = p[(i + 1) % p.length];
    area += x * nz - nx * z;
  });
  const q = area > 0 ? p : p.slice().reverse(),
    first = LAWN_EDGES.length;
  return q.map((a, i) => {
    const b = q[(i + 1) % q.length],
      c = q[(i + 2) % q.length];
    const turn = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
    return add(
      line(...a, ...b, {
        wall: walled(a, b),
        prev: first + ((i + q.length - 1) % q.length),
        next: first + ((i + 1) % q.length),
        reflex: turn < 0,
      }),
    );
  });
});
const PATH_WAYS = PATHS.map(strip);
if (LAWN_EDGES.length > 200) throw new Error("more lawn edges than the map has numbers for");

/** From (x, z) to a segment. */
const segDist = (ax: number, az: number, bx: number, bz: number, x: number, z: number): number => {
  const ux = bx - ax,
    uz = bz - az;
  const t = Math.min(1, Math.max(0, ((x - ax) * ux + (z - az) * uz) / (ux * ux + uz * uz)));
  const dx = x - ax - ux * t,
    dz = z - az - uz * t;
  return Math.sqrt(dx * dx + dz * dz);
};
/** How far on the lawn's side of an edge (a line: of all of it, past its ends too). */
const sideOf = (e: LawnEdge, x: number, z: number): number => {
  const dx = x - e.a[0],
    dz = z - e.a[1];
  if (e.ring) return (Math.sqrt(dx * dx + dz * dz) - e.r) * (e.ring === 1 ? 1 : -1);
  const ux = e.b[0] - e.a[0],
    uz = e.b[1] - e.a[1];
  return (ux * dz - uz * dx) / Math.sqrt(ux * ux + uz * uz);
};
const onDeck = (x: number, z: number) => Math.abs(x) < DECK.hx && z > DECK.z0 && z < DECK.z1;

/** The edge lawnAt() measured to last. */
let nearest = 255;
/** How far inside a lawn (m) a place is: on the deck inside its outline, on the ground elsewhere. */
export function lawnAt(x: number, z: number): number {
  let d = Infinity;
  const least = (sides: number[]) => {
    for (const i of sides) {
      const k = sideOf(LAWN_EDGES[i], x, z);
      if (k < d) ((d = k), (nearest = i));
    }
  };
  // (beyond one side of a strip or the other)
  const off = (ways: [number, number][]) => {
    for (const [i, j] of ways) least([sideOf(LAWN_EDGES[i], x, z) > sideOf(LAWN_EDGES[j], x, z) ? i : j]);
  };
  if (onDeck(x, z)) {
    off(DECK_WAYS);
    least(DECK_SIDES);
    const drum = sideOf(LAWN_EDGES[DRUM], x, z);
    if (drum > d) ((d = drum), (nearest = DRUM));
    return d;
  }
  d = -99;
  PANELS.forEach((p, k) => {
    let e = Infinity,
      at = 255,
      inside = false;
    for (const i of PANEL_SIDES[k]) {
      const { a, b } = LAWN_EDGES[i];
      const s = segDist(a[0], a[1], b[0], b[1], x, z);
      if (s < e) ((e = s), (at = i));
      if (a[1] > z !== b[1] > z && x < ((b[0] - a[0]) * (z - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside;
    }
    if (!inside) e = -e;
    if (e > d) ((d = e), (nearest = at));
  });
  PATHS.forEach((p, i) => z > p[1] && z < p[3] && off([PATH_WAYS[i]]));
  return d;
}
/** Which side of the outline is nearest (255: none). */
export function lawnEdgeAt(x: number, z: number): number {
  lawnAt(x, z);
  return nearest;
}
/** How far inside a flower bed: round the two landmarks, at the foot of the walls, round the garden trees. */
export function bedAt(x: number, z: number): number {
  const lawn = lawnAt(x, z);
  if (onDeck(x, z)) {
    const r = Math.sqrt((Math.abs(x) - PLAZA_POST.x) ** 2 + (z - PLAZA_POST.z) ** 2);
    // (all of the armillary's drum)
    if (r < PLAZA_POST.inner) return lawn;
    return Math.min(r - PLAZA_POST.outer - BED.from, PLAZA_POST.outer + BED.to - r, lawn - 0.25);
  }
  let d = Math.max(Math.abs(x), Math.abs(z)) - 102.4;
  for (const t of PLAZA_TREES)
    if (!t.y && Math.max(Math.abs(t.x), Math.abs(t.z)) < 95)
      d = Math.max(d, 1.25 - Math.sqrt((x - t.x) ** 2 + (z - t.z) ** 2));
  return Math.min(d, lawn - 0.25);
}
/** Whether there is grass or a bed under a wheel at (x, y, z). */
export const onGrass = (x: number, y: number, z: number): boolean =>
  (onDeck(x, z) ? y > 2.5 && y < 5.4 : y < 0.4) && lawnAt(x, z) > 0;
