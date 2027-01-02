// CPU drivers: fill seats (?bots=N, off by default) and playtest arenas (tools/soak.ts). A bot reads the World and
// returns a Command, like a pad would; deterministic (its own seeded RNG). Each one:
//   goals    no weapon -> the best reachable pickup (value / path length); armed (with PICKUP SWAP) -> a better
//            weapon close by, or the same one to reload when low; hurt -> the repair; a power-up nearby;
//            otherwise hunt an enemy (path on the nav grid, src/sim/nav.ts; direct pursuit once in sight)
//   driving  follows the goal's distance field a few nodes ahead (as far as it can see with a car's width), brakes /
//            slides for tight turns (and down to a speed that makes the arc to the aim point), flat out onto launch
//            edges; lookahead rays at bumper height steer round walls, rails, pits, other cars and whatever it hit
//            lately, and brake for a wall inside stopping distance; a way on that is behind, or a turn that has gone
//            most of a circle, ends in a turn on the spot (brake + lock pivots); `guard` brakes for an edge its speed
//            would carry it over; a jump over a pit only with the run-up for it; run-ups to items in the air
//            (src/sim/botHints.ts)
//   fighting `fight`: attack run, past, and then of the two cars one brake-turns to face the other while the other one
//            breaks off (`commits`: both work out the same answer from the World), so two cars can't settle into a
//            circle round each other; on a tail it holds its distance; point-blank it backs off nose on; an enemy just
//            left, or one in a crowd, is less of a target
//   stuck    no 2 m of progress in 0.8 s, or touching something at a crawl for 0.25 s: scans for room and picks a
//            way out (forward on either lock, reverse wheel-straight then swinging the nose to the open side, a pivot)
//            by room, the way on and the way it came, each held until clear; a way that goes nowhere is dropped for
//            the next; repeats drop the goal and slide; on its side: the sonic if it has one, else rocking. Gives up
//            on a goal it can't get closer to
//   air      wings out, nose held at a shallow glide, banks toward the goal
//   weapons  fires when a round would hit (src/sim/botAim.ts), after a reaction time set by the skill
//   boost    (the BOOST rule) `boost`: away from a homing shot, at a moment and as often as its skill allows; out of a flight
//            that ends in a pit; to get going again with the way ahead free; RAPID: on straight runs as well
//   rules    (src/sim/mutators.ts) Tag: IT runs, the rest chase IT; Juggernaut: everyone hunts it; hot potato: the
//            carrier hunts, the others keep away from it; King of the Hill: go to the zone and fight in it; lava:
//            get to high ground before it rises; the ring: stay inside; rams (EVERYONE'S A RAM): hunt harder;
//            Gun Game: nothing to fetch, so it hunts with any weapon; on the mine rung it runs past and away, dropping
//            mines across the line of whoever follows;
//            ghost cars: sense the invisible ones close by
import * as dm from "./dmath.ts";
import { Mulberry32 } from "@kindling/core";
import { fwdOf, leftOf, upOf, wheelsDown } from "./car.ts";
import { dashKick, dashWay } from "./dash.ts";
import { botShift } from "./gearbox.ts";
import { incoming } from "./incoming.ts";
import { clamp, dist, dot, len, sub, type V3 } from "./math.ts";
import { leadPoint, mineSpot, roundSpeed, shotAt } from "./botAim.ts";
import { RUNS } from "./botHints.ts";
import { moundNav, navFor, type NavGrid } from "./nav.ts";
import { inSlide, slideEnd } from "./slide.ts";
import type { WeaponKind } from "./tuning.ts";
import { IDLE, type Car, type Command, type World } from "./world.ts";

/** How much a bot wants each pickup (path metres are divided by this). */
const WANT: Record<WeaponKind, number> = {
  pea: 0,
  gatling: 1.2,
  grenade: 1,
  missile: 1.6,
  sonic: 1.1,
  mine: 0.7,
  plasma: 1.4,
  rocket: 1.4,
  ram: 0.9,
};

/** The same for the two power-ups there is only one of (the repair: by how hurt it is). */
const WANT_POWER = { shield: 1.8, invis: 1.5 };

const DOWN = { x: 0, y: -1, z: 0 };

type Goal = {
  kind: "pickup" | "power" | "hunt" | "roam" | "flee" | "hill" | "high" | "away";
  node: number;
  id: number;
  /** An item hung in a jump line: `node` is the lip, this is what to fly through. */
  over?: V3;
  /** Its run-up is a line of its own (src/sim/botHints.ts), from `node`. */
  run?: number;
};
/** A round obstacle in the ground plane (another car, something it got stuck on). */
type Disc = { x: number; z: number; r: number };
/** Driving, or one of the ways out of a stuck spot (see `unstick`). */
type Mode = "drive" | "back" | "fwd" | "turn" | "right";
/** A fight up close (see `fight`): the attack run, driving past, a brake-turn to face it, backing off nose on it. */
type Tac = "run" | "past" | "spin" | "back";

/** The probes' height below the body centre (~0.3 m off the floor: ramp sides and kerbs too tall to climb); half the
 * width of a car for the lookahead's side lines. */
const BUMPER = 0.6;
const HALF_W = 1.25;

export class Bot {
  private rng: Mulberry32;
  private nav: NavGrid;
  /** Arena spots (pickups, power-ups, spawns) as nav nodes: flee / high-ground / ring goals pick among them. */
  private spots: { node: number; p: V3 }[];
  private goal: Goal | null = null;
  private decideAt = 0;
  /** The last sonic hit it has thought about. */
  private blastAt = -99;
  private bestField = Infinity;
  private progressAt = 0;
  private banned = new Map<number, number>();
  private seenT = 0;
  /** Progress watch: where the car was when it last got 2 m further on, and when. */
  private anchor: V3 = { x: 0, y: 0, z: 0 };
  private anchorT = 0;
  /** Nose pressed on something at a crawl, for this long. */
  private pressT = 0;
  private mode: Mode = "drive";
  private modeT = 0;
  /** Where the current recovery started, its steer, and the heading (rad from the nose, + left) it is after. */
  private stuckP: V3 = { x: 0, y: 0, z: 0 };
  private plan = { steer: 0, want: 0, hand: false };
  /** Recoveries in a row (each one within a few seconds of the last), and when the last one ended. */
  private strikes = 0;
  private freedAt = -99;
  /** Ways out tried in this run of recoveries (bits, see `unstick`). */
  private tried = 0;
  /** Where the car was over the last 1.5 s (a ring, every 0.25 s): the way it came is open. */
  private crumbs: V3[] = [];
  private crumbAt = 0;
  /** Lookahead: steering offset (rad) around an obstacle on the way to the aim point, held a moment. */
  private detour = 0;
  private detourTick = -99;
  /** This car's half length and width (m), for the clearance probes. */
  private halfL = 2.2;
  private halfW = 0.95;
  /** Things it got stuck on lately (world spots, `until` = forget then). */
  private bumps: (Disc & { until: number })[] = [];
  /** The fight in hand: with whom, the manoeuvre and since when, when it was last looked at. */
  private foe = -1;
  private tac: Tac = "run";
  private tacAt = 0;
  private fightTick = -99;
  /** Driving past: on which side (1: it passes on our left). */
  private passSide = 1;
  /** Until when the way to a far enemy stands. */
  private routeUntil = -99;
  /** Where it has been hanging about, and since when (`dither`). */
  private spot: V3 = { x: 0, y: 0, z: 0 };
  private spotT = 0;
  /** How far the nose has come round the same way without a break (rad): a turn that isn't being won. */
  private wind = 0;
  /** The enemy it broke off from, until when it keeps away (`away` goal) and until when others are better prey. */
  private shun = -1;
  private awayUntil = -99;
  private shunUntil = -99;
  /** A speed to hold (m/s): sitting on a tail. */
  private vCap = Infinity;
  private firedAt = -99;
  private aimedAt = -99;
  /** EASY's lapses and shaky wheel, drawn afresh now and then. */
  private lapse = false;
  private shake = 0;
  private shakeAt = 0;
  /** This driver's character: how far it follows a turn (rad), how far it runs before coming back (m), the side it
   * passes on, how much it fancies each weapon. */
  private turnLimit: number;
  private exitDist: number;
  private side: number;
  private taste: number[];
  /** When it last turned round on the spot. */
  private pivotAt = -99;
  /** The boost ramp it is lined up on and committed to (-1: none). */
  private rampGo = -1;
  /** The jump over a track it has made up its mind to take, and until when (nothing nearer by turns it round again). */
  private crossing = -1;
  private crossUntil = -99;
  /** Run-ups to items in the air: the item, the node each starts at, its length. */
  private runs: { item: V3; node: number; len: number; ahead: number }[];
  /** When it was last on one. */
  private runTick = -999;
  /** Until when it is in a boost ramp's flight (no wings). */
  private rampAir = -99;
  /** When it last meant to jump a pit / to drop off an edge (ticks): the edge guard lets it. */
  private leapTick = -99;
  private dropTick = -99;
  /** The edge guard's last look: metres to an edge the car is running at, the way (+ left) that has floor. */
  private edge: { d: number; side: number } | null = null;
  private edgeTick = -99;
  /** Free road dead ahead (m), every few ticks. */
  private ahead = Infinity;
  private aheadTick = -99;
  /** The last recovery's choice (debug). */
  private why = "";
  private reachable = true;
  /** Ticks this bot has spent stuck or getting unstuck (soak stats). */
  stuckTicks = 0;
  /** Times it gave up on a goal. */
  gaveUp = 0;
  /** Recoveries started. */
  recoveries = 0;

