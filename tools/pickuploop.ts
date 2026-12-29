// Can a pickup be farmed? Per weapon spot, a CPU driver alone in the arena with only that spot holding a pickup:
//   spawns  seconds from each of the eight start spawns to it (nearest / median / farthest; how many got there in 60 s)
//   loop    it collects, throws the weapon away at once and goes back for it: median seconds from one collection to the
//           next (rules.pickupReturn / arenaPickups included; firing the shots comes on top), how many in the run
//   pass    the car's speed as it collects, and its lowest speed in the 2 s either side: a spot on the fast line is
//           passed flat out, one that asks for commitment is not
// Usage: node --experimental-transform-types tools/pickuploop.ts [arena ...|all] [--only=rocket,plasma] [--secs=120]
//        [--at=x,y,z] (try a spot instead: x, y, z of the pickup, y = floor + 1.2)   [--defs=<module>]
import { BATTLE_ARENAS as CURRENT } from "../src/sim/arenas/battle.ts";
import type { ArenaDef } from "../src/sim/arena.ts";
import { Bot } from "../src/sim/bot.ts";
import { defaultTuning } from "../src/sim/tuning.ts";
import { World } from "../src/sim/world.ts";
import { heavy } from "./lib/queue.ts";

const flags = process.argv.slice(2).filter((a) => a.startsWith("--"));
const names = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const flag = (k: string) => flags.find((f) => f.startsWith(`--${k}=`))?.slice(k.length + 3);
const SECS = Number(flag("secs") ?? 120);
const only = flag("only")?.split(",");
const tries = flags.filter((f) => f.startsWith("--at=")).map((f) => f.slice(5).split(",").map(Number));
const defsArg = flag("defs");
const DEFS: Record<string, ArenaDef> = defsArg
  ? (await import(new URL(defsArg, `file://${process.cwd()}/`).href)).BATTLE_ARENAS
  : CURRENT;
const list = !names.length || names[0] === "all" ? Object.keys(DEFS) : names;
await heavy(`pickuploop ${names.join(" ")}`);

const mid = (a: number[]) => [...a].sort((x, y) => x - y)[Math.floor((a.length - 1) / 2)];
const n0 = (v: number | undefined) => (v === undefined ? "-" : v.toFixed(0));

for (const name of list) {
  const def = DEFS[name];
  const spots = tries.length
    ? tries.map((p) => ({ kind: "try", p }))
    : def.weapons.filter((w) => !only || only.includes(w.kind)).map((w) => ({ kind: w.kind as string, p: [...w.p] }));
  console.log(
    `\n${name}\n  spot      at                   spawns: got, near / mid / far s   loop s (times)   pass m/s, lowest`,
  );
  for (const s of spots) {
    const kind = (s.kind === "try" ? "gatling" : s.kind) as ArenaDef["weapons"][number]["kind"];
    const solo = { ...def, weapons: [{ p: s.p, kind }], powerSpots: [], powers: [] } as unknown as ArenaDef;
    const run = (spawn: number, secs: number, once: boolean) => {
      const w = new World({
        arena: solo,
        players: [{ team: 0, car: "monarch" }],
        seed: 3 + spawn,
        tuning: defaultTuning(),
        spawnAt: [spawn],
      });
      const bot = new Bot(0, w, 7 + spawn);
      const at: number[] = [],
        v: number[] = [];
      let drop = false;
      for (let k = 0; k < secs * 60; k++) {
        w.step([{ ...bot.command(w), drop }]);
        drop = false;
        const b = w.cars[0].body.vel;
        v.push(Math.hypot(b.x, b.y, b.z));
        if (w.events.some((e) => e.type === "pickup")) {
          at.push(k);
          drop = true;
          if (once) break;
        }
      }
      return { at, v };
    };
    const first = def.spawns
      .map((_, i) => run(i, 60, true).at[0])
      .filter((k) => k !== undefined)
      .map((k) => k / 60)
      .sort((a, b) => a - b);
    const gaps: number[] = [],
      pass: number[] = [],
      low: number[] = [];
    for (const sp of [0, 5]) {
      const { at, v } = run(sp, SECS, false);
      at.forEach((k, i) => {
        if (i) gaps.push((k - at[i - 1]) / 60);
        pass.push(v[k]);
        low.push(Math.min(...v.slice(Math.max(0, k - 120), k + 120)));
      });
    }
    console.log(
      `  ${s.kind.padEnd(8)}  ${s.p
        .map((v) => +v.toFixed(1))
        .join(", ")
        .padEnd(20)} ${first.length}/8, ${n0(first[0])} / ${n0(mid(first))} / ${n0(first[first.length - 1])}`.padEnd(
        66,
      ) +
        `${gaps.length ? mid(gaps).toFixed(1) : "-"} (${gaps.length})`.padEnd(17) +
        `${n0(mid(pass))}, ${n0(mid(low))}`,
    );
  }
}
