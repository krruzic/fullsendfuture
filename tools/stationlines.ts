// The Station's lines, driven by every car: the hall's loop both ways, the platforms' grand loop over four jumps, every
// jump, every way between the floors, and the boost ramps from a crawl to flat out (no trains: test/station.ts has those).
// A steering-only driver holds full throttle and brakes only for a turn the tyres won't hold. Per line: runs that
// finished, the time, the lowest and mean speed, bumps (4 m/s lost in 0.1 s without the brake), how wide it ran.
//   node --experimental-transform-types tools/stationlines.ts [--only=name] [--v]
import { boostRampRuns, LINES } from "./lib/stationLines.ts";
import { BATTLE_ARENAS } from "../src/sim/arenas/battle.ts";
import { wheelsDown } from "../src/sim/car.ts";
import { CAR_IDS } from "../src/sim/cars.ts";
import { qYaw, rotInv } from "../src/sim/math.ts";
import { defaultTuning } from "../src/sim/tuning.ts";
import { IDLE, World } from "../src/sim/world.ts";

const flag = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
const verbose = process.argv.includes("--v");
const T = defaultTuning();
T.train.first = 1e9;
type P = [number, number];
let bad = 0;
const world = (car: string) =>
  new World({ arena: BATTLE_ARENAS.station, players: [{ team: 0, car }], seed: 1, tuning: T });

for (const L of LINES.filter((l) => !flag("only") || l.name.includes(flag("only")!))) {
  const pts: P[] = (L.loop ? [...L.pts, L.pts[0]] : L.pts).map(([e, n]) => [-e, n]);
  const cum = [0];
  for (let i = 1; i < pts.length; i++)
    cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const total = cum[cum.length - 1];
  const at = (s: number): P => {
    s = L.loop ? ((s % total) + total) % total : Math.min(Math.max(0, s), total);
    let i = 1;
    while (i < cum.length - 1 && cum[i] < s) i++;
    const f = (s - cum[i - 1]) / (cum[i] - cum[i - 1] || 1);
    return [pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * f, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * f];
  };
  let done = 0,
    bumps = 0,
    min = 99,
    mean = 0,
    wide = 0,
    secs = 0;
  const log: string[] = [];
  for (const car of CAR_IDS) {
    const w = world(car);
    const b = w.cars[0].body;
    const p0 = at(0),
      p1 = at(3);
    const yaw = Math.atan2(p1[0] - p0[0], p1[1] - p0[1]);
    b.pos = { x: p0[0], y: L.y + 1, z: p0[1] };
    b.q = qYaw(yaw);
    b.vel = { x: Math.sin(yaw) * L.v0, y: 0, z: Math.cos(yaw) * L.v0 };
    let s = 0,
      cool = 0,
      sum = 0,
      n = 0,
      ok = false,
      lastBrake = -99,
      i = 0;
    const hist: number[] = [];
    const goal = L.loop ? total * (L.laps ?? 2) : total - 4;
    for (; i < 60 * 60; i++) {
      let best = 1e9,
        bs = s;
      for (let d = -2; d < 8; d += 0.5) {
        const q = at(s + d),
          e = Math.hypot(q[0] - b.pos.x, q[1] - b.pos.z);
        if (e < best) ((best = e), (bs = s + d));
      }
      s = L.loop ? bs : Math.max(0, bs);
      if (s > goal) {
        ok = L.end === undefined || Math.abs(b.pos.y - L.end) < 5;
        break;
      }
      const v = Math.hypot(b.vel.x, b.vel.z);
      const q = at(s + 4 + v * (L.look ?? 0.32));
      const loc = rotInv(b.q, { x: q[0] - b.pos.x, y: 0, z: q[1] - b.pos.z });
      const ang = Math.atan2(loc.x, loc.z);
      let over = 0;
      for (let d = 0; d < 60; d += 2) {
        if (!L.loop && s + d + 5 > total) break;
        const A = at(s + d - 5),
          B = at(s + d),
          C = at(s + d + 5);
        const h = Math.atan2(C[0] - B[0], C[1] - B[1]) - Math.atan2(B[0] - A[0], B[1] - A[1]);
        const k = Math.max(1e-4, Math.abs(Math.atan2(Math.sin(h), Math.cos(h))) / 5);
        over = Math.max(over, v - Math.sqrt(19 / k + 2 * 18 * d));
      }
      const down = wheelsDown(b);
      const brake = down > 1 && v > 9 && over > 1;
      if (brake || over > 0) lastBrake = i;
      const cap = L.cap !== undefined && v > L.cap;
      w.step([
        {
          ...IDLE,
          throttle: over > 0 || cap ? 0 : 1,
          brake: brake ? Math.min(1, over / 4) : 0,
          steer: Math.max(-1, Math.min(1, -ang * 4)),
        },
      ]);
      const v2 = Math.hypot(b.vel.x, b.vel.z);
      hist.push(v2);
      const was = hist[hist.length - 7];
      if (was !== undefined && was - v2 > 4 && i - lastBrake > 8 && cool <= 0) {
        bumps++;
        cool = 40;
        log.push(
          `${car} bump e${(-b.pos.x).toFixed(0)} n${b.pos.z.toFixed(0)} y${b.pos.y.toFixed(1)} ${was.toFixed(0)}>${v2.toFixed(0)}`,
        );
      }
      cool--;
      if (i > 60) ((min = Math.min(min, v2)), (sum += v2), n++);
      if (down) wide = Math.max(wide, best);
      if (!w.cars[0].alive) {
        log.push(`${car} WRECKED e${(-b.pos.x).toFixed(0)} n${b.pos.z.toFixed(0)} v${v2.toFixed(0)}`);
        break;
      }
    }
    if (ok) ((done += 1), (secs += i / 60));
    else if (w.cars[0].alive) log.push(`${car} stopped e${(-b.pos.x).toFixed(0)} n${b.pos.z.toFixed(0)}`);
    mean += sum / Math.max(1, n) / CAR_IDS.length;
  }
  if (done < CAR_IDS.length) bad++;
  const per = secs / Math.max(1, done) / (L.loop ? (L.laps ?? 2) : 1);
  console.log(
    `${L.name.padEnd(26)} ${String(done).padStart(2)}/13  ${per.toFixed(1).padStart(5)} s  ${total.toFixed(0).padStart(4)} m  min ${min.toFixed(0).padStart(2)}  mean ${mean.toFixed(0).padStart(2)} m/s  bumps ${(bumps / 13).toFixed(1)}  wide ${wide.toFixed(1)}`,
  );
  if (verbose || done < CAR_IDS.length) for (const l of log.slice(0, verbose ? 40 : 6)) console.log("     " + l);
}
if (!flag("only")) bad += boostRampRuns(world, verbose);
if (bad) {
  console.log(`${bad} lines with failures`);
  process.exitCode = 1;
}
