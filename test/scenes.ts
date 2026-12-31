// The broadcast's scenes (src/ui/scenes.ts) from the sim's side: recording a battle and showing it again changes nothing
// in it, the recording stays its size, the opening online drops the same ticks everywhere, the cameras stay out of walls.
import { botAutopilot } from "../src/sim/bot.ts";
import { BATTLE_ARENAS } from "../src/sim/arenas/battle.ts";
import { buildArena } from "../src/sim/arena.ts";
import { worldHash } from "../src/sim/netcode.ts";
import { defaultTuning } from "../src/sim/tuning.ts";
import { IDLE, World, type Command } from "../src/sim/world.ts";
import { Gate, skipOf } from "../src/app/introGate.ts";
import { dress, Tape } from "../src/view/tape.ts";
import { LEAD, opening, OPENINGS, replayCam, spanOf, TAILS } from "../src/view/sceneCams.ts";

type Test = (name: string, f: () => void) => void;

export function sceneTests(test: Test, ok: (c: unknown, m: string) => void, eq: <T>(a: T, b: T, m: string) => void) {
  const battle = (arena: string, seed: number) =>
    new World({
      arena: BATTLE_ARENAS[arena],
      players: ["vortex", "stomper", "brawler", "glider"].map((car, team) => ({ team, car })),
      seed,
      tuning: defaultTuning(),
      rules: { kills: 2, ammo: "infinite", spawnWeapon: "rocket", meteors: "heavy", lava: true, time: 2 },
    });

  for (const arena of ["stadium", "hirise", "station"])
    test(`a battle recorded and shown again is the same battle (${arena})`, () => {
      const a = battle(arena, 5),
        b = battle(arena, 5);
      const drive = botAutopilot(0, 0.9);
      const tape = new Tape();
      let after = 0;
      for (let k = 0; k < 60 * 150 && after < 400; k++) {
        const cmds = a.cars.map((_, i) => drive(a, i) ?? IDLE);
        a.step(cmds);
        b.step(cmds);
        tape.record(a);
        // (as the page does it: in between, some other moment in its place)
        if (k > 30 && (k % 7 === 0 || a.over)) {
          const undo = dress(a, tape.sample(a.time - 0.31));
          ok(Math.abs(a.time - (b.time - 0.31)) < 1e-6 || tape.to < b.time, "shows the moment asked for");
          undo();
        }
        if (k % 20 === 0) eq(worldHash(a), worldHash(b), `the same after tick ${k}`);
        if (a.over) after++;
      }
      eq(worldHash(a), worldHash(b), "the same at the end");
      ok(a.over, "it was decided");
      ok(tape.to - tape.from <= 300 / 60, "no more than its ring");
      const F = tape.final;
      if (!F) return;
      eq(F.time, tape.overAt, "the deciding kill is the win's");
      ok(
        tape.events(F.time - LEAD, F.time).some((e) => e.type === "kill" && e.victim === F.victim),
        "it is on the tape",
      );
      for (const [tail, most] of [
        [TAILS[0], 6.3],
        [TAILS[1], 4.6],
      ]) {
        const s = spanOf(tape, F, a.simDt, tail);
        ok(s.secs > 2.4 && s.secs < most && s.hit < s.secs, `the replay takes ${s.secs.toFixed(2)} s`);
        ok(s.from >= tape.from && s.to <= tape.to, "all of it is on the tape, the aftermath too");
        ok(s.to - F.time >= tail - 0.01, "the wreck has its time");
      }
      const cam = replayCam(tape, F, a.arena.world);
      if (cam)
        for (let t = F.time - LEAD; t < F.time + 0.1; t += 0.05) {
          const l = cam.look(t);
          ok(
            [l.pos.x, l.pos.y, l.pos.z, l.at.x, l.at.y, l.at.z, l.fov].every(Number.isFinite),
            "a camera with a place",
          );
        }
    });

  test("the tape shares nothing with the battle that the battle changes", () => {
    const w = battle("stadium", 3);
    const drive = botAutopilot(0, 0.9);
    const tape = new Tape();
    for (let k = 0; k < 900; k++) {
      w.step(w.cars.map((_, i) => drive(w, i) ?? IDLE));
      tape.record(w);
      if (k % 10) continue;
      const f = tape.at(w.time);
      const real = new Set<unknown>();
      const walk = (o: unknown, see: (x: object, at: string) => void, at: string) => {
        if (!o || typeof o !== "object") return;
        see(o, at);
        for (const [k, v] of Object.entries(o)) if (!["T", "parts", "dest"].includes(k)) walk(v, see, `${at}.${k}`);
      };
      const { cars, shots, mines, waves, pickups, powers, lifts } = w;
      walk({ cars, shots, mines, waves, pickups, powers, lifts, state: w.match }, (x) => real.add(x), "");
      const { events: _, ...mine } = f;
      walk(mine, (x, at) => ok(!real.has(x), `${at} is the battle's own`), "tape");
      eq(JSON.stringify(f.cars.map((c) => c.body)), JSON.stringify(w.cars.map((c) => c.body)), "a true copy");
    }
  });

  test("the opening online: every machine drops the same ticks, a skip ends it for all", () => {
    const quiet = [IDLE, IDLE];
    const go: Command[] = [{ ...IDLE, throttle: 1 }, IDLE];
    const run = (ticks: Command[][]) => {
      const g = new Gate(228);
      return ticks.map((c) => (g.pass(c) ? 1 : 0)).indexOf(1);
    };
    const long = Array.from({ length: 300 }, () => go);
    eq(run(long), 228, "228 ticks of it");
    const skipped = [...Array.from({ length: 50 }, () => quiet), [IDLE, skipOf(IDLE)], ...long];
    eq(run(skipped), 51, "over on the tick after the skip");
    const g = new Gate(1);
    g.pass(go);
    const late = g.pass([IDLE, skipOf({ ...IDLE, throttle: 1 })])!;
    ok(!late[1].shiftUp && !late[1].shiftDown && late[1].throttle === 1, "a late skip does not shift gears");
    const none = new Gate(0);
    ok(none.pass(go) === go, "without an opening nothing is touched");
  });

  test("the openings' cameras fly clear of every arena", () => {
    for (const [id, moves] of Object.entries(OPENINGS)) {
      const w = buildArena(BATTLE_ARENAS[id]).world;
      eq(moves.length, 2, id);
      for (const n of [1, 2] as const)
        for (let i = 0; i <= 40; i++)
          ok(!w.sphere(opening(id, i / 40, n).pos, 0.8).length, `${id}: in a wall at ${i / 40}`);
    }
    for (const id of Object.keys(BATTLE_ARENAS)) ok(OPENINGS[id], `${id} has an opening`);
  });
}
