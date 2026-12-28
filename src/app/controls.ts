// Input (@kindling/input): the game's actions, default bindings per pad family (Rush-like on a GameCube pad: A gas,
// B brake, Z wings, R fire, L powerslide), two keyboard halves, the GameCube adapter and Switch 2 / NSO pads over
// WebHID, and the PadState -> Command mapping with a per-seat latch so a press between two ticks is never lost
// (drop, and the manual gearbox's shifts: bound buttons plus right-stick / C-stick flicks).
// Seat i drives car i; a device joins the first free seat when it presses a button. A touchscreen is one more pad
// (src/app/touch.ts: on-screen stick and buttons, seated by a tap), with its own Command rules (src/app/touchMap.ts).
import { attachDom, InputManager, type KeyboardLayout, type PadState } from "@kindling/input";
import { GcAdapter, ProCon2, ProCon2Waker, requestHidPads } from "@kindling/input/hid";
import { IDLE, type Command } from "../sim/world.ts";
import { ACTIONS, type Action } from "./actions.ts";
import { PAD_BINDINGS } from "./padBindings.ts";
import { TOUCH_HANDLE, TouchControls } from "./touch.ts";

export { ACTIONS, type Action };

const WASD = { up: ["KeyW"], down: ["KeyS"], left: ["KeyA"], right: ["KeyD"] };
const ARROWS = { up: ["ArrowUp"], down: ["ArrowDown"], left: ["ArrowLeft"], right: ["ArrowRight"] };

export const KEYBOARDS: KeyboardLayout<Action>[] = [
  {
    name: "KEYS LEFT",
    stick: WASD,
    buttons: {
      gas: ["KeyW"],
      brake: ["KeyS"],
      wings: ["Space"],
      fire: ["KeyF", "KeyJ"],
      slide: ["ShiftLeft"],
      look: ["KeyE"],
      drop: ["KeyR"],
      shiftUp: ["KeyQ"],
      shiftDown: ["KeyZ"],
      pause: ["Escape"],
      ok: ["Space", "KeyF"],
      back: ["Escape", "KeyQ"],
      prev: ["Digit1"],
      next: ["Digit2"],
      ...WASD,
    },
  },
  {
    name: "KEYS RIGHT",
    stick: ARROWS,
    buttons: {
      gas: ["ArrowUp"],
      brake: ["ArrowDown"],
      wings: ["ShiftRight"],
      fire: ["Period", "Numpad0"],
      slide: ["Slash", "ControlRight"],
      look: ["Comma"],
      drop: ["Semicolon"],
      shiftUp: ["Quote", "Numpad8"],
      shiftDown: ["KeyL", "Numpad2"],
      pause: ["Enter", "NumpadEnter"],
      ok: ["Enter", "NumpadEnter", "Period"],
      back: ["Backspace", "Delete"],
      prev: ["BracketLeft"],
      next: ["BracketRight"],
      ...ARROWS,
    },
  },
];

export const CONTROLS_HELP = [
  "XBOX PAD: RT gas · LT brake / reverse · A wings (in the air) · RB / X fire · B powerslide · Y look back · LB drop weapon",
  "GAMECUBE: A gas · B brake · Z wings · R fire · L powerslide · X look back · Y drop · stick steers, pitches and rolls with wings",
  "KEYS LEFT: W / S gas / brake · A / D steer · Space wings · F fire · Left Shift powerslide · E look back · R drop",
  "KEYS RIGHT: arrows drive · Right Shift wings · . fire · / powerslide · , look back · ; drop",
  "MANUAL GEARBOX: right stick (GameCube: C-stick) or d-pad up / down · KEYS LEFT: Q / Z · KEYS RIGHT: ' / L",
];

/** Right stick (GameCube C-stick) flicks shift a manual box: past FLICK is a press, back under REARM re-arms it. */
const FLICK = 0.7;
const REARM = 0.35;

export class Controls {
  readonly input: InputManager<Action>;
  readonly gc = new GcAdapter();
  readonly pro = new ProCon2();
  /** The touchscreen's controls (null on machines without one). */
  readonly touch = TouchControls.make();
  private touchSeen = -Infinity;
  private dropLatch = [false, false, false, false];
  private upLatch = [false, false, false, false];
  private downLatch = [false, false, false, false];
  private flick = [0, 0, 0, 0];
  /** When a key was last pressed (s, the poll's clock). */
  private keyAt = -Infinity;

