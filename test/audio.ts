// Audio tests (run from test/run.ts): the engine synth stays finite and bounded for every profile through a full
// drive, a silent voice writes silence, the rpm model climbs with speed inside a gear and drops at an upshift,
// every car has an engine, every sample the game asks for exists, music loop points sit inside their files.
import { readdirSync } from "node:fs";
import { EngineVoice, type EngineProfile } from "../src/app/audio/engineDsp.ts";
import { engineRpm } from "../src/app/audio/rpm.ts";
import { CAR_IDS } from "../src/sim/cars.ts";
import { Crowd } from "../src/app/audio/crowd.ts";
import { ARENAS, impulse, samplesOf, spaceAt } from "../src/app/audio/space.ts";
import { BATTLE_ARENAS } from "../src/sim/arenas/battle.ts";
import type { GameEvent, World } from "../src/sim/world.ts";
import audio from "../data/audio.json" with { type: "json" };
import music from "../data/music.json" with { type: "json" };

type T = (name: string, f: () => void) => void;
type Ok = (c: unknown, msg: string) => void;

export function audioTests(test: T, ok: Ok): void {
  const profiles = audio.engines as unknown as Record<string, EngineProfile>;
  for (const [name, p] of Object.entries(profiles))
    test(`engine ${name}: finite, bounded, idle to redline and back`, () => {
      const v = new EngineVoice(p, 48000, 1);
      const buf = new Float32Array(128);
      let peak = 0;
      for (let k = 0; k < 48000 * 3; k += 128) {
        const t = k / 48000;
        v.throttle = t > 0.5 && t < 2 ? 1 : 0;
        v.rpm = p.idle + (p.redline - p.idle) * Math.min(1, Math.max(0, t - 0.5));
        v.process(buf, 128);
        for (const x of buf) {
          ok(Number.isFinite(x), "NaN / Infinity in the output");
          peak = Math.max(peak, Math.abs(x));
        }
      }
      ok(peak > 0.02 && peak < 2, `peak ${peak.toFixed(3)} out of range`);
    });

  test("engine: a voice at level 0 is silent", () => {
    const v = new EngineVoice(profiles.v8muscle, 48000, 1);
    v.level = 0;
    const buf = new Float32Array(128).fill(1);
    ok(!v.process(buf, 128) && buf.every((x) => x === 0), "not silent");
  });

  test("engine rpm: rises through a gear, drops at the upshift", () => {
    const p = profiles.v8muscle;
    const at = (speed: number, gear: number) =>
      engineRpm(p, { speed, gear, gears: 4, top: 100, throttle: 1, airborne: false, shiftT: 0 });
    const span = 100 / (4 * 1.05);
    ok(at(span * 0.9, 1) > at(span * 0.3, 1), "no climb in first");
    ok(at(span * 1.02, 2) < at(span * 0.98, 1), "no drop at the shift");
    ok(at(span * 1.9, 2) <= p.redline, "past the redline");
  });

  test("every car has an engine profile", () => {
    const cars = audio.cars as Record<string, string>;
    for (const id of CAR_IDS) ok(profiles[cars[id]], `${id} has no engine`);
  });

  test("every sound the game plays is in assets/sfx", () => {
    const have = new Set(readdirSync(new URL("../assets/sfx", import.meta.url)).map((f) => f.split(".")[0]));
    const src = (f: string) => readdirSync(new URL(f, import.meta.url));
    ok(src("../src/app").includes("sound.ts"), "sound.ts moved");
    const want = [
      ...Object.keys(audio.gain),
      ...["squeal", "scrape", "rocketfly", "ui_move", "ui_select", "ui_back", "ui_confirm", "ui_error", "count", "go"],
    ];
    for (const id of want) ok(have.has(id), `missing sample ${id}`);
  });

  test("every arena has its ambience and its space, and their samples are in assets/amb", () => {
    const have = new Set(readdirSync(new URL("../assets/amb", import.meta.url)).map((f) => f.split(".")[0]));
    for (const name of Object.keys(BATTLE_ARENAS)) {
      const a = ARENAS[name];
      ok(a?.beds.length && a.spaces.length, `${name} has none`);
      ok(!a.zones || a.spaces.length === 2, `${name}: zones without a second space`);
      for (const id of samplesOf(a)) ok(have.has(id), `${name}: missing ${id}`);
    }
    const h = ARENAS.hirise;
    ok(spaceAt(h, 0, 9, 0) === 1 && spaceAt(h, 0, 25, 0) === 0, "HIRISE: a deck is indoors, the roof is not");
  });

  test("the spaces' impulse responses are finite and of unit energy", () => {
    for (const [name, a] of Object.entries(ARENAS))
      for (const d of a.spaces)
        for (const ch of impulse(d, 48000)) {
          const e = ch.reduce((s, x) => s + x * x, 0);
          ok(Math.abs(e - 1) < 1e-3, `${name}: energy ${e}`);
        }
  });

  test("the crowd cheers a kill, groans at a self-wreck, roars at the win, and settles", () => {
    const w = {
      time: 10,
      over: null,
      cars: [0, 1].map((i) => ({ team: i, alive: true, body: { pos: { x: 30, y: 1, z: 0 } } })),
      T: { rules: { killsToWin: 5 } },
      mods: { points: () => 0 },
    };
    const world = w as unknown as World;
    const c = new Crowd();
    const said = (e: GameEvent[]) => (c.handle(world, e), c.update(world, 0.05).map((s) => s.id));
    const kill = (killer: number): GameEvent => ({ type: "kill", victim: 1, killer, weapon: "rocket" });
    ok(said([kill(0)]).join() === "cheer", "no cheer");
    ok(c.energy > 0.2, "not worked up");
    w.time = 30;
    ok(said([kill(-1)]).join() === "groan", "no groan");
    c.update(world, 60);
    ok(c.energy < 0.01, "never settles");
    w.time = 50;
    ok(said([kill(0), { type: "win", team: 0 }]).join() === "roar,horn,horn,horn", "no roar at the win");
  });

  test("music loop points are inside the tracks and at least 30 s long", () => {
    const tracks = readdirSync(new URL("../assets/music", import.meta.url));
    for (const [name, m] of Object.entries(music)) {
      if (name.startsWith("_")) continue;
      const t = m as { loopStart: number; loopEnd: number };
      ok(tracks.includes(`${name}.ogg`), `${name}.ogg missing`);
      ok(t.loopStart >= 0 && t.loopEnd - t.loopStart > 30, `${name}: loop ${t.loopStart}-${t.loopEnd}`);
    }
    for (const a of audio.battleMusic) ok(a in music, `battle track ${a} has no loop points`);
    ok(audio.battleMusic.length > 1, "nothing else to play in a rematch");
  });
}
