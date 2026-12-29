// PHOTO MODE's screen, over a frozen battle (the pause menu's row; what it does: src/app/photo.ts). The picture fills the
// screen; at the right a narrow panel of settings, at the foot what every button does with the glyphs of the controller
// in hand, both put away by one button. Only the player who paused drives it, with a pad (sticks, triggers, bumpers; the
// d-pad has the panel), with keys and mouse, or by touch (drag, pinch, two fingers; big buttons). The camera's buttons go
// by position on the pad, not by the driving bindings, so a remap does not move them; confirm and back are the menus' own.
import "../photo.css";
import type { FrontEnd } from "../frontend.ts";
import { buttonFace, type PadButton } from "@kindling/input";
import { PhotoMode, STOPS, type Look, type Print } from "../../app/photo.ts";
import { FOV } from "../../app/photoCam.ts";
import { FILMS } from "../../view/develop.ts";
import { clockOf, partOf } from "../../view/day/plan.ts";
import { glyphEl, h } from "../dom.ts";
import type { Nav } from "../screen.ts";
import { ARENA_INFO, BRIGHTNESS } from "../setup.ts";
import { uiSound } from "../sfx.ts";

interface Row {
  label: string;
  value: () => string;
  change: (dx: number) => void;
  /** Starts a group. */
  head?: string;
}

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
/** Metres and radians a second at full stick. */
const MOVE = 9,
  TURN = 1.9,
  ROLL = 0.9;
/** Keys that are the camera's (the page must not scroll, tab or type with them). */
const MINE =
  /^(Key[WASDQEZCFHNMR]|Arrow(Up|Down|Left|Right)|Space|Enter|NumpadEnter|Tab|Escape|Backspace|Shift(Left|Right))$/;
const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

export class PhotoScreen {
  readonly el = h("div", "photo");
  readonly mode: PhotoMode;
  private overlay = document.createElement("canvas");
  private catcher = h("div", "ph-catch");
  private ui = h("div", "ph-ui");
  private list = h("div", "ph-rows");
  private hints = h("div", "ph-hints");
  private status = h("div", "ph-status");
  private dot = h("div", "ph-dot");
  private flash = h("div", "ph-flash");
  private card = h("div", "ph-card");
  private rows: Row[];
  private index = 0;
  private hintKey = "";
  private down = new Set<string>();
  private queue: string[] = [];
  private was = new Map<string, boolean>();
  private repeat = { key: "", t: 0 };
  /** The velocity eased, and what the pointers asked for since the last frame. */
  private v = { x: 0, y: 0, z: 0 };
  private drag = { yaw: 0, pitch: 0, right: 0, up: 0, ahead: 0 };
  private fingers = new Map<number, { x: number; y: number; x0: number; y0: number; t: number; b: number }>();
  private pinched = false;
  private first = true;
  private stop = new AbortController();
  private urls: string[] = [];
  private taken = 0;

  constructor(
    private fe: FrontEnd,
    readonly seat: number,
    online: boolean,
    private leave: () => void,
  ) {
    const g = fe.game;
    const car = g.viewCars.find((c) => g.padOf(c) === seat) ?? g.viewCars[0] ?? 0;
    const name = (i: number) => (i < g.humans ? g.hud.names[i] || `P${i + 1}` : `CPU ${i - g.humans + 1}`);
    this.mode = new PhotoMode(g, car, {
      online,
      phone: fe.phone || fe.save.settings.quality === "mobile",
      brightness: fe.save.settings.brightness * BRIGHTNESS.stops,
      names: name,
      arena: { name: ARENA_INFO[fe.playing]?.name ?? "", accent: fe.arenaAccent(fe.playing) },
      overlay: this.overlay,
    });
    this.rows = this.makeRows(name);
    this.overlay.className = "ph-over";
    const btn = (cls: string, text: string, f: () => void) => {
      const b = h("div", `ph-b ${cls}`, h("b", "", text));
      b.addEventListener("click", () => this.guard(f));
      return b;
    };
    this.ui.append(
      h(
        "div",
        "ph-bug",
        h("b", "", "FSF"),
        h("span", "", "Photo mode"),
        online ? h("em", "", "The match is still running · this is a still of it") : null,
      ),
      h("div", "ph-panel", this.list),
      this.hints,
      btn("back", "‹ Back", () => this.exit()),
      btn("shut", "", () => void this.shoot()),
      btn("set", "Settings", () => this.el.classList.toggle("panel")),
      btn("car", "Next car", () => this.mode.target(1)),
      btn("hide", "Hide", () => this.hide()),
    );
    this.el.append(this.catcher, this.overlay, this.dot, this.ui, this.status, this.card, this.flash);
    this.el.style.setProperty("--acc", fe.arenaAccent(fe.playing));
    this.el.classList.toggle("online", online);
    this.build();
    this.listen();
    fe.stage.append(this.el);
    void this.el.offsetWidth;
    this.el.classList.add("in");
  }

