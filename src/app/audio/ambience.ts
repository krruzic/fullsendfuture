// What an arena sounds like with nobody in it (data/ambience.json, docs/audio.md "Ambience"):
//   beds    stereo loops, each played twice at once from two places in the file, one a little slower, their levels
//           wandering apart: the pair takes many minutes to come round again. They follow the hour, and how many of
//           the views are indoors;
//   spots   loops that sit somewhere (the fountain, a generator, the ooze), heard by the view closest to one;
//   calls   one-shots now and then (a creak of ice, a siren), somewhere in the picture or at a place;
//   crowd   the Stadium's (crowd.ts).
// The samples of an arena load with its first battle and go when another arena's come.
import type { Hearing } from "@kindling/audio";
import type { World } from "../../sim/world.ts";
import { Crowd } from "./crowd.ts";
import { ARENAS, samplesOf, spaceAt, type Box, type SpaceDef } from "./space.ts";

interface Hours {
  /** Level by day and by night (1 each). */
  day?: number;
  night?: number;
}
export interface Bed extends Hours {
  id: string;
  level: number;
  /** How far its level wanders down (0..1); `gust`: it gets darker as it drops. */
  drift: number;
  gust?: boolean;
  /** Heard out in the open only, or indoors only. */
  where?: "open" | "inside";
  /** The crowd's: its level follows how worked up they are. */
  crowd?: "calm" | "wild";
  rate?: number;
}
export interface Spot extends Hours {
  id: string;
  level: number;
  /** Full level within `near` metres, gone at `far`. */
  near: number;
  far: number;
  at: [number, number, number][];
  /** Rides the arena's lift (y is the deck's), and only sounds while it moves. */
  lift?: boolean;
  rate?: number;
}
export interface Call extends Hours {
  id: string;
  gain: number;
  /** Seconds between two, at random. */
  lo: number;
  hi: number;
  near?: number;
  far?: number;
  at?: [number, number, number][];
}
export interface AmbientArena {
  spaces: SpaceDef[];
  /** Where the second space is. */
  zones?: Box[];
  /** dB more of the space by night. */
  nightWet?: number;
  /** A metre up or down counts as this many (storeys keep to themselves). */
  storeys?: number;
  beds: Bed[];
  spots?: Spot[];
  calls?: Call[];
  crowd?: boolean;
}

const URLS = import.meta.glob("../../../assets/amb/*.ogg", { query: "?url", import: "default", eager: true }) as Record<
  string,
  string
>;
const smooth = (x: number) => {
  const t = Math.max(0, Math.min(1, x));
  return t * t * (3 - 2 * t);
};
/** 0 by day, 1 by night, on the clock of src/view/day. */
export const nightness = (h: number | null): number =>
  h === null ? 0 : h < 12 ? 1 - smooth((h - 5) / 2.25) : smooth((h - 16.75) / 2.75);
const byHour = (x: Hours, night: number) => (x.day ?? 1) * (1 - night) + (x.night ?? 1) * night;
const between = (a: number, b: number) => a + Math.random() * (b - a);

/** A parameter that is only written to when it has somewhere new to go. */
class Eased {
  private to = NaN;
  constructor(
    private p: AudioParam,
    private ctx: AudioContext,
  ) {}
  set(v: number, tc: number): void {
    if (Math.abs(v - this.to) <= 0.01 * Math.max(Math.abs(v), 0.01)) return;
    this.to = v;
    this.p.setTargetAtTime(v, this.ctx.currentTime, tc);
  }
}

interface Playing {
  srcs: AudioBufferSourceNode[];
  gain: GainNode;
  level: Eased;
}
interface BedOn extends Playing {
  def: Bed;
  voices: { gain: Eased; cut: Eased; next: number }[];
}
interface SpotOn extends Playing {
  def: Spot;
  pan: Eased;
}

/** The crowd's shouts over its murmur: they are events, heard through a fight. */
const SHOUT = 2;
/** Seconds between two looks at the world. */
const EVERY = 0.05;

export class Ambience {
  private name: string | null = null;
  private bufs = new Map<string, AudioBuffer[]>();
  private lastPick = new Map<string, number>();
  private beds: BedOn[] = [];
  private spots: SpotOn[] = [];
  private due = new Map<Call, number>();
  private on = false;
  private at = 0;
  private world: World | null = null;
  crowd: Crowd | null = null;

  constructor(
    private ctx: AudioContext,
    private out: AudioNode,
  ) {}

