// Controller rumble: the vocabulary (NOTES), the mixer and where it goes (docs/handoff/feel.md; src/app/feel.ts says
// what happens to which car). Everything is addressed by device handle, so a pad only ever feels its own car. Notes have
// a priority: the most important one plays, the others step back, and the road and tyres (the bed) all but stop under any.
// The motors themselves: src/app/rumbleOut.ts. No DOM at import time (test/feel.ts).
import type { GamepadLike } from "@kindling/input";
import type { GcPads, SwitchPads } from "./pads.ts";
import { ZERO, motorFor, type Motor, type Motors } from "./rumbleOut.ts";
import { TOUCH_HANDLE } from "./touchHandle.ts";

type Shape = "hit" | "flat" | "fall" | "swell" | "double" | "beat";

export interface Note {
  ms: number;
  /** The heavy motor and the fine one, 0..1. */
  low: number;
  high: number;
  /** The motors in the triggers, where a pad has them. */
  lt?: number;
  rt?: number;
  shape: Shape;
  pri: number;
  /** A phone's vibration: ms, or on / off / on. */
  phone?: number | number[];
}

const note = (pri: number, ms: number, low: number, high: number, shape: Shape, more: Partial<Note> = {}): Note => ({
  pri,
  ms,
  low,
  high,
  shape,
  ...more,
});

export const NOTES = {
  wreck: note(10, 950, 1, 0.9, "fall", { lt: 0.8, rt: 0.8, phone: [90, 50, 160] }),
  kill: note(9, 165, 0.45, 1, "double", { phone: [25, 40, 25] }),
  crash: note(6, 190, 1, 0.6, "hit", { phone: 60 }),
  hit: note(6, 170, 0.9, 0.8, "hit", { lt: 0.4, rt: 0.4, phone: 70 }),
  land: note(5, 160, 1, 0.35, "hit", { phone: 40 }),
  wall: note(5, 140, 0.8, 0.5, "hit", { phone: 40 }),
  respawn: note(5, 240, 0.3, 0.3, "swell", { phone: 20 }),
  rocket: note(4, 170, 0.85, 0.5, "hit", { rt: 0.9, phone: 25 }),
  plasma: note(4, 130, 0.55, 0.85, "hit", { rt: 0.8, phone: 20 }),
  sonic: note(4, 380, 0.9, 0.4, "fall", { lt: 0.6, rt: 0.6, phone: 45 }),
  boost: note(4, 420, 0.55, 0.5, "swell", { rt: 0.8, phone: 35 }),
  launch: note(4, 520, 0.8, 0.6, "swell", { lt: 0.4, rt: 0.9, phone: 45 }),
  dash: note(5, 230, 0.8, 0.7, "hit", { lt: 0.4, rt: 0.6, phone: 35 }),
  shield: note(4, 90, 0.15, 0.5, "hit", { phone: 10 }),
  ooze: note(4, 70, 0.2, 0.5, "flat", { phone: 12 }),
  blast: note(3, 260, 0.7, 0.2, "fall"),
  missile: note(3, 90, 0.35, 0.45, "hit", { rt: 0.5, phone: 15 }),
  grenade: note(3, 100, 0.5, 0.2, "hit", { rt: 0.4, phone: 15 }),
  wingboost: note(3, 240, 0.3, 0.45, "swell", { phone: 20 }),
  wings: note(3, 70, 0.15, 0.4, "hit", { phone: 12 }),
  power: note(3, 220, 0.25, 0.5, "swell", { phone: 25 }),
  pickup: note(3, 80, 0.1, 0.45, "hit", { phone: 15 }),
  mineNear: note(3, 45, 0, 0.4, "flat", { phone: 8 }),
  beat: note(3, 380, 0.38, 0, "beat"),
  mine: note(2, 60, 0.25, 0.3, "hit"),
  gatling: note(2, 90, 0.1, 0.45, "flat", { rt: 0.5 }),
  pea: note(2, 40, 0, 0.25, "hit", { rt: 0.25 }),
  shift: note(1, 45, 0.15, 0.25, "hit"),
  tick: note(1, 40, 0, 0.5, "flat", { phone: 8 }),
} satisfies Record<string, Note>;
export type NoteId = keyof typeof NOTES;

