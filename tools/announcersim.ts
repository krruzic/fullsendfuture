// The announcer without a voice or a screen: CPU matches played headless through src/app/announcer (the same moments, director and
// lines as the game), and the commentary they would get. Per match: lines a minute, share of the time he talks, the longest
// silence and the longest one in a fight, repeats, what was dropped and why, how often the predictions came true.
//   node --experimental-transform-types tools/announcersim.ts [arena,arena|all] [preset,preset] [seeds=1]
//     (a preset of data/rules.json, or `teams`)
//     --timeline[=from,to]   the lines with their times (--drops: the dropped ones too)
//     --stand-ins            the lines still to be written too, in their stub's words (else only what is recorded, as the game)
//     --mode=full|key        the ANNOUNCER option (full)   --secs=N   longest match (400)
//     --write                puts each event's count a match (fired, said) into data/announcer-events.json `perMatch`
import { readFileSync, writeFileSync } from "node:fs";
import { Director, Memory, type LogEntry, type Mode } from "../src/app/announcer/director.ts";
import { Moments } from "../src/app/announcer/moments.ts";
import { EVENTS, Script, recordings, type EventId } from "../src/app/announcer/script.ts";
import { BATTLE_ARENAS } from "../src/sim/arenas/battle.ts";
import { Bot } from "../src/sim/bot.ts";
import { CAR_IDS } from "../src/sim/cars.ts";
import { preset } from "../src/sim/rules.ts";
import { defaultTuning } from "../src/sim/tuning.ts";
import { World } from "../src/sim/world.ts";
import { matchHour, partOf, PLANS } from "../src/view/day/plan.ts";
import { Mulberry32 } from "@kindling/core";
import voice from "../data/voice.json" with { type: "json" };
import { heavy } from "./lib/queue.ts";

const flags = process.argv.slice(2).filter((a) => a.startsWith("--"));
const [arenaArg = "stadium,atomic,dungeon", ruleArg = "standard,gungame", seedArg = "1"] = process.argv
  .slice(2)
  .filter((a) => !a.startsWith("--"));
const flag = (k: string) => flags.find((f) => f === `--${k}` || f.startsWith(`--${k}=`))?.replace(/^--\w+=?/, "");
const arenas = arenaArg === "all" ? Object.keys(BATTLE_ARENAS) : arenaArg.split(",");
const mode = (flag("mode") || "full") as Mode;
const SECS = Number(flag("secs") || 400);
const span = (flag("timeline") || "0,9999").split(",").map(Number);
await heavy(`announcersim ${arenaArg} ${ruleArg}`);

const memory = new Memory();
const all = flag("stand-ins") !== undefined;
const script = new Script(undefined, all);
const LENGTH = new Map(
  Object.values(voice.packs as unknown as Record<string, { clips: Record<string, number[]> }>).flatMap((p) =>
    Object.entries(p.clips).map(([id, c]) => [id, c[2]] as const),
  ),
);
const lengthOf = (clips: string[]) => clips.reduce((s, c) => s + (LENGTH.get(c) ?? 0), 0.12 * (clips.length - 1));
const fired = new Map<string, number>();
const said = new Map<string, number>();
const tally: Record<string, { made: number; hit: number; ahead: number }> = {};
const why = new Map<string, number>();
const bump = (m: Map<string, number>, k: string) => m.set(k, (m.get(k) ?? 0) + 1);
let matches = 0;
/** Matches with anything from a pack in them: a mode's events are counted over that mode's matches. */
const inPack = new Map<string, number>();

