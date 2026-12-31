// The MERIDIAN TERMINAL from outside (stationOut.ts), built of its parts: every course, arch, cornice and window is where the
// wall has it. The long sides are arcades before the hall's own windows: through the arches one sees the hall. The two ends
// stand off the hall's end walls by a gallery with chandeliers, doors and a floor, and that is what is behind their glass.
// The clock tower is hollow: a stair and lamps inside, and one sees through its windows and out on the other side.
import { HALL, VAULT, windowFoot, WINDOWS } from "../../sim/arenas/station.ts";
import { as } from "./envTex.ts";
import { mul, type Lamp, type Spark, type V3 } from "./kit.ts";
import {
  acanthus,
  balustrade,
  casement,
  Face,
  feather,
  hewn,
  letters,
  mould,
  pane,
  rgb,
  surround,
  urn,
  volute,
  wall,
  type Hole,
  type Look,
  type Site,
} from "./masonry.ts";
import { GLASS } from "./panes.ts";

/** The street outside: the hall's floor is a flight of steps over it. */
export const G = 5.2;
/** The terminal's outer faces, the inner side of the arcades, the hall's end walls, the eaves. */
const X = 79,
  F = 84,
  AR = 74.6,
  BACK = 77.3,
  EAVES = 33.5;
export const TOWER = { x: 90, z: 88, h: 8.5 };
/** Where the rusticated foot of the terminal ends; the ledges rain drips from (kit.ts HEWN_GLSL): the house's, the tower's. */
export const BAND = 10.5;
export const LEDGES = [10.5, 28.95, 31.75, 33.05, 7.1, 0, 0, 0, 21, 25.1, 38, 41.9, 54.6, 59.6, 75.4, 88.2];
/** Metres the clock's dials stand over the street plan (hands: stationOut.ts). */
export const DIAL = { y: 66.6, r: 4.5, d: 0.22 };

export const STONE = hewn("#e3c6a0"),
  BASE = hewn("#b99f82"),
  TRIM = hewn("#f0d9b6"),
  NICHE = hewn("#b89f82"),
  COPPER = as("zinc", rgb("#94a196")),
  VERDIGRIS = as("steel", rgb("#76857b")),
  BRONZE = as("steel", rgb("#7a5a34")),
  IRON = as("steel", rgb("#3a3a38")),
  PLASTER = as("render", rgb("#dccfb0")),
  GREEN = as("none", rgb("#2c5a44")),
  FLOOR = as("paving", rgb("#a89c86")),
  FELT = as("membrane", rgb("#77746c"));
const WARM: V3 = [1, 0.78, 0.5];
/** The glass of a lamp: white by day. */
const GLOBE = as("none", [0.6, 0.5, 0.36]);
const S: Look = { h: 0.9, cut: 3 },
  RUST: Look = { h: 0.65, cut: 1 },
  PLAIN: Look = { h: 0 };

const roofY = (x: number): number => {
  const u = Math.min(1, Math.abs(x) / 70);
  return Math.abs(x) > 70 ? EAVES : HALL + VAULT.foot + (VAULT.crown - VAULT.foot) * (1 - u * u) + 2.2;
};

/** A pilaster: base, shaft with a sunk panel, a capital of three steps and leaves. */
function pilaster(f: Face, u: number, w: number, y0: number, y1: number, d: number, lite: boolean): void {
  const h = w / 2;
  f.box(u - h - 0.22, u + h + 0.22, y0, y0 + 0.7, d, d + 0.72, TRIM, PLAIN, "flrt");
  f.box(u - h - 0.1, u + h + 0.1, y0 + 0.7, y0 + 1.05, d, d + 0.6, TRIM, PLAIN, "flrt");
  f.box(u - h, u + h, y0 + 1.05, y1 - 1.7, d, d + 0.45, TRIM, PLAIN, "flr");
  if (!lite)
    for (const o of [-0.22, 0.22])
      f.box(u + o * w - 0.07, u + o * w + 0.07, y0 + 1.6, y1 - 2.2, d + 0.45, d + 0.53, TRIM, PLAIN, "flrt");
  f.box(u - h - 0.06, u + h + 0.06, y1 - 1.7, y1 - 1.5, d, d + 0.56, TRIM, PLAIN);
  // (the bell of the capital, wider at the top, with three leaves on it)
  f.quad([u - h, y1 - 1.5, d + 0.45], [u + h, y1 - 1.5, d + 0.45], [u + h + 0.26, y1 - 0.35, d + 0.8], [u - h - 0.26, y1 - 0.35, d + 0.8], TRIM, [0, -0.3, 1], PLAIN); // prettier-ignore
  for (const s of [-1, 1]) f.quad([u + s * h, y1 - 1.5, d], [u + s * h, y1 - 1.5, d + 0.45], [u + s * (h + 0.26), y1 - 0.35, d + 0.8], [u + s * (h + 0.26), y1 - 0.35, d], TRIM, [s, -0.2, 0], PLAIN); // prettier-ignore
  if (!lite) {
    for (const o of [-0.62, 0, 0.62]) acanthus(f, u + o * w * 0.5 * 1.1, y1 - 1.5, w * 0.36, 0.62, d + 0.46, TRIM);
    for (const o of [-0.31, 0.31]) acanthus(f, u + o * w * 1.1, y1 - 1.18, w * 0.32, 0.6, d + 0.56, TRIM);
    for (const q of [-1, 1]) volute(f, u + q * (h + 0.04), y1 - 0.56, 0.24, q, d + 0.66, 0.24, TRIM);
  }
  f.box(u - h - 0.34, u + h + 0.34, y1 - 0.35, y1, d, d + 0.9, TRIM, PLAIN);
}

/** A bronze lantern on a bracket. */
function lantern(f: Face, u: number, y: number, d: number, lights: Spark[], lamps: Lamp[], k = 1): void {
  f.box(u - 0.08, u + 0.08, y + 0.9, y + 1.05, d, d + 0.75, BRONZE, {}, "flrtb");
  f.box(u - 0.34, u + 0.34, y + 0.62, y + 0.74, d + 0.35, d + 1.03, BRONZE);
  f.box(u - 0.2, u + 0.2, y + 0.74, y + 0.92, d + 0.49, d + 0.89, BRONZE, {}, "flr");
  f.box(u - 0.22, u + 0.22, y - 0.1, y + 0.62, d + 0.47, d + 0.91, GLOBE, { lit: 3.2 }, "flrb");
  for (const [a, b] of [[-1, 0], [1, 0], [-1, 1], [1, 1]]) f.box(u + a * 0.25 - 0.03, u + a * 0.25 + 0.03, y - 0.16, y + 0.62, d + 0.42 + b * 0.5, d + 0.48 + b * 0.5, BRONZE, {}, "flr"); // prettier-ignore
  f.box(u - 0.28, u + 0.28, y - 0.2, y - 0.1, d + 0.41, d + 0.97, BRONZE);
  lights.push({ p0: f.P(u, y + 0.25, d + 0.69), col: mul(WARM, 0.8 * k), size: 1 });
  lamps.push({ p: f.P(u, y + 0.3, d + 1.6), col: mul(WARM, 1.7 * k), r: 2.6 });
}

/** The entablature round the whole house (architrave, frieze, a cornice on dentils), up to y1. */
const ENTABLATURE: [number, number][] = [
  [0, 28.95],
  [0.42, 28.95],
  [0.42, 29.4],
  [0.56, 29.4],
  [0.56, 29.75],
  [0.3, 29.75],
  [0.3, 31.2],
  [0.7, 31.2],
  [0.7, 31.75],
  [1.55, 31.95],
  [1.55, 32.35],
  [1.8, 32.75],
  [1.8, 32.95],
  [0, 33.3],
];
function dentils(f: Face, u0: number, u1: number, y: number, d: number, lite: boolean): void {
  const n = Math.round((u1 - u0) / (lite ? 3.2 : 1.25));
  for (let i = 0; i < n; i++) {
    const u = u0 + ((u1 - u0) * (i + 0.5)) / n;
    f.box(u - 0.28, u + 0.28, y, y + 0.42, d, d + 0.62, TRIM, PLAIN, "flrb");
  }
}

export interface Shell {
  /** What the hall's windows show too, on either side; what nobody in the hall can see (the ends, the roof, the arcades' faces). */
  west: Site;
  east: Site;
  ends: Site;
  /** Against the outer side of the hall's own wall, in the depth of the arcades. */
  lining: Site;
  lights: Spark[];
  lamps: Lamp[];
  lite: boolean;
}

/** The house, as pieces of work one after the other. */
export function terminal(o: Shell): (() => void)[] {
  const K = o.lite ? 8 : 14;
  return [
    () => arcade(o, 1, K),
    () => arcade(o, -1, K),
    () => mould(o.ends.b, { x0: -X, x1: X, z0: -F, z1: F }, ENTABLATURE, TRIM, PLAIN, 5),
    () => end(o, -1, K),
    () => end(o, 1, K),
    () => portico(o),
    () => roof(o),
    () => tower(o),
  ];
}

