// A generic city building for the surroundings (Plaza's civic centre, src/view/env/plaza.ts, and HIRISE use it;
// Downtown's hillside is src/view/env/downtown.ts).
import { lin, mul, rng, shopRow, SHOP_H, Win, type Builder, type Spark, type V3 } from "./kit.ts";
import type { Wall } from "./facadeTex.ts";
import { LOW, raise, TALL, type Top } from "./towers.ts";

export interface Bldg {
  x: number;
  z: number;
  w: number;
  d: number;
  h: number;
  /** Ground under it. */
  g: number;
  yaw?: number;
  style?: number;
  wall?: Wall;
  col?: V3;
  seed: number;
}

/** A city building (towers.ts): shops on the street under the low ones, a sign on a frame or a blade on some. */
export function building(
  b: Builder,
  o: Bldg,
  R: () => number,
  lights: Spark[],
  opts: { shops?: boolean; flat?: boolean } = {},
): Top {
  const yaw = o.yaw ?? 0;
  const glass = o.style === Win.OfficeHi || o.style === Win.Office || o.style === Win.Glass;
  const list: Wall[] = o.wall ? [o.wall] : glass ? ["curtain", "bronze", "ribbon", "cassette"] : o.h > 46 ? TALL : LOW;
  const w = list[Math.floor(R() * list.length)];
  const col = lin("#8a8078");
  const shops = opts.shops ?? (o.h < 70 && R() < 0.7);
  b.box(o.x, o.g - 3, o.z, o.w, 3, o.d, yaw, mul(col, 0.6), { faces: "xXzZ" });
  if (shops) shopRow(b, o.x, o.g, o.z, o.w, o.d, yaw, mul(col, 0.7), o.seed);
  const r = Math.hypot(o.x, o.z);
  return raise(
    b,
    {
      x: o.x,
      z: o.z,
      w: o.w,
      d: o.d,
      yaw,
      y0: shops ? o.g + SHOP_H : o.g,
      top: o.g + o.h,
      seed: o.seed,
      wall: w,
      ground: !shops,
      detail: r < 300 ? 2 : r < 480 ? 1 : 0,
      lights,
      mast: o.h > 45 && !opts.flat && R() < 0.4,
      flat: opts.flat,
    },
    R,
  );
}

/** Cars on a straight road: headlights one way on one side, tail lights the other way on the other. */
export function traffic(out: Spark[], a: V3, b: V3, n: number, speed: number, seed: number, lane = 2.2): void {
  const L = Math.hypot(b[0] - a[0], b[2] - a[2]);
  const nx = -(b[2] - a[2]) / L,
    nz = (b[0] - a[0]) / L;
  const R = rng(seed);
  for (let i = 0; i < n; i++) {
    const ph = (i + R() * 0.6) / n;
    const sp = (speed * (0.8 + R() * 0.4)) / L;
    for (const s of [-1, 1]) {
      const off = s * lane;
      const p0: V3 = [a[0] + nx * off, a[1] + 0.7, a[2] + nz * off],
        p1: V3 = [b[0] + nx * off, b[1] + 0.7, b[2] + nz * off];
      // a car is a pair of lamps 1.4 m apart
      for (const w of [-0.7, 0.7]) {
        const q0: V3 = [p0[0] + nx * w, p0[1], p0[2] + nz * w],
          q1: V3 = [p1[0] + nx * w, p1[1], p1[2] + nz * w];
        out.push(
          s > 0
            ? { p0: q0, p1: q1, speed: sp, phase: ph, col: mul(lin("#fff2d8"), 2.4), size: 0.45 }
            : { p0: q1, p1: q0, speed: sp, phase: ph, col: [2.6, 0.12, 0.06], size: 0.4 },
        );
      }
    }
  }
}
