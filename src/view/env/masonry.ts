// Buildings made of their parts (the Station's outside, stationShell.ts): walls with real openings in them, reveals, mouldings that
// go round a corner in one piece, iron casements, letters. Everything is laid out on a Face: u to the right as one stands
// before it, y up, d out of the wall. Stone is drawn in courses over the world (kit.ts COURSED), so no joint starts again at a piece.
import type { Panes } from "./panes.ts";
import * as THREE from "three";
import { as } from "./envTex.ts";
import { Builder, type Lamp, type V3 } from "./kit.ts";

/** A colour as one picks it, made linear once (kit.ts lin does it twice: dark and garish), at the strength of real walls. */
export const rgb = (hex: string): V3 => {
  const c = new THREE.Color(hex);
  return [c.r * 0.62, c.g * 0.62, c.b * 0.62];
};
const HEWN = new WeakSet<V3>();
/** The Station's limestone in this tone: whatever is built of it is drawn as dressed stone (smooth where no Look says else). */
export const hewn = (hex: string): V3 => {
  const c = as("render", rgb(hex));
  HEWN.add(c);
  return c;
};
/** A Builder whose quads may be triangles (first and last corner the same: the kit takes its normal from those two). */
export class Works extends Builder {
  override small = 1.4;
  // (hundreds of lamps, a hundred thousand small pieces: which of them reach a cell of 9 m is worked out once a cell)
  private cells = new Map<number, Lamp[]>();
  private last = -1;
  private reach?: Float64Array;
  private list: Lamp[] = [];
  protected override near(x: number, y: number, z: number): readonly Lamp[] {
    const C = 9,
      i = Math.floor(x / C),
      j = Math.floor(y / C),
      k = Math.floor(z / C),
      key = ((i + 512) * 1024 + (k + 512)) * 256 + j + 64;
    if (key === this.last) return this.list;
    this.last = key;
    let l = this.cells.get(key);
    if (!l) {
      const lamps = this.bake.lamps ?? [];
      // (how far each of them carries: what would add less than a hundredth of daylight is left out)
      const R = (this.reach ??= Float64Array.from(lamps, (q) => {
        const top = Math.max(...q.col);
        let d = 0;
        while (d < 8 && (top * (1 - d / 8)) / (d * d + 1) > 0.012) d += 0.25;
        return (d * q.r) ** 2;
      }));
      const [cx, cy, cz] = [(i + 0.5) * C, (j + 0.5) * C, (k + 0.5) * C];
      l = [];
      for (let q = 0; q < lamps.length; q++) {
        const at = lamps[q].p,
          ex = Math.max(0, Math.abs(at[0] - cx) - C / 2),
          ez = Math.max(0, Math.abs(at[2] - cz) - C / 2);
        if (ex * ex + ez * ez > R[q]) continue;
        const ey = Math.max(0, Math.abs(at[1] - cy) - C / 2);
        if (ex * ex + ey * ey + ez * ez < R[q]) l.push(lamps[q]);
      }
      this.cells.set(key, l);
    }
    return (this.list = l);
  }
  override quad(a: V3, b: V3, c: V3, d: V3, alb: V3, want: V3 | null, o?: Parameters<Builder["quad"]>[6]): void {
    if (!o?.fac && HEWN.has(alb)) o = { ...o, fac: [27, 0] };
    if (a[0] === d[0] && a[1] === d[1] && a[2] === d[2]) super.quad(b, c, d, d, alb, want, o);
    else super.quad(a, b, c, d, alb, want, o);
  }
}

