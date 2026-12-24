// Touch controls (phones, tablets): @kindling/input's TouchPad as one more pad (family `touch`: a normal seat, the
// same Commands, so online lockstep sees nothing special), laid out by src/app/touchMap.ts and drawn in the HUD's
// broadcast style: flat translucent discs with a hairline ring and Big Shoulders labels, white when pressed, GAS
// ringed in the match's accent; the stick is a ring where the thumb landed and a knob under it.
// One canvas over the game is both the touch surface and the drawing (redrawn only when something changed). It is
// up only while a battle is being played by touch: in the menus it steps aside and taps reach the DOM (a tap
// anywhere seats the touch player, like a pad's first press). Haptics through navigator.vibrate where there is one
// (Android; iOS Safari has none): a tick under each button press, pulses on hits, crashes and kills.
import { TouchPad } from "@kindling/input";
import { INK, PAPER } from "./hudKit.ts";
import { TOUCH_PARAM, safeArea, touchCapable } from "./mobile.ts";
import {
  TOUCH_BUTTON,
  TOUCH_DEFAULTS,
  TOUCH_KEYS,
  TOUCH_LABEL,
  TouchDrive,
  touchPlan,
  type Insets,
  type TouchKey,
  type TouchOpts,
  type TouchPlan,
} from "./touchMap.ts";

export const TOUCH_HANDLE = "touch-1";
/** The letters the owner asked for, small over the label. */
const LETTER: Partial<Record<TouchKey, string>> = { gas: "A", brake: "B", wings: "X" };
/** A finger's hit area over a button's drawn radius. */
const HIT = 1.12;

export class TouchControls {
  readonly pad: TouchPad;
  readonly el = document.createElement("canvas");
  readonly drive = new TouchDrive();
  opts: TouchOpts = { ...TOUCH_DEFAULTS };
  /** play: the controls are up and take the screen's touches; off: the menus have them. */
  mode: "play" | "off" = "off";
  /** The touch seat's car has a manual gearbox (the shift pair shows). */
  manual = false;
  /** The match's accent (GAS's ring, pressed rings). */
  accent = "#ff5b14";
  /** When a pad or the keyboard was last used (s): the controls fade out while touch isn't the input in hand. */
  otherAt = -Infinity;
  /** Touch is the input in hand before anything was touched (a phone's first screen says TAP). */
  assume = false;
  plan: TouchPlan | null = null;
  safe: Insets = { l: 0, t: 0, r: 0, b: 0 };
  private g = this.el.getContext("2d")!;
  private key = "";
  private planKey = "";
  private fade = 0;
  private wasHeld = new Set<TouchKey>();
  private fontsAt = 0;

  constructor() {
    this.pad = new TouchPad({
      handle: TOUCH_HANDLE,
      name: "TOUCH",
      mouse: TOUCH_PARAM,
      buttons: TOUCH_KEYS.map((k) => TOUCH_BUTTON[k]),
    });
    this.el.id = "touch";
    this.el.style.cssText = "position:fixed;inset:0;width:100%;height:100%;z-index:25;display:none";
    document.body.appendChild(this.el);
    this.pad.attach(this.el);
    // in the menus: any tap wakes the touch pad (it only exists as a device once touched) and counts as its input
    window.addEventListener(
      "pointerdown",
      (e) => {
        if (this.mode === "play" || (e.pointerType === "mouse" && !TOUCH_PARAM)) return;
        this.pad.down(-7, -1, -1);
        this.pad.up(-7);
      },
      true,
    );
    void document.fonts?.ready.then(() => (this.fontsAt = performance.now()));
  }

  static make(): TouchControls | null {
    return touchCapable() && typeof document !== "undefined" ? new TouchControls() : null;
  }

  /** Touch is the input in hand. */
  get live(): boolean {
    return this.pad.lastTouch > this.otherAt || (this.assume && this.otherAt === -Infinity);
  }

  held(k: TouchKey): boolean {
    return this.pad.held(TOUCH_BUTTON[k]);
  }

  /** A short buzz (ms, or a pattern), where the device has one. */
  buzz(ms: number | number[]): void {
    if (!this.live) return;
    try {
      navigator.vibrate?.(ms);
    } catch {
      // (not allowed before a gesture, or no motor)
    }
  }