  constructor(
    readonly id: number,
    world: World,
    seed: number,
    /** 0..1: reaction time and aim discipline. */
    readonly skill = 0.7,
  ) {
    this.rng = new Mulberry32((seed ^ (id * 0x9e3779b1)) >>> 0);
    this.turnLimit = 1.9 + this.rng.next() * 1.2;
    this.exitDist = 24 + this.rng.next() * 16;
    this.side = this.rng.next() < 0.75 ? 1 : -1;
    this.taste = Array.from({ length: 9 }, () => 0.8 + this.rng.next() * 0.4);
    // (no two drivers think on the same tick)
    this.decideAt = world.time + this.rng.next() * 0.25;
    this.aimTick = world.tick - (id % 4);
    const A = world.spec.arena;
    const spots = [...A.weapons.map((p) => p.p), ...A.powerSpots, ...A.spawns.map((s) => s.p)];
    this.nav = navFor(
      world.arena.world,
      A.size,
      spots.map(([x, y, z]) => ({ x, y, z })),
    );
    const on = (nav: NavGrid) => ({
      nav,
      spots: spots
        .map(([x, y, z]) => ({ node: nav.nearest({ x, y, z }, 1.6, 1), p: { x, y, z } }))
        .filter((s) => s.node >= 0),
    });
    this.floors = [on(this.nav)];
    this.spots = this.floors[0].spots;
    const piled = moundNav(world.arena);
    if (piled) {
      this.floors.push(on(piled));
      this.wayOut = exits(world, this.nav);
    }
    this.runs = (RUNS[A.name] ?? []).map((r) => {
      const [x, y, z] = r.item,
        [fx, fy, fz] = r.from;
      return {
        item: { x, y, z },
        node: this.nav.nearest({ x: fx, y: fy + 0.5, z: fz }, 1.6, 2),
        len: dm.hypot(x - fx, z - fz),
        ahead: r.ahead ?? 24,
      };
    });
  }

  /** The drive graph and the places on it, without and with an avalanche's snow on the ground (one: an arena without). */
  private floors: { nav: NavGrid; spots: { node: number; p: V3 }[] }[];
  /** Round where it comes down: nodes to run to from the siren. */
  private wayOut: number[] = [];

  /** The graph that fits the ground now. */
  private footing(w: World): void {
    const r = w.slideAt;
    if (!r || this.floors.length < 2) return;
    const piled = w.time >= r.stop && w.time < r.stop + w.spec.tuning.slide.gapHold;
    const f = this.floors[piled ? 1 : 0];
    if (f.nav === this.nav) return;
    this.nav = f.nav;
    this.spots = f.spots;
    this.goal = this.aimAt = null;
    this.banned.clear();
    this.lipCache.clear();
    this.rampGo = this.crossing = -1;
    this.decideAt = w.time;
  }

  /** Soak / audit view: the goal, whether it has a path on wheels from here, the driving mode, the aim point. */
  debug(): { goal: string; reachable: boolean; mode: string; aim: V3 | null; node: number } {
    return {
      goal: this.goal?.kind ?? "none",
      reachable: this.reachable,
      mode:
        this.mode === "drive" ? (this.fightTick > this.aimTick - 1 ? this.tac : "drive") : `${this.mode}[${this.why}]`,
      aim: this.aimAt,
      node: this.goal?.node ?? -1,
    };
  }

  command(w: World): Command {
    const cmd = this.drive(w);
    const car = w.cars[this.id];
    if (car.alive && car.dash) this.boost(w, car, cmd);
    // a manual gearbox: shift at the shift point, down when bogging
    return car.alive ? { ...cmd, ...botShift(car.T.car, car.T.gearbox, car.body) } : cmd;
  }

  /** The homing shot it has made up its mind about, and how long before the hit it means to go (0: it did not see it). */
  private dodge = { shot: -1, at: 0 };
  /** How long it has been slow with a free way ahead. */
  private idleT = 0;
  /** RAPID: when it may spend a boost on speed alone (-1: not thought about yet). */
  private hasteAt = -1;

  /** When to press the boost, and with the stick where. */
  private boost(w: World, car: Car, cmd: Command): void {
    const d = car.dash!,
      b = car.body;
    const shot = incoming(w, car.id);
    if (shot && shot.shot !== this.dodge.shot) {
      const sees = this.rng.next() < 0.2 + 0.65 * this.skill;
      const off = (this.rng.next() * 2 - 1) * 0.45 * (1 - this.skill);
      this.dodge = { shot: shot.shot, at: sees ? Math.max(0.12, 0.42 + off) : 0 };
    }
    if (d.charge < 1) {
      this.idleT = 0;
      this.hasteAt = -1;
      return;
    }
    const air = wheelsDown(b) === 0 && !b.bodyContact;
    const press = (sx: number, sy: number) => {
      const way = dashWay(b, air, sx, sy, car.T);
      return { way, go: () => void Object.assign(cmd, { boost: true, steer: sx, pitch: sy }) };
    };
    const sticks: [number, number][] = [
      [1, 0],
      [-1, 0],
      ...((air
        ? [
            [0.7, 0.7],
            [-0.7, 0.7],
            [0, 1],
            [0, -1],
          ]
        : [[0, 0]]) as [number, number][]),
    ];
    if (shot && this.dodge.at > 0 && shot.secs < this.dodge.at) {
      // the way most across the shot's that has floor and room
      let best = 0.45,
        go: (() => void) | null = null;
      for (const [sx, sy] of sticks) {
        const p = press(sx, sy);
        const across = Math.abs(p.way.x * shot.z - p.way.z * shot.x);
        if (across <= best || (!air && !this.open(w, b, p.way, 9))) continue;
        [best, go] = [across, p.go];
      }
      if (go) return go();
    }
    if (air) {
      if (b.airTime < 0.3 || b.vel.y > 2 || b.launchT > 0) return;
      // coming down where there is no floor: the way that has some
      const T = 0.9;
      const lands = (x: number, z: number) => {
        for (const t of [T, T * 1.7]) {
          const y = b.pos.y + b.vel.y * t - 5.9 * t * t;
          const hit = w.arena.world.down({ x: b.pos.x + x * t, y: b.pos.y, z: b.pos.z + z * t }, b.pos.y - y + 3);
          if (hit) return hit.point.y > (w.spec.arena.killY ?? -40) + 1;
          if (y < (w.spec.arena.killY ?? -40)) return false;
        }
        return null;
      };
      if (lands(b.vel.x, b.vel.z) !== false && !this.overPit(w, b)) return;
      const kick = dashKick(car.T, true);
      for (const [sx, sy] of sticks) {
        const p = press(sx, sy);
        const al = b.vel.x * p.way.x + b.vel.z * p.way.z;
        const x = b.vel.x * 0.68 + p.way.x * (al * 0.32 + kick),
          z = b.vel.z * 0.68 + p.way.z * (al * 0.32 + kick);
        if (lands(x, z)) return p.go();
      }
      return;
    }
    const f = fwdOf(b.q);
    // thrown by the sonic and pointing away from it: gone before the next blast
    const from = this.blaster(w, car);
    if (from && wheelsDown(b) >= 3 && this.skill > 0.4 && this.goal?.kind === "flee") {
      const d = sub(b.pos, from.body.pos);
      if (dot(d, f) > 0.6 * len(d) && this.open(w, b, f, 22)) return press(0, 1).go();
    }
    // slow, or still sliding back out of a turn, the foot down and the way ahead free
    const tgt = this.aimAt;
    const slow = cmd.throttle > 0.9 && !cmd.brake && dot(b.vel, f) < 5 && wheelsDown(b) >= 3;
    const on = slow && !this.edge && !!tgt && Math.abs(this.angleTo(car, tgt)) < 0.35 && dist(tgt, b.pos) > 7;
    this.idleT = on ? this.idleT + w.dt : 0;
    if (this.idleT > 0.12 && this.open(w, b, f, 22)) return press(0, 1).go();
    // (RAPID: another is never far off, so on any straight run with room, sooner or later after it is ready by skill)
    if (w.live.boost !== "rapid") return;
    if (this.hasteAt < 0) this.hasteAt = w.time + this.rng.next() * 4 * (1.1 - this.skill);
    if (w.time < this.hasteAt || (w.tick + this.id) % 6 || shot || this.edge || !tgt || this.rampGo >= 0) return;
    const v = dot(b.vel, f);
    const run = cmd.throttle > 0.9 && !cmd.brake && !cmd.handbrake && wheelsDown(b) === 4 && v < 48;
    if (run && Math.abs(this.angleTo(car, tgt)) < 0.2 && this.open(w, b, f, 30 + v * 0.6)) press(0, 1).go();
  }

  /** No floor under the car's next second of flight, down to where cars wreck. */
  private overPit(w: World, b: Car["body"]): boolean {
    const deep = 60;
    return [0.5, 1, 1.5].every(
      (t) => !w.arena.world.down({ x: b.pos.x + b.vel.x * t, y: b.pos.y, z: b.pos.z + b.vel.z * t }, deep),
    );
  }

  /** Floor and nothing in the way for `far` m from the car along a flat way. */
  private open(w: World, b: Car["body"], way: V3, far: number): boolean {
    const f = fwdOf(b.q),
      l = leftOf(b.q);
    const rel = dm.atan2(way.x * l.x + way.z * l.z, way.x * f.x + way.z * f.z);
    return this.free(w, b, rel, far) >= far && this.floorTo(w, b, way.x, way.z, far) >= far;
  }

  private drive(w: World): Command {
    const cmd = this.steer(w);
    const car = w.cars[this.id];
    if (car.alive) this.guard(w, car, cmd);
    return cmd;
  }

