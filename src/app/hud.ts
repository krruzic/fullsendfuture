// The match HUD in the FSF LIVE broadcast identity (docs/style.md "HUD"): one 2D canvas over the whole screen
// (device px), laid out per split-screen view from the view's height. Essentials are big and still, in the corners away from the
// car: the driver plate bottom outer (P-number tab with the player's shape, name, 10-segment health of the car's own
// max, weapon picture + ammo), the score tile top outer (points toward the target, place). One scorebug for the
// whole screen where the views meet (mode, clock or target, everyone's score by shape) with the kill feed under it.
// Transient things slide in and out like lower-thirds (kills, pickups, rule calls), the mode strap sits top centre
// (src/app/rulesHud.ts), plus rival markers / off-screen arrows in their colours, damage direction arcs, the WRECKED
// card with the respawn countdown and the winner card. Everything with text is a cached sprite (src/app/hudKit.ts):
// per frame the HUD mostly blits, through WebGL (src/app/hudGl.ts).
// Touch (a phone, one view; `Hud.touch`): the bottom corners belong to the thumbs, so the plate goes top left, the
// score tile top right (beside the PAUSE button), the scorebug between them, the gauge under the plate, power-up
// chips and lower-thirds beside the gauge, the kill feed under the score tile; all inside the safe area, on a bigger
// unit (0.95% of the height) shrunk until the top row fits the width. Left-handed controls mirror it (the plate is
// always on the stick's side).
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
  drawIcon,
  hasIcon,
  infinity,
  inOut,
  label,
  labelW,
  onColor,
  put,
  shape,
} from "./hudKit.ts";

const KICK: Record<string, string> = {
  tag: "TAG",
  jugg: "JUGGERNAUT",
  bomb: "HOT POTATO",
  bombPass: "HOT POTATO",
  bombBoom: "HOT POTATO",
  hill: "KING OF THE HILL",
  lava: "LAVA",
  overtime: "THE CLOCK",
  out: "OUT",
  mutator: "ROULETTE",
  meteor: "METEORS",
  gunFinal: "GUN GAME",
};
const SHIELD = "#7fc0ff";
const GREEN = "#3ddc84";
const AMBER = "#ffb020";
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
/** Segments of the health bar. */
const SEGS = 10;
const PLACE = ["1ST", "2ND", "3RD", "4TH"];

