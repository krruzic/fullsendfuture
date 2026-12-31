// The Station's trains (ArenaDef.trains, tuning `train`): where every train is at a moment, worked out from the match clock
// and the seed alone. No state is kept, so nothing can drift: the sim, the CPU drivers, the picture and the PA ask the
// same questions and online machines agree. The tracks run along z; the arrivals alternate between them, `every` s apart
// (give or take `jitter`). A train comes out of its tunnel, stands at the platform and leaves, or (an express) runs
// straight through. What it does to a car: World.trains().
import * as dm from "./dmath.ts";
import type { Box } from "./collide.ts";
import type { Tuning } from "./tuning.ts";

export interface TrackDef {
  /** The track bed: its middle (x), half its width, and how far along z it lies open between the platforms. */
  x: number;
  half: number;
  z: number;
  /** The way its trains run: +1 toward +z, -1 toward -z. */
  dir: 1 | -1;
  /** Where the nose stops, along `dir` from the middle (m). */
  stop: number;
}

export interface TrainsDef {
  tracks: TrackDef[];
  /** A train's length, half its width, and its underside and roof (y). */
  length: number;
  half: number;
  y0: number;
  y1: number;
  /** A car whose middle is over a bed and under this height is wrecked: the third rail. */
  killY: number;
  /** The kickers over the tracks (x, y, z of the foot's and the lip's middle). */
  jumps: { foot: [number, number, number]; lip: [number, number, number] }[];
}

export type TrainState = "coming" | "arriving" | "standing" | "leaving" | "through";

/** One call at the station. Times are match seconds. */
export interface TrainRun {
  /** Which arrival of the match it is (0, 1, ...); the tracks take turns. */
  n: number;
  track: number;
  express: boolean;
  /** The nose leaves the tunnel; it stands (an express: never, both are `out`); the tail is gone. */
  in: number;
  stand: number;
  go: number;
  out: number;
}

export interface TrainAt {
  run: TrainRun;
  state: TrainState;
  /** The nose along the track's `dir` from the middle (m), and the speed (m/s). */
  s: number;
  v: number;
  /** How far its doors are open (0..1). */
  doors: number;
}

type P = Tuning["train"];

