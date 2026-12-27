// CPU drivers: fill seats (?bots=N, off by default) and playtest arenas (tools/soak.ts). A bot reads the World and
// returns a Command, like a pad would; deterministic (its own seeded RNG). Each one:
//   goals    no weapon -> the best reachable pickup (value / path length); armed (with PICKUP SWAP) -> a better
//            weapon close by, or the same one to reload when low; hurt -> the repair; a power-up nearby;
//            otherwise hunt an enemy (path on the nav grid, src/sim/nav.ts; direct pursuit once in sight)
//   driving  follows the goal's distance field a few nodes ahead (as far as it can see with a car's width), brakes /
//            slides for tight turns (and down to a speed that makes the arc to the aim point), flat out onto launch
//            edges; lookahead rays at bumper height steer round walls, rails, pits, other cars and whatever it hit
//            lately, and brake for a wall inside stopping distance; slow with the way on behind in a tight spot, it
//            turns round on the spot (brake + lock pivots); drives past an enemy up close rather than into it
//   stuck    no 2 m of progress in 0.8 s, or touching something at a crawl for 0.25 s: scans for room and picks a
//            way out (forward on either lock, reverse wheel-straight then swinging the nose to the open side, a pivot)
//            by room, the way on and the way it came, each held until clear; a way that goes nowhere is dropped for
//            the next; repeats drop the goal and slide; on its side: the sonic if it has one, else rocking. Gives up
//            on a goal it can't get closer to
//   air      wings out, nose held at a shallow glide, banks toward the goal
//   weapons  fires when the weapon's own rule says it would hit (cone + range + sight; mines behind, sonic close)
//   rules    (src/sim/mutators.ts) Tag: IT runs, the rest chase IT; Juggernaut: everyone hunts it; hot potato: the
//            carrier hunts, the others keep away from it; King of the Hill: go to the zone and fight in it; lava:
//            get to high ground before it rises; the ring: stay inside; rams (EVERYONE'S A RAM): hunt harder;
//            ghost cars: sense the invisible ones close by
import * as dm from "./dmath.ts";
import { Mulberry32 } from "@kindling/core";
import { fwdOf, leftOf, upOf, wheelsDown } from "./car.ts";
import { botShift } from "./gearbox.ts";
import { clamp, dist, dot, len, sub, type V3 } from "./math.ts";
import { navFor, type NavGrid } from "./nav.ts";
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
  rocket: 1.3,
  ram: 0.9,
};

const DOWN = { x: 0, y: -1, z: 0 };

type Goal = {
  kind: "pickup" | "power" | "hunt" | "roam" | "flee" | "hill" | "high";
  node: number;
  id: number;
  /** An item hung in a jump line: `node` is the lip, this is what to fly through. */
  over?: V3;
};
/** A round obstacle in the ground plane (another car, something it got stuck on). */
type Disc = { x: number; z: number; r: number };
/** Driving, or one of the ways out of a stuck spot (see `unstick`). */
type Mode = "drive" | "back" | "fwd" | "turn" | "right";

/** The probes' height below the body centre (~0.3 m off the floor: ramp sides and kerbs too tall to climb); half the
 * width of a car for the lookahead's side lines. */
const BUMPER = 0.6;
const HALF_W = 0.9;

