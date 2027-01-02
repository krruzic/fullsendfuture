// The broadcast's own cameras (src/ui/scenes.ts): the opening's moves over each arena, the replay's cameras (behind the
// round, beside the victim, a long lens at the trackside) and the orbit round the winner. No DOM, no three.js: a place, a
// point looked at and a lens. The replay's and the winner's are tested against the sim's collision world.
import type { CollisionWorld } from "../sim/collide.ts";
import { addScaled, clamp, dist, len, lerpV, norm, scale, sub, v3, type V3 } from "../sim/math.ts";
import { AFTER, BEFORE, type Final, type Tape } from "./tape.ts";

export interface Look {
  pos: V3;
  at: V3;
  /** Vertical, degrees. */
  fov: number;
}

type P3 = readonly [number, number, number];
/** A move: from, to; looking from, to; the lens. */
export type Move = readonly [P3, P3, P3, P3, number];

/** Each arena's opening: wide over the whole of it, then its landmark. */
export const OPENINGS: Record<string, readonly [Move, Move]> = {
  // the bowl and the track; up at the hoop
  stadium: [
    [[-72, 30, -66], [-44, 20, -74], [0, 8, 10], [0, 11, 30], 54],
    [[15, 7, -2], [4, 12.5, 16], [0, 12, 40], [0, 12.6, 42], 50],
  ],
  // the hangar; the broken gantry and the crane
  melee: [
    [[-88, 17, -46], [-56, 14, -40], [0, 5, 0], [2, 5, 2], 56],
    [[-30, 10, -15], [-17, 9.5, -11], [0, 8, 0], [0, 8, 0], 50],
  ],
  // in at the gable under the lights; over the ridge to the mountain
  tundra: [
    [[74, 3, -16], [44, 4, -5], [0, 5, 0], [-10, 5, 2], 58],
    [[-44, 24, -52], [-16, 19, -30], [4, 12, 30], [0, 26, 120], 56],
  ],
  // the plant; the core
  atomic: [
    [[82, 30, -60], [54, 25, -72], [0, 8, 0], [0, 8, 0], 54],
    [[40, 13, 34], [25, 14, 34], [0, 9, 0], [0, 9, 0], 52],
  ],
  // down the hill; Union Square
  downtown: [
    [[-38, 34, 104], [-14, 25, 84], [-2, 25, 0], [4, 21, 0], 52],
    [[26, 15, -34], [14, 12.5, -26], [0, 13, 0], [0, 14, 0], 50],
  ],
  // the deck in its lawns; the armillary
  plaza: [
    [[-72, 26, -72], [-42, 19, -66], [0, 5, 0], [4, 5, 0], 54],
    [[6, 10, -20], [17, 8.5, -14], [31, 8, 4], [31, 8.5, 4], 50],
  ],
  // the interchange; the gap in the flyover
  roadkill: [
    [[96, 34, -80], [70, 27, -92], [0, 10, 0], [0, 10, 10], 52],
    [[30, 19, 26], [19, 17, 33], [0, 15, 42], [0, 15, 42], 50],
  ],
  // the vault; the broken bridge
  dungeon: [
    [[-62, 13, -44], [-36, 11, -40], [0, 3, 0], [0, 4, 0], 58],
    [[24, 8, -14], [13, 7, -10], [0, 4, 0], [0, 5, 0], 52],
  ],
  // the tower in its city; the roof and the atrium
  hirise: [
    [[-20, 41, -94], [-8, 39, -94], [0, 17, 0], [0, 18, 0], 50],
    [[36, 33, -20], [22, 30, -17], [4, 20, 0], [4, 18, 0], 50],
  ],
  // the hall and its rotunda; along a track into the tunnel
  station: [
    [[40, 27, -60], [22, 23, -54], [0, 14, 4], [-4, 15, 12], 58],
    [[-31, 4.2, -44], [-34, 2.6, -24], [-42, 1.6, 30], [-42, 1.4, 60], 54],
  ],
};
const ANYWHERE: readonly [Move, Move] = [
  [[-60, 34, -60], [-36, 26, -64], [0, 4, 0], [0, 4, 0], 54],
  [[40, 18, 30], [26, 14, 30], [0, 4, 0], [0, 4, 0], 50],
];

const vec = (p: P3): V3 => v3(p[0], p[1], p[2]);

/** The opening at u (0..1): one move or both. It comes in fast and settles, and never quite stops. */
export function opening(arena: string, u: number, moves: 1 | 2): Look {
  const M = OPENINGS[arena] ?? ANYWHERE;
  const CUT = 0.52;
  const second = moves === 2 && u >= CUT;
  const t = moves === 1 ? u : second ? (u - CUT) / (1 - CUT) : u / CUT;
  const e = 0.45 * t + 0.55 * (1 - (1 - t) * (1 - t));
  const [a, b, c, d, fov] = M[second ? 1 : 0];
  return { pos: lerpV(vec(a), vec(b), e), at: lerpV(vec(c), vec(d), e), fov };
}

