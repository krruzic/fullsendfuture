// The front end: every screen outside the battle, styled as FSF LIVE, Full Send Future's live broadcast of
// tonight's battle (docs/style.md "Menus"): title / attract (the cold open), main menu (the rundown), options,
// credits, battle setup (tonight's venue: the arena's accent floods it), car select (driver introductions), loading
// (coming up), pause (Rush's box, kept) and results (full time). DOM over the game's canvas in a 1920 x 1080 stage
// zoomed to the screen (crisp at any size). It drives the Game through its hooks (src/app/game.ts): the attract mode
// (CPU cars, a cutting chase cam) behind the title and the rundown, a live orbit of the chosen arena in the venue
// window, idle behind the opaque screens, and matches built from the menus' params. Any device drives the menus;
// the car select and the pause menu read each seat on its own. Choices are saved (src/ui/setup.ts).
// By touch (a phone; src/app/touch.ts): every row, tab, key and chip takes a tap, a BACK slab sits over the ticker's
// lead, a swipe is the d-pad (left / right steps a value, up / down moves), prompts say TAP; a tap anywhere seats
// the touch player. The stage keeps inside the safe area (notch, home bar).
import { LEARNED, readLearned, SpeedTest } from "./loadBar.ts";
import { listen } from "../view/loadSteps.ts";
import { pageAudio, soundBlocked } from "../app/audio/page.ts";
import "./fe.css";
import { MenuNavigator, keyLabel, type Glyph } from "@kindling/input";
import type { Game } from "../app/game.ts";
import type { Action } from "../app/controls.ts";
import { KillLog } from "../app/killLog.ts";
import type { GameEvent, World } from "../sim/world.ts";
import { CAR_IDS } from "../sim/cars.ts";
import { LIVERIES, RIMS, carsLoaded, loadedCars } from "../view/carModels.ts";
import { SPECIAL_LIVERIES } from "../view/liveries.ts";
import { loadCarModels } from "../view/cars.ts";
import { RENDER } from "../view/renderer.ts";
import { AttractCam } from "./attract.ts";
import { botAutopilot } from "../sim/bot.ts";
import { SHAPES, h, ui } from "./dom.ts";
import { loadFonts } from "./btext.ts";
import { ARENA_ACCENT, Bug, LiveBug, SIGNAL, Ticker, loadBroadcastFonts } from "./broadcast.ts";
import type { Nav, Screen, ScreenName } from "./screen.ts";
import {
  ARENA_IDS,
  ARENA_INFO,
  RANDOM,
  rollArena,
  COLOURS,
  passesOf,
  QUALITY,
  BRIGHTNESS,
  SAVE_KEY,
  loadSave,
  shakeLevel,
  touchOpts,
  writeSave,
  type Save,
} from "./setup.ts";
import { handheld, isPhone, safeArea } from "../app/mobile.ts";
import { bindSound, menuMusic, setLevels, setWorldLevel, uiSound } from "./sfx.ts";
import { CarStage } from "./stage3d.ts";
import { TitleScreen, MainScreen, CreditsScreen } from "./screens/title.ts";
import { OptionsScreen } from "./screens/options.ts";
import { SetupScreen } from "./screens/setup.ts";
import { CarsScreen } from "./screens/cars.ts";
import { LoadingScreen, MatchScreen, PauseScreen, ResultsScreen } from "./screens/match.ts";
import { RecordsScreen } from "./screens/records.ts";
import { OnlineScreen } from "./screens/online.ts";
import { Online } from "./online.ts";
import { Scenes } from "./scenes.ts";
import { TagSession } from "./tags.ts";
import { settled } from "../view/limit.ts";

const NAV = {
  up: "up",
  down: "down",
  left: "left",
  right: "right",
  confirm: ["ok"],
  back: ["back"],
} as const;

/** What the prompts say for the touchscreen's "buttons". */
const TOUCH_PROMPT: Partial<Record<Action, string>> = {
  ok: "TAP",
  back: "‹",
  prev: "‹",
  next: "›",
  pause: "II",
  shiftUp: "▲",
  shiftDown: "▼",
};

