// The match HUD in the FSF LIVE broadcast identity (docs/style.md "HUD"): one 2D canvas over the whole screen
// (device px), laid out per split-screen view from the view's height. Essentials are big and still, in the corners away from the
// car: the driver plate bottom outer (P-number tab, shape, name, 10-segment health of the car's own max, weapon picture
// + ammo) with the speed beside it, the score tile top outer (points, place). One scorebug for the whole screen where
// the views meet (clock, target, everyone's score by shape, the roulette's rule) with the kill feed under it. A driver's
// own kill slides in over the plate, the mode strap sits top centre (src/app/rulesHud.ts), plus rival markers /
// off-screen arrows in their colours, damage direction arcs, the WRECKED card (who, with what, back in how long) and
// the winner card. Said once, in one place, in 24 px capitals or more at 1080p. Everything with text is a cached
// sprite (src/app/hudKit.ts): per frame the HUD mostly blits, through WebGL (src/app/hudGl.ts).
// Touch (a phone, one view; `Hud.touch`): the bottom corners belong to the thumbs, so the plate goes top left, the
// score tile top right (beside the PAUSE button), the scorebug between them, the gauge under the plate, the
// lower-third beside the gauge, the kill feed under the score tile; all inside the safe area, on a bigger
// unit (0.95% of the height) shrunk until the top row fits the width. Left-handed controls mirror it (the plate is
// always on the stick's side).
import { inSlide } from "../sim/slide.ts";
import * as THREE from "three";
import type { GameEvent, World } from "../sim/world.ts";
import type { Tuning } from "../sim/tuning.ts";
import { cueAt, isManual, revs, type Cue } from "../sim/gearbox.ts";
import { MPH, TEAM_NAMES, THING_NAMES as NAMES } from "../ui/names.ts";
import type { ViewRect } from "../view/renderer.ts";
import { HudGl, type HudCtx } from "./hudGl.ts";
import { clearOf } from "./touchMap.ts";
import type { BugInfo, RulesHud, Strap } from "./rulesHud.ts";
import {
  DIM,
  INK,
  PAPER,
  RED,
  SLAB,
  SpriteCache,
  blit,
  capH,
  easeOut,
  infinity,
  inOut,
  label,
  labelW,
  onColor,
  put,
  shape,
} from "./hudKit.ts";
import { glyph, glyphOf, hasGlyph, reach } from "./weaponGlyphs.ts";

/** The small texts' size (units): 24 px capitals in a quarter of a 1080p screen, read from a couch. */
const TXT = 6.1;
const SHIELD = "#7fc0ff";
const GREEN = "#3ddc84";
const AMBER = "#ffb020";
/** The boost is ready (as its fire: src/view/fx.ts). */
const BOOST = "#ff8a30";
/** The shift light's colour per cue (bog: the down-shift hint). */
const CUE_COL: Record<Cue, string> = {
  off: "",
  green: GREEN,
  amber: AMBER,
  shift: RED,
  limit: RED,
  bog: SHIELD,
};
const TACH = 12;
/** Seconds the card of a driver without lives stays up. */
const OUT_FOR = 5;
/** How high the tach's ramp is at its end (units). */
const RAMP = 3.4;
/** Seconds a line of the kill feed stays. */
const FEED = 3.5;
/** Segments of the health bar. */
const SEGS = 10;
const PLACE = ["1ST", "2ND", "3RD", "4TH"];

type Rect = { x: number; y: number; w: number; h: number };
type Disc = { x: number; y: number; r: number };
type View = { rect: ViewRect; car: number; cam: THREE.PerspectiveCamera; fade?: number; flying?: number };
interface Call {
  t: number;
  life: number;
  text: string;
  color: string;
}
interface FeedItem {
  t: number;
  killer: number;
  victim: number;
  weapon: string;
  /** A knockout: what actually killed the car (the killer's hit came just before). */
  forced?: string;
  /** News of the match instead of a kill ("ZED IS OUT"). */
  text?: string;
}

/** Knockouts (sim `kill.forced`): what the victim was forced into. */
const FORCED: Record<string, string> = {
  wreck: "WRECKED",
  crash: "WRECKED",
  lava: "INTO LAVA",
  ring: "INTO THE RING",
  meteor: "METEOR",
  bomb: "BOMB",
  chain: "CHAIN",
  ooze: "INTO THE OOZE",
  train: "UNDER A TRAIN",
  slide: "INTO THE AVALANCHE",
  rail: "ONTO THE TRACK",
};

/** What a car died of by its own doing or the arena's (the WRECKED card, the feed). */
const BY_ITSELF: Record<string, string> = {
  wreck: "CRASHED OUT",
  crash: "CRASHED OUT",
  lava: "INTO THE LAVA",
  ring: "OUTSIDE THE RING",
  meteor: "HIT BY A METEOR",
  bomb: "BLOWN UP BY THE BOMB",
  chain: "CAUGHT IN A BLAST",
  ooze: "INTO THE OOZE",
  train: "HIT BY A TRAIN",
  slide: "BURIED BY THE AVALANCHE",
  rail: "ONTO THE THIRD RAIL",
};

/** What another car did it with where there is no picture of it. */
const BY_OTHER: Record<string, string> = { chain: "CHAIN REACTION", bomb: "THE BOMB" };

/** Where the weapon's picture ends on its plate (units from the plate's left): short of the ammo it can carry (the
 * gatling's 100 with DOUBLE AMMO, two digits for most) and of the ∞. */
const PIC_END: Record<string, number> = { gatling: 11.4, grenade: 14, mine: 16.4, rocket: 16, pea: 16.4 };

const CORNERS = [
  [-1, -1],
  [1, -1],
  [-1, 1],
  [1, 1],
];

export class Hud {
  /** The HUD's element over the game (hide it by its style): the canvas is inside. */
  readonly canvas = document.createElement("div");
  private screen!: HTMLCanvasElement;
  private g!: HudCtx;
  /** The WebGL canvas behind `g` (src/app/hudGl.ts); null: `g` is a 2D context. */
  private gl: HudGl | null = null;
  private kit = new SpriteCache();
  private feed: FeedItem[] = [];
  private hitMark = [-9, -9, -9, -9];
  /** Each driver's last kill: when, and where it was. */
  private killMark: { t: number; x: number; y: number; z: number }[] = [];
  /** Seconds a view's WRECKED card waits: the car blowing up is what there is to see. */
  cardAfter = [0, 0, 0, 0];
  /** Each car's last upshift: when, and whether it was clean (the gauge flashes green). */
  private shiftAt: { t: number; clean: boolean }[] = [0, 1, 2, 3].map(() => ({ t: -9, clean: false }));
  private calls: Call[][] = [[], [], [], []];
  private hurtFrom: { t: number; x: number; z: number }[][] = [[], [], [], []];
  private killedBy: { t: number; by: number; weapon: string; forced?: string }[] = [];
  private scoreAt: { s: number; t: number }[] = [0, 1, 2, 3].map(() => ({ s: 0, t: -9 }));
  /** Gun Game: each car's last step on the ladder: when, and up or down. */
  private gunAt: { t: number; up: boolean }[] = [];
  /** Each car's boost: ready or not when last looked at, and since when. */
  private readyAt: { full: boolean; t: number }[] = [];
  private world: World | null = null;
  private v = new THREE.Vector3();
  private f = new THREE.Vector3();
  hurt: number[] = [0, 0, 0, 0];
  hint = "";
  help: string[] = [];
  /** The match's accent (the arena's colour in the front end's broadcast identity): callouts, kickers, the winner. */
  accent = "#ff5b14";
  /** Each car's on-screen name (the front end's tags; P1..P4 when unset). */
  names: string[] = [];
  /** Layout check (tools/hudshots.ts): when set, every panel drawn this frame as [name, view, x, y, w, h]. */
  boxes: [string, number, number, number, number, number][] | null = null;
  /**
   * The touch layout (one view): the safe-area insets and the width the PAUSE button takes in the top outer corner
   * (CSS px), whether the controls are mirrored (PAUSE top left) and where they are. Null: the pad / keyboard layout.
   */
  touch: { l: number; t: number; r: number; b: number; corner: number; lefty: boolean; discs: Disc[] } | null = null;
  /** The touch layout's top row this frame (device px): where the plate starts, the tile ends, the bug's centre. */
  private tl: { x0: number; x1: number; top: number; left: boolean } | null = null;
  private vi = -1;
  private box(name: string, x: number, y: number, w: number, h: number): void {
    this.boxes?.push([name, this.vi, Math.round(x), Math.round(y), Math.round(w), Math.round(h)]);
  }

  private label(i: number): string {
    return this.names[i] || `P${i + 1}`;
  }

  constructor(
    private T: Tuning,
    private colors: string[],
  ) {
    this.canvas.style.cssText = "position:fixed;inset:0;pointer-events:none;z-index:10";
    document.body.appendChild(this.canvas);
    this.mount(!new URLSearchParams(location.search).has("hud2d"));
  }

  /** The canvas to draw in: WebGL, or 2D where there is none (or its context is lost, or &hud2d asks for it). */
  private mount(webgl: boolean): void {
    const c = document.createElement("canvas");
    c.style.cssText = "position:absolute;inset:0;width:100%;height:100%";
    this.canvas.replaceChildren(c);
    this.screen = c;
    this.gl = null;
    this.kit.onClear = null;
    if (webgl) {
      try {
        const gl = c.getContext("webgl2", {
          alpha: true,
          antialias: false,
          depth: false,
          stencil: false,
          powerPreference: "high-performance",
        });
        if (gl) {
          this.g = this.gl = new HudGl(gl, this.kit);
          c.addEventListener("webglcontextlost", () => this.mount(false));
          return;
        }
      } catch (e) {
        console.warn("HUD in 2D:", e);
      }
      return this.mount(false);
    }
    this.g = c.getContext("2d")!;
  }

