// What the Station has to say and what its trains sound like (docs/audio.md "The Station"). The trains: the wind out of the
// tunnel and the horn before one comes, the roll and the squeal of its brakes as loops that follow it, doors, the hiss when it
// pulls out, the long horn and the crash when it meets a car. The public address: a chime, then a dry polite voice through the
// station's horns, whose room is the one most views are in; it waits while the announcer talks, and steps back when he starts.
import type { Hearing } from "@kindling/audio";
import { nextOn, type TrainAt } from "../../sim/trains.ts";
import type { GameEvent, World } from "../../sim/world.ts";
import { ARENAS, spaceAt, type Spaces } from "./space.ts";

const URLS = import.meta.glob("../../../assets/station/*.ogg", {
  query: "?url",
  import: "default",
  eager: true,
}) as Record<string, string>;
/** Levels of what the trains do (the files are all as loud), and of the voice. */
const LEVEL = { roll: 1.5, brake: 0.36, idle: 0.45, wind: 0.8, horn: 0.75, last: 1.0, doors: 0.5, hiss: 0.6, smash: 1.0, flap: 0.28, chime: 0.42, voice: 1.15 }; // prettier-ignore
/** The voice's level under the announcer. */
const UNDER = 0.22;
/** Seconds between two announcements, and till a passing remark when nothing happens. */
const REST = 9;
const REMARK: [number, number] = [32, 60];
const LINES = {
  start: ["start1", "start2"],
  0: ["one1", "one2", "one3"],
  1: ["two1", "two2", "two3"],
  express: ["fast1", "fast2"],
  doors: ["doors1", "doors2"],
  hit: ["hit1", "hit2", "hit3", "hit4"],
  rail: ["rail1"],
  remark: ["gen1", "gen2", "gen3", "gen4", "gen5", "gen6", "gen7", "gen8", "gen9", "gen10"],
  end: ["end1"],
} as const;
type About = keyof typeof LINES;
const LOOPS = ["roll", "brake", "idle", "wind"] as const;
type LoopName = (typeof LOOPS)[number];

interface Loop {
  gain: GainNode;
  low: BiquadFilterNode;
  pan: StereoPannerNode;
  src: AudioBufferSourceNode;
}

export class StationSound {
  private bufs = new Map<string, AudioBuffer>();
  private loops = new Map<LoopName, Loop>();
  /** What goes to the effects and into both rooms. */
  private dry: GainNode;
  private rooms: [GainNode, GainNode];
  private horns: [BiquadFilterNode, BiquadFilterNode];
  private hall: [GainNode, GainNode];
  private pa: GainNode;
  private world: World | null = null;
  private asked = false;
  private queue: { about: About; at: number; till: number } | null = null;
  private free = 0;
  private remark = 0;
  private lastLine = new Map<About, string>();
  private announced = new Set<number>();
  private blown = new Set<number>();
  private under = false;
  private speaking: AudioBufferSourceNode[] = [];
  /** The last thing said (tools). */
  said: string[] = [];

  constructor(
    private ctx: AudioContext,
    out: AudioNode,
    voice: AudioNode,
    spaces: Spaces,
  ) {
    const gain = (to: AudioNode, v = 1) => {
      const g = ctx.createGain();
      g.gain.value = v;
      g.connect(to);
      return g;
    };
    this.dry = gain(out);
    this.rooms = [gain(spaces.input[0], 0), gain(spaces.input[1], 0)];
    // the horns: thin and hard below, wider in the hall; a little of both rooms' echo comes with them
    this.pa = ctx.createGain();
    this.pa.gain.value = LEVEL.voice;
    this.hall = [gain(voice, 0), gain(voice, 0)];
    const chain = (k: 0 | 1): BiquadFilterNode => {
      const hp = ctx.createBiquadFilter(),
        lp = ctx.createBiquadFilter(),
        mid = ctx.createBiquadFilter();
      hp.type = "highpass";
      hp.frequency.value = k ? 520 : 330;
      lp.type = "lowpass";
      lp.frequency.value = k ? 3300 : 4600;
      lp.Q.value = k ? 1.6 : 0.7;
      mid.type = "peaking";
      mid.frequency.value = k ? 1900 : 1500;
      mid.gain.value = k ? 7 : 5;
      let last: AudioNode = hp.connect(mid).connect(lp);
      if (k) {
        // (a blown cone)
        const s = ctx.createWaveShaper();
        s.curve = Float32Array.from({ length: 513 }, (_, i) => Math.tanh((i / 256 - 1) * 2.6) / 1.35);
        last = last.connect(s);
      }
      last.connect(this.hall[k]);
      // the same out of the next horns along: later, duller
      for (const [t, g] of k
        ? [
            [0.043, 0.4],
            [0.097, 0.26],
          ]
        : [
            [0.118, 0.34],
            [0.241, 0.22],
          ]) {
        // prettier-ignore
        const d = ctx.createDelay(0.5);
        d.delayTime.value = t;
        last.connect(d).connect(gain(this.hall[k], g));
      }
      const wet = ctx.createGain();
      wet.gain.value = k ? 1.1 : 1.7;
      this.hall[k].connect(wet).connect(spaces.input[k]);
      return hp;
    };
    this.horns = [chain(0), chain(1)];
    for (const h of this.horns) this.pa.connect(h);
  }