/** What is built into: solid pieces, glass. */
export interface Site {
  b: Builder;
  g: Panes;
  /** Balusters to be drawn as one, many times (balusters.ts); without it they are turned on the spot. */
  turned?: Turned[];
}
/** A baluster: its foot, its height, the way its balustrade looks. */
export interface Turned {
  p: V3;
  h: number;
  n: V3;
}
/** Its outline: radius and height, as shares of its height. */
export const TURNED: [number, number][] = [[0.13, 0], [0.13, 0.07], [0.075, 0.12], [0.1, 0.18], [0.145, 0.32], [0.12, 0.46], [0.062, 0.66], [0.055, 0.76], [0.095, 0.8], [0.07, 0.85], [0.125, 0.92], [0.125, 1]]; // prettier-ignore
export interface Look {
  /** Stone: the height of its courses (m; 0: smooth). Leave out for anything else. */
  h?: number;
  /** How it is dressed (kit.ts HEWN_GLSL): 0 ashlar, 1 rusticated, 2 the carved frieze, h high, 3 ashlar over a rusticated foot. */
  cut?: number;
  lit?: number;
  emit?: boolean;
  sub?: number;
}
export type P3 = [u: number, y: number, d: number];
const opt = (o: Look) => ({
  sub: o.sub ?? 9,
  lit: o.lit,
  emit: o.emit,
  fac: o.h === undefined ? undefined : ([27, o.h + 4 * (o.cut ?? 0)] as [number, number]),
});

export class Face {
  readonly b: Builder;
  private r: [number, number];
  /** A point of it on the ground plan, the way it looks. */
  constructor(
    readonly site: Site,
    readonly ox: number,
    readonly oz: number,
    readonly nx: number,
    readonly nz: number,
  ) {
    this.b = site.b;
    this.r = [nz, -nx];
  }
  P(u: number, y: number, d: number): V3 {
    return [this.ox + this.r[0] * u + this.nx * d, y, this.oz + this.r[1] * u + this.nz * d];
  }
  /** A direction. */
  D(u: number, y: number, d: number): V3 {
    return [this.r[0] * u + this.nx * d, y, this.r[1] * u + this.nz * d];
  }
  quad(a: P3, b: P3, c: P3, d: P3, col: V3, want: P3, o: Look = {}): void {
    this.b.quad(this.P(...a), this.P(...b), this.P(...c), this.P(...d), col, this.D(...want), opt(o));
  }
  rect(u0: number, u1: number, y0: number, y1: number, d: number, col: V3, o: Look = {}): void {
    if (u1 - u0 < 1e-3 || y1 - y0 < 1e-3) return;
    this.quad([u0, y0, d], [u1, y0, d], [u1, y1, d], [u0, y1, d], col, [0, 0, 1], o);
  }
  /** faces: f(ront) l r t(op) b(ottom) k (its back). */
  box(
    u0: number,
    u1: number,
    y0: number,
    y1: number,
    d0: number,
    d1: number,
    col: V3,
    o: Look = {},
    faces = "flrtb",
  ): void {
    if (faces.includes("f")) this.rect(u0, u1, y0, y1, d1, col, o);
    if (faces.includes("l")) this.quad([u0, y0, d0], [u0, y0, d1], [u0, y1, d1], [u0, y1, d0], col, [-1, 0, 0], o);
    if (faces.includes("r")) this.quad([u1, y0, d0], [u1, y0, d1], [u1, y1, d1], [u1, y1, d0], col, [1, 0, 0], o);
    if (faces.includes("t")) this.quad([u0, y1, d0], [u1, y1, d0], [u1, y1, d1], [u0, y1, d1], col, [0, 1, 0], o);
    if (faces.includes("b")) this.quad([u0, y0, d0], [u1, y0, d0], [u1, y0, d1], [u0, y0, d1], col, [0, -1, 0], o);
    if (faces.includes("k")) this.quad([u0, y0, d0], [u1, y0, d0], [u1, y1, d0], [u0, y1, d0], col, [0, 0, -1], o);
  }
  /** A strip lying in the face from (u0, y0) to (u1, y1), w wide, from d0 out to d1. */
  strip(
    u0: number,
    y0: number,
    u1: number,
    y1: number,
    w: number,
    d0: number,
    d1: number,
    col: V3,
    o: Look = {},
    sides = true,
  ): void {
    const l = Math.hypot(u1 - u0, y1 - y0) || 1;
    const a = (-(y1 - y0) / l) * (w / 2),
      c = ((u1 - u0) / l) * (w / 2);
    this.quad(
      [u0 - a, y0 - c, d1],
      [u1 - a, y1 - c, d1],
      [u1 + a, y1 + c, d1],
      [u0 + a, y0 + c, d1],
      col,
      [0, 0, 1],
      o,
    );
    if (sides)
      for (const s of [-1, 1])
        this.quad([u0 + a * s, y0 + c * s, d0], [u1 + a * s, y1 + c * s, d0], [u1 + a * s, y1 + c * s, d1], [u0 + a * s, y0 + c * s, d1], col, [a * s, c * s, 0], o); // prettier-ignore
  }
}

