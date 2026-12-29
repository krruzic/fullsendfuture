// Tundra's perimeter: a polar drilling station's yard wall, built over thirty winters. Behind all of it one windbreak of
// corrugated steel on a concrete plinth, rolled steel posts every 15 m with a rail on girts between them; in the bays
// whatever the station needed: orange accommodation modules, the first expedition's timber hut, stores in containers, a
// power house, garages, a wall of cut snow, bays left bare with their bracing, shoring and patches. Every bay is written
// out by hand below (NORTH, SOUTH, WEST, EAST): no two are the same. All deco, within 0.3 m of the wall's face (kit.ts
// perimRect has the collision), or up on the wall's top, which nobody reaches.
// The materials are data/textures.json "skins"; `fit` and `signs` are sheets of pictures (tools/tundra_tex.py).
import * as dm from "../dmath.ts";
import { Mat, type Prim } from "../arena.ts";
import { deco, named, rect, rectProf, xf, type P2, type P3 } from "./kit.ts";
import { icicleRun } from "./tundraDeco.ts";
import { rng } from "./props.ts";

const WARM = "#ffd6a0",
  AMBER = "#ffa24a",
  RED = "#ff3020";
/** Takes the cladding's red down to a sun-bleached orange. */
const ORANGE = "#ccd6c4";
/** The dark behind a window with nobody in. */
const NIGHT = "#1a2026";

type Pic = [number, number, number, number];
type Look = { tint?: string; pic?: Pic; mat?: Mat };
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
  // prettier-ignore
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
/** The sheets' cells. */
export const FIT = { door: 0, cargo: 1, roller: 2, shutter: 3, boarded: 4, louvre: 5, valves: 6, tools: 7, fan: 8 };
export const SIGN = { ice: 10, avalanche: 11, volts: 12, icicles: 13, fuel: 14, fire: 15, mess: 16, lab: 17, crew: 18, days: 19, station: 20, cold: 21, jumpL: 22, jumpR: 23, riverL: 24, riverR: 25, hazard: 26, crash: 27, chequer: 28, flag: 29, papers: 30, aid: 31, height: 32, stores: 33, power: 34, drill: 35 }; // prettier-ignore
export const fit = (k: number, u: number, y: number, w: number, h: number, d: number, tint?: string): Prim =>
  slab(u, y, w, h, d, "fit", { pic: cell(k, 3), ...(tint ? { tint } : {}) });
export const sign = (k: number, u: number, y: number, w: number, d: number, h = w): Prim =>
  slab(u, y, w, h, d + 0.05, "signs", { pic: cell(k, 6), from: d - 0.02 });
/** A number painted by hand on plates, h high. */
const plates = (n: number, u: number, y: number, h: number, d: number): Prim[] =>
  [...String(n).padStart(2, "0")].map((c, i) => sign(+c, u + i * h * 0.72, y, h * 0.72, d, h));
/** A lens (burns by the hour, as its lamp: view/arenaView.ts lensHours). */
const lens = (u: number, y: number, w: number, h: number, d: number, tint: string): Prim =>
  slab(u, y, w, h, d, "pane", { mat: Mat.Glow, tint, from: d - 0.06 });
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
  const n = Math.max(3, Math.ceil((u1 - u0) / 0.85));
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
const heap = (u0: number, u1: number, y: number, d: number, h: number, R: () => number, z = d / 2 - 0.02): Prim[] =>
  snowline(u0, u1, () => y, z - d / 2, z + d / 2, h, R);
/** Digits, stencilled in strokes: seven of them, top, upper right, lower right, bottom, lower left, upper left, middle. */
const DIGITS = ["1111110", "0110000", "1101101", "1111001", "0110011", "1011011", "1011111", "1110000", "1111111", "1111011"]; // prettier-ignore
function stencil(n: number, u: number, y: number, h: number, d: number): Prim[] {
  const out: Prim[] = [];
  const w = h * 0.52,
    th = h * 0.15,
    g = h * 0.03;
  [...String(n).padStart(2, "0")].forEach((c, i) => {
    const x = u + i * (w + h * 0.24);
    const strokes: [number, number, number, number][] = [
      [th + g, h - th, w - 2 * (th + g), th],
      [w - th, h / 2 + g, th, h / 2 - g],
      [w - th, 0, th, h / 2 - g],
      [th + g, 0, w - 2 * (th + g), th],
      [0, 0, th, h / 2 - g],
      [0, h / 2 + g, th, h / 2 - g],
      [th + g, h / 2 - th / 2, w - 2 * (th + g), th],
    ];
    strokes.forEach(([a, b, sw, sh], k) => {
      if (DIGITS[+c][k] === "1") out.push(slab(x + a, y + b, sw, sh, d + 0.02, "stencil", { from: d - 0.02 }));
    });
  });
  return out;
}

/** A window w wide and h high in a steel frame on a face d off the wall: lit, dark, or with `n` of its panes gone dark. */
export function windowBand(u: number, y: number, w: number, h: number, d: number, panes: number, lit = true): Prim[] {
  const f = 0.14;
  const out = [
    lit ? lens(u, y, w, h, d + 0.03, WARM) : slab(u, y, w, h, d + 0.02, "iron", { tint: NIGHT }),
    slab(u - f, y - f, w + 2 * f, f, d + 0.12, "modframe"),
    slab(u - f, y + h, w + 2 * f, f, d + 0.12, "modframe"),
  ];
  for (let i = 0; i <= panes; i++) {
    const t = i === 0 || i === panes ? f : 0.08;
    const x = i === 0 ? u - f : i === panes ? u + w : u + (w * i) / panes - t / 2;
    out.push(slab(x, y, t, h, d + 0.09, "modframe"));
  }
  return out;
}

/** A lamp hooded over a door or a sign at (u, y), and the light data/lights.json gets for it. */
type Lamp = { p: P3; color: string; power: number };
function hood(u: number, y: number, d: number, lamps: Lamp[], color = AMBER, power = 1500): Prim[] {
  lamps.push({ p: [u, y - 0.35, 0.85], color, power });
  return [
    slab(u - 0.34, y, 0.68, 0.1, 0.3, "iron", { from: d - 0.02 }),
    slab(u - 0.05, y + 0.1, 0.1, 0.24, d + 0.05, "iron", { from: d - 0.02 }),
    lens(u - 0.28, y - 0.07, 0.56, 0.07, 0.29, color),
  ];
}
/** A ladder from y0 to y1. */
export function ladder(u: number, y0: number, y1: number, d: number): Prim[] {
  const out = [-0.26, 0.2].map((x) => slab(u + x, y0, 0.06, y1 - y0, d + 0.1, "iron", { from: d + 0.04 }));
  for (let y = y0 + 0.3; y < y1 - 0.1; y += 0.42) out.push(slab(u - 0.2, y, 0.4, 0.05, d + 0.09, "iron", { from: d + 0.05 })); // prettier-ignore
  return out;
}
/** A pipe or a conduit along (u, y) points on a face d off the wall, w thick, on clips. */
export function pipe(pts: P2[], d: number, w: number, tint = "#8a929a"): Prim[] {
  const out: Prim[] = [];
  for (let i = 0; i + 1 < pts.length; i++) {
    const [a, b] = [pts[i], pts[i + 1]];
    const u0 = Math.min(a[0], b[0]) - w / 2,
      y0 = Math.min(a[1], b[1]) - w / 2,
      lu = Math.abs(a[0] - b[0]) + w,
      ly = Math.abs(a[1] - b[1]) + w;
    out.push(slab(u0, y0, lu, ly, d + 0.03 + w, "iron", { from: d + 0.03, tint }));
    const n = Math.floor(Math.max(lu, ly) / 2.4);
    for (let k = 1; k <= n; k++) {
      const t = k / (n + 1);
      out.push(slab(a[0] + (b[0] - a[0]) * t - w * 0.8, a[1] + (b[1] - a[1]) * t - w * 0.8, w * 1.6, w * 1.6, d + 0.05 + w, "iron", { from: d })); // prettier-ignore
    }
  }
  return out;
}
/** A straight bar from a to b (u, y), th thick, on a face d off the wall. */
export function bar(a: P2, b: P2, th: number, d: number, skin = "iron", tint?: string): Prim {
  const du = b[0] - a[0],
    dy = b[1] - a[1];
  return {
    t: "box",
    p: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, d + th * 0.3],
    s: [dm.hypot(du, dy), th, th * 0.6],
    tilt: [0, (dm.atan2(dy, du) * 180) / Math.PI],
    mat: Mat.Rail,
    topMat: Mat.Rail,
    skin,
    ...(tint ? { tint } : {}),
  };
}

