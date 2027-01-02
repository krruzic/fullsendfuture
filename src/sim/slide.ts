// The Lodge's avalanche (ArenaDef.slide, tuning `slide`): when it breaks loose, where its front is and how high the snow it
// leaves lies, worked out from the match clock and the seed alone, as the Station's trains are: the sim, the CPU drivers, the
// picture and the sound ask the same questions. It comes down the mountain over the north edge (+z), runs out over the forecourt and
// stops along a line (`slideEnd`); everything its front passes is wrecked. What it leaves is a mound (the prims with `mover:
// SLIDE`): it comes up under the last of the slide, lies for `hold` s and sinks away in `sink` s. What it does to cars: World.slide().
import * as dm from "./dmath.ts";
import type { Tuning } from "./tuning.ts";

/** The mound's prims are this mover's. */
export const SLIDE = "slide";
/** ... and the part of it that fills the gap in the house is this one's: it stands longer and gives way at once. */
export const SLIDE_GAP = "slide.gap";

export interface SlideDef {
  /** Half its width, and where it comes into the arena (z). */
  half: number;
  z0: number;
  /** Where it stops: z at the middle, and how much further back at the sides. */
  z1: number;
  round: number;
  /** The gap in the house's front it runs into: half its width, and how far in (z). */
  gap: number;
  zGap: number;
  /** Where on the mountain it breaks loose, metres behind z0. */
  from: number;
  /** The highest the mound stands over the ground: it lies this deep under it when it is gone. */
  deep: number;
  /** The same of the field without what fills the gap. */
  low: number;
}

type P = Tuning["slide"];

/** Where the front stops at x. */
export function slideEnd(D: SlideDef, x: number): number {
  const a = Math.abs(x);
  if (a < D.gap) return D.zGap;
  const k = a / D.half;
  return D.z1 + D.round * k * k;
}

/** How far before the end the slide reaches the gap and bursts into it (m). */
const BURST = 20;
/** Where the front is at x with `left` m to go: one line across the whole slide, and at the last, on into the gap. */
export function slideFront(D: SlideDef, x: number, left: number): number {
  const end = slideEnd(D, x) + left;
  return Math.abs(x) < D.gap ? end + Math.min(1, left / BURST) * (D.z1 - D.zGap) : end;
}

/** One avalanche. Times are match seconds. */
export interface SlideRun {
  n: number;
  /** The siren; it breaks loose; its front comes over the edge; it stands; the snow starts to sink; it is gone. */
  warn: number;
  go: number;
  in: number;
  stop: number;
  melt: number;
  out: number;
}

function roll(seed: number, n: number): number {
  let h = Math.imul((seed ^ (n * 0x9e3779b1) ^ 0x51f15e) >>> 0, 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 2 ** 32;
}

/** Seconds from breaking loose to having run `s` m, the whole way being `all`: it gathers speed, runs, and is braked to a stand. */
function timeTo(T: P, all: number, s: number): number {
  const up = (T.speed * T.speed) / (2 * T.accel),
    down = (T.speed * T.speed) / (2 * T.brake);
  const flat = all - up - down;
  if (s <= up) return dm.pow((2 * s) / T.accel, 0.5);
  const t1 = T.speed / T.accel;
  if (s <= up + flat) return t1 + (s - up) / T.speed;
  const left = Math.max(0, all - s);
  return t1 + flat / T.speed + T.speed / T.brake - dm.pow((2 * left) / T.brake, 0.5);
}

const way = (D: SlideDef) => D.from + D.z0 - D.z1;

/** The n-th avalanche of the match. */
export function slideRun(D: SlideDef, T: P, seed: number, n: number): SlideRun {
  const inn = T.first + n * T.every + (roll(seed, n) * 2 - 1) * T.jitter;
  const all = way(D);
  const go = inn - timeTo(T, all, D.from);
  const stop = go + timeTo(T, all, all);
  return { n, warn: inn - T.warn, go, in: inn, stop, melt: stop + T.hold, out: stop + T.hold + T.sink };
}

/** The avalanche under way, warned of or still lying there at `time`, else the next one. */
export function slideNow(D: SlideDef, T: P, seed: number, time: number): SlideRun {
  for (let n = Math.max(0, Math.floor((time - T.first) / T.every) - 1); ; n++) {
    const r = slideRun(D, T, seed, n);
    if (r.out > time) return r;
  }
}

/** How far its front still has to go to where it stops (m; the same all along the front), Infinity before it breaks loose. */
export function slideLeft(D: SlideDef, T: P, r: SlideRun, time: number): number {
  const t = time - r.go;
  if (t < 0) return Infinity;
  if (time >= r.stop) return 0;
  const all = way(D),
    t1 = T.speed / T.accel;
  if (t < t1) return all - 0.5 * T.accel * t * t;
  const back = r.stop - time;
  if (back < T.speed / T.brake) return 0.5 * T.brake * back * back;
  return all - (T.speed * T.speed) / (2 * T.accel) - (t - t1) * T.speed;
}

/** The front's speed (m/s). */
export function slideSpeed(T: P, r: SlideRun, time: number): number {
  if (time < r.go || time >= r.stop) return 0;
  return Math.min(T.speed, T.accel * (time - r.go), T.brake * (r.stop - time));
}

/** How much of the mound is there (0..1), and how fast that changes (1/s); `gap`: of what fills the gap. */
export function slideLies(T: P, r: SlideRun, time: number, gap = false): { k: number; v: number } {
  const up = r.stop - T.rise;
  const melt = gap ? r.stop + T.gapHold : r.melt,
    sink = gap ? T.gapSink : T.sink;
  if (time < up || time >= melt + sink) return { k: 0, v: 0 };
  if (time < r.stop) return { k: (time - up) / T.rise, v: 1 / T.rise };
  if (time < melt) return { k: 1, v: 0 };
  return { k: 1 - (time - melt) / sink, v: -1 / sink };
}

/** Whether (x, z) is where the avalanche comes, `room` m round it too. */
export function inSlide(D: SlideDef, x: number, z: number, room = 0): boolean {
  return Math.abs(x) < D.half + room && z > slideEnd(D, Math.max(0, Math.abs(x) - room)) - room;
}

/** From the siren until it stands: nobody should be there. */
export const slideDue = (r: SlideRun, time: number): boolean => time >= r.warn && time < r.stop;