/** An opening: its middle, width, foot, and its head (an arch springs there, or a straight lintel lies on it). */
export interface Hole {
  c: number;
  w: number;
  foot: number;
  head: number;
  arch?: boolean;
}
const arc = (h: Hole, r: number, j: number, K: number): [number, number] => {
  const a = Math.PI * (1 - j / K);
  return [h.c + Math.cos(a) * r, h.head + Math.sin(a) * r];
};

/** A wall from u0 to u1, y0 to y1 at d, `deep` thick where it is cut open (0: no reveals). */
export function wall(
  f: Face,
  u0: number,
  u1: number,
  y0: number,
  y1: number,
  d: number,
  deep: number,
  holes: Hole[],
  col: V3,
  jamb: V3,
  o: Look,
  K = 12,
): void {
  let at = u0;
  const j: Look = { ...o, h: o.h === undefined ? undefined : 0, cut: 0 };
  for (const h of holes.slice().sort((a, b) => a.c - b.c)) {
    const [l, r] = [h.c - h.w / 2, h.c + h.w / 2];
    f.rect(at, l, y0, y1, d, col, o);
    at = r;
    f.rect(l, r, y0, h.foot, d, col, o);
    if (h.arch)
      for (let i = 0; i < K; i++) {
        const [a, b] = [arc(h, h.w / 2, i, K), arc(h, h.w / 2, i + 1, K)];
        f.quad([a[0], a[1], d], [b[0], b[1], d], [b[0], y1, d], [a[0], y1, d], col, [0, 0, 1], o);
        if (deep)
          f.quad([a[0], a[1], d - deep], [b[0], b[1], d - deep], [b[0], b[1], d], [a[0], a[1], d], jamb, [h.c - (a[0] + b[0]) / 2, h.head - (a[1] + b[1]) / 2, 0], j); // prettier-ignore
      }
    else {
      f.rect(l, r, h.head, y1, d, col, o);
      if (deep)
        f.quad([l, h.head, d - deep], [r, h.head, d - deep], [r, h.head, d], [l, h.head, d], jamb, [0, -1, 0], j);
    }
    if (!deep) continue;
    f.quad([l, h.foot, d - deep], [l, h.foot, d], [l, h.head, d], [l, h.head, d - deep], jamb, [1, 0, 0], j);
    f.quad([r, h.foot, d - deep], [r, h.foot, d], [r, h.head, d], [r, h.head, d - deep], jamb, [-1, 0, 0], j);
    f.quad([l, h.foot, d - deep], [r, h.foot, d - deep], [r, h.foot, d], [l, h.foot, d], jamb, [0, 1, 0], j);
  }
  f.rect(at, u1, y0, y1, d, col, o);
}