  private col(world: World, i: number): string {
    return this.colors[world.cars[i].team % this.colors.length];
  }

  /** Shape index: per team in team games (colour and shape always agree), else per car. */
  private shp(world: World, i: number): number {
    return world.cars[i].team;
  }

  /** A lower-third for view i; a newer one hurries the current one off. */
  private call(world: World, i: number, text: string, color: string): void {
    if (i < 0 || i > 3) return;
    const q = this.calls[i];
    const t = world.time;
    const cur = q[q.length - 1];
    let start = t;
    if (cur) {
      const age = t - cur.t;
      cur.life = Math.min(cur.life, Math.max(age, 0.7) + 0.3);
      start = Math.max(t, cur.t + cur.life);
    }
    q.push({ t: start, life: 1.8, text, color });
    while (q.length > 3) q.splice(1, 1);
  }

  handle(world: World, events: readonly GameEvent[]): void {
    if (world !== this.world) {
      this.world = world;
      this.feed = [];
      this.calls = [[], [], [], []];
      this.hurtFrom = [[], [], [], []];
      this.killedBy = [];
      this.scoreAt = [0, 1, 2, 3].map(() => ({ s: 0, t: -9 }));
      this.hitMark = [-9, -9, -9, -9];
      this.killMark = [];
      this.shiftAt = [0, 1, 2, 3].map(() => ({ t: -9, clean: false }));
      this.overT = undefined;
      this.gunAt = [];
      this.readyAt = [];
    }
    const t = world.time;
    for (const e of events) {
      if (e.type === "kill") {
        this.feed.push({ t, killer: e.killer, victim: e.victim, weapon: e.weapon, forced: e.forced });
        this.killedBy[e.victim] = { t, by: e.killer, weapon: e.weapon, forced: e.forced };
        if (e.killer >= 0 && e.killer !== e.victim) {
          this.killMark[e.killer] = { t, ...world.cars[e.victim].body.pos };
          this.call(
            world,
            e.killer,
            e.forced
              ? `${this.label(e.victim)} ${FORCED[e.forced] ?? e.forced.toUpperCase()}`
              : `DESTROYED ${this.label(e.victim)}`,
            this.accent,
          );
        }
      }
      if (e.type === "hit" && e.by >= 0 && e.by < 4 && e.by !== e.car) this.hitMark[e.by] = t;
      if (e.type === "shift" && e.up && e.car < 4) this.shiftAt[e.car] = { t, clean: e.clean };
      // (the ooze's ticks are the view's own green pulse: src/view/ooze.ts)
      if (e.type === "hit" && e.car < 4 && e.weapon !== "ooze") {
        this.hurt[e.car] = Math.min(1, this.hurt[e.car] + (e.dmg || 0) / 60);
        const src = e.by >= 0 && e.by !== e.car ? world.cars[e.by].body.pos : e.pos;
        const h = this.hurtFrom[e.car];
        h.push({ t, x: src.x, z: src.z });
        if (h.length > 6) h.shift();
      }
      if (e.type === "rule" && (e.what === "gunUp" || e.what === "gunDown"))
        this.gunAt[e.car] = { t, up: e.what === "gunUp" };
      // (what the straps, the clock, the scorebug's line and the chips over the cars say is not said again)
      if (e.type === "rule" && (e.what === "out" || e.what === "hill")) {
        const text = e.text.replace(/\bP([1-4])\b/g, (_m, d: string) => this.label(Number(d) - 1));
        this.feed.push({ t, killer: -1, victim: Math.max(0, e.car), weapon: "", text });
      }
    }
    this.feed = this.feed.filter((f) => t - f.t < FEED).slice(-2);
  }

  /** A battle that is only tried out (src/app/tryout.ts) drawn on the hidden canvas. */
  rehearse(world: World, views: View[], rules: RulesHud): void {
    const shown = this.canvas.style.visibility;
    this.canvas.style.visibility = "visible";
    this.draw(world, views, 0, rules);
    this.canvas.style.visibility = shown;
  }

  /** ... and forgotten. */
  forget(): void {
    this.world = null;
    this.hurt = [0, 0, 0, 0];
    // (packed in the order they are asked for: as if nobody had)
    this.kit.clear();
    this.g.clearRect(0, 0, this.screen.width, this.screen.height);
    this.gl?.flush();
  }

  draw(world: World, views: View[], dt: number, rules: RulesHud | null = null): void {
    for (let i = 0; i < 4; i++) this.hurt[i] = Math.max(0, this.hurt[i] - dt * 1.6);
    for (const q of this.calls) while (q.length && world.time - q[0].t > q[0].life) q.shift();
    // (the menus' battles run behind a hidden HUD)
    if (this.canvas.style.visibility === "hidden") return;
    const c = this.screen;
    const dpr = Math.min(2, devicePixelRatio || 1);
    const W = Math.round(window.innerWidth * dpr);
    const H = Math.round(window.innerHeight * dpr);
    if (c.width !== W || c.height !== H) {
      c.width = W;
      c.height = H;
    }
    const g = this.g;
    g.clearRect(0, 0, W, H);
    if (this.boxes) this.boxes.length = 0;
    this.vi = -1;
    const sx = W / Math.max(1, views.length ? Math.max(...views.map((v) => v.rect.x + v.rect.w)) : W);
    const n = views.length;
    const rects = views.map((v) => ({ x: v.rect.x * sx, y: v.rect.y * sx, w: v.rect.w * sx, h: v.rect.h * sx }));
    // the unit: a share of the view's height (one view gets less: it is twice as tall)
    const T = n === 1 && this.touch && world.cars[views[0].car] ? this.touch : null;
    let kT = 0;
    const unit = (r: Rect) => kT || Math.min((n === 1 ? r.h * 0.72 : r.h) / 100, r.w / 150);
    let k0 = rects.length ? unit(rects[0]) : H / 100;
    // the scorebug: one for the screen, where the views meet
    const info = rules?.bug(world, (i) => this.label(i));
    let bug = info ? this.bugSprite(world, info, k0) : null;
    let bx = W / 2;
    this.tl = null;
    if (T) {
      // touch: plate, bug and tile share the top row; the unit shrinks until they fit between the insets
      const css = W / Math.max(1, window.innerWidth);
      const id = views[0].car;
      const avail = W - (T.l + T.r + T.corner) * css;
      kT = Math.min(H * 0.0095, W / 150);
      for (let pass = 0; pass < 3; pass++) {
        bug = info ? this.bugSprite(world, info, kT) : null;
        const need = this.plate(world, id, kT, false).w + (bug?.w ?? 0) + kT * (33 + 2.8 * 2 + 2 * 2);
        if (need <= avail) break;
        kT = Math.floor(((kT * avail) / need) * 10) / 10;
      }
      k0 = kT;
      const m = k0 * 2.8;
      const x0 = (T.l + (T.lefty ? T.corner : 0)) * css + m;
      const x1 = W - (T.r + (T.lefty ? 0 : T.corner)) * css - m;
      const half = (bug?.w ?? 0) / 2;
      const pw = this.plate(world, id, k0, false).w + k0 * 2 + half;
      const tw = k0 * 33 + k0 * 2 + half;
      bx = Math.max(x0 + (T.lefty ? tw : pw), Math.min(x1 - (T.lefty ? pw : tw), W / 2));
      this.tl = { x0, x1, top: T.t * css + m, left: !T.lefty };
    }
    const by = this.tl
      ? this.tl.top
      : n === 1
        ? k0 * 2.8
        : n === 2
          ? rects[1].y - (bug?.h ?? 0) / 2
          : H / 2 - (bug?.h ?? 0) / 2;
    const bugBottom = bug ? by + bug.h : 0;
    for (let i = 0; i < views.length; i++) {
      const r = rects[i];
      g.save();
      g.beginPath();
      g.rect(r.x, r.y, r.w, r.h);
      g.clip();
      // straps go under the scorebug when it sits over this view's top centre (not where the views meet at its foot)
      const live = info?.extras.length ? k0 * 8.4 : 0;
      const under = bug && by < r.y + r.h / 2 && r.y < bugBottom && r.x < bx && r.x + r.w > bx ? bugBottom + live : 0;
      this.vi = i;
      this.box("view", r.x, r.y, r.w, r.h);
      this.view(world, views[i], r, unit(r), n, W, rules, under);
      this.vi = -1;
      g.restore();
    }
    // split lines
    const sl = Math.max(2, Math.round(H / 400));
    g.fillStyle = INK;
    if (n >= 3) g.fillRect(W / 2 - sl / 2, 0, sl, H);
    if (n >= 2) g.fillRect(0, H / 2 - sl / 2, W, sl);
    if (n === 3) this.table(world, { x: W / 2 + sl / 2, y: H / 2 + sl / 2, w: W / 2, h: H / 2 }, unit(rects[2]) * 1.5);
    let y = bugBottom;
    if (bug) {
      blit(g, bug, bx - bug.w / 2, by);
      this.box("bug", bx - bug.w / 2, by, bug.w, bug.h);
      if (info!.big && bug.meta![1]) {
        const [lx, bw] = bug.meta!;
        const col = info!.hot ? PAPER : INK;
        label(
          g,
          this.kit,
          "bs",
          k0 * 8,
          col,
          info!.big,
          Math.round(bx - bug.w / 2) + lx + bw / 2,
          by + bug.h / 2,
          "c",
          "m",
        );
      }
      y += k0 * 0.8;
      y = this.extras(info!, bx, y, k0);
    }
    // kill feed: under the scorebug (3-4 views), the top view's bottom right (2), top left (1)
    if (this.tl)
      this.killFeed(
        world,
        this.tl.left ? this.tl.x1 : this.tl.x0,
        this.tl.top + k0 * 13 + k0 * (world.match.gun ? 2.8 : 0.8),
        k0,
        this.tl.left ? "r" : "l",
        1,
      );
    else if (n === 2) this.killFeed(world, W - k0 * 2.8, rects[1].y - k0 * 2.8, k0, "r", -1);
    else if (n === 1) this.killFeed(world, k0 * 2.8, k0 * 2.8, k0, "l", 1);
    else this.killFeed(world, bx, y, k0, "c", 1, k0 * 74);
    if (this.hint) {
      const s = this.chip(this.hint, PAPER, H / 33, this.accent);
      blit(g, s, W / 2 - s.w / 2, H - s.h - H / 50);
    }
    if (this.help.length) this.helpPanel(W, H);
    this.gl?.flush();
  }

