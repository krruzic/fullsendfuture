// What the wheels kick up: clay, snow, ice, turf, grit (what lies where: ground.ts). Every wheel throws by what
// it is doing: pulling away, braking, sliding sideways, landing; at a steady roll next to nothing (deep snow and dry clay
// hang a little in the air behind a fast car). One instanced draw of its own (sprites.ts, `spray`): lumps bounce once and
// lie there, powder sinks and settles, all of it lit where it was thrown up and gone by distance and close to a camera.
import * as THREE from "three";
import type { World } from "../../sim/world.ts";
import type { CarBody } from "../../sim/car.ts";
import { Surface } from "../../sim/collide.ts";
import type { ArenaDef } from "../../sim/arena.ts";
import type { Day } from "../day/index.ts";
import type { Lightmap } from "../lightmap.ts";
import { ownKeys, type KeyLight } from "../gfx/keys.ts";
import { rnd } from "../rand.ts";
import { Tile } from "./atlas.ts";
import { Ground, Loose } from "./ground.ts";
import { fxAmbient, Mode, spec, Sprites, type Spec } from "./sprites.ts";

const PUFF = { tile: Tile.Puff0, tiles: 4, mode: Mode.Puff, c0: "#ffffff", add: 0 } as const;
const LUMP = { mode: Mode.Lump, c0: "#ffffff", a1: 1, add: 0 } as const;

// (a lump's `shutter` is its shape: height over width)
const P = {
  clod: spec({ ...LUMP, tile: Tile.Shard, life: [1.0, 1.9], size: [0.08, 0.3], gravity: 17, spin: 12, shutter: 0.75 }),
  crumb: spec({ ...LUMP, tile: Tile.Shard, life: [1.4, 2.8], size: [0.07, 0.22], gravity: 13, spin: 9, shutter: 0.85 }),
  chip: spec({ ...LUMP, tile: Tile.Shard, life: [0.9, 1.8], size: [0.04, 0.12], gravity: 18, spin: 18, shutter: 0.5 }),
  blade: spec({
    ...LUMP,
    tile: Tile.Streak,
    life: [0.9, 1.9],
    size: [0.3, 0.6],
    gravity: 9,
    spin: 13,
    shutter: 0.34,
  }),
  glint: spec({ ...LUMP, tile: Tile.Glow, life: [0.5, 1.1], size: [0.09, 0.22], gravity: 10, shutter: 1, add: 0.7 }),
  /** The dense body of a roostertail: gone before it is a cloud. */
  spatter: spec({
    ...PUFF,
    life: [0.45, 0.95],
    size: [0.4, 0.8],
    grow: [2.2, 3.2],
    gravity: 8,
    drag: 1.2,
    spin: 2,
    a0: 0.85,
  }),
  /** Dust that hangs and drifts. */
  haze: spec({
    ...PUFF,
    life: [1.5, 2.7],
    size: [0.6, 1.0],
    grow: [3, 4.2],
    gravity: -0.15,
    drag: 1.7,
    spin: 0.7,
    a0: 0.5,
    fadeIn: 0.1,
  }),
  /** Snow in the air: it billows, sinks and settles. */
  powder: spec({
    ...PUFF,
    life: [1.1, 2.3],
    size: [0.45, 0.85],
    grow: [2.6, 3.8],
    gravity: 2.6,
    drag: 2.1,
    spin: 0.9,
    a0: 0.8,
    fadeIn: 0.05,
  }),
};

/** By preset: how much of it, how much of that is cloud (the part that costs pixels), how far off it is drawn (m). */
const LEVELS: Record<string, { rate: number; cloud: number; far: number }> = {
  mobile: { rate: 0.2, cloud: 0.3, far: 34 },
  low: { rate: 0.25, cloud: 0.35, far: 42 },
  medium: { rate: 0.55, cloud: 0.65, far: 70 },
  high: { rate: 1, cloud: 1, far: 105 },
  ultra: { rate: 1, cloud: 1, far: 130 },
};

