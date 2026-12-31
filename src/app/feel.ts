// What the drivers on this screen feel (docs/handoff/feel.md): the world's events and each car's state as rumble for the
// pad that drives it (src/app/rumble.ts), and as kicks, shakes, fov punches and a pulse of the picture for its view
// (src/view/camera.ts). A big blow gets more: src/app/hitfx.ts says what. It only reads the world: where a blast is shown
// in slow motion (src/view/past.ts) the battle, the driver's own car and the other views go on.
import type { GameEvent, World } from "../sim/world.ts";
import type { Car } from "../sim/world.ts";
import { rotInv, type V3 } from "../sim/math.ts";
import { MOTION, type ChaseCam } from "../view/camera.ts";
import { Loose } from "../view/fx/ground.ts";
import { askedVariant, lasts, rateOf, VARIANTS, type Blow, type Slow, type Treat, type Variant } from "./hitfx.ts";
import { NO_BED, type NoteId, type Rumble } from "./rumble.ts";
import { defaultShake } from "./reducedMotion.ts";
import { Vector3, Vector4, type PerspectiveCamera } from "three";

/** What it needs of the Game. */
export interface FeelHost {
  readonly world: World;
  readonly cams: readonly ChaseCam[];
  readonly viewCars: number[];
  readonly humans: number;
  readonly mode: string;
  readonly paused: boolean;
  readonly clip: boolean;
  readonly camera: unknown;
  readonly menuUp: (() => boolean) | null;
  readonly fx?: { spray: { on: boolean; under(car: number, wheel: number): Loose } };
  readonly controls: { readonly input: { seatMap(): readonly (string | null)[] } };
  padOf(car: number): number;
  /** A big blow to a car with a view, for the ears and the HUD. `after`: s its WRECKED card waits. */
  blow?(what: Blow, car: number, at: V3, after: number): void;
}

export interface FinalKill {
  killer: number;
  victim: number;
}

/** The least time between two big blows (s): nothing flashes more than twice a second. */
const APART = 0.5;
/** hp of one hit, and closing speed of a crash (m/s), that are heavy. */
const HEAVY = 35;
const HEAVY_CRASH = 20;
/** The WRECKED card leaves the blast alone for this long (s); for as long as it is slow, where it is. */
const CARD = 0.3;
/** CAMERA SHAKE off / low / full: how much moves; the slow motion at LOW is this much shorter, and nothing is drawn or wide. */
const MOVES = [0, 0.4, 1];
const LOW = 0.6;
/** What is behind catches up at this much over full speed. */
const CATCH_UP = 0.6;
/** This near to a blast it is no longer looked at but driven into (m). */
const REACHED = 9;

/** Reach of a blast's shake and of its rumble (m). */
const BLAST = 40;
const BLAST_FELT = 25;
/** An armed mine is felt this near (m). */
const MINE_FELT = 13;
/** Share of the health the heart starts to beat at. */
const LOW_HP = 0.25;
/** The road under the tyres at speed, by what is loose on it (Loose), and the share of a slide's rumble it gives. */
const ROAD: Record<number, [high: number, low: number, slide: number]> = {
  [Loose.None]: [0.05, 0, 1],
  [Loose.Clay]: [0.13, 0.07, 0.7],
  [Loose.Snow]: [0.08, 0.05, 0.5],
  [Loose.Ice]: [0.03, 0, 0.3],
  [Loose.Grass]: [0.12, 0.08, 0.6],
  [Loose.Grit]: [0.09, 0.03, 0.8],
  [Loose.Water]: [0.1, 0.06, 0.4],
};

const clamp = (x: number, a = 0, b = 1) => Math.max(a, Math.min(b, x));

interface At {
  vel: V3;
  /** How fast it fell while it was in the air (m/s). */
  fall: number;
  launched: boolean;
  /** Seconds of sliding: it wears off. */
  slid: number;
  beat: number;
  mine: number;
  /** The last big blow, on `clock`, and where. */
  blowAt: number;
  where: Vector3;
  slow: Slow | null;
  /** How far behind the view (or the blast in it) is (s). */
  lag: number;
  blur: number;
  /** The drawn frame on now (0: none), and how long it has been. */
  frame: number;
  shown: number;
  pulse: number;
}

