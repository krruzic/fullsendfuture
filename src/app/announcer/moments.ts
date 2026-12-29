// Turns a battle into moments for the announcer (src/app/announcer/director.ts picks from them). It reads the world and its events after each
// step, like the kill log, and never writes to either, so nothing here can change a battle or desync an online one. No DOM.
// Three kinds of reading: the events (kills, rules, pickups), the score whenever it changes, and ten times a second a look at
// every car: where it is going, who has it lined up, how long it has sat there. The looks ahead ("ahead.*") are predictions: each is
// made once two looks agree, kept true while the danger is there ("still"), and ends in a hit or a miss; `tally` counts
// both. A hit sends the pay-off event, a miss "phew"; the director only uses them if he said the set-up.
import { Surface } from "../../sim/collide.ts";
import { fwdOf } from "../../sim/car.ts";
import { dist, dot, len, norm, sub, type V3 } from "../../sim/math.ts";
import type { Car, GameEvent, World } from "../../sim/world.ts";
import type { Moment } from "./director.ts";
import { COLOURS, EVENTS, type Colour, type EventId } from "./script.ts";

type Ahead = "mine" | "fall" | "missile" | "sights" | "ram" | "hunted" | "bomb" | "wall" | "hoop" | "hazard" | "jump";
interface Prediction {
  kind: Ahead;
  a: number;
  b: number;
  key: string;
  due: number;
  /** Looks that agreed, and the last one. */
  looks: number;
  seen: number;
  made: boolean;
  tags: string[];
  /** It would win the match: said, and finished, as that. */
  win?: boolean;
}
/** How long after it was due (s) it still counts. */
const GRACE: Record<Ahead, number> = {
  mine: 0.8,
  fall: 2.5,
  missile: 1,
  sights: 3,
  ram: 0.8,
  hunted: 5,
  bomb: 0.6,
  wall: 0.7,
  hoop: 0.6,
  hazard: 1.5,
  jump: 0.8,
};
/** What a car brakes at (m/s2: tuning car.brakeForce over its mass). */
const BRAKES = 27;
/** The same warning about the same car: not again within (s). */
const AGAIN = 5;

interface Track {
  kills: number[];
  streak: number;
  deaths: { at: number; by: number; how: string }[];
  hitAt: number;
  low: number;
  /** Where it has been sitting, since when; how long it has been slow. */
  spot: V3;
  spotAt: number;
  slow: number;
  campSaid: boolean;
  airSaid: boolean;
  bank: number;
  bankSaid: boolean;
  speed: number;
  /** Its shots at each car: last hit, and when the exchange started. */
  hits: number[];
  inHoop: boolean;
  dry: boolean;
  flipped: boolean;
  /** The key its big-air line went out with. */
  airKey: string;
}

const FELL = "fall";
const SHOTS = ["pea", "gatling", "plasma", "rocket", "missile", "grenade"];
const CLOSE = ["gatling", "plasma", "rocket", "grenade"];
/** How far a ring to fly through reaches, by power-up spot: the Stadium's hoop (other arenas only have items in a jump). */
const hoops = (w: World) => (w.spec.arena.name === "stadium" ? (w.spec.arena.powerReach ?? []) : []);
const flat = (v: V3) => Math.hypot(v.x, v.z);

export interface Facts {
  /** Special livery ids by car ("" for none). */
  skins?: string[];
  hour?: () => string;
}

export class Moments {
  /** Predictions made, come true, and how long ahead those were (s, all together). */
  tally: Record<string, { made: number; hit: number; ahead: number }> = {};
  private w: World | null = null;
  private now = 0;
  private t0 = 0;
  private mute = false;
  private cars: Track[] = [];
  private grid: number[][] = [];
  private preds: Prediction[] = [];
  private lastMade = new Map<string, number>();
  private n = 0;
  private looks = 0;
  private total = 0;
  private lead = -1;
  private pts = new Map<number, number>();
  private far = new Map<number, number>();
  private arm = new Map<number, number>();
  private gap = 0;
  private once = new Set<string>();
  private busyAt = 0;
  private quietAt = 0;
  private duel = { a: -1, b: -1, since: 0, last: 0 };
  private hill = { holder: -9, since: 0, said: false };
  private it = { car: -1, since: 0, said: false };
  private jugg = -1;
  private meteors = 0;
  /** The cars wrecked in this step. */
  private dying = new Set<number>();
  /** The side that won in this step. */
  private deciding = -1;
  /** A set-up waiting for the next hit (the start) or kill (a quiet spell). */
  private hold: { key: string; until: number; on: "hit" | "kill" } | null = null;
  private hitters: { car: number; at: number }[] = [];

  constructor(
    private out: (m: Moment) => void,
    private facts: Facts = {},
  ) {}

  // ── sending ──

  private colour(car: number): Colour | undefined {
    const c = this.w?.cars[car];
    return c && COLOURS[c.team % 4];
  }

  private send(event: EventId, a = -1, b = -1, more: Partial<Moment> = {}): void {
    if (this.mute || !this.w) return;
    const w = this.w;
    const tags = [`arena:${w.spec.arena.theme ?? w.spec.arena.name}`, ...(more.tags ?? [])];
    const hour = this.facts.hour?.();
    if (hour) tags.push(`hour:${hour}`);
    const skin = this.facts.skins?.[a];
    if (skin) tags.push(`skin:${skin}`);
    if (w.cars[a]) tags.push(`car:${w.cars[a].model}`);
    this.out({ at: this.now, names: { a: this.colour(a), b: this.colour(b) }, event, ...more, tags });
  }

