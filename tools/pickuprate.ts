// Do the CPU drivers still collect the pickups? 4 bots fight on an arena; counts pickups taken per bot-minute and
// the spots never taken, the share of driving time with nothing but the pea shooter, and per weapon how often it was
// taken and what it killed. Before / after a placement change: --defs=<module with the old BATTLE_ARENAS>.
//   node --experimental-transform-types tools/pickuprate.ts [arena ...|all] [--secs=120] [--seeds=2] [--defs=..]
import { BATTLE_ARENAS as CURRENT } from "../src/sim/arenas/battle.ts";
import type { ArenaDef } from "../src/sim/arena.ts";
import { Bot } from "../src/sim/bot.ts";
import { CAR_IDS } from "../src/sim/cars.ts";
import { defaultTuning } from "../src/sim/tuning.ts";
import { World } from "../src/sim/world.ts";
import { heavy } from "./lib/queue.ts";

const flags = process.argv.slice(2).filter((a) => a.startsWith("--"));
const names = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const num = (k: string, d: number) => Number(flags.find((f) => f.startsWith(`--${k}=`))?.split("=")[1] ?? d);
const SECS = num("secs", 120),
  SEEDS = num("seeds", 2);
const defsArg = flags.find((f) => f.startsWith("--defs="))?.slice(7);
const DEFS: Record<string, ArenaDef> = defsArg
  ? (await import(new URL(defsArg, `file://${process.cwd()}/`).href)).BATTLE_ARENAS
  : CURRENT;
const list = !names.length || names[0] === "all" ? Object.keys(DEFS) : names;
await heavy(`pickuprate ${names.join(" ")}`);
for (const name of list) {
  const def = DEFS[name];
  const key = (p: { x: number; y: number; z: number }) => `${p.x.toFixed(0)},${p.y.toFixed(0)},${p.z.toFixed(0)}`;
  const spots = new Map<string, number>();
  for (const w of def.weapons) spots.set(key({ x: w.p[0], y: w.p[1], z: w.p[2] }), 0);
  for (const p of def.powerSpots) spots.set(key({ x: p[0], y: p[1], z: p[2] }), 0);
  let weapons = 0,
    powers = 0,
    kills = 0,
    alive = 0,
    unarmed = 0;
  const took: Record<string, number> = {},
    by: Record<string, number> = {};
  for (let seed = 1; seed <= SEEDS; seed++) {
    const T = defaultTuning();
    T.rules.killsToWin = 999;
    const w = new World({
      arena: def,
      players: Array.from({ length: 4 }, (_, i) => ({ team: i, car: CAR_IDS[(i * 5 + seed) % CAR_IDS.length] })),
      seed,
      tuning: T,
    });
    const bots = w.cars.map((c) => new Bot(c.id, w, seed * 31));
    for (let k = 0; k < SECS * 60; k++) {
      w.step(bots.map((b) => b.command(w)));
      for (const c of w.cars) if (c.alive) (alive++, c.weapon === "pea" && unarmed++);
      for (const e of w.events) {
        if (e.type === "kill") (kills++, (by[e.weapon] = (by[e.weapon] ?? 0) + 1));
        if (e.type !== "pickup") continue;
        took[e.kind] = (took[e.kind] ?? 0) + 1;
        if (["repair", "shield", "invis"].includes(e.kind)) powers++;
        else weapons++;
        spots.set(key(e.pos), (spots.get(key(e.pos)) ?? 0) + 1);
      }
    }
  }
  const mins = (SECS * SEEDS * 4) / 60;
  if (flags.includes("--spots")) console.log("  " + [...spots].map(([k, n]) => `${k}: ${n}`).join("  "));
  const never = [...spots].filter(([, n]) => !n).map(([k]) => k);
  console.log(
    `${name.padEnd(9)} per bot-minute: weapons ${(weapons / mins).toFixed(2)}  power-ups ${(powers / mins).toFixed(2)}  kills ${(kills / mins).toFixed(2)}  unarmed ${((unarmed / alive) * 100).toFixed(0)}%  spots never taken ${never.length}/${spots.size}${never.length ? ": " + never.join(" | ") : ""}`,
  );
  console.log(
    `          taken / kills: ${def.weapons.map((w) => `${w.kind} ${took[w.kind] ?? 0} / ${by[w.kind] ?? 0}`).join("  ")}`,
  );
}