  // ── the panel ──

  private makeRows(name: (i: number) => string): Row[] {
    const M = this.mode,
      L = () => M.look;
    const onoff = (k: "spin" | "beams" | "me", label: string, on = "SHOWN", off = "HIDDEN"): Row => ({
      label,
      value: () => (L()[k] ? on : off),
      change: () => (L()[k] = !L()[k]),
    });
    const pick = <K extends "over" | "frame">(k: K, label: string, of: [Look[K], string][]): Row => ({
      label,
      value: () => of.find(([id]) => id === L()[k])![1],
      change: (dx) => {
        const i = of.findIndex(([id]) => id === L()[k]);
        L()[k] = of[(i + dx + of.length) % of.length][0];
      },
    });
    const rows: Row[] = [
      {
        head: "Camera",
        label: "Camera",
        value: () => (M.cam.round === null ? "FREE" : "ROUND A CAR"),
        change: () => (M.cam.round === null ? M.target(1) : M.cam.orbit(null)),
      },
      {
        label: "Car",
        value: () => (M.cam.round === null ? "NONE" : name(M.cam.round)),
        change: (dx) => M.target(dx),
      },
      {
        label: "Zoom",
        value: () => `${Math.round(12 / Math.tan((M.cam.fov * Math.PI) / 360))} MM`,
        change: (dx) => (M.cam.fov = clamp(M.cam.fov * (dx > 0 ? 0.95 : 1 / 0.95), FOV.min, FOV.max)),
      },
      {
        label: "Tilt",
        value: () => `${Math.round((M.cam.roll * 180) / Math.PI)}°`,
        change: (dx) => M.fly({ right: 0, up: 0, ahead: 0, yaw: 0, pitch: 0, roll: (-dx * Math.PI) / 180 }),
      },
      {
        head: "Lens",
        label: "Depth of field",
        value: () => STOPS[L().stop][0],
        change: (dx) => (L().stop = clamp(L().stop + dx, 0, STOPS.length - 1)),
      },
      {
        label: "Focus",
        value: () => (L().focus === null ? "ON THE CAR" : `${L().focus!.toFixed(1)} M`),
        change: (dx) => {
          const f = M.focus * (dx > 0 ? 1.06 : 1 / 1.06);
          L().focus = f < 0.6 ? null : Math.min(300, f);
        },
      },
      {
        label: "Exposure",
        value: () => (L().ev ? `${L().ev > 0 ? "+" : ""}${L().ev.toFixed(1)}` : "0"),
        change: (dx) => (L().ev = clamp(Math.round((L().ev + dx * 0.2) * 10) / 10, -3, 3)),
      },
      {
        head: "Film",
        label: "Look",
        value: () => FILMS[L().film].name,
        change: (dx) => (L().film = (L().film + dx + FILMS.length) % FILMS.length),
      },
      {
        label: "Vignette",
        value: () => (L().vignette ? `${Math.round(L().vignette * 100)}%` : "OFF"),
        change: (dx) => (L().vignette = clamp(Math.round((L().vignette + dx * 0.1) * 10) / 10, 0, 1)),
      },
    ];
    if (M.hasHours)
      rows.push({
        label: "Time of day",
        value: () => `${partOf(M.hourNow).toUpperCase()} ${clockOf(M.hourNow)}`,
        change: (dx) => M.setHour(Math.round(M.hourNow * 4 + dx) / 4),
      });
    rows.push(
      onoff("spin", "Wheel blur", "ON", "OFF"),
      {
        ...pick("over", "Overlay", [
          ["off", "OFF"],
          ["tags", "NAME TAGS"],
          ["hud", "FULL HUD"],
        ]),
        head: "In the picture",
      },
      pick("frame", "Frame", [
        ["off", "OFF"],
        ["live", "FSF LIVE"],
        ["logo", "LOGO"],
      ]),
      onoff("beams", "Pickup beams"),
      onoff("me", "My car"),
    );
    if (M.canStep)
      rows.push({
        head: "The moment",
        label: "Step on",
        value: () => (M.ahead ? `+${M.ahead.toFixed(2)} S` : "AT THE PAUSE"),
        change: (dx) => (dx > 0 ? M.step(1) : M.rewind()),
      });
    rows.push({ label: "Reset all", value: () => "", change: () => (M.rewind(), M.reset()) });
    return rows;
  }