  // ── every step ──

  /** After a world step, `now` on the director's clock. `quiet`: a rejoin's replay, kept count of but not spoken about. */
  step(w: World, events: readonly GameEvent[], now: number, quiet = false): void {
    if (w !== this.w) this.begin(w, now);
    this.now = now;
    this.mute = quiet;
    if (this.once.has("over")) return;
    this.n++;
    const win = events.find((e) => e.type === "win");
    this.deciding = win ? win.team : -1;
    this.dying.clear();
    for (const e of events) if (e.type === "kill") this.dying.add(e.victim);
    for (const e of events) this.event(w, e, !!win);
    if (win) return this.end(w, win.team);
    const pts = this.points(w);
    if ([...pts].some(([s, p]) => p !== this.pts.get(s))) this.score(w, pts);
    if (this.n === 1) {
      this.hold = { key: "start", until: now + 6, on: "hit" };
      this.send("start", -1, -1, { key: "start" });
    }
    if (this.n % 6 === 0) this.look(w, 6 * w.dt);
    this.settle(w);
    // (a finished prediction waits for its last events first)
    this.preds = this.preds.filter((p) => {
      if (this.now <= p.due + GRACE[p.kind]) return true;
      this.miss(p);
      return false;
    });
  }

  private begin(w: World, now: number): void {
    this.w = w;
    this.t0 = now;
    this.cars = w.cars.map((c) => ({
      kills: [],
      streak: 0,
      deaths: [],
      hitAt: -99,
      low: -1,
      spot: { ...c.body.pos },
      spotAt: now,
      slow: 0,
      campSaid: false,
      airSaid: false,
      bank: 0,
      bankSaid: false,
      speed: 0,
      hits: w.cars.map(() => -99),
      inHoop: false,
      dry: false,
      flipped: false,
      airKey: "",
    }));
    this.grid = w.cars.map(() => w.cars.map(() => 0));
    this.preds = [];
    this.hitters = [];
    this.hold = null;
    this.lastMade.clear();
    this.n = this.total = this.gap = this.meteors = 0;
    this.lead = this.jugg = -1;
    this.pts = this.points(w);
    this.far.clear();
    this.arm.clear();
    this.once.clear();
    this.busyAt = this.quietAt = now;
    this.duel = { a: -1, b: -1, since: 0, last: 0 };
    this.hill = { holder: -9, since: now, said: false };
    this.it = { car: -1, since: now, said: false };
  }

  private first(key: string): boolean {
    if (this.once.has(key)) return false;
    this.once.add(key);
    return true;
  }

  /** Whether `key` hasn't been asked for `secs`. */
  private every(key: string, secs: number): boolean {
    if (this.now - (this.lastMade.get(key) ?? -999) < secs) return false;
    this.lastMade.set(key, this.now);
    return true;
  }

  // ── the score ──

  private points(w: World): Map<number, number> {
    const stock = w.rules.mode === "stock";
    const out = new Map<number, number>();
    for (const s of w.mods.sides()) {
      const mine = w.cars.filter((c) => w.mods.side(c) === s);
      out.set(
        s,
        mine.reduce((n, c) => n + (stock ? w.match.lives[c.id] : c.score), 0),
      );
    }
    return out;
  }
  /** A car of a side (its colour is the side's). */
  private of(w: World, side: number): number {
    return w.cars.findIndex((c) => w.mods.side(c) === side);
  }
  /** One step of the score worth a word: a kill, or a tenth of a target counted in seconds. */
  private unit(w: World): number {
    const T = w.T.rules.killsToWin;
    return ["koth", "tag"].includes(w.rules.mode) ? Math.max(2, Math.round((T || 30) / 10)) : 1;
  }