export class Feel {
  /** Which way big blows are shown. */
  variant: Variant = askedVariant();
  /** After the slow motion of the kill that won the match (at once where there was none): the broadcast's cue. */
  onFinal: ((k: FinalKill | null) => void) | null = null;
  private level: 0 | 1 | 2 = 2;
  private at: At[] = [];
  private clock = 0;
  private over = false;
  private final: { kill: FinalKill | null; at: number } | null = null;
  private last: { kill: FinalKill; at: number } | null = null;
  private wasPlaying = false;

  constructor(
    private g: FeelHost,
    readonly rumble: Rumble,
  ) {
    this.motion = defaultShake();
  }

  /** The CAMERA SHAKE option. */
  set motion(v: 0 | 1 | 2) {
    this.level = v;
    MOTION.scale = MOVES[v];
    if (!v) this.release();
  }

  /** The match is won and the slow motion of its last kill is still on. */
  get finalPending(): boolean {
    return !!this.final;
  }

  /** A new match. */
  reset(): void {
    this.rumble.stop();
    this.over = false;
    this.last = this.final = null;
    this.at = this.g.world.cars.map((c) => ({
      vel: { ...c.body.vel },
      fall: 0,
      launched: false,
      slid: 0,
      beat: 0,
      mine: 0,
      blowAt: -9,
      where: new Vector3(),
      slow: null,
      lag: 0,
      blur: 0,
      frame: 0,
      shown: 0,
      pulse: 0,
    }));
  }

  /** Lets every view go and stills its camera (a replay is taking over). */
  release(): void {
    for (const a of this.at) {
      a.lag = a.blur = a.frame = a.pulse = 0;
      a.slow = null;
    }
    for (const c of this.g.cams) {
      c.still();
      c.wide = 0;
    }
  }

  /** Just before a world step. */
  before(): void {
    for (const c of this.g.world.cars) {
      const a = this.at[c.id],
        b = c.body;
      if (!a) continue;
      a.vel = { x: b.vel.x, y: b.vel.y, z: b.vel.z };
      a.launched = b.launchT > 0;
      if (!b.wheels.some((w) => w.contact)) a.fall = Math.max(0, -b.vel.y);
    }
  }

  /** The device that drives a car here (null: a CPU, or nobody). */
  private pad(car: number): string | null {
    const g = this.g;
    return g.humans ? (g.controls.input.seatMap()[g.padOf(car)] ?? null) : null;
  }

  private get playing(): boolean {
    const g = this.g;
    return g.mode === "match" && !g.paused && !g.menuUp?.();
  }

  /** After a world step: what its events do to the cars on this screen. */
  step(events: readonly GameEvent[]): void {
    const g = this.g;
    if (g.mode !== "match" || !this.at.length) return;
    const win = events.some((e) => e.type === "win");
    for (const e of events)
      if (e.type === "kill" && !this.over)
        this.last = { kill: { killer: e.killer, victim: e.victim }, at: g.world.time };
    if (!this.over) for (const i of g.viewCars) this.car(g.world.cars[i], events);
    if (win && !this.over) {
      this.over = true;
      const until = Math.max(0, ...g.viewCars.map((i) => this.at[i].blowAt + lasts(this.at[i].slow ?? undefined)));
      const k = this.last && g.world.time - this.last.at < 0.5 ? this.last.kill : null;
      this.final = { kill: k, at: until };
    }
  }

