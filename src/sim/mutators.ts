// The rules engine: turns a Rules object (src/sim/rules.ts, data/rules.json) into the World's behaviour. The World
// asks this at a few fixed points (hooks) and never looks at a rule itself:
//   tune / carTune   the effective Tuning each tick (gravity, grip, speed, size, blasts, ammo, wings...)
//   start / tick     mode and hazard state (clock, hill, IT, juggernaut, hot potato, lava, ring, meteors, mines,
//                    roulette) in `MatchState`, which the HUD, views and bots read
//   attack / damage / onHit / onKill / onCrash / canFire / usesAmmo / spawnWeapon / pickupKind / spawnPenalty /
//   hostile / turnRate / ricochet / explosive / winner
// Deterministic: its own seeded RNG (the World's stream is untouched, so default matches replay as before). Numbers
// come from data/tuning.json `modes`.
import * as dm from "./dmath.ts";
import { Mulberry32 } from "@kindling/core";
import { addScaled, v3, type V3 } from "./math.ts";
import { CAR_IDS } from "./cars.ts";
import { ruleDef, sameValue, type Rules } from "./rules.ts";
import { leaves, PICKUP_WEAPONS, sameLeaves, type Tuning, type WeaponKind } from "./tuning.ts";
import type { Car, Pickup, Shot, World } from "./world.ts";

export type Hazard = "lava" | "ring" | "meteor" | "bomb" | "chain" | "ooze" | "train" | "rail" | "slide";

export interface MatchState {
  /** Seconds left on the clock (Infinity: no clock). */
  clock: number;
  overtime: boolean;
  /** Lives left per car (Last Car Standing). */
  lives: number[];
  /** Out of the match (no lives left). */
  out: boolean[];
  /** King of the Hill: holder = car id, -1 empty, -2 contested. */
  hill: { pos: V3; r: number; spot: number; moveAt: number; holder: number; acc: number } | null;
  /** Tag: the IT car (-1 none); can't be tagged back until itSafe. */
  it: number;
  itSafe: number;
  itAcc: number;
  /** Juggernaut car (-1 none). */
  jugg: number;
  /** Gun Game: the weapons in order; a car's score is how many it has cleared, so it holds ladder[score]. */
  gun: { ladder: WeaponKind[] } | null;
  /** Hot potato: carrier, who passed it (scores the kill), fuse, no pass-back until passAt. */
  bomb: { car: number; from: number; fuseAt: number; passAt: number } | null;
  bombAt: number;
  /** Floor is lava: top of the lava (m) and the phase. */
  lava: { top: number; phase: "calm" | "warn" | "up"; until: number } | null;
  /** Shrinking arena: ring radius round the centre. */
  ring: { r: number; r0: number } | null;
  /** Meteor landing marks (shown until `at`). */
  warns: { pos: V3; at: number; r: number }[];
  /** Roulette: the mutator in force and until when. */
  spell: { label: string; until: number } | null;
  nextMeteor: number;
  nextMine: number;
}

/** The roulette's pool: each a short spell over the match's own rules. */
export const SPELLS: { label: string; rules: Partial<Rules> }[] = [
  { label: "MOON GRAVITY", rules: { gravity: 0.2 } },
  { label: "HEAVY GRAVITY", rules: { gravity: 2 } },
  { label: "ICE RINK", rules: { grip: "ice" } },
  { label: "TURBO", rules: { speed: 1.5 } },
  { label: "SLOW-MO", rules: { gameSpeed: 0.6 } },
  { label: "PINBALL", rules: { pinball: true } },
  { label: "RUBBER WORLD", rules: { rubber: true } },
  { label: "ONE-HIT KILLS", rules: { instagib: true } },
  { label: "DOUBLE DAMAGE", rules: { damage: 2 } },
  { label: "HOMING EVERYTHING", rules: { homing: true } },
  { label: "RICOCHET", rules: { ricochet: true } },
  { label: "EXPLOSIVE ROUNDS", rules: { explosive: true } },
  { label: "UNLIMITED AMMO", rules: { ammo: "infinite" } },
  { label: "TRIGGER HAPPY", rules: { refire: 3 } },
  { label: "BIG BANG", rules: { blast: 2.2 } },
  { label: "SUPER WINGS", rules: { wings: "super" } },
  { label: "MEGA BOOST", rules: { boostPads: "mega" } },
  { label: "EVERYONE'S A RAM", rules: { ramAll: true } },
  { label: "METEOR STORM", rules: { meteors: "heavy" } },
  { label: "VAMPIRES", rules: { vampire: true } },
  { label: "CHAIN REACTION", rules: { chainWrecks: true } },
  { label: "UNDERDOGS", rules: { underdog: true } },
];

/**
 * Gun Game's ladder, easy to hard: the gatling sprays, the missile homes, the rocket is one slow round that steers a
 * little, the grenade needs two hits or a near miss, the sonic wants you in among them, the plasma is one exact bolt, a
 * mine has to be driven over, the ram is the car itself at speed, and the pea shooter is seven hits on somebody who has a
 * real weapon.
 */
export const GUN_LADDER: readonly WeaponKind[] = [
  "gatling",
  "missile",
  "rocket",
  "grenade",
  "sonic",
  "plasma",
  "mine",
  "ram",
  "pea",
];

const SHOT_WEAPONS: WeaponKind[] = ["pea", "gatling", "plasma", "rocket", "grenade"];