  /**
   * No car over an edge it didn't mean to take: the floor along its velocity as far as it needs to stop. Something
   * missing there (a pit, or a drop of more than 2.5 m that isn't on its way) = brake, the wheel to the side with floor.
   */
  private guard(w: World, car: Car, cmd: Command): void {
    const b = car.body;
    const v = dm.hypot(b.vel.x, b.vel.z);
    if (v < 1.5 || wheelsDown(b) < 2 || w.tick - this.leapTick < 24 || this.rampGo >= 0 || b.boostT > 0) return;
    if (w.tick - this.edgeTick >= 3) {
      this.edgeTick = w.tick;
      const ux = b.vel.x / v,
        uz = b.vel.z / v;
      // (going uphill the crest takes the weight off the tyres: it stops late)
      const grip = 38 * (1 - 2.4 * clamp(b.vel.y / v, 0, 0.25));
      const far = this.halfL + (v * v) / grip + v * 0.1 + 0.8;
      const d = this.floorTo(w, b, ux, uz, far, v);
      this.edge = null;
      if (d < far) {
        const c = dm.cos(0.7),
          s = dm.sin(0.7);
        // (+ left: a turn from (x, z) toward (z, -x))
        const left = this.floorTo(w, b, ux * c + uz * s, uz * c - ux * s, far),
          right = this.floorTo(w, b, ux * c - uz * s, uz * c + ux * s, far);
        this.edge = { d: Math.max(0, d - this.halfL), side: left === right ? 0 : left > right ? 1 : -1 };
      }
    }
    if (!this.edge) return;
    const back = dot(b.vel, fwdOf(b.q)) < 0;
    const need = clamp((v * v) / (2 * Math.max(0.5, this.edge.d)) / 22, 0.35, 1);
    cmd.handbrake = false;
    if (back) [cmd.throttle, cmd.brake] = [1, 0];
    else {
      [cmd.throttle, cmd.brake] = [0, Math.max(cmd.brake, need)];
      // (slow: brake + lock turns it on the spot, toward where it wants to go)
      if (v < 7) cmd.steer = Math.abs(cmd.steer) > 0.05 ? Math.sign(cmd.steer) : -(this.edge.side || 1);
      else if (this.edge.side) cmd.steer = -this.edge.side * 0.7;
    }
  }

  /** Metres of floor from the car along (ux, uz), up to `far`. */
  private floorTo(w: World, b: Car["body"], ux: number, uz: number, far: number, v = 0): number {
    const drops = w.tick - this.dropTick < 20;
    let y = b.pos.y - 0.9;
    let fly = 0;
    for (let d = Math.min(3, far); ; d = Math.min(far, d + 3)) {
      const o = { x: b.pos.x + ux * d, y: y + 2.4, z: b.pos.z + uz * d };
      const hit = w.arena.world.down(o, 14.4);
      if (!hit || (!drops && hit.point.y < y - 2.5)) return d - 1.5 - fly;
      // (off a drop it means to take, it flies on a way before it can brake again)
      if (v > 0 && hit.point.y < y - 2.5) {
        const air = v * Math.sqrt((y - hit.point.y) / 5.9);
        fly += air;
        far += air;
      }
      if (d >= far) return far;
      y = hit.point.y;
    }
  }

  private steer(w: World): Command {
    const car = w.cars[this.id];
    const b = car.body;
    this.footing(w);
    if (!car.alive) {
      this.goal = null;
      this.mode = "drive";
      this.strikes = 0;
      this.crossing = -1;
      this.crumbs = [];
      this.anchor = this.spot = { ...b.pos };
      this.anchorT = this.spotT = w.time;
      return IDLE;
    }
    const speed = len(b.vel);
    this.halfL = car.T.car.length / 2 + 0.1;
    this.halfW = car.T.car.width / 2;
    if (this.blastAt !== car.lastHitAt && this.blaster(w, car)) {
      // (a moment to take it in)
      this.blastAt = car.lastHitAt;
      this.decideAt = Math.min(this.decideAt, w.time + 0.4 - 0.25 * this.skill);
    }
    if (w.time >= this.decideAt) {
      this.decide(w, car);
      this.decideAt = w.time + 0.5 - 0.25 * this.skill + this.rng.next() * 0.2;
    }
    const cmd: Command = { ...IDLE };
    const down = wheelsDown(b);
    const up = upOf(b.q);
    // air: wings, glide pitch, bank toward the goal
    const high = down === 0 && b.airTime > 0.15 && !w.arena.world.raycast(b.pos, DOWN, 2.2);
    // off a boost ramp: its flight is the route (wings carried it 6 m over the pickup it was launched at)
    if (b.launchT > 0) this.rampAir = w.time + 5;
    if (down >= 2 && b.launchT <= 0 && b.airTime <= 0) this.rampAir = Math.min(this.rampAir, w.time);
    if (high && (w.time < this.rampAir || w.tick - this.runTick < 150)) {
      cmd.throttle = 1;
      this.weapons(w, car, cmd);
      this.anchorT = w.time;
      return cmd;
    }
    // dropping off a deck onto the floor below: down, not away on the wings
    if (high && w.tick - this.dropTick < 90 && b.airTime < 1.3) {
      this.anchorT = w.time;
      this.weapons(w, car, cmd);
      return cmd;
    }
    if (high && up.y > 0.2) {
      const fwd = fwdOf(b.q);
      cmd.wings = true;
      const pitchErr = fwd.y - dm.sin((-6 * Math.PI) / 180);
      cmd.pitch = clamp(pitchErr * 2.5, -0.6, 0.6);
      const tgt = this.aim(w, car);
      if (tgt && up.y > 0.6) cmd.steer = clamp(this.angleTo(car, tgt) * -0.8, -0.45, 0.45);
      cmd.throttle = 1;
      this.weapons(w, car, cmd);
      this.anchorT = w.time;
      return cmd;
    }
    // progress watch: not 2 m further on in 0.8 s (pressing into something, wedged, hung, circling on the spot), or
    // touching something (a wall, a car) at a crawl for 0.25 s
    if (dist(b.pos, this.anchor) > 2) {
      this.anchor = { ...b.pos };
      this.anchorT = w.time;
      if (this.mode === "drive" && w.time - this.freedAt > 4) this.strikes = 0;
    }
    if (dist(b.pos, this.spot) > 7) [this.spot, this.spotT] = [{ ...b.pos }, w.time];
    else if (w.time - this.spotT > 4 && this.goal) this.dither(w, car);
    // (in the air it isn't stuck; off its wheels but touching something it may be: hung on a rail)
    if (down === 0 && !b.bodyContact) this.anchorT = Math.max(this.anchorT, w.time - 0.4);
    if (w.tick % 15 === 0 && this.mode === "drive") {
      this.crumbAt = (this.crumbAt + 1) % 6;
      this.crumbs[this.crumbAt] = { ...b.pos };
    }
    if (this.mode === "drive") {
      const touching = () =>
        b.bodyContact ||
        this.free(w, b, 0, 1.4) < 0.8 ||
        w.cars.some((o) => o.id !== car.id && o.alive && dist(o.body.pos, b.pos) < 5);
      const crawl = speed < 1.5 && down > 0 && touching();
      this.pressT = crawl ? this.pressT + w.dt : 0;
      if ((w.time - this.anchorT > 0.8 && speed < 3) || this.pressT > 0.25) this.unstick(w, car);
      else if (this.pressT > 0 && this.free(w, b, 0, 1.4) < 0.8) {
        // nose on a wall: start braking straight now, so reverse is ready if it comes to that
        this.weapons(w, car, cmd);
        return { ...cmd, brake: 1 };
      }
    }
    if (this.mode !== "drive") {
      this.stuckTicks++;
      this.recover(w, car, cmd);
      if ((this.mode as Mode) !== "drive") {
        this.weapons(w, car, cmd);
        return cmd;
      }
    }
    const turning = b.w.y;
    if (Math.abs(turning) < 0.3) this.wind *= 1 - Math.min(1, 2 * w.dt);
    else this.wind = turning * this.wind < 0 ? 0 : this.wind + turning * w.dt;
    this.vCap = Infinity;
    const tgt = this.aim(w, car);
    if (this.fighting(w) && this.manoeuvre(w, car, cmd)) {
      this.weapons(w, car, cmd);
      this.anchor = { ...b.pos };
      this.anchorT = w.time;
      return cmd;
    }
    if (tgt) {
      let a = this.angleTo(car, tgt);
      a += this.avoid(w, car, a, dm.hypot(tgt.x - b.pos.x, tgt.z - b.pos.z));
      // the way on is behind, the car is slow and there's no room for a U-turn: turn round on the spot (brake +
      // lock pivots) rather than into whatever is beside it
      const vf0 = dot(b.vel, fwdOf(b.q));
      // the radius of the arc from here (along the nose) through the aim point; the car turns about v^2 / 8.5 m/s^2
      // at speed, 7.5 m at a crawl (full lock, measured)
      const far = dm.hypot(tgt.x - b.pos.x, tgt.z - b.pos.z);
      const arc = far / (2 * Math.max(0.05, dm.sin(Math.min(Math.abs(a), Math.PI / 2))));
      const tight = () => Math.min(this.free(w, b, 1.57, 9), this.free(w, b, -1.57, 9)) < 9;
      // (not in a dogfight: an enemy close behind moves on before the pivot ends; keep driving round instead)
      const prey = this.goal?.kind === "hunt" ? w.cars[this.goal.id] : null;
      const dogfight = !!prey && dist(prey.body.pos, b.pos) < 25;
      const behind = !dogfight && (Math.abs(a) > 1.9 || (Math.abs(a) > 0.9 && arc < 6));
      // (or it has been turning the same way for most of a circle without getting there)
      const wound = !this.fighting(w) && Math.abs(this.wind) > 2.8 && Math.abs(a) > 0.5 && down >= 3;
      if (
        wound ||
        (behind && vf0 < 7.5 && vf0 > -1 && down >= 3 && w.time - this.pivotAt > 1.5 && (Math.abs(a) > 2 || tight()))
      ) {
        this.wind = 0;
        this.pivotAt = w.time;
        this.mode = "turn";
        this.modeT = w.time;
        this.stuckP = { ...b.pos };
        this.plan = { steer: 0, want: a, hand: false };
        this.why = "about";
        this.recover(w, car, cmd);
        this.weapons(w, car, cmd);
        return cmd;
      }
      const mag = Math.min(1, Math.abs(a) / 0.55) ** 0.45;
      cmd.steer = -Math.sign(a) * mag;
      const vf = dot(b.vel, fwdOf(b.q));
      cmd.throttle = 1;
      // far off the nose: brake into the turn; full lock (a brake-turn, spinning round) only for a goal behind
      if (Math.abs(a) > 1.3 && vf > 14) {
        [cmd.throttle, cmd.brake] = [0, 0.7];
        if (Math.abs(a) < 2.2) cmd.steer *= 0.6;
      } else if (Math.abs(a) > 0.7 && vf > 26) cmd.throttle = 0.25;
      if (Math.abs(a) > 1.1 && vf > 10 && vf < 24) cmd.handbrake = true;
      // too fast for the arc to the aim point: brake down to a speed that makes it (a brake-turn helps)
      const vArc = Math.max(5, Math.sqrt(8.5 * arc) * 1.15);
      if (vf > vArc + 1 && Math.abs(a) < 1.9 && w.tick - this.leapTick > 5) {
        cmd.throttle = 0;
        cmd.brake = Math.max(cmd.brake, clamp((vf - vArc) / 8, 0.2, 0.8));
      }
      // over the edge of a deck at a crawl it hangs there
      if (w.tick - this.dropTick < 8 && vf < 7) [cmd.throttle, cmd.brake] = [1, 0];
      if (vf > this.vCap) [cmd.throttle, cmd.brake] = [0, Math.max(cmd.brake, clamp((vf - this.vCap) / 10, 0, 0.6))];
      // a wall inside braking distance (~20 m/s^2 and a margin) dead ahead: scrub speed, the wheel eased so the
      // brake doesn't spin it
      if (vf > 10) {
        const stop = (vf * vf) / 40 + 4;
        if (w.tick - this.aheadTick >= 3)
          [this.ahead, this.aheadTick] = [this.free(w, b, 0, Math.min(stop * 1.5 + 2, 45)), w.tick];
        if (this.ahead < stop) {
          cmd.throttle = 0;
          cmd.brake = Math.max(cmd.brake, clamp((2 * (stop - this.ahead)) / stop, 0.3, 1));
          if (Math.abs(a) < 2) cmd.steer = clamp(cmd.steer, -0.5, 0.5);
        }
      }
      // drifting with the nose on the goal: countersteer out of the slide
      if (b.driftOn && Math.abs(a) < 0.5 && !cmd.brake && !cmd.handbrake) cmd.steer = -Math.sign(b.beta);
    } else cmd.throttle = 0.6;
    this.weapons(w, car, cmd);
    return cmd;
  }

