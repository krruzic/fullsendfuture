// A rooftop water tower for the city surroundings (kit.ts Builder; deco): a tank of timber staves bound by steel
// hoops (closer together toward the foot, where the pressure is) or of painted steel plate, a conical roof with a
// hatch and a finial, on a braced steel stand over timber dunnage, with a ladder up the side and over the eave, the
// riser pipe down into the roof, and a bulkhead lamp under the tank that lights the stand (pass the bake's lamp list
// BEFORE building anything it should light).
import { mul, type Builder, type Lamp, type Spark, type V3 } from "./kit.ts";
import { as } from "./envTex.ts";
import { Surf } from "./surfaces.ts";

// (linear albedo, as the Builder multiplies it by its baked light: the surroundings are dark-walled, these sit in them)
const TIMBER: V3[] = [
  [0.15, 0.11, 0.08],
  [0.12, 0.1, 0.085],
  [0.17, 0.125, 0.085],
  [0.1, 0.095, 0.09],
];
const PLATE: V3[] = [
  [0.22, 0.21, 0.18],
  [0.1, 0.15, 0.13],
  [0.17, 0.105, 0.085],
  [0.12, 0.15, 0.19],
];
const STEEL: V3 = [0.035, 0.037, 0.045],
  HOOP: V3 = [0.05, 0.052, 0.06],
  ROOF: V3 = [0.075, 0.062, 0.05],
  GALV: V3 = [0.09, 0.095, 0.105];

export interface TowerOpt {
  /** Tank radius (m). */
  r?: number;
  /** 0 = everything; 1 = far (no rungs, fewer hoops, plain braces). */
  lod?: number;
  steel?: boolean;
  /** Turn (rad): where the ladder is. */
  yaw?: number;
  lamps?: Lamp[];
  sparks?: Spark[];
}