/** What of the tuning buildTune() copies or reads (it reads `modes`); all the rest passes through it by reference. */
const COPIED = ["sim", "rules", "wings", "dash", "boost", "wheels", "blast", "weapons", "powerups", "modes"] as const;
const COPIES = new Set<string>(COPIED);
const sections: unknown[] = [];
/** Those sections in a row, in an array of its own (allocates nothing). */
function copiedOf(T: Tuning): unknown[] {
  for (let i = 0; i < COPIED.length; i++) sections[i] = T[COPIED[i]];
  return sections;
}

export class Mutators {
  /** The match's rules. */
  readonly base: Rules;
  /** The rules in force this tick (the base with the roulette's spell over it). */
  r: Rules;
  readonly given: Set<string>;
  readonly rng: Mulberry32;
  readonly state: MatchState;
  /** Height of the ground floor (the most common spawn height). */
  readonly floorY: number;
  private plain = true;
  /** RANDOM WEAPONS: what is left of this round's deal. */
  private bag: WeaponKind[] = [];

  constructor(
    private w: World,
    rules: Rules,
    given: Iterable<string>,
  ) {
    this.base = rules;
    this.r = rules;
    this.given = new Set(given);
    this.rng = new Mulberry32((w.spec.seed ^ 0x5eed1e55) >>> 0);
    const A = w.spec.arena;
    const ys = A.spawns.map((s) => s.p[1]).sort((a, b) => a - b);
    this.floorY = (ys[Math.floor(ys.length / 2)] ?? 1.2) - 1.2;
    this.state = {
      clock: rules.time > 0 ? rules.time * 60 : Infinity,
      overtime: false,
      lives: w.spec.players.map(() => rules.lives),
      out: w.spec.players.map(() => false),
      hill: null,
      it: -1,
      itSafe: 0,
      itAcc: 0,
      jugg: -1,
      gun:
        rules.mode === "gungame"
          ? { ladder: GUN_LADDER.filter((k) => k === "pea" || rules.weapons.includes(k)) }
          : null,
      bomb: null,
      bombAt: 5,
      lava: null,
      ring: null,
      warns: [],
      spell: null,
      nextMeteor: 4,
      nextMine: 0,
    };
    this.refresh();
  }

  private refresh(): void {
    const r = this.r as unknown as Record<string, unknown>;
    // nothing to change in the tuning: the World runs on spec.tuning untouched (and the live tuning panel works)
    this.plain =
      ![...this.given].some((id) => ruleDef(id)?.tuning) &&
      TUNE_RULES.every((id) => sameValue(r[id], ruleDef(id)?.default)) &&
      this.r.boost !== "rapid" &&
      this.r.mode !== "juggernaut" &&
      this.r.mode !== "gungame";
  }

  get speed(): number {
    return this.r.gameSpeed;
  }

  // ── tuning ──

  /** tune() and carTune() results with what they were built from: the same objects back, tick after tick, while the
   * tuning and the rules in force stand (they were rebuilt every tick: seven section spreads and one 217-key spread
   * per car); a spell, a new juggernaut or a live tuning edit rebuilds them. Nobody writes into the results. */
  private tuned: { base: Tuning; r: Rules; rules: unknown[]; from: unknown[]; out: Tuning } | null = null;
  /** The rules and the modes looked at once a tick for all cars: how often each has changed (tune() .. settled()). */
  private stood: { r: Rules; modes: unknown; at: number } | null = null;
  private stands = 0;
  private carTuned: (
    | {
        CT: Tuning;
        r: Rules;
        rules: unknown[];
        handicap: unknown[];
        jugg: boolean;
        g: number;
        modes: unknown[];
        /** `stands` when it was last found to hold (-1: not in a tick). */
        at: number;
        out: Tuning;
      }
    | undefined
  )[] = [];

  /** The world-wide tuning this tick. */
  tune(base: Tuning): Tuning {
    if (this.plain) return base;
    const m = this.tuned;
    if (m && m.base === base && m.r === this.r && sameLeaves(this.r, m.rules) && this.current(base, m)) {
      this.stood = { r: this.r, modes: base.modes, at: this.stands };
      return m.out;
    }
    // (the snapshot after: a rule with a `tuning` key outside the copied sections writes into the base)
    const out = this.buildTune(base);
    this.tuned = { base, r: this.r, rules: leaves(this.r), from: COPIED.flatMap((k) => leaves(base[k])), out };
    this.stood = { r: this.r, modes: base.modes, at: ++this.stands };
    return out;
  }

  /** The tick's cars have their tunings: from here on the rules may change. */
  settled(): void {
    this.stood = null;
  }

  /** Whether `m` is still what buildTune(base) would give: the sections it copies as they were, the others the same
   * objects (those are read live through it). */
  private current(base: Tuning, m: { from: unknown[]; out: Tuning }): boolean {
    for (const k in base) if (!COPIES.has(k) && base[k as keyof Tuning] !== m.out[k as keyof Tuning]) return false;
    return sameLeaves(copiedOf(base), m.from);
  }