// ── the replay ──

/** How fast the replay runs, `left` seconds before the hit (negative: after it). */
export const SLOW = 0.28;
export function rateAt(left: number): number {
  const t = clamp((left - 0.34) / 0.3, 0, 1);
  // (a shot from across the arena: over its first moments at twice the speed)
  if (left > LEAD) return 2;
  if (left > 0) return SLOW + (1 - SLOW) * t * t * (3 - 2 * t);
  // out of the slow motion again as the pieces fly
  const u = clamp((-left - 0.13) / 0.48, 0, 1);
  return SLOW + (1 - SLOW) * u * u * (3 - 2 * u);
}
/** Seconds of battle before the hit (up to so many to see the shot fired), and after it: the pieces land, the wreck comes to
 * rest. TAILS: the second where there is no time for the first (a host without scenes). */
export const LEAD = 1.5;
const LEAD_MOST = 2.5;
export const TAILS = [2, 0.6];

/** The killer's shot that did it, if it was one that flies: when it was fired. */
function firedAt(tape: Tape, F: Final): number | null {
  if (F.killer < 0 || F.killer === F.victim) return null;
  const all = tape.at(F.time - 0.02).shots.filter((s) => s.owner === F.killer && s.kind === F.weapon);
  all.sort((a, b) => dist(a.pos, F.pos) - dist(b.pos, F.pos));
  return all[0]?.born ?? null;
}

/** What the replay shows: battle time from, to, and the real seconds it takes to the hit and in all. `tick`: battle
 * seconds a tick. */
export interface Span {
  from: number;
  to: number;
  hit: number;
  secs: number;
}
export function spanOf(tape: Tape, F: Final, tick: number, tail: number): Span {
  const born = firedAt(tape, F);
  const want = born === null ? LEAD : clamp(F.time - born + 0.35, LEAD, LEAD_MOST);
  const lead = Math.min(want, F.time - tape.from, (BEFORE - 3) * tick);
  const after = Math.min(tail, (AFTER - 3) * tick);
  let left = lead,
    hit = 0,
    secs = 0;
  for (; left > -after; secs += 1 / 120) {
    if (left > 0) hit = secs;
    left -= rateAt(left) / 120;
  }
  return { from: F.time - lead, to: F.time + after, hit, secs };
}

const clear = (w: CollisionWorld, a: V3, b: V3): boolean => {
  const d = sub(b, a),
    l = len(d);
  return l < 0.5 || !w.raycast(a, scale(d, 1 / l), l - 0.4, true);
};
const free = (w: CollisionWorld, p: V3, r = 0.7): boolean => !w.sphere(p, r).length;
const up = (p: V3, y: number): V3 => v3(p.x, p.y + y, p.z);

export type Kind = "round" | "side" | "track";
/** What tells a weapon's kill best, then what will do. */
const BEST: Record<string, Kind[]> = {
  rocket: ["round", "track", "side"],
  missile: ["round", "track", "side"],
  plasma: ["round", "track", "side"],
  grenade: ["round", "track", "side"],
  gatling: ["side", "track"],
  pea: ["side", "track"],
  ram: ["side", "track"],
  crash: ["side", "track"],
};

export interface ReplayCam {
  kind: Kind;
  look(time: number): Look;
}