/** What sits behind a screen: the live game (with a shade), the dark studio, or nothing (the battle). */
export type Backdrop = "live" | "studio" | "none";

export class FrontEnd {
  readonly root = h("div", { id: "fe" });
  /** The design stage (1920 x 1080 px at 16:9, wider or taller at other aspects), zoomed to fill the screen. */
  readonly stage = h("div", "stage");
  /** Rush's 640 x 360 stage, kept for the pause box only. */
  readonly stage0 = h("div", "stage0");
  readonly studio = h("div", "studio", h("i", "reg a"), h("i", "reg b"));
  readonly shade = h("div", "shade");
  readonly bug = new Bug();
  readonly live = new LiveBug();
  readonly ticker = new Ticker();
  private wipeEl = h("div", "wipe", h("i"), h("i"));
  private toastEl = h("div", "toast ml");
  /** No sound for want of a key or a click (a pad's button is no gesture to most browsers): src/app/audio/page.ts. */
  private muteEl = h("div", "mutechip", h("i"), h("span", "", "Press any key or click for sound"));
  private muteFor = 0;
  /** Touch: the BACK slab over the ticker's lead. */
  private backEl = h("div", "tback", h("b", "", "‹ Back"));
  /** A finger is on the BACK slab; and it has been for longer than a tap (its click is not one then). */
  backDown = false;
  backHeldLong = false;
  /** Touch: flat bars over the safe-area margins (the notch, the home bar) beside the stage. */
  private bars = [h("i", "safebar"), h("i", "safebar"), h("i", "safebar")];
  /** Menu input from taps and swipes, given to the screens on the next frame (as the touch seat's and everyone's). */
  private tapped: { dx: -1 | 0 | 1; dy: -1 | 0 | 1; confirm: boolean; back: boolean } | null = null;
  readonly cars3d = new CarStage();
  readonly attractCam = new AttractCam();
  save: Save;
  /** The tags (named drivers with saved stats) and who's driving tonight (src/ui/tags.ts). */
  readonly tags: TagSession;
  /** Who destroyed whom in the battle on (the results). */
  readonly kills = new KillLog();
  /** The broadcast over the battle: the opening, the replay, the winner (src/ui/scenes.ts). */
  readonly scenes: Scenes;
  /** Online play: rooms, the mirrored menus, the lockstep battle (src/ui/online.ts). */
  readonly online: Online;
  private nav = new MenuNavigator<Action>({ ...NAV, confirm: [...NAV.confirm], back: [...NAV.back] });
  private seatNav = new MenuNavigator<Action>({ ...NAV, confirm: [...NAV.confirm], back: [...NAV.back] });
  readonly screens: Record<ScreenName, Screen>;
  current: ScreenName = "title";
  /** Overlay screens (pause) sit over the current one. */
  overlay: ScreenName | null = null;
  private toastUntil = 0;
  private mouseAt = 0;
  /** The first attract battle is the arena the boot game loaded (one arena's textures on the first load). */
  private attractArena: number;
  /** The arena whose attract battle is running (for the LIVE bug). */
  attractOn = "";
  /** The arenas' names and lines (tools/uishots.ts puts long names in to test the layouts). */
  readonly arenaInfo = ARENA_INFO;
  /** Design px -> screen px. */
  zoom = 1;

  /** A phone: every screen in its phone layout (src/ui/phone.css), in CSS px. */
  readonly phone = (ui.phone = isPhone());

