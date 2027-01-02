// 3. TUNDRA: THE LODGE, a grand ski hotel the snow has half buried. Its roof comes down to the ground on both long sides, so you
// drive up one and fly off the ridge down the other; its hall is open at both gables and both porches, so you drive through it
// under the people overhead; and round it goes the village. Over, through or round: three ways to everywhere, crossing in the
// middle. The ridge has a broken skylight with an item over it: jump it, or fall into the hall.
import * as dm from "../dmath.ts";
import { Mat, type ArenaDef, type Prim } from "../arena.ts";
import { BOOST_RAMP, boostRamp, type P2, type P3 } from "./kit.ts";
import { lodgeDress, type LodgePane, type LodgeWindow } from "./lodgeDress.ts";
import { snowPine } from "./tundraDeco.ts";
import { yardWalls } from "./lodgeYard.ts";
import { fuelTank, sledge, snowcat } from "./tundraYard.ts";
import { Surface } from "../collide.ts";
import { SLIDE, SLIDE_GAP, slideEnd, type SlideDef } from "../slide.ts";
import {
  at,
  bank,
  block,
  box,
  ease,
  ground,
  groundLines,
  meshed,
  put,
  SNOW,
  spawn,
  strip,
  top,
  TIMBER,
} from "./planKit.ts";

export const HE = 100,
  HN = 94;
/** The house: half its length, the eave's line, half a porch; the roof from the ridge down (n, y). */
const E = 36,
  EAVE = 19,
  PORCH = 10;
export const ROOF: P2[] = [
  [3, 12.4],
  [10, 11.1],
  [EAVE, 8.4],
  [31, 4.75],
  // (one curve from the roof's pitch into the flat: no crease for a wheel or for the light)
  ...[1, 2, 3, 4, 5, 6, 7, 8].map((i): P2 => {
    const t = i / 8,
      u = 1 - t;
    return [31 + 24 * t, 4.75 * u * u * (1 + 2 * t) - 24 * 0.304 * t * u * u];
  }),
];
const roofAt = (n: number): number => {
  const a = Math.abs(n);
  if (a <= ROOF[0][0]) return ROOF[0][1];
  const i = ROOF.findIndex((p) => p[0] >= a);
  if (i < 0) return 0;
  const [p, q] = [ROOF[i - 1], ROOF[i]];
  return p[1] + ((q[1] - p[1]) * (a - p[0])) / (q[0] - p[0]);
};
/** The skylight (e, and n either side of the ridge). */
const SKY = { e0: 14, e1: 28, n: 5 };
/** How deep the niches in the hall's long walls are. */
export const NICHE = 1.35;
const DECK = { e: -86, n: 20, h: 6, run: 26 };
/** The deck and its ramps along the west wall, as high as they are at n. */
const deckAt = (n: number): number => {
  const u = Math.min(1, Math.max(0, 1 - (Math.abs(n) - DECK.n) / DECK.run));
  return DECK.h * u * u * (3 - 2 * u);
};
/** What stands out of the roof: a tower astride the ridge round the great chimney; an upper storey over the south porch under a gable of its
 * own, its roof run back into the big one; and four dormers out of the long slopes: a wall with windows to whoever comes up,
 * a ramp to whoever comes down. */
export const TOWER = { e0: -12.4, e1: -3.6, n: 4.1, y0: 11, y1: 18.4, top: 24 };
export const GABLE = { w: 11.4, n: 20.3, y: 12.5, k: 0.385 };
export const DORMER = { e: 23, w: 9.2, n0: 20.6, n1: 37.4, y: 8.75, k: 0.34 };
/** Shakes show down to here on the long slopes; from there on the house is under the snow. */
const SHAKES = 41;

/** Half the width of the chute the avalanche comes down: no wall there, the mountain goes on. */
export const CHUTE = 44;
/** The ground: a slope up to the north edge and into the mountain's foot, the car park's dip along the south wall, ploughed banks in
 * the corners. */
export function land(e: number, n: number): number {
  const base = 3 * ease(n, 56, 74) - 3 * ease(-n, 58, 74);
  const up = Math.max(0, n - 74);
  const foot = 0.0225 * up * up * (1 - ease(Math.abs(e), CHUTE - 4, CHUTE + 10));
  const R = 32,
    ce = Math.abs(e) - (HE - R),
    cn = Math.abs(n) - (HN - R);
  const r = ce > 0 && cn > 0 ? dm.hypot(ce, cn) : 0;
  return base + foot + 6 * bank((r - 19) / 16) * ease(Math.min(ce, cn), 0, 15);
}

