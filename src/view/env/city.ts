// A generic city building for the surroundings (Plaza's civic centre, src/view/env/plaza.ts, and HIRISE use it;
// Downtown's hillside is src/view/env/downtown.ts).
import * as THREE from "three";
import type { EnvCtx, Surround } from "../surround.ts";
import {
  Builder,
  envGroup,
  envMaterial,
  lin,
  mul,
  puffs,
  rings,
  rng,
  shopRow,
  SHOP_H,
  sparks,
  Win,
  type Lamp,
  type Spark,
  type V3,
} from "./kit.ts";

const SIGNS = ["#ff3a6a", "#3ad8ff", "#ffd23a", "#7aff5a", "#ff7a2a", "#c05aff"].map((c) => mul(lin(c), 2.2));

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
  col?: V3;
  seed: number;
}

/** A city building: a block with facade windows, a cornice and parapet, maybe a setback and roof clutter. */
export function building(
  b: Builder,
  o: Bldg,
  R: () => number,
  lights: Spark[],
  opts: { tanks?: boolean; signs?: boolean; shops?: boolean } = {},
) {
  const yaw = o.yaw ?? 0;
  const col = o.col ?? lin(["#8a7a6a", "#6a6a72", "#9a8a78", "#5a5e6a", "#7a6a60", "#a8a090"][o.seed % 6]);
  const style = o.style ?? (o.h > 60 ? Win.Office : Win.Flats);
  const y0 = o.g - 3;
  const H = o.h + 3;
  // a row of shops on street level for the low blocks (on a footing down into the hill)
  const shops = opts.shops ?? (o.h < 70 && R() < 0.7);
  if (shops) {
    b.box(o.x, y0, o.z, o.w, 3, o.d, yaw, mul(col, 0.6), { faces: "xXzZ" });
    shopRow(b, o.x, o.g, o.z, o.w, o.d, yaw, mul(col, 0.7), o.seed);
  }
  b.box(o.x, shops ? o.g + SHOP_H : y0, o.z, o.w, shops ? H - 3 - SHOP_H : H, o.d, yaw, col, {
    fac: [style, o.seed],
    top: mul(col, 0.45),
  });
  const top = y0 + H;
  // cornice and parapet
  b.box(o.x, top - 0.9, o.z, o.w + 1.2, 0.9, o.d + 1.2, yaw, mul(col, 1.15), { faces: "xXzZY" });
  const c = Math.cos(yaw),
    s = Math.sin(yaw);
  const at = (u: number, v: number): [number, number] => [o.x + u * c + v * s, o.z - u * s + v * c];
  let roof = top;
  // a setback tower on the tall ones
  if (o.h > 55 && R() < 0.6) {
    const f = 0.55 + R() * 0.2,
      h2 = o.h * (0.15 + R() * 0.25);
    b.box(o.x, top, o.z, o.w * f, h2, o.d * f, yaw, mul(col, 0.95), { fac: [style, o.seed + 1], top: mul(col, 0.45) });
    b.box(o.x, top + h2 - 0.7, o.z, o.w * f + 0.8, 0.7, o.d * f + 0.8, yaw, mul(col, 1.15));
    roof = top + h2;
  }
  // roof clutter: water tanks on legs (the low blocks), HVAC boxes, an antenna with a red lamp
  if (opts.tanks !== false && o.h < 70 && R() < 0.65) {
    const [tx, tz] = at((R() - 0.5) * o.w * 0.5, (R() - 0.5) * o.d * 0.5);
    const tr = 2.2 + R(),
      legs = 3.5;
    for (const [u, v] of [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ])
      b.bar(
        [tx + u * tr * 0.7, top, tz + v * tr * 0.7],
        [tx + u * tr * 0.7, top + legs, tz + v * tr * 0.7],
        0.12,
        lin("#2a2420"),
        true,
      );
    b.lathe(
      tx,
      tz,
      [
        [tr, top + legs],
        [tr, top + legs + tr * 2],
      ],
      10,
      lin("#6a4a34"),
    );
    b.lathe(
      tx,
      tz,
      [
        [tr + 0.2, top + legs + tr * 2],
        [0.05, top + legs + tr * 2 + tr * 0.8],
      ],
      10,
      lin("#3a3430"),
    );
  }
  for (let k = 0; k < 2; k++) {
    const [hx, hz] = at((R() - 0.5) * o.w * 0.6, (R() - 0.5) * o.d * 0.6);
    b.box(hx, roof, hz, 3 + R() * 3, 1.6 + R(), 2 + R() * 2, yaw, lin("#6a6c70"));
  }
  if (o.h > 45 && R() < 0.5) {
    const [ax, az] = at(o.w * 0.2, -o.d * 0.2);
    const ah = 6 + R() * 14;
    b.bar([ax, roof, az], [ax, roof + ah, az], 0.18, lin("#3a3a3e"), true);
    lights.push({ p0: [ax, roof + ah + 0.3, az], col: [4, 0.15, 0.05], size: 0.8, blink: 0.5, duty: 0.45, phase: R() });
  }
  // a lit sign: a vertical blade on the corner or a roof frame
  if (opts.signs && R() < 0.45) {
    const sc = SIGNS[Math.floor(R() * SIGNS.length)];
    if (R() < 0.5) {
      const [sx, sz] = at(o.w / 2 + 0.8, o.d / 2 - 2);
      b.box(sx, o.g + 9, sz, 0.5, Math.min(14, o.h * 0.4), 2.2, yaw, sc, { emit: true });
    } else {
      const [sx, sz] = at(0, o.d / 2 - 1.5);
      b.box(sx, roof + 1, sz, Math.min(o.w * 0.7, 16), 3.2, 0.4, yaw, sc, { emit: true });
      b.bar([sx, roof, sz], [sx, roof + 1, sz], 0.2, lin("#2a2a2a"), true);
    }
  }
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