  /** A one-line slab: text on the dark slab with a coloured bar at the left. */
  private chip(text: string, color: string, px: number, bar: string): ReturnType<SpriteCache["text"]> {
    const p = Math.round(px);
    const key = `ch|${text}|${color}|${p}|${bar}`;
    const hit = this.kit.get(key);
    if (hit) return hit;
    const w = Math.ceil(labelW(this.kit, "bs", p, text) + p * 0.9);
    const h = Math.ceil(p * 1.2);
    return this.kit.panel(key, w, h, (c) => {
      c.fillStyle = SLAB;
      c.fillRect(0, 0, w, h);
      c.fillStyle = bar;
      c.fillRect(0, 0, Math.max(2, p * 0.18), h);
      put(c, "bs", p, color, text, p * 0.5, h / 2, "l", "m");
    });
  }

  /** The scorebug: the clock (or overtime), "FIRST TO n" and everyone's score by shape. The game's name and its rules
   * are the opening's (src/ui/scenes.ts), Gun Game's ladder is on the score tiles. */
  private bugSprite(world: World, B: BugInfo, k: number) {
    const stock = world.rules.mode === "stock";
    const teams = world.T.rules.teams;
    const kills = world.T.rules.killsToWin;
    const ids = teams ? [...new Set(world.cars.map((c) => c.team))].sort() : world.cars.map((c) => c.id);
    const scores = ids.map((i) =>
      stock && !teams ? world.match.lives[i] : teams ? world.teamScore(i) : world.mods.shown(world.cars[i]),
    );
    // the clock ticks every second: its slab is in the sprite, its digits are drawn live (meta: slab x, width)
    const clock = /[^0-9]/.test(B.big) ? B.big.replace(/[0-9]/g, "0") : "";
    const goal = stock || world.match.gun || kills <= 0 ? "" : `FIRST TO ${kills}`;
    const key = `bug|${Math.round(k * 10)}|${goal}|${clock}|${B.hot}|${scores.join(",")}|${ids.join(",")}|${this.accent}`;
    const hit = this.kit.get(key);
    if (hit) return hit;
    const h = Math.ceil(k * 9.6);
    const pad = k * 1.6;
    const px = k * TXT;
    const sh = k * 3.4;
    const bigW = clock ? Math.ceil(labelW(this.kit, "bs", k * 8, clock) + pad * 2) : 0;
    const goalW = goal ? Math.ceil(labelW(this.kit, "bs", px, goal) + pad * 1.6) : 0;
    const cells = scores.map((v) => sh + k + labelW(this.kit, "bs", px, String(v)) + k * 2.6);
    const w = bigW + goalW + Math.ceil(cells.reduce((a, b) => a + b, 0) + pad * 0.6);
    const s = this.kit.panel(key, w, h, (c) => {
      c.fillStyle = SLAB;
      c.fillRect(0, 0, w, h);
      if (clock) {
        c.fillStyle = B.hot ? RED : PAPER;
        c.fillRect(0, 0, bigW, h);
      }
      if (goal) put(c, "bs", px, this.accent, goal, bigW + pad, h / 2, "l", "m");
      let x = bigW + goalW + pad;
      ids.forEach((id, j) => {
        const col = this.colors[(teams ? id : world.cars[id].team) % this.colors.length];
        shape(c, teams ? id : this.shp(world, id), x + sh / 2, h / 2, sh, col);
        put(c, "bs", px, PAPER, String(scores[j]), x + sh + k, h / 2, "l", "m");
        x += cells[j];
      });
    });
    s.meta = [0, bigW];
    return s;
  }

  /** The roulette's rule and its seconds, once for everybody. */
  private extras(B: BugInfo, cx: number, y: number, k: number): number {
    for (const e of B.extras) y = this.line(e.text, e.color, cx, y, k) + k * 0.6;
    return y;
  }

  /** A line of the condensed face on a slab, centred on cx; returns where it ends. */
  private line(text: string, color: string, cx: number, y: number, k: number): number {
    const px = Math.round(k * TXT);
    const w = Math.ceil(labelW(this.kit, "bs", px, text) + k * 3.2);
    const s = this.kit.panel(`ln|${px}|${text}|${color}`, w, Math.ceil(k * 7), (c) => {
      c.fillStyle = SLAB;
      c.fillRect(0, 0, w, k * 7);
      put(c, "bs", px, color, text, w / 2, k * 3.5, "c", "m");
    });
    blit(this.g, s, cx - s.w / 2, y);
    this.box("line", cx - s.w / 2, y, s.w, s.h);
    return y + s.h;
  }

  private killFeed(
    world: World,
    x: number,
    y: number,
    k: number,
    align: "l" | "c" | "r",
    dir: 1 | -1,
    max = k * 110,
  ): void {
    const g = this.g;
    const t = world.time;
    for (const f of dir > 0 ? this.feed : [...this.feed].reverse()) {
      const s = this.feedSprite(world, f, k, max);
      const a = inOut(t - f.t, FEED, 0.2, 0.5);
      if (a <= 0) continue;
      g.globalAlpha = a;
      const sx = align === "l" ? x : align === "c" ? x - s.w / 2 : x - s.w;
      const slide = (1 - easeOut((t - f.t) / 0.2)) * k * 3 * (align === "r" ? 1 : -1);
      blit(g, s, sx + (align === "c" ? 0 : slide), dir > 0 ? y : y - s.h);
      this.box("feed", sx, dir > 0 ? y : y - s.h, s.w, s.h);
      y += (s.h + k * 0.5) * dir;
    }
    g.globalAlpha = 1;
  }

  /** A line of the feed as a sentence: KRIS WRECKED ZED, JO CRASHED OUT (no wider than `max`: long names go smaller). */
  private feedSprite(world: World, f: FeedItem, k: number, max: number) {
    const self = f.killer < 0 || f.killer === f.victim;
    const verb = f.text ?? (self ? (BY_ITSELF[f.weapon] ?? "SELF-DESTRUCTED") : "WRECKED");
    const kn = self ? this.label(f.victim) : this.label(f.killer);
    const vn = self ? "" : this.label(f.victim);
    const key = `fd|${f.weapon}|${hasGlyph(glyphOf(f.weapon))}|${Math.round(k * 10)}|${Math.round(max)}|${f.killer}|${f.victim}|${verb}|${kn}|${vn}`;
    const hit = this.kit.get(key);
    if (hit) return hit;
    const parts: { t: string; car: number }[] = f.text
      ? [{ t: f.text, car: -1 }]
      : [{ t: kn, car: self ? f.victim : f.killer }, { t: verb, car: -1 }, ...(self ? [] : [{ t: vn, car: f.victim }])];
    const wide = (u: number) =>
      parts.reduce((a, p) => a + labelW(this.kit, "bs", u * TXT, p.t) + u * (p.car < 0 ? 1.6 : 6), u * 1.6);
    const ic = !f.text && hasGlyph(glyphOf(f.weapon)) ? glyphOf(f.weapon) : "";
    const iw = ic ? 13.6 : 0;
    const u = k * Math.min(1, max / (wide(k) + iw * k));
    const w = Math.ceil(wide(u) + iw * u + 2);
    const h = Math.ceil(u * 7);
    return this.kit.panel(key, w, h, (c) => {
      c.fillStyle = SLAB;
      c.fillRect(0, 0, w, h);
      let x = u * 1.6;
      for (const p of parts) {
        if (p.car >= 0) {
          shape(c, this.shp(world, p.car), x + u * 1.7, h / 2, u * 3.4, this.col(world, p.car));
          x += u * 4.4;
        }
        put(c, "bs", u * TXT, p.car < 0 && !f.text ? DIM : PAPER, p.t, x, h / 2, "l", "m");
        x += labelW(this.kit, "bs", u * TXT, p.t) + u * 1.6;
      }
      if (ic) glyph(c, ic, this.beam(ic), w - (iw * u) / 2, h / 2, u * 0.098, true);
    });
  }

  /** The colour a weapon's pickup glows in (the arena's own ways to die: red). */
  private beam(kind: string): string {
    return (this.T.weapons as Record<string, { color?: string }>)[kind]?.color ?? RED;
  }

  /** A weapon's picture in its colour, cut off by the box: its telling part at `at` px in, `u` px to a unit. */
  private cropped(
    c: CanvasRenderingContext2D,
    kind: string,
    x: number,
    y: number,
    w: number,
    h: number,
    u: number,
    at: number,
  ): void {
    c.save();
    c.beginPath();
    c.rect(x, y, w, h);
    c.clip();
    glyph(c, kind, this.beam(kind), x + at, y + h / 2, u);
    c.restore();
  }