  private build(): void {
    this.list.replaceChildren(
      ...this.rows.flatMap((r, i) => {
        const el = h("div", "ph-r", h("span", "ph-l", r.label), h("span", "ph-v"));
        el.addEventListener("click", (e) => {
          const b = el.getBoundingClientRect();
          this.index = i;
          this.guard(() => this.change(e.clientX < b.left + b.width * 0.72 && r.value() ? -1 : 1));
        });
        return r.head ? [h("div", "ph-h", r.head), el] : [el];
      }),
    );
  }

  private change(dx: number): void {
    this.rows[this.index].change(dx);
    uiSound("change");
  }

  private guard(f: () => void): void {
    if (!this.mode.busy) f();
  }

  private draw(): void {
    [...this.list.querySelectorAll(".ph-r")].forEach((el, i) => {
      el.classList.toggle("sel", i === this.index);
      const v = el.lastElementChild!,
        t = this.rows[i].value();
      if (v.textContent !== t) v.textContent = t;
    });
    const busy = this.mode.busy;
    this.el.classList.toggle("busy", busy);
    const t = busy ? `Developing ${Math.round(this.mode.progress * 100)}%` : "";
    if (this.status.textContent !== t) this.status.textContent = t;
  }

  // ── keys, mouse, fingers ──

  private listen(): void {
    const on = { signal: this.stop.signal } as const;
    addEventListener(
      "keydown",
      (e) => {
        if (e.ctrlKey || e.metaKey || e.altKey || !MINE.test(e.code) || !this.keysMine) return;
        e.preventDefault();
        if (!e.repeat) this.queue.push(e.code);
        this.down.add(e.code);
      },
      on,
    );
    addEventListener("keyup", (e) => this.down.delete(e.code), on);
    addEventListener("blur", () => this.down.clear(), on);
    // (the menus' swipes are not for here)
    for (const k of ["pointerdown", "pointerup"] as const) this.el.addEventListener(k, (e) => e.stopPropagation(), on);
    const c = this.catcher;
    c.addEventListener("contextmenu", (e) => e.preventDefault(), on);
    c.addEventListener("pointerdown", (e) => {
      c.setPointerCapture(e.pointerId);
      if (!this.fingers.size) this.pinched = false;
      const at = { x: e.clientX, y: e.clientY };
      this.fingers.set(e.pointerId, { ...at, x0: at.x, y0: at.y, t: performance.now(), b: e.button });
      if (this.fingers.size > 1) this.pinched = true;
    });
    c.addEventListener("pointermove", (e) => this.move(e));
    const up = (e: PointerEvent) => {
      const f = this.fingers.get(e.pointerId);
      this.fingers.delete(e.pointerId);
      if (!f || e.type !== "pointerup" || this.pinched || f.b) return;
      if (Math.hypot(e.clientX - f.x0, e.clientY - f.y0) > 8 || performance.now() - f.t > 400) return;
      if (this.el.classList.contains("bare") && e.pointerType !== "mouse") return this.hide();
      this.guard(() => this.focus(e.clientX / innerWidth, e.clientY / innerHeight));
    };
    c.addEventListener("pointerup", up);
    c.addEventListener("pointercancel", up);
    c.addEventListener(
      "wheel",
      (e) => {
        e.preventDefault();
        const cam = this.mode.cam;
        if (!this.mode.busy) cam.fov = clamp(cam.fov * Math.exp(clamp(e.deltaY, -120, 120) * 0.0009), FOV.min, FOV.max);
      },
      { passive: false },
    );
  }