  private load(): void {
    if (this.asked) return;
    this.asked = true;
    for (const [path, url] of Object.entries(URLS))
      void fetch(url)
        .then(async (r) => this.ctx.decodeAudioData(await r.arrayBuffer()))
        .then((b) => void this.bufs.set(path.slice(path.lastIndexOf("/") + 1, -4), b))
        .catch((e: unknown) => console.warn(`no station sound ${path}:`, e));
  }

  private loop(name: LoopName): Loop | null {
    let l = this.loops.get(name);
    if (l) return l;
    const buf = this.bufs.get(name);
    if (!buf) return null;
    const { ctx } = this;
    const src = ctx.createBufferSource(),
      gain = ctx.createGain(),
      low = ctx.createBiquadFilter(),
      pan = ctx.createStereoPanner();
    src.buffer = buf;
    src.loop = true;
    gain.gain.value = 0;
    low.frequency.value = 16000;
    src.connect(low).connect(gain).connect(pan);
    for (const to of [this.dry, ...this.rooms]) pan.connect(to);
    src.start(0, Math.random() * buf.duration);
    this.loops.set(name, (l = { gain, low, pan, src }));
    return l;
  }

  private steer(name: LoopName, level: number, pan: number, rate: number, cut = 16000): void {
    const l = level > 0.003 || this.loops.has(name) ? this.loop(name) : null;
    if (!l) return;
    const t = this.ctx.currentTime;
    l.gain.gain.setTargetAtTime(level > 0.003 ? level : 0, t, 0.08);
    l.pan.pan.setTargetAtTime(pan, t, 0.08);
    l.src.playbackRate.setTargetAtTime(rate, t, 0.1);
    l.low.frequency.setTargetAtTime(cut, t, 0.1);
  }

  private shot(id: string, level: number, pan: number, rate = 1): void {
    const buf = this.bufs.get(id);
    if (!buf || level < 0.01) return;
    const s = this.ctx.createBufferSource(),
      g = this.ctx.createGain(),
      p = this.ctx.createStereoPanner();
    s.buffer = buf;
    s.playbackRate.value = rate;
    g.gain.value = level;
    p.pan.value = pan;
    s.connect(g).connect(p);
    for (const to of [this.dry, ...this.rooms]) p.connect(to);
    s.onended = () => p.disconnect();
    s.start();
  }

  /** How loud something between z0 and z1 on the line x is for the view that hears it best, and from which side. */
  private hear(w: World, h: Hearing, x: number, z0: number, z1: number, far: number): { g: number; pan: number } {
    const best = { g: 0, pan: 0 };
    for (const v of h.views) {
      const y = w.cars[v.owner ?? 0]?.body.pos.y ?? 0;
      const z = Math.max(z0, Math.min(z1, v.z));
      // (upstairs it comes through the slab and out of the holes)
      const d = Math.hypot(v.x - x, v.z - z) + (y > 6 ? 26 : 0);
      const g = Math.max(0, 1 - Math.max(0, d - 6) / far) ** 2;
      if (g <= best.g) continue;
      best.g = g;
      best.pan = ((v.left + ((v.project?.(x, 0, z).sx ?? 0) * 0.5 + 0.5) * v.span) * 2 - 1) * 0.7;
    }
    return best;
  }

  private newMatch(w: World): void {
    this.world = w;
    this.announced.clear();
    this.blown.clear();
    this.queue = null;
    this.free = 0;
    this.remark = w.time + 40;
    if (w.time < 5) this.ask("start", w.time + 1.5, 9);
  }

  private ask(about: About, at: number, keep = 5): void {
    // (what is about to happen beats a remark)
    if (this.queue && this.queue.about !== "remark" && about === "remark") return;
    this.queue = { about, at, till: at + keep };
  }

