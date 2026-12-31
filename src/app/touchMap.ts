// Touch play without the DOM (the tests drive it): which canonical pad button each on-screen button plays, where
// the stick and the buttons sit on a landscape phone, and the touch seat's PadState -> Command rules.
// - STICK (the default): the left thumb drives on a floating stick (src/app/touchStick.ts): sideways steers, forward is
//   the gas (analog), back the brake / reverse. The right thumb has two big buttons: FIRE in the corner and, left of
//   it, the context button: SLIDE on the ground, WINGS in the air. BOOST sits under and between them (gone
//   with the BOOST rule off); LOOK and DROP are small on the outer edge above
//   FIRE, the manual box's shift pair above the context button (only when the car has one), PAUSE in the top corner.
// - CLASSIC (an option): the stick only steers (and pitches); GAS in the bottom corner (the biggest) with BRAKE, SLIDE
//   and FIRE in an arc round it, WINGS outside the arc, small LOOK and DROP above them, the shift pair above FIRE.
// - Both: sizes in millimetres (a phone's CSS px is ~0.18 mm, a tablet's ~0.21), mirrored left-handed, shrunk to fit
//   short screens, inside the safe area (notch, home bar).
// - Command rules, STICK: the gas stays on while the thumb rolls from forward to the side (a thumb swings in an arc: a
//   hard turn drags it down); it goes when the thumb comes back to the middle or behind it. In a real flight forward /
//   back pitch the open wings instead: a push still held from the ground isn't a pitch until it is eased, and a pull
//   still held from the air isn't the brake at once on landing. AUTO-GAS: full gas unless pulled back.
// - The context button (`Context`): a bump doesn't change its meaning (AIR_AFTER), a slide held into a real flight
//   opens the wings (SLIDE_TO_WINGS), wings held into the landing do nothing on the ground until pressed again. A
//   thumb that slides off WINGS onto FIRE keeps them open.
// - Command rules, CLASSIC: a thumb that slides off GAS onto FIRE, WINGS, SLIDE or a shift button keeps the gas down
//   until it lifts (one thumb can't hold two buttons, and letting off the gas to shoot is no way to fight); onto BRAKE
//   lets go. AUTO-GAS: full gas by itself, the brake overrides it (GAS then does nothing).
import type { PadButton } from "@kindling/input";
import type { Command } from "../sim/world.ts";

export const TOUCH_KEYS = [
  "gas",
  "brake",
  "fire",
  "wings",
  "slide",
  "boost",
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
  boost: "rb",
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
  boost: "BOOST",
  look: "LOOK",
  drop: "DROP",
  shiftUp: "▲",
  shiftDown: "▼",
  pause: "II",
};

export interface TouchOpts {
  /** Separate GAS / BRAKE / SLIDE / WINGS buttons (the first layout); false: the stick drives. */
  classic: boolean;
  /** Gas held by itself; the brake (STICK: pulling back) overrides. */
  autoGas: boolean;
  /** Mirrored: buttons on the left, the stick on the right. */
  lefty: boolean;
  /** Button size, x the standard (0.8 .. 1.3). */
  size: number;
  /** Opacity of the idle controls (0.2 .. 0.9). */
  opacity: number;
}

export const TOUCH_DEFAULTS: TouchOpts = { classic: false, autoGas: false, lefty: false, size: 1, opacity: 0.5 };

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

/** A right-hand cluster in units from its corner button's centre (x toward the screen edge is +, y down is +): [x, y,
 * r], and that centre from the safe right / bottom edges. */