type Bay = (R: () => number, lamps: Lamp[], i: number) => Prim[];
type Win = { u: number; y?: number; w: number; h?: number; panes?: number; is: "lit" | "dark" | "shut" | "boards" };

/** An orange module on its steel skid, `w` wide about the bay's middle: what stands on it is its own. */
function module(o: {
  n: number;
  w?: number;
  top?: number;
  at?: number;
  door?: [u: number, kind?: number, w?: number, h?: number, tint?: string];
  wins?: Win[];
  /** A newer or older panel let into the wall. */
  patch?: [number, number, number, number, string][];
  stroke?: boolean;
  num?: [number, number];
  more?: (d: number, R: () => number, lamps: Lamp[]) => Prim[];
}): Bay {
  return (R, lamps, i) => {
    const D = 0.16,
      w = o.w ?? 12,
      top = o.top ?? 9,
      c = o.at ?? 0,
      l = c - w / 2,
      r = c + w / 2;
    const k = 3 * (i * 7 + 3);
    const out: Prim[] = [
      // (whole panels, from joint to joint; every module somewhere else in the weather's noise)
      slab(l, 3, w, top - 3, D, "module", { mat: Mat.Prop, tint: ORANGE, pic: [0.79 + k, k + 9 - top, 0.79 + k + w, k + 6] }), // prettier-ignore
      // the skid with its feet on the plinth, the eaves, the corner posts
      slab(l - 0.15, 2.74, w + 0.3, 0.26, 0.3, "modframe"),
      slab(l - 0.15, top, w + 0.3, 0.2, 0.3, "modframe"),
      slab(l - 0.12, 3, 0.24, top - 3, 0.24, "modframe"),
      slab(r - 0.12, 3, 0.24, top - 3, 0.24, "modframe"),
    ];
    for (let u = l + 0.8; u < r; u += (w - 1.6) / 3 - 0.001)
      out.push(slab(u - 0.16, 1.3, 0.32, 1.44, 0.26, "modframe"));
    if (o.door) {
      const [u, kind = FIT.door, dw = 1.35, dh = 2.45, tint] = o.door;
      out.push(fit(kind, u - dw / 2, 3.02, dw, dh, D + 0.09, tint));
      out.push(...hood(u, 3.02 + dh + 0.32, D, lamps));
    }
    for (const q of o.wins ?? []) {
      const y = q.y ?? 5.3,
        h = q.h ?? 1.4;
      if (q.is === "shut" || q.is === "boards") {
        const n = Math.max(1, Math.round(q.w / 1.6));
        for (let j = 0; j < n; j++)
          out.push(
            fit(q.is === "shut" ? FIT.shutter : FIT.boarded, q.u + (q.w * j) / n, y, q.w / n - 0.06, h, D + 0.1),
          );
      } else {
        out.push(...windowBand(q.u, y, q.w, h, D, q.panes ?? Math.max(2, Math.round(q.w / 1.2)), q.is === "lit"));
        if (q.is === "lit") lamps.push({ p: [q.u + q.w / 2, y + 0.3, 1.6], color: WARM, power: 640 * q.w });
      }
      out.push(
        ...heap(q.u - 0.1, q.u + q.w + 0.1, y + (q.is === "lit" || q.is === "dark" ? 0 : h), 0.14, 0.13, R, D + 0.08),
      );
    }
    for (const [u, y, pw, ph, tint] of o.patch ?? []) out.push(slab(u, y, pw, ph, D + 0.03, "iron", { tint }));
    if (o.num)
      out.push(...(o.stroke ? stencil(o.n, o.num[0], o.num[1], 1.35, D) : plates(o.n, o.num[0], o.num[1], 1.2, D)));
    out.push(...(o.more?.(D, R, lamps) ?? []));
    // the snow on the roof, along the skid, and what hangs from both
    out.push(...heap(l - 0.1, r + 0.1, top + 0.2, 0.42, 0.52, R, 0.09), ...heap(l, r, 3, 0.15, 0.2, R, 0.22));
    out.push(...icicleRun(l + 0.1, 0.27, r - 0.1, 0.27, top, R, { len: 1.1, gap: 0.42, fill: 0.36 }));
    out.push(...icicleRun(l + 0.2, 0.27, r - 0.2, 0.27, 2.74, R, { len: 0.55, gap: 0.4, fill: 0.22 }));
    return out;
  };
}

/** The first expedition's hut: tarred boards, a felt roof, small windows, a stovepipe. */
const hut =
  (o: { w: number; at?: number; sign: number; lit: boolean; door: number; skis: number }): Bay =>
  (R, lamps, i) => {
    const D = 0.14,
      c = o.at ?? 0,
      l = c - o.w / 2,
      r = c + o.w / 2;
    const out: Prim[] = [slab(l, 2.9, o.w, 4.9, D, "hut", { pic: [i * 13, 0, i * 13 + o.w, 4.9] })];
    out.push(slab(l - 0.2, 2.6, o.w + 0.4, 0.3, 0.28, "timber"), slab(l - 0.35, 7.8, o.w + 0.7, 0.22, 0.3, "timber"));
    for (const u of [l, c - 0.1, r - 0.2]) out.push(slab(u, 2.9, 0.2, 4.9, D + 0.07, "timber"));
    const u = c + o.door;
    out.push(fit(FIT.door, u - 0.7, 2.95, 1.4, 2.5, D + 0.09, "#b89468"));
    out.push(...hood(u, 5.85, D, lamps, WARM, 1300));
    for (const x of [l + 1.2, r - 2.8]) {
      if (Math.abs(x + 0.8 - u) < 1.7 || Math.abs(x + 0.8 - c - o.skis - 1.15) < 2.1) continue;
      out.push(...windowBand(x, 4.9, 1.6, 1.2, D, 2, o.lit));
      if (o.lit) lamps.push({ p: [x + 0.8, 5.2, 1.5], color: WARM, power: 1000 });
    }
    out.push(fit(FIT.tools, c + o.skis, 3.7, 2.3, 2.3, D + 0.08), sign(o.sign, c + o.skis + 0.3, 6.3, 1.2, D));
    out.push(...heap(l - 0.3, r + 0.3, 8.02, 0.44, 0.75, R, 0.08), ...heap(l, r, 2.9, 0.2, 0.35, R, 0.2));
    out.push({
      t: "cyl",
      p: [r - 2.2, 8, -0.1],
      r: 0.2,
      h: 2.4,
      seg: 8,
      mat: Mat.Rail,
      skin: "iron",
      tint: "#50504e",
    });
    out.push({ t: "cyl", p: [r - 2.2, 13.4, -0.1], r: 0.34, h: 0.12, seg: 8, mat: Mat.Rail, skin: "iron", tint: "#40403e" }); // prettier-ignore
    out.push(...icicleRun(l, 0.27, r, 0.27, 7.8, R, { len: 1.5, gap: 0.36, fill: 0.5 }));
    return out;
  };

