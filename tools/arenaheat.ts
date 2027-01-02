// How an arena plays, in numbers and maps: CPU drivers fight (two, three and four at a time, by seed) and are watched from
// outside. Per arena: where they drive, fight and wreck, floor nobody uses, how often they stall, back up or fly, how often an
// enemy is in sight, what is picked up, how much of the time is on ice; with --grip also what the ice does to a turn.
// Writes runs/tundra4/heat/<arena>.json; python3 tools/arenaheat.py draws the maps and the table.
//   node --experimental-transform-types tools/arenaheat.ts <arena> [secs=90] [seeds=12] [--out=dir]
//   node --experimental-transform-types tools/arenaheat.ts --grip
import { mkdirSync, writeFileSync } from "node:fs";
import { fenceOf, type ArenaDef } from "../src/sim/arena.ts";
import { arenaTable } from "../src/sim/arenas/battle.ts";
import { Bot } from "../src/sim/bot.ts";
import { fwdOf, leftOf, wheelsDown } from "../src/sim/car.ts";
import { CAR_IDS } from "../src/sim/cars.ts";
import { Surface } from "../src/sim/collide.ts";
import { dist, len, type V3 } from "../src/sim/math.ts";
import { navFor } from "../src/sim/nav.ts";
import { defaultTuning } from "../src/sim/tuning.ts";
import { IDLE, World, type Command } from "../src/sim/world.ts";
import { heavy } from "./lib/queue.ts";

const args = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const OUT = process.argv.find((a) => a.startsWith("--out="))?.slice(6) ?? "runs/tundra4/heat";
const r1 = (v: number) => Math.round(v * 10) / 10;

if (process.argv.includes("--grip")) {
  grip();
  process.exit(0);
}

const ARENAS = arenaTable();
const name = args[0],
  SECS = Number(args[1] ?? 90),
  SEEDS = Number(args[2] ?? 12);
const def = ARENAS[name];
if (!def) throw new Error(`no arena ${name}`);
await heavy(`arenaheat ${name}`);

const CELL = 3;
const half = def.size / 2 + 6,
  N = Math.ceil((half * 2) / CELL);
const cell = (p: V3) => Math.floor((p.z + half) / CELL) * N + Math.floor((p.x + half) / CELL);
const drive = new Float64Array(N * N),
  hurt = new Float64Array(N * N);
const wrecks: number[][] = [],
  stalls: number[][] = [],
  flights: number[][] = [],
  backs: number[][] = [];
const S = {
  min: 0,
  stuck: 0,
  back: 0,
  backs: 0,
  air: 0,
  flights: 0,
  slow: 0,
  fast: 0,
  path: 0,
  ice: 0,
  high: 0,
  seen: 0,
  seenOf: 0,
  near: 0,
  kills: 0,
  selfWrecks: 0,
  dmg: 0,
  picks: 0,
  walls: 0,
  /** Flights that a fight follows within 4 s, and the same for any moment on the ground. */
  flightFight: 0,
  baseFight: 0,
  baseOf: 0,
};
const taken = new Map<string, number>();
const nav0 = { nodes: 0, used: 0, ice: 0 };
let used: Uint8Array | null = null,
  navRef: ReturnType<typeof navFor> | null = null;

