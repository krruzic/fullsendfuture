// How a car on the car select's stage moves when somebody plays with it (the right stick, or a drag; nothing says so, it is
// there to be found): the stick spins it, with some weight, and the whole view leans with the stick and springs back when
// it is let go. The car stays turned as it was left for a while, then goes back to its slow idle turn. No DOM.

/** Full stick: radians a second round. */
const TURN = 5;
/** How quickly the spin follows the stick, and how quickly it runs down when let go (1/s). */
const FOLLOW = 14;
const DRAG = 2.6;
/** The view's spring (rad/s) and its damping (under 1: a small overshoot). */
const SPRING = 15;
const DAMP = 0.5;
/** How far the view rolls at full stick (radians). */
const LEAN = 0.085;
/** Seconds it stays as it was left, and seconds it takes to be turning by itself again. */
const STAY = 4;
const EASE = 1.6;
/** How far the view lifts and drops from its usual height (radians): never under the floor. */
export const TILT_MIN = -0.17;
export const TILT_MAX = 0.5;
/** A drag: radians a pixel. */
const PIXEL = 0.012;

export class Spin {
  /** The view's lift. */
  tilt = 0;
  /** The view's roll. */
  lean = 0;
  private v = 0;
  private vt = 0;
  private vl = 0;
  /** Seconds since it was let go (Infinity: turning by itself). */
  private since = Infinity;
  private kick = 0;
  private dragging = false;
  private moved = 0;

  constructor(
    public yaw: number,
    private idle: number,
  ) {}

  /** It is as somebody left it. */
  get posed(): boolean {
    return this.since < STAY;
  }

  /** Another car comes on with a twirl, unless somebody is looking at it from a side of their own. */
  twirl(v: number): void {
    if (!this.posed) this.kick = v;
  }

  reset(): void {
    this.v = this.vt = this.vl = this.kick = this.tilt = this.lean = this.moved = 0;
    this.since = Infinity;
    this.dragging = false;
  }

  grab(): void {
    this.dragging = true;
    this.v = this.vt = this.kick = this.moved = 0;
    this.since = 0;
  }

  /** The pointer moved (px): right turns the near side right, down shows more of the roof. */
  drag(dx: number, dy: number): void {
    if (!this.dragging) return;
    this.yaw += dx * PIXEL;
    this.moved += dx * PIXEL;
    this.tilt = Math.max(TILT_MIN, Math.min(TILT_MAX, this.tilt + dy * PIXEL * 0.6));
  }

  /** Let go; `keep` false: it was not meant (a flick to the next car). */
  drop(keep = true): void {
    this.dragging = false;
    if (keep) return;
    this.v = 0;
    this.since = Infinity;
  }

  /** x, y: the right stick, -1..1 (right, down). */
  step(dt: number, x = 0, y = 0): void {
    if (this.dragging) {
      this.since = 0;
      // (what it is thrown with)
      if (dt > 0) this.v += (Math.max(-9, Math.min(9, this.moved / dt)) - this.v) * (1 - Math.exp(-dt * 14));
      this.moved = 0;
      return;
    }
    if (x || y) this.since = this.kick = 0;
    else this.since += dt;
    // (finer near the middle)
    const want = x * (0.35 + 0.65 * Math.abs(x)) * TURN;
    this.v += (want - this.v) * (1 - Math.exp(-dt * (x ? FOLLOW : DRAG)));
    this.kick *= Math.exp(-dt * 3);
    const own = Math.max(0, Math.min(1, (this.since - STAY) / EASE));
    this.yaw += (this.v + this.idle * own + this.kick) * dt;
    // the view leans with the stick, as far as it is pushed
    for (let left = Math.min(dt, 0.1); left > 0; left -= 1 / 120) {
      const h = Math.min(left, 1 / 120);
      this.vt += ((y < 0 ? -y * TILT_MAX : y * TILT_MIN) - this.tilt) * SPRING * SPRING * h;
      this.vt -= this.vt * 2 * DAMP * SPRING * h;
      this.vl += (x * LEAN - this.lean) * SPRING * SPRING * h;
      this.vl -= this.vl * 2 * DAMP * SPRING * h;
      this.tilt += this.vt * h;
      this.lean += this.vl * h;
    }
    // (an overshoot stops at the floor)
    if (this.tilt < TILT_MIN) {
      this.tilt = TILT_MIN;
      this.vt = Math.max(0, this.vt);
    }
  }
}
