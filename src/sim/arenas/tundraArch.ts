// Tundra's ice arch over the river: a span the melt has carved, on two fluted feet, its haunches grown down to meet them. What
// collides is what always did (a flat deck and two six-sided legs, battle.ts); this is the ice round it, drawn only: never
// inside what collides, a hand or two proud of it at most where a car can touch, freer under the span, over any roof.
import * as dm from "../dmath.ts";
import { Mat, type Prim } from "../arena.ts";
import { named, ngon, xf, type P2, type P3 } from "./kit.ts";
import { icicleRun } from "./tundraDeco.ts";
import { rng } from "./props.ts";

const LEG = { z: 15.6, r: 3, y: -2.4, h: 8.4, inset: 1 };
const DECK = { hw: 4.5, top: 7, under: 5.8, end: 19 };

/** Slow, smooth, never the same twice: 0..1. */
function swell(a: number, b: number, seed: number): number {
  const s =
    dm.sin(a * 1.31 + seed) * dm.cos(b * 0.93 - seed * 1.7) +
    0.55 * dm.sin(a * 2.77 - b * 1.9 + seed * 2.3) +
    0.3 * dm.sin(a * 5.3 + b * 4.1 + seed * 0.7);
  return Math.min(1, Math.max(0, 0.5 + s * 0.32));
}
const ease = (t: number) => {
  const c = Math.min(1, Math.max(0, t));
  return c * c * (3 - 2 * c);
};

/** The span's underside at z: a true arch between the feet, its haunches 1.75 m down at them. */
function archUnder(z: number): number {
  const a = Math.abs(z);
  return DECK.under - 1.75 * (a < 12.6 ? dm.pow(a / 12.6, 3) : 1 - ease((a - 15.8) / 3));
}
/** The river's bank under a foot, at z (tundraRiver.ts BANK). */
function bankAt(z: number): number {
  const u = Math.min(1, Math.max(0, (Math.abs(z) - 7) / 17));
  return -2 + 2 * (u < 0.6 ? (u * u) / 0.6 : 1 - ((1 - u) * (1 - u)) / 0.4);
}

function span(): Prim {
  const n = 48,
    rows: P3[][] = [];
  const ring = (z: number, k: number): P3[] => {
    const pts: P2[] = [];
    const yb = archUnder(z) - 0.16 * swell(z * 0.8, 3, 5),
      H = DECK.top - yb;
    // across the top, level where wheels run, a low bank of snow along either edge that comes and goes
    for (let i = 0; i <= 12; i++) {
      const x = -DECK.hw + 0.12 + ((2 * DECK.hw - 0.24) * i) / 12,
        edge = ease((Math.abs(x) - 3.1) / 1.1);
      pts.push([x, DECK.top + 0.01 + 0.17 * edge * swell(z * 1.1, x > 0 ? 8 : 2, 3)]);
    }
    // down a side: the snow's lip, a brow, a hollow under it, a belly; under the deck proper it draws in to the feet's width
    const down = (s: number, sd: number): P2[] => {
      const lip = swell(z * 1.2, s * 3, sd + 4),
        low = Math.max(0, (DECK.under - yb) / 1.75);
      return [
        [DECK.top - 0.02, 0.1 + 0.34 * lip],
        [DECK.top - 0.2 - 0.14 * lip, 0.12 + 0.36 * lip],
        [DECK.top - 0.42, 0.04 + 0.12 * lip],
        [DECK.top - 0.8, 0.05 + 0.3 * swell(z, 3.4, sd + 1)],
        [DECK.under + 0.02, 0.02 + 0.22 * swell(z * 1.2, 4.6, sd)],
        [DECK.under - (DECK.under - yb) * 0.45, -0.18 - 0.6 * low - 0.25 * swell(z, 5, sd)],
        [yb + 0.04, -0.75 - 0.95 * low - 0.3 * swell(z, 6, sd)],
      ].map(([y, out]): P2 => [s * (DECK.hw + out), y]);
    };
    pts.push(...down(1, 2.1));
    // the soffit, ribbed by the melt that ran along it
    for (let i = 1; i < 8; i++) {
      const w = 3.4 - 0.9 * Math.max(0, (DECK.under - yb) / 1.75),
        x = w - (2 * w * i) / 8;
      pts.push([x, yb - 0.02 - 0.24 * swell(z * 0.7, x * 1.6, 9)]);
    }
    pts.push(...down(-1, 7.4).reverse(), pts[0]);
    const cy = (DECK.top + DECK.under) / 2;
    return pts.map(([x, y]): P3 => [x * k, cy + (y - cy) * k, z]);
  };
  rows.push(ring(-DECK.end - 0.22, 0.03), ring(-DECK.end - 0.14, 0.86));
  for (let i = 0; i <= n; i++) rows.push(ring(-DECK.end + (2 * DECK.end * i) / n, 1));
  rows.push(ring(DECK.end + 0.14, 0.86), ring(DECK.end + 0.22, 0.03));
  return { t: "patch", p: [0, 0, 0], rows, round: true, mat: Mat.Ice, topMat: Mat.Ice, skin: "arch", deco: true };
}

