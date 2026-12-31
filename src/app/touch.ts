// Touch controls (phones, tablets): @kindling/input's TouchPad as one more pad (family `touch`: a normal seat, the
// same Commands, so online lockstep sees nothing special), laid out by src/app/touchMap.ts and drawn in the HUD's
// broadcast style: flat translucent discs with a hairline ring and Big Shoulders labels, white when pressed, the main
// button ringed in the match's accent; the stick is a ring where the thumb landed and a knob under it (its rim lights
// with the gas in front and the brake behind). The context button's label and icon follow the car: SLIDE or WINGS.
// A first battle has three hints (COACH), each gone for good once its control has been used.
// One canvas over the game is both the touch surface and the drawing (redrawn only when something changed). It is
// up only while a battle is being played by touch: in the menus it steps aside and taps reach the DOM (a tap
// anywhere seats the touch player, like a pad's first press). Haptics through navigator.vibrate where there is one
// (Android; iOS Safari has none): a tick under each button press; the battle's own are src/app/rumble.ts's.
import { INK, PAPER, RED, SLAB } from "./hudKit.ts";
import { TOUCH_PARAM, safeArea, touchCapable } from "./mobile.ts";
import {
  TOUCH_BUTTON,
  TOUCH_DEFAULTS,
  TOUCH_KEYS,
  TOUCH_LABEL,
  TouchDrive,
  touchPlan,
  type CarAir,
  type Insets,
  type TouchKey,
  type TouchOpts,
  type TouchPlan,
} from "./touchMap.ts";
import { StickPad } from "./touchStick.ts";
import { TOUCH_HANDLE } from "./touchHandle.ts";

export { TOUCH_HANDLE };
/** The first battle's hints, as bits of what has been done. */
export const COACH = { drive: 1, button: 2, boost: 4, all: 7 } as const;
/** s of driving that counts as having found the stick. */
const COACH_DRIVE = 0.5;
/** CLASSIC: the letters the owner asked for, small over the label. */
const LETTER: Partial<Record<TouchKey, string>> = { gas: "A", brake: "B", wings: "X" };
/** The boost is ready. */
const BOOST = "#ff8a30";
/** A finger's hit area over a button's drawn radius. */
const HIT = 1.12;

export class TouchControls {
  readonly pad: StickPad;
  readonly el = document.createElement("canvas");
  readonly drive = new TouchDrive();
  opts: TouchOpts = { ...TOUCH_DEFAULTS };
  /** play: the controls are up and take the screen's touches; off: the menus have them. */
  mode: "play" | "off" = "off";
  /** The touch seat's car has a manual gearbox (the shift pair shows). */
  manual = false;
  /** Its boost, 0..1 (null: a battle without: no button for it). */
  charge: number | null = null;
  /** The touch seat's car (null: none, or a wreck): what the context button does depends on it. */
  body: CarAir | null = null;
  /** The hints already done (COACH); `onCoach` hears of each one as it's done. */
  coach: number = COACH.all;
  onCoach: ((done: number) => void) | null = null;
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
  private drove = 0;
  private pressed = false;
  private wasCharge = 0;

