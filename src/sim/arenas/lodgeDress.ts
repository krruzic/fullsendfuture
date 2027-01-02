// What the Lodge is built of and furnished with (lodge.ts has what collides; all of this is drawn and baked only, within 0.3 m
// of a face that stops cars, or over their heads): log walls on a fieldstone foot, the hall's bays (bar, reception, ski hire,
// library), its gallery, roof timbers, chandeliers and hearth; gables with their glass and the name in lights; the porches'
// lanterns; the gondola's station; the chalets; the avalanche watch on the north edge. Directions of the plan: e east, n north.
import * as dm from "../dmath.ts";
import { Mat, type ArenaDef, type Prim } from "../arena.ts";
import { deco, named, xf, type P2, type P3 } from "./kit.ts";
import { at, box, put, strip, type Look } from "./planKit.ts";
import { GONDOLA } from "./models/tundra.ts";
import { rng } from "./props.ts";
import { icicleRun } from "./tundraDeco.ts";
import { drifted, prism, slab, snowline, word, yardLamps } from "./lodgeYard.ts";

const WARM = "#ffd6a0",
  AMBER = "#ffa24a",
  /** The hall's lamps: nearer white than the lamps out of doors, or its wood goes orange. */
  HALL = "#ffe0b8",
  FIRE = "#ffb46c";
type Lamp = NonNullable<ArenaDef["lights"]>[number];
type Shape = { wallGround: (x: number, z: number) => number; TOWER: { e0: number; e1: number; n: number; y0: number; y1: number; top: number }; GABLE: { w: number; n: number; y: number; k: number }; DORMER: { e: number; w: number; n0: number; n1: number; y: number; k: number }; E: number; EAVE: number; PORCH: number; HE: number; HN: number; roofAt: (n: number) => number; ROOF: P2[]; land: (e: number, n: number) => number; SKY: { e0: number; e1: number; n: number }; NICHE: number; DECK: { e: number; n: number; h: number; run: number } }; // prettier-ignore

/** Timber by the way it runs (the grain follows it): along n, along e, upright; indoors (no snow on it). */
const JN: Look = { mat: Mat.Struct, topMat: Mat.Struct, skin: "joistn" },
  JE: Look = { mat: Mat.Struct, topMat: Mat.Struct, skin: "joiste" },
  UP: Look = { mat: Mat.Struct, topMat: Mat.Struct, skin: "upright" },
  IN: Look = { mat: Mat.Struct, topMat: Mat.Struct, skin: "tiein" };
/** Planks along a line of the plan (n, y) at e, w wide and h high, their upper edge on the line: the grain runs along each. */
function planks(e: number, line: P2[], w: number, h: number, look: Look): Prim[] {
  const up = line[0][0] < line[line.length - 1][0] ? line : [...line].reverse();
  return up.slice(1).map(([n1, y1], i): Prim => {
    const [n0, y0] = up[i];
    const l = dm.hypot(n1 - n0, y1 - y0),
      a = dm.atan2(y1 - y0, n1 - n0);
    const k = h / 2;
    return { t: "box", p: at(e, (y0 + y1) / 2 - k * dm.cos(a), (n0 + n1) / 2 + k * dm.sin(a)), s: [w, h, l + h * 0.22], tilt: [(-a * 180) / Math.PI, 0], dry: true, ...look } as Prim; // prettier-ignore
  });
}
/** Boards along the edge of a roof that runs down into the snow: where they reach the ground they end at it (what is under it bakes
 * black, and shows). */
function verge(e: number, line: P2[], w: number, h: number): Prim[] {
  const up = line[0][0] < line[line.length - 1][0] ? line : [...line].reverse();
  // (cut where its foot touches the ground)
  const cut = up.flatMap((b, i): P2[] => {
    const a = up[i - 1];
    if (!a || (a[1] - h) * (b[1] - h) >= 0) return [b];
    return [[a[0] + ((b[0] - a[0]) * (h - a[1])) / (b[1] - a[1]), h], b];
  });
  return cut.slice(1).flatMap((b, i): Prim[] => {
    const a = cut[i];
    if (Math.min(a[1], b[1]) > h - 0.001) return planks(e, [a, b], w, h, JN);
    if (Math.max(a[1], b[1]) < 0.03) return [];
    return strip("n", e - w / 2, e + w / 2, [a, b], { foot: Math.min(-0.03, a[1] - 0.03, b[1] - 0.03) }, JN).map((q): Prim => ({ ...q, dry: true })); // prettier-ignore
  });
}
const STONE: Look = { mat: Mat.Struct, topMat: Mat.Wall, skin: "stone" };
const LOGS: Look = { mat: Mat.Struct, topMat: Mat.Trim, skin: "logs", courses: [0, 13] };
const pic = (k: number, n: number): [number, number, number, number] => {
  const e = 0.004,
    c = k % n,
    r = Math.floor(k / n);
  return [c / n + e, r / n + e, (c + 1) / n - e, (r + 1) / n - e];
};
export const LFIT = { lit: 0, dark: 1, shut: 2, room: 3, front: 4, skis: 5, painting: 6, railing: 7, rug: 8 };
/** A picture on a wall: u to the right, y up, d off the wall (the wall's own frame: z out of it). */
const fit = (k: number, u: number, y: number, w: number, h: number, d = 0.12): Prim =>
  slab(u - w / 2, y, w, h, d, "lfit", { pic: pic(k, 3), from: -0.05, mat: Mat.Prop });
const beam = (u: number, y: number, w: number, h: number, d: number, from = -0.05): Prim =>
  slab(u, y, w, h, d, h > w ? "upright" : "joiste", { from, mat: Mat.Struct });

/** A double door in the lower walls: the leaves set back in a frame of posts and a head with snow on it. */
const door = (u: number, w: number, h: number): Prim[] => [
  fit(LFIT.front, u, 0.05, w, h, 0.3),
  beam(u - w / 2 - 0.16, 0, 0.22, h + 0.1, 0.38),
  beam(u + w / 2 - 0.06, 0, 0.22, h + 0.1, 0.38),
  beam(u - w / 2 - 0.34, h + 0.05, w + 0.68, 0.26, 0.46),
];

/** An iron wheel with candle lamps on three chains, its lamps at y. */
function chandelier(e: number, n: number, y: number, top: number, r: number, lights: Lamp[]): Prim[] {
  const iron = { mat: Mat.Rail, skin: "iron", tint: "#2c2a2a", bundle: `wheel${e}` };
  const N = 10;
  const ring = (rr: number): P3[] => Array.from({ length: 20 }, (_, i) => { const a = (i / 20) * Math.PI * 2; return [-e + dm.cos(a) * rr, y, n + dm.sin(a) * rr]; }); // prettier-ignore
  const out: Prim[] = [
    { t: "sweep", path: ring(r), prof: [[-0.07, -0.16], [0.07, -0.16], [0.07, 0.14], [-0.07, 0.14]], closed: true, shut: true, ...iron } as Prim, // prettier-ignore
    { t: "sweep", path: ring(r * 0.45), prof: [[-0.05, -0.1], [0.05, -0.1], [0.05, 0.1], [-0.05, 0.1]], closed: true, shut: true, ...iron } as Prim, // prettier-ignore
  ];
  for (const a of [0, 60, 120]) out.push({ t: "box", p: [-e, y, n], s: [0.1, 0.1, r * 2], yaw: a, ...iron } as Prim);
  for (let i = 0; i < N; i++) {
    const a = (i / N) * Math.PI * 2,
      x = -e + dm.cos(a) * r,
      z = n + dm.sin(a) * r;
    out.push(
      { t: "cyl", p: [x, y + 0.14, z], r: 0.09, h: 0.16, seg: 6, mat: Mat.Rail, skin: "iron", tint: "#c8b890" },
      { t: "cyl", p: [x, y + 0.3, z], r: 0.085, h: 0.3, seg: 6, mat: Mat.Glow, tint: WARM },
    );
  }
  for (const a of [0, 120, 240]) {
    const c = dm.cos((a * Math.PI) / 180),
      s = dm.sin((a * Math.PI) / 180);
    const l = top - y;
    out.push({ t: "box", p: [-e + (c * r) / 2, y + l / 2, n + (s * r) / 2], s: [0.05, dm.hypot(l, r), 0.05], tilt: [0, (dm.atan2(r, l) * 180) / Math.PI], yaw: -a, ...iron } as Prim); // prettier-ignore
  }
  lights.push({ p: at(e, y + 0.1, n), color: HALL, power: 17000, r: 1.1, tag: "hall" });
  return out;
}

/** A lantern on a bracket: on a wall, in its frame. */
let lanterns = 0;
function lantern(u: number, y: number, d = 0.5): Prim[] {
  lanterns++;
  return [
    slab(u - 0.03, y + 0.5, 0.06, 0.08, d, "iron", { tint: "#2c2a2a" }),
    { t: "poly", p: [u, y + 0.34, d], pts: [[-0.2, -0.2], [0.2, -0.2], [0.2, 0.2], [-0.2, 0.2]], h: 0.14, inset: 0.13, mat: Mat.Rail, skin: "iron", tint: "#2c2a2a" }, // prettier-ignore
    { t: "box", p: [u, y + 0.15, d], s: [0.26, 0.36, 0.26], mat: Mat.Glow, tint: WARM },
    { t: "box", p: [u, y - 0.05, d], s: [0.34, 0.06, 0.34], mat: Mat.Rail, skin: "iron", tint: "#2c2a2a" },
  ].map((p) => ({ ...p, bundle: `lantern${lanterns}` }) as Prim);
}