  private score(w: World, pts: Map<number, number>): void {
    const was = this.pts;
    this.pts = pts;
    const stock = w.rules.mode === "stock";
    if (stock) {
      for (const c of w.cars)
        if (w.match.lives[c.id] === 1 && w.rules.lives > 1 && this.first(`life${c.id}`)) this.send("lastlife", c.id);
      return;
    }
    const team = w.T.rules.teams;
    const T = w.T.rules.killsToWin;
    const u = this.unit(w);
    const say = (id: "lead" | "tied" | "catching" | "away" | "comeback" | "matchpoint", a: number, b = -1, more = {}) =>
      this.send(team ? `team.${id}` : id, this.of(w, a), b < 0 ? -1 : this.of(w, b), more);
    const best = Math.max(...pts.values());
    const top = [...pts.keys()].filter((s) => pts.get(s) === best);
    const second = Math.max(0, ...[...pts].filter(([s]) => !top.includes(s)).map(([, p]) => p));
    const before = this.lead;
    const isLeading = (s: number) => () => [...this.pts].every(([o, p]) => o === s || p < this.pts.get(s)!);
    for (const [s, p] of pts) {
      this.far.set(s, Math.max(this.far.get(s) ?? 0, best - p));
      this.arm.set(s, Math.max(this.arm.get(s) ?? 0, best - p));
    }
    if (top.length === 1) {
      const s = top[0];
      const late = this.now - this.t0 > 60 ? ["late"] : [];
      if (before >= 0 && before !== s) {
        if ((this.far.get(s) ?? 0) >= 4 * u) say("comeback", s, before, { still: isLeading(s) });
        else say("lead", s, before, { still: isLeading(s), tags: late });
      }
      this.lead = s;
      this.far.set(s, 0);
      this.arm.set(s, 0);
      const gap = best - second;
      for (const k of [4 * u, 7 * u])
        if (gap >= k && this.gap < k && before === s)
          say("away", s, -1, { still: () => isLeading(s)() && this.gap >= k });
      this.gap = gap;
      for (const [o, p] of pts)
        if (o !== s && p > (was.get(o) ?? 0) && best - p === u && (this.arm.get(o) ?? 0) >= 3 * u) {
          this.arm.set(o, u);
          say("catching", o, s, { still: () => (this.pts.get(s) ?? 0) - (this.pts.get(o) ?? 0) <= u });
        }
      if (T && !team && best >= 0.7 * T && second <= 0.3 * T && this.first("blowout"))
        this.send("blowout", this.of(w, s));
    } else {
      this.gap = 0;
      const up = top.find((s) => s !== before && pts.get(s) !== was.get(s));
      if (before >= 0 && up !== undefined && top.length === 2 && best >= 3 * u) {
        const still = () => new Set(top.map((s) => this.pts.get(s))).size === 1;
        if ((this.far.get(up) ?? 0) >= 4 * u) say("comeback", up, before, { still });
        else say("tied", up, before, { still });
      }
      if (up !== undefined) this.arm.set(up, 0);
    }
    if (!T || w.match.gun) return;
    for (const [s, p] of pts) {
      if (u > 1) {
        if (p >= 0.9 * T && this.first(`near${s}`)) this.send("nearly", this.of(w, s));
      } else if (p === T - 1 && this.first(`mp${s}`)) {
        const both = [...pts.values()].filter((x) => x >= T - 1).length > 1;
        say("matchpoint", s, -1, { tags: both ? ["both"] : [], still: () => !w.over && this.pts.get(s) === T - 1 });
      }
    }
  }

  // ── events ──

  private event(w: World, e: GameEvent, last: boolean): void {
    switch (e.type) {
      case "kill":
        return this.kill(w, e, last);
      case "hit": {
        this.busyAt = this.now;
        const c = this.cars[e.car];
        c.hitAt = this.now;
        // (the kill that follows says it, once)
        if (!this.dying.has(e.car)) this.resolve(e.car, e.weapon, e.by);
        const by = this.cars[e.by];
        if (!by || e.by === e.car || e.weapon === "crash") return;
        this.held("hit", e.by, e.car);
        this.hitters = this.hitters.filter((h) => h.car !== e.by && this.now - h.at < 2);
        this.hitters.push({ car: e.by, at: this.now });
        if (this.hitters.length > 2 && this.every("brawl", 20))
          this.send("brawl", -1, -1, { still: () => this.now - this.busyAt < 1.5 });
        by.hits[e.car] = this.now;
        // (a third car landing one on either of them ends the duel)
        const D = this.duel;
        const pair = (D.a === e.by && D.b === e.car) || (D.b === e.by && D.a === e.car);
        if (pair) D.last = this.now;
        else if (D.a >= 0 && [D.a, D.b].some((x) => x === e.car || x === e.by)) D.a = -1;
        if (D.a < 0 && this.now - c.hits[e.by] < 4)
          this.duel = { a: e.by, b: e.car, since: Math.min(this.now, c.hits[e.by]), last: this.now };
        return;
      }
      case "scrape":
      case "land":
        if (e.speed > 9) this.resolve(e.car, "wall", -1);
        return;
      case "wheelOff":
        return this.send("wheel", e.car);
      case "pickup": {
        const c = this.cars[e.car];
        if (e.kind === "repair" && c.low >= 0) {
          this.send("escape", e.car, -1, { tags: ["repair"] });
          c.low = -1;
          this.drop(e.car, ["hunted", "sights"]);
        }
        return;
      }
      case "respawn": {
        const c = this.cars[e.car];
        c.spot = { ...w.cars[e.car].body.pos };
        c.spotAt = this.now;
        c.slow = c.speed = 0;
        c.low = -1;
        return;
      }
      case "rule":
        return this.rule(w, e);
    }
  }

