// The stick of the default touch layout (STICK): @kindling/input's TouchPad with its own stick maths, because this one
// is the gas and the brake as well as the steering, and an origin that creeps would brake by itself.
// - The origin is exactly where the thumb lands (never moved in from an edge: that would read as a push).
// - Each axis is its own (a box, not a circle): full gas and full lock fit under one thumb.
// - The origin follows only a thumb that has gone well past full travel, per axis: sideways soon (so the other lock is
//   near), forward and back later (so easing off the gas isn't a pull on the brake).
// - Landing near the zone's edge shortens the travel that way: the brake is always within reach.
// Output: raw travel, -1..1 per axis (x right, y down); the dead zones and curves are TouchDrive's (touchMap.ts).
import { TouchPad, type StickView } from "@kindling/input";

/** Travel (x the radius) before the origin follows: sideways, forward / back. */
const LEASH = { x: 1.15, y: 1.4 };
/** The shortest travel an edge may leave (x the radius). */
const SHORT = 0.5;

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

interface Thumb {
  id: number;
  ox: number;
  oy: number;
  x: number;
  y: number;
  /** Full travel each way, px. */
  l: number;
  r: number;
  u: number;
  d: number;
}

export class StickPad extends TouchPad {
  /** This file's stick; false: Kindling's own (CLASSIC). */
  drive = true;
  private thumb: Thumb | null = null;

  override down(id: number, x: number, y: number): void {
    const was = super.stickView().active;
    super.down(id, x, y);
    const s = this.layout.stick;
    if (was || !s || !super.stickView().active) return;
    const z = s.zone;
    const R = s.radius;
    const room = (px: number) => clamp(px, R * SHORT, R);
    this.thumb = {
      id,
      ox: x,
      oy: y,
      x,
      y,
      l: room(x - z.x),
      r: room(z.x + z.w - x),
      u: room(y - z.y),
      d: room(z.y + z.h - y),
    };
  }

  override move(id: number, x: number, y: number): void {
    super.move(id, x, y);
    const t = this.thumb;
    if (!t || t.id !== id) return;
    t.x = x;
    t.y = y;
    t.ox = clamp(t.ox, x - t.r * LEASH.x, x + t.l * LEASH.x);
    t.oy = clamp(t.oy, y - t.d * LEASH.y, y + t.u * LEASH.y);
  }

  override up(id: number): void {
    super.up(id);
    if (this.thumb?.id === id) this.thumb = null;
  }

  override cancel(id: number): void {
    super.cancel(id);
    if (this.thumb?.id === id) this.thumb = null;
  }

  override releaseAll(): void {
    super.releaseAll();
    this.thumb = null;
  }

  override output(): [number, number] {
    if (!this.drive) return super.output();
    const t = this.thumb;
    if (!t || !this.layout.stick) return [0, 0];
    const dx = t.x - t.ox,
      dy = t.y - t.oy;
    return [clamp(dx / (dx < 0 ? t.l : t.r), -1, 1), clamp(dy / (dy < 0 ? t.u : t.d), -1, 1)];
  }

  override stickView(): StickView {
    const v = super.stickView();
    const t = this.thumb;
    if (!this.drive || !v.active || !t) return v;
    return { ...v, cx: t.ox, cy: t.oy, x: t.x, y: t.y };
  }
}
