// Where cars drive on Tundra's snow: four CPU drivers at a time fight a few matches, and the paths of their rear wheels
// on the ground and the decks go into assets/textures/tundra_tracks.bin, for tools/tundra_ground.py to press into the snow's map.
// int16 pairs (x, z in 1/64 m), a path after the other, each ended by (32767, 32767); left and right wheel by turns.
// Usage: node --experimental-transform-types tools/tundra_tracks.ts   (then python3 tools/tundra_ground.py)
import { writeFileSync } from "node:fs";
import { BATTLE_ARENAS } from "../src/sim/arenas/battle.ts";
import { Bot } from "../src/sim/bot.ts";
import { fwdOf, leftOf } from "../src/sim/car.ts";
import { CAR_IDS } from "../src/sim/cars.ts";
import { defaultTuning } from "../src/sim/tuning.ts";
import { World } from "../src/sim/world.ts";
import { heavy } from "./lib/queue.ts";

await heavy("tundra tracks");
const SEEDS = 7,
  SECS = 90,
  STEP = 4;
const out: number[] = [];
for (let seed = 1; seed <= SEEDS; seed++) {
  const T = defaultTuning();
  T.rules.killsToWin = 999;
  const w = new World({
    arena: BATTLE_ARENAS.tundra,
    players: [0, 1, 2, 3].map((i) => ({ team: i, car: CAR_IDS[(seed * 4 + i) % CAR_IDS.length] })),
    seed,
    tuning: T,
  });
  const bots = w.cars.map((_, i) => new Bot(i, w, seed * 31));
  const paths: number[][][] = w.cars.map(() => [[], []]);
  const end = (i: number) => {
    for (const p of paths[i]) {
      if (p.length > 8) out.push(...p, 32767, 32767);
      p.length = 0;
    }
  };
  for (let t = 0; t < SECS * 60; t++) {
    w.step(bots.map((b) => b.command(w)));
    if (t % STEP) continue;
    w.cars.forEach((c, i) => {
      const b = c.body,
        p = b.pos;
      const down = b.wheels[2].contact && b.wheels[3].contact;
      if (!c.alive || !down || p.y > 13) return end(i);
      const f = fwdOf(b.q),
        l = leftOf(b.q);
      [-1, 1].forEach((s, k) => {
        const x = p.x - f.x * 1.35 + l.x * 0.86 * s,
          z = p.z - f.z * 1.35 + l.z * 0.86 * s;
        paths[i][k].push(Math.round(x * 64), Math.round(z * 64));
      });
    });
  }
  w.cars.forEach((_, i) => end(i));
}
writeFileSync("assets/textures/tundra_tracks.bin", Buffer.from(Int16Array.from(out).buffer));
console.log(`${out.length / 2} points`);
