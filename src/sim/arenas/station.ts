// 10. STATION: a grand railway terminal on two floors (docs/arenas.md, docs/handoff/station.md; the signs in it say MERIDIAN
// TERMINAL). Upstairs THE CONCOURSE, a wide marble hall whose four boost ramps throw cars onto the window sill, the ticket
// ledge, the catwalk behind the departures board and the rotunda's roof; downstairs THE PLATFORMS: an island between two
// tracks and a side platform beyond each. A track is death at any time (the third rail) and has a train every 44 s
// (src/sim/trains.ts). Three jumps a track, four ramps and two light wells between the floors, no railings anywhere.
//
// Written in the plan's own directions, as the owner sees it from above: e east, n north (metres from the middle). In the
// game x = -e and z = n (looking along +z, +x is on the left); a heading on the plan is clockwise from north.
import * as dm from "../dmath.ts";
import { boostPad, Mat, type ArenaDef, type Prim } from "../arena.ts";
import type { TrainsDef } from "../trains.ts";
import { boostRamp, kicker, named, ramp, type P2, type P3 } from "./kit.ts";
import { REVEAL, stationDress } from "./stationDress.ts";

const RAD = Math.PI / 180;
/** The hall's floor over the platforms', the slab, the platforms' depth over the track beds. */
export const HALL = 8,
  SLAB = 0.8,
  BED = 1.2;
/** Half sizes: the hall (e, n), the platforms (n), the tunnels' far ends. */
export const HE = 70,
  HN = 75,
  PN = 75,
  TN = 89;
/** The tracks' beds, from the middle out. */
export const TRACK = { in: 38, out: 46 };
/** Raised floors of the hall, over HALL. */
export const SILL = { e0: -HE, e1: -58, n0: -44, n1: -8, h: 8 };
export const LEDGE = { e0: 57, e1: HE, n0: 3, n1: HN, h: 8 };
export const CATWALK = { e0: -40, e1: 40, n0: 61, n1: HN, h: 12 };
export const MEZZ = { e0: -22, e1: 22, n0: -HN, n1: -61, h: 6, stair: 25 };
/** The information rotunda: its drum, its roof (a deck you land on), the lantern with the clock on it. */
export const ROTUNDA = { drum: 8, roof: 14, h: 8, lantern: 2.6, top: 15.5 };
/** The departures board. */
export const BOARD = { e: 13, n: 60.7, y0: 10, y1: 20 };
export type Rect = [e0: number, e1: number, n0: number, n1: number];
/** The ways down: the ramp's rectangle, the way it rises, and the hole over it. */
export const STAIRS: { r: Rect; up: 1 | -1; hole: Rect; hollow: boolean }[] = [
  { r: [-25, -11, -2, 34], up: 1, hole: [-25, -11, 4, 34], hollow: true },
  { r: [11, 25, -34, 2], up: -1, hole: [11, 25, -34, -4], hollow: true },
  { r: [-HE, -60, -6, 30], up: 1, hole: [-HE, -60, 0, 30], hollow: false },
  { r: [60, HE, -30, 6], up: -1, hole: [60, HE, -30, 0], hollow: false },
];
export const WELLS: Rect[] = [
  [14, 26, 37, 47],
  [-26, -14, -47, -37],
];
/** The long walls' windows: their middles (n), width, and heights over the hall (the arch springs at `spring`). */
export const WINDOWS = { n: [-62.5, -37.5, -12.5, 12.5, 37.5, 62.5], w: 15, foot: 2.6, spring: 12.4, wall: 22 };
/** The vault: from the long walls' heads to its crown, over the hall. */
export const VAULT = { foot: WINDOWS.wall, crown: 34 };
/**
 * The jumps over the tracks: the lip's corner on the platform's edge (e, n), the way they throw (degrees from north), and
 * whether they leave the island. Two out of the side platform and one back, on either track.
 */
