// Plaza's racing lines, driven flat out by every car: the owner's test for the civic deck ("saps all speed").
// A steering-only driver holds full throttle along each line; it lifts only when it runs more than 2.5 m wide.
// Per line: lifts and bumps (a loss of 4 m/s or more in 0.1 s) a run over the 13 cars, the lowest and mean speed on
// the line, the widest it ran, and the cars that needed a lift or bumped.
//   node --experimental-transform-types tools/plazalines.ts [--defs=src/sim/arenas/_old.ts] [--only=name] [--v] [--json=f]
import { writeFileSync } from "node:fs";
import type { ArenaDef } from "../src/sim/arena.ts";
import { BATTLE_ARENAS } from "../src/sim/arenas/battle.ts";
import { wheelsDown } from "../src/sim/car.ts";
import { CAR_IDS } from "../src/sim/cars.ts";
import { qYaw, rotInv } from "../src/sim/math.ts";
import { defaultTuning } from "../src/sim/tuning.ts";
import { IDLE, World, type Command } from "../src/sim/world.ts";

const flag = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
const defs = flag("defs")
  ? ((await import(new URL(flag("defs")!, `file://${process.cwd()}/`).href)).BATTLE_ARENAS as Record<string, ArenaDef>)
  : BATTLE_ARENAS;
const verbose = process.argv.includes("--v");
type P = [number, number];
interface Line {
  name: string;
  pts: P[];
  y: number;
  v0: number;
  loop?: boolean;
  secs?: number;
  /** m off the line before the driver lifts (default 2.5; the turns have a whole lane to use). */
  tol?: number;
}
const arc = (cx: number, cz: number, r: number, a0: number, a1: number, n = 12): P[] =>
  Array.from({ length: n + 1 }, (_, i): P => {
    const a = ((a0 + ((a1 - a0) * i) / n) * Math.PI) / 180;
    return [cx + Math.sin(a) * r, cz + Math.cos(a) * r];
  });
/** The deck's loop: the two east-west lanes joined round its ends. */
// (the old deck's lanes were z 24 and -24, the new one's are 30 and -24)
const OLD = !!flag("defs");
const N = OLD ? 24 : 30;
const oval = (R: number, cx: number): P[] => [[-10, N], ...arc(cx, N - R, R, 0, 180), ...arc(-cx, N - R, R, 180, 360)];
const PX = OLD ? 23 : 22;
const S = OLD ? -24 : -22;
/** Where a diagonal leaves / enters the deck's west and east edges. */
const [DN, DS] = OLD ? [24, -24] : [22, -13.5];
const diag = (flip: 1 | -1): P[] =>
  flip > 0
    ? [
        [-75, DS - ((DN - DS) / 90) * 30],
        [65, DN + ((DN - DS) / 90) * 20],
      ]
    : [
        [-65, DN + ((DN - DS) / 90) * 20],
        [75, DS - ((DN - DS) / 90) * 30],
      ];