/** A keystone: a wedge with a leaf down its face and a scroll at its foot. */
function keystone(
  f: Face,
  c: number,
  y0: number,
  y1: number,
  k: number,
  d: number,
  out: number,
  col: V3,
  o: Look,
): void {
  const t = k * 0.7,
    e = d + out;
  f.quad([c - t, y0, e], [c + t, y0, e], [c + k, y1, e], [c - k, y1, e], col, [0, 0, 1], o);
  for (const s of [-1, 1]) f.quad([c + s * t, y0, d], [c + s * t, y0, e], [c + s * k, y1, e], [c + s * k, y1, d], col, [s, 0, 0], o); // prettier-ignore
  f.quad([c - k, y1, d], [c + k, y1, d], [c + k, y1, e], [c - k, y1, e], col, [0, 1, 0], o);
  f.quad([c - t, y0, d], [c + t, y0, d], [c + t, y0, e], [c - t, y0, e], col, [0, -1, 0], o);
  const l = y1 - y0;
  f.box(c - k - 0.06, c + k + 0.06, y1 - l * 0.14, y1 + 0.05, d, e + 0.1, col, o, "flrtb");
  feather(f, c, y1 - l * 0.16, -Math.PI / 2, l * 0.7, k * 0.95, e, l * 0.12, col, o);
  roll(f, c - t * 0.95, c + t * 0.95, y0 + l * 0.12, l * 0.12, e, col, o);
}
/** A small cylinder lying across a face: a scroll seen from the front. */
export function roll(
  f: Face,
  u0: number,
  u1: number,
  y: number,
  r: number,
  d: number,
  col: V3,
  o: Look = { h: 0 },
): void {
  const N = 6,
    at = (k: number): [number, number] => [y + Math.cos((k / N) * Math.PI) * r, d + Math.sin((k / N) * Math.PI) * r];
  for (let k = 0; k < N; k++) {
    const [a, b] = [at(k), at(k + 1)];
    f.quad([u0, a[0], a[1]], [u1, a[0], a[1]], [u1, b[0], b[1]], [u0, b[0], b[1]], col, [0, (a[0] + b[0]) / 2 - y, (a[1] + b[1]) / 2 - d], o); // prettier-ignore
    for (const [u, s] of [[u0, -1], [u1, 1]]) f.quad([u, y, d], [u, a[0], a[1]], [u, b[0], b[1]], [u, y, d], col, [s, 0, 0], o); // prettier-ignore
  }
}
/** A feather, a leaf, a grain of wheat: long and pointed, a ridge down its middle, lying on a face at d. ang: the way it points. */
export function feather(
  f: Face,
  u: number,
  y: number,
  ang: number,
  len: number,
  w: number,
  d: number,
  rise: number,
  col: V3,
  o: Look = { h: 0 },
): void {
  const [c, s] = [Math.cos(ang), Math.sin(ang)];
  const P = (a: number, b: number, e: number): P3 => [
    u + c * a * len - s * b * w,
    y + s * a * len + c * b * w,
    d + e * rise,
  ];
  const at: [number, number, number][] = [[0, 0.3, 0.5], [0.35, 0.5, 1], [0.78, 0.42, 0.95], [1, 0, 0.45]]; // prettier-ignore
  for (let i = 0; i < 3; i++) {
    const [[a0, b0, e0], [a1, b1, e1]] = [at[i], at[i + 1]];
    for (const q of [-1, 1]) {
      const want: P3 = [-s * q * rise, c * q * rise, w * 0.5];
      f.quad(P(a0, q * b0, 0), P(a0, 0, e0), P(a1, 0, e1), P(a1, q * b1, 0), col, want, o);
    }
  }
}
/** An acanthus leaf standing against a bell: up, out, and its tip turned over. */
export function acanthus(
  f: Face,
  u: number,
  y: number,
  w: number,
  h: number,
  d: number,
  col: V3,
  o: Look = { h: 0 },
): void {
  const at: [number, number, number][] = [[0, 0.4, 0.02], [0.45, 0.52, 0.1], [0.85, 0.42, 0.3], [1, 0.26, 0.46], [0.86, 0.06, 0.56]]; // prettier-ignore
  for (let i = 0; i < 4; i++) {
    const [[y0, b0, e0], [y1, b1, e1]] = [at[i], at[i + 1]];
    for (const q of [-1, 1])
      f.quad([u + q * b0 * w, y + y0 * h, d + e0 * h], [u, y + y0 * h, d + (e0 + 0.13) * h], [u, y + y1 * h, d + (e1 + 0.13) * h], [u + q * b1 * w, y + y1 * h, d + e1 * h], col, i === 3 ? [q * 0.3, 0.2, 1] : [q * 0.3, i > 1 ? -0.6 : 0, 1], o); // prettier-ignore
  }
}
/** A volute on a face: a band wound in on itself round an eye. */
export function volute(
  f: Face,
  u: number,
  y: number,
  r: number,
  way: number,
  d: number,
  out: number,
  col: V3,
  o: Look = { h: 0 },
): void {
  const N = 14,
    at = (k: number): [number, number] => {
      const a = Math.PI / 2 - way * (k / N) * Math.PI * 3.2,
        q = r * (1 - 0.74 * (k / N));
      return [u + Math.cos(a) * q * 0.86, y + Math.sin(a) * q * 0.86];
    };
  const D = 10;
  for (let k = 0; k < D; k++) {
    const [a, b] = [(k / D) * Math.PI * 2, ((k + 1) / D) * Math.PI * 2];
    const [p, q] = [[u + Math.cos(a) * r, y + Math.sin(a) * r], [u + Math.cos(b) * r, y + Math.sin(b) * r]]; // prettier-ignore
    f.quad(
      [u, y, d + out * 0.55],
      [p[0], p[1], d + out * 0.55],
      [q[0], q[1], d + out * 0.55],
      [u, y, d + out * 0.55],
      col,
      [0, 0, 1],
      o,
    );
    f.quad(
      [p[0], p[1], d],
      [q[0], q[1], d],
      [q[0], q[1], d + out * 0.55],
      [p[0], p[1], d + out * 0.55],
      col,
      [p[0] - u, p[1] - y, 0],
      o,
    );
  }
  for (let k = 0; k < N; k++) {
    const [a, b] = [at(k), at(k + 1)];
    f.strip(a[0], a[1], b[0], b[1], r * 0.2, d + out * 0.55, d + out, col, o);
  }
  f.box(u - r * 0.16, u + r * 0.16, y - r * 0.16, y + r * 0.16, d + out * 0.5, d + out * 1.15, col, o);
}
/** An urn on its foot, lidded, with two handles; k: its scale (2 m tall at 1). */
export function urn(
  b: Builder,
  x: number,
  y: number,
  z: number,
  k: number,
  seg: number,
  col: V3,
  hand: [number, number] = [1, 0],
): void {
  const prof: [number, number][] = [[0.36, 0], [0.36, 0.09], [0.24, 0.14], [0.13, 0.24], [0.17, 0.33], [0.36, 0.5], [0.48, 0.72], [0.52, 0.94], [0.49, 1.06], [0.56, 1.08], [0.56, 1.14], [0.36, 1.22], [0.27, 1.34], [0.4, 1.46], [0.44, 1.5], [0.42, 1.55], [0.28, 1.66], [0.12, 1.74], [0.1, 1.8], [0.14, 1.88], [0.02, 1.99]]; // prettier-ignore
  b.lathe(x, z, prof.map(([r, v]) => [r * k, y + v * k]), seg, col); // prettier-ignore
  // gadroons round its belly
  for (let i = 0; i < seg; i++) {
    const a = ((i + 0.5) / seg) * Math.PI * 2;
    const p = (r: number, v: number): V3 => [x + Math.cos(a) * r * k, y + v * k, z + Math.sin(a) * r * k];
    b.bar(p(0.35, 0.47), p(0.49, 0.72), 0.03 * k, col);
  }
  for (const s of [-1, 1]) {
    const arc = [[0.5, 1.1], [0.68, 1.16], [0.74, 1.3], [0.66, 1.42], [0.42, 1.44]]; // prettier-ignore
    for (let i = 0; i < 4; i++) {
      const q = (j: number): V3 => [
        x + s * hand[0] * arc[j][0] * k,
        y + arc[j][1] * k,
        z + s * hand[1] * arc[j][0] * k,
      ];
      b.bar(q(i), q(i + 1), 0.045 * k, col);
    }
  }
}

