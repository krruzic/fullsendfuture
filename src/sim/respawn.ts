// Where a wrecked car comes back: a random point of the arena's (its start spawns and ArenaDef.respawns), drawn from
// the match's generator at the moment of the wreck, so every machine agrees and the camera can fly there during the
// countdown (src/view/respawnCam.ts). The safety check is light, the maps are small: a point is passed over only when
// something is wrong with it right now (`respawnDanger`); all the others can come up, the safer half a little more
// often. When every point has something wrong, the least bad one.
import { dist, dot, len, qYaw, sub, v3, type Quat, type V3 } from "./math.ts";
import { sizeOf, type Car, type World } from "./world.ts";

/** The place a wrecked car will come back at. */
export interface Dest {
  /** Index into respawnPoints(). */
  spot: number;
  pos: V3;
  /** Radians. */
  yaw: number;
}

export const destQuat = (d: Dest): Quat => qYaw(d.yaw);

type Point = { p: [number, number, number]; yaw: number };
const lists = new WeakMap<object, Point[]>();

/** Every point of an arena a car can come back at: the start spawns first. */
export function respawnPoints(def: { spawns: Point[]; respawns?: Point[] }): Point[] {
  if (!def.respawns?.length) return def.spawns;
  let l = lists.get(def);
  if (!l) lists.set(def, (l = [...def.spawns, ...def.respawns]));
  return l;
}

/** What can be wrong with a point, worst first (the numbers only rank them). */
const HAZARD = 1000,
  TAKEN = 500,
  BLAST = 300,
  ENEMY = 100,
  RESERVED = 60,
  DIED = 20,
  HILL = 10;
/** From here on a point won't do at the last moment before the car appears (a car or a mine on it, lava, the ring). */
export const BLOCKED = BLAST;
/** From here on it is worth changing while the camera can still turn to another. */
export const RISKY = ENEMY;

/** How bad point `i` is for this car right now; 0: nothing wrong. */
export function respawnDanger(w: World, car: Car, i: number): number {
  const s = respawnPoints(w.spec.arena)[i];
  const p = v3(s.p[0], s.p[1] + 0.6, s.p[2]);
  const R = w.T.rules;
  let bad = 0;
  const room = R.respawnRoom * Math.max(1, car.T.car.size);
  const hazard = w.mods.spawnPenalty(p);
  if (hazard > 0) bad += HAZARD + hazard;
  if (w.slideOn(p.x, p.z)) bad += HAZARD;
  for (const o of w.cars) {
    if (o === car) continue;
    if (!o.alive) {
      if (o.dest && dist(o.dest.pos, p) < room) bad += RESERVED;
      continue;
    }
    const to = sub(p, o.body.pos);
    const d = len(to);
    if (d < room) bad += TAKEN;
    if (!w.enemies(car, o)) continue;
    if (d < R.respawnClear) bad += ENEMY + (R.respawnClear - d);
    else {
      // driving straight at it
      const v = len(o.body.vel);
      if (v > 8 && d < v * R.respawnAhead && dot(to, o.body.vel) > 0.94 * d * v) bad += ENEMY;
    }
  }
  for (const m of w.mines) if (dist(m.pos, p) < w.T.weapons.mine.radius * sizeOf(m) + car.T.car.size) bad += BLAST;
  for (const q of w.shots) {
    // a shot that passes close by within the next moment
    const to = sub(p, q.pos);
    const v2 = dot(q.vel, q.vel);
    const t = v2 > 1e-6 ? Math.max(0, Math.min(R.respawnAhead, dot(to, q.vel) / v2)) : 0;
    if (len(sub(to, v3(q.vel.x * t, q.vel.y * t, q.vel.z * t))) < 5) bad += BLAST;
  }
  for (const s of w.waves) if (dist(s.pos, p) < w.T.weapons.sonic.harmRadius * sizeOf(s)) bad += BLAST;
  for (const m of w.match.warns) if (dist(m.pos, p) < m.r + 2) bad += BLAST;
  if (dist(car.body.pos, p) < R.respawnClear) bad += DIED;
  const H = w.match.hill;
  if (H && dist(H.pos, p) < H.r) bad += HILL;
  return bad;
}

/** How far the nearest enemy is, further when none can see the point. */
function safety(w: World, car: Car, s: Point): number {
  const p = v3(s.p[0], s.p[1] + 0.6, s.p[2]);
  let far = 1e6;
  for (const o of w.cars) {
    if (!o.alive || !w.enemies(car, o)) continue;
    const eye = v3(o.body.pos.x, o.body.pos.y + 0.6, o.body.pos.z);
    far = Math.min(far, dist(o.body.pos, p) + (w.arena.world.clear(eye, p) ? 0 : w.T.rules.spawnHidden));
  }
  return far;
}

/** Draws the point this car comes back at. `near`: a change of plan, take one of the three good ones nearest to it. */
export function pickRespawn(w: World, car: Car, near?: V3): Dest {
  const pts = respawnPoints(w.spec.arena);
  const all = pts.map((s, spot) => ({ s, spot, bad: respawnDanger(w, car, spot) }));
  let ok = all.filter((x) => x.bad === 0);
  if (!ok.length) {
    const least = Math.min(...all.map((x) => x.bad));
    ok = all.filter((x) => x.bad === least);
  }
  if (near) {
    const d = (x: { s: Point }) => dist(v3(...x.s.p), near);
    ok = ok.sort((a, b) => d(a) - d(b) || a.spot - b.spot).slice(0, 3);
  }
  const ranked = ok
    .map((x) => ({ ...x, safe: safety(w, car, x.s) }))
    .sort((a, b) => b.safe - a.safe || a.spot - b.spot);
  const half = Math.ceil(ranked.length / 2);
  const weight = (i: number) => (i < half ? w.T.rules.respawnSafer : 1);
  let r = w.rng.next() * ranked.reduce((s, _, i) => s + weight(i), 0);
  let k = 0;
  while (k < ranked.length - 1 && (r -= weight(k)) >= 0) k++;
  const { s, spot } = ranked[k];
  return { spot, pos: v3(...s.p), yaw: (s.yaw * Math.PI) / 180 };
}