export class Bot {
  private rng: Mulberry32;
  private nav: NavGrid;
  /** Arena spots (pickups, power-ups, spawns) as nav nodes: flee / high-ground / ring goals pick among them. */
  private spots: { node: number; p: V3 }[];
  private goal: Goal | null = null;
  private decideAt = 0;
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
  /** Driving past an enemy close by: on which side (1: it passes on our left) and until when. */
  private passSide = 1;
  private passUntil = -99;
  /** When it last turned round on the spot. */
  private pivotAt = -99;
  /** The boost ramp it is lined up on and committed to (-1: none). */
  private rampGo = -1;
  /** Until when it is in a boost ramp's flight (no wings). */
  private rampAir = -99;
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
    const A = world.spec.arena;
    const spots = [...A.weapons.map((p) => p.p), ...A.powerSpots, ...A.spawns.map((s) => s.p)];
    this.nav = navFor(
      world.arena.world,
      A.size,
      spots.map(([x, y, z]) => ({ x, y, z })),
    );
    this.spots = spots
      .map(([x, y, z]) => ({ node: this.nav.nearest({ x, y, z }, 1.6, 1), p: { x, y, z } }))
      .filter((s) => s.node >= 0);
  }

  /** Soak / audit view: the goal, whether it has a path on wheels from here, the driving mode, the aim point. */
  debug(): { goal: string; reachable: boolean; mode: string; aim: V3 | null; node: number } {
    return {
      goal: this.goal?.kind ?? "none",
      reachable: this.reachable,
      mode: this.mode + (this.mode === "drive" ? "" : `[${this.why}]`),
      aim: this.aimAt,
      node: this.goal?.node ?? -1,
    };
  }

  command(w: World): Command {
    const cmd = this.drive(w);
    const car = w.cars[this.id];
    // a manual gearbox: shift at the shift point, down when bogging
    return car.alive ? { ...cmd, ...botShift(car.T.car, car.T.gearbox, car.body) } : cmd;
  }

  private drive(w: World): Command {
    const car = w.cars[this.id];
    const b = car.body;
    if (!car.alive) {
      this.goal = null;
      this.mode = "drive";
      this.strikes = 0;
      this.crumbs = [];
      this.anchor = { ...b.pos };
      this.anchorT = w.time;
      return IDLE;
    }
    const speed = len(b.vel);
    this.halfL = car.T.car.length / 2 + 0.1;
    this.halfW = car.T.car.width / 2;
    if (w.time >= this.decideAt) {
      this.decide(w, car);
      this.decideAt = w.time + 0.3 + this.rng.next() * 0.2;
    }
    const cmd: Command = { ...IDLE };
    const down = wheelsDown(b);
    const up = upOf(b.q);
    // air: wings, glide pitch, bank toward the goal
    const high = down === 0 && b.airTime > 0.15 && !w.arena.world.raycast(b.pos, DOWN, 2.2);
    // off a boost ramp: its flight is the route (wings carried it 6 m over the pickup it was launched at)
    if (b.launchT > 0) this.rampAir = w.time + 5;
    if (down >= 2 && b.launchT <= 0 && b.airTime <= 0) this.rampAir = Math.min(this.rampAir, w.time);
    if (high && w.time < this.rampAir) {
      cmd.throttle = 1;
      this.weapons(w, car, cmd);
      this.anchorT = w.time;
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
    const tgt = this.aim(w, car);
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
      if (behind && vf0 < 5 && vf0 > -1 && down >= 3 && w.time - this.pivotAt > 2.5 && tight()) {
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
      if (vf > vArc + 1 && Math.abs(a) < 1.9) {
        cmd.throttle = 0;
        cmd.brake = Math.max(cmd.brake, clamp((vf - vArc) / 8, 0.2, 0.8));
      }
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
      if (w.arena.world.raycast(edge, DOWN, 12)) continue;
      best = Math.min(best, d - 1);
      break;
    }
    for (const side of [0, -1, 1, 2]) {
      // (2: the middle again at roof height, for overhangs)
      const y = side === 2 ? b.pos.y + 0.2 : b.pos.y - BUMPER;
      const k = side === 2 ? 0 : this.halfW * side * 0.95;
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
        if (clear || moved > 7 || (t > 2.4 && moved > 2.5)) return done(Math.abs(want) > 0.9 ? "turn" : "drive");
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
    // the mode picks the prey: IT (Tag), the Juggernaut
    const prey = M.it >= 0 && M.it !== car.id ? M.it : M.jugg >= 0 && M.jugg !== car.id ? M.jugg : -1;
    if (prey >= 0 && w.cars[prey].alive) enemies = [w.cars[prey]];
    const nearest = enemies.map((o) => ({ o, d: dist(o.body.pos, car.body.pos) })).sort((a, b) => a.d - b.d)[0];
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
    const inRing = (p: V3) => !M.ring || dm.hypot(p.x, p.z) < M.ring.r - 6;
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
    // pickups: any with the pea shooter; armed (swap on): a better weapon, or the same one when low (a reload)
    const armed = car.weapon !== "pea";
    if (!armed || w.live.pickupSwap) {
      const full = w.T.weapons[car.weapon].ammo;
      const low = car.ammo > 0 && car.ammo <= full / 2;
      for (const pk of w.pickups) {
        if (pk.holder >= 0 || w.time < pk.readyAt || !inRing(pk.pos)) continue;
        let want = WANT[pk.kind];
        if (armed) {
          const gain = pk.kind === car.weapon ? (low ? 0.6 : 0) : want - WANT[car.weapon];
          if (gain < 0.25) continue;
          want = gain;
        }
        const lip = this.lipTo(pk.pos);
        const node = lip >= 0 ? lip : nav.nearest(pk.pos, 1.6, 1);
        consider({ kind: "pickup", node, id: pk.id, ...(lip >= 0 ? { over: pk.pos } : {}) }, pathTo(node) / want);
      }
    }
    for (const pw of w.powers) {
      if (w.time < pw.readyAt || !inRing(w.powerPos(pw))) continue;
      const at = w.powerPos(pw);
      const lip = this.lipTo(at);
      const node = lip >= 0 ? lip : nav.nearest(at, 1.6, 1);
      const hurt = car.hp / car.T.car.hp;
      const want = pw.kind === "repair" ? (hurt < 0.45 ? 4 : hurt < 0.8 ? 0.6 : 0) : 0.5;
      if (want > 0)
        consider({ kind: "power", node, id: pw.id, ...(lip >= 0 ? { over: at } : {}) }, pathTo(node) / want);
    }
    // hunt: the nearest enemy (armed bots go for it sooner)
    if (nearest) {
      // goal snapped to a 6 m lattice so the fields are shared between bots and ticks
      const ep = nearest.o.body.pos;
      const snap = { x: Math.round(ep.x / 6) * 6, y: ep.y, z: Math.round(ep.z / 6) * 6 };
      let node = nav.nearest(snap, 3, 1);
      if (node < 0) node = nav.nearest(ep, 3, 3);
      const ram = car.weapon === "ram" || w.live.ramAll;
      const chase = prey >= 0 || M.bomb?.car === car.id;
      const eager = chase ? 0.2 : ram ? 0.4 : car.weapon === "pea" ? 2.2 : car.weapon === "mine" ? 3 : 0.55;
      // no field yet (one new field a tick across all bots): straight-line guess, steered directly
      const d = node >= 0 ? pathTo(node) : Infinity;
      consider({ kind: "hunt", node, id: nearest.o.id }, (isFinite(d) ? d : nearest.d * 1.6) * eager);
    }
    if (!best) {
      const [x, y, z] = w.spec.arena.spawns[this.rng.int(w.spec.arena.spawns.length)].p;
      best = { kind: "roam", node: nav.nearest({ x, y, z }), id: -1 };
    }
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
    } else if (this.goal.kind !== "hunt" && this.goal.kind !== "flee" && w.time - this.progressAt > 6) {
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
    return null;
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

  /** Where to steer: the enemy itself when it's close and in sight, else a few nodes down the goal's field. */
  private aimPoint(w: World, car: Car): V3 | null {
    this.direct = false;
    const g = this.goal;
    if (!g) return null;
    const b = car.body;
    const nav = this.nav;
    const feet = { x: b.pos.x, y: b.pos.y - 0.9, z: b.pos.z };
    const H = w.match.hill;
    if (g.kind === "hill" && H && dm.hypot(b.pos.x - H.pos.x, b.pos.z - H.pos.z) < H.r * 1.5) {
      // in the zone: circle its centre
      const a = w.time * 0.6 + this.id * 1.7;
      return { x: H.pos.x + dm.cos(a) * H.r * 0.4, y: H.pos.y, z: H.pos.z + dm.sin(a) * H.r * 0.4 };
    }
    if (g.kind === "hunt") {
      const o = w.cars[g.id];
      if (o?.alive && dist(o.body.pos, b.pos) < 45 && Math.abs(o.body.pos.y - b.pos.y) < 4) {
        if (nav.drivable(feet, { x: o.body.pos.x, y: o.body.pos.y - 0.9, z: o.body.pos.z })) {
          this.direct = true;
          const d = dist(o.body.pos, b.pos);
          const lead = clamp(d / 60, 0, 0.6);
          const p = { x: o.body.pos.x + o.body.vel.x * lead, y: o.body.pos.y, z: o.body.pos.z + o.body.vel.z * lead };
          // close in without a ram: drive past it (on the side it is already on) and come round again, not into it
          if (d < 9 && car.weapon !== "ram" && !w.live.ramAll && w.match.bomb?.car !== car.id && w.match.it < 0) {
            const ux = (o.body.pos.x - b.pos.x) / d,
              uz = (o.body.pos.z - b.pos.z) / d;
            // (kept for a while, so it doesn't swap sides every look; by default the enemy passes on the left, so
            // two bots meeting head-on both swerve the same way)
            if (w.time > this.passUntil) {
              this.passSide = this.angleTo(car, o.body.pos) < -0.3 ? -1 : 1;
              this.passUntil = w.time + 2;
            }
            // (not over an edge: the other side then, or straight at it)
            for (const s of this.passSide > 0 ? [-6, 6] : [6, -6]) {
              const q = { x: p.x - uz * s, y: p.y, z: p.z + ux * s };
              if (nav.drivable(feet, { x: q.x, y: q.y - 0.9, z: q.z })) return q;
            }
          }
          return nav.drivable(feet, { x: p.x, y: p.y - 0.9, z: p.z }) ? p : { ...o.body.pos };
        }
      }
    }
    if (g.over && Math.abs(feet.y - nav.y[g.node]) < 2.5) {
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
    for (let k = 0; k < ahead; k++) {
      const nx = nav.next(n, f);
      if (nx < 0) break;
      // the way on is a boost ramp's launch: line up on its axis. Inside a funnel behind the foot and pointing along
      // the arrows: a point a few metres on along the axis (the strip sets the speed). Else: round to a point 16 m
      // behind the foot first (crossing the strip sideways just drove past it)
      const r = nav.rampOf[n];
      if (r >= 0 && nx === nav.ramps[r].land) {
        const R = nav.ramps[r];
        const s = (b.pos.x - R.foot.x) * R.dir.x + (b.pos.z - R.foot.z) * R.dir.z;
        const lat = (b.pos.x - R.foot.x) * R.dir.z - (b.pos.z - R.foot.z) * R.dir.x;
        // (beside the wedge or past its foot off the strip: not on its way; the ordinary aim brings it round)
        if (s > -3 && Math.abs(lat) > 1.5) break;
        const f = fwdOf(b.q);
        const facing = f.x * R.dir.x + f.z * R.dir.z;
        const lined = Math.abs(lat) < 1 + 0.3 * Math.max(0, -s) && facing > 0.8;
        // (committed while it stays in the funnel: a knock that puts it beside the wedge calls it off)
        if (this.rampGo === r && Math.abs(lat) > 1.5 + 0.3 * Math.max(0, -s)) this.rampGo = -1;
        if (lined || this.rampGo === r) {
          if (lined && s > -14) this.rampGo = r;
          const on = clamp(s + Math.max(7, len(b.vel) * 0.4), -6, 16);
          return { x: R.foot.x + R.dir.x * on, y: R.foot.y, z: R.foot.z + R.dir.z * on };
        }
        // (at the staging point: turn in toward the foot)
        const back = s < -10 && Math.abs(lat) < 6 ? 0 : 16;
        return { x: R.foot.x - R.dir.x * back, y: R.foot.y, z: R.foot.z - R.dir.z * back };
      }
      this.rampGo = -1;
      const p = nav.pos(nx);
      const far = dm.hypot(p.x - nav.x[n], p.z - nav.z[n]) > nav.cell * 1.6;
      brink ||= (nav.flags[nx] & 8) > 0;
      if (k > 0 && !nav.drivable(feet, p, 0.8, 0.5, HALF_W)) break;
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

  private weapons(w: World, car: Car, cmd: Command): void {
    const b = car.body;
    const fwd = fwdOf(b.q);
    const from = { x: b.pos.x + fwd.x * 2.6, y: b.pos.y + 0.35, z: b.pos.z + fwd.z * 2.6 };
    const W = w.T.weapons;
    const sense = w.live.ghosts ? w.T.modes.ghostSense : 0;
    const cone = (deg: number, range: number) => w.target(car, from, fwd, deg, range, sense);
    /** An enemy whose position `lead` of the way to where it will be when a round at `speed` gets there is inside
     * the cone (`sight`: and in sight now). */
    const ahead = (deg: number, range: number, speed: number, lead: number, sight = true) => {
      const cos = dm.cos((deg * Math.PI) / 180);
      return w.cars.some((o) => {
        if (!o.alive || !w.enemies(car, o) || (w.invisible(o) && dist(o.body.pos, b.pos) > sense)) return false;
        const l = dist(o.body.pos, from);
        if (l > range || l < 4) return false;
        const t = (l / Math.max(1, speed)) * lead;
        const d = sub(
          { x: o.body.pos.x + o.body.vel.x * t, y: o.body.pos.y, z: o.body.pos.z + o.body.vel.z * t },
          from,
        );
        return dot(d, fwd) > cos * len(d) && (!sight || w.arena.world.clear(from, o.body.pos));
      });
    };
    const carV = Math.max(0, dot(b.vel, fwd));
    let want = false;
    switch (car.weapon) {
      case "pea":
        // the shot is angled up to aimDeg (15) at a target: fire at anything inside most of that
        want = !!cone(W.pea.aimDeg * 0.8, 90);
        break;
      case "gatling":
        want = !!cone(8, 80);
        break;
      case "plasma":
        // five one-shot bolts: only close and dead ahead (no long-range waste)
        want = !!cone(2.5, 55);
        break;
      case "rocket": {
        // slow and it homes only gently: lead the target, within what the motor reaches before it burns out
        const R = W.rocket;
        want = ahead(R.lockDeg * 0.45, (R.speed + carV) * R.burn + 8, R.speed + carV, 1);
        break;
      }
      case "grenade": {
        // a lob in sight, or banked: an enemy close round a corner (they bounce off the walls into it)
        const t = cone(12, 50);
        want = (!!t && dist(t.body.pos, b.pos) > 6) || ahead(35, 26, W.grenade.speed + carV, 0.5, false);
        break;
      }
      case "missile": {
        // fast and homing, but a wall stops it: only with a clear lane out of the pod
        const lane = { x: from.x + fwd.x * 14, y: from.y + 0.6, z: from.z + fwd.z * 14 };
        want = !!cone(W.missile.lockDeg * 0.6, 120) && w.arena.world.clear(from, lane);
        break;
      }
      case "sonic":
        want = w.cars.some((o) => o.alive && w.enemies(car, o) && dist(o.body.pos, b.pos) < W.sonic.harmRadius * 0.55);
        break;
      case "mine":
        want = w.cars.some((o) => {
          if (!o.alive || !w.enemies(car, o)) return false;
          const d = sub(o.body.pos, b.pos);
          const l = len(d);
          return l < 35 && dot(d, fwd) < -0.6 * l;
        });
        break;
      case "ram":
        break;
    }
    // reaction time: a target has to stay in the sights for a moment
    if (!w.mods.canFire(car)) want = false;
    this.seenT = want ? this.seenT + w.dt : 0;
    cmd.fire = this.seenT > 0.35 - this.skill * 0.3;
  }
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

/** Bots for the cars with these ids. */
export function makeBots(world: World, ids: number[], seed = world.spec.seed): Bot[] {
  return ids.map((id) => new Bot(id, world, seed));
}
