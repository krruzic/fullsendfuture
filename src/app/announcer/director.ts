// The announcer's director: moments in (src/app/announcer/moments.ts), one voice out. No DOM, no world: it knows the clock it
// is given, the event table and what it has said. He never talks over himself; only a peak moment, or the line that finishes the set-up he is in
// the middle of, cuts him off. A line waits for its gap (short before a big moment, long before small talk) and for the
// budget (lines a minute), goes stale, is asked "still true?" as it is about to start, and is dropped when nothing fresh is
// left to say: silence beats a repeat.
import { EVENTS, clips, estimate, words, type EventId, type Line, type Names, type Script } from "./script.ts";

export type Mode = "off" | "key" | "full";

export interface Moment {
  event: EventId;
  at: number;
  names: Names;
  tags: string[];
  /** One happening can be several events (a kill, a revenge, the lead): one line about it, plus what follows from it. */
  cause?: string;
  /** Anticipation: when it will happen, and which prediction a set-up and its pay-off belong to. */
  due?: number;
  key?: string;
  still?: () => boolean;
}

export interface Said {
  at: number;
  end: number;
  m: Moment;
  line: Line;
  text: string;
}
export type LogEntry =
  | ({ type: "said"; cut?: string } & Said)
  | { type: "dropped"; at: number; m: Moment; why: string }
  | { type: "cut"; at: number; by: EventId; line: string };

/** What was said, across matches: how long ago each line was last used (a running count). */
export class Memory {
  n = 0;
  last = new Map<string, number>();

  static read(s: string | null | undefined): Memory {
    const m = new Memory();
    try {
      const o = JSON.parse(s ?? "") as { n?: unknown; last?: unknown };
      if (typeof o.n === "number" && Array.isArray(o.last)) {
        m.n = o.n;
        m.last = new Map(o.last as [string, number][]);
      }
    } catch {
      // nothing saved, or not ours
    }
    return m;
  }
  write(): string {
    return JSON.stringify({ n: this.n, last: [...this.last].sort((a, b) => b[1] - a[1]).slice(0, 500) });
  }
  use(id: string): void {
    this.last.set(id, ++this.n);
  }
  age(id: string): number {
    const at = this.last.get(id);
    return at === undefined ? Infinity : this.n - at;
  }
}

/** Seconds of quiet a line needs before it, by priority (1 .. 5). */
const GAP = [0, 7, 4.5, 2, 0.9, 0.4];
/** Lines a minute, and how many may come in a rush. */
const BUDGET = { full: { rate: 10, burst: 3 }, key: { rate: 5, burst: 2 } };
/** Seconds between two lines of one family (kills by weapon). */
const FAMILY = 5;
/** A set-up's pay-off may come this long after he stopped talking. */
const PAIR = 6;

/** The same line again: not for this long (s), and a small one not twice in a match. */
const AGAIN = 150;
/** A line this much over what its moment allows (s) is for when nothing else is waiting. */
const OVER = 0.5;

/** What may still be said once the match is decided. */
const END: EventId[] = ["final", "win", "team.win", "pay.win", "close", "rout", "results"];

interface Asked {
  m: Moment;
  why: string;
}

export class Director {
  mode: Mode = "full";
  now = 0;
  speaking: Said | null = null;
  readonly memory: Memory;
  private queue: Asked[] = [];
  private lastEnd = -99;
  private lastEvent = new Map<string, number>();
  private lastFamily = new Map<string, number>();
  private lastLine = new Map<string, number>();
  private setups = new Map<string, { end: number; line: Line }>();
  private about: (string | undefined)[] = [];
  private causes = new Set<string>();
  private tokens = 3;
  /** When this match began. */
  private from = 0;

  constructor(
    private script: Script,
    /** Says it; returns how long it takes (undefined: go by the words). */
    private say: (line: Line, m: Moment, clips: string[]) => number | undefined,
    private o: {
      log?: (e: LogEntry) => void;
      hush?: () => void;
      rng?: () => number;
      memory?: Memory;
      /** Whether a line's recordings are here (default: always). */
      has?: (clips: string[]) => boolean;
      /** How long recordings take (s; default: the writer's word). */
      length?: (clips: string[]) => number | undefined;
    } = {},
  ) {
    this.memory = o.memory ?? new Memory();
  }