/** Stores: containers set into the wall, lengthwise (0) or their doors out (1), two high; a colour each. */
const stores =
  (
    rows: [u: number, level: number, ends: number, tint: string][],
    more?: (R: () => number, lamps: Lamp[]) => Prim[],
  ): Bay =>
  (R, lamps, i) => {
    const out: Prim[] = [];
    rows.forEach(([u, level, ends, tint], j) => {
      const w = ends ? 2.45 : 12.2,
        y = 2.9 + level * 2.68,
        D = 0.2 + (j % 2) * 0.03;
      if (ends) out.push(fit(FIT.cargo, u, y, w, 2.6, D, tint));
      else {
        out.push(slab(u, y, w, 2.6, D, "box", { tint, pic: [(i + j) * 3.7, 0, (i + j) * 3.7 + w, 2.6] }));
        out.push(slab(u, y, w, 0.16, D + 0.06, "modframe"), slab(u, y + 2.44, w, 0.16, D + 0.06, "modframe"));
        for (const e of [u, u + w - 0.18]) out.push(slab(e, y, 0.18, 2.6, D + 0.07, "modframe"));
      }
      const roofed = rows.some(([v, l, e]) => l === level + 1 && v < u + w - 0.5 && v + (e ? 2.45 : 12.2) > u + 0.5);
      if (!roofed) {
        out.push(...heap(u, u + w, y + 2.6, 0.36, 0.42, R, 0.06));
        out.push(...icicleRun(u + 0.1, D + 0.06, u + w - 0.1, D + 0.06, y + 2.5, R, { len: 0.9, gap: 0.4, fill: 0.3 }));
      }
    });
    out.push(slab(-6.4, 2.66, 12.8, 0.24, 0.29, "timber"), ...(more?.(R, lamps) ?? []));
    return out;
  };

/** The power house: grey plate, louvres and fans, soot over them, a stack each, pipes to the next bay. */
const power =
  (o: { n: number; fans: [number, number, number][]; sign: number; stacks: number[]; tint: string }): Bay =>
  (R, lamps) => {
    const D = 0.17;
    const out: Prim[] = [slab(-6.2, 2.9, 12.4, 5.7, D, "iron", { tint: o.tint })];
    for (const u of [-6.2, -2.1, 2, 6.02]) out.push(slab(u, 2.9, 0.18, 5.7, D + 0.08, "modframe"));
    out.push(slab(-6.4, 8.6, 12.8, 0.24, 0.3, "modframe"), slab(-6.3, 2.62, 12.6, 0.28, 0.3, "modframe"));
    for (const [kind, u, y] of o.fans) out.push(fit(kind, u, y, 2.3, 2.3, D + 0.1));
    // (every stack smokes its own streak down the plate)
    for (const u of o.stacks) {
      out.push(slab(u - 0.5, 7.0, 1, 1.6, D + 0.02, "iron", { tint: "#3c3a38" }));
      out.push({ t: "cyl", p: [u, 8.7, -0.1], r: 0.24, h: 4.6, seg: 8, mat: Mat.Rail, skin: "iron", tint: "#57524c" });
      out.push({
        t: "cyl",
        p: [u, 13.3, -0.1],
        r: 0.36,
        h: 0.14,
        seg: 8,
        mat: Mat.Rail,
        skin: "iron",
        tint: "#35332f",
      });
    }
    out.push(...plates(o.n, 4.0, 6.9, 1.1, D), sign(o.sign, 2.5, 6.9, 1.15, D), sign(SIGN.volts, -5.7, 6.9, 1.15, D));
    for (let k = 0; k < 4; k++) out.push(sign(SIGN.hazard, -6.2 + k * 0.72 + 4.2 * 2.42, 2.95, 0.7, D + 0.01, 0.4));
    out.push(...pipe([[-7.2, 4.1], [-5.6, 4.1], [-5.6, 3.3], [1.4, 3.3], [1.4, 4.6], [7.2, 4.6]], D, 0.1, "#b06a3a")); // prettier-ignore
    out.push(...hood(3.6, 6.4, D, lamps, AMBER, 1700), ...heap(-6.3, 6.3, 8.84, 0.42, 0.4, R, 0.09));
    return out;
  };

/** Blocks of cut snow, laid up against the steel, the top course broken and blown over. */
const snowWall =
  (steps: number[], more?: (R: () => number, lamps: Lamp[]) => Prim[]): Bay =>
  (R, lamps, i) => {
    const out: Prim[] = [];
    const w = 13.8 / steps.length;
    steps.forEach((h, k) => {
      const u = -6.9 + k * w;
      out.push(slab(u, 1.3, w, h, 0.24 + (k % 2) * 0.03, "bricks", { pic: [i * 7 + u, -h, i * 7 + u + w, 0] }));
      out.push(...heap(u, u + w, 1.3 + h, 0.4, 0.5, R, 0.06));
    });
    return [...out, ...(more?.(R, lamps) ?? [])];
  };

/** A bay left bare: girts, and what keeps it standing. */
const bare =
  (o: {
    brace?: "x" | "k" | "one" | "shore";
    girts?: number[];
    more?: (R: () => number, lamps: Lamp[], i: number) => Prim[];
  }): Bay =>
  (R, lamps, i) => {
    const out: Prim[] = [];
    for (const y of o.girts ?? [5.2]) out.push(slab(-7, y, 14, 0.24, 0.14, "modframe"));
    const [l, r, lo, hi] = [-6.8, 6.8, 2.8, 9.2];
    if (o.brace === "x") out.push(bar([l, lo], [r, hi], 0.2, 0.05), bar([l, hi], [r, lo], 0.2, 0.17));
    if (o.brace === "one") out.push(bar([l, hi], [r, lo], 0.22, 0.12));
    if (o.brace === "k") out.push(bar([l, lo], [0, hi], 0.2, 0.12), bar([r, lo], [0, hi], 0.2, 0.12));
    // (raking timbers, wedged against a rail where the wind has had it leaning)
    if (o.brace === "shore")
      for (const u of [-4.6, -1.4, 1.9, 4.9])
        out.push(slab(u, 2.75, 0.34, 5.6 + 0.6 * R(), 0.24, "timber"), slab(u - 0.5, 2.7, 1.3, 0.2, 0.28, "timber"));
    return [...out, ...(o.more?.(R, lamps, i) ?? [])];
  };