/** A number in 0..1 from the seed, the arrival and what it is for. */
function roll(seed: number, n: number, salt: number): number {
  let h = Math.imul((seed ^ (n * 0x9e3779b1) ^ (salt * 0x85ebca6b)) >>> 0, 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 2 ** 32;
}

/** The n-th arrival of the match. */
export function trainRun(def: TrainsDef, T: P, seed: number, n: number): TrainRun {
  const track = (n + Math.floor(roll(seed, 0, 3) * def.tracks.length)) % def.tracks.length;
  const D = def.tracks[track];
  const start = T.first + n * T.every + (roll(seed, n, 1) * 2 - 1) * T.jitter;
  // (the first one always calls: it shows what a train is)
  const express = n > 0 && roll(seed, n, 2) < T.express;
  if (express) {
    const out = start + (2 * D.z + def.length) / T.expressSpeed;
    return { n, track, express, in: start, stand: out, go: out, out };
  }
  const brake = (T.speed * T.speed) / (2 * T.brake);
  const stand = start + (D.z + D.stop - brake) / T.speed + T.speed / T.brake;
  const leave = Math.sqrt((2 * (D.z + def.length - D.stop)) / T.accel);
  // (however long it is told to stand, it is gone before the next one can come)
  const go = stand + Math.min(T.stand, T.every - 2 * T.jitter - (stand - start) - leave - 1);
  return { n, track, express, in: start, stand, go, out: go + leave };
}

/** Where that train is at `time`; before `in` it is still in its tunnel, after `out` away in the other one. */
export function runAt(def: TrainsDef, T: P, r: TrainRun, time: number): TrainAt {
  const D = def.tracks[r.track];
  if (r.express) {
    const t = time - r.in;
    return { run: r, state: t < 0 ? "coming" : "through", s: -D.z + t * T.expressSpeed, v: T.expressSpeed, doors: 0 };
  }
  if (time < r.stand) {
    // backwards from the stop: braking, before that at line speed
    const left = r.stand - time,
      tb = T.speed / T.brake;
    const v = Math.min(T.speed, T.brake * left);
    const back = left < tb ? 0.5 * T.brake * left * left : 0.5 * T.speed * tb + (left - tb) * T.speed;
    return { run: r, state: time < r.in ? "coming" : "arriving", s: D.stop - back, v, doors: 0 };
  }
  if (time < r.go) {
    const doors = Math.min(1, (time - r.stand) / T.doors, (r.go - time) / T.doors);
    return { run: r, state: "standing", s: D.stop, v: 0, doors: Math.max(0, doors) };
  }
  const t = time - r.go;
  return { run: r, state: "leaving", s: D.stop + 0.5 * T.accel * t * t, v: T.accel * t, doors: 0 };
}

/** The arrivals that matter at `time`: from the one still about to the ones due within `ahead` s, in order. */
export function trainsNear(def: TrainsDef, T: P, seed: number, time: number, ahead: number): TrainRun[] {
  const out: TrainRun[] = [];
  const n0 = Math.max(0, Math.floor((time - T.first) / T.every) - 1);
  for (let n = n0; ; n++) {
    const r = trainRun(def, T, seed, n);
    if (r.in > time + ahead) break;
    if (r.out > time) out.push(r);
  }
  return out;
}

/** The train between the platforms at `time`, if there is one (never more: `every` is longer than a call takes). */
export function trainNow(def: TrainsDef, T: P, seed: number, time: number): TrainAt | null {
  const r = trainsNear(def, T, seed, time, 0)[0];
  return r && time >= r.in ? runAt(def, T, r, time) : null;
}

/** The next train on a track (or the one at it): what the boards show. */
export function nextOn(def: TrainsDef, T: P, seed: number, time: number, track: number): TrainRun {
  return trainsNear(def, T, seed, time, T.every * (def.tracks.length + 1)).find((r) => r.track === track)!;
}

/** The part of a train that is between the tunnels' inner ends (`reach` m past the platforms), as a box. */
export function trainBox(def: TrainsDef, a: TrainAt, reach: number): Box | null {
  const D = def.tracks[a.run.track];
  const lim = D.z + reach;
  const s1 = Math.min(a.s, lim),
    s0 = Math.max(a.s - def.length, -lim);
  if (s1 <= s0) return null;
  return {
    x0: D.x - def.half,
    x1: D.x + def.half,
    y0: def.y0,
    y1: def.y1,
    z0: D.dir > 0 ? s0 : -s1,
    z1: D.dir > 0 ? s1 : -s0,
  };
}

/** What the platform is told about a track: the signals, the edge lamps, the noises (`due`: s to the nose; < 0: it is in). */
export interface Warning {
  run: TrainRun;
  due: number;
  /** 0 nothing, 1 the board counts down, 2 chime and edge lamps, 3 signals red, 4 headlights and horn, 5 it is here. */
  level: 0 | 1 | 2 | 3 | 4 | 5;
}
export function warningOn(def: TrainsDef, T: P, seed: number, time: number, track: number): Warning {
  const run = nextOn(def, T, seed, time, track);
  const due = run.in - time;
  const level =
    due <= 0 ? 5 : due <= T.warnHorn ? 4 : due <= T.warnRed ? 3 : due <= T.warnChime ? 2 : due <= T.warnBoard ? 1 : 0;
  return { run, due, level };
}

/** Whether a car that sets off over the track now, `secs` on its way, could meet a train on it. */
export function trackBusy(def: TrainsDef, T: P, seed: number, time: number, track: number, secs: number): boolean {
  const r = nextOn(def, T, seed, time, track);
  return r.in <= time + secs && r.out > time;
}

/** The bed under (x, z), or -1. */
export function trackUnder(def: TrainsDef, x: number, z: number, room = 0): number {
  return def.tracks.findIndex((D) => Math.abs(x - D.x) < D.half + room && Math.abs(z) < D.z + 20);
}

/** Does a sphere touch the box? */
export function boxTouches(b: Box, x: number, y: number, z: number, r: number): boolean {
  const dx = Math.max(b.x0 - x, 0, x - b.x1),
    dy = Math.max(b.y0 - y, 0, y - b.y1),
    dz = Math.max(b.z0 - z, 0, z - b.z1);
  return dm.hypot(dx, dy, dz) < r;
}
