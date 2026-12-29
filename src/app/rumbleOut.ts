// The motors behind a device handle (src/app/rumble.ts mixes what they get):
//   pad-N       the browser's own Gamepad API: dual-rumble, trigger-rumble where the pad has it, Firefox's old pulse()
//   hid-pro-N   over WebHID: Switch 2 Pro (output report 0x02, a voice coil either side), NSO GameCube pad (0x03, one motor
//               that is on or off), Switch Pro (0x10, the HD rumble of the first Switch)
//   gc-port-N   the GameCube adapter (0x11: a byte a port, on or off; needs its second USB plug, no WaveBird)
// The packets are SDL's (SDL_hidapi_switch2.c, SDL_hidapi_switch.c, SDL_hidapi_gamecube.c, zlib licence). A motor that is
// only on or off is switched quickly for the strengths between. The HID ones need feeding; one that has not heard from
// the game for a moment stops by itself, as does a gamepad's effect.
import type { GamepadLike } from "@kindling/input";
import type { HIDDeviceLike } from "@kindling/input/hid";
import type { GcPads, SwitchPads } from "./pads.ts";

/** Heavy and fine, left and right, and the triggers: 0..1. */
export interface Motors {
  lowL: number;
  lowR: number;
  highL: number;
  highR: number;
  lt: number;
  rt: number;
}
export const ZERO: Motors = { lowL: 0, lowR: 0, highL: 0, highR: 0, lt: 0, rt: 0 };

export interface Motor {
  /** What it is, for the options ("" while there is none). */
  has(): string;
  set(m: Motors): void;
  stop(): void;
}

const clamp = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);

// ── the browser's gamepads ──

interface Actuator {
  effects?: readonly string[];
  canPlayEffectType?(type: string): boolean;
  playEffect?(type: string, p: Record<string, number>): Promise<unknown>;
  reset?(): Promise<unknown>;
  pulse?(value: number, ms: number): Promise<unknown>;
}
type Buzzing = GamepadLike & { vibrationActuator?: Actuator | null; hapticActuators?: readonly Actuator[] };

/** An effect's length, how often a steady one is sent again, and the least time between two that are not stronger (ms). */
const EFFECT = 140;
const AGAIN = 90;
const APART = 24;

const hush = (p: Promise<unknown> | undefined, failed?: () => void): void => {
  p?.catch?.(() => failed?.());
};

/** The two motors of a common pad: the heavy one sits in the left grip, the fine one in the right. */
export function twoMotors(m: Motors): [strong: number, weak: number] {
  return [clamp(m.lowL), clamp(Math.max(m.highR, m.highL * 0.5, (m.lowR - m.lowL) * 0.9))];
}

class PadMotor implements Motor {
  private last = "";
  private power = 0;
  private at = -Infinity;
  private noTriggers = false;

  constructor(
    private index: number,
    private pads: () => readonly (GamepadLike | null)[],
    private now: () => number,
  ) {}

  private get actuator(): Actuator | null {
    const p = this.pads().find((g) => g?.connected && g.index === this.index) as Buzzing | undefined;
    return p?.vibrationActuator ?? p?.hapticActuators?.[0] ?? null;
  }

  private can(a: Actuator, type: string): boolean {
    if (!a.playEffect) return false;
    if (a.effects) return a.effects.includes(type);
    return a.canPlayEffectType?.(type) ?? type === "dual-rumble";
  }

  has(): string {
    const a = this.actuator;
    if (!a) return "";
    if (!this.noTriggers && this.can(a, "trigger-rumble")) return "two motors and the triggers";
    return this.can(a, "dual-rumble") ? "two motors" : a.pulse ? "a motor" : "";
  }

