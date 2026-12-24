// Car parts (data/parts.json, docs/design.md): engine, gearbox, tyres and frame, each a set of multipliers and
// additions over a car's tuning. applyParts() builds the car section a car drives on; carStats() turns a car + parts
// into the five 0..1 bars the car select shows (speed, acceleration, handling, armor, weight), scaled over every
// car with each part option. The air (wing lift / control), ice grip, bash and
// wheel hold are hidden stats; the parts' `desc` lines and the cars' `line` say them.
import * as dm from "./dmath.ts";
import data from "../../data/parts.json" with { type: "json" };
import type { Tuning } from "./tuning.ts";

export type PartSlot = "engine" | "trans" | "tyres" | "frame";
export const PART_SLOTS: PartSlot[] = ["engine", "trans", "tyres", "frame"];

export interface Part {
  id: string;
  name: string;
  /** The car select's one line (what it gives, what it costs). */
  desc: string;
  mul?: Record<string, number>;
  add?: Record<string, number>;
}

export const PARTS: Record<PartSlot, Part[]> = {
  engine: data.engine as Part[],
  trans: data.trans as Part[],
  tyres: data.tyres as Part[],
  frame: data.frame as Part[],
};

export type Parts = Record<PartSlot, string>;
export const STOCK_PARTS: Parts = { engine: "stock", trans: "auto", tyres: "stock", frame: "stock" };

export function part(slot: PartSlot, id: string): Part {
  return PARTS[slot].find((p) => p.id === id) ?? PARTS[slot][0];
}

/** A car section with the parts applied (a fresh object; unknown part ids count as stock). */
export function applyParts(car: Tuning["car"], parts?: Partial<Parts>): Tuning["car"] {
  if (!parts) return car;
  const out = { ...car } as unknown as Record<string, number>;
  for (const slot of PART_SLOTS) {
    const p = part(slot, parts[slot] ?? "");
    for (const [k, v] of Object.entries(p.add ?? {})) if (k in out) out[k] += v;
    for (const [k, v] of Object.entries(p.mul ?? {})) if (k in out) out[k] *= v;
  }
  return out as unknown as Tuning["car"];
}

/** "v8.autopro.slicks.light" <-> Parts (the URL / save form). */
export function partsKey(p: Parts): string {
  return PART_SLOTS.map((s) => p[s]).join(".");
}
export function parseParts(key: string | undefined | null): Parts {
  const bits = (key ?? "").split(".");
  const out = { ...STOCK_PARTS };
  PART_SLOTS.forEach((s, i) => {
    if (PARTS[s].some((p) => p.id === bits[i])) out[s] = bits[i];
  });
  return out;
}

export interface Stats {
  speed: number;
  accel: number;
  handling: number;
  armor: number;
  weight: number;
}

const curve = (x: number, p: number) => (p === 1 ? x : dm.pow(x, p));

/** Top speed on the flat (m/s): where drive meets drag and rolling resistance. */
function topSpeed(c: Tuning["car"]): number {
  let lo = 0,
    hi = c.topSpeed;
  for (let i = 0; i < 24; i++) {
    const v = (lo + hi) / 2;
    const net = c.driveForce * (1 - curve(v / c.topSpeed, c.drivePow)) - c.airDrag * v * v - c.rollResist;
    if (net > 0) lo = v;
    else hi = v;
  }
  return lo;
}

/** Seconds from rest to 30 m/s on the flat (drive, drag, rolling resistance; tools/balance.ts measures it). */
function to30(c: Tuning["car"]): number {
  let v = 0,
    t = 0;
  const dt = 0.05;
  while (t < 20) {
    const drive = c.driveForce * (1 - curve(v / c.topSpeed, c.drivePow)) * (1 - (c.shiftKick * c.shiftTime) / 1.3);
    const a = (drive - c.airDrag * v * v - c.rollResist) / c.mass;
    if (v + a * dt >= 30) return t + (30 - v) / a;
    v += a * dt;
    t += dt;
  }
  return t;
}

/** Raw numbers behind the bars. Handling: cornering grip x the square root of how quickly the car swings round (fitted to tools/balance.ts
 * cornering at 25 m/s and brake-turn 180 times over 160 cars x parts, r 0.96). Armor: health, a little for wheels
 * that stay on. Weight: mass (knockback taken, crash damage dealt and taken). */
export function rawStats(c: Tuning["car"]): Stats {
  const df = 1 + (c.downforce * 625) / (c.mass * 11.8);
  const corner =
    dm.pow(c.grip, 1.27) *
    dm.pow(c.gripFast, 0.5) *
    dm.pow(c.gripRear, 0.21) *
    dm.pow(c.slideGrip, 0.5) *
    dm.pow(df, 0.41) *
    dm.pow(c.length, 0.17);
  const swing =
    dm.pow(c.length, -0.87) *
    dm.pow(c.inertiaScale * c.yawInertiaScale, -0.13) *
    dm.pow(c.gripRear, -0.57) *
    dm.pow(c.brakeTurnGrip, -0.1) *
    dm.pow(c.mass, 0.14) *
    dm.pow(c.grip, 1.17) *
    dm.pow(c.slideGrip, 1.1);
  return {
    speed: topSpeed(c),
    accel: 1 / to30(c),
    handling: corner * Math.sqrt(swing),
    armor: c.hp * dm.pow(c.wheelHold, 0.25),
    weight: c.mass,
  };
}

let range: { lo: Stats; hi: Stats } | null = null;

/** Bars (0.12..1) for a car (its tuned car section) with parts; `all` lists every car section for the range: every
 * car with one slot changed from stock at a time (stacked extremes clamp to the ends). */
export function carStats(car: Tuning["car"], parts: Parts, all: Tuning["car"][]): Stats {
  if (!range) {
    const lo = { speed: Infinity, accel: Infinity, handling: Infinity, armor: Infinity, weight: Infinity };
    const hi = { speed: -Infinity, accel: -Infinity, handling: -Infinity, armor: -Infinity, weight: -Infinity };
    for (const c of all)
      for (const slot of PART_SLOTS)
        for (const p of PARTS[slot]) {
          const s = rawStats(applyParts(c, { ...STOCK_PARTS, [slot]: p.id }));
          for (const k of Object.keys(s) as (keyof Stats)[]) {
            lo[k] = Math.min(lo[k], s[k]);
            hi[k] = Math.max(hi[k], s[k]);
          }
        }
    range = { lo, hi };
  }
  const s = rawStats(applyParts(car, parts));
  const out = { ...s };
  for (const k of Object.keys(s) as (keyof Stats)[]) {
    const span = range.hi[k] - range.lo[k];
    out[k] = 0.12 + 0.88 * (span > 0 ? Math.min(1, Math.max(0, (s[k] - range.lo[k]) / span)) : 0.5);
  }
  return out;
}
