// The Lodge's boundary: the backs of a ski village. A stone foot and weathered larch all round, and on it, bay by bay, what a resort
// keeps round its yard: ski patrol, ski hire, a bakery, tickets, a snowcat garage, a wood store, walls of snow the cats have cut, racks
// and the piste map by the car park; along the south the hotel's annex under its gallery; in the west the lift's machine house.
// Where snow is banked up against the wall (the corners, the deck's ramps, the slope in the north) the wall is plain boards and
// nothing else: who builds does not hang a sign or a window where the plough throws its snow. `groundAt` says where that is, and
// tools/covertest.ts looks at every door, window and sign for anything in front of it.
// All deco: within 0.3 m of the wall's face up to 5 m, balconies and eaves over that, roofs on top of the wall where nobody gets.
import * as dm from "../dmath.ts";
import { Mat, type Prim } from "../arena.ts";
import { deco, named, xf, type P2, type P3 } from "./kit.ts";
import { icicleRun } from "./tundraDeco.ts";
import { rng } from "./props.ts";

const WARM = "#ffd6a0",
  AMBER = "#ffa24a";
/** Paints of frames, shutters and boards. */
const PAINT = ["#4f7a64", "#a04a3c", "#c8c2b0", "#486a8c", "#b88a3c"];

type Pic = [number, number, number, number];
type Look = { tint?: string; pic?: Pic; mat?: Mat };
type Lamp = { p: P3; color: string; power: number; r?: number };
/** A box from its left / bottom edge: u, y, width, height, standing `d` m off the wall (from `from`). */
export const slab = (
  u: number,
  y: number,
  w: number,
  h: number,
  d: number,
  skin: string,
  o: Look & { from?: number } = {},
): Prim => ({
  t: "box",
  p: [u + w / 2, y + h / 2, (d + (o.from ?? -0.1)) / 2],
  s: [w, h, d - (o.from ?? -0.1)],
  mat: o.mat ?? Mat.Rail,
  topMat: o.mat ?? Mat.Rail,
  skin,
  flush: true,
  ...(o.tint ? { tint: o.tint } : {}),
  ...(o.pic ? { pic: o.pic } : {}),
});
const cell = (k: number, n: number): Pic => {
  const e = 0.004,
    c = k % n,
    r = Math.floor(k / n);
  return [c / n + e, r / n + e, (c + 1) / n - e, (r + 1) / n - e];
};
/** The sheets' cells (tools/tundra_tex.py, tools/lodge_tex.py). */
export const SIGN = { snowcats: 10, avalanche: 11, tickets: 12, roofsnow: 13, fuel: 14, fire: 15, cafe: 16, school: 17, staff: 18, closed: 19, lodge: 20, patrol: 21, lodgeL: 22, lodgeR: 23, liftL: 24, liftR: 25, hazard: 26, crash: 27, chequer: 28, flag: 29, papers: 30, aid: 31, parking: 32, lockers: 33, machine: 34, hire: 35 }; // prettier-ignore
const VFIT = { barn: 0, shop: 1, bakery: 2, hatch: 3, rack: 4, sleds: 5, map: 6, rescue: 7, crates: 8 };
const LFIT = { lit: 0, dark: 1, shut: 2, room: 3, front: 4, skis: 5 };
const FIT = { roller: 2, louvre: 5, valves: 6, tools: 7, fan: 8 };
const picture = (
  skin: "vfit" | "lfit" | "fit",
  k: number,
  u: number,
  y: number,
  w: number,
  h: number,
  d: number,
): Prim =>
  // (what stands on the ground stands before the stone foot, not behind it)
  slab(u, y, w, h, y < 1.25 ? Math.max(d, 0.28) : d, skin, { pic: cell(k, 3), mat: Mat.Prop });
export const sign = (k: number, u: number, y: number, w: number, d: number, h = w): Prim =>
  slab(u, y, w, h, d + 0.05, "signs", { pic: cell(k, 6), from: d - 0.02 });
const wood = (u: number, y: number, w: number, h: number, d: number, from = -0.05): Prim =>
  slab(u, y, w, h, d, h > w ? "upright" : "joiste", { from, mat: Mat.Struct });

/** Snow lying along a ledge from u0 to u1, its top at y(u): one soft ridge that swells and thins, from z0 to z1 off the
 * wall, spilling a little over the front (`both`: over the back too). */