  constructor() {
    this.pad = new StickPad({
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

  /** The RUMBLE option: 0 off .. 1 full. */
  haptic = 1;

  /** A short buzz (ms, or a pattern), where the device has one. */
  buzz(ms: number | number[]): void {
    if (!this.live || !this.haptic) return;
    const k = 0.4 + 0.6 * this.haptic;
    try {
      navigator.vibrate?.(
        typeof ms === "number" ? Math.ceil(ms * k) : ms.map((x, i) => (i % 2 ? x : Math.ceil(x * k))),
      );
    } catch {
      // (not allowed before a gesture, or no motor)
    }
  }

  hush(): void {
    try {
      navigator.vibrate?.(0);
    } catch {
      // (nothing to stop)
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
      const pk = `${w}x${h}|${s.l},${s.t},${s.r},${s.b}|${o.classic}|${o.lefty}|${o.size}|${this.manual}|${this.charge !== null}`;
      if (pk !== this.planKey || !this.plan) {
        this.planKey = pk;
        if (this.pad.drive === o.classic) {
          this.pad.releaseAll();
          this.drive.reset();
          this.pad.drive = !o.classic;
        }
        const p = (this.plan = touchPlan(w, h, s, o, this.manual, this.charge !== null));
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
    if (play) this.coachStep(dt);
    this.draw(w, h);
  }

  /** What the context button does now, or null on CLASSIC. */
  private get context() {
    return this.opts.classic ? null : this.drive.context;
  }

  /** Ticks the hints off: the stick once it has driven a moment, the button once it has been used and let go. */
  private coachStep(dt: number): void {
    const boosted = this.wasCharge === 1 && (this.charge ?? 1) < 1;
    this.wasCharge = this.charge ?? 0;
    if (this.opts.classic || (this.coach & COACH.all) === COACH.all) return;
    let done = this.coach;
    if (this.pad.stickView().active && (this.opts.autoGas || this.drive.gas > 0)) this.drove += dt;
    if (this.drove > COACH_DRIVE) done |= COACH.drive;
    const used = this.drive.context.slide || this.drive.context.wings;
    if (this.pressed && !used) done |= COACH.button;
    if (boosted) done |= COACH.boost;
    this.pressed = used;
    if (done === this.coach) return;
    this.coach = done;
    this.onCoach?.(done);
  }

  private draw(w: number, h: number): void {
    const p = this.plan!;
    const sv = this.pad.stickView();
    const dpr = Math.min(2, devicePixelRatio || 1);
    const heldKey = p.buttons.map((b) => (this.held(b.key) ? 1 : 0)).join("");
    const ctx = this.context;
    const gas = ctx ? Math.round(this.drive.gas * 12) / 12 : 0,
      brake = ctx ? Math.round(this.drive.brake * 12) / 12 : 0;
    const state = ctx ? `${ctx.shows}${ctx.slide || ctx.wings}|${gas}|${brake}|${this.coach}` : "";
    const charge = this.charge === null ? 0 : Math.floor(this.charge * 40) / 40;
    const key = `${state}|${charge}|${this.planKey}|${heldKey}|${sv.active}|${Math.round(sv.cx)},${Math.round(sv.cy)},${Math.round(sv.x)},${Math.round(sv.y)}|${this.fade.toFixed(2)}|${this.opts.opacity}|${this.opts.autoGas}|${this.drive.carry}|${this.accent}|${this.fontsAt}|${dpr}`;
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
    // lock marks left and right; the driving stick's gas in front and brake behind, their rims lit by how much is on
    const mark = (dx: number, dy: number, colour: string) => {
      const x = cx + dx * (R - hair * 2),
        y = cy + dy * (R - hair * 2);
      const k = hair * 4;
      g.fillStyle = colour;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x - dx * k - dy * k * 0.75, y - dy * k - dx * k * 0.75);
      g.lineTo(x - dx * k + dy * k * 0.75, y - dy * k + dx * k * 0.75);
      g.closePath();
      g.fill();
    };
    mark(-1, 0, PAPER);
    mark(1, 0, PAPER);
    if (ctx) {
      mark(0, -1, this.accent);
      mark(0, 1, RED);
      const rim = (at: number, v: number, colour: string) => {
        if (v <= 0) return;
        g.strokeStyle = colour;
        g.lineWidth = hair * 2.5;
        g.beginPath();
        g.arc(cx, cy, R, at - v * 0.9, at + v * 0.9);
        g.stroke();
      };
      rim(-Math.PI / 2, gas, this.accent);
      rim(Math.PI / 2, brake, RED);
    }
    g.beginPath();
    g.arc(sv.active ? sv.x : cx, sv.active ? sv.y : cy, R * 0.42, 0, Math.PI * 2);
    g.fillStyle = sv.active ? PAPER : "rgba(242,239,232,0.55)";
    g.fill();
    for (const b of p.buttons) {
      const on = this.held(b.key);
      // AUTO-GAS: the gas is on by itself (the button shows it); a carried gas stays lit too
      const does = ctx && b.key === "slide" ? ctx : null;
      const main = b.key === (ctx ? "fire" : "gas");
      const lit = does
        ? does.slide || does.wings
        : on || (b.key === "gas" && (this.drive.carry || (this.opts.autoGas && !this.held("brake"))));
      g.globalAlpha = lit ? Math.min(1, base + 0.4) : base;
      g.beginPath();
      g.arc(b.x, b.y, b.r, 0, Math.PI * 2);
      g.fillStyle = lit ? PAPER : "rgba(10,11,15,0.62)";
      g.fill();
      g.lineWidth = main ? hair * 2 : hair;
      g.strokeStyle = main || on || lit ? this.accent : b.key === "brake" ? "#ff3b2f" : PAPER;
      g.stroke();
      if (b.key === "boost") {
        // its rim fills as it charges
        g.strokeStyle = charge < 1 ? PAPER : BOOST;
        g.globalAlpha = Math.min(1, base + (charge < 1 ? 0.1 : 0.4));
        g.lineWidth = hair * 2.4;
        g.beginPath();
        g.arc(b.x, b.y, b.r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * charge);
        g.stroke();
      }
      g.fillStyle = lit ? INK : PAPER;
      g.textAlign = "center";
      g.textBaseline = "middle";
      const label = b.key === "gas" && this.opts.autoGas ? "AUTO" : TOUCH_LABEL[does ? does.shows : b.key];
      const letter = ctx ? undefined : LETTER[b.key];
      const px = b.small ? b.r * 0.62 : b.r * (label.length > 4 ? 0.5 : 0.62);
      g.font = `900 ${px}px HudBS, "Big Shoulders Display", sans-serif`;
      g.fillText(label, b.x, b.y + (letter ? b.r * 0.14 : does ? b.r * 0.3 : 0) + px * 0.04);
      if (does) this.icon(does.shows, b.x, b.y - b.r * 0.3, b.r, lit ? INK : PAPER);
      if (letter) {
        g.font = `700 ${b.r * 0.26}px HudJB, "JetBrains Mono", monospace`;
        g.globalAlpha *= 0.8;
        g.fillText(letter, b.x, b.y - b.r * 0.42);
      }
    }
    if (ctx) this.hints(p, hair);
    g.globalAlpha = 1;
  }

  /** The context button's picture: a pair of skid marks, or a pair of swept wings. */
  private icon(what: "slide" | "wings", x: number, y: number, r: number, colour: string): void {
    const g = this.g;
    g.fillStyle = g.strokeStyle = colour;
    if (what === "wings") {
      for (const d of [-1, 1]) {
        g.beginPath();
        g.moveTo(x + d * r * 0.08, y - r * 0.16);
        g.lineTo(x + d * r * 0.62, y + r * 0.06);
        g.lineTo(x + d * r * 0.56, y + r * 0.2);
        g.lineTo(x + d * r * 0.08, y + r * 0.12);
        g.closePath();
        g.fill();
      }
      return;
    }
    g.lineWidth = r * 0.11;
    for (const d of [-0.16, 0.16]) {
      g.beginPath();
      g.moveTo(x + (d - 0.3) * r, y + r * 0.22);
      g.bezierCurveTo(x + (d - 0.25) * r, y - r * 0.1, x + (d + 0.2) * r, y + r * 0.1, x + (d + 0.3) * r, y - r * 0.24);
      g.stroke();
    }
  }

  /** The first battle's hints: over the stick's rest, under the context button and, after that one, beside BOOST. */
  private hints(p: TouchPlan, hair: number): void {
    const g = this.g;
    const px = Math.max(12, Math.min(15, p.unit * 2.6));
    const pad = px * 0.7;
    const card = (lines: string[], x: number, y: number, align: "center" | "left" | "right") => {
      g.font = `800 ${px}px HudAR, "Archivo", sans-serif`;
      const w = Math.max(...lines.map((l) => g.measureText(l).width)) + pad * 2;
      const h = lines.length * px * 1.3 + pad;
      const x0 = align === "center" ? x - w / 2 : align === "right" ? x - w : x;
      g.globalAlpha = this.fade;
      g.fillStyle = SLAB;
      g.fillRect(x0, y, w, h);
      g.fillStyle = this.accent;
      g.fillRect(x0, y, hair * 2, h);
      g.fillStyle = PAPER;
      g.textAlign = "left";
      g.textBaseline = "middle";
      lines.forEach((l, i) => g.fillText(l, x0 + pad, y + pad / 2 + px * 1.3 * (i + 0.5)));
      return h;
    };
    const two = px * 2.6 + pad;
    if (!(this.coach & COACH.drive)) {
      const auto = this.opts.autoGas;
      const { zone, cx, cy, radius } = p.stick;
      card(
        auto
          ? ["The car drives by itself", "Pull back to brake"]
          : ["Push the stick forward to drive", "Pull back to brake"],
        Math.max(zone.x + px * 9.5, Math.min(zone.x + zone.w - px * 9.5, cx)),
        Math.max(zone.y, cy - radius - two - 8),
        "center",
      );
    }
    const go = p.buttons.find((k) => k.key === "boost");
    if (go && this.coach & COACH.button && !(this.coach & COACH.boost)) {
      const lefty = this.opts.lefty;
      card(
        ["Boost: one short kick", "Its rim fills up again"],
        lefty ? go.x + go.r + 8 : go.x - go.r - 8,
        go.y + go.r - two,
        lefty ? "left" : "right",
      );
    }
    const b = p.buttons.find((k) => k.key === "slide");
    const f = p.buttons.find((k) => k.key === "fire");
    if (b && f && !(this.coach & COACH.button)) {
      const lefty = this.opts.lefty;
      const y = Math.min(b.y + b.r + 10, f.y + f.r + 12 - two);
      const by = go ?? f;
      const near = by.x + (lefty ? by.r : -by.r);
      card(
        ["This button slides on the ground", "and opens your wings in the air"],
        lefty ? near + 8 : near - 8,
        y,
        lefty ? "left" : "right",
      );
      g.fillStyle = this.accent;
      g.beginPath();
      g.moveTo(b.x, b.y + b.r + 2);
      g.lineTo(b.x - 7, y + 1);
      g.lineTo(b.x + 7, y + 1);
      g.closePath();
      g.fill();
    }
  }
}