  private kill(w: World, e: Extract<GameEvent, { type: "kill" }>, last: boolean): void {
    const v = e.victim;
    const V = this.cars[v];
    const vc = w.cars[v];
    const now = this.now;
    const k = e.killer >= 0 && e.killer !== v ? e.killer : -1;
    const fell = vc.body.pos.y < (w.spec.arena.killY ?? w.T.sim.killY);
    const by = e.forced ?? e.weapon;
    const how = fell ? FELL : by === "wreck" || (k < 0 && by === "crash") ? "self" : by;
    const cause = `${w.tick}:${v}`;
    this.busyAt = now;
    this.resolve(v, how, k, cause);
    if (last) {
      if (k >= 0) this.send("final", k, v, { cause });
      return;
    }
    const tags = [`weapon:${e.weapon}`, ...(fell ? ["fall"] : [])];
    const seen = V.deaths.filter((d) => d.how === how).length;
    if (seen) tags.push("again");
    this.held("kill", k, v, cause);
    if (k >= 0) {
      const K = this.cars[k];
      if (!w.arena.world.clear(w.cars[k].body.pos, vc.body.pos)) tags.push("wall");
      this.total++;
      K.kills = [...K.kills.filter((t) => now - t < 90), now];
      K.streak++;
      this.grid[k][v]++;
      const quick = K.kills.filter((t) => now - t < 4).length;
      if (this.total === 1) this.send("first", k, v, { cause, tags });
      if (quick >= 3) this.send("multi.3", k, v, { cause, tags });
      else if (quick === 2) this.send("multi.2", k, v, { cause, tags });
      if (V.streak >= 4) this.send("shutdown", k, v, { cause, tags });
      const mine = K.deaths[K.deaths.length - 1];
      const owed = this.grid[v][k],
        paid = this.grid[k][v];
      if (mine && mine.by === v && owed >= 2 && now - mine.at < 30)
        this.send("revenge", k, v, { cause, tags: [...tags, ...(owed - paid >= 1 ? ["nemesis"] : [])] });
      if (paid >= 3 && paid % 2 === 1 && paid - owed >= 2) this.send("nemesis", k, v, { cause, tags });
      if ([3, 5, 7].includes(K.streak)) this.send("streak", k, -1, { cause, tags: [...tags, `n:${K.streak}`] });
      const kc = w.cars[k];
      if (!kc.alive && mine && mine.by === v && now - mine.at < 1.5) this.send("trade", k, v, { cause, tags });
      const d = dist(kc.body.pos, vc.body.pos);
      if (kc.alive && d > 75 && SHOTS.includes(e.weapon) && !e.forced) this.send("long", k, v, { cause, tags });
      if (kc.alive && d < 7 && CLOSE.includes(e.weapon) && !e.forced) this.send("pointblank", k, v, { cause, tags });
      if (kc.alive && kc.hp < kc.T.car.hp / 6) this.send("clutch", k, v, { cause, tags });
      const id = e.forced ? "kill.forced" : `kill.${e.weapon}`;
      if (id in EVENTS) this.send(id as EventId, k, v, { cause, tags });
    } else if (fell) this.send("fall", v, -1, { cause, tags });
    else if (how === "self") this.send("self", v, -1, { cause, tags });
    else if (how !== "bomb") this.send("burned", v, -1, { cause, tags: [...tags, how] });
    V.streak = 0;
    V.low = -1;
    V.deaths.push({ at: now, by: k, how });
    const same = V.deaths.filter((d) => d.how === how).length;
    if (same >= 3 && same % 2 === 1)
      this.send("again", v, k, { cause, tags: [how === FELL || how === "self" ? how : `weapon:${how}`, ...tags] });
    if (this.duel.a === v || this.duel.b === v) this.duel.a = -1;
  }

  /** What a held set-up was waiting for. */
  private held(on: "hit" | "kill", a: number, b: number, cause?: string): void {
    const H = this.hold;
    if (!H || H.on !== on) return;
    this.hold = null;
    if (this.now < H.until) this.send(on === "hit" ? "pay.start" : "pay.quiet", a, b, { key: H.key, cause });
  }

  private rule(w: World, e: Extract<GameEvent, { type: "rule" }>): void {
    const c = e.car;
    const young = this.now - this.t0 < 2;
    switch (e.what) {
      case "tag":
        this.it = { car: c, since: this.now, said: false };
        return young ? undefined : this.send("tag", c);
      case "jugg": {
        const old = this.jugg;
        this.jugg = c;
        return young ? undefined : this.send("jugg", c, old);
      }
      case "bomb":
        return this.send("potato.out", c);
      case "bombPass":
        this.drop(-1, ["bomb"]);
        return this.send("potato.pass", c, -1, { still: () => w.match.bomb?.car === c });
      case "bombBoom": {
        const cause = `${w.tick}:${c}`;
        this.resolve(c, "bomb", -1, cause);
        return this.send("potato", c, -1, { cause });
      }
      case "hill":
        return this.send("hill.move");
      case "lava":
        return e.text === "LAVA RISING" ? this.send("lava") : undefined;
      case "overtime":
        return this.send("overtime");
      case "out": {
        this.send("out", c);
        const left = w.cars.filter((x) => !w.match.out[x.id]);
        const sides = new Set(left.map((x) => w.mods.side(x)));
        if (sides.size === 2 && left.length === 2 && this.first("two")) this.send("lasttwo", left[0].id, left[1].id);
        return;
      }
      case "mutator":
        return this.send("roulette", -1, -1, { tags: [`spell:${e.text}`] });
      case "meteor":
        if (!this.meteors && e.pos && w.cars.some((x) => x.alive && dist(x.body.pos, e.pos!) < 25)) {
          this.meteors = 1;
          this.send("meteor");
        }
        return;
      case "gunUp": {
        const G = w.match.gun!;
        const at = w.cars[c].score;
        if (at >= G.ladder.length / 2 && at < G.ladder.length - 1)
          this.send("gungame.up", c, -1, { tags: [`weapon:${G.ladder[at]}`], still: () => w.cars[c].score === at });
        return;
      }
      case "gunDown":
        return this.send("gungame.down", c);
      case "gunFinal":
        return this.send("gungame.last", c, -1, { still: () => w.cars[c].score === w.match.gun!.ladder.length - 1 });
    }
  }

