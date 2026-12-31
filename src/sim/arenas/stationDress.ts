// What the Station is made of beyond its floors and walls (docs/arenas.md "10. STATION"): all of it drawn and baked only, but for
// the few things that say so. Upstairs stone, marble, brass and walnut, well kept; downstairs tile, concrete, pipes and what
// people left there. Every baked lamp hangs in a fitting made here. Plan directions (e east, n north) as in station.ts.
//   Skins starting with "s-" name the material outright (data/textures.json arenas.station.skins).
import * as dm from "../dmath.ts";
import { Mat, type ArenaDef, type Prim } from "../arena.ts";
import { named, type P2, type P3 } from "./kit.ts";
import { rng } from "./props.ts";
import { boardBack, bundled, hallGoods, platformGoods } from "./stationGoods.ts";
import { cabinet, fourSides, panel, round, wide, type Pic } from "./stationArt.ts";
import {
  at,
  BED,
  BOARD,
  bx,
  CATWALK,
  HALL,
  HE,
  HN,
  LEDGE,
  MEZZ,
  PN,
  type Rect,
  ROTUNDA,
  JUMPS,
  jumpAt,
  signalAt,
  SILL,
  SLAB,
  STAIRS,
  TN,
  TRACK,
  VAULT,
  WELLS,
  windowFoot,
  WINDOWS,
} from "./station.ts";

type Light = NonNullable<ArenaDef["lights"]>[number];
const RAD = Math.PI / 180;
/** The long walls' stone stands this far behind the face that stops the cars: pilasters and frames come up to it. */
export const REVEAL = 0.45;
export const vaultAt = (e: number): number => HALL + VAULT.foot + (VAULT.crown - VAULT.foot) * (1 - (e / HE) ** 2);

/** The platforms' indicators: plan (e, n) and which track (0, 1); what they say is the view's (src/view/stationDress.ts). */
export const INDICATORS: [number, number, 0 | 1][] = [
  [-33, 40, 0],
  [-33, -20, 0],
  [-51, 22, 0],
  [-51, -44, 0],
  [33, 20, 1],
  [33, -40, 1],
  [51, 44, 1],
  [51, -22, 1],
];

const WARM = "#ffca8c",
  HALLW = "#ffe4c4",
  TUBE = "#f0ffe6",
  TUBE2 = "#cfe6ff",
  SODIUM = "#ff9a48";
/** Glass that has yellowed and grown a skin of soot. */
const SICK = "#f1f2b4";
/** The tubes that come and go, in four sets that each keep a time of their own: far apart, so that nobody sees two agree. */
export const FLICKS: { color: string; power: number; at: P2[] }[] = [
  { color: "#eef0b0", power: 4400, at: [[-1, -26], [-52, 9], [61, 40]] },
  { color: "#ff9a48", power: 3600, at: [[-31, -42], [52, -20], [2, 60]] },
  { color: "#c8dcff", power: 4400, at: [[31, 38], [-64, 40], [-12, -66]] },
  { color: "#eaffd8", power: 5200, at: [[-31, 30], [31, -58], [66, -44]] },
]; // prettier-ignore
const IRON = "#3a342c";

export const s = (skin: string, tint?: string) => ({
  skin: `s-${skin}`,
  mat: Mat.Trim,
  topMat: Mat.Trim,
  deco: true,
  ...(tint ? { tint } : {}),
});
/** A lens: glows in its colour. */
export const lens = (tint: string) => ({ mat: Mat.Glow, topMat: Mat.Glow, deco: true, tint });

/** The hull between two outlines on parallel upright planes (e fixed) or (n fixed): `flat` gives (along, y). */
export function plate(alongN: boolean, d0: number, d1: number, pts: P2[], look: object): Prim {
  const f = (d: number): P3[] => pts.map(([a, y]) => (alongN ? at(d, y, a) : at(a, y, d)));
  const A = f(d0),
    B = f(d1),
    k = pts.length;
  return {
    t: "hull",
    p: [0, 0, 0],
    faces: [A, B, ...A.map((_, q): P3[] => [A[q], A[(q + 1) % k], B[(q + 1) % k], B[q]])],
    ...look,
  } as Prim;
}