  /**
   * Free distance (m) from the car's outline along a heading `rel` rad off the nose (+ left), up to `max`: three
   * parallel rays at bumper height (the middle and both sides of the car); ramps (gentler than ~37 deg) don't count,
   * a pit does;
   * `discs` (other cars, things it got stuck on) do.
   */
  private free(w: World, b: Car["body"], rel: number, max: number, discs?: Disc[]): number {
    const f = fwdOf(b.q),
      l = leftOf(b.q);
    const c = dm.cos(rel),
      s = dm.sin(rel);
    let dx = f.x * c + l.x * s,
      dz = f.z * c + l.z * s;
    const h = dm.hypot(dx, dz) || 1;
    dx /= h;
    dz /= h;
    // the outline along this heading: the nose / tail or a side
    const ext = this.halfL * Math.abs(c) + this.halfW * Math.abs(s);
    let best = max;
    // a pit (no floor within 12 m) a couple of metres on counts as a wall there (all the way, off the graph)
    const step = Math.min(max, 2.5);
    for (let d = step; d <= (this.direct ? max : step); d += 2.5) {
      const edge = { x: b.pos.x + dx * (ext + d), y: b.pos.y + 0.5, z: b.pos.z + dz * (ext + d) };
      if (w.arena.world.down(edge, 12)) continue;
      best = Math.min(best, d - 1);
      break;
    }
    for (const side of [0, -1, 1, 2]) {
      // (2: the middle again at roof height, for overhangs)
      const y = side === 2 ? b.pos.y + 0.2 : b.pos.y - BUMPER;
      const k = side === 2 ? 0 : (this.halfW + 0.2) * side;
      const o = { x: b.pos.x - dz * k, y, z: b.pos.z + dx * k };
      const hit = w.arena.world.raycast(o, { x: dx, y: 0, z: dz }, ext + max);
      if (hit && hit.normal.y < 0.8) best = Math.min(best, hit.t - ext);
    }
    if (discs)
      for (const o of discs) {
        const px = o.x - b.pos.x,
          pz = o.z - b.pos.z;
        const along = px * dx + pz * dz,
          across = Math.abs(px * -dz + pz * dx);
        if (along > 0 && across < this.halfW + o.r) best = Math.min(best, along - ext - o.r);
      }
    return Math.max(0, best);
  }

  /** Lookahead (every few ticks): the steering offset that takes the nose round something solid between the car
   * and the aim point (`a` rad off the nose, `far` m away); 0 when the way is clear. */
  private avoid(w: World, car: Car, a: number, far: number): number {
    if (w.tick - this.detourTick < 3) return this.detour;
    this.detourTick = w.tick;
    const b = car.body;
    const speed = len(b.vel);
    const need = Math.min(clamp(3 + speed * 0.45, 4, 16), far + 0.5);
    const cars = this.discs(w, car, need + 6, this.goal?.kind === "hunt" ? this.goal.id : -1);
    if (Math.abs(a) > 1.6 || this.free(w, b, a, need, cars) >= need) return (this.detour = 0);
    // the nearest heading either side that is open, the side the car is already turning to first
    const first = this.detour !== 0 ? Math.sign(this.detour) : a !== 0 ? Math.sign(a) : 1;
    let best = 0,
      bestFree = -1;
    for (const off of [0.3, 0.6, 0.9, 1.2, 1.5])
      for (const s of [first, -first]) {
        const fr = this.free(w, b, a + off * s, need, cars);
        if (fr >= need * 0.9) return (this.detour = off * s);
        if (fr > bestFree) [best, bestFree] = [off * s, fr];
      }
    return (this.detour = best);
  }

  /** Round obstacles the collision world doesn't have: other cars within `r` (but `skip`), recent bumps. */
  private discs(w: World, car: Car, r: number, skip = -1): Disc[] {
    const out: Disc[] = [];
    for (const o of w.cars)
      if (o.id !== car.id && o.id !== skip && o.alive && dist(o.body.pos, car.body.pos) < r)
        out.push({ x: o.body.pos.x, z: o.body.pos.z, r: 1.5 });
    for (const d of this.bumps) if (w.time < d.until) out.push(d);
    return out;
  }

  /**
   * Stuck: pick a way out. Scans 12 headings for room (walls, other cars) and scores the five ways out (forward on
   * either lock, reverse with the nose swinging either way, a pivot) by room, by how well they turn the nose to the
   * way on, and back the way it came; each one tried at most once until one works (then the cycle starts over).
   * Repeats escalate: from the third, the goal that keeps getting it stuck is dropped and it slides out forward.
   */
  private unstick(w: World, car: Car): void {
    const b = car.body;
    this.recoveries++;
    if (w.time - this.freedAt < 5) this.strikes++;
    else [this.strikes, this.tried] = [1, 0];
    // (somewhere else: every way is worth a try again)
    if (dist(b.pos, this.stuckP) > 3) this.tried = 0;
    this.stuckP = { ...b.pos };
    this.modeT = w.time;
    this.pressT = 0;
    // off its wheels: right itself first
    if (upOf(b.q).y < 0.5) {
      this.mode = "right";
      return;
    }
    if (this.strikes === 3 && this.goal) {
      // this goal keeps getting it stuck: drop it for a while and think again
      this.banned.set(this.goal.node, w.time + 12);
      this.goal = null;
      this.decide(w, car);
      this.aimTick = -99;
    }
    const tgt = this.aim(w, car);
    const want = tgt ? this.angleTo(car, tgt) : 0;
    const near = this.discs(w, car, 9);
    const room: number[] = [];
    for (let k = 0; k < 12; k++) room.push(this.free(w, b, ((k > 6 ? k - 12 : k) * Math.PI) / 6, 6, near));
    // remember what it ran into (the nearest thing round it) for a few seconds: the lookahead steers round it
    let k0 = 0;
    for (let k = 1; k < 12; k++) if (room[k] < room[k0]) k0 = k;
    if (room[k0] < 1) {
      const rel = ((k0 > 6 ? k0 - 12 : k0) * Math.PI) / 6;
      const f = fwdOf(b.q),
        l = leftOf(b.q);
      const c = dm.cos(rel),
        s = dm.sin(rel);
      const ext = this.halfL * Math.abs(c) + this.halfW * Math.abs(s) + room[k0] + 0.6;
      this.bumps.push({
        x: b.pos.x + (f.x * c + l.x * s) * ext,
        z: b.pos.z + (f.z * c + l.z * s) * ext,
        r: 0.9,
        until: w.time + 8,
      });
      if (this.bumps.length > 4) this.bumps.shift();
    }
    // where it was 1.5 s ago: that way is known to be open
    const crumb = this.crumbs[(this.crumbAt + 1) % this.crumbs.length];
    const back = crumb ? dot(sub(crumb, b.pos), fwdOf(b.q)) < -1 : false;
    const side = want >= 0 ? 1 : -1;
    // [mode, steer, room, nose turns toward (+ left)]
    const ways: [Mode, number, number, number][] = [
      ["fwd", -1, Math.min(room[0], room[1]), 1],
      ["fwd", 1, Math.min(room[0], room[11]), -1],
      ["back", 1, Math.min(room[6], room[7]), 1],
      ["back", -1, Math.min(room[6], room[5]), -1],
      ["turn", -side, Math.min(room[0], room[3], room[6], room[9]) * 2, side],
    ];
    let pick = -1,
      best = -Infinity;
    // (only ways into something are left: the open ones again)
    if (this.strikes < 4 && ways.every(([, , r], i) => r < 0.5 || this.tried & (1 << i))) this.tried = 0;
    ways.forEach(([mode, , r, turn], i) => {
      if (this.tried & (1 << i)) return;
      const toward = Math.abs(want) < 0.3 ? 0.5 : Math.sign(want) === turn ? 1 : 0;
      // (forward is quickest: reverse waits for the car to stop and engage)
      let score =
        Math.min(r, 5) +
        2 * toward +
        (mode === "back" && back ? 1 : 0) +
        (mode === "fwd" && r > 3 ? 1.5 : 0) -
        (mode === "turn" ? 1 : 0);
      if (r < 0.3) score -= 4;
      score += this.rng.next() * (this.strikes >= 4 ? 4 : 0.2);
      if (score > best) [best, pick] = [score, i];
    });
    if (pick < 0) {
      this.tried = 0;
      pick = this.rng.int(4);
    }
    this.tried |= 1 << pick;
    this.why = `${this.strikes}:${pick} ` + ways.map(([, , r], i) => `${i}=${r.toFixed(1)}`).join(" ");
    const [mode, steer] = ways[pick];
    this.mode = mode;
    this.plan = { steer, want, hand: mode === "fwd" && this.strikes >= 3 };
  }

