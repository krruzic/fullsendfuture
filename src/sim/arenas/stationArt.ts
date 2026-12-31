// The Station's pictures (public/models/arena/station.webp, rects in data/stationart.json; tools/station_tex.py): fronts,
// machines, posters, signs. Each is a generated model (MeshModel) of a few quads made here, so the arena's own shader draws
// it: the baked light lies on it, and what the picture says is lit glows.
import RECTS from "../../../data/stationart.json" with { type: "json" };
import { Mat, type MeshModel, type Prim } from "../arena.ts";

export type Pic = keyof typeof RECTS;
type V = [number, number, number];
/** A flat: its middle, half its width and half its height as vectors (right and up for who looks at it), its picture. */
interface Quad {
  c: V;
  u: V;
  v: V;
  pic: Pic;
  /** Only this part of the picture (shares of it: left, top, right, bottom). */
  part?: [number, number, number, number];
}

const CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
function b64(a: ArrayBufferView): string {
  const b = new Uint8Array(a.buffer, a.byteOffset, a.byteLength);
  let s = "";
  for (let i = 0; i < b.length; i += 3) {
    const n = (b[i] << 16) | ((b[i + 1] ?? 0) << 8) | (b[i + 2] ?? 0);
    s += CHARS[n >> 18] + CHARS[(n >> 12) & 63];
    s += i + 1 < b.length ? CHARS[(n >> 6) & 63] : "=";
    s += i + 2 < b.length ? CHARS[n & 63] : "=";
  }
  return s;
}

function model(quads: Quad[]): MeshModel {
  const n = quads.length;
  const pos = new Int16Array(n * 12),
    nrm = new Int8Array(n * 12),
    uv = new Uint16Array(n * 8),
    lm = new Int16Array(n * 8),
    isl = new Uint16Array(n * 2),
    idx = new Uint16Array(n * 6);
  quads.forEach((q, i) => {
    const R = RECTS[q.pic],
      [pu0, pv0, pu1, pv1] = q.part ?? [0, 0, 1, 1];
    const r = [
      R[0] + (R[2] - R[0]) * pu0,
      R[1] + (R[3] - R[1]) * pv0,
      R[0] + (R[2] - R[0]) * pu1,
      R[1] + (R[3] - R[1]) * pv1,
    ];
    const N = [q.u[1] * q.v[2] - q.u[2] * q.v[1], q.u[2] * q.v[0] - q.u[0] * q.v[2], q.u[0] * q.v[1] - q.u[1] * q.v[0]];
    const l = Math.sqrt(N[0] ** 2 + N[1] ** 2 + N[2] ** 2) || 1;
    const w = Math.sqrt(q.u[0] ** 2 + q.u[1] ** 2 + q.u[2] ** 2),
      h = Math.sqrt(q.v[0] ** 2 + q.v[1] ** 2 + q.v[2] ** 2);
    (
      [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
      ] as const
    ).forEach(([s, t], k) => {
      const o = i * 4 + k;
      for (let a = 0; a < 3; a++) {
        pos[o * 3 + a] = Math.round((q.c[a] + q.u[a] * s + q.v[a] * t) * 1000);
        nrm[o * 3 + a] = Math.round((N[a] / l) * 127);
      }
      uv[o * 2] = Math.round((s < 0 ? r[0] : r[2]) * 65535);
      uv[o * 2 + 1] = Math.round((t < 0 ? r[3] : r[1]) * 65535);
      lm[o * 2] = Math.round((s + 1) * w * 500);
      lm[o * 2 + 1] = Math.round((t + 1) * h * 500);
    });
    isl[i * 2] = isl[i * 2 + 1] = i;
    idx.set(
      [0, 1, 2, 0, 2, 3].map((k) => i * 4 + k),
      i * 6,
    );
  });
  return {
    tex: "station",
    verts: n * 4,
    tris: n * 2,
    pos: b64(pos),
    nrm: b64(nrm),
    uv: b64(uv),
    lm: b64(lm),
    isl: b64(isl),
    idx: b64(idx),
    colVerts: 0,
    colTris: 0,
    colPos: "",
    colIdx: "",
  };
}