export function stationDress(): { prims: Prim[]; lights: Light[] } {
  const P: Prim[] = [];
  const L: Light[] = [];
  const Q = rng(2049);
  const pick = <T>(l: readonly T[]): T => l[Math.floor(Q() * l.length)];
  const inHole = (e: number, n: number, m = 0): boolean =>
    [...STAIRS.map((q) => q.hole), ...WELLS].some((h) => e > h[0] - m && e < h[1] + m && n > h[2] - m && n < h[3] + m);
  /** What of a..b lies in none of the cuts. */
  const left = (a: number, b: number, cuts: P2[]): P2[] => {
    let out: P2[] = [[a, b]];
    for (const [c0, c1] of cuts)
      out = out.flatMap(([p, q]): P2[] =>
        (
          [
            [p, Math.min(q, c0)],
            [Math.max(p, c1), q],
          ] as P2[]
        ).filter(([x, y]) => y - x > 0.3),
      );
    return out;
  };

  // ══ the hall ══

  // ── the long walls ──
  const W = WINDOWS,
    r = W.w / 2,
    top = HALL + W.wall;
  for (const side of [-1, 1] as const) {
    /** A box on the wall, from d0 to d1 in front of its stone. */
    const on = (d0: number, d1: number, y0: number, y1: number, n0: number, n1: number, look: object): Prim => {
      const a = side * (HE + REVEAL - d0),
        b = side * (HE + REVEAL - d1);
      return bx(Math.min(a, b), Math.max(a, b), y0, y1, n0, n1, look);
    };
    const D = side < 0 ? SILL : LEDGE,
      hole = side < 0 ? STAIRS[2].hole : STAIRS[3].hole;
    // the strip of floor in the wall's reveal
    for (const [a, b] of left(-HN, HN, [[hole[2], hole[3]]]))
      P.push(on(0, REVEAL, HALL - SLAB, HALL, a, b, s("verde")));
    // the foot: green marble with a brass bead, not behind the raised floor nor over the ramp's hole
    for (const [a, b] of left(-HN, HN, [
      [hole[2], hole[3]],
      [D.n0, D.n1],
    ]))
      P.push(
        on(0, 0.3, HALL, HALL + 1.15, a, b, s("verde")),
        on(0, 0.36, HALL + 1.15, HALL + 1.23, a, b, s("brass")),
        on(0, 0.42, HALL, HALL + 0.22, a, b, s("trim")),
      );
    // the frieze and the cornice under the vault
    P.push(
      on(0, 0.3, top - 2, top - 0.4, -HN, HN, { ...s("frieze") }),
      on(0, 0.5, top - 2.12, top - 2, -HN, HN, s("trim")),
      on(0, 0.62, top - 0.4, top - 0.22, -HN, HN, s("trim")),
      on(0, 0.95, top - 0.22, top, -HN, HN, s("trim")),
      on(0, 0.7, top - 0.29, top - 0.22, -HN, HN, s("brass")),
    );
    const ends = [-HN, ...W.n.slice(0, -1).map((n) => n + 12.5), HN];
    // the piers between the windows: two pilasters each (one at the ends), a sconce between them
    for (const [i, c] of ends.entries()) {
      const foot = c > D.n0 && c < D.n1 ? HALL + D.h : HALL;
      const over = c > hole[2] - 1 && c < hole[3] + 1 && foot === HALL;
      const at2 = i === 0 ? [1.6] : i === ends.length - 1 ? [-1.6] : [-3.3, 3.3];
      for (const o of at2) {
        const n = c + o;
        const y0 = over && n > hole[2] && n < hole[3] ? HALL - SLAB : foot;
        P.push(
          on(0, 0.34, y0 + 0.9, top - 3.6, n - 0.8, n + 0.8, s("trim")),
          on(0, 0.22, y0 + 1.3, top - 4.4, n - 0.5, n + 0.5, s("stone")),
          on(0, 0.42, y0, y0 + 0.9, n - 0.95, n + 0.95, s("verde")),
          on(0, 0.44, y0 + 0.9, y0 + 1.0, n - 0.98, n + 0.98, s("brass")),
          on(0, 0.42, top - 3.6, top - 3.4, n - 0.92, n + 0.92, s("brass")),
          on(0, 0.52, top - 3.4, top - 2.12, n - 1.05, n + 1.05, s("trim")),
        );
      }
      if (i > 0 && i < ends.length - 1) {
        sconce(side * (HE + REVEAL), foot + 5.2, c, -side * 90);
        // what hangs there
        const art =
          side < 0
            ? (["p_chinook", "p_north", "p_wheat", "p_badlands", "p_rodeo"] as Pic[])
            : (["p_smash", "p_krono", "p_coffee", "p_nova", "p_hand"] as Pic[]);
        if (!over && !(side > 0 && (c === 25 || c === 50)))
          framed(art[i - 1], side * (HE + REVEAL), foot + 2.75, c, 1.75, -side * 90);
      }
    }
    // the windows' stone and iron
    for (const n of W.n) {
      const f = HALL + windowFoot(side, n),
        sp = HALL + W.spring;
      P.push(
        on(0, 0.42, f - 0.38, f, n - r - 0.5, n + r + 0.5, s("trim")),
        on(0, 0.3, f - 0.62, f - 0.38, n - r - 0.2, n + r + 0.2, s("trim")),
      );
      for (const o of [-1, 1]) P.push(on(0, 0.2, f, sp, n + o * (r + 0.3) - 0.3, n + o * (r + 0.3) + 0.3, s("trim")));
      const K = 14,
        ring = (rr: number, j: number): P2 => {
          const a = Math.PI * (1 - j / K);
          return [n + dm.cos(a) * rr, sp + dm.sin(a) * rr];
        };
      const e0 = side * (HE + REVEAL),
        in1 = side * (HE + REVEAL - 0.2);
      for (let j = 0; j < K; j++)
        P.push(
          plate(true, e0, in1, [ring(r, j), ring(r, j + 1), ring(r + 0.6, j + 1), ring(r + 0.6, j)], {
            ...s("trim"),
            courses: [HALL, top],
          }),
        );
      P.push(on(0, 0.34, sp + r - 0.15, sp + r + 1.0, n - 0.42, n + 0.42, s("trim")));
      // the iron: uprights, bars, a stouter frame that quarters it, a fan in the arch
      const ie = side * (HE + REVEAL + 0.55);
      const bar = (n0: number, n1: number, y0: number, y1: number, d: number): Prim =>
        bx(Math.min(ie - d, ie + d), Math.max(ie - d, ie + d), y0, y1, n0, n1, {
          ...s("iron", IRON),
          tag: "window iron",
        });
      for (let q = 1; q < 10; q++) {
        const x = n - r + (W.w * q) / 10,
          big = q === 5 || q === 2 || q === 8;
        const h = sp + (big ? Math.sqrt(Math.max(0, r * r - (x - n) ** 2)) : 0);
        P.push(bar(x - (big ? 0.09 : 0.035), x + (big ? 0.09 : 0.035), f, h, big ? 0.12 : 0.06));
      }
      const rows = Math.max(2, Math.round((sp - f) / 1.55));
      for (let q = 0; q <= rows; q++) {
        const y = f + ((sp - f) * q) / rows,
          big = q === 0 || q === rows;
        P.push(bar(n - r, n + r, y - (big ? 0.12 : 0.035), y + (big ? 0.12 : 0.035), big ? 0.14 : 0.06));
      }
      for (const rr of [2.6, 5.1])
        for (let j = 0; j < 12; j++) {
          const p = (q: number, R: number): P2 => [
            n + dm.cos(Math.PI * (1 - q / 12)) * R,
            sp + dm.sin(Math.PI * (1 - q / 12)) * R,
          ];
          P.push(
            plate(
              true,
              ie - 0.06,
              ie + 0.06,
              [p(j, rr - 0.05), p(j + 1, rr - 0.05), p(j + 1, rr + 0.05), p(j, rr + 0.05)],
              s("iron", IRON),
            ),
          );
        }
      for (const deg of [22.5, 45, 67.5, 112.5, 135, 157.5]) {
        const c = dm.cos(deg * RAD),
          sn = dm.sin(deg * RAD),
          w = 0.05;
        P.push(
          plate(
            true,
            ie - 0.06,
            ie + 0.06,
            [
              [n + c * 2.6 - sn * w, sp + sn * 2.6 + c * w],
              [n + c * 2.6 + sn * w, sp + sn * 2.6 - c * w],
              [n + c * r + sn * w, sp + sn * r - c * w],
              [n + c * r - sn * w, sp + sn * r + c * w],
            ],
            s("iron", IRON),
          ),
        );
      }
    }
  }

  /** A brass wall lamp with an opal globe: (e, n) on the wall's face, looking `to`. */
  function sconce(e: number, y: number, n: number, to: number, power = 4600): void {
    const dx = dm.sin(to * RAD),
      dn = dm.cos(to * RAD);
    const o = (d: number): P2 => [e + dx * d, n + dn * d];
    const b = (d0: number, d1: number, y0: number, y1: number, half: number, look: object) => {
      const [a, c] = [o(d0), o(d1)];
      P.push(
        bx(
          Math.min(a[0], c[0]) - Math.abs(dn) * half,
          Math.max(a[0], c[0]) + Math.abs(dn) * half,
          y0,
          y1,
          Math.min(a[1], c[1]) - Math.abs(dx) * half,
          Math.max(a[1], c[1]) + Math.abs(dx) * half,
          look,
        ),
      );
    };
    b(0, 0.07, y - 0.55, y + 0.55, 0.16, s("brass"));
    b(0.05, 0.5, y - 0.36, y - 0.28, 0.04, s("brass"));
    const [ge, gn] = o(0.5);
    P.push(
      {
        t: "lathe",
        p: at(ge, y - 0.32, gn),
        prof: [
          [0, 0],
          [0.13, 0.02],
          [0.09, 0.1],
          [0.16, 0.16],
        ],
        seg: 10,
        ...s("brass"),
      } as Prim,
      { t: "lathe", p: at(ge, y - 0.16, gn), prof: globe(0.24), seg: 12, ...lens(HALLW) } as Prim,
      {
        t: "lathe",
        p: at(ge, y + 0.3, gn),
        prof: [
          [0.12, 0],
          [0.05, 0.08],
          [0.02, 0.2],
          [0, 0.22],
        ],
        seg: 8,
        ...s("brass"),
      } as Prim,
    );
    const [le, ln] = o(0.95);
    L.push({ p: at(le, y + 0.1, ln), color: HALLW, power, r: 0.35, tag: "hall" });
  }
  /** A picture in a brass frame on a wall. */
  function framed(pic: Pic, e: number, y: number, n: number, w: number, to: number, out = 0.09): void {
    const h = w / wide(pic),
      dx = dm.sin(to * RAD),
      dn = dm.cos(to * RAD);
    const strip = (u0: number, u1: number, y0: number, y1: number) => {
      // (u along the wall, to the right of who looks at it)
      const p = (u: number, d: number): P2 => [e + dx * d - dn * u, n + dn * d + dx * u];
      const [a, c] = [p(u0, 0), p(u1, out + 0.04)];
      P.push(
        bx(Math.min(a[0], c[0]), Math.max(a[0], c[0]), y0, y1, Math.min(a[1], c[1]), Math.max(a[1], c[1]), s("brass")),
      );
    };
    strip(-w / 2 - 0.1, w / 2 + 0.1, y + h / 2, y + h / 2 + 0.1);
    strip(-w / 2 - 0.1, w / 2 + 0.1, y - h / 2 - 0.1, y - h / 2);
    strip(-w / 2 - 0.1, -w / 2, y - h / 2, y + h / 2);
    strip(w / 2, w / 2 + 0.1, y - h / 2, y + h / 2);
    P.push(panel(pic, e + dx * out, y, n + dn * out, w, to));
  }

  // ── the end walls ──
  for (const side of [-1, 1] as const) {
    const on = (d0: number, d1: number, y0: number, y1: number, e0: number, e1: number, look: object): Prim => {
      const a = side * (HN - d0),
        b = side * (HN - d1);
      return bx(e0, e1, y0, y1, Math.min(a, b), Math.max(a, b), look);
    };
    const cover: P2[] = side < 0 ? [[MEZZ.e0 - MEZZ.stair, MEZZ.e1 + MEZZ.stair]] : [[LEDGE.e0, LEDGE.e1]];
    for (const [a, b] of left(-HE, HE, cover))
      P.push(on(0, 0.12, HALL, HALL + 1.15, a, b, s("verde")), on(0, 0.15, HALL + 1.15, HALL + 1.23, a, b, s("brass")));
    P.push(
      on(0, 0.3, top - 2, top - 0.4, -HE, HE, s("frieze")),
      on(0, 0.62, top - 0.4, top - 0.22, -HE, HE, s("trim")),
      on(0, 0.95, top - 0.22, top, -HE, HE, s("trim")),
      on(0, 0.7, top - 0.29, top - 0.22, -HE, HE, s("brass")),
    );
    for (const e of [-66, -50, -34, 34, 50, 66]) {
      const y0 =
        side > 0
          ? Math.abs(e) < 40
            ? HALL + CATWALK.h
            : e > 57
              ? HALL + LEDGE.h
              : HALL
          : Math.abs(e) < 47
            ? HALL + 4.5
            : HALL;
      P.push(
        on(0, 0.14, y0, top - 3.4, e - 1.1, e + 1.1, s("trim")),
        on(0, 0.3, top - 3.4, top - 2.12, e - 1.35, e + 1.35, s("trim")),
        on(0, 0.2, top - 3.6, top - 3.4, e - 1.2, e + 1.2, s("brass")),
      );
    }
    // the lunette over the cornice: a carved arch following the vault, the terminal's name cut into it
    P.push({
      t: "sweep",
      path: Array.from({ length: 29 }, (_, i) => {
        const e = -HE + (2 * HE * i) / 28;
        return at(e, vaultAt(e), side * (HN - 0.35));
      }),
      prof: [...(side < 0 ? [[-0.35, 0.01]] : []), [-0.35, -1.3], [0.35, -1.3], ...(side > 0 ? [[0.35, 0.01]] : [])],
      ...s("trim"),
    } as Prim);
    P.push(panel("MERIDIAN TERMINAL", 0, HALL + 25.6, side * (HN - 0.05), 36, side > 0 ? 180 : 0));
    P.push(
      on(0, 0.2, HALL + 22.6, HALL + 22.8, -19, 19, s("brass")),
      on(0, 0.2, HALL + 28.4, HALL + 28.6, -19, 19, s("brass")),
    );
  }
  // the south wall over the mezzanine: a great clock between the travel paintings
  {
    const y = HALL + 14.2,
      n = -HN;
    P.push(
      {
        t: "lathe",
        p: at(0, y, n),
        prof: [
          [3.1, 0],
          [3.1, 0.35],
          [3.7, 0.35],
          [4.1, 0.1],
          [4.1, 0],
        ],
        seg: 40,
        tilt: [90, 0],
        ...s("trim"),
      } as Prim,
      {
        t: "lathe",
        p: at(0, y, n),
        prof: [
          [2.95, 0],
          [2.95, 0.42],
          [3.15, 0.42],
          [3.15, 0],
        ],
        seg: 40,
        tilt: [90, 0],
        ...s("brass"),
      } as Prim,
      round("clock", 0, y, n + 0.08, 3.05, 0),
    );
    L.push({ p: at(0, y, n + 2.4), color: HALLW, power: 5200, r: 0.8, tag: "hall" });
    (["p_badlands", "p_north", "p_wheat", "p_chinook"] as Pic[]).forEach((q, i) => {
      const e = [-28, -13.5, 13.5, 28][i];
      framed(q, e, HALL + 13.6, n, 5.2, 0, 0.16);
      L.push({
        p: at(e, HALL + 18.6, n + 2),
        at: at(e, HALL + 12.5, n),
        angle: 70,
        color: HALLW,
        power: 5200,
        r: 0.2,
        tag: "hall",
      });
      P.push(
        bx(e - 1, e + 1, HALL + 18.6, HALL + 18.75, n, n + 1.5, s("brass")),
        bx(e - 0.9, e + 0.9, HALL + 18.52, HALL + 18.6, n + 1.2, n + 1.5, lens(HALLW)),
      );
    });
  }
  // the street doors under the catwalk: three walnut pairs in stone, glazed, a lamp over each
  for (const e of [-26, 0, 26]) {
    const n = HN;
    P.push(
      bx(e - 3.3, e - 2.6, HALL, HALL + 6.4, n - 0.16, n, s("trim")),
      bx(e + 2.6, e + 3.3, HALL, HALL + 6.4, n - 0.16, n, s("trim")),
      bx(e - 3.6, e + 3.6, HALL + 6.4, HALL + 7.2, n - 0.3, n, s("trim")),
      bx(e - 2.6, e + 2.6, HALL, HALL + 6.4, n - 0.07, n, s("walnut")),
      bx(e - 0.04, e + 0.04, HALL, HALL + 4.6, n - 0.1, n, s("brass")),
      bx(e - 2.6, e + 2.6, HALL + 4.55, HALL + 4.75, n - 0.13, n, s("walnut")),
    );
    for (const o of [-1, 1]) {
      P.push(
        bx(e + o * 1.3 - 0.95, e + o * 1.3 + 0.95, HALL + 1.5, HALL + 4.1, n - 0.09, n, lens("#7a5a34")),
        bx(e + o * 1.3 - 0.05, e + o * 1.3 + 0.05, HALL + 1.5, HALL + 4.1, n - 0.12, n, s("walnut")),
        bx(e + o * 1.3 - 1.1, e + o * 1.3 + 1.1, HALL + 0.12, HALL + 0.75, n - 0.09, n, s("brass")),
        bx(e + o * 0.22 - 0.04, e + o * 0.22 + 0.04, HALL + 1.5, HALL + 2.7, n - 0.16, n - 0.1, s("brass")),
        bx(e + o * 1.3 - 1.05, e + o * 1.3 + 1.05, HALL + 4.95, HALL + 6.2, n - 0.09, n, lens("#8a683c")),
      );
    }
    sconce(e - 4.6, HALL + 4.2, n, 180, 1900);
    sconce(e + 4.6, HALL + 4.2, n, 180, 1900);
  }
  for (const [pic, e] of [
    ["p_hand", -13],
    ["p_coffee", 13],
  ] as [Pic, number][])
    framed(pic, e, HALL + 3.1, HN, 2.3, 180);

  // ── the vault: ribs from the piers, the painting's frame, lamps ──
  for (const n of [-HN + 0.5, -50, -25, 0, 25, 50, HN - 0.5])
    // (each one piece, open where it meets the vault: in lengths, their hidden ends took the daylight over it)
    for (const [h, w, m] of [
      [0.95, 0.9, "trim"],
      [1.08, 0.32, "brass"],
    ] as [number, number, string][])
      P.push({
        t: "sweep",
        path: Array.from({ length: 29 }, (_, i) => {
          const e = -HE + (2 * HE * i) / 28;
          return at(e, vaultAt(e), n);
        }),
        prof: [
          [-w, m === "brass" ? -0.93 : 0.01],
          [-w, -h],
          [w, -h],
          [w, m === "brass" ? -0.93 : 0.01],
        ],
        ...s(m),
      } as Prim);
  for (const e of [-35, 35])
    P.push(
      bx(e - 0.7, e + 0.7, vaultAt(e) - 0.75, vaultAt(e) + 0.2, -HN, HN, s("trim")),
      bx(e - 0.25, e + 0.25, vaultAt(e) - 0.87, vaultAt(e) - 0.7, -HN, HN, s("brass")),
    );

  // ── six chandeliers: two brass rings of globes on chains, over any flight ──
  for (const e of [-21, 21])
    for (const n of [-50, 0, 50]) {
      const y = HALL + 23.5;
      P.push(bx(e - 0.05, e + 0.05, y, vaultAt(e), n - 0.05, n + 0.05, s("brass")));
      P.push({
        t: "lathe",
        p: at(e, y - 0.6, n),
        prof: [
          [0, 0],
          [0.35, 0.2],
          [0.55, 0.7],
          [0.3, 1.2],
          [0.12, 1.9],
          [0, 2],
        ],
        seg: 14,
        ...s("brass"),
      } as Prim);
      for (const [R, h, k] of [
        [3.1, 0, 14],
        [1.8, 1.1, 8],
      ]) {
        P.push({
          t: "lathe",
          p: at(e, y + h, n),
          prof: [
            [R - 0.12, 0],
            [R + 0.12, 0],
            [R + 0.16, 0.14],
            [R + 0.12, 0.28],
            [R - 0.12, 0.28],
            [R - 0.12, 0],
          ],
          seg: 28,
          ...s("brass"),
        } as Prim);
        for (let i = 0; i < k; i++) {
          const a = (i / k) * Math.PI * 2;
          P.push({
            t: "lathe",
            p: at(e + dm.sin(a) * R, y + h + 0.3, n + dm.cos(a) * R),
            prof: globe(0.27),
            seg: 8,
            ...lens(HALLW),
          } as Prim);
        }
        for (let i = 0; i < 4; i++) {
          const a = (i / 4 + 0.125) * Math.PI * 2;
          P.push({
            t: "sweep",
            path: [at(e + dm.sin(a) * R, y + h + 0.2, n + dm.cos(a) * R), at(e, y + 3.4, n)],
            prof: [
              [-0.03, -0.03],
              [0.03, -0.03],
              [0.03, 0.03],
              [-0.03, 0.03],
            ],
            shut: true,
            ...s("brass"),
          } as Prim);
        }
      }
      L.push({ p: at(e, y - 0.9, n), color: HALLW, power: 17000, r: 2.4, tag: "hall" });
    }

  // ── the rotunda: marble below, a cornice of brass, eight columns and a dome under the four-faced clock ──
  {
    const R = ROTUNDA,
      y = HALL + R.h,
      ring = (prof: P2[], look: object, y0 = HALL, seg = 40): Prim =>
        ({ t: "lathe", p: at(0, y0, 0), prof, seg, ...look }) as Prim;
    P.push(
      ring(
        [
          [R.drum + 0.5, 0],
          [R.drum + 0.5, 0.5],
          [R.drum + 0.32, 0.62],
          [R.drum, 0.7],
        ],
        s("verde"),
      ),
      ring(
        [
          [R.drum + 0.34, 0.6],
          [R.drum + 0.4, 0.66],
          [R.drum + 0.34, 0.72],
        ],
        s("brass"),
      ),
      ring(
        [
          [R.drum, 5.1],
          [R.drum + 0.25, 5.2],
          [R.drum + 0.25, 5.45],
          [R.drum + 0.1, 5.5],
          [R.drum + 0.1, 6.0],
        ],
        s("trim"),
      ),
      // the cornice: from the drum out under the roof, a brass edge that shows where it ends
      ring(
        [
          [R.drum + 0.1, 6.0],
          [R.drum + 1.6, 6.35],
          [R.drum + 2.2, 6.75],
          [R.roof - 1.2, 6.95],
          [R.roof - 0.4, 7.2],
        ],
        s("plaster"),
      ),
      ring(
        [
          [R.roof, 7.2],
          [R.roof + 0.14, 7.28],
          [R.roof + 0.14, 7.9],
          [R.roof, 8.0],
        ],
        s("brass"),
        HALL,
        48,
      ),
    );
    for (let i = 0; i < 24; i++) {
      // brackets under it
      const a = ((i + 0.5) / 24) * Math.PI * 2,
        u: P2 = [dm.sin(a), dm.cos(a)],
        v: P2 = [u[1], -u[0]];
      const q = (d: number, w: number, h: number): P3 => at(u[0] * d + v[0] * w, HALL + h, u[1] * d + v[1] * w);
      const A = [
        q(R.drum, -0.16, 5.5),
        q(R.drum + 0.5, -0.16, 5.55),
        q(R.roof - 1.3, -0.16, 6.75),
        q(R.roof - 1.3, -0.16, 7.15),
        q(R.drum, -0.16, 7.15),
      ];
      const B = [
        q(R.drum, 0.16, 5.5),
        q(R.drum + 0.5, 0.16, 5.55),
        q(R.roof - 1.3, 0.16, 6.75),
        q(R.roof - 1.3, 0.16, 7.15),
        q(R.drum, 0.16, 7.15),
      ];
      P.push({
        t: "hull",
        p: [0, 0, 0],
        faces: [A, B, ...A.map((_, k): P3[] => [A[k], A[(k + 1) % 5], B[(k + 1) % 5], B[k]])],
        ...s("trim"),
      } as Prim);
      if (i % 3 === 1) {
        const [e, n] = [u[0] * (R.drum + 3.4), u[1] * (R.drum + 3.4)];
        P.push(
          { t: "lathe", p: at(e, HALL + 6.38, n), prof: globe(0.24), seg: 10, ...lens(WARM) } as Prim,
          bx(e - 0.04, e + 0.04, HALL + 6.8, HALL + 7.1, n - 0.04, n + 0.04, s("brass")),
        );
        L.push({ p: at(e, HALL + 6.1, n), color: WARM, power: 2600, r: 0.3, tag: "shop" });
      }
    }
    for (let i = 0; i < 8; i++) {
      // round the drum: windows of the information desk between pilasters
      const deg = i * 45 + 22.5,
        a = deg * RAD;
      const [e, n] = [dm.sin(a) * (R.drum + 0.03), dm.cos(a) * (R.drum + 0.03)];
      if (i % 2) P.push(panel("ticket", e * 0.985, HALL + 2.95, n * 0.985, 4.4, deg));
      else
        framed(
          (["p_hand", "p_boots", "p_zapra", "p_krono"] as Pic[])[i / 2],
          e * 0.99,
          HALL + 3.0,
          n * 0.99,
          2.1,
          deg,
          0.14,
        );
      const b = i * 45 * RAD;
      P.push({
        t: "box",
        p: at(dm.sin(b) * (R.drum + 0.06), HALL + 2.9, dm.cos(b) * (R.drum + 0.06)),
        s: [0.9, 4.5, 0.34],
        yaw: -i * 45,
        ...s("trim"),
      } as Prim);
    }
    for (const to of [0, 90, 180, 270]) {
      const a = to * RAD;
      P.push(
        cabinet(
          "INFORMATION",
          dm.sin(a) * (R.roof - 0.9),
          HALL + 5.9,
          dm.cos(a) * (R.roof - 0.9),
          4.4,
          4.4 / wide("INFORMATION"),
          0.16,
          to,
          "s_black",
          true,
        ),
      );
      for (const o of [-1.7, 1.7])
        P.push(
          bx(
            dm.sin(a) * (R.roof - 0.9) + dm.cos(a) * o - 0.025,
            dm.sin(a) * (R.roof - 0.9) + dm.cos(a) * o + 0.025,
            HALL + 6.6,
            HALL + 7.2,
            dm.cos(a) * (R.roof - 0.9) - dm.sin(a) * o - 0.025,
            dm.cos(a) * (R.roof - 0.9) - dm.sin(a) * o + 0.025,
            s("brass"),
          ),
        );
    }
    // the lantern on the roof: its drum, the columns, the entablature, the clock's cube and a dome
    const l = R.lantern;
    P.push(
      ring(
        [
          [l + 0.35, 0],
          [l + 0.35, 0.35],
          [l + 0.05, 0.6],
          [l + 0.05, 1.5],
          [l + 0.25, 1.6],
          [l + 0.25, 1.85],
        ],
        s("verde"),
        y,
        32,
      ),
      ring(
        [
          [l + 0.28, 1.85],
          [l + 0.32, 1.92],
          [l + 0.28, 2.0],
        ],
        s("brass"),
        y,
        32,
      ),
      ring(
        [
          [l + 0.05, 5.4],
          [l + 0.4, 5.6],
          [l + 0.4, 6.1],
          [l + 0.6, 6.3],
          [l + 0.6, 6.55],
          [0.5, 6.9],
        ],
        s("trim"),
        y,
        32,
      ),
      ring(
        [
          [l + 0.62, 6.42],
          [l + 0.68, 6.5],
          [l + 0.62, 6.58],
        ],
        s("brass"),
        y,
        32,
      ),
    );
    for (let i = 0; i < 8; i++) {
      const a = ((i + 0.5) / 8) * Math.PI * 2;
      P.push({
        t: "cyl",
        p: at(dm.sin(a) * (l + 0.1), y + 1.85, dm.cos(a) * (l + 0.1)),
        r: 0.2,
        h: 3.6,
        seg: 10,
        ...s("brass"),
      } as Prim);
      const b = (i / 8) * Math.PI * 2;
      P.push({
        t: "box",
        p: at(dm.sin(b) * (l - 0.1), y + 3.6, dm.cos(b) * (l - 0.1)),
        s: [1.3, 2.9, 0.1],
        yaw: -b / RAD,
        ...lens("#6a4a26"),
      } as Prim);
    }
    const c = y + 9.35;
    P.push(
      bx(-1.75, 1.75, c - 1.95, c + 1.95, -1.75, 1.75, s("walnut")),
      ring(
        [
          [2.3, 0],
          [2.3, 0.25],
          [1.9, 0.5],
          [1.7, 1.2],
          [1.1, 2.0],
          [0.4, 2.5],
          [0.18, 3.2],
          [0, 3.9],
        ],
        s("brass"),
        c + 1.95,
        24,
      ),
      ring(
        [
          [2.4, 0],
          [2.4, 0.22],
          [2.0, 0.4],
        ],
        s("brass"),
        c - 2.35,
        24,
      ),
      fourSides("clock", 0, c, 0, 3.3, 1.79),
    );
    for (const [e, n] of [
      [-1.72, -1.72],
      [1.72, -1.72],
      [1.72, 1.72],
      [-1.72, 1.72],
    ])
      P.push(bx(e - 0.16, e + 0.16, c - 1.95, c + 1.95, n - 0.16, n + 0.16, s("brass")));
    for (const to of [45, 135, 225, 315])
      L.push({
        p: at(dm.sin(to * RAD) * 4.2, c + 0.4, dm.cos(to * RAD) * 4.2),
        color: "#fff0cc",
        power: 3000,
        r: 0.8,
        tag: "sign",
      });
  }

  // ── the four piers ──
  for (const e of [-46, 46])
    for (const n of [-52, 52]) {
      const h = vaultAt(e);
      const bar = (o: number, y0: number, y1: number, look: object) =>
        P.push(bx(e - 1.8 - o, e + 1.8 + o, y0, y1, n - 1.8 - o, n + 1.8 + o, look));
      bar(0.12, HALL, HALL + 1.1, s("verde"));
      bar(0.15, HALL + 1.1, HALL + 1.2, s("brass"));
      bar(0.1, HALL + 18.2, HALL + 18.4, s("brass"));
      bar(0.35, HALL + 18.4, HALL + 20, s("frieze"));
      bar(0.55, HALL + 20, HALL + 20.4, s("trim"));
      bar(0, HALL + 20.4, h + 0.2, s("trim"));
      for (const to of [0, 90, 180, 270]) {
        const a = to * RAD;
        const f: P2 = [e + dm.sin(a) * 1.8, n + dm.cos(a) * 1.8];
        sconce(f[0], HALL + 5.6, f[1], to, 4200);
        const west = to % 180 === 0;
        P.push(
          panel(
            west ? (e < 0 ? "TO TRACK 1" : "TO TRACK 2") : "TO TRACKS",
            f[0] + dm.sin(a) * 0.05,
            HALL + 3.6,
            f[1] + dm.cos(a) * 0.05,
            2.9,
            to,
          ),
        );
      }
    }

  // ── the ticket hall under the east ledge: windows, open and shut, a carved name over them ──
  {
    const e = LEDGE.e0;
    P.push(
      bx(e - 0.1, e, HALL, HALL + 0.45, LEDGE.n0, LEDGE.n1, s("verde")),
      bx(e - 0.12, e, HALL + 5.35, HALL + 5.6, LEDGE.n0, LEDGE.n1, s("trim")),
      bx(e - 0.08, e, HALL + 5.6, HALL + 7.2, LEDGE.n0, LEDGE.n1, s("frieze")),
      bx(e - 0.16, e, HALL + 7.2, HALL + 7.85, LEDGE.n0, LEDGE.n1, s("trim")),
      bx(e - 0.18, e, HALL + 7.85, HALL + 8.0, LEDGE.n0, LEDGE.n1, s("brass")),
    );
    const k = 14,
      w = (LEDGE.n1 - LEDGE.n0) / k;
    for (let i = 0; i < k; i++) {
      const n = LEDGE.n0 + w * (i + 0.5);
      const shut = [1, 4, 5, 9, 12].includes(i);
      P.push(panel(shut ? "ticketshut" : "ticket", e - 0.04, HALL + 0.45 + w * 0.475, n, w, 270, w * 0.95));
      if (!shut) L.push({ p: at(e - 1.5, HALL + 3.1, n), color: WARM, power: 1500, r: 0.4, tag: "shop" });
      P.push(bx(e - 0.1, e, HALL + 5.4, HALL + 5.52, n - 0.6, n + 0.6, s("brass")));
    }
    for (const n of [21, 57]) P.push(panel("carved tickets", e - 0.1, HALL + 6.4, n, 7.6, 270, 1.6));
    // the south end of it, where the ramp's hole begins
    P.push(
      bx(LEDGE.e0, LEDGE.e1, HALL + 7.85, HALL + 8.0, LEDGE.n0 - 0.12, LEDGE.n0, s("brass")),
      bx(LEDGE.e0, LEDGE.e1, HALL, HALL + 0.45, LEDGE.n0 - 0.08, LEDGE.n0, s("verde")),
    );
    framed("p_nova", 63.5, HALL + 3.6, LEDGE.n0, 2.4, 180, 0.08);
  }
  // ── under the west sill: left luggage, the barber, the shoeshine ──
  {
    const e = SILL.e1;
    P.push(
      bx(e, e + 0.1, HALL, HALL + 0.45, SILL.n0, SILL.n1, s("verde")),
      bx(e, e + 0.12, HALL + 5.4, HALL + 5.6, SILL.n0, SILL.n1, s("trim")),
      bx(e, e + 0.08, HALL + 5.6, HALL + 7.2, SILL.n0, SILL.n1, s("frieze")),
      bx(e, e + 0.16, HALL + 7.2, HALL + 7.85, SILL.n0, SILL.n1, s("trim")),
      bx(e, e + 0.18, HALL + 7.85, HALL + 8.0, SILL.n0, SILL.n1, s("brass")),
    );
    const bay = 7.2;
    (
      [
        ["luggage", "LEFT LUGGAGE"],
        ["barber", "SHOESHINE"],
        ["news", "NEWS"],
        ["coffee", "NIGHT TRAIN COFFEE"],
        ["luggage", "LEFT LUGGAGE"],
      ] as [Pic, Pic][]
    ).forEach(([f, name], i) => {
      const n = SILL.n0 + bay * (i + 0.5);
      P.push(panel(f, e + 0.04, HALL + 0.45 + 2.15, n, 5.6, 90, 4.3));
      P.push(cabinet(name, e + 0.1, HALL + 4.72, n, Math.min(4.8, 0.72 * wide(name)), 0.72, 0.12, 90, "s_black"));
      L.push({ p: at(e + 1.6, HALL + 4.6, n), color: WARM, power: 2400, r: 0.4, tag: "shop" });
      for (const o of [-1, 1])
        P.push(bx(e, e + 0.14, HALL + 0.45, HALL + 5.4, n + o * 3.2 - 0.3, n + o * 3.2 + 0.3, s("trim")));
    });
    for (const [n, to] of [
      [SILL.n1, 0],
      [SILL.n0, 180],
    ]) {
      const d = to ? -1 : 1;
      P.push(
        bx(SILL.e0, SILL.e1, HALL + 7.85, HALL + 8.0, Math.min(n, n + d * 0.14), Math.max(n, n + d * 0.14), s("brass")),
      );
      framed(to ? "p_smash" : "p_rodeo", -64, HALL + 3.6, n, 2.4, to, 0.08);
    }
  }
  // ── the shops under the mezzanine ──
  {
    const n = MEZZ.n1;
    P.push(
      bx(MEZZ.e0, MEZZ.e1, HALL, HALL + 0.4, n, n + 0.1, s("verde")),
      bx(MEZZ.e0, MEZZ.e1, HALL + 4.85, HALL + 5.6, n, n + 0.08, s("trim")),
      bx(MEZZ.e0, MEZZ.e1, HALL + 5.6, HALL + 5.82, n, n + 0.16, s("trim")),
      bx(MEZZ.e0, MEZZ.e1, HALL + 5.82, HALL + 6.0, n, n + 0.18, s("brass")),
    );
    (
      [
        ["donut", "DONUT ORBIT", "#ffc8d8"],
        ["bowl", "GOLDEN BOWL", "#ffb060"],
        ["coffee", "NIGHT TRAIN COFFEE", WARM],
        ["sharp", "SHARP & SONS", "#fff0d8"],
        ["news", "NEWS", WARM],
      ] as [Pic, Pic, string][]
    ).forEach(([f, name, c], i) => {
      const e = MEZZ.e0 + 8.8 * (i + 0.5);
      P.push(panel(f, e, HALL + 0.4 + 2.2, n + 0.04, 7.2, 0, 4.4));
      P.push(cabinet(name, e, HALL + 4.86, n + 0.12, Math.min(6.4, 0.72 * wide(name)), 0.72, 0.16, 0, "s_black"));
      L.push({ p: at(e, HALL + 3.6, n + 1.6), color: c, power: 3400, r: 0.5, tag: "shop" });
      for (const o of [-4.4, 4.4])
        if (Math.abs(e + o) < 21.9)
          P.push(bx(e + o - 0.55, e + o + 0.55, HALL + 0.4, HALL + 4.85, n, n + 0.14, s("trim")));
    });
    P.push(
      bx(MEZZ.e0, MEZZ.e0 + 0.5, HALL + 0.4, HALL + 4.85, n, n + 0.14, s("trim")),
      bx(MEZZ.e1 - 0.5, MEZZ.e1, HALL + 0.4, HALL + 4.85, n, n + 0.14, s("trim")),
    );
  }

  // ── the catwalk and the works behind the departures board ──
  {
    const y = HALL + CATWALK.h,
      n0 = CATWALK.n0;
    P.push(
      bx(CATWALK.e0, CATWALK.e1, y - 1.05, y - 0.02, n0 - 0.12, n0, s("trim")),
      bx(CATWALK.e0, CATWALK.e1, y - 0.12, y, n0 - 0.2, n0, s("brass")),
      bx(CATWALK.e0, CATWALK.e1, y - 1.2, y - 1.0, n0 - 0.14, n0 + 0.6, s("trim")),
    );
    for (const e of [CATWALK.e0, CATWALK.e1]) {
      const o = Math.sign(e);
      P.push(
        bx(Math.min(e, e + o * 0.12), Math.max(e, e + o * 0.12), y - 1.05, y - 0.1, n0, CATWALK.n1, s("trim")),
        bx(Math.min(e, e + o * 0.2), Math.max(e, e + o * 0.2), y - 0.12, y, n0, CATWALK.n1, s("brass")),
      );
    }
    // carved brackets carry it from the wall
    for (let e = -36; e <= 36; e += 8) {
      P.push(
        plate(
          true,
          e - 0.45,
          e + 0.45,
          [
            [HN, y - 4.4],
            [HN - 1.1, y - 3.4],
            [HN - 2.4, y - 1.9],
            [HN - 8, y - 1.15],
            [HN - 8, y - 1.0],
            [HN, y - 1.0],
          ],
          s("trim"),
        ),
        plate(
          true,
          e - 0.2,
          e + 0.2,
          [
            [HN, y - 4.7],
            [HN - 1.25, y - 3.6],
            [HN - 2.6, y - 2.05],
            [HN - 8.2, y - 1.25],
            [HN - 8, y - 1.1],
            [HN, y - 1.1],
          ],
          s("brass"),
        ),
      );
    }
    for (const e of [-32, -16, 16, 32]) {
      P.push(
        { t: "lathe", p: at(e, y - 1.95, n0 + 3.5), prof: globe(0.32), seg: 12, ...lens(HALLW) } as Prim,
        bx(e - 0.05, e + 0.05, y - 1.4, y - 1.0, n0 + 3.45, n0 + 3.55, s("brass")),
      );
      L.push({ p: at(e, y - 2.4, n0 + 3.5), color: HALLW, power: 4500, r: 0.4, tag: "hall" });
    }
    // the board: a brass frame, its name, chains to the vault
    const B = BOARD,
      b0 = HALL + B.y0,
      b1 = HALL + B.y1,
      nf = B.n - 0.5;
    for (const [e0, e1, y0, y1] of [
      [-B.e - 0.35, B.e + 0.35, b1, b1 + 0.45],
      [-B.e - 0.35, B.e + 0.35, b0 - 0.35, b0],
      [-B.e - 0.35, -B.e, b0, b1],
      [B.e, B.e + 0.35, b0, b1],
    ])
      P.push(bx(e0, e1, y0, y1, nf - 0.2, B.n + 0.3, s("brass")));
    P.push(cabinet("DEPARTURES", 0, b1 + 0.45, B.n, 9.6, 9.6 / wide("DEPARTURES"), 0.5, 180, "s_black"));
    for (const e of [-10, 10])
      P.push(bx(e - 0.09, e + 0.09, b1 + 0.4, vaultAt(e), B.n - 0.09, B.n + 0.09, s("iron", IRON)));
    // its back: motors, drums, a ladder, cables away to the wall (they collide: named)
    const back = B.n + 0.3;
    boardBack({ P, L, Q, pick }, back, y);
    for (const [i, e] of [-30, -8, 8, 30].entries()) {
      P.push(cabinet(i % 2 ? "hose" : "cabinet", e, y + 0.5, HN - 0.25, 1.5, 2, 0.5, 180, i % 2 ? "s_red" : "s_grey"));
      P.push(
        bx(e - 0.7, e + 0.7, y + 4.0, y + 4.12, HN - 0.5, HN - 0.3, s("steel")),
        bx(e - 0.65, e + 0.65, y + 3.92, y + 4.0, HN - 0.48, HN - 0.32, lens(WARM)),
      );
      L.push({ p: at(e, y + 3.6, HN - 0.9), color: WARM, power: 2600, r: 0.3, tag: "shop" });
    }
    framed("p_boots", 0, y + 2.4, HN, 1.6, 180);
  }

  // ── kiosks on the floor: walnut, brass and what they sell on all four sides ──
  for (const [e, n, w, d, front, sign] of [
    [-36, -8, 7, 5, "barber", "SHOESHINE"],
    [-37, 22, 5, 7, "coffee", "NIGHT TRAIN COFFEE"],
    [31, 34, 6, 5, "news", "NEWS"],
  ] as [number, number, number, number, Pic, Pic][]) {
    const y = HALL;
    for (const [to, W2, D2] of [
      [0, w, d],
      [180, w, d],
      [90, d, w],
      [270, d, w],
    ]) {
      const a = to * RAD;
      const q = (o: number): P2 => [e + dm.sin(a) * (D2 / 2 + o), n + dm.cos(a) * (D2 / 2 + o)];
      P.push(panel(front, q(0.03)[0], y + 1.6, q(0.03)[1], W2 - 0.3, to, 2.7));
      P.push(
        cabinet(sign, q(0.12)[0], y + 2.95, q(0.12)[1], Math.min(W2 - 0.4, 0.5 * wide(sign)), 0.5, 0.1, to, "s_black"),
      );
    }
    for (const x of [-1, 1])
      for (const z of [-1, 1])
        P.push(
          bx(
            e + (x * w) / 2 - 0.14,
            e + (x * w) / 2 + 0.14,
            y,
            y + 3.4,
            n + (z * d) / 2 - 0.14,
            n + (z * d) / 2 + 0.14,
            s("brass"),
          ),
        );
    P.push(
      bx(e - w / 2 - 0.12, e + w / 2 + 0.12, y, y + 0.24, n - d / 2 - 0.12, n + d / 2 + 0.12, s("verde")),
      bx(e - w / 2 - 0.3, e + w / 2 + 0.3, y + 3.4, y + 3.62, n - d / 2 - 0.3, n + d / 2 + 0.3, s("walnut")),
      bx(e - w / 2 - 0.36, e + w / 2 + 0.36, y + 3.62, y + 3.7, n - d / 2 - 0.36, n + d / 2 + 0.36, s("brass")),
      {
        t: "poly",
        p: at(e, y + 3.7, n),
        pts: [
          [-w / 2, -d / 2],
          [w / 2, -d / 2],
          [w / 2, d / 2],
          [-w / 2, d / 2],
        ],
        h: 0.9,
        inset: 1.5,
        ...s("green"),
      } as Prim,
    );
    for (const o of [-1, 1])
      L.push({
        p: at(e + (w > d ? o * 1.5 : 0), y + 2.9, n + (w > d ? 0 : o * 1.5) + 0.01),
        color: WARM,
        power: 1,
        r: 0.2,
        tag: "shop",
      });
    for (const [de, dn] of [
      [w / 2 + 1.1, 0],
      [-w / 2 - 1.1, 0],
      [0, d / 2 + 1.1],
      [0, -d / 2 - 1.1],
    ])
      L.push({ p: at(e + de, y + 2.6, n + dn), color: WARM, power: 1100, r: 0.3, tag: "shop" });
  }

  // ── the hall's floor is drawn (tools/station_floor.py); the raised floors have a border of their own ──
  const border = (e0: number, e1: number, n0: number, n1: number, y: number): void => {
    for (const [a, b, k, h] of [
      [0.5, 1.3, "verde", 0.01],
      [0.44, 0.5, "brass", 0.013],
      [1.3, 1.36, "brass", 0.013],
      [1.9, 1.96, "brass", 0.013],
    ] as [number, number, string, number][])
      for (const q of [
        [e0 + a, e1 - a, n0 + a, n0 + b],
        [e0 + a, e1 - a, n1 - b, n1 - a],
        [e0 + a, e0 + b, n0 + b, n1 - b],
        [e1 - b, e1 - a, n0 + b, n1 - b],
      ])
        P.push(bx(q[0], q[1], y, y + h, q[2], q[3], { ...s(k), tag: "inlay" }));
  };
  border(SILL.e0, SILL.e1, SILL.n0, SILL.n1, HALL + SILL.h);
  border(LEDGE.e0, LEDGE.e1, LEDGE.n0, LEDGE.n1, HALL + LEDGE.h);
  border(CATWALK.e0, CATWALK.e1, CATWALK.n0, CATWALK.n1, HALL + CATWALK.h);
  border(MEZZ.e0, MEZZ.e1, MEZZ.n0, MEZZ.n1, HALL + MEZZ.h);
  {
    // the rotunda's roof: rings and a wheel of eight honey spokes
    const y = HALL + ROTUNDA.h;
    for (const [r0, r1, k, h] of [
      [12.6, 13.3, "verde", 0.01],
      [12.54, 12.6, "brass", 0.013],
      [13.3, 13.36, "brass", 0.013],
      [4.2, 4.9, "rosso", 0.01],
      [4.9, 4.96, "brass", 0.013],
    ] as [number, number, string, number][])
      for (let i = 0; i < 48; i++) {
        const q = (d: number, a: number): P2 => [-dm.sin(a) * d, dm.cos(a) * d];
        const [a0, a1] = [(i / 48) * Math.PI * 2, ((i + 1) / 48) * Math.PI * 2];
        P.push({
          t: "poly",
          p: [0, y, 0],
          pts: [q(r0, a0), q(r1, a0), q(r1, a1), q(r0, a1)],
          h,
          ...s(k),
          tag: "inlay",
        } as Prim);
      }
    for (let i = 0; i < 8; i++) {
      const a = ((i + 0.5) / 8) * Math.PI * 2;
      const q = (d: number, o: number): P2 => [-(dm.sin(a) * d + dm.cos(a) * o), dm.cos(a) * d - dm.sin(a) * o];
      P.push({
        t: "poly",
        p: [0, y, 0],
        pts: [q(5, 0), q(8, -1), q(12.5, 0), q(8, 1)],
        h: 0.01,
        ...s(i % 2 ? "honey" : "nero"),
        tag: "inlay",
      } as Prim);
    }
  }

  // ── palms in brass tubs, benches against the walls, luggage on trolleys (they collide: named) ──
  const palm = (e: number, y: number, n: number, k = 1): void => {
    const lean = Q() * Math.PI * 2;
    P.push(
      ...named("palm", [
        {
          t: "lathe",
          p: at(e, y, n),
          prof: [
            [0.42, 0],
            [0.5, 0.1],
            [0.58, 0.75],
            [0.66, 0.85],
            [0.6, 0.9],
            [0.5, 0.82],
            [0, 0.8],
          ],
          seg: 16,
          ...s("brass"),
          deco: false,
        } as Prim,
      ]),
    );
    const H = 2.3 * k;
    P.push({
      t: "sweep",
      path: [
        at(e, y + 0.7, n),
        at(e + dm.sin(lean) * 0.12, y + 0.7 + H * 0.5, n),
        at(e + dm.sin(lean) * 0.25, y + 0.7 + H, n + dm.cos(lean) * 0.12),
      ],
      prof: tube(0.09, 7),
      shut: true,
      ...s("sleeper"),
    } as Prim);
    const [te, tn] = [e + dm.sin(lean) * 0.25, n + dm.cos(lean) * 0.12];
    for (let i0 = 0; i0 < 17; i0++) {
      // (every third one after the other: three bundles)
      const i = [0, 3, 6, 9, 12, 15, 1, 4, 7, 10, 13, 16, 2, 5, 8, 11, 14][i0];
      const a = (i / 17) * Math.PI * 4 + Q() * 0.35,
        len = (1.5 + Q() * 0.7) * k,
        up = i < 9 ? 0.45 + Q() * 0.4 : 1.1 + Q() * 0.6;
      const u: P2 = [dm.sin(a), dm.cos(a)],
        v: P2 = [u[1], -u[0]];
      const pt = (t: number, w: number): P3 =>
        at(te + u[0] * len * t + v[0] * w, y + 0.7 + H + up * len * (t - 1.35 * t * t), tn + u[1] * len * t + v[1] * w);
      const seg = [0, 0.3, 0.62, 1],
        wid = [0.03, 0.2, 0.17, 0.02];
      for (let q = 0; q < 3; q++)
        for (const o of [-1, 1]) {
          // (each half of a leaf hangs from its rib)
          const A = [pt(seg[q], 0), pt(seg[q + 1], 0), pt(seg[q + 1], o * wid[q + 1]), pt(seg[q], o * wid[q])].map(
            (p, z): P3 => [p[0], p[1] - (z > 1 ? 0.07 : 0), p[2]],
          );
          const B = A.map((p): P3 => [p[0], p[1] - 0.012, p[2]]);
          P.push({
            t: "hull",
            p: [0, 0, 0],
            // (its edges are a hand's hair thick: not drawn)
            faces: [A, B],
            ...s("leaf", pick(["#7cb858", "#8cc860", "#6aa850", "#a4c86c"])),
            bundle: `palm${e},${n},${y},${i % 3}`,
          } as Prim);
        }
    }
  };
  const bench = (e: number, n: number, len: number, to: number, grim = false): void => {
    // (`to`: the way who sits on it looks)
    const y = grim ? 0 : HALL,
      along = to % 180 === 0,
      d = to === 0 || to === 90 ? 1 : -1;
    const b = (u0: number, u1: number, y0: number, y1: number, d0: number, d1: number, look: object): Prim =>
      along
        ? bx(e + u0, e + u1, y0, y1, n + Math.min(d * d0, d * d1), n + Math.max(d * d0, d * d1), look)
        : bx(e + Math.min(d * d0, d * d1), e + Math.max(d * d0, d * d1), y0, y1, n + u0, n + u1, look);
    const wood = { ...s(grim ? "green" : "walnut"), deco: false },
      leg = { ...s(grim ? "iron" : "brass", grim ? "#2c2c2c" : undefined), deco: false };
    const out: Prim[] = [
      b(-len / 2, len / 2, y + 0.42, y + 0.5, 0.12, 0.72, wood),
      b(-len / 2, len / 2, y + 0.55, y + 1.05, 0.04, 0.12, wood),
    ];
    for (const u of [-len / 2 + 0.1, 0, len / 2 - 0.1]) out.push(b(u - 0.05, u + 0.05, y, y + 1.05, 0.0, 0.7, leg));
    P.push(...named("bench", out));
  };
  for (const n of [36, 44, 52, 60, 68]) bench(-HE, n, 3.2, 90);
  for (const n of [-70, -63, -56, -36, -33]) bench(HE, n, 3.2, 270);
  for (const [e, n] of [
    [-66.8, 72.6],
    [54.2, 73.4],
    [-54, -73.4],
    [54, -73.4],
    [-67, -73],
    [67.5, -73],
    [-43, 73.4],
    [43, 73.4],
  ])
    palm(e, HALL, n);
  palm(-68.7, HALL + SILL.h, SILL.n0 + 1.2, 0.8);
  palm(-68.7, HALL + SILL.h, SILL.n1 - 1.2, 0.8);
  palm(68.7, HALL + LEDGE.h, LEDGE.n0 + 1.3, 0.8);
  palm(68.7, HALL + LEDGE.h, 37, 0.8);
  palm(68.7, HALL + LEDGE.h, LEDGE.n1 - 1.3, 0.8);
  palm(MEZZ.e0 + 1.2, HALL + MEZZ.h, MEZZ.n0 + 1.2, 0.8);
  palm(MEZZ.e1 - 1.2, HALL + MEZZ.h, MEZZ.n0 + 1.2, 0.8);
  for (const [e, n, to] of [
    [-48.5, 73.3, 88],
    [49, -73.3, 95],
    [55.6, 70.5, 75],
  ]) {
    const a = to * RAD,
      c: Prim[] = [];
    const b = (u: number, v: number, y0: number, y1: number, w: number, d: number, look: object): void => {
      c.push({
        t: "box",
        p: at(e + u * dm.cos(a) + v * dm.sin(a), HALL + (y0 + y1) / 2, n - u * dm.sin(a) + v * dm.cos(a)),
        s: [w, y1 - y0, d],
        yaw: -to,
        ...look,
      } as Prim);
    };
    const S = (k: string, t?: string) => ({ ...s(k, t), deco: false });
    b(0, 0, 0.18, 0.28, 1.0, 1.9, S("walnut"));
    b(0, -0.93, 0.28, 1.5, 0.9, 0.05, S("brass"));
    for (const u of [-0.4, 0.4]) for (const v of [-0.7, 0.7]) b(u, v, 0, 0.2, 0.08, 0.2, S("iron", "#202020"));
    b(-0.1, -0.35, 0.28, 0.8, 0.75, 0.9, S("leather", "#6a3a1e"));
    b(0.05, 0.55, 0.28, 0.7, 0.8, 0.7, S("leather", "#3a4a34"));
    b(-0.05, -0.4, 0.8, 1.15, 0.6, 0.75, S("leather", "#7a5a34"));
    P.push(...named("trolley", c));
  }

  // ── what the high places are for ──
  const B2 = (e0: number, e1: number, y0: number, y1: number, n0: number, n1: number, k: string, t?: string): Prim =>
    bx(e0, e1, y0, y1, n0, n1, { ...s(k, t), deco: false });
  /** A bag, a trunk: leather with brass corners. */
  const trunk = (e: number, y: number, n: number, w: number, h: number, d: number, c: string): Prim[] => [
    B2(e - w / 2, e + w / 2, y, y + h, n - d / 2, n + d / 2, "leather", c),
    B2(e - w / 2 - 0.015, e + w / 2 + 0.015, y + h * 0.62, y + h * 0.68, n - d / 2 - 0.015, n + d / 2 + 0.015, "brass"),
    ...[-1, 1].map((o) =>
      B2(
        e + o * w * 0.28 - 0.04,
        e + o * w * 0.28 + 0.04,
        y - 0.001,
        y + h + 0.012,
        n - d / 2 - 0.02,
        n + d / 2 + 0.02,
        "walnut",
      ),
    ),
  ];
  // the mezzanine: the terrace of a café along its wall: a bar with taps and cups, small tables
  {
    const y = HALL + MEZZ.h,
      w = -HN;
    P.push(
      ...named("bar", [
        B2(-5, 5, y, y + 1.05, w + 0.55, w + 1.15, "walnut"),
        B2(-5.1, 5.1, y + 1.05, y + 1.13, w + 0.48, w + 1.25, "marble"),
        B2(-5, 5, y, y + 0.14, w + 1.12, w + 1.18, "brass"),
        B2(-4.6, 4.6, y, y + 2.5, w, w + 0.3, "walnut"),
      ]),
    );
    for (const q of [1.35, 1.75, 2.15]) {
      P.push(bx(-4.4, 4.4, y + q, y + q + 0.035, w + 0.3, w + 0.5, s("brass")));
      for (let i = 0; i < 26; i++) {
        const e = -4.25 + i * 0.34 + (Q() - 0.5) * 0.1,
          h = 0.14 + Q() * 0.14;
        if (Q() < 0.85)
          P.push({
            t: "cyl",
            p: at(e, y + q + 0.035, w + 0.4),
            r: 0.045 + Q() * 0.03,
            h,
            seg: 7,
            ...s(
              q > 1.9 ? "plaster" : "leaf",
              q > 1.9 ? undefined : pick(["#6a2a14", "#2a4a24", "#7a5a1a", "#2c3a4a"]),
            ),
          } as Prim);
      }
    }
    for (const e of [-2.6, 2.4]) {
      P.push(
        { t: "cyl", p: at(e, y + 1.13, w + 0.8), r: 0.16, h: 0.5, seg: 12, ...s("brass") } as Prim,
        { t: "lathe", p: at(e, y + 1.63, w + 0.8), prof: globe(0.16), seg: 10, ...s("brass") } as Prim,
      );
    }
    P.push(
      panel("p_coffee", 3.2, y + 3.6, w + 0.06, 1.1, 0),
      panel("NIGHT TRAIN COFFEE", -0.6, y + 3.0, w + 0.06, 4.2, 0),
    );
    for (const e of [-3.5, 0, 3.5]) {
      P.push(
        bx(e - 0.015, e + 0.015, y + 2.62, y + 3.1, w + 0.8 - 0.015, w + 0.8 + 0.015, s("brass")),
        {
          t: "lathe",
          p: at(e, y + 2.38, w + 0.8),
          prof: [
            [0.24, 0],
            [0.2, 0.1],
            [0.05, 0.24],
            [0, 0.25],
          ],
          seg: 12,
          ...s("green"),
        } as Prim,
        { t: "lathe", p: at(e, y + 2.34, w + 0.8), prof: globe(0.07), seg: 8, ...lens(WARM) } as Prim,
      );
      L.push({ p: at(e, y + 2.2, w + 0.85), color: WARM, power: 700, r: 0.12, tag: "shop" });
    }
    for (const e of [-17.5, -13, -8.6, 8.6, 13, 17.5]) {
      const n = w + 1.0,
        t: Prim[] = [
          { t: "cyl", p: at(e, y + 0.72, n), r: 0.42, h: 0.05, seg: 16, ...s("marble"), deco: false } as Prim,
          { t: "cyl", p: at(e, y, n), r: 0.05, h: 0.72, seg: 8, ...s("brass"), deco: false } as Prim,
          { t: "cyl", p: at(e, y, n), r: 0.26, h: 0.04, seg: 12, ...s("brass"), deco: false } as Prim,
        ];
      for (const o of [-1, 1])
        t.push(
          B2(e + o * 0.85 - 0.22, e + o * 0.85 + 0.22, y + 0.42, y + 0.48, n - 0.22, n + 0.22, "oxblood"),
          B2(e + o * 1.07 - 0.03, e + o * 1.07 + 0.03, y + 0.48, y + 0.98, n - 0.2, n + 0.2, "walnut"),
          B2(e + o * 0.85 - 0.18, e + o * 0.85 - 0.14, y, y + 0.42, n - 0.18, n + 0.18, "walnut"),
          B2(e + o * 0.85 + 0.14, e + o * 0.85 + 0.18, y, y + 0.42, n - 0.18, n + 0.18, "walnut"),
        );
      P.push(...named("table", t));
      P.push({ t: "cyl", p: at(e + 0.12, y + 0.77, n - 0.08), r: 0.05, h: 0.08, seg: 8, ...s("plaster") } as Prim);
    }
  }
  // the window sill: where one waits: benches under the glass, a globe, somebody's trunks
  {
    const y = HALL + SILL.h,
      w = SILL.e0;
    const seat = (n: number, len: number, e: number, d: 1 | -1): void => {
      P.push(
        ...named("bench", [
          B2(
            Math.min(e, e + d * 0.62),
            Math.max(e, e + d * 0.62),
            y + 0.4,
            y + 0.5,
            n - len / 2,
            n + len / 2,
            "walnut",
          ),
          B2(Math.min(e, e + d * 0.6), Math.max(e, e + d * 0.6), y, y + 0.1, n - len / 2, n + len / 2, "verde"),
          ...[-1, 0, 1].map((o) =>
            B2(
              Math.min(e, e + d * 0.56),
              Math.max(e, e + d * 0.56),
              y + 0.1,
              y + 0.4,
              n + o * (len / 2 - 0.12) - 0.06,
              n + o * (len / 2 - 0.12) + 0.06,
              "brass",
            ),
          ),
        ]),
      );
    };
    for (const n of [-37.5, -12.5]) seat(n, 9, w, 1);
    P.push(
      ...named("luggage", [
        ...trunk(w + 0.6, y, -28.5, 0.7, 0.62, 1.2, "#5a2f18"),
        ...trunk(w + 0.55, y + 0.62, -28.4, 0.5, 0.3, 0.8, "#3a4a34"),
        ...trunk(w + 0.5, y, -27.1, 0.45, 0.8, 0.9, "#7a5a34"),
        ...trunk(w + 0.6, y, -22.2, 0.6, 0.5, 1.0, "#2e2a3a"),
      ]),
    );
    // a globe on its stand, turned to the prairies
    P.push(
      ...named("globe", [
        { t: "cyl", p: at(w + 0.9, y, -25), r: 0.34, h: 0.1, seg: 14, ...s("walnut"), deco: false } as Prim,
      ]),
      { t: "cyl", p: at(w + 0.9, y + 0.1, -25), r: 0.05, h: 0.5, seg: 8, ...s("walnut") } as Prim,
      { t: "lathe", p: at(w + 0.9, y + 0.62, -25), prof: globe(0.46), seg: 20, tilt: [0, 22], ...s("verde") } as Prim,
      {
        t: "lathe",
        p: at(w + 0.9, y + 1.06, -25),
        prof: [
          [0.47, 0],
          [0.52, 0],
          [0.52, 0.05],
          [0.47, 0.05],
          [0.47, 0],
        ],
        seg: 24,
        ...s("brass"),
      } as Prim,
    );
    // the ledge over the ticket windows: the same benches, the clerks' strongboxes, a row of post sacks
    const z = HALL + LEDGE.h,
      x = LEDGE.e1;
    const seatE = (n: number, len: number): void => {
      P.push(
        ...named("bench", [
          B2(x - 0.62, x, z + 0.4, z + 0.5, n - len / 2, n + len / 2, "walnut"),
          B2(x - 0.6, x, z, z + 0.1, n - len / 2, n + len / 2, "verde"),
          ...[-1, 0, 1].map((o) =>
            B2(
              x - 0.56,
              x,
              z + 0.1,
              z + 0.4,
              n + o * (len / 2 - 0.12) - 0.06,
              n + o * (len / 2 - 0.12) + 0.06,
              "brass",
            ),
          ),
        ]),
      );
    };
    for (const n of [12.5, 37.5, 62.5].filter((n) => n !== 37.5)) seatE(n, 9);
    P.push(
      ...named("strongbox", [
        B2(x - 0.75, x, z, z + 1.15, 24.2, 25.2, "green"),
        B2(x - 0.75, x, z, z + 1.15, 25.3, 26.3, "green"),
        B2(x - 0.8, x - 0.72, z + 0.45, z + 0.7, 24.6, 24.8, "brass"),
        B2(x - 0.8, x - 0.72, z + 0.45, z + 0.7, 25.7, 25.9, "brass"),
      ]),
    );
    const sacks: Prim[] = [];
    for (const [n, e, r] of [
      [48.6, 0.55, 0.42],
      [49.5, 0.5, 0.38],
      [50.3, 0.55, 0.44],
      [51.2, 0.5, 0.36],
    ])
      sacks.push({ t: "lathe", p: at(x - e, z, n), prof: [[r * 0.8, 0], [r, 0.12], [r * 0.95, 0.5], [r * 0.45, 0.78], [r * 0.3, 0.84], [r * 0.5, 0.98], [0, 0.94]], seg: 12, ...s("leaf", "#a08c64"), deco: false } as Prim); // prettier-ignore
    P.push(...named("post sacks", sacks));
    framed("p_smash", x + REVEAL, z + 2.9, 50, 1.9, 270);
  }
  // behind the board: the man who keeps it going has his bench there
  {
    const y = HALL + CATWALK.h;
    P.push(
      ...named("workbench", [
        B2(-22.4, -18.4, y + 0.82, y + 0.92, HN - 0.95, HN - 0.1, "walnut"),
        B2(-22.3, -22.1, y, y + 0.82, HN - 0.9, HN - 0.15, "green"),
        B2(-18.7, -18.5, y, y + 0.82, HN - 0.9, HN - 0.15, "green"),
        B2(-21.6, -20.4, y + 0.3, y + 0.82, HN - 0.85, HN - 0.15, "green"),
        B2(16.5, 17.6, y, y + 1.9, HN - 0.6, HN, "green"),
        B2(17.7, 18.8, y, y + 1.9, HN - 0.6, HN, "green"),
        B2(18.9, 20.0, y, y + 1.9, HN - 0.6, HN, "steel"),
      ]),
      bx(-22.2, -18.6, y + 1.2, y + 2.3, HN - 0.06, HN, s("board", "#7a5c3c")),
      panel("p_rodeo", 23.5, y + 2.1, HN - 0.04, 1.0, 180),
    );
    // letters that fell out of it, spare flaps, tins, tools on the wall
    for (let i = 0; i < 15; i++) {
      const e = -22 + Q() * 3.2,
        h = 0.18 + Q() * 0.4;
      P.push(
        bx(
          e - 0.02 - Q() * 0.05,
          e + 0.03,
          y + 1.3 + Q() * 0.4,
          y + 1.35 + Q() * 0.4 + h,
          HN - 0.1,
          HN - 0.06,
          s(pick(["steel", "brass", "walnut"])),
        ),
      );
      if (i < 9)
        P.push({
          t: "cyl",
          p: at(-22.1 + i * 0.42, y + 0.92, HN - 0.35 - Q() * 0.3),
          r: 0.05 + Q() * 0.05,
          h: 0.1 + Q() * 0.16,
          seg: 8,
          ...s("pipe", pick(["#7a2a22", "#2a4a6a", "#8a8f92", "#b08a20"])),
        } as Prim);
    }
    P.push(
      bx(-21, -19.8, y + 2.7, y + 2.78, HN - 0.7, HN - 0.4, s("green")),
      bx(-20.95, -19.85, y + 2.66, y + 2.7, HN - 0.68, HN - 0.42, lens(WARM)),
    );
    L.push({ p: at(-20.4, y + 2.5, HN - 0.6), color: WARM, power: 1500, r: 0.2, tag: "shop" });
  }

  // ══ the platforms ══
  hallGoods({ P, L, Q, pick, framed, palm, trunk });
  stationUnder(P, L, { Q, pick, bench });
  platformGoods({ P, L, Q, pick });
  bundled(P);
  return { prims: P, lights: L };
}

