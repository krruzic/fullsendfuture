// Tundra's small dressing: pines under snow on their own trunks, icicles under anything that sheds water. Drawn and baked;
// only the trunks stop a car.
import * as dm from "../dmath.ts";
import { Mat, type Prim } from "../arena.ts";
import { named, rect, xf, type P2 } from "./kit.ts";
import { rng } from "./props.ts";

/** A snow-laden spruce: the same collision trunk as props.ts pine(), five drooping skirts of boughs. */
export function snowPine(h: number, seed = 1): Prim[] {
  const R = rng(seed * 7 + 3);
  const r = h * 0.3;
  const out: Prim[] = [
    { t: "cyl", p: [0, 0, 0], r: 0.35, h: h * 0.4, seg: 8, ghost: true },
    {
      t: "lathe",
      p: [0, 0, 0],
      prof: [
        [0.34, 0],
        [0.24, h * 0.34],
      ],
      seg: 8,
      mat: Mat.Rail,
      tint: "#6a4c36",
      deco: true,
    },
    // (the snow round its foot)
    {
      t: "lathe",
      p: [0, 0, 0],
      prof: [
        [r * 0.62, -0.1],
        [r * 0.4, 0.14],
        [0.36, 0.42],
        [0.1, 0.5],
      ],
      seg: 10,
      mat: Mat.Trim,
      skin: "drift",
      deco: true,
    },
  ];
  const tiers = 5;
  for (let i = 0; i < tiers; i++) {
    const t = i / (tiers - 1);
    const y0 = h * (0.16 + 0.62 * t ** 0.9),
      rr = r * (1 - 0.74 * t) * (0.94 + 0.12 * R()),
      th = h * (0.3 - 0.07 * t);
    out.push({
      t: "lathe",
      p: [0, y0, 0],
      // a drooping hem, the skirt, a shoulder under the next tier
      prof: [
        [rr * 0.55, 0.1 * th],
        [rr, -0.06 * th],
        [rr * 0.62, 0.34 * th],
        [rr * 0.2, 0.92 * th],
        [0.02, i === tiers - 1 ? 1.25 * th : th],
      ],
      seg: 9,
      yaw: R() * 360,
      tilt: [(R() - 0.5) * 3, (R() - 0.5) * 3],
      mat: Mat.Brick,
      deco: true,
    });
  }
  return named("pine", out);
}

/** Pines where no car stands: on the steep-topped snow beds that cut the open corners, three to a bed, clear of the lane
 * in front (drawn only: nothing gets up there but a flyer sliding off). [corner x, z, the way the bed's legs turn] */
export function cornerPines(corners: [number, number, number, number][]): Prim[] {
  const out: Prim[] = [];
  corners.forEach(([x, z, sx, sz], i) => {
    for (const [a, b, h] of [
      [1.5, 1.5, 9.5],
      [4.4, 1.2, 6.4],
      [1.2, 4.3, 5.2 + (i % 2)],
    ])
      out.push(...xf(snowPine(h + (i % 3) * 0.6, i * 9 + Math.round(h)).filter((p) => p.deco), x + sx * a, 1.35, z + sz * b)); // prettier-ignore
  });
  return named("pine", out);
}

/** One icicle hanging from (x, y, z). */
function icicle(x: number, y: number, z: number, len: number, r: number): Prim {
  return {
    t: "lathe",
    p: [x, y, z],
    prof: [
      [0.005, -len],
      [r, 0],
    ] as P2[],
    seg: 3,
    mat: Mat.Ice,
    skin: "icicle",
    deco: true,
  };
}

/** Icicles in ragged clusters along an edge from a to b (xz), hanging from y. */
export function icicleRun(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  y: number,
  R: () => number,
  o: { len?: number; gap?: number; fill?: number } = {},
): Prim[] {
  const out: Prim[] = [];
  const L = dm.hypot(bx - ax, bz - az);
  const gap = o.gap ?? 0.34,
    maxLen = o.len ?? 0.8,
    fill = o.fill ?? 0.5;
  let u = R() * 2;
  while (u < L) {
    // a cluster: a long one in the middle, shorter to the sides; then a bare stretch
    const n = 2 + Math.floor(R() * 6);
    for (let i = 0; i < n && u < L; i++) {
      const k = 1 - Math.abs((i + 0.5) / n - 0.5) * 1.5;
      const len = maxLen * (0.25 + 0.75 * R()) * Math.max(0.25, k);
      const t = u / L;
      out.push(icicle(ax + (bx - ax) * t, y, az + (bz - az) * t, len, 0.035 + len * 0.07));
      u += gap * (0.6 + 0.8 * R());
    }
    u += (gap * n * (1 - fill)) / fill + R() * 3;
  }
  return out;
}
