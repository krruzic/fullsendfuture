// Gearboxes (docs/decisions.md "Manual gearboxes"). Auto boxes pick the gear from forward speed (gear g covers
// top / (gears * 1.05) of speed each, a small torque kick at each upshift). Manual boxes (car.manual, the parts'
// MANUAL STANDARD / SPORT / PRO) only change gear on the player's shift presses (Rush 2049: R up, C-down down):
// gear g redlines at topSpeed x ratio^(gears - g) of road speed; the revs are road speed over that redline. In the
// power band (rev >= peakRev) drive rises to +peakBonus, below bogRev (gears 2+) it bogs down to bogMin, at the
// redline the limiter cuts it, above it the engine brakes. A clean upshift (rev >= cleanRev) has no torque cut, a
// sloppy one cuts `kick` of the drive for shiftTime x sloppyTime. Pure functions of the car's state and tuning, so
// the HUD's shift light, the sound and the CPU drivers read exactly what the sim does.
import * as dm from "./dmath.ts";
import { dot, len } from "./math.ts";
import { fwdOf, type CarBody } from "./car.ts";
import type { Tuning } from "./tuning.ts";

type Car = Tuning["car"];
type Box = Tuning["gearbox"];

export const isManual = (c: Car): boolean => c.manual > 0;

/** Road speed (m/s) at which a manual box's gear g hits its redline. */
export function redSpeed(c: Car, G: Box, g: number): number {
  return c.topSpeed * dm.pow(G.ratio, c.gears - Math.max(1, Math.min(c.gears, g)));
}

/** Speed the revs follow: road speed going forward (a drift keeps its revs), forward speed otherwise. */
export function revSpeed(vFwd: number, speed: number): number {
  return vFwd > 0.5 ? speed : Math.max(0, vFwd);
}

function fwdSpeeds(b: CarBody): [number, number] {
  return [dot(b.vel, fwdOf(b.q)), len(b.vel)];
}

/** Engine revs 0..~1.3 (1 = the redline): manual from the gear's redline, auto from where it is in its band. */
export function revs(c: Car, G: Box, b: CarBody): number {
  const [vFwd, speed] = fwdSpeeds(b);
  if (isManual(c)) return revSpeed(vFwd, speed) / redSpeed(c, G, b.gear);
  const span = c.topSpeed / (c.gears * 1.05);
  return Math.min(1, Math.max(0, vFwd) / (b.gear * span));
}

/** Drive multiplier of a manual box at revs n in gear g (0 on the limiter). */
export function bandMul(G: Box, g: number, n: number): number {
  if (n >= 1) return 0;
  if (g > 1 && n < G.bogRev) return G.bogMin + ((1 - G.bogMin) * n) / G.bogRev;
  if (n > G.peakRev) return 1 + (G.peakBonus * (n - G.peakRev)) / (1 - G.peakRev);
  return 1;
}

/** Engine braking (N, positive = slowing) of a manual box revving past its redline. */
export function overRev(c: Car, G: Box, n: number): number {
  return n > 1 ? G.overRevBrake * c.driveForce * Math.min(1, (n - 1) / G.overRevSpan) : 0;
}

export interface Shift {
  gear: number;
  up: boolean;
  /** An upshift in the shift window: no torque cut. */
  clean: boolean;
}

/** One tick's shift presses on a manual box (nothing on an auto box, or past the first / last gear). */
export function shiftGear(c: Car, G: Box, b: CarBody, up: boolean, down: boolean): Shift | null {
  if (!isManual(c) || up === down) return null;
  if (up && b.gear < c.gears) {
    const clean = revs(c, G, b) >= G.cleanRev;
    b.gear++;
    b.shiftT = clean ? 0 : c.shiftTime * G.sloppyTime;
    return { gear: b.gear, up: true, clean };
  }
  if (down && b.gear > 1) {
    b.gear--;
    b.shiftT = c.shiftTime;
    return { gear: b.gear, up: false, clean: false };
  }
  return null;
}

/** What the shift light shows. */
export type Cue = "off" | "green" | "amber" | "shift" | "limit" | "bog";

export function shiftCue(c: Car, G: Box, b: CarBody, throttle = 1): Cue {
  return cueAt(c, G, b.gear, revs(c, G, b), throttle);
}

/** The cue for a gear at revs n (callers that already have the revs). */
export function cueAt(c: Car, G: Box, gear: number, n: number, throttle = 1): Cue {
  if (!isManual(c)) return "off";
  if (n >= 0.995) return "limit";
  const top = gear >= c.gears;
  if (!top && n >= G.cleanRev) return "shift";
  if (gear > 1 && n < G.bogRev && throttle > 0.1) return "bog";
  if (top) return "off";
  if (n >= G.amberRev) return "amber";
  if (n >= G.greenRev) return "green";
  return "off";
}

/** A CPU driver's shift for this tick: up at the shift point, down when bogging and the lower gear has room. */
export function botShift(c: Car, G: Box, b: CarBody): { shiftUp: boolean; shiftDown: boolean } {
  const none = { shiftUp: false, shiftDown: false };
  if (!isManual(c)) return none;
  const n = revs(c, G, b);
  if (b.gear < c.gears && n >= G.botUp) return { shiftUp: true, shiftDown: false };
  if (b.gear > 1 && n < G.botDown) {
    const lower = (n * redSpeed(c, G, b.gear)) / redSpeed(c, G, b.gear - 1);
    if (lower < G.botUp) return { shiftUp: false, shiftDown: true };
  }
  return none;
}