export const LODGE_SLIDE: SlideDef = {
  half: 46,
  z0: HN,
  z1: 44,
  round: 14,
  gap: PORCH,
  zGap: 11,
  from: 150,
  deep: 8.9,
  low: 3.7,
};

/** The mountain over the north edge (drawn only: src/view/env/tundra.ts; the avalanche runs down it): an apron where slides have
 * always run out, a gully between two buttresses, over it an open bowl at 45 degrees where the wind lays the snow, and a ridge with a
 * cornice along it whose arms reach round the bowl. `k`: how much of it there is at e (it ends in the valley's hills). */
export const crest = (e: number): number =>
  207 + 8 * dm.sin(e * 0.031 + 0.8) + 4 * dm.sin(e * 0.083) - 62 * ease(Math.abs(e), 52, 165);
export function mountain(e: number, n: number): { y: number; k: number } {
  const d = Math.max(0, n - HN),
    a = Math.abs(e);
  const c = crest(e);
  // (up the middle: 24 degrees, 39, 46, the cornice; the arms climb as high in less)
  const u = (Math.min(d, c) * 207) / c;
  const mid = 0.46 * Math.min(u, 34) + 0.81 * Math.min(96, Math.max(0, u - 34)) + 1.04 * Math.max(0, u - 130);
  const high = 1 - 0.3 * ease(a, 120, 310) + 0.07 * dm.sin(e * 0.024 + 2) * ease(a, 30, 90);
  const lip = 7 * ease(d, c - 7, c) - 0.34 * Math.max(0, d - c);
  const gully = 33 + 14 * (1 - ease(d, 0, 50)) + 26 * ease(d, 110, 170);
  const side = 25 * ease(a, gully, gully + 26) * ease(d, 6, 62) * (1 - 0.75 * ease(u, 150, 205));
  const fan = d < 60 ? 1.1 * dm.sin(e * 0.21 + 1.4 * dm.sin(d * 0.16)) * ease(d, 4, 16) * (1 - ease(d, 34, 60)) : 0;
  return { y: land(Math.min(a, CHUTE), HN) + mid * high + lip + side + fan, k: 1 - ease(a, 150, 330) };
}
/** What the avalanche runs on. */
export const slideGround = (e: number, n: number): number => {
  if (n > HN) return mountain(e, n).y;
  const a = Math.abs(e);
  return Math.max(land(e, n), a > PORCH && a < E ? roofAt(n) : 0);
};

/** What the avalanche leaves, at its full height: a field of heaped snow over the forecourt, and the north porch filled to the line of
 * the roof, so that for a while the road goes on up over it on to the ridge. */
export function mound(e: number, n: number): number {
  const a = Math.abs(e);
  const roof = a > PORCH && a < E ? roofAt(n) : 0;
  const base = Math.max(land(e, n), roof);
  const edge = slideEnd({ ...LODGE_SLIDE, gap: 0 }, e);
  const lump = 0.3 * dm.sin(e * 0.31 + 1.3 * dm.sin(n * 0.21)) + 0.25 * dm.sin(n * 0.37 + e * 0.12);
  const on = ease(n, edge - 1, edge + 15) * (1 - dm.pow(Math.min(1, a / 47), 3));
  const far = 1 - 0.6 * ease(n, 74, 90);
  const field = base - 0.9 * (1 - ease(on, 0, 0.25)) + on * (2.7 * far + lump);
  // (where none of it lies, well under the gable's corner: a slope from the roof to the ground there stuck out of the wall)
  return field - (Math.abs(a - E) < 3.2 ? 2.5 * (1 - ease(on, 0, 0.06)) : 0);
}
function moundPrims(): Prim[] {
  const snow = { surf: Surface.Deep, mat: Mat.Trim, tag: "slide" };
  const grid = (es: number[], ns: number[], h: (e: number, n: number) => number, mover: string): Prim => ({
    t: "patch",
    p: [0, 0, 0],
    rows: ns.map((n) => es.map((e) => at(n < EAVE - 0.4 ? e * (1 + 0.4 * ease(EAVE - n, 0, 6)) : e, h(e, n), n))), // prettier-ignore
    ...snow,
    mover,
  });
  const range = (a: number, b: number, k: number) => Array.from({ length: k + 1 }, (_, i) => a + ((b - a) * i) / k);
  // in the porch, and out of it into the hall: a tongue that stops short of the hearth, spreads and runs out to either side
  const tongue = (e: number, n: number) => {
    if (n > EAVE) return roofAt(n) + (n > 56 ? -1.2 : 0.07);
    if (EAVE - n < 0.4) return 6.8;
    return -0.4 + 7 * (1 - ease(EAVE - n, 0, 8.2)) * (1 - ease(Math.abs(e) / PORCH, 0.45, 1));
  };
  return [
    grid(
      range(PORCH, -PORCH, 10),
      [10.6, 12, 13.5, 15, 16.5, 18, 18.9, 19.1, ...range(22, 55, 11), 58],
      tongue,
      SLIDE_GAP,
    ),
    grid(range(47, -47, 32), range(42.5, HN, 18), mound, SLIDE),
  ];
}

