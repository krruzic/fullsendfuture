// Atomic's ooze (World.ooze, tuning `ooze`): what a crossing costs, that it stops after `linger`, that a shield takes its
// share, that the kill goes to whoever knocked the car in, and that the drivers' grid goes round it.
import { BATTLE_ARENAS } from "../src/sim/arenas/battle.ts";
import { ATOMIC_OOZE, oozeDepth } from "../src/sim/arenas/ooze.ts";
import { newCarBody } from "../src/sim/car.ts";
import { qYaw, v3 } from "../src/sim/math.ts";
import { worldHash } from "../src/sim/netcode.ts";
import { defaultTuning } from "../src/sim/tuning.ts";
import { IDLE, World, type GameEvent } from "../src/sim/world.ts";

type Test = (name: string, f: () => void) => void;
type Ok = (c: unknown, msg: string) => void;
type Eq = <T>(a: T, b: T, msg: string) => void;

/** A car driven through pool k along x at `v` m/s, watched for `secs`. */
function cross(k: number, v: number, secs: number, before?: (w: World) => void): { w: World; ev: GameEvent[] } {
  const T = defaultTuning();
  T.rules.spawnShield = 0;
  const w = new World({ arena: BATTLE_ARENAS.atomic, players: [{ team: 0 }, { team: 1 }], seed: 4, tuning: T });
  const c = w.cars[0],
    [x, z] = ATOMIC_OOZE[k].at;
  c.body = newCarBody(c.T, v3(x - 10, 0.7, z), qYaw(Math.PI / 2));
  c.body.vel = v3(v, 0, 0);
  before?.(w);
  const ev: GameEvent[] = [];
  for (let t = 0; t < secs; t += w.dt) {
    w.step([{ ...IDLE, throttle: 0.6 }, { ...IDLE }]);
    ev.push(...w.events);
  }
  return { w, ev };
}
const bites = (ev: GameEvent[]) => ev.filter((e) => e.type === "hit" && e.weapon === "ooze" && e.car === 0);

export function oozeTests(test: Test, ok: Ok, eq: Eq): void {
  test("ooze: a crossing with its after-burn costs 10 to 16 of a stock car's 100", () => {
    for (const k of [0, 1])
      for (const v of [15, 20, 28]) {
        const { w, ev } = cross(k, v, 3.4),
          lost = bites(ev).length * w.T.ooze.damage;
        ok(lost >= 10 && lost <= 16, `pool ${k} at ${v} m/s: ${lost}`);
        ok(w.time > w.cars[0].oozeUntil, "burnt off");
      }
  });
  test("ooze: a shield takes its share, the same run gives the same world", () => {
    const shield = (w: World) => void (w.cars[0].shieldUntil = 99);
    const a = cross(0, 20, 3, shield),
      b = cross(0, 20, 3, shield);
    eq(worldHash(a.w), worldHash(b.w), "same world");
    const S = a.w.T.powerups.shield.damageScale * a.w.T.ooze.damage;
    ok(bites(a.ev).length > 3 && Math.abs(100 - a.w.cars[0].hp - bites(a.ev).length * S) < 1e-6, `${a.w.cars[0].hp}`);
  });
  test("ooze: a car knocked into it dies as its attacker's kill", () => {
    const { ev } = cross(0, 20, 2, (w) => {
      w.cars[0].hp = 3;
      w.markHit(w.cars[0], 1, "crash");
    });
    const kill = ev.find((e) => e.type === "kill");
    ok(kill?.type === "kill" && kill.killer === 1 && kill.forced === "ooze", JSON.stringify(kill));
  });
  test("ooze: what a wheel touches is the outline drawn", () => {
    const { w } = cross(0, 0, 0);
    for (const p of ATOMIC_OOZE)
      for (let x = -9; x <= 9; x += 0.75)
        for (let z = -9; z <= 9; z += 0.75) {
          const d = oozeDepth(p, x, z);
          if (Math.abs(d) < 0.35) continue;
          const hit = w.arena.world.raycast({ x: p.at[0] + x, y: 0.5, z: p.at[1] + z }, { x: 0, y: -1, z: 0 }, 1);
          if (hit) eq(hit.surface === 2, d < 0, `at ${x}, ${z} (${d.toFixed(2)} m)`);
        }
  });
}