  /** Lays out for the window and redraws when anything changed (every frame; cheap when idle). */
  update(dt: number): void {
    const play = this.mode === "play";
    this.pad.drainTaps();
    const w = window.innerWidth,
      h = window.innerHeight;
    const o = this.opts;
    if (play) {
      const s = (this.safe = safeArea());
      const pk = `${w}x${h}|${s.l},${s.t},${s.r},${s.b}|${o.lefty}|${o.size}|${this.manual}`;
      if (pk !== this.planKey || !this.plan) {
        this.planKey = pk;
        const p = (this.plan = touchPlan(w, h, s, o, this.manual));
        this.pad.setLayout({
          stick: { ...p.stick, mode: "floating", deadzone: 0.1 },
          buttons: p.buttons.map((b) => ({ id: TOUCH_BUTTON[b.key], x: b.x, y: b.y, r: b.r * (b.small ? 1.3 : HIT) })),
        });
      }
    } else if (this.planKey) {
      this.planKey = "";
      this.pad.setLayout({ stick: null, buttons: [] });
      this.pad.releaseAll();
      this.drive.reset();
      this.wasHeld.clear();
    }
    const want = play && this.live ? 1 : 0;
    this.fade += Math.sign(want - this.fade) * Math.min(Math.abs(want - this.fade), dt * 5);
    const show = play || this.fade > 0.01;
    if ((this.el.style.display !== "none") !== show) this.el.style.display = show ? "block" : "none";
    this.el.style.pointerEvents = play ? "auto" : "none";
    if (!show || !this.plan) return;
    // a tick under the thumb when a button goes down
    for (const b of this.plan.buttons) {
      const on = this.held(b.key);
      if (on && !this.wasHeld.has(b.key)) {
        this.wasHeld.add(b.key);
        this.buzz(b.small ? 6 : 9);
      } else if (!on) this.wasHeld.delete(b.key);
    }
    this.draw(w, h);
  }

  private draw(w: number, h: number): void {
    const p = this.plan!;
    const sv = this.pad.stickView();
    const dpr = Math.min(2, devicePixelRatio || 1);
    const heldKey = p.buttons.map((b) => (this.held(b.key) ? 1 : 0)).join("");
    const key = `${this.planKey}|${heldKey}|${sv.active}|${Math.round(sv.cx)},${Math.round(sv.cy)},${Math.round(sv.x)},${Math.round(sv.y)}|${this.fade.toFixed(2)}|${this.opts.opacity}|${this.opts.autoGas}|${this.drive.carry}|${this.accent}|${this.fontsAt}|${dpr}`;
    if (key === this.key) return;
    this.key = key;
    const c = this.el;
    const W = Math.round(w * dpr),
      H = Math.round(h * dpr);
    if (c.width !== W || c.height !== H) {
      c.width = W;
      c.height = H;
    }
    const g = this.g;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);
    const base = this.opts.opacity * this.fade;
    const hair = Math.max(1.5, p.unit * 0.3);
    // the stick: a ring at rest (or where the thumb landed), the knob under the thumb
    const cx = sv.active ? sv.cx : p.stick.cx,
      cy = sv.active ? sv.cy : p.stick.cy,
      R = p.stick.radius;
    g.globalAlpha = sv.active ? Math.min(1, base + 0.2) : base * 0.8;
    g.fillStyle = "rgba(10,11,15,0.45)";
    g.beginPath();
    g.arc(cx, cy, R, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = PAPER;
    g.lineWidth = hair;
    g.stroke();
    // lock marks left and right
    g.fillStyle = PAPER;
    for (const d of [-1, 1]) {
      g.beginPath();
      g.moveTo(cx + d * (R - hair * 2), cy);
      g.lineTo(cx + d * (R - hair * 6), cy - hair * 3);
      g.lineTo(cx + d * (R - hair * 6), cy + hair * 3);
      g.closePath();
      g.fill();
    }
    g.beginPath();
    g.arc(sv.active ? sv.x : cx, sv.active ? sv.y : cy, R * 0.42, 0, Math.PI * 2);
    g.fillStyle = sv.active ? PAPER : "rgba(242,239,232,0.55)";
    g.fill();
    for (const b of p.buttons) {
      const on = this.held(b.key);
      // AUTO-GAS: the gas is on by itself (the button shows it); a carried gas stays lit too
      const lit = on || (b.key === "gas" && (this.drive.carry || (this.opts.autoGas && !this.held("brake"))));
      g.globalAlpha = lit ? Math.min(1, base + 0.4) : base;
      g.beginPath();
      g.arc(b.x, b.y, b.r, 0, Math.PI * 2);
      g.fillStyle = lit ? PAPER : "rgba(10,11,15,0.62)";
      g.fill();
      g.lineWidth = b.key === "gas" ? hair * 2 : hair;
      g.strokeStyle = b.key === "gas" || lit ? this.accent : b.key === "brake" ? "#ff3b2f" : PAPER;
      g.stroke();
      g.fillStyle = lit ? INK : PAPER;
      g.textAlign = "center";
      g.textBaseline = "middle";
      const label = b.key === "gas" && this.opts.autoGas ? "AUTO" : TOUCH_LABEL[b.key];
      const letter = LETTER[b.key];
      const px = b.small ? b.r * 0.62 : b.r * (label.length > 4 ? 0.5 : 0.62);
      g.font = `900 ${px}px HudBS, "Big Shoulders Display", sans-serif`;
      g.fillText(label, b.x, b.y + (letter ? b.r * 0.14 : 0) + px * 0.04);
      if (letter) {
        g.font = `700 ${b.r * 0.26}px HudJB, "JetBrains Mono", monospace`;
        g.globalAlpha *= 0.8;
        g.fillText(letter, b.x, b.y - b.r * 0.42);
      }
    }
    g.globalAlpha = 1;
  }
}