/** The yard's wall; in the north it leaves the chute open. (What is drawn of it: lodgeYard.ts, lodgeDress.ts.) */
function walls(): Prim[] {
  const look = { mat: Mat.Wall, topMat: Mat.Trim, skin: "larch" },
    foot = { mat: Mat.Wall, topMat: Mat.Trim, skin: "foot" };
  const c = CHUTE + 8;
  const out = [
    box(-HE - 4, HE + 4, -4, 10, -HN - 4, -HN, look),
    box(-HE - 4, -HE, -1, 10, -HN, HN + 4, look),
    box(HE, HE + 4, -1, 10, -HN, HN + 4, look),
    box(-HE, -c, -1, 13, HN, HN + 4, look),
    box(c, HE, -1, 13, HN, HN + 4, look),
  ];
  const plinth: Prim[] = [
    box(-HE, HE, -4, -1.8, -HN, -HN + 0.24, foot),
    box(-HE, -HE + 0.24, -1, 1.2, -HN, HN, foot),
    box(HE - 0.24, HE, -1, 1.2, -HN, HN, foot),
    box(-HE, -c, 1, 4.2, HN - 0.24, HN, foot),
    box(c, HE, 1, 4.2, HN - 0.24, HN, foot),
  ];
  // (drawn: a face and a top)
  const skin: Prim[] = [
    box(-HE, HE, -4, 10, -HN - 0.3, -HN, look),
    box(-HE - 0.3, -HE, -1, 10, -HN, HN, look),
    box(HE, HE + 0.3, -1, 10, -HN, HN, look),
    box(-HE, -c, -1, 13, HN, HN + 0.3, look),
    box(c, HE, -1, 13, HN, HN + 0.3, look),
    box(-c, -c + 0.01, -1, 13, HN, HN + 4, look),
    box(c - 0.01, c, -1, 13, HN, HN + 4, look),
    box(-HE - 4, HE + 4, 9.8, 10, -HN - 4, -HN - 0.3, look),
    box(-HE - 4, -HE - 0.3, 9.8, 10, -HN, HN + 4, look),
    box(HE + 0.3, HE + 4, 9.8, 10, -HN, HN + 4, look),
    box(-HE, -c, 12.8, 13, HN + 0.3, HN + 4, look),
    box(c, HE, 12.8, 13, HN + 0.3, HN + 4, look),
  ];
  return [
    ...out.map((p): Prim => ({ ...p, ghost: true })),
    ...[...skin, ...plinth].map((p): Prim => ({ ...p, deco: true })),
    ...yardWalls(HE, HN, wallGround),
  ];
}

/** The flat middle of the ground, whose mesh is wider there. */
const FLAT: [number, number, number] = [39, 54, 6];
const drawn = meshed(land, groundLines(-HE, HE, 3, FLAT[0], FLAT[2]), groundLines(-HN, HN, 3, FLAT[1], FLAT[2]));
/** The ground at the wall's foot, the deck and its ramps with it (x, z of the world). */
export const wallGround = (x: number, z: number): number =>
  Math.max(drawn(-x, z), x > -DECK.e && Math.abs(z) < DECK.n + DECK.run ? deckAt(z) : -99);

/** Its windows, for the view (src/view/lodgeView.ts); there once the arena is built. */
export const LODGE_OPENINGS: { windows: LodgeWindow[]; panes: LodgePane[] } = { windows: [], panes: [] };