/** Glass with the hall behind it. */
export interface LodgePane {
  p: P3;
  to: number;
  w: number;
  h: number;
}
/** A window with a room behind it: the middle of its foot on the glass, the way it looks (degrees on the plan from north). */
export interface LodgeWindow {
  p: P3;
  to: number;
  w: number;
  h: number;
  lit: boolean;
  room: number;
}
export function lodgeDress(S: Shape): {
  prims: Prim[];
  lights: Lamp[];
  windows: LodgeWindow[];
  panes: LodgePane[];
} {
  const { wallGround, TOWER, GABLE, DORMER, E, EAVE, PORCH, HE, HN, roofAt, ROOF, land, SKY, DECK, NICHE } = S;
  const out: Prim[] = [],
    lights: Lamp[] = [],
    windows: LodgeWindow[] = [],
    panes: LodgePane[] = [];
  const R = rng(1906);
  /** A wall's own frame put on the plan: the middle of it at (e, n), looking out along `to` (degrees from north). */
  const on = (e: number, n: number, to: number, ps: Prim[], y = 0) => out.push(...xf(ps, -e, y, n, -to));
  const lampOn = (
    e: number,
    n: number,
    to: number,
    u: number,
    y: number,
    d: number,
    color: string,
    power: number,
    r = 0.3,
  ) => {
    // prettier-ignore
    const a = (to * Math.PI) / 180;
    const p = at(e + dm.sin(a) * d - dm.cos(a) * u, y, n + dm.cos(a) * d + dm.sin(a) * u);
    // (the hall's own burn at every hour: src/view/day/plan.ts)
    lights.push({ p, color, power, r, ...(Math.abs(p[0]) < E && Math.abs(p[2]) < EAVE ? { tag: "hall" } : {}) });
  };

  /** A window of a wall: its frame in the wall, mullions, a sill with snow, shutters; the room behind is the view's
   * (src/view/lodgeView.ts), on LOW and MOBILE the picture at the back of the frame. */
  const win = (
    e: number,
    n: number,
    to: number,
    u: number,
    y: number,
    w: number,
    h: number,
    kind: "lit" | "dark" | "shut",
    o: { shutters?: boolean; d?: number; y0?: number; sill?: boolean; room?: number } = {},
  ): void => {
    // prettier-ignore
    const d = o.d ?? 0.1,
      f = 0.13,
      paint = ["#4f7a64", "#a04a3c", "#c8c2b0"][seat % 3];
    const P: Look = { mat: Mat.Rail, skin: "painted", tint: paint };
    const part = (a: number, b: number, c: number, g: number, z: number) => slab(u + a, y + b, c, g, d + z, "painted", { from: d - 0.06, tint: P.tint }); // prettier-ignore
    const ps: Prim[] = [
      part(-w / 2 - f, -f, w + 2 * f, f, 0.12),
      part(-w / 2 - f, h, w + 2 * f, f, 0.12),
      part(-w / 2 - f, 0, f, h, 0.12),
      part(w / 2, 0, f, h, 0.12),
      part(-0.035, 0, 0.07, h, 0.06),
      part(-w / 2, h * 0.58, w, 0.06, 0.055),
    ];
    for (const q of ps) q.bundle = `win${seat}`;
    const leaf = (k: number, a: number, c: number, z: number) => slab(u + a, y, c, h, d + z, "lfit", { from: d - 0.04, mat: Mat.Prop, pic: [(2 + (k ? 0.5 : 0.14)) / 3, 0.15 / 3, (2 + (k ? 0.86 : 0.5)) / 3, 0.86 / 3] }); // prettier-ignore
    if (kind === "shut") ps.push(leaf(0, -w / 2, w / 2, 0.05), leaf(1, 0, w / 2, 0.05));
    else {
      const c = kind === "lit" ? 0 : 1;
      ps.push(slab(u - w / 2, y, w, h, d + 0.005, "lfit", { from: d - 0.05, mat: Mat.Prop, pic: [(c + 0.16) / 3, 0.13 / 3, (c + 0.84) / 3, 0.72 / 3] })); // prettier-ignore
      if (o.shutters)
        ps.push(leaf(0, -w / 2 - f - w * 0.46, w * 0.45, 0.06), leaf(1, w / 2 + f + w * 0.01, w * 0.45, 0.06));
      const a = (to * Math.PI) / 180;
      windows.push({
        p: [-e + dm.cos(a) * u - dm.sin(a) * (d + 0.02), (o.y0 ?? 0) + y, n + dm.sin(a) * u + dm.cos(a) * (d + 0.02)],
        to,
        w,
        h,
        lit: kind === "lit",
        room: o.room ?? seat,
      });
    }
    if (o.sill !== false) {
      ps.push(
        slab(u - w / 2 - 0.2, y - f - 0.1, w + 0.4, 0.1, d + 0.24, "joiste", { from: d - 0.05, mat: Mat.Struct }),
      );
      ps.push(...snowline(u - w / 2 - 0.18, u + w / 2 + 0.18, () => y - f, d, d + 0.28, 0.13, R));
    }
    seat++;
    on(e, n, to, ps, o.y0 ?? 0);
  };
  let seat = 0;

  // ── the hall's long walls: four of them, 26 m each, four bays a wall; a room off the hall in most of them, 1.3 m deep
  // behind a counter or a rail that stands in the wall's face ──
  const W = E - PORCH,
    bay = W / 4,
    TOP = roofAt(EAVE) - 0.8,
    LOFT = 4.86;
  const PLAN = [
    ["bar", "logs", "ski", "library"],
    ["reception", "logs", "library", "bar"],
    ["ski", "bar", "logs", "reception"],
    ["library", "reception", "logs", "ski"],
  ];
  const ROOM: Record<string, number> = { bar: 0, reception: 1, ski: 2, library: 3 };
  const IRON: Look = { mat: Mat.Rail, skin: "iron", tint: "#2c2a2a" };
  const logs = (u: number, y: number, w: number, h: number, d = 0.06, from = -0.02) => slab(u, y, w, h, d, "logs", { mat: Mat.Struct, from }); // prettier-ignore
  [
    [-1, -1],
    [1, -1],
    [-1, 1],
    [1, 1],
  ].forEach(([se, sn], w) => {
    // prettier-ignore
    const e = se * (PORCH + W / 2),
      n = sn * EAVE,
      to = sn > 0 ? 180 : 0;
    const ps: Prim[] = [logs(-W / 2, LOFT, W, TOP - LOFT)];
    const Z = -NICHE + 0.05;
    PLAN[w].forEach((kind, i) => {
      const u = (i - 1.5) * bay,
        a = u - bay / 2 + 0.24,
        iw = bay - 0.48;
      if (kind in ROOM) {
        const c = ROOM[kind] % 2,
          r = Math.floor(ROOM[kind] / 2);
        // (a part of the room's picture, as shares of it)
        const part = (x0: number, y0: number, x1: number, y1: number): [number, number, number, number] => [(c + x0) / 2, (r + y0) / 2, (c + x1) / 2, (r + y1) / 2]; // prettier-ignore
        const counter = kind === "bar" || kind === "reception";
        // its back, cheeks, ceiling and floor
        ps.push(
          { ...slab(a, counter ? 0.95 : 0.04, iw, counter ? 3.9 : 4.82, Z + 0.04, "rooms", { pic: counter ? part(0.1, 0.1, 0.9, 0.655) : part(0.07, 0.07, 0.93, 0.965), mat: Mat.Prop, from: Z }), flush: true } as Prim, // prettier-ignore
          { t: "box", p: [a - 0.06, LOFT / 2, Z / 2], s: [0.12, LOFT, -Z], ...LOGS } as Prim,
          { t: "box", p: [a + iw + 0.06, LOFT / 2, Z / 2], s: [0.12, LOFT, -Z], ...LOGS } as Prim,
          { t: "box", p: [u, LOFT - 0.05, Z / 2], s: [iw, 0.1, -Z], ...IN } as Prim,
          {
            t: "box",
            p: [u, 0.02, Z / 2],
            s: [iw, 0.05, -Z],
            mat: Mat.Struct,
            topMat: Mat.Ramp,
            skin: "parquet",
          } as Prim,
        );
        if (counter) {
          ps.push(
            slab(a, 0.05, iw, 1.06, -0.02, "rooms", { pic: part(0.1, 0.665, 0.9, 0.955), mat: Mat.Prop, from: -0.56 }),
            slab(a - 0.02, 1.11, iw + 0.04, 0.08, 0.06, "tiein", { from: -0.66, mat: Mat.Struct }),
            {
              t: "box",
              p: [u, 0.26, 0.09],
              s: [iw - 0.5, 0.05, 0.05],
              mat: Mat.Rail,
              skin: "painted",
              tint: "#a07a38",
            } as Prim,
          );
          if (kind === "bar") {
            // what stands on it: glasses, a tap, a tray of bottles
            for (let k = 0; k < 11; k++) ps.push({ t: "cyl", p: [a + 0.4 + R() * (iw - 0.8), 1.19, -0.12 - 0.36 * R()], r: 0.035 + 0.02 * R(), h: 0.13 + 0.2 * R(), seg: 7, mat: Mat.Rail, skin: "iron", tint: ["#b8d0c8", "#4a7a50", "#a06a30", "#d8d0b0"][k % 4], bundle: `glass${w}${i}` } as Prim); // prettier-ignore
            ps.push({ t: "cyl", p: [u + 0.7, 1.19, -0.3], r: 0.06, h: 0.42, seg: 8, ...IRON, tint: "#c8a048" } as Prim, { t: "box", p: [u + 0.7, 1.58, -0.22], s: [0.34, 0.07, 0.12], ...IRON, tint: "#c8a048" } as Prim); // prettier-ignore
          } else {
            // a bell, the book, a stack of cases
            ps.push({ t: "lathe", p: [u - 0.4, 1.19, -0.25], prof: [[0.09, 0], [0.085, 0.05], [0.04, 0.09], [0, 0.1]], seg: 10, ...IRON, tint: "#d8b050" } as Prim); // prettier-ignore
            ps.push({
              t: "box",
              p: [u + 0.35, 1.22, -0.28],
              s: [0.5, 0.05, 0.34],
              yaw: 8,
              mat: Mat.Rail,
              skin: "painted",
              tint: "#d8d4c8",
            } as Prim);
            for (let k = 0; k < 3; k++) ps.push({ t: "box", p: [a + 0.75 + 0.06 * k, 1.19 + 0.13 + k * 0.25, -0.3], s: [0.8 - 0.14 * k, 0.24, 0.3], yaw: 4 * k - 5, mat: Mat.Prop, skin: "module", tint: ["#a88870", "#7a8a70", "#c8b090"][k] } as Prim); // prettier-ignore
          }
        } else {
          // a rail of two poles on turned posts
          for (const [y, h] of [[0.42, 0.12], [0.94, 0.14]]) ps.push(slab(a, y, iw, h, 0.04, "tiein", { from: -0.1, mat: Mat.Struct })); // prettier-ignore
          for (const k of [0.25, 0.5, 0.75]) ps.push(slab(a + iw * k - 0.08, 0, 0.16, 1.12, 0.06, "upright", { from: -0.12, mat: Mat.Struct })); // prettier-ignore
          if (kind === "ski")
            for (let k = 0; k < 9; k++) {
              const x = a + 0.3 + k * 0.17 + 0.05 * R(),
                l = 1.9 + 0.3 * R(),
                o = { mat: Mat.Rail, skin: "painted", tint: ["#c84830", "#3a6ab0", "#d8b040", "#d8d4c8", "#3a7a58"][(k >> 1) % 5], bundle: `skis${w}${i}` }; // prettier-ignore
              ps.push({ t: "box", p: [x, 0.05 + l / 2, -0.44], s: [0.085, l, 0.03], tilt: [-7, 0], ...o } as Prim);
              // (the tip turns up; a binding)
              ps.push({ t: "box", p: [x, 0.13 + l, -0.44 - l * 0.061 + 0.03], s: [0.075, 0.22, 0.025], tilt: [20, 0], ...o } as Prim);
              ps.push({ t: "box", p: [x, l * 0.5, -0.41], s: [0.09, 0.16, 0.07], tilt: [-7, 0], ...o, tint: "#2c2a2a" } as Prim);
            }
          else
            for (const s of [-1, 1]) ps.push({ t: "box", p: [u + s * 2.1, 0.36, -0.62], s: [0.95, 0.5, 0.8], mat: Mat.Prop, skin: "module", tint: "#a04438" } as Prim, { t: "box", p: [u + s * 2.1, 0.85, -0.98], s: [0.95, 0.9, 0.16], tilt: [-8, 0], mat: Mat.Prop, skin: "module", tint: "#a04438" } as Prim); // prettier-ignore
        }
        // two lamps hang in it
        for (const s of [-1, 1]) {
          const x = u + s * iw * 0.24;
          ps.push({ t: "box", p: [x, 4.1, -0.5], s: [0.02, 1.3, 0.02], ...IRON } as Prim, { t: "lathe", p: [x, 3.36, -0.5], prof: [[0.26, 0], [0.16, 0.16], [0.05, 0.2]], seg: 12, ...IRON, tint: "#3a5a48" } as Prim, { t: "cyl", p: [x, 3.3, -0.5], r: 0.09, h: 0.12, seg: 8, mat: Mat.Glow, tint: WARM } as Prim); // prettier-ignore
          lampOn(e, n, to, x, 3.1, -0.45, HALL, 105, 0.2);
        }
      } else {
        ps.push(logs(u - bay / 2, 0, bay, LOFT));
        ps.push(slab(u - bay / 2, 0, bay, 1.1, 0.2, "stone", { mat: Mat.Struct }), slab(u - bay / 2, 1.1, bay, 0.09, 0.26, "tiein", { mat: Mat.Struct })); // prettier-ignore
        ps.push(i % 2 ? fit(LFIT.skis, u, 1.7, 2.9, 2.9) : fit(LFIT.painting, u, 1.7, 3, 2.9));
        ps.push(...lantern(u - 2.3, 2.7), ...lantern(u + 2.3, 2.7));
        for (const s of [-1, 1]) lampOn(e, n, to, u + s * 2.3, 2.75, 0.85, HALL, 330);
      }
      // the gallery over it: a guest room's door and window behind a carved railing
      ps.push(fit(LFIT.room, u - 1.5, 5.3, 1.2, 2.1));
      win(e, n, to, u + 0.9, 5.85, 1.35, 1.35, (i * 3 + w) % 4 ? "lit" : "dark", { d: 0.06, sill: false });
      for (let k = 0; k < 9; k++) {
        const x = u - bay / 2 + 0.24 + ((k + 0.5) * (bay - 0.48)) / 9,
          g = { bundle: `rail${w}${i}` };
        ps.push({ ...slab(x - 0.17, 5.3, 0.34, 0.97, 0.27, "upright", { from: 0.23, mat: Mat.Struct }), ...g });
        ps.push({ ...slab(x + 0.3, 5.3, 0.09, 0.97, 0.26, "painted", { from: 0.23, tint: "#c8c2b0" }), ...g });
        // (a diamond on each, painted)
        ps.push({ t: "box", p: [x, 5.8, 0.27], s: [0.16, 0.16, 0.04], tilt: [0, 45], mat: Mat.Rail, skin: "painted", tint: k % 2 ? "#a04a3c" : "#4f7a64", ...g } as Prim); // prettier-ignore
      }
      ps.push(slab(u - bay / 2, 5.34, bay, 0.07, 0.3, "tiein", { from: 0.2, mat: Mat.Struct }));
      ps.push(slab(u - bay / 2, 6.26, bay, 0.09, 0.32, "tiein", { from: 0.2, mat: Mat.Struct }));
      lampOn(e, n, to, u - 0.5, 6.7, 1.25, HALL, 300, 0.5);
    });
    for (let i = 0; i <= 4; i++) {
      const u = (i - 2) * bay;
      ps.push(beam(u - 0.24, 0, 0.48, TOP, 0.28));
      ps.push(slab(u - 0.32, 0, 0.64, 0.7, 0.3, "stone", { mat: Mat.Struct }));
    }
    // the gallery's floor beam and the plate under the roof
    ps.push(
      slab(-W / 2, LOFT, W, 0.44, 0.3, "tiein", { from: -0.05, mat: Mat.Struct }),
      slab(-W / 2, TOP - 0.3, W, 0.34, 0.3, "tiein", { from: -0.05, mat: Mat.Struct }),
    );
    on(e, n, to, ps);
  });

  // ── its roof: frames every 6.5 m from wall plate to ridge, tied over the cars' heads ──
  const under = (n: number) => roofAt(n) - 0.8;
  for (let i = 0; i <= 11; i++) {
    const e = -E + 0.35 + (i * (2 * E - 0.7)) / 11;
    if (e > SKY.e0 - 0.6 && e < SKY.e1 + 0.6) continue;
    const near = Math.abs(e + 8) < 4.6;
    for (const s of [-1, 1]) {
      const line: P2[] = [[3, under(3)], [10, under(10)], [EAVE, under(EAVE)]]; // prettier-ignore
      const l = line.map(([n, y]): P2 => [s * n, y]);
      out.push(...planks(e, l, 0.4, 0.46, IN));
      // (a brace down to the post)
      const a: P2 = [EAVE - 0.3, under(EAVE) - 1.6],
        b: P2 = [EAVE - 3.1, under(EAVE - 3.1) - 0.3];
      if (Math.abs(e) > PORCH - 0.2) out.push(strut(at(e, a[1], s * a[0]), at(e, b[1], s * b[0]), 0.26));
    }
    if (!near) {
      out.push(box(e - 0.16, e + 0.16, 9.3, 9.7, -11.6, 11.6, IN), box(e - 0.14, e + 0.14, 9.7, under(0), -0.14, 0.14, UP)); // prettier-ignore
      for (const s of [-1, 1]) out.push(strut(at(e, 9.7, s * 0.3), at(e, under(5) - 0.2, s * 5), 0.2));
    }
  }
  // (purlins along it)
  for (const n of [-14.5, -7, 7, 14.5])
    for (const [a, b] of [[-E, SKY.e0], [SKY.e1, E]]) out.push(box(a, b, under(n) - 0.24, under(n) + 0.02, n - 0.13, n + 0.13, JE)); // prettier-ignore

  // ── lights: three iron wheels, and a fire in the middle that burns on all four sides ──
  for (const e of [-26, 6, 31]) out.push(...chandelier(e, 0, 7.5, under(0), e === 6 ? 1.5 : 1.9, lights));
  {
    const c = -8;
    for (const [to, half, d] of [
      [0, 4, 3],
      [180, 4, 3],
      [90, 3, 4],
      [270, 3, 4],
    ] as const) {
      // prettier-ignore
      const a = (to * Math.PI) / 180;
      const w = half === 4 ? 3.4 : 2.4;
      const ps: Prim[] = [
        // the opening: soot, an iron frame, logs, the fire
        slab(-w / 2, 0.5, w, 2.1, 0.03, "iron", { tint: "#0e0a08", from: -0.02 }),
        slab(-w / 2 - 0.2, 0.3, 0.2, 2.5, 0.2, "iron", { tint: "#3a3230" }),
        slab(w / 2, 0.3, 0.2, 2.5, 0.2, "iron", { tint: "#3a3230" }),
        slab(-w / 2 - 0.2, 2.6, w + 0.4, 0.24, 0.22, "iron", { tint: "#3a3230" }),
        slab(-half - 0.1, 0, half * 2 + 0.2, 0.34, 0.3, "stone", { mat: Mat.Struct }),
        // the mantel: a whole trunk on two stones, what people leave on it
        slab(-half - 0.25, 3.3, half * 2 + 0.5, 0.5, 0.3, "tiein", { from: -0.05, mat: Mat.Struct }),
        slab(-half + 0.3, 2.9, 0.5, 0.4, 0.28, "stone", { mat: Mat.Struct }),
        slab(half - 0.8, 2.9, 0.5, 0.4, 0.28, "stone", { mat: Mat.Struct }),
        fit(half === 4 ? LFIT.skis : LFIT.painting, 0, 4.1, half === 4 ? 2.9 : 2.5, 2.5, 0.16),
      ];
      for (let i = 0; i < 4; i++) ps.push({ t: "box", p: [(R() - 0.5) * w * 0.5, 0.66 + 0.16 * (i % 2), 0.1], s: [w * 0.5, 0.17, 0.17], tilt: [0, (R() - 0.5) * 26], mat: Mat.Struct, skin: "pine" } as Prim); // prettier-ignore
      out.push(...xf(ps, -(c + dm.sin(a) * d), 0, dm.cos(a) * d, -to));
      lights.push({
        p: at(c + dm.sin(a) * (d + 1.7), 1.9, dm.cos(a) * (d + 1.7)),
        color: FIRE,
        power: 1500,
        r: 0.8,
        tag: "fire",
      });
    }
  }
  // rugs by the fire and down the hall
  const rug = (e: number, n: number, w: number, d: number): Prim =>
    ({ t: "box", p: at(e, 0.06, n), s: [w, d, 0.04], tilt: [-90, 0], mat: Mat.Prop, topMat: Mat.Prop, skin: "rug", pic: pic(LFIT.rug, 3) }) as Prim; // prettier-ignore
  out.push(rug(-21, 9, 8, 5.4), rug(-21, -9, 8, 5.4), rug(8, 10.5, 8, 5.4), rug(8, -10.5, 8, 5.4), rug(29, 0, 5.4, 8));

  // ── the gables: a tied truss over the way in, logs and glass above it, the name in lights ──
  for (const s of [-1, 1]) {
    const to = s > 0 ? 90 : 270;
    const Y = TOP;
    // (n in the wall's frame: u runs the other way on one side; the gable is the same from both)
    const head: Prim[] = [];
    const top = (u: number) => under(u) + 0.1;
    // logs between the posts; between the middle ones five openings with bars in them: behind them is the hall itself
    const plate = (u0: number, u1: number, y0: number, y1: (u: number) => number) => {
      const [t0, t1] = [Math.max(y1(u0), y0 + 0.01), Math.max(y1(u1), y0 + 0.01)];
      if (Math.max(t0, t1) <= y0 + 0.02) return;
      const f = (z: number): P3[] => [[u0, y0, z], [u1, y0, z], [u1, t1, z], [u0, t0, z]]; // prettier-ignore
      const A = f(-0.32),
        B = f(-0.12);
      head.push({ t: "hull", p: [0, 0, 0], faces: [A, B, ...[0, 1, 2, 3].map((q): P3[] => [A[q], A[(q + 1) % 4], B[(q + 1) % 4], B[q]])], ...LOGS } as Prim); // prettier-ignore
    };
    const w0 = Y + 0.85,
      w1 = Y + 2.5;
    for (const k of [-1, 1])
      for (const [p, q] of [[11.25, 13], [13, 15], [15, 17.8]]) plate(...([k * p, k * q].sort((x, y) => x - y) as P2), Y + 0.3, top); // prettier-ignore
    for (const c of [-9, -4.5, 0, 4.5, 9]) {
      plate(c - 2.25, c + 2.25, Y + 0.3, () => w0);
      for (const [p, q] of [[c - 2.25, c - 1.3], [c + 1.3, c + 2.25]]) plate(p, q, w0, () => w1); // prettier-ignore
      plate(c - 2.25, c, w1, top);
      plate(c, c + 2.25, w1, top);
      const bar = (u: number, y: number, w: number, h: number, d = -0.08) => head.push({ ...slab(u, y, w, h, d, "painted", { from: -0.34, tint: "#4f7a64" }), flush: false } as Prim); // prettier-ignore
      bar(c - 1.3, w0, 0.12, w1 - w0), bar(c + 1.18, w0, 0.12, w1 - w0), bar(c - 1.3, w0, 2.6, 0.12), bar(c - 1.3, w1 - 0.12, 2.6, 0.12); // prettier-ignore
      for (const k of [-0.43, 0.43]) bar(c + k - 0.03, w0, 0.06, w1 - w0, -0.18);
      bar(c - 1.3, (w0 + w1) / 2, 2.6, 0.06, -0.18);
      panes.push({ p: [-s * (E - 0.24), w0, -s * c], to, w: 2.4, h: w1 - w0 });
      head.push(...snowline(c - 1.35, c + 1.35, () => w0, -0.12, 0.1, 0.12, R));
    }
    head.push({ t: "box", p: [0, Y + 0.05, -0.1], s: [2 * EAVE, 0.62, 0.62], ...JE } as Prim);
    for (const u of [-11.3, -6.75, -2.25, 2.25, 6.75, 11.3]) head.push(beam(u - 0.16, Y + 0.3, 0.32, top(u) - Y - 0.3, 0.1, -0.3)); // prettier-ignore
    head.push(...word("TUNDRA LODGE", Y - 0.34, 1.02, 0.34, s > 0 ? "#ffb060" : "#ff9a50"));
    head.push(...icicleRun(-16, 0.16, 16, 0.16, Y - 0.28, R, { len: 0.7, gap: 0.5, fill: 0.5 }));
    on(s * E, 0, to, head);
    for (const u of [-12, -4, 4, 12]) lampOn(s * E, 0, to, u, Y - 0.6, 1.4, AMBER, 1900, 0.5);
    // the barge boards: carved planks up both slopes, snow on the edge over them
    for (const k of [-1, 1]) {
      const l = ROOF;
      const q = l.map(([n, y]): P2 => [k * n, y + 0.012]);
      const a = s * (E + 0.02),
        b = s * (E + 0.26);
      out.push(...verge((a + b) / 2, q, 0.24, 0.72));
    }
    out.push(box(Math.min(s * (E + 0.02), s * (E + 0.26)), Math.max(s * (E + 0.02), s * (E + 0.26)), roofAt(0) - 0.66, roofAt(0) + 0.06, -3, 3, JN)); // prettier-ignore
  }

  // ── the lower walls that stand out of the snow: both sides of each gable and of each porch ──
  const flank = (e: number, to: number, k: number, porch: boolean) => {
    // (u from the eave outward: which way that is depends on the side looked at)
    const dir = (to === 90 ? 1 : -1) * k;
    const ps: Prim[] = [];
    const y = (n: number) => roofAt(n) - 0.2;
    const P = (n: number) => dir * (n - EAVE);
    const plate = (n0: number, n1: number, y0: number, h: (n: number) => number, d: number, skin: string) => {
      // (no further than where the roof comes down to its foot)
      for (let k = 0; k < 60 && n1 > n0 + 1 && h(n1) < y0 + 0.02; k++) n1 -= 0.25;
      const N = Math.ceil((n1 - n0) / 3);
      for (let i = 0; i < N; i++) {
        const a = n0 + ((n1 - n0) * i) / N,
          b = n0 + ((n1 - n0) * (i + 1)) / N;
        if (h(a) <= y0 + 0.05) break;
        const f = (z: number): P3[] => [[P(a), y0, z], [P(b), y0, z], [P(b), Math.max(y0 + 0.02, h(b)), z], [P(a), h(a), z]]; // prettier-ignore
        const A = f(-0.02),
          B = f(d);
        ps.push({ t: "hull", p: [0, 0, 0], faces: [A, B, ...[0, 1, 2, 3].map((q): P3[] => [A[q], A[(q + 1) % 4], B[(q + 1) % 4], B[q]])], mat: Mat.Struct, topMat: Mat.Trim, skin, courses: [0, 13] } as Prim); // prettier-ignore
      }
    };
    plate(EAVE, 55, -0.5, (n) => Math.min(1.2, y(n)), 0.22, "stone");
    plate(EAVE, 46, 1.2, y, 0.1, "logs");
    for (const [n, kind, yy, w, h] of [
      [EAVE + 2.9, "lit", 1.95, 1.3, 1.5],
      [EAVE + 7, porch ? "door" : "shut", porch ? 0.05 : 1.95, porch ? 2.6 : 1.3, porch ? 2.9 : 1.5],
      [EAVE + 11.2, "lit", 1.75, 1.25, 1.35],
      [EAVE + 2.9, "dark", 5, 1.15, 1.2],
      [EAVE + 7, "lit", 4.15, 1.0, 0.95],
    ] as const)
      if (kind === "door") ps.push(...door(P(n), w, h));
      else win(e, k * EAVE, to, P(n), yy, w, h, kind, { shutters: yy < 3, d: 0.1 });
    for (const n of [EAVE + 0.3, EAVE + 5.1, EAVE + 9.1, EAVE + 13.4]) ps.push(beam(P(n) - 0.2, 0, 0.4, y(n + (k * dir > 0 ? 0 : 0.3)) - 0.06, 0.24)); // prettier-ignore
    ps.push(...lantern(P(EAVE + 5.1), 2.7));
    // (the drift against its foot)
    const [a, b] = [P(EAVE + 0.6), P(42)].sort((p, q) => p - q);
    ps.push(...snowline(a, b, () => 0, -0.05, 0.75, 0.5, R));
    out.push(...xf(ps, -e, 0, k * EAVE, -to));
    const q = (to * Math.PI) / 180;
    lights.push({ p: at(e + dm.sin(q) * 0.9, 2.8, k * (EAVE + 5.1)), color: AMBER, power: 800, r: 0.35 });
    lights.push({ p: at(e + dm.sin(q) * 1.2, 2.6, k * (EAVE + 11.2)), color: WARM, power: 420, r: 0.9 });
  };
  for (const k of [-1, 1])
    for (const s of [-1, 1]) {
      flank(s * E, s > 0 ? 90 : 270, k, false);
      flank(s * PORCH, s > 0 ? 270 : 90, k, true);
    }
  // snow trodden in over the hall's sills
  for (const s of [-1, 1]) {
    on(
      s * E,
      0,
      s > 0 ? 90 : 270,
      snowline(-EAVE, EAVE, () => 0.03, -1.3, 0.9, 0.1, R, true),
    );
    on(
      0,
      s * EAVE,
      s > 0 ? 0 : 180,
      snowline(-PORCH, PORCH, () => 0.03, -1.1, 0.9, 0.1, R, true),
    );
  }
  // ... and down both sides of each porch, from the eave to where the snow meets the ground
  for (const k of [-1, 1])
    for (const s of [-1, 1]) {
      const q = ROOF.slice(2).map(([n, y]): P2 => [k * n, y + 0.012]);
      const a = s * (PORCH - 0.26),
        b = s * (PORCH + 0.02);
      out.push(...verge((a + b) / 2, q, 0.28, 0.72));
    }
  // the porches' heads: a beam on brackets under the eave, icicles, a board that says what is inside
  for (const k of [-1, 1]) {
    const ps: Prim[] = [
      { t: "box", p: [0, TOP - 0.15, -0.1], s: [2 * PORCH, 0.6, 0.5], ...JE } as Prim,
      ...(k > 0
        ? word("LODGE", TOP - 0.5, 0.72, 0.22, "#ffb060")
        : word("TUNDRA LODGE", TOP - 0.72, 1.05, 1.02, "#ffb060")),
      ...icicleRun(-PORCH + 0.5, 0.2, PORCH - 0.5, 0.2, TOP - 0.46, R, { len: 0.8, gap: 0.45, fill: 0.5 }),
    ];
    for (const s of [-1, 1]) ps.push(strutL([s * (PORCH - 0.3), TOP - 2, 0], [s * (PORCH - 2.2), TOP - 0.4, 0], 0.26));
    on(0, k * (EAVE + 0.25), k > 0 ? 0 : 180, ps);
    lights.push({ p: at(-5, TOP - 0.9, k * (EAVE + 1.9)), color: AMBER, power: 1800, r: 0.5, tag: "hall" }, { p: at(5, TOP - 0.9, k * (EAVE + 1.9)), color: AMBER, power: 1800, r: 0.5, tag: "hall" }); // prettier-ignore
  }

  // ── on the roof: snow along the ridge's ends, the skylight's curb and broken panes, the chimney's head ──
  const sk = [SKY.e0, SKY.e1];
  for (const n of [-SKY.n, SKY.n]) out.push(box(sk[0] - 0.3, sk[1] + 0.3, roofAt(n) - 0.85, roofAt(n) + 0.03, n - 0.14, n + 0.14, JE)); // prettier-ignore
  for (const e of sk) {
    const l: P2[] = [[-SKY.n, roofAt(SKY.n) + 0.03], [-3, roofAt(3) + 0.03], [3, roofAt(3) + 0.03], [SKY.n, roofAt(SKY.n) + 0.03]]; // prettier-ignore
    out.push(...planks(e, l, 0.28, 0.88, JN));
  }
  // ── the tower on the ridge: a stone foot where cars pass, a floor of windows over a balcony, a steep roof, two stacks ──
  {
    const T = TOWER,
      c = (T.e0 + T.e1) / 2,
      w = T.e1 - T.e0;
    const fl = 14.5;
    for (const [to, half, d] of [
      [0, w / 2, T.n],
      [180, w / 2, T.n],
      [90, T.n, w / 2],
      [270, T.n, w / 2],
    ] as const) {
      // prettier-ignore
      const a = (to * Math.PI) / 180,
        e = c + dm.sin(a) * d,
        n = dm.cos(a) * d;
      const ps: Prim[] = [
        slab(-half, 11, 2 * half, 2.9, 0.16, "stone", { mat: Mat.Struct }),
        slab(-half, 13.9, 2 * half, T.y1 - 13.9, 0.06, "logs", { mat: Mat.Struct }),
        beam(-half - 0.1, 13.8, 2 * half + 0.2, 0.3, 0.3),
        beam(-half - 0.1, T.y1 - 0.34, 2 * half + 0.2, 0.34, 0.3),
        beam(-half, 13.9, 0.34, T.y1 - 14, 0.2),
        beam(half - 0.34, 13.9, 0.34, T.y1 - 14, 0.2),
      ];
      // the balcony all the way round, over the cars' heads
      const o = 1.05;
      ps.push(slab(-half - o, fl - 0.12, 2 * (half + o), 0.16, o, "joiste", { from: 0, mat: Mat.Struct }));
      const N = Math.round((2 * (half + o)) / 0.44);
      for (let k = 0; k < N; k++) ps.push({ ...slab(-half - o + ((k + 0.5) * 2 * (half + o)) / N - 0.16, fl + 0.1, 0.32, 0.8, o - 0.02, "upright", { from: o - 0.07, mat: Mat.Struct }), flush: false, bundle: `tower${to}` } as Prim); // prettier-ignore
      ps.push(slab(-half - o, fl + 0.92, 2 * (half + o), 0.1, o + 0.04, "joiste", { from: o - 0.12, mat: Mat.Struct }));
      ps.push(...snowline(-half - o, half + o, () => fl + 1.02, o - 0.16, o + 0.08, 0.22, R, true));
      for (const u of half > 4.2 ? [-half + 0.4, 0, half - 0.4] : [-half + 0.4, half - 0.4]) ps.push(strutL([u, fl - 1.25, 0.1], [u, fl - 0.2, o - 0.1], 0.18)); // prettier-ignore
      on(e, n, to, ps);
      for (const u of half > 4.2 ? [-2.9, 0, 2.9] : [-1.9, 1.9])
        win(e, n, to, u, 15.5, 1.5, 1.75, "lit", { d: 0.08, sill: false });
      lampOn(e, n, to, 0, 16.4, 1.9, WARM, 2400, 0.6);
      lampOn(e, n, to, half > 4.2 ? 2.6 : 0, 13.6, 1.3, AMBER, 1100, 0.3);
    }
    // the roof: four steep slopes of shakes, snow on them that has come away at the eaves, a lantern on top
    const ring = (o: number, y: number): P3[] => [at(T.e0 - o, y, -T.n - o), at(T.e1 + o, y, -T.n - o), at(T.e1 + o, y, T.n + o), at(T.e0 - o, y, T.n + o)]; // prettier-ignore
    const A = ring(1.25, T.y1 - 0.5),
      top = T.n - 0.25,
      B: P3[] = [at(T.e0 + top + 0.3, T.top, -0.25), at(T.e1 - top - 0.3, T.top, -0.25), at(T.e1 - top - 0.3, T.top, 0.25), at(T.e0 + top + 0.3, T.top, 0.25)]; // prettier-ignore
    const mix = (k: number, lift: number): P3[] => A.map((p, i): P3 => [p[0] + (B[i][0] - p[0]) * k, p[1] + (B[i][1] - p[1]) * k + lift, p[2] + (B[i][2] - p[2]) * k]); // prettier-ignore
    const hip = (lo: P3[], hi: P3[], look: object): Prim => ({ t: "hull", p: [0, 0, 0], faces: [lo, hi, ...[0, 1, 2, 3].map((i): P3[] => [lo[i], lo[(i + 1) % 4], hi[(i + 1) % 4], hi[i]])], ...look }) as Prim; // prettier-ignore
    out.push(hip(A, B, { mat: Mat.Struct, topMat: Mat.Struct, skin: "shakes" }));
    out.push(hip(mix(0.3, 0.1), mix(1, 0.34), { mat: Mat.Trim, topMat: Mat.Trim, skin: "drift" }));
    for (const [to, half, d] of [
      [0, w / 2, T.n],
      [180, w / 2, T.n],
      [90, T.n, w / 2],
      [270, T.n, w / 2],
    ] as const) {
      // prettier-ignore
      const a = (to * Math.PI) / 180;
      on(c + dm.sin(a) * d, dm.cos(a) * d, to, [
        slab(-half - 1.25, T.y1 - 0.72, 2 * (half + 1.25), 0.3, 1.27, "joiste", { from: 1.1, mat: Mat.Struct }),
        ...icicleRun(-half - 1.1, 1.24, half + 1.1, 1.24, T.y1 - 0.7, R, { len: 1, gap: 0.4, fill: 0.55 }),
      ]);
    }
    for (const e of [T.e0 + 1.7, T.e1 - 1.7]) {
      out.push(box(e - 0.75, e + 0.75, T.y1 - 1, T.top + 1.4, -0.95, 0.55, STONE), box(e - 0.9, e + 0.9, T.top + 1.4, T.top + 1.62, -1.1, 0.7, STONE)); // prettier-ignore
      for (const k of [-0.35, 0.35]) out.push({ t: "cyl", p: at(e + k, T.top + 1.6, -0.2), r: 0.22, h: 0.6, seg: 8, mat: Mat.Struct, skin: "conc" } as Prim); // prettier-ignore
      out.push(
        ...xf(
          snowline(-0.9, 0.9, () => T.top + 1.62, -0.4, 0.2, 0.22, R, true),
          -e,
          0,
          -0.4,
          0,
        ),
      );
    }
  }

  // ── the south front: the hotel's upper storey over its porch, under a gable ──
  {
    const G = GABLE,
      y = (u: number) => G.y - G.k * Math.abs(u) - 0.24,
      b = 8.05;
    const ps: Prim[] = [];
    for (const k of [-1, 1]) ps.push(prism(k > 0 ? [[0, b - 0.5], [G.w - 1.2, b - 0.5], [G.w - 1.2, y(G.w - 1.2)], [0, y(0)]] : [[1.2 - G.w, b - 0.5], [0, b - 0.5], [0, y(0)], [1.2 - G.w, y(G.w - 1.2)]], -0.3, 0.06, LOGS)); // prettier-ignore
    for (const u of [-8.3, -4.9, -1.65, 1.65, 4.9, 8.3]) ps.push(beam(u - 0.15, b, 0.3, y(u) - b, 0.16));
    ps.push(beam(-G.w + 1, b - 0.3, 2 * G.w - 2, 0.36, 0.36));
    // the verge boards, snow over them, icicles
    for (const k of [-1, 1]) {
      const q: P2[] = k > 0 ? [[-0.1, G.y + 0.2], [G.w + 0.4, G.y + 0.2 - G.k * (G.w + 0.5)]] : [[-G.w - 0.4, G.y + 0.2 - G.k * (G.w + 0.5)], [0.1, G.y + 0.2]]; // prettier-ignore
      ps.push(prism([[q[0][0], q[0][1] - 0.62], [q[1][0], q[1][1] - 0.62], q[1], q[0]], 0.9, 1.08, { mat: Mat.Struct, topMat: Mat.Struct, skin: "joistn", dry: true })); // prettier-ignore
      ps.push(...snowline(Math.min(q[0][0], q[1][0]), Math.max(q[0][0], q[1][0]), (u) => q[0][1] + ((q[1][1] - q[0][1]) * (u - q[0][0])) / (q[1][0] - q[0][0]), 0.3, 1.14, 0.26, R)); // prettier-ignore
      for (const t of [0.25, 0.62]) ps.push({ t: "box", p: [k * G.w * t, y(G.w * t) - 0.02, 0.45], s: [0.24, 0.26, 1], mat: Mat.Struct, skin: "joistn", dry: true } as Prim); // prettier-ignore
    }
    // the balcony over the way in, on brackets
    const hw = 9.4,
      o = 1.25;
    ps.push(slab(-hw, b + 0.06, 2 * hw, 0.18, o, "joiste", { from: 0, mat: Mat.Struct }));
    const N = Math.round((2 * hw) / 0.44);
    for (let k = 0; k < N; k++) ps.push({ ...slab(-hw + ((k + 0.5) * 2 * hw) / N - 0.16, b + 0.3, 0.32, 0.78, o - 0.02, "upright", { from: o - 0.07, mat: Mat.Struct }), flush: false, bundle: "balcS" } as Prim); // prettier-ignore
    ps.push(slab(-hw - 0.05, b + 1.1, 2 * hw + 0.1, 0.11, o + 0.04, "joiste", { from: o - 0.12, mat: Mat.Struct }), ...snowline(-hw, hw, () => b + 1.21, o - 0.16, o + 0.1, 0.26, R, true)); // prettier-ignore
    for (const u of [-hw, hw]) ps.push({ ...slab(u - 0.05, b + 0.2, 0.1, 1, o, "upright", { from: 0, mat: Mat.Struct }), flush: false } as Prim); // prettier-ignore
    for (const u of [-8.3, -4.9, 4.9, 8.3]) ps.push(strutL([u, b - 1, 0.25], [u, b + 0.1, o - 0.1], 0.2));
    on(0, -G.n, 180, ps);
    for (const [u, yy, w, h] of [[-3.25, 8.9, 1.7, 1.6], [0, 8.9, 1.9, 2.1], [3.25, 8.9, 1.7, 1.6]]) win(0, -G.n, 180, u, yy, w, h, "lit", { d: 0.08, sill: false }); // prettier-ignore
    for (const u of [-6, 0, 6]) lampOn(0, -G.n, 180, u, 10, 2.1, WARM, 1900, 0.6);
    for (const u of [-7.5, 7.5]) lampOn(0, -G.n, 180, u, 6.9, 2.2, AMBER, 2100, 0.5);
  }

  // ── the dormers: each a whole room's front out of the long slopes, under a gable that is a ramp to who comes down ──
  {
    const D = DORMER,
      hw = D.w / 2;
    const top = (u: number) => D.y - D.k * Math.abs(u);
    for (const s of [-1, 1])
      for (const k of [-1, 1]) {
        const to = s > 0 ? 0 : 180,
          foot = roofAt(D.n1) - 0.05,
          e = k * D.e,
          eave = top(hw);
        const ps: Prim[] = [
          slab(-hw, foot - 0.4, D.w, 1.05, 0.2, "stone", { mat: Mat.Struct }),
          beam(-hw, foot, 0.36, eave - foot - 0.1, 0.24),
          beam(hw - 0.36, foot, 0.36, eave - foot - 0.1, 0.24),
          beam(-hw, eave - 0.42, D.w, 0.3, 0.26),
          ...drifted(-hw - 0.4, hw + 0.4, () => foot, 0.5, 1.3, R),
          ...lantern(-hw + 0.18, foot + 2.3, 0.5),
          ...lantern(hw - 0.18, foot + 2.3, 0.5),
        ];
        // the verge boards, snow over their edge, icicles under them
        for (const q of [-1, 1]) {
          const l: P2[] = q > 0 ? [[-0.06, D.y + 0.05], [hw + 0.5, top(hw + 0.5) + 0.05]] : [[-hw - 0.5, top(hw + 0.5) + 0.05], [0.06, D.y + 0.05]]; // prettier-ignore
          ps.push(prism([[l[0][0], l[0][1] - 0.42], [l[1][0], l[1][1] - 0.42], l[1], l[0]], 0.68, 0.84, { mat: Mat.Struct, topMat: Mat.Struct, skin: "joistn", dry: true })); // prettier-ignore
          ps.push(...snowline(l[0][0], l[1][0], (u) => top(u) + 0.03, 0.1, 0.9, 0.2, R));
          for (const t of [0.2, 0.9]) ps.push({ t: "box", p: [q * hw * t, top(hw * t) - 0.42, 0.35], s: [0.2, 0.22, 0.8], mat: Mat.Struct, skin: "joistn", dry: true } as Prim); // prettier-ignore
        }
        on(e, s * D.n1, to, ps);
        for (const u of [-2.6, 0, 2.6]) win(e, s * D.n1, to, u, foot + 1.15, u ? 1.3 : 1.8, 1.7, "lit", { d: 0.1, shutters: u !== 0 }); // prettier-ignore
        win(e, s * D.n1, to, 0, eave - 0.05, 0.95, 0.8, "lit", { d: 0.1, sill: false });
        for (const u of [-2.4, 2.4]) lampOn(e, s * D.n1, to, u, foot + 2.2, 1.7, WARM, 1500, 0.6);
        // its cheeks: a small window each
        for (const q of [-1, 1]) {
          out.push(...icicleRun(-(e + q * (hw + 0.4)), s * (D.n0 + 2), -(e + q * (hw + 0.4)), s * D.n1, top(hw + 0.45) - 0.25, R, { len: 0.7, gap: 0.5, fill: 0.4 })); // prettier-ignore
          win(e + q * hw, s * (D.n1 - 4.4), q > 0 ? 90 : 270, 0, roofAt(D.n1 - 4.4) + 1.1, 1.15, 1.1, k * q > 0 ? "lit" : "dark", { d: 0.05 }); // prettier-ignore
          lampOn(e + q * hw, s * (D.n1 - 4.4), q > 0 ? 90 : 270, 0, roofAt(D.n1 - 4.4) + 2, 1.5, WARM, 650, 0.5);
        }
      }
  }

  // ── the gondola's station: a stone hall front under the deck, the wheel, cabins over the cars' heads ──
  {
    const ps: Prim[] = [slab(-DECK.n, 0, 2 * DECK.n, 1.1, 0.24, "stone", { mat: Mat.Struct }), slab(-DECK.n, 1.1, 2 * DECK.n, 4.5, 0.08, "logs", { mat: Mat.Struct }), beam(-DECK.n, 5.5, 2 * DECK.n, 0.5, 0.3)]; // prettier-ignore
    for (let i = 0; i < 8; i++) {
      const u = (i - 3.5) * 5;
      if (i === 3 || i === 4) ps.push(...door(u, 3, 3.2));
      else win(DECK.e, 0, 90, u, 1.95, 1.7, 1.75, i % 3 ? "lit" : "shut", { shutters: true, d: 0.08, room: i === 2 || i === 5 ? 14 : 6 + i }); // prettier-ignore
      ps.push(beam(u + 2.3, 0, 0.42, 5.5, 0.26));
      if (i % 2) ps.push(...lantern(u + 2.5, 3.6));
      if (i % 2) lampOn(DECK.e, 0, 90, u + 2.5, 3.8, 1.1, AMBER, 1000);
    }
    ps.push(...word("GONDOLA", 4.3, 0.9, 0.3, "#ff6a4a"));
    ps.push(...snowline(-DECK.n, DECK.n, () => 0, -0.05, 0.7, 0.45, R));
    on(DECK.e, 0, 90, ps);
    // the ramps' sides: a timber edge along the top, posts to it, snow at the foot
    for (const k of [-1, 1]) {
      const h = (n: number) => { const u = 1 - Math.min(1, Math.max(0, (n - DECK.n) / DECK.run)); return -0.06 + (DECK.h + 0.06) * u * u * (3 - 2 * u); }; // prettier-ignore
      const l = Array.from({ length: 9 }, (_, i): P2 => [k * (DECK.n + (DECK.run * i) / 8), h(DECK.n + (DECK.run * i) / 8) - 0.02]); // prettier-ignore
      out.push(...verge(DECK.e + 0.1, l, 0.24, 0.42));
      const side: Prim[] = [];
      for (const n of [DECK.n + 0.3, DECK.n + 5, DECK.n + 9.7, DECK.n + 14.4]) side.push(beam(-k * n - 0.2, 0, 0.4, h(n + 0.3) - 0.1, 0.24)); // prettier-ignore
      const [a, b] = [-k * DECK.n, -k * (DECK.n + 21)].sort((p, q) => p - q);
      side.push(...snowline(a, b, () => 0, -0.05, 0.8, 0.5, R));
      on(DECK.e, 0, 90, side);
    }
    // the lift's hall over the deck: a roof on trusses out of the machine house in the wall, open to the yard; the wheel, the
    // ropes and the cars under it are the view's (src/view/lift.ts), which takes them out over the wall and up the mountain
    const W: Prim[] = [];
    const hw = 13,
      y0 = DECK.h,
      eave = 15.4;
    const sill = 9.35,
      roofAtZ = (z: number) => eave + 0.1 + 0.3 * (12 - z);
    W.push(slab(-hw, y0 + 0.02, 2 * hw, 1, 0.2, "stone", { mat: Mat.Struct }), slab(-hw, y0 + 1, 2 * hw, sill - y0 - 1, 0.08, "logs", { mat: Mat.Struct }), beam(-hw, sill - 0.1, 2 * hw, 0.3, 0.3)); // prettier-ignore
    // (the cars go out between n -10.6 and 1.6)
    W.push(slab(1.9, sill, hw - 1.9, roofAtZ(0) - sill - 0.3, 0.08, "larch", { mat: Mat.Struct }), slab(-hw, sill, hw - 10.9, roofAtZ(0) - sill - 0.3, 0.08, "larch", { mat: Mat.Struct })); // prettier-ignore
    for (const u of [-hw, -11.3, 1.7, 7.3, hw - 0.4]) {
      W.push(beam(u, y0, 0.4, roofAtZ(0) - y0 - 0.2, 0.26));
      W.push(strut([u + 0.2, roofAtZ(0) - 0.35, -0.3], [u + 0.2, roofAtZ(12) - 0.3, 12], 0.34), strut([u + 0.2, 10.2, 0.1], [u + 0.2, roofAtZ(8.2) - 0.45, 8.2], 0.3), strut([u + 0.2, roofAtZ(0) - 2.4, 0.1], [u + 0.2, roofAtZ(4) - 0.5, 4], 0.22)); // prettier-ignore
    }
    for (const z of [3.8, 8, 11.8]) W.push({ t: "box", p: [0, roofAtZ(z) - 0.12, z], s: [2 * hw + 1.6, 0.24, 0.24], mat: Mat.Struct, skin: "tiein" } as Prim); // prettier-ignore
    const plate = (h0: number, h1: number, inset: number, look: object, z0 = -4.5, z1 = 12.6): Prim => {
      const q = (u: number, z: number, h: number): P3 => [u, roofAtZ(z) + h, z];
      const [a, b, c, d] = [-hw - 1 - inset, hw + 1 + inset, z0, z1 + inset];
      const lo = [q(a, c, h0), q(b, c, h0), q(b, d, h0), q(a, d, h0)],
        hi = [q(a, c, h1), q(b, c, h1), q(b, d, h1), q(a, d, h1)];
      return { t: "hull", p: [0, 0, 0], faces: [lo, hi, ...[0, 1, 2, 3].map((k): P3[] => [lo[k], lo[(k + 1) % 4], hi[(k + 1) % 4], hi[k]])], ...look } as Prim; // prettier-ignore
    };
    W.push(plate(0, 0.2, 0, { mat: Mat.Struct, topMat: Mat.Struct, skin: "shakes" }), plate(0.2, 0.62, -0.1, { mat: Mat.Trim, topMat: Mat.Trim, skin: "drift" }, -4.5, 8.6)); // prettier-ignore
    W.push(slab(-hw - 1.05, roofAtZ(12.6) - 0.2, 2 * hw + 2.1, 0.45, 12.78, "joiste", { from: 12.62, mat: Mat.Struct }), ...icicleRun(-hw, 12.7, hw, 12.7, roofAtZ(12.6) - 0.15, R, { len: 0.9, gap: 0.6, fill: 0.45 })); // prettier-ignore
    W.push(...xf(word("GONDOLA", eave + 0.55, 1.5, 12.95, "#ffb060"), 0, 0, 0, 0));
    for (const u of [-9.6, 9.6]) W.push(fit(LFIT.front, u, y0 + 0.05, 2.5, 2.8, 0.24), ...lantern(u - 2, y0 + 2.3, 0.5), ...lantern(u + 2, y0 + 2.3, 0.5)); // prettier-ignore
    on(-HE, 0, 90, W);
    for (const u of [-5.2, -1.6, 4.4]) win(-HE, 0, 90, u, y0 + 1.2, 2.2, 1.7, "lit", { d: 0.1, room: 14 }); // prettier-ignore
    for (const n of [-10, -3.5, 3.5, 10])
      lights.push({ p: at(-93.5, eave - 0.9, n), color: WARM, power: 3600, r: 0.6 });
    for (const n of [-9.6, 9.6]) lights.push({ p: at(-98.6, y0 + 3, n), color: AMBER, power: 900, r: 0.3 });
    for (const n of [-9, 0, 9]) lights.push({ p: at(-84.5, 9.5, n), color: AMBER, power: 2400, r: 0.6 });
  }

  // ── the chalets: only their walls show between the snow on the roof and the snow at the door ──
  for (const s of [-1, 1])
    for (const f of [58, 74]) {
      const ps: Prim[] = [];
      const c = s * 40;
      const prof = (u: number) => { const a = Math.abs(u); return a < 2 ? 4 : a < 12 ? 4 - ((a - 2) * 3.5) / 10 : Math.max(0, 0.5 - ((a - 12) * 0.5) / 4); }; // prettier-ignore
      const line: P2[] = [-15, -13, -11, -8, -5, -2, 2, 5, 8, 11, 13, 15].map((u): P2 => [
        u,
        Math.max(0.02, prof(u) - 0.28),
      ]);
      for (let i = 0; i < line.length - 1; i++) {
        const [a, b] = [line[i], line[i + 1]];
        const g = (z: number): P3[] => [[a[0], 0, z], [b[0], 0, z], [b[0], b[1], z], [a[0], a[1], z]]; // prettier-ignore
        const A = g(-0.02),
          B = g(0.1);
        ps.push({ t: "hull", p: [0, 0, 0], faces: [A, B, ...[0, 1, 2, 3].map((q): P3[] => [A[q], A[(q + 1) % 4], B[(q + 1) % 4], B[q]])], ...LOGS } as Prim); // prettier-ignore
      }
      const to = f === 58 ? 270 : 90;
      win(f, c, to, -2.3, 1.3, 1.35, 1.4, "lit", { shutters: true });
      win(f, c, to, 2.3, 1.3, 1.35, 1.4, s > 0 ? "lit" : "dark", { shutters: true });
      win(f, c, to, -6, 0.95, 0.95, 1, "shut");
      ps.push(fit(LFIT.room, 5.6, 0, 1.3, 2.1, 0.22));
      for (const u of [-8, 0, 8]) ps.push(beam(u - 0.16, 0, 0.32, prof(u) - 0.3, 0.22));
      // (trodden away at the door)
      ps.push(...lantern(0, 2.3), ...snowline(-13, 4.5, () => 0, -0.05, 0.7, 0.5, R), ...snowline(6.8, 13, () => 0, -0.05, 0.7, 0.5, R)); // prettier-ignore
      on(f, c, f === 58 ? 270 : 90, ps);
      lampOn(f, c, f === 58 ? 270 : 90, 0, 2.5, 1.1, AMBER, 1000);
      // (barge boards under the snow's edge)
      const k = f === 58 ? [f - 0.24, f + 0.04] : [f - 0.04, f + 0.24];
      out.push(...verge((k[0] + k[1]) / 2, [-16, -12, -2, 2, 12, 16].map((u): P2 => [c + u, prof(u) + 0.012]), 0.28, 0.34)); // prettier-ignore
    }

  // ── the square's fire ──
  for (let i = 0; i < 7; i++) out.push({ t: "box", p: at(66 + (R() - 0.5) * 4, 2.62, (R() - 0.5) * 2), s: [0.3, 0.3, 2.6], yaw: R() * 180, tilt: [(R() - 0.5) * 24, 0], mat: Mat.Struct, skin: "pine" } as Prim); // prettier-ignore
  {
    const o: P2[] = [[62, -3], [70, -3], [72, 0], [70, 3], [62, 3], [60, 0]]; // prettier-ignore
    o.forEach(([e0, n0], i) => {
      const [e1, n1] = o[(i + 1) % 6];
      const l = dm.hypot(e1 - e0, n1 - n0);
      // (out of the side: to the right of the way round)
      const to = (dm.atan2(n1 - n0, -(e1 - e0)) * 180) / Math.PI;
      on((e0 + e1) / 2, (n0 + n1) / 2, to, [
        slab(-l / 2 - 0.1, 2.36, l + 0.2, 0.3, 0.16, "stone", { mat: Mat.Struct, from: -0.5 }),
      ]);
    });
  }
  {
    // (one drift all the way round it, here higher and there lower)
    const o: P2[] = [[62, -3], [70, -3], [72, 0], [70, 3], [62, 3], [60, 0]]; // prettier-ignore
    const ring = o.flatMap(([e, n], i): P2[] => [0, 0.25, 0.5, 0.75].map((t): P2 => [e + (o[(i + 1) % 6][0] - e) * t, n + (o[(i + 1) % 6][1] - n) * t])); // prettier-ignore
    const N = ring.length;
    const hs = ring.map((_, i) => 0.3 + 0.2 * dm.sin((i / N) * 12.566 + 1) + 0.12 * dm.sin((i / N) * 31.416));
    const row = (k: number, y: (h: number) => number): P3[] =>
      Array.from({ length: N + 1 }, (_, i) => {
        const [e, n] = ring[i % N],
          l = dm.hypot(e - 66, n),
          h = hs[i % N];
        const g = 1 + (k * (0.7 + 1.1 * h)) / l;
        return at(66 + (e - 66) * g, y(h), n * g);
      });
    out.push({ t: "patch", p: [0, 0, 0], rows: [row(-0.2, (h) => h * 1.1), row(0.3, (h) => h * 0.75), row(0.9, (h) => h * 0.25), row(1.6, () => -0.05)], mat: Mat.Trim, skin: "drift" } as Prim); // prettier-ignore
  }
  lights.push({ p: at(66, 5.6, 0), color: FIRE, power: 15000, r: 0.9, tag: "fire" });

  // ── the yard's four corners behind the banks: logs laid up between posts, a flood over each ──
  for (const se of [-1, 1])
    for (const sn of [-1, 1]) {
      const l = dm.hypot(16, 16),
        to = (dm.atan2(-se, -sn) * 180) / Math.PI;
      const ps: Prim[] = [slab(-l / 2, 2, l, 8, 0.1, "larch", { mat: Mat.Struct }), ...snowline(-l / 2, l / 2, () => 10, -0.6, 0.3, 0.4, R)]; // prettier-ignore
      for (let i = 0; i <= 5; i++) ps.push(beam((i / 5 - 0.5) * l - 0.22, 2, 0.44, 8.15, 0.34));
      ps.push(slab(-0.05, 9.9, 0.1, 1.3, 0.1, "iron", { from: -0.05 }), slab(-0.06, 11.1, 0.12, 0.12, 1.1, "iron", { from: -0.05 })); // prettier-ignore
      ps.push({ t: "box", p: [0, 11, 1.1], s: [0.9, 0.24, 0.5], tilt: [24, 0], mat: Mat.Rail, skin: "iron", tint: "#3a3e42" } as Prim, { t: "box", p: [0, 10.88, 1.14], s: [0.76, 0.06, 0.38], tilt: [24, 0], mat: Mat.Glow, tint: WARM } as Prim); // prettier-ignore
      on(se * 92, sn * 86, to, ps);
      lampOn(se * 92, sn * 86, to, 0, 10.7, 1.6, WARM, 5200, 0.5);
    }

  // ── the avalanche watch: steel barriers along the edge, poles with lamps down both sides of the chute ──
  const edge: Prim[] = [];
  const RUST: Look = { mat: Mat.Rail, skin: "iron", tint: "#8a6a52" };
  for (let e = -42; e <= 42; e += 6) {
    // (every slide has gone over it: bent down the nearer the middle, rails torn off, lengths of it gone)
    const hit = Math.max(0, 1 - Math.abs(e + 3) / 26),
      y = land(e, HN) + 0.4,
      lean = 14 + hit * 46 * (0.6 + 0.5 * R());
    if (hit > 0.75 && R() < 0.4) continue;
    edge.push({ t: "box", p: at(e, y + 0.9 * (1 - 0.5 * hit), HN + 0.8 - hit), s: [0.22, 2.8, 0.22], tilt: [-lean, (R() - 0.5) * 30 * hit], ...RUST } as Prim); // prettier-ignore
    if (e < 42)
      for (const h of [0.5, 1.05, 1.6]) {
        if (R() < hit * 0.8) continue;
        const c = dm.cos((lean * Math.PI) / 180);
        edge.push({ t: "box", p: at(e + 3, (y + land(e + 6, HN) + 0.4) / 2 + h * (0.35 + 0.65 * c), HN + 0.8 - hit - h * (1 - c) * 0.9), s: [6.1, 0.18, 0.1], tilt: [-lean, (R() - 0.5) * 16 * hit], ...RUST, tint: h > 1.5 ? "#c0563e" : "#8a6a52" } as Prim); // prettier-ignore
      }
  }
  // who comes up the slope reads it twice: boards either side of the run-out, and a third where the porch looks at it
  for (const [e, n, to] of [
    [-51, 70, 150],
    [51, 70, 210],
    [-52.5, 88, 150],
    [52.5, 88, 210],
  ]) {
    // prettier-ignore
    const y = land(e, n);
    const ps: Prim[] = [
      { ...slab(-1.25, 1.5, 2.5, 2.5, 0.09, "signs", { pic: pic(11, 6), from: 0.03 }), flush: false } as Prim,
      { ...slab(-1.35, 1.4, 2.7, 2.7, 0.03, "hut", { from: -0.05, mat: Mat.Struct }), flush: false } as Prim,
      ...[-1.1, 0.95].map(
        (u) =>
          ({ ...slab(u, -0.4, 0.15, 4.4, -0.05, "upright", { from: -0.2, mat: Mat.Struct }), flush: false }) as Prim,
      ),
      ...snowline(-1.35, 1.35, () => 4.1, -0.2, 0.14, 0.24, R, true),
      ...drifted(-1.6, 1.6, () => 0, 0.4, 1.1, R),
    ];
    on(e, n, to, ps, y);
  }
  out.push(...edge);
  for (const s of [-1, 1])
    for (let n = 92; n > 44; n -= 9) {
      const e = s * 47.5,
        y = land(e, n);
      const pole: Prim = { t: "cyl", p: at(e, y - 0.3, n), r: 0.07, h: 2.9, seg: 6, mat: Mat.Rail, skin: "crash" };
      // (bamboo: it gives, a car drives through it; a small lamp on each)
      out.push(pole, { t: "box", p: at(e, y + 2.1, n), s: [0.5, 0.5, 0.06], tilt: [0, 45], mat: Mat.Rail, skin: "signs", pic: pic(11, 6) } as Prim, { t: "cyl", p: at(e, y + 2.6, n), r: 0.09, h: 0.18, seg: 6, mat: Mat.Glow, tint: "#ff8a3c" } as Prim); // prettier-ignore
    }
  // ── piste floods on masts behind the wall: the corners, the slope, the way past the chalets ──
  for (const [e, n, te, tn, k] of [
    [-97, -97, -66, -66, 1.15],
    [97, -97, 66, -66, 1.15],
    [-102.5, 74, -70, 58, 0.8],
    [102.5, 74, 70, 58, 0.8],
    [0, -97.5, 2, -60, 0.75],
    [-102.5, -52, -82, -84, 1.7],
    [102.5, -52, 82, -84, 1.7],
    [-50, -97.5, -88, -78, 1.5],
    [50, -97.5, 88, -78, 1.5],
  ]) {
    // prettier-ignore
    const y = 16.5;
    out.push({ t: "cyl", p: at(e, 9.5, n), r: 0.16, h: y - 9.2, seg: 8, mat: Mat.Struct, skin: "upright" } as Prim);
    const to = (dm.atan2(te - e, tn - n) * 180) / Math.PI;
    const ps: Prim[] = [{ t: "box", p: [0, 0.1, 0.1], s: [2.6, 0.16, 0.16], mat: Mat.Struct, skin: "tiein" } as Prim];
    for (const u of [-0.85, 0, 0.85]) ps.push({ t: "box", p: [u, -0.15, 0.3], s: [0.62, 0.5, 0.3], tilt: [32, 0], ...RUST, tint: "#3a4440" } as Prim, { t: "box", p: [u, -0.25, 0.45], s: [0.52, 0.4, 0.05], tilt: [32, 0], mat: Mat.Glow, tint: "#ffe9c8" } as Prim); // prettier-ignore
    on(e, n, to, ps, y);
    lights.push({ p: at(e, y - 0.3, n), at: at(te, 0, tn), color: "#ffe6c4", power: 125000 * k, angle: 84, r: 0.6, tag: "piste" } as Lamp); // prettier-ignore
  }
  for (const [x, y, z] of WATCH)
    out.push(
      { t: "cyl", p: [x, 12.9, z], r: 0.11, h: y - 13.1, seg: 8, mat: Mat.Rail, skin: "iron" },
      { t: "cyl", p: [x, y - 0.24, z], r: 0.24, h: 0.42, seg: 10, mat: Mat.Rail, skin: "iron", tint: "#c03020" },
    );
  for (const [e, n, l, to, d] of [[-62, 46, 7.5, 30, 2], [46, -52, 7.5, 160, 2], [88, 24, 7, 270, 1.6], [88, -24, 7, 270, 1.6], [-67.4, 49.1, 6.4, 30, 1.5]]) // prettier-ignore
    on(e, n, to, drifted(-l / 2, l / 2, () => 0, 0.42, 1.7 + d * 0.5, R).map((p) => ({ ...p, p: [0, 0, d * 0.55] }) as Prim), land(e, n)); // prettier-ignore
  // the yard's wall lamps
  for (const l of yardLamps(HE, HN, wallGround)) lights.push({ ...l, r: 0.3 });
  const all = deco(out.map((p) => ({ ...p, tag: p.tag ?? "lodge" })));
  return { prims: named("lodge", all), lights, windows, panes };
}
/** Fires (x, y, z of the foot, half width, height), for src/view/env/flames.ts: the hearth's four mouths, the square's. */
export const FIRES: [number, number, number, number, number][] = [
  [8, 0.75, 3.05, 1.1, 1.5],
  [8, 0.75, -3.05, 1.1, 1.5],
  [12.05, 0.75, 0, 0.85, 1.4],
  [3.95, 0.75, 0, 0.85, 1.4],
  [-66, 2.6, 0, 1.7, 3],
];
/** Where the rotating lamps over the chute stand (src/view/slideView.ts turns them on). */
export const WATCH: P3[] = [at(-53, 14.6, 95.4), at(53, 14.6, 95.4), at(-97, 14.6, 95.4), at(97, 14.6, 95.4)];

/** A straight member from a to b. */
function strut(a: P3, b: P3, th: number): Prim {
  const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]],
    flat = dm.hypot(d[0], d[2]);
  return { t: "box", p: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2], s: [th, th, dm.hypot(flat, d[1])], tilt: [(-dm.atan2(d[1], flat) * 180) / Math.PI, 0], yaw: flat < 1e-6 ? 0 : (dm.atan2(d[0], d[2]) * 180) / Math.PI, ...IN } as Prim; // prettier-ignore
}
const strutL = strut;
