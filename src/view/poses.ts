// Render-frame car poses: the sim ticks at 60 Hz, the screen refreshes at whatever it likes (144 Hz, a wobbly 60), so
// every view (car models, chase cameras) draws each car between its last two ticks (FixedLoop.alpha) instead of at
// the latest one, which stepped the cars and cameras 0 / 1 / 2 ticks a frame (judder). A jump of more than `snap`
// metres in one tick (respawn, teleport) or a death / respawn is drawn as a cut, never smeared across the gap.
import * as THREE from "three";
import type { World } from "../sim/world.ts";

export interface Pose {
  pos: THREE.Vector3;
  q: THREE.Quaternion;
  vel: THREE.Vector3;
}

const pose = (): Pose => ({ pos: new THREE.Vector3(), q: new THREE.Quaternion(), vel: new THREE.Vector3() });

export class Poses {
  private prev: Pose[] = [];
  private prevAlive: boolean[] = [];
  private out: Pose[] = [];
  private have = false;

  constructor(private snap = 6) {}

  /** Call just before each world.step: what the cars were before the tick. */
  before(world: World): void {
    world.cars.forEach((c, i) => {
      const p = (this.prev[i] ??= pose());
      const b = c.body;
      p.pos.set(b.pos.x, b.pos.y, b.pos.z);
      p.q.set(b.q.x, b.q.y, b.q.z, b.q.w);
      p.vel.set(b.vel.x, b.vel.y, b.vel.z);
      this.prevAlive[i] = c.alive;
    });
    this.have = true;
  }

  /** Every car's pose `alpha` (0..1) of the way from the tick before the last to the last. */
  at(world: World, alpha: number): Pose[] {
    world.cars.forEach((c, i) => {
      const o = (this.out[i] ??= pose());
      const b = c.body;
      o.pos.set(b.pos.x, b.pos.y, b.pos.z);
      o.q.set(b.q.x, b.q.y, b.q.z, b.q.w);
      o.vel.set(b.vel.x, b.vel.y, b.vel.z);
      const p = this.prev[i];
      if (!this.have || !p || alpha >= 1 || this.prevAlive[i] !== c.alive || p.pos.distanceTo(o.pos) > this.snap)
        return;
      o.pos.lerpVectors(p.pos, o.pos, alpha);
      o.q.slerpQuaternions(p.q, o.q, alpha);
      o.vel.lerpVectors(p.vel, o.vel, alpha);
    });
    return this.out;
  }
}
