// The resolution pacer (src/view/pacer.ts) on a machine made of numbers: the card's time per frame as the owner's 3400G
// recorded it (test/data/pacer-traces.json: 20ths of a ms at 1200x676, four views, runs/perf3400/base-vsync.json), a
// display with a refresh, and a browser that starts a frame once the one before the last is on the screen.
import { readFileSync } from "node:fs";
import { Pacer } from "../src/view/pacer.ts";

type Test = (name: string, f: () => void) => void;
type Ok = (c: unknown, msg: string) => void;

const traces = JSON.parse(readFileSync(new URL("./data/pacer-traces.json", import.meta.url), "utf8")) as Record<
  string,
  number[]
>;
const FLOOR = 0.625;
/** What a frame costs besides pixels, as steps between two sizes showed (settle-owner.json; two views: Melee 10.0 and 12.7 ms, p4-tuned2d.json): in
 * pictures of scale 1. */
const fixedOf = (trace: string) => (trace.endsWith("2") ? 0.23 : 0.3);
/** The browser's own part of the card's time (ms): with it the made-up machine is late as often as the real one was. */
const BROWSER = 2;

interface Machine {
  trace: string;
  /** The card against the recording: 0.7 is a card, or a picture, that takes 0.7 of the time. */
  load: number;
  hz?: number;
  /** The card clocks itself down to be this busy, and its timer counts the longer time. */
  lazy?: number;
  timer?: boolean;
  /** The main thread's ms. */
  cpu?: number;
  /** Seconds in which everything costs `by` times as much. */
  blast?: { at: number; for: number; by: number };
}

type Paced = Pick<Pacer, "over" | "period" | "frame">;

/** Plays `secs`; `scale`: held there, else paced; `P`: by another pacer. */
export function play(m: Machine, secs: number, scale?: number, from = 1.25, P: Paced = new Pacer(from, FLOOR, 1.25)) {
  const FIXED = fixedOf(m.trace),
    T = 1000 / (m.hz ?? 60),
    tr = traces[m.trace];
  let t = 0,
    free = 0,
    before = 0,
    clock = 1,
    n = 0,
    steps = 0;
  const told: { at: number; ms: number }[] = [];
  const log: { t: number; over: number; late: boolean; gpu: number }[] = [];
  while (t < secs * 1000) {
    const over = scale ?? P.over;
    const b = m.blast,
      hot = b && t / 1000 >= b.at && t / 1000 < b.at + b.for ? b.by : 1;
    const real = ((tr[n % tr.length] / 20) * m.load * hot * (FIXED + over * over)) / (FIXED + FLOOR * FLOOR);
    if (m.lazy) clock += (Math.max(0.45, Math.min(1, (real + BROWSER) / (T * m.lazy))) - clock) * 0.05;
    const gpu = real / clock;
    const end = Math.max(free, t + 1) + gpu + BROWSER / clock;
    // (the next picture: at a refresh, once the main thread is free and the frame before this one is done)
    const next = Math.ceil(Math.max(t + (m.cpu ?? 6), before, t + 0.1) / T - 1e-6) * T;
    before = free = end;
    told.push({ at: end, ms: gpu });
    const gap = next - t;
    let ms = -1;
    if (told.length && told[0].at <= next) ms = told.shift()!.ms;
    t = next;
    n++;
    log.push({ t: t / 1000, over, late: gap > 1.5 * T, gpu });
    if (scale === undefined && P.frame(gap, m.timer === false ? -1 : ms, m.timer !== false)) steps++;
  }
  const after = (s: number) => log.filter((f) => f.t >= s);
  return {
    P,
    steps,
    late: (s = 0) => after(s).filter((f) => f.late).length / after(s).length,
    over: (s = 0) => after(s).reduce((a, f) => a + f.over, 0) / after(s).length,
    gpu: (s = 0) => after(s).reduce((a, f) => a + f.gpu, 0) / after(s).length,
    at: (s: number) => log.find((f) => f.t >= s)!.over,
  };
}
/** The largest size that holds the refresh when nobody touches it. */
export function best(m: Machine): number {
  let b = FLOOR;
  for (let x = FLOOR; x <= 1.25; x += 0.125) if (play(m, 60, x).late() <= 0.01) b = x;
  return b;
}

