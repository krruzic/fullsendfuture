// When a CPU driver (src/sim/bot.ts) pulls the trigger: per weapon, would a round fired now hit someone? The cones are
// the round's own geometry (the aim assist's or the homing's reach plus the angle the target's body fills at that
// distance), so they open up at point-blank and close with range. Skill widens them on EASY (it shoots at things it
// will miss) and keeps HARD to shots that land. Deterministic; reads the World only.
import * as dm from "./dmath.ts";
import { fwdOf, leftOf } from "./car.ts";
import { dist, dot, len, sub, type V3 } from "./math.ts";
import type { WeaponKind } from "./tuning.ts";
import type { Car, World } from "./world.ts";

const RAD = Math.PI / 180;
/** Half the body a round has to find (m; the sim's hit radius is 1.7). */
const BODY = 1.5;

/** How fast a round of this weapon travels from a car doing `v` forward (m/s; 0: nothing to lead with). */
export function roundSpeed(w: World, kind: WeaponKind, v: number): number {
  const W = w.T.weapons;
  switch (kind) {
    case "pea":
    case "gatling":
    case "plasma":
    case "rocket":
    case "grenade":
      return W[kind].speed + Math.max(0, v);
    default:
      return 0;
  }
}

/** Where `o` will be when a round from `from` at `speed` gets there. */
export function leadPoint(from: V3, o: Car, speed: number): V3 {
  const t = speed > 0 ? dist(o.body.pos, from) / speed : 0;
  const p = o.body.pos,
    v = o.body.vel;
  return { x: p.x + v.x * t, y: p.y, z: p.z + v.z * t };
}