  private rnd(): number {
    return (this.o.rng ?? Math.random)();
  }
  private drop(m: Moment, why: string): void {
    this.o.log?.({ type: "dropped", at: this.now, m, why });
  }

  request(m: Moment): void {
    if (this.mode === "off") return;
    const E = EVENTS[m.event];
    if (!E) return console.warn("announcer: no event", m.event);
    if (this.mode === "key" && E.priority < 4) return this.drop(m, "key moments only");
    if (E.pair?.role === "payoff") {
      const said = m.key === undefined ? undefined : this.setups.get(m.key);
      if (said === undefined) return this.drop(m, "no set-up said");
      if (m.at - said.end > PAIR) return this.drop(m, "too long after the set-up");
    }
    // a third kill makes the second old news
    if (m.event === "multi.3") this.purge((q) => q.event === "multi.2" || q.event.startsWith("kill."), "overtaken");
    // (it is over: nothing about the race any more)
    if (END.includes(m.event)) this.purge((q) => !END.includes(q.event), "the match is over");
    this.queue.push({ m, why: "" });
  }

  private purge(which: (m: Moment) => boolean, why: string): void {
    this.queue = this.queue.filter((q) => {
      if (!which(q.m)) return true;
      this.drop(q.m, why);
      return false;
    });
  }

  /** Forgets what was waiting (another battle, another screen), but for one kind. */
  clear(why = "over", but?: EventId): void {
    this.purge((m) => m.event !== but, why);
  }

  /** A new match: the small lines may be said again too, the oldest first. */
  fresh(): void {
    this.from = this.now;
    this.lastEvent.clear();
    this.lastFamily.clear();
    this.setups.clear();
    this.causes.clear();
    this.about = [];
    this.tokens = BUDGET.full.burst;
  }

  /** Stops talking. */
  hush(): void {
    this.clear("hushed");
    if (!this.speaking) return;
    this.speaking = null;
    this.lastEnd = this.now;
    this.o.hush?.();
  }

  update(now: number): void {
    const dt = Math.max(0, now - this.now);
    this.now = now;
    if (this.mode === "off") return;
    const B = BUDGET[this.mode];
    this.tokens = Math.min(B.burst, this.tokens + (dt * B.rate) / 60);
    if (this.speaking && now >= this.speaking.end) {
      this.lastEnd = this.speaking.end;
      this.speaking = null;
    }
    // (dead air: there is always room for one)
    if (!this.speaking && now - this.lastEnd > 7) this.tokens = Math.max(1, this.tokens);
    this.queue = this.queue.filter((q) => {
      const E = EVENTS[q.m.event];
      const why =
        now > q.m.at + E.delay + E.wait
          ? q.why || "stale"
          : q.m.due !== undefined && now > q.m.due
            ? q.why || "it happened first"
            : "";
      if (why) this.drop(q.m, why);
      return !why;
    });
    const ready = this.queue.filter((q) => now >= q.m.at + EVENTS[q.m.event].delay);
    if (!ready.length) return;
    ready.sort((p, q) => this.score(q.m) - this.score(p.m));
    for (const q of ready) {
      const no = this.wait(q.m);
      if (no) {
        q.why = no;
        continue;
      }
      this.queue.splice(this.queue.indexOf(q), 1);
      const why = this.start(q.m);
      if (!why) return;
      this.drop(q.m, why);
    }
  }

  private score(m: Moment): number {
    const E = EVENTS[m.event];
    let s = E.priority * 10 - (this.now - m.at) * 2;
    if (E.intensity === "peak") s += 8;
    // about to happen: now or never
    if (E.pair?.role === "setup" && m.due !== undefined && m.due - this.now < 2.5) s += 6;
    // it finishes what he started
    if (E.pair?.role === "payoff") s += 7;
    if (m.names.a && this.about.filter((c) => c === m.names.a).length > 1) s -= 4;
    s -= 5 * Math.max(0, 1 - (this.now - (this.lastEvent.get(m.event) ?? -99)) / 40);
    return s;
  }