/** The camera for the deciding kill; null: nothing there has a clear view of it. */
export function replayCam(tape: Tape, F: Final, w: CollisionWorld, from = F.time - LEAD): ReplayCam | null {
  const t0 = Math.max(tape.from, from);
  const times: number[] = [];
  for (let t = t0; t < F.time; t += 0.1) times.push(t);
  const seen = new Map<string, V3>();
  const car = (i: number, t: number): V3 => {
    const key = `${i} ${t}`;
    let p = seen.get(key);
    if (!p) seen.set(key, (p = { ...tape.sample(t, tape.aside).cars[i].body.pos }));
    return p;
  };
  const alive = (i: number, t: number): boolean => !!tape.at(t).cars[i]?.alive;
  const victim = (t: number): V3 => (t >= F.time ? F.pos : car(F.victim, t));
  const by = F.killer >= 0 && F.killer !== F.victim ? F.killer : -1;

  const round = (): ReplayCam | null => {
    // the killer's last shot of that kind in the air
    const last = tape.at(F.time - 0.02).shots.filter((s) => s.owner === by && s.kind === F.weapon);
    last.sort((a, b) => dist(a.pos, F.pos) - dist(b.pos, F.pos));
    const s = last[0];
    if (!s || F.time - s.born < 0.4) return null;
    const shot = (t: number) => tape.sample(t, tape.aside).shots.find((x) => x.id === s.id);
    const born = Math.max(t0, s.born + 0.03);
    const spot = (t: number): V3 => {
      const x = shot(Math.min(F.time - 0.02, Math.max(born, t)));
      const p = x ? x.pos : F.pos;
      const d = norm(x ? x.vel : sub(F.pos, p));
      // (further back as it closes in: the blast is not to swallow the lens)
      const back = 3.4 + 5.5 * (1 - clamp((F.time - t) / 0.35, 0, 1));
      return up(addScaled(p, d, -back), 0.8 + back * 0.12);
    };
    for (const t of times) if (t >= born && !free(w, spot(t), 0.45)) return null;
    if (!free(w, spot(F.time), 0.45) || !clear(w, spot(F.time), up(F.pos, 0.6))) return null;
    return {
      kind: "round",
      look: (t) => {
        // before it is fired: over the shooter's shoulder, where it will come from
        const p = spot(t);
        const at = t < born ? addScaled(p, norm(sub(victim(t), p)), 20) : victim(t);
        return { pos: p, at: up(at, 0.4), fov: 58 };
      },
    };
  };

  const side = (): ReplayCam | null => {
    const from = by >= 0 && alive(by, F.time - 0.05) ? car(by, F.time - 0.05) : null;
    if (!from) return null;
    const d = sub(F.pos, from);
    const flat = Math.hypot(d.x, d.z);
    if (flat < 1) return null;
    const a = Math.atan2(d.x, d.z);
    // past the victim, a little to one side: the killer comes at the lens
    for (const turn of [0.42, -0.42, 0.9, -0.9]) {
      const off = v3(Math.sin(a + turn) * 7, 2, Math.cos(a + turn) * 7);
      const spot = (t: number): V3 => v3(victim(t).x + off.x, victim(t).y + off.y, victim(t).z + off.z);
      const ok = [...times, F.time].every((t) => free(w, spot(t)) && clear(w, spot(t), up(victim(t), 0.7)));
      if (!ok || !clear(w, spot(F.time - 0.3), up(car(by, F.time - 0.3), 0.8))) continue;
      return {
        kind: "side",
        look: (t) => {
          const v = victim(t),
            k = car(by, Math.min(t, F.time));
          return { pos: spot(t), at: up(lerpV(v, k, Math.min(0.35, 6 / Math.max(6, dist(v, k)))), 0.5), fov: 48 };
        },
      };
    }
    return null;
  };

  const track = (): ReplayCam | null => {
    let best: { p: V3; score: number } | null = null;
    const run = sub(F.pos, victim(Math.max(t0, F.time - 0.6)));
    const heading = Math.hypot(run.x, run.z) > 1 ? Math.atan2(run.x, run.z) : 0;
    for (const r of [19, 13, 26, 9])
      for (let i = 0; i < 12; i++)
        for (const y of [2.2, 5]) {
          const a = heading + (i / 12) * Math.PI * 2;
          const p = v3(F.pos.x + Math.sin(a) * r, F.pos.y + y, F.pos.z + Math.cos(a) * r);
          if (!free(w, p, 0.9) || !clear(w, p, up(F.pos, 0.7))) continue;
          let score = 3 - Math.abs(r - 19) * 0.08;
          for (const t of times) {
            if (clear(w, p, up(victim(t), 0.7))) score += t > F.time - 0.6 ? 0.5 : 0.2;
            if (dist(p, victim(t)) < 5) score -= 1;
          }
          if (by >= 0 && clear(w, p, up(car(by, F.time - 0.1), 0.7))) score += 1;
          // (from the front quarter, best of all)
          score += 0.8 * Math.cos(a - heading - 0.7);
          if (!best || score > best.score) best = { p, score };
        }
    if (!best) return null;
    const { p } = best;
    // a long lens: as long as keeps some 11 m round the car in the picture
    const lens = (d: number) => clamp((2 * Math.atan(5.5 / Math.max(4, d)) * 180) / Math.PI, 16, 62);
    return {
      kind: "track",
      look: (t) => {
        // (the hand on it is a moment behind, and there when it hits)
        const late = 0.09 * clamp((F.time - t) / 0.5, 0, 1);
        const v = victim(Math.max(t0, t - late));
        return { pos: p, at: up(v, 0.6), fov: lens(dist(p, v)) };
      },
    };
  };

  const make = { round, side, track };
  for (const k of BEST[F.weapon] ?? ["track", "side"]) {
    const c = make[k as Kind]();
    if (c) return c;
  }
  return null;
}

/**
 * After the hit: the camera goes on from where it was, with the wreck: beside it, further out as the pieces spread, or
 * from its place at the trackside with a wider lens. Never into a wall. Behind the round it would look through the fireball's
 * smoke: as that swells, one cut to the side. So too when the wreck goes out of sight.
 */