/** An upright outline (e, y) drawn out along n. */
function prismN(pts: P2[], n0: number, n1: number, look: object = {}): Prim {
  const A = pts.map(([e, y]): P3 => at(e, y, n0)),
    B = pts.map(([e, y]): P3 => at(e, y, n1));
  const N = pts.length;
  return { t: "hull", p: [0, 0, 0], faces: [A, B, ...A.map((_, i): P3[] => [A[i], A[(i + 1) % N], B[(i + 1) % N], B[i]])], ...look } as Prim; // prettier-ignore
}

/** The boost ramp as the lodge's people built it: the strip and its arrows stay (every arena's drivers know them), between two
 * trunks on a crib of logs, and the piste's snow shovelled up against both sides, its back and its foot. */
function bedded(kit: Prim[]): Prim[] {
  const B = BOOST_RAMP,
    a = (B.angle * Math.PI) / 180,
    d = B.len * dm.cos(a),
    h = B.len * dm.sin(a),
    hw = B.w / 2,
    z0 = -d / 2,
    z1 = d / 2;
  const log = { mat: Mat.Struct, topMat: Mat.Struct, skin: "tiein", tag: "boost ramp", deco: true };
  // (what throws the cars is the kit's wedge with its bowed back; what is drawn of it: the planks, and boards down the sides and behind)
  const out: Prim[] = kit.filter((p) => !p.deco).map((p) => (p.t === "hull" ? ({ ...p, ghost: true } as Prim) : p));
  {
    const [A, C] = [-1, 1].map((s): P3[] => [[s * hw, 0, z0], [s * hw, h, z1], [s * hw, 0, z1]]); // prettier-ignore
    out.push({ t: "hull", p: [0, 0, 0], faces: [A, C, ...[0, 1, 2].map((k): P3[] => [A[k], A[(k + 1) % 3], C[(k + 1) % 3], C[k]])], mat: Mat.Struct, topMat: Mat.Boost, skin: "crib", tag: "boost ramp", deco: true } as Prim); // prettier-ignore
  }
  for (const s of [-1, 1]) {
    // (a trunk along the edge; a stake at its head with a lamp on it)
    out.push({ t: "box", p: [s * (hw + 0.14), h / 2 + 0.02, 0], s: [0.3, 0.34, B.len + 0.4], tilt: [-B.angle, 0], dry: true, ...log } as Prim); // prettier-ignore
    for (const t of [0.34, 0.68, 0.99]) out.push({ t: "box", p: [s * (hw + 0.34), (h * t) / 2 + 0.1, z0 + d * t], s: [0.2, h * t + 0.5, 0.2], dry: true, ...log, skin: "upright" } as Prim); // prettier-ignore
    out.push({ t: "cyl", p: [s * (hw + 0.34), h + 0.36, z1 - 0.1], r: 0.11, h: 0.22, seg: 8, mat: Mat.Glow, tint: "#ffb060", tag: "boost ramp", deco: true } as Prim); // prettier-ignore
  }
  // the strip at its foot is let into the piste: a lip of snow along both sides and across the end
  for (const s of [-1, 1]) {
    const zs = [-B.apron - 0.35, -B.apron + 0.3, -B.apron * 0.5, -0.4, 0.3];
    const lip = (k: number, o: number, y: number): P3[] => zs.map((q, i) => [s * (hw - 0.22 + o + 0.06 * dm.sin(i * 2.3 + s)), y * (0.8 + 0.3 * dm.sin(i * 1.7 + s * 2)) - (k > 2 ? 0.06 : 0), z0 + q]); // prettier-ignore
    out.push({ t: "patch", p: [0, 0, 0], rows: [lip(0, 0, 0.062), lip(1, 0.16, 0.15), lip(2, 0.5, 0.12), lip(3, 1.5, 0)], mat: Mat.Trim, skin: "drift", tag: "boost ramp", deco: true } as Prim); // prettier-ignore
  }
  // one bank of snow from its foot up one side, round its back and down the other (u along that way, n out of it)
  const way: { p: P2; n: P2; y: number }[] = [];
  const sideAt = [-0.2, -0.05, 0.1, 0.25, 0.4, 0.55, 0.7, 0.85, 0.97];
  const high = (t: number) => Math.max(0.02, dm.pow(Math.min(1, Math.max(0, t)), 0.8) * h * 0.56);
  for (const t of sideAt) way.push({ p: [-hw - 0.3, z0 + d * t], n: [-1, 0], y: high(t) });
  for (let k = 1; k < 12; k++) {
    const a = (k / 12) * Math.PI;
    // (round the back in half an ellipse; the heap leans on the crib a little under the lip)
    way.push({ p: [-(hw + 0.3) * dm.cos(a), z1 - 0.1 + 0.35 * dm.sin(a)], n: [-dm.cos(a), dm.sin(a)], y: high(1) * (1 + 0.06 * dm.sin(a)) }); // prettier-ignore
  }
  for (const t of [...sideAt].reverse()) way.push({ p: [hw + 0.3, z0 + d * t], n: [1, 0], y: high(t) });
  const N = way.length;
  const lump = way.map((_, i) => 1 + 0.1 * dm.sin(i * 0.9) + 0.06 * dm.sin(i * 2.3 + 1));
  const ringAt = (o: number, k: number, low = 0): P3[] =>
    way.map(({ p, n, y }, i) => {
      // (the higher it stands the further out it runs)
      const out1 = o * (0.45 + 0.75 * (y / h)) * lump[i],
        end = i === 0 || i === N - 1 ? 0 : 1;
      return [p[0] + n[0] * out1, y * k * lump[i] * end - low, p[1] + n[1] * out1];
    });
  out.push({ t: "patch", p: [0, 0, 0], rows: [ringAt(-0.15, 1), ringAt(0.6, 0.97), ringAt(1.5, 0.76), ringAt(2.6, 0.42), ringAt(3.7, 0.14), ringAt(4.6, 0, 0.1)], mat: Mat.Trim, skin: "drift", tag: "boost ramp", deco: true } as Prim); // prettier-ignore
  return out;
}

