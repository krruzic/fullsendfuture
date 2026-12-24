// Car / loadout round-robin with the CPU drivers (docs/decisions.md "Parts and car profiles"): short free-for-all
// matches of 4 bots, each seat a car + parts drawn so every entry plays every arena about equally; per entry: kills,
// deaths, damage dealt and taken a minute, crash / ram damage dealt, and how often it wins its match.
//   node --experimental-transform-types tools/roundrobin.ts [matches=26] [secs=60] [cars|parts|all] [first=0]
//   node --experimental-transform-types tools/roundrobin.ts merge <cars|parts|all>   sums the chunks' JSON
// `cars`: the 13 cars on stock parts; `parts`: the base car with a random part option per slot (per part option
// stats); `all`: random car + random parts. Results also go to runs/balance/rr-<what>-<first>.json.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { BATTLE_ARENAS } from "../src/sim/arenas/battle.ts";
import { Bot } from "../src/sim/bot.ts";
import { CAR_DEFS, CAR_IDS } from "../src/sim/cars.ts";
import { Mulberry32 } from "@kindling/core";
import { PARTS, PART_SLOTS, STOCK_PARTS, partsKey, type Parts } from "../src/sim/parts.ts";
import { defaultTuning } from "../src/sim/tuning.ts";
import { World, type Command } from "../src/sim/world.ts";
import { heavy } from "./lib/queue.ts";

const MERGE = process.argv[2] === "merge";
await heavy(`roundrobin ${process.argv.slice(2).join(" ")}`);
const N = MERGE ? 0 : Number(process.argv[2] ?? 26);
const SECS = Number(process.argv[3] ?? 60);
const WHAT = (MERGE ? process.argv[3] : process.argv[4]) ?? "cars";
const FIRST = Number(process.argv[5] ?? 0);
const ARENAS = Object.keys(BATTLE_ARENAS);

interface Tally {
  n: number;
  wins: number;
  kills: number;
  deaths: number;
  dealt: number;
  taken: number;
  crash: number;
  wrecks: number;
}
const tally = new Map<string, Tally>();
const add = (k: string, f: (t: Tally) => void) => {
  const t = tally.get(k) ?? { n: 0, wins: 0, kills: 0, deaths: 0, dealt: 0, taken: 0, crash: 0, wrecks: 0 };
  f(t);
  tally.set(k, t);
};

// BASELINE=1: the cars as they were before the car profiles (same hp, no bash / wheel hold / wings / ice numbers,
// knockback and crash damage not by mass), to compare
const BASELINE = !!process.env.BASELINE;
if (BASELINE)
  for (const d of CAR_DEFS) {
    const t = d.tune as Record<string, number>;
    for (const k of ["hp", "bash", "wheelHold", "wingLift", "wingControl", "iceGrip", "topSpeed"]) delete t[k];
    if (d.id === "inferno") t.driveForce = 17600;
  }