  private view(
    world: World,
    view: View,
    r: Rect,
    k: number,
    n: number,
    W: number,
    rules: RulesHud | null,
    under: number,
  ): void {
    const g = this.g;
    const id = view.car;
    const car = world.cars[id];
    if (!car) return;
    const t = world.time;
    const m = k * 2.8;
    const tl = this.tl;
    const left = tl ? tl.left : n < 3 || r.x + r.w / 2 < W / 2;
    const scoreLeft = tl ? !tl.left : n <= 2 ? false : left;
    if (view.fade) {
      g.fillStyle = `rgba(0,0,0,${view.fade})`;
      g.fillRect(r.x, r.y, r.w, r.h);
    }
    // the world's own markers first (under the panels)
    if (rules && this.wreckedFor(world, id) <= 0) rules.drawWorld(g, this.kit, world, id, view.cam, r, k);
    // (under a WRECKED card there is nobody to look for, and no label to cover)
    const out = this.wreckedFor(world, id);
    if (out <= 0) this.rivals(world, view, r, k, rules);
    this.damage(world, view, r, k);
    // a kill: four strokes that slam in on where it was, in the match's colour
    const km = this.killMark[id];
    const kt = km ? t - km.t : 9;
    if (kt < 0.5 && car.alive) {
      const p = this.v.set(km.x, km.y + 0.6, km.z).project(view.cam);
      const on = p.z < 1 && Math.abs(p.x) < 0.9 && Math.abs(p.y) < 0.8;
      const cx = r.x + r.w * (on ? 0.5 + p.x / 2 : 0.5),
        cy = r.y + r.h * (on ? 0.5 - p.y / 2 : 0.45);
      const slam = easeOut(kt / 0.09),
        s = k * (17 - 8.5 * slam + kt * 5);
      g.globalAlpha = Math.min(1, (0.5 - kt) / 0.2);
      for (const [w, col] of [
        [k * 2.1, INK],
        [k * 1.2, kt < 0.07 ? PAPER : this.accent],
      ] as const) {
        g.strokeStyle = col;
        g.lineWidth = Math.max(2, w);
        g.beginPath();
        for (const [dx, dy] of CORNERS) {
          g.moveTo(cx + dx * s * 0.45, cy + dy * s * 0.45);
          g.lineTo(cx + dx * s, cy + dy * s);
        }
        g.stroke();
      }
      g.globalAlpha = 1;
    }
    // hit marker
    const hm = t - this.hitMark[id];
    if (hm < 0.22 && kt > 0.5) {
      const cx = r.x + r.w / 2,
        cy = r.y + r.h * 0.45;
      g.strokeStyle = `rgba(242,239,232,${1 - hm / 0.22})`;
      g.lineWidth = Math.max(2, k * 0.5);
      const s = k * (2.4 + hm * 8);
      g.beginPath();
      for (const [dx, dy] of CORNERS) {
        g.moveTo(cx + dx * s * 0.5, cy + dy * s * 0.5);
        g.lineTo(cx + dx * s, cy + dy * s);
      }
      g.stroke();
    }
    // on the way to the respawn point the view clears and the card moves up out of it
    const go = easeOut((view.flying ?? 0) / 0.3);
    if (out > 0) {
      g.fillStyle = `rgba(10,11,15,${(0.42 - 0.34 * go) * out})`;
      g.fillRect(r.x, r.y, r.w, r.h);
    }
    // the driver plate, bottom outer corner
    const plate = this.plate(world, id, k, !left);
    const px = Math.round(tl ? (left ? tl.x0 : tl.x1 - plate.w) : left ? r.x + m : r.x + r.w - m - plate.w);
    const py = Math.round(tl ? tl.top : r.y + r.h - m - plate.h);
    blit(g, plate, px, py);
    this.box("plate", px, py, plate.w, plate.h);
    this.health(world, id, k, px, py, plate.meta![0], plate.meta![1]);
    if (car.dash) this.charge(world, id, k, px + plate.meta![0], py + plate.h, plate.meta![1]);
    // (touch: under the plate, on its outer edge; the lower-third goes beside it)
    const gw = tl ? this.gaugeSprite(k, isManual(car.T.car)).w + Math.ceil(k * 0.6) : 0;
    if (tl) this.gauge(world, id, k, left ? px : px + plate.w, py + plate.h + Math.ceil(k * 0.6), !left);
    else this.gauge(world, id, k, left ? px + plate.w + Math.ceil(k * 0.6) : px - Math.ceil(k * 0.6), py, !left);
    if (car.ammo >= 0 && !(car.weapon !== "pea" && !world.mods.usesAmmo())) {
      const low = car.weapon !== "pea" && car.ammo <= Math.max(2, world.T.weapons[car.weapon].ammo / 5);
      label(
        g,
        this.kit,
        "bs",
        k * 9,
        low ? "#ffb020" : PAPER,
        String(car.ammo),
        px + plate.meta![2],
        py + (plate.h - capH("bs", k * 9)) / 2,
        "r",
        "t",
        k * 0.9,
      );
    }
    // the lower-third
    const q = this.calls[id];
    const cur = q?.[0];
    if (cur && t >= cur.t) {
      const a = inOut(t - cur.t, cur.life, 0.22, 0.28);
      const s = this.lowerThird(cur, k);
      const lx = tl ? (left ? px + gw : px + plate.w - gw - s.w) : left ? r.x + m : r.x + r.w - m - s.w;
      const slide = (1 - a) * (s.w + (tl ? (left ? lx - r.x : r.x + r.w - lx - s.w) : m));
      const ly = tl ? py + plate.h + Math.ceil(k * 0.8) : py - k * 1.4 - s.h;
      g.globalAlpha = Math.min(1, a * 1.5);
      blit(g, s, left ? lx - slide : lx + slide, ly);
      if (a >= 1) this.box("lower3rd", lx, ly, s.w, s.h);
      g.globalAlpha = 1;
    }
    // the score tile, top outer corner
    this.score(world, id, r, k, scoreLeft, m);
    // mode straps, top centre
    let sy = Math.max(r.y + m, under + k * 0.8);
    sy = this.slide(world, car, r.x + r.w / 2, sy, k, r.w * 0.58);
    if (rules) {
      const straps = rules.straps(world, id, (i) => this.label(i)).slice(0, 2);
      for (const st of straps) sy = this.strap(st, r.x + r.w / 2, sy, k, t, r.w * 0.58);
    }
    if (world.over) this.winner(world, id, r, k);
    else if (out > 0) this.wrecked(world, id, r, k, out, go, sy);
    else if (world.match.gun) this.rung(world, id, r, k);
  }

  /** The plate's still parts as a sprite; meta = [body x, body width, ammo right x] for the live parts. */
  private plate(world: World, id: number, k: number, mirror: boolean) {
    const car = world.cars[id];
    const col = this.col(world, id);
    const inf = car.ammo < 0 || (car.weapon !== "pea" && !world.mods.usesAmmo());
    const name = this.label(id);
    const key = `pl|${Math.round(k * 10)}|${id}|${name}|${col}|${car.weapon}|${inf}|${mirror}|${hasGlyph(car.weapon)}`;
    const hit = this.kit.get(key);
    if (hit) return hit;
    const H = Math.ceil(k * 13);
    const tabW = Math.ceil(k * 10);
    const bodyW = Math.ceil(Math.max(k * 32, labelW(this.kit, "bs", k * TXT, name) + k * 7.4));
    const gap = Math.ceil(k * 0.6);
    const wpnW = Math.ceil(k * 1.4 + k * 8.6 + k * 1.2 + labelW(this.kit, "bs", k * 9, "000") + k * 1.8);
    const w = tabW + bodyW + gap + wpnW;
    const bx = mirror ? wpnW + gap : tabW;
    const wx = mirror ? 0 : tabW + bodyW + gap;
    const ax = wx + wpnW - k * 1.8;
    const s = this.kit.panel(key, w, H, (c) => {
      const tx = mirror ? wpnW + gap + bodyW : 0;
      // tab: the number on the player's colour
      c.fillStyle = col;
      c.fillRect(tx, 0, tabW, H);
      put(c, "bs", k * 10.5, onColor(col), String(id + 1), tx + tabW / 2, H / 2, "c", "m");
      // body: shape + name (the bar's box is left open for its own sprites: `health`)
      c.fillStyle = SLAB;
      const hb = this.barBox(k, bx, bodyW);
      c.fillRect(bx, 0, bodyW, hb.y);
      c.fillRect(bx, hb.y, hb.x - bx, hb.h);
      c.fillRect(hb.x + hb.w, hb.y, bx + bodyW - hb.x - hb.w, hb.h);
      c.fillRect(bx, hb.y + hb.h, bodyW, H - hb.y - hb.h);
      shape(c, this.shp(world, id), bx + k * 3.1, k * 1.2 + capH("bs", k * TXT) / 2, k * 3.2, col);
      put(c, "bs", k * TXT, PAPER, name, bx + k * 5.6, k * 1.2, "l", "t");
      // weapon: its picture and the ammo
      c.fillStyle = SLAB;
      c.fillRect(wx, 0, wpnW, H);
      const u = k * 0.225;
      const at = k * (PIC_END[car.weapon] ?? 15.2) - reach(car.weapon) * u;
      this.cropped(c, car.weapon, wx, 0, wpnW, H, u, at);
      if (inf) infinity(c, ax - k * 4.56, H / 2, k * 8.4, PAPER);
    });
    s.meta = [bx, bodyW, ax];
    return s;
  }

  /** The health bar inside a plate (plate coordinates): the segments' corner x0, y0 and size, and the whole-pixel
   * box round them that the plate leaves open (x, y, w, h). */
  private barBox(k: number, bx: number, bodyW: number) {
    const x0 = bx + k * 1.6,
      x1 = bx + bodyW - k * 1.6,
      y0 = k * 6.8,
      bh = k * 4.6;
    const x = Math.floor(x0),
      y = Math.floor(y0);
    return { x0, y0, bh, len: x1 - x0, x, y, w: Math.ceil(x1) - x, h: Math.ceil(y0 + bh) - y };
  }