export function snowline(
  u0: number,
  u1: number,
  y: (u: number) => number,
  z0: number,
  z1: number,
  h: number,
  R: () => number,
  both = false,
): Prim[] {
  const n = Math.max(3, Math.ceil((u1 - u0) / (u1 - u0 < 4 ? 0.5 : 1.6)));
  const hs: number[] = [];
  let a = R(),
    b = R();
  for (let i = 0; i <= n; i++) {
    // (long swells with a ragged edge on them; here and there it has fallen off)
    if (i % 4 === 0) ((a = b), (b = R()));
    const t = (i % 4) / 4,
      slow = a + (b - a) * t * t * (3 - 2 * t);
    hs.push(i === 0 || i === n ? 0.02 : h * Math.min(1.15, Math.max(0.05, 1.4 * slow - 0.25 + 0.3 * R())));
  }
  const at = (z: (k: number) => number, k: number, o = 0): P3[] =>
    hs.map((v, i): P3 => {
      const u = u0 + ((u1 - u0) * i) / n;
      return [u, y(u) + 0.012 + v * k + o, z(v / h)];
    });
  const w = z1 - z0;
  const rows = [
    at(() => z0, both ? 0 : 0.85, both ? -0.03 : 0),
    at(() => z0 + w * 0.45, 1),
    at((k) => z1 - 0.03 + 0.05 * k, 0.5),
    at((k) => z1 - 0.018 + 0.05 * k, 0, -0.05),
  ];
  return [{ t: "patch", p: [0, 0, 0], rows, mat: Mat.Trim, skin: "drift" }];
}
/** Snow the wind has laid against a wall: a long soft slope out from it over the ground g(u), deep here and thin there. */
export function drifted(
  u0: number,
  u1: number,
  g: (u: number, z: number) => number,
  deep: number,
  out: number,
  R: () => number,
  /** Whether it goes on past its left and its right end: else it runs out to nothing there. */
  on: [boolean, boolean] = [false, false],
): Prim[] {
  const n = Math.max(4, Math.round((u1 - u0) / (deep > 0.6 ? 1.3 : 2.4)));
  const f = R() * 9;
  const hs = Array.from({ length: n + 1 }, (_, i) => {
    const t = i / n,
      end = Math.min(on[0] ? 1 : 5 * t, on[1] ? 1 : 5 * (1 - t), 1);
    return (
      deep *
      (0.35 + 0.35 * (1 + dm.sin(f + t * 5.1)) * 0.5 + 0.4 * (1 + dm.sin(f * 2 + t * 13)) * 0.5) *
      (0.03 + 0.97 * end)
    );
  });
  const row = (k: number, z: number, o = 0): P3[] =>
    hs.map((h, i): P3 => {
      const u = u0 + ((u1 - u0) * i) / n;
      const q = z * (0.55 + (0.45 * h) / deep);
      return [u, g(u, Math.max(0.1, q)) + h * k + o, q];
    });
  return [{ t: "patch", p: [0, 0, 0], rows: [row(1, -0.05), row(0.86, out * 0.16), row(0.42, out * 0.48), row(0.1, out * 0.82), row(0, out * 1.05, -0.12), row(0, out * 1.25, -0.5)], mat: Mat.Trim, skin: "drift" }]; // prettier-ignore
}
/** An outline in the wall's plane drawn out from z0 to z1. */
export function prism(pts: P2[], z0: number, z1: number, look: object): Prim {
  const A = pts.map(([u, y]): P3 => [u, y, z0]),
    B = pts.map(([u, y]): P3 => [u, y, z1]);
  const n = pts.length;
  return { t: "hull", p: [0, 0, 0], faces: [A, B, ...A.map((_, i): P3[] => [A[i], A[(i + 1) % n], B[(i + 1) % n], B[i]])], ...look } as Prim; // prettier-ignore
}
/** A straight bar from a to b (u, y), th thick, on a face d off the wall. */
export function bar(a: P2, b: P2, th: number, d: number, skin = "tiein"): Prim {
  const du = b[0] - a[0],
    dy = b[1] - a[1];
  return { t: "box", p: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, d + th * 0.3], s: [dm.hypot(du, dy), th, th * 0.6], tilt: [0, (dm.atan2(dy, du) * 180) / Math.PI], mat: Mat.Struct, topMat: Mat.Struct, skin } as Prim; // prettier-ignore
}
/** A lamp under a tin hood at (u, y), and its light. */
function hood(u: number, y: number, d: number, lamps: Lamp[], color = AMBER, power = 1500): Prim[] {
  lamps.push({ p: [u, y - 0.35, 1.05], color, power });
  const look = { mat: Mat.Rail, skin: "iron", tint: "#2c3430" };
  return [
    slab(u - 0.03, y + 0.16, 0.06, 0.06, d + 0.42, "iron", { from: d - 0.02, tint: "#2c3430" }),
    { t: "lathe", p: [u, y, d + 0.36], prof: [[0.25, 0], [0.2, 0.08], [0.05, 0.2]], seg: 10, ...look } as Prim, // prettier-ignore
    { t: "cyl", p: [u, y - 0.06, d + 0.36], r: 0.1, h: 0.1, seg: 8, mat: Mat.Glow, tint: color } as Prim,
  ];
}