/** The enemy worth firing at right now with what this car holds, or null. `sense`: invisible cars this close count. */
export function shotAt(w: World, car: Car, skill: number, sense = 0): Car | null {
  const kind = car.weapon;
  if (kind === "ram") return null;
  const W = w.T.weapons;
  const b = car.body;
  const f = fwdOf(b.q),
    l = leftOf(b.q);
  const from = { x: b.pos.x + f.x * 2, y: b.pos.y + 0.6, z: b.pos.z + f.z * 2 };
  const v = Math.max(0, dot(b.vel, f));
  const speed = roundSpeed(w, kind, v);
  const sloppy = 1 + 0.9 * Math.max(0, 0.7 - skill);
  let best: Car | null = null,
    bestD = Infinity;
  for (const o of w.cars) {
    if (!o.alive || !w.enemies(car, o)) continue;
    const d = dist(o.body.pos, b.pos);
    if (d >= bestD || (w.invisible(o) && d > sense)) continue;
    // (nobody but a beginner empties a real weapon into a respawn shield)
    if (kind !== "pea" && skill > 0.5 && w.time < o.safeUntil - 0.2) continue;
    if (!hits(o, d)) continue;
    [best, bestD] = [o, d];
  }
  return best;

  function hits(o: Car, d: number): boolean {
    if (kind === "sonic") {
      const S = W.sonic,
        k = car.T.car.size;
      if (d >= k * S.harmRadius * (skill > 0.8 ? 0.45 : 0.55)) return false;
      if (skill < 0.5 || w.time < o.shieldUntil || car.hp < 0.4 * car.T.car.hp) return true;
      // right beside them it is a kill: with one about to be that close, wait for it (a beginner lets go at once)
      const r = sub(o.body.pos, b.pos),
        u = sub(o.body.vel, b.vel);
      const at = (t: number) => dm.hypot(r.x + u.x * t, r.y + u.y * t, r.z + u.z * t);
      if (at(0.15) < S.core * k) return true;
      return ![0.3, 0.5, 0.7, 0.9].some((t) => at(t) < S.core * 0.9 * k);
    }
    if (kind === "mine") {
      // someone on the tail, close enough to run into it
      const back = dot(sub(o.body.pos, b.pos), f);
      // (Gun Game: the mines never run out, but a new one costs an old one: spread them, and drop them across the line
      // of anyone about to come by, not only of whoever is on the tail)
      if (w.match.gun) {
        if (w.mines.some((m) => m.owner === car.id && dist(m.pos, b.pos) < 7)) return false;
        const to = { x: b.pos.x - f.x * 3.5 - o.body.pos.x, y: 0, z: b.pos.z - f.z * 3.5 - o.body.pos.z };
        const ov = { x: o.body.vel.x, y: 0, z: o.body.vel.z };
        const v2 = dot(ov, ov);
        const at = dot(to, ov) / Math.max(1, v2);
        const miss = dm.hypot(to.x - ov.x * at, to.z - ov.z * at);
        if (v2 > 36 && at > W.mine.arm && at < 2.2 && miss < 3 && Math.abs(o.body.pos.y - b.pos.y) < 3) return true;
      }
      return d < 28 && back < -0.7 * d && (d < 9 || dot(o.body.vel, sub(b.pos, o.body.pos)) > 4 * d);
    }
    const p = leadPoint(from, o, speed);
    const to = sub(p, from);
    const z = dot(to, f);
    const at = Math.max(1, len(to));
    const yaw = Math.abs(dm.atan2(dot(to, l), z));
    const body = dm.atan2(BODY * o.T.car.size, at);
    const pitch = Math.abs(dm.atan2(to.y - f.y * at, at));
    /** Inside `deg` plus the target's own width, no further than `far`, and in sight. */
    const cone = (deg: number, far: number, tall = 8) =>
      d < far &&
      yaw < (deg * RAD + body) * sloppy &&
      pitch < tall * RAD + body &&
      w.arena.world.clear(from, o.body.pos) &&
      w.arena.world.clear(from, p);
    switch (kind) {
      case "pea":
        return cone(W.pea.aimDeg * 0.9, 90);
      case "gatling":
        return cone(W.gatling.aimDeg, 70);
      case "plasma":
        return cone(W.plasma.aimDeg * 0.7, 40 + 30 * Math.max(0, skill - 0.7) * 4);
      case "rocket": {
        // three one-shot rounds: not into a shield, and not at the very end of the motor's reach
        const few = car.ammo > 0 && skill > 0.5;
        if (few && w.time < o.shieldUntil) return false;
        // it comes round a little on the way (turn x flight time), while the motor burns
        return cone(
          Math.min(12, W.rocket.aimDeg + (d / speed) * W.rocket.turn * 0.4 * (1 / RAD)),
          speed * W.rocket.burn * (few ? 0.8 : 1),
        );
      }
      case "missile": {
        // homes hard, but leaves the pod straight: a clear lane first, and room to come round
        const lane = { x: from.x + f.x * 10, y: from.y + 0.5, z: from.z + f.z * 10 };
        return (
          d > 5 && cone(d < 14 ? 6 : W.missile.lockDeg * 0.8, 120, 25) && w.arena.world.clear(from, d < 10 ? p : lane)
        );
      }
      case "grenade":
        // the lob goes off near them (proximity); or banked round a corner at someone close
        return (
          (d < 50 &&
            z > 0 &&
            yaw < (3 * RAD + dm.atan2(W.grenade.proximity * 0.8, at)) * sloppy &&
            w.arena.world.clear(from, o.body.pos)) ||
          (d < 26 && z > 0 && yaw < 0.6 && !w.arena.world.clear(from, o.body.pos))
        );
    }
    return false;
  }
}

/** A good place to leave a mine: over a pickup or power-up spot, with none lying there yet. */
export function mineSpot(w: World, car: Car): boolean {
  const p = car.body.pos;
  if (dot(car.body.vel, car.body.vel) < 60) return false;
  const near = (q: V3) => Math.abs(q.y - p.y) < 3 && dm.hypot(q.x - p.x, q.z - p.z) < 5;
  if (
    !w.pickups.some((k) => k.id !== car.pickup && near(k.pos)) &&
    !w.powers.some((k) => w.time >= k.readyAt && near(w.powerPos(k)))
  )
    return false;
  return !w.mines.some((m) => dist(m.pos, p) < 14);
}