  /** One tick of the current recovery; back to "drive" when clear. */
  private recover(w: World, car: Car, cmd: Command): void {
    const b = car.body;
    const t = w.time - this.modeT;
    const moved = dist(b.pos, this.stuckP);
    const speed = len(b.vel);
    const tgt = this.aim(w, car);
    const want = tgt ? this.angleTo(car, tgt) : this.plan.want;
    const done = (next: Mode = "drive") => {
      this.mode = next;
      this.modeT = w.time;
      if (next === "drive") {
        // (a moment's grace: out of reverse the car comes back past where it stopped)
        this.freedAt = w.time;
        this.anchor = { ...b.pos };
        this.anchorT = w.time + 0.5;
      }
    };
    // this way out goes nowhere: the next one
    const failed = () => {
      done();
      this.freedAt = w.time;
      this.unstick(w, car);
    };
    switch (this.mode) {
      case "right": {
        // on its side / roof: the sonic rights it; otherwise rock it (throttle, then brake, the wheel each way)
        const up = upOf(b.q).y;
        if (up > 0.7 && wheelsDown(b) >= 3) return done();
        if (car.weapon === "sonic" && up < w.T.weapons.sonic.rightBelow && w.mods.canFire(car)) cmd.fire = true;
        const phase = Math.floor(t / 0.45) % 2;
        cmd.throttle = phase ? 0 : 1;
        cmd.brake = phase ? 1 : 0;
        cmd.steer = phase ? -1 : 1;
        if (t > 6) done();
        return;
      }
      case "fwd": {
        cmd.throttle = 1;
        cmd.steer = this.plan.steer;
        cmd.handbrake = this.plan.hand && t > 0.2;
        if (moved > 4 || (moved > 2.5 && Math.abs(want) < 0.4 && this.free(w, b, 0, 6, this.discs(w, car, 12)) > 5))
          return done();
        if ((t > 0.35 && moved < 0.3) || (t > 0.6 && speed < 0.8) || t > 1.5) return failed();
        return;
      }
      case "back": {
        cmd.brake = 1;
        // the wheel straight until reverse engages (brake + lock at a stop pivots)
        cmd.steer = b.reversing ? this.plan.steer : 0;
        // until clear: the way on is near the nose and open, or far enough back
        const clear = moved > 1.8 && Math.abs(want) < 1.2 && this.free(w, b, want, 6, this.discs(w, car, 12)) > 5;
        // (then round on the spot until the nose is on it: the same arc again would end in the same corner)
        if (clear || moved > 7 || (t > 2.4 && moved > 2.5)) return done(Math.abs(want) > 0.4 ? "turn" : "drive");
        if ((t > 1 && b.reversing && speed < 0.5) || (t > 0.9 && moved < 0.4) || t > 2.4) return failed();
        return;
      }
      case "turn": {
        // brake-turn on the spot toward the way on: let go of the brake a moment (ends reverse), then brake + lock
        if (t < 0.05) return;
        if (Math.abs(want) < 0.35 || t > 1.4) return done();
        if (t > 0.5 && Math.abs(b.w.y) < 0.25) return failed();
        cmd.brake = 1;
        cmd.steer = -Math.sign(want || this.plan.want || 1);
        return;
      }
    }
  }

  /** Signed angle (radians, + = to the left) from the car's nose to p, in the ground plane. */
  private angleTo(car: Car, p: V3): number {
    const d = sub(p, car.body.pos);
    return dm.atan2(dot(d, leftOf(car.body.q)), dot(d, fwdOf(car.body.q)));
  }