/** Letters, raised: strokes on a grid four wide and six high. */
const STROKES: Record<string, [number, number, number, number][]> = {
  A: [[0, 0, 2, 6], [2, 6, 4, 0], [0.8, 2.2, 3.2, 2.2]], B: [[0, 0, 0, 6], [0, 6, 3.4, 6], [3.4, 6, 3.4, 3.2], [0, 3.1, 4, 3.1], [4, 3.1, 4, 0], [4, 0, 0, 0]],
  C: [[4, 5.4, 3.2, 6], [3.2, 6, 0, 5.4], [0, 5.6, 0, 0.4], [0, 0.4, 3.2, 0], [3.2, 0, 4, 0.6]], D: [[0, 0, 0, 6], [0, 6, 2.6, 6], [2.6, 6, 4, 4.6], [4, 4.6, 4, 1.4], [4, 1.4, 2.6, 0], [2.6, 0, 0, 0]],
  E: [[4, 6, 0, 6], [0, 6, 0, 0], [0, 0, 4, 0], [0, 3, 3.2, 3]], F: [[4, 6, 0, 6], [0, 6, 0, 0], [0, 3, 3.2, 3]], G: [[4, 5, 3, 6], [3, 6, 1, 6], [1, 6, 0, 5], [0, 5, 0, 1], [0, 1, 1, 0], [1, 0, 3, 0], [3, 0, 4, 1], [4, 1, 4, 2.8], [4, 2.8, 2.4, 2.8]],
  H: [[0, 0, 0, 6], [4, 0, 4, 6], [0, 3, 4, 3]], I: [[2, 0, 2, 6]], K: [[0, 0, 0, 6], [0, 2.6, 4, 6], [1.2, 3.6, 4, 0]], L: [[0, 6, 0, 0], [0, 0, 3.6, 0]], N: [[0, 0, 0, 6], [0, 6, 4, 0], [4, 0, 4, 6]],
  O: [[1, 0, 3, 0], [3, 0, 4, 1], [4, 1, 4, 5], [4, 5, 3, 6], [3, 6, 1, 6], [1, 6, 0, 5], [0, 5, 0, 1], [0, 1, 1, 0]], P: [[0, 0, 0, 6], [0, 6, 4, 6], [4, 6, 4, 3], [4, 3, 0, 3]],
  R: [[0, 0, 0, 6], [0, 6, 3, 6], [3, 6, 4, 5], [4, 5, 4, 4], [4, 4, 3, 3], [3, 3, 0, 3], [2, 3, 4, 0]], S: [[0, 0.3, 4, 0], [4, 0, 4, 3], [4, 3, 0, 3], [0, 3, 0, 6], [0, 6, 4, 5.7]],
  T: [[0, 6, 4, 6], [2, 0, 2, 6]], U: [[0, 1, 0, 6], [4, 1, 4, 6], [0, 1, 1, 0], [1, 0, 3, 0], [3, 0, 4, 1]], V: [[0, 6, 2, 0], [2, 0, 4, 6]], Y: [[0, 6, 2, 3], [4, 6, 2, 3], [2, 3, 2, 0]], W: [[0, 6, 1, 0], [1, 0, 2, 4], [2, 4, 3, 0], [3, 0, 4, 6]], M: [[0, 0, 0, 6], [0, 6, 2, 2], [2, 2, 4, 6], [4, 6, 4, 0]],
}; // prettier-ignore
/** A word h high, its middle at u 0, standing on y, `d` off the wall, on a painted board; `tube`: lit from dusk. */
export function word(text: string, y: number, h: number, d: number, tube: string | null, paint = "#243d34"): Prim[] {
  const k = h / 6,
    step = 5.6 * k;
  const W = text.length * step + 2.4 * k;
  const out: Prim[] = [
    slab(-W / 2, y - 1.5 * k, W, h + 3 * k, d - 0.07, "painted", { tint: paint, from: d - 0.16 }),
    ...[y - 1.5 * k, y + h + 1.1 * k].map((q) => slab(-W / 2, q, W, 0.4 * k, d - 0.03, "painted", { tint: "#d8cfb4", from: d - 0.16 })), // prettier-ignore
  ];
  [...text].forEach((c, i) => {
    const u0 = (i - (text.length - 1) / 2) * step - 2 * k;
    for (const [a, b, e, f] of STROKES[c] ?? []) {
      const dx = (e - a) * k,
        dy = (f - b) * k,
        l = dm.hypot(dx, dy);
      const t = (dm.atan2(dy, dx) * 180) / Math.PI;
      const parts: [number, number, object][] = [
        [1.15 * k, -0.02, { mat: Mat.Rail, skin: "painted", tint: "#f4ead0" }],
      ];
      if (tube) parts.push([0.5 * k, 0.05, { mat: Mat.Glow, tint: tube }]);
      for (const [w, z, o] of parts)
        out.push({ t: "box", p: [u0 + ((a + e) / 2) * k, y + ((b + f) / 2) * k, d + z], s: [l + w * 0.9, w, 0.12], tilt: [0, t], ...o, flush: true, bundle: `word${text}${z}` } as Prim); // prettier-ignore
    }
  });
  return out;
}

/** What a bay is built with. `g`: the ground in its frame (y over the bay's zero at u). */
interface Site {
  R: () => number;
  lamps: Lamp[];
  i: number;
  /** Half the bay. */
  hw: number;
  g: (u: number) => number;
  /** Where a house breaks through the wall's cap (from, to). */
  gap?: [number, number];
  /** Nothing may rise over the wall's top here (the annex's gallery does). */
  low: boolean;
}
type Bay = (s: Site) => Prim[];

/** A window: a frame in the wall, mullions, a sill with its snow, shutters. Lit ones are lenses with a room behind them
 * (view/lodgeView.ts), the others curtains behind frosted glass. */
function window(
  s: Site,
  u: number,
  y: number,
  w: number,
  h: number,
  d: number,
  o: { lit?: boolean; shutters?: boolean } = {},
): Prim[] {
  const f = 0.12,
    lit = o.lit ?? true,
    tint = PAINT[(s.i * 7 + Math.round(u * 3)) % 3 < 0 ? 0 : (s.i * 7 + Math.round(Math.abs(u) * 3)) % 3];
  const x = u - w / 2;
  const part = (a: number, b: number, c: number, e: number, z: number) => slab(x + a, y + b, c, e, d + z, "painted", { from: d - 0.05, tint }); // prettier-ignore
  const out: Prim[] = [
    part(-f, -f, w + 2 * f, f, 0.12),
    part(-f, h, w + 2 * f, f, 0.12),
    part(-f, 0, f, h, 0.12),
    part(w, 0, f, h, 0.12),
    part(w / 2 - 0.035, 0, 0.07, h, 0.07),
    part(0, h * 0.58, w, 0.06, 0.06),
  ].map((p) => ({ ...p, bundle: `w${s.i}.${u}.${y}` }));
  out.push(
    lit
      ? slab(x, y, w, h, d + 0.02, "pane", { mat: Mat.Glow, tint: WARM, from: d - 0.04 })
      : slab(x, y, w, h, d + 0.02, "lfit", { from: d - 0.04, mat: Mat.Prop, pic: [(1 + 0.16) / 3, 0.13 / 3, (1 + 0.84) / 3, 0.72 / 3] }), // prettier-ignore
  );
  if (o.shutters)
    for (const k of [0, 1])
      out.push(slab(k ? x + w + f + 0.02 : x - f - 0.02 - w * 0.44, y, w * 0.44, h, d + 0.07, "lfit", { from: d - 0.03, mat: Mat.Prop, pic: [(2 + (k ? 0.5 : 0.14)) / 3, 0.15 / 3, (2 + (k ? 0.86 : 0.5)) / 3, 0.86 / 3] })); // prettier-ignore
  out.push(wood(x - 0.18, y - f - 0.1, w + 0.36, 0.1, d + 0.22, d - 0.05));
  out.push(...snowline(x - 0.16, x + w + 0.16, () => y - f, d, d + 0.25, 0.14, s.R));
  if (lit) s.lamps.push({ p: [u, y + 0.4, 1.7], color: WARM, power: 420 + 260 * w });
  return out;
}
/** A balcony: brackets, a floor, sawn boards between two rails, snow along them. */
function balcony(s: Site, u0: number, u1: number, y: number, out = 1): Prim[] {
  const ps: Prim[] = [wood(u0, y - 0.2, u1 - u0, 0.2, out, 0)];
  const n = Math.round((u1 - u0) / 0.42),
    b = { bundle: `bal${s.i}.${u0}` };
  for (let k = 0; k < n; k++) {
    const x = u0 + ((k + 0.5) * (u1 - u0)) / n;
    ps.push({ ...slab(x - 0.16, y + 0.06, 0.32, 0.82, out - 0.04, "upright", { from: out - 0.09, mat: Mat.Struct }), flush: false, ...b } as Prim); // prettier-ignore
  }
  ps.push(wood(u0 - 0.05, y + 0.9, u1 - u0 + 0.1, 0.1, out + 0.03, out - 0.13));
  for (const x of [u0, u1])
    ps.push({ ...slab(x - 0.05, y, 0.1, 0.95, out, "upright", { from: 0, mat: Mat.Struct }), flush: false } as Prim);
  const m = Math.max(2, Math.round((u1 - u0) / 2.6));
  for (let k = 0; k <= m; k++) {
    const x = u0 + 0.15 + (k * (u1 - u0 - 0.3)) / m;
    ps.push({
      t: "box",
      p: [x, y - 0.62, out * 0.46],
      s: [0.16, 0.16, out * 1.25],
      tilt: [-42, 0],
      mat: Mat.Struct,
      skin: "tiein",
    } as Prim);
  }
  ps.push(...snowline(u0, u1, () => y + 1, out - 0.16, out + 0.08, 0.2, s.R, true));
  return ps;
}
/** A roof over the front: two slopes (or one) of shakes on timber, a board along the verge, deep snow on it that has slid
 * here and there, icicles along its eaves. `pts`: eave, ridge, eave. */
