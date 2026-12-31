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

const WAYS = [
  [1, 0, 0],
  [-1, 0, 0],
  [0, 0, 1],
  [0, 0, -1],
  [0, 1, 0],
  [0, -1, 0],
];
const BURN = 0.7;
const level = (b: { k: number; t: number }, time: number): number =>
  b.k * Math.pow(Math.max(0, 1 - (time - b.t) / BURN), 2);
/** Glows the shader takes, and over how many metres the last of them goes out as another comes nearer. */
const PICKS = 8,
  GIVE = 12;

export class ArenaLighting {
  /** The four brightest blasts, each in the shader's place `slot` until it is out. */
  private booms: { pos: THREE.Vector3; t: number; k: number; y: THREE.Vector2; slot: number }[] = [];
  /** The floor under and the ceiling over each glow, eased where it moves: `y` now, `to` where it stands. */
  private between = new Map<string, { at: THREE.Vector3; y: THREE.Vector2; to: THREE.Vector2 }>();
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

  /** What keeps a light at `p` in: the floor under it and the ceiling over it, a hand past each (at most 14 m off: further
   * than any of them reaches that has only this to stop it). */
  private storey(w: World, p: THREE.Vector3): THREE.Vector2 {
    const W = w.arena.world;
    const up = W.raycast(p, { x: 0, y: 1, z: 0 }, 14),
      down = W.raycast(p, { x: 0, y: -1, z: 0 }, 14);
    return new THREE.Vector2(
      down ? Math.max(down.point.y - 0.4, p.y - 14) : p.y - 14,
      up ? Math.min(up.point.y + 0.4, p.y + 14) : p.y + 14,
    );
  }

  private near(w: World, whose: string, p: THREE.Vector3, dt: number): THREE.Vector2 {
    let s = this.between.get(whose);
    if (!s || s.at.distanceTo(p) > 4) {
      const y = this.storey(w, p);
      this.between.set(whose, (s = { at: p.clone(), y, to: y.clone() }));
    } else if (s.at.distanceTo(p) > 0.02) {
      s.to = this.storey(w, p);
      s.at.copy(p);
    }
    return s.y.lerp(s.to, Math.min(1, dt * 8));
  }

  /** A blast's light, clear of what it went off against: from within a wall's face it would light half the room. */
  private clear(w: World, p: THREE.Vector3): THREE.Vector3 {
    const room = 1.1;
    for (const [x, y, z] of WAYS) {
      const hit = w.arena.world.raycast(p, { x, y, z }, room);
      if (hit) p.addScaledVector(new THREE.Vector3(x, y, z), hit.t - room);
    }
    return p;
  }

