// Pad fixes over @kindling/input's public API (no DOM: test/pads.ts feeds it reports and Gamepad objects).
// - PROFILES: Kindling's layouts with the Switch 2 Pro's shoulders and triggers the right way round.
// - SwitchPads: the same for that pad over WebHID, plus its Home / Capture / GL / GR / C buttons (nothing by default,
//   free to remap). The bits are SDL's (SDL_hidapi_switch2.c): R 4, ZR 5, L 12, ZL 13; Kindling has each pair swapped.
// - wired Switch pads (PowerA, PDP, Hori): src/app/wiredPads.ts.
// - PadTriggers: L / R of every pad, held by the end click OR the travel, whichever works, with the rest and the top
//   learnt per pad. The input manager then gets plain on / off buttons: its own trigger reading lets go of one held
//   still for ten seconds, which on a throttle is the gas cutting out.
// All of it belongs in Kindling (docs/handoff/pads.md); every fix here reads the raw input, so it stays right after.
import {
  BUILTIN_PROFILES,
  detectFamily,
  profileFor,
  type ExternalPad,
  type GamepadLike,
  type InputManager,
  type PadButton,
  type Profile,
  type RemapData,
} from "@kindling/input";
import { GC_TRIGGER_SCALE, GcAdapter, ProCon2, type HIDDeviceLike } from "@kindling/input/hid";
import type { Action } from "./actions.ts";
import { plainWired, WIRED_PROFILE } from "./wiredPads.ts";

// ── layouts ──

const FIXES: Record<string, Partial<Profile>> = {
  switch2_bt_pro: {
    buttons: {
      ...builtin("switch2_bt_pro").buttons,
      lb: [4],
      rb: [5],
      lt: [6],
      rt: [7],
      back: [8],
      rs: [11],
    },
  },
  switch2_usb_pro: {
    match: ["product: 2069", "057e-2069"],
    buttons: {
      ...builtin("switch2_usb_pro").buttons,
      rb: [4],
      rt: [5],
      rs: [7],
      lb: [12],
      lt: [13],
      back: [14],
      ls: [15],
      home: [16],
      capture: [17],
    },
  },
  // (PadTriggers folds the travel into the click button of these two)
  gc_adapter_uinput: { axisButtons: undefined },
  mayflash_gc: { axisButtons: undefined, rawOnly: true },
  switch2_bt_gc: { thresholds: undefined },
};

function builtin(id: string): Profile {
  return BUILTIN_PROFILES.find((p) => p.id === id)!;
}

/** (the wired Switch pads first: one of PowerA's may say GameCube in its name) */
export const PROFILES: Profile[] = [WIRED_PROFILE, ...BUILTIN_PROFILES.map((p) => ({ ...p, ...FIXES[p.id] }))];

// ── triggers ──

/** Travel that counts as pressed, as a part of the whole; it lets go under RELEASE of that. */
const ON = 0.15;
const ON_GC = 0.2;
const RELEASE = 0.6;
/** A GameCube trigger's travel until a full pull has shown the real one (0..1 of the byte: 110 of 255). */
const GC_SPAN = 0.43;
/** A GameCube trigger rests at 30 to 60 of 255. One lying still this long, no further in than that, over a rest near
 * zero is at rest: a first report of zeros set it. */
const REST_S = 3;
const REST_MAX = 0.27;
const REST_ZERO = 0.04;
/** A click held this long while a working travel says let go is a stuck switch. */
const STUCK_S = 10;

/** One trigger: a travel (0..1), an end click, or both. */
export class Trigger {
  rest = Number.NaN;
  /** The furthest it has travelled from its rest. */
  peak = 0;
  value: number | undefined;
  click: boolean | undefined;
  held = false;
  /** How far in, 0..1 (1 with only a click). */
  amount = 0;
  clickSeen = false;
  private clickUp = false;
  private clickAt = Number.NaN;
  private analogOn = false;
  private stillAt = 0;
  private stillAs = Number.NaN;

  constructor(readonly gc: boolean) {}

  get travelSeen(): boolean {
    return this.peak >= 0.15;
  }

  private get span(): number {
    return this.gc ? Math.max(GC_SPAN, this.peak * 0.95) : Math.max(0.3, 1 - this.rest);
  }