  private buildTune(base: Tuning): Tuning {
    const R = this.r,
      M = base.modes;
    const T: Tuning = {
      ...base,
      sim: { ...base.sim },
      rules: { ...base.rules },
      wings: { ...base.wings },
      dash: { ...base.dash },
      boost: { ...base.boost },
      wheels: { ...base.wheels },
      blast: { ...base.blast },
      weapons: Object.fromEntries(
        Object.entries(base.weapons).map(([k, v]) => [k, { ...v }]),
      ) as unknown as Tuning["weapons"],
      powerups: {
        repair: { ...base.powerups.repair },
        shield: { ...base.powerups.shield },
        invis: { ...base.powerups.invis },
      },
    };
    for (const id of this.given) {
      const key = ruleDef(id)?.tuning;
      if (!key) continue;
      const [sec, k] = key.split(".");
      (T as unknown as Record<string, Record<string, unknown>>)[sec][k] = (R as unknown as Record<string, unknown>)[id];
    }
    if (this.state.gun) T.rules.killsToWin = this.state.gun.ladder.length;
    T.sim.gravity *= R.gravity;
    T.weapons.grenade.gravity *= R.gravity;
    if (R.wings === "off") T.wings.minAirTime = 1e9;
    if (R.wings === "super") {
      T.wings.liftG *= M.superLift;
      T.wings.liftMaxG *= 1.5;
      T.wings.drag *= 0.5;
    }
    if (R.boost === "rapid") {
      T.dash.recharge = T.dash.rapid.recharge;
      T.dash.airCharge = T.dash.rapid.airCharge;
    }
    if (R.boostPads === "off") ((T.boost.accel = 0), (T.boost.ramp = { ...T.boost.ramp, scale: 0 }));
    if (R.boostPads === "mega") {
      T.boost.ramp = { ...T.boost.ramp, scale: M.boostRampMega };
      T.boost.accel *= M.boostMega;
      T.boost.speed *= 1.4;
      T.boost.capScale *= 1.4;
    }
    T.boost.speed *= R.speed;
    if (R.wheels === "off") T.wheels.loseWheels = false;
    if (R.wheels === "always") {
      T.wheels.loseWheels = true;
      T.wheels.loseBelow = 1;
      T.wheels.loseHit = M.wheelsAlwaysHit;
      T.wheels.maxLost = 2;
    }
    if (R.rubber) T.sim.fenceBounce = M.rubberFence;
    if (R.pinball) T.sim.carBounce = M.pinballBounce;
    if (R.powerups === "frenzy") {
      for (const k of ["repair", "shield", "invis"] as const) {
        const P = T.powerups[k];
        P.firstMin = P.firstMax = 0;
        P.backMin = P.backMax = M.frenzy;
      }
    }
    T.rules.carDamage *= R.crashDamage;
    if (R.mass !== 1 || R.size !== "normal" || R.mode === "juggernaut") T.blast.massExp = 0.6;
    const W = T.weapons as unknown as Record<string, { refire?: number; ammo: number; radius?: number }>;
    for (const k of Object.keys(W)) {
      const w = W[k];
      if (w.refire !== undefined) w.refire /= R.refire;
      if (R.ammo === "double" && w.ammo > 0) w.ammo *= 2;
    }
    for (const k of ["rocket", "grenade", "missile", "mine"] as const) T.weapons[k].radius *= R.blast;
    T.weapons.sonic.radius *= R.blast;
    T.weapons.sonic.harmRadius *= R.blast;
    T.weapons.sonic.core *= R.blast;
    T.weapons.sonic.coreEdge *= R.blast;
    T.blast.shove *= Math.sqrt(R.blast);
    return T;
  }

  /** Car `car`'s tuning over the world's (its model and parts already in). */
  carTune(CT: Tuning, car: { id: number }): Tuning {
    if (this.plain && this.base.hp === 1 && this.base.handicap.every((h) => h === 100)) return CT;
    const jugg = this.state.jugg === car.id,
      g = this.w.spec.tuning.sim.gravity;
    const m = this.carTuned[car.id];
    const S = this.stood,
      now = S && S.r === this.r && S.modes === CT.modes ? S.at : -1;
    if (
      m &&
      m.CT === CT &&
      m.r === this.r &&
      m.jugg === jugg &&
      m.g === g &&
      sameLeaves(this.base.handicap, m.handicap) &&
      ((now >= 0 && now === m.at) || (sameLeaves(this.r, m.rules) && sameLeaves(CT.modes, m.modes)))
    ) {
      m.at = now;
      return m.out;
    }
    const out = this.buildCarTune(CT, car);
    this.carTuned[car.id] = {
      CT,
      r: this.r,
      rules: leaves(this.r),
      handicap: leaves(this.base.handicap),
      jugg,
      g,
      modes: leaves(CT.modes),
      at: now,
      out,
    };
    return out;
  }

