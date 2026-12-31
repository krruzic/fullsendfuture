// How far the loading card's bar is: the time gone by as a share of the time it will all have taken (no DOM:
// test/loadbar.ts drives it with a made-up clock). What each step takes is known per arena: from the last time this device
// loaded it (localStorage), else from a table (data/loading.json, tools/loadbar.ts --learn) and how fast the device was
// at the steps it has done. The bar goes by what is left, so an estimate that was wrong makes it slower or faster from
// there on: it never goes back, and it is full when the battle's first frame is there.
import table from "../../data/loading.json" with { type: "json" };
import { STEPS, type Step, type StepListener } from "../view/loadSteps.ts";

/** What does a step's work: each gets its own idea of how fast this device is. */
type Kind = "main" | "worker" | "gpu";
const KIND: Partial<Record<Step, Kind>> = { shape: "worker", compile: "gpu", stage: "gpu" };
const kindOf = (s: Step): Kind => KIND[s] ?? "main";
/** Steps that hold the page up in one go: nothing can be said from inside them. */
const DEAF = new Set<Step>(["draw", "mirror", "fight"]);
const FILES = STEPS.indexOf("files");
/** The card stands this long at least (ms). */
export const LEAST = 1600;
/** It waits this long for the files and what is done with them, then the battle starts without (ms). */
export const LONGEST_FILES = 8000;
const MIRROR = STEPS.indexOf("mirror");

export interface Times {
  /** ms a step, the files' way over the line aside: in the table the first time on a device ... */
  ms: Partial<Record<Step, number>>;
  /** ... and after that (the graphics driver keeps what it has made of the shaders). */
  again?: Partial<Record<Step, number>>;
  /** Where in a step its stations are (0..1 of its time). */
  ticks: Partial<Record<Step, number[]>>;
  /** Bytes that come over the network the first time. */
  bytes: number;
  /** The last load did not wait for all of them: some may still have to come. */
  cut?: boolean;
}
export interface Learned {
  arenas: Record<string, Times>;
  /** This device's times against the table's, by kind. */
  speed: Record<Kind, number>;
  /** The last download's, bytes a ms. */
  rate: number;
}
const TABLE = table as Record<string, Times>;
const ANY = "any";
const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));

/** Where it is kept. */
export const LEARNED = "rushbattle.load.v1";
export const nothingLearned = (): Learned => ({ arenas: {}, speed: { main: 1, worker: 1, gpu: 1 }, rate: 0 });

/** What was stored, or nothing if it is not what this version writes. */
export function readLearned(s: string | null): Learned {
  try {
    const l = JSON.parse(s ?? "") as Learned;
    const ok = [l.speed.main, l.speed.worker, l.speed.gpu, l.rate].every((x) => Number.isFinite(x) && x >= 0);
    if (ok && l.arenas && Object.values(l.arenas).every((a) => a.ms && a.ticks)) return l;
  } catch {
    // (nothing there yet, or another version's)
  }
  return nothingLearned();
}

/** Hears how fast this device is at building an arena when no bar is shown (the title's battle): `done` when it is built. */
export class SpeedTest implements StepListener {
  private from = -1;
  private first = -1;
  private last = -1;
  private stages = 0;
  constructor(
    private arena: string,
    private now: () => number,
  ) {}

  at(step: Step, tick = 0): void {
    const t = this.now();
    if (step === "build") this.from = tick ? this.from : t;
    if (step !== "shape" || !tick) return;
    if (tick === 1) this.first = t;
    if (this.first >= 0) ((this.last = t), (this.stages = tick));
  }