  /** Why a moment has to wait ("" when it may start now). */
  private wait(m: Moment): string {
    const E = EVENTS[m.event];
    const pay = E.pair?.role === "payoff";
    if (!pay && this.coming(m)) return "its recording was not here yet";
    const on = this.speaking;
    if (on) {
      const own = pay && on.m.key === m.key;
      const peak = E.intensity === "peak" && EVENTS[on.m.event].intensity !== "peak";
      return own || peak ? "" : "he was talking";
    }
    const quiet = this.now - this.lastEnd;
    if (pay) return quiet < 0.1 ? "taking a breath" : "";
    if (quiet < GAP[E.priority]) return "taking a breath";
    if (E.priority < 5 && this.tokens < (E.priority === 4 ? 0.35 : 1)) return "enough said this minute";
    const fam = E.family ? this.now - (this.lastFamily.get(E.family) ?? -99) : 99;
    if (fam < FAMILY && E.priority < 5) return "one of those just now";
    return "";
  }

  /** It has lines, and they are all still on their way. */
  private coming(m: Moment): boolean {
    const has = this.o.has;
    if (!has) return false;
    const all = this.script.lines(m.event, m.tags);
    return all.length > 0 && all.every((l) => !l.stub && !has(clips(l, m.names) ?? []) && !!clips(l, m.names));
  }

  /** Says it, or why not. */
  private start(m: Moment): string {
    const E = EVENTS[m.event];
    const now = this.now;
    if (m.cause && !E.follow && this.causes.has(m.cause)) return "that moment has its line";
    if (now - (this.lastEvent.get(m.event) ?? -999) < E.cooldown) return "said not long ago";
    if (m.still && !m.still()) return "no longer true";
    const line = this.pick(m);
    if (!line) return "nothing fresh to say";
    const text = words(line, m.names);
    const est = this.secs(line, m) ?? estimate(text);
    // (he may be cut off by the bang itself: that is the joke; but half of it has to be out)
    if (m.due !== undefined && m.due - now < est * 0.55) return "too late to say";
    if (this.speaking) {
      this.o.log?.({ type: "cut", at: now, by: m.event, line: this.speaking.text });
      this.o.hush?.();
    }
    const secs = this.say(line, m, clips(line, m.names, this.rnd() < 0.5 ? 1 : 2) ?? []) ?? est;
    this.speaking = { at: now, end: now + secs, m, line, text };
    this.lastEvent.set(m.event, now);
    if (E.family) this.lastFamily.set(E.family, now);
    this.lastLine.set(line.id, now);
    this.memory.use(line.id);
    if (m.cause) this.causes.add(m.cause);
    if (E.pair?.role === "setup" && m.key) this.setups.set(m.key, { end: now + secs, line });
    this.tokens = Math.max(-1, this.tokens - (E.pair?.role === "payoff" ? 0.4 : 1));
    // (the match is his to wrap up)
    if (E.intensity === "peak") this.tokens = Math.max(1, this.tokens);
    this.about = [m.names.a, ...this.about].slice(0, 3);
    this.o.log?.({ type: "said", ...this.speaking });
    return "";
  }

  private secs(l: Line, m: Moment): number | undefined {
    return this.o.length?.(clips(l, m.names) ?? []) ?? l.secs;
  }

  /** The line: true, recorded, not said lately (nor, a small one, in this match), short enough for the moment, the more it knows
   * about the moment the better, then the longest unheard. */
  private pick(m: Moment): Line | null {
    const E = EVENTS[m.event];
    const after = E.pair?.role === "payoff" && m.key ? this.setups.get(m.key)?.line : undefined;
    const all = this.script.lines(m.event, m.tags, after).filter((l) => {
      const c = clips(l, m.names);
      if (!c || (!l.stub && this.o.has && !this.o.has(c))) return false;
      const at = this.lastLine.get(l.id);
      if (after && l.with === after.id) return true;
      if (at !== undefined && (this.now - at < AGAIN || (E.priority < 4 && at >= this.from))) return false;
      return !this.queue.length || (this.secs(l, m) ?? 0) <= E.maxSecs + OVER;
    });
    if (!all.length) return null;
    const most = Math.max(...all.map((l) => l.needs.length));
    const best = all.filter((l) => l.needs.length === most);
    // (a line that knows something about the moment, more often than not)
    const from = this.rnd() < 0.7 ? best : all;
    from.sort((p, q) => this.memory.age(q.id) - this.memory.age(p.id) || (p.id < q.id ? -1 : 1));
    const never = from.filter((l) => this.memory.age(l.id) === Infinity).length;
    const n = Math.max(1, never || Math.ceil(from.length / 2));
    return from[Math.min(n - 1, Math.floor(this.rnd() * n))];
  }
}