  private buildCarTune(CT: Tuning, car: { id: number }): Tuning {
    const R = this.r,
      M = CT.modes;
    const c = { ...CT.car };
    c.topSpeed *= R.speed;
    c.driveForce *= R.speed;
    c.brakeForce *= Math.sqrt(R.speed);
    let mass = R.mass;
    if (R.size !== "normal") {
      const s = R.size === "giant" ? M.giantScale : M.tinyScale;
      for (const k of SIZE_KEYS) c[k] *= s;
      c.size *= s;
      // (to be turned over in the air a bigger car has to go higher)
      for (const k of ["rightLift", "hungLift", "hungPush"] as const) c[k] *= Math.sqrt(s);
      mass *= R.size === "giant" ? M.giantMass : M.tinyMass;
    }
    if (this.state.jugg === car.id) mass *= M.juggMass;
    c.mass *= mass;
    c.driveForce *= mass;
    c.brakeForce *= mass;
    c.handbrakeBrake *= mass;
    c.rollResist *= mass;
    c.airDrag *= mass;
    c.downforce *= mass;
    if (R.grip !== "normal") {
      c.grip *= R.grip === "ice" ? M.gripIce : R.grip === "slippy" ? M.gripSlippy : M.gripSticky;
      if (R.grip === "sticky") {
        c.downforce *= 4;
        c.selfRight *= 3;
      }
    }
    if (R.gravity < 1) {
      // low gravity: a gentle levelling in the air so cars come down on their wheels, and longer to right a roll
      c.airLevel += M.lowGravityLevel * (1 - R.gravity);
      c.groundStick += M.lowGravityStick * (1 - R.gravity) * this.w.spec.tuning.sim.gravity;
      c.flipWreckTime /= Math.sqrt(R.gravity);
      c.selfRight /= Math.sqrt(R.gravity);
    }
    if (R.rubber) {
      c.restitution = M.rubberRestitution;
      c.friction *= 0.4;
    }
    c.hp *= R.hp * ((this.base.handicap[car.id] ?? 100) / 100) * (this.state.jugg === car.id ? M.juggHp : 1);
    return { ...CT, car: c };
  }

  // ── match start and every tick ──

  start(): void {
    const w = this.w,
      S = this.state,
      R = this.base,
      M = w.T.modes;
    const n = w.cars.length;
    if (R.mode === "koth") this.moveHill(true);
    if (R.mode === "tag" && n > 1) {
      S.it = this.rng.int(n);
      S.itSafe = 3;
    }
    if (R.mode === "juggernaut" && n > 0) this.makeJugg(this.rng.int(n));
    if (R.lava) S.lava = { top: this.floorY + M.lavaDepth, phase: "calm", until: M.lavaCalm };
    if (R.shrink) {
      const A = w.spec.arena;
      const pts = [...A.spawns.map((s) => s.p), ...A.weapons.map((p) => p.p), ...A.powerSpots];
      const r0 = Math.max(M.shrinkMin + 10, ...pts.map((p) => dm.hypot(p[0], p[2]) + 8));
      S.ring = { r: r0, r0 };
    }
    if (R.mineField) {
      for (let i = 0; i < M.mineStart; i++) this.dropMine();
      S.nextMine = M.mineEvery;
    }
  }

  tick(): void {
    const w = this.w,
      S = this.state,
      M = w.T.modes,
      t = w.time,
      dt = w.simDt;
    this.roulette();
    const R = this.r;
    if (S.clock !== Infinity && !S.overtime) S.clock = Math.max(0, this.base.time * 60 - t);
    // ghosts: always cloaked (firing still shows you)
    if (R.ghosts) for (const c of w.cars) if (c.alive) c.invisUntil = t + 1;
    // king of the hill
    const H = S.hill;
    if (H) {
      if (t >= H.moveAt) this.moveHill(false);
      const inside = w.cars.filter(
        (c) =>
          c.alive &&
          dm.hypot(c.body.pos.x - H.pos.x, c.body.pos.z - H.pos.z) < H.r &&
          Math.abs(c.body.pos.y - H.pos.y) < 5,
      );
      const sides = new Set(inside.map((c) => (w.T.rules.teams ? c.team : c.id)));
      const holder = sides.size === 1 ? inside[0].id : sides.size ? -2 : -1;
      if (holder !== H.holder) H.acc = 0;
      H.holder = holder;
      if (holder >= 0 && !w.over) {
        H.acc += dt;
        if (H.acc >= M.hillPoint) {
          H.acc -= M.hillPoint;
          w.cars[holder].score++;
        }
      }
    }
    // tag: IT scores while it lasts
    if (S.it >= 0 && !w.over) {
      const it = w.cars[S.it];
      if (it.alive) {
        S.itAcc += dt;
        if (S.itAcc >= M.tagPoint) {
          S.itAcc -= M.tagPoint;
          it.score++;
        }
      }
    }
    // hot potato
    if (R.bomb && !w.over) {
      const B = S.bomb;
      if (!B && t >= S.bombAt) {
        const alive = w.cars.filter((c) => c.alive);
        if (alive.length > 1) {
          const c = alive[this.rng.int(alive.length)];
          S.bomb = { car: c.id, from: -1, fuseAt: t + M.bombFuse, passAt: t + M.bombPass };
          w.ruleEvent("bomb", c.id, `P${c.id + 1} HAS THE BOMB`);
        }
      } else if (B && t >= B.fuseAt) {
        const c = w.cars[B.car];
        S.bomb = null;
        S.bombAt = t + M.bombNext;
        const by = B.from >= 0 ? B.from : c.id;
        w.ruleEvent("bombBoom", c.id, "BOOM", { ...c.body.pos });
        w.explode(c.body.pos, M.bombRadius, M.bombDamage, M.bombDamage * 0.3, by, "car", undefined, { as: "bomb" });
        w.kill(c, by, "bomb");
      }
    }
    // the floor is lava
    const L = S.lava;
    if (L) {
      if (t >= L.until) {
        L.phase = L.phase === "calm" ? "warn" : L.phase === "warn" ? "up" : "calm";
        L.until = t + (L.phase === "calm" ? M.lavaCalm : L.phase === "warn" ? M.lavaWarn : M.lavaUp);
        if (L.phase !== "calm") w.ruleEvent("lava", -1, L.phase === "warn" ? "LAVA RISING" : "THE FLOOR IS LAVA");
      }
      if (L.phase === "up") for (const c of w.cars) if (c.alive && this.inLava(c)) w.hazard(c, M.lavaDps * dt, "lava");
    }
    // the closing ring
    const G = S.ring;
    if (G) {
      const end = this.base.time > 0 ? this.base.time * 60 : M.shrinkDelay + M.shrinkTime;
      const k = Math.min(1, Math.max(0, (t - M.shrinkDelay) / Math.max(1, end - M.shrinkDelay)));
      G.r = G.r0 + (M.shrinkMin - G.r0) * k;
      for (const c of w.cars)
        if (c.alive && dm.hypot(c.body.pos.x, c.body.pos.z) > G.r) w.hazard(c, M.shrinkDps * dt, "ring");
    }
    // meteors
    if (R.meteors !== "off" && t >= S.nextMeteor) {
      S.nextMeteor = t + (R.meteors === "heavy" ? M.meteorStorm : M.meteorEvery) * (0.6 + this.rng.next() * 0.8);
      this.meteor();
    }
    S.warns = S.warns.filter((m) => m.at > t);
    // minefield
    if (this.base.mineField && t >= S.nextMine) {
      S.nextMine = t + M.mineEvery;
      if (w.mines.filter((m) => m.owner < 0).length < M.mineMax) this.dropMine();
    }
    // the clock ran out: the leader wins, a tie goes to overtime
    if (S.clock === 0 && !S.overtime && !w.over) {
      const lead = this.leaders();
      if (lead.length === 1) w.win(lead[0]);
      else {
        S.overtime = true;
        w.ruleEvent("overtime", -1, this.base.suddenDeath ? "SUDDEN DEATH" : "OVERTIME");
      }
    }
  }

