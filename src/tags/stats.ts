// Lifetime stats per tag (docs/design.md "Tags"), as plain data with no DOM: what a tag has done over every match
// it finished (matches, wins, kills, deaths, self-wrecks, points, the longest kill streak, air / wing time,
// distance, wheels lost, kills / shots / hits per weapon, matches per car and arena, its best match and head-to-head
// records against the other tags). A MatchLog watches one battle tick by tick (the world's per-tick events plus a
// look at each car) and `foldMatch` adds a finished one to the tags that played it. Only humans have tags; a match
// is counted only when it was finished and at least one tagged human played.
import type { GameEvent } from "../sim/world.ts";

export interface WeaponStat {
  kills: number;
  shots: number;
  hits: number;
}

/** Against one other tag, in matches both played. */
export interface VsStat {
  matches: number;
  /** Times this tag destroyed them / was destroyed by them. */
  kills: number;
  deaths: number;
  /** Matches this tag won and they didn't / they won and this tag didn't. */
  wins: number;
  losses: number;
}

export interface BestMatch {
  kills: number;
  deaths: number;
  score: number;
  won: boolean;
  car: string;
  arena: string;
  /** When (ms since epoch). */
  at: number;
}

export interface TagStats {
  matches: number;
  wins: number;
  kills: number;
  deaths: number;
  /** Self-wrecks: deaths nobody else caused (flipped, stuck, fell out, roof crash). */
  suicides: number;
  score: number;
  /** Longest run of kills without dying, in any match. */
  streak: number;
  /** Seconds in the air, seconds of those with wings open, seconds driven (alive) and metres travelled. */
  air: number;
  glide: number;
  time: number;
  dist: number;
  wheels: number;
  /** Matches per car / arena id. */
  cars: Record<string, number>;
  arenas: Record<string, number>;
  /** By weapon kind ("crash" for collisions). */
  weapons: Record<string, WeaponStat>;
  best: BestMatch | null;
  /** Gun Game: matches, wins and the highest rung finished on (1 up). */
  gun: { matches: number; wins: number; rung: number };
  /** By the other tag's id. */
  vs: Record<string, VsStat>;
}

export function emptyStats(): TagStats {
  return {
    matches: 0,
    wins: 0,
    kills: 0,
    deaths: 0,
    suicides: 0,
    score: 0,
    streak: 0,
    air: 0,
    glide: 0,
    time: 0,
    dist: 0,
    wheels: 0,
    cars: {},
    arenas: {},
    weapons: {},
    best: null,
    gun: { matches: 0, wins: 0, rung: 0 },
    vs: {},
  };
}

export const emptyVs = (): VsStat => ({ matches: 0, kills: 0, deaths: 0, wins: 0, losses: 0 });
export const emptyWeapon = (): WeaponStat => ({ kills: 0, shots: 0, hits: 0 });

/** What a MatchLog reads of the world each tick (the World fits; tests pass less). */
export interface LogWorld {
  dt: number;
  cars: readonly {
    alive: boolean;
    body: { vel: { x: number; y: number; z: number }; airTime: number; wingsOpen: number };
  }[];
}

/** One car's numbers over one match. */
export interface CarLog {
  kills: number;
  deaths: number;
  suicides: number;
  streak: number;
  best: number;
  air: number;
  glide: number;
  time: number;
  dist: number;
  wheels: number;
  weapons: Record<string, WeaponStat>;
  /** Kills of each other car (by car index). */
  killed: number[];
}

const carLog = (n: number): CarLog => ({
  kills: 0,
  deaths: 0,
  suicides: 0,
  streak: 0,
  best: 0,
  air: 0,
  glide: 0,
  time: 0,
  dist: 0,
  wheels: 0,
  weapons: {},
  killed: Array(n).fill(0),
});

/** One battle as it happens. */
export class MatchLog {
  cars: CarLog[];
  ticks = 0;

  constructor(readonly n: number) {
    this.cars = Array.from({ length: n }, () => carLog(n));
  }

  private weapon(car: number, kind: string): WeaponStat {
    return (this.cars[car].weapons[kind] ??= emptyWeapon());
  }

  /** After each world step: its events and a look at every car. */
  tick(w: LogWorld, events: readonly GameEvent[]): void {
    this.ticks++;
    const dt = w.dt;
    w.cars.forEach((c, i) => {
      const L = this.cars[i];
      if (!L || !c.alive) return;
      const v = c.body.vel;
      L.time += dt;
      L.dist += Math.hypot(v.x, v.y, v.z) * dt;
      if (c.body.airTime > 0) {
        L.air += dt;
        if (c.body.wingsOpen > 0.5) L.glide += dt;
      }
    });
    for (const e of events) {
      if (e.type === "fire" && this.cars[e.car]) this.weapon(e.car, e.weapon).shots++;
      else if (e.type === "hit" && e.by >= 0 && e.by !== e.car && this.cars[e.by]) this.weapon(e.by, e.weapon).hits++;
      else if (e.type === "wheelOff" && this.cars[e.car]) this.cars[e.car].wheels++;
      else if (e.type === "kill") {
        const V = this.cars[e.victim];
        if (!V) continue;
        V.deaths++;
        V.streak = 0;
        const K = e.killer >= 0 && e.killer !== e.victim ? this.cars[e.killer] : undefined;
        if (!K) {
          V.suicides++;
          continue;
        }
        K.kills++;
        K.streak++;
        K.best = Math.max(K.best, K.streak);
        K.killed[e.victim]++;
        this.weapon(e.killer, e.weapon === "wreck" ? "crash" : e.weapon).kills++;
      }
    }
  }
}