/** The moulding round an opening, w wide, standing `out` of the wall at d; a keystone where it is an arch, a sill. */
export function surround(
  f: Face,
  h: Hole,
  w: number,
  d: number,
  out: number,
  col: V3,
  o: Look = { h: 0 },
  K = 12,
  sill = true,
): void {
  const r = h.w / 2,
    foot = h.foot;
  for (const s of [-1, 1])
    f.box(h.c + (s < 0 ? -r - w : r), h.c + (s < 0 ? -r : r + w), foot, h.head, d, d + out, col, o, "flr");
  if (h.arch) {
    for (let i = 0; i < K; i++) {
      const [a, b, c, e] = [arc(h, r, i, K), arc(h, r, i + 1, K), arc(h, r + w, i + 1, K), arc(h, r + w, i, K)];
      f.quad(
        [a[0], a[1], d + out],
        [b[0], b[1], d + out],
        [c[0], c[1], d + out],
        [e[0], e[1], d + out],
        col,
        [0, 0, 1],
        o,
      );
      const m: P3 = [(a[0] + b[0]) / 2 - h.c, (a[1] + b[1]) / 2 - h.head, 0];
      f.quad([e[0], e[1], d], [c[0], c[1], d], [c[0], c[1], d + out], [e[0], e[1], d + out], col, m, o);
      f.quad([a[0], a[1], d], [b[0], b[1], d], [b[0], b[1], d + out], [a[0], a[1], d + out], col, [-m[0], -m[1], 0], o);
    }
    if (w > 0.25)
      keystone(f, h.c, h.head + r - 0.15, h.head + r + w * 1.15, Math.max(0.35, w * 0.55), d, out * 1.9, col, o);
  } else f.box(h.c - r - w, h.c + r + w, h.head, h.head + w, d, d + out, col, o);
  if (sill) f.box(h.c - r - w - 0.12, h.c + r + w + 0.12, foot - 0.32, foot, d, d + out + 0.22, col, o);
}