export function waterTower(b: Builder, x: number, y: number, z: number, Q: () => number, o: TowerOpt = {}): void {
  const r = o.r ?? 2.0 + Q() * 0.7;
  const steel = o.steel ?? Q() < 0.25;
  const lod = o.lod ?? 0;
  const yaw = o.yaw ?? Q() * Math.PI * 2;
  const stand = 3.3 + Q() * 1.3;
  const H = r * (steel ? 1.5 : 1.75) + Q() * 0.6;
  const seg = lod ? 10 : 16;
  const cy = Math.cos(yaw),
    sy = Math.sin(yaw);
  const P = (lx: number, ly: number, lz: number): V3 => [x + lx * cy + lz * sy, y + ly, z - lx * sy + lz * cy];
  const seed = Math.floor(Q() * 40);

  // the lamp under the tank: a bulkhead on the grillage, warm, lighting the stand, the tank's floor and the roof
  const lp = P(0, stand - 0.75, r * 0.45);
  const warm: V3 = [1, 0.72, 0.42];
  o.lamps?.push({ p: lp, col: mul(warm, 2.6), r: 2.6 });
  // and what the city sends up: the glow of the streets and signs on the side that faces the arena
  const dl = Math.hypot(x, z) || 1;
  o.lamps?.push({ p: [x - (x / dl) * 7, y + stand * 0.5, z - (z / dl) * 7], col: mul([1, 0.66, 0.5], 1.5), r: 6 });

  // ── the stand: four splayed legs on pads, girts at two levels, cross braces on every side ──
  const foot = r * 0.92,
    head = r * 0.74;
  const C: [number, number][] = [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ];
  const leg = (k: number, t: number): V3 => {
    const f = foot + (head - foot) * t;
    return P(C[k][0] * f, stand * t, C[k][1] * f);
  };
  for (let k = 0; k < 4; k++) {
    b.bar(leg(k, 0), leg(k, 1), 0.085, STEEL);
    const p = leg(k, 0);
    b.box(p[0], y, p[2], 0.55, 0.12, 0.55, yaw, GALV, { sub: 1e3 });
    const n = (k + 1) % 4;
    const tiers = lod ? [0, 1] : [0.04, 0.52, 1];
    for (const t of tiers.slice(lod ? 1 : 0)) b.bar(leg(k, t), leg(n, t), 0.06, STEEL);
    if (lod) b.bar(leg(k, 0), leg(n, 1), 0.035, STEEL);
    else
      for (let i = 0; i < 2; i++) {
        const t0 = tiers[i],
          t1 = tiers[i + 1];
        b.bar(leg(k, t0), leg(n, t1), 0.03, STEEL);
        b.bar(leg(n, t0), leg(k, t1), 0.03, STEEL);
      }
  }
  // the grillage: two steel beams on the legs, timber joists across them
  const yT = y + stand + 0.42;
  for (const s of [-1, 1]) {
    const a = P(-r * 1.02, stand + 0.11, s * head),
      c = P(r * 1.02, stand + 0.11, s * head);
    b.bar(a, c, 0.11, STEEL);
  }
  if (!lod)
    for (let k = -2; k <= 2; k++) {
      const lx = (k / 2) * r * 0.82;
      const half = Math.sqrt(Math.max(0.1, r * r - lx * lx)) * 0.98;
      b.bar(P(lx, stand + 0.32, -half), P(lx, stand + 0.32, half), 0.1, mul(TIMBER[1], 0.8));
    }

  // ── the tank ──
  const col = steel ? as("tank", PLATE[seed % PLATE.length]) : TIMBER[seed % TIMBER.length];
  const rT = r * (steel ? 1 : 0.95); // staves lean in a little
  const yR = yT + H;
  b.lathe(
    x,
    z,
    [
      [0.05, yT],
      [r, yT],
    ],
    seg,
    mul(col, 0.7),
  );
  b.lathe(
    x,
    z,
    [
      [r, yT],
      [rT, yR],
    ],
    seg,
    col,
    steel ? {} : { fac: [Surf.Timber, seed] },
  );
  const nh = lod ? 4 : steel ? 3 : 8;
  for (let k = 0; k < nh; k++) {
    // hoops closer together toward the foot
    const t = steel ? (k + 0.5) / nh : 0.03 + 0.94 * Math.pow(k / (nh - 1), 1.45);
    const rr = r + (rT - r) * t + 0.03;
    const hy = yT + H * t;
    const hw = steel ? 0.03 : 0.035;
    b.lathe(
      x,
      z,
      [
        [rr, hy - hw],
        [rr, hy + hw],
      ],
      seg,
      steel ? mul(col, 0.62) : HOOP,
    );
  }
  // the roof: a cone with an eave, a hatch by the ladder, a finial
  const rise = r * (steel ? 0.34 : 0.62);
  const eave = rT + 0.22;
  b.lathe(
    x,
    z,
    [
      [eave, yR - 0.06],
      [0.14, yR + rise],
    ],
    seg,
    steel ? mul(col, 0.9) : ROOF,
  );
  b.lathe(
    x,
    z,
    [
      [rT, yR - 0.08],
      [eave, yR - 0.07],
    ],
    seg,
    mul(ROOF, 0.6),
  );
  b.bar([x, yR + rise - 0.1, z], [x, yR + rise + 0.75, z], 0.05, GALV);
  if (!lod) b.box(x, yR + rise + 0.05, z, 0.36, 0.14, 0.36, yaw, GALV, { sub: 1e3 });

  // ── the ladder: up from the roof, standing off the tank, over the eave to the hatch ──
  const lr = r + 0.34,
    lw = 0.23;
  const top = yR - y + 0.75;
  for (const s of [-1, 1]) {
    b.bar(P(s * lw, 0.35, lr), P(s * lw, top, lr), 0.028, GALV);
    // the hook over the eave
    b.bar(P(s * lw, top, lr), P(s * lw, yR - y + rise * 0.42 + 0.1, rT * 0.55), 0.028, GALV);
    // stand-offs to the tank
    if (!lod)
      for (const t of [0.15, 0.8]) b.bar(P(s * lw, yT - y + H * t, lr), P(s * lw, yT - y + H * t, r), 0.022, GALV);
  }
  if (!lod) {
    for (let ly = 0.6; ly < top - 0.1; ly += 0.42) b.bar(P(-lw, ly, lr), P(lw, ly, lr), 0.017, GALV);
    // the hatch on the roof slope where the ladder lands
    const hp = P(0, 0, rT * 0.5);
    b.box(hp[0], yR + rise * 0.47, hp[2], 0.8, 0.16, 0.8, yaw, mul(ROOF, 0.75), { sub: 1e3 });
  }
  // the riser and the overflow: down from the tank's floor into the roof
  const pa = P(0.35, 0, -0.2),
    pb = P(-r * 0.55, 0, -r * 0.5);
  b.tube([pa[0], y, pa[2]], [pa[0], yT, pa[2]], 0.13, 6, GALV);
  if (!lod) b.tube([pb[0], y, pb[2]], [pb[0], yT, pb[2]], 0.07, 5, STEEL);

  // the lamp's fitting and its point of light
  b.box(lp[0], lp[1] + 0.1, lp[2], 0.24, 0.14, 0.24, yaw, mul(warm, 3), { emit: true, sub: 1e3 });
  o.sparks?.push({ p0: [lp[0], lp[1], lp[2]], col: mul(warm, 0.8), size: 0.55 });
}