  set(m: Motors): void {
    const a = this.actuator;
    if (!a) return;
    const t = this.now();
    const q = (x: number) => Math.round(clamp(x) * 32) / 32;
    const [strong, weak] = twoMotors(m).map(q);
    const lt = q(m.lt),
      rt = q(m.rt);
    const power = strong + weak + lt + rt;
    if (!power) {
      if (this.power) this.stop();
      return;
    }
    const key = `${strong}|${weak}|${lt}|${rt}`;
    if (t - this.at < (key === this.last ? AGAIN : power > this.power ? 0 : APART)) return;
    this.last = key;
    this.power = power;
    this.at = t;
    try {
      if (!a.playEffect) return hush(a.pulse?.(Math.max(strong, weak), EFFECT));
      const p = { startDelay: 0, duration: EFFECT, strongMagnitude: strong, weakMagnitude: weak };
      if (!this.noTriggers && this.can(a, "trigger-rumble"))
        hush(
          a.playEffect("trigger-rumble", { ...p, leftTrigger: lt, rightTrigger: rt }),
          () => (this.noTriggers = true),
        );
      else hush(a.playEffect("dual-rumble", p));
    } catch {
      // (a browser that knows the pad and not the effect)
    }
  }

  stop(): void {
    if (!this.power) return;
    this.power = 0;
    this.last = "";
    this.at = -Infinity;
    const a = this.actuator;
    try {
      if (a?.reset) hush(a.reset());
      else if (a?.playEffect) hush(a.playEffect("dual-rumble", { duration: 1, strongMagnitude: 0, weakMagnitude: 0 }));
      else hush(a?.pulse?.(0, 1));
    } catch {
      // (it ends by itself)
    }
  }
}

// ── over WebHID ──

/** How long a motor goes on with nothing new from the game (ms): a frozen page, a closed one. */
const DEAF = 250;

abstract class HidMotor implements Motor {
  protected want: Motors = ZERO;
  private heard = 0;
  private sent = -Infinity;
  private busy = false;
  private running = false;
  private timer: ReturnType<typeof setInterval> | undefined;

  constructor(
    protected now: () => number,
    private every: number,
  ) {}

  abstract has(): string;
  protected abstract device(): HIDDeviceLike | null;
  /** The next report, or null when it would change nothing. */
  protected abstract report(m: Motors, on: boolean): [id: number, data: Uint8Array<ArrayBuffer>] | null;

  set(m: Motors): void {
    this.want = m;
    this.heard = this.now();
    this.pump();
  }

  stop(): void {
    this.want = ZERO;
    this.pump();
  }

  private get on(): boolean {
    const m = this.want;
    return Math.max(m.lowL, m.lowR, m.highL, m.highR) > 0.004;
  }

  private pump(): void {
    const t = this.now();
    if (t - this.heard > DEAF) this.want = ZERO;
    const on = this.on;
    if (!on && !this.running) {
      clearInterval(this.timer);
      this.timer = undefined;
      return;
    }
    this.timer ??= setInterval(() => this.pump(), this.every);
    if (this.busy || (on && t - this.sent < this.every - 3)) return;
    const d = this.device();
    if (!d?.sendReport) {
      this.running = false;
      return;
    }
    const r = this.report(this.want, on);
    this.running = on;
    if (!r) return;
    this.sent = t;
    this.busy = true;
    void d
      .sendReport(...r)
      .catch(() => undefined)
      .then(() => {
        this.busy = false;
        // (a stop that came meanwhile goes out at once)
        if (this.running && !this.on) this.pump();
      });
  }
}

/** A motor that is on or off, for a strength between: on for that share of the calls. */
export class Chop {
  private owed = 0;
  next(level: number): boolean {
    if (level < 0.12) {
      this.owed = 0;
      return false;
    }
    this.owed += Math.min(1, level);
    if (this.owed < 0.5) return false;
    this.owed -= 1;
    return true;
  }
}

/** Everything a pad with one motor should feel. */
const one = (m: Motors): number => clamp(Math.max(m.lowL, m.lowR, m.highL * 0.6, m.highR * 0.6));

/** SDL's ceiling for the Switch 2 Pro's coils, of 65535. */
const COIL_MAX = 29000;

/** One side's 5 bytes of the Switch 2 Pro's rumble: two tones, 10 bits of pitch and 10 of strength each. */
export function coil(low: number, high: number): number[] {
  const hf = 0x187,
    lf = 0x112;
  const ha = Math.round(clamp(high) * COIL_MAX),
    la = Math.round(clamp(low) * COIL_MAX);
  return [
    hf & 0xff,
    ((ha >> 4) & 0xfc) | ((hf >> 8) & 3),
    ((ha >> 12) | (lf << 4)) & 0xff,
    (la & 0xc0) | ((lf >> 4) & 0x3f),
    la >> 8,
  ];
}