  private car(car: Car, events: readonly GameEvent[]): void {
    const me = car.id,
      cam = this.g.cams[me],
      a = this.at[me],
      p = car.body.pos;
    const pad = this.playing ? this.pad(me) : null;
    const feel = (id: NoteId, k = 1, side = 0) => this.rumble.play(pad, id, k, side);
    /** Which side something came from (-1: the left), by the way it pushed. */
    const side = (x: number, y: number, z: number): number => {
      const l = Math.hypot(x, y, z);
      return l < 1e-3 ? 0 : clamp(rotInv(car.body.q, { x: x / l, y: y / l, z: z / l }).x, -1, 1);
    };
    /** From a place to the car. */
    const from = (o: V3) => ({ x: p.x - o.x, y: p.y - o.y, z: p.z - o.z });
    for (const e of events) {
      switch (e.type) {
        case "kill":
          if (e.victim === me) {
            this.rumble.clear(pad);
            feel("wreck");
            a.pulse = 1;
            this.blow(me, "wreck", p);
          } else if (e.killer === me) {
            feel("kill");
            if (car.alive) this.blow(me, "kill", this.g.world.cars[e.victim].body.pos);
          }
          break;
        case "respawn":
          if (e.car !== me) break;
          this.rumble.clear(pad);
          a.fall = a.slid = 0;
          feel("respawn");
          break;
        case "explode": {
          const d = from(e.pos),
            far = Math.hypot(d.x, d.y, d.z);
          if (far >= BLAST) break;
          const near = 1 - far / BLAST,
            big = e.kind === "car" ? 0.9 : 0.5;
          cam.addShake(big * near ** 1.5);
          if (far < 0.5) cam.kick(0, 1, 0, 0.2);
          else cam.kick(d.x, d.y, d.z, big * 0.5 * near * near);
          if (car.alive && far < BLAST_FELT) feel("blast", (1 - far / BLAST_FELT) ** 1.5, side(d.x, d.y, d.z));
          break;
        }
      }
      if (!car.alive) continue;
      switch (e.type) {
        case "hit": {
          if (e.car !== me) break;
          const d = from(e.pos);
          if (e.weapon === "ooze") feel("ooze");
          else feel(e.shielded ? "shield" : "hit", clamp(e.dmg / 50, 0.15), side(d.x, d.y, d.z));
          // (a crash has its own shake)
          if (e.weapon !== "crash") {
            cam.addShake(Math.min(0.6, e.dmg / 80));
            cam.kick(d.x, d.y, d.z, Math.min(0.4, e.dmg / 140));
          }
          if (e.dmg >= 8 && !e.shielded) a.pulse = Math.max(a.pulse, clamp(e.dmg / 60, 0.2));
          if (e.dmg >= HEAVY && !e.shielded) this.blow(me, "hit", e.pos, d);
          break;
        }
        case "crash": {
          if (e.car !== me && e.other !== me) break;
          const d = from(e.pos);
          if (e.speed > 2) feel("crash", clamp(e.speed / 25, 0.15), side(d.x, d.y, d.z));
          cam.addShake(e.car === me ? Math.min(0.5, e.speed / 50) : Math.min(0.6, e.speed / 40));
          if (e.speed > 6) cam.kick(d.x, d.y * 0.3, d.z, Math.min(0.35, e.speed / 60));
          if (e.speed > HEAVY_CRASH) this.blow(me, "hit", e.pos, d);
          break;
        }
        case "land": {
          if (e.car !== me) break;
          const v = Math.max(e.speed, a.fall);
          a.fall = 0;
          if (v > 3) feel("land", clamp((v - 2) / 14, 0.12));
          if (v > 6) cam.addShake(Math.min(0.4, v / 60));
          if (v > 8) cam.kick(0, -1, 0, Math.min(0.3, (v - 5) / 45));
          break;
        }
        case "scrape":
        case "fence": {
          if (e.car !== me) break;
          const w = car.body.vel,
            x = w.x - a.vel.x,
            y = w.y - a.vel.y,
            z = w.z - a.vel.z;
          feel("wall", clamp((e.speed - 3) / 20), side(x, y, z));
          if (e.speed > 10) cam.kick(x, y, z, Math.min(0.25, e.speed / 100));
          break;
        }
        case "fire":
          if (e.car !== me) break;
          if (e.weapon !== "ram") feel(e.weapon);
          if (e.weapon === "rocket" || e.weapon === "plasma") cam.kick(-e.dir.x, -e.dir.y, -e.dir.z, 0.08);
          break;
        case "boost":
          if (e.car !== me) break;
          feel(car.body.launchV > 0 ? "launch" : "boost");
          cam.punch(3);
          break;
        case "wings":
          if (e.car === me && e.open) feel("wings");
          break;
        case "wingboost":
          if (e.car !== me) break;
          feel("wingboost");
          cam.punch(2);
          break;
        case "dash":
          if (e.car !== me) break;
          feel("dash");
          cam.punch(4);
          cam.kick(-e.x, 0, -e.z, 0.16);
          break;
        case "pickup":
          if (e.car === me) feel(e.kind === "shield" || e.kind === "invis" || e.kind === "repair" ? "power" : "pickup");
          break;
        case "disarm":
          if (e.car === me) feel("pickup");
          break;
        case "shift":
          if (e.car === me) feel("shift");
          break;
      }
    }
    // (off the lip of a boost ramp)
    if (car.alive && car.body.launchT > 0 && !a.launched) {
      feel("launch");
      cam.punch(4.5);
    }
  }