const far = ([a, b]: P[]): P[] => {
  const k = (b[1] - a[1]) / (b[0] - a[0]);
  return [
    [-88, a[1] + (-88 - a[0]) * k],
    [88, a[1] + (88 - a[0]) * k],
  ];
};
const rev = (p: P[]) => p.slice().reverse();
export const LINES: Line[] = [
  {
    name: "south to north",
    pts: [
      [0, -92],
      [0, 92],
    ],
    y: 0,
    v0: 5,
  },
  {
    name: "north to south",
    pts: [
      [0, 92],
      [0, -92],
    ],
    y: 0,
    v0: 5,
  },
  {
    name: "north lane east",
    pts: [
      [-92, N],
      [92, N],
    ],
    y: 0,
    v0: 10,
  },
  {
    name: "north lane west",
    pts: [
      [92, N],
      [-92, N],
    ],
    y: 0,
    v0: 10,
  },
  {
    name: "south lane east",
    pts: [
      [-92, S],
      [92, S],
    ],
    y: 0,
    v0: 10,
  },
  {
    name: "south lane west",
    pts: [
      [92, S],
      [-92, S],
    ],
    y: 0,
    v0: 10,
  },
  { name: "diagonal sw to ne", pts: far(diag(1)), y: 0, v0: 10 },
  { name: "diagonal ne to sw", pts: rev(far(diag(1))), y: 0, v0: 10 },
  { name: "diagonal nw to se", pts: far(diag(-1)), y: 0, v0: 10 },
  { name: "diagonal se to nw", pts: rev(far(diag(-1))), y: 0, v0: 10 },
  { name: "deck loop", pts: oval((N - S) / 2, 14.5), y: 5, v0: 22, loop: true, secs: 30, tol: 5 },
  {
    name: "figure eight",
    pts: [
      [-45, DS],
      [65, DN + 8],
      ...arc(80, 6, 20.5, 0, 180, 10),
      [68, -15],
      [45, DS],
      [-65, DN + 8],
      ...arc(-80, 6, 20.5, 0, -180, 10),
      [-68, -15],
    ],
    y: 5,
    v0: 14,
    loop: true,
    secs: 40,
    tol: 6,
  },
  {
    name: "tunnel",
    pts: [
      [-92, 0],
      [92, 0],
    ],
    y: 0,
    v0: 10,
  },
  {
    name: "ground ring",
    pts: [
      [93, -20],
      [93, 70],
      ...arc(75, 74, 18, 90, 0, 6),
      [20, 91],
      [-40, 76],
      ...arc(-60, 51, 24, 0, -90, 8),
      [-84, 0],
      [-84, -62],
      ...arc(-66, -64, 18, -90, -180, 6),
      [35, -82],
      ...arc(38, -65, 17, 180, 90, 6),
      ...arc(69, -56, 14, -90, 0, 4),
      [80, -42],
      ...arc(80, -29, 13, 180, 90, 4),
    ],
    y: 0,
    v0: 15,
    loop: true,
    secs: 50,
    tol: 5,
  },
];
interface Row {
  line: string;
  lifts: number;
  bumps: number;
  min: number;
  mean: number;
  wide: number;
  air: number;
  bad: string[];
  fail: number;
}
const rows: Row[] = [];
for (const L of LINES.filter((l) => !flag("only") || l.name.includes(flag("only")!))) {
  const row: Row = { line: L.name, lifts: 0, bumps: 0, min: 99, mean: 0, wide: 0, air: 0, bad: [], fail: 0 };
  for (const car of CAR_IDS) {
    const w = new World({ arena: defs.plaza, players: [{ team: 0, car }], seed: 1, tuning: defaultTuning() });
    const b = w.cars[0].body;
    const pts = L.loop ? [...L.pts, L.pts[0]] : L.pts;
    const cum = [0];
    for (let i = 1; i < pts.length; i++)
      cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    const total = cum[cum.length - 1];
    const at = (s: number): P => {
      s = L.loop ? ((s % total) + total) % total : Math.min(s, total);
      let i = 1;
      while (i < cum.length - 1 && cum[i] < s) i++;
      const f = (s - cum[i - 1]) / (cum[i] - cum[i - 1] || 1);
      return [pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * f, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * f];
    };
    const p0 = at(0),
      p1 = at(3);
    const yaw = Math.atan2(p1[0] - p0[0], p1[1] - p0[1]);
    b.pos = { x: p0[0], y: L.y + 1, z: p0[1] };
    b.q = qYaw(yaw);
    b.vel = { x: Math.sin(yaw) * L.v0, y: 0, z: Math.cos(yaw) * L.v0 };
    let last = -99,
      s = 0,
      lifting = false,
      lifts = 0,
      bumps = 0,
      wide = 0,
      cool = 0,
      sum = 0,
      n = 0,
      min = 99,
      air = 0;
    const hist: number[] = [];
    const log: string[] = [];
    const T = (L.secs ?? 14) * 60;
    for (let i = 0; i < T; i++) {
      // the nearest point ahead on the line
      let best = 1e9,
        bs = s;
      for (let d = -2; d < 8; d += 0.5) {
        const q = at(s + d),
          e = Math.hypot(q[0] - b.pos.x, q[1] - b.pos.z);
        if (e < best) ((best = e), (bs = s + d));
      }
      s = bs;
      if (!L.loop && s > total - 6) break;
      const v = Math.hypot(b.vel.x, b.vel.z);
      const q = at(s + 5 + v * 0.35);
      const loc = rotInv(b.q, { x: q[0] - b.pos.x, y: 0, z: q[1] - b.pos.z });
      const ang = Math.atan2(loc.x, loc.z);
      const down = wheelsDown(b);
      if (!down) air++;
      wide = Math.max(wide, best);
      // a turn ahead that the tyres won't hold at this speed (20 m/s^2 sideways): brake for it as late as that allows,
      // lift in it; on any line, lift when running wide
      let over = 0;
      if (L.loop)
        for (let d = 0; d < 60; d += 3) {
          const A = at(s + d - 4),
            B = at(s + d),
            C = at(s + d + 4);
          const h = Math.atan2(C[0] - B[0], C[1] - B[1]) - Math.atan2(B[0] - A[0], B[1] - A[1]);
          const k = Math.max(1e-4, Math.min(0.08, Math.abs(Math.atan2(Math.sin(h), Math.cos(h))) / 4));
          over = Math.max(over, v - Math.sqrt(20 / k + 2 * 20 * d));
        }
      const want = down > 1 && v > 12 && (best > (L.tol ?? 2.5) || over > 0);
      if (want && i - last > 60)
        (lifts++, log.push(`lift ${b.pos.x.toFixed(0)},${b.pos.y.toFixed(1)},${b.pos.z.toFixed(0)} v${v.toFixed(0)}`));
      if (want) last = i;
      lifting = want;
      const cmd: Command = {
        ...IDLE,
        throttle: lifting ? 0 : 1,
        brake: want && over > 2 ? 1 : 0,
        steer: Math.max(-1, Math.min(1, -ang * 5)),
      };
      w.step([cmd]);
      const v2 = Math.hypot(b.vel.x, b.vel.z);
      hist.push(v2);
      if (hist.length > 6 && hist[hist.length - 7] - v2 > 4 && !lifting && cool <= 0) {
        bumps++;
        cool = 40;
        log.push(
          `bump ${b.pos.x.toFixed(0)},${b.pos.y.toFixed(1)},${b.pos.z.toFixed(0)} ${hist[hist.length - 7].toFixed(0)}>${v2.toFixed(0)}`,
        );
      }
      cool--;
      if (i > 90) ((min = Math.min(min, v2)), (sum += v2), n++);
      if (!w.cars[0].alive) {
        log.push("wrecked");
        row.fail++;
        break;
      }
      if (i === T - 1 && !L.loop)
        (row.fail++, log.push(`never arrived (${b.pos.x.toFixed(0)}, ${b.pos.z.toFixed(0)})`));
    }
    row.lifts += lifts / CAR_IDS.length;
    row.bumps += bumps / CAR_IDS.length;
    row.min = Math.min(row.min, min);
    row.mean += sum / Math.max(1, n) / CAR_IDS.length;
    row.wide = Math.max(row.wide, wide);
    row.air = Math.max(row.air, air / 60);
    if (lifts || bumps) row.bad.push(car);
    if (verbose && log.length) console.log(`   ${L.name} ${car}: ${log.slice(0, 8).join("; ")}`);
  }
  rows.push(row);
  console.log(
    `${row.line.padEnd(20)} lifts ${row.lifts.toFixed(1).padStart(5)}  bumps ${row.bumps.toFixed(1).padStart(5)}  min ${row.min.toFixed(0).padStart(3)}  mean ${row.mean.toFixed(1).padStart(5)} m/s  wide ${row.wide.toFixed(1).padStart(5)}  air ${row.air.toFixed(1)} s  not clean ${row.bad.length}/13  failed ${row.fail}`,
  );
}
if (flag("json")) writeFileSync(flag("json")!, JSON.stringify(rows, null, 1));