  handle(w: World, events: readonly GameEvent[], h: Hearing): void {
    const D = w.spec.arena.trains;
    if (!D) return;
    for (const e of events) {
      if (e.type === "train") {
        const T = D.tracks[e.track];
        const at = w.trainAt();
        if (e.what === "stand") {
          const q = this.hear(w, h, T.x, -60, 60, 70);
          this.shot("doors0", LEVEL.doors * q.g, q.pan);
          this.shot("release0", LEVEL.hiss * 0.6 * q.g, q.pan, 1.1);
          this.shot("flap0", LEVEL.flap, 0);
          if (Math.random() < 0.3) this.ask("doors", w.time + 0.6, 2);
        } else if (e.what === "go") {
          const q = this.hear(w, h, T.x, -60, 60, 70);
          this.shot("release0", LEVEL.hiss * q.g, q.pan);
        } else if (e.what === "in" && at) {
          const q = this.hear(w, h, T.x, -T.dir * T.z, -T.dir * T.z, 130);
          this.shot("horn0", LEVEL.horn * Math.max(0.12, q.g), q.pan, 0.93 + 0.12 * ((at.run.n * 0.618) % 1));
        }
      } else if (e.type === "kill" && (e.weapon === "train" || e.forced === "train")) {
        const c = w.cars[e.victim]?.body.pos;
        if (!c) continue;
        const q = this.hear(w, h, c.x, c.z, c.z, 90);
        this.shot("smash0", LEVEL.smash * Math.max(0.25, q.g), q.pan);
        this.shot("horn2", LEVEL.last * Math.max(0.3, q.g), q.pan);
        this.ask("hit", w.time + 3.2, 6);
      } else if (e.type === "kill" && (e.weapon === "rail" || e.forced === "rail") && Math.random() < 0.6)
        this.ask("rail", w.time + 2.5, 6);
    }
  }

  /** Every frame of a battle. `under`: the announcer is talking. */
  update(w: World, h: Hearing, arena: string, paused: boolean, under: boolean): void {
    const D = w.spec.arena.trains!;
    this.load();
    if (this.world !== w) this.newMatch(w);
    const t = this.ctx.currentTime;
    // the room most views are in is the one that rings
    let below = 0;
    for (const v of h.views)
      below += spaceAt(ARENAS[arena], v.x, w.cars[v.owner ?? 0]?.body.pos.y ?? 0, v.z) / Math.max(1, h.views.length);
    const k = below > 0.5 ? 1 : 0;
    for (const i of [0, 1] as const) {
      this.rooms[i].gain.setTargetAtTime(i === k ? 1.4 : 0, t, 0.25);
      this.hall[i].gain.setTargetAtTime(i === k ? 1 : 0, t, 0.25);
    }
    this.dry.gain.setTargetAtTime(paused ? 0 : 1, t, 0.05);
    if (under !== this.under) {
      this.under = under;
      this.pa.gain.setTargetAtTime(LEVEL.voice * (under ? UNDER : 1), t, under ? 0.05 : 0.25);
    }
    this.trains(w, h, w.trainAt());
    if (paused) return;

    for (let i = 0; i < D.tracks.length; i++) {
      const q = w.trainWarning(i);
      if (q.level >= 2 && q.level < 5 && !this.announced.has(q.run.n)) {
        this.announced.add(q.run.n);
        // (not every one: a voice that never stops is not heard)
        if (q.run.express) this.ask("express", w.time, 3);
        else if (q.run.n % 2 === 0) this.ask(i ? 1 : 0, w.time, 3);
        else this.chime("bell");
      }
      if (q.level === 4 && !this.blown.has(q.run.n)) {
        this.blown.add(q.run.n);
        const T = D.tracks[i];
        const p = this.hear(w, h, T.x, -T.dir * T.z, -T.dir * T.z, 130);
        this.shot("horn1", LEVEL.horn * Math.max(0.12, 0.8 * p.g), p.pan);
      }
      const at = w.trainAt();
      if (
        at &&
        at.run.n === q.run.n &&
        at.state === "standing" &&
        at.run.go - w.time < 1.6 &&
        !this.blown.has(-1 - at.run.n)
      ) {
        this.blown.add(-1 - at.run.n);
        const p = this.hear(w, h, D.tracks[i].x, -60, 60, 70);
        this.shot("shut0", LEVEL.doors * p.g, p.pan);
      }
    }
    if (w.over && !this.announced.has(-1)) {
      this.announced.add(-1);
      this.ask("end", w.time + 3, 30);
    }
    if (!w.over && w.time > this.remark) {
      this.remark = w.time + REMARK[0] + Math.random() * (REMARK[1] - REMARK[0]);
      this.ask("remark", w.time, 6);
    }
    const q = this.queue;
    if (!q || w.time < q.at) return;
    if (w.time > q.till) this.queue = null;
    else if (t > this.free && !under) {
      this.queue = null;
      this.say(q.about);
    }
  }

