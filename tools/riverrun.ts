// Drives a loop of an arena flat out with a line-following driver (pure pursuit, throttle held, brakes only when it has
// to) and says how it went: seconds a lap, mean and lowest speed, hits (speed lost in a few ticks) and where. For
// judging whether a lane flows; Tundra's river, tunnel and perimeter are in LINES.
// Usage: node --experimental-transform-types tools/riverrun.ts [line ...] [--cars=a,b] [--rev] [--top=40]
import { BATTLE_ARENAS } from "../src/sim/arenas/battle.ts";
import { IDLE, World, type Command } from "../src/sim/world.ts";
import { rot, qYaw } from "../src/sim/math.ts";
import { defaultTuning } from "../src/sim/tuning.ts";

type P2 = [number, number];
/** Closed loops (x, z) with the height the car starts at. */
const LINES: Record<string, { y: number; pts: P2[] }> = {
  // up one side of the ice, round the bowl, back down the other
  river: { y: -1, pts: [[-60, -8], [0, -8], [78, -8], [91, -9], [97.5, 0], [91, 9], [78, 8], [0, 8], [-78, 8], [-91, 9], [-97.5, 0], [-91, -9], [-78, -8]] }, // prettier-ignore
  // through the tunnel, over the east bridge, under the gallery, back over the west bridge
  tunnel: { y: 1, pts: [[-26, -58], [0, -58], [20, -58], [38, -34], [58, -30], [60, -14], [60, 14], [50, 27], [30, 25], [0, 23.5], [-30, 24], [-52, 26], [-60, 14], [-60, -14], [-56, -34], [-44, -56]] }, // prettier-ignore
  // round the walls, by the tunnel in the south and behind the landing hill in the north
  outer: { y: 1, pts: [[-26, -58], [0, -58], [22, -58], [40, -70], [66, -78], [96, -78], [112, -66], [113, -30], [113, 10], [104, 30], [92, 35], [68, 36], [52, 60], [30, 78], [0, 77], [-40, 78], [-72, 79.5], [-96, 81], [-113, 70], [-113, 30], [-113, -30], [-112, -66], [-98, -76], [-60, -70]] }, // prettier-ignore
};
const args = process.argv.slice(2);
const opt = (k: string, d: string) => args.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const names = args.filter((a) => !a.startsWith("--"));
const cars = opt("cars", "monarch,stomper,apex").split(",");
const top = Number(opt("top", "60"));
for (const name of names.length ? names : Object.keys(LINES))
  for (const rev of args.includes("--rev") ? [true] : [false, true])
    for (const car of cars) {
      const L = LINES[name];
      const pts = rev ? L.pts.slice().reverse() : L.pts;
      // the line every metre, corners rounded off
      let line: P2[] = pts;
      for (let k = 0; k < 4; k++)
        line = line.flatMap((p, i) => {
          const q = line[(i + 1) % line.length];
          return [[p[0] * 0.75 + q[0] * 0.25, p[1] * 0.75 + q[1] * 0.25], [p[0] * 0.25 + q[0] * 0.75, p[1] * 0.25 + q[1] * 0.75]] as P2[]; // prettier-ignore
        });
      const w = new World({
        arena: { ...BATTLE_ARENAS.tundra, weapons: [] },
        players: [{ team: 0, car }],
        seed: 1,
        tuning: defaultTuning(),
      });
      const b = w.cars[0].body;
      const start = line[0],
        nxt = line[1];
      const yaw = Math.atan2(nxt[0] - start[0], nxt[1] - start[1]);
      b.pos = { x: start[0], y: L.y, z: start[1] };
      b.q = qYaw(yaw);
      b.vel = { x: Math.sin(yaw) * 15, y: 0, z: Math.cos(yaw) * 15 };
      let at = 0,
        laps = 0,
        sum = 0,
        n = 0,
        low = 99,
        lapT = 0,
        off = 0;
      const lapS: number[] = [];
      const hist: number[] = [];
      const hits: string[] = [];
      let quiet = 0;
      for (let i = 0; i < 60 * 60 && laps < 3; i++) {
        const hs = Math.hypot(b.vel.x, b.vel.z);
        // the nearest point ahead on the line, then a look-ahead that grows with speed
        for (let k = 0; k < 40; k++) {
          const a = line[at],
            c = line[(at + 1) % line.length];
          if (Math.hypot(a[0] - b.pos.x, a[1] - b.pos.z) < Math.hypot(c[0] - b.pos.x, c[1] - b.pos.z)) break;
          if (++at >= line.length) {
            at = 0;
            laps++;
            lapS.push((i - lapT) / 60);
            lapT = i;
          }
        }
        off = Math.max(off, Math.hypot(line[at][0] - b.pos.x, line[at][1] - b.pos.z));
        let j = at,
          run = 0;
        const ahead = 7 + hs * 0.45;
        const from = at;
        let turn = 0,
          slow = 99;
        while (run < ahead + (hs * hs) / 36) {
          const c = line[j % line.length],
            d = line[(j + 1) % line.length],
            e = line[(j + 2) % line.length];
          const step = Math.hypot(d[0] - c[0], d[1] - c[1]);
          let da = Math.atan2(e[0] - d[0], e[1] - d[1]) - Math.atan2(d[0] - c[0], d[1] - c[1]);
          da = Math.atan2(Math.sin(da), Math.cos(da));
          turn += Math.abs(da);
          slow = Math.min(slow, turn > 0.3 ? Math.sqrt((15 * run) / turn + 2 * 14 * Math.max(0, run - 14)) : 99);
          run += step;
          if (run < ahead) at = j % line.length;
          j++;
        }
        const goal = line[at];
        at = from;
        const f = rot(b.q, { x: 0, y: 0, z: 1 });
        let e = Math.atan2(goal[0] - b.pos.x, goal[1] - b.pos.z) - Math.atan2(f.x, f.z);
        e = Math.atan2(Math.sin(e), Math.cos(e));
        const want = Math.min(top, slow);
        const cmd: Command = {
          ...IDLE,
          steer: Math.max(-1, Math.min(1, -e * 2.6)),
          throttle: hs < want ? 1 : 0,
          brake: hs > want + 4 ? 1 : 0,
        };
        w.step([cmd]);
        if (!w.cars[0].alive) {
          hits.push(`WRECK ${b.pos.x.toFixed(0)},${b.pos.z.toFixed(0)}`);
          break;
        }
        hist.push(hs);
        const drop = hist.length > 5 ? hist[hist.length - 5] - Math.hypot(b.vel.x, b.vel.z) : 0;
        if (quiet-- <= 0 && drop > 4) {
          hits.push(`${drop.toFixed(0)} at ${b.pos.x.toFixed(0)},${b.pos.y.toFixed(0)},${b.pos.z.toFixed(0)}`);
          quiet = 40;
        }
        if (i > 120) {
          sum += hs;
          n++;
          low = Math.min(low, hs);
        }
      }
      console.log(
        `${name.padEnd(7)} ${rev ? "back" : "fwd "} ${car.padEnd(9)} laps ${lapS.map((v) => v.toFixed(1)).join(" ")} s  mean ${(sum / n).toFixed(1)} low ${low.toFixed(1)} m/s  off line ${off.toFixed(1)} m  hits ${hits.length}: ${hits.slice(0, 6).join(" | ")}`,
      );
    }
