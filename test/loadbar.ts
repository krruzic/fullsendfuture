// The loading card's bar (src/ui/loadBar.ts) with a made-up clock: every arena's steps played at other speeds than it
// expects, with and without a line in the way. It never goes back, is never full before the battle is there, is near the
// end when it is, and does not stand still.
import table from "../data/loading.json" with { type: "json" };
import { LoadBar, LONGEST_FILES, nothingLearned, readLearned, type Learned, type Times } from "../src/ui/loadBar.ts";
import { STEPS, type Step } from "../src/view/loadSteps.ts";

type Test = (name: string, f: () => void) => void;
type Ok = (c: unknown, msg: string) => void;
const T = table as Record<string, Times>;

/** One load: `speed` times the table's (a kind of step may be slower still), `rate` bytes a ms. */
function play(arena: string, o: { speed: number; rate?: number; learned?: Learned; again?: boolean }) {
  let t = 1000;
  const L = o.learned ?? nothingLearned();
  const bar = new LoadBar(arena, L, () => t);
  const base = T[arena],
    at: [number, number][] = [];
  let next = 0;
  /** The page's frames, but none while `deaf`. */
  const run = (ms: number, deaf = false) => {
    const end = t + ms;
    while (t < end) {
      t = Math.min(end, t + 16);
      at.push([t - 1000, bar.value()]);
      if (!deaf && t > next) (bar.again(), (next = t + 250));
    }
  };
  let left = o.rate ? base.bytes : 0;
  const wire = (ms: number) => {
    const got = Math.min(left, ms * (o.rate ?? 0));
    if (got) (bar.file(got, got), (left -= got));
  };
  // (files in the cache are told of, too)
  if (!o.rate) bar.file(base.bytes, 0);
  for (const s of STEPS) {
    let ms = ((o.again ? base.again?.[s] : undefined) ?? base.ms[s] ?? 0) * o.speed;
    if (s === "files" && left) ms = Math.min(LONGEST_FILES, left / o.rate!);
    if (left && ["finish", "upload", "compile", "draw", "mirror"].includes(s)) continue;
    bar.at(s);
    const ticks = base.ticks[s] ?? [];
    let was = 0;
    const stations = s === "files" && left ? Array.from({ length: 20 }, (_, k) => (k + 1) / 20) : ticks;
    stations.forEach((p, k) => {
      run((p - was) * ms, true);
      wire((p - was) * ms);
      if (s !== "files") bar.at(s, k + 1);
      was = p;
    });
    run((1 - was) * ms, ["draw", "mirror", "fight"].includes(s));
    if (s !== "files") wire((1 - was) * ms);
  }
  const all = t - 1000;
  const end = bar.value();
  bar.done();
  t += 100;
  return { at, all, end, full: bar.value(), lesson: bar.lesson() };
}

export function loadBarTests(test: Test, ok: Ok): void {
  const judge = (name: string, r: ReturnType<typeof play>, near = 0.35) => {
    let still = 0,
      from = 0;
    r.at.forEach(([ms, p], i) => {
      if (i) ok(p >= r.at[i - 1][1] - 1e-9, `${name}: goes back at ${ms}`);
      ok(p < 0.99, `${name}: full at ${ms} of ${r.all}`);
      ok(Math.abs(p - ms / r.all) < near, `${name}: ${(p * 100) | 0}% at ${((ms / r.all) * 100) | 0}% of the way`);
      if (p - r.at[from][1] > 0.004) from = i;
      else still = Math.max(still, ms - r.at[from][0]);
    });
    ok(still < Math.max(1500, r.all / 10), `${name}: stands still for ${still} of ${r.all} ms`);
    ok(r.end > 0.8, `${name}: the battle comes at ${(r.end * 100) | 0}%`);
    ok(r.full === 1, `${name}: not full with the battle there`);
  };
  test("loading bar: tells the truth in every arena, on a device four times slower or twice as fast as the table", () => {
    for (const a of Object.keys(T))
      for (const speed of [0.5, 1, 2, 4]) judge(`${a} x${speed}`, play(a, { speed }), 0.45);
  });
  test("loading bar: learns: the second time it is close all the way", () => {
    for (const a of Object.keys(T))
      for (const speed of [0.7, 4]) {
        const first = play(a, { speed });
        judge(`${a} x${speed} again`, play(a, { speed, again: true, learned: first.lesson }), 0.15);
      }
  });
  test("loading bar: a slow line, and one so slow that the battle starts without its textures", () => {
    for (const rate of [6000, 600]) judge(`hirise at ${rate}`, play("hirise", { speed: 1, rate }), 0.5);
  });
  test("loading bar: another version's notes, or none, do no harm", () => {
    for (const s of [null, "", "{}", '{"arenas":{"x":1},"speed":{},"rate":0}', "[1"])
      ok(readLearned(s).speed.main === 1, `read ${s}`);
    const l = play("melee", { speed: 1 }).lesson;
    ok(readLearned(JSON.stringify(l)).arenas.melee.ms.build! > 0, "its own notes read back");
    ok(
      Object.keys(l.arenas.melee.ms).every((k) => STEPS.includes(k as Step)),
      "steps",
    );
  });
}
