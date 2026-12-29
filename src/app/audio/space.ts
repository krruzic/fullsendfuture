// The place a battle sounds like: each arena has one reverb, or two where part of it is indoors (data/ambience.json
// `spaces`, `zones`). A space is an impulse response made here from a few numbers (nothing to download): slaps (single
// echoes off the walls), then a noise tail that gets darker as it dies. The game's sounds go into the space their
// source is in, on top of the dry sound; the returns come back on the effects bus.
import DATA from "../../../data/ambience.json" with { type: "json" };
import type { AmbientArena } from "./ambience.ts";

export interface SpaceDef {
  /** Seconds the tail takes to fall 60 dB. */
  rt: number;
  /** Before the tail starts (ms). */
  pre: number;
  /** Echoes: ms after the sound, strength against the tail (1 = as much energy as the whole tail). */
  slaps: [number, number][];
  /** The tail's low-pass (Hz) at its start and at its end. */
  hi: number;
  lo: number;
  /** Level of the return (dB; the response has unit energy). */
  wet: number;
}

/** x0, x1, y0, y1, z0, z1 */
export type Box = [number, number, number, number, number, number];

export const ARENAS = DATA.arenas as unknown as Record<string, AmbientArena>;

/** Every sample an arena's ambience needs (assets/amb). */
export const samplesOf = (a: AmbientArena): string[] => [
  ...new Set(
    [...a.beds, ...(a.spots ?? []), ...(a.calls ?? [])]
      .map((x) => x.id)
      .concat(a.crowd ? ["cheer", "roar", "groan", "horn"] : []),
  ),
];

/** Under this (Hz) nothing comes back: engines and booms would only turn to mud. */
const LOW_CUT = 400;

/** A stereo impulse response of unit energy a channel. `max`: longest tail (s). */
export function impulse(d: SpaceDef, rate: number, max = 4): [Float32Array<ArrayBuffer>, Float32Array<ArrayBuffer>] {
  const rt = Math.min(d.rt, max);
  const last = Math.max(0, ...d.slaps.map((s) => s[0]));
  const n = Math.ceil(rate * Math.max(d.pre / 1000 + rt, last / 1000 + 0.05));
  let seed = 0x2f6e2b1;
  const rnd = () => {
    seed = Math.imul(seed ^ (seed >>> 15), 0x2c1b3c6d) + 0x9e3779b9;
    return ((seed ^ (seed >>> 13)) >>> 0) / 2 ** 31 - 1;
  };
  const side = (ch: number): Float32Array<ArrayBuffer> => {
    const out = new Float32Array(n);
    const p = Math.round((d.pre / 1000) * rate);
    const k = Math.log(1000) / (rt * rate);
    let e = 0;
    for (let i = p; i < n; i++) {
      const t = i - p;
      // (the tail thickens over its first 15 ms: a hard edge clicks)
      const x = rnd() * Math.exp(-k * t) * Math.min(1, t / (0.015 * rate));
      out[i] = x;
      e += x * x;
    }
    for (const [ms, g] of d.slaps) {
      const at = Math.round((ms / 1000) * rate * (ch ? 1.03 : 1));
      const w = Math.round(0.004 * rate);
      const amp = g * Math.sqrt((3 * e) / w);
      for (let i = 0; i < w && at + i < n; i++) out[at + i] += rnd() * amp * (1 - i / w);
    }
    // darker as it goes, and nothing down low
    let lp = 0;
    let hx = 0;
    let hy = 0;
    const hk = Math.exp((-2 * Math.PI * LOW_CUT) / rate);
    let sum = 0;
    for (let i = 0; i < n; i++) {
      const u = Math.min(1, i / (rt * rate * 0.6));
      const f = d.hi * Math.pow(d.lo / d.hi, u);
      lp += (1 - Math.exp((-2 * Math.PI * f) / rate)) * (out[i] - lp);
      hy = hk * (hy + lp - hx);
      hx = lp;
      out[i] = hy;
      sum += hy * hy;
    }
    const s = 1 / Math.sqrt(sum || 1);
    for (let i = 0; i < n; i++) out[i] *= s;
    return out;
  };
  return [side(0), side(1)];
}

/** Which of the arena's spaces a point is in: 1 inside its zones, else 0. */
export function spaceAt(a: AmbientArena | undefined, x: number, y: number, z: number): 0 | 1 {
  for (const b of a?.zones ?? []) if (x > b[0] && x < b[1] && y > b[2] && y < b[3] && z > b[4] && z < b[5]) return 1;
  return 0;
}

export class Spaces {
  /** What goes in here comes back from the arena's first / second space. */
  readonly input: [GainNode, GainNode];
  private live: { conv: ConvolverNode; wet: GainNode }[] = [];
  private name: string | null = null;
  private night = -1;
  private readonly max = matchMedia("(pointer: coarse)").matches ? 1.4 : 4;

  constructor(
    private ctx: AudioContext,
    private out: AudioNode,
  ) {
    this.input = [ctx.createGain(), ctx.createGain()];
  }

  /** The arena's own spaces in place of the last one's. */
  set(name: string): void {
    if (name === this.name) return;
    this.name = name;
    this.night = -1;
    const { ctx } = this;
    for (const { conv, wet } of this.live) {
      wet.gain.setTargetAtTime(0, ctx.currentTime, 0.05);
      setTimeout(() => (conv.disconnect(), wet.disconnect()), 400);
    }
    for (const i of this.input) i.disconnect();
    this.live = (ARENAS[name]?.spaces ?? []).map((d, i) => {
      const ir = impulse(d, ctx.sampleRate, this.max);
      const buf = ctx.createBuffer(2, ir[0].length, ctx.sampleRate);
      ir.forEach((c, ch) => buf.copyToChannel(c, ch));
      const conv = ctx.createConvolver();
      conv.normalize = false;
      conv.buffer = buf;
      const wet = ctx.createGain();
      wet.gain.value = 10 ** (d.wet / 20);
      this.input[i].connect(conv).connect(wet).connect(this.out);
      return { conv, wet };
    });
  }

  /** How much of a night it is (0..1): some places ring more in the quiet. */
  hour(night: number): void {
    const a = ARENAS[this.name ?? ""];
    if (!a?.nightWet || Math.abs(night - this.night) < 0.02) return;
    this.night = night;
    this.live.forEach(({ wet }, i) =>
      wet.gain.setTargetAtTime(10 ** ((a.spaces[i].wet + a.nightWet! * night) / 20), this.ctx.currentTime, 1),
    );
  }
}