export const JUMPS: { e: number; n: number; to: number }[] = [
  { e: -TRACK.out, n: 46, to: 45 },
  { e: -TRACK.out, n: -26, to: 90 },
  { e: -TRACK.in, n: -56, to: -45 },
  { e: TRACK.out, n: -46, to: -135 },
  { e: TRACK.out, n: 26, to: -90 },
  { e: TRACK.in, n: 56, to: 135 },
];
export const KICK = { h: 1.6, len: 9, w: 8 };
/** The hall's boost ramps: where, which way, how hard, and what for. */
export const BOOSTS: { e: number; n: number; to: number; launch: number; at: string }[] = [
  { e: 32, n: 8, to: 0, launch: 30, at: "catwalk" },
  { e: 17, n: 26, to: 90, launch: 24, at: "ledge" },
  { e: -17, n: -26, to: -90, launch: 24, at: "sill" },
  { e: 0, n: 47, to: 180, launch: 22, at: "rotunda" },
];

export const STATION_TRAINS: TrainsDef = {
  // (track 1 is the plan's west one: southbound; track 2 northbound. A standing train shuts all three jumps.)
  tracks: [
    { x: (TRACK.in + TRACK.out) / 2, half: (TRACK.out - TRACK.in) / 2, z: PN, dir: -1, stop: 51 },
    { x: -(TRACK.in + TRACK.out) / 2, half: (TRACK.out - TRACK.in) / 2, z: PN, dir: 1, stop: 51 },
  ],
  length: 110,
  half: 1.6,
  y0: -BED + 0.25,
  y1: 3,
  killY: 0.12,
  jumps: [],
};

type Look = {
  skin?: string;
  mat?: Mat;
  topMat?: Mat;
  deco?: boolean;
  ghost?: boolean;
  courses?: [number, number];
  tint?: string;
  tag?: string;
};
/** A box by its faces, on the plan. */
export const bx = (e0: number, e1: number, y0: number, y1: number, n0: number, n1: number, look: Look = {}): Prim => ({
  t: "box",
  p: [-(e0 + e1) / 2, (y0 + y1) / 2, (n0 + n1) / 2],
  s: [e1 - e0, y1 - y0, n1 - n0],
  ...look,
});
/** An upright prism over an outline on the plan. */
export const block = (pts: P2[], y0: number, y1: number, look: Look = {}): Prim => ({
  t: "poly",
  p: [0, y0, 0],
  pts: pts.map(([e, n]): P2 => [-e, n]),
  h: y1 - y0,
  ...look,
});
export const at = (e: number, y: number, n: number): P3 => [-e, y, n];

/** A floor with holes, as boxes (strips along e). */
function slab(y0: number, y1: number, r: Rect, holes: Rect[], look: Look): Prim[] {
  const cut = (lo: number, hi: number, k: 0 | 2) =>
    [...new Set([lo, hi, ...holes.flatMap((h) => [h[k], h[k + 1]])])]
      .filter((v) => v >= lo && v <= hi)
      .sort((a, b) => a - b);
  const es = cut(r[0], r[1], 0),
    ns = cut(r[2], r[3], 2);
  const out: Prim[] = [];
  for (let j = 0; j < ns.length - 1; j++) {
    let from: number | null = null;
    for (let i = 0; i < es.length; i++) {
      const e = i < es.length - 1 ? (es[i] + es[i + 1]) / 2 : 0,
        n = (ns[j] + ns[j + 1]) / 2;
      const open = i === es.length - 1 || holes.some((h) => e > h[0] && e < h[1] && n > h[2] && n < h[3]);
      if (!open && from === null) from = es[i];
      if (open && from !== null) {
        out.push(bx(from, es[i], y0, y1, ns[j], ns[j + 1], look));
        from = null;
      }
    }
  }
  return out;
}

/** What is left of a..b without the cuts. */
function spans(a: number, b: number, cuts: P2[]): P2[] {
  let out: P2[] = [[a, b]];
  for (const [c0, c1] of cuts)
    out = out.flatMap(([s, e]): P2[] =>
      (
        [
          [s, Math.min(e, c0)],
          [Math.max(s, c1), e],
        ] as P2[]
      ).filter(([p, q]) => q - p > 0.05),
    );
  return out;
}