  done(l: Learned): Learned {
    const base = TABLE[this.arena],
      speed = { ...l.speed };
    if (!base) return l;
    const mix = (k: Kind, got: number, usual: number) => {
      if (got > 30 && usual > 30) speed[k] = clamp((l.speed[k] === 1 ? 1 : 0.5) * (got / usual) + (l.speed[k] === 1 ? 0 : 0.5) * l.speed[k], 0.2, 20); // prettier-ignore
    };
    const ticks = base.ticks.shape ?? [];
    if (this.stages > 1)
      mix("worker", this.last - this.first, (base.ms.shape ?? 0) * ((ticks[this.stages - 1] ?? 1) - (ticks[0] ?? 0)));
    if (this.from >= 0) mix("main", this.now() - this.from, base.ms.build ?? 0);
    return { ...l, speed };
  }
}

export class LoadBar implements StepListener {
  /** The step on now (-1: none yet), since when, and what it last said. */
  private i = -1;
  private since = 0;
  private part = 0;
  private saidAt = 0;
  /** Its first stations were passed before anyone listened. */
  private midway = false;
  /** When the waiting for the files began. */
  private filesAt = 0;
  private readonly want: number[];
  private readonly spent: number[] = STEPS.map(() => 0);
  private readonly seen: Partial<Record<Step, number[]>> = {};
  private readonly ticks: Times["ticks"];
  private readonly known: boolean;
  private bytes = 0;
  private wired = 0;
  private readonly allBytes: number;
  /** The way ahead as planned at `t0`: the bar's place at some moments (ms after it). */
  private way: { t: number; p: number }[] = [{ t: 0, p: 0 }];
  private t0: number;
  private readonly born: number;
  private full = false;
  /** What the browser was last given to run (ahead()), and when. */
  private given: { t: number; p: number }[] = [{ t: 0, p: 0 }];
  private givenAt = 0;

  constructor(
    private arena: string,
    private learned: Learned,
    private now: () => number,
    /** What the browser says of the line (bytes a ms; 0: nothing). */
    private line = 0,
  ) {
    const mine = learned.arenas[arena],
      base = TABLE[arena] ?? TABLE[ANY];
    this.known = !!mine && !mine.cut;
    this.want = STEPS.map((s) => mine?.ms[s] ?? (base.ms[s] ?? 0) * learned.speed[kindOf(s)]);
    this.ticks = { ...base.ticks, ...mine?.ticks };
    this.allBytes = base.bytes;
    this.born = this.t0 = now();
    this.plan();
  }

  // ── what is heard ──

  at(step: Step, tick = 0, part?: number): void {
    const k = STEPS.indexOf(step),
      t = this.now();
    // (a step that something else has already gone past)
    if (k < this.i || this.full) return;
    if (k > this.i) {
      if (this.i >= 0) this.spent[this.i] += t - this.since;
      if (this.i < FILES && k >= FILES) this.filesAt = t;
      this.i = k;
      this.since = this.saidAt = t;
      this.part = 0;
      this.midway = false;
    }
    if (tick > 0) {
      const list = (this.seen[step] ??= []);
      // (the worker had a start: how long it has been at it is not known)
      if (!list.length && tick > 1) this.midway = true;
      list[tick - 1] = t - this.since;
    }
    const p = part ?? (tick > 0 ? (this.ticks[step]?.[tick - 1] ?? 0) : 0);
    if (p > this.part) {
      this.part = Math.min(1, p);
      this.saidAt = t;
    }
    this.plan();
  }

  /** A file is here: its size, and what of it came over the network. */
  file(size: number, wired: number): void {
    if (this.i > FILES) return;
    this.bytes += size;
    this.wired += wired;
  }

  /** The battle's first frame. */
  done(): void {
    if (this.full) return;
    const t = this.now();
    if (this.i >= 0) this.spent[this.i] += t - this.since;
    this.way = [
      { t: 0, p: Math.max(this.value(), this.along(this.given, t - this.givenAt)) },
      { t: 60, p: 1 },
    ];
    this.t0 = t;
    this.full = true;
  }

  // ── what is left ──

