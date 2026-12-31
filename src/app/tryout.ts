// The battle's firsts gone through behind the loading card: a few staged wrecks, shots, blasts, pickups and respawns with
// the battle's own cars, drawn where nobody sees them, and everything put back (src/app/rewind.ts). A browser reads and
// compiles a function when it is first called: all of a first kill's together were 15 to 25 ms on a slow machine, a frame
// or two lost in the first fight (docs/handoff/perf4-cpu.md; tools/firsts.ts measures it).
import type { Command, GameEvent, World } from "../sim/world.ts";
import { PICKUP_WEAPONS, type PowerKind, type WeaponKind } from "../sim/tuning.ts";

const KINDS: WeaponKind[] = [...PICKUP_WEAPONS, "pea"];
const POWERS: PowerKind[] = ["repair", "shield", "invis"];

/** Ticks a weapon is fired for, and how many of them all there are. */
const EACH = 5;
export const TICKS = EACH * 9;
/** Every so many ticks it is drawn, too. */
export const DRAWN = 15;

/** What to do to the world before tick `n`. */
export function stage(w: World, n: number): void {
  const cars = w.cars;
  if (n === 0) {
    // (nose to tail, so that what is fired hits something)
    for (let i = 1; i < cars.length; i += 2) {
      const a = cars[i - 1].body,
        b = cars[i].body,
        { x, y, z, w: s } = a.q;
      b.q = { ...a.q };
      b.pos = {
        x: a.pos.x + 2 * (x * z + s * y) * 7,
        y: a.pos.y + 2 * (y * z - s * x) * 7,
        z: a.pos.z + (1 - 2 * (x * x + y * y)) * 7,
      };
    }
  }
  const slot = Math.floor(n / EACH);
  for (const c of cars) {
    c.safeUntil = 0;
    if (c.dash) c.dash.charge = 1;
    if (!c.alive) c.respawnAt = Math.min(c.respawnAt, w.time + 0.1);
    if (n % EACH || !c.alive) continue;
    c.weapon = KINDS[(slot + c.id * 2) % KINDS.length];
    c.ammo = 3;
    c.pickup = -1;
    c.nextFire = 0;
    const what = (slot + c.id) % 5;
    if (what === 1) c.shieldUntil = w.time + 0.1;
    if (what === 2) c.invisUntil = w.time + 0.1;
    if (what === 3) c.hp = c.T.car.hp * 0.14;
  }
}

/** ... and after it: a wreck in every slot, one by its own doing now and then, and a blast of every kind. */
export function strike(w: World, n: number): void {
  if (n % EACH !== 2) return;
  const slot = Math.floor(n / EACH),
    v = w.cars[slot % w.cars.length],
    by = slot % 4 === 3 ? v.id : (v.id + 1) % w.cars.length;
  const kind = KINDS[slot % KINDS.length];
  if (kind !== "pea" && kind !== "gatling" && kind !== "ram") w.explode(v.body.pos, 6, 5, 1, by, kind);
  w.kill(v, by, by === v.id ? "wreck" : kind);
}

/** What does not come about by itself in so short a time. */
export function rest(w: World, n: number): GameEvent[] {
  if (n % EACH !== 3) return [];
  const slot = Math.floor(n / EACH),
    car = slot % w.cars.length,
    pos = { ...w.cars[car].body.pos },
    kind = KINDS[slot % KINDS.length];
  return [
    { type: "pickup", car, kind: slot % 2 ? POWERS[(slot >> 1) % 3] : kind, pos },
    { type: "impact", pos, normal: { x: 0, y: 1, z: 0 }, kind },
    { type: "bounce", pos, speed: 4 },
    { type: "crash", car, other: (car + 1) % w.cars.length, speed: 12, pos },
    { type: "scrape", car, speed: 9, pos },
    { type: "land", car, speed: 9 },
    { type: "wings", car, open: slot % 2 === 0 },
    { type: "wingboost", car, pos },
    { type: "dash", car, pos, x: 0, z: 1, air: slot % 2 === 0 },
    { type: "wheelOff", car, wheel: slot % 4, pos },
    { type: "disarm", car, pos },
    { type: "fizzle", owner: car, pos },
    { type: "empty", car, kind },
  ];
}

export const drive = (c: Command, n: number): Command => ({
  ...c,
  fire: true,
  throttle: 1,
  wings: n % 20 > 10,
  boost: n % 20 === 4,
});
