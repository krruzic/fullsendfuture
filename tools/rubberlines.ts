// Where the rubber lies: CPU drivers fight in an arena, and the lines they drive on its ground floor, fast and often,
// are kept (data/rubber.json; src/view/roadkillDress.ts lays tyre marks along them). Run it again when a layout moves.
// Usage: node --experimental-transform-types tools/rubberlines.ts <arena> [--lines=40] [--secs=90] [--runs=6]
import { readFileSync, writeFileSync } from "node:fs";
import { BATTLE_ARENAS } from "../src/sim/arenas/battle.ts";
import { Bot } from "../src/sim/bot.ts";
import { wheelsDown } from "../src/sim/car.ts";
import { defaultTuning } from "../src/sim/tuning.ts";
import { World } from "../src/sim/world.ts";
import { heavy } from "./lib/queue.ts";

const name = process.argv[2];
const flag = (k: string, d: number) => Number(process.argv.find((a) => a.startsWith(`--${k}=`))?.split("=")[1] ?? d);
const LINES = flag("lines", 40),
  SECS = flag("secs", 90),
  RUNS = flag("runs", 6);
/** Metres between the points kept, and the cells the lines are counted in. */
const STEP = 5,
  CELL = 4;
await heavy(`rubberlines ${name}`);

type P = [number, number];
const traces: P[][] = [];
for (let run = 0; run < RUNS; run++) {
  const w = new World({
    arena: BATTLE_ARENAS[name],
    players: [0, 1, 2, 3].map((team) => ({ team, car: ["interceptor", "apex", "monarch", "stomper"][team] })),
    seed: 11 + run,
    tuning: defaultTuning(),
  });
  const bots = w.cars.map((c) => new Bot(c.id, w, 31 + run));
  const open: P[][] = w.cars.map(() => []);
  const close = (i: number) => {
    if (open[i].length >= 6) traces.push(open[i]);
    open[i] = [];
  };
  for (let k = 0; k < SECS * 60; k++) {
    w.step(bots.map((b) => b.command(w)));
    w.cars.forEach((c, i) => {
      const b = c.body;
      const ok = c.alive && b.pos.y < 1.6 && wheelsDown(b) >= 3 && Math.hypot(b.vel.x, b.vel.z) > 9;
      if (!ok) return close(i);
      const last = open[i][open[i].length - 1];
      const d = last ? Math.hypot(b.pos.x - last[0], b.pos.z - last[1]) : STEP;
      if (d > STEP * 2) close(i);
      if (d >= STEP) open[i].push([b.pos.x, b.pos.z]);
      if (open[i].length > 24) close(i);
    });
  }
  w.cars.forEach((_, i) => close(i));
}
// (the lines most drivers share first, each one after that worth less where rubber lies already)
const at = (p: P) => `${Math.round(p[0] / CELL)},${Math.round(p[1] / CELL)}`;
const used = new Map<string, number>();
for (const t of traces) for (const c of new Set(t.map(at))) used.set(c, (used.get(c) ?? 0) + 1);
const laid = new Map<string, number>();
const kept: P[][] = [];
while (kept.length < LINES && traces.length) {
  let best = 0,
    top = -1;
  traces.forEach((t, i) => {
    const s =
      t.reduce((a, p) => a + (used.get(at(p)) ?? 0) / (1 + 2 * (laid.get(at(p)) ?? 0)), 0) / Math.sqrt(t.length);
    if (s > top) ((top = s), (best = i));
  });
  const [t] = traces.splice(best, 1);
  for (const c of new Set(t.map(at))) laid.set(c, (laid.get(c) ?? 0) + 1);
  kept.push(t);
}
const FILE = "data/rubber.json";
let all: Record<string, number[][]> = {};
try {
  all = JSON.parse(readFileSync(FILE, "utf8"));
} catch {}
all[name] = kept.map((t) => t.flatMap((p) => p.map((v) => Math.round(v * 10) / 10)));
writeFileSync(FILE, JSON.stringify(all) + "\n");
console.log(`${name}: ${kept.length} lines, ${kept.reduce((s, t) => s + t.length * STEP, 0)} m`);
