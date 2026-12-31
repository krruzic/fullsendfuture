// The last few seconds of the battle, for the instant replay (src/ui/scenes.ts). After every tick what the views read of
// the world (cars, shots, mines, waves, pickups, lifts, the rules' state, the tick's events) is copied into a ring of
// SIZE ticks whose objects are used again, so it takes no more memory as the battle goes on. To show a moment again the
// copy is put in the world's place for the length of a drawn frame, between its ticks, and taken out again: the sim never
// steps on it, and has its own objects back, untouched, before anything else runs (test/scenes.ts).
import type { Car, GameEvent, Lift, Mine, Pickup, Power, Shot, Wave, World } from "../sim/world.ts";
import type { CarBody, Wheel } from "../sim/car.ts";
import type { Quat } from "../sim/math.ts";
import type { MatchState } from "../sim/mutators.ts";

/** Ticks kept: 5 s. */
const SIZE = 300;
/** Ticks kept after the deciding one: the wreck coming to rest. */
export const AFTER = 126;
/** Ticks before it that are still there then. */
export const BEFORE = SIZE - AFTER;

export interface Frame {
  time: number;
  tick: number;
  cars: Car[];
  shots: Shot[];
  mines: Mine[];
  waves: Wave[];
  pickups: Pickup[];
  powers: Power[];
  lifts: Lift[];
  state: MatchState;
  events: readonly GameEvent[];
}

/** The kill that decided the match. */
export interface Final {
  time: number;
  victim: number;
  killer: number;
  weapon: string;
  pos: { x: number; y: number; z: number };
}

type P = { x: number; y: number; z: number };

/** A copier: the plain values in one go, then each thing within by its own copier, into what `dst` has there already.
 * What a kind holds is listed below; what is not (the tunings, a car's parts, where a wreck comes back) is shared, as
 * it is never changed in place (test/scenes.ts looks for anything else that is). */
type Copy<V> = (dst: V | undefined, src: V) => V;
const point = <V extends P>(dst: V | undefined, src: V): V => {
  if (!dst) return { ...src };
  dst.x = src.x;
  dst.y = src.y;
  dst.z = src.z;
  return dst;
};
const turn: Copy<Quat> = (dst, src) => {
  const out = point(dst, src);
  out.w = src.w;
  return out;
};
const list =
  <V>(one: Copy<V>): Copy<V[]> =>
  (dst = [], src) => {
    if (dst.length > src.length) dst.length = src.length;
    for (let i = 0; i < src.length; i++) dst[i] = one(dst[i], src[i]);
    return dst;
  };
const flat = <V extends object>(dst: V | undefined, src: V): V => (dst ? Object.assign(dst, src) : { ...src });

const wheel: Copy<Wheel> = (dst, src) => {
  const { hp, point: at, normal } = dst ?? {};
  const out = flat(dst, src);
  out.hp = point(hp, src.hp);
  out.point = point(at, src.point);
  out.normal = point(normal, src.normal);
  return out;
};
const wheels = list(wheel);
const body: Copy<CarBody> = (dst, src) => {
  const { pos, vel, q, w, boostDir, launchVel, wheels: on } = dst ?? {};
  const out = flat(dst, src);
  out.pos = point(pos, src.pos);
  out.vel = point(vel, src.vel);
  out.q = turn(q, src.q);
  out.w = point(w, src.w);
  out.boostDir = point(boostDir, src.boostDir);
  out.launchVel = point(launchVel, src.launchVel);
  out.wheels = wheels(on, src.wheels);
  return out;
};
const cars = list<Car>((dst, src) => {
  const had = dst?.body;
  const out = flat(dst, src);
  out.body = body(had, src.body);
  out.dash = src.dash && { ...src.dash };
  return out;
});
const placed = <V extends { pos: P }>(dst: V | undefined, src: V): V => {
  const had = dst?.pos;
  const out = flat(dst, src);
  out.pos = point(had, src.pos);
  return out;
};
const shots = list<Shot>((dst, src) => {
  const had = dst?.vel;
  const out = placed(dst, src);
  out.vel = point(had, src.vel);
  // (what not every shot has)
  out.meteor = src.meteor;
  out.slipped = src.slipped;
  return out;
});
const mines = list<Mine>((dst, src) => {
  const had = dst?.vel;
  const out = placed(dst, src);
  out.vel = point(had, src.vel);
  return out;
});
const waves = list<Wave>((dst, src) => {
  const out = placed(dst, src);
  out.hit = [...src.hit];
  return out;
});
const pickups = list<Pickup>(placed);
const powers = list<Power>(flat);
const lifts = list<Lift>(flat);
/** (small, and with something else in it in every mode) */
const state = (src: MatchState): MatchState => ({
  ...src,
  lives: [...src.lives],
  out: [...src.out],
  hill: src.hill && { ...src.hill, pos: { ...src.hill.pos } },
  gun: src.gun && { ladder: [...src.gun.ladder] },
  bomb: src.bomb && { ...src.bomb },
  lava: src.lava && { ...src.lava },
  ring: src.ring && { ...src.ring },
  warns: src.warns.map((x) => ({ ...x, pos: { ...x.pos } })),
  spell: src.spell && { ...src.spell },
});