/** Sheets that blew off, replaced by whatever there was. */
const sheets = (list: [number, number, number, number, string, string?][]): Prim[] =>
  list.map(([u, y, w, h, skin, tint], k) =>
    slab(u, y, w, h, 0.05 + (k % 3) * 0.015, skin, { ...(tint ? { tint } : {}), pic: [u * 1.7, 0, u * 1.7 + w, h] }),
  );

const GREEN = "#9db89a",
  BLUE = "#7fa6d8",
  RUST = "#d88a68",
  SAND = "#d8c8a0",
  GREY = "#c4c8cc";

/** Along the north wall, from the west (x -105, every 15 m; seen from the arena the west is on the left ... the bays are
 * written as seen, u to the viewer's right). The last is behind the quarter-pipe. */
const NORTH: (Bay | null)[] = [
  bare({ brace: "x", girts: [4.3, 7.4] }),
  module({ n: 1, door: [-4.4], wins: [{ u: -2.4, w: 5, is: "lit" }], num: [-5.5, 7.2], stroke: true, more: (d) => [fit(FIT.louvre, 3.8, 5, 1.7, 1.9, d + 0.08), sign(SIGN.mess, -2.4, 7.3, 1.1, d)] }), // prettier-ignore
  module({ n: 2, w: 10.5, at: 0.6, top: 8.4, door: [4.4], wins: [{ u: -3.8, w: 3.2, is: "shut" }, { u: 0.4, w: 2.2, is: "lit", panes: 2 }], num: [-3.8, 7.1], more: (d) => [...ladder(-5.9, 2.8, 9.6, d - 0.1), sign(SIGN.papers, 2.9, 3.9, 0.7, d)] }), // prettier-ignore
  power({ n: 3, fans: [[FIT.louvre, -5.4, 4.2], [FIT.fan, -1.2, 4.3], [FIT.valves, 2.9, 3.9]], sign: SIGN.power, stacks: [-4.2, 0], tint: "#d8dcd6" }), // prettier-ignore
  module({ n: 4, door: [0.2], wins: [{ u: -5.2, w: 3.4, is: "dark" }, { u: 2, w: 3.4, is: "lit" }], patch: [[-5.4, 7.3, 2.6, 1.5, "#e8b48c"]], num: [2.4, 7.3], stroke: true, more: (d) => pipe([[5.4, 3], [5.4, 8.8], [7.4, 8.8]], d, 0.1) }), // prettier-ignore
  hut({ w: 9.6, at: -0.8, sign: SIGN.station, lit: true, door: 0.6, skis: -4 }),
  module({ n: 5, w: 13, door: [-2.2, FIT.roller, 5.2, 4.6], num: [3.4, 7.2], wins: [{ u: 1.9, w: 1.5, y: 4.2, h: 1.1, is: "lit", panes: 1 }], more: (d) => [slab(-5.1, 3, 0.3, 4.6, d + 0.1, "signs", { pic: [0.34, 0.68, 0.36, 0.82] }), sign(SIGN.crew, 4.4, 4.3, 1.1, d)] }), // prettier-ignore
  snowWall([4.6, 5.1, 3.9, 4.4, 3.2], () => [
    sign(SIGN.avalanche, -0.6, 7, 1.4, 0.02),
    slab(0.05, 5, 0.1, 2, 0.05, "timber"),
  ]),
  module({ n: 6, w: 10.5, at: -1, door: [-5.2], wins: [{ u: -3.6, w: 4.6, is: "boards" }], patch: [[1.6, 3.1, 2.4, 2.3, "#b8bcc0"], [-6, 6.9, 1.7, 1.9, "#e0a070"]], num: [1.9, 7], more: (d) => ladder(5.2, 2.8, 9.8, d - 0.12) }), // prettier-ignore
  stores([[-6.3, 0, 0, GREEN], [-6.3, 1, 1, "#ffffff"], [-3.7, 1, 1, SAND], [0.6, 1, 1, RUST]], () => [sign(SIGN.stores, 3.9, 4, 1.3, 0.25), sign(3, 5.3, 4, 0.6, 0.25, 0.9)]), // prettier-ignore
  module({ n: 7, top: 8.7, door: [4.7], wins: [{ u: -5, w: 7.4, is: "lit", panes: 6 }], num: [-5, 7.1], more: (d) => [sign(SIGN.lab, -2.7, 7.1, 1.15, d), sign(SIGN.cold, 2.9, 3.6, 0.9, d)] }), // prettier-ignore
  module({ n: 8, w: 12, door: [-0.6, FIT.cargo, 2.6, 2.7, "#c8d0d8"], wins: [{ u: 2.2, w: 2.8, is: "shut" }], patch: [[-5.7, 3.1, 2.9, 1.7, "#a8b0b4"]], num: [-5.2, 6.9], stroke: true, more: (d) => [fit(FIT.fan, -4.9, 4.9, 1.7, 1.7, d + 0.1), ...pipe([[-7.4, 9.3], [-6.4, 9.3], [-6.4, 3.4]], 0.05, 0.12, "#b06a3a")] }), // prettier-ignore
  stores([[-6.3, 0, 1, BLUE], [-3.75, 0, 1, GREY], [-1.2, 0, 1, RUST], [2.4, 0, 1, GREEN], [-6.1, 1, 0, RUST]], () => [sign(SIGN.drill, 5.3, 4.4, 1.2, 0.05)]), // prettier-ignore
  module({ n: 9, door: [-4.6], wins: [{ u: -2.6, w: 3.2, is: "dark" }, { u: 1.6, w: 3.6, is: "dark" }], num: [-0.2, 7.2], more: (d) => [slab(-6, 7.2, 1.5, 1.8, d + 0.03, "iron", { tint: "#e8b890" })] }), // prettier-ignore
  null,
];
/** Along the south wall, from the west as seen: x 105 first (its left is the east). The tower's ramp hides 15 to 45. */
const SOUTH: (Bay | null)[] = [
  bare({ brace: "k", girts: [4.6], more: () => sheets([[1.5, 5, 3.6, 3.9, "box", RUST], [-5.6, 2.9, 2.1, 1.6, "hut"]]) }), // prettier-ignore
  module({ n: 10, w: 10.5, at: 0.8, door: [-3.3], wins: [{ u: -1.6, w: 4.8, is: "lit" }], num: [3.4, 7.2], stroke: true, more: (d) => [sign(SIGN.aid, -2, 7.3, 1.1, d), fit(FIT.valves, 4.1, 3.7, 1.6, 1.6, d + 0.08)] }), // prettier-ignore
  power({ n: 11, fans: [[FIT.fan, -5.4, 4.2], [FIT.fan, -1.2, 4.2], [FIT.louvre, 2.9, 4.1]], sign: SIGN.fuel, stacks: [-4.3, 0, 4.1], tint: "#b8c4c0" }), // prettier-ignore
  module({ n: 12, top: 8.5, door: [3.9, FIT.door, 1.35, 2.45, "#e09880"], wins: [{ u: -5, w: 3.2, is: "shut" }, { u: -1.2, w: 3.2, is: "lit" }], num: [-5, 7], patch: [[4.9, 6.2, 1, 2.2, "#b8bcc0"]] }), // prettier-ignore
  null,
  null,
  null,
  null,
  bare({ brace: "x", girts: [5.9], more: (_R, lamps) => [sign(SIGN.jumpL, -5.2, 3.2, 1.8, 0.16), ...hood(-4.3, 5.4, 0.1, lamps)] }), // prettier-ignore
  module({ n: 13, w: 13, door: [2.8, FIT.roller, 5, 4.4, "#c0c8cc"], wins: [{ u: -5.5, w: 4.2, is: "lit" }], num: [-5.5, 7.2], more: (d) => [sign(SIGN.hazard, 5.4, 3.1, 0.6, d), fit(FIT.tools, -1.1, 3.4, 1.4, 1.6, d + 0.05)] }), // prettier-ignore
  hut({ w: 11.4, at: 0.4, sign: SIGN.days, lit: false, door: -1.8, skis: 2.4 }),
  module({ n: 14, door: [-4.9], wins: [{ u: -3, w: 2.4, is: "lit", panes: 2 }, { u: 0.4, w: 2.4, is: "boards" }], num: [3.6, 7.2], stroke: true, patch: [[3.3, 3.1, 2.5, 2.6, "#e8b48c"]], more: (d) => pipe([[-6.6, 8.6], [2.9, 8.6], [2.9, 3]], d, 0.08) }), // prettier-ignore
  stores([[-5.9, 0, 0, RUST], [-5.9, 1, 1, GREY], [-3.3, 1, 1, "#ffffff"], [-0.7, 1, 1, BLUE], [3.7, 1, 1, SAND]], (_R, lamps) => [sign(SIGN.fire, -5.2, 3.7, 1.2, 0.25), ...hood(-4.6, 5.3, 0.22, lamps, RED, 900)]), // prettier-ignore
  module({ n: 15, w: 11, top: 8.8, door: [0], wins: [{ u: -4.9, w: 3.6, is: "lit" }, { u: 1.4, w: 3.4, is: "dark" }], num: [-0.8, 7.2], more: (d) => ladder(6.3, 2.8, 9.8, d - 0.12) }), // prettier-ignore
  bare({ brace: "one", girts: [4.3, 7.4], more: () => sheets([[-6.4, 2.9, 3, 1.4, "timber"], [2.2, 7.6, 3.6, 1.5, "box", GREEN]]) }), // prettier-ignore
];
/** Something that stands on the wall's top, seen from all sides: from z0 to z1 (0 is the wall's face, behind it is below). */
const upon = (u: number, y: number, w: number, h: number, z0: number, z1: number, skin: string, o: Look = {}): Prim =>
  ({ ...slab(u, y, w, h, z1, skin, { from: z0, ...o }), flush: false }) as Prim;