  /** A big blow in a car's view; `push`: the way it threw the car. */
  private blow(car: number, what: Blow, at: V3, push?: V3): void {
    const a = this.at[car],
      cam = this.g.cams[car],
      T = VARIANTS[this.variant][what] as Treat,
      L = this.level;
    if (this.g.camera || cam.flying) return;
    // (a wreck is never left out: it is the end of whatever was on)
    if (what !== "wreck" && this.clock < a.blowAt + APART) return;
    const soon = this.clock < a.blowAt + APART;
    a.blowAt = this.clock;
    a.where.set(at.x, at.y + 0.6, at.z);
    a.slow = null;
    if (L) {
      if (T.slow) a.slow = L === 1 ? { ...T.slow, hold: T.slow.hold * LOW, out: T.slow.out * LOW } : T.slow;
      a.blur = T.blur * MOVES[L];
      if (T.frames && L === 2 && !soon) ((a.frame = 1), (a.shown = 0));
      if (T.wide && L === 2) cam.wide = 1;
      cam.punch(T.punch);
      if (push) cam.kick(push.x, push.y, push.z, T.shove);
      else cam.kick(0, 1, 0, T.shove * 0.5);
    }
    this.g.blow?.(what, car, at, what !== "wreck" ? 0 : a.slow ? a.slow.lead + a.slow.in + a.slow.hold : CARD);
  }

  /** What a view shows of the past: how far back, and whether all of it (null: it is all of now). */
  behind(car: number): { lag: number; view: boolean } | null {
    const a = this.at[car];
    if (!a?.slow || a.lag < 1e-3 || this.g.cams[car].flying > 0.5) return null;
    return { lag: a.lag, view: a.slow.what === "view" };
  }
  get now(): number {
    return this.clock;
  }
  /** Something is, or is about to be, behind. */
  get slowing(): boolean {
    return this.at.some((a) => a.slow);
  }

  private hitIn = new Vector4();
  private v = new Vector3();
  /** For the grade: where the blow is in a view (0..1), the blur out of it, the drawn frame. */
  hit(car: number, cam: PerspectiveCamera): Vector4 | undefined {
    const a = this.at[car];
    if (!a || (a.blur < 0.02 && !a.frame)) return undefined;
    const p = this.v.copy(a.where).project(cam);
    const seen = p.z < 1 && Math.abs(p.x) < 1.6 && Math.abs(p.y) < 1.6;
    return this.hitIn
      .set(seen ? 0.5 + p.x / 2 : 0.5, seen ? 0.5 + p.y / 2 : 0.45, a.blur < 0.02 ? 0 : a.blur, a.frame)
      .clone();
  }

  /** The blow a view still shows (0..1). */
  pulse(car: number): number {
    const v = (this.at[car]?.pulse ?? 0) * MOVES[this.level];
    return v > 0.01 && !this.g.clip ? v : 0;
  }