interface Cluster {
  corner: { x: number; y: number };
  at: Partial<Record<TouchKey, [number, number, number]>>;
  /** Its height above the corner button's centre (the shift pair shown or not) and its width left of it. */
  tall: [auto: number, manual: number];
  wide: number;
}
const STICK_CLUSTER: Cluster = {
  corner: { x: 12.5, y: 12 },
  at: {
    fire: [0, 0, 9],
    // (the context button: SLIDE / WINGS)
    slide: [-18.5, -8.5, 8.5],
    // (under and between the two)
    boost: [-15.9, 6.2, 5.5],
    look: [6.5, -17, 4.5],
    drop: [6.5, -29, 4.5],
    shiftUp: [-12.5, -24, 5.5],
    shiftDown: [-25, -22, 5.5],
  },
  tall: [33.5, 33.5],
  wide: 30.5,
};
const CLASSIC_AT: Cluster["at"] = {
  gas: [0, 0, 8.5],
  // an arc of radius 17 round GAS: left and a touch lower, up-left, straight up
  brake: [-16.9, 2.1, 7],
  slide: [-12.3, -11.7, 6.5],
  fire: [1.6, -16.9, 7.5],
  // outside the arc (wings are for the air, where the gas does nothing)
  wings: [-29.5, -7, 6.5],
  boost: [-31, 5, 5.5],
  look: [-23.5, -20.5, 4.5],
  drop: [-34.5, -18, 4.5],
  shiftUp: [2, -31.5, 5.5],
  shiftDown: [-10.5, -27.5, 5.5],
};
const CLASSIC_CLUSTER: Cluster = {
  corner: { x: 11.5, y: 11 },
  at: CLASSIC_AT,
  tall: [20.5 + 4.5, 31.5 + 5.5],
  wide: 34.5 + 4.5,
};
const PAUSE_R = 4;
/** The HUD's band along the top (scorebug, score tile), as a share of the height: nothing but PAUSE there; on the
 * stick's side the plate has the gauge under it, so the stick's zone starts lower. */
export const TOP_BAND = 0.17;
export const STICK_TOP = 0.3;

/** The on-screen controls as circles, for whatever is drawn round them. */
export function touchDiscs(p: TouchPlan): { x: number; y: number; r: number }[] {
  return [...p.buttons, { x: p.stick.cx, y: p.stick.cy, r: p.stick.radius }];
}

/**
 * How far along the way from (cx, cy) to (x, y) (a share, 1: all of it) a mark `m` wide each way, reaching `tail`
 * back toward the centre, can go and stay clear of the discs.
 */
export function clearOf(
  cx: number,
  cy: number,
  x: number,
  y: number,
  m: number,
  tail: number,
  discs: readonly { x: number; y: number; r: number }[],
): number {
  const dx = x - cx,
    dy = y - cy;
  const l = Math.hypot(dx, dy);
  let at = l;
  // (each step back may run into another disc further in)
  for (let pass = 0; pass <= discs.length; pass++) {
    let next = at;
    for (const d of discs) {
      const px = d.x - cx,
        py = d.y - cy;
      const along = (px * dx + py * dy) / l;
      const off = Math.abs(px * dy - py * dx) / l;
      const R = d.r + m;
      if (off >= R) continue;
      const half = Math.sqrt(R * R - off * off);
      if (at > along - half && at - tail < along + half) next = Math.min(next, along - half);
    }
    if (next === at) break;
    at = next;
  }
  return Math.max(0, at) / l;
}

/** px per mm: phones ~5.5 CSS px, tablets ~4.8 (there is no API for the real size). */
export function pxPerMm(w: number, h: number): number {
  return Math.min(w, h) < 520 ? 5.5 : 4.8;
}