  /** The roulette: a new spell every `roulette` seconds. */
  private roulette(): void {
    const sec = this.base.roulette;
    if (!sec) return;
    const w = this.w,
      S = this.state;
    if (S.spell && w.time < S.spell.until) return;
    if (w.time < 3) return;
    const pool = SPELLS.filter(
      (s) =>
        s.label !== S.spell?.label &&
        Object.entries(s.rules).some(([k, v]) => !sameValue((this.base as unknown as Record<string, unknown>)[k], v)),
    );
    const pick = pool[this.rng.int(pool.length)];
    this.r = { ...this.base, ...pick.rules };
    S.spell = { label: pick.label, until: w.time + sec };
    this.refresh();
    w.ruleEvent("mutator", -1, pick.label);
  }

  // ── hooks the World calls ──

  /** Whether an attack from src lands on target (teams, friendly fire, tag). A hit on IT tags its attacker. */
  attack(src: Car, target: Car): boolean {
    const w = this.w,
      S = this.state;
    if (S.it === target.id) {
      if (w.time >= S.itSafe && src.alive) this.tag(src.id);
      return false;
    }
    if (S.it === src.id) return false;
    if (w.enemies(src, target)) return true;
    return this.r.friendlyFire && w.T.rules.teams;
  }

  /** Can shots, mines and waves of `owner` (-1: the world) touch car c. */
  hostile(owner: number, c: Car): boolean {
    if (owner < 0) return true;
    if (owner === c.id) return false;
    const o = this.w.cars[owner];
    return this.w.enemies(o, c) || (this.r.friendlyFire && this.w.T.rules.teams);
  }

  damage(target: Car, amount: number, src: Car | undefined, weapon: string): number {
    if (!src) return amount;
    const R = this.r,
      M = this.w.T.modes;
    let a = amount * R.damage;
    if (this.state.jugg === src.id) a *= M.juggDamage;
    if (R.underdog) {
      const lead = Math.max(...this.w.cars.map((c) => c.score)) - src.score;
      a *= 1 + M.underdog * lead;
    }
    const gib = R.instagib || (this.state.overtime && this.base.suddenDeath);
    if (gib && weapon !== "crash" && a >= M.instagibMin) a = Math.max(a, target.hp + 1000);
    return a;
  }

  onHit(target: Car, src: Car | undefined, dmg: number): void {
    if (!src || src === target || !this.r.vampire || !src.alive) return;
    src.hp = Math.min(src.T.car.hp, src.hp + dmg * this.w.T.modes.vampire);
  }

  /** Who gets the kill: KNOCKOUTS (default on) gives a self-inflicted or arena death (wreck, fall, lava, ring, meteor,
   * a bomb with no passer) to the last enemy that hit or knocked the car within rules.assistTime, if still alive. */
  credit(victim: Car, killer: number): number {
    if (killer >= 0 && killer !== victim.id) return killer;
    const by = this.w.cars[victim.lastHitBy];
    if (!this.r.knockouts || !by || !by.alive || this.w.time - victim.lastHitAt > this.w.T.rules.assistTime)
      return killer;
    return this.w.enemies(by, victim) ? by.id : killer;
  }