const mix = (a: number, b: number, k: number) => a + (b - a) * k;
const toward = (a: P, b: P, k: number) => {
  a.x = mix(a.x, b.x, k);
  a.y = mix(a.y, b.y, k);
  a.z = mix(a.z, b.z, k);
};
const far = (a: P, b: P) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

export class Tape {
  private ring: Frame[] = [];
  /** Ticks recorded so far. */
  private n = 0;
  private left = Infinity;
  final: Final | null = null;
  /** When the match was decided (world time; null: it is still on). */
  overAt: number | null = null;

  /** Another battle, on the same memory. */
  reset(): this {
    this.n = 0;
    this.left = Infinity;
    this.final = this.overAt = null;
    return this;
  }

  /** After a tick. */
  record(w: World): void {
    if (this.left <= 0) return;
    this.left--;
    const f = (this.ring[this.n % SIZE] ??= {} as Frame);
    this.n++;
    f.time = w.time;
    f.tick = w.tick;
    f.cars = cars(f.cars, w.cars);
    f.shots = shots(f.shots, w.shots);
    f.mines = mines(f.mines, w.mines);
    f.waves = waves(f.waves, w.waves);
    f.pickups = pickups(f.pickups, w.pickups);
    f.powers = powers(f.powers, w.powers);
    f.lifts = lifts(f.lifts, w.lifts);
    f.state = state(w.match);
    // (the world starts a new list every tick)
    f.events = w.events;
    if (!w.over || this.overAt !== null) return;
    this.overAt = w.time;
    this.left = AFTER;
    const side = w.over.team;
    const kills = w.events.filter((e) => e.type === "kill");
    // (two in one tick: the one the winner made)
    const k = kills.find((e) => e.killer !== e.victim && w.cars[e.killer]?.team === side) ?? kills.at(-1);
    if (!k) return;
    this.final = {
      time: w.time,
      victim: k.victim,
      killer: k.killer,
      weapon: k.forced ?? k.weapon,
      pos: { ...w.cars[k.victim].body.pos },
    };
  }

  /** The first and the last moment there is. */
  get from(): number {
    return this.n ? this.ring[this.n > SIZE ? this.n % SIZE : 0].time : 0;
  }
  get to(): number {
    return this.n ? this.ring[(this.n - 1) % SIZE].time : 0;
  }

  /** The last tick at or before `time`, counted from the start; -1: nothing. */
  private index(time: number): number {
    let i = this.n - 1;
    const first = Math.max(0, this.n - SIZE);
    while (i > first && this.ring[i % SIZE].time > time + 1e-9) i--;
    return i;
  }

  /** The last moment car `i` was in one piece (null: none here). */
  lastAlive(i: number): number | null {
    for (let k = this.n - 1; k >= Math.max(0, this.n - SIZE); k--)
      if (this.ring[k % SIZE].cars[i]?.alive) return this.ring[k % SIZE].time;
    return null;
  }

  at(time: number): Frame {
    return this.ring[this.index(time) % SIZE];
  }

