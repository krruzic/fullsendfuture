// The day over the arenas (src/view/day): the clock, the paths of the sun and the moon, the light of every hour.
import { readFileSync } from "node:fs";
import { BATTLE_ARENAS } from "../src/sim/arenas/battle.ts";
import { World } from "../src/sim/world.ts";
import { defaultTuning } from "../src/sim/tuning.ts";
import { bounceAt, DAY_SECS, hourAt, matchHour, moonAt, onPath, pathOf, PLANS } from "../src/view/day/plan.ts";
import { DayState, envScale, keysAt, stateAt } from "../src/view/day/state.ts";
import { THEMES } from "../src/view/themes.ts";

type Test = (name: string, f: () => void) => void;
type Ok = (c: unknown, why: string) => void;

export function dayTests(test: Test, ok: Ok): void {
  test("day: the clock starts at the arena's hour, never goes back and is round after a day", () => {
    for (const [a, p] of Object.entries(PLANS)) {
      ok(Math.abs(matchHour(a, "cycle", 0) - p.start) < 1e-9, `${a} starts at ${matchHour(a, "cycle", 0)}`);
      ok(Math.abs(hourAt(p.start, DAY_SECS) - p.start) < 1e-6, a);
      let went = 0;
      for (let t = 1; t <= DAY_SECS; t++) {
        const d = (hourAt(p.start, t) - hourAt(p.start, t - 1) + 24) % 24;
        ok(d > 0 && d < 0.1, `${a} at ${t} s: a step of ${d} h`);
        went += d;
      }
      ok(Math.abs(went - 24) < 1e-6, `${went} h`);
      ok(matchHour(a, "night", 0) === matchHour(a, "night", 300), "a fixed hour stands still");
    }
    ok(matchHour("dungeon", "cycle", 100) === 0, "the Dungeon has none");
  });

  test("day: the designed key light lies on the path of the sun or the moon, and in the bake", () => {
    for (const [a, p] of Object.entries(PLANS)) {
      const l = Math.hypot(...p.key),
        path = pathOf(a);
      if (p.by === "moon" || p.by === "lamps") {
        const m = onPath(path, moonAt(p.start));
        ok(
          m.every((v, i) => Math.abs(v - p.key[i] / l) < 0.01),
          `${a}: ${m}`,
        );
      }
      const b = bounceAt(a);
      ok(b.length === 4 && b.every((x, i) => !i || x.deg > b[i - 1].deg), `${a}: the bounces go along the path`);
      if (p.by !== "lamps")
        ok(
          b.some((x) => x.dir.every((v, i) => Math.abs(v - p.key[i] / l) < 1e-6)),
          a,
        );
    }
  });

  test("day: no hour is without light, and nothing jumps", () => {
    for (const a of Object.keys(PLANS)) {
      const def = BATTLE_ARENAS[a],
        th = THEMES[a],
        S = new DayState();
      let last: number[] | null = null;
      for (let t = 0; t <= DAY_SECS; t++) {
        stateAt(def, th, matchHour(a, "cycle", t), S);
        const e = S.exposure * 2 ** -S.dim * envScale(def, th);
        const lum = (c: { r: number; g: number; b: number }) => 0.3 * c.r + 0.5 * c.g + 0.2 * c.b;
        const now = [
          lum(S.key.color) * e,
          lum(S.sky) * e,
          S.lamps,
          S.exposure / th.exposure,
          lum(S.fog) * e,
          S.dome.stars,
        ];
        ok(now.every(Number.isFinite), `${a} at ${t} s: ${now}`);
        ok(
          S.lamps > 0.5 || now[0] + now[1] > 0.25,
          `${a} at ${S.hour.toFixed(2)} h: ${now[0] + now[1]} of light, no lamps`,
        );
        ok(S.key.dir.y > 0.05 && Math.abs(S.key.dir.length() - 1) < 1e-3, `${a}: the key at ${S.key.dir.toArray()}`);
        const shares = S.shares.x + S.shares.y + S.shares.z + S.shares.w;
        ok(Math.abs(shares - 1) < 1e-6, `${a}: shares ${shares}`);
        ok(keysAt(def, S).length === (S.floods > 0 ? 2 : 1), a);
        // (a second of match: a tenth of the way from nothing to noon at most)
        if (last)
          now.forEach((v, i) =>
            ok(Math.abs(v - last![i]) < 0.36, `${a} at ${S.hour.toFixed(2)} h: ${i} ${last![i]} -> ${v}`),
          );
        last = now;
      }
    }
  });

  test("day: the hour is the picture's alone (the same battle under any of them)", () => {
    const run = (daytime: "cycle" | "night") => {
      const w = new World({
        arena: BATTLE_ARENAS.plaza,
        players: [{ team: 0 }, { team: 1 }],
        seed: 3,
        tuning: defaultTuning(),
        rules: { daytime },
      });
      const go = {
        steer: 0.2,
        throttle: 1,
        brake: 0,
        pitch: 0,
        handbrake: false,
        wings: false,
        fire: true,
        drop: false,
      };
      for (let i = 0; i < 300; i++) w.step([go, { ...go, steer: -0.1 }] as Parameters<World["step"]>[0]);
      return w.hash();
    };
    ok(run("cycle") === run("night"), "the hour changed the battle");
    for (const f of ["world", "mutators", "bot", "car", "netcode"])
      ok(
        !/daytime/.test(readFileSync(new URL(`../src/sim/${f}.ts`, import.meta.url), "utf8")),
        `${f}.ts reads the hour`,
      );
  });
}
