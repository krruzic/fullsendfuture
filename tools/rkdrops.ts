// Road Kill: drives a car off every open stretch of the overpass rails (three cars, three speeds, two angles) and
// prints how it comes down: on its wheels again within 4 s, hit points lost, and whether it drives on afterwards.
//   node --experimental-transform-types tools/rkdrops.ts [--v]
import { BATTLE_ARENAS } from "../src/sim/arenas/battle.ts";
import { upOf, wheelsDown } from "../src/sim/car.ts";
import { qYaw } from "../src/sim/math.ts";
import { defaultTuning } from "../src/sim/tuning.ts";
import { IDLE, World } from "../src/sim/world.ts";
import { OPEN_RAILS } from "../src/sim/arenas/roadkillDress.ts";

const def = BATTLE_ARENAS.roadkill;
const V = process.argv.includes("--v");
for (const g of OPEN_RAILS.flatMap((r) => r.gaps.map(([a, b, kind]) => ({ ...r, a, b, kind })))) {
  let n = 0,
    fell = 0,
    ok = 0,
    dead = 0,
    lost = 0;
  const ends: string[] = [];
  for (const car of ["glider", "interceptor", "stomper"])
    for (const v of [8, 18, 30])
      for (const ang of [25, 90])
        for (const dir of ang === 90 ? [1] : [1, -1]) {
          const mid = (g.a + g.b) / 2,
            a = (ang * Math.PI) / 180;
          // heading: along the edge turned `ang` toward the outside; started 5 m in from the edge
          const u = Math.cos(a) * dir,
            o = Math.sin(a) * g.out;
          const hx = g.alongX ? u : o,
            hz = g.alongX ? o : u;
          const back = 5;
          const eu = mid - (Math.cos(a) / Math.sin(a)) * dir * back,
            ev = g.edge - g.out * back;
          const w = new World({ arena: def, players: [{ team: 0, car }], seed: 1, tuning: defaultTuning() });
          const c = w.cars[0],
            b = c.body;
          b.pos = { x: g.alongX ? eu : ev, y: g.y + 0.8, z: g.alongX ? ev : eu };
          b.q = qYaw(Math.atan2(hx, hz));
          b.vel = { x: hx * v, y: 0, z: hz * v };
          const hp = c.hp;
          let down = -1;
          let stuck = 0;
          for (let i = 0; i < 60 * 7; i++) {
            // (once down it brakes, then drives off in a curve)
            const brake = down >= 0 && i <= 240 && Math.hypot(b.vel.x, b.vel.z) > 2 ? 1 : 0;
            w.step([{ ...IDLE, throttle: i < 30 ? 0.6 : i > 240 ? 1 : 0, steer: i > 240 ? 0.4 : 0, brake }]);
            if (!c.alive) break;
            if (down < 0 && b.pos.y < g.y - 2 && wheelsDown(b) >= 3 && upOf(b.q).y > 0.7) down = i / 60;
            if (i > 330) stuck = Math.max(stuck, Math.hypot(b.vel.x, b.vel.z));
          }
          n++;
          if (b.pos.y < g.y - 2) fell++;
          if (!c.alive) dead++;
          else if (down >= 0 && stuck > 4) ok++;
          else
            ends.push(
              `${car}/${v}/${ang * dir} at ${b.pos.x.toFixed(0)},${b.pos.y.toFixed(1)},${b.pos.z.toFixed(0)} down ${down.toFixed(1)} v ${stuck.toFixed(0)}`,
            );
          lost = Math.max(lost, hp - c.hp);
        }
  console.log(
    `${g.alongX ? "viaduct" : "flyover"} edge ${g.edge} ${g.a}..${g.b} ${g.kind}: fell ${fell}/${n}, drove on ${ok}, wrecked ${dead}, worst hp lost ${lost.toFixed(0)}`,
  );
  if (V) for (const e of ends) console.log("    " + e);
}
