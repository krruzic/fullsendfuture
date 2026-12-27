// The per-frame lights that aren't baked: car headlights, pickup / power-up glows and explosion flashes go to the
// arena shader (src/view/arenaView.ts); each car gets the baked light of the spot it is on (plus a floor) and a rim
// light in the arena's tint (src/view/carModels.ts) so it reads in the dark. Reads the world, never writes it.
import * as THREE from "three";
import type { GameEvent, World } from "../sim/world.ts";
import type { Tuning } from "../sim/tuning.ts";
import { fwdOf } from "../sim/car.ts";
import type { ArenaMesh } from "./arenaView.ts";
import type { CarViews } from "./cars.ts";
import type { Theme } from "./themes.ts";
import { GFX } from "./gfx/settings.ts";
import { blockersIn } from "./gfx/keys.ts";
import type { Day } from "./day/index.ts";

/** On a car until the arena's light map is in: it has to be seen on the plain arena (arenaView.ts waitFrag). */
const NO_MAP = new THREE.Color(0.34, 0.34, 0.36);

export class ArenaLighting {
  private booms: { pos: THREE.Vector3; t: number; k: number; y: THREE.Vector2 }[] = [];
  /** How far each car's headlights get: left of ahead, ahead, right (m). */
  private stops = [0, 1, 2, 3].map(() => new THREE.Vector3(1e3, 1e3, 1e3));
  private turn = 0;
  /** The floor under and the ceiling over a spot that a glow stands in, by the spot. */
  private between = new Map<string, THREE.Vector2>();
  private local: THREE.Color[] = [];
  /** Where each car's light comes from, eased. */
  private toward: THREE.Vector3[] = [];
  private tmpD = new THREE.Vector3();
  private tmp = new THREE.Color();
  private tmp2 = new THREE.Color();
  private rim: THREE.Color;
  private floor: THREE.Color;
  private sweepC: THREE.Color | null = null;

  constructor(
    private am: ArenaMesh,
    private T: Tuning,
    private th: Theme,
    private day: Day | null = null,
  ) {
    this.rim = new THREE.Color(th.rim).convertSRGBToLinear().multiplyScalar((th.rimPower * 1.3) / th.exposure);
    this.floor = new THREE.Color(th.hemiSky).convertSRGBToLinear().multiplyScalar((th.carFloor * 1.5) / th.exposure);
    if (th.beacons) this.sweepC = new THREE.Color(th.beacons.color).convertSRGBToLinear();
  }

  /** What keeps a light at `p` in: the floor under it and the ceiling over it, a hand past each. */
  private storey(w: World, p: THREE.Vector3): THREE.Vector2 {
    const W = w.arena.world;
    const up = W.raycast(p, { x: 0, y: 1, z: 0 }, 45),
      down = W.raycast(p, { x: 0, y: -1, z: 0 }, 45);
    return new THREE.Vector2(down ? down.point.y - 0.4 : -1e4, up ? up.point.y + 0.4 : 1e4);
  }

  private near(w: World, p: THREE.Vector3): THREE.Vector2 {
    const k = `${Math.round(p.x)},${Math.round(p.y / 2)},${Math.round(p.z)}`;
    let y = this.between.get(k);
    if (!y) {
      if (this.between.size > 200) this.between.clear();
      this.between.set(k, (y = this.storey(w, p)));
    }
    return y;
  }

  /** How much of the day's key reaches each car (0..1), eased: only asked for where no shadow map tells its paint. */
  private open: number[] = [];
  private sunOn(w: World, i: number, dt: number): number {
    const D = this.day!.S.key.dir,
      p = w.cars[i].body.pos;
    if (this.day!.S.floods > 0) return 1;
    const at = { x: p.x, y: p.y + 0.9, z: p.z };
    const hit = w.arena.world.raycast(at, D, 260) || blockersIn(w.arena.def, at, D);
    const to = hit ? 0 : 1;
    return (this.open[i] = (this.open[i] ?? to) + (to - (this.open[i] ?? to)) * Math.min(1, dt * 7));
  }

  /** The light level (linear luminance) where car i is, eased. */
  level(i: number): number | undefined {
    const c = this.local[i];
    return c && 0.3 * c.r + 0.5 * c.g + 0.2 * c.b;
  }