  private decide(w: World, car: Car): void {
    const nav = this.nav;
    const here = nav.nearest(car.body.pos, 2.5, 2);
    for (const [k, until] of this.banned) if (w.time > until) this.banned.delete(k);
    const M = w.match;
    const sense = w.live.ghosts ? w.T.modes.ghostSense : 0;
    let enemies = w.cars.filter(
      (o) => o.alive && w.enemies(car, o) && (!w.invisible(o) || dist(o.body.pos, car.body.pos) < sense),
    );
    if (w.slideComes()) enemies = enemies.filter((o) => !inSlide(w.spec.arena.slide!, o.body.pos.x, o.body.pos.z, 6));
    // the mode picks the prey: IT (Tag), the Juggernaut
    const prey = M.it >= 0 && M.it !== car.id ? M.it : M.jugg >= 0 && M.jugg !== car.id ? M.jugg : -1;
    if (prey >= 0 && w.cars[prey].alive) enemies = [w.cars[prey]];
    // the enemy to go for: close, hurt, the one already being fought; not the one just left, one in its respawn
    // shield, or one that others are all over
    const nearest = enemies
      .map((o) => {
        const d = dist(o.body.pos, car.body.pos) + Math.abs(o.body.pos.y - car.body.pos.y) * 2;
        let k = 0.7 + (0.3 * o.hp) / o.T.car.hp;
        if (this.goal?.kind === "hunt" && this.goal.id === o.id) k *= 0.65;
        if (o.id === this.shun && w.time < this.shunUntil) k *= 3;
        if (w.time < o.safeUntil) k *= 1.6;
        // (one with the sonic is best left to others, unless it can be had from afar)
        if (o.weapon === "sonic" && d < 30 && this.skill > 0.5) k *= 1.5;
        for (const c of w.cars) if (c !== car && c !== o && c.alive && dist(c.body.pos, o.body.pos) < 14) k *= 1.4;
        return { o, d, k: (d + 8) * k };
      })
      .sort((a, b) => a.k - b.k)[0];
    const pathTo = (node: number) => {
      const f = here >= 0 && node >= 0 ? nav.fieldBudgeted(node, w.tick) : null;
      return f ? f[here] : Infinity;
    };
    let best: Goal | null = null,
      bestScore = Infinity;
    const consider = (g: Goal, score: number) => {
      if (this.banned.has(g.node) || !isFinite(score) || score >= bestScore) return;
      best = g;
      bestScore = score;
    };
    // (and nowhere the avalanche is about to come down)
    const D = w.slideComes() ? w.spec.arena.slide! : null;
    const due = (p: V3) => !!D && inSlide(D, p.x, p.z, 6) && p.y < 9;
    const inRing = (p: V3) => (!M.ring || dm.hypot(p.x, p.z) < M.ring.r - 6) && !due(p);
    if (due(car.body.pos)) {
      let node = -1,
        bestD = Infinity;
      for (const n of this.wayOut) {
        const q = nav.pos(n),
          b = car.body;
        // (the nearest, and rather ahead than behind)
        const d = dist(q, b.pos) + 12 * Math.abs(this.angleTo(car, q));
        if (d < bestD) [node, bestD] = [n, d];
      }
      if (node >= 0) consider({ kind: "high", node, id: -1 }, -2e4);
    }
    // rules first: run from IT's chasers / the bomb, get off the floor before the lava, back inside the ring
    const threat = this.threat(w, car);
    if (threat) {
      let far: { node: number; d: number } | null = null;
      for (const s of this.spots) {
        const d = dist(s.p, threat.body.pos) - dist(s.p, car.body.pos) * 0.5;
        if (inRing(s.p) && (!far || d > far.d)) far = { node: s.node, d };
      }
      if (far) consider({ kind: "flee", node: far.node, id: threat.id }, -1);
    }
    const L = M.lava;
    if (L && L.phase !== "calm" && car.body.pos.y < L.top + 1.6) {
      for (const s of this.spots)
        if (s.p.y > L.top + 2.2 && inRing(s.p)) consider({ kind: "high", node: s.node, id: -1 }, pathTo(s.node) - 1e4);
    }
    if (!inRing(car.body.pos)) {
      for (const s of this.spots)
        if (inRing(s.p)) consider({ kind: "roam", node: s.node, id: -1 }, dm.hypot(s.p.x, s.p.z) - 1e4);
    }
    const H = M.hill;
    if (H && dm.hypot(car.body.pos.x - H.pos.x, car.body.pos.z - H.pos.z) > H.r * 0.6) {
      const node = nav.nearest(H.pos, 1.6, 2);
      if (node >= 0) consider({ kind: "hill", node, id: -1 }, pathTo(node) * 0.35);
    }
    const hurt = car.hp / car.T.car.hp;
    // broke off a fight: away from that enemy, unless something better is near
    const left = this.shun >= 0 ? w.cars[this.shun] : null;
    if (left?.alive && w.time < this.awayUntil && dist(left.body.pos, car.body.pos) < this.exitDist) {
      const same = this.goal?.kind === "away" ? this.goal.node : -1;
      let node = -1,
        bestK = Infinity;
      for (const s of this.spots) {
        const d = dist(s.p, car.body.pos);
        if (d < 14 || !inRing(s.p)) continue;
        const k =
          Math.abs(d - 45) * 0.5 +
          Math.abs(this.angleTo(car, s.p)) * 14 -
          Math.min(60, dist(s.p, left.body.pos)) * 0.6 -
          (s.node === same ? 25 : 0);
        if (k < bestK) [node, bestK] = [s.node, k];
      }
      if (node >= 0) consider({ kind: "away", node, id: left.id }, 45);
    }
    // pickups: any with the pea shooter; armed (swap on): a better weapon, or the same one when low (a reload)
    const armed = car.weapon !== "pea";
    if (!armed || w.live.pickupSwap) {
      const full = w.T.weapons[car.weapon].ammo;
      const low = car.ammo > 0 && car.ammo <= full / 2;
      for (const pk of w.pickups) {
        if (pk.holder >= 0 || pk.spent === this.id || w.time < pk.readyAt || !inRing(pk.pos)) continue;
        let want = WANT[pk.kind] * this.taste[pk.id % 9];
        if (armed) {
          const gain = pk.kind === car.weapon ? (low ? 0.6 : 0) : WANT[pk.kind] - WANT[car.weapon];
          if (gain < 0.25) continue;
          want = gain;
        }
        const lip = this.lipTo(pk.pos);
        const node = lip >= 0 ? lip : nav.nearest(pk.pos, 1.6, 1);
        consider({ kind: "pickup", node, id: pk.id, ...(lip >= 0 ? { over: pk.pos } : {}) }, pathTo(node) / want);
      }
    }
    // (FRENZY: another one can be up while it still has its own)
    const has = (k: "shield" | "invis") => w.time < (k === "shield" ? car.shieldUntil : car.invisUntil);
    for (const pw of w.powers) {
      if (w.time < pw.readyAt || !inRing(w.powerPos(pw))) continue;
      const at = w.powerPos(pw);
      const lip = this.lipTo(at);
      const node = lip >= 0 ? lip : nav.nearest(at, 1.6, 1);
      const want =
        pw.kind === "repair"
          ? hurt < 0.35
            ? 9
            : hurt < 0.55
              ? 5
              : hurt < 0.8
                ? 0.8
                : 0
          : has(pw.kind)
            ? 0
            : WANT_POWER[pw.kind];
      const runs = want > 0 ? this.runs.filter((r) => dist(r.item, at) < 1) : [];
      for (const r of runs)
        consider(
          { kind: "power", node: r.node, id: pw.id, over: at, run: r.ahead },
          (w.tick - this.runTick < 30 && this.goal?.node === r.node ? 0 : pathTo(r.node) + r.len * 0.6) / want,
        );
      if (want > 0 && !runs.length)
        consider({ kind: "power", node, id: pw.id, ...(lip >= 0 ? { over: at } : {}) }, pathTo(node) / want);
    }
    // hunt: the nearest enemy (armed bots go for it sooner)
    if (nearest) {
      // goal snapped to a 6 m lattice so the fields are shared between bots and ticks
      const ep = nearest.o.body.pos;
      const snap = { x: Math.round(ep.x / 6) * 6, y: ep.y, z: Math.round(ep.z / 6) * 6 };
      let node = nav.nearest(snap, 3, 1);
      if (node < 0) node = nav.nearest(ep, 3, 3);
      // a far one: keep to the way it chose for a moment (its prey changing floors turned it round every half second)
      if (this.goal?.kind === "hunt" && this.goal.id === nearest.o.id && nearest.d > 28 && w.time < this.routeUntil)
        node = this.goal.node;
      else this.routeUntil = w.time + 1.6 + this.rng.next();
      const ram = car.weapon === "ram" || w.live.ramAll;
      const chase = prey >= 0 || M.bomb?.car === car.id;
      // (Gun Game: there is nothing better to go and fetch, whatever it holds)
      const poor = w.match.gun ? 0.55 : car.weapon === "pea" ? 2.2 : car.weapon === "mine" ? 3 : 0.55;
      const eager = chase ? 0.2 : ram ? 0.4 : poor;
      // no field yet (one new field a tick across all bots): straight-line guess, steered directly
      const d = node >= 0 ? pathTo(node) : Infinity;
      const shy = nearest.o.id === this.shun && w.time < this.shunUntil && !chase ? 3 : 1;
      if (shy === 1 || w.time > this.awayUntil || (best as Goal | null) === null)
        consider({ kind: "hunt", node, id: nearest.o.id }, (isFinite(d) ? d : nearest.d * 1.6) * eager * shy);
    }
    if (!best) {
      const [x, y, z] = w.spec.arena.spawns[this.rng.int(w.spec.arena.spawns.length)].p;
      best = { kind: "roam", node: nav.nearest({ x, y, z }), id: -1 };
    }
    if (this.crossing >= 0 && this.goal && w.time < this.crossUntil) return;
    const g = best as Goal;
    if (!this.goal || this.goal.node !== g.node || this.goal.kind !== g.kind) {
      this.goal = g;
      this.bestField = Infinity;
      this.progressAt = w.time;
    }
    // no progress toward a fixed goal for a while: give up on it
    const f = pathTo(this.goal.node);
    if (f < this.bestField - 2) {
      this.bestField = f;
      this.progressAt = w.time;
    } else if (
      this.goal.kind !== "hunt" &&
      this.goal.kind !== "flee" &&
      this.goal.kind !== "away" &&
      w.time - this.progressAt > 6
    ) {
      this.banned.set(this.goal.node, w.time + 15);
      this.gaveUp++;
      this.goal = null;
    }
  }

  private lipCache = new Map<number, number>();
  /** The lip to jump off for an item hung in a jump line (nav.through), -1 for one on a floor. */
  private lipTo(p: V3): number {
    const key = p.x * 1e6 + p.y * 1e3 + p.z;
    let n = this.lipCache.get(key);
    if (n === undefined) this.lipCache.set(key, (n = this.nav.through(p)));
    return n;
  }

  /** The car to keep away from: as IT, the nearest chaser; without the bomb, a bomb carrier close by. */
  private threat(w: World, car: Car): Car | null {
    const M = w.match;
    const near = (o: Car, r: number) => o.alive && dist(o.body.pos, car.body.pos) < r;
    if (M.it === car.id) {
      const chasers = w.cars.filter((o) => o.id !== car.id && near(o, 60));
      return chasers.sort((a, b) => dist(a.body.pos, car.body.pos) - dist(b.body.pos, car.body.pos))[0] ?? null;
    }
    const B = M.bomb;
    if (B && B.car !== car.id && w.enemies(car, w.cars[B.car]) && near(w.cars[B.car], 30)) return w.cars[B.car];
    return this.blaster(w, car);
  }

  /** Who has the sonic and is about to be right beside this car, or threw it just now and has another blast for it: out
   * of his reach first. */
  private blaster(w: World, car: Car): Car | null {
    if (this.skill > 0.5 && car.weapon !== "sonic" && w.time >= car.shieldUntil)
      for (const o of w.cars) {
        if (!o.alive || o.weapon !== "sonic" || !w.enemies(o, car) || w.invisible(o)) continue;
        const r = sub(o.body.pos, car.body.pos),
          d = len(r);
        if (d < 14 && dot(sub(o.body.vel, car.body.vel), r) < -4 * d) return o;
      }
    if (car.lastHitWith !== "sonic" || w.time - car.lastHitAt > 2.5) return null;
    const o = w.cars[car.lastHitBy];
    const far = w.T.weapons.sonic.radius * 1.3 * (w.cars[car.lastHitBy]?.T.car.size ?? 1);
    return o?.alive && o.weapon === "sonic" && dist(o.body.pos, car.body.pos) < far ? o : null;
  }

  private aimAt: V3 | null = null;
  private aimTick = -99;
  /** Steering at an enemy in sight, off the drive graph: it has to look for pits itself. */
  private direct = false;
  /** aimPoint, refreshed every few ticks (its sight checks are the bot's main cost). */
  private aim(w: World, car: Car): V3 | null {
    if (w.tick - this.aimTick >= 4 || !this.aimAt) {
      this.aimAt = this.aimPoint(w, car);
      this.aimTick = w.tick;
    }
    return this.aimAt;
  }

