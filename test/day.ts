// The day over the arenas (src/view/day): the clock, the paths of the sun and the moon, the light of every hour.
import { readFileSync } from "node:fs";
import { BATTLE_ARENAS } from "../src/sim/arenas/battle.ts";
import { World } from "../src/sim/world.ts";
import { defaultTuning } from "../src/sim/tuning.ts";
import {
  bounceAt,
  DAY_SECS,
  hourAt,
  matchHour,
  moonAt,
  onPath,
  pathOf,
  PLANS,
  startHour,
} from "../src/view/day/plan.ts";
import { DayState, envScale, keysAt, stateAt } from "../src/view/day/state.ts";
import { THEMES } from "../src/view/themes.ts";

type Test = (name: string, f: () => void) => void;
type Ok = (c: unknown, why: string) => void;

/** The most any part of the light may change in a thirtieth of a second (levels on the picture; 1 = white). */
const LIMIT = 0.02;

export function dayTests(test: Test, ok: Ok): void {
  test("day: the clock never goes back and is round after a day", () => {
    for (const from of Array.from({ length: 24 }, (_, h) => h + 0.3)) {
      ok(Math.abs(hourAt(from, DAY_SECS) - from) < 1e-6, `${from}`);
      let went = 0;
      for (let t = 1; t <= DAY_SECS; t++) {
        const d = (hourAt(from, t) - hourAt(from, t - 1) + 24) % 24;
        ok(d > 0 && d < 0.1, `from ${from} at ${t} s: a step of ${d} h`);
        went += d;
      }
      ok(Math.abs(went - 24) < 1e-6, `${went} h`);
    }
    ok(matchHour("plaza", "night", 1, 0) === matchHour("plaza", "night", 2, 300), "a fixed hour stands still");
    ok(matchHour("dungeon", "cycle", 1, 100) === 0, "the Dungeon has none");
  });

  test("day: a match starts at any moment of the day, by its seed alone", () => {
    const N = 24000,
      bins = new Array<number>(12).fill(0);
    for (let seed = 0; seed < N; seed++) {
      const h = startHour(seed);
      ok(h >= 0 && h < 24 && h === startHour(seed), `${seed}: ${h}`);
      let t = 0;
      for (let k = DAY_SECS / 2; k > 0.01; k /= 2) if (hourAt(0, t + k) <= h) t += k;
      bins[Math.floor((t / DAY_SECS) * 12)]++;
    }
    ok(
      bins.every((n) => Math.abs(n / (N / 12) - 1) < 0.12),
      `seconds of the day: ${bins}`,
    );
    for (const a of Object.keys(PLANS)) ok(matchHour(a, "cycle", 77, 0) === startHour(77), a);
  });

  test("day: the designed key light lies on the path of the sun or the moon, and in the bake", () => {
    for (const [a, p] of Object.entries(PLANS)) {
      const l = Math.hypot(...p.key),
        path = pathOf(a);
      if (p.by === "moon" || p.by === "lamps") {
        const m = onPath(path, moonAt(p.own));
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
        stateAt(def, th, hourAt(0, t), S);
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
            ok(Math.abs(v - last![i]) < 0.5, `${a} at ${S.hour.toFixed(2)} h: ${i} ${last![i]} -> ${v}`),
          );
        last = now;
      }
    }
  });

  test("day: the light goes round without a step (every thirtieth of a second of a whole day and over its end)", () => {
    // [what, its numbers, the most one of them may change in a step]: levels as they are on the picture
    for (const a of Object.keys(PLANS)) {
      const def = BATTLE_ARENAS[a],
        th = THEMES[a],
        S = new DayState(),
        env = envScale(def, th);
      const look = (): [string, number[], number][] => {
        const e = S.exposure * 2 ** -S.dim,
          O = S.dome;
        const lit = (c: { r: number; g: number; b: number }, k = e) => [c.r * k, c.g * k, c.b * k];
        const l = Math.max(...lit(S.key.color, e * env));
        const on = (c: number[], d: { x: number; y: number; z: number }) =>
          [d.x, d.y, d.z].map((v) => v * Math.max(...c));
        return [
          ["key", lit(S.key.color, e * env), LIMIT],
          ["the key's side", on([l], S.key.dir), LIMIT],
          ["floods", [S.floods], LIMIT],
          ["exposure", [Math.log2(S.exposure), S.toe, S.skyLevel, S.contrast, S.saturation, S.rest], LIMIT],
          ["the eye", S.adapt, LIMIT],
          ["sky light", lit(S.sky, e * env), LIMIT],
          ["bounce", S.shares.toArray().map((v) => v * Math.max(...lit(S.bounce, e * env))), LIMIT],
          ["lamps", [S.lamps, S.inside, S.signs, S.windows, S.beams, S.head], LIMIT],
          ["shade", [...lit(S.fill), ...lit(S.under)], LIMIT],
          // (times what the designed look has: a bigger number)
          ["things' light", lit(S.lit, 1), LIMIT * 4],
          ["fog", [...lit(S.fog), ...lit(S.haze), S.fogDensity / S.fogWas], LIMIT],
          ["sun in the fog", on(lit(S.fogSun), S.key.dir), LIMIT],
          ["air", [...lit(S.air.color), ...on(lit(S.air.sun), S.air.dir), S.air.g], LIMIT],
          ["cars' key", S.key.dir.toArray().map((v) => v * S.turn), LIMIT],
          ["sky", [O.top, O.horizon, O.glow, O.city, O.ground, O.cloudSky].flatMap((c) => lit(c)), LIMIT],
          ["sky's level", [O.day * e * 0.07, O.dusk * e, O.stars, O.aurora, O.cover, O.cirrus], LIMIT],
          ["clouds' sun", [...lit(O.cloudSun), ...on(lit(O.cloudSun), O.cloudDir)], LIMIT],
          ["discs", [...S.sun.toArray(), ...S.moon.toArray(), ...lit(O.sunCol, e / 26), ...lit(O.moonCol, 1)], LIMIT],
        ];
      };
      let last: ReturnType<typeof look> | null = null;
      const dir = S.key.dir.clone();
      for (let i = 0; i <= DAY_SECS * 30 + 30; i++) {
        stateAt(def, th, hourAt(0, i / 30), S);
        const now = look();
        if (last) {
          now.forEach(([what, v, most], k) => {
            const d = Math.max(...v.map((x, j) => Math.abs(x - last![k][1][j])));
            ok(d < most, `${a} at ${S.hour.toFixed(3)} h: ${what} steps by ${d.toFixed(4)}`);
          });
          // (the key may turn round only while there is nothing of it)
          const l = Math.max(...now[0][1]);
          if (l > 0.01) {
            const g = dir.angleTo(S.key.dir) * 57.3;
            ok(g < 0.2, `${a} at ${S.hour.toFixed(3)} h: the key turns by ${g.toFixed(2)} degrees`);
          }
        }
        last = now;
        dir.copy(S.key.dir);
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