export function lodge(): ArenaDef {
  const prims: Prim[] = [ground(land, -HE, HE, -HN, HN, 3, undefined, FLAT), ...walls()];
  // the corners behind the banks are closed: nowhere to end up in
  for (const se of [-1, 1])
    for (const sn of [-1, 1])
      prims.push(block([[se * HE, sn * 78], [se * 84, sn * HN], [se * HE, sn * HN]], -4, 10, { mat: Mat.Trim, topMat: Mat.Trim })); // prettier-ignore
  const wood = { mat: Mat.Struct, topMat: Mat.Ramp, skin: "roof" };
  for (const s of [-1, 1]) {
    const side = (pts: P2[]): P2[] => {
      const l = pts.map(([n, y]): P2 => [s * n, y]);
      return s < 0 ? l.reverse() : l;
    };
    // the snow against the eaves, from the porch to either gable; over the hall the roof is a slab. What stops the cars is solid
    // from the hall's wall on; what is drawn begins behind the niches in that wall (lodgeDress.ts)
    const behind: P2 = [EAVE + NICHE, roofAt(EAVE + NICHE)];
    for (const [a, b] of [
      [-E, -PORCH],
      [PORCH, E],
    ]) {
      // prettier-ignore
      prims.push(
        ...strip("n", a, b, side(ROOF.slice(2)), { foot: -0.6 }).map((q): Prim => ({ ...q, ghost: true })),
        // (its shakes show as far as the wind keeps them clear; from there on it is one field with the snow)
        { ...top("n", a, b, side([behind, ...ROOF.slice(3).filter((p) => p[0] < SHAKES), [SHAKES, roofAt(SHAKES)]])), ...wood },
        top("n", a, b, side([[SHAKES, roofAt(SHAKES)], ...ROOF.filter((p) => p[0] > SHAKES), [55.5, -0.12]])),
        ...strip("n", a, b, side([ROOF[2], behind]), { slab: 0.8 }, { ...wood, deco: true }),
      );
    }
    prims.push(...strip("n", -E, SKY.e0, side(ROOF.slice(0, 3)), { slab: 0.8 }, wood));
    prims.push(...strip("n", SKY.e1, E, side(ROOF.slice(0, 3)), { slab: 0.8 }, wood));
    prims.push(...strip("n", SKY.e0, SKY.e1, side([[SKY.n, roofAt(SKY.n)], ROOF[1], ROOF[2]]), { slab: 0.8 }, wood));
  }
  const cap: P2[] = [
    [-3, 12.4],
    [3, 12.4],
  ];
  prims.push(...strip("n", -E, SKY.e0, cap, { slab: 0.8 }, wood), ...strip("n", SKY.e1, E, cap, { slab: 0.8 }, wood));
  // the hearth a little west of the hall's middle (the way from porch to porch stays open), its chimney through the ridge
  const stone = { mat: Mat.Struct, topMat: Mat.Struct, skin: "stone", tag: "hearth" };
  prims.push(
    box(-12, -4, 0, 6.8, -3, 3, stone),
    { ...block([[-12, -3], [-4, -3], [-4, 3], [-12, 3]], 6.8, 9, stone), inset: 1.3 } as Prim, // prettier-ignore
    box(-10.7, -5.3, 9, 12, -1.7, 1.7, stone),
  );
  // the tower on the ridge (its roof: a hull as steep as what is drawn), the storey over the south porch, the dormers
  {
    const T = TOWER,
      m = (T.e0 + T.e1) / 2;
    prims.push(
      { ...box(T.e0, T.e1, T.y0, T.y1, -T.n, T.n), ghost: true },
      { ...block([[T.e0 - 0.5, -T.n - 0.5], [T.e1 + 0.5, -T.n - 0.5], [T.e1 + 0.5, T.n + 0.5], [T.e0 - 0.5, T.n + 0.5]], T.y1, T.top - 0.6), inset: T.n - 0.3, ghost: true } as Prim, // prettier-ignore
    );
    void m;
    // (each slope of such a roof as far as it stands over the big one)
    const over = (y: number) => {
      let n = 3;
      while (n < 50 && roofAt(n) > y) n += 0.25;
      return n;
    };
    const gabled = (c: number, s: number, y: number, k: number, w: number, n1: number) => {
      for (const q of [-1, 1]) {
        const us = [0, 0.25, 0.5, 0.75, 1].map((t) => t * w),
          line: P2[] = [...us.map((u): P2 => [u, Math.min(n1 - 0.2, over(y - k * u))]), [w, n1], [0, n1]];
        const up = line.map(([u, n]): P3 => at(c + q * u, y - k * u + 0.02, s * n)),
          lo = line.map(([u, n]): P3 => at(c + q * u, y - k * u - 0.28, s * n)),
          N = line.length;
        prims.push({ t: "hull", p: [0, 0, 0], faces: [up, lo, ...up.map((_, i): P3[] => [up[i], up[(i + 1) % N], lo[(i + 1) % N], lo[i]])], ...wood, skin: "roofside" } as Prim); // prettier-ignore
      }
    };
    const G = GABLE,
      low = G.y - G.k * (G.w - 0.5) - 0.1;
    gabled(0, -1, G.y, G.k, G.w, G.n + 0.9);
    prims.push({ ...prismN([[-G.w + 0.5, low], [G.w - 0.5, low], [0, G.y - 0.1]], -G.n, -G.n + 0.9), ghost: true }); // prettier-ignore
    const D = DORMER;
    for (const s of [-1, 1])
      for (const k of [-1, 1]) {
        const c = k * D.e,
          hw = D.w / 2,
          e = D.y - D.k * hw - 0.05;
        gabled(c, s, D.y, D.k, hw + 0.45, D.n1 + 0.7);
        prims.push(prismN([[c - hw, 0], [c + hw, 0], [c + hw, e], [c, D.y - 0.05], [c - hw, e]], s * D.n0, s * D.n1, { mat: Mat.Struct, topMat: Mat.Struct, skin: "logs", courses: [0, 13] })); // prettier-ignore
      }
  }

  // the hall's floor: boards, level with the snow outside
  prims.push(
    { ...box(-E, E, -0.6, 0.04, -EAVE, EAVE), ghost: true },
    { ...box(-E, E, -0.2, 0.04, -EAVE, EAVE, { mat: Mat.Struct, topMat: Mat.Ramp, skin: "parquet" }), deco: true },
  );
  prims.push(...moundPrims());

  // the gondola's station along the west wall: a deck, a ramp down either way
  prims.push(box(-HE, DECK.e, 0, DECK.h, -DECK.n, DECK.n, { mat: Mat.Struct, topMat: Mat.Ramp, skin: "deckstone" }));
  for (const s of [-1, 1]) {
    const line = Array.from({ length: 9 }, (_, i): P2 => {
      const u = i / 8;
      return [s * (DECK.n + DECK.run * (1 - u)), -0.06 + (DECK.h + 0.06) * u * u * (3 - 2 * u)];
    });
    // (its foot is under the snow)
    const way = (l: P2[]): P2[] => (s > 0 ? [...l].reverse() : l);
    prims.push(
      ...strip("n", -HE, DECK.e, way(line.slice(0, 3)), {}, { ...SNOW, skin: "deckfoot" }),
      ...strip("n", -HE, DECK.e, way(line.slice(2)), {}, { ...TIMBER, skin: "deckstone" }),
    );
  }
  // two chalets under the snow: their roofs are jumps, along the east side
  for (const s of [-1, 1]) {
    const c = s * 40;
    const line: P2[] = [
      [c - 16, 0],
      [c - 12, 0.5],
      [c - 2, 4],
      [c + 2, 4],
      [c + 12, 0.5],
      [c + 16, 0],
    ];
    prims.push(
      ...strip("n", 58, 74, line, { foot: -0.1 }, { ...SNOW }).map((q): Prim => ({ ...q, ghost: true })),
      top("n", 58, 74, line),
    );
  }
  // the square's fire, between the chalets
  prims.push(block([[62, -3], [70, -3], [72, 0], [70, 3], [62, 3], [60, 0]], 0, 2.6, { mat: Mat.Struct, topMat: Mat.Struct, skin: "stone" })); // prettier-ignore

  // along the ridge from either end
  prims.push(
    ...put(bedded(boostRamp(0, 0, 0, { launch: 28, tint: "#ff5a3c" })), -60, 15, 90),
    ...put(bedded(boostRamp(0, 0, 0, { launch: 28, tint: "#ff5a3c" })), 52, -15, 270),
  );
  // what stands about
  prims.push(
    ...put(snowcat(), -62, 46, 120),
    ...put(sledge(), -67.37, 49.1, 120),
    // (the hitch: nothing fits between the two)
    ...put([{ t: "poly", p: [0, 0, 0], pts: [[-1.53, -2.6], [1.53, -2.6], [1.14, -5.6], [-1.14, -5.6]], h: 1.1, ghost: true, tag: "gap fill" }], -62, 46, 120), // prettier-ignore
    ...put(snowcat(), 46, -52, 70),
    ...put(fuelTank(), 88, 24, 0),
    ...put(fuelTank(), 88, -24, 0),
  );
  for (const [e, n, h] of [
    // (where nobody drives: a chase camera goes through their boughs)
    [-62, 60, 10],
    [-57, 64, 8],
    [-48, 36, 9],
    [88, 50, 11],
    [92, -52, 9],
    [-46, -84, 9],
  ])
    prims.push(...put(snowPine(h, Math.round(e + n)), e, n, 0, land(e, n)));
  const dress = lodgeDress({
    wallGround,
    TOWER,
    GABLE,
    DORMER,
    E,
    EAVE,
    PORCH,
    HE,
    HN,
    roofAt,
    ROOF,
    land,
    SKY,
    DECK,
    NICHE,
  });
  prims.push(...dress.prims);
  LODGE_OPENINGS.windows = dress.windows;
  LODGE_OPENINGS.panes = dress.panes;
  return {
    name: "tundra",
    size: 2 * HE + 10,
    prims,
    slide: LODGE_SLIDE,
    packed: 0.9,
    lights: dress.lights,
    fence: { hx: HE, hz: HN },
    boards: { y: 10, hx: HE + 1, hz: HN + 1, band: false },
    spawns: [
      spawn(-78, 60, 180),
      spawn(78, -60, 270),
      spawn(-76, -60, 90),
      spawn(78, 62, 180, 1),
      spawn(-84, 34, 90),
      spawn(30, -82, 270, -3),
      spawn(56, 9, 270),
      spawn(-56, -9, 90),
    ],
    weapons: [
      { p: at(-24, 13.6, 0), kind: "missile" },
      { p: at(-93, DECK.h + 1.2, 0), kind: "rocket" },
      { p: at(66, 5.2, -40), kind: "plasma" },
      { p: at(-22, 1.2, 8), kind: "sonic" },
      { p: at(0, 4.2, 74), kind: "gatling" },
      { p: at(0, -1.8, -80), kind: "grenade" },
      { p: at(0, 1.2, 32), kind: "mine" },
      { p: at(-58, 1.2, -36), kind: "ram" },
    ],
    powerSpots: [at(21, 14, 0), at(0, 1.2, -30), at(66, 5.2, 40), at(-58, 1.2, 0), at(84, 1.2, 0)],
    powerReach: [5],
    powers: ["repair", "shield", "invis"],
  };
}