/** The controls for a w x h CSS px landscape screen. */
export function touchPlan(w: number, h: number, safe: Insets, o: TouchOpts, manual: boolean, boost = true): TouchPlan {
  const mm = pxPerMm(w, h);
  const bottom = h - safe.b;
  const top = safe.t + h * TOP_BAND;
  const C = o.classic ? CLASSIC_CLUSTER : STICK_CLUSTER;
  // the cluster must stay under the HUD's top band
  const fit = (bottom - top) / (C.corner.y + C.tall[manual ? 1 : 0] + 1);
  // ... and its width within 58% of the screen (the stick keeps the rest)
  const wide = ((w - safe.l - safe.r) * 0.58) / (C.corner.x + C.wide);
  const u = Math.max(3.2, Math.min(mm * o.size, fit, wide));
  const dir = o.lefty ? -1 : 1;
  const gx = o.lefty ? safe.l + C.corner.x * u : w - safe.r - C.corner.x * u;
  const gy = bottom - C.corner.y * u;
  const buttons: TouchBtn[] = [];
  for (const key of TOUCH_KEYS) {
    if (key === "pause") continue;
    if ((key === "shiftUp" || key === "shiftDown") && !manual) continue;
    if (key === "boost" && !boost) continue;
    const at = C.at[key];
    if (!at) continue;
    const [x, y, r] = at;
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

/** CLASSIC's steering: softer round the centre, full lock at full tilt. */
export function steerCurve(x: number): number {
  const a = Math.min(1, Math.abs(x));
  return Math.sign(x) * (0.45 * a + 0.55 * a * a);
}

/** The driving stick's shape, in shares of its travel (x sideways, f forward). */
export const STICK = {
  /** Steering: dead under this, full lock at `lock` (short of the end, so full gas and full lock fit together). */
  dead: 0.08,
  lock: 0.9,
  /** ... `brakeDead` more of it dead at full brake: pulling back a little crooked still brakes straight and reverses. */
  brakeDead: 0.22,
  /** Gas from here to full. */
  gas: [0.12, 0.6],
  /** Brake from here to full, starting `brakeSide` later at full side (a thumb swinging to a side dips). */
  brake: [0.22, 0.7],
  brakeSide: 0.2,
  /** ... with AUTO-GAS, where the thumb rests right beside the brake. */
  brakeSideAuto: 0.3,
  /** The gas holds while the thumb is this far to the side and no farther back than `coast`. */
  hold: 0.35,
  coast: 0.15,
  /** Pitch: dead under this. */
  pitch: 0.15,
} as const;

/** s in the air before a flight counts as one (nearly half the hops in the arenas are shorter: bumps, kerbs). */
export const AIR_AFTER = 0.18;
/** s in the air before a slide that was already being held opens the wings. */
export const SLIDE_TO_WINGS = 0.4;
/** Held at least this long on the ground (ticks) is a slide; shorter is a press meant for the jump. */
const SLIDE_TICKS = 15;
/** s after a landing that a pull still held from the air doesn't brake. */
export const LAND_GRACE = 0.35;

const ramp = (v: number, a: number, b: number) => Math.max(0, Math.min(1, (v - a) / (b - a)));

/** What the rules need to know of the touch seat's car (its CarBody). */
export interface CarAir {
  airTime: number;
  groundTime: number;
  bodyContact: boolean;
}

/** s in the air (0: on its wheels, or lying on its body). */
const airTime = (b: CarAir | null) => (b && !b.bodyContact ? b.airTime : 0);

/** The context button: SLIDE on the ground, WINGS in the air. */
export class Context {
  /** What it does (held), or would do (pressed now): the button's label. */
  shows: "slide" | "wings" = "slide";
  slide = false;
  wings = false;
  private hold: "none" | "slide" | "wings" = "none";
  private ground = 0;
  /** The wings' first flight in this press (after a touchdown only a real flight opens them again). */
  private first = true;
  private carry = false;
  private wasDown = false;
  private wasFire = false;

  reset(): void {
    Object.assign(this, new Context());
  }

  step(down: boolean, fire: boolean, b: CarAir | null): void {
    const t = airTime(b);
    const flying = t >= AIR_AFTER;
    // off WINGS onto FIRE in the same breath: the thumb slid across, the wings stay open
    if (this.wasDown && !down && this.wings && fire && !this.wasFire) this.carry = true;
    if (!fire || t === 0) this.carry = false;
    this.wasDown = down;
    this.wasFire = fire;
    if (!down && !this.carry) {
      this.hold = "none";
      this.ground = 0;
    } else if (this.hold === "none") {
      this.hold = flying ? "wings" : "slide";
      this.first = true;
    }
    if (this.hold === "slide") {
      if (t === 0) this.ground++;
      else if (t >= (this.ground > SLIDE_TICKS ? SLIDE_TO_WINGS : AIR_AFTER)) {
        this.hold = "wings";
        this.first = true;
      }
    }
    if (this.hold === "wings" && t === 0) this.first = false;
    this.slide = this.hold === "slide";
    this.wings = this.hold === "wings" && t > 0 && (this.first || flying);
    this.shows = this.slide ? "slide" : this.wings || flying ? "wings" : "slide";
  }
}

type Held = { gas: boolean; brake: boolean; fire: boolean; wings: boolean; slide: boolean };

/** The touch seat's command rules, with the little state they need (one per seat). */
export class TouchDrive {
  /** CLASSIC: GAS carried by a thumb that slid off it onto another button. */
  carry = false;
  /** STICK: the context button. */
  readonly context = new Context();
  /** The pedals as last sent (the stick lights up with them). */
  gas = 0;
  brake = 0;
  /** STICK: keep the gas while the thumb rolls to the side (off only in tools/touchfeel.ts, to compare). */
  holdGas = true;
  private wasGas = false;
  private wasOther = false;
  private wasFlying = false;
  /** The way (forward 1, back -1) the stick was held into the flight: not a pitch until it is eased. */
  private pushed = 0;
  /** Pulled back in the air: not the brake at once on landing. */
  private pulled = false;

  reset(): void {
    this.carry = this.wasGas = this.wasOther = this.wasFlying = this.pulled = false;
    this.gas = this.brake = this.pushed = 0;
    this.context.reset();
  }

  /**
   * One tick: `held` are the touch buttons now, `shift` whether a shift was pressed this tick (it counts as a
   * button the thumb may have slid onto), `cmd` the plain pad mapping of the same state, `body` the seat's car.
   */
  apply(cmd: Command, held: Held, o: TouchOpts, shift = false, body: CarAir | null = null): Command {
    const c = o.classic ? this.classic(cmd, held, o, shift) : this.stick(cmd, held, o, body);
    // (which way it goes is the stick's as it is, wings or not)
    if (cmd.boost) c.pitch = cmd.pitch;
    this.gas = c.throttle;
    this.brake = c.brake;
    return c;
  }

  private stick(cmd: Command, held: Held, o: TouchOpts, body: CarAir | null): Command {
    const x = cmd.steer,
      f = cmd.pitch;
    const side = Math.abs(x);
    const S = STICK;
    const lean = (o.autoGas ? S.brakeSideAuto : S.brakeSide) * side;
    this.context.step(held.slide, held.fire, body);
    const t = airTime(body);
    const flying = t >= AIR_AFTER;
    if (flying && !this.wasFlying) this.pushed = Math.abs(f) > S.pitch ? Math.sign(f) : 0;
    if (Math.abs(f) < S.pitch || Math.sign(f) !== this.pushed) this.pushed = 0;
    // (a scrape along a wall mid-flight isn't a new flight)
    this.wasFlying = flying || (this.wasFlying && !!body && body.airTime > 0);

    const behind = f < -(S.coast + lean);
    let gas = ramp(f, S.gas[0], S.gas[1]);
    if (o.autoGas) gas = behind ? 0 : 1;
    else if (this.holdGas && !behind && side > S.hold) gas = Math.max(gas, this.gas);

    let brake = ramp(-f - lean, S.brake[0], S.brake[1]);
    if (flying) {
      if (behind) this.pulled = this.pushed >= 0;
      brake = 0;
    }
    if (!behind || (t === 0 && (body?.groundTime ?? 1) > LAND_GRACE)) this.pulled = false;
    if (this.pulled) brake = 0;

    const dead = S.dead + S.brakeDead * brake;
    const { slide, wings } = this.context;
    const p = wings && !this.pushed ? Math.sign(f) * ramp(Math.abs(f), S.pitch, 1) : 0;
    return {
      ...cmd,
      // (linear: the sim has its own curve)
      steer: Math.sign(x) * ramp(side, dead, S.lock),
      throttle: gas,
      brake,
      pitch: p,
      handbrake: slide,
      wings,
    };
  }

  private classic(cmd: Command, held: Held, o: TouchOpts, shift: boolean): Command {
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
