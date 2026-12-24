// Touch play without the DOM (the tests drive it): which canonical pad button each on-screen button plays, where
// the stick and the buttons sit on a landscape phone, and the touch seat's PadState -> Command rules.
// - Layout (CSS px, sizes in millimetres: a phone's CSS px is ~0.18 mm, a tablet's ~0.21): the left thumb steers on a
//   floating analog stick (it appears where the thumb lands, anywhere in the lower left); the right thumb has GAS in
//   the bottom corner (the biggest) with BRAKE, SLIDE and FIRE in an arc round it (a thumb rolls from one to the
//   next without lifting), WINGS outside the arc, small LOOK and DROP above them, the manual box's shift pair above
//   FIRE (only when the car has one) and a small PAUSE in the top corner. Left-handed: mirrored. The cluster shrinks
//   to fit short screens and stays inside the safe area (notch, home bar).
// - Command rules: a thumb that slides off GAS onto FIRE, WINGS, SLIDE or a shift button keeps the gas down until it
//   lifts (one thumb can't hold two buttons, and letting off the gas to shoot is no way to fight); onto BRAKE lets
//   go. AUTO-GAS: full gas by itself, the brake overrides it (GAS then does nothing). Steering gets a little expo:
//   a thumb is coarse near the centre.
import type { PadButton } from "@kindling/input";
import type { Command } from "../sim/world.ts";

export const TOUCH_KEYS = [
  "gas",
  "brake",
  "fire",
  "wings",
  "slide",
  "look",
  "drop",
  "shiftUp",
  "shiftDown",
  "pause",
] as const;
export type TouchKey = (typeof TOUCH_KEYS)[number];

/** The canonical button behind each on-screen button (src/app/padBindings.ts binds the touch family to these). */
export const TOUCH_BUTTON: Record<TouchKey, PadButton> = {
  gas: "south",
  brake: "east",
  wings: "west",
  fire: "rt",
  slide: "lb",
  look: "north",
  drop: "back",
  shiftUp: "up",
  shiftDown: "down",
  pause: "start",
};

export const TOUCH_LABEL: Record<TouchKey, string> = {
  gas: "GAS",
  brake: "BRAKE",
  fire: "FIRE",
  wings: "WINGS",
  slide: "SLIDE",
  look: "LOOK",
  drop: "DROP",
  shiftUp: "▲",
  shiftDown: "▼",
  pause: "II",
};

export interface TouchOpts {
  /** Gas held by itself; the brake overrides. */
  autoGas: boolean;
  /** Mirrored: buttons on the left, the stick on the right. */
  lefty: boolean;
  /** Button size, x the standard (0.8 .. 1.3). */
  size: number;
  /** Opacity of the idle controls (0.2 .. 0.9). */
  opacity: number;
}

export const TOUCH_DEFAULTS: TouchOpts = { autoGas: false, lefty: false, size: 1, opacity: 0.5 };

export interface Insets {
  l: number;
  t: number;
  r: number;
  b: number;
}

export interface TouchBtn {
  key: TouchKey;
  x: number;
  y: number;
  r: number;
  small: boolean;
}

export interface TouchPlan {
  /** Where a thumb may start the stick, its rest centre and its radius (full lock). */
  stick: { zone: { x: number; y: number; w: number; h: number }; cx: number; cy: number; radius: number };
  buttons: TouchBtn[];
  /** px per mm after the size option and the fit. */
  unit: number;
}

/** The right-hand cluster in units from GAS's centre (x toward the screen edge is +, y down is +): [x, y, r]. */
const CLUSTER: Record<Exclude<TouchKey, "pause">, [number, number, number]> = {
  gas: [0, 0, 8.5],
  // an arc of radius 17 round GAS: left and a touch lower, up-left, straight up
  brake: [-16.9, 2.1, 7],
  slide: [-12.3, -11.7, 6.5],
  fire: [1.6, -16.9, 7.5],
  // outside the arc (wings are for the air, where the gas does nothing)
  wings: [-29.5, -7, 6.5],
  look: [-23.5, -20.5, 4.5],
  drop: [-34.5, -18, 4.5],
  shiftUp: [2, -31.5, 5.5],
  shiftDown: [-10.5, -27.5, 5.5],
};
/** GAS's centre from the safe right / bottom edges, in units. */
const GAS_AT = { x: 11.5, y: 11 };
const PAUSE_R = 4;
/** The HUD's band along the top (scorebug, score tile), as a share of the height: nothing but PAUSE there; on the
 * stick's side the plate has the gauge under it, so the stick's zone starts lower. */