  /** Once a drawn frame, before the world steps; menus too. */
  frame(dt: number): void {
    const g = this.g;
    if (!g.paused) {
      this.clock += dt;
      for (const [i, a] of this.at.entries()) {
        a.pulse *= Math.exp(-7 * dt);
        a.blur *= Math.exp(-9 * dt);
        // (two frames of a 60 Hz screen, on a faster one too)
        if (a.frame && (a.shown += dt) > 0.014) ((a.frame = a.frame === 1 ? 2 : 0), (a.shown = 0));
        if (!a.slow) continue;
        const t = this.clock - a.blowAt,
          up = a.slow.lead + a.slow.in;
        // (nobody drives into a fireball that hangs there: it lets go as the car comes to it)
        const car = g.world.cars[i];
        if (car.alive && a.slow.what === "blast" && t > up && t < up + a.slow.hold) {
          const p = car.body.pos;
          if (Math.hypot(p.x - a.where.x, p.y - a.where.y, p.z - a.where.z) < REACHED)
            a.slow = { ...a.slow, hold: t - up };
        }
        if (t < lasts(a.slow)) a.lag += dt * (1 - rateOf(a.slow, t));
        else if ((a.lag -= dt * Math.min(CATCH_UP, 0.1 + a.lag * 9)) <= 0) ((a.lag = 0), (a.slow = null));
      }
    }
    if (this.final && (this.clock >= this.final.at || g.mode !== "match")) {
      const k = this.final.kill;
      this.final = null;
      if (g.mode === "match") this.onFinal?.(k);
    }
    const playing = this.playing;
    if (this.wasPlaying && !playing) this.rumble.stop();
    this.wasPlaying = playing;
    if (playing && this.at.length && g.humans)
      for (const i of g.viewCars) this.rumble.bed(this.pad(i), this.under(g.world.cars[i], this.at[i], dt));
  }

  /** What runs on under a car: road, tyres, a boost; and the notes that come by themselves (the heart, a mine). */
  private under(car: Car, a: At, dt: number) {
    if (!car.alive || this.over) return NO_BED;
    const w = this.g.world,
      b = car.body,
      pad = this.pad(car.id);
    const hp = car.hp / car.T.car.hp;
    a.beat -= dt;
    if (hp < LOW_HP && a.beat <= 0) {
      a.beat = 0.7 + 1.6 * hp;
      this.rumble.play(pad, "beat", 1 - 1.6 * hp);
    }
    a.mine -= dt;
    if (a.mine <= 0 && w.mines.length) {
      let near = MINE_FELT;
      for (const m of w.mines) {
        const d = Math.hypot(m.pos.x - b.pos.x, m.pos.y - b.pos.y, m.pos.z - b.pos.z);
        if (d < near && w.time - m.born > w.T.weapons.mine.arm && w.mods.hostile(m.owner, car)) near = d;
      }
      if (near < MINE_FELT) {
        const k = near / MINE_FELT;
        a.mine = 0.1 + 0.5 * k;
        this.rumble.play(pad, "mineNear", 1 - 0.6 * k);
      }
    }
    const spray = this.g.fx?.spray;
    let high = 0,
      low = 0,
      slide = 0;
    b.wheels.forEach((wh, k) => {
      if (!wh.contact) return;
      const [h, l, s] = ROAD[spray?.on ? spray.under(car.id, k) : Loose.None] ?? ROAD[Loose.None];
      high += h / 4;
      low += l / 4;
      slide = Math.max(slide, clamp((wh.slip - 3) / 11) * s);
    });
    const v = Math.hypot(b.vel.x, b.vel.z);
    const roll = clamp((v - 3) / 32) * (0.75 + 0.25 * Math.sin(this.clock * 23) * Math.sin(this.clock * 9.1));
    a.slid = clamp(a.slid + (slide > 0.2 ? dt : -2 * dt), 0, 2.5);
    slide *= 1 - 0.2 * a.slid;
    const boost = b.boostT > 0 ? 1 : 0;
    return {
      low: Math.max(low * roll, 0.2 * slide, 0.15 * boost),
      high: Math.max(high * roll, 0.3 * slide, 0.2 * boost),
      rt: Math.max(0.2 * slide, 0.45 * boost),
    };
  }
}
