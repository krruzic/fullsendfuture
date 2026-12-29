// The announcer (src/app/announcer): the event table hangs together, watching a battle doesn't change it, the director never talks
// over himself, pairs a set-up with its pay-off and keeps to the option, and the looks ahead see what is coming.
import { Director, Memory, type LogEntry, type Moment, type Said } from "../src/app/announcer/director.ts";
import { Moments } from "../src/app/announcer/moments.ts";
import {
  COLOURS,
  EVENTS,
  Script,
  clips,
  packOf,
  readLines,
  words,
  type EventId,
  type Line,
} from "../src/app/announcer/script.ts";
import { statSync } from "node:fs";
import voice from "../data/voice.json" with { type: "json" };
import written from "../data/announcer.json" with { type: "json" };
import type { ArenaDef } from "../src/sim/arena.ts";
import { TEST_ARENA } from "../src/sim/arenas/test.ts";
import { makeBots } from "../src/sim/bot.ts";
import { v3 } from "../src/sim/math.ts";
import { defaultTuning } from "../src/sim/tuning.ts";
import { IDLE, World } from "../src/sim/world.ts";
import { cleanSave, defaultSave } from "../src/ui/setup.ts";
import { Mulberry32 } from "@kindling/core";
import { hold } from "./bowl.ts";

type T = (name: string, f: () => void) => void;
type Ok = (c: unknown, msg: string) => void;
type Eq = <V>(a: V, b: V, msg: string) => void;

const IDS = Object.keys(EVENTS) as EventId[];

/** A director with its log, and the lines it said. */
function booth(seed = 1, script = new Script()) {
  const log: LogEntry[] = [];
  const rng = new Mulberry32(seed);
  const d = new Director(script, () => undefined, { log: (e) => log.push(e), rng: () => rng.next() });
  const said = () => log.filter((e): e is { type: "said" } & Said => e.type === "said");
  const run = (from: number, to: number) => {
    for (let t = from; t < to; t += 1 / 60) d.update(t);
  };
  return { d, log, said, run };
}
const at = (event: EventId, t: number, more: Partial<Moment> = {}): Moment => ({
  event,
  at: t,
  names: { a: "red", b: "blue" },
  tags: [],
  ...more,
});

/** A floor 120 m square with nothing round it. */
const EDGE: ArenaDef = {
  name: "edge",
  size: 600,
  killY: -20,
  prims: [{ t: "box", p: [0, -1, 0], s: [120, 2, 120] }],
  spawns: [
    { p: [0, 1.2, 0], yaw: 0 },
    { p: [-50, 1.2, -50], yaw: 0 },
  ],
  weapons: [],
  powerSpots: [],
  powers: [],
};

/** Drives car 0 flat out along +z; what the announcer was told, with the time. */
function drive(secs: number, set: (w: World) => void): [string, number][] {
  const w = new World({ arena: EDGE, players: [{ team: 0 }, { team: 1 }], seed: 3, tuning: defaultTuning() });
  w.cars[0].body.pos = v3(0, 0.8, -20);
  w.cars[0].body.vel = v3(0, 0, 30);
  w.cars[0].safeUntil = 0;
  set(w);
  const got: [string, number][] = [];
  const m = new Moments((x) => got.push([x.event, x.at]));
  for (let k = 1; k < secs * 60; k++) {
    w.step([{ ...IDLE, throttle: 1 }, IDLE]);
    m.step(w, w.events, k / 60);
  }
  return got;
}

