// Engine rpm from the car's state (auto gears are cosmetic, so the sound owns their feel; a manual box passes its
// real revs): rpm climbs
// through each gear's speed band and drops at the upshift; on the ground at a crawl the throttle revs it (a launch);
// in the air the wheels spin free, so the throttle takes it to the limiter and lifting lets it fall to idle.
import type { EngineProfile } from "./engineDsp.ts";

export interface RpmIn {
  /** Forward speed, m/s (negative = reversing). */
  speed: number;
  gear: number;
  gears: number;
  /** The tuning's topSpeed (the gear bands are top / (gears * 1.05), as in the sim). */
  top: number;
  throttle: number;
  airborne: boolean;
  /** Shift kick timer (> 0 just after an upshift). */
  shiftT: number;
  /** A manual box's revs (src/sim/gearbox.ts, 1 = redline): the driver's gear, so no band guessing. */
  rev?: number;
}

/** Where in the band a gear starts after an upshift (fraction of idle..redline). */
const SHIFT_DROP = [0, 0.42, 0.5, 0.56, 0.6, 0.62];

export function engineRpm(p: EngineProfile, s: RpmIn): number {
  const range = p.redline - p.idle;
  if (s.airborne) return s.throttle > 0.2 ? p.redline * 0.97 : p.idle * 1.15;
  const v = Math.abs(s.speed);
  if (s.speed < -0.5) return p.idle + range * Math.min(0.6, v / 16) * (0.4 + 0.6 * s.throttle);
  if (s.rev !== undefined) {
    // a manual box: the revs it really has; a crawl in gear still revs with the throttle, the limiter holds it
    let n = Math.min(1, s.rev);
    if (s.gear === 1) n = Math.max(n, s.throttle * 0.45 * (1 - Math.min(1, v / 8)));
    n = Math.max(n, 0.08 + 0.1 * s.throttle);
    if (s.shiftT > 0) n *= 0.97;
    return p.idle + range * n;
  }
  const span = s.top / (s.gears * 1.05);
  const g = Math.max(1, Math.min(s.gears, s.gear));
  const f = Math.max(0, Math.min(1, (v - (g - 1) * span) / span));
  const lo = SHIFT_DROP[Math.min(SHIFT_DROP.length - 1, g - 1)];
  let n = lo + (1 - lo) * f;
  // launch: the throttle revs a car that hasn't got going yet
  if (g === 1) n = Math.max(n, s.throttle * 0.45 * (1 - Math.min(1, v / 8)));
  // off the throttle the box holds a gear low and smooth: revs follow road speed without upshift / downshift jumps
  const coast = 0.18 + 0.62 * Math.min(1, v / (span * s.gears * 0.85));
  n = s.throttle * n + (1 - s.throttle) * coast;
  if (s.shiftT > 0) n *= 0.97;
  return p.idle + range * Math.min(1, n);
}