for (let seed = 1; seed <= SEEDS; seed++) {
  const T = defaultTuning();
  T.rules.killsToWin = 999;
  const n = 2 + (seed % 3);
  const w = new World({
    arena: def,
    players: Array.from({ length: n }, (_, i) => ({ team: i, car: CAR_IDS[(i * 5 + seed) % CAR_IDS.length] })),
    seed,
    tuning: T,
  });
  const nav = navFor(w.arena.world, def.size);
  used ??= new Uint8Array(nav.count);
  navRef = nav;
  const bots = w.cars.map((c) => new Bot(c.id, w, seed * 31));
  const C = w.cars.map((c) => ({
    at: { ...c.body.pos },
    t: 0,
    air: 0,
    from: { ...c.body.pos },
    back: 0,
    backAt: { ...c.body.pos },
    fights: [] as number[],
    lands: [] as { t: number; i: number }[],
    marks: [] as number[],
  }));
  for (let k = 0; k < SECS * 60; k++) {
    w.step(bots.map((b) => b.command(w)));
    for (const e of w.events) {
      if (e.type === "hit" && e.by >= 0 && e.by !== e.car) {
        S.dmg += e.dmg;
        hurt[cell(w.cars[e.car].body.pos)] += e.dmg;
        C[e.car].fights.push(w.time);
        C[e.by]?.fights.push(w.time);
      } else if (e.type === "kill") {
        const self = e.killer < 0 || e.killer === e.victim;
        if (self) S.selfWrecks++;
        else S.kills++;
        const p = w.cars[e.victim].body.pos;
        wrecks.push([r1(p.x), r1(p.y), r1(p.z), self ? 1 : 0]);
      } else if (e.type === "pickup") {
        S.picks++;
        const key = `${e.kind}@${Math.round(e.pos.x)},${Math.round(e.pos.z)}`;
        taken.set(key, (taken.get(key) ?? 0) + 1);
      } else if (e.type === "scrape" && e.speed > 12) S.walls++;
    }
    w.cars.forEach((c, i) => {
      const q = C[i],
        b = c.body;
      if (!c.alive) {
        q.at = { ...b.pos };
        q.t = w.time;
        q.air = 0;
        q.back = 0;
        return;
      }
      S.min += w.dt / 60;
      const v = len(b.vel);
      S.path += v * w.dt;
      if (v < 6) S.slow += w.dt;
      if (v > 25) S.fast += w.dt;
      drive[cell(b.pos)] += w.dt;
      const down = wheelsDown(b);
      if (down >= 2) {
        const node = nav.nearest(b.pos);
        if (node >= 0) used![node] = 1;
      }
      if (b.wheels.some((h) => h.contact && h.surface === Surface.Ice)) S.ice += w.dt;
      const g = w.arena.world.down(b.pos, 30);
      if (g && g.point.y > 3) S.high += w.dt;
      if (down === 0) {
        if (q.air === 0) q.from = { ...b.pos };
        q.air += w.dt;
      } else {
        if (q.air > 0.6) {
          S.flights++;
          S.air += q.air;
          q.lands.push({ t: w.time, i: flights.length });
          flights.push([q.from.x, q.from.y, q.from.z, b.pos.x, b.pos.y, b.pos.z, q.air, 0].map(r1));
        }
        q.air = 0;
      }
      if (b.reversing) {
        if (q.back === 0) q.backAt = { ...b.pos };
        q.back += w.dt;
        S.back += w.dt;
      } else {
        if (q.back > 0.3) (S.backs++, backs.push([q.backAt.x, q.backAt.y, q.backAt.z].map(r1)));
        q.back = 0;
      }
      if (dist(b.pos, q.at) > 3) {
        if (w.time - q.t >= 1.5) ((S.stuck += w.time - q.t), stalls.push([...[q.at.x, q.at.y, q.at.z, w.time - q.t].map(r1)])); // prettier-ignore
        q.at = { ...b.pos };
        q.t = w.time;
      }
      if (k % 20 === 0) {
        q.marks.push(w.time);
        const eye = { x: b.pos.x, y: b.pos.y + 1, z: b.pos.z };
        let see = false,
          near = false;
        for (const o of w.cars) {
          if (o.id === c.id || !o.alive) continue;
          const d = dist(o.body.pos, b.pos);
          const open = d < 110 && w.arena.world.clear(eye, { x: o.body.pos.x, y: o.body.pos.y + 1, z: o.body.pos.z });
          see ||= open;
          near ||= open && d < 45;
        }
        S.seenOf++;
        if (see) S.seen++;
        if (near) S.near++;
      }
    });
  }
  const after = (f: number[], t: number) => f.some((x) => x >= t && x <= t + 4);
  for (const q of C) {
    for (const l of q.lands) if (after(q.fights, l.t)) (S.flightFight++, (flights[l.i][7] = 1));
    for (const t of q.marks) (S.baseOf++, after(q.fights, t) && S.baseFight++);
  }
}

// the floor: what can be driven to from the spawns, and how much of it nobody was ever within 4.5 m of
const g = navRef!;
const reach = new Uint8Array(g.count);
const stack = def.spawns.map((s) => g.nearest({ x: s.p[0], y: s.p[1], z: s.p[2] })).filter((n) => n >= 0);
stack.forEach((n) => (reach[n] = 1));
while (stack.length) {
  const a = stack.pop()!;
  for (let k = g.fStart[a]; k < g.fStart[a + 1]; k++)
    if (!reach[g.fTo[k]]) ((reach[g.fTo[k]] = 1), stack.push(g.fTo[k]));
}
const floor: number[][] = [];
const seenAt = new Map<number, number[]>();
for (let i = 0; i < g.count; i++)
  if (used![i]) {
    const c = cell({ x: g.x[i], y: 0, z: g.z[i] });
    seenAt.set(c, [...(seenAt.get(c) ?? []), g.y[i]]);
  }
for (let i = 0; i < g.count; i++) {
  if (!reach[i]) continue;
  nav0.nodes++;
  if (g.flags[i] & 2) nav0.ice++;
  const c = cell({ x: g.x[i], y: 0, z: g.z[i] });
  const u = [0, 1, -1, N, -N, N + 1, N - 1, 1 - N, -1 - N].some((o) =>
    seenAt.get(c + o)?.some((y) => Math.abs(y - g.y[i]) < 3),
  );
  if (u) nav0.used++;
  floor.push([r1(g.x[i]), r1(g.y[i]), r1(g.z[i]), g.flags[i] & 2 ? 1 : 0, u ? 1 : 0]);
}
const secs = S.min * 60;
// (half of all the driving is on this share of the floor)
const order = [...drive].filter((v) => v > 0).sort((a, b) => b - a);
let acc = 0,
  hot = 0;
