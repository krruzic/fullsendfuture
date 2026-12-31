// Bit-identity check for sim optimisations: 4 CPU drivers fight on every arena under the normal rules and under every
// rules preset (data/rules.json, rotated over the arenas), with mixed cars and parts; the World's section hashes
// (src/sim/netcode.ts: exact float bits) every 10 s and at the end are written to a file or compared with one.
//   node --experimental-transform-types tools/simhash.ts --write=/tmp/opencode/gold.json     (on the commit before)
//   node --experimental-transform-types tools/simhash.ts --check=/tmp/opencode/gold.json     (after the change)
//   [--secs=40] [--only=<arena or preset>]
import { readFileSync, writeFileSync } from "node:fs";
import { BATTLE_ARENAS } from "../src/sim/arenas/battle.ts";
import { Bot } from "../src/sim/bot.ts";
import { worldSections } from "../src/sim/netcode.ts";
import { parseParts } from "../src/sim/parts.ts";
import { PRESETS, presetRules } from "../src/sim/rules.ts";
import { defaultTuning } from "../src/sim/tuning.ts";
import { World, type Command } from "../src/sim/world.ts";

const argv = process.argv.slice(2);
const opt = (k: string, d: string) => argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const secs = Number(opt("secs", "40"));
const only = opt("only", "");
const arenas = Object.keys(BATTLE_ARENAS);
const CARS = ["vortex", "stomper", "brawler", "glider", "apex"];
const PARTS = ["", "v8.manual.slicks.light", "t400.autopro.allterrain.heavy", "hpv8.manualpro.offroad.standard"];

const cases: { name: string; arena: string; preset: string }[] = [
  ...arenas.map((a) => ({ name: `${a}/normal`, arena: a, preset: "" })),
  // (and without the boost, whose steps then never run)
  ...arenas.map((a) => ({ name: `${a}/noboost`, arena: a, preset: "noboost" })),
  ...PRESETS.map((p, i) => ({
    name: `${arenas[i % arenas.length]}/${p.id}`,
    arena: arenas[i % arenas.length],
    preset: p.id,
  })),
].filter((c) => !only || c.name.includes(only));

const out: Record<string, string[]> = {};
const t0 = performance.now();
for (const [ci, c] of cases.entries()) {
  const T = defaultTuning();
  const w = new World({
    arena: BATTLE_ARENAS[c.arena],
    players: [0, 1, 2, 3].map((i) => ({
      team: i,
      car: CARS[(i + ci) % CARS.length],
      parts: parseParts(PARTS[(i + ci) % PARTS.length]),
    })),
    seed: 11 + ci,
    tuning: T,
    rules: c.preset === "noboost" ? { boost: false } : c.preset ? presetRules(c.preset) : undefined,
  });
  const bots = w.cars.map((car) => new Bot(car.id, w, 31 + ci));
  const n = Math.round(secs / w.dt);
  const cmds: Command[] = [];
  const rows: string[] = [];
  for (let k = 1; k <= n; k++) {
    for (let i = 0; i < bots.length; i++) cmds[i] = bots[i].command(w);
    w.step(cmds);
    if (k % 600 === 0 || k === n) {
      const s = worldSections(w);
      rows.push(`${k}:${s.total.toString(16)}:${JSON.stringify(s.sections)}`);
    }
  }
  out[c.name] = rows;
}
const write = opt("write", ""),
  check = opt("check", "");
if (write) {
  writeFileSync(write, JSON.stringify(out, null, 1));
  console.log(
    `${cases.length} matches x ${secs} s written to ${write} (${((performance.now() - t0) / 1000).toFixed(1)} s)`,
  );
} else if (check) {
  const gold = JSON.parse(readFileSync(check, "utf8")) as Record<string, string[]>;
  let bad = 0;
  for (const c of cases) {
    const a = gold[c.name],
      b = out[c.name];
    const k = b.findIndex((r, i) => r !== a?.[i]);
    if (k >= 0 || a?.length !== b.length) {
      bad++;
      console.log(`DIFFERENT ${c.name} from tick ${b[Math.max(0, k)].split(":")[0]}\n  was ${a?.[k]}\n  now ${b[k]}`);
    }
  }
  console.log(
    bad
      ? `${bad} of ${cases.length} matches differ`
      : `identical: ${cases.length} matches x ${secs} s (${((performance.now() - t0) / 1000).toFixed(1)} s)`,
  );
  if (bad) process.exit(1);
} else console.log(JSON.stringify(out, null, 1));