  private move(e: PointerEvent): void {
    const f = this.fingers.get(e.pointerId);
    if (!f) return;
    const dx = e.clientX - f.x,
      dy = e.clientY - f.y;
    // (what is under the pointer stays about under it, whatever the zoom)
    const k = (this.mode.cam.fov * Math.PI) / 180 / innerHeight,
      m = 0.018 * (900 / innerHeight);
    const D = this.drag;
    if (this.fingers.size > 1) {
      const o = [...this.fingers].find(([id]) => id !== e.pointerId)![1];
      const before = Math.hypot(f.x - o.x, f.y - o.y),
        after = Math.hypot(e.clientX - o.x, e.clientY - o.y);
      D.ahead += (after - before) * m * 1.4;
      D.right -= (dx / 2) * m;
      D.up += (dy / 2) * m;
    } else if (f.b === 2 || f.b === 1) {
      D.right -= dx * m;
      D.up += dy * m;
    } else {
      // (a finger drags the picture; a mouse turns the head)
      const s = e.pointerType === "mouse" ? -1.6 : 1.3;
      D.yaw += dx * k * s;
      D.pitch += dy * k * s;
    }
    f.x = e.clientX;
    f.y = e.clientY;
  }

  /** The keyboard is the pauser's, or nobody else's. */
  private get keysMine(): boolean {
    const P = this.fe.input.players;
    const f = P[this.seat]?.family;
    return !P[this.seat]?.connected || f === "keyboard" || !P.some((p) => p.connected && p.family === "keyboard");
  }

  // ── every frame (the pause menu calls it) ──

  update(dt: number, n: Nav): void {
    const keys = this.queue.splice(0);
    // (the press that chose the row)
    if (this.first) {
      this.first = false;
      this.edges();
      return this.draw();
    }
    const M = this.mode;
    const pad = this.fe.game.controls.pad(this.seat);
    const byPad = !!pad?.connected && pad.family !== "keyboard" && pad.family !== "touch";
    const hit = byPad ? this.edges() : new Set<string>();
    const e = n.each[this.seat];
    const key = (...c: string[]) => c.some((k) => keys.includes(k));
    if ((byPad && e && (e.back || e.pressed.pause)) || key("Escape", "Backspace")) return this.exit();
    if (!M.busy) {
      const f = this.free;
      if ((byPad && e?.confirm) || key("Space", "Enter", "NumpadEnter")) void this.shoot();
      if (hit.has(f[0]) || key("KeyF")) this.focus(0.5, 0.5);
      if (hit.has(f[1]) || key("Tab")) {
        M.target(1);
        uiSound("move");
      }
      if (key("KeyR") && M.cam.round !== null) M.cam.orbit(null);
      if (hit.has("ls") || key("KeyN")) M.step(1);
      if (hit.has("rs") || key("KeyM")) M.step(6);
      this.panel(dt, byPad);
      this.steer(dt, byPad);
    }
    if (hit.has("back") || key("KeyH")) this.hide();
    this.drawHints(byPad ? pad.family : this.fe.touchLive ? "touch" : "keyboard");
    this.draw();
  }

  /** The two face buttons the menus leave over: focus, the next car. */
  private get free(): [PadButton, PadButton] {
    const d = this.fe.input.getDevice(this.fe.input.players[this.seat]?.device ?? "");
    const b = d ? this.fe.input.bindingsOf(d) : null;
    const taken = b ? [...b.ok, ...b.back].map((id) => d!.sources.get(id)?.button) : ["south", "east"];
    const left = (["west", "north", "east", "south"] as PadButton[]).filter((x) => !taken.includes(x));
    return [left[0] ?? "west", left[1] ?? "north"];
  }

  /** Whether a button is down on the pauser's pad, by where it is. */
  private held(b: PadButton): boolean {
    const d = this.fe.input.getDevice(this.fe.input.players[this.seat]?.device ?? "");
    if (!d) return false;
    for (const [id, s] of d.sources) if (s.button === b && d.live(id)) return true;
    return false;
  }

  private has(b: PadButton): boolean {
    const d = this.fe.input.getDevice(this.fe.input.players[this.seat]?.device ?? "");
    return !!d && [...d.sources.values()].some((s) => s.button === b);
  }

  /** Buttons that went down this frame. */
  private edges(): Set<string> {
    const out = new Set<string>();
    for (const b of ["south", "east", "west", "north", "ls", "rs", "back"] as PadButton[]) {
      const on = this.held(b);
      if (on && !this.was.get(b)) out.add(b);
      this.was.set(b, on);
    }
    return out;
  }