/** A bay clad anew over the old steel, from u to u + w. */
const clad = (skin: string, tint?: string, u = -7.1, w = 14.2, y = 2.7, h = 7.2): Prim =>
  slab(u, y, w, h, 0.05, skin, { ...(tint ? { tint } : {}), pic: [u * 2.3, 0, u * 2.3 + w, h] });
/** The wall built up higher here: sheet on a frame, a cap, snow on it, stays behind. */
function raised(h: number, skin: string, R: () => number, tint?: string, u = -7.4, w = 14.8): Prim[] {
  const y = 10.3;
  return [
    upon(u, y, w, h, -0.5, 0.02, skin, { ...(tint ? { tint } : {}), pic: [u * 1.9, 0, u * 1.9 + w, h] }),
    upon(u - 0.15, y + h, w + 0.3, 0.24, -0.75, 0.2, "modframe"),
    ...[u, u + w / 2 - 0.15, u + w - 0.3].map((x) => upon(x, y, 0.3, h, 0, 0.16, "modframe")),
    ...snowline(u, u + w, () => y + h + 0.24, -0.75, 0.2, 0.7, R, true),
    ...icicleRun(u, 0.2, u + w, 0.2, y + h, R, { len: 1.3, gap: 0.4, fill: 0.4 }),
  ];
}
/** Containers stood on the wall's top: u, level, across (their doors out) or along, colour. */
function perched(rows: [u: number, level: number, ends: boolean, tint: string][], R: () => number): Prim[] {
  return rows.flatMap(([u, l, ends, tint], j) => {
    const w = ends ? 2.45 : 9,
      y = 10.4 + l * 2.62,
      z = -0.25 - (j % 3) * 0.2;
    return [
      upon(u, y, w, 2.6, z - (ends ? 3.6 : 2.45), z, "box", { tint, pic: [j * 3.1, 0, j * 3.1 + w, 2.6] }),
      ...(ends ? [fitOn(FIT.cargo, u, y, w, 2.6, z + 0.04, tint)] : []),
      ...(rows.some((q) => q[1] === l + 1 && q[0] < u + w && q[0] + (q[2] ? 2.45 : 9) > u) ? [] : snowline(u, u + w, () => y + 2.6, z - 2.3, z, 0.6, R, true)), // prettier-ignore
    ];
  });
}
const fitOn = (k: number, u: number, y: number, w: number, h: number, z: number, tint?: string): Prim =>
  slab(u, y, w, h, z, "fit", { from: z - 0.06, pic: cell(k, 3), ...(tint ? { tint } : {}) });
