// The battle: cars, weapons, pickups, power-ups, damage, kills, respawns and the score, stepped at a fixed tick
// from one Command per car. Deterministic for a given Spec and command stream (seeded RNG, no clocks, no DOM);
// presentation reads `cars`, `shots`, `mines`, `waves`, `pickups`, `powers` and the per-tick `events`.
// Rules (docs/design.md): one weapon at a time; a picked-up weapon is gone from its spot until its holder runs
// out, drops it (Command.drop), swaps it for another pickup (rules.pickupSwap) or dies; the pea shooter never runs out; first to rules.killsToWin kills (or team
// total); self-destructs lose a point with rules.negativePoints; no friendly fire, no self-damage.
// Match rules and mutators (Spec.rules, data/rules.json) run through the hooks of src/sim/mutators.ts (`mods`): the
// effective tuning each tick (`T`), mode state (`match`), damage, scoring, spawns, pickups, shots.
import { BLOCKED, destQuat, pickRespawn, respawnDanger, RISKY, type Dest } from "./respawn.ts";
import * as dm from "./dmath.ts";
import { Mulberry32 } from "@kindling/core";
import { buildArena, fenceOf, type Arena, type ArenaDef } from "./arena.ts";
import {
  fwdOf,
  leftOf,
  impulseAt,
  inertia,
  newCarBody,
  pointVel,
  stepCar,
  upOf,
  wheelsDown,
  type CarBody,
  type DriveInput,
} from "./car.ts";
import {
  add,
  addScaled,
  clamp,
  cross,
  dist,
  dot,
  len,
  lerp,
  norm,
  qYaw,
  rot,
  rotateToward,
  scale,
  sub,
  v3,
  type V3,
} from "./math.ts";
import { CarTunings } from "./cars.ts";
import { crashShares, knockScale, wheelLossHit } from "./stats.ts";
import { muzzleLocal } from "./mounts.ts";
import { shiftGear } from "./gearbox.ts";
import type { Parts } from "./parts.ts";
import { PICKUP_WEAPONS, type PowerKind, type Tuning, type WeaponKind } from "./tuning.ts";
import { Surface } from "./collide.ts";
import { Mutators, type Hazard, type MatchState } from "./mutators.ts";
import {
  boxTouches,
  trackBusy,
  trackUnder,
  trainBox,
  trainNow,
  trainsNear,
  warningOn,
  type TrainAt,
  type Warning,
} from "./trains.ts";
import { resolveRules, type Rules } from "./rules.ts";
import { dashStep, dashTick, dashTune, follows, newDash, type Dash } from "./dash.ts";

export interface Command extends DriveInput {
  fire: boolean;
  /** Drop the held weapon (pressed this tick). */
  drop: boolean;
  /** Manual gearbox: shift up / down (pressed this tick; src/sim/gearbox.ts). */
  shiftUp?: boolean;
  shiftDown?: boolean;
  /** The boost (pressed this tick; only with the BOOST rule: src/sim/dash.ts). */
  boost?: boolean;
}

export const IDLE: Command = {
  steer: 0,
  throttle: 0,
  brake: 0,
  pitch: 0,
  handbrake: false,
  wings: false,
  fire: false,
  drop: false,
  shiftUp: false,
  shiftDown: false,
};

export interface PlayerSpec {
  team: number;
  /** Car model id (data/cars.json); default "base", the plain tuning.json car. */
  car?: string;
  /** Engine / gearbox / tyres / frame (data/parts.json); default stock. */
  parts?: Parts;
}

export interface Spec {
  arena: ArenaDef;
  players: PlayerSpec[];
  seed: number;
  tuning: Tuning;
  /** Dev: every car starts (and respawns) holding this weapon. */
  startWeapon?: WeaponKind;
  /** Spawn index per player (default: spread). */
  spawnAt?: number[];
  /** Match rules and mutators (src/sim/rules.ts); only the given ones override tuning-backed values. */
  rules?: Partial<Rules>;
}

export interface Car {
  id: number;
  team: number;
  /** Car model id (data/cars.json). */
  model: string;
  parts?: Parts;
  /** This car's physics numbers (the shared tuning with its model's overrides; refreshed every tick). */
  T: Tuning;
  body: CarBody;
  hp: number;
  alive: boolean;
  respawnAt: number;
  /** Wrecked: where it comes back, drawn at the wreck (null: driving, or out of the match). */
  dest: Dest | null;
  weapon: WeaponKind;
  ammo: number;
  /** Pickup index the held weapon came from (-1: none / dev). */
  pickup: number;
  nextFire: number;
  shieldUntil: number;
  invisUntil: number;
  revealUntil: number;
  safeUntil: number;
  score: number;
  kills: number;
  deaths: number;
  lastHitBy: number;
  lastHitAt: number;
  /** What the last attacker hit it with (the kill's weapon if it then wrecks itself: KNOCKOUTS). */
  lastHitWith: DamageKind;
  /** Next time a hazard (lava, the ring) may report a hit event. */
  hazardAt: number;
  /** Ooze on its tyres burns until then, and when it bites next (tuning `ooze`). */
  oozeUntil: number;
  oozeAt: number;
  upsideT: number;
  stuckT: number;
  firing: boolean;
  /** Its boost (null: a battle without the BOOST rule). */
  dash: Dash | null;
}

export interface Shot {
  id: number;
  kind: WeaponKind;
  owner: number;
  pos: V3;
  vel: V3;
  born: number;
  bounces: number;
  target: number;
  /** A rocket whose motor has burnt out (falling, tumbling, no homing). */
  burnt: boolean;
  /** A grenade rolling along the floor (it stopped bouncing). */
  rolling: boolean;
  /** A missile's time without sight of its target (it gives up after `blindTime`). */
  blind: number;
  /** A falling rock (METEORS; owner -1). */
  meteor?: boolean;
  /** A boost got a car out of this missile's sights: it goes on looking (`missileLoses`). */
  slipped?: boolean;
}

/** The RPG launcher's next round (docs/weapons.md): 0 = none on the tube (just fired, or empty), 1 = loaded; a
 * fresh round slides in over the last `reloadSlide` s before the launcher can fire again. Views (local, remote,
 * online) read this from the car's state. */
export function rpgLoad(car: Pick<Car, "weapon" | "ammo" | "nextFire">, time: number, slide: number): number {
  if (car.weapon !== "rocket" || car.ammo === 0) return 0;
  const left = car.nextFire - time;
  if (left <= 0) return 1;
  return clamp(1 - left / Math.max(1e-3, slide), 0, 1);
}

/**
 * The match's starting spawn per player (owner: random, not fixed by seat), from the match seed on its own RNG (the
 * world's stream doesn't shift; every online machine derives the same). Far apart: TRIES random greedy far-point
 * sets (a random first spawn, then the farthest from those taken, ties at random), keep those whose closest pair is
 * within SPREAD of the best set's, pick one at random, shuffle it over the players (teammates are apart too).
 */