/** A long side: six arches before the hall's own windows. */
function arcade(o: Shell, s: number, K: number): void {
  const { b } = o.ends;
  const { lite, lights, lamps } = o;
  const r0 = WINDOWS.w / 2 + 0.3,
    spring = HALL + WINDOWS.spring;
  const inn = s > 0 ? o.west : o.east;
  // (what the hall sees of it: the arches' depth, the wall under the glass; and its outer face)
  const f = new Face(o.ends, s * X, 0, s, 0),
    fa = new Face(inn, s * X, 0, s, 0),
    fi = new Face(inn, s * AR, 0, s, 0),
    fg = new Face(o.ends, s * AR, 0, s, 0);
  const mids = WINDOWS.n.map((n) => -s * n).sort((p, q) => p - q);
  const holes: Hole[] = mids.map((c) => ({ c, w: r0 * 2, foot: HALL, head: spring, arch: true }));
  // (a tall window into the gallery at each corner)
  const ends: Hole[] = [-1, 1].map((q) => ({ c: q * 80.3, w: 2.6, foot: HALL + 2, head: 21, arch: true }));
  f.rect(-F, F, G - 1, G + 1.9, 0, BASE, RUST);
  wall(fa, -76.8, 76.8, G + 1.9, 29.2, 0, X - AR, holes, STONE, TRIM, S, K);
  for (const h of ends)
    wall(f, Math.min(h.c, 0) < 0 ? -F : 76.8, h.c < 0 ? -76.8 : F, G + 1.9, 29.2, 0, 1.1, [h], STONE, TRIM, S, 8);
  for (const h of ends) {
    surround(f, h, 0.45, 0.02, 0.22, TRIM, PLAIN, 8);
    casement(f, h, -0.6, IRON, { cols: 2, step: 2.1, glass: GLASS.clear, K: 8, fan: 4 });
  }
  // the base: a plinth, a bead over it
  f.box(-F, F, G - 1, G + 0.7, 0, 0.45, BASE, RUST, "ft");
  f.box(-F, F, G + 1.9, G + 2.3, 0, 0.3, TRIM, PLAIN);
  for (const h of holes) {
    surround(f, h, 0.72, 0, 0.32, TRIM, PLAIN, K, false);
    // imposts where the arch springs
    for (const q of [-1, 1])
      f.box(
        h.c + q * (r0 + 0.36) - 0.62,
        h.c + q * (r0 + 0.36) + 0.62,
        spring - 0.5,
        spring + 0.1,
        0,
        0.55,
        TRIM,
        PLAIN,
      );
    // the terrace in it: its floor, a balustrade before it, the wall below the hall's own window behind
    const n = -s * h.c,
      foot = HALL + windowFoot(s < 0 ? 1 : -1, n) - 0.3;
    fi.rect(h.c - r0, h.c + r0, G - 1, foot, 0, STONE, S);
    fa.quad([h.c - r0, HALL + 0.01, -(X - AR)], [h.c + r0, HALL + 0.01, -(X - AR)], [h.c + r0, HALL + 0.01, 0], [h.c - r0, HALL + 0.01, 0], FLOOR, [0, 1, 0]); // prettier-ignore
    fi.box(h.c - r0, h.c + r0, foot - 0.45, foot + 0.05, 0, 0.5, TRIM, PLAIN, "ftb");
    if (foot > HALL + 5) {
      // (under the raised floors the wall is tall: three sunk panels with a wreath of iron in the middle one)
      for (const q of [-1, 0, 1]) {
        const u = h.c + q * 4.9;
        for (const [a, c, y0, y1] of [[-2, 2, HALL + 1.2, HALL + 1.5], [-2, 2, foot - 1.6, foot - 1.3], [-2.2, -1.9, HALL + 1.2, foot - 1.3], [1.9, 2.2, HALL + 1.2, foot - 1.3]]) fi.box(u + a, u + c, y0, y1, 0, 0.18, TRIM, PLAIN); // prettier-ignore
      }
    } else
      for (const q of [-1, 1])
        fi.box(h.c + q * 4 - 2.6, h.c + q * 4 + 2.6, HALL + 0.5, foot - 0.9, 0, 0.15, TRIM, PLAIN);
    balustrade(fa, h.c - r0, h.c + r0, HALL, 1.15, -0.25, TRIM, lite ? 0 : 0.62, false);
    // a frame of stone before the hall's own reveal, one-sided like the glass
    for (const [a, c] of [
      [-1, -0.92],
      [0.92, 1],
    ])
      fg.rect(h.c + a * r0, h.c + c * r0, foot, spring, 0.06, TRIM, PLAIN);
    for (let k = 0; k < K; k++) {
      const at = (j: number, r: number): [number, number, number] => [
        h.c + Math.cos(Math.PI * (1 - j / K)) * r,
        spring + Math.sin(Math.PI * (1 - j / K)) * r,
        0.06,
      ];
      fg.quad(at(k, r0 * 0.92), at(k + 1, r0 * 0.92), at(k + 1, r0), at(k, r0), TRIM, [0, 0, 1], PLAIN);
    }
    // the hall's wall behind it, seen past the frame, has the hall's light on it (five times the street's): lined with stone
    const fl = new Face(o.lining, s * 72.04, 0, s, 0),
      ri = WINDOWS.w / 2 + 0.02,
      ro = 12.45,
      sill = foot + 0.3;
    for (const q of [-1, 1])
      fl.rect(h.c + (q < 0 ? -ro : ri), h.c + (q < 0 ? -ri : ro), sill - 2, spring, 0, TRIM, PLAIN);
    fl.rect(h.c - ri, h.c + ri, sill - 2, sill - 0.02, 0, TRIM, PLAIN);
    for (let k = 0; k < 12; k++) {
      const at = (j: number, r: number): [number, number, number] => [h.c + Math.cos(Math.PI * (1 - j / 12)) * r, spring + Math.sin(Math.PI * (1 - j / 12)) * r, 0]; // prettier-ignore
      fl.quad(at(k, ri), at(k + 1, ri), at(k + 1, ro), at(k, ro), TRIM, [0, 0, 1], PLAIN);
    }
    // glass in the arch: seen from the street only (from the hall one looks out through its own)
    pane(fg, { ...h, foot: foot + 0.05, w: h.w - 0.1 }, 0.1, GLASS.clear, K);
    // a drainpipe's hopper and pipe beside every other arch
    lamps.push({ p: f.P(h.c, HALL + 2.2, -1.5), col: mul(WARM, 1.6), r: 4 });
  }
  // the piers: two pilasters on each, a lantern between them, a roundel over it, a niche with a bronze vase
  const piers = [-F + 4.2, ...mids.slice(0, -1).map((u) => u + 12.5), F - 4.2];
  for (const [i, u] of piers.entries()) {
    const edge = i === 0 || i === piers.length - 1,
      q = i === 0 ? -1 : 1;
    if (edge) {
      // (at the corner: one on either side of the gallery's window, and quoins that go round the corner)
      for (const v of [q * 73.4, q * 82.9]) pilaster(f, v, 1.5, G + 2.3, 28.95, 0, lite);
      lantern(f, q * 76.2, 12.4, 0, lights, lamps);
      continue;
    }
    for (const v of [-2.9, 2.9]) pilaster(f, u + v, 1.5, G + 2.3, 28.95, 0, lite);
    f.box(u - 1.5, u + 1.5, 23.4, 26.4, 0, 0.12, TRIM, PLAIN);
    for (let k = 0; k < 10; k++) {
      const [a, c] = [(k / 10) * Math.PI * 2, ((k + 1) / 10) * Math.PI * 2];
      f.strip(
        u + Math.cos(a) * 0.95,
        24.9 + Math.sin(a) * 0.95,
        u + Math.cos(c) * 0.95,
        24.9 + Math.sin(c) * 0.95,
        0.26,
        0.12,
        0.3,
        TRIM,
        PLAIN,
      );
    }
    f.strip(u - 0.6, 24.9, u + 0.6, 24.9, 0.14, 0.12, 0.22, BRONZE);
    f.strip(u, 24.3, u, 25.5, 0.14, 0.12, 0.22, BRONZE);
    const niche: Hole = { c: u, w: 1.9, foot: 15.4, head: 19.4, arch: true };
    surround(f, niche, 0.28, 0, 0.2, TRIM, PLAIN, 6);
    f.rect(u - 0.95, u + 0.95, 15.4, 19.4, 0.03, NICHE, PLAIN);
    // (its head is a shell; the urn stands out on a bracket)
    for (let k = 0; k < 7; k++) feather(f, u, 19.35, (Math.PI * (k + 0.5)) / 7, 0.86, 0.34, 0.03, 0.12, TRIM);
    f.box(u - 0.72, u + 0.72, 15.4, 15.62, 0, 1.2, TRIM, PLAIN);
    f.quad(
      [u - 0.35, 14.5, 0.1],
      [u + 0.35, 14.5, 0.1],
      [u + 0.6, 15.4, 1.1],
      [u - 0.6, 15.4, 1.1],
      TRIM,
      [0, -0.5, 1],
      PLAIN,
    );
    for (const q of [-1, 1]) f.quad([u + q * 0.35, 14.5, 0], [u + q * 0.35, 14.5, 0.1], [u + q * 0.6, 15.4, 1.1], [u + q * 0.6, 15.4, 0], TRIM, [q, -0.2, 0], PLAIN); // prettier-ignore
    const at = f.P(u, 0, 0.64);
    urn(b, at[0], 15.62, at[2], 1.12, lite ? 9 : 18, TRIM, [0, 1]);
    lantern(f, u, 10.6, 0, lights, lamps);
    // the pipe from the gutter
    f.box(u - 1.72, u - 1.54, G + 0.7, 28.9, 0, 0.2, VERDIGRIS, {}, "flr");
    f.box(u - 1.9, u - 1.36, 27.6, 28.3, 0, 0.42, VERDIGRIS);
  }
  for (const u of piers) f.box(Math.max(-F, u - 4.0), Math.min(F, u + 4.0), BAND, BAND + 0.3, 0, 0.2, TRIM, PLAIN);
  dentils(f, -F, F, 31.32, 0.3, lite);
  // the parapet
  const post = [-F, -75, -62.5, -50, -37.5, -25, -12.5, 0, 12.5, 25, 37.5, 50, 62.5, 75, F];
  for (let i = 0; i < post.length - 1; i++)
    balustrade(f, post[i], post[i + 1], 33.2, 1.75, 0.1, TRIM, lite ? 0 : 1.05, i > 0);
}