  constructor(readonly game: Game) {
    this.root.classList.toggle("phone", this.phone);
    if (this.phone) {
      this.backEl.firstElementChild!.textContent = "‹";
      // (a phone is played by touch until a pad or a keyboard says otherwise)
      if (game.controls.touch) game.controls.touch.assume = true;
    }
    this.attractArena = Math.max(0, ARENA_IDS.indexOf(game.params.get("arena") ?? ""));
    const store = typeof localStorage === "undefined" ? null : localStorage;
    const fresh = !store?.getItem(SAVE_KEY);
    this.save = loadSave(store);
    this.save.settings.commentary = game.announcerAsked ?? this.save.settings.commentary;
    // a phone's first visit: the MOBILE preset (the options can change it)
    if (fresh && handheld()) Object.assign(this.save.settings, { quality: "mobile", ...passesOf("mobile") });
    this.tags = new TagSession(typeof localStorage === "undefined" ? null : localStorage);
    this.stage.append(this.bug.el, this.live.el, this.ticker.el, this.backEl, this.wipeEl, this.toastEl);
    this.backEl.addEventListener("click", () => {
      if (!this.backHeldLong) this.tap({ back: true });
    });
    this.backEl.addEventListener("pointerdown", () => {
      this.backDown = true;
      this.backHeldLong = false;
    });
    for (const k of ["pointerup", "pointercancel", "pointerleave"])
      this.backEl.addEventListener(k, () => (this.backDown = false));
    this.backEl.addEventListener("contextmenu", (e) => e.preventDefault());
    this.swipes();
    this.root.append(this.studio, this.shade, ...this.bars, this.stage, this.stage0, this.muteEl);
    document.body.append(this.root);
    const fit = () => {
      // (a phone: the stage stays inside the safe area; the backdrop behind it still fills the screen)
      const sa = game.controls.touch ? safeArea() : { l: 0, t: 0, r: 0, b: 0 };
      const w = innerWidth - sa.l - sa.r,
        hh = innerHeight - sa.t - sa.b;
      const k = this.phone ? 1 : Math.min(w / 1920, hh / 1080);
      this.zoom = k;
      this.root.style.setProperty("--sw", `${w}px`);
      this.root.style.setProperty("--sh", `${hh}px`);
      // the stage fills the viewport: 1920 x 1080 design px at 16:9, wider (ultrawide) or taller (16:10) otherwise;
      // layouts anchor to its edges, so full-bleed backgrounds always reach the screen's edges
      this.stage.style.zoom = String(k);
      this.muteEl.style.zoom = String(k);
      this.muteEl.style.top = `${sa.t / k}px`;
      this.stage.style.left = `${sa.l / k}px`;
      this.stage.style.top = `${sa.t / k}px`;
      this.stage.style.width = `${w / k}px`;
      this.stage.style.height = `${hh / k}px`;
      const [bl, br, bb] = this.bars;
      bl.style.cssText = `left:0;top:0;bottom:0;width:${sa.l}px`;
      br.style.cssText = `right:0;top:0;bottom:0;width:${sa.r}px`;
      bb.style.cssText = `left:0;right:0;bottom:0;height:${sa.b}px`;
      const k0 = Math.min(innerWidth / 640, innerHeight / 360);
      this.stage0.style.setProperty("--k", String(Math.abs(k0 - Math.round(k0)) < 0.04 ? Math.round(k0) : k0));
    };
    fit();
    window.addEventListener("resize", fit);
    window.addEventListener("orientationchange", () => setTimeout(fit, 250));
    void loadFonts();
    void loadBroadcastFonts();
    this.screens = {
      title: new TitleScreen(this),
      main: new MainScreen(this),
      options: new OptionsScreen(this),
      credits: new CreditsScreen(this),
      setup: new SetupScreen(this),
      cars: new CarsScreen(this),
      loading: new LoadingScreen(this),
      match: new MatchScreen(this),
      pause: new PauseScreen(this),
      results: new ResultsScreen(this),
      records: new RecordsScreen(this),
      online: new OnlineScreen(this),
    };
    for (const [name, s] of Object.entries(this.screens)) {
      s.el.classList.add("screen");
      (name === "pause" ? this.stage0 : this.stage).insertBefore(s.el, name === "pause" ? null : this.bug.el);
    }
    this.scenes = new Scenes(this);
    this.online = new Online(this);
    bindSound(game.sound);
    this.applySettings();
    // a menu bug must never stop the game's frame loop
    const safe =
      <A extends unknown[]>(f: (...a: A) => void) =>
      (...a: A) => {
        try {
          f(...a);
        } catch (e) {
          console.error(e);
        }
      };
    game.onFrame = safe((dt: number) => this.frame(dt));
    game.onRendered = safe(() => (this.overlay ? this.screens[this.overlay] : this.screens[this.current]).rendered?.());
    game.onPause = (seat) => this.openPause(seat);
    game.menuUp = () => !!this.overlay;
    game.onOver = (w: World) => {
      safe(() => this.tags.over(w, game.humans, this.playing))();
      this.go("results");
    };
    game.onStep = safe((w: World, ev: readonly GameEvent[]) => this.kills.step(w, ev));
    game.onEvents = (w, ev) => {
      (this.screens.match as MatchScreen).events(w, ev);
      if (this.current === "match" && game.mode === "match") this.tags.events(w, ev);
    };
    window.addEventListener("mousemove", () => {
      this.mouseAt = performance.now();
      this.root.classList.remove("hide-cursor");
    });
    window.addEventListener("keydown", (e) => {
      if (e.code !== "KeyP" || e.repeat || e.ctrlKey || e.metaKey || e.altKey || !this.pairKey) return;
      e.preventDefault();
      // (straight from the event: the browser's list only opens on a key or a click)
      game.controls.pairing.press(performance.now() / 1000, e.shiftKey ? "find" : undefined);
    });
    // (nobody is seated by a press on the boot splash)
    game.controls.input.joining = false;
    this.setAccent(SIGNAL);
    (window as unknown as { fe: FrontEnd }).fe = this;
  }