/** The first Switch's strength code, 0..100 (dekuNukem's table, as a formula). */
function code(a: number): number {
  if (a < 0.008) return 0;
  const n = a > 0.23 ? Math.log2(a * 8.7) * 32 : a > 0.12 ? Math.log2(a * 17) * 16 : Math.log2(a) * 4 + 27.6;
  return Math.max(1, Math.min(100, Math.round(n)));
}

/** One side's 4 bytes of the first Switch Pro's rumble. */
export function hd1(low: number, high: number): number[] {
  const l = code(clamp(low)),
    h = code(clamp(high));
  if (!l && !h) return [0x00, 0x01, 0x40, 0x40];
  return [0x74, h * 2, 0x3d | (l & 1 ? 0x80 : 0), 0x40 + (l >> 1)];
}

class SwitchMotor extends HidMotor {
  private seq = 0;
  private chop = new Chop();
  private asked = false;

  constructor(
    private pro: SwitchPads,
    private i: number,
    now: () => number,
  ) {
    super(now, pro.pads[i]?.s1 ? 30 : 12);
  }

  private get state() {
    return this.pro.pads[this.i];
  }

  has(): string {
    const s = this.state;
    if (!s?.connected || !this.device()?.sendReport) return "";
    return s.gc ? "a motor" : "HD rumble";
  }

  protected device(): HIDDeviceLike | null {
    const d = this.pro.deviceAt(this.i);
    return d?.opened ? d : null;
  }

  protected report(m: Motors, on: boolean): [number, Uint8Array<ArrayBuffer>] {
    const s = this.state;
    const n = this.seq++ & 0x0f;
    if (s.s1) {
      const b = new Uint8Array(48);
      b[0] = n;
      b.set(hd1(m.lowL, m.highL), 1);
      b.set(hd1(m.lowR, m.highR), 5);
      if (this.asked) return [0x10, b];
      // (its rumble is off until it is turned on: a command, which carries the same eight bytes)
      this.asked = true;
      b.set([0x48, 0x01], 9);
      return [0x01, b];
    }
    const b = new Uint8Array(63);
    b[0] = 0x50 | n;
    if (s.gc) {
      b[1] = !on ? 2 : this.chop.next(one(m)) ? 1 : 0;
      return [0x03, b];
    }
    b.set(coil(m.lowL, m.highL), 1);
    b[16] = b[0];
    b.set(coil(m.lowR, m.highR), 17);
    return [0x02, b];
  }
}

/** The adapter's four ports share one report. */
class AdapterPort extends HidMotor {
  private static bytes = new WeakMap<HIDDeviceLike, Uint8Array<ArrayBuffer>>();
  private chop = new Chop();

  constructor(
    private gc: GcPads,
    private port: number,
    now: () => number,
  ) {
    super(now, 16);
  }

  has(): string {
    return this.gc.motorAt(this.port) && this.device()?.sendReport ? "a motor" : "";
  }

  protected device(): HIDDeviceLike | null {
    return this.gc.adapter;
  }

  protected report(m: Motors, on: boolean): [number, Uint8Array<ArrayBuffer>] | null {
    const d = this.device()!;
    let b = AdapterPort.bytes.get(d);
    if (!b) AdapterPort.bytes.set(d, (b = new Uint8Array(4)));
    const v = on && this.chop.next(one(m)) ? 1 : 0;
    if (b[this.port] === v) return null;
    b[this.port] = v;
    return [0x11, b.slice()];
  }
}

/** The motor of a device handle (null: a keyboard, the touchscreen). */
export function motorFor(
  handle: string,
  o: { gamepads: () => readonly (GamepadLike | null)[]; gc: GcPads; pro: SwitchPads },
  now: () => number,
): Motor | null {
  const m = /^(pad|hid-pro|gc-port)-(\d+)$/.exec(handle);
  if (!m) return null;
  const n = Number(m[2]);
  if (m[1] === "pad") return new PadMotor(n, o.gamepads, now);
  return m[1] === "hid-pro" ? new SwitchMotor(o.pro, n - 1, now) : new AdapterPort(o.gc, n - 1, now);
}
