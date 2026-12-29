// Can every pickup and power-up spot be had? Per arena, per spot (weapons, then power-up spots):
//   route   ground: a path on the drive graph (src/sim/nav.ts) from the spawns without a launch; jump: only with a
//           launch edge (off a ramp / kicker lip onto a deck); none: no path on wheels (wings only, `pnpm soak wings`)
//   bots    a CPU driver (src/sim/bot.ts) alone in the arena with only that spot holding a pickup (a power-up spot: the
//           repair, the car nearly dead), from the three spawns farthest from it: how many got it within 60 s and the median time (the physics, not the graph)
// Usage: node --experimental-transform-types tools/pickups.ts [arena ...|all] [--secs=60]
import { BATTLE_ARENAS } from "../src/sim/arenas/battle.ts";
import { buildArena, type ArenaDef } from "../src/sim/arena.ts";
import { Bot } from "../src/sim/bot.ts";
import { navFor } from "../src/sim/nav.ts";
import { defaultTuning } from "../src/sim/tuning.ts";
import { World } from "../src/sim/world.ts";
import { perArena } from "./lib/memo.ts";

const args = process.argv.slice(2);
const SECS = Number(args.find((a) => a.startsWith("--secs="))?.slice(7) ?? 60);
const WHY = args.includes("--why");
const names = args.filter((a) => !a.startsWith("--"));
const list = !names.length || names[0] === "all" ? Object.keys(BATTLE_ARENAS).filter((n) => n !== "roadkill") : names;
// one run per arena, cached while the sim and that arena are unchanged (tools/lib/memo.ts)
await perArena({ list, defs: BATTLE_ARENAS, skip: WHY });

for (const name of list) {
  const def = BATTLE_ARENAS[name];
  const world = buildArena(def).world;
  const nav = navFor(world, def.size);
  const C = nav.cell;
  const reach = (jumps: boolean) => {
    const seen = new Uint8Array(nav.count);
    const st: number[] = [];
    for (const s of def.spawns) {
      const n = nav.nearest({ x: s.p[0], y: s.p[1], z: s.p[2] });
      if (n >= 0 && !seen[n]) ((seen[n] = 1), st.push(n));
    }
    while (st.length) {
      const a = st.pop()!;
      for (let k = nav.fStart[a]; k < nav.fStart[a + 1]; k++) {
        const b = nav.fTo[k];
        const jump = Math.hypot(nav.x[b] - nav.x[a], nav.z[b] - nav.z[a]) > C * 1.5;
        if (seen[b] || (jump && !jumps)) continue;
        seen[b] = 1;
        st.push(b);
      }
    }
    return seen;
  };
  const ground = reach(false),
    any = reach(true);
  const spots = [
    ...def.weapons.map((w) => ({ what: w.kind as string, p: w.p, power: -1 })),
    ...def.powerSpots.map((p, i) => ({ what: `power${i}`, p, power: i })),
  ];
  console.log(`\n${name}`);
  console.log("  spot        at                    route   bots (got / tries, median s)");
  for (const s of spots) {
    const at = { x: s.p[0], y: s.p[1], z: s.p[2] };
    const lip = nav.through(at);
    const node = nav.nearest(at, 1.6, 1);
    const route =
      lip >= 0 && any[lip] ? "jump" : node < 0 ? "none" : ground[node] ? "ground" : any[node] ? "jump" : "none";
    // the bot test: this spot is the arena's only pickup
    const solo: ArenaDef =
      s.power < 0
        ? { ...def, weapons: [{ p: s.p, kind: "gatling" }], powerSpots: [], powers: [] }
        : { ...def, weapons: [], powerSpots: [s.p], powerReach: [def.powerReach?.[s.power]], powers: ["repair"] };
    const far = def.spawns
      .map((sp, i) => ({ i, d: Math.hypot(sp.p[0] - s.p[0], sp.p[2] - s.p[2]) }))
      .sort((a, b) => b.d - a.d)
      .slice(0, 3);
    const times: number[] = [];
    for (const f of far) {
      const T = defaultTuning();
      const w = new World({
        arena: solo,
        players: [{ team: 0, car: "monarch" }],
        seed: 3 + f.i,
        tuning: T,
        spawnAt: [f.i],
      });
      const bot = new Bot(0, w, 7 + f.i);
      for (const p of w.powers) p.readyAt = 0;
      if (s.power >= 0) w.cars[0].hp = w.cars[0].T.car.hp * 0.2;
      let got = -1;
      for (let k = 0; k < SECS * 60 && got < 0; k++) {
        w.step([bot.command(w)]);
        if (w.events.some((e) => e.type === "pickup")) got = w.time;
      }
      if (got >= 0) times.push(got);
      else if (WHY)
        console.log(
          `    miss from spawn ${f.i}: ended at ${[w.cars[0].body.pos.x, w.cars[0].body.pos.y, w.cars[0].body.pos.z].map((v) => v.toFixed(1)).join(", ")} ${JSON.stringify(bot.debug())} gave up ${bot.gaveUp}`,
        );
    }
    times.sort((a, b) => a - b);
    const med = times.length ? times[Math.floor((times.length - 1) / 2)].toFixed(0) : "-";
    console.log(
      `  ${s.what.padEnd(10)}  ${s.p
        .map((v) => +v.toFixed(1))
        .join(", ")
        .padEnd(20)}  ${route.padEnd(6)}  ${times.length} / ${far.length}, ${med}`,
    );
  }
}