  private load(name: string): void {
    this.stop();
    this.name = name;
    this.bufs = new Map();
    const mine = this.bufs;
    const want = new Set(ARENAS[name] ? samplesOf(ARENAS[name]) : []);
    for (const [path, url] of Object.entries(URLS).sort()) {
      const id = path.slice(path.lastIndexOf("/") + 1).split(".")[0];
      if (!want.has(id)) continue;
      void fetch(url)
        .then(async (r) => this.ctx.decodeAudioData(await r.arrayBuffer()))
        .then((b) => void mine.set(id, [...(mine.get(id) ?? []), b]))
        .catch((e: unknown) => console.warn(`no ambience ${id}:`, e));
    }
  }

  private pick(id: string): AudioBuffer | null {
    const l = this.bufs.get(id);
    if (!l) return null;
    let k = Math.floor(Math.random() * l.length);
    if (l.length > 1 && k === this.lastPick.get(id)) k = (k + 1) % l.length;
    this.lastPick.set(id, k);
    return l[k];
  }

  private loop(buf: AudioBuffer, to: AudioNode, rate: number, from: number): AudioBufferSourceNode {
    const s = this.ctx.createBufferSource();
    s.buffer = buf;
    s.loop = true;
    s.playbackRate.value = rate;
    s.connect(to);
    s.start(0, (from % 1) * buf.duration);
    return s;
  }

  private startBed(def: Bed, buf: AudioBuffer): BedOn {
    const { ctx } = this;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    gain.connect(this.out);
    const from = Math.random();
    const srcs: AudioBufferSourceNode[] = [];
    const voices = [1, 0.94].map((rate, i) => {
      const g = ctx.createGain();
      g.gain.value = 0.7;
      const lp = ctx.createBiquadFilter();
      lp.frequency.value = 18000;
      // (once a block of samples is plenty for a wind that takes seconds: src/app/sound.ts stepped)
      lp.frequency.automationRate = "k-rate";
      lp.connect(g).connect(gain);
      srcs.push(this.loop(buf, lp, rate * (def.rate ?? 1), from + i * 0.47));
      return { gain: new Eased(g.gain, ctx), cut: new Eased(lp.frequency, ctx), next: 0 };
    });
    return { def, srcs, gain, level: new Eased(gain.gain, ctx), voices };
  }

  private startSpot(def: Spot, buf: AudioBuffer): SpotOn {
    const { ctx } = this;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    const pan = ctx.createStereoPanner();
    gain.connect(pan).connect(this.out);
    const srcs = [this.loop(buf, gain, def.rate ?? 1, Math.random())];
    return { def, srcs, gain, level: new Eased(gain.gain, ctx), pan: new Eased(pan.pan, ctx) };
  }

  /** One sample, once. */
  private shot(id: string, gain: number, pan: number, at = 0): void {
    const buf = this.pick(id);
    if (!buf) return;
    const { ctx } = this;
    const s = ctx.createBufferSource();
    s.buffer = buf;
    s.playbackRate.value = between(0.95, 1.05);
    const g = ctx.createGain();
    g.gain.value = gain;
    const p = ctx.createStereoPanner();
    p.pan.value = Math.max(-0.9, Math.min(0.9, pan));
    s.connect(g).connect(p).connect(this.out);
    s.onended = () => p.disconnect();
    s.start(ctx.currentTime + at);
  }

  /** The loudest of some places for the views: level 0..1 and where on the screen. */
  private hear(
    w: World,
    h: Hearing,
    at: [number, number, number][],
    near: number,
    far: number,
  ): { gain: number; pan: number } {
    const up = ARENAS[this.name!].storeys ?? 1;
    const best = { gain: 0, pan: 0 };
    for (const v of h.views) {
      const y = w.cars[v.owner ?? 0]?.body.pos.y ?? 0;
      for (const p of at) {
        const d = Math.hypot(p[0] - v.x, (p[1] - y) * up, p[2] - v.z);
        const g = (1 - Math.max(0, Math.min(1, (d - near) / (far - near)))) ** 2;
        if (g <= best.gain) continue;
        const sx = v.project?.(p[0], p[1], p[2]).sx ?? 0;
        best.gain = g;
        best.pan = ((v.left + (sx * 0.5 + 0.5) * v.span) * 2 - 1) * 0.7;
      }
    }
    return best;
  }