  /** The bar's box as a sprite: the plate's slab, the ten empty segments and, with a colour, all ten lit over them
   * (drawn in the order `health` used to draw them every frame). */
  private barSprite(k: number, bodyW: number, lit: string) {
    const key = `hb|${k}|${bodyW}|${lit}`;
    const hit = this.kit.get(key);
    if (hit) return hit;
    const B = this.barBox(k, 0, bodyW);
    return this.kit.panel(key, B.w, B.h, (c) => {
      c.fillStyle = SLAB;
      c.fillRect(0, 0, B.w, B.h);
      const sg = k * 0.4,
        sw = (B.len - sg * (SEGS - 1)) / SEGS;
      c.fillStyle = "rgba(242,239,232,0.13)";
      for (let s = 0; s < SEGS; s++) c.fillRect(B.x0 - B.x + s * (sw + sg), B.y0 - B.y, sw, B.bh);
      if (!lit) return;
      c.fillStyle = lit;
      for (let s = 0; s < SEGS; s++) c.fillRect(B.x0 - B.x + s * (sw + sg), B.y0 - B.y, sw, B.bh);
    });
  }

  /** The live part of the plate: the 10-segment bar (of the car's own max), shield frame. The bar is
   * two blits (the lit sprite up to the last whole segment, cut in the gap after it, the empty one from there) and
   * one rect for the part segment: it was twenty rects a frame per view, a quarter of the HUD's canvas calls. */
  private health(world: World, id: number, k: number, px: number, py: number, bx: number, bodyW: number): void {
    const g = this.g;
    const car = world.cars[id];
    const t = world.time;
    const hpk = Math.max(0, Math.min(1, car.hp / car.T.car.hp));
    const low = hpk <= 0.25 && car.alive;
    const phase = low && t % 0.5 < 0.25;
    const x0 = px + bx + k * 1.6,
      x1 = px + bx + bodyW - k * 1.6,
      y0 = py + k * 6.8,
      bh = k * 4.6;
    const hc = !car.alive ? DIM : low ? (phase ? "#7a1810" : RED) : hpk <= 0.5 ? AMBER : GREEN;
    const segs = SEGS,
      sg = k * 0.4,
      sw = (x1 - x0 - sg * (segs - 1)) / segs;
    const B = this.barBox(k, bx, bodyW);
    const shield = t < car.shieldUntil;
    // (the shield's frame goes under the segments, and a tiny view's gaps hold no whole pixel to cut in: drawn out)
    if (shield || sg < 1.5) {
      g.fillStyle = SLAB;
      g.fillRect(px + B.x, py + B.y, B.w, B.h);
      if (shield) {
        const fw = Math.max(2, k * 0.45);
        g.fillStyle = SHIELD;
        g.fillRect(x0 - k * 0.6, y0 - k * 0.6, x1 - x0 + k * 1.2, fw);
        g.fillRect(x0 - k * 0.6, y0 + bh + k * 0.6 - fw, x1 - x0 + k * 1.2, fw);
        g.fillRect(x0 - k * 0.6, y0 - k * 0.6, fw, bh + k * 1.2);
        g.fillRect(x1 + k * 0.6 - fw, y0 - k * 0.6, fw, bh + k * 1.2);
      }
      g.fillStyle = "rgba(242,239,232,0.13)";
      for (let s = 0; s < segs; s++) g.fillRect(x0 + s * (sw + sg), y0, sw, bh);
      g.fillStyle = hc;
      for (let s = 0; s < segs; s++) {
        const f = Math.max(0, Math.min(1, hpk * segs - s));
        if (f > 0) g.fillRect(x0 + s * (sw + sg), y0, sw * f, bh);
      }
      return;
    }
    const whole = Math.min(segs, Math.floor(hpk * segs));
    const cut = whole >= segs ? B.w : whole ? Math.ceil(B.x0 - B.x + (whole - 1) * (sw + sg) + sw) : 0;
    const ox = px + B.x,
      oy = py + B.y;
    if (cut > 0) {
      const on = this.barSprite(k, bodyW, hc);
      g.drawImage(on.c, on.sx, on.sy, cut, B.h, ox, oy, cut, B.h);
    }
    if (cut < B.w) {
      const off = this.barSprite(k, bodyW, "");
      g.drawImage(off.c, off.sx + cut, off.sy, B.w - cut, B.h, ox + cut, oy, B.w - cut, B.h);
      const f = Math.max(0, Math.min(1, hpk * segs - whole));
      if (f > 0) {
        g.fillStyle = hc;
        g.fillRect(x0 + whole * (sw + sg), y0, sw * f, bh);
      }
    }
  }

  /** The boost, along the foot of the plate under the health: it fills, flashes once as it is ready and then stays lit. */
  private charge(world: World, id: number, k: number, x: number, bottom: number, w: number): void {
    const g = this.g;
    const c = world.cars[id].dash!.charge;
    const t = world.time;
    const at = (this.readyAt[id] ??= { full: c >= 1, t: -9 });
    if (c >= 1 !== at.full) [at.full, at.t] = [c >= 1, c >= 1 ? t : -9];
    const h = Math.max(3, Math.round(k * 1.2)),
      y = bottom - h;
    g.fillStyle = "rgba(242,239,232,0.13)";
    g.fillRect(x, y, w, h);
    const age = t - at.t;
    g.fillStyle = c < 1 ? "rgba(242,239,232,0.62)" : age < 0.12 ? PAPER : BOOST;
    g.fillRect(x, y, w * c, h);
    if (c < 1 || age > 0.5) return;
    g.strokeStyle = BOOST;
    g.globalAlpha = 1 - age / 0.5;
    g.lineWidth = Math.max(2, k * 0.6);
    const grow = easeOut(age / 0.5) * k * 1.6;
    g.strokeRect(x - grow, y - grow, w + grow * 2, h + grow * 2);
    g.globalAlpha = 1;
  }

  /** The gauge's still parts (slab, MPH, empty tach slots); meta = [speed right x, tile x, tile w, tach x0, x1]. The
   * speed says MPH and its tach is a ramp: nothing in it can be taken for the health bar. */
  private gaugeSprite(k: number, manual: boolean) {
    const key = `gg|${Math.round(k * 10)}|${manual}`;
    const hit = this.kit.get(key);
    if (hit) return hit;
    const H = Math.ceil(k * 13);
    const pad = k * 1.4;
    const numW = labelW(this.kit, "bs", k * 9, "000");
    const unitW = labelW(this.kit, "bs", k * TXT, "MPH");
    // a manual box's gear tile (the shift light)
    const tile = manual ? Math.ceil(k * 7) : 0;
    const w = Math.ceil(pad + numW + k * 0.9 + unitW + (manual ? k * 1.2 + tile : 0) + pad);
    const sx = pad + numW;
    const tx = w - pad - tile;
    const G = this.T.gearbox;
    const s = this.kit.panel(key, w, H, (c) => {
      c.fillStyle = SLAB;
      c.fillRect(0, 0, w, H);
      put(c, "bs", k * TXT, PAPER, "MPH", sx + k * 0.9, k * 1.2 + capH("bs", k * 9), "l", "b");
      // empty tach slots, the zones marked under them on a manual box
      this.tachSegs(c, k, pad, w - pad, H - k * 1.3 - RAMP * k, () => "rgba(242,239,232,0.13)");
      if (!manual) return;
      const zone = (z: number) => (z > G.cleanRev ? RED : z > G.amberRev ? AMBER : z > G.greenRev ? GREEN : "");
      this.tachSegs(c, k, pad, w - pad, H - k, zone, Math.max(1, k * 0.35));
      c.fillStyle = "rgba(242,239,232,0.13)";
      c.fillRect(tx, k * 1, tile, tile);
    });
    s.meta = [sx, tx, tile, pad, w - pad];
    return s;
  }

  /** TACH segments from x0 to x1 at y, coloured by the zone (0..1) each one ends at: a ramp RAMP units high at its
   * end, or all `flat` high. */
  private tachSegs(
    c: CanvasRenderingContext2D,
    k: number,
    x0: number,
    x1: number,
    y: number,
    col: (z: number) => string,
    flat = 0,
  ): void {
    const sg = k * 0.35,
      sw = (x1 - x0 - sg * (TACH - 1)) / TACH;
    for (let i = 0; i < TACH; i++) {
      const cc = col((i + 1) / TACH);
      if (!cc) continue;
      c.fillStyle = cc;
      const h = flat || k * RAMP * (0.3 + (0.7 * i) / (TACH - 1));
      c.fillRect(x0 + i * (sw + sg), flat ? y : y + k * RAMP - h, sw, h);
    }
  }

  /** A lit tach bar (all segments, cut to the revs when drawn): plain, in its zones' colours, or all red. */
  private tachLit(k: number, w: number, mode: "auto" | "zones" | "red") {
    const key = `gt|${Math.round(k * 10)}|${w}|${mode}`;
    const G = this.T.gearbox;
    return (
      this.kit.get(key) ??
      this.kit.panel(key, w, Math.ceil(k * RAMP), (c) =>
        this.tachSegs(c, k, 0, w, 0, (z) =>
          mode === "auto"
            ? PAPER
            : mode === "red" || z > G.cleanRev
              ? RED
              : z > G.amberRev
                ? AMBER
                : z > G.greenRev
                  ? GREEN
                  : PAPER,
        ),
      )
    );
  }

  /** The gear tile when lit (the cue's colour) or with an arrow: the numeral, the up / down arrow. */
  private gearTile(k: number, size: number, gear: string, color: string, arrow: number) {
    const key = `gl|${Math.round(k * 10)}|${gear}|${color}|${arrow}`;
    const hit = this.kit.get(key);
    if (hit) return hit;
    return this.kit.panel(key, size, size, (c) => {
      if (color) {
        c.fillStyle = color;
        c.fillRect(0, 0, size, size);
      }
      const gc = color ? INK : PAPER;
      put(c, "bs", k * 6, gc, gear, size / 2 - (arrow ? k * 1.2 : 0), size / 2, "c", "m");
      if (arrow) {
        const ax = size - k * 1.7,
          ay = size / 2,
          a = k * 1.1;
        c.fillStyle = gc;
        c.beginPath();
        c.moveTo(ax - a, ay - arrow * a * 0.6);
        c.lineTo(ax + a, ay - arrow * a * 0.6);
        c.lineTo(ax, ay + arrow * a * 0.9);
        c.closePath();
        c.fill();
      }
    });
  }