  /** What happened after `a`, up to `b`. */
  events(a: number, b: number): GameEvent[] {
    const out: GameEvent[] = [];
    for (let i = this.index(a) + 1; i < this.n && this.ring[i % SIZE].time <= b + 1e-9; i++)
      if (this.ring[i % SIZE].time > a + 1e-9) out.push(...this.ring[i % SIZE].events);
    return out;
  }

  private show = {} as Frame;
  /** The cameras look ahead in one of their own: the other may be standing in for the world. */
  readonly aside = {} as Frame;

  /** The battle at `time`, between its ticks (in the same object every time). */
  sample(time: number, into = this.show): Frame {
    const i = this.index(time);
    const a = this.ring[i % SIZE],
      b = this.ring[Math.min(i + 1, this.n - 1) % SIZE];
    const s = into;
    const k = b.time > a.time ? Math.max(0, Math.min(1, (time - a.time) / (b.time - a.time))) : 0;
    s.time = mix(a.time, b.time, k);
    s.tick = a.tick;
    s.cars = cars(s.cars, a.cars);
    s.shots = shots(s.shots, a.shots);
    s.mines = mines(s.mines, a.mines);
    s.waves = waves(s.waves, a.waves);
    s.pickups = pickups(s.pickups, a.pickups);
    s.powers = powers(s.powers, a.powers);
    s.lifts = lifts(s.lifts, a.lifts);
    s.state = state(a.state);
    s.cars.forEach((c, j) => {
      const e = b.cars[j],
        p = c.body,
        q = e.body;
      // (everybody watches: nobody is invisible)
      c.invisUntil = 0;
      if (c.alive !== e.alive || far(p.pos, q.pos) > 6) return;
      toward(p.pos, q.pos, k);
      toward(p.vel, q.vel, k);
      const near = p.q.x * q.q.x + p.q.y * q.q.y + p.q.z * q.q.z + p.q.w * q.q.w < 0 ? -1 : 1;
      p.q.x = mix(p.q.x, q.q.x * near, k);
      p.q.y = mix(p.q.y, q.q.y * near, k);
      p.q.z = mix(p.q.z, q.q.z * near, k);
      p.q.w = mix(p.q.w, q.q.w * near, k);
      const l = Math.hypot(p.q.x, p.q.y, p.q.z, p.q.w) || 1;
      p.q.x /= l;
      p.q.y /= l;
      p.q.z /= l;
      p.q.w /= l;
      p.steer = mix(p.steer, q.steer, k);
      p.wingsOpen = mix(p.wingsOpen, q.wingsOpen, k);
      p.wheels.forEach((wh, n) => {
        const t = q.wheels[n];
        wh.spin = mix(wh.spin, t.spin, k);
        if (!wh.contact || !t.contact) return;
        wh.comp = mix(wh.comp, t.comp, k);
        toward(wh.point, t.point, k);
      });
    });
    for (const x of s.shots) {
      const e = b.shots.find((y) => y.id === x.id);
      if (e) (toward(x.pos, e.pos, k), toward(x.vel, e.vel, k));
      else {
        // (it went off in this tick: on along its way)
        const dt = s.time - a.time;
        x.pos.x += x.vel.x * dt;
        x.pos.y += x.vel.y * dt;
        x.pos.z += x.vel.z * dt;
      }
    }
    for (const x of s.mines) {
      const e = b.mines.find((y) => y.id === x.id);
      if (e) toward(x.pos, e.pos, k);
    }
    s.lifts.forEach((x, j) => (x.y = mix(x.y, b.lifts[j].y, k)));
    return s;
  }
}

/** Puts a recorded moment in the world's place; the function returned takes it out again. */
export function dress(w: World, f: Frame): () => void {
  const { time, tick, cars, shots, mines, waves, pickups, powers, lifts } = w;
  const mods = w.mods as { state: MatchState };
  const real = mods.state;
  Object.assign(w, {
    time: f.time,
    tick: f.tick,
    cars: f.cars,
    shots: f.shots,
    mines: f.mines,
    waves: f.waves,
    pickups: f.pickups,
    powers: f.powers,
    lifts: f.lifts,
  });
  mods.state = f.state;
  return () => {
    Object.assign(w, { time, tick, cars, shots, mines, waves, pickups, powers, lifts });
    mods.state = real;
  };
}