export function globe(r: number): P2[] {
  if (r < 0.12) return [[0, 0], [r * 0.85, r * 0.45], [r * 0.85, r * 1.55], [0, r * 2]]; // prettier-ignore
  return Array.from({ length: 7 }, (_, i): P2 => {
    const a = (i / 6) * Math.PI;
    return [Math.max(0, dm.sin(a) * r), r - dm.cos(a) * r];
  });
}
export function tube(r: number, n: number): P2[] {
  // (what is thinner than a finger needs no more sides than one can count)
  n = Math.min(n, r < 0.035 ? 4 : r < 0.07 ? 5 : r < 0.13 ? 7 : 99);
  return Array.from({ length: n }, (_, i): P2 => {
    const a = (i / n) * Math.PI * 2;
    return [dm.cos(a) * r, dm.sin(a) * r];
  });
}

/** Down there. */
function stationUnder(
  P: Prim[],
  L: Light[],
  K: {
    Q: () => number;
    pick: <T>(l: readonly T[]) => T;
    bench: (e: number, n: number, len: number, to: number, grim?: boolean) => void;
  },
): void {
  const { Q, bench } = K;
  const C = HALL - SLAB;
  const holes = [...STAIRS.map((q) => q.hole), ...WELLS];
  const open = (e: number, n: number, m = 0) =>
    holes.some((h) => e > h[0] - m && e < h[1] + m && n > h[2] - m && n < h[3] + m);

  // ── the track beds: ballast shoulders, sleepers, rails polished on top, the live rail under its boards ──
  for (const side of [-1, 1] as const) {
    const c = side * ((TRACK.in + TRACK.out) / 2);
    const isle = -side; // (toward the island)
    for (let n = -TN + 0.4; n < TN; n += 0.74)
      P.push(bx(c - 1.3, c + 1.3, -BED, -BED + 0.16, n - 0.13, n + 0.13, { ...s("sleeper"), tag: "track" }));
    for (const g of [-0.75, 0.75])
      P.push(
        bx(c + g - 0.07, c + g + 0.07, -BED + 0.14, -BED + 0.18, -TN, TN, s("iron", "#5a4030")),
        bx(c + g - 0.018, c + g + 0.018, -BED + 0.16, -BED + 0.28, -TN, TN, s("iron", "#5a4030")),
        bx(c + g - 0.04, c + g + 0.04, -BED + 0.27, -BED + 0.33, -TN, TN, s("railtop")),
      );
    // the live rail on the island's side
    const t = c + isle * 1.75;
    P.push(
      bx(t - 0.05, t + 0.05, -BED + 0.3, -BED + 0.42, -TN, TN, s("railtop")),
      bx(t - 0.16, t + 0.16, -BED + 0.5, -BED + 0.56, -TN, TN, s("yellow")),
    );
    for (let n = -TN + 1.5; n < TN; n += 3)
      P.push(
        bx(t - 0.12, t + 0.12, -BED, -BED + 0.3, n - 0.09, n + 0.09, s("trim")),
        bx(t + isle * 0.12, t + isle * 0.17, -BED + 0.3, -BED + 0.56, n - 0.05, n + 0.05, s("iron", "#3a3a3a")),
      );
    // cable troughs along both sides
    for (const o of [-1, 1]) {
      const x = c + o * 3.55;
      P.push(bx(x - 0.28, x + 0.28, -BED, -BED + 0.3, -TN, TN, s("cast")));
      for (let k = 0; k < 3; k++)
        P.push({
          t: "sweep",
          path: [at(c + o * 3.93, -0.55 - k * 0.13, -TN), at(c + o * 3.93, -0.55 - k * 0.13, TN)],
          prof: tube(0.045, 6),
          shut: true,
          ...s("iron", k === 1 ? "#5a2a20" : "#1e1e20"),
        } as Prim);
    }
    // the platforms' edges: a stone nosing with the worn yellow studs behind it
    for (const e of [side * TRACK.in, side * TRACK.out]) {
      const back = Math.abs(e) === TRACK.in ? -side : side;
      P.push(bx(Math.min(e, e - back * 0.12), Math.max(e, e - back * 0.12), -0.2, 0, -PN, PN, s("terrazzo")));
    }
    // ── the tunnels: a riveted steel portal, ribs, a lamp or two far in, a signal ──
    for (const z of [-1, 1]) {
      const w = (d0: number, d1: number, e0: number, e1: number, y0: number, y1: number, look: object) =>
        P.push(
          bx(e0, e1, y0, y1, Math.min(z * (PN + d0), z * (PN + d1)), Math.max(z * (PN + d0), z * (PN + d1)), look),
        );
      w(-0.18, 0.5, c - 4.35, c - 4, -BED, 5.1, s("stone"));
      w(-0.18, 0.5, c + 4, c + 4.35, -BED, 5.1, s("stone"));
      w(-0.18, 0.5, c - 4.35, c + 4.35, 4.6, 5.3, s("stone"));
      w(-0.24, 0.1, c - 0.4, c + 0.4, 4.5, 5.45, s("stone"));
      for (let d = 1.5; d < TN - PN; d += 2.5) {
        w(d, d + 0.35, c - 4, c - 3.75, -BED, 4.6, s("iron", "#4a3a30"));
        w(d, d + 0.35, c + 3.75, c + 4, -BED, 4.6, s("iron", "#4a3a30"));
        w(d, d + 0.35, c - 4, c + 4, 4.35, 4.6, s("iron", "#4a3a30"));
      }
      L.push({ p: at(c - 3.2, 3.4, z * (PN + 8)), color: SODIUM, power: 900, r: 0.2, tag: "tube" });
      w(7.8, 8.1, c - 3.75, c - 3.6, 3.2, 3.6, lens(SODIUM));
      P.push(panel("DANGER", c, 5.75, z * (PN - 0.04), 3.4, z > 0 ? 180 : 0));
    }
  }

  // ── the walls: pilasters under the beams, a capping, niches ──
  type Face = { e: number; n0: number; n1: number; to: 90 | 270; gaps?: P2[] };
  const faces: Face[] = [
    { e: -HE, n0: -PN, n1: -6, to: 90 },
    { e: -HE, n0: 30, n1: PN, to: 90 },
    { e: 74, n0: -PN, n1: -38, to: 270 },
    { e: 66, n0: 32, n1: PN, to: 270 },
  ];
  const cap = (e0: number, e1: number, n0: number, n1: number) =>
    P.push(
      bx(e0, e1, 5.05, 5.2, n0, n1, s("oxblood")),
      bx(e0, e1, 1.4, 1.48, n0, n1, s("trim")),
      bx(e0, e1, 0, 1.4, n0, n1, s("oxblood")),
    );
  for (const f of faces) {
    const o = f.to === 90 ? 1 : -1;
    const w = (d: number): P2 => [Math.min(f.e, f.e + o * d), Math.max(f.e, f.e + o * d)];
    cap(...w(0.06), f.n0, f.n1);
    P.push(bx(...w(0.1), 6.2, C, f.n0, f.n1, s("cast")));
    for (let n = -72; n <= 72; n += 8)
      if (n > f.n0 + 1 && n < f.n1 - 1)
        P.push(
          bx(...w(0.16), 0, C - 0.8, n - 0.45, n + 0.45, s("tile")),
          bx(...w(0.2), 0, 0.5, n - 0.52, n + 0.52, s("oxblood")),
          bx(...w(0.4), C - 1.5, C - 0.8, n - 0.35, n + 0.35, s("cast")),
        );
    // three pipes and a cable tray run the length of it, up under the beams
    for (const [y, d, q, c] of [
      [5.85, 0.3, 0.13, "#7a2a22"],
      [5.55, 0.24, 0.09, "#8a8f92"],
      [5.35, 0.2, 0.06, "#3a5a48"],
    ] as [number, number, number, string][])
      P.push({
        t: "sweep",
        path: [at(f.e + o * d, y, f.n0 + 0.2), at(f.e + o * d, y, f.n1 - 0.2)],
        prof: tube(q, 8),
        shut: true,
        ...s("pipe", c),
      } as Prim);
  }
  for (const z of [-1, 1])
    for (const [a, b] of [
      [-HE, -TRACK.out - 0.4],
      [-TRACK.in + 0.4, TRACK.in - 0.4],
      [TRACK.out + 0.4, z > 0 ? 66 : 74],
    ]) {
      const n = z * PN;
      P.push(
        bx(a, b, 5.05, 5.2, Math.min(n, n - z * 0.06), Math.max(n, n - z * 0.06), s("oxblood")),
        bx(a, b, 1.4, 1.48, Math.min(n, n - z * 0.05), Math.max(n, n - z * 0.05), s("trim")),
        bx(a, b, 0, 1.4, Math.min(n, n - z * 0.04), Math.max(n, n - z * 0.04), s("oxblood")),
        bx(a, b, 6.2, C, Math.min(n, n - z * 0.1), Math.max(n, n - z * 0.1), s("cast")),
        {
          t: "sweep",
          path: [at(a + 0.2, 5.75, n - z * 0.28), at(b - 0.2, 5.75, n - z * 0.28)],
          prof: tube(0.12, 8),
          shut: true,
          ...s("pipe", "#7a2a22"),
        } as Prim,
      );
    }

  // ── under the ceiling: conduits, trays, a duct, drips; none over a jump ──
  const span = (e0: number, e1: number, y: number, n0: number, n1: number, look: object, h = 0.12) => {
    // (cut where the ceiling is open)
    const cuts = holes.filter((q) => e1 > q[0] && e0 < q[1]).map((q): P2 => [q[2] - 0.3, q[3] + 0.3]);
    let runs: P2[] = [[n0, n1]];
    for (const [a, b] of cuts)
      runs = runs.flatMap(([p, q]): P2[] =>
        (
          [
            [p, Math.min(q, a)],
            [Math.max(p, b), q],
          ] as P2[]
        ).filter(([x, z]) => z - x > 1),
      );
    for (const [a, b] of runs) P.push(bx(e0, e1, y, y + h, a, b, look));
  };
  for (const [e, w, h, c] of [
    [-31.5, 0.35, 0.14, "steel"],
    [30.6, 0.35, 0.14, "steel"],
    [-3.2, 0.5, 0.16, "steel"],
    [6.4, 0.16, 0.16, "pipe"],
    [-52.4, 0.3, 0.14, "steel"],
    [53.2, 0.3, 0.14, "steel"],
    [34.6, 0.14, 0.14, "pipe"],
    [-34.9, 0.12, 0.12, "pipe"],
  ] as [number, number, number, string][])
    span(e - w, e + w, C - 1.02, -PN + 0.3, PN - 0.3, s(c, c === "pipe" ? "#6a3026" : undefined), h);
  span(27.2, 28.6, C - 0.86 - 0.62, -PN + 1, PN - 1, s("duct"), 0.62);
  for (let n = -70; n < 72; n += 5.6)
    if (!open(27.9, n, 0.5)) P.push(bx(27.12, 28.68, C - 1.54, C - 0.8, n - 0.05, n + 0.05, s("steel")));

  // ── strip lights along every lane, and hardly any of them left: a pool of light where one has to see (the jumps, the corners),
  // a dozen that come and go (tag "flick0" to "flick3": src/view/stationFlicker.ts), the rest dead, some hanging by one wire ──
  const fits: { e: number; n: number; alongN: boolean }[] = [];
  const lamp = (e: number, n: number, alongN = true): void => {
    if (open(e, n, 0.8)) return;
    // (the dice as they always fell: everything after this is laid out by them)
    Q();
    if (Q() >= 0.14) Q();
    fits.push({ e, n, alongN });
  };
  for (let n = -69; n <= 70; n += 8.7) {
    lamp(-31, n + 2);
    lamp(31, n - 1.4);
    lamp(-52, n);
    lamp(52.5, n + 1);
    if (Math.abs(n) > 40 || Math.abs(n) < 4) lamp(-12 + (Q() - 0.5) * 4, n, false);
    if (Math.abs(n) > 40) lamp(13 + (Q() - 0.5) * 4, n, false);
  }
  for (const [e, n] of [
    [0, 14],
    [2, 26],
    [-1, 36],
    [0, -14],
    [-2, -26],
    [1, -36],
    [-64, 40],
    [-64, 54],
    [-64, 68],
    [-64, -20],
    [-64, -36],
    [-64, -52],
    [-64, -68],
    [66, -44],
    [66, -58],
    [66, -70],
    [61, 40],
    [61, 54],
    [61, 68],
    [63, 14],
  ])
    lamp(e, n, false);
  {
    const q = rng(77);
    const fate = new Map<number, { c: string; power: number; tag: string }>();
    const near = (e: number, n: number, what: { c: string; power: number; tag: string }): void => {
      let best = -1,
        d = Infinity;
      fits.forEach((f, i) => {
        const r = (f.e - e) ** 2 + (f.n - n) ** 2;
        if (r < d && !fate.has(i)) ((d = r), (best = i));
      });
      fate.set(best, what);
    };
    // (dirty glass: no two give the same light)
    const lit = [SICK, TUBE2, SICK, SODIUM, TUBE, SICK];
    JUMPS.forEach((j, i) => near(j.e + Math.sign(j.e) * (Math.abs(j.e) === TRACK.in ? -6 : 6), j.n, { c: lit[i], power: 3000 + 500 * (i % 3), tag: "tube" })); // prettier-ignore
    for (const [e, n, c, power] of [
      [0, 14, SODIUM, 2600],
      [-64, 68, SICK, 2600],
      [66, -70, TUBE2, 2300],
      [-64, -52, SODIUM, 2000],
      [61, 54, SICK, 2100],
      [0, -56, SICK, 2700],
      [-31, -28, TUBE, 2500],
      [31, 12, SICK, 2500],
    ] as const)
      // prettier-ignore
      near(e, n, { c, power, tag: "tube" });
    FLICKS.forEach((s, i) => s.at.forEach(([e, n]) => near(e, n, { c: s.color, power: s.power, tag: `flick${i}` })));
    const loose = new Set<number>();
    for (const [e, n] of [
      [-31, 4],
      [31, -14],
    ]) {
      // prettier-ignore
      near(e, n, { c: "", power: 0, tag: "spark" });
      loose.add([...fate.keys()].at(-1)!);
    }
    fits.forEach(({ e, n, alongN }, i) => {
      const y = C - 1.4,
        w = fate.get(i),
        on = !!w?.power,
        r = q(),
        hang = loose.has(i) || (!on && r < 0.3),
        bare = !on && !hang && r < 0.55;
      const turn = alongN ? 0 : 90,
        lean = hang ? (q() < 0.5 ? -1 : 1) * (24 + 16 * q()) : 0,
        a = (lean * Math.PI) / 180;
      // (what hangs swings down from the wire that held)
      const drop = hang ? Math.abs(dm.sin(a)) * 0.7 : 0;
      const b = (len: number, wide: number, up: number, tall: number, look: object) =>
        P.push({
          t: "box",
          p: at(e + (alongN ? 0 : dm.sin(a) * up), y - drop + up * dm.cos(a), n - (alongN ? dm.sin(a) * up : 0)),
          s: [wide, tall, len],
          yaw: turn,
          tilt: [lean, 0],
          ...look,
        } as Prim); // prettier-ignore
      b(1.9, 0.32, 0.05, 0.1, s("steel", on ? undefined : "#8a8074"));
      if (!bare)
        b(1.76, 0.1, -0.03, 0.08, on && w!.tag === "tube" ? lens(w!.c) : s("plaster", w ? "#8c8878" : "#4a463e"));
      for (const u of [-0.7, 0.7]) {
        // (the wire that let go is a stump under the slab)
        const gone = hang && u * lean > 0;
        const [ee, nn] = alongN ? [e, n + u] : [e + u, n];
        P.push(
          bx(ee - 0.012, ee + 0.012, gone ? C - 0.4 : y + 0.1, C - 0.02, nn - 0.012, nn + 0.012, s("iron", "#2a2a2a")),
        );
      }
      if (w) L.push({ p: at(e, y - 0.25 - drop, n), color: w.c || SODIUM, power: w.power || 0.01, r: 0.35, tag: w.tag + (alongN ? "" : " across") }); // prettier-ignore
    });
  }
  // what still has a battery: green over the foot of every way up, a red bulkhead on every other column
  for (const S of STAIRS) {
    const e = (S.r[0] + S.r[1]) / 2,
      n = S.up > 0 ? S.r[2] - 0.6 : S.r[3] + 0.6;
    P.push(bx(e - 0.7, e + 0.7, C - 1.32, C - 1.0, n - 0.1, n + 0.1, s("iron", "#1c1e20")), bx(e - 0.6, e + 0.6, C - 1.26, C - 1.06, n - 0.13, n + 0.13, lens("#48ff90"))); // prettier-ignore
    for (const u of [-0.5, 0.5]) P.push(bx(e + u - 0.015, e + u + 0.015, C - 1.0, C - 0.02, n - 0.015, n + 0.015, s("iron", "#2a2a2a"))); // prettier-ignore
    L.push({ p: at(e, C - 1.7, n), color: "#48ff90", power: 620, r: 0.3, tag: "sign" });
  }
  // the ways under the hollow stairs
  for (const S of STAIRS.filter((q) => q.hollow)) {
    const e = (S.r[0] + S.r[1]) / 2,
      n = S.up > 0 ? S.r[3] - 5.5 : S.r[2] + 5.5;
    P.push(
      bx(e - 0.5, e + 0.5, 5.0, 5.1, n - 0.12, n + 0.12, s("steel")),
      bx(e - 0.45, e + 0.45, 4.94, 5.0, n - 0.07, n + 0.07, lens(SODIUM)),
    );
    L.push({ p: at(e, 4.6, n), color: SODIUM, power: 1300, r: 0.3, tag: "tube" });
  }

  // ── columns: tile below, a collar, a flared head ──
  const posts: P2[] = [
    [-26, 23],
    [-26, 34.6],
    [-10, 23],
    [-10, 34.6],
    [-7, 56],
    [7, 56],
  ];
  for (const [e, n] of [...posts, ...posts.map(([e, n]): P2 => [-e, -n])]) {
    const b = (o: number, y0: number, y1: number, look: object) =>
      P.push(bx(e - 0.5 - o, e + 0.5 + o, y0, y1, n - 0.5 - o, n + 0.5 + o, look));
    b(0.05, 0, 1.4, s("oxblood"));
    b(0.08, 1.4, 1.5, s("steel"));
    b(0.03, 1.5, 4.9, s("tile"));
    b(0.07, 4.9, 5.05, s("oxblood"));
    b(0.12, 5.6, 6.0, s("cast"));
    b(0.3, 6.0, C - 0.78, s("cast"));
  }
  for (const [i, [e, n]] of [...posts, ...posts.map(([e, n]): P2 => [-e, -n])].entries()) {
    if (i % 2) continue;
    for (const d of [-1, 1]) {
      const n0 = n + d * 0.56;
      P.push(
        bx(e - 0.16, e + 0.16, 2.2, 2.42, Math.min(n0, n0 + d * 0.1), Math.max(n0, n0 + d * 0.1), lens("#ff4a24")),
      );
    }
    L.push({ p: at(e, 2.2, n + 1.3), color: "#ff4a24", power: 170, r: 0.15, tag: "sign" });
  }
  // the clock's works between the floors: a riveted green drum, bands, a gauge board, pipes up
  P.push(
    ...[0.6, 2.2, 3.8, 5.4].map(
      (y): Prim =>
        ({
          t: "lathe",
          p: at(0, y, 0),
          prof: [
            [4, 0],
            [4.09, 0.04],
            [4.09, 0.3],
            [4, 0.34],
          ],
          seg: 32,
          ...s("steel"),
        }) as Prim,
    ),
    {
      t: "lathe",
      p: at(0, 0, 0),
      prof: [
        [4.35, 0],
        [4.35, 0.2],
        [4.1, 0.45],
        [4, 0.45],
      ],
      seg: 32,
      ...s("cast"),
    } as Prim,
  );
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2 + 0.2;
    P.push({
      t: "cyl",
      p: at(dm.sin(a) * 4.16, 0.4, dm.cos(a) * 4.16),
      r: i % 3 ? 0.07 : 0.12,
      h: C - 0.5,
      seg: 8,
      ...s("pipe", i % 3 ? "#8a8f92" : "#7a2a22"),
    } as Prim);
  }
  for (const to of [36, 126, 216, 306])
    P.push(
      cabinet(
        to % 180 === 36 ? "cabinet" : "hose",
        dm.sin(to * RAD) * 4.12,
        0.9,
        dm.cos(to * RAD) * 4.12,
        1.3,
        1.7,
        0.3,
        to,
        "s_grey",
      ),
    );

  // ── signs over the platforms, names on the walls ──
  for (const [e, n, pic, to] of [
    [-33.6, 18, "TRACK 1", 90],
    [-33.6, -44, "TRACK 1", 90],
    [33.6, -18, "TRACK 2", 90],
    [33.6, 44, "TRACK 2", 90],
    [-49.5, -8, "TRACK 1", 0],
    [-49.5, 62, "TRACK 1", 0],
    [50.5, 8, "TRACK 2", 0],
    [50.5, -62, "TRACK 2", 0],
    [0, 43, "TO THE HALL", 0],
    [0, -43, "TO THE HALL", 0],
    [-18, -9, "TO THE HALL", 0],
    [18, 9, "TO THE HALL", 0],
  ] as [number, number, Pic, number][]) {
    const w = pic === "TO THE HALL" ? 3.6 : 2.9,
      h = w / wide(pic),
      y = C - 1.95;
    P.push(cabinet(pic, e, y, n, w, h, 0.14, to, "s_blue", true));
    for (const o of [-1, 1]) {
      const [de, dn] = to === 0 ? [o * w * 0.38, 0] : [0, o * w * 0.38];
      P.push(bx(e + de - 0.02, e + de + 0.02, y + h, C, n + dn - 0.02, n + dn + 0.02, s("iron", "#2a2a2a")));
    }
  }
  for (const [e, n] of INDICATORS) {
    P.push(bx(e - 1.98, e + 1.98, 5.12, 6.12, n - 0.12, n + 0.12, s("iron", "#1c1e20")));
    for (const o of [-1.5, 1.5])
      P.push(bx(e + o - 0.03, e + o + 0.03, 6.12, C, n - 0.03, n + 0.03, s("iron", "#2a2a2a")));
    L.push({ p: at(e, 4.8, n), color: "#ffb648", power: 240, r: 0.4, tag: "sign" });
  }
  // (in the bays, clear of the pilasters on every eighth metre)
  const names: [number, number, 90 | 270, number][] = [
    [-HE, -60, 90, 0],
    [-HE, -28, 90, 1],
    [-HE, 44, 90, 1],
    [-HE, 60, 90, 0],
    [74, -60, 270, 1],
    [74, -44, 270, 0],
    [66, 44, 270, 0],
    [66, 68, 270, 1],
  ];
  for (const [e, n, to, k] of names)
    P.push(panel(k ? "name plate" : "name plate 2", e + (to === 90 ? 0.05 : -0.05), 3.6, n, 5.2, to));
  P.push(panel("name plate", 0, 3.7, PN - 0.05, 6.4, 180), panel("name plate 2", 0, 3.7, -PN + 0.05, 6.4, 0));

  // ── machines, benches, bins, the busker's things: against the walls, out of the lanes (they collide) ──
  const machine = (pic: Pic, e: number, n: number, to: number, paint: Pic, w = 1.05, h = 1.95): void => {
    P.push(cabinet(pic, e, 0, n, w, h, 0.8, to, paint));
    P.push(
      bx(
        e - (to % 180 ? 0.4 : w / 2),
        e + (to % 180 ? 0.4 : w / 2),
        0,
        h,
        n - (to % 180 ? w / 2 : 0.4),
        n + (to % 180 ? w / 2 : 0.4),
        { mat: Mat.Prop, ghost: true, tag: "machine" },
      ),
    );
  };
  const lit = (e: number, n: number, c: string) =>
    L.push({ p: at(e, 1.5, n), color: c, power: 900, r: 0.3, tag: "sign" });
  machine("cola", -69.55, 40, 90, "s_red");
  machine("zapra", -69.55, 41.3, 90, "s_purple");
  lit(-68.6, 40.6, "#ffb0a0");
  machine("snack", -69.55, -22, 90, "s_blue");
  lit(-68.6, -22, "#a0d0ff");
  machine("ticketm", -69.55, -20.7, 90, "s_green");
  machine("cola", 73.55, -56, 270, "s_red");
  machine("snack", 73.55, -54.7, 270, "s_blue");
  lit(72.6, -55.3, "#d0c0ff");
  machine("zapra", 65.55, 50, 270, "s_purple");
  lit(64.6, 50, "#c0a0ff");
  machine("ticketm", 65.55, 51.3, 270, "s_green");
  machine("zapra", -14, PN - 0.45, 180, "s_purple");
  machine("cola", -12.7, PN - 0.45, 180, "s_red");
  lit(-13.3, PN - 1.4, "#e0b0d0");
  machine("snack", 14, -PN + 0.45, 0, "s_blue");
  machine("cola", 12.7, -PN + 0.45, 0, "s_red");
  lit(13.3, -PN + 1.4, "#c0c0ff");
  for (const [e, n, to] of [
    [-HE + 0.02, -32, 90],
    [-HE + 0.02, 56, 90],
    [65.98, 60, 270],
    [73.98, -68, 270],
  ]) {
    P.push(cabinet("phone", e + (to === 90 ? 0.18 : -0.18), 1.1, n, 0.7, 1.2, 0.34, to, "s_yellow"));
    P.push(cabinet("hose", e + (to === 90 ? 0.12 : -0.12), 0.9, n + 2.4, 0.95, 1.3, 0.22, to, "s_red"));
  }
  for (const [e, n, to] of [
    [-HE + 0.2, -46, 90],
    [-HE + 0.2, 50, 90],
    [-HE + 0.2, -60, 90],
    [73.8, -48, 270],
    [65.8, 38, 270],
    [65.8, 64, 270],
  ])
    bench(e, n, 2.6, to, true);
  for (const z of [-1, 1]) for (const e of [-22, 22]) bench(e, z * (PN - 0.1), 2.6, z > 0 ? 180 : 0, true);
  const bin = (e: number, n: number): void => {
    P.push(
      ...named("bin", [
        {
          t: "lathe",
          p: at(e, 0, n),
          prof: [
            [0.3, 0],
            [0.36, 0.05],
            [0.4, 0.95],
            [0.44, 0.98],
            [0.4, 1.02],
            [0.3, 0.95],
            [0, 0.9],
          ],
          seg: 12,
          ...s("steel"),
          deco: false,
        } as Prim,
      ]),
    );
  };
  for (const [e, n] of [
    [-69.3, -42.5],
    [-69.3, 52.8],
    [73.3, -51],
    [65.4, 41],
    [-17, 74.4],
    [17, -74.4],
  ])
    bin(e, n);
  // (a busker's amp, his case open beside it, by the north wall)
  P.push(
    ...named("amp", [
      bx(26.6, 27.5, 0, 0.75, 74.3, 74.9, { ...s("leather", "#1c1a1a"), deco: false }),
      bx(28.0, 29.3, 0, 0.14, 73.9, 74.5, { ...s("leather", "#4a1e1a"), deco: false }),
    ]),
    bx(26.68, 27.42, 0.08, 0.58, 74.27, 74.3, s("duct")),
    bx(28.06, 29.24, 0.14, 0.15, 73.96, 74.44, s("leather", "#7a1f2a")),
    bx(28.0, 29.3, 0.1, 0.7, 74.5, 74.56, s("leather", "#4a1e1a")),
  );

  // ── the platform kiosks: boarded up, plastered over ──
  for (const z of [-1, 1]) {
    const n = z * 50;
    P.push(
      bx(-3.7, 3.7, 0, 0.3, n - 2.2, n + 2.2, s("oxblood")),
      bx(-3.8, 3.8, 3, 3.18, n - 2.3, n + 2.3, s("steel")),
      bx(-3.65, 3.65, 2.35, 2.95, n - 2.12, n + 2.12, s("green")),
    );
    for (const to of [0, 180]) {
      const o = to ? -1 : 1;
      P.push(panel("NEWS", 0, 2.65, n + o * 2.15, 0.5 * wide("NEWS"), to));
      for (let k = 0; k < 6; k++)
        P.push(
          bx(
            -3.3 + k * 1.1,
            -2.28 + k * 1.1,
            0.4 + Q() * 0.06,
            2.24 + Q() * 0.06,
            Math.min(n + o * 2, n + o * (2.05 + Q() * 0.03)),
            Math.max(n + o * 2, n + o * (2.05 + Q() * 0.03)),
            s("board", K.pick(["#8a6a44", "#9a7a52", "#7a5c3c"])),
          ),
        );
      (["p_smash", "p_boots", "p_zapra", "p_hand", "p_nova"] as Pic[]).forEach((q, i) =>
        P.push(
          panel(q, -2.5 + i * 1.22 + (Q() - 0.5) * 0.1, 1.3 + (Q() - 0.5) * 0.2, n + o * (2.1 + i * 0.004), 0.95, to),
        ),
      );
    }
    for (const to of [90, 270])
      P.push(
        panel(to === 90 ? "p_rodeo" : "p_badlands", (to === 90 ? 1 : -1) * 3.56, 1.35, n - 0.8, 1.05, to),
        panel(to === 90 ? "p_krono" : "p_coffee", (to === 90 ? 1 : -1) * 3.56, 1.4, n + 0.7, 1.05, to),
      );
  }

  // ── the jumps' signals: a post beside each kicker, its lamps toward whoever comes (src/view/stationDress.ts lights them) ──
  for (const j of JUMPS) {
    const { dir } = jumpAt(j);
    const [e, n] = signalAt(j);
    const hull = (u0: number, u1: number, y0: number, y1: number, d0: number, d1: number, look: object): void => {
      const q = (u: number, d: number, y: number): P3 =>
        at(e + dir[1] * u + dir[0] * d, y, n - dir[0] * u + dir[1] * d);
      const A = [q(u0, d0, y0), q(u1, d0, y0), q(u1, d1, y0), q(u0, d1, y0)],
        B = [q(u0, d0, y1), q(u1, d0, y1), q(u1, d1, y1), q(u0, d1, y1)];
      P.push({
        t: "hull",
        p: [0, 0, 0],
        faces: [A, B, ...A.map((_, k): P3[] => [A[k], A[(k + 1) % 4], B[(k + 1) % 4], B[k]])],
        ...look,
      } as Prim);
    };
    hull(-0.2, 0.2, 0, 0.12, -0.2, 0.2, s("cast"));
    hull(-0.05, 0.05, 0.12, 2.3, -0.05, 0.05, s("leather", "#c89a20"));
    hull(-0.24, 0.24, 2.3, 3.4, -0.1, 0.16, s("leather", "#1c1e20"));
    for (const y of [2.98, 2.46]) hull(-0.2, 0.2, y + 0.33, y + 0.38, -0.34, -0.1, s("leather", "#1c1e20"));
  }
}