/** The long walls' openings from their foot: over the ledges they start above the deck. */
export function windowFoot(side: 1 | -1, n: number): number {
  const L = side < 0 ? SILL : LEDGE;
  const half = WINDOWS.w / 2;
  return n + half > L.n0 && n - half < L.n1 ? L.h + 0.9 : WINDOWS.foot;
}

/** A long wall: stone from the floor to the vault with arched openings in it (only drawn; one flat face stops the cars). */
function longWall(side: 1 | -1): Prim[] {
  const W = WINDOWS,
    e0 = side < 0 ? -HE - 2 : HE,
    e1 = e0 + 2;
  // (the stone itself stands back from the face that stops the cars: pilasters and frames come up to it)
  const [w0, w1] = side < 0 ? [e0, e1 - REVEAL] : [e0 + REVEAL, e1];
  const wall: Look = { mat: Mat.Wall, skin: "hallwall", deco: true, courses: [HALL, HALL + W.wall] };
  const out: Prim[] = [bx(e0, e1, HALL, HALL + W.wall, -HN, HN, { mat: Mat.Wall, ghost: true })];
  const r = W.w / 2;
  let from = -HN;
  for (const n of W.n) {
    out.push(bx(w0, w1, HALL - SLAB, HALL + W.wall, from, n - r, wall));
    from = n + r;
    out.push(bx(w0, w1, HALL - SLAB, HALL + windowFoot(side, n), n - r, n + r, wall));
    // the arch: the wall over it in slices
    const k = 12;
    for (let i = 0; i < k; i++) {
      const p = (j: number): P2 => {
        const a = Math.PI * (1 - j / k);
        return [n + dm.cos(a) * r, HALL + W.spring + dm.sin(a) * r];
      };
      const [a, b] = [p(i), p(i + 1)],
        top = HALL + W.wall;
      const f = (e: number): P3[] => [
        [-e, a[1], a[0]],
        [-e, b[1], b[0]],
        [-e, top, b[0]],
        [-e, top, a[0]],
      ];
      const A = f(w0),
        B = f(w1);
      out.push({
        t: "hull",
        p: [0, 0, 0],
        faces: [A, B, ...[0, 1, 2, 3].map((q): P3[] => [A[q], A[(q + 1) % 4], B[(q + 1) % 4], B[q]])],
        ...wall,
      });
    }
  }
  out.push(bx(w0, w1, HALL - SLAB, HALL + W.wall, from, HN, wall));
  return out;
}

/** A kicker whose lip has a corner on the platform's edge. */
export function jumpAt(j: (typeof JUMPS)[number]): { lip: P2; foot: P2; dir: P2 } {
  const f: P2 = [dm.sin(j.to * RAD), dm.cos(j.to * RAD)],
    r: P2 = [f[1], -f[0]];
  // of the two places the lip could hang from that corner, the one that stays on the platform (square on: its middle)
  const square = Math.abs(f[1]) < 0.01;
  const q = square ? 0 : r[0] * f[0] > 0 ? -1 : 1;
  const lip: P2 = [j.e + (q * r[0] * KICK.w) / 2, j.n + (q * r[1] * KICK.w) / 2];
  return { lip, foot: [lip[0] - f[0] * KICK.len, lip[1] - f[1] * KICK.len], dir: f };
}

/** Where a jump's signal stands: beside the kicker, on the side away from the track. */
export function signalAt(j: (typeof JUMPS)[number]): P2 {
  const { lip, dir } = jumpAt(j);
  const mid = (TRACK.in + TRACK.out) / 2;
  const at2 = (s: number): P2 => [lip[0] - dir[0] * 3.2 + dir[1] * s * 4.7, lip[1] - dir[1] * 3.2 - dir[0] * s * 4.7];
  const [a, b] = [at2(1), at2(-1)];
  return Math.abs(Math.abs(a[0]) - mid) >= Math.abs(Math.abs(b[0]) - mid) - 0.01 ? a : b;
}