type Rect = { x: number; y: number; w: number; h: number };
type Disc = { x: number; y: number; r: number };
type View = { rect: ViewRect; car: number; cam: THREE.PerspectiveCamera; fade?: number; flying?: number };
interface Call {
  t: number;
  life: number;
  kicker: string;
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
  rail: "ONTO THE TRACK",
};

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
  private killedBy: { by: number; weapon: string; forced?: string }[] = [];
  private scoreAt: { s: number; t: number }[] = [0, 1, 2, 3].map(() => ({ s: 0, t: -9 }));
  /** Gun Game: each car's last step on the ladder: when, and up or down. */
  private gunAt: { t: number; up: boolean }[] = [];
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
  private call(world: World, i: number, kicker: string, text: string, color: string): void {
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
    q.push({ t: start, life: 2.2, kicker, text, color });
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
    }
    const t = world.time;
    for (const e of events) {
      if (e.type === "kill") {
        this.feed.push({ t, killer: e.killer, victim: e.victim, weapon: e.weapon, forced: e.forced });
        this.killedBy[e.victim] = { by: e.killer, weapon: e.weapon, forced: e.forced };
        if (e.killer >= 0 && e.killer !== e.victim) {
          this.killMark[e.killer] = { t, ...world.cars[e.victim].body.pos };
          this.call(
            world,
            e.killer,
            e.forced ? "KNOCKOUT" : "KILL",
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
        this.hurt[e.car] = Math.min(1, this.hurt[e.car] + e.dmg / 60);
        const src = e.by >= 0 && e.by !== e.car ? world.cars[e.by].body.pos : e.pos;
        const h = this.hurtFrom[e.car];
        h.push({ t, x: src.x, z: src.z });
        if (h.length > 6) h.shift();
      }
      if (e.type === "pickup" && e.car < 4) {
        const w = (this.T.weapons as Record<string, { color?: string }>)[e.kind];
        const color = w?.color ?? (this.T.powerups as Record<string, { color: string }>)[e.kind]?.color ?? PAPER;
        this.call(world, e.car, w ? "PICKUP" : "POWER-UP", NAMES[e.kind] ?? e.kind.toUpperCase(), color);
      }
      if (e.type === "rule" && (e.what === "gunUp" || e.what === "gunDown"))
        this.gunAt[e.car] = { t, up: e.what === "gunUp" };
      if (e.type === "rule" && e.text)
        for (let i = 0; i < Math.min(4, world.cars.length); i++) {
          let s = e.text.replace(/\bP([1-4])\b/g, (_m, d: string) => this.label(Number(d) - 1));
          if (e.car === i) {
            if (e.what === "tag") s = "YOU'RE IT!";
            else if (e.what === "jugg") s = "YOU'RE THE JUGGERNAUT!";
            else if (e.what === "bomb" || e.what === "bombPass") s = "YOU HAVE THE BOMB!";
            else if (e.what === "gunFinal") s = "LAST WEAPON: ONE KILL WINS";
            else if (e.what === "out") s = "YOU'RE OUT";
          }
          this.call(world, i, KICK[e.what] ?? "RULES", s, e.what === "mutator" ? "#7fe8ff" : this.accent);
        }
    }
    this.feed = this.feed.filter((f) => t - f.t < 5.5).slice(-4);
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
      // straps go under the scorebug when it sits over this view's top centre
      const under = bug && r.y < bugBottom && r.x < bx && r.x + r.w > bx ? bugBottom : 0;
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
      if (info!.big) {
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
      if (rules && rules.summary.length && world.time < 7) {
        g.globalAlpha = Math.min(1, (7 - world.time) / 1.2);
        const s = this.chip(`RULES · ${rules.summary.slice(0, 6).join(" · ")}`, PAPER, k0 * 2.1, this.accent);
        blit(g, s, bx - s.w / 2, y);
        g.globalAlpha = 1;
        y += s.h + k0 * 0.6;
      }
    }
    // kill feed: under the scorebug (3-4 views), the top view's bottom right (2), top left (1)
    if (this.tl)
      this.killFeed(
        world,
        this.tl.left ? this.tl.x1 : this.tl.x0,
        this.tl.top + k0 * 13 + k0 * 0.8 + (world.match.gun ? k0 * 7.5 : 0),
        k0,
        this.tl.left ? "r" : "l",
        1,
        2,
      );
    else if (n === 2) this.killFeed(world, W - k0 * 2.8, rects[1].y - k0 * 2.8, k0, "r", -1);
    else if (n === 1) this.killFeed(world, k0 * 2.8, k0 * 2.8, k0, "l", 1);
    else this.killFeed(world, bx, y, k0, "c", 1);
    if (this.hint) {
      const s = this.chip(this.hint, PAPER, Math.max(12, H / 60), this.accent);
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
    const w = Math.ceil(labelW(this.kit, "jb", p, text) + p * 2.2);
    const h = Math.ceil(p * 2);
    return this.kit.panel(key, w, h, (c) => {
      c.fillStyle = SLAB;
      c.fillRect(0, 0, w, h);
      c.fillStyle = bar;
      c.fillRect(0, 0, Math.max(2, p * 0.35), h);
      put(c, "jb", p, color, text, p * 1.1, h / 2, "l", "m");
    });
  }

  private bugSprite(world: World, B: BugInfo, k: number) {
    const stock = world.rules.mode === "stock";
    const teams = world.T.rules.teams;
    const ids = teams ? [...new Set(world.cars.map((c) => c.team))].sort() : world.cars.map((c) => c.id);
    const scores = ids.map((i) =>
      stock && !teams ? world.match.lives[i] : teams ? world.teamScore(i) : world.mods.shown(world.cars[i]),
    );
    // the clock ticks every second: its slab is in the sprite, its digits are drawn live (meta: slab x, width)
    const shape0 = B.big.replace(/[0-9]/g, "0");
    const key = `bug|${Math.round(k * 10)}|${B.mode}|${B.target}|${shape0}|${B.hot}|${scores.join(",")}|${ids.join(",")}|${this.accent}`;
    const hit = this.kit.get(key);
    if (hit) return hit;
    const h = Math.ceil(k * 9.6);
    const pad = k * 1.6;
    const mW = Math.max(labelW(this.kit, "jb", k * 2.1, B.mode), labelW(this.kit, "jb", k * 2.6, B.target));
    const leftW = Math.ceil(mW + pad * 2);
    const bigW = B.big ? Math.ceil(labelW(this.kit, "bs", k * 8, shape0) + pad * 2) : 0;
    const cells = scores.map((v) => k * 4.4 + labelW(this.kit, "bs", k * 4.4, String(v)) + k * 1.4);
    const rightW = Math.ceil(cells.reduce((a, b) => a + b, 0) + pad);
    const w = leftW + bigW + rightW;
    const s = this.kit.panel(key, w, h, (c) => {
      c.fillStyle = SLAB;
      c.fillRect(0, 0, w, h);
      c.fillStyle = this.accent;
      c.fillRect(0, h - Math.max(2, k * 0.45), leftW, Math.max(2, k * 0.45));
      put(c, "jb", k * 2.1, this.accent, B.mode, pad, h * 0.36, "l", "m");
      put(c, "jb", k * 2.6, PAPER, B.target, pad, h * 0.68, "l", "m");
      if (B.big) {
        c.fillStyle = B.hot ? RED : PAPER;
        c.fillRect(leftW, 0, bigW, h);
      }
      let x = leftW + bigW + pad * 0.6;
      ids.forEach((id, j) => {
        const cellW = cells[j];
        const col = this.colors[(teams ? id : world.cars[id].team) % this.colors.length];
        shape(c, teams ? id : this.shp(world, id), x + k * 1.4, h / 2, k * 2.4, col);
        put(c, "bs", k * 4.4, PAPER, String(scores[j]), x + k * 3.1, h / 2, "l", "m");
        c.fillStyle = col;
        c.fillRect(x + k * 0.2, h - k * 1.6, cellW - k * 1.2, Math.max(2, k * 0.45));
        x += cellW;
      });
    });
    s.meta = [leftW, bigW];
    return s;
  }

  private extras(B: BugInfo, cx: number, y: number, k: number): number {
    if (!B.extras.length) return y;
    const sprites = B.extras.map((e) => this.chip(e.text, e.color, k * 2.2, e.color));
    const gap = k * 0.6;
    let x = cx - (sprites.reduce((a, s) => a + s.w, 0) + gap * (sprites.length - 1)) / 2;
    for (const s of sprites) {
      blit(this.g, s, x, y);
      x += s.w + gap;
    }
    return y + sprites[0].h + k * 0.6;
  }

  private killFeed(world: World, x: number, y: number, k: number, align: "l" | "c" | "r", dir: 1 | -1, max = 4): void {
    const g = this.g;
    const t = world.time;
    const items = dir > 0 ? this.feed.slice(-max) : [...this.feed].reverse();
    for (const f of items) {
      const s = this.feedSprite(world, f, k);
      const a = inOut(t - f.t, 5.5, 0.2, 0.5);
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

  private feedSprite(world: World, f: FeedItem, k: number) {
    const px = Math.round(k * 2.7);
    const h = Math.ceil(k * 5);
    const self = f.killer < 0 || f.killer === f.victim;
    const kn = self ? "" : this.label(f.killer);
    const vn = this.label(f.victim);
    const what = self
      ? f.weapon === "wreck"
        ? "WRECKED"
        : f.weapon in NAMES && f.weapon !== "crash"
          ? NAMES[f.weapon]
          : "SELF-DESTRUCTED"
      : "";
    const ic = hasIcon(f.weapon);
    const fz = !self && f.forced ? (FORCED[f.forced] ?? f.forced.toUpperCase()) : "";
    const key = `fd|${px}|${f.killer}|${f.victim}|${f.weapon}|${kn}|${vn}|${ic ? 1 : 0}|${world.cars.length}|${fz}`;
    const hit = this.kit.get(key);
    if (hit) return hit;
    const iw = ic ? k * 5 : labelW(this.kit, "jb", k * 1.8, (NAMES[f.weapon] ?? f.weapon).slice(0, 8)) + k * 1.2;
    const sw = k * 3.2;
    const kw = self ? 0 : labelW(this.kit, "jb", px, kn) + sw + k * 1.6;
    const vw = labelW(this.kit, "jb", px, vn) + sw + k * 1.6;
    const ww = self ? labelW(this.kit, "jb", px, what) + k * 1.6 : iw + k * 0.8;
    const fp = Math.round(k * 1.8);
    const fw = fz ? labelW(this.kit, "jb", fp, fz) + k * 1.2 : 0;
    const w = Math.ceil(kw + ww + vw + fw + k * 0.8);
    return this.kit.panel(key, w, h, (c) => {
      c.fillStyle = SLAB;
      c.fillRect(0, 0, w, h);
      let x = 0;
      const tag = (i: number, name: string, filled: boolean) => {
        const col = this.col(world, i);
        const tw = labelW(this.kit, "jb", px, name) + sw + k * 1.6;
        if (filled) {
          c.fillStyle = col;
          c.fillRect(x, 0, tw, h);
        } else {
          c.fillStyle = col;
          c.fillRect(x + k * 0.4, h - Math.max(2, k * 0.5), tw - k * 0.8, Math.max(2, k * 0.5));
        }
        const on = filled ? onColor(col) : PAPER;
        shape(c, this.shp(world, i), x + k * 0.8 + sw / 2 - k * 0.3, h / 2, k * 2, filled ? on : col);
        put(c, "jb", px, on, name, x + k * 0.8 + sw, h / 2, "l", "m");
        x += tw;
      };
      if (!self) tag(f.killer, kn, true);
      x += k * 0.4;
      if (self) {
        tag(f.victim, vn, true);
        put(c, "jb", px, DIM, what, x + k * 0.8, h / 2, "l", "m");
        return;
      }
      if (ic) drawIcon(c, f.weapon, x + k * 0.3, (h - k * 4.4) / 2, k * 4.4);
      else put(c, "jb", k * 1.8, DIM, (NAMES[f.weapon] ?? f.weapon).slice(0, 8), x + k * 0.6, h / 2, "l", "m");
      x += iw + k * 0.4;
      tag(f.victim, vn, false);
      // a knockout: a small tag with what they were forced into
      if (fz) put(c, "jb", fp, DIM, fz, x + k * 0.6, h / 2, "l", "m");
    });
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
    if (rules) rules.drawWorld(g, this.kit, world, id, view.cam, r, k);
    this.rivals(world, view, r, k, rules);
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
    if (!car.alive) this.wrecked(world, id, r, k, view.flying ?? 0);
    // the driver plate, bottom outer corner
    const plate = this.plate(world, id, k, !left);
    const px = Math.round(tl ? (left ? tl.x0 : tl.x1 - plate.w) : left ? r.x + m : r.x + r.w - m - plate.w);
    const py = Math.round(tl ? tl.top : r.y + r.h - m - plate.h);
    blit(g, plate, px, py);
    this.box("plate", px, py, plate.w, plate.h);
    this.health(world, id, k, px, py, plate.meta![0], plate.meta![1]);
    // (touch: under the plate, on its outer edge; the chips and lower-thirds go beside it)
    const gw = tl ? this.gaugeSprite(k, isManual(car.T.car)).w + Math.ceil(k * 0.6) : 0;
    if (tl) this.gauge(world, id, k, left ? px : px + plate.w, py + plate.h + Math.ceil(k * 0.6), !left);
    else this.gauge(world, id, k, left ? px + plate.w + Math.ceil(k * 0.6) : px - Math.ceil(k * 0.6), py, !left);
    if (car.ammo >= 0 && !(car.weapon !== "pea" && !world.mods.usesAmmo())) {
      const low = car.ammo <= 2 && car.weapon !== "pea";
      label(
        g,
        this.kit,
        "bs",
        k * 9,
        low ? "#ffb020" : PAPER,
        String(car.ammo),
        px + plate.meta![2],
        py + k * 1.8,
        "l",
        "t",
      );
    }
    // power-up chips above it (touch: under it, the plate is at the top)
    const dn = tl ? 1 : 0;
    let cy = tl ? py + plate.h + Math.ceil(k * 0.6) : py - k * 0.8;
    const chips: [string, number, number, string][] = [];
    if (t < car.shieldUntil) chips.push(["SHIELD", car.shieldUntil - t, this.T.powerups.shield.time, SHIELD]);
    if (t < car.invisUntil) chips.push(["INVISIBLE", car.invisUntil - t, this.T.powerups.invis.time, "#d8d8ff"]);
    if (car.alive && car.body.wingsOpen > 0.05) chips.push(["WINGS", -1, 1, "#9fe4ff"]);
    for (const [name, left_, total, col] of chips) {
      const s = this.chip(left_ >= 0 ? `${name} ${Math.ceil(left_)}` : name, PAPER, k * 2.4, col);
      const x = left ? px + gw : px + plate.w - gw - s.w;
      const sy = cy - (dn ? 0 : s.h);
      blit(g, s, x, sy);
      this.box("chip", x, sy, s.w, s.h);
      if (left_ >= 0) {
        g.fillStyle = col;
        g.fillRect(
          x,
          sy + s.h - Math.max(2, k * 0.45),
          s.w * Math.max(0, Math.min(1, left_ / total)),
          Math.max(2, k * 0.45),
        );
      }
      cy += (s.h + k * 0.5) * (dn ? 1 : -1);
    }
    // the lower-third
    const q = this.calls[id];
    const cur = q?.[0];
    if (cur && t >= cur.t) {
      const a = inOut(t - cur.t, cur.life, 0.22, 0.28);
      const s = this.lowerThird(cur, k);
      const lx = tl ? (left ? px + gw : px + plate.w - gw - s.w) : left ? r.x + m : r.x + r.w - m - s.w;
      const slide = (1 - a) * (s.w + (tl ? (left ? lx - r.x : r.x + r.w - lx - s.w) : m));
      const ly = dn ? cy + k * 0.2 : cy - k * 0.6 - s.h;
      g.globalAlpha = Math.min(1, a * 1.5);
      blit(g, s, left ? lx - slide : lx + slide, ly);
      if (a >= 1) this.box("lower3rd", lx, ly, s.w, s.h);
      g.globalAlpha = 1;
    }
    // the score tile, top outer corner
    this.score(world, id, r, k, scoreLeft, m);
    // mode straps, top centre
    let sy = Math.max(r.y + m, under + k * 0.8);
    if (rules) {
      const straps = rules.straps(world, id, (i) => this.label(i)).slice(0, 2);
      for (const st of straps) sy = this.strap(st, r.x + r.w / 2, sy, k, t);
    }
    if (world.over) this.winner(world, id, r, k);
    else if (world.match.gun) this.rung(world, id, r, k, Math.max(sy + k, r.y + r.h * 0.15));
  }

  /** The plate's still parts as a sprite; meta = [body x, body width] for the live health bar. */
  private plate(world: World, id: number, k: number, mirror: boolean) {
    const car = world.cars[id];
    const col = this.col(world, id);
    const ammo = car.ammo < 0 || (car.weapon !== "pea" && !world.mods.usesAmmo()) ? "∞" : String(Math.max(0, car.ammo));
    const name = this.label(id);
    const ic = hasIcon(car.weapon);
    const inf = ammo === "∞";
    const key = `pl|${Math.round(k * 10)}|${id}|${name}|${col}|${car.weapon}|${inf}|${mirror}|${ic ? 1 : 0}`;
    const hit = this.kit.get(key);
    if (hit) return hit;
    const wname = NAMES[car.weapon] ?? car.weapon.toUpperCase();
    const H = Math.ceil(k * 13);
    const tabW = Math.ceil(k * 10);
    const bodyW = Math.ceil(Math.max(k * 32, labelW(this.kit, "ar", k * 2.9, name) + k * 17));
    const gap = Math.ceil(k * 0.6);
    const ammoW = Math.max(labelW(this.kit, "bs", k * 9, "000"), labelW(this.kit, "jb", k * 2.1, wname));
    const wpnW = Math.ceil(k * 1.4 + k * 8.6 + k * 1.2 + ammoW + k * 1.8);
    const w = tabW + bodyW + gap + wpnW;
    const bx = mirror ? wpnW + gap : tabW;
    const s = this.kit.panel(key, w, H, (c) => {
      const tx = mirror ? wpnW + gap + bodyW : 0;
      const wx = mirror ? 0 : tabW + bodyW + gap;
      // tab: the number on the player's colour
      c.fillStyle = col;
      c.fillRect(tx, 0, tabW, H);
      put(c, "bs", k * 10.5, onColor(col), String(id + 1), tx + tabW / 2, H / 2, "c", "m");
      // body: shape + name (the hp is live; the bar's box is left open for its own sprites: `health`)
      c.fillStyle = SLAB;
      const hb = this.barBox(k, bx, bodyW);
      c.fillRect(bx, 0, bodyW, hb.y);
      c.fillRect(bx, hb.y, hb.x - bx, hb.h);
      c.fillRect(hb.x + hb.w, hb.y, bx + bodyW - hb.x - hb.w, hb.h);
      c.fillRect(bx, hb.y + hb.h, bodyW, H - hb.y - hb.h);
      shape(c, this.shp(world, id), bx + k * 2.7, k * 1.8 + capH("ar", k * 2.9) / 2, k * 2.4, col);
      put(c, "ar", k * 2.9, PAPER, name, bx + k * 4.6, k * 1.8, "l", "t");
      // weapon: picture, ammo, name
      c.fillStyle = SLAB;
      c.fillRect(wx, 0, wpnW, H);
      if (ic) drawIcon(c, car.weapon, wx + k * 1.4, (H - k * 8.6) / 2, k * 8.6);
      const ax = wx + k * 1.4 + k * 8.6 + k * 1.2;
      if (inf) infinity(c, ax + k * 4.2, k * 1.8 + capH("bs", k * 9) / 2, k * 8.4, PAPER);
      put(c, "jb", k * 2.1, DIM, wname, ax, H - k * 1.6, "l", "b");
    });
    s.meta = [bx, bodyW, (mirror ? 0 : tabW + bodyW + gap) + k * 1.4 + k * 8.6 + k * 1.2];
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

  /** The live part of the plate: hp number and the 10-segment bar (of the car's own max), shield frame. The bar is
   * two blits (the lit sprite up to the last whole segment, cut in the gap after it, the empty one from there) and
   * one rect for the part segment: it was twenty rects a frame per view, a quarter of the HUD's canvas calls. */
  private health(world: World, id: number, k: number, px: number, py: number, bx: number, bodyW: number): void {
    const g = this.g;
    const car = world.cars[id];
    const t = world.time;
    const hpk = Math.max(0, Math.min(1, car.hp / car.T.car.hp));
    const low = hpk <= 0.25 && car.alive;
    const phase = low && t % 0.5 < 0.25;
    const hpN = car.alive ? Math.ceil(car.hp) : 0;
    const hx = px + bx + bodyW - k * 1.6;
    const hw = label(g, this.kit, "jb", k * 2.4, low ? RED : DIM, "HP", hx, py + k * 1.8, "r", "t");
    label(g, this.kit, "jb", k * 2.4, low ? RED : DIM, String(hpN), hx - hw - k * 1.1, py + k * 1.8, "r", "t");
    const x0 = px + bx + k * 1.6,
      x1 = px + bx + bodyW - k * 1.6,
      y0 = py + k * 6.8,
      bh = k * 4.6;
    const hc = !car.alive ? DIM : low ? (phase ? "#7a1810" : RED) : hpk <= 0.5 ? "#ffb020" : PAPER;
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

  /** The gauge's still parts (slab, unit, box, empty tach slots); meta = [speed right x, tile x, tile w, tach x0, x1]. */
  private gaugeSprite(k: number, manual: boolean) {
    const key = `gg|${Math.round(k * 10)}|${manual}`;
    const hit = this.kit.get(key);
    if (hit) return hit;
    const H = Math.ceil(k * 13);
    const pad = k * 1.4;
    const numW = labelW(this.kit, "bs", k * 9, "000");
    const unitW = Math.max(labelW(this.kit, "jb", k * 1.9, "MPH"), labelW(this.kit, "jb", k * 1.9, "AUTO"));
    const tile = Math.ceil(k * 7);
    const w = Math.ceil(pad + numW + k * 0.8 + unitW + k * 1.2 + tile + pad);
    const sx = pad + numW;
    const tx = w - pad - tile;
    const G = this.T.gearbox;
    const s = this.kit.panel(key, w, H, (c) => {
      c.fillStyle = SLAB;
      c.fillRect(0, 0, w, H);
      const ux = sx + k * 0.8;
      put(c, "jb", k * 1.9, manual ? PAPER : DIM, manual ? "MAN" : "AUTO", ux, k * 1.8, "l", "t");
      put(c, "jb", k * 1.9, DIM, "MPH", ux, k * 1.8 + capH("bs", k * 9), "l", "b");
      // empty tach slots, the zones marked under them on a manual box
      this.tachSegs(c, k, pad, w - pad, H - k * 1.5 - k * 2.4, () => "rgba(242,239,232,0.13)");
      if (manual)
        this.tachSegs(
          c,
          k,
          pad,
          w - pad,
          H - k * 1.5 + k * 0.3,
          (z) => (z > G.cleanRev ? RED : z > G.amberRev ? AMBER : z > G.greenRev ? GREEN : ""),
          Math.max(1, k * 0.35),
        );
      c.fillStyle = "rgba(242,239,232,0.13)";
      c.fillRect(tx, k * 1.4, tile, tile);
    });
    s.meta = [sx, tx, tile, pad, w - pad];
    return s;
  }

  /** TACH segments from x0 to x1 at y (height k * 2.4 unless given), coloured by the zone (0..1) each one ends at. */
  private tachSegs(
    c: CanvasRenderingContext2D,
    k: number,
    x0: number,
    x1: number,
    y: number,
    col: (z: number) => string,
    h = k * 2.4,
  ): void {
    const sg = k * 0.35,
      sw = (x1 - x0 - sg * (TACH - 1)) / TACH;
    for (let i = 0; i < TACH; i++) {
      const cc = col((i + 1) / TACH);
      if (!cc) continue;
      c.fillStyle = cc;
      c.fillRect(x0 + i * (sw + sg), y, sw, h);
    }
  }

  /** A lit tach bar (all segments, cut to the revs when drawn): plain, in its zones' colours, or all red. */
  private tachLit(k: number, w: number, mode: "auto" | "zones" | "red") {
    const key = `gt|${Math.round(k * 10)}|${w}|${mode}`;
    const G = this.T.gearbox;
    return (
      this.kit.get(key) ??
      this.kit.panel(key, w, Math.ceil(k * 2.4), (c) =>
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
    label(g, this.kit, "bs", k * 9, PAPER, String(mph), gx + sx, py + k * 1.8, "r", "t");
    const n = car.alive ? Math.max(0, revs(C, car.T.gearbox, b)) : 0;
    const cue: Cue = car.alive ? cueAt(C, car.T.gearbox, b.gear, n) : "off";
    const fast = t % 0.16 < 0.08;
    const lit = cue !== "off" && (cue !== "limit" || fast);
    const arrow = cue === "shift" || cue === "limit" ? -1 : cue === "bog" ? 1 : 0;
    blit(
      g,
      this.gearTile(k, tile, b.reversing ? "R" : String(b.gear), lit ? CUE_COL[cue] : "", arrow),
      gx + tx,
      py + k * 1.4,
    );
    // the tach, lit up to the revs (all red, flashing, at the shift point / on the limiter)
    const red = cue === "limit" ? fast : cue === "shift" ? t % 0.5 < 0.3 : false;
    const bar = this.tachLit(k, Math.round(x1 - x0), !manual ? "auto" : red ? "red" : "zones");
    const cut = Math.round(bar.w * Math.min(1, n));
    if (cut > 0)
      g.drawImage(bar.c, bar.sx, bar.sy, cut, bar.h, gx + Math.round(x0), py + Math.round(s.h - k * 3.9), cut, bar.h);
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

  private lowerThird(cur: Call, k: number) {
    const kp = Math.round(k * 2.1);
    const hp = Math.round(k * 6.2);
    const pad = k * 2;
    const bar = Math.ceil(k * 1.3);
    const key = `lt|${cur.kicker}|${cur.text}|${cur.color}|${kp}|${hp}`;
    const hit = this.kit.get(key);
    if (hit) return hit;
    const w = Math.ceil(
      bar + pad * 2 + Math.max(labelW(this.kit, "jb", kp, cur.kicker), labelW(this.kit, "bs", hp, cur.text)),
    );
    const h = Math.ceil(k * 1.3 + capH("jb", kp) + k * 1.1 + capH("bs", hp) + k * 1.5);
    return this.kit.panel(key, w, h, (c) => {
      c.fillStyle = cur.color;
      c.fillRect(0, 0, bar, h);
      c.fillStyle = PAPER;
      c.fillRect(bar, 0, w - bar, h);
      put(c, "jb", kp, INK, cur.kicker, bar + pad, k * 1.3, "l", "t");
      put(c, "bs", hp, INK, cur.text, bar + pad, k * 1.3 + capH("jb", kp) + k * 1.1, "l", "t");
    });
  }

  private score(world: World, id: number, r: Rect, k: number, onLeft: boolean, m: number): void {
    const g = this.g;
    const car = world.cars[id];
    const R = world.rules;
    const teams = world.T.rules.teams;
    const stock = R.mode === "stock";
    const kills = world.T.rules.killsToWin;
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
    const kick = gun
      ? "WEAPON"
      : stock
        ? "LIVES"
        : R.mode === "frag"
          ? teams
            ? "TEAM KILLS"
            : "KILLS"
          : teams
            ? "TEAM POINTS"
            : "POINTS";
    const l2 = stock ? "LEFT" : kills > 0 ? `OF ${kills}` : "TO THE CLOCK";
    const l3 = stock
      ? `${world.cars.filter((c, i) => !world.match.out[i]).length} IN`
      : `${tie ? "=" : ""}${PLACE[Math.min(3, place - 1)]}`;
    const col = this.col(world, id);
    const num = String(val);
    const key = `sc|${Math.round(k * 10)}|${num}|${kick}|${l2}|${l3}|${col}|${onLeft}|${this.accent}`;
    const s =
      this.kit.get(key) ??
      (() => {
        const H = Math.ceil(k * 13);
        const numW = Math.ceil(Math.max(k * 12.5, labelW(this.kit, "bs", k * 12, num) + k * 3.4));
        const edge = Math.ceil(k * 1);
        const pad = k * 1.9;
        const lw = Math.ceil(
          Math.max(
            labelW(this.kit, "jb", k * 2.3, kick),
            labelW(this.kit, "jb", k * 2.9, l2),
            labelW(this.kit, "jb", k * 2.9, l3),
          ) +
            pad * 2,
        );
        const w = lw + numW + edge;
        return this.kit.panel(key, w, H, (c) => {
          const ex = onLeft ? 0 : w - edge;
          const nx = onLeft ? edge : lw;
          const lx = onLeft ? edge + numW : 0;
          c.fillStyle = col;
          c.fillRect(ex, 0, edge, H);
          c.fillStyle = PAPER;
          c.fillRect(nx, 0, numW, H);
          put(c, "bs", k * 12, INK, num, nx + numW / 2, H / 2, "c", "m");
          c.fillStyle = SLAB;
          c.fillRect(lx, 0, lw, H);
          const al = onLeft ? "l" : "r";
          const ax = onLeft ? lx + pad : lx + lw - pad;
          put(c, "jb", k * 2.3, this.accent, kick, ax, k * 1.9, al, "t");
          put(c, "jb", k * 2.9, PAPER, l2, ax, H / 2 + k * 0.3, al, "m");
          put(c, "jb", k * 2.9, DIM, l3, ax, H - k * 1.9, al, "b");
        });
      })();
    const x = this.tl ? (onLeft ? this.tl.x0 : this.tl.x1 - s.w) : onLeft ? r.x + m : r.x + r.w - m - s.w;
    const y = this.tl ? this.tl.top : r.y + m;
    blit(g, s, x, y);
    this.box("score", x, y, s.w, s.h);
    if (gun) {
      const n = this.nextSprite(gun.ladder, val, k, s.w);
      blit(g, n, x, y + s.h + Math.ceil(k * 0.5));
      this.box("next", x, y + s.h + Math.ceil(k * 0.5), n.w, n.h);
    }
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

  /** Gun Game, under the score tile: the next weapon, and the ladder as pips (cleared, the one in hand, to come). */
  private nextSprite(ladder: readonly string[], rung: number, k: number, w: number) {
    const next = ladder[rung];
    const key = `gn|${Math.round(k * 10)}|${rung}|${ladder.length}|${next ?? ""}|${w}|${this.accent}|${next && hasIcon(next) ? 1 : 0}`;
    const hit = this.kit.get(key);
    if (hit) return hit;
    const H = Math.ceil(k * 7);
    return this.kit.panel(key, w, H, (c) => {
      c.fillStyle = next ? SLAB : RED;
      c.fillRect(0, 0, w, H);
      const pad = k * 1.2;
      const mid = (H - k * 1.6) / 2;
      if (next) {
        const lw = labelW(this.kit, "jb", k * 2, "NEXT");
        put(c, "jb", k * 2, this.accent, "NEXT", pad, mid, "l", "m");
        const x = pad + lw + k;
        if (hasIcon(next)) drawIcon(c, next, x, mid - k * 2.3, k * 4.6);
        const tx = x + k * 5.2;
        const name = NAMES[next] ?? next.toUpperCase();
        const px = Math.min(k * 2.5, (k * 2.5 * (w - tx - pad)) / labelW(this.kit, "jb", k * 2.5, name));
        put(c, "jb", px, PAPER, name, tx, mid, "l", "m");
      } else put(c, "jb", k * 2.6, PAPER, "LAST WEAPON", w / 2, mid, "c", "m");
      const n = ladder.length,
        sg = k * 0.4,
        sw = (w - pad * 2 - sg * (n - 1)) / n;
      for (let i = 0; i < n; i++) {
        c.fillStyle = i === rung - 1 ? (next ? this.accent : PAPER) : i < rung ? PAPER : "rgba(242,239,232,0.2)";
        c.fillRect(pad + i * (sw + sg), H - k * 1.7, sw, k * 0.9);
      }
    });
  }

  /** Gun Game: a step on the ladder: the view's edge flashes in the new weapon's colour and its card drops in. */
  private rung(world: World, id: number, r: Rect, k: number, y: number): void {
    const at = this.gunAt[id];
    const age = at ? world.time - at.t : 99;
    if (age > 1.9) return;
    const g = this.g;
    const L = world.match.gun!.ladder;
    const n = world.mods.shown(world.cars[id]);
    const kind = L[n - 1];
    const col = at.up ? ((this.T.weapons as Record<string, { color?: string }>)[kind]?.color ?? PAPER) : RED;
    if (age < 0.6) {
      const lw = k * 3 * (1 - age / 0.6);
      g.globalAlpha = 1 - age / 0.6;
      g.strokeStyle = col;
      g.lineWidth = lw;
      g.strokeRect(r.x + lw / 2, r.y + lw / 2, r.w - lw, r.h - lw);
    }
    const kick = at.up ? `WEAPON ${n} OF ${L.length}` : `DOWN A WEAPON · ${n} OF ${L.length}`;
    const name = NAMES[kind] ?? kind.toUpperCase();
    const ic = hasIcon(kind);
    const key = `gc|${Math.round(k * 10)}|${kick}|${name}|${col}|${ic}`;
    const s =
      this.kit.get(key) ??
      (() => {
        const H = Math.ceil(k * 11);
        const tx = k * 11.5;
        const w = Math.ceil(
          tx + Math.max(labelW(this.kit, "jb", k * 2.2, kick), labelW(this.kit, "bs", k * 6.5, name)) + k * 2,
        );
        return this.kit.panel(key, w, H, (c) => {
          c.fillStyle = SLAB;
          c.fillRect(0, 0, w, H);
          c.fillStyle = col;
          c.fillRect(0, H - k * 0.8, w, k * 0.8);
          if (ic) drawIcon(c, kind, k * 1.2, k * 0.8, k * 9);
          put(c, "jb", k * 2.2, col, kick, tx, k * 1.6, "l", "t");
          put(c, "bs", k * 6.5, PAPER, name, tx, H - k * 2, "l", "b");
        });
      })();
    const a = inOut(age, 1.9, 0.18, 0.3);
    g.globalAlpha = Math.max(0, Math.min(1, a));
    blit(g, s, Math.round(r.x + r.w / 2 - s.w / 2), Math.round(y - (1 - a) * k * 4));
    if (a >= 1) this.box("rung", r.x + r.w / 2 - s.w / 2, y, s.w, s.h);
    g.globalAlpha = 1;
  }

  private strap(st: Strap, cx: number, y: number, k: number, t: number): number {
    const g = this.g;
    const s = this.chip(st.text, st.color, k * 3.1, st.color);
    if (st.flash && t % 0.5 < 0.2) g.globalAlpha = 0.55;
    const vw = st.value ? labelW(this.kit, "bs", k * 4.2, st.value) + k * 2.4 : 0;
    const sx = cx - (s.w + vw) / 2;
    blit(g, s, sx, y);
    this.box("strap", sx, y, s.w + vw, s.h);
    if (st.value) {
      g.fillStyle = st.color;
      g.fillRect(sx + s.w, y, vw, s.h);
      label(g, this.kit, "bs", k * 4.2, INK, st.value, sx + s.w + vw / 2, y + s.h / 2, "c", "m");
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

  private wrecked(world: World, id: number, r: Rect, k: number, flying: number): void {
    const g = this.g;
    const car = world.cars[id];
    const t = world.time;
    const out = world.rules.mode === "stock" && world.match.out[id];
    // on the way to the respawn point the view clears and the card moves up out of it
    const go = easeOut(flying / 0.3);
    const a = easeOut((t - this.cardAfter[id] - (car.respawnAt - world.T.rules.respawnDelay)) / 0.25);
    if (a <= 0) return;
    g.fillStyle = `rgba(10,11,15,${(0.42 - 0.34 * go) * a})`;
    g.fillRect(r.x, r.y, r.w, r.h);
    const kb = this.killedBy[id];
    const kicker = out
      ? "NO LIVES LEFT"
      : kb && kb.by >= 0 && kb.by !== id
        ? `BY ${this.label(kb.by)} · ${NAMES[kb.weapon] ?? kb.weapon.toUpperCase()}${kb.forced ? " · KNOCKOUT" : ""}`
        : kb?.weapon && NAMES[kb.weapon] && kb.weapon !== "wreck" && kb.weapon !== "crash"
          ? NAMES[kb.weapon]
          : "SELF-DESTRUCTED";
    const head = out ? "OUT" : "WRECKED";
    const kp = Math.round(k * 2.3);
    const hp = Math.round(k * 13);
    const pad = k * 3;
    const bar = Math.ceil(k * 1.4);
    const w = Math.ceil(
      bar + pad * 2 + Math.max(labelW(this.kit, "jb", kp, kicker), labelW(this.kit, "bs", hp, head), k * 26),
    );
    const h = Math.ceil(k * 1.8 + capH("jb", kp) + k * 1.4 + capH("bs", hp) + k * (out ? 2 : 7.4));
    const s = this.kit.panel(`wr|${kicker}|${head}|${kp}|${out}`, w, h, (c) => {
      c.fillStyle = RED;
      c.fillRect(0, 0, bar, h);
      c.fillStyle = SLAB;
      c.fillRect(bar, 0, w - bar, h);
      put(c, "jb", kp, RED, kicker, bar + w / 2 - bar / 2, k * 1.8, "c", "t");
      put(c, "bs", hp, PAPER, head, bar + w / 2 - bar / 2, k * 1.8 + capH("jb", kp) + k * 1.4, "c", "t");
      if (!out) put(c, "jb", k * 2.4, DIM, "BACK IN", bar + w / 2 - bar / 2 - k * 1.2, h - k * 2.6, "r", "b");
    });
    const x = r.x + r.w / 2 - w / 2;
    const y = r.y + r.h * (0.4 - 0.14 * go) - h / 2 + (1 - a) * k * 3;
    g.globalAlpha = Math.max(0.01, a);
    blit(g, s, x, y);
    if (!out) {
      const left = Math.max(0, car.respawnAt - t);
      label(g, this.kit, "bs", k * 4.4, PAPER, left.toFixed(1), x + bar + w / 2 - bar / 2, y + h - k * 2.6, "l", "b");
      const total = Math.max(0.1, world.T.rules.respawnDelay);
      g.fillStyle = RED;
      g.fillRect(x + bar, y + h - Math.max(2, k * 0.6), (w - bar) * Math.min(1, left / total), Math.max(2, k * 0.6));
    }
    g.globalAlpha = 1;
  }

  private winner(world: World, id: number, r: Rect, k: number): void {
    const over = world.over!;
    const teams = world.T.rules.teams;
    const won = teams ? over.team === world.cars[id].team : over.team === id;
    const head = won ? "YOU WIN" : teams ? `${TEAM_NAMES[over.team % 4]} TEAM WINS` : `${this.label(over.team)} WINS`;
    const kicker = "FULL TIME";
    const kp = Math.round(k * 2.4);
    const hp = Math.round(k * 14);
    const pad = k * 3;
    const bar = Math.ceil(k * 1.6);
    const w = Math.ceil(bar + pad * 2 + Math.max(labelW(this.kit, "jb", kp, kicker), labelW(this.kit, "bs", hp, head)));
    const h = Math.ceil(k * 2 + capH("jb", kp) + k * 1.4 + capH("bs", hp) + k * 2.4);
    const col = teams ? this.colors[over.team % this.colors.length] : this.col(world, over.team);
    const s = this.kit.panel(`win|${head}|${kp}|${hp}|${won}|${col}|${this.accent}`, w, h, (c) => {
      c.fillStyle = won ? this.accent : col;
      c.fillRect(0, 0, bar, h);
      c.fillStyle = won ? PAPER : SLAB;
      c.fillRect(bar, 0, w - bar, h);
      put(c, "jb", kp, won ? INK : this.accent, kicker, bar + pad, k * 2, "l", "t");
      put(c, "bs", hp, won ? INK : PAPER, head, bar + pad, k * 2 + capH("jb", kp) + k * 1.4, "l", "t");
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
      num: string;
      id: number;
    }[] = [];
    for (const o of world.cars) {
      if (o.id === view.car || !o.alive || world.invisible(o)) continue;
      const p = o.body.pos;
      targets.push({
        x: p.x,
        y: p.y + 2.6,
        z: p.z,
        color: this.col(world, o.id),
        text: this.label(o.id),
        shape: this.shp(world, o.id),
        num: String(o.id + 1),
        id: o.id,
      });
    }
    if (rules) for (const h of rules.targets(world, view.car)) targets.push({ ...h, shape: -1, num: h.text, id: -1 });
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
        let top = y - s * 2.6;
        if (d < 170) {
          const c = this.nameChip(tg.text, tg.color, tg.shape, k);
          blit(g, c, x - c.w / 2, top - c.h);
          top -= c.h + k * 0.5;
        }
        if (rules && tg.id >= 0)
          for (const tag of rules.carTags(world, tg.id)) {
            rules.chip(g, this.kit, tag.text, tag.color, x, top, k);
            top -= k * 4.9;
          }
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
        up = r.h / 2 - k * (this.tl ? (world.match.gun ? 28.5 : 21) : 5),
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
      const c = this.tinyChip(tg.num, tg.color, tg.shape, k);
      const ux = Math.cos(ang),
        uy = Math.sin(ang);
      blit(g, c, x - ux * s * 2.6 - c.w / 2 - ux * c.w * 0.35, y - uy * s * 2.6 - c.h / 2 - uy * c.h * 0.35);
    }
  }

  private nameChip(text: string, color: string, shp: number, k: number) {
    const px = Math.round(k * 2.2);
    const key = `nc|${text}|${color}|${shp}|${px}`;
    const hit = this.kit.get(key);
    if (hit) return hit;
    const w = Math.ceil(labelW(this.kit, "jb", px, text) + k * 4.6);
    const h = Math.ceil(k * 3.6);
    return this.kit.panel(key, w, h, (c) => {
      c.fillStyle = SLAB;
      c.fillRect(0, 0, w, h);
      c.fillStyle = color;
      c.fillRect(0, h - Math.max(2, k * 0.4), w, Math.max(2, k * 0.4));
      shape(c, shp, k * 1.8, h / 2 - k * 0.15, k * 1.8, color);
      put(c, "jb", px, PAPER, text, k * 3.4, h / 2 - k * 0.15, "l", "m");
    });
  }

  private tinyChip(text: string, color: string, shp: number, k: number) {
    const px = Math.round(k * 2.2);
    const sw = shp >= 0 ? k * 2.6 : 0;
    const key = `tc|${text}|${color}|${shp}|${px}`;
    const hit = this.kit.get(key);
    if (hit) return hit;
    const w = Math.ceil(labelW(this.kit, "jb", px, text) + sw + k * 1.6);
    const h = Math.ceil(k * 3.4);
    return this.kit.panel(key, w, h, (c) => {
      c.fillStyle = SLAB;
      c.fillRect(0, 0, w, h);
      if (shp >= 0) shape(c, shp, k * 0.8 + k * 0.9, h / 2, k * 1.8, color);
      put(c, "jb", px, color, text, k * 0.8 + sw, h / 2, "l", "m");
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
      put(c, "jb", k * 2.2, this.accent, "THE TABLE", x0, r.h * 0.26, "l", "b");
      rows.forEach((row, j) => {
        const y = r.h * 0.3 + j * k * 9;
        const col = this.col(world, row.id);
        c.fillStyle = col;
        c.fillRect(x0, y, k * 7, k * 7.4);
        put(c, "bs", k * 6, onColor(col), String(row.id + 1), x0 + k * 3.5, y + k * 3.7, "c", "m");
        shape(c, this.shp(world, row.id), x0 + k * 10, y + k * 3.7, k * 2.4, col);
        put(c, "ar", k * 3.2, PAPER, this.label(row.id), x0 + k * 13, y + k * 3.7, "l", "m");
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