export class Aftermath {
  private s: V3;
  private pos: V3;
  private off: V3;
  private t = 0;
  private lost = 0;
  private cut = false;
  private fixed: boolean;

  constructor(
    private w: CollisionWorld,
    private from: Look,
    wreck: V3,
    private kind: Kind | null,
  ) {
    this.fixed = kind === "track";
    this.s = { ...wreck };
    this.pos = { ...from.pos };
    this.off = sub(from.pos, wreck);
  }

  /** `dt`: battle seconds since the last. */
  look(wreck: V3, dt: number): Look {
    this.t += dt;
    const k = (rate: number) => 1 - Math.exp(-rate * dt);
    this.s.x += (wreck.x - this.s.x) * k(8);
    this.s.y += (wreck.y - this.s.y) * k(5);
    this.s.z += (wreck.z - this.s.z) * k(8);
    const wide = clamp(this.t / 0.9, 0, 1);
    if (!this.fixed) {
      const l = Math.max(1, Math.hypot(this.off.x, this.off.z));
      const r = (l + (Math.max(l, 10) + 3 - l) * wide) / l;
      const to = v3(
        this.s.x + this.off.x * r,
        this.s.y + Math.max(1.6, this.off.y) + 1.2 * wide,
        this.s.z + this.off.z * r,
      );
      const p = lerpV(this.pos, to, k(6));
      if (free(this.w, p, 0.6)) this.pos = p;
    }
    this.lost = clear(this.w, this.pos, up(this.s, 0.8)) ? 0 : this.lost + dt;
    const smoke = this.kind === "round" && this.t > 0.24;
    if (!this.cut && dt > 0 && (smoke || this.lost > 0.12)) {
      const p = this.vantage(smoke ? 1.35 : 0);
      this.cut = true;
      if (p) ((this.pos = p), (this.fixed = true));
    }
    const d = Math.max(4, dist(this.pos, this.s));
    const lens = this.fixed ? clamp((2 * Math.atan((6 + 2 * wide) / d) * 180) / Math.PI, 20, 62) : this.from.fov;
    // (from what it looked at to the wreck, while the blast hides the difference)
    const at = lerpV(this.from.at, up(this.s, 0.5), clamp(this.t / 0.2, 0, 1));
    return { pos: { ...this.pos }, at, fov: this.from.fov + (lens - this.from.fov) * clamp(this.t / 0.5, 0, 1) };
  }

  /** A place that sees the wreck, as near as can be to `turn` round it from here (either way). */
  private vantage(turn: number): V3 | null {
    const from = Math.atan2(this.off.x, this.off.z);
    const turns = Array.from({ length: 12 }, (_, i) => (i % 2 ? -1 : 1) * Math.ceil(i / 2) * (Math.PI / 6));
    turns.sort((a, b) => Math.abs(Math.abs(a) - turn) - Math.abs(Math.abs(b) - turn));
    for (const r of [14, 17, 10])
      for (const y of [3, 6, 2])
        for (const by of turns) {
          const a = from + by;
          const p = v3(this.s.x + Math.sin(a) * r, this.s.y + y, this.s.z + Math.cos(a) * r);
          if (free(this.w, p, 0.9) && clear(this.w, p, up(this.s, 0.8))) return p;
        }
    return null;
  }
}

// ── the winner ──

/** The orbit's start: the way round with the most room, the car's front quarter if it can be had. */
export function heroStart(w: CollisionWorld, at: V3, yaw: number, r: number, sweep: number): number {
  let best = yaw + 0.55,
    most = -Infinity;
  for (let i = 0; i < 12; i++) {
    const a = yaw + 0.55 + (i / 12) * Math.PI * 2;
    let room = 0;
    for (const k of [0, 0.5, 1]) room += heroReach(w, at, a + sweep * k, r);
    const score = room + 1.2 * Math.cos(a - yaw - 0.55);
    if (score > most) ((most = score), (best = a));
  }
  return best;
}
const HERO_UP = 0.08;
const heroDir = (a: number): V3 =>
  v3(Math.sin(a) * Math.cos(HERO_UP), Math.sin(HERO_UP), Math.cos(a) * Math.cos(HERO_UP));
/** How far out from the car the camera has room that way. */
export function heroReach(w: CollisionWorld, at: V3, a: number, r: number): number {
  const hit = w.raycast(up(at, 0.7), heroDir(a), r + 0.6, true);
  return hit ? Math.max(2.2, hit.t - 0.6) : r;
}
/** Low, the car right of the middle (the lower-third is on the left) and sky over it. */
export function hero(at: V3, a: number, r: number): Look {
  const side = r * 0.13;
  const to = v3(at.x - Math.cos(a) * side, at.y + 0.95, at.z + Math.sin(a) * side);
  return { pos: addScaled(up(at, 0.7), heroDir(a), r), at: to, fov: 46 };
}
