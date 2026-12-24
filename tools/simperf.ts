// Sim cost per tick in node: 4 CPU drivers per arena (the page's ?watch match: same cars, seed 7), step and bot ms
// per tick (mean / p50 / p99 / max), allocation per tick (heap growth with a large young generation) and the final
// state hash (must not change across an optimisation).
// Usage: node --experimental-transform-types tools/simperf.ts [arena|all] [--secs=60] [--reps=5] [--quick]
//   --quick: no exclusive queue slot (while iterating; numbers are noisier)
import { BATTLE_ARENAS } from "../src/sim/arenas/battle.ts";
import { Bot } from "../src/sim/bot.ts";
import { worldHash } from "../src/sim/netcode.ts";
import { defaultTuning } from "../src/sim/tuning.ts";
import { World, type Command } from "../src/sim/world.ts";
import { heavy } from "./lib/queue.ts";

const argv = process.argv.slice(2);
const opt = (k: string, d: string) => argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const which = argv.find((a) => !a.startsWith("--")) ?? "all";
const arenas = which === "all" ? Object.keys(BATTLE_ARENAS) : [which];
const secs = Number(opt("secs", "60"));
if (!argv.includes("--quick")) await heavy("simperf perf", { exclusive: true });

const CARS = ["vortex", "stomper", "brawler", "glider"];
const pct = (a: Float64Array, p: number) => a[Math.min(a.length - 1, Math.floor(a.length * p))];
console.log("arena      step mean  p50    p99    max  | bots mean  p50    p99    max  | kB/tick | hash");
let total = 0;
const reps = Number(opt("reps", "5"));
for (const name of arenas) {
  // the same match `reps` times: each tick's time is its fastest run (other agents load the machine)
  let n = 0,
    hash = 0,
    alloc = 0;
  let step = new Float64Array(0),
    bot = new Float64Array(0);
  for (let rep = 0; rep < reps; rep++) {
    const T = defaultTuning();
    T.rules.killsToWin = 999;
    const w = new World({
      arena: BATTLE_ARENAS[name],
      players: CARS.map((car, i) => ({ team: i, car })),
      seed: 7,
      tuning: T,
    });
    const bots = w.cars.map((c) => new Bot(c.id, w, 31));
    n = Math.round(secs / w.dt);
    if (!rep) {
      step = new Float64Array(n).fill(Infinity);
      bot = new Float64Array(n).fill(Infinity);
    }
    const cmds: Command[] = [];
    let hLast = process.memoryUsage().heapUsed,
      grown = 0;
    for (let k = 0; k < n; k++) {
      const t0 = performance.now();
      for (let i = 0; i < bots.length; i++) cmds[i] = bots[i].command(w);
      const t1 = performance.now();
      w.step(cmds);
      const t2 = performance.now();
      if (t1 - t0 < bot[k]) bot[k] = t1 - t0;
      if (t2 - t1 < step[k]) step[k] = t2 - t1;
      if ((k & 15) === 0) {
        const h = process.memoryUsage().heapUsed;
        if (h > hLast) grown += h - hLast;
        hLast = h;
      }
    }
    alloc = grown;
    hash = worldHash(w);
  }
  const sS = step.reduce((a, b) => a + b, 0),
    sB = bot.reduce((a, b) => a + b, 0);
  step.sort();
  bot.sort();
  total += (sS + sB) / n;
  const f = (x: number) => x.toFixed(3).padStart(6);
  console.log(
    `${name.padEnd(9)} ${f(sS / n)} ${f(pct(step, 0.5))} ${f(pct(step, 0.99))} ${f(step[n - 1])} | ${f(sB / n)} ${f(pct(bot, 0.5))} ${f(pct(bot, 0.99))} ${f(bot[n - 1])} | ${(alloc / n / 1024).toFixed(1).padStart(6)}  | ${hash.toString(16)}`,
  );
}
console.log(`mean step+bots ${(total / arenas.length).toFixed(3)} ms/tick`);