/** An end of the terminal: its wall, windows, the gallery behind them. */
function end(o: Shell, s: number, K: number): void {
  const { lite, lights, lamps } = o;
  const T = o.ends,
    b = T.b;
  const f = new Face(T, 0, s * F, 0, s);
  const y0 = G + 2.2;
  const win = (c: number): Hole => ({ c, w: 8.6, foot: 10.8, head: 21.4, arch: true });
  const door = (c: number): Hole => ({ c, w: 6.4, foot: y0, head: 16.6, arch: true });
  const doors = s > 0 ? [0, -11.2, 11.2, -22.4, 22.4].map(door) : [];
  const wins = (s > 0 ? [-69, -56, -43, 43, 56, 69] : [-65, -52, -39, -26, -13, 0, 13, 26, 39, 52, 65]).map(win);
  const deep = 1.1;
  f.rect(-X, X, G - 1, y0, 0, BASE, RUST);
  wall(f, -X, X, y0, 29.2, 0, deep, [...doors, ...wins], STONE, TRIM, S, K);
  // a terrace before it, as deep as the platforms' tunnels run out under it: a wall in courses, a balustrade, steps at the corners
  const E = 6.9;
  const parts: [number, number][] = s > 0 ? [[-X, -35], [35, X]] : [[-X, X]]; // prettier-ignore
  b.quad([-X, y0, s * F], [X, y0, s * F], [X, y0, s * (F + E)], [-X, y0, s * (F + E)], FLOOR, [0, 1, 0], { sub: 6 });
  for (const [a, c] of parts) {
    f.rect(a, c, G - 1, y0, E, STONE, { h: 0.55, cut: 1, sub: 6 });
    f.box(a, c, G - 1, G + 0.45, E, E + 0.3, BASE, PLAIN, "ftlr");
    f.box(a, c, y0 - 0.3, y0 + 0.04, E - 0.4, E + 0.22, TRIM, PLAIN);
    const n = Math.max(1, Math.round((c - a) / 11));
    for (let i = 0; i < n; i++) balustrade(f, a + ((c - a) * i) / n, a + ((c - a) * (i + 1)) / n, y0 + 0.04, 1.05, E, TRIM, lite ? 0 : 0.66, true); // prettier-ignore
  }
  for (const q of [-1, 1]) {
    const e = new Face(T, q * X, s * (F + E / 2), q, 0);
    e.rect(-E / 2, E / 2, G - 1, y0, 0, STONE, { h: 0.55, cut: 1 });
    e.box(-E / 2, E / 2, y0 - 0.3, y0 + 0.04, -0.4, 0.22, TRIM, PLAIN);
    balustrade(e, -E / 2 + 0.4, E / 2 - 0.4, y0 + 0.04, 1.05, 0, TRIM, lite ? 0 : 0.66, false);
  }
  for (const h of wins) {
    surround(f, h, 0.7, 0, 0.34, TRIM, PLAIN, K);
    casement(f, h, -0.62, IRON, { cols: 6, step: 1.75, bar: 0.08, glass: GLASS.clear, K, fan: 6 });
    for (const q of [-1, 1])
      f.box(h.c + q * 4.65 - 0.5, h.c + q * 4.65 + 0.5, h.head - 0.45, h.head + 0.1, 0, 0.52, TRIM, PLAIN);
    // a blind balustrade under it
    balustrade(f, h.c - 4.6, h.c + 4.6, y0 + 0.2, 2.75, 0.45, TRIM, lite ? 0 : 0.75);
    f.box(h.c - 4.3, h.c + 4.3, 8.2, 8.4, 0, 0.1, TRIM, PLAIN);
    // two lamps on the ground throw their light up beside it
    for (const q of [-1, 1]) {
      const p = f.P(h.c + q * 6.4, 0, 1.6);
      b.box(p[0], y0, p[2], 0.7, 0.3, 0.5, 0, IRON);
      lamps.push({ p: f.P(h.c + q * 6.4, y0 + 1.6, 2.6), col: mul(WARM, 2.4), r: 3.4 });
    }
  }
  const at =
    s > 0
      ? [-75.6, -62.5, -49.5, -36.3, 36.3, 49.5, 62.5, 75.6]
      : [-71.6, -58.5, -45.5, -32.5, -19.5, -6.5, 6.5, 19.5, 32.5, 45.5, 58.5, 71.6];
  for (const u of at) for (const v of [-0.95, 0.95]) pilaster(f, u + v, 1.25, y0 + 0.05, 28.95, 0, lite);
  for (const [a, c] of s > 0 ? [[-X, -31.6], [31.6, X]] : [[-X, X]]) f.box(a, c, BAND, BAND + 0.3, 0, 0.2, TRIM, PLAIN); // prettier-ignore
  dentils(f, -X, X, 31.32, 0.3, lite);
  const n = 12;
  for (let i = 0; i < n; i++)
    balustrade(f, -X + (2 * X * i) / n, -X + (2 * X * (i + 1)) / n, 33.2, 1.75, 0.1, TRIM, lite ? 0 : 1.05, i > 0);

  // ── the bronze doors: leaves with panels and glass, a fan of light over them ──
  for (const h of doors) {
    surround(f, h, 0.5, 0, 0.26, TRIM, PLAIN, K, false);
    const low: Hole = { ...h, head: 12.4, arch: false };
    f.box(h.c - 3.2, h.c + 3.2, 12.4, 12.95, -deep, -0.35, BRONZE);
    for (const q of [-1, 0, 1]) {
      const u = h.c + q * 2.13;
      for (const e of [-1, 1]) {
        const [a, c] = [u + (e < 0 ? -1.02 : 0.03), u + (e < 0 ? -0.03 : 1.02)];
        f.box(a, c, y0 + 0.03, y0 + 0.95, -0.85, -0.7, BRONZE);
        f.box(a, c, 12.05, 12.4, -0.85, -0.7, BRONZE);
        f.box(a, a + 0.14, y0 + 0.95, 12.05, -0.85, -0.7, BRONZE, {}, "flr");
        f.box(c - 0.14, c, y0 + 0.95, 12.05, -0.85, -0.7, BRONZE, {}, "flr");
        f.box(a, c, y0 + 2.6, y0 + 2.74, -0.85, -0.7, BRONZE);
        f.box(
          e < 0 ? c - 0.16 : a + 0.08,
          e < 0 ? c - 0.08 : a + 0.16,
          y0 + 1.05,
          y0 + 2.1,
          -0.7,
          -0.58,
          as("steel", rgb("#c89a48")),
          {},
          "flrt",
        );
      }
    }
    for (const q of [-1.065, 1.065]) f.box(h.c + q - 0.07, h.c + q + 0.07, y0, 12.4, -0.95, -0.6, BRONZE, {}, "flr");
    pane(f, low, -0.8, GLASS.clear);
    casement(f, { ...h, foot: 12.95 }, -0.75, BRONZE, { cols: 4, step: 1.9, glass: GLASS.clear, K, fan: 6 });
  }

  // ── the gallery: floor, wall, ceiling, and what stands in it ──
  const z1 = s * (F - deep),
    z0 = s * BACK;
  const back = new Face(T, 0, z0, 0, s);
  const top = 27.6;
  b.shade = 0.34;
  back.rect(-X + 1.1, X - 1.1, y0, y0 + 2, 0, GREEN, { sub: 5 });
  back.rect(-X + 1.1, X - 1.1, y0 + 2, top, 0, PLASTER, { sub: 5 });
  back.box(-X + 1.1, X - 1.1, y0 + 2, y0 + 2.2, 0, 0.14, TRIM, { sub: 5 });
  b.quad(
    [-X + 1.1, y0 + 0.02, z0],
    [X - 1.1, y0 + 0.02, z0],
    [X - 1.1, y0 + 0.02, z1],
    [-X + 1.1, y0 + 0.02, z1],
    FLOOR,
    [0, 1, 0],
    { sub: 5 },
  );
  b.quad([-X + 1.1, top, z0], [X - 1.1, top, z0], [X - 1.1, top, z1], [-X + 1.1, top, z1], PLASTER, [0, -1, 0], {
    sub: 5,
  });
  for (const q of [-1, 1]) {
    const mid = (z0 + z1) / 2;
    const e = new Face(T, q * (X - 1.1), mid, -q, 0);
    const h: Hole = { c: q * (s * 80.3 - mid), w: 2.6, foot: HALL + 2, head: 21, arch: true };
    wall(e, -2.8, 2.8, y0, top, 0, 0, [h], PLASTER, PLASTER, { sub: 5 }, 8);
  }
  const rail = as("steel", rgb("#b98b45"));
  const mids = [...doors, ...wins].map((h) => h.c).sort((p, q) => p - q);
  for (const [i, u] of mids.entries()) {
    // a coffer's beams, a chandelier: a ring of globes on three chains
    back.box(u + 6.2, u + 6.9, top - 0.9, top, 0, F - deep - BACK, PLASTER, {}, "lrb");
    const c = f.P(u, 0, -deep - 2.7),
      y = 18.2;
    b.bar([c[0], y + 0.4, c[2]], [c[0], top, c[2]], 0.05, rail);
    b.lathe(c[0], c[2], [[1.5, y], [1.62, y + 0.1], [1.62, y + 0.32], [1.5, y + 0.42]], lite ? 8 : 12, rail); // prettier-ignore
    for (let k = 0; k < (lite ? 6 : 10); k++) {
      const a = (k / (lite ? 6 : 10)) * Math.PI * 2;
      b.lathe(c[0] + Math.cos(a) * 1.55, c[2] + Math.sin(a) * 1.55, [[0.05, y + 0.42], [0.21, y + 0.66], [0.05, y + 0.9]], 5, GLOBE, { lit: 3.2 }); // prettier-ignore
    }
    lamps.push({ p: [c[0], y - 0.6, c[2]], col: mul(WARM, 2.3), r: 4.2 });
    lights.push({ p0: [c[0], y + 0.6, c[2]], col: mul(WARM, 0.55), size: 2.2 });
    // on the wall: doors to the hall with lit lights over them, or a big gilt-framed map of the line; a bench under it
    if (i % 2 === 0) {
      back.box(u - 2.5, u + 2.5, y0, 13.4, 0, 0.18, as("timber", rgb("#6a4526")), {}, "flrt");
      for (const q of [-1.2, 1.2]) {
        back.box(u + q - 1, u + q + 1, y0 + 0.15, 11, 0.18, 0.26, as("timber", rgb("#83582f")));
        back.box(
          u + q - 0.62,
          u + q + 0.62,
          y0 + 1.5,
          10.2,
          0.26,
          0.29,
          as("none", [0.5, 0.36, 0.2]),
          { lit: 0.9 },
          "f",
        );
      }
      back.box(u - 2.1, u + 2.1, 11.5, 13, 0.18, 0.24, as("none", [0.62, 0.46, 0.26]), { lit: 1.1 }, "f");
    } else {
      back.box(u - 2.6, u + 2.6, 10.4, 14.4, 0, 0.14, rail);
      back.box(u - 2.4, u + 2.4, 10.6, 14.2, 0.14, 0.17, as("none", rgb("#d8c89c")), {}, "f");
      const line = as("none", rgb("#8a2a22"));
      for (const [a, y2, c2, y3] of [[-2, 11.4, -0.6, 12.6], [-0.6, 12.6, 0.8, 12.2], [0.8, 12.2, 2, 13.6], [-0.6, 12.6, 0.1, 13.8], [0.8, 12.2, 1.6, 11.1]]) back.strip(u + a, y2, u + c2, y3, 0.12, 0.17, 0.19, line, {}, false); // prettier-ignore
      back.box(u - 2.2, u + 2.2, y0 + 0.45, y0 + 0.57, 0.3, 1, as("timber", rgb("#7a4f2a")));
      back.box(u - 2.2, u + 2.2, y0 + 0.6, y0 + 1.3, 0.25, 0.35, as("timber", rgb("#7a4f2a")));
      for (const q of [-1.9, 1.9]) back.box(u + q - 0.08, u + q + 0.08, y0, y0 + 0.45, 0.3, 0.95, IRON);
    }
  }
  b.shade = 1;
  // ── over the gallery: a flat roof behind the parapet, the gable that follows the vault ──
  b.quad(
    [-X, 33.25, s * 77.8],
    [X, 33.25, s * 77.8],
    [X, 33.25, s * (F - 0.3)],
    [-X, 33.25, s * (F - 0.3)],
    FELT,
    [0, 1, 0],
  );
  const gable = new Face(T, 0, s * 78.2, 0, s);
  const N = lite ? 20 : 32;
  for (let i = 0; i < N; i++) {
    const [a, c] = [-77 + (154 * i) / N, -77 + (154 * (i + 1)) / N];
    const y = (v: number) => Math.max(roofY(v) + 0.7, EAVES + 0.9);
    gable.quad([a, 33.2, 0], [c, 33.2, 0], [c, y(c), 0], [a, y(a), 0], STONE, [0, 0, 1], S);
    gable.quad([a, 33.2, -1.9], [c, 33.2, -1.9], [c, y(c), -1.9], [a, y(a), -1.9], STONE, [0, 0, -1], S);
    // its coping, that stands out on both sides
    gable.quad([a, y(a) - 0.5, 0.45], [c, y(c) - 0.5, 0.45], [c, y(c), 0.45], [a, y(a), 0.45], TRIM, [0, 0, 1], PLAIN);
    gable.quad(
      [a, y(a) - 0.5, 0],
      [c, y(c) - 0.5, 0],
      [c, y(c) - 0.5, 0.45],
      [a, y(a) - 0.5, 0.45],
      TRIM,
      [0, -1, 0],
      PLAIN,
    );
    gable.quad([a, y(a), 0.45], [c, y(c), 0.45], [c, y(c), -2.3], [a, y(a), -2.3], TRIM, [0, 1, 0], PLAIN);
  }
  for (const u of [-26, 26]) {
    // louvres for the hall's air
    const h: Hole = { c: u, w: 6, foot: 34.6, head: 36.4 };
    surround(gable, h, 0.4, 0, 0.25, TRIM);
    for (let k = 0; k < 5; k++) gable.box(u - 3, u + 3, 34.68 + k * 0.35, 34.8 + k * 0.35, 0, 0.16, VERDIGRIS);
    gable.rect(u - 3, u + 3, 34.6, 36.4, 0.02, as("none", [0.02, 0.02, 0.02]));
  }
}

