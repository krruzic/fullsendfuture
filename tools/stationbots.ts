// What the CPU drivers do at the Station: floors used, tracks jumped, boost ramps taken, how they die, what they collect.
//   node --experimental-transform-types tools/stationbots.ts [secs=180] [seeds=4]
import { BATTLE_ARENAS } from "../src/sim/arenas/battle.ts";
import { STATION_TRAINS } from "../src/sim/arenas/station.ts";
import { Bot } from "../src/sim/bot.ts";
import { CAR_IDS } from "../src/sim/cars.ts";
import { defaultTuning } from "../src/sim/tuning.ts";
import { World } from "../src/sim/world.ts";
import { heavy } from "./lib/queue.ts";

const SECS = Number(process.argv[2] ?? 180),
  SEEDS = Number(process.argv[3] ?? 4);
await heavy("stationbots");
const T = defaultTuning();
T.rules.killsToWin = 999;
const deaths: Record<string, number> = {},
  got: Record<string, number> = {};
let jumps = 0,
  boosts = 0,
  up = 0,
  ticks = 0,
  soon = 0;
const side = (x: number) => STATION_TRAINS.tracks.map((t) => Math.sign(x - t.x)).join();
for (let seed = 1; seed <= SEEDS; seed++) {
  const w = new World({
    arena: BATTLE_ARENAS.station,
    players: [0, 1, 2, 3].map((i) => ({ team: i, car: CAR_IDS[(i * 5 + seed) % CAR_IDS.length] })),
    seed,
    tuning: T,
  });
  const bots = w.cars.map((c) => new Bot(c.id, w, seed * 31));
  const at = w.cars.map(() => ({ side: "", launch: false, born: 0 }));
  for (let k = 0; k < SECS * 60; k++) {
    w.step(bots.map((b) => b.command(w)));
    for (const e of w.events) {
      if (e.type === "kill") {
        const how = e.forced ? `${e.forced} (pushed)` : e.killer === e.victim ? `${e.weapon} (own)` : "shot";
        deaths[how] = (deaths[how] ?? 0) + 1;
        if (w.time - at[e.victim].born < 4) soon++;
        at[e.victim].side = "";
      } else if (e.type === "pickup") got[e.kind] = (got[e.kind] ?? 0) + 1;
      else if (e.type === "respawn") at[e.car].born = w.time;
    }
    for (const c of w.cars) {
      if (!c.alive) continue;
      ticks++;
      const A = at[c.id],
        high = c.body.pos.y > 5;
      if (high) up++;
      if (c.body.launchT > 0 && !A.launch) boosts++;
      A.launch = c.body.launchT > 0;
      const s = high ? "" : side(c.body.pos.x);
      if (!high && A.side && s !== A.side) jumps++;
      A.side = s;
    }
  }
}
const min = ticks / 3600;
const per = (r: Record<string, number>) =>
  Object.entries(r)
    .sort((a, b) => b[1] - a[1])
    .map(([k, v]) => `${k} ${v}`)
    .join(", ");
console.log(`${min.toFixed(0)} bot-minutes; upstairs ${((100 * up) / ticks).toFixed(0)}% of the time`);
console.log(`tracks jumped ${(jumps / min).toFixed(2)} / bot-min, boost ramps ${(boosts / min).toFixed(2)} / bot-min`);
console.log(`deaths: ${per(deaths)}; within 4 s of a respawn ${soon}`);
console.log(`collected: ${per(got)}`);