/** How a finished match ended, per car (the World's cars and `over`). */
export interface MatchEnd {
  arena: string;
  /** The winning team (car id in free-for-all), or -1. */
  winner: number;
  cars: readonly { team: number; model: string; score: number }[];
  /** When it ended (ms since epoch). */
  at: number;
  /** Gun Game: how many rungs the ladder had. */
  gun?: number;
}

const add = (r: Record<string, number>, k: string, n = 1) => (r[k] = (r[k] ?? 0) + n);
/** Best match order: most kills, then a win, then fewest deaths, then most points. */
const better = (a: BestMatch, b: BestMatch | null) =>
  !b || (a.kills - b.kills || Number(a.won) - Number(b.won) || b.deaths - a.deaths || a.score - b.score) > 0;

/** Whether a match counts: finished, and at least one tagged human played (`tags[i]` for the humans' cars). */
export function counts(tags: readonly (string | null)[], end: MatchEnd | null): boolean {
  return !!end && tags.some((t) => !!t);
}

/**
 * Adds a finished match to the tags that played it. `tags[i]` is car i's tag id (null for a guest); cars past the
 * end of `tags` are CPU cars (no tag). `stats(id)` returns the tag's stats to update (created by the caller).
 */
export function foldMatch(
  log: MatchLog,
  end: MatchEnd,
  tags: readonly (string | null)[],
  stats: (id: string) => TagStats | undefined,
): void {
  if (!counts(tags, end)) return;
  const won = (i: number) => end.winner >= 0 && end.cars[i]?.team === end.winner;
  tags.forEach((id, i) => {
    const S = id ? stats(id) : undefined;
    const L = log.cars[i];
    const car = end.cars[i];
    if (!S || !L || !car) return;
    S.matches++;
    if (won(i)) S.wins++;
    S.kills += L.kills;
    S.deaths += L.deaths;
    S.suicides += L.suicides;
    S.score += car.score;
    if (end.gun) {
      S.gun.matches++;
      if (won(i)) S.gun.wins++;
      S.gun.rung = Math.max(S.gun.rung, Math.min(car.score + 1, end.gun));
    }
    S.streak = Math.max(S.streak, L.best);
    S.air += L.air;
    S.glide += L.glide;
    S.time += L.time;
    S.dist += L.dist;
    S.wheels += L.wheels;
    add(S.cars, car.model);
    add(S.arenas, end.arena);
    for (const [k, w] of Object.entries(L.weapons)) {
      const W = (S.weapons[k] ??= emptyWeapon());
      W.kills += w.kills;
      W.shots += w.shots;
      W.hits += w.hits;
    }
    const m: BestMatch = {
      kills: L.kills,
      deaths: L.deaths,
      score: car.score,
      won: won(i),
      car: car.model,
      arena: end.arena,
      at: end.at,
    };
    if (better(m, S.best)) S.best = m;
    tags.forEach((other, j) => {
      if (!other || j === i || other === id) return;
      const V = (S.vs[other] ??= emptyVs());
      V.matches++;
      V.kills += L.killed[j] ?? 0;
      V.deaths += log.cars[j]?.killed[i] ?? 0;
      if (won(i) && !won(j)) V.wins++;
      if (won(j) && !won(i)) V.losses++;
    });
  });
}

// ── what the screens show ──

/** Kills per death (kills when there are no deaths). */
export const kd = (s: Pick<TagStats, "kills" | "deaths">): number => (s.deaths ? s.kills / s.deaths : s.kills);

/** Hits per shot, 0..1 (splash weapons can hit more than one car a shot: capped). */
export const accuracy = (w: WeaponStat): number => (w.shots ? Math.min(1, w.hits / w.shots) : 0);

/** The key with the biggest count (ties: the first in key order), or null. */
export function favourite(r: Record<string, number>): string | null {
  let best: string | null = null;
  for (const k of Object.keys(r).sort()) if (r[k] > 0 && (best === null || r[k] > r[best])) best = k;
  return best;
}

/** The weapon with the most kills (ties: more hits), or null. */
export function favouriteWeapon(s: TagStats): string | null {
  let best: string | null = null;
  for (const k of Object.keys(s.weapons).sort()) {
    const w = s.weapons[k];
    if (!w.kills && !w.hits) continue;
    const b = best ? s.weapons[best] : null;
    if (!b || w.kills > b.kills || (w.kills === b.kills && w.hits > b.hits)) best = k;
  }
  return best;
}