/** The rake on a platform's edge where a jump lands: how far it reaches over the bed, how deep, half its length. */
const RAKE = { out: 0.9, deep: 0.75, half: 7 };
/** A wedge hung on an edge at e, reaching `side` over the bed, from n0 to n1. */
function rake(e: number, side: number, n0: number, n1: number): P3[][] {
  const a: P2[] = [
    [e, 0],
    [e + side * RAKE.out, -RAKE.deep],
    [e, -RAKE.deep - 0.4],
  ];
  const A = a.map(([x, y]): P3 => [-x, y, n0]),
    B = a.map(([x, y]): P3 => [-x, y, n1]);
  return [A, B, ...[0, 1, 2].map((i): P3[] => [A[i], A[(i + 1) % 3], B[(i + 1) % 3], B[i]])];
}

STATION_TRAINS.jumps = JUMPS.map((j) => {
  const { lip, foot } = jumpAt(j);
  return { foot: at(foot[0], 0, foot[1]), lip: at(lip[0], KICK.h, lip[1]) };
});

/** A ramp's kerbs: none along a wall, and only up to its `last` joint, where the cheeks begin (inside those they showed as a
 * dark line at the wall's foot). */
const kerbs = (list: Prim[], last = Infinity): Prim[] =>
  list.flatMap((p) => {
    if (p.t !== "sweep" || p.skin !== "edge") return [p];
    if (p.path.every((q) => Math.abs(q[0]) > HE - 0.5 || Math.abs(q[2]) > HN - 0.5)) return [];
    return [{ ...p, path: p.path.slice(0, last + 1) }];
  });