for (const rule of ruleArg.split(","))
  for (const arena of arenas)
    for (let seed = 1; seed <= Number(seedArg); seed++) {
      const def = BATTLE_ARENAS[arena];
      const R = rule === "teams" ? { teams: true } : (preset(rule)?.rules ?? {});
      const w = new World({
        arena: def,
        players: [0, 1, 2, 3].map((i) => ({
          team: R.teams ? i % 2 : i,
          car: CAR_IDS[(i * 5 + seed) % CAR_IDS.length],
        })),
        seed: seed * 7919,
        tuning: defaultTuning(),
        rules: R,
      });
      const bots = w.cars.map((c) => new Bot(c.id, w, seed * 31));
      const rng = new Mulberry32(seed);
      const log: LogEntry[] = [];
      const director = new Director(script, (_l, _m, c) => (c.length ? lengthOf(c) : undefined), {
        has: (c) => c.every((x) => LENGTH.has(x)),
        length: (c) => (c.length ? lengthOf(c) : undefined),
        log: (e) => log.push(e),
        rng: () => rng.next(),
        memory,
      });
      director.mode = mode;
      const packs = new Set<string>();
      const theme = def.theme ?? def.name;
      const hour = () => (PLANS[theme] ? partOf(matchHour(theme, "cycle", w.spec.seed, w.time)).toLowerCase() : "");
      const moments = new Moments(
        (m) => {
          bump(fired, m.event);
          packs.add(EVENTS[m.event].pack);
          director.request(m);
        },
        { hour },
      );
      // the loading card's few seconds, then the battle from 0
      const LOAD = 4;
      const open = [`arena:${theme}`, `hour:${hour()}`];
      bump(fired, "open");
      director.request({ event: "open", at: -LOAD, names: {}, tags: open });
      let now = -LOAD;
      for (; now < 0; now += w.dt) director.update(now);
      let over = Infinity;
      let fight = 0;
      const calm: [number, number][] = [];
      while (now < SECS && now < over + 7) {
        w.step(bots.map((b) => b.command(w)));
        now += w.dt;
        moments.step(w, w.events, now);
        director.update(now);
        if (w.over && over === Infinity) over = now;
        if (w.events.some((e) => e.type === "hit" || e.type === "kill")) {
          if (now - fight > 6) calm.push([fight, now]);
          fight = now;
        }
      }
      matches++;
      for (const p of packs) bump(inPack, p);
      const lines = log.filter((e) => e.type === "said");
      const T = Math.min(now, over);
      let last = 0,
        silence: [number, number] = [0, 0],
        busy: [number, number] = [0, 0],
        talk = 0;
      for (const l of [...lines, { at: T, end: T }]) {
        if (l.at > T) break;
        if (l.at - last > silence[1] - silence[0]) silence = [last, l.at];
        const quiet = calm.reduce((s, [a, b]) => s + Math.max(0, Math.min(b, l.at) - Math.max(a, last)), 0);
        if (l.at - last - quiet > busy[1] - busy[0]) busy = [last, l.at - quiet];
        talk += Math.max(0, Math.min(l.end, T) - Math.max(0, l.at));
        last = l.end;
      }
      const ids = lines.map((l) => l.line.id);
      const again = ids.length - new Set(ids).size;
      let soon = Infinity;
      lines.forEach((l, i) => {
        const was = lines
          .slice(0, i)
          .reverse()
          .find((o) => o.line.id === l.line.id);
        if (was) soon = Math.min(soon, l.at - was.at);
      });
      const drops = log.filter((e) => e.type === "dropped");
      for (const l of lines) bump(said, l.m.event);
      for (const d of drops) bump(why, d.why);
      for (const [k, t] of Object.entries(moments.tally)) {
        tally[k] ??= { made: 0, hit: 0, ahead: 0 };
        tally[k].made += t.made;
        tally[k].hit += t.hit;
        tally[k].ahead += t.ahead;
      }
      const inPlay = lines.filter((l) => l.at >= 0 && l.at <= T).length;
      console.log(
        `${rule} ${arena} #${seed}: ${T.toFixed(0)} s, score ${w.cars.map((c) => c.score).join("-")}, deaths ` +
          `${w.cars.reduce((s, c) => s + c.deaths, 0)} | ${lines.length} lines, ${((inPlay * 60) / T).toFixed(1)} a minute, ` +
          `talks ${((100 * talk) / T).toFixed(0)}% | longest silence ${(silence[1] - silence[0]).toFixed(1)} s at ` +
          `${silence[0].toFixed(0)}, in a fight ${(busy[1] - busy[0]).toFixed(1)} s at ${busy[0].toFixed(0)} | ` +
          `repeats ${again}${again ? ` (closest ${soon.toFixed(0)} s)` : ""} | cut off ${log.filter((e) => e.type === "cut").length} | dropped ${drops.length}`,
      );
      if (flag("timeline") !== undefined)
        for (const e of log) {
          if (e.at < span[0] || e.at > span[1] || (e.type !== "said" && flag("drops") === undefined)) continue;
          const t = `${e.at < 0 ? "-" : " "}${Math.floor(Math.abs(e.at) / 60)}:${(Math.abs(e.at) % 60).toFixed(1).padStart(4, "0")}`;
          if (e.type === "said")
            console.log(
              `  ${t}  ${e.m.event.padEnd(15)} ${EVENTS[e.m.event].intensity.padEnd(8)} ${(e.end - e.at).toFixed(1)} s  "${e.text}"${e.line.stub ? "" : "  *"}`,
            );
          else if (e.type === "cut") console.log(`  ${t}  -- cut off by ${e.by}`);
          else console.log(`  ${t}     (${e.m.event}: ${e.why})`);
        }
    }