function roof(s: Site, pts: P2[], z0: number, z1: number): Prim[] {
  const ps: Prim[] = [];
  for (let k = 0; k + 1 < pts.length; k++) {
    const [a, b] = [pts[k], pts[k + 1]];
    const l = dm.hypot(b[0] - a[0], b[1] - a[1]),
      n: P2 = [-(b[1] - a[1]) / l, (b[0] - a[0]) / l];
    const up = (p: P2, h: number): P2 => [p[0] + n[0] * h, p[1] + n[1] * h];
    ps.push(prism([a, b, up(b, 0.16), up(a, 0.16)], z0, z1, { mat: Mat.Struct, topMat: Mat.Struct, skin: "shakes" }));
    // (the verge board, its edge under the snow)
    ps.push(prism([up(a, -0.16), up(b, -0.16), up(b, 0.2), up(a, 0.2)], z1, z1 + 0.09, { mat: Mat.Struct, topMat: Mat.Struct, skin: "joistn", dry: true })); // prettier-ignore
    const low = a[1] < b[1] ? a : b,
      top = a[1] < b[1] ? b : a;
    const at = (t: number): P2 => [low[0] + (top[0] - low[0]) * t, low[1] + (top[1] - low[1]) * t];
    // (slid off over the lower part, in some roofs)
    const bare = (s.i * 5 + k * 3) % 4 === 1 ? 0.34 : 0.02,
      th = 0.34 + 0.2 * s.R();
    const q = (t: number, h: number) => up(at(t), 0.16 + h);
    const snow = [q(bare, 0.02), q(1, 0), q(1, th), q(bare + 0.1, th), q(bare + 0.02, th * 0.55)];
    ps.push(prism(top[0] > low[0] ? snow : snow.reverse(), z0 + 0.1, z1 + 0.05, { mat: Mat.Trim, topMat: Mat.Trim, skin: "drift" })); // prettier-ignore
  }
  return ps;
}

/** The plain wall, and where snow lies against it: boards from the snow to the cap, posts that go down into it. */
const plain: Bay = (s) => {
  const ps: Prim[] = [];
  for (const u of [-s.hw / 3, s.hw / 3]) ps.push(wood(u - 0.13, s.g(u) - 0.5, 0.26, 9.9 - s.g(u) + 0.5, 0.13));
  // (one rail, well over any snow)
  ps.push(wood(-s.hw, 8.3, 2 * s.hw, 0.24, 0.16));
  return ps;
};