  /** After the game has started (models loaded): the first screen, once `after` is through too. */
  async boot(first: ScreenName = "title", arg?: unknown, after?: Promise<void>): Promise<void> {
    await this.attract();
    await after;
    this.go(first, arg, false);
    this.booted = true;
  }

  /** The next battle is one to watch: four CPU cars, a view each (`?watch`, or the setup's WATCH row: `?watchmenu`). */
  watching = false;
  /** What the URL asked of it (`?watch&arena=plaza&seed=7&kills=5...`). */
  watchUrl: URLSearchParams | null = null;

  /** `?watch`: straight to that battle, on the saved settings. */
  bootWatch(url: URLSearchParams): void {
    this.watchUrl = url;
    this.watching = true;
    this.go("loading", undefined, false);
    this.booted = true;
  }

  /** The first screen is up: until then input goes nowhere. */
  private booted = false;

  // ── look ──

  /** The colour of the moment (an arena's accent, or the network's orange): wipes, kickers, selection bars. */
  setAccent(css: string): void {
    this.root.style.setProperty("--acc", css);
  }

  /** The arena of the battle loading or on (or just over): the real one when the stage is RANDOM. */
  private playingArena = "";
  get playing(): string {
    const pick = this.save.rules.arena;
    return this.playingArena || (pick === RANDOM ? ARENA_IDS[0] : pick);
  }
  set playing(id: string) {
    this.playingArena = id;
  }

  /** The arena the next battle runs in: the stage picked, or RANDOM's roll (not the one just played). */
  nextArena(): string {
    const asked = this.watching ? (this.watchUrl?.get("arena") ?? "") : "";
    const pick = ARENA_IDS.includes(asked) ? asked : this.save.rules.arena;
    return pick === RANDOM ? rollArena(this.playingArena) : pick;
  }

  arenaAccent(arena = this.save.rules.arena): string {
    return ARENA_ACCENT[arena] ?? SIGNAL;
  }

  /** What's behind the screen, and how dark the shade over the live game is (0..1). */
  backdrop(kind: Backdrop, shade = 0): void {
    this.showGame(kind !== "studio");
    this.studio.style.opacity = kind === "studio" ? "1" : "0";
    this.shade.style.opacity = kind === "live" ? String(shade) : "0";
    this.root.classList.toggle("in-match", kind === "none");
  }

  /** The network bug's segment (null hides the bug). */
  segment(n: string | null, title = ""): void {
    this.bug.el.style.display = n === null ? "none" : "";
    if (n !== null) this.bug.set(n, title);
  }

  // ── game modes ──