export function startSpawns(spawns: readonly { p: readonly number[] }[], players: number, seed: number): number[] {
  const n = spawns.length;
  if (!n) return Array.from({ length: players }, () => 0);
  const rng = new Mulberry32((seed ^ 0x5b17a5) >>> 0);
  const pick = (m: number) => Math.floor(rng.next() * m) % m;
  const TRIES = 16,
    SPREAD = 0.9;
  const d2 = (a: number, b: number) => {
    const p = spawns[a].p,
      q = spawns[b].p;
    return (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2 + (p[2] - q[2]) ** 2;
  };
  const m = Math.min(players, n);
  const sets: { s: number[]; min: number }[] = [];
  for (let t = 0; t < TRIES; t++) {
    const set = [pick(n)];
    while (set.length < m) {
      let best = -1;
      const ties: number[] = [];
      for (let k = 0; k < n; k++) {
        if (set.includes(k)) continue;
        let near = Infinity;
        for (const x of set) near = Math.min(near, d2(k, x));
        if (near > best + 1e-6) {
          best = near;
          ties.length = 0;
        }
        if (near >= best - 1e-6) ties.push(k);
      }
      set.push(ties[pick(ties.length)]);
    }
    let min = Infinity;
    for (const a of set) for (const b of set) if (a !== b) min = Math.min(min, d2(a, b));
    sets.push({ s: set, min });
  }
  const top = Math.max(...sets.map((x) => x.min));
  const good = sets.filter((x) => x.min >= top * SPREAD * SPREAD);
  const out = [...good[pick(good.length)].s];
  for (let i = out.length - 1; i > 0; i--) {
    const j = pick(i + 1);
    [out[i], out[j]] = [out[j], out[i]];
  }
  while (out.length < players) out.push(out[out.length % m]);
  return out;
}

/** The sonic field's radius `age` s after the blast: eases out to full over `grow` (the sim's hits and the view's
 * shell use the same front). */
export function sonicRadius(S: { radius: number; grow: number }, age: number): number {
  const k = clamp(age / S.grow, 0, 1);
  return S.radius * (1 - (1 - k) * (1 - k));
}

export interface Mine {
  id: number;
  owner: number;
  pos: V3;
  vel: V3;
  born: number;
  resting: boolean;
}

export interface Wave {
  id: number;
  owner: number;
  pos: V3;
  born: number;
  hit: number[];
}

export interface Pickup {
  id: number;
  kind: WeaponKind;
  pos: V3;
  holder: number;
  readyAt: number;
  /** The car that let go of it last, until it has been away from the spot (rules.pickupLeave); -1: anybody's. */
  spent: number;
}

export interface Power {
  id: number;
  kind: PowerKind;
  spot: number;
  readyAt: number;
}

/**
 * A lift's state (ArenaDef.lifts, tuning `lift`): its deck height y and speed v, the stop it is at or heading for,
 * the way it travels (+1 up the stops, -1 down), the time left waiting at a stop, and how long a car in the shaft
 * below has held it up.
 */
export interface Lift {
  y: number;
  v: number;
  stop: number;
  dir: number;
  wait: number;
  blocked: number;
}

/** What hurt a car. */
export type DamageKind = WeaponKind | "crash" | Hazard;

/** Rule announcements (src/sim/mutators.ts): `text` is the HUD callout; car -1: everyone. */
export type RuleWhat =
  | "tag"
  | "jugg"
  | "bomb"
  | "bombPass"
  | "bombBoom"
  | "hill"
  | "lava"
  | "overtime"
  | "out"
  | "mutator"
  | "meteor"
  | "gunUp"
  | "gunDown"
  | "gunFinal";

export type GameEvent =
  | { type: "fire"; car: number; weapon: WeaponKind; pos: V3; dir: V3 }
  | { type: "hit"; car: number; by: number; dmg: number; pos: V3; weapon: DamageKind; shielded: boolean }
  | { type: "kill"; victim: number; killer: number; weapon: DamageKind | "wreck"; forced?: DamageKind | "wreck" }
  | { type: "explode"; pos: V3; radius: number; kind: WeaponKind | "car" }
  | { type: "impact"; pos: V3; normal: V3; kind: WeaponKind }
  | { type: "bounce"; pos: V3; speed: number }
  | { type: "burnout"; pos: V3; shot: number }
  | { type: "pickup"; car: number; kind: WeaponKind | PowerKind; pos: V3 }
  | { type: "empty"; car: number; kind: WeaponKind }
  | { type: "respawn"; car: number }
  | { type: "crash"; car: number; other: number; speed: number; pos: V3 }
  | { type: "land"; car: number; speed: number }
  | { type: "scrape"; car: number; speed: number; pos: V3 }
  | { type: "wings"; car: number; open: boolean }
  /** Wings opened for the first time in a flight: the short push (car.wingBoostT). */
  | { type: "wingboost"; car: number; pos: V3 }
  /** The boost went off: which way (flat, unit). */
  | { type: "dash"; car: number; pos: V3; x: number; z: number; air: boolean }
  | { type: "wheelOff"; car: number; wheel: number; pos: V3 }
  | { type: "mine"; pos: V3; owner: number }
  | { type: "disarm"; car: number; pos: V3 }
  /** The oldest mine made room for a new one (weapons.mine.live). */
  | { type: "fizzle"; owner: number; pos: V3 }
  | { type: "sonic"; pos: V3; owner: number }
  | { type: "boost"; car: number }
  | { type: "shift"; car: number; gear: number; up: boolean; clean: boolean }
  | { type: "fence"; car: number; speed: number; pos: V3 }
  | { type: "rule"; what: RuleWhat; car: number; text: string; pos?: V3 }
  /** A train (src/sim/trains.ts): out of its tunnel, standing, pulling away, gone. */
  | { type: "train"; what: "in" | "stand" | "go" | "out"; track: number; express: boolean }
  | { type: "win"; team: number };

/** How far (m) a train is still solid inside the tunnels' mouths. */
const TUNNEL = 12;
const HIT_RADIUS = 1.7;
const CAR_SPHERES = [1.25, 0, -1.25];
const CAR_SPHERE_R = 1.0;
/** Room a mine leaving the dropper keeps to a wall behind the tail (m). */
const MINE_ROOM = 0.3;

/** Further out (m) and faster (m/s, rad/s), all added up, than any car can be. */
const NOWHERE = 1e4;
const size = (p: V3): number => Math.abs(p.x) + Math.abs(p.y) + Math.abs(p.z);
/** Every number of a car's motion is one, and a possible one. */
function sound(car: Car): boolean {
  const { pos, vel, w, q } = car.body;
  return size(pos) + size(vel) + size(w) + size(q) + Math.abs(q.w) < NOWHERE && !Number.isNaN(car.hp);
}

export class World {
  /** The tuning in force this tick (spec.tuning with the rules applied; spec.tuning itself when they change nothing). */
  T: Tuning;
  readonly arena: Arena;
  /** Real seconds per tick (the game loop's step). */
  readonly dt: number;
  /** Game seconds per tick (dt x the GAME SPEED rule): every sim clock runs on this. */
  simDt: number;
  /** The rules engine (src/sim/mutators.ts). */
  readonly mods: Mutators;
  tick = 0;
  time = 0;
  cars: Car[] = [];
  shots: Shot[] = [];
  mines: Mine[] = [];
  waves: Wave[] = [];
  pickups: Pickup[] = [];
  powers: Power[] = [];
  /** Moving platforms, in the order of ArenaDef.lifts. */
  lifts: Lift[] = [];
  events: GameEvent[] = [];
  over: { team: number } | null = null;
  readonly rng: Mulberry32;
  readonly fence: ReturnType<typeof fenceOf>;
  private nextId = 1;
  private crashCool = new Map<string, number>();
  /** Each car's model-and-parts tuning, kept while the tuning it was built from stands. */
  private tunings = new CarTunings();

  constructor(readonly spec: Spec) {
    this.T = spec.tuning;
    this.dt = 1 / this.T.sim.tickHz;
    this.simDt = this.dt;
    this.arena = buildArena(spec.arena);
    this.fence = fenceOf(spec.arena);
    this.rng = new Mulberry32(spec.seed);
    this.mods = new Mutators(this, resolveRules(spec.rules), Object.keys(spec.rules ?? {}));
    this.T = this.mods.tune(spec.tuning);
    for (const L of spec.arena.lifts ?? [])
      this.lifts.push({ y: L.stops[0], v: 0, stop: 0, dir: 1, wait: this.T.lift.wait, blocked: 0 });
    for (const w of spec.arena.weapons) {
      const kind = this.mods.pickupKind(w.kind);
      if (kind)
        this.pickups.push({
          id: this.pickups.length,
          kind,
          pos: v3(...w.p),
          holder: -1,
          readyAt: this.pickupTimes(kind).first,
          spent: -1,
        });
    }
    const spots = spec.arena.powerSpots.length;
    if (this.mods.powerupsOn())
      spec.arena.powers.forEach((k, i) => {
        let spot = (i * 3) % spots;
        while (this.powers.length < spots && this.powers.some((p) => p.spot === spot)) spot = (spot + 1) % spots;
        const P = this.T.powerups[k];
        this.powers.push({ id: i, kind: k, spot, readyAt: this.between(P.firstMin, P.firstMax) });
      });
    // the shield and the invisibility don't open the match together
    const strong = this.powers.filter((p) => p.kind !== "repair" && p.readyAt > 0);
    if (strong.length) strong[this.rng.int(strong.length)].readyAt += this.T.rules.powerupLate;
    const models = this.mods.carModels(spec.players.map((p) => p.car ?? "base"));
    const start = startSpawns(spec.arena.spawns, spec.players.length, spec.seed);
    spec.players.forEach((p, i) => {
      const sp = spec.spawnAt?.[i] ?? start[i];
      const s = spec.arena.spawns[sp % spec.arena.spawns.length];
      const model = models[i];
      const CT = this.mods.carTune(this.carBase({ id: i, model, parts: p.parts }), { id: i });
      const car: Car = {
        id: i,
        team: p.team,
        model,
        parts: p.parts,
        T: CT,
        body: newCarBody(CT, v3(...s.p), qYaw((s.yaw * Math.PI) / 180)),
        hp: CT.car.hp,
        alive: true,
        respawnAt: 0,
        dest: null,
        weapon: "pea",
        ammo: -1,
        pickup: -1,
        nextFire: 0,
        shieldUntil: 0,
        invisUntil: 0,
        revealUntil: 0,
        safeUntil: 0,
        score: 0,
        kills: 0,
        deaths: 0,
        lastHitBy: -1,
        lastHitAt: -99,
        lastHitWith: "crash",
        hazardAt: 0,
        oozeUntil: 0,
        oozeAt: 0,
        upsideT: 0,
        stuckT: 0,
        firing: false,
        dash: this.rules.boost ? newDash() : null,
      };
      this.arm(car);
      this.cars.push(car);
    });
    this.mods.start();
  }

  /** The base rules of this match. */
  get rules(): Rules {
    return this.mods.base;
  }

  /** The rules in force right now (the roulette's spell over the base). */
  get live(): Rules {
    return this.mods.r;
  }

  /** Mode and hazard state (clock, lives, hill, IT, juggernaut, bomb, lava, ring, meteors, roulette). */
  get match(): MatchState {
    return this.mods.state;
  }

  /** A car's tuning before the rules' per-car changes (its model and parts over the effective tuning). */
  carBase(car: Pick<Car, "id" | "model" | "parts">): Tuning {
    this.tunings.check(this.T);
    return this.tunings.get(car.id, car.model, car.parts);
  }

  ruleEvent(what: RuleWhat, car: number, text: string, pos?: V3): void {
    this.emit({ type: "rule", what, car, text, pos });
  }

  win(team: number): void {
    if (this.over) return;
    this.over = { team };
    this.emit({ type: "win", team });
  }

  private arm(car: Car): void {
    car.weapon = "pea";
    car.ammo = -1;
    car.pickup = -1;
    const w = this.mods.spawnWeapon(car) ?? this.spec.startWeapon;
    if (w && w !== "pea") {
      car.weapon = w;
      car.ammo = this.T.weapons[w].ammo;
    }
  }

  /** Puts a weapon in a car's hands mid-battle (Gun Game's next rung), ready after a moment. */
  give(car: Car, kind: WeaponKind): void {
    car.pickup = -1;
    car.weapon = kind;
    car.ammo = this.T.weapons[kind].ammo;
    car.nextFire = this.time + this.T.modes.gunSwap;
  }

  private emit(e: GameEvent): void {
    this.events.push(e);
  }

  teamScore(team: number): number {
    let s = 0;
    for (const c of this.cars) if (c.team === team) s += c.score;
    return s;
  }

  invisible(c: Car): boolean {
    return this.time < c.invisUntil && this.time >= c.revealUntil;
  }

  enemies(a: Car, b: Car): boolean {
    return a.id !== b.id && (!this.T.rules.teams || a.team !== b.team);
  }

  step(cmds: readonly Command[]): void {
    this.events = [];
    const T = (this.T = this.mods.tune(this.spec.tuning));
    this.simDt = this.dt * this.mods.speed;
    const sub = T.sim.substeps;
    const h = this.simDt / sub;
    this.tunings.check(T);
    for (const car of this.cars) {
      car.T = this.mods.carTune(this.tunings.get(car.id, car.model, car.parts), car);
      car.body.impact = 0;
      car.body.roofHit = 0;
    }
    this.mods.settled();
    const wasDown = this.cars.map((c) => wheelsDown(c.body));
    const wasWings = this.cars.map((c) => c.body.wingsOpen > 0.5);
    const wasBoost = this.cars.map((c) => c.body.boostT > 0);
    const wasWingBoost = this.cars.map((c) => c.body.wingBoostT > 0);
    for (const car of this.cars) {
      const cmd = cmds[car.id];
      if (!car.alive || !cmd || this.over) continue;
      const sh = shiftGear(car.T.car, car.T.gearbox, car.body, !!cmd.shiftUp, !!cmd.shiftDown);
      if (sh) this.emit({ type: "shift", car: car.id, ...sh });
    }
    this.placeTrain();
    const from = this.cars.map((c) => ({ ...c.body.pos }));
    const tunes = this.dashes(cmds);
    for (let s = 0; s < sub; s++) {
      this.stepLifts(h);
      for (const car of this.cars) {
        if (!car.alive) continue;
        const cmd = cmds[car.id] ?? IDLE;
        const inp = this.over ? { ...cmd, throttle: cmd.throttle * 0.3 } : cmd;
        if (car.dash) dashStep(car.dash, car.body, inp, this.arena.world, tunes?.[car.id] ?? car.T, h);
        else stepCar(car.body, inp, this.arena.world, car.T, h);
        this.fenceCar(car);
      }
      this.carCollisions();
      for (const car of this.cars) if (car.alive && !sound(car)) this.lose(car, from[car.id]);
    }
    this.time += this.simDt;
    this.tick++;
    this.cars.forEach((car, i) => {
      if (!car.alive) return;
      const b = car.body;
      const down = wheelsDown(b);
      if (wasDown[i] === 0 && down >= 2 && b.airTime === 0) this.emit({ type: "land", car: car.id, speed: b.impact });
      else if (b.impact > 4 && b.bodyContact)
        this.emit({ type: "scrape", car: car.id, speed: b.impact, pos: { ...b.pos } });
      const open = b.wingsOpen > 0.5;
      if (open !== wasWings[i]) this.emit({ type: "wings", car: car.id, open });
      if (b.wingBoostT > 0 && !wasWingBoost[i]) this.emit({ type: "wingboost", car: car.id, pos: { ...b.pos } });
      if (b.boostT > 0 && !wasBoost[i]) this.emit({ type: "boost", car: car.id });
      this.wreckRules(car);
    });
    this.trains();
    this.cars.forEach((car) => this.weapons(car, cmds[car.id] ?? IDLE));
    this.updateShots();
    this.updateMines();
    this.updateWaves();
    this.updatePickups();
    this.respawns();
    this.ooze();
    this.mods.tick();
    if (!this.over) {
      const t = this.mods.winner();
      if (t !== null) this.win(t);
    }
  }

  /** The boosts' tick (BOOST): their timers go on while a car is wrecked. The cars' tunings for it, null without the rule. */
  private dashes(cmds: readonly Command[]): Tuning[] | null {
    if (!this.cars[0]?.dash) return null;
    return this.cars.map((car) => {
      const d = car.dash!;
      const cmd = car.alive && !this.over ? (cmds[car.id] ?? IDLE) : IDLE;
      if (!car.alive) d.t = d.after = d.find = d.want = 0;
      if (dashTick(d, car.body, cmd, car.T, this.simDt))
        this.emit({ type: "dash", car: car.id, pos: { ...car.body.pos }, x: d.x, z: d.z, air: d.air });
      return dashTune(d, car.body, car.T);
    });
  }

  /**
   * Lifts (one physics substep): wait at a stop, then travel to the next (up the stops, then down again) under
   * `accel`, stopping on it exactly. Going down, the deck never comes closer than `clear` to a car in the shaft below
   * (any of its body spheres under the footprint): it stops over it and, held up for `blockTime`, goes back up to the
   * stop it left. The platform's collision triangles move with it (cars ride on their suspension; mines on it are
   * carried).
   */
  private stepLifts(h: number): void {
    const defs = this.spec.arena.lifts;
    if (!defs) return;
    const P = this.T.lift;
    for (let i = 0; i < defs.length; i++) {
      const D = defs[i],
        L = this.lifts[i];
      const y0 = L.y;
      if (L.wait > 0) {
        L.wait = Math.max(0, L.wait - h);
        L.v = 0;
        if (L.wait === 0) {
          if (L.stop + L.dir < 0 || L.stop + L.dir >= D.stops.length) L.dir = -L.dir;
          L.stop += L.dir;
        }
      } else {
        const target = D.stops[L.stop];
        let floor = -Infinity;
        if (target < L.y) {
          // the highest car in the shaft under the deck
          for (const c of this.cars) {
            if (!c.alive) continue;
            const f = fwdOf(c.body.q);
            for (const o of CAR_SPHERES) {
              const x = c.body.pos.x + f.x * o,
                y = c.body.pos.y + f.y * o,
                z = c.body.pos.z + f.z * o;
              if (x < D.x0 - 0.6 || x > D.x1 + 0.6 || z < D.z0 - 0.6 || z > D.z1 + 0.6) continue;
              if (y < L.y - D.thick) floor = Math.max(floor, y + D.thick + P.clear);
            }
          }
        }
        const goal = Math.max(target, Math.min(floor, L.y));
        const dist = Math.abs(goal - L.y);
        const sgn = goal > L.y ? 1 : -1;
        const speed = Math.min(Math.abs(L.v) + P.accel * h, P.speed, Math.sqrt(2 * P.accel * dist));
        if (dist <= speed * h) {
          L.y = goal;
          L.v = 0;
          if (goal === target) {
            L.wait = P.wait;
            L.blocked = 0;
          } else {
            L.blocked += h;
            if (L.blocked >= P.blockTime) {
              // back up to the stop it came from
              L.blocked = 0;
              L.dir = 1;
              L.stop = Math.min(D.stops.length - 1, L.stop + 1);
            }
          }
        } else {
          L.v = sgn * speed;
          L.y += L.v * h;
          L.blocked = 0;
        }
      }
      const m = this.arena.movers.find((q) => q.id === D.id);
      if (m) this.arena.world.moveTris(m.first, m.count, L.y - D.stops[0], L.v);
      const dy = L.y - y0;
      if (dy !== 0)
        for (const mine of this.mines)
          if (
            mine.resting &&
            mine.pos.x > D.x0 &&
            mine.pos.x < D.x1 &&
            mine.pos.z > D.z0 &&
            mine.pos.z < D.z1 &&
            Math.abs(mine.pos.y - y0 - 0.12) < 0.3
          )
            mine.pos.y += dy;
    }
  }

  // ── trains ──

  /** The train between the platforms, by the clock (null: none, or an arena without). */
  trainAt(time = this.time): TrainAt | null {
    const D = this.spec.arena.trains;
    return D ? trainNow(D, this.spec.tuning.train, this.spec.seed, time) : null;
  }

  /** What is due on a track (src/sim/trains.ts Warning): the boards, the signals, the PA. */
  trainWarning(track: number, time = this.time): Warning {
    return warningOn(this.spec.arena.trains!, this.spec.tuning.train, this.spec.seed, time, track);
  }

  /** Whether the straight way from a to b crosses a track with a train on it now or within `secs`. */
  trackBusy(a: V3, b: V3, secs: number): boolean {
    const D = this.spec.arena.trains;
    if (!D) return false;
    return D.tracks.some(
      (t, i) =>
        (a.x - t.x) * (b.x - t.x) < 0 && trackBusy(D, this.spec.tuning.train, this.spec.seed, this.time, i, secs),
    );
  }

  /** The train as a body in the world for this tick: rays stop at it. */
  private placeTrain(): void {
    const D = this.spec.arena.trains;
    if (!D) return;
    const at = this.trainAt();
    const b = at && trainBox(D, at, TUNNEL);
    this.arena.world.boxes = b ? [b] : [];
  }

  /** The third rail and the train: a car in a bed, or one that touches a train anywhere, is wrecked; no shield helps. The
   * kill is the last attacker's if there was one (KNOCKOUTS). */
  private trains(): void {
    const D = this.spec.arena.trains;
    if (!D) return;
    const T = this.spec.tuning.train;
    const before = this.time - this.simDt;
    for (const r of trainsNear(D, T, this.spec.seed, before, this.simDt))
      for (const [what, t] of [
        ["in", r.in],
        ["stand", r.express ? -1 : r.stand],
        ["go", r.express ? -1 : r.go],
        ["out", r.out],
      ] as const)
        if (t > before && t <= this.time) this.emit({ type: "train", what, track: r.track, express: r.express });
    this.placeTrain();
    if (this.over) return;
    const train = this.arena.world.boxes[0];
    for (const car of this.cars) {
      if (!car.alive) continue;
      const p = car.body.pos;
      if (train) {
        const f = fwdOf(car.body.q);
        // (the ends of the body, its middle, and round them)
        const half = car.T.car.length / 2 - 0.75;
        if (
          [half, half / 2, 0, -half / 2, -half].some((o) =>
            boxTouches(train, p.x + f.x * o, p.y + f.y * o, p.z + f.z * o, 0.85),
          )
        ) {
          this.kill(car, car.id, "train");
          continue;
        }
      }
      if (p.y < D.killY && trackUnder(D, p.x, p.z) >= 0) this.kill(car, car.id, "rail");
    }
  }

  /** The air fence (fenceOf): keeps a car's centre inside the perimeter, bouncing it back in. */
  private fenceCar(car: Car): void {
    const f = this.fence;
    if (!f) return;
    const b = car.body;
    const m = this.T.sim.fenceMargin;
    let n: V3 | null = null,
      over = 0;
    if ("r" in f) {
      const d = dm.hypot(b.pos.x, b.pos.z);
      if (d > f.r - m) [n, over] = [v3(b.pos.x / d, 0, b.pos.z / d), d - (f.r - m)];
    } else {
      const ox = Math.abs(b.pos.x) - (f.hx - m),
        oz = Math.abs(b.pos.z) - (f.hz - m);
      if (ox > 0 && ox >= oz) [n, over] = [v3(Math.sign(b.pos.x), 0, 0), ox];
      else if (oz > 0) [n, over] = [v3(0, 0, Math.sign(b.pos.z)), oz];
    }
    if (!n) return;
    b.pos = addScaled(b.pos, n, -over);
    const vn = dot(b.vel, n);
    if (vn <= 0) return;
    b.vel = addScaled(b.vel, n, -vn * (1 + this.T.sim.fenceBounce));
    if (vn > 3) this.emit({ type: "fence", car: car.id, speed: vn, pos: { ...b.pos } });
  }

  // ── wrecks ──

  /** A car whose numbers have come apart (`sound`) is wrecked where it last was, and comes back as any wreck does. */
  private lose(car: Car, at: V3): void {
    const place = size(at) < NOWHERE ? at : v3(...this.spec.arena.spawns[0].p);
    car.body = newCarBody(car.T, place, qYaw(0));
    this.kill(car, car.id, "wreck");
  }

  private wreckRules(car: Car): void {
    const b = car.body;
    const c = car.T.car;
    const up = upOf(b.q);
    const speed = len(b.vel);
    if (b.roofHit > c.roofCrashSpeed) return this.kill(car, car.id, "wreck");
    if (b.pos.y < (this.spec.arena.killY ?? this.T.sim.killY)) return this.kill(car, car.id, "wreck");
    car.upsideT = up.y < -0.3 && b.bodyContact && speed < 6 ? car.upsideT + this.simDt : 0;
    if (car.upsideT > c.flipWreckTime) return this.kill(car, car.id, "wreck");
    // stuck off its wheels, or hung on two (a rail, a barrier): the last resort behind the car's own hop (car.hungTime)
    car.stuckT =
      wheelsDown(b) <= 2 && b.bodyContact && speed < 2
        ? car.stuckT + this.simDt
        : Math.max(0, car.stuckT - 2 * this.simDt);
    if (car.stuckT > c.stuckWreckTime) return this.kill(car, car.id, "wreck");
  }

  // ── damage ──

  damage(target: Car, amount: number, by: number, weapon: DamageKind, pos: V3): void {
    if (!target.alive || !(amount > 0) || this.time < target.safeUntil) return;
    const src = this.cars[by];
    if (src && src.id === target.id && weapon !== "crash") return;
    if (src && src.id !== target.id && !this.mods.attack(src, target)) return;
    amount = this.mods.damage(target, amount, src, weapon);
    const shielded = this.time < target.shieldUntil;
    const dmg = shielded ? amount * this.T.powerups.shield.damageScale : amount;
    target.hp -= dmg;
    if (weapon !== "crash") this.markHit(target, by, weapon);
    this.emit({ type: "hit", car: target.id, by, dmg, pos: { ...pos }, weapon, shielded });
    this.mods.onHit(target, src, dmg);
    if (target.hp <= 0) this.kill(target, by, weapon);
    else this.knockWheel(target, dmg, pos);
  }

  /** The last enemy that hit or knocked a car, and with what (KNOCKOUTS credit; team-mates never count). */
  markHit(target: Car, by: number, weapon: DamageKind): void {
    const src = this.cars[by];
    if (!src || src === target || !this.enemies(src, target)) return;
    target.lastHitBy = by;
    target.lastHitAt = this.time;
    target.lastHitWith = weapon;
  }

  /** Atomic's ooze: a wheel in it coats the car, and it burns in ticks until `linger` s after the last touch. */
  private ooze(): void {
    if (!this.spec.arena.ooze || this.over) return;
    const O = this.T.ooze;
    for (const car of this.cars) {
      if (!car.alive) continue;
      if (car.body.wheels.some((w) => w.contact && w.surface === Surface.Ice)) {
        if (this.time >= car.oozeUntil) car.oozeAt = this.time + O.every;
        car.oozeUntil = this.time + O.linger;
      }
      if (this.time >= car.oozeUntil || this.time < car.oozeAt) continue;
      car.oozeAt += O.every;
      this.hazard(car, O.damage, "ooze", true);
    }
  }

  /** Damage over time from the arena (lava, the ring): no attacker; a hit event at most every 0.4 s, or for each `tick`. */
  hazard(car: Car, amount: number, kind: Hazard, tick = false): void {
    if (!car.alive || this.time < car.safeUntil) return;
    const shielded = this.time < car.shieldUntil;
    car.hp -= shielded ? amount * this.T.powerups.shield.damageScale : amount;
    if (tick || this.time >= car.hazardAt) {
      car.hazardAt = this.time + 0.4;
      const pos = { ...car.body.pos };
      this.emit({
        type: "hit",
        car: car.id,
        by: -1,
        dmg: tick ? amount : amount / this.simDt / 2.5,
        pos,
        weapon: kind,
        shielded,
      });
    }
    if (car.hp <= 0) this.kill(car, car.id, kind);
  }

  /** A big hit on a damaged car knocks off the wheel nearest the hit (wheels section of the tuning). */
  private knockWheel(car: Car, dmg: number, pos: V3): void {
    const W = this.T.wheels;
    const b = car.body;
    if (!W.loseWheels || dmg < wheelLossHit(this.T, car.T) || car.hp > car.T.car.hp * W.loseBelow) return;
    if (b.wheels.filter((w) => w.lost).length >= W.maxLost) return;
    let best = -1,
      bestD = Infinity;
    b.wheels.forEach((w, i) => {
      if (w.lost) return;
      const d = dist(add(b.pos, rot(b.q, w.hp)), pos);
      if (d < bestD) [best, bestD] = [i, d];
    });
    if (best < 0) return;
    b.wheels[best].lost = true;
    this.emit({ type: "wheelOff", car: car.id, wheel: best, pos: add(b.pos, rot(b.q, b.wheels[best].hp)) });
  }

  kill(victim: Car, killer: number, weapon: DamageKind | "wreck"): void {
    if (!victim.alive) return;
    // KNOCKOUTS: a self-inflicted / arena death soon after an enemy's hit is that enemy's kill, with their weapon;
    // `forced` keeps what actually killed the car (the wall, the ring...)
    const own = killer < 0 || killer === victim.id;
    killer = this.mods.credit(victim, killer);
    let forced: DamageKind | "wreck" | undefined;
    if (own && killer >= 0 && killer !== victim.id) [forced, weapon] = [weapon, victim.lastHitWith];
    victim.alive = false;
    victim.hp = 0;
    victim.deaths++;
    victim.respawnAt = this.time + this.T.rules.respawnDelay;
    this.release(victim);
    this.emit({ type: "explode", pos: { ...victim.body.pos }, radius: 5, kind: "car" });
    this.emit(
      forced
        ? { type: "kill", victim: victim.id, killer, weapon, forced }
        : { type: "kill", victim: victim.id, killer, weapon },
    );
    if (!this.over) this.mods.onKill(victim, killer, forced ?? weapon, weapon);
    victim.dest = this.mods.canRespawn(victim) ? pickRespawn(this, victim) : null;
  }

  /** Pickup timing (tuning `arenaPickups`): first appearance and return after use. */
  private pickupTimes(kind: WeaponKind): { first: number; return: number } {
    const A = (this.T.arenaPickups as unknown as Record<string, Record<string, { first?: number; return?: number }>>)[
      this.spec.arena.name
    ]?.[kind];
    const any = (this.T.arenaPickups.any as Record<string, { return?: number } | string>)[kind] as { return?: number };
    return { first: A?.first ?? 0, return: Math.max(A?.return ?? 0, any?.return ?? 0) };
  }

  private between(a: number, b: number): number {
    return a + (b - a) * this.rng.next();
  }

  /**
   * The held weapon goes back to its spot and the car has the pea shooter again. While somebody holds a spot's weapon the
   * spot is empty; a weapon a car was given (SPAWN WITH, Gun Game) came from no spot and empties none.
   */
  private release(car: Car): void {
    if (car.pickup >= 0) {
      const p = this.pickups[car.pickup];
      p.holder = -1;
      p.spent = car.id;
      p.readyAt = this.time + Math.max(this.T.rules.pickupReturn, this.pickupTimes(p.kind).return);
      p.kind = this.mods.reroll(p);
    }
    car.pickup = -1;
    // (Gun Game: the weapon is the car's rung, wrecked or not)
    if (this.match.gun) return;
    car.weapon = "pea";
    car.ammo = -1;
  }

  private respawns(): void {
    for (const car of this.cars) {
      if (car.alive || !this.mods.canRespawn(car)) continue;
      const left = car.respawnAt - this.time;
      const check = this.T.rules.respawnCheck;
      if (left > 0) {
        // one last look at the place while the camera can still turn to another
        if (car.dest && left <= check && left + this.simDt > check && respawnDanger(this, car, car.dest.spot) >= RISKY)
          car.dest = pickRespawn(this, car, car.dest.pos);
        continue;
      }
      if (!car.dest || respawnDanger(this, car, car.dest.spot) >= BLOCKED)
        car.dest = pickRespawn(this, car, car.dest?.pos);
      const at = car.dest;
      car.dest = null;
      car.body = newCarBody(car.T, at.pos, destQuat(at));
      car.alive = true;
      car.hp = car.T.car.hp;
      car.shieldUntil = 0;
      car.invisUntil = 0;
      car.safeUntil = this.time + this.T.rules.spawnShield;
      car.oozeUntil = 0;
      if (car.dash) car.dash.charge = 1;
      car.upsideT = 0;
      car.stuckT = 0;
      car.lastHitBy = -1;
      car.nextFire = this.time + 0.3;
      this.arm(car);
      this.emit({ type: "respawn", car: car.id });
    }
  }

  // ── car vs car ──

  private carCollisions(): void {
    const T = this.T;
    const cars = this.cars.filter((c) => c.alive);
    for (let i = 0; i < cars.length; i++)
      for (let j = i + 1; j < cars.length; j++) {
        const A = cars[i],
          B = cars[j];
        if (dist(A.body.pos, B.body.pos) > 6) continue;
        const fa = fwdOf(A.body.q),
          fb = fwdOf(B.body.q);
        let best: { n: V3; depth: number; p: V3 } | null = null;
        for (const za of CAR_SPHERES)
          for (const zb of CAR_SPHERES) {
            const pa = addScaled(A.body.pos, fa, za),
              pb = addScaled(B.body.pos, fb, zb);
            const d = sub(pa, pb);
            const l = len(d);
            const depth = CAR_SPHERE_R * 2 - l;
            if (depth > 0 && (!best || depth > best.depth))
              best = { n: l > 1e-6 ? scale(d, 1 / l) : v3(0, 1, 0), depth, p: lerp3(pa, pb, 0.5) };
          }
        if (!best) continue;
        const { n, depth, p } = best;
        A.body.pos = addScaled(A.body.pos, n, depth / 2);
        B.body.pos = addScaled(B.body.pos, n, -depth / 2);
        const vrel = sub(pointVel(A.body, p), pointVel(B.body, p));
        const vn = dot(vrel, n);
        if (vn >= 0) continue;
        const IA = inertia(A.T),
          IB = inertia(B.T);
        const ra = sub(p, A.body.pos),
          rb = sub(p, B.body.pos);
        const ka = dot(n, cross(applyInv(A.body, IA, cross(ra, n)), ra));
        const kb = dot(n, cross(applyInv(B.body, IB, cross(rb, n)), rb));
        const e = T.sim.carBounce;
        const jn = (-(1 + e) * vn) / (1 / A.T.car.mass + 1 / B.T.car.mass + ka + kb);
        impulseAt(A.body, A.T, IA, p, scale(n, jn));
        impulseAt(B.body, B.T, IB, p, scale(n, -jn));
        const closing = -vn;
        // a big hit switches the stability assists off for a moment (car.knockTime): rams can roll you
        if (closing > T.car.knockCrash) for (const k of [A, B]) k.body.knockT = k.T.car.knockTime;
        const key = `${A.id}:${B.id}`;
        if ((this.crashCool.get(key) ?? 0) > this.time) continue;
        this.crashCool.set(key, this.time + 0.35);
        // the aggressor is the car driving into the other
        const aIn = dot(A.body.vel, scale(n, -1));
        const bIn = dot(B.body.vel, n);
        const [agg, vic] = aIn >= bIn ? [A, B] : [B, A];
        this.emit({ type: "crash", car: agg.id, other: vic.id, speed: closing, pos: p });
        this.mods.onCrash(A, B, n, closing);
        const ram = agg.weapon === "ram" || this.mods.ramAll;
        if (closing >= T.rules.assistKnock) this.markHit(vic, agg.id, ram ? "ram" : "crash");
        if (ram && this.enemies(agg, vic)) {
          if (agg.weapon === "ram" && this.mods.usesAmmo()) agg.ammo--;
          if (closing >= T.weapons.ram.killSpeed && this.time >= vic.safeUntil) {
            this.damage(vic, vic.hp + 1000, agg.id, "ram", p);
          } else {
            const ramDmg = 2 * Math.max(0, closing - T.rules.carDamageMin) * T.rules.carDamage;
            this.damage(vic, ramDmg * crashShares(T, agg.T, vic.T).dealt, agg.id, "ram", p);
          }
          if (agg.weapon === "ram" && agg.ammo <= 0) {
            this.emit({ type: "empty", car: agg.id, kind: "ram" });
            this.release(agg);
          }
          continue;
        }
        const dmg = Math.max(0, closing - T.rules.carDamageMin) * T.rules.carDamage;
        if (dmg > 0) {
          const sh = crashShares(T, agg.T, vic.T);
          this.damage(vic, dmg * sh.dealt, agg.id, "crash", p);
          this.damage(agg, dmg * T.rules.carDamageAggressor * sh.taken, vic.id, "crash", p);
        }
      }
  }

  // ── weapons ──

  /** Where a shot leaves: the held weapon's muzzle on the roof, for mines the dropper on the rear bumper
   * (src/sim/mounts.ts); cars without a mount fire from just ahead of the nose, mines from just behind the tail. */
  private muzzle(car: Car): { pos: V3; fwd: V3 } {
    const f = fwdOf(car.body.q);
    const m = muzzleLocal(car.model, car.weapon, car.ammo);
    if (m) return { pos: add(car.body.pos, rot(car.body.q, scale(m, this.mods.carScale))), fwd: f };
    const u = upOf(car.body.q);
    const mine = car.weapon === "mine";
    return { pos: add(addScaled(car.body.pos, f, mine ? -2.6 : 2.6), scale(u, mine ? -0.1 : 0.35)), fwd: f };
  }

  /** The enemy best inside a cone of half-angle deg around dir (and in sight). */
  /** `sense`: invisible cars this close count as seen (CPU drivers under GHOST CARS). */
  target(car: Car, from: V3, dir: V3, deg: number, range = 300, sense = 0): Car | null {
    let best: Car | null = null,
      bestA = (deg * Math.PI) / 180;
    for (const o of this.cars) {
      if (!o.alive || !this.enemies(car, o)) continue;
      const d = sub(o.body.pos, from);
      const l = len(d);
      if (this.invisible(o) && l > sense) continue;
      if (l > range || l < 1) continue;
      const a = dm.acos(clamp(dot(d, dir) / l, -1, 1));
      if (a < bestA && this.arena.world.clear(from, o.body.pos)) {
        best = o;
        bestA = a;
      }
    }
    return best;
  }

  /** The nearest enemy in sight inside a cone of half-angle deg around dir (the rocket's lock). */
  private nearestInCone(car: Car, from: V3, dir: V3, deg: number, range: number): Car | null {
    let best: Car | null = null,
      bestD = range;
    const cos = dm.cos((deg * Math.PI) / 180);
    for (const o of this.cars) {
      if (!o.alive || !this.enemies(car, o) || this.invisible(o)) continue;
      const d = sub(o.body.pos, from);
      const l = len(d);
      if (l > bestD || l < 1 || dot(d, dir) < cos * l) continue;
      if (!this.arena.world.clear(from, o.body.pos)) continue;
      best = o;
      bestD = l;
    }
    return best;
  }

  /**
   * Aim assist at fire time for direct-fire weapons (docs/weapons.md "Aim assist"). In the car's frame, the enemy in
   * front within `yawDeg` of the heading (by yaw angle, then distance within aim.tieDeg; in sight) is aimed at: its
   * lead point for a round at `speed` sets the shot's yaw, and its pitch up to aim.pitchDeg either way. With none in
   * the yaw cone, the best within aim.pitchYawDeg still gets the pitch (a gun on a tall car mustn't sail over a low
   * one, nor plough into the floor up close). No target: straight along the car's heading. The round flies straight.
   */
  aimAssist(car: Car, from: V3, fwd: V3, yawDeg: number, speed: number): { dir: V3; target: Car | null } {
    const A = this.T.aim;
    const u = upOf(car.body.q);
    const sd = norm(cross(u, fwd));
    const up = cross(fwd, sd);
    const rad = Math.PI / 180;
    const tie = A.tieDeg * rad;
    let yawT: Car | null = null,
      yawA = 0,
      yawB = Infinity,
      yawL = 0,
      pitchY = 0,
      pitchT: Car | null = null,
      pitchB = Infinity,
      pitchL = 0,
      pitchP = 0;
    for (const o of this.cars) {
      if (!o.alive || !this.enemies(car, o) || this.invisible(o)) continue;
      const l = dist(o.body.pos, from);
      if (l > A.range || l < 1) continue;
      const d = sub(addScaled(o.body.pos, o.body.vel, l / Math.max(1, speed)), from);
      const z = dot(d, fwd);
      if (z <= 0) continue;
      const x = dot(d, sd),
        y = dot(d, up);
      const yaw = dm.atan2(x, z);
      const ay = Math.abs(yaw);
      if (ay > Math.max(yawDeg, A.pitchYawDeg) * rad) continue;
      if (!this.arena.world.clear(from, o.body.pos)) continue;
      const pitch = dm.atan2(y, dm.hypot(x, z));
      const better = (b: number, bl: number) => ay < b - tie || (ay <= b + tie && l < bl);
      if (ay <= yawDeg * rad && better(yawB, yawL)) {
        yawT = o;
        yawB = ay;
        yawL = l;
        yawA = yaw;
        pitchY = pitch;
      }
      if (better(pitchB, pitchL)) {
        pitchT = o;
        pitchB = ay;
        pitchL = l;
        pitchP = pitch;
      }
    }
    const pm = A.pitchDeg * rad;
    const ya = yawT ? yawA : 0;
    const pa = clamp(yawT ? pitchY : pitchT ? pitchP : 0, -pm, pm);
    const cp = dm.cos(pa);
    const dir = norm(add(add(scale(fwd, cp * dm.cos(ya)), scale(sd, cp * dm.sin(ya))), scale(up, dm.sin(pa))));
    return { dir, target: yawT };
  }

  /** SONIC on your roof / side / up a wall: the blast rights you, a hop and a roll toward upright. */
  private sonicRight(car: Car): void {
    const S = this.T.weapons.sonic;
    const b = car.body;
    const u = upOf(b.q);
    if (u.y >= S.rightBelow) return;
    const off = dm.acos(clamp(u.y, -1, 1));
    let axis = cross(u, v3(0, 1, 0));
    if (len(axis) < 1e-3) axis = fwdOf(b.q);
    // a hop, and the roll that turns it upright over the hop's flight time
    const vy = Math.max(b.vel.y, 0) + S.rightLift;
    const air = (2 * vy) / this.T.sim.gravity;
    b.vel = v3(b.vel.x * 0.5, vy, b.vel.z * 0.5);
    b.w = scale(norm(axis), (S.rightSpin * off) / air);
  }

  private weapons(car: Car, cmd: Command): void {
    car.firing = false;
    if (!car.alive) return;
    if (cmd.drop && car.weapon !== "pea" && !this.match.gun) {
      this.emit({ type: "empty", car: car.id, kind: car.weapon });
      this.release(car);
    }
    if (!cmd.fire || this.time < car.nextFire || car.weapon === "ram" || !this.mods.canFire(car)) return;
    const W = this.T.weapons;
    const kind = car.weapon;
    const w = W[kind] as { refire: number };
    car.nextFire = this.time + w.refire;
    car.firing = true;
    // firing ends the respawn shield (it protects a respawn, not a spawn camper)
    car.safeUntil = Math.min(car.safeUntil, this.time + this.T.rules.spawnShieldFire);
    car.revealUntil = this.time + this.T.powerups.invis.reveal;
    const { pos, fwd } = this.muzzle(car);
    const carV = Math.max(0, dot(car.body.vel, fwd));
    let dir = fwd;
    switch (kind) {
      case "pea":
      case "plasma": {
        const wk = W[kind];
        dir = this.aimAssist(car, pos, fwd, wk.aimDeg, wk.speed + carV).dir;
        const s = this.spawnShot(car.id, kind, pos, scale(dir, wk.speed + carV));
        this.homeShot(car, s, fwd);
        break;
      }
      case "rocket": {
        // the RPG round: locks the nearest enemy in a forward cone, homes gently while the motor burns
        const wk = W.rocket;
        dir = this.aimAssist(car, pos, fwd, wk.aimDeg, wk.speed + carV).dir;
        const s = this.spawnShot(car.id, kind, pos, scale(dir, wk.speed + carV));
        s.target = this.nearestInCone(car, pos, fwd, wk.lockDeg, wk.lockRange)?.id ?? -1;
        if (s.target < 0) this.homeShot(car, s, fwd);
        break;
      }
      case "gatling": {
        const wk = W.gatling;
        dir = this.aimAssist(car, pos, fwd, wk.aimDeg, wk.speed + carV).dir;
        const sp = (wk.spreadDeg * Math.PI) / 180;
        const up = upOf(car.body.q);
        const side = cross(up, dir);
        dir = norm(
          add(dir, add(scale(side, (this.rng.next() * 2 - 1) * sp), scale(up, (this.rng.next() * 2 - 1) * sp * 0.5))),
        );
        const s = this.spawnShot(car.id, kind, pos, scale(dir, wk.speed + carV));
        s.target = this.target(car, pos, fwd, 12)?.id ?? -1;
        break;
      }
      case "grenade": {
        const wk = W.grenade;
        const v = add(scale(fwd, wk.speed + carV), v3(0, wk.up, 0));
        this.homeShot(car, this.spawnShot(car.id, kind, pos, add(v, scale(car.body.vel, 0.2))), fwd);
        break;
      }
      case "missile": {
        const wk = W.missile;
        const s = this.spawnShot(car.id, kind, pos, scale(fwd, wk.speed * wk.launch + carV * 0.7));
        s.target = this.target(car, pos, fwd, wk.lockDeg)?.id ?? -1;
        break;
      }
      case "sonic":
        this.sonicRight(car);
        this.waves.push({ id: this.nextId++, owner: car.id, pos: { ...car.body.pos }, born: this.time, hit: [] });
        this.emit({ type: "sonic", pos: { ...car.body.pos }, owner: car.id });
        break;
      case "mine": {
        const at = this.mineOut(car, pos);
        const cap = this.mods.mineCap;
        const own = cap ? this.mines.filter((m) => m.owner === car.id) : [];
        if (cap && own.length >= cap) this.mines.splice(this.mines.indexOf(own[0]), 1);
        // kicked out behind, far enough that a parked car doesn't disarm its own; one reversing takes its whole speed
        // along, so the car doesn't run into it before it is down
        const M = W.mine;
        const reach = M.trigger + 0.9 - dot(sub(car.body.pos, pos), fwd);
        const kick = Math.max(M.eject, reach / 0.25);
        const v = dot(car.body.vel, fwd);
        let vel = scale(car.body.vel, 0.25);
        if (v < 0) vel = addScaled(vel, fwd, 0.75 * v);
        vel = add(addScaled(vel, fwd, -kick), scale(upOf(car.body.q), M.ejectUp));
        this.layMine(car.id, at, vel);
        this.emit({ type: "mine", pos: { ...at }, owner: car.id });
        break;
      }
    }
    this.emit({ type: "fire", car: car.id, weapon: kind, pos, dir });
    if (car.ammo > 0 && this.mods.usesAmmo()) {
      car.ammo--;
      if (car.ammo === 0) {
        this.emit({ type: "empty", car: car.id, kind });
        this.release(car);
      }
    }
  }

  /** A new live mine (owner -1: nobody's). With `weapons.mine.live` out already the oldest goes, harmlessly: by when it
   * was laid, then by id. */
  layMine(owner: number, pos: V3, vel: V3): void {
    while (this.mines.length > 0 && this.mines.length >= this.T.weapons.mine.live) {
      const old = this.mines.reduce((a, m) => (m.born < a.born || (m.born === a.born && m.id < a.id) ? m : a));
      this.mines.splice(this.mines.indexOf(old), 1);
      this.emit({ type: "fizzle", owner: old.owner, pos: { ...old.pos } });
    }
    this.mines.push({ id: this.nextId++, owner, pos, vel, born: this.time, resting: false });
  }

  /** Where a mine leaves the dropper: its cradle, or short of the wall (or the floor) the tail is pushed into. */
  private mineOut(car: Car, cradle: V3): V3 {
    const from = car.body.pos;
    const d = sub(cradle, from);
    const l = len(d);
    const dir = scale(d, 1 / l);
    const hit = this.arena.world.raycast(from, dir, l + MINE_ROOM);
    return hit ? addScaled(from, dir, Math.max(0, dist(hit.point, from) - MINE_ROOM)) : { ...cradle };
  }

  /** HOMING EVERYTHING: a shot that doesn't normally lock picks a target. */
  private homeShot(car: Car, s: Shot, fwd: V3): void {
    const deg = this.mods.homingCone(s.kind);
    if (deg > 0) s.target = this.target(car, s.pos, fwd, deg)?.id ?? -1;
  }

  /** A new shot; owner -1 is the arena itself (meteors). */
  spawnShot(owner: number, kind: WeaponKind, pos: V3, vel: V3): Shot {
    const s: Shot = {
      id: this.nextId++,
      kind,
      owner,
      pos: { ...pos },
      vel,
      born: this.time,
      bounces: 0,
      target: -1,
      burnt: false,
      rolling: false,
      blind: 0,
    };
    this.shots.push(s);
    return s;
  }

  /** A blast: damage falling from dmg at the centre to edge at the radius, a shove and a tumble. `opts.as`: what
   * the damage counts as (default the kind); `opts.shove`: share of the shove; `opts.hit`: the direct car's damage
   * when it isn't the blast's own. */
  explode(
    pos: V3,
    radius: number,
    dmg: number,
    edge: number,
    owner: number,
    kind: WeaponKind | "car",
    direct?: Car,
    opts: { as?: DamageKind; shove?: number; hit?: number } = {},
  ): void {
    const at = { ...pos };
    this.emit({ type: "explode", pos: at, radius, kind });
    const as = opts.as ?? (kind === "car" ? "chain" : kind);
    for (const c of this.cars) {
      if (!c.alive) continue;
      const d = dist(c.body.pos, at);
      if (c !== direct && d > radius + 1) continue;
      // a direct hit takes the full blast (and its shove)
      const k = c === direct ? 0 : clamp((d - 1) / radius, 0, 1);
      this.damage(c, c === direct && opts.hit !== undefined ? opts.hit : lerp(dmg, edge, k), owner, as, at);
      // a shove away from the blast, and a kick of spin from its off-centre push
      if (c.alive) {
        const B = this.T.blast;
        const heavy = knockScale(this.T, c.T);
        const s = (1 - k) * (opts.shove ?? 1) * heavy;
        const away = sub(c.body.pos, at);
        const n = norm(add(len(away) > 0.3 ? norm(away) : fwdOf(c.body.q), v3(0, B.lift, 0)));
        c.body.vel = addScaled(c.body.vel, n, B.shove * s);
        if (s > 0.05) c.body.knockT = c.T.car.knockTime;
        const axis = cross(v3(0, 1, 0), n);
        if (len(axis) > 1e-3) c.body.w = addScaled(c.body.w, norm(axis), B.spin * s);
      }
    }
  }

  private shotHitsCar(s: Shot, a: V3, b: V3): Car | null {
    let best: Car | null = null,
      bestT = 2;
    for (const c of this.cars) {
      if (!c.alive || !this.mods.hostile(s.owner, c)) continue;
      const ab = sub(b, a);
      const l2 = dot(ab, ab);
      const t = l2 > 0 ? clamp(dot(sub(c.body.pos, a), ab) / l2, 0, 1) : 0;
      const p = addScaled(a, ab, t);
      if (dist(p, c.body.pos) < HIT_RADIUS && t < bestT) {
        best = c;
        bestT = t;
      }
    }
    return best;
  }

  private updateShots(): void {
    const W = this.T.weapons;
    const world = this.arena.world;
    const dt = this.simDt;
    const keep: Shot[] = [];
    for (const s of this.shots) {
      const age = this.time - s.born;
      if (s.kind === "grenade") {
        if (this.grenadeStep(s, age)) keep.push(s);
        continue;
      }
      let alive = true;
      // motors: the missile spools up to speed; the RPG round burns out and falls (no homing), tumbling
      if (s.kind === "missile") {
        const v = len(s.vel);
        if (v < W.missile.speed && v > 1e-6)
          s.vel = scale(s.vel, Math.min(W.missile.speed, v + W.missile.accel * dt) / v);
      } else if (s.kind === "rocket" && !s.meteor) {
        if (!s.burnt && age >= W.rocket.burn) {
          s.burnt = true;
          s.target = -1;
          this.emit({ type: "burnout", pos: { ...s.pos }, shot: s.id });
        }
        if (s.burnt) {
          s.vel = scale(s.vel, dm.exp(-W.rocket.drag * dt));
          s.vel = addScaled(s.vel, v3(0, -W.rocket.fall, 0), dt);
        }
      }
      const rate = s.burnt ? 0 : this.mods.turnRate(s);
      if (rate > 0) {
        const t = this.cars[s.target];
        if (t && t.alive && !this.invisible(t) && s.kind === "missile" && this.missileLoses(s, t)) {
          // behind cover too long, or turned inside it: the lock is gone for good (-2: no re-lock)
          s.target = s.slipped ? -1 : -2;
        } else if (t && t.alive && !this.invisible(t)) {
          let want = sub(t.body.pos, s.pos);
          // the slow rocket steers for where its target will be
          if (s.kind === "rocket")
            want = addScaled(want, t.body.vel, (len(want) / Math.max(1, len(s.vel))) * W.rocket.lead);
          s.vel = rotateToward(s.vel, want, rate * follows(t.dash, this.T) * dt);
        } else if (s.kind === "missile" && age > 0.3 && s.target !== -2) {
          // lost its target: lock on to whatever is ahead
          s.target = this.target(this.cars[s.owner], s.pos, norm(s.vel), W.missile.relockDeg)?.id ?? -1;
        }
      }
      const a = s.pos;
      const step = scale(s.vel, dt);
      const l = len(step);
      const dir = scale(step, 1 / Math.max(l, 1e-9));
      const b = add(a, step);
      const hitCar = this.shotHitsCar(s, a, b);
      const hitWorld = world.raycast(a, dir, l);
      if (hitCar && (!hitWorld || dist(a, hitCar.body.pos) <= hitWorld.t + HIT_RADIUS)) {
        alive = false;
        this.shotHit(s, hitCar, s.pos);
      } else if (hitWorld) {
        if (this.mods.ricochet(s)) {
          s.bounces++;
          const n = hitWorld.normal;
          s.vel = sub(s.vel, scale(n, 2 * dot(s.vel, n)));
          s.pos = addScaled(hitWorld.point, n, 0.05);
          this.emit({ type: "impact", pos: { ...hitWorld.point }, normal: n, kind: s.kind });
          keep.push(s);
          continue;
        }
        alive = false;
        this.shotWorld(s, hitWorld.point, hitWorld.normal);
      } else s.pos = b;
      const life = (W[s.kind] as { life?: number }).life ?? 10;
      if (alive && (age > life || s.pos.y < this.T.sim.killY)) {
        alive = false;
        if (s.kind === "rocket" || s.kind === "missile") this.shotWorld(s, s.pos, v3(0, 1, 0));
      }
      if (alive) keep.push(s);
    }
    this.shots = keep;
  }

  /** A small missile's lock: lost after `blindTime` s with no line of sight to its target, or when the target gets
   * more than `breakDeg` off its nose (a tight turn inside it). Counts the blind time in `s.blind`. */
  private missileLoses(s: Shot, t: Car): boolean {
    const M = this.T.weapons.missile;
    const d = sub(t.body.pos, s.pos);
    const l = len(d);
    const v = len(s.vel);
    if (l > 1e-6 && v > 1e-6 && dot(d, s.vel) < dm.cos((M.breakDeg * Math.PI) / 180) * l * v) {
      // (slipped by a boost: it comes round after the car for a while, and then takes whoever is ahead)
      if (!t.dash || t.dash.find <= 0) return true;
      s.slipped = true;
    }
    s.blind = this.arena.world.clear(s.pos, t.body.pos) ? 0 : s.blind + this.simDt;
    return s.blind > M.blindTime;
  }

  /** A grenade: a canister of radius `ball` under gravity. It bounces off floors, walls and friendly cars (losing
   * speed into the surface by `bounce`, along it by `friction`), rolls once a floor contact is soft (slopes pull,
   * rolling resistance), and goes off on the next hard contact after `bounces`, on its fuse, or near an enemy.
   * Returns false when it's gone. */
  private grenadeStep(s: Shot, age: number): boolean {
    const g = this.T.weapons.grenade;
    const world = this.arena.world;
    const dt = this.simDt;
    const R = g.ball;
    if (s.rolling) {
      const hit = world.raycast(v3(s.pos.x, s.pos.y + 0.3, s.pos.z), v3(0, -1, 0), 0.55 + R);
      if (hit && hit.normal.y > 0.6) {
        const n = hit.normal;
        s.vel = sub(s.vel, scale(n, dot(s.vel, n)));
        // gravity along the slope
        s.vel = addScaled(s.vel, sub(v3(0, -g.gravity, 0), scale(n, -g.gravity * n.y)), dt);
        const v = len(s.vel);
        const dv = g.rollDrag * dt;
        s.vel = v > dv ? scale(s.vel, 1 - dv / v) : v3();
        s.pos = addScaled(hit.point, n, R);
      } else s.rolling = false;
    }
    if (!s.rolling) s.vel = addScaled(s.vel, v3(0, -g.gravity, 0), dt);
    const a = s.pos;
    const step = scale(s.vel, dt);
    const l = len(step);
    const b = add(a, step);
    const hitCar = this.shotHitsCar(s, a, b);
    if (hitCar) {
      this.shotHit(s, hitCar, s.pos);
      return false;
    }
    const hw = l > 1e-6 ? world.raycast(a, scale(step, 1 / l), l + R) : null;
    if (hw) {
      const n = hw.normal;
      const vn = dot(s.vel, n);
      s.pos = addScaled(hw.point, n, R);
      if (vn < 0) {
        const tang = sub(s.vel, scale(n, vn));
        if (n.y > 0.6 && -vn < g.rollSpeed) {
          s.vel = tang;
          s.rolling = true;
        } else {
          if (s.bounces >= g.bounces) {
            this.shotWorld(s, hw.point, n);
            return false;
          }
          s.bounces++;
          s.vel = add(scale(tang, g.friction), scale(n, -vn * g.bounce));
          this.emit({ type: "bounce", pos: { ...hw.point }, speed: -vn });
        }
      }
    } else s.pos = b;
    // friendly cars (yours, a team-mate's): bounce off their hull spheres
    if (age > g.carSafe)
      for (const c of this.cars) {
        if (!c.alive || this.mods.hostile(s.owner, c)) continue;
        const f = fwdOf(c.body.q);
        for (const off of CAR_SPHERES) {
          const cp = addScaled(c.body.pos, f, off);
          const d = sub(s.pos, cp);
          const dl = len(d);
          const rr = CAR_SPHERE_R + R;
          if (dl >= rr || dl < 1e-6) continue;
          const n = scale(d, 1 / dl);
          const rel = sub(s.vel, c.body.vel);
          const vn = dot(rel, n);
          s.pos = addScaled(cp, n, rr);
          if (vn < 0) {
            s.rolling = false;
            s.bounces++;
            s.vel = add(c.body.vel, add(scale(sub(rel, scale(n, vn)), g.friction), scale(n, -vn * g.carBounce)));
            this.emit({ type: "bounce", pos: { ...s.pos }, speed: -vn });
          }
          break;
        }
      }
    const near = this.cars.find(
      (c) => c.alive && this.mods.hostile(s.owner, c) && dist(c.body.pos, s.pos) < g.proximity,
    );
    if (near || age > g.fuse) {
      this.explode(s.pos, g.radius, g.damage, g.edgeDamage, s.owner, "grenade", near);
      return false;
    }
    return s.pos.y > this.T.sim.killY;
  }

  /** What a one-shot round (a plasma bolt, a rocket's direct hit) does to a car: one hit, one kill (any hp / armour /
   * frame); a shield or the respawn shield blocks it (damage() skips the spawn-protected and scales by the shield). */
  private boltDamage(c: Car): number {
    const P = this.T.weapons.plasma;
    return P.kills && this.time >= c.shieldUntil ? c.hp + 1000 : P.damage;
  }

  private shotHit(s: Shot, c: Car, pos: V3): void {
    const W = this.T.weapons;
    if (s.meteor) return this.meteorHit(s, pos, c);
    if (this.mods.explosive(s)) return this.burst(s, addScaled(c.body.pos, norm(s.vel), -1.2), c);
    switch (s.kind) {
      case "rocket":
        this.explode(pos, W.rocket.radius, W.rocket.damage, W.rocket.edgeDamage, s.owner, "rocket", c, {
          hit: this.boltDamage(c),
        });
        break;
      case "missile":
        this.explode(pos, W.missile.radius, W.missile.damage, 0, s.owner, "missile", c, { shove: W.missile.shove });
        break;
      case "grenade":
        this.explode(pos, W.grenade.radius, W.grenade.damage, W.grenade.edgeDamage, s.owner, "grenade", c);
        break;
      case "plasma":
        this.damage(c, this.boltDamage(c), s.owner, "plasma", s.pos);
        if (c.alive) c.body.vel = addScaled(c.body.vel, norm(s.vel), W.plasma.knock * knockScale(this.T, c.T));
        break;
      default: {
        const dmg = (W[s.kind] as { damage: number }).damage;
        this.damage(c, dmg, s.owner, s.kind, s.pos);
        const knock = ((W[s.kind] as { knock?: number }).knock ?? 0) * knockScale(this.T, c.T);
        c.body.vel = addScaled(c.body.vel, norm(s.vel), knock);
      }
    }
  }

  /** EXPLOSIVE ROUNDS: a small blast of the round's own damage. */
  private burst(s: Shot, p: V3, direct?: Car): void {
    const M = this.T.modes;
    const dmg = (this.T.weapons[s.kind] as { damage: number }).damage;
    const r = M.explosiveRadius * (s.kind === "gatling" ? 0.6 : 1);
    this.explode(p, r, dmg, dmg * 0.3, s.owner, s.kind, direct, { shove: M.explosiveShove });
  }

  private meteorHit(s: Shot, p: V3, direct?: Car): void {
    const M = this.T.modes;
    this.explode(p, M.meteorRadius, M.meteorDamage, M.meteorDamage * 0.25, -1, "rocket", direct, { as: "meteor" });
    void s;
  }

  private shotWorld(s: Shot, p: V3, n: V3): void {
    const W = this.T.weapons;
    if (s.meteor) return this.meteorHit(s, p);
    if (this.mods.explosive(s)) return this.burst(s, p);
    if (s.kind === "rocket")
      this.explode(p, W.rocket.radius, W.rocket.damage * W.rocket.wallScale, W.rocket.edgeDamage, s.owner, "rocket");
    else if (s.kind === "missile")
      this.explode(p, W.missile.radius, W.missile.wallDamage, 0, s.owner, "missile", undefined, {
        shove: W.missile.shove,
      });
    else if (s.kind === "grenade")
      this.explode(p, W.grenade.radius, W.grenade.damage, W.grenade.edgeDamage, s.owner, "grenade");
    else this.emit({ type: "impact", pos: { ...p }, normal: n, kind: s.kind });
  }

  private updateMines(): void {
    const M = this.T.weapons.mine;
    const world = this.arena.world;
    const keep: Mine[] = [];
    for (const m of this.mines) {
      if (!m.resting) {
        m.vel = addScaled(m.vel, v3(0, -this.T.sim.gravity, 0), this.simDt);
        const step = scale(m.vel, this.simDt);
        const l = len(step);
        const hit = l > 1e-6 ? world.raycast(m.pos, scale(step, 1 / l), l + 0.15) : null;
        if (hit && hit.normal.y > 0.5) {
          m.pos = addScaled(hit.point, hit.normal, 0.12);
          m.resting = true;
          m.vel = v3();
        } else if (hit) {
          m.vel = scale(sub(m.vel, scale(hit.normal, 2 * dot(m.vel, hit.normal))), 0.3);
        } else m.pos = add(m.pos, step);
      }
      const age = this.time - m.born;
      let gone = age > M.life || m.pos.y < this.T.sim.killY;
      if (!gone && age > M.arm) {
        for (const c of this.cars) {
          if (!c.alive || dist(c.body.pos, m.pos) > M.trigger + 0.6) continue;
          if (c.id === m.owner) {
            this.emit({ type: "disarm", car: c.id, pos: { ...m.pos } });
            gone = true;
            break;
          }
          if (!this.mods.hostile(m.owner, c)) continue;
          this.explode(m.pos, M.radius, M.damage, 30, m.owner, "mine", c);
          if (c.alive) c.body.vel = add(c.body.vel, v3(0, M.lift, 0));
          gone = true;
          break;
        }
      }
      if (!gone) keep.push(m);
    }
    this.mines = keep;
  }

  private updateWaves(): void {
    const S = this.T.weapons.sonic;
    const keep: Wave[] = [];
    for (const w of this.waves) {
      const age = this.time - w.born;
      const r = sonicRadius(S, age);
      for (const c of this.cars) {
        if (!c.alive || w.hit.includes(c.id) || !this.mods.hostile(w.owner, c)) continue;
        const d = dist(c.body.pos, w.pos);
        if (d > r) continue;
        w.hit.push(c.id);
        this.markHit(c, w.owner, "sonic");
        // a sphere round the shooter (3D distance: it reaches cars below you in the air, above you on a deck), through
        // walls as Rush's; damage dies off by harmRadius, the shove reaches the rim
        const h = 1 - clamp(d / S.harmRadius, 0, 1);
        if (h > 0) this.damage(c, S.damage * dm.pow(h, S.harmExp), w.owner, "sonic", c.body.pos);
        const k = clamp(d / S.radius, 0, 1);
        if (c.alive) {
          const rel = sub(c.body.pos, w.pos);
          const away = len(rel) > 0.3 ? norm(rel) : fwdOf(c.body.q);
          const strength = dm.pow(1 - k, S.shoveExp) * knockScale(this.T, c.T);
          // radially out in 3D: cars below are slammed down and away, cars beside thrown up and out (the lift fades
          // as the car sits lower than the centre)
          const lift = S.lift * strength * clamp(1 + 2 * away.y, 0, 1);
          c.body.vel = add(c.body.vel, add(scale(away, S.push * strength), v3(0, lift, 0)));
          c.body.knockT = c.T.car.knockTime;
          const flat = v3(away.x, 0, away.z);
          const axis = len(flat) > 0.05 ? norm(cross(v3(0, 1, 0), flat)) : leftOf(c.body.q);
          c.body.w = add(c.body.w, scale(axis, S.flip * strength));
        }
      }
      if (age < S.grow + 0.1) keep.push(w);
    }
    this.waves = keep;
  }

  private updatePickups(): void {
    const R = this.T.rules;
    for (const pk of this.pickups) {
      const c = this.cars[pk.spent];
      if (c && (!c.alive || dist(c.body.pos, pk.pos) > R.pickupLeave)) pk.spent = -1;
    }
    for (const car of this.cars) {
      if (!car.alive) continue;
      const p = car.body.pos;
      for (const pk of this.pickups) {
        if (pk.holder >= 0 || pk.spent === car.id || this.time < pk.readyAt) continue;
        if (car.weapon !== "pea" && !this.live.pickupSwap) continue;
        if (dist(p, pk.pos) > R.pickupRadius) continue;
        // swap: the held weapon goes home as if it ran out (same kind: a reload to full)
        this.release(car);
        pk.holder = car.id;
        car.weapon = pk.kind;
        car.ammo = this.T.weapons[pk.kind].ammo;
        car.pickup = pk.id;
        car.nextFire = Math.max(car.nextFire, this.time + 0.15);
        this.emit({ type: "pickup", car: car.id, kind: pk.kind, pos: { ...pk.pos } });
        break;
      }
      for (const pw of this.powers) {
        if (this.time < pw.readyAt) continue;
        const spot = v3(...this.spec.arena.powerSpots[pw.spot]);
        if (dist(p, spot) > (this.spec.arena.powerReach?.[pw.spot] ?? R.pickupRadius)) continue;
        if (pw.kind === "repair") {
          car.hp = car.T.car.hp;
          for (const w of car.body.wheels) w.lost = false;
        }
        if (pw.kind === "shield") car.shieldUntil = this.time + this.T.powerups.shield.time;
        if (pw.kind === "invis") car.invisUntil = this.time + this.T.powerups.invis.time;
        this.emit({ type: "pickup", car: car.id, kind: pw.kind, pos: spot });
        // gone for everybody until its time is up, then on another random spot, free of the other power-ups
        const used = new Set(this.powers.map((o) => o.spot));
        const free = this.spec.arena.powerSpots.map((_, i) => i).filter((i) => !used.has(i));
        pw.spot = free.length ? free[this.rng.int(free.length)] : pw.spot;
        const P = this.T.powerups[pw.kind];
        pw.readyAt = this.time + this.between(P.backMin, P.backMax);
      }
    }
  }

  /** Where a power-up currently sits. */
  powerPos(pw: Power): V3 {
    return v3(...this.spec.arena.powerSpots[pw.spot]);
  }

  /** Fingerprint of the state (determinism tests). */
  hash(): string {
    const r = (x: number) => Math.round(x * 1000);
    return JSON.stringify([
      this.tick,
      this.cars.map((c) => [r(c.body.pos.x), r(c.body.pos.y), r(c.body.pos.z), r(c.hp), c.score, c.weapon, c.ammo]),
      this.shots.length,
      this.mines.length,
      this.rng.state,
    ]);
  }
}

function lerp3(a: V3, b: V3, t: number): V3 {
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t };
}

function applyInv(b: CarBody, I: V3, v: V3): V3 {
  const l = rot({ x: -b.q.x, y: -b.q.y, z: -b.q.z, w: b.q.w }, v);
  return rot(b.q, { x: l.x / I.x, y: l.y / I.y, z: l.z / I.z });
}

export { PICKUP_WEAPONS };