  private end(w: World, side: number): void {
    this.once.add("over");
    // (it was on, and it came: off whichever car)
    const on = this.preds.find((p) => p.win && w.mods.side(w.cars[p.b]) === side);
    if (on) this.pay(on);
    for (const p of this.preds) if (p.made) this.tally[p.kind].made--;
    this.preds = [];
    const team = w.T.rules.teams;
    const a = this.of(w, side);
    this.send(team ? "team.win" : "win", a, -1, { cause: "win" });
    if (w.rules.mode === "stock") return;
    const pts = [...this.points(w)];
    const best = pts.find(([s]) => s === side)?.[1] ?? 0;
    const next = Math.max(0, ...pts.filter(([s]) => s !== side).map(([, p]) => p));
    if (best - next === 1) this.send("close", a);
    else if (best - next > best / 2 && best >= 5) this.send("rout", a);
  }

  // ── ten looks a second ──

  private look(w: World, dt: number): void {
    const now = this.now;
    this.looks++;
    if (now - this.t0 > 3 && this.first("mode")) this.callMode(w);
    this.clock(w);
    for (const c of w.cars) {
      const t = this.cars[c.id];
      if (!c.alive) continue;
      const b = c.body;
      const v = len(b.vel);
      const braking = v < t.speed - 0.9;
      t.speed = v;
      // sitting about
      t.slow = v < 5 ? t.slow + dt : 0;
      if (dist(b.pos, t.spot) > 12) {
        t.spot = { ...b.pos };
        t.spotAt = now;
        t.campSaid = false;
      } else if (now - t.spotAt > 9 && !t.campSaid) {
        t.campSaid = true;
        const high = b.pos.y > w.mods.floorY + 5;
        const by = w.pickups.some((p) => dist(p.pos, b.pos) < 14);
        this.send("camping", c.id, -1, {
          tags: [...(high ? ["high"] : []), ...(by ? ["pickup"] : [])],
          still: () => c.alive && dist(c.body.pos, t.spot) < 14,
        });
      }
      // health
      const hp = c.hp / c.T.car.hp;
      if (hp < 0.22 && t.low < 0) {
        t.low = now;
        const leads = w.mods.side(c) === this.lead;
        this.send("low", c.id, -1, { tags: leads ? ["leader"] : [], still: () => c.alive && c.hp < c.T.car.hp * 0.3 });
      }
      if (t.low >= 0 && hp > 0.4) t.low = -1;
      if (t.low >= 0 && now - t.low > 8 && now - t.hitAt > 6) {
        t.low = -1;
        this.send("escape", c.id, -1, { still: () => c.alive });
      }
      // flying, and Atomic's wall
      if (b.airTime < 0.1) {
        if (t.airSaid) this.send("pay.air", c.id, -1, { key: t.airKey });
        t.airSaid = false;
      }
      if (c.upsideT === 0) t.flipped = false;
      if (c.upsideT > 0.7 && !t.flipped) {
        t.flipped = true;
        this.send("flip", c.id, -1, { still: () => c.alive && c.upsideT > 0 });
      }
      if (b.airTime > 3 && !t.airSaid) {
        t.airSaid = true;
        const wings = b.wingsOpen > 0.5;
        t.airKey = `air${c.id}@${now.toFixed(1)}`;
        this.send("air", c.id, -1, {
          key: t.airKey,
          tags: wings ? ["wings"] : [],
          still: () => c.alive && b.airTime > 0.1,
        });
      }
      const wall = b.wheels.some((h) => h.contact && h.surface === Surface.Bank && h.normal.y < 0.6);
      t.bank = wall && v > 14 ? t.bank + dt : Math.max(0, t.bank - 2 * dt);
      if (t.bank === 0) t.bankSaid = false;
      if (t.bank > 2.5 && !t.bankSaid) {
        t.bankSaid = true;
        this.send("bowl", c.id);
      }
      this.ahead(w, c, t, v, braking);
    }
    this.shotsAhead(w);
    this.pairs(w);
    this.modes(w);
    // going nowhere on the board
    for (const c of w.cars) {
      const t = this.cars[c.id];
      const since = t.kills.length ? t.kills[t.kills.length - 1] : this.t0;
      if (now - since < 60) t.dry = false;
      const others = this.cars.reduce((n, o) => n + (o === t ? 0 : o.kills.filter((k) => k > since).length), 0);
      if (!t.dry && now - since > 70 && others >= 5 && !w.match.gun && !["koth", "tag"].includes(w.rules.mode)) {
        t.dry = true;
        this.send("drought", c.id, -1, { tags: c.kills ? [] : ["zero"] });
      }
    }
    if (now - this.busyAt > 7 && now - this.quietAt > 14 && now - this.t0 > 10) {
      this.quietAt = now;
      const key = `quiet@${now.toFixed(1)}`;
      this.hold = { key, until: now + 6, on: "kill" };
      this.send("quiet", this.looks % w.cars.length, -1, {
        key,
        still: () => this.now - this.busyAt > 6,
      });
    }
  }