  /** How much slower than expected this load is at a kind of work, by what it has done (the step that is on, too). What
   * there is nothing of yet goes by the others: a slow device is mostly slow at everything. */
  private pace(kind: Kind): number {
    const real = { all: 0, own: 0 },
      hoped = { all: 0, own: 0 };
    for (let k = 0; k <= this.i; k++) {
      if (k === FILES || (k === this.i && (this.midway || !this.part))) continue;
      const got = k === this.i ? this.saidAt - this.since : this.spent[k],
        want = this.want[k] * (k === this.i ? this.part : 1);
      ((real.all += got), (hoped.all += want));
      if (kindOf(STEPS[k]) === kind) ((real.own += got), (hoped.own += want));
    }
    const all = clamp((real.all + 100) / (hoped.all + 100), 0.2, 12) ** 0.8;
    return clamp((real.own + 150 * all) / (hoped.own + 150), 0.2, 12);
  }

  /** ms left of a step that has been on for `on`, `quiet` of it since it last said how far it is. */
  private rest(k: number, on: number, quiet: number): number {
    let all = this.want[k] * this.pace(kindOf(STEPS[k]));
    if (this.part > 0.05 && k === this.i && !this.midway) {
      const real = (on - quiet) / this.part;
      all += (real - all) * Math.min(1, this.part * 1.6);
    }
    const from = k === this.i ? this.part : 0,
      left = all * (1 - from),
      gone = k === this.i ? quiet : on;
    // (late: the longer it has been, the longer it may still be)
    return Math.max(left - gone, 0.12 * left + 0.8 * Math.max(0, gone - 0.88 * left), 15);
  }

  /** ms until the files are here (0: they are in the cache, as far as can be told). */
  private net(t: number): number {
    if (this.known && this.wired < 3e5) return 0;
    if (this.bytes > 0.97 * this.allBytes) return 0;
    const left = Math.max(0, this.allBytes - this.bytes),
      on = t - this.born;
    const guess = this.learned.rate || this.line || 2500;
    // (the line's own rate counts for as much as its first second and a half)
    const rate = (this.bytes + guess * 1500) / (on + 1500);
    return left / Math.max(rate, 1);
  }

  /** ms from the moment `ahead` ms from now to the battle's first frame, if nothing more is heard until then. */
  private left(ahead: number): number {
    const t = this.now() + ahead;
    if (this.i < 0) return Math.max(LEAST, this.net(t), 0) + this.want.reduce((a, b) => a + b, 0);
    let k = this.i,
      on = t - this.since,
      quiet = t - this.saidAt;
    while (k + 1 < STEPS.length && DEAF.has(STEPS[k + 1])) {
      const all = this.want[k] * this.pace(kindOf(STEPS[k])) * (1 - (k === this.i ? this.part : 0));
      if (quiet <= all) break;
      quiet -= all;
      on = quiet;
      k++;
    }
    // before the files are waited for, from there to the reflections, and after them
    const part = [0, 0, 0];
    for (let j = k; j < STEPS.length; j++)
      part[j < FILES ? 0 : j <= MIRROR ? 1 : 2] +=
        j === k ? this.rest(k, on, quiet) : this.want[j] * this.pace(kindOf(STEPS[j]));
    if (k <= FILES) part[1] += Math.max(0, this.net(t) - part[0]);
    if (k <= MIRROR) part[1] = Math.min(part[1], Math.max(50, LONGEST_FILES - (k < FILES ? 0 : t - this.filesAt)));
    return Math.max(part[0] + part[1] + part[2], LEAST - (t - this.born));
  }

  /** From where the bar is, on to full in what time is left. */
  private plan(): void {
    // (from where it is on the screen, which may still be on its way by an earlier plan)
    const from = Math.max(this.value(), this.along(this.given, this.now() - this.givenAt));
    this.t0 = this.now();
    this.way = [{ t: 0, p: from }];
    let gap = 1 - from,
      t = 0;
    while (t < 60000) {
      const dt = clamp(t * 0.12, 25, 2000);
      gap *= Math.exp(-dt / Math.max(this.left(t + dt / 2), dt * 0.5));
      t += dt;
      // (full is for the battle's first frame alone)
      this.way.push({ t, p: Math.max(from, Math.min(1 - gap, Math.max(from, 0.985))) });
    }
  }