  private attractParams(arena: string): URLSearchParams {
    const pickN = <T>(a: readonly T[]) => a[Math.floor(Math.random() * a.length)];
    // (the title's first battle runs on the four bodies the boot loaded; the rest come when the menus open)
    const pool = carsLoaded() ? CAR_IDS : loadedCars();
    const cars = [0, 1, 2, 3].map(() => pickN(pool));
    return new URLSearchParams({
      players: "1",
      field: "4",
      arena,
      kills: "999",
      cars: cars.join(","),
      paint: cars.map(() => `${pickN(COLOURS)}-${pickN(["white", "black", "silver", "yellow"])}-gunmetal`).join(","),
      livery: cars.map(() => pickN(Math.random() < 0.35 ? SPECIAL_LIVERIES : LIVERIES)).join(","),
      rims: cars.map(() => pickN(RIMS)).join(","),
      seed: String(Math.floor(Math.random() * 1e6)),
    });
  }

  /** The title's live battle: four CPU cars, a cutting chase cam, full screen, no HUD. */
  attract(): Promise<void> {
    const arena = ARENA_IDS[this.attractArena++ % ARENA_IDS.length];
    return this.runCpu(arena);
  }

  /** The attract battle being built (0: none), and a count that tells a stale one. */
  private coming = 0;
  private runs = 0;

  /** (without it the menus stand on a dark picture: never a reason not to show them) */
  private async runCpu(arena: string): Promise<void> {
    const run = ++this.runs;
    await this.buildCpu(arena, run).catch((e: unknown) => {
      console.error(`no title battle in ${arena}:`, e);
      if (this.coming === run) this.coming = 0;
    });
  }

  private async buildCpu(arena: string, run: number): Promise<void> {
    const g = this.game;
    this.coming = run;
    const wanted = () => this.coming === run;
    const params = this.attractParams(arena);
    g.mode = "idle";
    this.attractOn = "";
    // (how fast this device is at it: the first loading card's bar goes by that)
    const test = new SpeedTest(arena, () => performance.now());
    listen(test);
    await g.prepare(params);
    if (!wanted()) return;
    g.autopilot = botAutopilot(0, 0.75);
    if (!(await g.configureInSteps(params, wanted))) return;
    listen(null);
    try {
      localStorage.setItem(LEARNED, JSON.stringify(test.done(readLearned(localStorage.getItem(LEARNED)))));
    } catch {
      // private mode
    }
    await settled(g.warm(), 10000, "the title's warm-up");
    if (!wanted()) return;
    this.coming = 0;
    g.mode = "attract";
    const full = () => ({ x: 0, y: 0, w: g.renderer.width, h: g.renderer.height });
    this.attractOn = arena;
    g.camera = (dt) => this.attractCam.views(g.world, dt, full());
    g.hud.canvas.style.visibility = "hidden";
    setWorldLevel(0.35);
  }

  /** Menus over an opaque backdrop: stop simulating and rendering the game. */
  idle(): void {
    const g = this.game;
    this.coming = 0;
    if (g.mode === "idle") return;
    g.mode = "idle";
    g.sound.audio.stopLoops(0.2);
  }

  /** Back to the live attract (keeps the current world if it's an attract one). */
  resumeAttract(): void {
    const g = this.game;
    if (this.coming) return;
    if (!g.camera || !this.attractOn) return void this.attract();
    g.mode = "attract";
    setWorldLevel(0.35);
  }

  showGame(on: boolean): void {
    this.game.renderer.gl.domElement.style.visibility = on ? "visible" : "hidden";
  }

  // ── screens ──

  go(name: ScreenName, arg?: unknown, sound = true): void {
    const from = this.screens[this.current];
    const to = this.screens[name];
    if (this.overlay) {
      const o = this.screens[this.overlay];
      o.leave?.();
      o.el.classList.remove("on");
      this.overlay = null;
    }
    if (from !== to) {
      from.leave?.();
      from.el.classList.remove("on");
      from.el.classList.add("out");
      setTimeout(() => from.el.classList.remove("out"), 200);
      if (name !== "match") this.wipe();
    }
    // past the title: the other cars' bodies (the car select shows them all; a battle waits for its own), and
    // after a change of preset this preset's files
    // (not on the way into a battle or after it: it loads its own, and MOBILE has just let the others go)
    if (!["title", "loading", "match", "results"].includes(name)) {
      void loadCarModels().catch(() => undefined);
      (this.screens.setup as SetupScreen).warm();
    }
    this.current = name;
    // (he finishes his sentence on the way into a battle and out of it, not into the other menus)
    if (!["cars", "loading", "match", "results"].includes(name)) this.game.announcer?.stop();
    this.nav.reset();
    this.seatNav.reset();
    to.el.classList.remove("out");
    void to.el.offsetWidth;
    to.el.classList.add("on");
    to.enter?.(arg);
    if (sound && from !== to) uiSound("open");
    menuMusic(name !== "match" && name !== "loading");
  }