  /** On the way up a boost ramp, or over a track by its kicker: where to steer; null: not from here, not now. */
  private takeRamp(w: World, car: Car, r: number): V3 | null {
    const b = car.body;
    const R = this.nav.ramps[r];
    const s = (b.pos.x - R.foot.x) * R.dir.x + (b.pos.z - R.foot.z) * R.dir.z;
    const lat = (b.pos.x - R.foot.x) * R.dir.z - (b.pos.z - R.foot.z) * R.dir.x;
    // (beside the wedge or past its foot off the strip: not on its way; the ordinary aim brings it round. A jump over a
    // track is as wide as three cars)
    const wide = R.speed ? 2 : 0;
    if (s > -3 && Math.abs(lat) > 1.5 + wide) return null;
    const f = fwdOf(b.q);
    const facing = f.x * R.dir.x + f.z * R.dir.z;
    // a jump over a track: with the speed for it by the lip, and no train there before it is across; else another plan
    const up = R.speed ? dm.hypot(R.lip.x - R.foot.x, R.lip.z - R.foot.z) : 0;
    const pace = R.speed ? dot(b.vel, R.dir) : 0;
    const fast = !R.speed || pace * pace + 23 * Math.max(0, up - s) > R.speed * R.speed;
    if (R.speed) {
      const land = this.nav.pos(R.land);
      const busy = s > -20 && w.trackBusy(R.foot, land, 1.3 + Math.max(0, up - s) / Math.max(9, pace));
      if (busy && (this.rampGo !== r || pace * pace < 40 * (up - s))) {
        this.rampGo = this.crossing = -1;
        if (this.goal) this.banned.set(this.goal.node, w.time + 5);
        this.decideAt = 0;
        return null;
      }
      if (this.crossing !== r) [this.crossing, this.crossUntil] = [r, w.time + 5];
    }
    const lined = fast && Math.abs(lat) < (R.speed ? 2 : 1) + 0.3 * Math.max(0, -s) && facing > (R.speed ? 0.9 : 0.8);
    // (committed while it stays in the funnel: a knock that puts it beside the wedge calls it off)
    if (this.rampGo === r && Math.abs(lat) > 1.5 + wide + 0.3 * Math.max(0, -s)) this.rampGo = -1;
    if (lined || this.rampGo === r) {
      if (lined && s > -14) this.rampGo = r;
      if (R.speed && this.rampGo === r) this.runTick = this.leapTick = w.tick;
      const on = clamp(s + Math.max(7, len(b.vel) * 0.4), -6, 16);
      return { x: R.foot.x + R.dir.x * on, y: R.foot.y, z: R.foot.z + R.dir.z * on };
    }
    // (at the staging point: turn in toward the foot. A jump over a track takes less room: from 10 m behind it any car
    // has the speed at the lip)
    const back = R.speed ? (s < -6 && Math.abs(lat) < 5 ? 0 : 11) : s < -10 && Math.abs(lat) < 6 ? 0 : 16;
    return { x: R.foot.x - R.dir.x * back, y: R.foot.y, z: R.foot.z - R.dir.z * back };
  }

  /** Where to steer: the enemy itself when it's close and in sight, else a few nodes down the goal's field. */
  private aimPoint(w: World, car: Car): V3 | null {
    this.direct = false;
    const g = this.goal;
    if (!g) return null;
    const b = car.body;
    const nav = this.nav;
    const feet = { x: b.pos.x, y: b.pos.y - 0.9, z: b.pos.z };
    // (on its way over a track: that first)
    if (this.crossing >= 0) {
      const to = w.time < this.crossUntil ? this.takeRamp(w, car, this.crossing) : null;
      if (to) return to;
      this.crossing = -1;
    }
    const H = w.match.hill;
    if (g.kind === "hill" && H && dm.hypot(b.pos.x - H.pos.x, b.pos.z - H.pos.z) < H.r * 1.5) {
      // in the zone: circle its centre
      const a = w.time * 0.6 + this.id * 1.7;
      return { x: H.pos.x + dm.cos(a) * H.r * 0.4, y: H.pos.y, z: H.pos.z + dm.sin(a) * H.r * 0.4 };
    }
    if (g.kind === "hunt") {
      const o = w.cars[g.id];
      if (o?.alive && dist(o.body.pos, b.pos) < 55 && Math.abs(o.body.pos.y - b.pos.y) < 4) {
        if (nav.drivable(feet, { x: o.body.pos.x, y: o.body.pos.y - 0.9, z: o.body.pos.z }, 0.8, 0.5, HALF_W)) {
          this.direct = true;
          const p = this.fight(w, car, o);
          if (p) return nav.drivable(feet, { x: p.x, y: p.y - 0.9, z: p.z }) ? p : { ...o.body.pos };
        }
      }
    }
    if (g.over && g.run) {
      // on the line of a run-up (or at its start): along it, flat out
      const l = norm2({ x: g.over.x - nav.x[g.node], y: 0, z: g.over.z - nav.z[g.node] });
      const px = b.pos.x - nav.x[g.node],
        pz = b.pos.z - nav.z[g.node];
      const s = px * l.x + pz * l.z,
        lat = Math.abs(px * l.z - pz * l.x),
        all = dm.hypot(g.over.x - nav.x[g.node], g.over.z - nav.z[g.node]);
      const f = fwdOf(b.q);
      if (s > -9 && s < all && lat < (w.tick - this.runTick < 30 ? 8 : 5) && (s < 16 || f.x * l.x + f.z * l.z > 0.7)) {
        this.runTick = this.leapTick = w.tick;
        this.progressAt = w.time;
        return { x: nav.x[g.node] + l.x * (s + g.run), y: b.pos.y, z: nav.z[g.node] + l.z * (s + g.run) };
      }
    } else if (g.over && Math.abs(feet.y - nav.y[g.node]) < 2.5) {
      // on the run-up: hold the line through the item, off the lip and across
      const dx = g.over.x - nav.x[g.node],
        dz = g.over.z - nav.z[g.node],
        l = dm.hypot(dx, dz) || 1;
      const on = ((g.over.x - b.pos.x) * dx + (g.over.z - b.pos.z) * dz) / l,
        off = Math.abs((g.over.x - b.pos.x) * dz - (g.over.z - b.pos.z) * dx) / l;
      if (on > 0 && on < 36 && off < 5) {
        const k = Math.min(on, 12) / l;
        return { x: g.over.x - dx * (on / l - k), y: g.over.y, z: g.over.z - dz * (on / l - k) };
      }
    }
    let n = nav.nearest(b.pos, 2.5, 2);
    if (n < 0 || g.node < 0) return nav.pos(g.node >= 0 ? g.node : 0);
    const f = nav.fieldBudgeted(g.node, w.tick);
    this.reachable = !f || isFinite(f[n]);
    if (!f || !isFinite(f[n])) {
      this.direct = true;
      const o = g.kind === "hunt" ? w.cars[g.id] : null;
      return o?.alive ? o.body.pos : nav.pos(g.node);
    }
    const ahead = clamp(Math.round(len(b.vel) / 4), 2, 7);
    let aim = nav.pos(n);
    let brink = false;
    // (never a short cut through the ooze; one that is in it already takes the straight way out)
    const clean = !nav.oozes(feet, feet);
    for (let k = 0; k < ahead; k++) {
      const nx = nav.next(n, f);
      if (nx < 0) break;
      // the way on is a boost ramp's launch: line up on its axis. Inside a funnel behind the foot and pointing along
      // the arrows: a point a few metres on along the axis (the strip sets the speed). Else: round to a point 16 m
      // behind the foot first (crossing the strip sideways just drove past it)
      const r = nav.rampOf[n];
      if (r >= 0 && nx === nav.ramps[r].land) {
        const to = this.takeRamp(w, car, r);
        if (to) return to;
        break;
      }
      this.rampGo = -1;
      const leap = nav.leaps.get(n)?.find((l) => l.to === nx);
      if (leap) {
        // a jump over a pit: with the run-up for it and the nose on the line, flat out; else another plan
        const l = norm2({ x: nav.x[nx] - nav.x[n], y: 0, z: nav.z[nx] - nav.z[n] });
        const s = Math.max(0, (nav.x[n] - b.pos.x) * l.x + (nav.z[n] - b.pos.z) * l.z);
        const v = dot(b.vel, l);
        if (v * v + 20 * s > leap.v * leap.v && dot(fwdOf(b.q), l) > 0.93) {
          this.leapTick = w.tick;
          return { x: nav.x[n] + l.x * 14, y: nav.y[n], z: nav.z[n] + l.z * 14 };
        }
        if (s < 7) {
          this.banned.set(g.node, w.time + 6);
          this.decideAt = 0;
        }
        break;
      }
      if (nav.y[nx] < nav.y[n] - 2) {
        // off a deck: square over the edge and on, not along it with two wheels hanging
        this.dropTick = w.tick;
        const l = norm2({ x: nav.x[nx] - nav.x[n], y: 0, z: nav.z[nx] - nav.z[n] });
        if (k > 1) break;
        return { x: nav.x[n] + l.x * 7, y: nav.y[n], z: nav.z[n] + l.z * 7 };
      }
      const p = nav.pos(nx);
      const far = dm.hypot(p.x - nav.x[n], p.z - nav.z[n]) > nav.cell * 1.6;
      brink ||= (nav.flags[nx] & 12) > 0;
      if (k > 0 && !nav.drivable(feet, p, 0.8, 0.5, HALF_W)) break;
      if (k > 0 && clean && nav.oozes(feet, p)) break;
      if (k > 0 && brink && !far && !nav.sides(feet, p, HALF_W + 0.5)) break;
      aim = p;
      n = nx;
      if (far) break;
    }
    if (n === g.node && g.kind === "hunt") {
      const o = w.cars[g.id];
      this.direct = true;
      if (o?.alive) return o.body.pos;
    }
    return aim;
  }

  /** In a fight right now (the enemy in sight and close, looked at within the last few ticks). */
  private fighting(w: World): boolean {
    return this.goal?.kind === "hunt" && w.tick - this.fightTick < 5;
  }

  /**
   * Which of two cars presses the attack when neither can win the turn; the other breaks off. Both drivers work it out
   * from the World alone and get opposite answers: health and weapon, tipped by a coin that is tossed again every 5 s.
   */
  private commits(w: World, car: Car, o: Car): boolean {
    const power = (c: Car) => c.hp / c.T.car.hp + WANT[c.weapon] * 0.5;
    const [i, j] = car.id < o.id ? [car.id, o.id] : [o.id, car.id];
    let h = Math.imul((w.spec.seed ^ (i * 31 + j * 7) ^ (Math.floor(w.time / 5) * 0x9e37)) >>> 0, 0x85ebca6b) >>> 0;
    h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
    const coin = (h / 2 ** 32 - 0.5) * 1.2 * (car.id === i ? 1 : -1);
    return power(car) - power(o) + coin > 0;
  }