  update(value: number | undefined, click: boolean | undefined, now: number): boolean {
    this.value = value;
    this.click = click;
    let a = 0;
    if (value !== undefined && Number.isFinite(value)) {
      if (Number.isNaN(this.rest)) this.rest = this.gc || value < 0.999 ? value : 0;
      else if (value < this.rest) this.rest = value;
      a = Math.min(1, (value - this.rest) / this.span);
      if (this.gc) {
        if (Number.isNaN(this.stillAs) || Math.abs(value - this.stillAs) > 0.02) {
          this.stillAs = value;
          this.stillAt = now;
        } else if (this.rest < REST_ZERO && a > 0 && value < REST_MAX && now - this.stillAt > REST_S) {
          this.rest = value;
          a = 0;
        }
      }
      this.peak = Math.max(this.peak, value - this.rest);
    }
    const on = this.gc ? ON_GC : ON;
    this.analogOn = a >= (this.analogOn ? on * RELEASE : on);
    let clicked = false;
    if (!click) {
      this.clickUp = true;
      this.clickAt = Number.NaN;
    } else if (this.clickUp) {
      // (one that is down from the first report has never been let go: a switch stuck closed)
      this.clickSeen = true;
      if (a > 0.1 || !this.travelSeen || Number.isNaN(this.clickAt)) this.clickAt = now;
      clicked = now - this.clickAt <= STUCK_S;
    }
    this.amount = clicked ? 1 : a;
    this.held = clicked || this.analogOn;
    return this.held;
  }
}

/** Where a layout has its triggers: a button's value, or a click button and a travel axis (-1..1). */
type Spot = { value: number } | { click: number; axis: number };
const SPOTS: Record<string, [Spot, Spot] | null> = {
  gc_adapter_uinput: [
    { click: 4, axis: 2 },
    { click: 5, axis: 5 },
  ],
  mayflash_gc: [
    { click: 4, axis: 3 },
    { click: 5, axis: 4 },
  ],
  switch2_usb_gc: null,
  switch2_usb_pro: null,
};
const VALUES: [Spot, Spot] = [{ value: 6 }, { value: 7 }];

type Side = "lt" | "rt";
const SIDES: readonly Side[] = ["lt", "rt"];

interface Shadow extends GamepadLike {
  axes: number[];
  buttons: { value: number; pressed: boolean }[];
  spots: [Spot, Spot] | null;
}

export class PadTriggers {
  private trigs = new Map<string, Record<Side, Trigger>>();
  private shadows: (Shadow | null)[] = [];
  private seen: (GamepadLike | null)[] = [];
  private plain: (GamepadLike | null)[] = [];

  /** A device's triggers (undefined: it has none with a travel, its buttons are on / off). */
  of(handle: string): Record<Side, Trigger> | undefined {
    return this.trigs.get(handle);
  }

  /** A pad that went away: the next one there starts afresh. */
  drop(handle: string): void {
    this.trigs.delete(handle);
  }

  private make(handle: string, gc: boolean): Record<Side, Trigger> {
    const t = { lt: new Trigger(gc), rt: new Trigger(gc) };
    this.trigs.set(handle, t);
    return t;
  }

  /** The browser's gamepads with their triggers read here: on / off buttons, the travel's axes at rest. */
  gamepads(pads: readonly (GamepadLike | null)[], now: number): readonly (GamepadLike | null)[] {
    this.seen.length = pads.length;
    for (let i = 0; i < pads.length; i++) {
      const at = pads[i];
      const p = at && (this.plain[i] = plainWired(at, this.plain[i]));
      this.seen[i] = p?.connected ? this.shadow(p, now) : null;
      if (!p?.connected && this.shadows[i]) {
        this.trigs.delete(`pad-${this.shadows[i]!.index}`);
        this.shadows[i] = null;
      }
    }
    return this.seen;
  }