/** A house with its gable to the yard: plaster below, boards or logs above, a balcony, the roof over the wall's top. */
const house =
  (o: {
    w?: number;
    at?: number;
    eave?: number;
    peak?: number;
    low?: "plaster" | "logs" | "stone";
    up?: "larch" | "logs";
    front?: (s: Site, D: number) => Prim[];
    name?: string;
    lit?: number;
  }): Bay =>
  (s) => {
    const w = o.w ?? 11.4,
      c = o.at ?? 0,
      D = 0.14,
      l = c - w / 2,
      r = c + w / 2,
      eave = o.eave ?? 7.6,
      peak = o.peak ?? eave + w * 0.42,
      mid = 4.7;
    s.gap = [l, r];
    const g = Math.min(s.g(l), s.g(r), s.g(c)) - 0.3;
    const slope = (peak - eave) / (w / 2);
    const ps: Prim[] = [
      slab(l, g, w, 0.95 - g, D + 0.1, "stone", { mat: Mat.Struct }),
      slab(l, 0.95, w, mid - 0.95, D, o.low ?? "plaster", { mat: Mat.Struct, pic: undefined }),
      prism([[l, mid], [r, mid], [r, eave], [c, peak], [l, eave]], -7.5, D + 0.03, { mat: Mat.Struct, topMat: Mat.Struct, skin: o.up ?? "larch", courses: [0, 13] }), // prettier-ignore
      wood(l - 0.1, mid - 0.14, w + 0.2, 0.3, 0.27),
    ];
    for (const x of [l, r - 0.3]) ps.push(wood(x, 0.95, 0.3, eave - 0.95, 0.24));
    // upstairs: three windows, one under the peak
    const lit = o.lit ?? 5;
    [-0.3, 0, 0.3].forEach((t, k) => ps.push(...window(s, c + t * w, mid + 1.62, 1.25, 1.3, D + 0.03, { lit: !!(lit >> k & 1), shutters: k !== 1 }))); // prettier-ignore
    if (peak > 10.6) ps.push(...window(s, c, peak - 2.9, 1.15, 1.15, D + 0.03, { lit: !!((lit >> 3) & 1) }));
    ps.push(...balcony(s, c - w * 0.42, c + w * 0.42, mid + 0.42));
    ps.push(...(o.front?.(s, D) ?? []));
    if (o.name) ps.push(...xf(word(o.name, 3.72, 0.62, D + 0.14, null, PAINT[s.i % 2 ? 1 : 0] === "#a04a3c" ? "#5c2a22" : "#243d34"), c, 0, 0, 0)); // prettier-ignore
    const over = 0.9;
    const e: P2[] = [[l - over, eave - over * slope], [c, peak], [r + over, eave - over * slope]]; // prettier-ignore
    ps.push(...roof(s, e, -8, 1.15));
    for (const k of [-1, 1]) {
      // (purlins' ends under the overhang)
      for (const t of [0.12, 0.62]) ps.push({ t: "box", p: [c + k * (w / 2) * (1 - t), eave + (peak - eave) * t - 0.2, 0.6], s: [0.2, 0.22, 1], mat: Mat.Struct, skin: "joistn", dry: true } as Prim); // prettier-ignore
    }
    return ps;
  };

/** A long building with its eaves to the yard: posts, doors or open bays under them, a roof that runs back over the wall. */
const shed =
  (o: { w?: number; eave?: number; wall?: string; front?: (s: Site, D: number) => Prim[] }): Bay =>
  (s) => {
    const w = o.w ?? 13.4,
      eave = o.eave ?? 6.4,
      D = 0.12;
    const g = Math.min(s.g(-w / 2), s.g(w / 2)) - 0.3;
    const ps: Prim[] = [
      slab(-w / 2, g, w, 0.9 - g, D + 0.1, "stone", { mat: Mat.Struct }),
      slab(-w / 2, 0.9, w, eave - 0.9, D, o.wall ?? "larch", { mat: Mat.Struct }),
      wood(-w / 2 - 0.2, eave - 0.3, w + 0.4, 0.3, 0.3),
      ...(o.front?.(s, D) ?? []),
    ];
    for (const x of [-w / 2, -w / 6 - 0.15, w / 6 - 0.15, w / 2 - 0.3]) ps.push(wood(x, 0.9, 0.3, eave - 1.2, 0.27));
    // the roof: up and back over the wall, its eave out over the doors on raking struts
    const out = 1.15,
      back = s.low ? 0.02 : -6,
      rise = (out - back) * 0.5;
    const A: P3 = [-w / 2 - 0.4, eave + 0.05, out],
      B: P3 = [w / 2 + 0.4, eave + 0.05, out];
    const slabOf = (h0: number, h1: number, inset: number, look: object): Prim => {
      const p = (x: number, b: boolean, h: number): P3 => [x, (b ? A[1] + rise : A[1]) + h, b ? back : out + inset];
      const lo = [p(A[0], false, h0), p(B[0], false, h0), p(B[0], true, h0), p(A[0], true, h0)],
        hi = [p(A[0], false, h1), p(B[0], false, h1), p(B[0], true, h1), p(A[0], true, h1)];
      return { t: "hull", p: [0, 0, 0], faces: [lo, hi, ...[0, 1, 2, 3].map((k): P3[] => [lo[k], lo[(k + 1) % 4], hi[(k + 1) % 4], hi[k]])], ...look } as Prim; // prettier-ignore
    };
    ps.push(slabOf(0, 0.18, 0, { mat: Mat.Struct, topMat: Mat.Struct, skin: "shakes" }));
    ps.push(slabOf(0.19, 0.5 + 0.2 * s.R(), -0.06, { mat: Mat.Trim, topMat: Mat.Trim, skin: "drift" }));
    for (const x of [-w / 2 + 0.2, -w / 6, w / 6, w / 2 - 0.2]) ps.push({ t: "box", p: [x, eave - 0.42, 0.62], s: [0.16, 0.16, 1.3], tilt: [-44, 0], mat: Mat.Struct, skin: "tiein" } as Prim); // prettier-ignore
    ps.push(...icicleRun(A[0] + 0.1, out - 0.02, B[0] - 0.1, out - 0.02, eave + 0.05, s.R, { len: 0.9, gap: 0.5, fill: 0.4 })); // prettier-ignore
    return ps;
  };

/** Snow cut off square where the cats keep the yard clear: its layers show; a slatted fence stands in it. */
const cut =
  (hs: number[], o: { fence?: boolean; more?: (s: Site) => Prim[] } = {}): Bay =>
  (s) => {
    const ps: Prim[] = [];
    const n = hs.length - 1,
      w = (2 * s.hw) / n;
    for (let k = 0; k < n; k++) {
      const a = -s.hw + k * w,
        g = Math.min(s.g(a), s.g(a + w)) - 0.3;
      ps.push(prism([[a, g], [a + w, g], [a + w, hs[k + 1]], [a, hs[k]]], -0.05, 0.27, { mat: Mat.Struct, topMat: Mat.Trim, skin: "snowcut", courses: [0, 13] })); // prettier-ignore
    }
    const top = (u: number) => {
      const t = Math.min(n - 1e-6, Math.max(0, (u + s.hw) / w)),
        k = Math.floor(t);
      return hs[k] + (hs[k + 1] - hs[k]) * (t - k);
    };
    ps.push(...snowline(-s.hw, s.hw, top, -0.06, 0.31, 0.5, s.R));
    if (o.fence) {
      // (orange slats on wire, leaning on their posts out of the snow)
      const b = { bundle: `fence${s.i}` };
      for (let u = -s.hw + 0.3; u < s.hw - 0.2; u += 0.24) ps.push({ ...slab(u, top(u) + 0.25, 0.09, 1.15 + 0.06 * s.R(), 0.12, "painted", { from: 0.09, tint: "#d8642c" }), flush: false, ...b } as Prim); // prettier-ignore
      for (const y of [0.5, 1.15]) for (let k = 0; k < n; k++) ps.push(bar([-s.hw + k * w, hs[k] + y], [-s.hw + (k + 1) * w, hs[k + 1] + y], 0.04, 0.14, "tiein")); // prettier-ignore
      for (let u = -s.hw + 1; u < s.hw; u += 3.3) ps.push(wood(u - 0.05, top(u) - 0.1, 0.1, 1.7, 0.1));
    }
    return [...ps, ...(o.more?.(s) ?? [])];
  };