  /** Scoring, lives and the mode's hand-offs when a car is destroyed. `weapon` is what killed it, `credit` what the
   * killer is credited with (they differ in a knockout). */
  onKill(victim: Car, killer: number, weapon: string, credit = weapon): void {
    const w = this.w,
      S = this.state,
      R = this.base;
    const k = killer >= 0 && killer !== victim.id ? w.cars[killer] : null;
    const scored = k && w.enemies(k, victim);
    if (k) k.kills++;
    if (R.mode === "frag" || R.mode === "stock") {
      if (scored) k.score++;
    } else if (R.mode === "juggernaut") {
      if (k && S.jugg === k.id) k.score++;
      else if (S.jugg === victim.id) {
        if (k) k.score++;
        const next = k ?? w.cars.find((c) => c.id === victim.lastHitBy && c.alive) ?? this.randomCar(victim.id);
        if (next) this.makeJugg(next.id);
      }
    }
    if (S.gun) this.climb(S.gun.ladder, victim, scored ? k : null, credit);
    else if (!k && w.T.rules.negativePoints) victim.score = Math.max(0, victim.score - 1);
    if (R.mode === "stock") {
      S.lives[victim.id] = Math.max(0, S.lives[victim.id] - 1);
      if (S.lives[victim.id] === 0) {
        S.out[victim.id] = true;
        victim.respawnAt = Infinity;
        w.ruleEvent("out", victim.id, `P${victim.id + 1} IS OUT`);
      }
    }
    if (S.it === victim.id) {
      const next = (k?.alive ? k : null) ?? this.randomCar(victim.id);
      if (next) this.tag(next.id);
    }
    if (S.bomb?.car === victim.id && weapon !== "bomb") {
      if (k?.alive && w.enemies(k, victim)) this.passBomb(k.id, victim.id);
      else {
        S.bomb = null;
        S.bombAt = w.time + w.T.modes.bombNext;
      }
    }
    if (this.r.chainWrecks && weapon !== "bomb") {
      const M = w.T.modes;
      w.explode(
        victim.body.pos,
        M.chainRadius * victim.T.car.size,
        M.chainDamage,
        M.chainDamage * 0.25,
        k ? k.id : victim.id,
        "car",
        undefined,
        {
          as: "chain",
        },
      );
    }
  }

  /**
   * Gun Game: a kill with the weapon of the killer's rung is a rung up; so is one with the bodywork (a crash, a shove
   * off the edge), but not on the last rung. Anything else (a mine or a rocket from an earlier rung, a chain reaction)
   * is a kill and no more, so one blast is never two rungs. Wrecking yourself is a rung down (gunDemote). Clearing the
   * last rung wins there and then: of two on the same tick, the first to land.
   */
  private climb(ladder: WeaponKind[], victim: Car, k: Car | null, credit: string): void {
    const w = this.w;
    if (!k) {
      if (!this.base.gunDemote || victim.score === 0) return;
      victim.score--;
      w.give(victim, ladder[victim.score]);
      w.ruleEvent("gunDown", victim.id, "");
      return;
    }
    const last = k.score >= ladder.length - 1;
    const body = credit === "crash" || credit === "ram";
    if (credit !== ladder[k.score] && (last || !body)) return;
    k.score++;
    if (k.score >= ladder.length) return w.win(this.side(k));
    w.give(k, ladder[k.score]);
    w.ruleEvent("gunUp", k.id, "");
    if (k.score === ladder.length - 1) w.ruleEvent("gunFinal", k.id, `P${k.id + 1} IS ON THE LAST WEAPON`);
  }

  /** What a scoreboard shows for a car: its score, or in Gun Game the rung it is on (1 up). */
  shown(c: Pick<Car, "score">): number {
    const G = this.state.gun;
    return G ? Math.min(c.score + 1, G.ladder.length) : c.score;
  }

  /** The most live mines one car may have out (0: any number). */
  get mineCap(): number {
    return this.state.gun ? this.w.T.modes.gunMines : 0;
  }

  /** A car-car crash: the hot potato changes hands; pinball bumpers kick apart. */
  onCrash(a: Car, b: Car, n: V3, closing: number): void {
    const S = this.state,
      w = this.w;
    const B = S.bomb;
    if (B && w.time >= B.passAt && (B.car === a.id || B.car === b.id) && w.enemies(a, b)) {
      const [from, to] = B.car === a.id ? [a, b] : [b, a];
      this.passBomb(to.id, from.id);
    }
    if (this.r.pinball) {
      const kick = Math.max(0, w.T.modes.pinballKick - closing * 0.3);
      a.body.vel = addScaled(a.body.vel, n, kick * 0.5);
      b.body.vel = addScaled(b.body.vel, n, -kick * 0.5);
      a.body.vel.y += kick * 0.15;
      b.body.vel.y += kick * 0.15;
    }
  }

  /** Every car is a ram (on top of its weapon). */
  get ramAll(): boolean {
    return this.r.ramAll;
  }

  canFire(car: Car): boolean {
    return this.state.it !== car.id;
  }

  usesAmmo(): boolean {
    return this.r.ammo !== "infinite" && !this.state.gun;
  }

  /** The car each seat drives (CARS: as chosen, random, everyone in player 1's). */
  carModels(chosen: string[]): string[] {
    const m = this.base.carMode;
    if (m === "same") return chosen.map(() => chosen[0]);
    if (m === "random") return chosen.map(() => CAR_IDS[this.rng.int(CAR_IDS.length)]);
    return chosen;
  }

  /** What a car (re)spawns holding (null: the pea shooter). */
  spawnWeapon(car: Pick<Car, "score">): WeaponKind | null {
    const G = this.state.gun;
    if (G) return G.ladder[Math.min(car.score, G.ladder.length - 1)];
    const s = this.base.spawnWeapon;
    if (s === "pea") return null;
    return s === "random" ? PICKUP_WEAPONS[this.rng.int(PICKUP_WEAPONS.length)] : (s as WeaponKind);
  }