/** What runs on underneath: the road, the tyres, a boost still pushing. */
export interface Bed {
  low: number;
  high: number;
  rt: number;
}
export const NO_BED: Bed = { low: 0, high: 0, rt: 0 };

export function shapeAt(s: Shape, u: number): number {
  if (u < 0 || u >= 1) return 0;
  switch (s) {
    case "hit":
      return u < 0.3 ? 1 : (1 - u) / 0.7;
    case "flat":
      return 1;
    case "fall":
      return (1 - u) ** 1.4;
    case "swell":
      return Math.sin(Math.PI * (0.12 + 0.88 * u)) ** 0.6;
    case "double":
      return u < 0.34 || u > 0.64 ? 1 : 0;
    case "beat":
      return u < 0.22 ? 1 : u > 0.45 && u < 0.72 ? 0.65 : 0;
  }
}

interface Voice {
  id: NoteId;
  n: Note;
  k: number;
  /** -1: it came from the left; 1: from the right. */
  side: number;
  t: number;
}

/** One pad's notes and bed, mixed. */
export class Channel {
  voices: Voice[] = [];
  bed: Bed = NO_BED;

  play(id: NoteId, k = 1, side = 0): void {
    const n: Note = NOTES[id];
    const was = this.voices.find((v) => v.id === id);
    if (was) {
      if (k < was.k * shapeAt(n.shape, was.t / (n.ms / 1000))) return;
      Object.assign(was, { k, side, t: 0 });
    } else this.voices.push({ id, n, k, side, t: 0 });
  }

  clear(): void {
    this.voices.length = 0;
    this.bed = NO_BED;
  }

  get idle(): boolean {
    return !this.voices.length && !this.bed.low && !this.bed.high && !this.bed.rt;
  }

  /** The motors now, then `dt` s on. */
  mix(dt: number): Motors {
    const out: Motors = { lowL: 0, lowR: 0, highL: 0, highR: 0, lt: 0, rt: 0 };
    const top = Math.max(0, ...this.voices.map((v) => v.n.pri));
    let loud = 0;
    for (const v of this.voices) {
      const a = v.k * shapeAt(v.n.shape, v.t / (v.n.ms / 1000)) * (v.n.pri === top ? 1 : 0.35);
      const l = 1 - 0.8 * Math.max(0, v.side),
        r = 1 - 0.8 * Math.max(0, -v.side);
      out.lowL = Math.max(out.lowL, v.n.low * a * l);
      out.lowR = Math.max(out.lowR, v.n.low * a * r);
      out.highL = Math.max(out.highL, v.n.high * a * l);
      out.highR = Math.max(out.highR, v.n.high * a * r);
      out.lt = Math.max(out.lt, (v.n.lt ?? 0) * a * l);
      out.rt = Math.max(out.rt, (v.n.rt ?? 0) * a * r);
      loud = Math.max(loud, a * Math.max(v.n.low, v.n.high));
      v.t += dt;
    }
    this.voices = this.voices.filter((v) => v.t < v.n.ms / 1000);
    const under = 1 - 0.85 * Math.min(1, loud * 1.5);
    const low = this.bed.low * under,
      high = this.bed.high * under;
    out.lowL = Math.max(out.lowL, low);
    out.lowR = Math.max(out.lowR, low);
    out.highL = Math.max(out.highL, high);
    out.highR = Math.max(out.highR, high);
    out.rt = Math.max(out.rt, this.bed.rt * under);
    return out;
  }
}

export type RumbleLevel = 0 | 1 | 2;
const STRENGTH = [0, 0.45, 1];