/** The annex's ground floor and the floor over it, under the gallery: plaster with a stone foot, boards above. */
const annex =
  (o: { front: (s: Site, D: number) => Prim[]; up: number; low?: "plaster" | "stone" }): Bay =>
  (s) => {
    const D = 0.1,
      hw = s.hw,
      mid = 5.1;
    const ps: Prim[] = [
      slab(-hw, 1.2, 2 * hw, mid - 1.2, D, o.low ?? "plaster", { mat: Mat.Struct }),
      slab(-hw, mid, 2 * hw, 12.6 - mid, D - 0.02, "larch", { mat: Mat.Struct }),
      wood(-hw, mid - 0.15, 2 * hw, 0.34, 0.26),
      wood(-hw, 12.3, 2 * hw, 0.4, 0.28),
      ...o.front(s, D),
    ];
    for (const u of [-hw * 0.66, -hw * 0.22, hw * 0.22, hw * 0.66]) {
      const k = Math.round(u * 3) & 3;
      ps.push(...window(s, u, mid + 1.5, 1.3, 1.5, D, { lit: !!((o.up >> k) & 1), shutters: true }));
      ps.push(...window(s, u, mid + 4.5, 1.15, 1.25, D, { lit: !!((o.up >> (k + 4)) & 1) }));
    }
    ps.push(...balcony(s, -hw * 0.94, hw * 0.94, mid + 0.44, 0.9));
    return ps;
  };
const door = (
  s: Site,
  u: number,
  y: number,
  w: number,
  h: number,
  d: number,
  kind: "front" | "room" = "room",
): Prim[] => [
  picture("lfit", LFIT[kind], u - w / 2, y, w, h, d + 0.06),
  wood(u - w / 2 - 0.2, y - 0.05, 0.22, h + 0.12, 0.33, d - 0.05),
  wood(u + w / 2 - 0.02, y - 0.05, 0.22, h + 0.12, 0.33, d - 0.05),
  wood(u - w / 2 - 0.36, y + h + 0.04, w + 0.72, 0.22, 0.36, d - 0.05),
  ...hood(u, y + h + 0.5, d, s.lamps),
];
const shop = (k: number, u: number, y: number, s: Site, d: number): Prim[] => {
  s.lamps.push({ p: [u, y + 1.5, 2], color: WARM, power: 2300 });
  return [picture("vfit", k, u - 1.75, y, 3.5, 3, d + 0.1)];
};

/** The yard's gate to the car park: two leaves of boards on a timber frame under a little roof. */
const gate: Bay = (s) => {
  const w = 8.6,
    h = 5.6,
    ps: Prim[] = [];
  s.gap = [-w / 2 - 0.9, w / 2 + 0.9];
  for (const k of [-1, 1]) {
    ps.push(slab(k * (w / 2 + 0.45) - 0.45, s.g(0) - 0.3, 0.9, h + 1.1, 0.29, "stone", { mat: Mat.Struct }));
    const u = k < 0 ? -w / 2 : 0.04;
    ps.push(slab(u, 0.1, w / 2 - 0.04, h - 0.1, 0.1, "larch", { mat: Mat.Struct }));
    for (const y of [0.35, h / 2, h - 0.5]) ps.push(wood(u, y, w / 2 - 0.04, 0.26, 0.18));
    ps.push(bar([k < 0 ? u : u + w / 2 - 0.1, 0.5], [k < 0 ? u + w / 2 - 0.1 : u, h - 0.4], 0.2, 0.12));
    ps.push(...hood(k * (w / 2 + 0.45), 4.4, 0.28, s.lamps, AMBER, 1700));
  }
  ps.push(wood(-w / 2 - 1, h, w + 2, 0.5, 0.3), ...word("TUNDRA LODGE", h + 0.72, 0.9, 0.3, "#ffb060"));
  ps.push(sign(SIGN.parking, -3.1, 2.3, 1.3, 0.2), sign(SIGN.papers, 1.9, 2.4, 1.2, 0.2));
  ps.push(...roof({ ...s, i: 2 }, [[-w / 2 - 1.5, h + 1.9], [0, h + 3.4], [w / 2 + 1.5, h + 1.9]], -3, 1)); // prettier-ignore
  ps.push(prism([[-w / 2 - 0.9, h + 1.9], [w / 2 + 0.9, h + 1.9], [0, h + 3.35]], -2.8, 0.1, { mat: Mat.Struct, skin: "larch" })); // prettier-ignore
  return ps;
};