  /** The d-pad or the arrow keys on the panel, held ones again and again. */
  private panel(dt: number, byPad: boolean): void {
    const way = (["up", "down", "left", "right"] as const).find(
      (k) => (byPad && this.held(k)) || this.down.has(`Arrow${k[0].toUpperCase()}${k.slice(1)}`),
    );
    const R = this.repeat;
    if (!way) return void (R.key = "");
    if (R.key !== way) ((R.key = way), (R.t = 0.34));
    else if ((R.t -= dt) > 0) return;
    else R.t = 0.07;
    if (way === "left" || way === "right") return this.change(way === "right" ? 1 : -1);
    this.index = (this.index + (way === "down" ? 1 : -1) + this.rows.length) % this.rows.length;
    this.list.querySelectorAll(".ph-r")[this.index]?.scrollIntoView({ block: "nearest" });
    uiSound("move");
  }

  private steer(dt: number, byPad: boolean): void {
    const M = this.mode,
      p = this.fe.game.controls.pad(this.seat);
    const K = (a: string, b: string) => (this.down.has(a) ? 1 : 0) - (this.down.has(b) ? 1 : 0);
    let x = K("KeyD", "KeyA"),
      y = K("KeyE", "KeyQ"),
      z = K("KeyW", "KeyS"),
      yaw = 0,
      pitch = 0,
      roll = K("KeyZ", "KeyC");
    let fast = this.down.has("ShiftLeft") || this.down.has("ShiftRight") ? 3 : 1;
    if (byPad) {
      // (gently round the middle, quick at the rim)
      const bend = (v: number) => v * Math.abs(v);
      x += bend(p.stickX);
      z -= bend(p.stickY);
      const pull = (b: "lt" | "rt") => p[b] || (this.held(b) ? 1 : 0);
      y += pull("rt") - pull("lt");
      yaw = -bend(p.cX);
      pitch = -bend(p.cY);
      roll += (this.held("lb") ? 1 : 0) - (this.held("rb") ? 1 : 0);
      if (Math.hypot(p.stickX, p.stickY) > 0.95) fast = 2;
    }
    const v = this.v,
      ease = 1 - Math.exp(-dt * 12);
    v.x += (x * MOVE * fast - v.x) * ease;
    v.y += (y * MOVE * 0.6 * fast - v.y) * ease;
    v.z += (z * MOVE * fast - v.z) * ease;
    for (const k of ["x", "y", "z"] as const) if (Math.abs(v[k]) < 0.004) v[k] = 0;
    // (a long lens turns slower)
    const t = TURN * dt * clamp(M.cam.fov / 55, 0.2, 1.2);
    const D = this.drag;
    const f = {
      right: v.x * dt + D.right,
      up: v.y * dt + D.up,
      ahead: v.z * dt + D.ahead,
      yaw: yaw * t + D.yaw,
      pitch: pitch * t + D.pitch,
      roll: roll * ROLL * dt,
    };
    this.drag = { yaw: 0, pitch: 0, right: 0, up: 0, ahead: 0 };
    if (Object.values(f).some((k) => k !== 0)) M.fly(f);
  }

  private focus(x: number, y: number): void {
    this.mode.focusAt(x, y);
    this.dot.style.left = `${x * 100}%`;
    this.dot.style.top = `${y * 100}%`;
    this.dot.classList.remove("on");
    void this.dot.offsetWidth;
    this.dot.classList.add("on");
    uiSound("change");
  }

  private hide(): void {
    this.el.classList.toggle("bare");
  }

  private exit(): void {
    uiSound("back");
    this.leave();
  }

  // ── the picture ──

  private async shoot(): Promise<void> {
    if (this.mode.busy) return;
    this.shutter();
    const print = await this.mode.shoot();
    if (this.stop.signal.aborted) return;
    if (!print) return this.fe.toast("NO ROOM FOR A PICTURE ON THIS MACHINE", 3);
    this.taken++;
    this.show(print);
    if (!this.fe.touchLive) this.save(print);
  }

  /** A quiet double click, and the light for a moment. */
  private shutter(): void {
    const a = this.fe.game.sound.audio;
    if (a.ready) {
      a.hiss({ dur: 0.03, gain: 0.05, freq: 5200, sweepTo: 2600, bus: "ui" });
      a.hiss({ dur: 0.045, gain: 0.04, freq: 3400, sweepTo: 1500, at: 0.075, bus: "ui" });
    }
    this.flash.classList.toggle("calm", calm());
    this.flash.classList.remove("on");
    void this.flash.offsetWidth;
    this.flash.classList.add("on");
  }