export interface RumbleDeps {
  /** The browser's gamepads as they are (their actuators). */
  gamepads: () => readonly (GamepadLike | null)[];
  gc: GcPads;
  pro: SwitchPads;
  /** The touchscreen's vibration, where there is one. */
  touch: { haptic: number; buzz(ms: number | number[]): void; hush(): void } | null;
  now?: () => number;
}

export class Rumble {
  private strength: RumbleLevel = 2;
  private channels = new Map<string, Channel>();
  private motors = new Map<string, Motor>();
  private phone = { pri: 0, until: 0 };
  private now: () => number;

  constructor(private o: RumbleDeps) {
    this.now = o.now ?? (() => performance.now());
    if (typeof document === "undefined") return;
    document.addEventListener("visibilitychange", () => document.hidden && this.stop());
    window.addEventListener("pagehide", () => this.stop());
  }

  get level(): RumbleLevel {
    return this.strength;
  }
  set level(v: RumbleLevel) {
    this.strength = v;
    if (this.o.touch) this.o.touch.haptic = STRENGTH[v];
    if (!v) this.stop();
  }

  /** What a device has to rumble with ("" when nothing). */
  has(handle: string): string {
    if (handle === TOUCH_HANDLE) return typeof navigator !== "undefined" && "vibrate" in navigator ? "vibration" : "";
    return this.motor(handle)?.has() ?? "";
  }

  play(handle: string | null, id: NoteId, k = 1, side = 0): void {
    if (!handle || !this.strength || k <= 0) return;
    if (handle === TOUCH_HANDLE) return this.buzz(NOTES[id], k);
    if (this.motor(handle)) this.channel(handle).play(id, Math.min(1, k), side);
  }

  bed(handle: string | null, bed: Bed): void {
    if (!handle || !this.strength || handle === TOUCH_HANDLE || !this.motor(handle)) return;
    this.channel(handle).bed = bed;
  }

  /** Drops what a pad is feeling (its car is gone, or back). */
  clear(handle: string | null): void {
    if (handle) this.channels.get(handle)?.clear();
  }

  /** Everything off, now. */
  stop(): void {
    this.channels.clear();
    for (const m of this.motors.values()) m.stop();
    this.phone.until = 0;
    this.o.touch?.hush();
  }

  /** Once a drawn frame, menus too. */
  frame(dt: number): void {
    for (const [handle, c] of this.channels) {
      const m = this.motor(handle);
      if (!m || c.idle) {
        m?.set(ZERO);
        this.channels.delete(handle);
        continue;
      }
      const s = STRENGTH[this.strength],
        x = c.mix(dt);
      m.set({
        lowL: x.lowL * s,
        lowR: x.lowR * s,
        highL: x.highL * s,
        highR: x.highR * s,
        lt: x.lt * s,
        rt: x.rt * s,
      });
    }
  }

  private channel(handle: string): Channel {
    let c = this.channels.get(handle);
    if (!c) this.channels.set(handle, (c = new Channel()));
    return c;
  }

  private motor(handle: string): Motor | null {
    let m = this.motors.get(handle) ?? null;
    if (!m) {
      m = motorFor(handle, this.o, this.now);
      if (m) this.motors.set(handle, m);
    }
    return m?.has() ? m : null;
  }

  private buzz(n: Note, k: number): void {
    if (!n.phone) return;
    const t = this.now();
    if (t < this.phone.until && n.pri < this.phone.pri) return;
    const list = (typeof n.phone === "number" ? [n.phone] : n.phone).map((ms, i) =>
      i % 2 ? ms : Math.max(6, Math.round(ms * (0.35 + 0.65 * Math.min(1, k)))),
    );
    this.phone = { pri: n.pri, until: t + list.reduce((a, b) => a + b, 0) };
    this.o.touch?.buzz(list.length === 1 ? list[0] : list);
  }
}