  private shadow(p: GamepadLike, now: number): Shadow {
    const handle = `pad-${p.index}`;
    let s = this.shadows[p.index];
    if (!s || s.id !== p.id || s.buttons.length !== p.buttons.length) {
      const prof = profileFor(p, PROFILES);
      const spots = prof.id in SPOTS ? SPOTS[prof.id] : p.buttons.length > 7 ? VALUES : null;
      s = {
        id: p.id,
        index: p.index,
        connected: true,
        mapping: p.mapping,
        axes: [...p.axes],
        buttons: p.buttons.map(() => ({ value: 0, pressed: false })),
        spots,
      };
      this.shadows[p.index] = s;
      this.trigs.delete(handle);
      if (spots) this.make(handle, (prof.family ?? detectFamily(p.id, p.mapping)) === "gc");
    }
    for (let i = 0; i < p.axes.length; i++) s.axes[i] = p.axes[i];
    for (let i = 0; i < p.buttons.length; i++) {
      s.buttons[i].value = p.buttons[i].value;
      s.buttons[i].pressed = p.buttons[i].pressed;
    }
    if (!s.spots) return s;
    const t = this.trigs.get(handle)!;
    for (let k = 0; k < 2; k++) {
      const at = s.spots[k];
      const trig = t[SIDES[k]];
      let b: { value: number; pressed: boolean };
      if ("value" in at) {
        b = s.buttons[at.value];
        // (browsers derive `pressed` from the value: it only says something of its own when there is no value)
        trig.update(b.value, b.value < 0.02 && b.pressed, now);
      } else {
        b = s.buttons[at.click];
        const v = p.axes[at.axis];
        trig.update(v === undefined ? undefined : (v + 1) / 2, b.value > 0.5, now);
        if (v !== undefined) s.axes[at.axis] = 0;
      }
      b.pressed = trig.held;
      b.value = trig.held ? 1 : 0;
    }
    return s;
  }

  /** The same for a GameCube pad read over WebHID. */
  external(p: ExternalPad, now: number): ExternalPad {
    const t = this.trigs.get(p.handle) ?? this.make(p.handle, true);
    for (const side of SIDES) {
      const b = p.buttons[side];
      if (!b) continue;
      const v = b.analog === undefined ? undefined : (b.analog * GC_TRIGGER_SCALE) / 255;
      p.buttons[side] = { digital: t[side].update(v, !!b.digital, now) };
    }
    p.analog = [];
    return p;
  }
}

/** How hard a seat presses an action, 0..1: a trigger's travel wherever it is bound, 1 for a plain button. */
export function pull(input: InputManager<Action>, triggers: PadTriggers, seat: number, action: Action): number {
  const p = input.players[seat];
  if (!p?.held[action]) return 0;
  const d = input.getDevice(p.device);
  if (!d) return 1;
  const t = triggers.of(d.handle);
  let best = 0;
  for (const id of input.bindingsOf(d)[action]) {
    if (!d.live(id)) continue;
    const b = d.sources.get(id)?.button;
    best = Math.max(best, t && (b === "lt" || b === "rt") ? t[b].amount / 0.85 : 1);
  }
  return best > 0 ? Math.min(1, best) : 1;
}

// ── WebHID pads ──

/** The 24 button bits of a Switch 2 pad's report (0x09 / 0x0a), or -1. */
export function switch2Bits(reportId: number, v: DataView): number {
  const at = reportId ? 2 : 3;
  return v.byteLength < at + 9 ? -1 : v.getUint8(at) | (v.getUint8(at + 1) << 8) | (v.getUint8(at + 2) << 16);
}

const PRO_BITS: Record<string, number> = { rb: 4, rt: 5, lb: 12, lt: 13, home: 16, capture: 17, gr: 18, gl: 19, c: 20 };
const GC_BITS: Record<string, number> = { home: 16, capture: 17, c: 20 };

/** Puts a Switch 2 pad's buttons on the right names (the extra ones are named here: Kindling has none for them). */
export function fixSwitch2(p: ExternalPad, bits: number, gc: boolean): ExternalPad {
  for (const [b, n] of Object.entries(gc ? GC_BITS : PRO_BITS))
    p.buttons[b as PadButton] = { digital: !!(bits & (1 << n)) };
  return p;
}

const SWITCH2 = /(?:product: |^057e-)20(69|73)/i;
/** Polls a gamepad has to be pressed for while its WebHID double isn't, to count as another pad. */
const OTHER_PAD = 8;

