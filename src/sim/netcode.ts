// What online lockstep (src/app/net.ts, @kindling/net) needs from the sim: the Command codec (one integer per car per
// tick: sticks and pedals in thousandths, buttons as bits; the host steps on the unpacked commands too, so every
// machine feeds the World the same numbers) and the World's section hashes (cars, shots, mines, pickups, match + lifts, rng,
// clock: a desync report says which part diverged). Exact float bits are hashed: identical sims hash identically,
// and any difference at all is a desync.
import { Hasher, sectionHashes, type SectionHashes } from "@kindling/core";
import { IDLE, type Command, type World } from "./world.ts";

const q = (v: number, lo: number) => {
  const r = Math.round((Number.isFinite(v) ? Math.max(lo, Math.min(1, v)) : 0) * 1000);
  return r === 0 ? 0 : r;
};

/** One past the largest command without the boost. */
const BOOST = 2001 * 1001 * 1001 * 2001 * 64;

/** A command as one non-negative integer (< 2^49). */
export function packCommand(c: Command): number {
  const s = q(c.steer, -1) + 1000;
  const t = q(c.throttle, 0);
  const b = q(c.brake, 0);
  const p = q(c.pitch, -1) + 1000;
  const f =
    (c.handbrake ? 1 : 0) |
    (c.wings ? 2 : 0) |
    (c.fire ? 4 : 0) |
    (c.drop ? 8 : 0) |
    (c.shiftUp ? 16 : 0) |
    (c.shiftDown ? 32 : 0);
  // (the boost over everything else: a battle without it sends what it always did)
  return (((s * 1001 + t) * 1001 + b) * 2001 + p) * 64 + f + (c.boost ? BOOST : 0);
}

export function unpackCommand(n: number): Command {
  if (!Number.isSafeInteger(n) || n < 0) return { ...IDLE };
  const boost = n >= BOOST;
  if (boost) n -= BOOST;
  const f = n % 64;
  let r = (n - f) / 64;
  const p = r % 2001;
  r = (r - p) / 2001;
  const b = r % 1001;
  r = (r - b) / 1001;
  const t = r % 1001;
  const s = (r - t) / 1001;
  return {
    steer: (s - 1000) / 1000,
    throttle: t / 1000,
    brake: b / 1000,
    pitch: (p - 1000) / 1000,
    handbrake: (f & 1) !== 0,
    wings: (f & 2) !== 0,
    fire: (f & 4) !== 0,
    drop: (f & 8) !== 0,
    shiftUp: (f & 16) !== 0,
    shiftDown: (f & 32) !== 0,
    boost,
  };
}

/** Several inputs within one tick -> one: the newest sticks and buttons, a drop / shift pressed in any of them. An
 * empty queue (a slow frame spanning two ticks) holds the last command, without its presses. */
export function mergeCommands(queue: Command[], last: Command): Command {
  if (!queue.length) return { ...last, drop: false, shiftUp: false, shiftDown: false, boost: false };
  return {
    ...queue[queue.length - 1],
    drop: queue.some((c) => c.drop),
    shiftUp: queue.some((c) => c.shiftUp),
    shiftDown: queue.some((c) => c.shiftDown),
    boost: queue.some((c) => c.boost),
  };
}

export const commandCodec = {
  pack: packCommand,
  unpack: unpackCommand,
  merge: mergeCommands,
  idle: IDLE,
};

/** The World's state in named sections (exact floats). */
export function worldSections(w: World): SectionHashes {
  return sectionHashes(
    {
      cars: (h) =>
        h.arr(w.cars, (h, c) => {
          h.value(c.body);
          h.f(c.hp).bool(c.alive).f(c.respawnAt).value(c.dest).str(c.weapon).f(c.ammo).i32(c.pickup).f(c.nextFire);
          h.f(c.shieldUntil).f(c.invisUntil).f(c.revealUntil).f(c.safeUntil).f(c.oozeUntil).f(c.oozeAt);
          h.f(c.score).i32(c.kills).i32(c.deaths).i32(c.lastHitBy).f(c.lastHitAt).f(c.upsideT).f(c.stuckT);
          h.str(c.model).i32(c.team);
          if (c.dash) h.value(c.dash);
        }),
      shots: (h) => h.value(w.shots),
      mines: (h) => h.value(w.mines).value(w.waves),
      pickups: (h) => h.value(w.pickups).value(w.powers),
      match: (h) => h.value(w.match).value(w.over).value(w.lifts),
      rng: (h) => h.u32(w.rng.state),
      clock: (h) => h.u32(w.tick).f(w.time).f(w.simDt),
    },
    w.tick,
  );
}

/** One uint32 for the whole World. */
export function worldHash(w: World): number {
  return worldSections(w).total;
}

export { Hasher };
