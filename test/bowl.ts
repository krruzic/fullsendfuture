// Atomic's bowl ridden in the real sim (tools/bowlride.ts prints the whole table): a car holds a line on the bank at any
// speed with its wheels down, and one that goes over the lip comes back down on them.
import { ATOMIC_BOWL, BATTLE_ARENAS, bowlAt } from "../src/sim/arenas/battle.ts";
import { leftOf, upOf, wheelsDown, type CarBody } from "../src/sim/car.ts";
import { qYaw } from "../src/sim/math.ts";
import { defaultTuning } from "../src/sim/tuning.ts";
import { IDLE, World } from "../src/sim/world.ts";

const def = { ...BATTLE_ARENAS.atomic, weapons: [] };
// (only the bowl and the floor: the pieces on the ring are another matter)
const bare = { ...def, prims: def.prims.filter((p) => p.tag === "bowl" || (p.t === "poly" && p.h === 2)) };

function world(car: string) {
  return new World({ arena: bare, players: [{ team: 0, car }], seed: 1, tuning: defaultTuning() });
}
const polar = (p: { x: number; z: number }) => Math.hypot(p.x, p.z);

export function hold(car: string, v: number, h: number, each?: (w: World) => void) {
  const w = world(car);
  const b = w.cars[0].body;
  b.pos = { x: ATOMIC_BOWL.foot - 6, y: 1, z: 0 };
  b.q = qYaw(0);
  b.vel = { x: 0, y: 0, z: v };
  let lo = 99,
    hi = -99,
    off = 0,
    hits = 0,
    worst = 0,
    n = 0,
    minV = 999,
    sum = 0,
    tilt = 0;
  for (let k = 0; k < 60 * 24; k++) {
    const r = polar(b.pos);
    const s = bowlAt(Math.max(0.01, b.pos.y - 0.6)).slope * (Math.PI / 180);
    // up the slope: outward cos, up sin
    const o = { x: b.pos.x / r, z: b.pos.z / r };
    const upS = { x: o.x * Math.cos(s), y: Math.sin(s), z: o.z * Math.cos(s) };
    const sp = Math.hypot(b.vel.x, b.vel.y, b.vel.z);
    const climb = (b.vel.x * upS.x + b.vel.y * upS.y + b.vel.z * upS.z) / Math.max(5, sp);
    const want = Math.max(-0.3, Math.min(0.3, (h - (b.pos.y - 0.6)) * 0.06));
    const l = leftOf(b.q);
    const side = l.x * upS.x + l.y * upS.y + l.z * upS.z > 0 ? -1 : 1;
    const e = want - climb;
    const steer = side * Math.sign(e) * Math.min(1, Math.abs(e) * 5) ** 0.5;
    w.step([{ ...IDLE, throttle: sp < v ? 1 : 0, brake: sp > v + 3 ? 0.3 : 0, steer }]);
    each?.(w);
    if (k > 60 * 6) {
      n++;
      lo = Math.min(lo, b.pos.y);
      hi = Math.max(hi, b.pos.y);
      sum += sp;
      minV = Math.min(minV, sp);
      if (wheelsDown(b) < 4) off++;
      if (b.bodyContact) (hits++, (worst = Math.max(worst, b.impact)));
      tilt = Math.max(tilt, 1 - upOf(b.q).y);
    }
  }
  return { lo, hi, off: (off / n) * 100, hits: (hits / n) * 100, worst, v: sum / n, minV, tilt };
}

export function climb(car: string, v: number, deg: number, trace?: (t: number, b: CarBody) => void) {
  const w = world(car);
  const c = w.cars[0],
    b = c.body;
  const a = (deg * Math.PI) / 180;
  b.pos = { x: ATOMIC_BOWL.foot - 14, y: 0.95, z: 0 };
  // travelling at `deg` to the wall's line (90 = straight at it)
  b.q = qYaw(a);
  b.vel = { x: Math.sin(a) * v, y: 0, z: Math.cos(a) * v };
  let top = 0,
    air = 0,
    maxAir = 0,
    hops = 0,
    hit = 0,
    roof = 0,
    back = -1,
    vBack = 0,
    crest = false,
    dv = 0;
  let t = 0;
  for (; t < 12; t += w.dt) {
    const over = polar(b.pos) > ATOMIC_BOWL.foot;
    if (b.vel.y < -0.5 && b.pos.y > 1.5) crest = true;
    const l = leftOf(b.q);
    // steer down once past the top
    const out = (l.x * b.pos.x + l.z * b.pos.z) / polar(b.pos);
    const cool = b.rightCool;
    w.step([{ ...IDLE, throttle: 1, steer: over && b.pos.y > 3 && deg < 80 ? (out > 0 ? 0.6 : -0.6) : 0 }]);
    if (b.rightCool > cool) hops++;
    if (!c.alive) return { top, maxAir, hops, hit, roof, back: -2, vBack: 0, dv };
    top = Math.max(top, b.pos.y);
    air = wheelsDown(b) === 0 ? air + w.dt : 0;
    maxAir = Math.max(maxAir, air);
    if (b.bodyContact) hit = Math.max(hit, b.impact);
    roof = Math.max(roof, b.roofHit);
    trace?.(t, b);
    if (crest && polar(b.pos) < ATOMIC_BOWL.foot && wheelsDown(b) >= 3 && upOf(b.q).y > 0.95) {
      back = t;
      vBack = Math.hypot(b.vel.x, b.vel.z);
      break;
    }
  }
  return { top, maxAir, hops, hit, roof, back, vBack, dv };
}

type T = (name: string, f: () => void) => void;
type Ok = (c: unknown, msg: string) => void;

export function bowlTests(test: T, ok: Ok): void {
  test("bowl: a car holds a line on the bank, low and high, with its wheels down", () => {
    for (const [car, v] of [
      ["interceptor", 15],
      ["apex", 36],
      ["stomper", 45],
    ] as const)
      for (const h of [3, 9]) {
        const r = hold(car, v, h);
        ok(r.lo > h - 1 && r.hi < h + 2, `${car} at ${v}, ${h} m up: ${r.lo.toFixed(1)}..${r.hi.toFixed(1)}`);
        ok(r.off < 1 && r.hits < 1 && r.minV > v - 1, `${car} at ${v}, ${h} m up: lost the bank`);
      }
  });
  test("bowl: over the lip and back down on the wheels, no righting hop in the middle of it", () => {
    for (const [car, v, deg] of [
      ["interceptor", 25, 45],
      ["apex", 35, 60],
      ["stomper", 45, 30],
      ["interceptor", 35, 90],
    ] as const) {
      const r = climb(car, v, deg);
      ok(r.top > 14 && r.top < 32, `${car} at ${v}, ${deg} deg: ${r.top.toFixed(0)} m up`);
      ok(r.back > 0 && !r.hops && !r.roof, `${car} at ${v}, ${deg} deg: did not come back on its wheels`);
    }
  });
}
