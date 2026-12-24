// CPU drivers and the boost pieces, watched: 4 bots, both bots2 set-ups and seeds; counts every time a bot comes on
// a boost strip (lined up or not), every boost-ramp launch and where it lands, and every self-wreck with where the
// car was 1.5 s before (a fall after a ramp shows here).
//   node --experimental-transform-types tools/boostbots.ts [arena ...|all] [secs=60] [--v]
import { BATTLE_ARENAS } from "../src/sim/arenas/battle.ts";
import { Bot } from "../src/sim/bot.ts";
import { wheelsDown } from "../src/sim/car.ts";
import { CAR_IDS } from "../src/sim/cars.ts";
import { defaultTuning } from "../src/sim/tuning.ts";
import { IDLE, World } from "../src/sim/world.ts";

const args = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const V = process.argv.includes("--v");
const names = args.filter((a) => isNaN(Number(a)));
const secs = Number(args.find((a) => !isNaN(Number(a))) ?? 60);
const list = !names.length || names[0] === "all" ? Object.keys(BATTLE_ARENAS) : names;
for (const name of list) {
  let on = 0,
    lined = 0,
    launches = 0,
    clean = 0,
    wrecks = 0,
    after = 0,
    padsOn = 0,
    against = 0;
  const notes: string[] = [];
  for (const cfg of ["cpu", "human"])
    for (const seed of [1, 2]) {
      const T = defaultTuning();
      T.rules.killsToWin = 999;
      const w = new World({
        arena: BATTLE_ARENAS[name],
        players: Array.from({ length: 4 }, (_, i) => ({ team: i, car: CAR_IDS[(i * 5 + seed) % CAR_IDS.length] })),
        seed,
        tuning: T,
      });
      const bots = w.cars.map((c) => new Bot(c.id, w, seed * 31));
      const st = w.cars.map(() => ({ was: false, air: 0, launchT: -9, trail: [] as string[], padWas: false }));
      for (let k = 0; k < secs * 60; k++) {
        w.step(bots.map((b, i) => (cfg === "human" && i === 0 ? IDLE : b.command(w))));
        for (const e of w.events)
          if (e.type === "kill" && e.weapon === "wreck") {
            wrecks++;
            const s = st[(e as { victim: number }).victim];
            if (s && w.time - s.launchT < 6) after++;
            if (s)
              notes.push(
                `${cfg}${seed} t${w.time.toFixed(0)} wreck car${(e as { victim: number }).victim}: ${s.trail.slice(-4).join(" > ")}${w.time - s.launchT < 6 ? " (after a ramp)" : ""}`,
              );
          }
        w.cars.forEach((c, i) => {
          const b = c.body,
            s = st[i];
          if (k % 30 === 0) s.trail.push(`${b.pos.x.toFixed(0)},${b.pos.y.toFixed(0)},${b.pos.z.toFixed(0)}`);
          const onRamp = b.boostT > 0 && b.launchV > 0;
          const onPad = b.boostT > 0 && b.launchV === 0;
          if (onPad && !s.padWas) {
            padsOn++;
            if (b.vel.x * b.boostDir.x + b.vel.z * b.boostDir.z < -2) against++;
          }
          s.padWas = onPad;
          if (onRamp && !s.was) {
            on++;
            if (b.launchOn) lined++;
          }
          if (b.launchT > 0 && w.time - s.launchT > 1) {
            launches++;
            s.launchT = w.time;
            s.air = 1;
          }
          if (s.air && w.time - s.launchT > 0.4 && wheelsDown(b) >= 2) {
            s.air = 0;
            if (c.alive) clean++;
          }
          s.was = onRamp;
        });
      }
    }
  console.log(
    `${name.padEnd(9)} ramps: on ${on} times (${lined} lined up), ${launches} launches, ${clean} landed on wheels; pads: on ${padsOn} times, ${against} against the arrows; self-wrecks ${wrecks} (${after} within 6 s of a launch)`,
  );
  if (V) for (const n of notes) console.log("   " + n);
}