/** Snow blown up against the wall, over whatever is there: its height along the bay. */
function buried(u0: number, u1: number, top: (t: number) => number, R: () => number): Prim[] {
  const n = 14;
  const hs = Array.from({ length: n + 1 }, (_, i) => Math.max(0.1, top(i / n) + (R() - 0.5) * 0.35 * (i % n ? 1 : 0)));
  const row = (k: number, z: number) => hs.map((h, i): P3 => [u0 + ((u1 - u0) * i) / n, 1.15 + h * k, z]);
  return [{ t: "patch", p: [0, 0, 0], rows: [row(1, -0.04), row(0.9, 0.12), row(0.5, 0.24), row(0, 0.29)], mat: Mat.Trim, skin: "drift" }]; // prettier-ignore
}
/** The yard's gate: two leaves of plate on a rail, braced, w wide and h high. */
function gate(w: number, h: number, tint: string, R: () => number, lamps: Lamp[]): Prim[] {
  const out: Prim[] = [slab(-w / 2 - 0.5, 1.2, 0.5, h + 0.7, 0.29, "girder", { pic: [0.24, 0, 0.94, h] }), slab(w / 2, 1.2, 0.5, h + 0.7, 0.29, "girder", { pic: [0.24, 0, 0.94, h] })]; // prettier-ignore
  out.push(slab(-w / 2 - 1.6, 1.2 + h, w + 3.2, 0.6, 0.3, "girder", { pic: [0, 0.3, w + 3.2, 0.9] }));
  for (const s of [0, 1]) {
    const u = -w / 2 + (s * w) / 2,
      l = w / 2 - 0.06;
    out.push(slab(u, 1.25, l, h - 0.1, 0.1 + s * 0.05, "iron", { tint }));
    for (const y of [1.3, 1.2 + h / 2, 0.95 + h]) out.push(slab(u, y, l, 0.22, 0.2 + s * 0.05, "modframe"));
    for (const x of [u, u + l - 0.22]) out.push(slab(x, 1.25, 0.22, h - 0.1, 0.2 + s * 0.05, "modframe"));
    out.push(bar([u + 0.2, 1.4 + (s ? h / 2 : 0)], [u + l - 0.2, 1.2 + (s ? h : h / 2)], 0.16, 0.12 + s * 0.05));
    out.push(sign(SIGN.crash, u + 0.4, 1.7, 0.8, 0.22, 0.8), sign(SIGN.crash, u + 1.2, 1.7, 0.8, 0.22, 0.8));
  }
  out.push(sign(SIGN.station, -1.1, 1.4 + h * 0.52, 2.2, 0.24), fit(FIT.door, w / 2 - 1.9, 1.4, 1.2, 2.2, 0.27));
  out.push(...hood(-w / 2 - 0.25, h + 2.5, 0.05, lamps), ...hood(w / 2 + 0.25, h + 2.5, 0.05, lamps));
  return [...out, ...snowline(-w / 2 - 1.6, w / 2 + 1.6, () => 1.8 + h, 0, 0.3, 0.4, R)];
}
/** A lean-to against the wall: boards under a roof that falls from (u0, y0) to (u1, y1). */
function leanTo(u0: number, y0: number, u1: number, y1: number, R: () => number, lamps: Lamp[]): Prim[] {
  const n = 9,
    w = (u1 - u0) / n,
    out: Prim[] = [];
  const y = (u: number) => y0 + ((y1 - y0) * (u - u0)) / (u1 - u0);
  for (let i = 0; i < n; i++) {
    const u = u0 + i * w,
      h = Math.max(y(u), y(u + w)) - 1.2;
    out.push(slab(u, 1.2, w, h, 0.13, "hut", { pic: [u, 0, u + w, h] }));
  }
  // (over the boards' stepped heads the roof's edge, thick enough to hide them)
  out.push(bar([u0 - 0.3, y(u0 - 0.3) + 0.05], [u1 + 0.3, y(u1 + 0.3) + 0.05], 0.42, 0.14, "timber"));
  out.push(...snowline(u0 - 0.3, u1 + 0.3, (u) => y(u) + 0.24, -0.02, 0.28, 0.5, R));
  const m = u0 + (u1 - u0) * 0.42;
  out.push(fit(FIT.door, m, 1.4, 1.25, 2.3, 0.2, "#b89468"), ...windowBand(u0 + 1, 2.9, 1.7, 1.1, 0.13, 2));
  lamps.push({ p: [u0 + 1.8, 3.2, 1.5], color: WARM, power: 1100 });
  return [...out, ...hood(m + 0.62, 4.1, 0.12, lamps), fit(FIT.tools, m + 1.8, 1.8, 1.5, 1.5, 0.18)];
}
/** A lookout on the wall's top: a boarded cabin on posts, lit, under a felt roof. */
function lookout(u: number, y: number, R: () => number, lamps: Lamp[]): Prim[] {
  const out: Prim[] = [upon(u, y, 4.6, 3, -3.6, -0.1, "hut", { pic: [3, 0, 7.6, 3] })];
  if (y > 10.6) for (const x of [u, u + 4.3]) out.push(upon(x, 10.3, 0.3, y - 10.3, -0.5, -0.2, "timber"));
  if (y > 10.6) out.push(bar([u + 0.2, 10.5], [u + 4.4, y], 0.18, -0.35, "timber"));
  out.push(...xf(windowBand(u + 0.6, y + 1.1, 3.4, 1.1, 0, 3), 0, 0, -0.1, 0));
  out.push(upon(u - 0.5, y + 3, 5.6, 0.22, -4.1, 0.25, "timber"), ...snowline(u - 0.5, u + 5.1, () => y + 3.22, -4, 0.25, 0.75, R, true)); // prettier-ignore
  lamps.push({ p: [u + 2.3, y + 1.6, 1.4], color: WARM, power: 1500 });
  return [...out, ...icicleRun(u - 0.4, 0.22, u + 5, 0.22, y + 3, R, { len: 0.9, gap: 0.36, fill: 0.5 })];
}
/** A water tank on a stand on the wall's top. */
const tank = (u: number, r: number, h: number, tint: string): Prim[] => [
  ...[-1, 1].flatMap((s) => [upon(u + s * r * 0.7 - 0.12, 10.3, 0.24, 1.6, -r * 1.6, -r * 1.6 + 0.24, "modframe"), upon(u + s * r * 0.7 - 0.12, 10.3, 0.24, 1.6, -0.6, -0.36, "modframe")]), // prettier-ignore
  { t: "cyl", p: [u, 11.8, -r - 0.15], r, h, seg: 16, mat: Mat.Rail, skin: "iron", tint },
  ...[0.6, h - 0.5].map((y): Prim => ({ t: "cyl", p: [u, 11.8 + y, -r - 0.15], r: r + 0.05, h: 0.14, seg: 16, mat: Mat.Rail, skin: "modframe" })), // prettier-ignore
  { t: "lathe", p: [u, 11.8 + h, -r - 0.15], prof: [[r + 0.1, 0], [r * 0.7, 0.42], [0.02, 0.6]], seg: 16, mat: Mat.Trim, skin: "drift" }, // prettier-ignore
];

/** The west wall, from its north end (z 73.3, every 14.67 m) as seen, and the east one from the south. No two bays clad or
 * topped the same: the wall's top rises and falls with them. */