// NOMANUAL=1: manual boxes shift by themselves like the autos
if (process.env.NOMANUAL) for (const p of PARTS.trans) delete p.add?.manual;
for (let m = FIRST; m < FIRST + N; m++) {
  const rng = new Mulberry32(1000 + m);
  const seats: { car: string; parts: Parts }[] = [];
  for (let i = 0; i < 4; i++) {
    const car =
      WHAT === "parts"
        ? "base"
        : WHAT === "cars"
          ? CAR_IDS[(m * 4 + i) % CAR_IDS.length]
          : CAR_IDS[rng.int(CAR_IDS.length)];
    const parts = { ...STOCK_PARTS };
    if (WHAT !== "cars") for (const s of PART_SLOTS) parts[s] = PARTS[s][rng.int(PARTS[s].length)].id;
    seats.push({ car, parts });
  }
  const keys = seats.map((s) =>
    WHAT === "cars" ? s.car : WHAT === "parts" ? PART_SLOTS.map((p) => `${p}:${s.parts[p]}`) : [s.car],
  );
  const T = defaultTuning();
  T.rules.killsToWin = 999;
  if (BASELINE) [T.blast.massExp, T.rules.carDamageMassExp] = [0, 0];
  const arena = BATTLE_ARENAS[ARENAS[m % ARENAS.length]];
  const w = new World({ arena, players: seats.map((s, i) => ({ team: i, ...s })), seed: m + 1, tuning: T });
  const bots = w.cars.map((c) => new Bot(c.id, w, (m + 1) * 31));
  const dealt = [0, 0, 0, 0],
    taken = [0, 0, 0, 0],
    crash = [0, 0, 0, 0],
    kills = [0, 0, 0, 0],
    deaths = [0, 0, 0, 0],
    wrecks = [0, 0, 0, 0];
  for (let k = 0; k < Math.round(SECS / w.dt); k++) {
    const cmds: Command[] = bots.map((b) => b.command(w));
    w.step(cmds);
    for (const e of w.events) {
      if (e.type === "hit" && e.by >= 0 && e.by !== e.car) {
        const d = Math.min(e.dmg, 150);
        dealt[e.by] += d;
        taken[e.car] += d;
        if (e.weapon === "crash" || e.weapon === "ram") crash[e.by] += d;
      }
      if (e.type === "kill") {
        deaths[e.victim]++;
        if (e.killer >= 0 && e.killer !== e.victim) kills[e.killer]++;
        else wrecks[e.victim]++;
      }
    }
  }
  const best = Math.max(...kills);
  seats.forEach((_, i) => {
    const ks = Array.isArray(keys[i]) ? (keys[i] as string[]) : [keys[i] as string];
    for (const key of ks)
      add(key, (t) => {
        t.n++;
        t.wins += kills[i] === best ? 1 / kills.filter((x) => x === best).length : 0;
        t.kills += kills[i];
        t.deaths += deaths[i];
        t.dealt += dealt[i];
        t.taken += taken[i];
        t.crash += crash[i];
        t.wrecks += wrecks[i];
      });
  });
  process.stderr.write(
    `match ${m} ${arena.name}: ${seats.map((s, i) => `${s.car}/${partsKey(s.parts)} ${kills[i]}-${deaths[i]}`).join("  ")}\n`,
  );
}

if (MERGE)
  for (const f of readdirSync("runs/balance").filter((f) => f.startsWith(`rr-${WHAT}-`) && f.endsWith(".json")))
    for (const [k, t] of Object.entries(JSON.parse(readFileSync(`runs/balance/${f}`, "utf8")) as Record<string, Tally>))
      add(k, (s) => {
        for (const x of Object.keys(t) as (keyof Tally)[]) s[x] += t[x];
      });
const rows = [...tally.entries()].sort((a, b) => b[1].kills / b[1].n - a[1].kills / a[1].n);
const f = (x: number, d = 1) => x.toFixed(d).padStart(7);
console.log(
  `${"entry".padEnd(18)}${"games".padStart(7)}${"win%".padStart(7)}${"K/g".padStart(7)}${"D/g".padStart(7)}${"K/D".padStart(7)}${"dmg/g".padStart(7)}${"tkn/g".padStart(7)}${"crash".padStart(7)}${"wreck".padStart(7)}`,
);
for (const [k, t] of rows)
  console.log(
    k.padEnd(18) +
      String(t.n).padStart(7) +
      f((100 * t.wins) / t.n, 0) +
      f(t.kills / t.n) +
      f(t.deaths / t.n) +
      f(t.kills / Math.max(1, t.deaths), 2) +
      f(t.dealt / t.n, 0) +
      f(t.taken / t.n, 0) +
      f(t.crash / t.n, 0) +
      f(t.wrecks / t.n),
  );
mkdirSync("runs/balance", { recursive: true });
if (!MERGE)
  writeFileSync(
    `runs/balance/rr-${BASELINE ? "base" : ""}${WHAT}-${FIRST}.json`,
    JSON.stringify(Object.fromEntries(tally), null, 1),
  );