export class SwitchPads extends ProCon2 {
  private mine: HIDDeviceLike[] = [];
  private bits: number[] = [];
  /** Per gamepad index: polls pressed without a WebHID pad pressed; at OTHER_PAD it is a pad of its own. */
  private alone: number[] = [];

  constructor(
    private triggers: PadTriggers,
    private clock: () => number,
  ) {
    super();
  }

  override async open(d: HIDDeviceLike): Promise<void> {
    if (!this.mine.includes(d)) {
      const i = this.mine.push(d) - 1;
      this.bits[i] = 0;
      d.addEventListener("inputreport", (e) => {
        const r = e as Event & { reportId: number; data: DataView };
        const b = switch2Bits(r.reportId, r.data);
        if (b >= 0) this.bits[i] = b;
      });
    }
    await super.open(d);
  }

  /** The device behind `pads[i]`: its rumble (src/app/rumbleOut.ts). */
  deviceAt(i: number): HIDDeviceLike | null {
    return this.mine[i] ?? null;
  }

  /** A Switch 2 pad was opened but sends nothing: it hasn't been woken over USB. */
  get asleep(): boolean {
    return this.mine.some((d, i) => d.opened && !this.pads[i].connected && !this.pads[i].s1);
  }

  override read(): ExternalPad[] {
    return super.read().map((p) => {
      const i = Number(p.handle.slice("hid-pro-".length)) - 1;
      const st = this.pads[i];
      if (st.s1) return p;
      fixSwitch2(p, this.bits[i], st.gc);
      return st.gc ? this.triggers.external(p, this.clock()) : p;
    });
  }

  /** The gamepad double of a pad read here; a second pad of the same kind, not paired, still plays as a gamepad. */
  override hides(pad: GamepadLike): boolean {
    const m = SWITCH2.exec(pad.id);
    if (!m || /virtual/i.test(pad.id)) return super.hides(pad);
    const gc = m[1] === "73";
    let there = false,
      pressed = false;
    this.pads.forEach((s, i) => {
      if (!s.connected || s.s1 || s.gc !== gc) return;
      there = true;
      if (this.bits[i]) pressed = true;
    });
    if (!there) {
      this.alone[pad.index] = 0;
      return false;
    }
    const n = this.alone[pad.index] ?? 0;
    if (n >= OTHER_PAD) return false;
    this.alone[pad.index] = !pressed && pad.buttons.some((b) => b.pressed) ? n + 1 : 0;
    return true;
  }
}

export class GcPads extends GcAdapter {
  constructor(
    private triggers: PadTriggers,
    private clock: () => number,
  ) {
    super();
  }

  /** The adapter itself, for its rumble (Kindling keeps it to itself). */
  get adapter(): HIDDeviceLike | null {
    return (this as unknown as { device: HIDDeviceLike | null }).device;
  }

  /** Whether the pad in a port can rumble: a wired one, with the adapter's second plug in for the power. */
  motorAt(port: number): boolean {
    const s = this.decoder.lastStatus[port] ?? 0;
    return !!(s & 0x04) && !(s & 0x20);
  }

  override read(gamepads: readonly (GamepadLike | null)[]): ExternalPad[] {
    let any = false;
    this.ports.forEach((p, i) => {
      if (p.connected) any = true;
      else this.triggers.drop(`gc-port-${i + 1}`);
    });
    if (!any) return [];
    // (Kindling skips the adapter when an OS driver has its ports, and takes an NSO GameCube pad for that by its name)
    const now = this.clock();
    return super.read(gamepads.filter((p) => p && !SWITCH2.test(p.id))).map((p) => this.triggers.external(p, now));
  }
}

// ── remaps ──

const MENU: readonly Action[] = ["up", "down", "left", "right", "ok", "back", "prev", "next"];

/** A remap changes the driving, never the menus: binding wings to B must not leave A and B both meaning back. */
export function drivingOnly(data: RemapData): RemapData {
  for (const [key, b] of Object.entries(data)) {
    for (const a of MENU) delete b[a];
    // (saved while wings and slide were two buttons: the wings' is the boost's now, the slide's does both)
    if (key.startsWith("keyboard") || b.boost || !b.wings || !b.slide) continue;
    Object.assign(b, { boost: b.wings, stunt: b.slide, wings: [], slide: [] });
  }
  return data;
}