export function station(): ArenaDef {
  const prims: Prim[] = [];
  const conc: Look = { mat: Mat.Wall, skin: "platwall", courses: [0, HALL - SLAB] };
  const holes = [...STAIRS.map((s) => s.hole), ...WELLS];

  // ── the platforms ──
  const plat: Look = { mat: Mat.Struct, topMat: Mat.Floor, skin: "platform" };
  prims.push(bx(-HE, -TRACK.out, -BED - 1, 0, -PN, PN, plat), bx(-TRACK.in, TRACK.in, -BED - 1, 0, -PN, PN, plat));
  // (the east one narrows to the north: a bottle)
  const EAST: P2[] = [
    [TRACK.out, -PN],
    [74, -PN],
    [74, -38],
    [HE, -30],
    [HE, 14],
    [66, 32],
    [66, PN],
    [TRACK.out, PN],
  ];
  prims.push(
    bx(TRACK.out, 66, -BED - 1, 0, -PN, PN, plat),
    bx(66, HE, -BED - 1, 0, -PN, 32, plat),
    bx(HE, 74, -BED - 1, 0, -PN, -30, plat),
  );
  // the beds
  for (const s of [-1, 1] as const) {
    const [a, b] = s < 0 ? [-TRACK.out, -TRACK.in] : [TRACK.in, TRACK.out];
    prims.push(bx(a, b, -BED - 1, -BED, -TN, TN, { mat: Mat.Struct, topMat: Mat.Prop2, skin: "bed" }));
  }
  // walls: the long sides, the ends with the tunnels' mouths in them
  prims.push(bx(-HE - 2, -HE, 0, HALL - SLAB, -PN, PN, conc));
  prims.push(bx(74, 76, 0, HALL - SLAB, -PN, -38, conc));
  prims.push(
    block(
      [
        [74, -38],
        [76, -38],
        [76, 14],
        [HE, 14],
        [HE, -30],
      ],
      0,
      HALL - SLAB,
      conc,
    ),
    block(
      [
        [HE, 14],
        [76, 14],
        [76, 32],
        [66, 32],
      ],
      0,
      HALL - SLAB,
      conc,
    ),
    bx(66, 76, 0, HALL - SLAB, 32, PN, conc),
  );
  for (const s of [-1, 1]) {
    const [n0, n1] = s < 0 ? [-TN, -PN] : [PN, TN];
    for (const [a, b] of [
      [-HE - 2, -TRACK.out],
      [-TRACK.in, TRACK.in],
      [TRACK.out, 76],
    ])
      prims.push(bx(a, b, -BED, HALL - SLAB, n0, n1, conc));
    for (const [a, b] of [
      [-TRACK.out, -TRACK.in],
      [TRACK.in, TRACK.out],
    ]) {
      prims.push(bx(a, b, 4.6, HALL - SLAB, n0, n1, { mat: Mat.Wall, skin: "tunnel", courses: [0, HALL - SLAB] }));
      prims.push(
        bx(a, b, -BED, 4.6, s < 0 ? -TN - 1 : TN, s < 0 ? -TN : TN + 1, {
          mat: Mat.Wall,
          skin: "tunnel",
          courses: [0, HALL - SLAB],
        }),
      );
    }
  }

  // ── the ways between the floors ──
  for (const S of STAIRS) {
    const [e0, e1, n0, n1] = S.r;
    prims.push(
      ...named(
        "stair",
        kerbs(
          ramp(-(e0 + e1) / 2, (n0 + n1) / 2, S.up > 0 ? 0 : 180, e1 - e0, n1 - n0, HALL, {
            shape: "ease",
            ...(S.hollow ? { open: { u: 0.69, slab: 0.6 } } : {}),
          }),
          5,
        ),
      ),
    );
  }

  // the cheeks: where a ramp comes up under the hall's floor there is no room for a car between them: closed, both sides
  // that are not already wall
  for (const S of STAIRS) {
    const [e0, e1, n0, n1] = S.r;
    const rise = (u: number) => HALL * u * u * (3 - 2 * u);
    const N = 6,
      u0 = 0.5;
    for (const e of [e0, e1]) {
      if (Math.abs(e) === HE) continue;
      const out = e === e0 ? -1 : 1;
      for (let i = 0; i < N; i++) {
        const u = [u0 + ((1 - u0) * i) / N, u0 + ((1 - u0) * (i + 1)) / N];
        if (rise(u[0]) > HALL - SLAB - 0.05) continue;
        const n = u.map((q) => (S.up > 0 ? n0 + (n1 - n0) * q : n1 - (n1 - n0) * q));
        const face = (x: number): P3[] => [
          at(x, rise(u[0]) - 0.55, n[0]),
          at(x, Math.min(rise(u[1]) - 0.55, HALL - SLAB - 0.05), n[1]),
          at(x, HALL - SLAB, n[1]),
          at(x, HALL - SLAB, n[0]),
        ];
        const A = face(e),
          B = face(e + out * 0.3);
        prims.push({
          t: "hull",
          p: [0, 0, 0],
          faces: [A, B, ...[0, 1, 2, 3].map((k): P3[] => [A[k], A[(k + 1) % 4], B[(k + 1) % 4], B[k]])],
          mat: Mat.Wall,
          skin: "cheek",
          courses: [0, HALL - SLAB],
          tag: "stair",
        });
      }
    }
  }

  // ── the slab between them, its beams (none over a track: the fast jumps come close) ──
  prims.push(
    ...slab(HALL - SLAB, HALL, [-HE, HE, -HN, HN], holes, { mat: Mat.Trim, topMat: Mat.Deck, skin: "hallfloor" }),
    bx(HE, 76, HALL - SLAB, HALL, -PN, PN, { mat: Mat.Trim, skin: "hallfloor" }),
  );
  for (let n = -64; n <= 64; n += 8)
    for (const [a, b] of [
      [-HE, -TRACK.out - 1],
      [-TRACK.in + 1, TRACK.in - 1],
      [TRACK.out + 1, n < 14 ? HE : 66],
    ]) {
      const cuts = holes.filter((h) => n + 0.3 > h[2] && n - 0.3 < h[3]).map((h): P2 => [h[0] - 0.15, h[1] + 0.15]);
      for (const [p, q] of spans(a, b, cuts))
        if (q - p > 1)
          prims.push(bx(p, q, HALL - SLAB - 0.8, HALL - SLAB, n - 0.3, n + 0.3, { mat: Mat.Trim, skin: "beam" }));
    }
  // columns: at the corners of the hollow stairs and in the middle of the aprons, none in a lane
  const col: Look = { mat: Mat.Struct, skin: "column" };
  const posts: P2[] = [
    [-26, 23],
    [-26, 34.6],
    [-10, 23],
    [-10, 34.6],
    [-7, 56],
    [7, 56],
  ];
  for (const [e, n] of [...posts, ...posts.map(([e, n]): P2 => [-e, -n])])
    prims.push(bx(e - 0.5, e + 0.5, 0, HALL - SLAB, n - 0.5, n + 0.5, col));
  // the rotunda's foot goes down through the platforms: the clock's works
  prims.push({ t: "cyl", p: at(0, 0, 0), r: 4, h: HALL - SLAB, seg: 20, mat: Mat.Struct, skin: "works" });
  for (const s of [-1, 1])
    prims.push(bx(-3.5, 3.5, 0, 3, s * 50 - 2, s * 50 + 2, { mat: Mat.Prop2, tag: "platform kiosk" }));

  // the tracks' edges: red studs in the paving all the way along, both sides, lit at any hour (the view flashes them when a
  // train is due); none where a kicker or a rake stands on the edge
  for (const e of [-TRACK.out, -TRACK.in, TRACK.in, TRACK.out]) {
    const out = Math.abs(e) === TRACK.out ? -Math.sign(e) : Math.sign(e);
    for (let n = -PN + 2.5; n < PN; n += 5) {
      const taken = JUMPS.some((j) => {
        const { lip, dir } = jumpAt(j);
        const land = lip[1] + ((e - lip[0]) / dir[0]) * dir[1];
        return Math.sign(j.e) === Math.sign(e) && Math.abs(n - land) < (j.e === e ? KICK.w / 2 + 1.5 : 0);
      });
      if (taken) continue;
      prims.push({
        t: "box",
        p: at(e - out * 0.55, 0, n),
        s: [0.3, 0.08, 0.3],
        // (looking out over the bed)
        yaw: -out * 90,
        deco: true,
        tint: "#ff3020",
        fixture: { kind: "stud", edge: 0.55, drop: BED, pool: 1.6, always: true },
      });
    }
  }

  // ── the jumps ──
  for (const j of JUMPS) {
    const { lip, dir } = jumpAt(j);
    const c: P2 = [lip[0] - (dir[0] * KICK.len) / 2, lip[1] - (dir[1] * KICK.len) / 2];
    // the far edge is raked where it comes down: short by a foot, a car rides up it instead of meeting a step
    const far = j.e < 0 === dir[0] > 0 ? (j.e < 0 ? -TRACK.in : TRACK.in) : j.e < 0 ? -TRACK.out : TRACK.out;
    const mid = lip[1] + ((far - lip[0]) / dir[0]) * dir[1],
      out = -Math.sign(dir[0]);
    prims.push({
      t: "hull",
      p: [0, 0, 0],
      faces: rake(far, out, mid - RAKE.half, mid + RAKE.half),
      mat: Mat.Struct,
      topMat: Mat.Deck,
      skin: "rake",
      tag: "jump",
    });
    prims.push(...named("jump", kicker(-c[0], c[1], -j.to, KICK.h, KICK.len, KICK.w)));
  }

  // ── the concourse ──
  prims.push(...longWall(-1), ...longWall(1));
  for (const s of [-1, 1]) {
    const [n0, n1] = s < 0 ? [-HN - 2, -HN] : [HN, HN + 2];
    prims.push(bx(-HE - 2, HE + 2, HALL, HALL + VAULT.crown + 0.2, n0, n1, { mat: Mat.Wall, ghost: true }));
    // (drawn, it ends with the vault: its corners stood over the roof outside)
    const line: P2[] = [
      [HE + 2, HALL],
      [HE + 2, HALL + VAULT.foot],
      ...Array.from({ length: 29 }, (_, i): P2 => {
        const u = 1 - i / 14;
        return [HE * u, HALL + VAULT.foot + 0.2 + (VAULT.crown - VAULT.foot) * (1 - u * u)];
      }),
      [-HE - 2, HALL + VAULT.foot],
      [-HE - 2, HALL],
    ];
    const A = line.map(([e, y]): P3 => at(e, y, n0)),
      B = line.map(([e, y]): P3 => at(e, y, n1));
    prims.push({
      t: "hull",
      p: [0, 0, 0],
      faces: [A, B, ...A.map((_, q): P3[] => [A[q], A[(q + 1) % A.length], B[(q + 1) % A.length], B[q]])],
      mat: Mat.Wall,
      skin: "endwall",
      deco: true,
      courses: [HALL, HALL + VAULT.crown],
    });
  }
  // the vault (drawn only: nothing flies that high)
  const arch: P2[] = [];
  for (let i = 0; i <= 28; i++) {
    const e = -HE + (2 * HE * i) / 28,
      u = e / HE;
    arch.push([e, HALL + VAULT.foot + (VAULT.crown - VAULT.foot) * (1 - u * u)]);
  }
  // (28 steps of 5 m: the middle fourteen are plaster under the painting, src/view/stationDress.ts)
  for (const [a, b, skin] of [
    [0, 7, "vault"],
    [7, 21, "crown"],
    [21, 28, "vault"],
  ] as const)
    prims.push({
      t: "sweep",
      path: [at(0, 0, -HN), at(0, 0, HN)],
      prof: arch.slice(a, b + 1),
      mat: Mat.Trim,
      skin,
      deco: true,
    });
  const stone: Look = { mat: Mat.Brick, topMat: Mat.Deck, skin: "dais" };
  const deckOf = (D: { e0: number; e1: number; n0: number; n1: number; h: number }, y0 = HALL) =>
    bx(D.e0, D.e1, y0, HALL + D.h, D.n0, D.n1, stone);
  prims.push(
    ...named("sill", [deckOf(SILL)]),
    ...named("ticket hall", [deckOf(LEDGE)]),
    ...named("mezzanine", [deckOf(MEZZ)]),
    ...named("catwalk", [deckOf(CATWALK, HALL + CATWALK.h - 1)]),
    ...named("departures board", [
      bx(-BOARD.e, BOARD.e, HALL + BOARD.y0, HALL + BOARD.y1, BOARD.n - 0.5, BOARD.n + 0.3, { mat: Mat.Prop }),
    ]),
  );
  for (const s of [-1, 1])
    prims.push(
      ...named(
        "mezzanine stair",
        kerbs(
          ramp(
            -s * (MEZZ.e1 + MEZZ.stair / 2),
            (MEZZ.n0 + MEZZ.n1) / 2,
            s * 90,
            MEZZ.n1 - MEZZ.n0,
            MEZZ.stair,
            MEZZ.h,
            {
              shape: "ease",
              y: HALL,
            },
          ),
        ),
      ),
    );
  // the rotunda
  const R = ROTUNDA;
  prims.push(
    ...named("rotunda", [
      { t: "cyl", p: at(0, HALL, 0), r: R.drum, h: R.h - 0.9, seg: 32, mat: Mat.Brick } as Prim,
      {
        t: "cyl",
        p: at(0, HALL + R.h - 0.8, 0),
        r: R.roof,
        h: 0.8,
        seg: 40,
        mat: Mat.Brick,
        topMat: Mat.Deck,
      } as Prim,
      { t: "cyl", p: at(0, HALL + R.h, 0), r: R.lantern, h: R.top - R.h, seg: 20, mat: Mat.Rail } as Prim,
    ]),
  );
  for (const e of [-46, 46])
    for (const n of [-52, 52])
      prims.push(
        bx(e - 1.8, e + 1.8, HALL, HALL + 26, n - 1.8, n + 1.8, { mat: Mat.Brick, skin: "pier", tag: "pier" }),
      );
  for (const [e, n, w, d, name] of [
    [-36, -8, 7, 5, "kiosk"],
    [-37, 22, 5, 7, "cafe"],
    [31, 34, 6, 5, "newsstand"],
  ] as const)
    prims.push(bx(e - w / 2, e + w / 2, HALL, HALL + 3.4, n - d / 2, n + d / 2, { mat: Mat.Prop2, tag: name }));
  // the boost ramps in the hall's own materials: a lift platform, two luggage ramps, a parcel conveyor (stationGoods.ts has
  // what stands on and behind them)
  for (const b of BOOSTS) {
    const kind = b.at === "catwalk" ? "ramp lift" : b.at === "rotunda" ? "ramp parcels" : "ramp marble";
    for (const p of boostRamp(-b.e, b.n, -b.to, { launch: b.launch, y: HALL, tint: "#d8a850" }))
      prims.push(p.t === "hull" ? { ...p, skin: kind } : p);
  }
  prims.push(boostPad(50, 0, 0, 5, 12, HALL), boostPad(-50, 0, 180, 5, 12, HALL));

  const dress = stationDress();
  prims.push(...dress.prims);

  const spawn = (e: number, n: number, to: number, y = 0): { p: P3; yaw: number } => ({
    p: at(e, y + 1.2, n),
    yaw: -to,
  });
  return {
    name: "station",
    size: 2 * TN,
    // (a ramp is one surface: its road, its flanks and its underside)
    prims: prims.map((p) =>
      p.t === "ramp" ? { ...p, strip: true, soffit: true, courses: p.p[1] < 1 ? [0, HALL] : [HALL, HALL + MEZZ.h] } : p,
    ),
    lights: dress.lights,
    storeys: [0, HALL],
    packed: true,
    trains: STATION_TRAINS,
    fence: { hx: 74.4, hz: HN },
    boards: { y: HALL + VAULT.foot, hx: HE + 1, hz: HN + 1, band: false },
    spawns: [
      spawn(50, -18, 180, HALL),
      spawn(-51, -32, 0, HALL),
      spawn(-16, 55, -90, HALL),
      spawn(16, -55, 90, HALL),
      spawn(31, 34, 180),
      spawn(-15, -58, 90),
      spawn(52, 13, 180),
      spawn(-52, -13, 0),
    ],
    respawns: [
      spawn(50, 24, 180, HALL),
      spawn(-62, 64, 90, HALL),
      spawn(60, -68, -60, HALL),
      spawn(42, 62, -90, HALL),
      spawn(-28, 60, 90),
      spawn(28, -60, -90),
      spawn(-63, -28, 180),
      spawn(4, 26, 90),
    ],
    weapons: [
      { p: at(0, HALL + CATWALK.h + 1.2, 69), kind: "rocket" },
      { p: at(64, HALL + LEDGE.h + 1.2, 58), kind: "plasma" },
      { p: at(0, HALL + MEZZ.h + 1.2, -68), kind: "missile" },
      { p: at(-52, HALL + 1.2, 34), kind: "gatling" },
      { p: at(-18, 1.2, 28.5), kind: "sonic" },
      { p: at(-61, 1.2, 58), kind: "grenade" },
      { p: at(58, 1.2, 60), kind: "mine" },
      { p: at(-31, 1.2, -14), kind: "ram" },
    ],
    powerSpots: [
      // (on the rotunda's far side from the ramp: you drive round the lantern for it)
      at(0, HALL + R.h + 1.2, -8.5),
      at(-64, HALL + SILL.h + 1.2, -12),
      at(34, HALL + 1.2, -40),
      at(18, 1.2, -28.5),
      at(64, 1.2, -54),
    ],
    powers: ["repair", "shield", "invis"],
  };
}
