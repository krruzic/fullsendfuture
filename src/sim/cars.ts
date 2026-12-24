// The 13 cars (data/cars.json, docs/cars.md): each one is the base car of data/tuning.json with a few of its
// numbers overridden (mass, dimensions, wheel positions and size, suspension, grip). carTuning() builds the Tuning a
// car's physics runs on; the wheels section's tyreScale (the big-tyres cheat) scales every tyre.
import data from "../../data/cars.json" with { type: "json" };
import type { Tuning } from "./tuning.ts";
import { applyParts, type Parts } from "./parts.ts";

export interface CarDef {
  id: string;
  name: string;
  kind: string;
  line: string;
  /** The car select's strength and weakness (short). */
  strong: string;
  weak: string;
  /** Weight class (docs). */
  frame: string;
  body: number[];
  zones: string[];
  rim: number;
  tyreWidth: number;
  /** Exposed-wheel suspension (view only): body anchor half-x and height, [front, back]. */
  arms?: { x: number[]; y: number[] };
  /** Glide wing hinge overrides (view only; default: found on the body's flank between the wheels). */
  wing?: { y?: number; z?: number; scale?: number };
  tune: Partial<Tuning["car"]>;
}

export const CAR_DEFS: CarDef[] = data.cars as CarDef[];
export const CAR_IDS = CAR_DEFS.map((c) => c.id);

export function carDef(id: string): CarDef | undefined {
  return CAR_DEFS.find((c) => c.id === id);
}

/** The Tuning a car of model `id` drives on: the shared one with that car's overrides and its parts (a fresh
 * object). An unknown id ("base") is the plain tuning.json car (tests, the drive tool). */
export function carTuning(T: Tuning, id: string, parts?: Parts): Tuning {
  return { ...T, car: applyParts({ ...T.car, ...carDef(id)?.tune }, parts) };
}

/**
 * carTuning() for the World's tick (it asked for a fresh one per car per tick: two 217-key spreads each, half of the
 * step's time in the browser): the same object back per car while the tuning's sections, every number of its car
 * section, the car's model and its parts are what they were when it was built. `check` looks at the tuning (once a
 * tick: a live edit in the tuning panel, or a test writing into the tuning, is seen on the next one). Nobody writes
 * into the results.
 */
export class CarTunings {
  private T: Tuning | null = null;
  /** The tuning's sections (by identity) and every value of its car section (the `_` notes aside) when the results
   * were built. */
  private top: unknown[] = [];
  private keys: string[] = [];
  private car: unknown[] = [];
  private memo: ({ id: string; parts?: Parts; partIds: string[]; out: Tuning } | undefined)[] = [];

  check(T: Tuning): void {
    if (this.T === T && this.sameTop(T) && this.sameCar(T.car as unknown as Record<string, unknown>)) return;
    this.T = T;
    this.top.length = 0;
    for (const k in T) this.top.push((T as Record<string, unknown>)[k]);
    const car = T.car as unknown as Record<string, unknown>;
    this.keys = Object.keys(car).filter((k) => !k.endsWith("_"));
    this.car = this.keys.map((k) => car[k]);
    this.memo.length = 0;
  }

  private sameCar(car: Record<string, unknown>): boolean {
    const keys = this.keys,
      vals = this.car;
    for (let i = 0; i < keys.length; i++) {
      const v = car[keys[i]];
      if (v !== vals[i] && (v === v || vals[i] === vals[i])) return false;
    }
    return true;
  }

  private sameTop(T: Tuning): boolean {
    let i = 0;
    for (const k in T) if ((T as Record<string, unknown>)[k] !== this.top[i++]) return false;
    return i === this.top.length;
  }

  /** Car `slot`'s tuning on the checked tuning. */
  get(slot: number, id: string, parts?: Parts): Tuning {
    const m = this.memo[slot];
    if (m && m.id === id && m.parts === parts) {
      const p = m.partIds;
      // (a Parts object may be edited in place between matches)
      if (!parts || (parts.engine === p[0] && parts.trans === p[1] && parts.tyres === p[2] && parts.frame === p[3]))
        return m.out;
    }
    const out = carTuning(this.T!, id, parts);
    this.memo[slot] = { id, parts, partIds: parts ? [parts.engine, parts.trans, parts.tyres, parts.frame] : [], out };
    return out;
  }
}

/** Front and rear tyre radius (m) with the tyre-scale cheat. */
export function tyreRadius(T: Tuning, front: boolean): number {
  const c = T.car;
  return c.wheelRadius * (front ? 1 : c.rearWheelScale) * T.wheels.tyreScale;
}