/** The leg's own outline that way: how far its faces are from its axis, h over its foot. */
function legAt(a: number, h: number): number {
  const pts = ngon(6, LEG.r);
  let r = 99;
  pts.forEach((p, i) => {
    const q = pts[(i + 1) % pts.length],
      mx = (p[0] + q[0]) / 2,
      mz = (p[1] + q[1]) / 2,
      ap = dm.hypot(mx, mz),
      c = (dm.cos(a) * mx + dm.sin(a) * mz) / ap;
    if (c > 0.05) r = Math.min(r, (ap - (LEG.inset * h) / LEG.h) / c);
  });
  return r;
}

function foot(s: number): Prim[] {
  const M = 30,
    K = 17;
  const round = (f: (a: number) => P3): P3[] => Array.from({ length: M + 1 }, (_, i) => f(((i % M) / M) * Math.PI * 2));
  const rows = Array.from({ length: K + 1 }, (_, k) => {
    const h = 0.05 + (LEG.h * k) / K,
      y = LEG.y + h;
    return round((a) => {
      // flutes the water cut as it ran down, melting into each other; its head leans out into the span's haunch
      const flute = swell(dm.cos(a) * 3.4, dm.sin(a) * 3.4 + 0.35 * dm.sin(y * 0.8), 6 + s),
        head = ease((y - 1.9) / 3.6),
        inward = Math.max(0, -s * dm.sin(a));
      const r =
        legAt(a, h) +
        0.04 +
        0.26 * flute +
        0.16 * swell(dm.cos(a) * 2.2, y * 0.9 + dm.sin(a) * 2, 4 + s) +
        0.22 * ease((0.4 - y) / 2.4) +
        head * head * (0.75 + 2.1 * inward);
      return [dm.cos(a) * r, y, s * LEG.z + dm.sin(a) * r];
    });
  });
  // the snow banked round it, up the bank's slope: thin at its hem, which runs in under the bank's own
  const hem = [0, 0.35, 0.75, 1.25, 1.8].map((o, k) =>
    round((a) => {
      const w = 0.7 + 0.6 * swell(dm.cos(a) * 2, dm.sin(a) * 2, 11 + s),
        r = legAt(a, 1.4) + 0.12 + o * w,
        z = s * LEG.z + dm.sin(a) * r;
      const h = [0.85, 0.5, 0.22, 0.05, -0.06][k] * (0.55 + 0.7 * swell(dm.cos(a) * 1.8, dm.sin(a) * 1.8, 3 + s));
      return [dm.cos(a) * r, bankAt(z) + h, z];
    }),
  );
  return [
    { t: "patch", p: [0, 0, 0], rows, round: true, mat: Mat.Ice, topMat: Mat.Ice, skin: "arch", deco: true },
    { t: "patch", p: [0, 0, 0], rows: hem, mat: Mat.Trim, skin: "drift", deco: true },
  ];
}

/** All of it, at x. */
export function iceArch(x: number): Prim[] {
  const R = rng(31);
  const out: Prim[] = [span(), ...foot(-1), ...foot(1)];
  for (const sx of [-1, 1])
    for (let z = -18; z < 18; z += 2.2) {
      if (R() < 0.2) continue;
      const y = Math.max(archUnder(z), archUnder(z + 2.2)) + 0.12,
        u = sx * (4.15 - 0.3 * R());
      out.push(...icicleRun(u, z, u, z + 2.2, y, R, { len: 0.7 + 1.3 * R(), gap: 0.26, fill: 0.72 }));
    }
  for (const u of [-2, 0.4, 2.3]) out.push(...icicleRun(u, -6, u + 0.6, 6, 5.72, R, { len: 0.9, gap: 0.5, fill: 0.3 }));
  return named("arch", xf(out, x, 0, 0));
}