/** Iron and glass in an opening, at d: a stout frame, `cols` lights across, a bar every `step` m, a fan in the arch. */
export function casement(
  f: Face,
  h: Hole,
  d: number,
  col: V3,
  o: { cols: number; step: number; bar?: number; glass?: number; K?: number; fan?: number },
): void {
  const r = h.w / 2,
    t = o.bar ?? 0.07,
    K = o.K ?? 12,
    big = t * 1.9;
  const one = (u0: number, y0: number, u1: number, y1: number, w: number) =>
    f.strip(u0, y0, u1, y1, w, d - 0.05, d + w * 0.55, col, { sub: 1e3 });
  one(h.c - r + big / 2, h.foot, h.c - r + big / 2, h.head, big);
  one(h.c + r - big / 2, h.foot, h.c + r - big / 2, h.head, big);
  one(h.c - r, h.foot + big / 2, h.c + r, h.foot + big / 2, big);
  one(h.c - r, h.head, h.c + r, h.head, big);
  for (let i = 1; i < o.cols; i++) {
    const u = h.c - r + (h.w * i) / o.cols;
    one(u, h.foot, u, h.head, o.cols % 2 === 0 && i === o.cols / 2 ? big : t);
  }
  const rows = Math.max(1, Math.round((h.head - h.foot) / o.step));
  for (let i = 1; i < rows; i++) {
    const y = h.foot + ((h.head - h.foot) * i) / rows;
    one(h.c - r, y, h.c + r, y, t);
  }
  if (h.arch) {
    for (let i = 0; i < K; i++) {
      const [a, b] = [arc(h, r - big / 2, i, K), arc(h, r - big / 2, i + 1, K)];
      one(a[0], a[1], b[0], b[1], big);
    }
    const fan = o.fan ?? 6,
      ri = r * 0.36;
    for (let i = 0; i < 6; i++) {
      const [a, b] = [arc(h, ri, i, 6), arc(h, ri, i + 1, 6)];
      one(a[0], a[1], b[0], b[1], t);
    }
    for (let i = 1; i < fan; i++) {
      const [a, b] = [arc(h, ri, i, fan), arc(h, r - big / 2, i, fan)];
      one(a[0], a[1], b[0], b[1], t);
    }
  }
  if (o.glass !== undefined) pane(f, h, d - 0.02, o.glass, K);
}

/** The glass alone. */
export function pane(f: Face, h: Hole, d: number, kind = 0, K = 12): void {
  const r = h.w / 2,
    n = f.D(0, 0, 1);
  const at = (u: number, y: number): [V3, number, number] => [f.P(u, y, d), u, y];
  f.site.g.quad(at(h.c - r, h.foot), at(h.c + r, h.foot), at(h.c + r, h.head), at(h.c - r, h.head), n, kind);
  if (!h.arch) return;
  for (let i = 0; i < K; i++) {
    const [a, b] = [arc(h, r, i, K), arc(h, r, i + 1, K)];
    f.site.g.tri(at(h.c, h.head), at(b[0], b[1]), at(a[0], a[1]), n, kind);
  }
}