  constructor() {
    new ProCon2Waker();
    this.input = new InputManager<Action>({
      actions: ACTIONS,
      seats: 4,
      bindings: PAD_BINDINGS,
      keyboards: KEYBOARDS,
      providers: [this.gc, this.pro, ...(this.touch ? [this.touch.pad] : [])],
      triggerOn: { rt: 0.15, lt: 0.15 },
      joinActions: ["ok", "pause", "gas"],
    });
    attachDom(this.input.keyboard);
    window.addEventListener("keydown", (e) => {
      this.keyAt = performance.now() / 1000;
      this.input.keyboardEnabled = true;
      if (e.code === "KeyH" && e.ctrlKey) void requestHidPads(this.gc, this.pro);
    });
  }

  /** WebHID pads (GameCube adapter, Switch 2) need a user gesture. */
  findHid(): void {
    void requestHidPads(this.gc, this.pro);
  }

  /** The seat the touchscreen holds (-1: none). */
  get touchSeat(): number {
    return this.touch ? this.input.seatOf(TOUCH_HANDLE) : -1;
  }

  /** `battle`: a battle is on and no menu over it. */
  poll(now: number, battle = false): void {
    this.input.keyboardEnabled = !battle || this.keysWanted(now);
    this.input.poll(now);
    const touch = this.touch;
    if (touch) {
      // a tap seats the touchscreen where a pad's press would; any other device in use fades its controls
      const list = this.input.deviceList();
      const there = list.some((d) => d.handle === TOUCH_HANDLE);
      if (there && touch.pad.lastTouch > this.touchSeen) {
        this.touchSeen = touch.pad.lastTouch;
        if (this.input.joining && this.touchSeat < 0) this.input.join(TOUCH_HANDLE);
      }
      for (const d of list)
        if (d.handle !== TOUCH_HANDLE && ACTIONS.some((a) => d.state.pressed[a])) touch.otherAt = now;
    }
    this.input.players.forEach((p, i) => {
      if (p.pressed.drop) this.dropLatch[i] = true;
      if (p.pressed.shiftUp) this.upLatch[i] = true;
      if (p.pressed.shiftDown) this.downLatch[i] = true;
      const y = p.family === "keyboard" ? 0 : p.cY;
      if (this.flick[i] === 0 && Math.abs(y) > FLICK) {
        this.flick[i] = Math.sign(y);
        if (y < 0) this.upLatch[i] = true;
        else this.downLatch[i] = true;
      } else if (Math.abs(y) < REARM) this.flick[i] = 0;
    });
  }

  /**
   * Whether the keyboard halves are worth reading in a battle: one is seated, was the last device used, or a key was
   * pressed in the last half minute. On pads and phones they are not, and reading them (every bound key of both, each
   * frame) is most of the poll. A key press turns them on again before the next poll, so no press is missed.
   */
  private keysWanted(now: number): boolean {
    if (now - this.keyAt < 30 || this.input.lastDevice?.startsWith("keyboard")) return true;
    for (const h of this.input.seatMap()) if (h?.startsWith("keyboard")) return true;
    return false;
  }

  /** Forget presses made while the game doesn't step (pause menus: the d-pad moves the cursor there). */
  clearLatches(): void {
    for (let i = 0; i < 4; i++) this.dropLatch[i] = this.upLatch[i] = this.downLatch[i] = false;
  }

  pad(seat: number): PadState<Action> {
    return this.input.players[seat];
  }

  /** This tick's command for a seat (consumes latched presses). */
  command(seat: number): Command {
    const p = this.input.players[seat];
    if (!p || !p.connected) return IDLE;
    const digital = p.family === "gc" || p.family === "keyboard";
    const analog = (held: boolean, travel: number) =>
      !held ? 0 : digital || travel < 0.02 ? 1 : Math.min(1, travel / 0.85);
    const drop = this.dropLatch[seat];
    const shiftUp = this.upLatch[seat];
    const shiftDown = this.downLatch[seat];
    this.dropLatch[seat] = this.upLatch[seat] = this.downLatch[seat] = false;
    const cmd: Command = {
      steer: Math.max(-1, Math.min(1, p.stickX)),
      throttle: analog(p.held.gas, p.rt),
      brake: analog(p.held.brake, p.lt),
      pitch: Math.max(-1, Math.min(1, -p.stickY)),
      handbrake: p.held.slide,
      wings: p.held.wings,
      fire: p.held.fire,
      drop,
      shiftUp,
      shiftDown,
    };
    return p.family === "touch" && this.touch
      ? this.touch.drive.apply(cmd, p.held, this.touch.opts, shiftUp || shiftDown, this.touch.body)
      : cmd;
  }
}