export const TOP_BAND = 0.17;
export const STICK_TOP = 0.3;

/** px per mm: phones ~5.5 CSS px, tablets ~4.8 (there is no API for the real size). */
export function pxPerMm(w: number, h: number): number {
  return Math.min(w, h) < 520 ? 5.5 : 4.8;
}

/** The controls for a w x h CSS px landscape screen. */
export function touchPlan(w: number, h: number, safe: Insets, o: TouchOpts, manual: boolean): TouchPlan {
  const mm = pxPerMm(w, h);
  const bottom = h - safe.b;
  const top = safe.t + h * TOP_BAND;
  // the tallest thing in the cluster (the shift pair when shown, else LOOK) must stay under the HUD's top band
  const tall = manual ? 31.5 + 5.5 : 20.5 + 4.5;
  const fit = (bottom - top) / (GAS_AT.y + tall + 1);
  // ... and the cluster's width within 58% of the screen (the stick keeps the rest)
  const wide = ((w - safe.l - safe.r) * 0.58) / (GAS_AT.x + 34.5 + 4.5);
  const u = Math.max(3.2, Math.min(mm * o.size, fit, wide));
  const dir = o.lefty ? -1 : 1;
  const gx = o.lefty ? safe.l + GAS_AT.x * u : w - safe.r - GAS_AT.x * u;
  const gy = bottom - GAS_AT.y * u;
  const buttons: TouchBtn[] = [];
  for (const key of TOUCH_KEYS) {
    if (key === "pause") continue;
    if ((key === "shiftUp" || key === "shiftDown") && !manual) continue;
    const [x, y, r] = CLUSTER[key];
    buttons.push({ key, x: gx + dir * x * u, y: gy + y * u, r: r * u, small: r < 5 });
  }
  const pr = Math.max(PAUSE_R * Math.min(u, mm), 18);
  buttons.push({
    key: "pause",
    x: o.lefty ? safe.l + pr + 4 : w - safe.r - pr - 4,
    y: safe.t + pr + 4,
    r: pr,
    small: true,
  });
  const radius = Math.max(40, 10 * Math.min(mm, u * 1.15));
  const zw = Math.round((w - safe.l - safe.r) * 0.42);
  const zy = Math.round(safe.t + h * STICK_TOP);
  const zone = { x: o.lefty ? w - safe.r - zw : safe.l, y: zy, w: zw, h: bottom - zy };
  return {
    stick: {
      zone,
      cx: o.lefty ? w - safe.r - radius - 9 * mm : safe.l + radius + 9 * mm,
      cy: bottom - radius - 7 * mm,
      radius,
    },
    buttons,
    unit: u,
  };
}

/** A thumb's steering: softer round the centre, full lock at full tilt. */
export function steerCurve(x: number): number {
  const a = Math.min(1, Math.abs(x));
  return Math.sign(x) * (0.45 * a + 0.55 * a * a);
}

type Held = { gas: boolean; brake: boolean; fire: boolean; wings: boolean; slide: boolean };

/** The touch seat's command rules, with the little state they need (one per seat). */
export class TouchDrive {
  /** GAS carried by a thumb that slid off it onto another button. */
  carry = false;
  private wasGas = false;
  private wasOther = false;

  reset(): void {
    this.carry = this.wasGas = this.wasOther = false;
  }

  /**
   * One tick: `held` are the touch buttons now, `shift` whether a shift was pressed this tick (it counts as a
   * button the thumb may have slid onto), `cmd` the plain pad mapping of the same state.
   */
  apply(cmd: Command, held: Held, o: TouchOpts, shift = false): Command {
    const other = held.fire || held.wings || held.slide || shift;
    // GAS let go in the same breath as one of the others going down: the thumb slid across
    if (this.wasGas && !held.gas && other && !this.wasOther) this.carry = true;
    if (!other || held.brake || held.gas) this.carry = false;
    this.wasGas = held.gas || this.carry;
    this.wasOther = other;
    const braking = held.brake;
    const throttle = braking && o.autoGas ? 0 : o.autoGas || held.gas || this.carry ? 1 : 0;
    return { ...cmd, steer: steerCurve(cmd.steer), throttle, brake: braking ? 1 : 0 };
  }
}