/** A moulding round a rectangle on the plan, its corners mitred: profile [out, y] from the bottom up. */
export function mould(
  b: Builder,
  r: { x0: number; x1: number; z0: number; z1: number },
  prof: [number, number][],
  col: V3,
  o: Look = { h: 0 },
  /** Which step of it is the carved frieze. */
  carved = -1,
): void {
  const at = (k: number, e: number, y: number): V3 => {
    const x = k === 0 || k === 3 ? r.x0 - e : r.x1 + e,
      z = k < 2 ? r.z0 - e : r.z1 + e;
    return [x, y, z];
  };
  const N: [number, number][] = [
    [0, -1],
    [1, 0],
    [0, 1],
    [-1, 0],
  ];
  for (let i = 0; i < prof.length - 1; i++) {
    const [e0, y0] = prof[i],
      [e1, y1] = prof[i + 1];
    for (let k = 0; k < 4; k++) {
      const q = (k + 1) % 4;
      b.quad(at(k, e0, y0), at(q, e0, y0), at(q, e1, y1), at(k, e1, y1), col, [N[k][0] * (y1 - y0), e0 - e1, N[k][1] * (y1 - y0)], opt(i === carved ? { sub: 14, h: y1 - y0, cut: 2 } : { sub: 14, ...o })); // prettier-ignore
    }
  }
}

/** A balustrade on a face: rail, plinth, posts at both ends, balusters between them. */
export function balustrade(
  f: Face,
  u0: number,
  u1: number,
  y: number,
  h: number,
  d: number,
  col: V3,
  step = 0.7,
  posts = true,
): void {
  const o: Look = { h: 0, sub: 14 };
  f.box(u0, u1, y, y + 0.24, d - 0.5, d, col, o, "ftk");
  f.box(u0, u1, y + h - 0.24, y + h, d - 0.55, d + 0.05, col, o, "ftbk");
  if (posts) for (const u of [u0, u1]) f.box(u - 0.42, u + 0.42, y, y + h + 0.14, d - 0.62, d + 0.12, col, o, "flrtk");
  const n = Math.max(1, Math.round((u1 - u0) / step));
  if (step > 0)
    for (let i = 0; i < n; i++) {
      const p = f.P(u0 + ((u1 - u0) * (i + 0.5)) / n, y + 0.24, d - 0.25),
        t = h - 0.48;
      if (f.site.turned) f.site.turned.push({ p, h: t, n: f.D(0, 0, 1) });
      else f.b.lathe(p[0], p[2], TURNED.filter((_, k) => k % 2 === 1 || k === 4).map(([r, v]) => [Math.min(r * t, 0.17), p[1] + v * t]), 7, col); // prettier-ignore
    }
  else f.box(u0, u1, y + 0.24, y + h - 0.24, d - 0.4, d - 0.1, col, o, "fk");
}