  /** Whether a car's side is alone at the bottom. */
  private last(c: Car): boolean {
    const s = this.w!.mods.side(c);
    const mine = this.pts.get(s) ?? 0;
    return [...this.pts].every(([o, p]) => o === s || p > mine);
  }

  private callMode(w: World): void {
    const R = w.rules;
    if (R.mode !== "frag") return this.send(`mode.${R.mode}`);
    if (R.lava) this.send("rule.lava");
    else if (R.shrink) this.send("rule.ring");
    else if (R.bomb) this.send("rule.bomb");
    else if (R.meteors !== "off") this.send("rule.meteor");
    else if (R.mineField) this.send("rule.mines");
  }

  private clock(w: World): void {
    const left = w.match.clock;
    for (const s of [60, 30, 10] as const)
      if (left <= s && left > s - 2 && w.rules.time * 60 > s * 1.5 && this.first(`clock${s}`)) this.send(`clock.${s}`);
    const D = w.T.modes.shrinkDelay;
    if (w.match.ring && w.time > D - 2 && this.first("ring")) this.send("ring");
  }

  private modes(w: World): void {
    const M = w.match;
    const now = this.now;
    if (M.hill) {
      const H = this.hill;
      if (M.hill.holder !== H.holder) this.hill = { holder: M.hill.holder, since: now, said: false };
      else if (!H.said && H.holder >= 0 && now - H.since > 5) {
        H.said = true;
        this.send("hill.held", H.holder, -1, { still: () => w.match.hill?.holder === H.holder });
      } else if (!H.said && H.holder === -2 && now - H.since > 2.5) {
        H.said = true;
        this.send("hill.fight", -1, -1, { still: () => w.match.hill?.holder === -2 });
      }
    }
    if (M.it >= 0) {
      if (M.it !== this.it.car) this.it = { car: M.it, since: now, said: false };
      else if (!this.it.said && now - this.it.since > 15) {
        this.it.said = true;
        const c = M.it;
        this.send("tag.long", c, -1, { still: () => w.match.it === c });
      }
    }
    const B = M.bomb;
    if (B && B.fuseAt - w.time < 2.6) this.predict("bomb", B.car, -1, this.in(w, B.fuseAt - w.time));
  }

  /** A sim time from now on the announcer's clock (GAME SPEED). */
  private in(w: World, secs: number): number {
    return this.now + (secs * w.dt) / w.simDt;
  }

  // ── looking ahead ──

  private predict(kind: Ahead, a: number, b: number, due: number, tags: string[] = []): void {
    let p = this.preds.find((x) => x.kind === kind && x.a === a);
    if (!p) {
      if (this.now - (this.lastMade.get(kind + a) ?? -99) < AGAIN) return;
      p = { kind, a, b, key: `${kind}${a}@${this.now.toFixed(2)}`, due, looks: 0, seen: 0, made: false, tags };
      this.preds.push(p);
    }
    p.due = due;
    p.seen = this.now;
    if (++p.looks < 2 || p.made) return;
    const made = p;
    made.made = true;
    made.b = b;
    this.lastMade.set(kind + a, this.now);
    (this.tally[kind] ??= { made: 0, hit: 0, ahead: 0 }).made++;
    const w = this.w!;
    const still = () => this.preds.includes(made) && this.now - made.seen < 0.35;
    const B = w.cars[b];
    const can = B && w.rules.mode === "frag" && this.pts.get(w.mods.side(B)) === w.T.rules.killsToWin - 1;
    if (can && !w.T.rules.teams && ["hunted", "missile", "ram"].includes(kind)) {
      made.win = true;
      return this.send("ahead.win", b, a, { due, key: made.key, still });
    }
    const A = w.cars[a];
    if ((kind === "mine" || kind === "fall") && A.hp < A.T.car.hp * 0.3 && this.first(`danger${a}`))
      this.send("danger", a, -1, { still });
    this.send(`ahead.${kind}`, a, b, { due, key: made.key, tags, still });
  }

  /** What just happened to a car, against what was seen coming. */
  private resolve(a: number, how: string, by: number, cause?: string): void {
    const dead = cause !== undefined;
    this.preds = this.preds.filter((p) => {
      if (p.a !== a) return true;
      const hit =
        (p.kind === "mine" && how === "mine") ||
        (p.kind === "fall" && how === FELL) ||
        (p.kind === "missile" && (how === "missile" || how === "rocket")) ||
        (p.kind === "ram" && how === "ram") ||
        (p.kind === "sights" && by === p.b && how !== "crash") ||
        (p.kind === "hunted" && dead) ||
        (p.kind === "bomb" && how === "bomb") ||
        (p.kind === "wall" && (how === "wall" || how === "self")) ||
        ((p.kind === "hoop" || p.kind === "jump") && how === p.kind) ||
        (p.kind === "hazard" && ["lava", "ring", "meteor", "ooze"].includes(how));
      if (!hit && !dead) return true;
      if (hit) this.pay(p, cause);
      else this.miss(p, false);
      return false;
    });
  }

