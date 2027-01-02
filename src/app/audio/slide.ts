// The Lodge's avalanche, heard (src/sim/slide.ts says where it is): the siren on the north masts, the crack up on the
// mountain, the rumble that comes down with its front, the wall of it going by, the muffled settling. assets/slide is made
// from numbers (tools/audio/slide.py).
import type { Hearing } from "@kindling/audio";
import { slideFront, slideLeft, slideSpeed } from "../../sim/slide.ts";
import type { GameEvent, World } from "../../sim/world.ts";
import type { Spaces } from "./space.ts";

const URLS = import.meta.glob("../../../assets/slide/*.ogg", {
  query: "?url",
  import: "default",
  eager: true,
}) as Record<string, string>;
const LEVEL = { siren: 0.5, crack: 0.9, rumble: 1.25, wall: 1.1, settle: 0.7 };
/** s from one turn of the siren to the next. */
const TURN = 3.6;

export class SlideSound {
  private bufs = new Map<string, AudioBuffer>();
  private asked = false;
  private out: GainNode;
  private room: GainNode;
  private rumble: { src: AudioBufferSourceNode; gain: GainNode; pan: StereoPannerNode; low: BiquadFilterNode } | null = null; // prettier-ignore
  private world: World | null = null;
  private turn = -9;

  constructor(
    private ctx: AudioContext,
    to: AudioNode,
    spaces: Spaces,
  ) {
    this.out = ctx.createGain();
    this.out.connect(to);
    this.room = ctx.createGain();
    this.room.gain.value = 0.5;
    this.out.connect(this.room).connect(spaces.input[0]);
  }

  private load(): void {
    if (this.asked) return;
    this.asked = true;
    for (const [path, url] of Object.entries(URLS))
      void fetch(url)
        .then(async (r) => this.ctx.decodeAudioData(await r.arrayBuffer()))
        .then((b) => void this.bufs.set(path.slice(path.lastIndexOf("/") + 1, -4), b))
        .catch((e: unknown) => console.warn(`no avalanche sound ${path}:`, e));
  }

  /** How near the nearest view is to a line across the slide at z, and which side it lies. */
  private hear(h: Hearing, z: number, half: number, far: number): { g: number; pan: number } {
    const best = { g: 0, pan: 0 };
    for (const v of h.views) {
      const x = Math.max(-half, Math.min(half, v.x));
      const g = Math.max(0, 1 - Math.hypot(v.x - x, v.z - z) / far) ** 1.6;
      if (g <= best.g) continue;
      best.g = g;
      best.pan = ((v.left + ((v.project?.(x, 4, z).sx ?? 0) * 0.5 + 0.5) * v.span) * 2 - 1) * 0.6;
    }
    return best;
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
    s.connect(g).connect(p).connect(this.out);
    s.onended = () => p.disconnect();
    s.start();
  }

  handle(w: World, events: readonly GameEvent[], h: Hearing): void {
    const D = w.spec.arena.slide;
    if (!D) return;
    for (const e of events) {
      if (e.type !== "slide") continue;
      const at = (z: number, far: number) => this.hear(h, z, D.half, far);
      if (e.what === "warn") {
        const q = at(D.z0 + 60, 400);
        this.shot("crack", LEVEL.crack * 0.5 * Math.max(0.4, q.g), q.pan, 0.8);
        this.turn = -9;
      } else if (e.what === "go") {
        const q = at(D.z0 + 60, 400);
        this.shot("crack", LEVEL.crack * Math.max(0.5, q.g), q.pan);
      } else if (e.what === "in") {
        const q = at(D.z1, 150);
        this.shot("wall", LEVEL.wall * Math.max(0.25, q.g), q.pan);
      } else if (e.what === "stop") {
        const q = at(D.z1, 120);
        this.shot("settle", LEVEL.settle * q.g, q.pan);
      }
    }
  }

  update(w: World, h: Hearing, paused: boolean): void {
    const D = w.spec.arena.slide,
      r = w.slideAt;
    this.load();
    this.world = w;
    const t = this.ctx.currentTime;
    this.out.gain.setTargetAtTime(paused ? 0 : 1, t, 0.05);
    if (!D || !r) return;
    const T = w.spec.tuning.slide;
    if (!paused && w.time > r.warn && w.time < r.in && w.time - this.turn > TURN) {
      this.turn = w.time;
      const q = this.hear(h, D.z0, D.half, 230);
      this.shot("siren", LEVEL.siren * (0.35 + 0.65 * q.g), q.pan);
    } else if (w.time < this.turn) this.turn = -9;
    // the run: from far up, filtered by the distance, to all over you
    const v = slideSpeed(T, r, w.time) / T.speed;
    let g = 0,
      pan = 0,
      near = 0;
    if (v > 0) {
      const q = this.hear(h, slideFront(D, D.half, slideLeft(D, T, r, w.time)), D.half, 260);
      [g, pan, near] = [LEVEL.rumble * (0.25 + 0.75 * q.g) * Math.min(1, v * 1.6), q.pan, q.g];
    } else if (w.time > r.warn && w.time < r.go) g = 0.12;
    const buf = this.bufs.get("rumble");
    if (!this.rumble && g > 0 && buf) {
      const src = this.ctx.createBufferSource(),
        gain = this.ctx.createGain(),
        low = this.ctx.createBiquadFilter(),
        p = this.ctx.createStereoPanner();
      src.buffer = buf;
      src.loop = true;
      gain.gain.value = 0;
      src.connect(low).connect(gain).connect(p).connect(this.out);
      src.start();
      this.rumble = { src, gain, pan: p, low };
    }
    const l = this.rumble;
    if (!l) return;
    l.gain.gain.setTargetAtTime(g, t, g > 0 ? 0.15 : 0.7);
    l.low.frequency.setTargetAtTime(260 + 5200 * near * near, t, 0.1);
    l.pan.pan.setTargetAtTime(pan * 0.7, t, 0.1);
  }

  stop(): void {
    if (!this.world) return;
    this.world = null;
    this.turn = -9;
    const l = this.rumble;
    this.rumble = null;
    if (!l) return;
    l.gain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.2);
    l.src.stop(this.ctx.currentTime + 1);
    l.src.onended = () => l.pan.disconnect();
  }
}