  private url(p: Print): string {
    const u = URL.createObjectURL(p.blob);
    this.urls.push(u);
    // (a print is tens of megabytes: the last few only)
    if (this.urls.length > 3) URL.revokeObjectURL(this.urls.shift()!);
    return u;
  }

  private save(p: Print, url = this.urls[this.urls.length - 1]): void {
    const a = h("a", { href: url, download: p.name });
    document.body.append(a);
    a.click();
    a.remove();
  }

  /** The last picture, small, with what became of it; by touch, where it should go. */
  private show(p: Print): void {
    const url = this.url(p);
    const touch = this.fe.touchLive;
    const file = new File([p.blob], p.name, { type: "image/png" });
    const share = touch && !!navigator.canShare?.({ files: [file] });
    const b = (t: string, f: () => void) => {
      const x = h("div", "ph-b", h("b", "", t));
      x.addEventListener("click", f);
      return x;
    };
    this.card.replaceChildren(
      h("img", { src: url, alt: "" }),
      h("span", "", `${touch ? "Picture" : "Saved"} ${this.taken} · ${p.w} × ${p.h}`),
      ...(share ? [b("Share", () => void navigator.share({ files: [file] }).catch(() => undefined))] : []),
      ...(touch ? [b("Save", () => this.save(p, url)), b("Close", () => this.card.classList.remove("on"))] : []),
    );
    this.card.classList.remove("on");
    void this.card.offsetWidth;
    this.card.classList.toggle("stay", touch);
    this.card.classList.add("on");
  }

  // ── what every button does ──

  private drawHints(family: string): void {
    const M = this.mode,
      round = M.cam.round !== null;
    const key = `${family}|${round}|${this.fe.input.players[this.seat]?.device}|${this.fe.btn("ok", this.seat)}`;
    if (key === this.hintKey) return;
    this.hintKey = key;
    this.el.classList.toggle("touching", family === "touch");
    const cap = (t: string) => h("span", "pad key arr", t);
    const out: [Node[], string][] = [];
    if (family === "keyboard")
      out.push(
        [[cap("W A S D")], round ? "Round · closer" : "Move"],
        [[cap("Q"), cap("E")], "Down · up"],
        [[cap("DRAG")], "Look"],
        [[cap("WHEEL")], "Zoom"],
        [[cap("Z"), cap("C")], "Tilt"],
        [[cap("SHIFT")], "Faster"],
        [[cap("CLICK")], "Focus there"],
        [[cap("TAB")], "Next car"],
        ...(round ? [[[cap("R")], "Free camera"] as [Node[], string]] : []),
        [[cap("▲ ▼ ◀ ▶")], "Settings"],
        ...(M.canStep ? [[[cap("N"), cap("M")], "Step a frame · 0.1 s"] as [Node[], string]] : []),
        [[cap("H")], "Hide this"],
        [[cap("SPACE")], "Take the picture"],
        [[cap("ESC")], "Back"],
      );
    else if (family !== "touch") {
      const b = (x: PadButton) =>
        glyphEl({ ...buttonFace(family as never, x), family: family as never, kind: "button" } as never);
      const some = (...l: PadButton[]) => l.filter((x) => this.has(x)).map(b);
      const [focus, next] = this.free;
      const row = (els: Node[], t: string) => void (els.length && out.push([els, t]));
      row([cap("L STICK")], round ? "Round · closer" : "Move");
      row([cap(family === "gc" ? "C-STICK" : "R STICK")], "Look");
      row(some("lt", "rt"), "Down · up");
      row(some("lb", "rb"), "Tilt");
      row([b(focus)], "Focus here");
      row([b(next)], "Next car");
      row([cap("D-PAD")], "Settings");
      if (M.canStep) row(some("ls", "rs"), "Step a frame · 0.1 s");
      row(some("back"), "Hide this");
      row([glyphEl(this.fe.glyph("ok", this.seat))], "Take the picture");
      row([glyphEl(this.fe.glyph("back", this.seat), "B")], "Back");
    }
    this.hints.replaceChildren(...out.map(([els, t]) => h("span", "", ...els, h("i", "", t))));
  }

  close(): void {
    this.stop.abort();
    this.mode.close();
    for (const u of this.urls) URL.revokeObjectURL(u);
    this.el.remove();
  }
}