const clamp = (x: number, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const tint = new THREE.Color();
const lit = new THREE.Color();

interface WheelAt {
  kind: Loose;
  x: number;
  y: number;
  z: number;
  /** Albedo of what is loose there. */
  col: THREE.Color;
  /** What is owed of each kind of particle. */
  acc: number[];
}
interface CarAt {
  t: number;
  /** Speed along the nose at `t`, and how fast it changes (m/s2, eased). */
  v: number;
  pull: number;
  /** How fast it was falling (m/s) while no wheel touched the ground. */
  fall: number;
  light: THREE.Color;
  lightT: number;
  wheels: WheelAt[];
}

/** The light a thing thrown up at a place takes (the arena shader's own numbers: what is baked, the key, the fill). */
/** (`bare`: without the key light, for who adds it with its shadow) */
export type LightAt = (x: number, y: number, z: number, out: THREE.Color, bare?: boolean) => void;

export function groundLight(def: ArenaDef, world: World, map: () => Lightmap | null, day: () => Day | null): LightAt {
  const floods: KeyLight[] = ownKeys(def).filter((k) => k.pos);
  const p = { x: 0, y: 0, z: 0 },
    d = new THREE.Vector3(),
    baked = new THREE.Color();
  return (x, y, z, out, bare) => {
    const lm = map(),
      S = day()?.S;
    p.x = x;
    p.y = y + 0.3;
    p.z = z;
    const got = lm?.lightAt(p, baked);
    if (!got) {
      out.copy(fxAmbient()).multiplyScalar(0.6);
      return;
    }
    const E = lm!.exposure;
    out.copy(got).multiplyScalar(E);
    if (!S) return;
    out.r += S.fill.r;
    out.g += S.fill.g;
    out.b += S.fill.b;
    if (bare) return;
    // (a cloud is lit all through: two thirds of a face square on to the light)
    if (S.floods > 0) {
      for (const k of floods) {
        d.set(x, y, z).sub(k.pos!);
        const r2 = d.lengthSq();
        d.divideScalar(Math.sqrt(r2));
        let e = 0;
        for (const c of k.cones) {
          const t = clamp((d.dot(c.axis) - c.cos) * c.soft);
          e += c.power * t * t * (3 - 2 * t);
        }
        const l = (0.65 * E * S.floods * e) / r2;
        out.r += k.color.r * l;
        out.g += k.color.g * l;
        out.b += k.color.b * l;
      }
      return;
    }
    p.y = y + 0.9;
    if (S.key.dir.y > 0 && !world.arena.world.raycast(p, S.key.dir, 200)) {
      out.r += S.key.color.r * 0.65 * E;
      out.g += S.key.color.g * 0.65 * E;
      out.b += S.key.color.b * 0.65 * E;
    }
  };
}

export class WheelSpray {
  readonly sprites = new Sprites({ cap: 2600, order: 2.9, spray: true });
  readonly ground: Ground;
  private cars: CarAt[];
  private level = LEVELS.high;
  /** Off where nothing is loose. */
  readonly on: boolean;
  /** What the frame rate leaves of it (Fx.density). */
  density = 1;
  light: LightAt = (_x, _y, _z, out) => void out.copy(fxAmbient()).multiplyScalar(0.6);

  constructor(private world: World) {
    this.ground = new Ground(world.arena);
    this.on = this.ground.any;
    this.cars = world.cars.map((c) => ({
      t: -1,
      v: 0,
      pull: 0,
      fall: 0,
      light: new THREE.Color(),
      lightT: -1,
      wheels: c.body.wheels.map(() => ({ kind: Loose.None, x: 1e9, y: 0, z: 0, col: new THREE.Color(), acc: [] })),
    }));
  }

  setQuality(id: string): void {
    this.level = LEVELS[id] ?? LEVELS.high;
    this.sprites.far = this.level.far;
  }

  /** Where the light comes from, for what it shines through. */
  key(day: Day | null): void {
    const S = day?.S;
    this.sprites.glare(S?.key.dir ?? null, S && S.floods <= 0 ? 1.1 : 0);
  }

  /** Once a frame a car, before its wheels. */
  car(i: number, b: CarBody, fx: number, fy: number, fz: number): void {
    const c = this.cars[i],
      now = this.world.time;
    if (now === c.t) return;
    const v = b.vel.x * fx + b.vel.y * fy + b.vel.z * fz,
      dt = now - c.t,
      a = (v - c.v) / dt;
    if (dt > 0 && dt < 0.25 && Math.abs(a) < 150) c.pull += (clamp(a, -40, 40) - c.pull) * Math.min(1, dt / 0.09);
    else c.pull = 0;
    c.v = v;
    c.t = now;
    if (!b.wheels.some((w) => w.contact)) c.fall = dt < 0.25 ? Math.max(0, -b.vel.y) : 0;
    else if (c.fall) {
      if (c.fall > 3.5) this.land(i, c.fall);
      c.fall = 0;
    }
  }

  /** What is loose under wheel k of car i. */
  under(i: number, k: number): Loose {
    if (!this.on) return Loose.None;
    const w = this.cars[i].wheels[k],
      p = this.world.cars[i].body.wheels[k].point;
    if ((w.x - p.x) ** 2 + (w.y - p.y) ** 2 + (w.z - p.z) ** 2 > 0.3) {
      w.x = p.x;
      w.y = p.y;
      w.z = p.z;
      w.kind = this.ground.at(this.ground.tri(p.x, p.y, p.z), p.x, p.y, p.z, w.col);
    }
    return w.kind;
  }

  private lightOn(i: number): THREE.Color {
    const c = this.cars[i],
      now = this.world.time,
      p = this.world.cars[i].body.pos;
    if (c.lightT < 0 || now - c.lightT > 0.12 || now < c.lightT) {
      c.lightT = now;
      this.light(p.x, p.y, p.z, c.light);
    }
    return c.light;
  }

  /** The colour of the mark a sliding wheel leaves, for a ribbon that takes the effects' own light. */
  mark(i: number, k: number, out: THREE.Color): THREE.Color {
    const w = this.cars[i].wheels[k],
      amb = fxAmbient();
    out.copy(w.kind === Loose.Grass ? EARTH : w.col).multiply(this.lightOn(i));
    if (w.kind === Loose.Grass) out.multiplyScalar(0.7);
    else out.multiplyScalar(w.kind === Loose.Clay ? 0.4 : w.kind === Loose.Snow ? 0.5 : 1.5);
    return out.setRGB(out.r / Math.max(amb.r, 0.02), out.g / Math.max(amb.g, 0.02), out.b / Math.max(amb.b, 0.02));
  }

  /** Snow in the air: whiter than what lies in the blue of the arena's ground. */
  private white(col: THREE.Color, light: THREE.Color, gain: number): void {
    const m = (col.r + col.g + col.b) / 3;
    tint
      .setRGB(m * 0.96, m * 0.98, m * 1.12)
      .lerp(col, 0.35)
      .multiply(light)
      .multiplyScalar(gain);
  }

  /** n particles from (x, y, z), thrown at (vx, vy, vz) give or take `spread` m/s, coloured `tint`. */
  private fling(
    sp: Spec,
    n: number,
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    spread: number,
    scale: number,
    floor: number,
    alpha = 1,
  ): void {
    for (let k = 0; k < n; k++) {
      const s = (sp.size[0] + (sp.size[1] - sp.size[0]) * rnd() ** 1.6) * scale,
        t = 0.55 + 0.75 * rnd();
      lit.copy(tint).multiplyScalar(0.8 + 0.4 * rnd());
      this.sprites.put(
        x + (rnd() - 0.5) * 0.3 * scale,
        y + rnd() * 0.12 * scale,
        z + (rnd() - 0.5) * 0.3 * scale,
        vx * t + (rnd() - 0.5) * 2 * spread,
        vy * t + (rnd() - 0.3) * spread * 0.6,
        vz * t + (rnd() - 0.5) * 2 * spread,
        sp.life[0] + rnd() * (sp.life[1] - sp.life[0]),
        s,
        s * (sp.grow[0] + rnd() * (sp.grow[1] - sp.grow[0])),
        sp,
        sp.tile + (sp.tiles > 1 ? Math.floor(rnd() * sp.tiles) : 0),
        rnd() * 6.283,
        floor,
        undefined,
        alpha,
        lit,
      );
    }
  }

  /** Wheel k of car i on the ground, for dt seconds. (fx, fz): the car's nose. */
  wheel(i: number, k: number, dt: number, fx: number, fz: number): void {
    const kind = this.under(i, k);
    // (Atomic's ooze splashes by itself: src/view/ooze.ts)
    if (!kind || kind === Loose.Water || dt <= 0) return;
    const c = this.cars[i],
      w = c.wheels[k],
      b = this.world.cars[i].body,
      wh = b.wheels[k];
    const vx = b.vel.x,
      vz = b.vel.z,
      v = Math.hypot(vx, vz);
    // what the tyre does against the ground: it spins under power (the rear ones most, less as the car gets going),
    // drags under the brakes, scrubs sideways
    const forward = c.v >= -0.5;
    const hard = clamp((Math.abs(c.pull) - 3) / 15);
    const braking = v > 3 && (forward ? c.pull < 0 : c.pull > 0);
    const slide = clamp((wh.slip - 2.2) / 9);
    const power = braking ? 0 : hard * (wh.front ? 0.35 : 1) * (1.15 - 0.6 * clamp(v / 45));
    const brake = braking ? hard * 0.8 * (1 - 0.6 * slide) * clamp(v / 12) : 0;
    const e = Math.min(1.5, power + slide + brake);
    const roll = (from: number, to: number) => clamp((v - from) / (to - from));
    const L = this.lightOn(i),
      size = this.world.cars[i].T.car.size ** 0.7;
    const most = this.level.rate * this.density,
      cloud = most * this.level.cloud;
    const owed = (slot: number, rate: number): number => {
      const a = (w.acc[slot] ?? 0) + rate * dt,
        n = Math.min(6, Math.floor(a));
      w.acc[slot] = a - Math.floor(a);
      return n;
    };
    // off the back of the tyre, anywhere on the way it came since the last frame
    const back = rnd() * dt,
      sgn = forward ? 1 : -1;
    const x = wh.point.x - fx * 0.3 * sgn * size - vx * back,
      y = wh.point.y + 0.05,
      z = wh.point.z - fz * 0.3 * sgn * size - vz * back,
      floor = wh.point.y + 0.02;
    const carry = 0.1 + 0.3 * slide + 0.4 * brake,
      jet = -7.5 * power * sgn * size;
    const tx = fx * jet + vx * carry,
      tz = fz * jet + vz * carry,
      up = (1.4 + 5.2 * e) * size;
    const own = (g: number) => tint.copy(w.col).multiply(L).multiplyScalar(g);
    // (outward: a wheel in deep snow parts it)
    const side = (wh.left ? 1 : -1) * 1.6;
    const ox = fz * side,
      oz = -fx * side;
    switch (kind) {
      case Loose.Clay: {
        const r = roll(14, 42);
        own(1.05);
        this.fling(P.clod, owed(0, most * (44 * e + 3 * r)), x, y, z, tx, up * 1.25, tz, 1.5, size, floor);
        own(2.1);
        this.fling(P.spatter, owed(1, cloud * (32 * e + 3 * r)), x, y + 0.1, z, tx, up, tz, 0.9, size, floor);
        own(3.4);
        tint.lerp(lit.setScalar(tint.g), 0.25);
        this.fling(
          P.haze,
          owed(2, cloud * (11 * e + (wh.front ? 0 : 9 * r))),
          x,
          y + 0.3,
          z,
          vx * 0.16,
          0.7 + e * 0.6,
          vz * 0.16,
          0.7,
          size,
          floor,
        );
        break;
      }
      case Loose.Snow: {
        // (deep snow, an avalanche's: a bow wave at every speed)
        const deep = this.world.cars[i].body.wheels[k].surface === Surface.Deep ? 2.4 : 1;
        const r = Math.min(1, roll(4, 26) * deep);
        this.white(w.col, L, 2.8);
        this.fling(
          P.powder,
          owed(0, cloud * deep * (26 * r + 26 * e)),
          x,
          y + 0.12 * deep,
          z,
          tx * 0.8 + ox * r + vx * 0.1,
          0.9 + 1.4 * r + up * 0.6,
          tz * 0.8 + oz * r + vz * 0.1,
          0.8,
          size * (0.8 + 0.35 * e),
          floor,
          0.6 + 0.4 * Math.max(r, Math.min(1, e)),
        );
        this.white(w.col, L, 3);
        this.fling(
          P.crumb,
          owed(1, most * deep * (5 * r + 32 * e)),
          x,
          y,
          z,
          tx + ox * r,
          up + 1,
          tz + oz * r,
          1.4,
          size,
          floor,
        );
        own(4);
        this.fling(P.glint, owed(2, most * (7 * r + 14 * e)), x, y + 0.2, z, tx, up + 1, tz, 1.8, size, floor);
        break;
      }
      case Loose.Ice: {
        const r = roll(8, 30);
        own(6);
        this.fling(
          P.glint,
          owed(0, most * (10 * r + 60 * e)),
          x,
          y,
          z,
          tx * 1.2,
          0.8 + up * 0.75,
          tz * 1.2,
          1.6,
          size,
          floor,
        );
        own(2.4);
        this.fling(P.chip, owed(1, most * (24 * e)), x, y, z, tx * 1.2, 0.8 + up * 0.8, tz * 1.2, 1.5, size, floor);
        this.white(w.col, L, 2.4);
        this.fling(
          P.powder,
          owed(2, cloud * (4 * r + 13 * e)),
          x,
          y,
          z,
          tx,
          0.5 + up * 0.3,
          tz,
          0.5,
          size * 0.7,
          floor,
          0.55,
        );
        break;
      }
      case Loose.Grass: {
        const r = roll(10, 34);
        own(2.7);
        this.fling(P.blade, owed(0, most * (2 * r + 48 * e)), x, y, z, tx, 0.6 + up, tz, 1.5, size, floor);
        tint.copy(EARTH).multiply(L).multiplyScalar(1.5);
        this.fling(P.clod, owed(1, most * 22 * e), x, y, z, tx, up * 1.1, tz, 1.2, size * 0.85, floor);
        tint.copy(w.col).lerp(EARTH, 0.55).multiply(L).multiplyScalar(1.7);
        this.fling(P.spatter, owed(2, cloud * 18 * e), x, y + 0.05, z, tx, up * 0.7, tz, 0.7, size * 0.8, floor, 0.7);
        break;
      }
      case Loose.Grit: {
        const g = Math.max(slide, brake * 0.7, power * 0.5);
        own(1.6);
        this.fling(P.chip, owed(0, most * 18 * g), x, y, z, tx, up * 0.7, tz, 1.3, size * 0.8, floor);
        own(3);
        this.fling(
          P.haze,
          owed(1, cloud * 2.5 * g),
          x,
          y + 0.2,
          z,
          vx * 0.15,
          0.4,
          vz * 0.15,
          0.5,
          size * 0.75,
          floor,
          0.7,
        );
        break;
      }
    }
  }

  /** Whether car i has come down on something soft (no sparks, no ring of dust). */
  soft(i: number): boolean {
    return this.world.cars[i].body.wheels.some((wh, k) => {
      const kind = wh.contact ? this.under(i, k) : Loose.None;
      return kind !== Loose.None && kind !== Loose.Grit;
    });
  }

  /** Car i came down at `speed` m/s: what each wheel splashes out. */
  private land(i: number, speed: number): void {
    if (!this.on) return;
    const b = this.world.cars[i].body,
      hit = Math.min(2, speed / 9),
      size = this.world.cars[i].T.car.size ** 0.7,
      most = this.level.rate * this.density;
    b.wheels.forEach((wh, k) => {
      if (!wh.contact || wh.lost) return;
      const kind = this.under(i, k);
      if (!kind || kind === Loose.Grit || kind === Loose.Water) return;
      const w = this.cars[i].wheels[k],
        L = this.lightOn(i);
      const { x, y, z } = wh.point;
      let ox = x - b.pos.x,
        oz = z - b.pos.z;
      const l = Math.hypot(ox, oz) || 1,
        out = (1.6 + 2.2 * hit) * size;
      ox = (ox / l) * out + b.vel.x * 0.22;
      oz = (oz / l) * out + b.vel.z * 0.22;
      const up = (1.8 + 2.4 * hit) * size,
        f = y + 0.02;
      const n = (m: number, cloud = false) =>
        Math.max(1, Math.round((m * (0.4 + hit) * most * (cloud ? this.level.cloud : 1)) / 0.9));
      const own = (g: number) => tint.copy(w.col).multiply(L).multiplyScalar(g);
      if (kind === Loose.Clay || kind === Loose.Grass) {
        const turf = kind === Loose.Grass;
        own(turf ? 2.7 : 1.05);
        if (turf) this.fling(P.blade, n(14), x, y, z, ox, up, oz, 1.8, size, f);
        if (turf) tint.copy(EARTH).multiply(L).multiplyScalar(1.5);
        this.fling(P.clod, n(turf ? 8 : 16), x, y, z, ox, up * 1.2, oz, 1.8, size, f);
        this.fling(P.spatter, n(turf ? 5 : 12, true), x, y, z, ox, up * 0.8, oz, 2.6, size * 1.1, f);
        if (!turf) (own(3.4), this.fling(P.haze, n(5, true), x, y + 0.2, z, ox * 0.6, 0.8, oz * 0.6, 2.2, size, f));
      } else if (kind === Loose.Snow) {
        this.white(w.col, L, 2.8);
        this.fling(P.powder, n(14, true), x, y, z, ox * 1.4, up, oz * 1.4, 3, size * 1.15, f);
        this.fling(P.crumb, n(14), x, y, z, ox, up * 1.2, oz, 1.8, size, f);
        own(4);
        this.fling(P.glint, n(6), x, y, z, ox, up * 1.3, oz, 2.2, size, f);
      } else {
        own(3.4);
        this.fling(P.glint, n(20), x, y, z, ox * 1.3, up, oz * 1.3, 2, size, f);
        own(1.7);
        this.fling(P.chip, n(7), x, y, z, ox * 1.3, up, oz * 1.3, 2, size, f);
      }
    });
  }
}

/** The earth under turf. */
const EARTH = new THREE.Color().setRGB(0.024, 0.0165, 0.0095);