  private pay(p: Prediction, cause?: string): void {
    if (!p.made) return;
    this.tally[p.kind].hit++;
    this.tally[p.kind].ahead += this.now - (this.lastMade.get(p.kind + p.a) ?? this.now);
    if (p.win) {
      const tags = this.w!.cars[p.b].body.wheels.some((x) => x.lost) ? ["wheels"] : [];
      if (this.deciding >= 0 && this.deciding === this.w!.mods.side(this.w!.cars[p.b]))
        this.send("pay.win", p.b, p.a, { key: p.key, cause: "win", tags });
      return;
    }
    this.send(`pay.${p.kind}`, p.a, p.b, { key: p.key, cause, tags: p.tags });
  }
  private miss(p: Prediction, tell = true): void {
    if (p.made && tell) this.send("phew", p.a, p.b, { key: p.key, tags: [`from:${p.kind}`] });
  }
  /** The danger is gone some other way (a: -1: whoever had it). */
  private drop(a: number, kinds: Ahead[]): void {
    this.preds = this.preds.filter((p) => {
      if (!kinds.includes(p.kind) || (a >= 0 && p.a !== a)) return true;
      this.miss(p);
      return false;
    });
  }
  /** A prediction not seen again before it was made is no prediction. */
  private settle(w: World): void {
    this.preds = this.preds.filter((p) => p.made || (this.now - p.seen < 0.15 && w.cars[p.a].alive));
  }

  private ahead(w: World, c: Car, t: Track, v: number, braking: boolean): void {
    const b = c.body;
    const id = c.id;
    const g = w.T.sim.gravity;
    const world = w.arena.world;
    const safe = w.time < c.safeUntil;
    // where it is going: on along its curve; over an edge it flies
    const pit = w.spec.arena.killY ?? w.T.sim.killY;
    if (v > 9 && !braking) {
      const p = { ...b.pos };
      const u = { ...b.vel };
      let fly = b.airTime > 0.15,
        edge = fly ? 0 : -1,
        over = false;
      const turn = fly ? 0 : Math.max(-1.6, Math.min(1.6, b.w.y));
      const cs = Math.cos(turn * 0.1),
        sn = Math.sin(turn * 0.1);
      const started = fly;
      for (let k = 1; k <= 28; k++) {
        const at = k * 0.1;
        [u.x, u.z] = [u.x * cs + u.z * sn, u.z * cs - u.x * sn];
        if (fly) u.y -= g * 0.1;
        const step = { x: u.x * 0.1, y: u.y * 0.1, z: u.z * 0.1 };
        const l = len(step);
        const hit = l > 1e-3 ? world.raycast(p, norm(step), l + 1.2) : null;
        if (hit) {
          // (a floor to land on, or a slope: no news; a wall met in the air is)
          const into = -dot(u, hit.normal);
          if (fly && Math.abs(hit.normal.y) < 0.35 && into > 16 && at > 0.4 && at < 1.8 && b.wingsOpen < 0.5)
            this.predict("wall", id, -1, this.in(w, at));
          // (over a drop, and down on the other side of it)
          if (started && over && hit.normal.y > 0.6 && at > 0.5 && at < 1.6)
            this.predict("jump", id, -1, this.in(w, at));
          if (fly || hit.normal.y < 0.5) break;
          u.y = 0;
          p.y = hit.point.y + 0.6;
          continue;
        }
        p.x += step.x;
        p.y += step.y;
        p.z += step.z;
        if (!fly) {
          const floor = world.raycast({ x: p.x, y: p.y + 0.6, z: p.z }, { x: 0, y: -1, z: 0 }, 2.6);
          if (floor) p.y = floor.point.y + 0.6;
          else {
            fly = true;
            edge = at;
            if (edge > 1) break;
          }
        } else if (p.y < b.pos.y - 3 && !this.floorBelow(w, p, pit)) {
          // (below where it left, over nothing: jumping a hole lands before this. On its wheels only once it can't
          // stop any more, in the air only with its wings in)
          const gone = started ? b.wingsOpen < 0.3 : edge < v / (2 * BRAKES) + 0.15;
          if (gone) this.predict("fall", id, -1, this.in(w, Math.max(at, 0.4)), [started ? "air" : "ground"]);
          break;
        }
        if (fly && !over) over = !this.floorBelow(w, p, pit);
        // through the hoop
        const reach = hoops(w);
        for (let i = 0; i < reach.length; i++) {
          const r = reach[i];
          if (!r || !fly) continue;
          const [x, y, z] = w.spec.arena.powerSpots[i];
          if (dist(p, { x, y, z }) < r * 0.6 && at > 0.3) this.predict("hoop", id, -1, this.in(w, at));
        }
      }
    }
    hoops(w).forEach((r, i) => {
      if (!r) return;
      const [x, y, z] = w.spec.arena.powerSpots[i];
      const inside = dist(b.pos, { x, y, z }) < r;
      if (inside && !t.inHoop && b.airTime > 0.2) {
        const cause = `hoop${this.looks}:${id}`;
        this.resolveHoop(id, cause);
        this.send("hoop", id, -1, { cause });
      }
      t.inHoop = inside;
    });
    if (b.airTime < 0.05) this.resolve(id, "jump", -1);
    if (safe) return;
    // a mine in the way
    if (v > 7 && b.airTime < 0.3)
      for (const m of w.mines) {
        if (!w.mods.hostile(m.owner, c) || Math.abs(m.pos.y - b.pos.y) > 2.5) continue;
        const d = sub(m.pos, b.pos);
        const l = flat(d);
        const at = l / v;
        if (at < 0.4 || at > 1.8 || w.time + at - m.born < w.T.weapons.mine.arm) continue;
        const bend = Math.max(-1.6, Math.min(1.6, b.w.y)) * at * 0.5;
        const cs = Math.cos(bend),
          sn = Math.sin(bend);
        const dx = b.vel.x * cs + b.vel.z * sn,
          dz = b.vel.z * cs - b.vel.x * sn;
        const off = Math.abs(dx * d.z - dz * d.x) / v;
        if (dx * d.x + dz * d.z > 0 && off < w.T.weapons.mine.trigger * 0.75 && world.clear(b.pos, m.pos))
          this.predict("mine", id, m.owner, this.in(w, at));
      }
    // the arena
    const M = w.match;
    if (M.ring && flat(b.pos) > M.ring.r) this.predict("hazard", id, -1, this.now + 1, ["ring"]);
    if (M.lava?.phase === "warn" && M.lava.until - w.time < 2.2 && b.pos.y < M.lava.top && b.airTime < 0.2)
      this.predict("hazard", id, -1, this.in(w, M.lava.until - w.time), ["lava"]);
    for (const m of M.warns) {
      const at = m.at - w.time;
      const p = { x: b.pos.x + b.vel.x * at, y: b.pos.y, z: b.pos.z + b.vel.z * at };
      if (at > 0.4 && Math.hypot(p.x - m.pos.x, p.z - m.pos.z) < m.r * 0.6 && Math.abs(p.y - m.pos.y) < 5)
        this.predict("hazard", id, -1, this.in(w, at), ["meteor"]);
    }
  }