const made = new Map<string, MeshModel>();
const once = (key: string, quads: () => Quad[]): MeshModel => {
  let m = made.get(key);
  if (!m) made.set(key, (m = model(quads())));
  return m;
};
const place = (m: MeshModel, e: number, y: number, n: number, to: number): Prim => ({
  t: "mesh",
  p: [-e, y, n],
  model: m,
  part: "draw",
  yaw: -to,
  deco: true,
  mat: Mat.Prop,
});

/** How wide a picture is for its height. */
export const wide = (pic: Pic): number => RECTS[pic][4];

/** A picture on a wall: its middle (plan e, y, plan n), its width, the way it looks (degrees from north, clockwise). */
export function panel(pic: Pic, e: number, y: number, n: number, w: number, to: number, h = w / wide(pic)): Prim {
  return place(
    once(`${pic},${w},${h}`, () => [{ c: [0, 0, 0], u: [w / 2, 0, 0], v: [0, h / 2, 0], pic }]),
    e,
    y,
    n,
    to,
  );
}
/** A round picture (a clock's face), cut out in strips: its rim is to lie under a frame. */
export function round(pic: Pic, e: number, y: number, n: number, r: number, to: number): Prim {
  const K = 18;
  return place(
    once(`o${pic},${r}`, () =>
      Array.from({ length: K }, (_, i): Quad => {
        const h = ((i + 0.5) / K) * 2 - 1,
          w = Math.sqrt(1 - h * h);
        return {
          c: [0, h * r, 0],
          u: [w * r, 0, 0],
          v: [0, r / K, 0],
          pic,
          part: [0.5 - w / 2, 0.5 - h / 2 - 0.5 / K, 0.5 + w / 2, 0.5 - h / 2 + 0.5 / K],
        };
      }),
    ),
    e,
    y,
    n,
    to,
  );
}
/** A box with a picture on its front (and its back, `both`), the rest of it one of the atlas's paints: a machine, a cabinet, a
 * hung sign. `y`: its foot. */
export function cabinet(
  pic: Pic,
  e: number,
  y: number,
  n: number,
  w: number,
  h: number,
  d: number,
  to: number,
  paint: Pic = "s_grey",
  both = false,
): Prim {
  const a = w / 2,
    b = h / 2,
    c = d / 2;
  return place(
    once(`${pic},${w},${h},${d},${paint},${both}`, () => [
      { c: [0, b, c], u: [a, 0, 0], v: [0, b, 0], pic },
      { c: [0, b, -c], u: [-a, 0, 0], v: [0, b, 0], pic: both ? pic : paint },
      { c: [a, b, 0], u: [0, 0, -c], v: [0, b, 0], pic: paint },
      { c: [-a, b, 0], u: [0, 0, c], v: [0, b, 0], pic: paint },
      { c: [0, h, 0], u: [a, 0, 0], v: [0, 0, -c], pic: paint },
      { c: [0, 0, 0], u: [a, 0, 0], v: [0, 0, c], pic: paint },
    ]),
    e,
    y,
    n,
    to,
  );
}
/** The same four times round a square: the clock over the rotunda. */
export function fourSides(pic: Pic, e: number, y: number, n: number, w: number, out: number): Prim {
  const a = w / 2;
  return place(
    once(`4${pic},${w},${out}`, () =>
      [0, 1, 2, 3].map((k): Quad => {
        const s = [0, 1, 0, -1][k],
          c = [1, 0, -1, 0][k];
        return { c: [s * out, 0, c * out], u: [c * a, 0, -s * a], v: [0, a, 0], pic };
      }),
    ),
    e,
    y,
    n,
    0,
  );
}
