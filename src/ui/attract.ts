// The attract mode's camera (the CPU drivers are GAMEPLAY's bots, src/sim/bot.ts): a chase cam that cuts between
// cars every few seconds. Reads the world only.
import * as THREE from "three";
import type { World } from "../sim/world.ts";
import { TUNING } from "../sim/tuning.ts";
import { ChaseCam } from "../view/camera.ts";
import { flyCeil } from "../view/respawnCam.ts";
import type { ViewRect } from "../view/renderer.ts";

/** The title's camera: chase one car, cut to another every few seconds, to the scorer after a kill. */
export class AttractCam {
  private chase = new ChaseCam(TUNING);
  watch = 0;
  private cutAt = 0;

  /** Cut to car `i` (after a kill). */
  cut(i: number, time: number): void {
    if (i === this.watch) return;
    this.watch = i;
    this.chase.reset();
    this.cutAt = time + 8;
  }

  views(w: World, dt: number, rect: ViewRect): { cam: THREE.PerspectiveCamera; rect: ViewRect; car: number }[] {
    if (w.time > this.cutAt) this.cut((this.watch + 1) % w.cars.length, w.time);
    const car = w.cars[this.watch];
    this.chase.ceil = flyCeil(w.spec.arena.name);
    if (car) this.chase.update(car, dt, false, w.arena.world, w.time);
    return [{ cam: this.chase.cam, rect, car: this.watch }];
  }
}