function portico(o: Shell): void {
  const { lite, lights, lamps } = o;
  const T = o.ends,
    b = T.b;
  const f = new Face(T, 0, F, 0, 1);
  const y0 = G + 2.2,
    hw = 31.6,
    out = 13,
    top = 27.4;
  // the platform and seven steps on three sides
  for (let i = 0; i < 7; i++) {
    const e = (6 - i) * 0.55;
    mould(b, { x0: -hw - e, x1: hw + e, z0: F - 0.5, z1: F + out + e }, [[0, G + i * 0.314], [0, G + (i + 1) * 0.314], [-0.62, G + (i + 1) * 0.314]], TRIM, PLAIN); // prettier-ignore
  }
  b.quad([-hw, y0, F], [hw, y0, F], [hw, y0, F + out], [-hw, y0, F + out], FLOOR, [0, 1, 0], { sub: 5 });
  // six columns, two half columns on the wall behind the outer ones
  const at = [-28, -16.8, -5.6, 5.6, 16.8, 28];
  const seg = lite ? 10 : 20;
  for (const x of at) {
    const z = F + out - 2.4;
    b.box(x, y0, z, 3.5, 0.55, 3.5, 0, TRIM);
    b.lathe(x, z, [[1.62, y0 + 0.55], [1.72, y0 + 0.75], [1.62, y0 + 0.95], [1.42, y0 + 1.02], [1.5, y0 + 1.2], [1.34, y0 + 1.35], [1.32, y0 + 6.6], [1.14, top - 2.3], [1.24, top - 2.2], [1.24, top - 2.05], [1.12, top - 2]], seg, TRIM); // prettier-ignore
    // flutes: fillets standing on the shaft
    if (!lite)
      for (let k = 0; k < 16; k++) {
        const a = (k / 16) * Math.PI * 2;
        b.bar(
          [x + Math.cos(a) * 1.33, y0 + 1.6, z + Math.sin(a) * 1.33],
          [x + Math.cos(a) * 1.15, top - 2.45, z + Math.sin(a) * 1.15],
          0.055,
          TRIM,
        );
      }
    // the capital: a bell, two rows of leaves, a slab with cut corners
    b.lathe(x, z, [[1.12, top - 2], [1.2, top - 1.2], [1.62, top - 0.42]], seg, TRIM); // prettier-ignore
    if (!lite) {
      for (const [y, r, e] of [
        [top - 1.98, 1.14, 0],
        [top - 1.42, 1.2, 0.5],
      ])
        // prettier-ignore
        for (let k = 0; k < 8; k++) {
          const a = ((k + e) / 8) * Math.PI * 2;
          acanthus(new Face(T, x + Math.cos(a) * r, z + Math.sin(a) * r, Math.cos(a), Math.sin(a)), 0, y, 0.78, 0.86, 0, TRIM);
        }
      for (const [nx, nz] of [
        [0, 1],
        [1, 0],
        [0, -1],
        [-1, 0],
      ])
        // prettier-ignore
        for (const q of [-1, 1]) volute(new Face(T, x + nx * 1.3, z + nz * 1.3, nx, nz), q * 1.2, top - 0.78, 0.38, q, 0, 0.36, TRIM);
    }
    b.box(x, top - 0.42, z, 3.4, 0.42, 3.4, 0, TRIM, { faces: "xXzZy" });
    lamps.push({ p: [x, y0 + 1.4, F + out + 0.6], col: mul(WARM, 3.2), r: 3 });
    if (Math.abs(x) > 20 || Math.abs(x) < 6 || x) pilaster(f, x, 1.9, y0 + 0.03, 28.9, 0, lite);
  }
  // the entablature: carried on the columns, back to the wall
  const E = { x0: -30.2, x1: 30.2, z0: F - 1, z1: F + out - 0.7 };
  mould(b, E, [[0, top], [0, top + 0.6], [0.14, top + 0.6], [0.14, top + 1.2], [0.05, top + 1.2], [0.05, top + 4.1], [0.45, top + 4.1], [0.45, top + 4.6], [1.35, top + 4.8], [1.35, top + 5.2], [1.6, top + 5.6], [0, top + 5.7]], TRIM, PLAIN, 4); // prettier-ignore
  const front = new Face(T, 0, E.z1, 0, 1);
  dentils(front, -30.2, 30.2, top + 4.2, 0.05, lite);
  for (const s of [-1, 1]) dentils(new Face(T, s * 30.2, F + 6, s, 0), -6, 6, top + 4.2, 0.05, lite);
  // its ceiling, with a lantern in every bay
  b.shade = 0.55;
  b.quad([-30.2, top, F], [30.2, top, F], [30.2, top, E.z1], [-30.2, top, E.z1], PLASTER, [0, -1, 0], { sub: 6 });
  b.shade = 1;
  for (const x of [-22.4, -11.2, 0, 11.2, 22.4]) {
    const z = F + 5.6,
      y = 18.4;
    for (const q of [-1, 1])
      f.box(x + q * 4.2 - 0.3, x + q * 4.2 + 0.3, top - 0.55, top, 0, out - 3, TRIM, PLAIN, "lrb");
    b.bar([x, y + 2, z], [x, top, z], 0.05, BRONZE);
    b.lathe(x, z, [[0.12, y - 0.3], [0.5, y - 0.1], [0.52, y]], 6, BRONZE); // prettier-ignore
    b.lathe(x, z, [[0.44, y], [0.58, y + 1.4]], 6, GLOBE, { lit: 3.2 }); // prettier-ignore
    b.lathe(x, z, [[0.7, y + 1.4], [0.62, y + 1.6], [0.1, y + 2.2]], 6, BRONZE); // prettier-ignore
    lamps.push({ p: [x, y - 0.4, z], col: mul(WARM, 3), r: 4 });
    lights.push({ p0: [x, y + 0.7, z], col: mul(WARM, 0.9), size: 1.7 });
  }
  // ── the name: bronze letters on the frieze, lit from their own backs and by a trough of lamps under the cornice ──
  front.rect(-17.6, 17.6, top + 1.35, top + 3.98, 0.12, as("render", rgb("#efd9b8")), { h: 0, lit: 1.5, sub: 5 });
  for (const [a, c, p, q] of [[-17.9, 17.9, 1.22, 1.42], [-17.9, 17.9, 3.92, 4.1], [-17.9, -17.55, 1.42, 3.92], [17.55, 17.9, 1.42, 3.92]]) front.box(a, c, top + p, top + q, 0.05, 0.3, TRIM, PLAIN); // prettier-ignore
  letters(front, "MERIDIAN TERMINAL", 0, top + 1.62, 2.1, 33.5, 0.13, 0.26, as("none", rgb("#2c1a0c")), {});
  for (let u = -16; u <= 16; u += 4) lights.push({ p0: front.P(u, top + 4.05, 0.7), col: mul(WARM, 0.28), size: 0.9 });
  // ── the pediment ──
  const py = top + 5.65,
    ph = 8.2,
    w = 31.8;
  const slope = (u: number) => py + ph * (1 - Math.abs(u) / w);
  for (const s of [-1, 1]) {
    front.quad([s * w, py, 0], [0, py, 0], [0, slope(0), 0], [s * w, py + 0.01, 0], NICHE, [0, 0, 1], PLAIN);
    // the raking cornice: two steps
    for (const [h0, h1, d] of [
      [-0.15, 0.55, 0.7],
      [0.55, 1.15, 1.6],
    ]) {
      front.quad(
        [s * (w + 1.4), py + h0 - 0.35, d],
        [0, slope(0) + h0, d],
        [0, slope(0) + h1, d],
        [s * (w + 1.4), py + h1 - 0.35, d],
        TRIM,
        [0, 0, 1],
        PLAIN,
      );
      front.quad(
        [s * (w + 1.4), py + h0 - 0.35, 0],
        [0, slope(0) + h0, 0],
        [0, slope(0) + h0, d],
        [s * (w + 1.4), py + h0 - 0.35, d],
        TRIM,
        [0, -1, 0],
        PLAIN,
      );
    }
    // the copper on it, seams down the slope, back to the gable
    const e: [number, number] = [s * (w + 1.5), py + 0.82],
      r: [number, number] = [0, slope(0) + 1.17];
    const len = E.z1 + 1.7 - 78;
    b.quad(
      [e[0], e[1], 78],
      [e[0], e[1], 78 + len],
      [r[0], r[1], 78 + len],
      [r[0], r[1], 78],
      COPPER,
      [s * 0.3, 1, 0],
      { sub: 12, uv0: [0, 0] },
    );
    for (let k = 0; k <= 12; k++)
      b.bar([e[0], e[1] + 0.05, 78 + (len * k) / 12], [r[0], r[1] + 0.05, 78 + (len * k) / 12], 0.07, VERDIGRIS);
    b.quad(
      [e[0], e[1] - 1.2, 78],
      [e[0], e[1] - 1.2, 78 + len],
      [e[0], e[1], 78 + len],
      [e[0], e[1], 78],
      TRIM,
      [s, 0, 0],
      { sub: 12 },
    );
    b.quad([s * w, py, 78.1], [0, py, 78.1], [0, slope(0), 78.1], [s * w, py + 0.01, 78.1], STONE, [0, 0, -1]);
  }
  // in it, carved: the winged wheel, wheat laid out into the corners
  const cy = py + 3.25,
    M = lite ? 14 : 28;
  for (const [q, t, e] of [
    [2.15, 0.42, 0.75],
    [1.75, 0.2, 0.55],
  ])
    // prettier-ignore
    for (let k = 0; k < M; k++) {
      const [a, z] = [(k / M) * Math.PI * 2, ((k + 1) / M) * Math.PI * 2];
      front.strip(Math.cos(a) * q, cy + Math.sin(a) * q, Math.cos(z) * q, cy + Math.sin(z) * q, t, 0, e, TRIM, PLAIN);
    }
  for (let k = 0; k < 10; k++) feather(front, 0, cy, (k / 10) * Math.PI * 2, 1.8, 0.34, 0.12, 0.3, TRIM);
  for (const [q, e] of [
    [0.55, 0.62],
    [0.3, 0.86],
  ])
    // prettier-ignore
    for (let k = 0; k < 10; k++) {
      const [a, z] = [(k / 10) * Math.PI * 2, ((k + 1) / 10) * Math.PI * 2];
      front.quad([0, cy, e], [Math.cos(a) * q, cy + Math.sin(a) * q, e], [Math.cos(z) * q, cy + Math.sin(z) * q, e], [0, cy, e], TRIM, [0, 0, 1], PLAIN); // prettier-ignore
      front.quad([Math.cos(a) * q, cy + Math.sin(a) * q, 0], [Math.cos(z) * q, cy + Math.sin(z) * q, 0], [Math.cos(z) * q, cy + Math.sin(z) * q, e], [Math.cos(a) * q, cy + Math.sin(a) * q, e], TRIM, [Math.cos(a), Math.sin(a), 0], PLAIN); // prettier-ignore
    }
  for (const s of [-1, 1]) {
    const ang = (deg: number) => (s > 0 ? (deg * Math.PI) / 180 : Math.PI - (deg * Math.PI) / 180);
    // the wing's bone, up from the hub and out; three rows of feathers off it, the long ones behind
    const bone = (t: number): [number, number] => [
      s * (2.0 + 9.6 * t),
      cy + 0.55 + 1.5 * Math.sin(Math.min(1, t * 1.25) * Math.PI * 0.62) - 1.15 * t * t,
    ];
    const rows: [n: number, len: number, w: number, d: number, from: number][] = [[13, 3.5, 0.92, 0.06, 0.12], [11, 2.2, 0.8, 0.24, 0.06], [10, 1.15, 0.72, 0.42, 0.02]]; // prettier-ignore
    for (const [n, len, wd, d, from] of rows)
      for (let k = 0; k < (lite ? Math.ceil(n / 2) : n); k++) {
        const t = from + ((1 - from) * k) / ((lite ? Math.ceil(n / 2) : n) - 1),
          [u, y] = bone(t);
        feather(front, u, y, ang(-78 + 74 * t), len * (0.72 + 0.4 * t), wd, d + 0.05 * (1 - t), 0.24, TRIM);
      }
    for (let k = 0; k < 8; k++) {
      const [p, q] = [bone(k / 8), bone((k + 1) / 8)];
      front.strip(p[0], p[1], q[0], q[1], 0.5 - 0.03 * k, 0, 0.72 - 0.03 * k, TRIM, PLAIN);
    }
    // a sheaf of wheat laid out into the corner, bound with a ribbon
    const tie: [number, number] = [15.6, py + 1.35];
    for (let k = 0; k < 5; k++) {
      const end: [number, number] = [25.8 - k * 1.9, py + 0.62 + k * 0.5];
      const a = Math.atan2(end[1] - tie[1], end[0] - tie[0]),
        [ca, sa] = [Math.cos(a), Math.sin(a)],
        l = Math.hypot(end[0] - tie[0], end[1] - tie[1]),
        deg = (a * 180) / Math.PI;
      front.strip(
        s * (tie[0] - 1.7),
        tie[1] - sa * 2.6 + (k - 2) * 0.16,
        s * tie[0],
        tie[1],
        0.12,
        0,
        0.2,
        TRIM,
        PLAIN,
      );
      front.strip(s * tie[0], tie[1], s * end[0], end[1], 0.12, 0, 0.2, TRIM, PLAIN);
      for (let g = 0; g < 7; g++) {
        const t = l - 2.9 + g * 0.44;
        for (const q of [-1, 1])
          feather(front, s * (tie[0] + ca * t), tie[1] + sa * t, ang(deg + q * 24), 0.72, 0.27, 0.05, 0.2, TRIM);
      }
      feather(front, s * end[0], end[1], ang(deg), 0.75, 0.26, 0.05, 0.22, TRIM);
    }
    front.box(s * tie[0] - 0.2, s * tie[0] + 0.2, tie[1] - 0.34, tie[1] + 0.34, 0, 0.42, TRIM, PLAIN);
    for (const q of [-118, -62]) feather(front, s * tie[0], tie[1] - 0.2, ang(q), 0.95, 0.34, 0.1, 0.16, TRIM);
  }
  for (const u of [-15, 15]) lamps.push({ p: front.P(u, py + 0.6, 4), col: mul(WARM, 2), r: 3.4 });
  // urns at the three corners, flags on the wings
  for (const [u, y] of [
    [-w - 0.4, py + 0.8],
    [w + 0.4, py + 0.8],
    [0, slope(0) + 1.1],
  ]) {
    const p = front.P(u, 0, -0.4);
    b.box(p[0], y, p[2], 1.7, 0.9, 1.7, 0, TRIM);
    urn(b, p[0], y + 0.9, p[2], 1.35, lite ? 9 : 18, TRIM);
  }
  for (const [x, a, c2] of [
    [-47, "#8a2a22", "#d8c89c"],
    [47, "#1e3c6a", "#d8c89c"],
  ] as [number, string, string][]) {
    b.lathe(x, F - 2.5, [[0.16, 33.2], [0.08, 45]], 6, as("steel", rgb("#c8c0ac"))); // prettier-ignore
    b.lathe(x, F - 2.5, [[0.02, 45], [0.2, 45.2], [0.02, 45.4]], 6, as("steel", rgb("#c89a48"))); // prettier-ignore
    flag(T, x, 44.6, F - 2.5, 5, 2.7, rgb(a), rgb(c2));
  }
}

