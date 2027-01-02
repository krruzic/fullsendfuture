// The warning that a homing shot is on its way to a driver: his view's edge glows red on the side it comes from (up:
// ahead, down: behind), stronger and beating faster the nearer it is, and it sounds (src/app/sound.ts warn). With or
// without the BOOST rule; it only reads the World, so it is right online and in every view. The glow itself is the
// grade's (src/view/post.ts). Never more than three beats a second, and none with the system's reduced motion on.
import type { PerspectiveCamera, Vector4 } from "three";
import { incoming, type Incoming } from "../sim/incoming.ts";
import { inSlide } from "../sim/slide.ts";
import type { World } from "../sim/world.ts";
import { defaultShake } from "./reducedMotion.ts";

/** s before the hit that the glow starts to grow. */
const FAR = 1.8;
/** s before it that the second, nearer sound comes: about when a boost shakes it off. */
const NEAR = 0.7;

interface At {
  k: number;
  /** The way to the shot, flat. */
  x: number;
  z: number;
  beat: number;
  shot: number;
  near: boolean;
}

/** How strong the glow is (0..1) that many seconds before the hit. */
export const glowAt = (secs: number): number => 0.3 + 0.7 * Math.max(0, 1 - secs / FAR) ** 1.2;
/** Its beats a second. */
export const beatAt = (secs: number): number => 1.2 + 1.7 * Math.max(0, 1 - secs / FAR);

export class Warning {
  private at: At[] = [];
  private world: World | null = null;
  private steady = defaultShake() === 0;
  /** A shot has a car on this screen in its sights, or is nearly there. */
  onSound: ((car: number, near: boolean, shot: Incoming) => void) | null = null;

  /** In an avalanche's way from the siren on: the glow comes from the mountain, and grows with what is left. */
  private slide(w: World, car: number): { x: number; z: number; secs: number } | null {
    const D = w.spec.arena.slide,
      c = w.cars[car];
    if (!D || !c?.alive || !w.slideComes() || !inSlide(D, c.body.pos.x, c.body.pos.z, 1)) return null;
    return { x: 0, z: 1, secs: Math.max(0, w.slideAt!.in - w.time) * 0.3 };
  }

  /** A view's glow: its way in the view (right, up) strength in z (0: none) and width in w. */
  view(w: World, car: number, cam: PerspectiveCamera, dt: number, out: Vector4): Vector4 {
    if (w !== this.world) [this.world, this.at] = [w, []];
    const a = (this.at[car] ??= { k: 0, x: 0, z: 1, beat: 0, shot: -1, near: false });
    const s = dt > 0 || a.k > 0 ? incoming(w, car) : null;
    if (s) {
      if (s.shot !== a.shot) {
        Object.assign(a, { shot: s.shot, near: false, beat: a.k > 0.1 ? a.beat : 0 });
        // (a missile's launch has said it already)
        if (s.kind !== "missile") this.onSound?.(car, false, s);
      }
      if (!a.near && s.secs < NEAR) {
        a.near = true;
        this.onSound?.(car, true, s);
      }
      a.x = s.x;
      a.z = s.z;
      a.beat += dt * beatAt(s.secs);
    }
    const snow = s ? null : this.slide(w, car);
    if (snow) {
      [a.x, a.z] = [snow.x, snow.z];
      a.shot = -1;
      a.beat += dt * beatAt(snow.secs);
    }
    const to = s ? glowAt(s.secs) : snow ? glowAt(snow.secs) : 0;
    a.k += (to - a.k) * (1 - Math.exp(-dt * (to > a.k ? 22 : 9)));
    if (a.k < 0.01) return out.set(0, 0, 0, 0);
    const e = cam.matrixWorld.elements;
    // (the camera's right and its forward, flat)
    const rl = Math.hypot(e[0], e[2]) || 1,
      x = (a.x * e[0] + a.z * e[2]) / rl,
      y = (a.x * e[2] - a.z * e[0]) / rl;
    const beat = this.steady ? 1 : 0.7 + 0.3 * Math.cos(a.beat * Math.PI * 2);
    return out.set(x, y, a.k * beat, a.k);
  }
}