  /**
   * The speedometer beside the plate (inner side): speed, the gear on its tile and a tach bar. A manual box's tile and
   * tach are its shift light: green, amber, red with an up arrow at the shift point (the tach flashing red), flashing
   * on the limiter, blue with a down arrow when it bogs; a clean upshift flashes the gauge green. Auto boxes show gear
   * and revs, no cue. Six blits a frame (slab, three digits, tile, tach).
   */
  private gauge(world: World, id: number, k: number, x: number, py: number, mirror: boolean): void {
    const g = this.g;
    const car = world.cars[id];
    const b = car.body;
    const t = world.time;
    const C = car.T.car;
    const manual = isManual(C);
    const s = this.gaugeSprite(k, manual);
    const gx = Math.round(mirror ? x - s.w : x);
    const [sx, tx, tile, x0, x1] = s.meta!;
    if (!car.alive) g.globalAlpha = 0.45;
    blit(g, s, gx, py);
    this.box("gauge", gx, py, s.w, s.h);
    const v = car.alive ? Math.hypot(b.vel.x, b.vel.y, b.vel.z) : 0;
    const mph = Math.min(999, Math.round(v * MPH * this.T.car.hudSpeedScale));
    label(g, this.kit, "bs", k * 9, PAPER, String(mph), gx + sx, py + k * 1.2, "r", "t");
    const n = car.alive ? Math.max(0, revs(C, car.T.gearbox, b)) : 0;
    const cue: Cue = car.alive ? cueAt(C, car.T.gearbox, b.gear, n) : "off";
    const fast = t % 0.16 < 0.08;
    const lit = cue !== "off" && (cue !== "limit" || fast);
    const arrow = cue === "shift" || cue === "limit" ? -1 : cue === "bog" ? 1 : 0;
    if (tile)
      blit(
        g,
        this.gearTile(k, tile, b.reversing ? "R" : String(b.gear), lit ? CUE_COL[cue] : "", arrow),
        gx + tx,
        py + k * 1,
      );
    // the tach, lit up to the revs (all red, flashing, at the shift point / on the limiter)
    const red = cue === "limit" ? fast : cue === "shift" ? t % 0.5 < 0.3 : false;
    const bar = this.tachLit(k, Math.round(x1 - x0), !manual ? "auto" : red ? "red" : "zones");
    const cut = Math.round(bar.w * Math.min(1, n));
    if (cut > 0)
      g.drawImage(
        bar.c,
        bar.sx,
        bar.sy,
        cut,
        bar.h,
        gx + Math.round(x0),
        py + Math.round(s.h - k * (1.3 + RAMP)),
        cut,
        bar.h,
      );
    g.globalAlpha = 1;
    const sa = this.shiftAt[id];
    const age = t - sa.t;
    if (sa.clean && age < 0.45 && age >= 0) {
      g.strokeStyle = GREEN;
      g.globalAlpha = 1 - age / 0.45;
      g.lineWidth = Math.max(2, k * 0.6);
      const grow = easeOut(age / 0.45) * k * 1.2;
      g.strokeRect(gx - grow, py - grow, s.w + grow * 2, s.h + grow * 2);
      g.globalAlpha = 1;
    }
  }

  /** The driver's own kill, in one line. */
  private lowerThird(cur: Call, k: number) {
    const px = Math.round(k * 6.8);
    const key = `lt|${px}|${cur.text}|${cur.color}`;
    const hit = this.kit.get(key);
    if (hit) return hit;
    const w = Math.ceil(labelW(this.kit, "bs", px, cur.text) + k * 4.6);
    const h = Math.ceil(k * 7.8);
    return this.kit.panel(key, w, h, (c) => {
      c.fillStyle = PAPER;
      c.fillRect(0, 0, w, h);
      c.fillStyle = cur.color;
      c.fillRect(0, 0, k * 1.2, h);
      put(c, "bs", px, INK, cur.text, k * 2.9, h / 2, "l", "m");
    });
  }

  private score(world: World, id: number, r: Rect, k: number, onLeft: boolean, m: number): void {
    const g = this.g;
    const car = world.cars[id];
    const R = world.rules;
    const teams = world.T.rules.teams;
    const stock = R.mode === "stock";
    const gun = world.match.gun;
    const val = stock ? world.match.lives[id] : teams ? world.teamScore(car.team) : world.mods.shown(car);
    const mine = teams ? world.teamScore(car.team) : car.score;
    let place = 1;
    let tie = false;
    if (!stock) {
      const others = teams
        ? [...new Set(world.cars.map((c) => c.team))].filter((t) => t !== car.team).map((t) => world.teamScore(t))
        : world.cars.filter((o) => o.id !== id).map((o) => o.score);
      for (const s of others) {
        if (s > mine) place++;
        else if (s === mine) tie = true;
      }
    }
    const place_ = stock ? "LIVES" : `${tie ? "=" : ""}${PLACE[Math.min(3, place - 1)]}`;
    const col = this.col(world, id);
    const num = String(val);
    const ladder = gun ? gun.ladder.length : 0;
    const key = `sc|${Math.round(k * 10)}|${num}|${place_}|${ladder}|${col}|${onLeft}|${this.accent}`;
    const s = this.kit.get(key) ?? this.scoreSprite(key, k, num, place_, col, onLeft, val, ladder);
    const x = this.tl ? (onLeft ? this.tl.x0 : this.tl.x1 - s.w) : onLeft ? r.x + m : r.x + r.w - m - s.w;
    const y = this.tl ? this.tl.top : r.y + m;
    blit(g, s, x, y);
    this.box("score", x, y, s.w, s.h);
    // a flash round the number when it changes
    const sa = this.scoreAt[id];
    if (sa.s !== val) {
      if (sa.t > -9 || val !== 0) sa.t = world.time;
      sa.s = val;
    }
    const age = world.time - sa.t;
    if (age < 0.7) {
      g.strokeStyle = this.accent;
      g.globalAlpha = 1 - age / 0.7;
      g.lineWidth = Math.max(2, k * 0.7);
      const grow = easeOut(age / 0.7) * k * 1.6;
      g.strokeRect(x - grow, y - grow, s.w + grow * 2, s.h + grow * 2);
      g.globalAlpha = 1;
    }
  }

  /** The score and the place (or LIVES); Gun Game: the ladder as pips along the bottom. */
  private scoreSprite(
    key: string,
    k: number,
    num: string,
    place: string,
    col: string,
    onLeft: boolean,
    at: number,
    ladder: number,
  ) {
    const H = Math.ceil(k * 13);
    const h = H + (ladder ? Math.ceil(k * 2.6) : 0);
    const numW = Math.ceil(Math.max(k * 12.5, labelW(this.kit, "bs", k * 12, num) + k * 3.4));
    const edge = Math.ceil(k * 1);
    const lw = Math.ceil(labelW(this.kit, "bs", k * 6.6, place) + k * 3.2);
    const w = lw + numW + edge;
    return this.kit.panel(key, w, h, (c) => {
      const nx = onLeft ? edge : lw;
      c.fillStyle = SLAB;
      c.fillRect(0, 0, w, h);
      c.fillStyle = col;
      c.fillRect(onLeft ? 0 : w - edge, 0, edge, h);
      c.fillStyle = PAPER;
      c.fillRect(nx, 0, numW, H);
      put(c, "bs", k * 12, INK, num, nx + numW / 2, H / 2, "c", "m");
      put(c, "bs", k * 6.6, PAPER, place, (onLeft ? edge + numW : 0) + lw / 2, H / 2, "c", "m");
      const x0 = (onLeft ? edge : 0) + k * 0.6,
        sw = (w - edge - k * 1.2 - k * 0.4 * (ladder - 1)) / ladder;
      for (let i = 0; i < ladder; i++) {
        c.fillStyle = i < at ? this.accent : "rgba(242,239,232,0.25)";
        c.fillRect(x0 + i * (sw + k * 0.4), H + k * 0.6, sw, k * 1.4);
      }
    });
  }

  /** Gun Game: a step on the ladder: the view's edge flashes in the new weapon's colour (red: down a step). */
  private rung(world: World, id: number, r: Rect, k: number): void {
    const at = this.gunAt[id];
    const age = at ? world.time - at.t : 99;
    if (age > 0.6) return;
    const g = this.g;
    const kind = world.match.gun!.ladder[world.mods.shown(world.cars[id]) - 1];
    const lw = k * 3 * (1 - age / 0.6);
    g.globalAlpha = 1 - age / 0.6;
    g.strokeStyle = at.up ? ((this.T.weapons as Record<string, { color?: string }>)[kind]?.color ?? PAPER) : RED;
    g.lineWidth = lw;
    g.strokeRect(r.x + lw / 2, r.y + lw / 2, r.w - lw, r.h - lw);
    g.globalAlpha = 1;
  }

  /** An avalanche is due: how long it still takes, and to whoever is in its way, what to do. */
  private slide(world: World, car: World["cars"][number], cx: number, y: number, k: number, max: number): number {
    const s = world.slideAt,
      D = world.spec.arena.slide;
    if (!s || !D || world.over || !world.slideComes() || world.time > s.in + 0.6) return y;
    const left = Math.max(0, s.in - world.time);
    const there = car.alive && inSlide(D, car.body.pos.x, car.body.pos.z, 1) && car.body.pos.y < 9;
    const text = there ? "AVALANCHE: GET OUT" : "AVALANCHE";
    const all = world.spec.tuning.slide.warn;
    return this.strap({ text, color: "#ff3a24", value: String(Math.ceil(left)), flash: there, k: left / all }, cx, y, k, world.time, max); // prettier-ignore
  }