const WEST: (Bay | null)[] = [
  bare({ girts: [6], more: (R) => [clad("sheet", undefined, -7.1, 6.2), ...buried(-7.2, 7.2, (t) => 4.6 - 3.8 * t, R)] }), // prettier-ignore
  (R, lamps) => [clad("box", RUST), ...raised(2.6, "ochre", R), slab(-7, 6.1, 14, 0.24, 0.14, "modframe"), sign(SIGN.stores, -5.4, 6.9, 1.9, 0.06), ...plates(18, 3.6, 6.9, 1.5, 0.05), fit(FIT.cargo, -1.8, 2.9, 3.4, 3, 0.16, "#c8b8a8"), ...hood(0, 6.7, 0.05, lamps)], // prettier-ignore
  (R, lamps) => leanTo(-6.6, 7.6, 3.6, 4.1, R, lamps).concat(sheets([[4, 2.9, 2.8, 5.6, "sheet"]]), lookout(1.2, 11.6, R, lamps)), // prettier-ignore
  bare({ girts: [8.1], more: (R) => [...perched([[-6.6, 0, false, BLUE], [2.6, 0, true, SAND], [-4.4, 1, true, GREY], [-1.4, 1, true, RUST]], R), ...sheets([[-6.6, 5.4, 4.4, 2.6, "hut"], [2.6, 3, 4, 2.2, "hut"]])] }), // prettier-ignore
  stores([[-6.2, 0, 0, SAND], [-1.6, 1, 1, RUST], [0.95, 1, 1, GREEN]], (_R, lamps) => [sign(SIGN.stores, -4, 6.4, 1.6, 0.03), ...hood(-3.2, 8.5, 0.05, lamps)]), // prettier-ignore
  (R, lamps) => [...gate(9.4, 6.6, "#b8c8b4", R, lamps), ...raised(3.2, "sheet", R, undefined, -5.6, 11.2)],
  bare({ girts: [5.2], more: (R) => [...pipe([[-7.3, 7.9], [-2, 7.9], [-2, 6.4], [7.3, 6.4]], 0.05, 0.2, "#c8b48c"), ...pipe([[-7.3, 7.4], [-2.5, 7.4], [-2.5, 5.9], [7.3, 5.9]], 0.05, 0.12, "#b06a3a"), fit(FIT.valves, 1.2, 2.95, 2, 2, 0.16), ...tank(-3.4, 1.9, 3.4, "#c89880"), ...tank(1.6, 1.5, 2.6, "#a8b4b8"), ...buried(2, 7.2, (t) => 0.3 + 3.2 * t * t, R)] }), // prettier-ignore
  module({ n: 16, w: 9, at: -1.2, top: 7.8, door: [1.6], wins: [{ u: -4.8, w: 4.6, is: "lit" }], num: [-5.2, 6.8], more: (d) => [sign(SIGN.crew, 0, 3.7, 0.7, d)] }), // prettier-ignore
  (R) => [clad("hut"), slab(-7.1, 6.2, 14.2, 0.26, 0.12, "timber"), ...[-6.9, -2.4, 2.2, 6.6].map((u) => slab(u, 2.7, 0.28, 7.2, 0.14, "timber")), ...raised(1.6, "hut", R, undefined, -7.4, 8.2), fit(FIT.boarded, 3.3, 5, 2.2, 1.7, 0.12), fit(FIT.boarded, -1.6, 5, 2.2, 1.7, 0.12)], // prettier-ignore
  snowWall([4.9, 4.1, 4.6, 3.1, 2.4]),
  bare({ brace: "x", girts: [4.3, 7.4], more: (R) => [clad("box", GREEN), sign(SIGN.ice, 4.6, 5, 1.5, 0.16), ...perched([[-5.6, 0, false, GREEN]], R)] }), // prettier-ignore
];
const EAST: (Bay | null)[] = [
  bare({ girts: [4.4, 7.7], more: (R) => [clad("ochre"), sign(SIGN.cold, -5, 5.2, 1.7, 0.16), ...buried(-7.2, 6, (t) => 3.6 * (1 - t) + 0.4, R)] }), // prettier-ignore
  (R, lamps) => [...snowWall([2.6, 3.6, 4.4, 5, 4.2])(R, lamps, 3), ...lookout(-4.8, 10.6, R, lamps)],
  bare({ brace: "one", girts: [6.1], more: (R, lamps) => [...sheets([[-6.3, 2.9, 3.4, 3.1, "hut"], [0.4, 6.4, 3, 2.8, "box", SAND]]), sign(SIGN.icicles, 3.8, 3.4, 1.4, 0.03), ...hood(4.5, 5.4, 0.05, lamps), ...raised(1.4, "sheet", R, undefined, 0.4, 7)] }), // prettier-ignore
  stores([[-6.3, 0, 1, GREY], [-3.7, 0, 1, BLUE], [-6.3, 1, 1, RUST], [0.2, 0, 1, GREEN], [2.8, 0, 1, SAND], [0.2, 1, 1, SAND]], (R) => perched([[-6.4, 0, true, RUST], [-3.7, 0, true, GREEN], [-0.9, 0, false, GREY], [-6.4, 1, true, BLUE]], R)), // prettier-ignore
  (R, lamps) => [
    ...gate(8.2, 6, "#d8a890", R, lamps),
    sign(SIGN.riverL, 5.3, 5, 1.6, 0.03),
    ...ladder(-6.2, 1.4, 10, 0.04),
  ],
  (R) => [clad("iron", "#a8b4b8"), ...[-7, -3.6, -0.1, 3.4, 6.8].map((u) => slab(u, 2.7, 0.2, 7.2, 0.13, "modframe")), fit(FIT.fan, -2.9, 4.6, 2.2, 2.2, 0.14), fit(FIT.louvre, 0.7, 4.6, 2.2, 2.2, 0.14), ...tank(-3.6, 2.1, 4, "#a4acb0"), ...raised(2, "iron", R, "#a8b4b8", 0, 7.4)], // prettier-ignore
  bare({ girts: [], more: (R, lamps) => [...leanTo(-4, 7.8, 5.6, 4.2, R, lamps), ...buried(-7.2, -4, (t) => 3.4 - 1.6 * t, R)] }), // prettier-ignore
  module({ n: 17, w: 9, at: 1, top: 8, door: [-2.4], wins: [{ u: -0.8, w: 2.2, is: "lit", panes: 2 }, { u: 2.2, w: 2.6, is: "shut" }], num: [2.4, 6.8] }), // prettier-ignore
  bare({ girts: [5.2], more: (R) => [clad("box", RUST, -7.1, 7.6), sign(SIGN.avalanche, 2.4, 5.8, 1.7, 0.03), sign(SIGN.jumpL, -4.4, 5.8, 1.7, 0.16), ...raised(2.2, "box", R, SAND, -6, 8)] }), // prettier-ignore
  null,
  null,
];

/** Crash boards, where a lane meets the wall head-on: by wall (north, south, west, east) and bay as built, the boards one by
 * one: from (u), length, lift, tilt (degrees). The rest of the plinth is bare, under banked snow. */
const BOARDS: Record<string, [u: number, w: number, y: number, tilt: number][]> = {
  "0.4": [[-6.6, 2.9, 0, 0], [-3.5, 2.4, 0.03, -1.2], [0.9, 3.1, -0.05, 0]], // prettier-ignore
  "0.9": [[-2.2, 2.6, 0, 0.8], [0.7, 3, -0.02, 0], [4, 2.2, -0.22, -5]], // prettier-ignore
  "1.4": [[-6.4, 3, 0, 0], [-3.1, 2.5, -0.04, 1], [2, 2.8, 0, 0]], // prettier-ignore
  "1.12": [[-5.8, 2.3, -0.2, 6], [-3, 3, 0, 0], [0.3, 2.6, 0.02, -0.8]], // prettier-ignore
  "2.4": [[-1.6, 3, 0, 0], [1.7, 2.6, 0.02, 1.2]], // prettier-ignore
  "2.6": [[-6.8, 2.6, -0.03, 0], [-3.9, 2.4, -0.2, -4]], // prettier-ignore
  "3.2": [[-3.4, 2.8, 0, 0], [-0.3, 2.3, 0.02, 1.4], [3.9, 2.7, -0.04, 0]], // prettier-ignore
  "3.8": [[0.6, 2.9, 0, 0], [3.8, 2.5, -0.16, -3]], // prettier-ignore
};

type Side = { bays: (Bay | null)[]; pitch: number; at: (u: number) => P2; yaw: number };
/** A wall's bays from the viewer's left; `at`: the place on its face u metres right of its middle. */
const sides = (hx: number, hz: number): Side[] => [
  // (the north wall is seen looking north: its left is the west. Its plan says so; its yaw turns u the other way)
  { bays: NORTH.slice().reverse(), pitch: 15, at: (u) => [-u, hz], yaw: 180 },
  { bays: SOUTH.slice().reverse(), pitch: 15, at: (u) => [u, -hz], yaw: 0 },
  { bays: WEST, pitch: (2 * hz) / 12, at: (u) => [-hx, -u], yaw: 90 },
  { bays: EAST, pitch: (2 * hz) / 12, at: (u) => [hx, u], yaw: -90 },
];