export function announcerTests(test: T, ok: Ok, eq: Eq): void {
  test("announcer: the event table hangs together", () => {
    for (const id of IDS) {
      const E = EVENTS[id];
      ok(E.stub.length && E.priority >= 1 && E.priority <= 5 && E.maxSecs <= 5.5, `${id}: stub, priority, maxSecs`);
      for (const s of E.stub) {
        ok(!s.includes("{a}") || E.a, `${id} names {a}, which it hasn't got`);
        ok(!s.includes("{b}") || E.b, `${id} names {b}, which it hasn't got`);
      }
      const V = E.variants;
      ok(V.plain + V.one + V.two > 0, `${id}: no lines asked for`);
      ok((!V.one || E.a) && (!V.two || (E.a && E.b)), `${id}: more colours than it has cars`);
      if (E.pair && E.pair.with !== "any") {
        const o = EVENTS[E.pair.with as EventId]?.pair;
        ok(o && o.with === id && o.role !== E.pair.role, `${id}: its pair is ${E.pair.with}`);
      }
    }
  });

  test("announcer: lines of both shapes, their words and their recordings", () => {
    const [set, pay, miss] = readLines({
      id: "g",
      event: "ram.closing",
      before: "Here comes Blue.",
      after: "There goes Red.",
      ifMissed: "And past.",
    });
    eq(`${set.event} ${set.text}`, "ahead.ram Here comes {b}.", "the set-up names the ram");
    eq(`${pay.event} ${pay.text} ${pay.with}`, "pay.ram There goes {a}. g.before", "its pay-off names the wreck");
    eq(`${miss.event} ${miss.with}`, "phew g.before", "and its miss");
    eq(words({ text: "Too high. that's TOO high..." }, {}), "Too high. That's too high...", "no capitals on screen");
    eq(readLines({ id: "x", event: "nonsense", text: "?" }).length, 0, "an unknown event");
    const l: Line = { id: "s.1", event: "ahead.sights", text: "{b}'s got you lined up", needs: [], to: "a" };
    const names = { a: "yellow", b: "green" } as const;
    eq(words(l, names), "Yellow! Green's got you lined up", "address and call");
    eq(clips(l, names, 2)!.join(), "name.yellow.2,s.1.green", "two recordings");
    eq(clips({ ...l, to: undefined, text: "{a} and {b}" }, names), null, "never two colours in one recording");
    eq(clips(l, { a: "yellow" }), null, "nor a colour the moment hasn't got");
    eq(packOf({ event: "open", needs: ["arena:tundra"] }), "arena:tundra", "an arena's own pack");
  });

  test("announcer: watching a battle leaves it as it was, and every event is in the table", () => {
    const play = (watch: boolean) => {
      const players = [0, 1, 2, 3].map((team) => ({ team }));
      const w = new World({ arena: TEST_ARENA, players, seed: 5, tuning: defaultTuning() });
      const bots = makeBots(w, [0, 1, 2, 3]);
      const b = booth();
      const m = new Moments((x) => {
        ok(x.event in EVENTS, `no event ${x.event}`);
        b.d.request(x);
      });
      for (let k = 1; k < 45 * 60; k++) {
        w.step(bots.map((c) => c.command(w)));
        if (!watch) continue;
        m.step(w, w.events, k / 60);
        b.d.update(k / 60);
      }
      if (watch) ok(b.said().length > 3, `only ${b.said().length} lines`);
      return w.hash();
    };
    eq(play(true), play(false), "the battle");
  });

  test("announcer: one line at a time, whatever is thrown at him", () => {
    const { d, log, said, run } = booth(9);
    const rng = new Mulberry32(4);
    for (let t = 0; t < 240; t += 0.4) {
      d.request(at(IDS[rng.int(IDS.length)], t));
      run(t, t + 0.4);
    }
    const lines = said();
    ok(lines.length > 20, `only ${lines.length} lines`);
    const cuts = log.filter((e) => e.type === "cut").map((e) => e.at);
    for (let i = 1; i < lines.length; i++)
      ok(lines[i].at >= lines[i - 1].end - 1e-6 || cuts.includes(lines[i].at), `talks over himself at ${lines[i].at}`);
    for (const c of cuts) {
      const by = lines.find((l) => l.at === c)!;
      ok(EVENTS[by.m.event].intensity === "peak" || EVENTS[by.m.event].pair?.role === "payoff", `cut by ${by.m.event}`);
    }
    const small = lines.filter((l) => EVENTS[l.m.event].priority <= 3).map((l) => l.line.id);
    eq(new Set(small).size, small.length, "no small line twice in a match");
  });

  test("announcer: a pay-off needs its set-up, and follows it", () => {
    const a = booth();
    a.d.request(at("pay.mine", 0, { key: "k" }));
    a.run(0, 3);
    eq(a.said().length, 0, "no pay-off by itself");
    const b = booth();
    b.d.request(at("ahead.mine", 10, { key: "k", due: 11.2, still: () => true }));
    b.run(10, 11);
    b.d.request(at("kill.mine", 11, { cause: "c" }));
    b.d.request(at("pay.mine", 11, { key: "k", cause: "c" }));
    b.run(11, 15);
    eq(
      b
        .said()
        .map((l) => l.m.event)
        .join(),
      "ahead.mine,pay.mine",
      "set-up, bang, pay-off, and nothing more about that kill",
    );
    ok(b.said()[1].at >= 11.24, "after the bang");
  });

  test("announcer: a written set-up is finished by its own second half, or not at all", () => {
    const pair = (after?: string) => {
      const lines = [
        ...readLines({ id: "m1", event: "mine.ahead", before: "Watch OUT for...", after }),
        ...readLines({ id: "m2", event: "mine.ahead", before: "Clear road.", after: "Wasn't.", needs: ["never"] }),
      ];
      const b = booth(2, new Script(lines, false));
      b.d.request(at("ahead.mine", 10, { key: "k", due: 11.4, still: () => true }));
      b.run(10, 11.2);
      b.d.request(at("pay.mine", 11.2, { key: "k" }));
      b.run(11.2, 15);
      return b
        .said()
        .map((l) => l.text)
        .join(" | ");
    };
    eq(pair("...mines."), "Watch out for... | ...mines.", "its own");
    eq(pair(), "Watch out for...", "silence");
  });

  test("announcer: stale, untrue and minor lines are dropped", () => {
    const a = booth();
    a.d.request(at("lead", 0, { still: () => false }));
    a.d.request(at("kill.rocket", -5));
    a.run(0, 4);
    eq(a.said().length, 0, "said something untrue or late");
    const k = booth();
    k.d.mode = "key";
    k.d.request(at("kill.rocket", 0));
    k.d.request(at("matchpoint", 0));
    k.run(0, 4);
    eq(
      k
        .said()
        .map((l) => l.m.event)
        .join(),
      "matchpoint",
      "KEY MOMENTS",
    );
    const off = booth();
    off.d.mode = "off";
    off.d.request(at("win", 0));
    off.run(0, 4);
    eq(off.log.length, 0, "OFF");
  });

  test("announcer: remembers across matches what he said last", () => {
    const m = new Memory();
    for (const id of ["a", "b", "a"]) m.use(id);
    const r = Memory.read(m.write());
    ok(r.age("a") < r.age("b") && r.age("c") === Infinity, "the ages");
    eq(Memory.read("{broken").n, 0, "a bad save");
  });

  test("announcer: sees a mine, an edge and a lap of the wall", () => {
    const has = (got: [string, number][], e: string) => got.find((x) => x[0] === e)?.[1] ?? NaN;
    const mine = drive(3, (w) =>
      w.mines.push({ id: 900, owner: 1, pos: v3(0, 0.12, 25), vel: v3(), born: -5, resting: true }),
    );
    ok(has(mine, "pay.mine") - has(mine, "ahead.mine") > 0.3, `the mine: ${mine.join(" ")}`);
    const edge = drive(6, () => undefined);
    ok(has(edge, "pay.fall") - has(edge, "ahead.fall") > 0.5, `the edge: ${edge.join(" ")}`);
    let k = 0;
    const got: string[] = [];
    const m = new Moments((x) => got.push(x.event));
    hold("vortex", 32, 6, (w) => m.step(w, w.events, ++k / 60));
    ok(got.includes("bowl"), `the bowl: ${got.join(" ")}`);
  });

  test("announcer: on by default, a save from before he was voiced too", () => {
    eq(defaultSave().settings.commentary, "full", "the default");
    eq(cleanSave({ settings: { announcer: "off" } }).settings.commentary, "full", "the hidden option's old key");
    eq(cleanSave({ settings: { commentary: "key" } }).settings.commentary, "key", "the player's pick");
  });

  test("announcer: a recording with words of its own has its own subtitle, the line's others keep theirs", () => {
    const spoken = { "x.blue": "{a} TIES IT UP!", "y.before": "Heads up" };
    const [l] = readLines({ id: "x", event: "tied", text: "{a}'s drawn LEVEL!", spoken });
    eq(words(l, { a: "blue" }), "Blue ties it up!", "the new take");
    eq(words(l, { a: "red" }), "Red's drawn level!", "an old one");
    const [b, a] = readLines({ id: "y", event: "ahead.mine", before: "Watch out for", after: "Mines.", spoken });
    eq(words(b, {}), "Heads up", "a half");
    eq(words(a, {}), "Mines.", "the other half");
  });

  test("announcer: every clip of every written line is in the packs, where the line looks for it", () => {
    const packs = voice.packs as unknown as Record<string, { file: string; clips: Record<string, number[]> }>;
    const script = new Script(undefined, false);
    const waiting = new Set(written.lines.filter((l) => "toRecord" in l).map((l) => l.id));
    for (const id of IDS)
      for (const l of script.all(id))
        for (const c of waiting.has(l.id.split(".")[0]) ? [] : COLOURS)
          for (const take of [1, 2])
            for (const clip of clips(l, { a: c, b: c }, take) ?? [])
              ok(packs[clip.startsWith("name.") ? "core" : packOf(l)]?.clips[clip], `${id}: no ${clip}`);
    for (const p of Object.values(packs)) {
      const size = statSync(new URL(`../public/voice/${p.file}`, import.meta.url)).size;
      const end = Math.max(...Object.values(p.clips).map((c) => c[0] + c[1]));
      eq(size, end, p.file);
    }
  });

  test("announcer: never the same line within two and a half minutes, nor a small one twice in a match", () => {
    const { d, said, run } = booth(3, new Script(undefined, false));
    for (let t = 0; t < 400; t += 4) {
      d.request(at("matchpoint", t));
      d.request(at("kill.rocket", t));
      run(t, t + 4);
    }
    const when = (id: string) =>
      said()
        .filter((l) => l.line.id === id)
        .map((l) => l.at);
    eq(when("n36").length, 1, "the small line");
    const big = when("n33");
    ok(big.length > 1 && big.every((t, i) => !i || t - big[i - 1] >= 150), `the big one at ${big.join(" ")}`);
  });
}