  private strap(st: Strap, cx: number, y: number, k: number, t: number, max: number): number {
    const g = this.g;
    // (long names go smaller rather than under the scorebug)
    const bw = (px: number) => (st.value ? labelW(this.kit, "bs", px, st.value.replace(/[0-9]/g, "0")) + k * 2.4 : 0);
    const full = labelW(this.kit, "bs", k * TXT, st.text) + k * TXT * 0.9 + bw(k * TXT);
    const px = k * TXT * Math.min(1, max / full);
    const s = this.chip(st.text, st.color, px, st.color);
    if (st.flash && t % 0.5 < 0.2) g.globalAlpha = 0.55;
    const vw = bw(px);
    const sx = cx - (s.w + vw) / 2;
    blit(g, s, sx, y);
    this.box("strap", sx, y, s.w + vw, s.h);
    if (st.value) {
      g.fillStyle = st.color;
      g.fillRect(sx + s.w, y, vw, s.h);
      label(g, this.kit, "bs", px, INK, st.value, sx + s.w + vw / 2, y + s.h / 2, "c", "m");
    }
    g.globalAlpha = 1;
    let h = s.h;
    if (st.k !== undefined) {
      const bh = Math.max(2, k * 0.6);
      g.fillStyle = "rgba(10,11,15,0.86)";
      g.fillRect(sx, y + h, s.w + vw, bh);
      g.fillStyle = st.color;
      g.fillRect(sx, y + h, (s.w + vw) * Math.max(0, Math.min(1, st.k)), bh);
      h += bh;
    }
    return y + h + k * 0.6;
  }

  /** How far in a dead driver's WRECKED card is (0: not up). */
  private wreckedFor(world: World, id: number): number {
    const car = world.cars[id];
    if (!car || car.alive || world.over) return 0;
    const since = (at: number) => world.time - this.cardAfter[id] - at;
    if (Number.isFinite(car.respawnAt)) return easeOut(since(car.respawnAt - world.T.rules.respawnDelay) / 0.25);
    // (out of lives it never comes back: the card says so and goes, the strap stays)
    const age = since(this.killedBy[id]?.t ?? -Infinity);
    return inOut(age, OUT_FOR, 0.25, 0.4);
  }

  /** The WRECKED card: who did it (their shape and name) over WRECKED, with what at the left (its picture; in words after
   * the name where there is none), BACK IN and the seconds under it, a draining red line. `top`: what is above it in the
   * view. */
  private wrecked(world: World, id: number, r: Rect, k: number, a: number, go: number, top: number): void {
    const g = this.g,
      kit = this.kit;
    const car = world.cars[id];
    const out = world.rules.mode === "stock" && world.match.out[id];
    const kb = this.killedBy[id];
    const by = !out && kb && kb.by >= 0 && kb.by !== id ? kb.by : -1;
    const how = kb?.forced ?? kb?.weapon ?? "wreck";
    const icon = !out && hasGlyph(glyphOf(how)) ? glyphOf(how) : "";
    const word = out
      ? "NO LIVES LEFT"
      : by < 0
        ? (BY_ITSELF[how] ?? "BY YOUR OWN WEAPON")
        : icon && !(how in BY_OTHER)
          ? ""
          : kb.forced
            ? (FORCED[how] ?? how.toUpperCase())
            : (BY_OTHER[how] ?? NAMES[how] ?? how.toUpperCase());
    const name = by >= 0 ? this.label(by) : "";
    const col = by >= 0 ? this.col(world, by) : RED;
    const head = out ? "OUT" : "WRECKED";
    const hp = k * 13,
      np = k * 8,
      pad = k * 3,
      gap = k * 1.8;
    const bar = Math.ceil(k * 1.4);
    // the top line, no wider than leaves the score tile and the feed clear
    const side = icon ? k * 21 : 0;
    const row = (u: number) => {
      const t = k * 7 * u;
      const parts = [
        name ? labelW(kit, "bs", t, "BY") : 0,
        name ? k * 4.8 * u + labelW(kit, "bs", t, name) : 0,
        word ? labelW(kit, "bs", t, word) : 0,
      ].filter((x) => x > 0);
      return parts.reduce((x, y) => x + y, gap * (parts.length - 1));
    };
    const u = Math.min(1, (k * 100 - bar - side - pad * 2) / row(1));
    const backW = labelW(kit, "bs", k * TXT, "BACK IN"),
      numW = labelW(kit, "bs", np, "0.0");
    const w = Math.ceil(
      bar + side + pad * 2 + Math.max(row(u), labelW(kit, "bs", hp, head), out ? 0 : backW + gap + numW, k * 26),
    );
    const h1 = k * 8.6;
    const headY = h1 + k * 1.2;
    const backY = headY + capH("bs", hp) + k * 1.8;
    const h = Math.ceil(out ? headY + capH("bs", hp) + k * 2.4 : backY + k * 8.6);
    const mid = bar + side + (w - bar - side) / 2;
    const bx = mid - (backW + gap + numW) / 2;
    const key = `wr|${Math.round(k * 10)}|${by}|${name}|${col}|${icon}|${word}|${head}`;
    const s = kit.panel(key, w, h, (c) => {
      c.fillStyle = SLAB;
      c.fillRect(bar, 0, w - bar, h);
      c.fillStyle = RED;
      c.fillRect(0, 0, bar, h);
      const y = h1 / 2 + k * 0.6;
      const t = k * 7 * u;
      let x = mid - row(u) / 2;
      if (name) {
        put(c, "bs", t, RED, "BY", x, y, "l", "m");
        x += labelW(kit, "bs", t, "BY") + gap;
        shape(c, this.shp(world, by), x + k * 2 * u, y, k * 4 * u, col);
        put(c, "bs", t, PAPER, name, x + k * 4.8 * u, y, "l", "m");
        x += k * 4.8 * u + labelW(kit, "bs", t, name) + gap;
      }
      if (word) put(c, "bs", t, RED, word, x, y, "l", "m");
      if (icon) this.cropped(c, icon, bar, 0, side, h, k * 0.4, side / 2);
      put(c, "bs", hp, PAPER, head, mid, headY, "c", "t");
      if (!out) put(c, "bs", k * TXT, "#c3c8ce", "BACK IN", bx, backY + capH("bs", np), "l", "b");
    });
    const x = Math.round(r.x + r.w / 2 - w / 2);
    const y = Math.round(Math.max(top + k * 0.6, r.y + r.h * (0.4 - 0.14 * go) - h / 2) + (1 - a) * k * 3);
    g.globalAlpha = Math.max(0.01, a);
    blit(g, s, x, y);
    this.box("wrecked", x, y, w, h);
    if (!out) {
      const left = Math.max(0, car.respawnAt - world.time);
      const share = Math.min(1, left / Math.max(0.1, world.T.rules.respawnDelay));
      const lh = k * 1.2;
      g.fillStyle = RED;
      g.fillRect(x + bar, y + h - lh, (w - bar) * share, lh);
      label(g, kit, "bs", np, PAPER, left.toFixed(1), x + bx + backW + gap, y + backY + capH("bs", np), "l", "b");
    }
    g.globalAlpha = 1;
  }

  private winner(world: World, id: number, r: Rect, k: number): void {
    const over = world.over!;
    const teams = world.T.rules.teams;
    const won = teams ? over.team === world.cars[id].team : over.team === id;
    const head = won ? "YOU WIN" : teams ? `${TEAM_NAMES[over.team % 4]} TEAM WINS` : `${this.label(over.team)} WINS`;
    const kicker = "FULL TIME";
    const kp = Math.round(k * TXT);
    const hp = Math.round(k * 14);
    const pad = k * 3;
    const bar = Math.ceil(k * 1.6);
    const w = Math.ceil(bar + pad * 2 + Math.max(labelW(this.kit, "bs", kp, kicker), labelW(this.kit, "bs", hp, head)));
    const h = Math.ceil(k * 2 + capH("bs", kp) + k * 1.4 + capH("bs", hp) + k * 2.4);
    const col = teams ? this.colors[over.team % this.colors.length] : this.col(world, over.team);
    const s = this.kit.panel(`win|${head}|${kp}|${hp}|${won}|${col}|${this.accent}`, w, h, (c) => {
      c.fillStyle = won ? this.accent : col;
      c.fillRect(0, 0, bar, h);
      c.fillStyle = won ? PAPER : SLAB;
      c.fillRect(bar, 0, w - bar, h);
      put(c, "bs", kp, won ? INK : this.accent, kicker, bar + pad, k * 2, "l", "t");
      put(c, "bs", hp, won ? INK : PAPER, head, bar + pad, k * 2 + capH("bs", kp) + k * 1.4, "l", "t");
    });
    const a = easeOut((world.time - (this.overT ??= world.time)) / 0.35);
    this.g.globalAlpha = a;
    blit(this.g, s, r.x + r.w / 2 - w / 2 - (1 - a) * k * 8, r.y + r.h * 0.36 - h / 2);
    this.g.globalAlpha = 1;
  }
  private overT: number | undefined;