export function pacerTests(test: Test, ok: Ok): void {
  test("pacer: the made-up machine is late as often as the 3400G was", () => {
    for (const [trace, want] of [
      ["plaza", 0.9],
      ["melee", 11.6],
      ["atomic", 1.6],
    ] as const) {
      const late = play({ trace, load: 1 }, 20, FLOOR).late() * 100;
      ok(Math.abs(late - want) < 3, `${trace}: ${late.toFixed(1)}% late, the machine ${want}%`);
    }
  });

  test("pacer: it finds the highest size that holds the refresh, from above and from the floor", () => {
    for (const trace of ["plaza", "melee", "atomic"])
      for (const load of [1, 0.8, 0.65, 0.5, 0.35])
        for (const from of [1.25, FLOOR]) {
          const m = { trace, load },
            b = best(m),
            r = play(m, 60, undefined, from),
            what = `${trace} x${load} from ${from}`;
          ok(r.over(20) >= b - 0.15, `${what}: ${r.over(20).toFixed(3)}, ${b} holds`);
          ok(r.late(20) <= play(m, 60, b).late(20) + 0.025, `${what}: ${(r.late(20) * 100).toFixed(1)}% late`);
          ok(r.steps <= 12, `${what}: ${r.steps} steps in a minute`);
        }
  });

  test("pacer: two views as the 3400G drew them: off the floor, and not up and down all the time", () => {
    for (const trace of ["plaza2", "melee2", "hirise2"]) {
      const r = play({ trace, load: 1 }, 180);
      ok(r.over(5) >= 0.7, `${trace}: ${r.over(5).toFixed(3)}`);
      ok(r.late(5) <= 0.025, `${trace}: ${(r.late(5) * 100).toFixed(1)}% late`);
      ok(r.steps <= 9, `${trace}: ${r.steps} steps in three minutes`);
    }
  });

  test("pacer: a timer that is there and never answers does not hold it at the top", () => {
    const m = { trace: "melee", load: 1 },
      P = new Pacer(1.25, FLOOR, 1.25);
    play(m, 30, undefined, 1.25, {
      get over() {
        return P.over;
      },
      get period() {
        return P.period;
      },
      frame: (ms: number) => P.frame(ms, -1, true),
    });
    ok(P.over <= 0.75, `${P.over}`);
  });

  test("pacer: a blast does not leave it on the floor", () => {
    for (const [trace, load] of [
      ["plaza", 0.65],
      ["melee2", 1],
      ["hirise2", 1],
      ["plaza2", 1],
    ] as const) {
      const r = play({ trace, load, blast: { at: 20, for: 3, by: 1.7 } }, 180);
      ok(r.at(19) > FLOOR, `${trace}: up before it (${r.at(19)})`);
      // (a size is only gone back up to with more to spare than it is kept with: that takes a quiet moment)
      ok(r.over(60) >= FLOOR + 0.03, `${trace}: ${r.over(60).toFixed(3)} in the two minutes after it`);
    }
  });

  test("pacer: a step into another moment of the battle does not make the next size up look cheap", () => {
    const P = new Pacer(1.25, FLOOR, 1.25);
    let up = false;
    for (let n = 0; n < 3600; n++) {
      // (the first second costs about the same at any size: uploads; then 12 ms at the floor, one late frame in three seconds)
      const real = (12 * (0.3 + P.over ** 2)) / (0.3 + FLOOR ** 2);
      const gpu = n < 70 ? 22 + P.over : real;
      P.frame(n % 180 === 179 ? 33.33 : 16.67, gpu, true);
      if (n > 300 && P.over > FLOOR) up = true;
    }
    ok(!up, "it went up, to where a frame takes 15 ms");
  });

  test("pacer: a card that clocks itself down does not fool it", () => {
    for (const load of [0.65, 0.5]) {
      const m = { trace: "plaza", load, lazy: 0.95 },
        b = best({ trace: "plaza", load }),
        r = play(m, 90);
      ok(r.over(45) >= b - 0.13, `x${load}: ${r.over(45).toFixed(3)}, ${b} holds`);
      ok(r.late(45) < 0.03, `x${load}: ${(r.late(45) * 100).toFixed(1)}% late`);
    }
  });

  test("pacer: late frames that are the main thread's cost no pixels", () => {
    const r = play({ trace: "plaza", load: 0.3, cpu: 20 }, 30);
    ok(r.at(29) >= 1.125, `${r.at(29)}`);
  });

  test("pacer: without a timer it goes by the frames, and not above the screen's own pixels", () => {
    const quick = play({ trace: "plaza", load: 0.2, timer: false }, 60),
      slow = play({ trace: "melee", load: 1, timer: false }, 60);
    ok(quick.at(59) === 1, `quick: ${quick.at(59)}`);
    ok(slow.at(59) <= 0.75, `slow: ${slow.at(59)}`);
  });

  test("pacer: a 144 Hz screen gets its frames before its pixels", () => {
    const m = { trace: "plaza", load: 0.25, hz: 144 },
      r = play(m, 60);
    ok(Math.abs(r.P.period - 1000 / 144) < 0.1, `refresh ${r.P.period.toFixed(2)} ms`);
    ok(r.late(20) < 0.04, `${(r.late(20) * 100).toFixed(1)}% late at ${r.over(20).toFixed(3)}`);
  });
}