  /** The weapon a pickup spot holds (on the arena's own kind); null: the spot is removed. */
  pickupKind(kind: WeaponKind): WeaponKind | null {
    const R = this.base;
    if (R.mode === "gungame") return null;
    if (this.dealt) return this.deal();
    if (!R.weapons.includes(kind)) return null;
    if (R.only === "off") return kind;
    if (R.only === "pea") return null;
    return R.only as WeaponKind;
  }

  /** What a spot holds next, once its weapon was used up (RANDOM WEAPONS deals it another). */
  reroll(p: Pickup): WeaponKind {
    return (this.dealt ? this.deal(p) : null) ?? p.kind;
  }

  private get dealt(): boolean {
    return this.base.randomWeapons && this.base.only === "off";
  }

  /**
   * RANDOM WEAPONS: the next weapon off a shuffled round of the enabled ones: each comes up once a round, so with as
   * many spots as weapons a match starts with one of each. Later rounds overlap the weapons still out, so a deal also
   * passes over what the spot just held and what two other spots have already.
   */
  private deal(at?: Pickup): WeaponKind | null {
    const pool = PICKUP_WEAPONS.filter((k) => this.base.weapons.includes(k));
    if (!pool.length) return null;
    if (!this.bag.length) this.bag = [...pool];
    const others = this.w.pickups.filter((p) => p !== at);
    const most = Math.max(2, Math.ceil((others.length + 1) / pool.length));
    const fits = (k: WeaponKind) => k !== at?.kind && others.filter((p) => p.kind === k).length < most;
    const from = [this.bag.filter(fits), pool.filter(fits), pool].find((l) => l.length)!;
    const kind = from[this.rng.int(from.length)];
    const i = this.bag.indexOf(kind);
    if (i >= 0) this.bag.splice(i, 1);
    return kind;
  }

  powerupsOn(): boolean {
    return this.base.powerups !== "off";
  }

  /** How bad a respawn spot is (0: fine; in the lava, or metres outside the ring). */
  spawnPenalty(p: V3): number {
    const S = this.state;
    let bad = 0;
    if (S.lava && S.lava.phase !== "calm" && p.y - 0.6 < S.lava.top + 0.5) bad += 50;
    if (S.ring) bad += Math.max(0, dm.hypot(p.x, p.z) - (S.ring.r - 4));
    return bad;
  }

  canRespawn(car: Car): boolean {
    return !this.state.out[car.id];
  }

  /** Homing rate of a shot (rad/s; 0: flies straight). */
  turnRate(s: Shot): number {
    const W = this.w.T.weapons;
    if (s.kind === "missile") return W.missile.turn;
    if (s.kind === "gatling") return W.gatling.track;
    if (s.kind === "rocket" && !s.meteor) return Math.max(W.rocket.turn, this.r.homing ? this.w.T.modes.homingTurn : 0);
    return this.r.homing && SHOT_WEAPONS.includes(s.kind) ? this.w.T.modes.homingTurn : 0;
  }

  /** Homing cone (deg) for shots that don't normally lock (0: none). */
  homingCone(kind: WeaponKind): number {
    return this.r.homing && SHOT_WEAPONS.includes(kind) && kind !== "gatling" ? this.w.T.modes.homingDeg : 0;
  }

  ricochet(s: Shot): boolean {
    return this.r.ricochet && s.kind !== "grenade" && !s.meteor && s.bounces < this.w.T.modes.ricochets;
  }

  explosive(s: Shot): boolean {
    return this.r.explosive && (s.kind === "pea" || s.kind === "gatling" || s.kind === "plasma");
  }

  /** Team (or car, without teams) that has won, or null. */
  winner(): number | null {
    const w = this.w,
      S = this.state,
      R = this.base;
    const sides = this.sides();
    if (R.mode === "stock") {
      const left = sides.filter((t) => w.cars.some((c) => this.side(c) === t && !S.out[c.id]));
      if (left.length <= 1 && w.cars.length > 1) return left[0] ?? this.leaders()[0];
    } else if (w.T.rules.killsToWin > 0) {
      for (const t of sides) if (this.points(t) >= w.T.rules.killsToWin) return t;
    }
    if (S.overtime) {
      const lead = this.leaders();
      if (lead.length === 1) return lead[0];
    }
    return null;
  }

  // ── helpers ──

  side(c: Car): number {
    return this.w.T.rules.teams ? c.team : c.id;
  }

  sides(): number[] {
    return [...new Set(this.w.cars.map((c) => this.side(c)))];
  }

  /** A side's points (Last Car Standing: lives first, then kills). */
  points(t: number): number {
    const cars = this.w.cars.filter((c) => this.side(c) === t);
    const pts = cars.reduce((s, c) => s + c.score, 0);
    if (this.base.mode !== "stock") return pts;
    return cars.reduce((s, c) => s + this.state.lives[c.id], 0) * 1000 + pts;
  }

  /** The sides on the most points. */
  leaders(): number[] {
    const sides = this.sides();
    const best = Math.max(...sides.map((t) => this.points(t)));
    return sides.filter((t) => this.points(t) === best);
  }

  inLava(c: Car): boolean {
    const L = this.state.lava;
    if (!L) return false;
    if (c.body.pos.y < L.top + 0.55 * c.T.car.size) return true;
    return c.body.wheels.some((wh) => wh.contact && wh.point.y < L.top);
  }

