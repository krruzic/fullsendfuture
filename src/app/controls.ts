// Input (@kindling/input): the game's actions, default bindings per pad family (src/app/padBindings.ts: the same
// positions on every pad), two keyboard halves, the GameCube adapter and Switch 2 / NSO pads over
// WebHID (src/app/pads.ts: their layouts and every pad's triggers; src/app/pairing.ts: P pairs one), and the PadState -> Command mapping with a per-seat latch so a press between two ticks is never lost
// (drop, and the manual gearbox's shifts: bound buttons plus right-stick / C-stick flicks).
// Seat i drives car i; a device joins the first free seat when it presses a button. A touchscreen is one more pad
// (src/app/touch.ts: on-screen stick and buttons, seated by a tap), with its own Command rules (src/app/touchMap.ts).
import { attachDom, InputManager, type KeyboardLayout, type PadState, type RemapData } from "@kindling/input";
import { ProCon2Waker } from "@kindling/input/hid";
import { IDLE, type Command } from "../sim/world.ts";
import { ACTIONS, type Action } from "./actions.ts";
import { PAD_BINDINGS } from "./padBindings.ts";
import { drivingOnly, GcPads, PadTriggers, PROFILES, pull, SwitchPads } from "./pads.ts";
import { Pairing } from "./pairing.ts";
import { Rumble } from "./rumble.ts";
import { TOUCH_HANDLE, TouchControls } from "./touch.ts";
import { Context, type CarAir } from "./touchMap.ts";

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
      boost: ["KeyC"],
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
      boost: ["KeyM"],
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
  "XBOX PAD: RT gas · LT brake / reverse · X / RB fire · B slide, wings in the air · A boost · Y look back · LB drop weapon",
  "SWITCH PRO, PRO 2: ZR gas · ZL brake / reverse · Y / R fire · A slide, wings in the air · B boost · X look back · L drop weapon",
  "GAMECUBE: R gas · L brake / reverse · B fire · X slide, wings in the air · A boost · Y look back · Z drop weapon",
  "KEYS LEFT: W / S gas / brake · A / D steer · Space wings · F fire · Left Shift powerslide · C boost · E look back · R drop",
  "KEYS RIGHT: arrows drive · Right Shift wings · . fire · / powerslide · M boost · , look back · ; drop",
  "PAIR A PAD: P in the menus (Switch 2 Pro, NSO GameCube, the GameCube adapter)",
  "MANUAL GEARBOX: right stick (GameCube: C-stick) or d-pad up / down · KEYS LEFT: Q / Z · KEYS RIGHT: ' / L",
];

/** Right stick (GameCube C-stick) flicks shift a manual box: past FLICK is a press, back under REARM re-arms it. */
const FLICK = 0.7;
const REARM = 0.35;

/** Remaps, by controller (localStorage). */
const REMAPS_KEY = "rushbattle.pads.v1";

function loadRemaps(): RemapData {
  try {
    return drivingOnly(JSON.parse(localStorage.getItem(REMAPS_KEY) ?? "{}") as RemapData);
  } catch {
    return {};
  }
}

function saveRemaps(data: RemapData): void {
  drivingOnly(data);
  try {
    localStorage.setItem(REMAPS_KEY, JSON.stringify(data));
  } catch {
    // private mode / full storage: they last until the page closes
  }
}

export class Controls {
  readonly input: InputManager<Action>;
  private now = 0;
  readonly triggers = new PadTriggers();
  readonly gc = new GcPads(this.triggers, () => this.now);
  readonly pro = new SwitchPads(this.triggers, () => this.now);
  readonly pairing: Pairing;
  /** The touchscreen's controls (null on machines without one). */
  readonly touch = TouchControls.make();
  /** The browser's gamepads at the last poll. */
  private raw: readonly (Gamepad | null)[] = [];
  readonly rumble = new Rumble({ gamepads: () => this.raw, gc: this.gc, pro: this.pro, touch: this.touch });
  private touchSeen = -Infinity;
  private dropLatch = [false, false, false, false];
  private upLatch = [false, false, false, false];
  private downLatch = [false, false, false, false];
  private boostLatch = [false, false, false, false];
  /** The battle has the BOOST rule. */
  boost = false;
  /** The car each seat drives, now (null: none, or a wreck): what the wings / slide button does goes by it. */
  readonly bodies: (CarAir | null)[] = [null, null, null, null];
  private contexts = [0, 1, 2, 3].map(() => new Context());
  private flick = [0, 0, 0, 0];
  /** When a key was last pressed (s, the poll's clock). */
  private keyAt = -Infinity;

  constructor() {
    const waker = new ProCon2Waker();
    this.input = new InputManager<Action>({
      actions: ACTIONS,
      seats: 4,
      bindings: PAD_BINDINGS,
      keyboards: KEYBOARDS,
      providers: [this.gc, this.pro, ...(this.touch ? [this.touch.pad] : [])],
      profiles: PROFILES,
      gamepads: () => this.triggers.gamepads((this.raw = navigator.getGamepads?.() ?? []), this.now),
      remaps: { load: loadRemaps, save: saveRemaps },
      joinActions: ["ok", "pause", "gas"],
    });
    this.pairing = new Pairing({ input: this.input, gc: this.gc, pro: this.pro, waker });
    attachDom(this.input.keyboard);
    window.addEventListener("keydown", () => {
      this.keyAt = performance.now() / 1000;
      this.input.keyboardEnabled = true;
    });
  }

  /** The seat the touchscreen holds (-1: none). */
  get touchSeat(): number {
    return this.touch ? this.input.seatOf(TOUCH_HANDLE) : -1;
  }

  /** `battle`: a battle is on and no menu or scene over it. */
  poll(now: number, battle = false): void {
    this.now = now;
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
      // (the press that closes a menu or skips a scene is not a boost: the menus confirm on the same button)
      if (p.pressed.boost && battle && this.boost) this.boostLatch[i] = true;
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
    for (let i = 0; i < 4; i++) {
      this.dropLatch[i] = this.upLatch[i] = this.downLatch[i] = this.boostLatch[i] = false;
    }
  }

  pad(seat: number): PadState<Action> {
    return this.input.players[seat];
  }

  /** This tick's command for a seat (consumes latched presses). */
  command(seat: number): Command {
    const p = this.input.players[seat];
    if (!p || !p.connected) return IDLE;
    const drop = this.dropLatch[seat];
    const shiftUp = this.upLatch[seat];
    const shiftDown = this.downLatch[seat];
    const boost = this.boostLatch[seat];
    this.dropLatch[seat] = this.upLatch[seat] = this.downLatch[seat] = this.boostLatch[seat] = false;
    const both = this.contexts[seat];
    both.step(p.held.stunt, p.held.fire, this.bodies[seat]);
    const cmd: Command = {
      steer: Math.max(-1, Math.min(1, p.stickX)),
      throttle: pull(this.input, this.triggers, seat, "gas"),
      brake: pull(this.input, this.triggers, seat, "brake"),
      pitch: Math.max(-1, Math.min(1, -p.stickY)),
      handbrake: p.held.slide || both.slide,
      wings: p.held.wings || both.wings,
      fire: p.held.fire,
      drop,
      shiftUp,
      shiftDown,
      boost,
    };
    return p.family === "touch" && this.touch
      ? this.touch.drive.apply(cmd, p.held, this.touch.opts, shiftUp || shiftDown, this.touch.body)
      : cmd;
  }
}