const FONT: Record<string, number[][]> = {
  A: [[0, 0, 0.5, 1, 1, 0], [0.2, 0.36, 0.8, 0.36]],
  B: [[0, 0, 0, 1, 0.7, 1, 0.95, 0.78, 0.7, 0.53, 0, 0.53], [0.7, 0.53, 1, 0.28, 0.75, 0, 0, 0]],
  C: [[1, 0.78, 0.75, 1, 0.25, 1, 0, 0.75, 0, 0.25, 0.25, 0, 0.75, 0, 1, 0.22]],
  D: [[0, 0, 0, 1, 0.62, 1, 1, 0.72, 1, 0.28, 0.62, 0, 0, 0]],
  E: [[1, 1, 0, 1, 0, 0, 1, 0], [0, 0.52, 0.8, 0.52]],
  F: [[1, 1, 0, 1, 0, 0], [0, 0.52, 0.8, 0.52]],
  G: [[1, 0.78, 0.75, 1, 0.25, 1, 0, 0.75, 0, 0.25, 0.25, 0, 0.75, 0, 1, 0.25, 1, 0.46, 0.58, 0.46]],
  H: [[0, 0, 0, 1], [1, 0, 1, 1], [0, 0.52, 1, 0.52]],
  I: [[0.5, 0, 0.5, 1]],
  K: [[0, 0, 0, 1], [1, 1, 0, 0.4], [0.32, 0.6, 1, 0]],
  L: [[0, 1, 0, 0, 0.95, 0]],
  M: [[0, 0, 0, 1, 0.5, 0.3, 1, 1, 1, 0]],
  N: [[0, 0, 0, 1, 1, 0, 1, 1]],
  O: [[0.28, 0, 0, 0.26, 0, 0.74, 0.28, 1, 0.72, 1, 1, 0.74, 1, 0.26, 0.72, 0, 0.28, 0]],
  P: [[0, 0, 0, 1, 0.7, 1, 1, 0.82, 1, 0.62, 0.7, 0.44, 0, 0.44]],
  R: [[0, 0, 0, 1, 0.7, 1, 1, 0.82, 1, 0.64, 0.7, 0.47, 0, 0.47], [0.5, 0.47, 1, 0]],
  S: [[1, 0.8, 0.75, 1, 0.25, 1, 0, 0.8, 0.12, 0.58, 0.88, 0.42, 1, 0.2, 0.75, 0, 0.25, 0, 0, 0.2]],
  T: [[0, 1, 1, 1], [0.5, 1, 0.5, 0]],
  U: [[0, 1, 0, 0.26, 0.26, 0, 0.74, 0, 1, 0.26, 1, 1]],
  V: [[0, 1, 0.5, 0, 1, 1]],
  W: [[0, 1, 0.24, 0, 0.5, 0.7, 0.76, 0, 1, 1]],
  X: [[0, 0, 1, 1], [0, 1, 1, 0]],
  Y: [[0, 1, 0.5, 0.48, 1, 1], [0.5, 0.48, 0.5, 0]],
  Z: [[0, 1, 1, 1, 0, 0, 1, 0]],
  1: [[0.2, 0.8, 0.55, 1, 0.55, 0]],
  2: [[0, 0.78, 0.25, 1, 0.75, 1, 1, 0.76, 1, 0.6, 0, 0, 1, 0]],
  4: [[0.75, 0, 0.75, 1, 0, 0.3, 1, 0.3]],
  7: [[0, 1, 1, 1, 0.4, 0]],
  9: [[1, 0.55, 0.7, 0.42, 0.25, 0.42, 0, 0.6, 0, 0.8, 0.25, 1, 0.75, 1, 1, 0.8, 1, 0.25, 0.72, 0, 0.2, 0]],
}; // prettier-ignore
/** Block letters that stand `out` of a face: in the middle of c, their feet on y, h tall, at most `most` long. */
export function letters(
  f: Face,
  text: string,
  c: number,
  y: number,
  h: number,
  most: number,
  d: number,
  out: number,
  col: V3,
  o: Look = {},
): void {
  const wide = (ch: string) =>
    ch === " " ? 0.5 : ch === "I" || ch === "1" ? 0.3 : ch === "M" || ch === "W" ? 0.95 : 0.68;
  const gap = 0.27;
  const all = [...text].reduce((s, ch) => s + wide(ch) + gap, -gap);
  const k = Math.min(1, most / (all * h));
  let u = c - (all * h * k) / 2;
  const t = h * 0.17;
  for (const ch of text) {
    const w = wide(ch) * h * k;
    for (const l of FONT[ch] ?? [])
      for (let i = 0; i + 3 < l.length; i += 2) {
        const [a, b, e, g] = [l[i], l[i + 1], l[i + 2], l[i + 3]];
        const X = (v: number) => (ch === "I" ? u + w / 2 : u + t / 2 + v * (w - t)),
          Y = (v: number) => y + t / 2 + v * (h - t);
        const [x0, y0, x1, y1] = [X(a), Y(b), X(e), Y(g)];
        const n = Math.hypot(x1 - x0, y1 - y0) || 1,
          // (square corners closed, slanting strokes not poking past them)
          q = Math.abs(x1 - x0) < 0.01 || Math.abs(y1 - y0) < 0.01 ? t * 0.5 : t * 0.12;
        const [dx, dy] = [((x1 - x0) / n) * q, ((y1 - y0) / n) * q];
        f.strip(x0 - dx, y0 - dy, x1 + dx, y1 + dy, t, d, d + out, col, { sub: 1e3, ...o }, out > 0.05);
      }
    u += w + gap * h * k;
  }
}