/** A flag in a light wind: three bands, seen from both sides. */
export function flag(T: Site, x: number, y: number, z: number, w: number, h: number, a: V3, c: V3): void {
  const N = 6;
  const p = (i: number): [number, number, number] => [
    x + (w * i) / N,
    Math.sin(i * 1.15) * 0.12 * i * 0.5,
    z + Math.sin(i * 1.3) * 0.16 * Math.min(i, 3),
  ];
  for (let i = 0; i < N; i++)
    for (let k = 0; k < 3; k++) {
      const [q, r] = [p(i), p(i + 1)],
        [t, u] = [y - (h * k) / 3, y - (h * (k + 1)) / 3];
      const Q: V3[] = [[q[0], u + q[1], q[2]], [r[0], u + r[1], r[2]], [r[0], t + r[1], r[2]], [q[0], t + q[1], q[2]]]; // prettier-ignore
      for (const s of [-1, 1]) T.b.quad(Q[0], Q[1], Q[2], Q[3], as("none", k === 1 ? c : a), [0, 0, s], { sub: 1e3 });
    }
}

function roof(o: Shell): void {
  const { b } = o.ends;
  const { lite } = o;
  const Z = 78;
  // copper in sheets over the vault, a standing seam between them
  const N = lite ? 14 : 22;
  const xs = Array.from({ length: N + 1 }, (_, i) => -77.5 + (155 * i) / N);
  const y = (v: number) => Math.max(roofY(v), EAVES + 0.35);
  for (let i = 0; i < N; i++) {
    const [a, c] = [xs[i], xs[i + 1]];
    const [lo, hi] = a + c < 0 ? [a, c] : [c, a];
    const v0 = Math.abs(lo) * -1;
    b.quad([lo, y(lo), -Z], [lo, y(lo), Z], [hi, y(hi), Z], [hi, y(hi), -Z], COPPER, [0, 1, 0], {
      sub: 13,
      uv0: [0, v0],
    });
    for (let z = -Z + 3.2; z < Z; z += lite ? 12.8 : 6.4)
      b.bar([a, y(a) + 0.06, z], [c, y(c) + 0.06, z], 0.075, VERDIGRIS);
  }
  // the gutter behind the parapet, a gangway along the ridge
  for (const s of [-1, 1]) {
    b.box(s * 78.1, EAVES - 0.3, 0, 1.4, 0.5, Z * 2, 0, as("zinc", rgb("#4a5450")));
    // dormers: a gabled house of copper with a round-headed light, louvres of the loft behind it
    for (let k = 0; k < 12; k++) {
      const z = -68.75 + k * 12.5;
      const f = new Face(o.ends, s * 66.6, z, s, 0);
      const h: Hole = { c: 0, w: 1.7, foot: 35.2, head: 36.5, arch: true };
      wall(f, -1.6, 1.6, 33.4, 37.6, 0, 0.35, [h], VERDIGRIS, VERDIGRIS, {}, 6);
      surround(f, h, 0.2, 0, 0.12, TRIM, PLAIN, 6);
      casement(f, h, -0.2, IRON, { cols: 2, step: 1.2, bar: 0.05, glass: GLASS.clear, K: 6, fan: 4 });
      f.box(-1.2, 1.2, 34.9, 37.5, -1.6, -1.5, as("none", [0.1, 0.075, 0.05]), { lit: 1.6 }, "f");
      for (const q of [-1, 1]) {
        f.quad([q * 1.6, 33.4, -7], [q * 1.6, 33.4, 0], [q * 1.6, 37.6, 0], [q * 1.6, 37.6, -7], VERDIGRIS, [q, 0, 0]);
        f.quad([q * 1.9, 37.4, -8], [q * 1.9, 37.4, 0.3], [0, 38.8, 0.3], [0, 38.8, -8], COPPER, [q * 0.6, 1, 0]);
        f.quad([q * 1.6, 37.6, 0], [0, 37.6, 0], [0, 38.75, 0], [q * 1.6, 37.6, 0], VERDIGRIS, [0, 0, 1]);
      }
    }
  }
  // the lantern along the ridge: posts, glass, a copper lid with ventilators
  const y0 = roofY(0) - 0.4,
    L = Z - 6;
  for (const s of [-1, 1]) {
    const f = new Face(o.ends, s * 4.5, 0, s, 0);
    f.box(-L, L, y0, y0 + 0.7, -0.4, 0, VERDIGRIS, {}, "ft");
    f.box(-L, L, y0 + 2.5, y0 + 2.8, -0.4, 0, VERDIGRIS);
    for (let u = -L; u <= L; u += 3) f.box(u - 0.09, u + 0.09, y0 + 0.7, y0 + 2.5, -0.2, 0, VERDIGRIS, {}, "flr");
    const n = f.D(0, 0, 1);
    for (let u = -L; u < L - 0.1; u += 12) {
      const e = Math.min(L, u + 12);
      o.ends.g.quad(
        [f.P(u, y0 + 0.7, -0.1), u, 0],
        [f.P(e, y0 + 0.7, -0.1), e, 0],
        [f.P(e, y0 + 2.5, -0.1), e, 1.8],
        [f.P(u, y0 + 2.5, -0.1), u, 1.8],
        n,
        GLASS.roof,
      );
    }
    b.quad(
      [s * 5, y0 + 2.75, -L - 0.6],
      [s * 5, y0 + 2.75, L + 0.6],
      [0, y0 + 4.3, L + 0.6],
      [0, y0 + 4.3, -L - 0.6],
      COPPER,
      [s * 0.3, 1, 0],
      { sub: 14, uv0: [0, 0] },
    );
    const e = new Face(o.ends, 0, s * L, 0, s);
    e.rect(-4.5, 4.5, y0, y0 + 2.8, 0, VERDIGRIS);
    e.quad([-5, y0 + 2.75, 0], [5, y0 + 2.75, 0], [0, y0 + 4.3, 0], [0, y0 + 4.3, 0], VERDIGRIS, [0, 0, 1]);
  }
  // (what of the hall's light comes up through it)
  b.shade = 0.4;
  b.box(0, y0 + 0.75, 0, 1.2, 1.5, L * 2 - 2, 0, as("none", [0.3, 0.22, 0.13]), { faces: "xX", lit: 1.8, sub: 40 });
  b.shade = 1;
  for (let z = -60; z <= 60; z += 24) b.lathe(0, z, [[1.1, y0 + 4], [1.1, y0 + 5.4], [1.7, y0 + 5.6], [1.5, y0 + 6], [0.3, y0 + 7], [0.05, y0 + 8.4]], lite ? 7 : 12, VERDIGRIS); // prettier-ignore
  // iron ladders to the ridge, a rail on it
  for (const s of [-1, 1])
    for (const e of [-0.35, 0.35])
      for (let i = 1; i < N / 2 - 1; i++)
        b.bar([s * -xs[i], y(xs[i]) + 0.35, 31 + e], [s * -xs[i + 1], y(xs[i + 1]) + 0.35, 31 + e], 0.045, IRON);
}