/** A rolled post at a bay's edge, spliced at a different height each, its base plate on the plinth. */
function post(R: () => number): Prim[] {
  const y = 4.4 + R() * 3;
  return [
    slab(-0.26, 1.25, 0.52, 8.6, 0.29, "modframe", { from: 0.23 }),
    slab(-0.06, 1.25, 0.12, 8.6, 0.24, "modframe"),
    slab(-0.36, y, 0.72, 0.9, 0.3, "modframe", { from: 0.2 }),
    slab(-0.45, 1.25, 0.9, 0.22, 0.3, "modframe"),
    slab(-0.3, 9.6, 0.6, 0.25, 0.3, "modframe"),
  ];
}
/** On the wall's top: a snow fence with slats gone, flags, a whip aerial. */
function skyline(kind: number, pitch: number, R: () => number, long: boolean): Prim[] {
  const out: Prim[] = [];
  const hw = pitch / 2;
  const up = (u: number, y: number, w: number, h: number, skin: string, z = -1, th = 0.08, o: Look = {}): Prim =>
    ({ ...slab(u, y, w, h, z + th, skin, { from: z, ...o }), flush: false }) as Prim;
  // (on the long walls the halls stand: view/env/tundraBanks.ts)
  if (long) return out;
  // a snow fence behind some bays, half of it gone; on the others the snow hangs over the wall's edge
  if (kind % 5 < 2) {
    for (let k = 0; k < 4; k++) {
      const cut = R() < 0.6 ? 2 + R() * 7 : 0;
      out.push(up(-hw + (R() < 0.5 ? cut : 0), 10.25 + k * 0.42, pitch - cut, 0.26, "hut", -4.4));
    }
    for (const u of [-hw, -hw / 3, hw / 3]) out.push(up(u - 0.06, 10, 0.12, 2, "timber", -4.5, 0.1));
  } else out.push(...snowline(-hw, hw, () => 10.42, -2.4, 0.28, 0.5 + 0.6 * R(), R, true));
  if (kind % 4 === 0) {
    // a flag on a bamboo, blown one way
    out.push(up(hw - 0.3, 10, 0.06, 3.6, "timber", -2.6, 0.06));
    out.push(
      up(hw - 0.22, 12.6, 1.5, 0.9, "signs", -2.58, 0.03, { pic: cell(kind % 8 ? SIGN.flag : SIGN.chequer, 6) }),
    );
  }
  return out;
}

/** The lamps the bays carry, in the world (tools/tundralamps.ts puts them in data/lights.json). */
export function wallLamps(hx: number, hz: number): { p: P3; color: string; power: number }[] {
  const out: Lamp[] = [];
  build(hx, hz, out);
  return out;
}
function build(hx: number, hz: number, all: Lamp[]): Prim[] {
  const out: Prim[] = [];
  sides(hx, hz).forEach((s, w) => {
    const n = s.bays.length;
    const place = (ps: Prim[], u: number) => out.push(...xf(ps, s.at(u)[0], 0, s.at(u)[1], s.yaw));
    s.bays.forEach((bay, i) => {
      const u = (i - (n - 1) / 2) * s.pitch,
        id = w * 16 + i,
        R = rng(id * 17 + 5);
      place(skyline(id, s.pitch, R, w < 2), u);
      if (!bay) return;
      const lamps: Lamp[] = [];
      place(bay(R, lamps, id), u);
      for (const l of lamps) {
        // (the bay's own frame: u to the right, z out of the wall)
        const [x, z] = s.at(u + l.p[0]);
        const a = (s.yaw * Math.PI) / 180;
        all.push({ ...l, p: [x + dm.sin(a) * l.p[2], l.p[1], z + dm.cos(a) * l.p[2]] });
      }
      // (the plinth's snow: banked high where nothing stands, thin under the boards)
      const boards = BOARDS[`${w}.${i}`];
      const ps: Prim[] = boards
        ? heap(-s.pitch / 2, s.pitch / 2, 1.18, 0.5, 0.45, R, 0.05)
        : buried(
            -s.pitch / 2,
            s.pitch / 2,
            (t) => 0.55 + 0.5 * dm.sin(t * 5 + id * 1.7) + 0.35 * dm.sin(t * 11 + id),
            R,
          );
      for (const [u, l, y, tilt] of boards ?? [])
        ps.push({ ...slab(u, 1.62 + y, l, 0.66, 0.2, "crash", { pic: [id * 1.3 + u, 0.24, id * 1.3 + u + l, 0.9] }), tilt: [0, tilt] } as Prim); // prettier-ignore
      // the cable along the wall, hung in the posts
      const y = 9.72 - 0.1 * R(),
        sag = 0.2 + 0.35 * R();
      ps.push({
        t: "sweep",
        path: [0, 0.25, 0.5, 0.75, 1].map((t): P3 => [(t - 0.5) * s.pitch, y - sag * 4 * t * (1 - t), 0.2]),
        prof: rectProf(0.05, 0, 0.05),
        shut: true,
        mat: Mat.Rail,
        skin: "iron",
        tint: "#3a3c40",
      });
      place(ps, u);
    });
    for (let i = 0; i <= n; i++) {
      const hidden = !s.bays[i] && !s.bays[i - 1];
      if (!hidden) place(post(rng(w * 40 + i)), (i - n / 2) * s.pitch);
    }
  });
  return out;
}
export const stationWalls = (hx: number, hz: number): Prim[] => named("station wall", deco(build(hx, hz, [])));

/** The judges' booth: a cabin of the same make on the roof at (x, y, z), windows on all four sides. */
export function booth(x: number, y: number, z: number): Prim[] {
  const out: Prim[] = [
    { ...slab(-3, 0, 6, 3, 3, "module", { mat: Mat.Prop, tint: ORANGE, from: -3, pic: [0.79, 0, 6.79, 3] }), flush: false } as Prim, // prettier-ignore
  ];
  for (let i = 0; i < 4; i++)
    out.push(
      ...xf(windowBand(-2.4, 1.1, 4.8, 1.2, 0, 3), 3 * dm.sin((i * Math.PI) / 2), 0, 3 * dm.cos((i * Math.PI) / 2), i * 90), // prettier-ignore
    );
  out.push({ t: "box", p: [0, 3.12, 0], s: [6.8, 0.24, 6.8], mat: Mat.Trim, skin: "modroof" });
  // (its roof under snow, icicles round the eaves)
  out.push({ t: "poly", p: [0, 3.24, 0], pts: rect(6.5, 6.5), h: 0.42, inset: 0.5, mat: Mat.Trim, skin: "drift" });
  // two loudspeakers, a flag and an aerial on the roof
  for (const sx of [-1, 1]) out.push({ t: "box", p: [sx * 2.2, 3.9, 2.6], s: [0.7, 0.5, 0.6], tilt: [12, 0], mat: Mat.Rail, skin: "iron", tint: "#707880" }); // prettier-ignore
  out.push({ t: "cyl", p: [-2.4, 3.3, -2.4], r: 0.04, h: 4.4, seg: 5, mat: Mat.Rail, skin: "iron" });
  out.push({ ...slab(-2.34, 6.7, 1.6, 0.95, -2.38, "signs", { from: -2.41, pic: cell(SIGN.chequer, 6) }), flush: false } as Prim); // prettier-ignore
  const R = rng(61);
  for (const s of [-1, 1])
    out.push(
      ...icicleRun(-3.3, s * 3.36, 3.3, s * 3.36, 3.0, R, { len: 0.8, gap: 0.4, fill: 0.55 }),
      ...icicleRun(s * 3.36, -3.3, s * 3.36, 3.3, 3.0, R, { len: 0.8, gap: 0.4, fill: 0.55 }),
    );
  return named("station wall", deco(xf(out, x, y, z)));
}