  openPause(seat: number): void {
    // (online the battle isn't paused, so the game asks again on every pause press: the open menu is the pauser's)
    if (this.overlay === "pause") return;
    this.overlay = "pause";
    this.game.paused = true;
    const p = this.screens.pause;
    p.el.classList.add("on");
    p.enter?.(seat);
    this.nav.reset();
    this.seatNav.reset();
  }

  closePause(): void {
    const p = this.screens.pause;
    p.leave?.();
    p.el.classList.remove("on");
    this.overlay = null;
    this.game.paused = false;
  }

  /** The broadcast transition: a slab in the accent with a white edge sweeps across. */
  wipe(): void {
    this.wipeEl.classList.remove("go");
    void this.wipeEl.offsetWidth;
    this.wipeEl.classList.add("go");
  }

  /** How far a held BACK has got, on the slab (0: not held). */
  holdBar(progress: number): void {
    this.backEl.style.setProperty("--hold", progress.toFixed(3));
  }

  toast(text: string, secs = 2.4): void {
    this.toastEl.textContent = text;
    this.toastEl.classList.add("on");
    this.toastUntil = performance.now() + secs * 1000;
  }

  // ── input ──

  get input() {
    return this.game.controls.input;
  }

  /** Touch is the input in hand (a phone: prompts say TAP, the BACK slab shows). */
  get touchLive(): boolean {
    return !!this.game.controls.touch?.live;
  }

  /** The seat the touchscreen holds (-1: none). */
  get touchSeat(): number {
    return this.game.controls.touchSeat;
  }

  /** Whether a prompt is for the touchscreen: that seat's, or (no seat) the input in hand. */
  private byTouch(seat?: number): boolean {
    return seat === undefined ? this.touchLive : seat >= 0 && seat === this.touchSeat;
  }

  /** Menu input from a tap or a swipe: read by the screens next frame, like a press. */
  tap(n: { dx?: -1 | 1; dy?: -1 | 1; confirm?: boolean; back?: boolean }): void {
    const t = (this.tapped ??= { dx: 0, dy: 0, confirm: false, back: false });
    t.dx = n.dx ?? t.dx;
    t.dy = n.dy ?? t.dy;
    t.confirm ||= !!n.confirm;
    t.back ||= !!n.back;
  }

  /** A swipe across the menus is the d-pad: left / right steps the selected value, up / down moves the cursor. */
  private swipes(): void {
    // (a phone's lists scroll natively; Kindling's touch pad stops every touchmove that reaches the document)
    this.root.addEventListener("touchmove", (e) => e.stopPropagation(), { passive: true });
    if (this.phone) return;
    let at: { id: number; x: number; y: number; t: number } | null = null;
    this.root.addEventListener("pointerdown", (e) => {
      if (e.pointerType !== "mouse") at = { id: e.pointerId, x: e.clientX, y: e.clientY, t: performance.now() };
    });
    this.root.addEventListener("pointerup", (e) => {
      const a = at;
      at = null;
      if (!a || a.id !== e.pointerId || performance.now() - a.t > 700) return;
      const dx = e.clientX - a.x,
        dy = e.clientY - a.y;
      const far = Math.max(40, innerHeight * 0.12);
      if (Math.abs(dx) > far && Math.abs(dx) > Math.abs(dy) * 1.5) this.tap({ dx: dx < 0 ? 1 : -1 });
      else if (Math.abs(dy) > far && Math.abs(dy) > Math.abs(dx) * 1.5) this.tap({ dy: dy < 0 ? 1 : -1 });
    });
  }