  /** Markers over rivals on screen, arrows at the view's edge for the ones off it (and the hill). */
  private rivals(world: World, view: View, r: Rect, k: number, rules: RulesHud | null): void {
    const g = this.g;
    const cam = view.cam;
    const targets: {
      x: number;
      y: number;
      z: number;
      color: string;
      text: string;
      shape: number;
      id: number;
    }[] = [];
    for (const o of world.cars) {
      if (o.id === view.car || !o.alive || world.invisible(o)) continue;
      const p = o.body.pos;
      targets.push({
        x: p.x,
        y: p.y + 2.6 * o.T.car.size,
        z: p.z,
        color: this.col(world, o.id),
        text: this.label(o.id),
        shape: this.shp(world, o.id),
        id: o.id,
      });
    }
    if (rules) for (const h of rules.targets(world, view.car)) targets.push({ ...h, shape: -1, id: -1 });
    const cx = r.x + r.w / 2,
      cy = r.y + r.h / 2;
    for (const tg of targets) {
      const d = this.v.set(tg.x, tg.y, tg.z).distanceTo(cam.position);
      const p = this.v.project(cam);
      const behind = p.z > 1;
      const on = !behind && Math.abs(p.x) < 0.96 && Math.abs(p.y) < 0.96;
      if (on) {
        if (tg.shape < 0) continue;
        const x = r.x + (p.x * 0.5 + 0.5) * r.w;
        const y = r.y + (-p.y * 0.5 + 0.5) * r.h;
        const s = k * Math.max(0.7, Math.min(1.3, 50 / d + 0.45));
        g.globalAlpha = Math.max(0.75, Math.min(1, 1.3 - d / 300));
        g.fillStyle = INK;
        // (fill closes a path itself: no closePath, a fifth of the HUD's canvas calls were these triangles)
        g.beginPath();
        g.moveTo(x - s * 1.7, y - s * 2.3);
        g.lineTo(x + s * 1.7, y - s * 2.3);
        g.lineTo(x, y + s * 0.2);
        g.fill();
        g.fillStyle = tg.color;
        g.beginPath();
        g.moveTo(x - s * 1.15, y - s * 2);
        g.lineTo(x + s * 1.15, y - s * 2);
        g.lineTo(x, y - s * 0.4);
        g.fill();
        // near: the shape and the name; far off, the shape alone
        const c = d < 110 ? this.nameChip(tg.text, tg.color, tg.shape, k) : this.mark(tg.color, tg.shape, k);
        const top = y - s * 2.6 - c.h;
        blit(g, c, Math.max(r.x, Math.min(r.x + r.w - c.w, x - c.w / 2)), top);
        if (rules && tg.id >= 0)
          for (const tag of rules.carTags(world, tg.id).slice(0, 1))
            this.line(tag.text, tag.color, x, top - k * 7.5, k);
        g.globalAlpha = 1;
        continue;
      }
      // off screen: the direction from the view's centre, flipped when behind the camera
      let dx = behind ? -p.x : p.x,
        dy = behind ? p.y : -p.y;
      if (behind && Math.abs(dx) < 0.05 && Math.abs(dy) < 0.05) dy = 1;
      // to the view's edge, kept above the driver plate's band
      // (touch: the plate's band is at the top, the thumbs' at the bottom)
      const hw = r.w / 2 - k * 5,
        up = r.h / 2 - k * (this.tl ? (world.match.gun ? 23.6 : 21) : 5),
        down = r.h / 2 - k * 19;
      const sc = 1 / Math.max(Math.abs(dx) / hw, dy < 0 ? -dy / up : dy / down);
      dx *= sc;
      dy *= sc;
      if (this.touch && this.tl) {
        const css = this.screen.width / Math.max(1, window.innerWidth);
        const discs = this.touch.discs.map((d) => ({ x: d.x * css, y: d.y * css, r: d.r * css }));
        const c = clearOf(cx, cy, cx + dx, cy + dy, k * 3.6, k * 7, discs);
        dx *= c;
        dy *= c;
      }
      const x = cx + dx,
        y = cy + dy;
      const ang = Math.atan2(dy, dx);
      const s = k * 1.6;
      g.save();
      g.translate(x, y);
      g.rotate(ang);
      g.fillStyle = INK;
      g.beginPath();
      g.moveTo(s * 2, 0);
      g.lineTo(-s * 1.1, -s * 1.9);
      g.lineTo(-s * 1.1, s * 1.9);
      g.fill();
      g.fillStyle = tg.color;
      g.beginPath();
      g.moveTo(s * 1.45, 0);
      g.lineTo(-s * 0.7, -s * 1.3);
      g.lineTo(-s * 0.7, s * 1.3);
      g.fill();
      g.restore();
      const c = tg.shape < 0 ? this.nameChip(tg.text, tg.color, -1, k) : this.mark(tg.color, tg.shape, k);
      const ux = Math.cos(ang),
        uy = Math.sin(ang);
      blit(g, c, x - ux * s * 2.6 - c.w / 2 - ux * c.w * 0.35, y - uy * s * 2.6 - c.h / 2 - uy * c.h * 0.35);
    }
  }

  /** A driver's shape in their colour with an ink edge (over a far car, beside an off-screen arrow). */
  private mark(color: string, shp: number, k: number) {
    const w = Math.ceil(k * 4.6);
    return this.kit.panel(`mk|${Math.round(k * 10)}|${color}|${shp}`, w, w, (c) => {
      shape(c, shp, w / 2, w / 2, k * 4.2, INK);
      shape(c, shp, w / 2, w / 2, k * 2.9, color);
    });
  }

  /** A car's shape and name (the hill: its name alone). */
  private nameChip(text: string, color: string, shp: number, k: number) {
    const px = Math.round(k * TXT);
    const key = `nc|${text}|${color}|${shp}|${px}`;
    const hit = this.kit.get(key);
    if (hit) return hit;
    const sw = shp >= 0 ? k * 4.2 : 0;
    const w = Math.ceil(labelW(this.kit, "bs", px, text) + sw + k * 2.4);
    const h = Math.ceil(k * 6.4);
    return this.kit.panel(key, w, h, (c) => {
      c.fillStyle = SLAB;
      c.fillRect(0, 0, w, h);
      if (shp >= 0) shape(c, shp, k * 2.8, h / 2, k * 3.2, color);
      put(c, "bs", px, shp >= 0 ? PAPER : color, text, k * 1.2 + sw, h / 2, "l", "m");
    });
  }

  /** Red arcs round the middle of the view toward whatever hit us, turning with the camera. */
  private damage(world: World, view: View, r: Rect, k: number): void {
    const list = this.hurtFrom[view.car];
    if (!list?.length) return;
    const g = this.g;
    const t = world.time;
    const car = world.cars[view.car];
    view.cam.getWorldDirection(this.f);
    const fl = Math.hypot(this.f.x, this.f.z) || 1;
    const fx = this.f.x / fl,
      fz = this.f.z / fl;
    const cx = r.x + r.w / 2,
      cy = r.y + r.h * 0.58,
      rad = r.h * 0.3;
    g.lineWidth = Math.max(3, k * 1.3);
    g.lineCap = "butt";
    for (const h of list) {
      const age = t - h.t;
      if (age > 1.1 || age < 0) continue;
      const dx = h.x - car.body.pos.x,
        dz = h.z - car.body.pos.z;
      if (Math.hypot(dx, dz) < 1.5) continue;
      const a = Math.atan2(dx * -fz + dz * fx, dx * fx + dz * fz) - Math.PI / 2;
      g.strokeStyle = `rgba(255,59,47,${(1 - age / 1.1) * 0.95})`;
      g.beginPath();
      g.ellipse(cx, cy, rad * 1.25, rad, 0, a - 0.3, a + 0.3);
      g.stroke();
    }
  }

  /** Three players: the empty quarter is the table. */
  private table(world: World, r: Rect, k: number): void {
    const g = this.g;
    const teams = world.T.rules.teams;
    const rows = world.cars.map((c) => ({ id: c.id, s: teams ? world.teamScore(c.team) : world.mods.shown(c) }));
    const key = `tb|${Math.round(k * 10)}|${rows.map((x) => x.s).join(",")}|${rows.map((x) => this.label(x.id)).join(",")}|${this.accent}`;
    const s = this.kit.panel(key, r.w, r.h, (c) => {
      c.fillStyle = "rgba(10,11,15,0.94)";
      c.fillRect(0, 0, r.w, r.h);
      const tw = k * 64;
      const x0 = (r.w - tw) / 2 + k * 4;
      put(c, "bs", k * 4.4, this.accent, "THE TABLE", x0, r.h * 0.26, "l", "b");
      rows.forEach((row, j) => {
        const y = r.h * 0.3 + j * k * 9;
        const col = this.col(world, row.id);
        c.fillStyle = col;
        c.fillRect(x0, y, k * 7, k * 7.4);
        put(c, "bs", k * 6, onColor(col), String(row.id + 1), x0 + k * 3.5, y + k * 3.7, "c", "m");
        shape(c, this.shp(world, row.id), x0 + k * 10, y + k * 3.7, k * 2.4, col);
        put(c, "bs", k * 5.4, PAPER, this.label(row.id), x0 + k * 13, y + k * 3.7, "l", "m");
        put(c, "bs", k * 7, PAPER, String(row.s), x0 + tw - k * 8, y + k * 3.7, "r", "m");
      });
    });
    blit(g, s, r.x, r.y);
  }

  private helpPanel(W: number, H: number): void {
    const fs = Math.round(H / 48);
    const key = `help|${fs}|${this.help.join("|")}`;
    const wmax = Math.max(...this.help.map((l) => labelW(this.kit, "jb", fs, l)));
    const w = Math.ceil(wmax + fs * 3);
    const h = Math.ceil(this.help.length * fs * 1.6 + fs * 2);
    const s = this.kit.panel(key, w, h, (c) => {
      c.fillStyle = "rgba(10,11,15,0.92)";
      c.fillRect(0, 0, w, h);
      c.fillStyle = this.accent;
      c.fillRect(0, 0, Math.max(3, fs * 0.3), h);
      this.help.forEach((l, j) => put(c, "jb", fs, PAPER, l, fs * 1.5, fs * 1.2 + j * fs * 1.6, "l", "t"));
    });
    blit(this.g, s, W / 2 - w / 2, H / 2 - h / 2);
  }
}