  /** A lamp of the rules' own (the hot potato): on the ground, the walls and every car near it. */
  lamp: (() => { pos: THREE.Vector3; r: number; color: THREE.Color } | null) | null = null;
  /** Atomic's ooze: its pools' light and that of what sticks to the cars. */
  ooze: (() => { id: string; pos: THREE.Vector3; r: number; color: THREE.Color }[]) | null = null;
  /** Light the match's rules throw on a car at p (src/view/rulesView.ts): added to `out`, its share returned and where
   * it comes from in `dir`. */
  glow: ((p: { x: number; y: number; z: number }, out: THREE.Color, dir: THREE.Vector3) => number) | null = null;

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
      if (e.type === "explode") {
        let slot = [0, 1, 2, 3].find((s) => !this.booms.some((b) => b.slot === s));
        if (slot === undefined) {
          // (a fifth takes the place of the faintest)
          const old = this.booms.reduce((a, b) => (level(a, time) < level(b, time) ? a : b));
          slot = old.slot;
          this.booms.splice(this.booms.indexOf(old), 1);
        }
        this.booms.push({
          pos: new THREE.Vector3(e.pos.x, e.pos.y + 1, e.pos.z),
          t: time,
          k: e.kind === "car" ? 9 : 5,
          y: new THREE.Vector2(NaN, NaN),
          slot,
        });
      }
  }

  /** `viewed`: the cars that have a view of their own. */
  frame(w: World, cars: CarViews, time: number, dt: number, viewed: number[] = []): void {
    // from between each car's headlights, as it is drawn (giant and tiny ones too)
    const carL = w.cars.map((c, i) => {
      const f = fwdOf(c.body.q),
        { body, lamps } = cars.views[i];
      body.updateWorldMatrix(true, false);
      // (down in the dark they have their night's strength and more, whatever the hour does to the ones above)
      const U = this.th.under,
        low = U ? THREE.MathUtils.clamp((U.y - c.body.pos.y) / 2, 0, 1) : 0,
        more = U ? 1 + low * (U.head / Math.max(this.day?.S.head ?? 1, 0.05) - 1) : 1;
      return {
        pos: lamps.beam.at.clone().applyMatrix4(body.matrixWorld),
        fwd: new THREE.Vector3(f.x, f.y - 0.07, f.z).normalize(),
        half: lamps.beam.half * body.scale.x,
        on: c.alive && !(c.invisUntil > w.time) ? lamps.on * lamps.beam.power * more : 0,
        tint: lamps.beam.tint,
      };
    });
    const picks: { pos: THREE.Vector3; r: number; color: THREE.Color; y: THREE.Vector2 }[] = [];
    for (const [i, p] of w.pickups.entries())
      if (p.holder < 0 && w.time >= p.readyAt)
        picks.push({
          pos: new THREE.Vector3(p.pos.x, p.pos.y + 0.6, p.pos.z),
          y: this.near(w, `k${i}`, new THREE.Vector3(p.pos.x, p.pos.y + 0.6, p.pos.z), dt),
          r: 7,
          color: new THREE.Color(this.T.weapons[p.kind].color).convertSRGBToLinear().multiplyScalar(0.55),
        });
    for (const [i, p] of w.powers.entries())
      if (w.time >= p.readyAt) {
        const pos = w.powerPos(p);
        picks.push({
          pos: new THREE.Vector3(pos.x, pos.y + 0.6, pos.z),
          y: this.near(w, `w${i}`, new THREE.Vector3(pos.x, pos.y + 0.6, pos.z), dt),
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
          y: this.near(w, `c${i}`, new THREE.Vector3(c.body.pos.x, c.body.pos.y + 1.4, c.body.pos.z), dt),
          r: 10,
          color: lit.clone().multiplyScalar(0.5),
        });
    });
    // a train's headlamp, on whatever it comes toward
    const at = w.trainAt(),
      rail = at && w.spec.arena.trains?.tracks[at.run.track];
    if (at && rail) {
      const pos = new THREE.Vector3(rail.x, 1.9, rail.dir * (at.s + 7)),
        k = THREE.MathUtils.clamp((rail.z + 14 - Math.abs(pos.z)) / 14, 0, 1);
      if (k > 0) picks.push({ pos, y: this.near(w, "train", pos, dt), r: 32, color: new THREE.Color(1, 0.86, 0.62).multiplyScalar(3.4 * k) }); // prettier-ignore
    }
    const lamp = this.lamp?.();
    if (lamp) {
      const pos = lamp.pos.clone();
      picks.push({ pos, y: this.near(w, "lamp", pos, dt), r: lamp.r, color: lamp.color.clone() });
    }
    for (const o of this.ooze?.() ?? [])
      picks.push({ pos: o.pos.clone(), y: this.near(w, o.id, o.pos, dt), r: o.r, color: o.color.clone() });
    // the nearest to any car somebody looks at; the last ones fade as the first left out draws level, so none jumps
    const eyes = w.cars.filter((_, i) => i === 0 || viewed.includes(i));
    const far = new Map(
      picks.map((p) => [p, Math.min(...eyes.map((c) => Math.hypot(p.pos.x - c.body.pos.x, p.pos.z - c.body.pos.z)))]),
    );
    picks.sort((a, b) => far.get(a)! - far.get(b)!);
    const next = picks[PICKS] ? far.get(picks[PICKS])! : Infinity;
    for (const p of picks) p.color.multiplyScalar(THREE.MathUtils.clamp((next - far.get(p)!) / GIVE, 0, 1));
    this.booms = this.booms.filter((b) => time - b.t < BURN && time >= b.t - 0.01);
    for (const b of this.booms) if (Number.isNaN(b.y.x)) b.y.copy(this.storey(w, this.clear(w, b.pos)));
    const booms = this.booms.map((b) => ({ pos: b.pos, y: b.y, k: level(b, time), slot: b.slot }));
    this.am.lights(
      carL,
      picks,
      [0, 1, 2, 3].map((s) => booms.find((b) => b.slot === s)),
    );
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
      if (this.glow) {
        const k = this.glow(c.body.pos, target, this.tmpD);
        if (k > 0) to.lerp(this.tmpD, Math.min(1, dt * 5) * Math.min(1, k));
      }
      // (a car keeps its paint: a lamp's colour tints it, a sodium tube or a sunset must not repaint it)
      const grey = 0.3 * target.r + 0.5 * target.g + 0.2 * target.b;
      target.lerp(this.tmp2.setRGB(grey, grey, grey), 0.4);
      // never more than a well-lit spot: a car parked against a strip light or in a blast must not blow out
      const m = Math.max(target.r, target.g, target.b);
      if (m > 0.9) target.multiplyScalar(0.9 / m);
      // (eased from frame to frame, one that is not a number would stay: it is the car's paint and its view's exposure)
      if (!Number.isFinite(target.r + target.g + target.b)) target.copy(this.floor);
      if (!Number.isFinite(l.r + l.g + l.b)) l.copy(target);
      if (!Number.isFinite(to.x + to.y + to.z)) to.set(0, 1, 0);
      l.lerp(target, Math.min(1, dt * 6));
      cars.setLight(i, l, this.rim, to);
    });
  }
}