const per = (m: Map<string, number>, k: string) => {
  const pack = EVENTS[k as EventId].pack;
  const of = pack === "core" || pack === "arena" ? matches : (inPack.get(pack) ?? matches);
  return Math.round((10 * (m.get(k) ?? 0)) / of) / 10;
};
console.log(`\n${matches} matches. Events a match, fired / said:`);
const list = (Object.keys(EVENTS) as EventId[])
  .filter((k) => fired.has(k))
  .sort((a, b) => per(fired, b) - per(fired, a));
for (let i = 0; i < list.length; i += 4)
  console.log(
    "  " +
      list
        .slice(i, i + 4)
        .map((k) => `${k} ${per(fired, k)} / ${per(said, k)}`.padEnd(32))
        .join(""),
  );
console.log(`never: ${(Object.keys(EVENTS) as EventId[]).filter((k) => !fired.has(k)).join(" ")}`);
console.log(
  "predictions that came true: " +
    Object.entries(tally)
      .map(
        ([k, t]) =>
          `${k} ${t.hit}/${t.made} (${Math.round((100 * t.hit) / Math.max(1, t.made))}%, ${(t.ahead / Math.max(1, t.hit)).toFixed(1)} s ahead)`,
      )
      .join(", "),
);
console.log(
  "dropped: " +
    [...why]
      .sort((a, b) => b[1] - a[1])
      .map(([k, n]) => `${k} ${n}`)
      .join(", "),
);
const rec = recordings();
console.log(
  `the full script: ${rec.events} events, ${rec.lines} lines, ${rec.files} recordings, ${(rec.secs / 60).toFixed(0)} min, ` +
    `${((rec.secs * 48000) / 8 / 1e6).toFixed(1)} MB at 48 kbit/s`,
);

if (flag("write") !== undefined) {
  const file = new URL("../data/announcer-events.json", import.meta.url);
  const out = readFileSync(file, "utf8")
    .split("\n")
    .map((l) => {
      const id = /^ {4}"([\w.]+)": \{"on"/.exec(l)?.[1];
      if (!id || !fired.has(id)) return l;
      const n = `"perMatch": {"fired": ${per(fired, id)}, "said": ${per(said, id)}}`;
      return /"perMatch"/.test(l) ? l.replace(/"perMatch": \{[^}]*\}/, n) : l.replace(/, "stub":/, `, ${n}, "stub":`);
    });
  writeFileSync(file, out.join("\n"));
}