  // ── what is shown ──

  /** 0..1. */
  value(): number {
    return this.along(this.way, this.now() - this.t0);
  }

  private along(w: { t: number; p: number }[], t: number): number {
    if (t <= 0) return w[0].p;
    for (let k = 1; k < w.length; k++)
      if (t < w[k].t) return w[k - 1].p + ((w[k].p - w[k - 1].p) * (t - w[k - 1].t)) / (w[k].t - w[k - 1].t);
    return w[w.length - 1].p;
  }

  /** The way ahead, for the browser to run by itself: it goes on while the page is held up. */
  ahead(): { t: number; p: number }[] {
    const from = this.now() - this.t0;
    this.givenAt = this.now();
    this.given = [
      { t: 0, p: this.value() },
      ...this.way.filter((x) => x.t > from).map((x) => ({ t: x.t - from, p: x.p })),
    ];
    return this.given;
  }

  /** The same again from what has been heard since (files say nothing by themselves). */
  again(): void {
    if (!this.full) this.plan();
  }

  // ── what is kept ──

  /** The device's times with this load in them. */
  lesson(): Learned {
    const L = this.learned,
      base = TABLE[this.arena] ?? TABLE[ANY],
      was = L.arenas[this.arena];
    // (with files on their way the steps up to there say nothing about the device, but where they were not waited for)
    const filesAt = this.spent.slice(0, FILES + 1).reduce((a, b) => a + b, 0);
    const all = this.spent.reduce((a, b) => a + b, 0);
    const clean = this.wired < 1e6 || this.spent[FILES] < 0.12 * all;
    const ms: Times["ms"] = { ...was?.ms },
      ticks: Times["ticks"] = { ...was?.ticks };
    const speed = { ...L.speed },
      real: Record<Kind, number> = { main: 0, worker: 0, gpu: 0 },
      hoped: Record<Kind, number> = { main: 0, worker: 0, gpu: 0 };
    STEPS.forEach((s, k) => {
      const wait = s === "shape" || s === "files";
      const got = Math.round(this.spent[k]);
      // (nor of what the battle started without)
      if ((wait && !clean) || (!got && s !== "files")) return;
      // (a rematch keeps the geometry: that is not what it takes)
      const list = this.seen[s];
      if (s === "shape" && (got < 60 || !list || !(0 in list))) return;
      // (the first time here: what it will be the next time)
      const next = was || !base.ms[s] ? got : got * Math.min(1, (base.again?.[s] ?? base.ms[s]!) / base.ms[s]!);
      ms[s] = Math.round(was?.ms[s] === undefined ? next : (was.ms[s]! + got) / 2);
      if (list?.length && got > 0) ticks[s] = Array.from(list, (x) => Math.round(((x ?? 0) / got) * 1000) / 1000);
      const usual = (was ? base.again?.[s] : undefined) ?? base.ms[s];
      if (s !== "files" && usual) ((real[kindOf(s)] += got), (hoped[kindOf(s)] += usual));
    });
    for (const k of Object.keys(real) as Kind[])
      if (hoped[k] > 100) speed[k] = Math.round(clamp((speed[k] + real[k] / hoped[k]) / 2, 0.2, 20) * 100) / 100;
    const rate = this.wired > 2e6 ? Math.round(this.wired / Math.max(filesAt, 1)) : L.rate;
    return {
      arenas: { ...L.arenas, [this.arena]: { ms, ticks, bytes: base.bytes, cut: !this.spent[FILES + 1] } },
      speed,
      rate,
    };
  }

  /** For tools/loadbar.ts: what each step took, and the bytes. */
  get log(): { ms: Record<string, number>; ticks: Partial<Record<Step, number[]>>; bytes: number; wired: number } {
    return {
      ms: Object.fromEntries(STEPS.map((s, k) => [s, Math.round(this.spent[k])])),
      ticks: this.seen,
      bytes: this.bytes,
      wired: this.wired,
    };
  }
}
