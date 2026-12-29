// Ooze: Atomic's leaks (docs/arenas.md). What a pool is, in one place: the sim takes its outline from here (the surface a
// wheel touches: arena.ts Surface.Ice in an arena with `ooze`), the view the same outline with the thin runs, the drain and
// the splashes round it, which are only drawn (src/view/ooze.ts). Metres from the pool's middle, along the world's axes.
import * as dm from "../dmath.ts";
import { Surface } from "../collide.ts";
import { Mat, type Prim } from "../arena.ts";

export interface OozePool {
  /** The middle (world x, z). */
  at: [number, number];
  /** The body: round lobes (x, z, radius) run together; `phase` sets how its edge wanders. */
  lobes: [number, number, number][];
  phase: number;
  /** Runs (x0, z0, x1, z1, half width there and there): from the tank, along the floor's joints. */
  runs: [number, number, number, number, number, number][];
  /** The drain a run ends in (x, z, radius). */
  drain: [number, number, number];
}

/** How far a pool and what is round it go from its middle (m). */
export const OOZE_HALF = 13;
/** The liquid's height over the floor for the wheels (m). */
const FILM = 0.015;

/** By a tank farm each (r 78 at 135 and 315 degrees). The floor's joints are every 4 m of the world's axes. */
export const ATOMIC_OOZE: OozePool[] = [
  {
    at: [55.15, -55.15],
    lobes: [
      [0, 0, 4.2],
      [3.7, 3.3, 3],
      [-4.5, -1.7, 2.3],
      [3.3, -3.3, 2.7],
      [-1.5, 3.8, 1.8],
      [5.1, 5, 1.5],
      [0.4, -5, 1.4],
    ],
    phase: 0.7,
    runs: [
      [7.8, -7.8, 3.6, -3.4, 0.22, 0.6],
      [-2, 3.15, -10.4, 3.15, 0.34, 0.15],
      [4.85, -3, 4.85, -8.9, 0.3, 0.07],
      [-3.15, -2, -3.15, -8.8, 0.32, 0.06],
    ],
    drain: [-10.7, 3.15, 0.55],
  },
  {
    at: [-55.15, 55.15],
    lobes: [
      [-0.3, 0.4, 3.7],
      [-4.5, -1.4, 2.6],
      [2.9, 3.6, 3.1],
      [3.2, -1.6, 2.2],
      [-1.8, 4, 1.7],
      [-6.4, -3.6, 1.4],
      [4.4, 5.7, 1.3],
    ],
    phase: 3.9,
    runs: [
      [-7.8, 7.8, -3.4, 3.2, 0.24, 0.55],
      [3, -3.15, 3.15, -10.2, 0.3, 0.16],
      [-4.85, 0, -4.85, 7.4, 0.3, 0.06],
      [3, 4.85, 10.3, 4.85, 0.3, 0.07],
    ],
    drain: [3.15, -10.6, 0.55],
  },
];

export const blend = (a: number, b: number, k: number): number => {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
};

/** Metres from the edge of the pool's body, about (negative: in it). */
export function oozeDepth(p: OozePool, x: number, z: number): number {
  let d = 1e9;
  for (const [cx, cz, r] of p.lobes) d = blend(d, dm.hypot(x - cx, z - cz) - r, 1.5);
  const a = p.phase;
  return (
    d +
    0.3 * dm.sin(x * 1.1 + z * 0.6 + a) * dm.sin(z * 1.3 - x * 0.4 + a * 2) +
    0.13 * dm.sin(x * 2.9 + a) * dm.sin(z * 3.3 + a * 3)
  );
}

/** What the wheels touch: the body's outline, seen from its middle, as a flat film on the floor. */
export function oozeFilm(p: OozePool): Prim {
  const SEG = 56;
  const edge: [number, number, number][] = [],
    half: [number, number, number][] = [],
    mid: [number, number, number][] = [];
  for (let i = 0; i <= SEG; i++) {
    const a = ((i % SEG) / SEG) * Math.PI * 2,
      s = dm.sin(a),
      c = dm.cos(a);
    let r = 0;
    while (r < OOZE_HALF && oozeDepth(p, s * r, c * r) < 0) r += 0.1;
    edge.push([s * r, 0, c * r]);
    half.push([s * r * 0.5, 0, c * r * 0.5]);
    mid.push([0, 0, 0]);
  }
  return {
    t: "patch",
    p: [p.at[0], FILM, p.at[1]],
    rows: [mid, half, edge],
    surf: Surface.Ice,
    mat: Mat.Glow,
    topMat: Mat.Glow,
    ghost: true,
    tag: "ooze",
  };
}