  /** Whether P pairs a pad now: in the menus and a paused match, not while something is typed or remapped. */
  private get pairKey(): boolean {
    if (!this.booted || this.phone || this.input.session || this.input.keyboard.typing) return false;
    if ((this.screens.online as OnlineScreen).typing) return false;
    return this.overlay === "pause" || (this.current !== "match" && this.current !== "loading");
  }

  /** Whether to say so on the hint bars. */
  get pairable(): boolean {
    return !this.phone && !this.touchLive && this.game.controls.pairing.support === "yes";
  }

  /** Prompt glyph for an action on the device used last (or a seat's). */
  glyph(action: Action, seat?: number): Glyph | null {
    if (this.byTouch(seat)) {
      const label = TOUCH_PROMPT[action] ?? "TAP";
      return { label, color: "#3a4150", family: "touch", kind: "button" };
    }
    try {
      return this.input.glyph(action, seat === undefined ? { mode: "physical" } : { mode: "physical", seat });
    } catch {
      return null;
    }
  }

  /** The prompt for Start: the keyboard's is always Enter (its left half pauses on Escape, which goes back here). */
  startGlyph(): Glyph | null {
    const g = this.glyph("pause");
    return g?.kind === "key" ? { ...g, label: "ENTER" } : g;
  }

  /** The prompt for confirm on a screen where Start does something else: on a keyboard, a confirm key but Enter. */
  openGlyph(): Glyph | null {
    const g = this.glyph("ok");
    const d = this.input.deviceList().find((x) => x.handle === this.input.lastDevice);
    if (g?.kind !== "key" || !d) return g;
    const b = this.input.bindingsOf(d);
    const code = b.ok.find((c) => !b.pause.includes(c));
    return code ? { ...g, label: keyLabel(code) } : g;
  }

  /** The label of the button that does an action (a seat's device, else the one used last): for text hints. */
  btn(action: Action, seat?: number): string {
    if (this.byTouch(seat)) return TOUCH_PROMPT[action] ?? "TAP";
    const g = this.glyph(action, seat);
    const l = g?.label ?? "";
    if (!l || l === "-") return { ok: "A", back: "B", prev: "LB", next: "RB", pause: "START" }[action as string] ?? "";
    return SHAPES[l] ?? l;
  }

  /** A seat's device, as a short name ("XBOX PAD", "KEYS LEFT"). */
  deviceName(seat: number): string {
    const p = this.input.players[seat];
    if (!p?.connected) return "";
    const names: Record<string, string> = {
      xbox: "XBOX PAD",
      playstation: "PLAYSTATION PAD",
      switch: "SWITCH PAD",
      gc: "GAMECUBE PAD",
      touch: "TOUCH",
    };
    if (p.family === "keyboard") return (p.name || "KEYBOARD").toUpperCase();
    return names[p.family] ?? "PAD";
  }