  private resolveHoop(id: number, cause: string): void {
    this.preds = this.preds.filter((p) => {
      if (p.kind !== "hoop" || p.a !== id) return true;
      this.pay(p, cause);
      return false;
    });
  }

  private floorBelow(w: World, p: V3, pit: number): boolean {
    return !!w.arena.world.raycast(p, { x: 0, y: -1, z: 0 }, Math.max(1, p.y - pit));
  }

  private shotsAhead(w: World): void {
    for (const s of w.shots) {
      if ((s.kind !== "missile" && s.kind !== "rocket") || s.burnt || s.meteor || s.target < 0) continue;
      const c = w.cars[s.target];
      if (!c?.alive || w.time < c.safeUntil) continue;
      const d = sub(c.body.pos, s.pos);
      const l = len(d);
      const closing = dot(sub(s.vel, c.body.vel), d) / Math.max(1, l);
      const at = l / Math.max(1, closing);
      if (closing < 15 || at < 0.4 || at > 2 || dot(norm(s.vel), d) < l * 0.86) continue;
      if (w.arena.world.clear(s.pos, c.body.pos))
        this.predict("missile", c.id, s.owner, this.in(w, at), [`weapon:${s.kind}`]);
    }
  }

  /** What one car is about to do to another. */
  private pairs(w: World): void {
    const now = this.now;
    for (const a of w.cars) {
      if (!a.alive || w.match.it === a.id) continue;
      const f = fwdOf(a.body.q);
      const armed = a.weapon !== "mine" && a.weapon !== "sonic" && a.weapon !== "ram" && a.ammo !== 0;
      for (const b of w.cars) {
        if (!b.alive || !w.enemies(a, b) || w.time < b.safeUntil || w.time < b.shieldUntil || w.invisible(b)) continue;
        const B = this.cars[b.id];
        const d = sub(b.body.pos, a.body.pos);
        const l = len(d);
        if (l > 95 || l < 3) continue;
        const on = dot(f, d) / l;
        if (on < 0.8) continue;
        const rel = sub(a.body.vel, b.body.vel);
        const closing = dot(rel, d) / l;
        const ram = (a.weapon === "ram" || w.mods.ramAll) && closing > w.T.weapons.ram.killSpeed && l / closing < 1.6;
        const sitting = B.slow > 1.2 || (now - B.spotAt > 6 && len(b.body.vel) < 9);
        const sights = armed && sitting && l > 12 && on > 0.992 && now - this.cars[a.id].hits[b.id] > 2;
        const weak = b.hp < b.T.car.hp * 0.4;
        const hunt = armed && weak && l < 45 && on > 0.94 && (closing > 0 || l < 25);
        if (!ram && !sights && !hunt) continue;
        if (!w.arena.world.clear(a.body.pos, b.body.pos)) continue;
        if (ram && Math.abs(rel.x * d.z - rel.z * d.x) / len(rel) < 1.9)
          this.predict("ram", b.id, a.id, this.in(w, l / closing));
        if (sights) this.predict("sights", b.id, a.id, now + 2);
        if (hunt && w.mods.side(b) === this.lead && this.last(a) && w.cars.length > 2 && this.every("chase", 20))
          this.send("chase", a.id, b.id, { still: () => a.alive && b.alive });
        if (hunt) this.predict("hunted", b.id, a.id, now + 2);
      }
    }
    const D = this.duel;
    if (D.a >= 0 && now - D.last > 5) D.a = -1;
    if (D.a >= 0 && now - D.since > 7) {
      const { a, b } = D;
      this.send("duel", a, b, { still: () => this.duel.a === a && w.cars[a].alive && w.cars[b].alive });
      D.since = now + 20;
    }
  }
}