function tower(o: Shell): void {
  const T = o.west,
    { b } = T,
    { lite, lights, lamps } = o;
  const { x, z, h } = TOWER;
  const K = lite ? 8 : 14;
  const R = (e: number) => ({ x0: x - e, x1: x + e, z0: z - e, z1: z + e });
  const sides: [number, number][] = [[0, 1], [1, 0], [0, -1], [-1, 0]]; // prettier-ignore
  const F4 = sides.map(([nx, nz]) => new Face(T, x + nx * h, z + nz * h, nx, nz));
  const IN = sides.map(([nx, nz]) => new Face(T, x + nx * (h - 1.2), z + nz * (h - 1.2), -nx, -nz));
  const inner = as("brick", rgb("#9a7a5c"));
  /** A storey: its wall with the same openings on every side, the shaft's own wall inside, square piers that make the corners. */
  const storey = (y0: number, y1: number, holes: Hole[], look: Look, pier: number): void => {
    for (const f of F4) wall(f, -h, h, y0, y1, 0, 1.2, holes, STONE, TRIM, look, K);
    b.shade = 0.3;
    for (const f of IN) wall(f, -h + 1.2, h - 1.2, y0, y1, 0, 0, holes.map((q) => ({ ...q, c: -q.c })), inner, inner, { sub: 5 }, K); // prettier-ignore
    b.shade = 1;
    if (pier)
      for (const sx of [-1, 1])
        for (const sz of [-1, 1]) {
          // (outside faces only: the two that make the corner, and the returns on to the wall)
          const e = h + 0.42,
            w = pier;
          const cx = x + sx * (e - w / 2),
            cz = z + sz * (e - w / 2);
          b.quad([cx - sx * w / 2, y0, cz + sz * w / 2], [cx + sx * w / 2, y0, cz + sz * w / 2], [cx + sx * w / 2, y1, cz + sz * w / 2], [cx - sx * w / 2, y1, cz + sz * w / 2], STONE, [0, 0, sz], { fac: [27, look.h ?? 0], sub: 7 }); // prettier-ignore
          b.quad([cx + sx * w / 2, y0, cz - sz * w / 2], [cx + sx * w / 2, y0, cz + sz * w / 2], [cx + sx * w / 2, y1, cz + sz * w / 2], [cx + sx * w / 2, y1, cz - sz * w / 2], STONE, [sx, 0, 0], { fac: [27, look.h ?? 0], sub: 7 }); // prettier-ignore
          b.quad([cx - sx * w / 2, y0, cz + sz * (w / 2 - 0.42)], [cx - sx * w / 2, y0, cz + sz * w / 2], [cx - sx * w / 2, y1, cz + sz * w / 2], [cx - sx * w / 2, y1, cz + sz * (w / 2 - 0.42)], TRIM, [-sx, 0, 0], { fac: [27, 0] }); // prettier-ignore
          b.quad([cx + sx * (w / 2 - 0.42), y0, cz - sz * w / 2], [cx + sx * w / 2, y0, cz - sz * w / 2], [cx + sx * w / 2, y1, cz - sz * w / 2], [cx + sx * (w / 2 - 0.42), y1, cz - sz * w / 2], TRIM, [0, 0, -sz], { fac: [27, 0] }); // prettier-ignore
        }
  };
  const string = (y: number, k = 1): [number, number][] => [[0, y], [0.55 * k, y], [0.55 * k, y + 0.35], [0.9 * k, y + 0.6], [0.9 * k, y + 0.95], [0, y + 1.25]]; // prettier-ignore

  // ── the foot: a battered plinth, a rusticated storey with a door to the west and the north, windows to the others ──
  mould(b, R(h), [[1.3, G - 1], [1.3, G + 1.1], [0.75, G + 1.6], [0.75, G + 1.9], [0, G + 2.1]], BASE, RUST); // prettier-ignore
  const low: Hole = { c: 0, w: 4.6, foot: G + 2.1, head: 14.6, arch: true };
  storey(G + 2.1, 21, [low], { h: 0.95, cut: 1 }, 0);
  // blocks at the corners, every other one longer: quoins, the same on both faces
  const n = 14,
    q0 = G + 2.1,
    dq = (21 - q0) / n;
  for (let i = 0; i < n; i++)
    for (const sx of [-1, 1])
      for (const sz of [-1, 1]) {
        const w = i % 2 ? 3.3 : 2.5,
          d = i % 2 ? 2.5 : 3.3,
          e = h + 0.28;
        b.box(x + sx * (e - w / 2), q0 + i * dq + 0.05, z + sz * (e - d / 2), w, dq - 0.1, d, 0, TRIM, {
          faces: "xXzZYy",
        });
      }
  for (const [i, f] of F4.entries()) {
    surround(f, low, 0.62, 0, 0.34, TRIM, PLAIN, K, false);
    if (i < 2) {
      f.box(-2.3, 2.3, 11.4, 11.85, -0.7, -0.2, BRONZE);
      for (const s of [-1, 1]) {
        f.box(s < 0 ? -2.25 : 0.03, s < 0 ? -0.03 : 2.25, G + 2.15, 11.4, -0.62, -0.5, BRONZE, {}, "f");
        for (const [y0, y1] of [[G + 2.5, G + 4], [G + 4.3, 11.1]]) f.box(s * 1.14 - 0.75, s * 1.14 + 0.75, y0, y1, -0.5, -0.42, as("steel", rgb("#6e5230"))); // prettier-ignore
      }
      casement(f, { ...low, foot: 11.85 }, -0.5, BRONZE, { cols: 4, step: 1.5, glass: GLASS.clear, K, fan: 6 });
      for (let k = 0; k < 5; k++)
        f.box(
          -3.4 - (4 - k) * 0.4,
          3.4 + (4 - k) * 0.4,
          G + k * 0.42,
          G + (k + 1) * 0.42,
          0,
          3.4 - k * 0.42,
          TRIM,
          PLAIN,
          "flrt",
        );
      for (const s of [-1, 1]) lantern(f, s * 3.95, 11, 0.05, lights, lamps);
    } else casement(f, low, -0.6, IRON, { cols: 4, step: 1.7, glass: GLASS.clear, K, fan: 6 });
  }
  mould(b, R(h), string(21, 1.15), TRIM);

  // ── the second storey: one great window a side, on a balcony ──
  const big: Hole = { c: 0, w: 6, foot: 25.4, head: 31.8, arch: true };
  storey(22.4, 38, [big], S, 2.7);
  for (const f of F4) {
    surround(f, big, 0.66, 0, 0.36, TRIM, PLAIN, K);
    casement(f, big, -0.6, IRON, { cols: 4, step: 1.6, bar: 0.085, glass: GLASS.clear, K, fan: 6 });
    f.box(-4.4, 4.4, 23.2, 23.7, 0, 1.5, TRIM, PLAIN);
    for (const u of [-3.6, -1.2, 1.2, 3.6])
      f.quad(
        [u - 0.25, 22.4, 0],
        [u + 0.25, 22.4, 0],
        [u + 0.25, 23.2, 1.25],
        [u - 0.25, 23.2, 1.25],
        TRIM,
        [0, -0.6, 1],
        PLAIN,
      );
    balustrade(f, -4.4, 4.4, 23.7, 1.25, 1.45, TRIM, lite ? 0 : 0.6);
    lamps.push(
      { p: f.P(-3, 24.4, 3), col: mul(WARM, 1.7), r: 3.4 },
      { p: f.P(3, 24.4, 3), col: mul(WARM, 1.7), r: 3.4 },
    );
  }
  mould(b, R(h + 0.42), string(38, 0.8), TRIM);
  for (const f of F4)
    for (const [u, y] of [
      [-6, 40.4],
      [6, 40.4],
      [-6, 58.4],
      [6, 58.4],
      [0, 79],
    ]) {
      const p = f.P(u, 0, 1);
      b.box(p[0], y - 0.3, p[2], 0.5, 0.3, 0.5, 0, IRON);
      lamps.push({ p: f.P(u, y + 1, 2.6), col: mul(WARM, 2), r: 3.6 });
    }

  // ── the third: three lancets a side ──
  const lancets: Hole[] = [-3.3, 0, 3.3].map((c) => ({ c, w: 1.9, foot: 42.2, head: 50.4, arch: true }));
  storey(39.1, 55, lancets, S, 2.7);
  for (const f of F4) {
    for (const l of lancets) {
      surround(f, l, 0.34, 0, 0.26, TRIM, PLAIN, 8);
      casement(f, l, -0.55, IRON, { cols: 2, step: 1.5, bar: 0.06, glass: GLASS.clear, K: 8, fan: 4 });
      f.box(l.c - 1.2, l.c + 1.2, 40.1, 41.6, 0, 0.12, TRIM, PLAIN);
      f.rect(l.c - 1.05, l.c + 1.05, 40.2, 41.5, 0.14, TRIM, { h: 1.3, cut: 2 });
    }
    f.box(-5.1, 5.1, 53, 53.35, 0, 0.3, TRIM, PLAIN);
  }
  mould(b, R(h + 0.42), [[0, 54.6], [0.3, 54.6], [0.3, 55.2], [0.62, 55.5], [0.62, 55.9], [1.35, 56.3], [1.35, 56.8], [0, 57.2]], TRIM); // prettier-ignore
  for (const f of F4)
    for (let k = 0; k < 9; k++) f.box(-8 + k * 2 - 0.3, -8 + k * 2 + 0.3, 55.05, 56.2, 0.42, 1.35, TRIM, PLAIN, "flrb");

  // ── the clock: a dial in a ring of stone on each side ──
  storey(57.1, 76, [], S, 2.7);
  const { y, r, d } = DIAL;
  const cream = as("none", rgb("#f6efdc")),
    black = as("none", rgb("#15120e")),
    N = lite ? 20 : 36;
  for (const f of F4) {
    // a square field round it, the ring in two steps, a shell in each corner
    for (const [a, c, y0, y1] of [[-5.75, 5.75, y - 5.75, y - 5.3], [-5.75, 5.75, y + 5.3, y + 5.75], [-5.75, -5.3, y - 5.3, y + 5.3], [5.3, 5.75, y - 5.3, y + 5.3]]) f.box(a, c, y0, y1, 0, 0.3, TRIM, PLAIN); // prettier-ignore
    for (let k = 0; k < N; k++) {
      const [a, c] = [(k / N) * Math.PI * 2, ((k + 1) / N) * Math.PI * 2];
      const P = (t: number, q: number): [number, number] => [Math.cos(t) * q, y + Math.sin(t) * q];
      for (const [q, w, e] of [
        [r + 0.28, 0.6, 0.62],
        [r + 0.1, 0.22, 0.72],
      ]) {
        const [p0, p1] = [P(a, q), P(c, q)];
        f.strip(p0[0], p0[1], p1[0], p1[1], w, 0, e, q > r + 0.2 ? TRIM : BRONZE, q > r + 0.2 ? PLAIN : {});
      }
      const [p0, p1] = [P(a, r), P(c, r)];
      f.quad([0, y, d], [p0[0], p0[1], d], [p1[0], p1[1], d], [0, y, d], cream, [0, 0, 1], { lit: 1.15, sub: 1e3 });
    }
    for (let k = 0; k < 60; k++) {
      const a = (k / 60) * Math.PI * 2,
        five = k % 5 === 0;
      if (!five && lite) continue;
      const [i, e] = five ? [r * 0.74, r * 0.93] : [r * 0.89, r * 0.93];
      f.strip(
        Math.sin(a) * i,
        y + Math.cos(a) * i,
        Math.sin(a) * e,
        y + Math.cos(a) * e,
        five ? (k % 15 ? 0.2 : 0.34) : 0.07,
        d,
        d + 0.04,
        black,
        {},
        false,
      );
    }
    f.box(-0.22, 0.22, y - 0.22, y + 0.22, d, d + 0.42, black);
    // a palmette in each corner of the field
    for (const su of [-1, 1])
      for (const sy of [-1, 1])
        for (let k = -2; k <= 2; k++) feather(f, su * 5.2, y + sy * 5.2, Math.atan2(-sy, -su) + k * 0.34, 1.75 - 0.12 * Math.abs(k), 0.46, 0.02, 0.24, TRIM); // prettier-ignore
    lights.push({ p0: f.P(0, y, 1.2), col: mul([1, 0.88, 0.66], 0.3), size: 6.5 });
    for (const [y0, y1] of [
      [58.15, 59.65],
      [73.4, 74.9],
    ]) {
      // prettier-ignore
      f.box(-5.6, 5.6, y0, y1, 0, 0.2, TRIM, PLAIN);
      f.rect(-5.45, 5.45, y0 + 0.12, y1 - 0.12, 0.22, TRIM, { h: 1.25, cut: 2 });
    }
    // pearls round the ring
    if (!lite)
      for (let k = 0; k < 60; k++) {
        const a = (k / 60) * Math.PI * 2;
        f.box(Math.cos(a) * (r + 0.3) - 0.1, Math.cos(a) * (r + 0.3) + 0.1, y + Math.sin(a) * (r + 0.3) - 0.1, y + Math.sin(a) * (r + 0.3) + 0.1, 0.6, 0.74, TRIM, PLAIN); // prettier-ignore
      }
  }
  mould(b, R(h + 0.42), [[0, 75.4], [0.35, 75.4], [0.35, 76], [0.15, 76], [0.15, 76.9], [0.6, 77.1], [0.6, 77.5], [1.6, 77.9], [1.6, 78.4], [1.8, 78.7], [-3, 78.9]], TRIM); // prettier-ignore
  for (const f of F4) {
    dentils(f, -8.9, 8.9, 77.02, 0.57, lite);
    const p = new Face(T, f.ox + f.nx * 0.4, f.oz + f.nz * 0.4, f.nx, f.nz);
    balustrade(p, -8.3, 8.3, 78.8, 1.7, 0, TRIM, lite ? 0 : 0.8, false);
  }
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) {
      const [px, pz] = [x + sx * 8.3, z + sz * 8.3];
      b.box(px, 78.7, pz, 1.8, 2.3, 1.8, 0, TRIM);
      urn(b, px, 81, pz, 1.7, lite ? 9 : 18, TRIM, [sx * 0.7, -sz * 0.7]);
    }

  // ── the belfry: an open arch on each side, the bell in it ──
  const e = 5.4;
  const open: Hole = { c: 0, w: 4.8, foot: 80.2, head: 84.6, arch: true };
  for (const [nx, nz] of sides) {
    const f = new Face(T, x + nx * e, z + nz * e, nx, nz);
    wall(f, -e, e, 78.8, 88.4, 0, 1, [open], STONE, TRIM, S, K);
    surround(f, open, 0.45, 0, 0.26, TRIM, PLAIN, K);
    for (const u of [-4.2, 4.2]) pilaster(f, u, 1.1, 79.6, 88.2, 0, lite);
    b.shade = 0.45;
    wall(
      new Face(T, x + nx * (e - 1), z + nz * (e - 1), -nx, -nz),
      -e + 1,
      e - 1,
      78.8,
      88.4,
      0,
      0,
      [open],
      STONE,
      TRIM,
      {},
      K,
    );
    b.shade = 1;
  }
  b.quad([x - e, 80.2, z - e], [x + e, 80.2, z - e], [x + e, 80.2, z + e], [x - e, 80.2, z + e], FLOOR, [0, 1, 0]);
  b.shade = 0.5;
  b.quad([x - e, 88.2, z - e], [x + e, 88.2, z - e], [x + e, 88.2, z + e], [x - e, 88.2, z + e], PLASTER, [0, -1, 0]);
  b.shade = 1;
  b.bar([x - e + 1, 87, z], [x + e - 1, 87, z], 0.22, as("timber", rgb("#5a4028")));
  b.lathe(x, z, [[1.75, 82.6], [1.62, 82.9], [1.2, 84.1], [0.95, 85.4], [0.8, 86], [0.2, 86.4], [0.12, 87]], lite ? 9 : 16, as("steel", rgb("#8a6630"))); // prettier-ignore
  lamps.push({ p: [x, 81.4, z], col: mul(WARM, 3.4), r: 2.6 });
  mould(b, R(e), [[0, 88.2], [0.4, 88.2], [0.4, 88.8], [1.2, 89.2], [1.2, 89.7], [0, 89.9]], TRIM); // prettier-ignore

  // ── the roof: a bell-cast pyramid of copper, seams to its hips, a lucarne a side, a lantern and a spire ──
  const cast: [number, number][] = [[6.7, 89.8], [5.2, 91.6], [3.2, 96.4], [1.15, 101.4]]; // prettier-ignore
  for (const [nx, nz] of sides) {
    const f = new Face(T, x, z, nx, nz);
    for (let i = 0; i < cast.length - 1; i++) {
      const [[a, y0], [c, y1]] = [cast[i], cast[i + 1]];
      f.quad([-a, y0, a], [a, y0, a], [c, y1, c], [-c, y1, c], COPPER, [0, 0.5, 1]);
      f.b.bar(f.P(a, y0, a), f.P(c, y1, c), 0.13, VERDIGRIS);
      for (const u of lite ? [0] : [-0.66, -0.33, 0, 0.33, 0.66])
        f.b.bar(f.P(u * a, y0 + 0.04, a + 0.04), f.P(u * c, y1 + 0.04, c + 0.04), 0.055, VERDIGRIS);
    }
    const luc = new Face(T, x + nx * 5.1, z + nz * 5.1, nx, nz);
    const l: Hole = { c: 0, w: 1.3, foot: 91.4, head: 92.9, arch: true };
    wall(luc, -1.1, 1.1, 90.6, 94, 0, 0.3, [l], VERDIGRIS, VERDIGRIS, {}, 6);
    luc.box(-0.65, 0.65, 91.4, 93.6, -0.4, -0.3, as("none", [0.02, 0.02, 0.022]), {}, "f");
    for (let k = 0; k < 5; k++) luc.box(-0.65, 0.65, 91.5 + k * 0.38, 91.62 + k * 0.38, -0.3, -0.08, VERDIGRIS);
    for (const s of [-1, 1]) {
      luc.quad([s * 1.1, 90.6, -2.6], [s * 1.1, 90.6, 0], [s * 1.1, 94, 0], [s * 1.1, 94, -2.6], VERDIGRIS, [s, 0, 0]);
      luc.quad([s * 1.35, 93.85, -3], [s * 1.35, 93.85, 0.25], [0, 95.1, 0.25], [0, 95.1, -3], COPPER, [s, 1, 0]);
      luc.quad([s * 1.1, 94, 0], [0, 94, 0], [0, 95, 0], [s * 1.1, 94, 0], VERDIGRIS, [0, 0, 1]);
    }
  }
  mould(b, R(1.15), [[0, 101.3], [0.35, 101.4], [0.35, 101.7], [0, 101.7]], VERDIGRIS, {}); // prettier-ignore
  b.box(x, 101.7, z, 1.5, 1.9, 1.5, 0, mul([1, 0.82, 0.55], 1.7), { emit: true });
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) b.box(x + sx * 0.8, 101.7, z + sz * 0.8, 0.22, 1.9, 0.22, 0, VERDIGRIS);
  mould(b, R(1), [[0, 103.5], [0.35, 103.6], [0.35, 103.9], [-0.55, 105]], VERDIGRIS, {}); // prettier-ignore
  b.lathe(x, z, [[0.45, 104.9], [0.14, 107], [0.32, 107.3], [0.12, 107.6], [0.03, 110]], 8, as("steel", rgb("#c89a48"))); // prettier-ignore
  lights.push({ p0: [x, 102.7, z], col: mul(WARM, 1.6), size: 2.2 });

  // ── inside: floors, an iron stair from landing to landing, a lamp at each ──
  b.shade = 0.3;
  const i = h - 1.2;
  for (const yf of [G + 2.1, 22.4, 39.1, 57]) {
    b.quad(
      [x - i, yf, z - i],
      [x + i, yf, z - i],
      [x + i, yf, z + i],
      [x - i, yf, z + i],
      as("timber", rgb("#7a5c3c")),
      [0, 1, 0],
      { sub: 7 },
    );
    if (yf > 10)
      b.quad(
        [x - i, yf - 0.3, z - i],
        [x + i, yf - 0.3, z - i],
        [x + i, yf - 0.3, z + i],
        [x - i, yf - 0.3, z + i],
        as("timber", rgb("#5a4228")),
        [0, -1, 0],
        { sub: 7 },
      );
  }
  for (const [y0, y1] of [
    [G + 2.1, 22.4],
    [22.4, 39.1],
    [39.1, 57],
  ]) {
    const flights = 3,
      dy = (y1 - y0) / flights;
    for (let k = 0; k < flights; k++) {
      const s = k % 2 ? -1 : 1,
        zz = z + (k % 2 ? 1.5 : -1.5);
      const p = (t: number): V3 => [x + s * (-4.6 + 9.2 * t), y0 + dy * (k + t), zz];
      for (const w of [-0.65, 0.65]) {
        const [a, c] = [p(0), p(1)];
        b.bar([a[0], a[1], a[2] + w], [c[0], c[1], c[2] + w], 0.13, IRON);
        b.bar([a[0], a[1] + 1, a[2] + w], [c[0], c[1] + 1, c[2] + w], 0.04, IRON);
      }
      const N2 = lite ? 6 : 14;
      for (let j = 0; j < N2; j++) {
        const c = p((j + 0.5) / N2);
        b.box(c[0], c[1], c[2], 0.5, 0.06, 1.3, 0, IRON, { faces: "xXzZYy" });
      }
      const land = p(1);
      if (k < flights - 1) b.box(land[0] + s * 0.7, land[1] - 0.06, z, 1.4, 0.08, 4.4, 0, IRON, { faces: "xXzZYy" });
    }
    const ly = y0 + (y1 - y0) * 0.55;
    b.bar([x, ly + 0.6, z], [x, y1 - 0.3, z], 0.04, IRON);
    b.lathe(x, z, [[0.1, ly - 0.3], [0.45, ly], [0.4, ly + 0.4], [0.1, ly + 0.6]], 8, mul([1, 0.8, 0.52], 2.2), { emit: true }); // prettier-ignore
    lamps.push({ p: [x, ly - 0.5, z], col: mul(WARM, 3.6), r: 3.4 });
    lights.push({ p0: [x, ly, z], col: mul(WARM, 0.7), size: 2 });
  }
  b.shade = 1;
}