  handle(ev: GameEvent[], time: number): void {
    for (const e of ev)
      if (e.type === "explode")
        this.booms.push({
          pos: new THREE.Vector3(e.pos.x, e.pos.y + 1, e.pos.z),
          t: time,
          k: e.kind === "car" ? 9 : 5,
          y: new THREE.Vector2(NaN, NaN),
        });
  }

  frame(w: World, cars: CarViews, time: number, dt: number): void {
    this.turn++;
    const carL = w.cars.map((c, i) => {
      const f = fwdOf(c.body.q);
      const fwd = new THREE.Vector3(f.x, f.y - 0.12, f.z).normalize();
      const pos = new THREE.Vector3(c.body.pos.x + f.x * 2.2, c.body.pos.y + 0.4, c.body.pos.z + f.z * 2.2);
      const stop = (this.stops[i] ??= new THREE.Vector3(1e3, 1e3, 1e3));
      // (one ray a car a frame, in turn: 20 degrees left, level ahead, 20 degrees right)
      const k = this.turn % 3,
        a = (1 - k) * 0.35;
      const flat = Math.hypot(f.x, f.z);
      if (flat > 0.3) {
        const x = f.x / flat,
          z = f.z / flat;
        const d = { x: x * Math.cos(a) + z * Math.sin(a), y: Math.max(0, f.y), z: z * Math.cos(a) - x * Math.sin(a) };
        const hit = w.arena.world.raycast({ x: pos.x, y: pos.y + 0.5, z: pos.z }, d, 75);
        stop.setComponent(k, hit ? Math.hypot(hit.point.x - pos.x, hit.point.z - pos.z) : 1e3);
      } else stop.set(1e3, 1e3, 1e3);
      return {
        pos,
        fwd,
        stop,
        on: c.alive && !(c.invisUntil > w.time),
      };
    });
    const picks: { pos: THREE.Vector3; r: number; color: THREE.Color; y: THREE.Vector2 }[] = [];
    for (const p of w.pickups)
      if (p.holder < 0 && w.time >= p.readyAt)
        picks.push({
          pos: new THREE.Vector3(p.pos.x, p.pos.y + 0.6, p.pos.z),
          y: this.near(w, new THREE.Vector3(p.pos.x, p.pos.y + 0.6, p.pos.z)),
          r: 7,
          color: new THREE.Color(this.T.weapons[p.kind].color).convertSRGBToLinear().multiplyScalar(0.55),
        });
    for (const p of w.powers)
      if (w.time >= p.readyAt) {
        const pos = w.powerPos(p);
        picks.push({
          pos: new THREE.Vector3(pos.x, pos.y + 0.6, pos.z),
          y: this.near(w, new THREE.Vector3(pos.x, pos.y + 0.6, pos.z)),
          r: 7,
          color: new THREE.Color(this.T.powerups[p.kind].color).convertSRGBToLinear().multiplyScalar(0.55),
        });
      }
    // a special skin's beacons (src/view/specials.ts)
    cars.views.forEach((v, i) => {
      const c = w.cars[i];
      const lit = c.alive && !(c.invisUntil > w.time) ? v.lights?.cast() : null;
      if (lit)
        picks.push({
          pos: new THREE.Vector3(c.body.pos.x, c.body.pos.y + 1.4, c.body.pos.z),
          y: this.near(w, new THREE.Vector3(c.body.pos.x, c.body.pos.y + 1.4, c.body.pos.z)),
          r: 10,
          color: lit.clone().multiplyScalar(0.5),
        });
    });
    // nearest pickups to any player first (the shader takes 8)
    const me = w.cars[0]?.body.pos ?? { x: 0, z: 0 };
    picks.sort((a, b) => Math.hypot(a.pos.x - me.x, a.pos.z - me.z) - Math.hypot(b.pos.x - me.x, b.pos.z - me.z));
    this.booms = this.booms.filter((b) => time - b.t < 0.7 && time >= b.t - 0.01);
    for (const b of this.booms) if (Number.isNaN(b.y.x)) b.y.copy(this.storey(w, b.pos));
    const booms = this.booms
      .slice(-4)
      .map((b) => ({ pos: b.pos, y: b.y, k: b.k * Math.pow(1 - (time - b.t) / 0.7, 2) }));
    this.am.lights(carL, picks, booms);
    // cars: baked light under them, eased
    w.cars.forEach((c, i) => {
      const l = (this.local[i] ??= new THREE.Color(0.2, 0.2, 0.2));
      const lm = this.am.lightmap;
      const to = (this.toward[i] ??= new THREE.Vector3(0, 1, 0));
      const got = lm?.lightAt(c.body.pos, this.tmp, this.tmpD.set(0, 1, 0));
      if (got && this.day && !GFX.shadows) {
        // (the map has no direct sun in it: with the live shadows on, a car's own shader takes that)
        const { color, dir } = this.day.S.key;
        const k = this.sunOn(w, i, dt) * (this.day.S.floods > 0 ? 0 : 1),
          l = 0.3 * color.r + 0.5 * color.g + 0.2 * color.b;
        const flat = 0.35 + 0.65 * Math.max(dir.y, 0);
        const was = 0.3 * got.r + 0.5 * got.g + 0.2 * got.b;
        got.r += color.r * k * flat;
        got.g += color.g * k * flat;
        got.b += color.b * k * flat;
        this.tmpD.lerp(dir, (k * l) / Math.max(k * l + was, 1e-3)).normalize();
      }
      const target = got
        ? got.multiplyScalar(lm!.exposure * 0.5).add(this.floor)
        : this.tmp.copy(lm ? this.floor : NO_MAP);
      to.lerp(this.tmpD, Math.min(1, dt * 5));
      // the theme's moving light, as the arena shader puts it on the ground (arenaView.ts uCoreP / uSweep): the
      // core's breathing, the nearest beacon's beam passing over
      const { corePulse: cp, beacons: bk } = this.th;
      const px = c.body.pos.x,
        pz = c.body.pos.z;
      if (cp) {
        const t = Math.min(1, Math.max(0, (Math.hypot(px, pz) - cp.r1) / (cp.r0 - cp.r1)));
        target.multiplyScalar(1 + cp.amp * Math.sin(time * cp.rate) * t * t * (3 - 2 * t));
      }
      if (bk && this.sweepC) {
        const sec = (Math.PI * 2) / bk.n,
          off = (bk.off * Math.PI) / 180;
        const k = Math.floor((Math.atan2(px, pz) - off) / sec + 0.5);
        const ba = k * sec + off;
        const dx = px - Math.sin(ba) * bk.r,
          dy = c.body.pos.y + 0.6 - bk.y,
          dz = pz - Math.cos(ba) * bk.r;
        const dist = Math.hypot(dx, dy, dz),
          flat = Math.max(Math.hypot(dx, dz), 0.05 * dist);
        const ph = time * bk.rate + k * 2.4;
        const cc = (dx * Math.sin(ph) + dz * Math.cos(ph)) / flat;
        const e = Math.max(0, 1 - (dist - bk.reach * 0.35) / (bk.reach * 0.65));
        const att = ((cc ** 48 + 0.004) / (1 + dist * dist * 0.006)) * Math.min(1, e) ** 2 * (3 - 2 * Math.min(1, e));
        const g = att * bk.power * 0.12;
        target.r += this.sweepC.r * g;
        target.g += this.sweepC.g * g;
        target.b += this.sweepC.b * g;
      }
      // a screen's shifting light (Downtown's LED wall), as the ground under the car takes it
      if (got && this.am.ambientAt) {
        this.tmp2.setRGB(0, 0, 0);
        this.am.ambientAt(c.body.pos, this.tmp2);
        target.add(this.tmp2.multiplyScalar(0.5));
      }
      // explosions nearby light the cars too
      // (with the scene passes on, each pixel of the car takes them from where they are: src/view/gfx/lit.ts)
      for (const b of GFX.shadows ? [] : booms) {
        const d = b.pos.distanceTo(new THREE.Vector3(c.body.pos.x, c.body.pos.y, c.body.pos.z));
        target.r += (b.k * 0.3) / (1 + d * d * 0.03);
        target.g += (b.k * 0.16) / (1 + d * d * 0.03);
        target.b += (b.k * 0.06) / (1 + d * d * 0.03);
      }
      // (a car keeps its paint: a lamp's colour tints it, a sodium tube or a sunset must not repaint it)
      const grey = 0.3 * target.r + 0.5 * target.g + 0.2 * target.b;
      target.lerp(this.tmp2.setRGB(grey, grey, grey), 0.4);
      // never more than a well-lit spot: a car parked against a strip light or in a blast must not blow out
      const m = Math.max(target.r, target.g, target.b);
      if (m > 0.9) target.multiplyScalar(0.9 / m);
      l.lerp(target, Math.min(1, dt * 6));
      cars.setLight(i, l, this.rim, to);
    });
  }
}