const total = order.reduce((a, b) => a + b, 0);
while (acc < total / 2) acc += order[hot++];
const sum = {
  arena: name,
  botMin: S.min,
  floorM2: nav0.nodes * 9,
  iceFloor: nav0.ice / nav0.nodes,
  iceTime: S.ice / secs,
  unusedFloor: 1 - nav0.used / nav0.nodes,
  halfOn: (hot * 9) / (nav0.nodes * 9),
  speed: S.path / secs,
  fast: S.fast / secs,
  slow: S.slow / secs,
  stuckPerMin: S.stuck / S.min,
  backsPerMin: S.backs / S.min,
  backShare: S.back / secs,
  airShare: S.air / secs,
  flightsPerMin: S.flights / S.min,
  high: S.high / secs,
  seen: S.seen / S.seenOf,
  near: S.near / S.seenOf,
  dmgPerMin: S.dmg / S.min,
  killsPerMin: S.kills / S.min,
  selfWrecksPerMin: S.selfWrecks / S.min,
  picksPerMin: S.picks / S.min,
  fightAfterFlight: S.flightFight / Math.max(1, S.flights),
  fightAnyTime: S.baseFight / S.baseOf,
};
mkdirSync(OUT, { recursive: true });
writeFileSync(
  `${OUT}/${name}.json`,
  JSON.stringify({
    sum,
    half,
    n: N,
    cell: CELL,
    fence: fenceOf(def),
    drive: [...drive].map(r1),
    hurt: [...hurt].map(r1),
    wrecks,
    stalls,
    flights,
    backs,
    floor,
    taken: [...taken],
    weapons: def.weapons,
    powerSpots: def.powerSpots,
  }),
);
console.log(JSON.stringify(sum, (_, v) => (typeof v === "number" ? Math.round(v * 1000) / 1000 : v)));

/** A turn on snow and on Tundra's ice: the circle at full lock, and how long a car takes to a target off to its side. */
function grip(): void {
  const flat = (ice: boolean): ArenaDef => ({
    name: "flat",
    rink: true,
    size: 900,
    prims: [{ t: "box", p: [0, -1, 0], s: [900, 2, 900], ...(ice ? { surf: Surface.Ice } : {}) }],
    spawns: [{ p: [0, 1.2, -200], yaw: 0 }],
    weapons: [],
    powerSpots: [],
    powers: [],
  });
  const go = (
    ice: boolean,
    v0: number,
    drive: (w: World, t: number) => Command,
    stop: (w: World, t: number) => boolean,
  ) => {
    const w = new World({
      arena: flat(ice),
      players: [{ team: 0, car: "interceptor" }],
      seed: 1,
      tuning: defaultTuning(),
    });
    for (let k = 0; k < 60; k++) w.step([IDLE]);
    const b = w.cars[0].body;
    b.vel = { x: 0, y: 0, z: v0 };
    for (let k = 0; k < 60 * 20; k++) {
      w.step([drive(w, k / 60)]);
      if (stop(w, k / 60)) return k / 60;
    }
    return Infinity;
  };
  for (const v of [15, 25, 35])
    for (const ice of [false, true]) {
      let a0: number | null = null,
        a1 = 0,
        path = 0,
        t90 = 0;
      const turn = go(
        ice,
        v,
        () => ({ ...IDLE, throttle: 0.4, steer: 1 }),
        (w, t) => {
          const u = w.cars[0].body.vel;
          const a = Math.atan2(u.x, u.z);
          if (a0 === null) a0 = a;
          let d = a - a1 - (t ? 0 : a - a1);
          d -= Math.round(d / (2 * Math.PI)) * 2 * Math.PI;
          a1 = a;
          t90 += Math.abs(d);
          path += Math.hypot(u.x, u.z) / 60;
          return t90 > Math.PI / 2;
        },
      );
      const target = { x: 40, y: 0, z: -200 + 30 };
      const reach = go(
        ice,
        v,
        (w) => {
          const b = w.cars[0].body,
            f = fwdOf(b.q),
            l = leftOf(b.q);
          const d = { x: target.x - b.pos.x, z: target.z - b.pos.z };
          const a = Math.atan2(d.x * l.x + d.z * l.z, d.x * f.x + d.z * f.z);
          const s = Math.max(-1, Math.min(1, -a * 2.5));
          return {
            ...IDLE,
            steer: s,
            throttle: Math.abs(a) > 0.7 ? 0.2 : 1,
            brake: Math.abs(a) > 0.9 && len(b.vel) > 14 ? 0.5 : 0,
          };
        },
        (w) => Math.hypot(w.cars[0].body.pos.x - target.x, w.cars[0].body.pos.z - target.z) < 4,
      );
      const stop = go(
        ice,
        v,
        () => ({ ...IDLE, brake: 1 }),
        (w) => len(w.cars[0].body.vel) < 1,
      );
      console.log(
        `${ice ? "ice " : "snow"} from ${v} m/s: quarter turn ${turn.toFixed(1)} s over ${path.toFixed(0)} m ` +
          `(radius ~${(path / (Math.PI / 2)).toFixed(0)} m); to a target 40 m aside, 30 m ahead ${reach.toFixed(1)} s; stop ${stop.toFixed(1)} s`,
      );
    }
}