  /** A battle is on (every frame). `hour`: 0..24, null where there is none. */
  update(w: World, arena: string, h: Hearing, hour: number | null, paused: boolean): void {
    const now = this.ctx.currentTime;
    if (this.name !== arena) this.load(arena);
    if (this.on && now - this.at < EVERY) return;
    const dt = this.on ? Math.min(0.5, now - this.at) : EVERY;
    this.at = now;
    this.on = true;
    const a = ARENAS[arena];
    if (!a) return;
    if (this.world !== w) {
      this.world = w;
      this.crowd = a.crowd ? new Crowd() : null;
      this.due.clear();
    }
    const night = nightness(hour);
    const hush = paused ? 0.35 : 1;
    let inside = 0;
    for (const v of h.views) inside += spaceAt(a, v.x, w.cars[v.owner ?? 0]?.body.pos.y ?? 0, v.z) / h.views.length;

    for (const def of a.beds) {
      let b = this.beds.find((x) => x.def === def);
      if (!b) {
        const buf = this.pick(def.id);
        if (!buf) continue;
        this.beds.push((b = this.startBed(def, buf)));
      }
      const e = this.crowd?.energy ?? 0;
      const room = def.where === "open" ? 1 - 0.7 * inside : def.where === "inside" ? inside : 1;
      const mood = def.crowd === "wild" ? e : def.crowd === "calm" ? 1 + 0.3 * e : 1;
      b.level.set(def.level * byHour(def, night) * room * mood * hush, def.crowd ? 0.25 : 0.8);
      for (const v of b.voices) {
        if (now < v.next) continue;
        v.next = now + between(4, 10);
        const k = 1 - Math.random() * def.drift;
        v.gain.set(0.7 * k, between(1.2, 3));
        if (def.gust) v.cut.set(900 + 11000 * k * k * k, 2);
      }
    }

    for (const def of a.spots ?? []) {
      const lift = def.lift ? w.lifts[0] : undefined;
      const q = this.hear(
        w,
        h,
        lift ? def.at.map((p): [number, number, number] => [p[0], lift.y, p[2]]) : def.at,
        def.near,
        def.far,
      );
      const g = def.level * q.gain * byHour(def, night) * hush * (lift ? Math.min(1, Math.abs(lift.v) / 4) : 1);
      let s = this.spots.find((x) => x.def === def);
      if (!s) {
        const buf = g > 0 ? this.pick(def.id) : null;
        if (!buf) continue;
        this.spots.push((s = this.startSpot(def, buf)));
      }
      s.level.set(g, 0.12);
      if (g > 0) s.pan.set(q.pan, 0.12);
    }

    if (paused) return;
    for (const c of a.calls ?? []) {
      const t = this.due.get(c);
      if (t !== undefined && now < t) continue;
      this.due.set(c, now + between(c.lo, c.hi) * (t === undefined ? 0.6 : 1));
      if (t === undefined) continue;
      const g = c.gain * byHour(c, night) * between(0.65, 1);
      if (!c.at) {
        if (g > 0.02) this.shot(c.id, g, between(-0.8, 0.8));
        continue;
      }
      const q = this.hear(w, h, [c.at[Math.floor(Math.random() * c.at.length)]], c.near ?? 20, c.far ?? 90);
      if (g * q.gain > 0.02) this.shot(c.id, g * q.gain, q.pan);
    }

    for (const s of this.crowd?.update(w, dt) ?? []) {
      const lean = s.pos ? this.hear(w, h, [[s.pos.x, s.pos.y, s.pos.z]], 60, 400).pan * 0.6 : between(-0.3, 0.3);
      this.shot(s.id, s.gain * SHOUT, s.id === "horn" ? between(-0.8, 0.8) : lean, s.at);
    }
  }

  /** No battle on screen: everything fades and stops (the samples stay for a rematch). */
  stop(): void {
    if (!this.on) return;
    this.on = false;
    this.world = null;
    this.crowd = null;
    const now = this.ctx.currentTime;
    for (const l of [...this.beds, ...this.spots]) {
      l.gain.gain.cancelScheduledValues(now);
      l.gain.gain.setTargetAtTime(0, now, 0.3);
      for (const s of l.srcs) s.stop(now + 1.8);
      l.srcs[0].onended = () => l.gain.disconnect();
    }
    this.beds = [];
    this.spots = [];
    this.due.clear();
  }

  /** What is playing (tools). */
  get playing(): string[] {
    return [...this.beds, ...this.spots].map((l) => l.def.id);
  }
}