  private randomCar(not: number): Car | null {
    const alive = this.w.cars.filter((c) => c.id !== not && !this.state.out[c.id]);
    return alive.length ? alive[this.rng.int(alive.length)] : null;
  }

  private tag(id: number): void {
    const S = this.state,
      w = this.w;
    S.it = id;
    S.itSafe = w.time + w.T.modes.tagBack;
    S.itAcc = 0;
    w.ruleEvent("tag", id, `P${id + 1} IS IT`);
  }

  private makeJugg(id: number): void {
    const S = this.state,
      w = this.w;
    S.jugg = id;
    const c = w.cars[id];
    c.T = this.carTune(w.carBase(c), c);
    c.hp = c.T.car.hp;
    w.ruleEvent("jugg", id, `P${id + 1} IS THE JUGGERNAUT`);
  }

  private passBomb(to: number, from: number): void {
    const B = this.state.bomb;
    if (!B) return;
    B.car = to;
    B.from = from;
    B.passAt = this.w.time + this.w.T.modes.bombPass;
    this.w.ruleEvent("bombPass", to, `P${to + 1} HAS THE BOMB`);
  }

  private moveHill(first: boolean): void {
    const w = this.w,
      S = this.state,
      M = w.T.modes;
    const spawns = w.spec.arena.spawns;
    const old = S.hill?.spot ?? -1;
    let spot = this.rng.int(spawns.length);
    if (spawns.length > 1 && spot === old) spot = (spot + 1 + this.rng.int(spawns.length - 1)) % spawns.length;
    const [x, y, z] = spawns[spot].p;
    S.hill = { pos: v3(x, y - 1.2, z), r: M.hillRadius, spot, moveAt: w.time + M.hillMove, holder: -1, acc: 0 };
    if (!first) w.ruleEvent("hill", -1, "THE HILL HAS MOVED", { ...S.hill.pos });
  }

  /** A floor point under p (and the free height over it), or null. */
  private ground(x: number, y: number, z: number, down = 12): { p: V3; room: number } | null {
    const world = this.w.arena.world;
    const hit = world.raycast(v3(x, y, z), v3(0, -1, 0), down);
    if (!hit || hit.normal.y < 0.6) return null;
    const up = world.raycast(addScaled(hit.point, v3(0, 1, 0), 0.3), v3(0, 1, 0), 80);
    return { p: hit.point, room: up ? up.t : 80 };
  }

  private meteor(): void {
    const w = this.w,
      M = w.T.modes;
    const alive = w.cars.filter((c) => c.alive);
    let g: { p: V3; room: number } | null = null;
    for (let tries = 0; tries < 6 && !g; tries++) {
      if (alive.length && this.rng.next() < M.meteorAimed) {
        const c = alive[this.rng.int(alive.length)];
        // where it will be when the rock lands, give or take
        const lead = addScaled(c.body.pos, c.body.vel, M.meteorWarn * 0.7);
        g = this.ground(
          lead.x + (this.rng.next() - 0.5) * 6,
          c.body.pos.y + 2,
          lead.z + (this.rng.next() - 0.5) * 6,
          20,
        );
      } else {
        const s = this.anySpot();
        g = this.ground(s.x + (this.rng.next() - 0.5) * 40, s.y + 3, s.z + (this.rng.next() - 0.5) * 40, 20);
      }
    }
    if (!g) return;
    const h = Math.min(60, g.room - 1);
    if (h < 6) return;
    const from = addScaled(g.p, v3(0, 1, 0), h);
    const sh = w.spawnShot(-1, "rocket", from, v3(0, -h / M.meteorWarn, 0));
    sh.meteor = true;
    this.state.warns.push({ pos: { ...g.p }, at: w.time + M.meteorWarn + 0.1, r: M.meteorRadius });
    w.ruleEvent("meteor", -1, "", { ...g.p });
  }

  private anySpot(): V3 {
    const A = this.w.spec.arena;
    const all = [...A.spawns.map((s) => s.p), ...A.weapons.map((p) => p.p), ...A.powerSpots];
    const [x, y, z] = all[this.rng.int(all.length)];
    return v3(x, y, z);
  }

  private dropMine(): void {
    const w = this.w;
    for (let tries = 0; tries < 8; tries++) {
      const s = this.anySpot();
      const a = this.rng.next() * Math.PI * 2,
        d = 4 + this.rng.next() * 16;
      const g = this.ground(s.x + dm.cos(a) * d, s.y + 3, s.z + dm.sin(a) * d, 10);
      if (!g || g.room < 4) continue;
      if (w.spec.arena.spawns.some((sp) => dm.hypot(sp.p[0] - g.p.x, sp.p[2] - g.p.z) < 9)) continue;
      w.layMine(-1, addScaled(g.p, v3(0, 1, 0), Math.min(3, g.room - 1)), v3());
      return;
    }
  }
}

/** Rules that change the tuning (all at their defaults: the World runs on the plain tuning). */
const TUNE_RULES = [
  "gravity",
  "wings",
  "boostPads",
  "wheels",
  "rubber",
  "pinball",
  "powerups",
  "mass",
  "size",
  "refire",
  "ammo",
  "blast",
  "speed",
  "grip",
  "crashDamage",
];

const SIZE_KEYS = [
  "width",
  "height",
  "length",
  "wheelX",
  "wheelFront",
  "wheelBack",
  "wheelY",
  "wheelRadius",
  "suspRest",
  "bumpStop",
  "bodyRadius",
] as const;
