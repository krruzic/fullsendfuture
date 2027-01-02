// What the Lodge is built from: ground as a height field, strips extruded along either axis, and the plan's own
// directions: e east, n north (metres from the middle; x = -e, z = n, as in station.ts), a heading clockwise from north.
import { Mat, type ArenaDef, type Prim } from "../arena.ts";
import { xf, type P2, type P3 } from "./kit.ts";

export type Look = {
  mat?: Mat;
  topMat?: Mat;
  skin?: string;
  tint?: string;
  tag?: string;
  deco?: boolean;
  courses?: [number, number];
};
export const SNOW: Look = { mat: Mat.Trim, topMat: Mat.Trim };
export const TIMBER: Look = { mat: Mat.Struct, topMat: Mat.Ramp, skin: "slab" };

export const at = (e: number, y: number, n: number): P3 => [-e, y, n];
/** A box by its faces. */
export const box = (e0: number, e1: number, y0: number, y1: number, n0: number, n1: number, look: Look = {}): Prim => ({
  t: "box",
  p: [-(e0 + e1) / 2, (y0 + y1) / 2, (n0 + n1) / 2],
  s: [e1 - e0, y1 - y0, n1 - n0],
  ...look,
});
/** An upright prism over a convex outline. */
export const block = (pts: P2[], y0: number, y1: number, look: Look = {}): Prim => ({
  t: "poly",
  p: [0, y0, 0],
  pts: pts.map(([e, n]): P2 => [-e, n]),
  h: y1 - y0,
  ...look,
});

/** A road that follows `line` and is straight across from a to b: `along` n, the line is (n, y) and a..b is e; `along` e, the
 * other way round. Solid down to `foot`, or a slab `slab` thick. */
export function strip(
  along: "e" | "n",
  a: number,
  b: number,
  line: P2[],
  o: { foot?: number; slab?: number } = {},
  look: Look = SNOW,
): Prim[] {
  return line.slice(1).map(([u1, y1], i): Prim => {
    const [u0, y0] = line[i];
    const low = (y: number) => (o.slab ? y - o.slab : (o.foot ?? -1));
    const face = (c: number): P3[] =>
      (
        [
          [u0, low(y0)],
          [u0, y0],
          [u1, y1],
          [u1, low(y1)],
        ] as P2[]
      ).map(([u, y]) => (along === "n" ? at(c, y, u) : at(u, y, c)));
    const A = face(a),
      B = face(b);
    return {
      t: "hull",
      p: [0, 0, 0],
      faces: [A, B, ...[0, 1, 2, 3].map((k): P3[] => [A[k], A[(k + 1) % 4], B[(k + 1) % 4], B[k]])],
      ...look,
    };
  });
}

/** Only the top of such a strip, drawn: one smooth skin of snow over what is solid. */
export const top = (along: "n", a: number, b: number, line: P2[]): Prim => {
  const fine = line.slice(1).flatMap(([n1, y1], i): P2[] => {
    const [n0, y0] = line[i],
      k = Math.max(1, Math.round(Math.abs(n1 - n0) / 4));
    return Array.from({ length: k }, (_, j): P2 => [n0 + ((n1 - n0) * (j + (i ? 1 : 0))) / k, y0 + ((y1 - y0) * (j + (i ? 1 : 0))) / k]); // prettier-ignore
  });
  const last = line[line.length - 1];
  const all = [...fine, last].filter((q, i, l) => !i || Math.abs(q[0] - l[i - 1][0]) > 0.01);
  void along;
  return {
    t: "patch",
    p: [0, 0, 0],
    rows: all.map(([n, y]) => Array.from({ length: 5 }, (_, i): P3 => at(b + ((a - b) * i) / 4, y, n))),
    ...SNOW,
    deco: true,
  };
};

/** Where the ground's points stand from a to b: every `step` m or so, every `wide` m within `half` of the middle. */
export const groundLines = (a: number, b: number, step: number, half = 0, wide = step): number[] => {
  const part = (p: number, q: number, k: number) => {
    const n = Math.ceil((q - p) / k - 1e-6);
    return Array.from({ length: n }, (_, i) => p + ((q - p) * i) / n);
  };
  return half ? [...part(a, -half, step), ...part(-half, half, wide), ...part(half, b, step), b] : [...part(a, b, step), b]; // prettier-ignore
};
/** h as the ground's mesh has it: read at its points and straight between them (what lies on the ground has to lie on that). */
export function meshed(
  h: (e: number, n: number) => number,
  es: number[],
  ns: number[],
): (e: number, n: number) => number {
  const at = (l: number[], v: number): [number, number] => {
    let i = 0;
    while (i < l.length - 2 && l[i + 1] < v) i++;
    return [i, Math.min(1, Math.max(0, (v - l[i]) / (l[i + 1] - l[i])))];
  };
  return (e, n) => {
    const [i, u] = at(es, e),
      [j, v] = at(ns, n);
    const q = (a: number, b: number) => h(es[a], ns[b]);
    return (q(i, j) * (1 - u) + q(i + 1, j) * u) * (1 - v) + (q(i, j + 1) * (1 - u) + q(i + 1, j + 1) * u) * v;
  };
}

/** Ground: a smooth surface at h(e, n) over a rectangle, a point every `step` m or so. */
export function ground(
  h: (e: number, n: number) => number,
  e0: number,
  e1: number,
  n0: number,
  n1: number,
  step = 3,
  look: Look = SNOW,
  /** Half sizes (e, n) of a flat middle, and the step there. */
  flat?: [number, number, number],
): Prim {
  const lines = (a: number, b: number, half = 0) => groundLines(a, b, step, half, flat?.[2]);
  const es = lines(e0, e1, flat?.[0]).reverse(),
    ns = lines(n0, n1, flat?.[1]);
  return {
    t: "patch",
    p: [0, 0, 0],
    rows: ns.map((n) => es.map((e): P3 => at(e, h(e, n), n))),
    ...look,
  };
}

/** 0 up to a, 1 from b on, smooth between. */
export const ease = (v: number, a: number, b: number): number => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
/** A bank's rise over u 0..1: one long curve into the climb, a shorter one out of it (Tundra's river bank). */
export const bank = (u: number): number => {
  const t = Math.min(1, Math.max(0, u));
  return t < 0.6 ? (t * t) / 0.6 : 1 - ((1 - t) * (1 - t)) / 0.4;
};

/** A set piece made at the origin, put at (e, n) on height y, turned to a heading. */
export const put = (prims: Prim[], e: number, n: number, to = 0, y = 0): Prim[] => xf(prims, -e, y, n, -to);

export const spawn = (e: number, n: number, to: number, y = 0): ArenaDef["spawns"][number] => ({
  p: at(e, y + 1.2, n),
  yaw: -to,
});

/** Lamps on short posts along an edge (only drawn): white ground has no edges of its own at night. */
export const lamps = (at2: [number, number][], h: (e: number, n: number) => number, tint = "#ffb35c"): Prim[] =>
  at2.map(([e, n]) => ({
    t: "box",
    p: at(e, h(e, n), n),
    s: [0.3, 0.6, 0.3],
    deco: true,
    tint,
    fixture: { kind: "marker", pool: 3, always: true },
  }));