  private frame(dt: number): void {
    const now = performance.now() / 1000;
    const devs = this.input.deviceList().map((d) => ({ handle: d.handle, state: d.state }));
    const merged = this.nav.readDevices(devs, now);
    const each = this.seatNav.readEach(this.input.players, now);
    // (Escape is the left keyboard half's pause and its back: in the menus it goes back)
    const nav: Nav = { ...merged, each, start: !!merged.pressed.pause && !merged.back };
    this.soundPrompt(dt, merged);
    if (!this.booted) {
      this.tapped = null;
      return;
    }
    const pairing = this.game.controls.pairing;
    if (pairing.waiting && nav.back) {
      pairing.cancel();
      this.toastUntil = 1;
      nav.back = false;
      for (const e of each) e.back = false;
    }
    if (pairing.update(now)) this.toast(pairing.message, pairing.busy ? 60 : 7);
    // taps and swipes: the touch seat's input, and everyone's
    const tp = this.tapped;
    this.tapped = null;
    if (tp) {
      const mine = each[this.touchSeat];
      for (const n of mine ? [nav, mine] : [nav]) {
        n.dx ||= tp.dx;
        n.dy ||= tp.dy;
        n.confirm ||= tp.confirm;
        n.back ||= tp.back;
      }
    }
    const touch = this.touchLive;
    if (this.root.classList.contains("touch") !== touch) this.root.classList.toggle("touch", touch);
    if (this.root.dataset.screen !== this.current) this.root.dataset.screen = this.current;
    // Start confirms in menus too
    if (merged.pressed.pause && !merged.confirm && this.current !== "match") nav.confirm = true;
    if (this.input.session) {
      nav.dx = nav.dy = 0;
      nav.confirm = nav.back = nav.start = false;
      for (const e of each) e.dx = e.dy = 0;
    }
    if ((this.overlay || this.current !== "match") && !this.input.session)
      for (const d of this.input.deviceList()) if (d.state.pressed.ok) this.game.controls.rumble.play(d.handle, "tick");
    this.online.frame(dt, nav);
    if (this.overlay) this.screens[this.overlay].update(dt, nav);
    else this.screens[this.current].update(dt, nav);
    if (this.toastUntil && performance.now() > this.toastUntil) {
      this.toastEl.classList.remove("on");
      this.toastUntil = 0;
    }
    if (this.mouseAt && performance.now() - this.mouseAt > 3000) {
      this.root.classList.add("hide-cursor");
      this.mouseAt = 0;
    }
  }

  /** The sound's own prompt, over every screen but the battle itself; any pad button tries to start it (Chromium lets
   * a standard pad's button count as a gesture, others once the page has had one). */
  private soundPrompt(dt: number, n: { pressed: Partial<Record<Action, boolean>> }): void {
    const s = this.save.settings;
    const blocked = soundBlocked();
    if (blocked && Object.values(n.pressed).some(Boolean)) pageAudio().wake();
    this.muteFor = blocked ? this.muteFor + dt : 0;
    const on =
      this.booted &&
      this.muteFor > 0.5 &&
      s.master * Math.max(s.sfx, s.music) > 0 &&
      !this.touchLive &&
      (this.current !== "match" || !!this.overlay);
    if (this.muteEl.classList.contains("on") !== on) this.muteEl.classList.toggle("on", on);
  }

  // ── settings ──

  persist(): void {
    writeSave(typeof localStorage === "undefined" ? null : localStorage, this.save);
  }

  applySettings(): void {
    const s = this.save.settings;
    this.game.aa = s.aa === "auto" ? null : s.aa;
    this.game.setQuality(s.quality, s);
    this.game.renderer.setBrightness(s.brightness * BRIGHTNESS.stops);
    this.game.fps.level = s.fps;
    this.game.feel.motion = shakeLevel(s);
    this.game.controls.rumble.level = s.rumble;
    const t = this.game.controls.touch;
    if (t) {
      t.opts = touchOpts(s);
      t.coach = s.touchCoach;
      t.onCoach = (done) => {
        this.save.settings.touchCoach = done;
        this.persist();
      };
    }
    setLevels({ master: s.master, sfx: s.sfx, music: s.music, ambience: s.ambience, voice: s.voice });
    this.game.setAnnouncer(s.commentary, s.subtitles);
  }

  setFullscreen(on: boolean): void {
    const d = document;
    try {
      if (on && !d.documentElement.requestFullscreen) return this.fsFail();
      if (on && !d.fullscreenElement) void d.documentElement.requestFullscreen().catch(() => this.fsFail());
      if (!on && d.fullscreenElement) void d.exitFullscreen?.();
    } catch {
      this.fsFail();
    }
  }

  private fsFail(): void {
    this.save.settings.fullscreen = false;
    this.toast(
      this.touchLive
        ? "NO FULLSCREEN IN THIS BROWSER: ADD TO HOME SCREEN"
        : "FULLSCREEN NEEDS A KEY OR MOUSE PRESS (OR F11)",
    );
  }

  /** Desktop builds can quit; the browser can't close its own tab. */
  get canQuit(): boolean {
    const w = window as unknown as { __TAURI__?: unknown; electron?: unknown };
    return !!w.__TAURI__ || !!w.electron || /Electron/.test(navigator.userAgent);
  }
}