  private setTac(w: World, t: Tac): void {
    this.tac = t;
    this.tacAt = w.time;
    this.wind = 0;
  }

  /** Leave this enemy alone for a while: run for something useful, or just away, then come back at it. */
  private breakOff(w: World, car: Car, o: Car): void {
    this.shun = o.id;
    this.awayUntil = w.time + 1.3 + this.rng.next() * 1.3;
    this.shunUntil = this.awayUntil + 2;
    this.setTac(w, "run");
    this.goal = null;
    this.decide(w, car);
  }

  /**
   * An enemy in sight close by: attack runs, not a turning match. Two cars that both steer at each other settle into a
   * circle neither can get out of (their turning circle is as wide as the gap between them), so a turn that isn't won
   * within `turnLimit` ends: one of the two (`commits`) brake-turns on the spot to face the other, the other one breaks
   * off and comes back from further out. Returns where to steer (null: broke off, ask again).
   */
  private fight(w: World, car: Car, o: Car): V3 | null {
    const b = car.body;
    if (o.id !== this.foe || w.tick - this.fightTick > 60) {
      this.foe = o.id;
      this.setTac(w, "run");
    }
    this.fightTick = w.tick;
    const p = this.nose(w, car, o);
    const d = dist(o.body.pos, b.pos);
    const a = this.angleTo(car, o.body.pos);
    const off = Math.abs(a);
    const t = w.time - this.tacAt;
    // rams, the bomb and Tag want the contact itself
    const beside = car.weapon === "sonic" && this.skill > 0.5 && car.hp > 0.5 * car.T.car.hp;
    const contact = beside || car.weapon === "ram" || w.live.ramAll || w.match.bomb?.car === car.id || w.match.it >= 0;
    if (this.tac === "past") {
      if (off > 1.4 || t > 1.4) return this.turnOrLeave(w, car, o, p);
      const u = norm2(sub(o.body.pos, b.pos));
      return {
        x: o.body.pos.x + u.x * 10 - u.z * -4 * this.passSide,
        y: o.body.pos.y,
        z: o.body.pos.z + u.z * 10 + u.x * -4 * this.passSide,
      };
    }
    if (this.tac !== "run") return p;
    if (Math.abs(this.wind) > this.turnLimit || (off > 1.8 && d < 22)) return this.turnOrLeave(w, car, o, p);
    if (contact) return p;
    const f = fwdOf(b.q);
    const v = dot(b.vel, f),
      ov = dot(o.body.vel, f);
    if (off < 0.7 && ov > 6 && d < 16) {
      // on its tail: sit there and shoot
      this.vCap = Math.max(8, ov + (d - 9) * 1.2);
      return p;
    }
    if (d < 9 && off < 0.7) {
      if (len(o.body.vel) < 7 && v < 12 && this.free(w, b, Math.PI, 7, this.discs(w, car, 12)) > 5)
        this.setTac(w, "back");
      else {
        // (by default the enemy passes on the left, so two drivers meeting head-on swerve apart)
        this.passSide = Math.abs(a) > 0.25 ? Math.sign(a) : this.side;
        this.setTac(w, "past");
      }
    }
    // chasing for long without a shot: something else for a while
    if (t > 7 && w.time - this.firedAt > 4) {
      this.breakOff(w, car, o);
      return null;
    }
    return p;
  }

  /** Four seconds within 7 m of one spot: this isn't getting anywhere, do something else for a while. */
  private dither(w: World, car: Car): void {
    this.spotT = w.time;
    const g = this.goal!;
    if (g.kind === "hill" || g.kind === "flee" || w.match.bomb?.car === car.id || w.match.it >= 0) return;
    if (g.kind === "hunt") return this.breakOff(w, car, w.cars[g.id]);
    this.banned.set(g.node, w.time + 10);
    this.goal = null;
    this.decide(w, car);
    this.aimTick = -99;
  }

  /** The enemy is behind, or going round with us: face it with a brake-turn, or leave. */
  private turnOrLeave(w: World, car: Car, o: Car, p: V3): V3 | null {
    const b = car.body;
    const v = len(b.vel);
    // (Gun Game's mine rung: never turn to face it, let it give chase over the mines)
    const lure = !!w.match.gun && car.weapon === "mine";
    if (
      !lure &&
      this.commits(w, car, o) &&
      wheelsDown(b) >= 3 &&
      !this.edge &&
      this.free(w, b, 0, 14) > Math.min(12, (v * v) / 45 + 1.5)
    ) {
      this.setTac(w, "spin");
      return p;
    }
    this.breakOff(w, car, o);
    return null;
  }

  /** Where to point the nose to hit `o` with what the car holds (EASY's wheel shakes). */
  private nose(w: World, car: Car, o: Car): V3 {
    const b = car.body;
    const v = dot(b.vel, fwdOf(b.q));
    const p = leadPoint(b.pos, o, roundSpeed(w, car.weapon, v) || Math.max(20, v + 10));
    if (w.time > this.shakeAt) {
      this.shakeAt = w.time + 0.35 + this.rng.next() * 0.4;
      this.shake = (this.rng.next() * 2 - 1) * 0.16 * Math.max(0, 0.95 - this.skill);
      this.lapse = this.rng.next() < 0.75 * Math.max(0, 0.75 - this.skill);
    }
    const d = dist(p, b.pos);
    return { x: p.x + (p.z - b.pos.z) * this.shake, y: p.y, z: p.z - (p.x - b.pos.x) * this.shake * (d > 0 ? 1 : 0) };
  }

  /** One tick of a brake-turn or of backing off; false: ordinary driving. */
  private manoeuvre(w: World, car: Car, cmd: Command): boolean {
    if (this.tac !== "spin" && this.tac !== "back") return false;
    const b = car.body;
    const o = w.cars[this.foe];
    const t = w.time - this.tacAt;
    if (!o.alive) return (this.setTac(w, "run"), false);
    const a = this.angleTo(car, this.nose(w, car, o));
    if (this.tac === "spin") {
      if (Math.abs(a) < 0.25 || t > 2.2 || (t > 1 && Math.abs(b.w.y) < 0.25)) return (this.setTac(w, "run"), false);
      cmd.brake = 1;
      cmd.steer = -Math.sign(a);
      return true;
    }
    const d = dist(o.body.pos, b.pos);
    if (d > 14 || t > 1.8 || (t > 0.3 && this.free(w, b, Math.PI, 3) < 1.5) || Math.abs(a) > 1.2)
      return (this.setTac(w, "run"), false);
    cmd.brake = 1;
    // (reversing, the wheel works the other way round; before reverse engages a hard lock would pivot)
    cmd.steer = clamp(a * 2, -1, 1) * (b.reversing ? 1 : -0.25);
    return true;
  }

  private weapons(w: World, car: Car, cmd: Command): void {
    const sense = w.live.ghosts ? w.T.modes.ghostSense : 0;
    let want = w.mods.canFire(car) && !!shotAt(w, car, this.skill, sense);
    if (!want && car.weapon === "mine" && w.mods.canFire(car)) want = mineSpot(w, car);
    // reaction time: a target has to stay in the sights for a moment (less for one it was just shooting at)
    if (want) this.aimedAt = w.time;
    this.seenT = want ? this.seenT + w.dt : 0;
    // (one plasma bolt or rocket wrecks a car: they take a steadier aim, but on HARD; the rocket less, it homes, and
    // least when it never runs out)
    const plasma = car.weapon === "plasma",
      rocket = car.weapon === "rocket" && car.ammo > 0;
    const react = (0.42 - this.skill * 0.42) * (plasma ? (w.match.gun ? 1.5 : 3.5) : rocket ? 2 : 1);
    const warm = w.time - this.firedAt < 1.5 && !plasma && !rocket ? 0.4 : 1;
    cmd.fire = want && !this.lapse && this.seenT > react * warm;
    if (cmd.fire) this.firedAt = w.time;
  }
}

/** Unit vector in the ground plane. */
function norm2(d: V3): V3 {
  const l = dm.hypot(d.x, d.z) || 1;
  return { x: d.x / l, y: 0, z: d.z / l };
}

/**
 * The game's autopilot hook (src/app/game.ts `autopilot`): cars `from` and up are CPU drivers, the rest return null
 * (their pads drive). Survives new matches (bots are made per World, lazily).
 */
export function botAutopilot(from: number, skill = 0.7): (world: World, car: number) => Command | null {
  const per = new WeakMap<World, Bot[]>();
  return (world, car) => {
    if (car < from) return null;
    let bots = per.get(world);
    if (!bots) per.set(world, (bots = []));
    return (bots[car] ??= new Bot(car, world, world.spec.seed, skill)).command(world);
  };
}

/** Nodes a few metres outside where the avalanche comes: past its sides and its end. */
function exits(w: World, nav: NavGrid): number[] {
  const D = w.spec.arena.slide!;
  const at: [number, number][] = [];
  for (const s of [-1, 1]) for (let z = D.z0 - 14; z > D.z1; z -= 12) at.push([s * (D.half + 13), z]);
  for (let x = -D.half; x <= D.half; x += 11) at.push([x, slideEnd(D, x) - 13]);
  return at
    .map(([x, z]) => nav.nearest({ x, y: 9, z }, 1.6, 1))
    .filter((n, i, l) => n >= 0 && l.indexOf(n) === i && !inSlide(D, nav.x[n], nav.z[n], 7));
}

/** Bots for the cars with these ids. */
export function makeBots(world: World, ids: number[], seed = world.spec.seed): Bot[] {
  return ids.map((id) => new Bot(id, world, seed));
}