/** The car park's fence: boards, skis left in racks, the piste map under its own little roof, lamps. */
const racks: Bay = (s) => {
  const ps: Prim[] = [...plain(s)];
  ps.push(picture("vfit", VFIT.rack, -6.7, s.g(-5) + 0.35, 4.2, 2.8, 0.16), picture("vfit", VFIT.sleds, 3.4, 1.1, 2.9, 2.7, 0.16)); // prettier-ignore
  ps.push(picture("vfit", VFIT.map, -1.7, 1.7, 3.9, 3, 0.18), wood(-2, 0, 0.26, 5, 0.26), wood(2.2, 0, 0.26, 5, 0.26));
  ps.push(...roof({ ...s, i: 0 }, [[-2.7, 4.75], [0.25, 5.75], [3.2, 4.75]], -0.05, 0.85)); // prettier-ignore
  ps.push(...hood(0.25, 5.05, 0.1, s.lamps, WARM, 1800), ...hood(-4.6, 4.4, 0.1, s.lamps, AMBER, 1300));
  ps.push(sign(SIGN.liftR, 4, 5, 1.5, 0.14), sign(SIGN.lodgeL, -5.3, 5.2, 1.5, 0.14));
  return ps;
};

const B = {
  patrol: house({ low: "logs", up: "larch", name: "SKI PATROL", lit: 7, front: (s, D) => [...door(s, 0.2, 0.3, 1.35, 2.4, D), picture("vfit", VFIT.rescue, -5, 0.95, 2.8, 2.6, D + 0.06), ...window(s, 3.6, 1.5, 1.7, 1.5, D)] }), // prettier-ignore
  hire: house({ w: 12.4, low: "plaster", up: "logs", name: "SKI HIRE", lit: 10, front: (s, D) => [...shop(VFIT.shop, -3.3, 0.35, s, D), ...door(s, 0.35, 0.3, 1.3, 2.4, D, "front"), picture("vfit", VFIT.rack, 2, 0.5, 3.8, 2.8, D + 0.06)] }), // prettier-ignore
  bakery: house({ w: 10.6, eave: 7.9, low: "plaster", up: "larch", name: "BAKERY", lit: 13, front: (s, D) => [...shop(VFIT.bakery, 2.5, 0.35, s, D), ...door(s, -1.2, 0.3, 1.35, 2.4, D, "front"), ...window(s, -3.7, 1.3, 1.5, 1.6, D, { lit: true })] }), // prettier-ignore
  school: house({ w: 11.6, eave: 7.3, low: "plaster", up: "logs", name: "TICKETS", lit: 6, front: (s, D) => [picture("vfit", VFIT.hatch, -1.9, 0.9, 2.2, 2.5, D + 0.08), picture("vfit", VFIT.hatch, 0.8, 0.9, 2.2, 2.5, D + 0.08), sign(SIGN.school, -4.9, 1.6, 1.5, D), ...door(s, 4.5, 0.3, 1.2, 2.3, D), ...hood(0.4, 3.45, D, s.lamps, WARM, 1700)] }), // prettier-ignore
  garage: shed({ eave: 6.6, front: (s, D) => [picture("vfit", VFIT.barn, -6.2, 0.15, 3.9, 4.6, D + 0.08), picture("vfit", VFIT.barn, -1.95, 0.15, 3.9, 4.6, D + 0.08), ...window(s, 4.4, 2.2, 2.2, 1.5, D), sign(SIGN.snowcats, 2.7, 4.3, 1.4, D), ...hood(-4.2, 5.3, D, s.lamps), ...hood(0, 5.3, D, s.lamps)] }), // prettier-ignore
  woodstore: shed({ eave: 5.6, wall: "hut", front: (s, D) => [slab(-6.3, 0.35, 4, 3.9, 0.28, "firewood", { mat: Mat.Struct }), slab(-1.9, 0.35, 4, 3.1, 0.28, "firewood", { mat: Mat.Struct }), ...snowline(-1.9, 2.1, () => 3.45, 0, 0.3, 0.2, s.R), picture("vfit", VFIT.crates, 2.7, 0.3, 3.4, 3.2, 0.2), ...hood(0.1, 4.6, D, s.lamps, WARM, 1300)] }), // prettier-ignore
  lockers: shed({ eave: 6, wall: "plaster", front: (s, D) => [...door(s, -4.4, 0.2, 1.3, 2.4, D), ...[-1.3, 1.1].map((u) => picture("vfit", VFIT.rack, u - 1.1, 0.7, 2.3, 2.9, D + 0.07)), ...window(s, 4.4, 1.5, 2.1, 1.6, D), sign(SIGN.lockers, -6.3, 3.6, 1.3, D), ...hood(0.1, 4.4, D, s.lamps, WARM, 1500)] }), // prettier-ignore
  fuel: shed({ w: 12, eave: 5.8, wall: "stone", front: (s, D) => [picture("fit", FIT.roller, -5.2, 0.15, 4, 3.7, D + 0.06), picture("fit", FIT.valves, 0.1, 1, 2, 2, D + 0.06), picture("fit", FIT.louvre, 3.2, 1.2, 1.9, 1.9, D + 0.06), sign(SIGN.fuel, -0.9, 3.4, 1.2, D + 0.02), sign(SIGN.fire, 0.6, 3.4, 1.2, D + 0.02), ...hood(-3.2, 4.5, D, s.lamps)] }), // prettier-ignore
  watch: house({ w: 9.4, eave: 7, low: "stone", up: "larch", name: "PATROL", lit: 15, front: (s, D) => [...door(s, -2.6, s.g(-2.6) + 0.15, 1.3, 2.3, D), sign(SIGN.avalanche, 0.1, 1.5, 1.7, D), sign(SIGN.closed, 2.2, 1.5, 1.7, D)] }), // prettier-ignore
  a1: annex({ up: 0b10110101, front: (s, D) => [...door(s, -3.6, 1.35, 1.5, 2.6, D, "front"), ...window(s, 0.2, 2.3, 1.7, 1.7, D), ...window(s, 4.2, 2.3, 1.7, 1.7, D, { lit: false })] }), // prettier-ignore
  a2: annex({ up: 0b01011010, front: (s, D) => [...shop(VFIT.bakery, -3.4, 1.35, s, D), ...shop(VFIT.shop, 3.4, 1.35, s, D), ...door(s, 0, 1.35, 1.5, 2.5, D, "front")] }), // prettier-ignore
  a3: annex({ up: 0b11001101, low: "stone", front: (s, D) => [picture("vfit", VFIT.barn, -5.6, 1.35, 3.3, 3.4, D + 0.08), ...window(s, 0.4, 2.4, 1.5, 1.5, D), picture("vfit", VFIT.sleds, 3, 1.6, 2.8, 2.7, D + 0.06), ...hood(4.4, 4.55, D, s.lamps, WARM, 1300)] }), // prettier-ignore
  a4: annex({ up: 0b00101110, front: (s, D) => [...[-4.6, -0.2].map((u) => window(s, u, 2.2, 1.8, 1.8, D, { shutters: true })).flat(), ...door(s, 4.4, 1.35, 1.4, 2.5, D), sign(SIGN.roofsnow, 1.9, 2.6, 1.3, D)] }), // prettier-ignore
};
const wallOfSnow = cut([3.4, 4.2, 3.9, 4.6, 3.8, 3.2, 3.6], { fence: true });