  private trains(w: World, h: Hearing, at: TrainAt | null): void {
    const D = w.spec.arena.trains!;
    const T = w.spec.tuning.train;
    let roll = 0,
      brake = 0,
      idle = 0,
      pan = 0,
      rate = 1;
    if (at) {
      const L = D.tracks[at.run.track];
      const nose = L.dir * at.s,
        tail = L.dir * (at.s - D.length);
      const q = this.hear(w, h, L.x, Math.min(nose, tail), Math.max(nose, tail), 95);
      const v = at.v / T.speed;
      pan = q.pan;
      roll = LEVEL.roll * q.g * Math.min(1, v * 1.2) ** 0.7;
      rate = 0.62 + 0.42 * Math.min(1.5, v);
      // (it shrieks most just before it stands)
      if (at.state === "arriving" && v < 0.98 && v > 0.01)
        brake = LEVEL.brake * q.g * Math.min(1, v * 5) * (1.15 - 0.6 * v);
      idle = LEVEL.idle * q.g * (at.state === "standing" ? 1 : at.state === "leaving" ? 1 : 0.4);
    }
    this.steer("roll", roll, pan, rate);
    // (no two trains in quite the same voice)
    const own = at ? 0.92 + 0.16 * ((at.run.n * 0.618) % 1) : 1;
    this.steer("brake", brake, pan, own * (0.86 + 0.14 * rate));
    this.steer("idle", idle, pan, at?.state === "leaving" ? 1 + 0.4 * Math.min(1, at.v / T.speed) : 1);
    // the air it pushes ahead of it, out of the tunnel's mouth
    let wind = 0,
      from = 0;
    for (let i = 0; i < D.tracks.length; i++) {
      const L = D.tracks[i];
      const due = nextOn(D, T, w.spec.seed, w.time, i).in - w.time;
      if (due > 4 || due < -1.5) continue;
      const k = due > 0 ? (1 - due / 4) ** 2 : 1 + due / 1.5;
      const q = this.hear(w, h, L.x, -L.dir * L.z, -L.dir * L.z, 110);
      if (k * q.g > wind) ((wind = k * q.g), (from = q.pan));
    }
    this.steer("wind", LEVEL.wind * wind, from, 0.9 + 0.3 * wind);
  }

  private chime(what: "chime" | "bell" = "chime"): number {
    const buf = this.bufs.get(what);
    const t = this.ctx.currentTime;
    if (!buf || t < this.free) return 0;
    const s = this.ctx.createBufferSource(),
      g = this.ctx.createGain();
    s.buffer = buf;
    g.gain.value = LEVEL.chime;
    s.connect(g).connect(this.pa);
    s.start();
    this.speaking.push(s);
    this.free = t + 2.2;
    return 1.9;
  }

  private say(about: About): void {
    const all = (LINES[about] as readonly string[]).filter((l) => this.bufs.has(`pa_${l}`) && (LINES[about].length < 2 || !this.said.slice(-8).includes(l))); // prettier-ignore
    const pool = all.length ? all : (LINES[about] as readonly string[]).filter((l) => l !== this.lastLine.get(about));
    const id = pool[Math.floor(Math.random() * pool.length)];
    const buf = id && this.bufs.get(`pa_${id}`);
    if (!buf) return;
    this.lastLine.set(about, id);
    this.said.push(id);
    const lead = this.chime();
    const t = this.ctx.currentTime;
    const s = this.ctx.createBufferSource();
    s.buffer = buf;
    s.connect(this.pa);
    s.start(t + lead);
    this.speaking.push(s);
    s.onended = () => (this.speaking = []);
    this.free = t + lead + buf.duration + REST;
  }

  /** No battle on: the trains fall silent and so does the voice. */
  stop(): void {
    if (!this.world) return;
    this.world = null;
    const t = this.ctx.currentTime;
    for (const l of this.loops.values()) {
      l.gain.gain.setTargetAtTime(0, t, 0.2);
      l.src.stop(t + 1.2);
      l.src.onended = () => l.pan.disconnect();
    }
    this.loops.clear();
    for (const s of this.speaking) {
      try {
        s.stop(t + 0.05);
      } catch {
        // over already
      }
    }
    this.speaking = [];
    this.queue = null;
  }
}