interface Side {
  bays: Bay[];
  pitch: number;
  /** The place on its face u metres right of its middle. */
  at: (u: number) => P2;
  yaw: number;
  y?: number;
  low?: boolean;
}
/** The bays of each side from the viewer's left. `plain` wherever snow is banked against it. */
const sides = (hx: number, hz: number): Side[] => [
  { bays: [plain, plain, B.watch], pitch: 16, at: (u) => [hx - 24 - u, hz], yaw: 180, y: 3 },
  { bays: [B.watch, plain, plain], pitch: 16, at: (u) => [-hx + 24 - u, hz], yaw: 180, y: 3 },
  { bays: [plain, plain, plain, B.a3, B.a1, B.a2, B.a4, B.a1, B.a3, B.a4, plain, plain, plain], pitch: (2 * hx) / 13, at: (u) => [u, -hz], yaw: 0, y: -3, low: true }, // prettier-ignore
  // (plan east, from its north end)
  { bays: [plain, plain, B.patrol, B.woodstore, B.hire, B.bakery, gate, B.school, B.lockers, racks, plain, plain], pitch: (2 * hz) / 12, at: (u) => [-hx, -u], yaw: 90 }, // prettier-ignore
  // (plan west, from its south end; behind the deck and its ramps: lodgeDress.ts)
  { bays: [plain, plain, B.garage, plain, plain, plain, plain, plain, plain, B.fuel, plain, plain], pitch: (2 * hz) / 12, at: (u) => [hx, u], yaw: -90 }, // prettier-ignore
];

function build(hx: number, hz: number, ground: (x: number, z: number) => number, all: Lamp[]): Prim[] {
  const out: Prim[] = [];
  sides(hx, hz).forEach((side, w) => {
    const n = side.bays.length,
      y0 = side.y ?? 0,
      a = (side.yaw * Math.PI) / 180;
    // (a little way in from the wall: where a car would stand)
    const world = (u: number, z: number): P2 => {
      const [x, q] = side.at(u);
      return [x + dm.sin(a) * z, q + dm.cos(a) * z];
    };
    const g = (u: number, z = 0.4) => ground(...world(u, z)) - y0;
    const put = (ps: Prim[], u: number) => out.push(...xf(ps, side.at(u)[0], y0, side.at(u)[1], side.yaw));
    side.bays.forEach((bay, i) => {
      const u = (i - (n - 1) / 2) * side.pitch,
        id = w * 16 + i,
        R = rng(id * 17 + 5),
        hw = side.pitch / 2,
        lamps: Lamp[] = [];
      const s: Site = { R, lamps, i: id, hw, g: (q) => g(u + q), low: !!side.low };
      const ps = bay(s);
      put(ps, u);
      for (const l of lamps) {
        const [x, z] = world(u + l.p[0], l.p[2]);
        all.push({ ...l, p: [x, l.p[1] + y0, z] });
      }
      // the cap along the wall's top, its snow
      const top = side.low ? 13 : 10;
      if (!side.low) {
        const [a, b] = s.gap ?? [0, 0];
        for (const [q, l] of [[-hw, a + hw], [b, hw - b]]) if (l > 0.1) put([wood(q, top - 0.28, l, 0.34, 0.28)], u); // prettier-ignore
        if (bay === plain || bay === racks || bay === wallOfSnow)
          put(snowline(-hw, hw, () => top + 0.06, -2.4, 0.3, 0.55 + 0.5 * R(), R, true), u);
      } else if (bay === plain) put([slab(-hw, 1.2, side.pitch, 11.5, 0.05, "larch", { mat: Mat.Struct }), wood(-hw, 12.3, side.pitch, 0.4, 0.28)], u); // prettier-ignore
      const banked = (k: number) =>
        side.bays[k] === plain && !(w === 4 && Math.abs((k - (n - 1) / 2) * side.pitch) < 16);
      const deep = banked(i);
      // snow laid against its foot: deep where it is banked anyway, little before doors
      put(
        drifted(-hw, hw, (q, z) => g(u + q, z), deep ? 1.25 : 0.3, deep ? 2.9 : 0.8, R, [
          banked(i - 1) && deep,
          banked(i + 1) && deep,
        ]),
        u,
      );
    });
    // posts between the bays, down into the snow
    for (let i = 0; i <= n; i++) {
      const u = (i - n / 2) * side.pitch,
        h = side.low ? 12.9 : 10.1,
        f = g(Math.max((-n / 2) * side.pitch + 0.3, Math.min((n / 2) * side.pitch - 0.3, u))) - 0.5;
      put([wood(-0.28, f, 0.56, h - f, 0.3)], u);
    }
  });
  return out;
}
export function yardLamps(hx: number, hz: number, ground: (x: number, z: number) => number): Lamp[] {
  const out: Lamp[] = [];
  build(hx, hz, ground, out);
  return out;
}
export const yardWalls = (hx: number, hz: number, ground: (x: number, z: number) => number): Prim[] =>
  named("yard wall", deco(build(hx, hz, ground, [])));
