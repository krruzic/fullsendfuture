// The HUD's drawing kit: the broadcast fonts, a sprite cache (text and composed panels are rasterised once into small
// canvases and only blitted per frame: re-rasterising text every frame was the HUD's main CPU cost), the player
// shapes (colour-blind safe: every player colour also has a shape and a number), weapon pictures and easing.
import bsUrl from "../../assets/fonts/BigShouldersDisplay.woff2?url";
import arUrl from "../../assets/fonts/Archivo.woff2?url";
import jbUrl from "../../assets/fonts/JetBrainsMono.woff2?url";
import type { HudCtx } from "./hudGl.ts";

export const INK = "#0a0b0f";
export const PAPER = "#f2efe8";
export const DIM = "#9aa3ad";
export const RED = "#ff3b2f";
export const SLAB = "rgba(10,11,15,0.86)";

/** Big Shoulders (numerals, headlines), Archivo expanded (names), JetBrains Mono (data, kickers). */
export type Face = "bs" | "ar" | "jb";
const FONT: Record<Face, (px: number) => string> = {
  bs: (px) => `900 ${px}px HudBS, sans-serif`,
  ar: (px) => `800 ${px}px HudAR, sans-serif`,
  jb: (px) => `700 ${px}px HudJB, monospace`,
};
/** Cap height as a share of the font size (layout puts caps / numerals by their visible box). */
const CAP: Record<Face, number> = { bs: 0.74, ar: 0.72, jb: 0.73 };

export interface Sprite {
  /** The atlas page it lives on (or its own canvas when too big for one) and where on it. */
  c: HTMLCanvasElement;
  sx: number;
  sy: number;
  /** Size (device px) and where the anchor sits inside it. */
  w: number;
  h: number;
  ox: number;
  oy: number;
  /** Layout numbers a caller keeps with its panel (where live parts go). */
  meta?: number[];
}

let fontsLoaded = false;
const listeners: (() => void)[] = [];
void Promise.all(
  [
    new FontFace("HudBS", `url(${bsUrl})`, { weight: "100 900" }),
    new FontFace("HudAR", `url(${arUrl})`, { weight: "100 900", stretch: "62% 125%" }),
    new FontFace("HudJB", `url(${jbUrl})`, { weight: "100 800" }),
  ].map((f) => f.load().then((ff) => document.fonts.add(ff))),
)
  .catch(() => null)
  .then(() => {
    fontsLoaded = true;
    for (const f of listeners) f();
  });

const PAGE = 2048;
const BIG = 900;

/**
 * Sprites by key, built on first use into one atlas canvas (shelf-packed), so per frame the HUD blits from a single
 * texture; when the atlas is full it starts over (the sprites in use rebuild over the next frame). Panels too big
 * for it get their own canvas. Cleared when the fonts arrive.
 */
export class SpriteCache {
  private map = new Map<string, Sprite>();
  private measure = document.createElement("canvas").getContext("2d")!;
  /** The atlas (src/app/hudGl.ts keeps a texture of it: `dirty` is what was drawn since it last looked, x, y, w, h). */
  readonly page = document.createElement("canvas");
  readonly dirty: [number, number, number, number][] = [];
  /** Before the atlas starts over. */
  onClear: (() => void) | null = null;
  private pg: CanvasRenderingContext2D;
  private shelves: { y: number; h: number; x: number }[] = [];
  private top = 0;
  builds = 0;
  resets = 0;

  constructor() {
    this.page.width = PAGE;
    this.page.height = PAGE;
    this.pg = this.page.getContext("2d")!;
    listeners.push(() => this.clear());
  }

  get ready(): boolean {
    return fontsLoaded;
  }

  /** A cached sprite (check before measuring anything for a panel). */
  get(key: string): Sprite | undefined {
    return this.map.get(key);
  }

  private alloc(w: number, h: number): { x: number; y: number } {
    const W = w + 2,
      H = h + 2;
    for (const sh of this.shelves)
      if (H <= sh.h && sh.h <= H * 1.5 + 4 && sh.x + W <= PAGE) {
        sh.x += W;
        return { x: sh.x - W, y: sh.y };
      }
    if (this.top + H > PAGE) {
      this.clear();
      this.resets++;
    }
    const sh = { y: this.top, h: H, x: W };
    this.shelves.push(sh);
    this.top += H;
    return { x: 0, y: sh.y };
  }

  /** A panel drawn by `draw` into a w x h box (anchor ox, oy inside it), cached under `key`. */
  panel(key: string, w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, ox = 0, oy = 0): Sprite {
    const hit = this.map.get(key);
    if (hit) return hit;
    const cw = Math.max(1, Math.ceil(w)),
      ch = Math.max(1, Math.ceil(h));
    let s: Sprite;
    if (cw > BIG || ch > BIG) {
      const c = document.createElement("canvas");
      c.width = cw;
      c.height = ch;
      const g = c.getContext("2d")!;
      g.translate(ox, oy);
      draw(g);
      s = { c, sx: 0, sy: 0, w: cw, h: ch, ox, oy };
    } else {
      const at = this.alloc(cw, ch);
      const g = this.pg;
      g.save();
      g.beginPath();
      g.rect(at.x, at.y, cw, ch);
      g.clip();
      g.clearRect(at.x, at.y, cw, ch);
      g.translate(at.x + ox, at.y + oy);
      draw(g);
      g.restore();
      if (this.onClear) this.dirty.push([at.x, at.y, cw, ch]);
      s = { c: this.page, sx: at.x, sy: at.y, w: cw, h: ch, ox, oy };
    }
    this.map.set(key, s);
    this.builds++;
    return s;
  }

  /** Text width at a face and size (px). */
  width(face: Face, px: number, text: string): number {
    const key = `${face}|${Math.round(px)}|${text}`;
    let w = this.widths.get(key);
    if (w === undefined) {
      this.measure.font = FONT[face](Math.round(px));
      this.measure.fontStretch = face === "ar" ? "expanded" : "normal";
      w = this.measure.measureText(text).width;
      if (this.widths.size > 2000) this.widths.clear();
      this.widths.set(key, w);
    }
    return w;
  }
  private widths = new Map<string, number>();

  /** One line of text; the anchor is the left end of the baseline. */
  text(face: Face, px: number, color: string, text: string, outline = 0): Sprite {
    const p = Math.round(px);
    const ol = Math.round(outline);
    const key = `t|${face}|${p}|${color}|${ol}|${text}`;
    const hit = this.map.get(key);
    if (hit) return hit;
    const w = this.width(face, p, text);
    const pad = ol + 2;
    return this.panel(
      key,
      w + pad * 2,
      p * 1.25 + pad * 2,
      (g) => {
        g.font = FONT[face](p);
        if (face === "ar") g.fontStretch = "expanded";
        g.textBaseline = "alphabetic";
        if (ol) {
          g.lineJoin = "round";
          g.lineWidth = ol * 2;
          g.strokeStyle = "rgba(10,11,15,0.9)";
          g.strokeText(text, 0, 0);
        }
        g.fillStyle = color;
        g.fillText(text, 0, 0);
      },
      pad,
      pad + p * 0.98,
    );
  }

  private digitSets = new Map<string, DigitSet>();

  /** The digits of a face, size and colour by character code (widths and sprites filled in as they are used):
   * numbers are drawn every frame, one key lookup per number instead of three per digit. */
  digits(face: Face, px: number, color: string): DigitSet {
    const p = Math.round(px);
    const key = `${face}|${p}|${color}`;
    let d = this.digitSets.get(key);
    if (!d) this.digitSets.set(key, (d = { face, px: p, color, w: [], s: [] }));
    return d;
  }

  clear(): void {
    this.onClear?.();
    this.dirty.length = 0;
    this.digitSets.clear();
    this.map.clear();
    this.widths.clear();
    this.shelves = [];
    this.top = 0;
    this.pg.clearRect(0, 0, PAGE, PAGE);
  }
}

export interface DigitSet {
  face: Face;
  px: number;
  color: string;
  w: (number | undefined)[];
  s: (Sprite | undefined)[];
}

/** Draw a sprite with its anchor at x, y. */
export function blit(g: HudCtx, s: Sprite, x: number, y: number): void {
  g.drawImage(s.c, s.sx, s.sy, s.w, s.h, Math.round(x - s.ox), Math.round(y - s.oy), s.w, s.h);
}

const NUMERIC = /^[0-9.:]+$/;

/**
 * Text placed by its visible caps: align l / c / r on x, the caps' top (t), middle (m) or baseline (b) on y.
 * Returns the width.
 */
export function label(
  g: HudCtx,
  k: SpriteCache,
  face: Face,
  px: number,
  color: string,
  text: string,
  x: number,
  y: number,
  align: "l" | "c" | "r" = "l",
  v: "t" | "m" | "b" = "b",
  outline = 0,
): number {
  const cap = Math.round(px) * CAP[face];
  if (!outline && NUMERIC.test(text)) {
    // numbers change every frame or second: composed from cached digits instead of one sprite per value
    const D = k.digits(face, px, color);
    const n = text.length;
    let w = 0;
    for (let i = 0; i < n; i++) {
      const c = text.charCodeAt(i);
      w += D.w[c] ??= k.width(face, px, text[i]);
    }
    let cx = align === "l" ? x : align === "c" ? x - w / 2 : x - w;
    const by = v === "b" ? y : v === "t" ? y + cap : y + cap / 2;
    for (let i = 0; i < n; i++) {
      const c = text.charCodeAt(i);
      blit(g, (D.s[c] ??= k.text(face, px, color, text[i])), cx, by);
      cx += D.w[c]!;
    }
    return w;
  }
  const s = k.text(face, px, color, text, outline);
  const w = s.w - 2 * s.ox;
  const bx = align === "l" ? x : align === "c" ? x - w / 2 : x - w;
  const by = v === "b" ? y : v === "t" ? y + cap : y + cap / 2;
  blit(g, s, bx, by);
  return w;
}

/** Visible width of a label (what `label` returns), without drawing. */
export function labelW(k: SpriteCache, face: Face, px: number, text: string): number {
  return k.width(face, Math.round(px), text);
}

/** Text drawn straight into a panel being built (same placement as `label`). */
export function put(
  g: CanvasRenderingContext2D,
  face: Face,
  px: number,
  color: string,
  text: string,
  x: number,
  y: number,
  align: "l" | "c" | "r" = "l",
  v: "t" | "m" | "b" = "b",
): void {
  const p = Math.round(px);
  g.font = FONT[face](p);
  g.fontStretch = face === "ar" ? "expanded" : "normal";
  g.textAlign = align === "l" ? "left" : align === "c" ? "center" : "right";
  g.textBaseline = "alphabetic";
  g.fillStyle = color;
  const cap = p * CAP[face];
  g.fillText(text, x, v === "b" ? y : v === "t" ? y + cap : y + cap / 2);
}

export function capH(face: Face, px: number): number {
  return Math.round(px) * CAP[face];
}

/** The player's shape (P1 circle, P2 triangle, P3 square, P4 diamond), centred on x, y, size s (its height). */
export function shape(g: CanvasRenderingContext2D, i: number, x: number, y: number, s: number, fill: string): void {
  const r = s / 2;
  g.fillStyle = fill;
  g.beginPath();
  switch (((i % 4) + 4) % 4) {
    case 0:
      g.arc(x, y, r * 0.92, 0, Math.PI * 2);
      break;
    case 1:
      g.moveTo(x, y - r);
      g.lineTo(x + r * 1.08, y + r * 0.85);
      g.lineTo(x - r * 1.08, y + r * 0.85);
      break;
    case 2:
      g.rect(x - r * 0.82, y - r * 0.82, r * 1.64, r * 1.64);
      break;
    default:
      g.moveTo(x, y - r * 1.05);
      g.lineTo(x + r * 0.95, y);
      g.lineTo(x, y + r * 1.05);
      g.lineTo(x - r * 0.95, y);
  }
  g.closePath();
  g.fill();
}

/** Ink or paper, whichever reads on a colour. */
export function onColor(hex: string): string {
  const n = parseInt(hex.slice(1), 16);
  const l = (0.2126 * ((n >> 16) & 255) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255)) / 255;
  return l > 0.5 ? INK : PAPER;
}

const ICONS = [
  "gatling",
  "grenade",
  "invis",
  "mine",
  "missile",
  "plasma",
  "ram",
  "repair",
  "rocket",
  "shield",
  "sonic",
];
const images = new Map<string, HTMLImageElement>();
for (const k of ICONS) {
  const im = new Image();
  im.src = `icons/weapons/${k}.png`;
  images.set(k, im);
}

/** Whether a weapon / power-up has a picture (the pea shooter is drawn). */
export function hasIcon(kind: string): boolean {
  const im = images.get(kind);
  return kind === "pea" || !!(im && im.complete && im.naturalWidth);
}

/** The weapon / power-up picture (the menus' pickup renders) at x, y, size s; the pea shooter is drawn. */
export function drawIcon(g: CanvasRenderingContext2D, kind: string, x: number, y: number, s: number): void {
  if (kind === "pea") {
    g.fillStyle = "#ffe9a0";
    for (const [cx, r, a] of [
      [0.66, 0.2, 1],
      [0.34, 0.12, 0.55],
      [0.12, 0.07, 0.3],
    ]) {
      g.globalAlpha = a;
      g.beginPath();
      g.arc(x + s * cx, y + s * 0.5, s * r, 0, Math.PI * 2);
      g.fill();
    }
    g.globalAlpha = 1;
    return;
  }
  const im = images.get(kind);
  if (!im || !im.complete || !im.naturalWidth) return;
  g.imageSmoothingQuality = "high";
  g.drawImage(im, x, y, s, s);
}

/** The ∞ sign as a stroked lemniscate (the numeral face has none), w wide, centred on x, y. */
export function infinity(g: CanvasRenderingContext2D, x: number, y: number, w: number, color: string): void {
  const a = w / 2.3;
  g.strokeStyle = color;
  g.lineWidth = w * 0.13;
  g.lineJoin = "round";
  g.beginPath();
  for (let i = 0; i <= 64; i++) {
    const t = (i / 64) * Math.PI * 2;
    const d = 1 + Math.sin(t) ** 2;
    const px = x + (a * 1.1 * Math.cos(t)) / d;
    const py = y + (a * 1.3 * Math.sin(t) * Math.cos(t)) / d;
    if (i) g.lineTo(px, py);
    else g.moveTo(px, py);
  }
  g.closePath();
  g.stroke();
}

export const easeOut = (t: number): number => 1 - Math.pow(1 - Math.max(0, Math.min(1, t)), 3);

/** 0 -> 1 over `inT`, hold, 1 -> 0 over `outT` before `life` ends (for slide-ins). */
export function inOut(age: number, life: number, inT = 0.22, outT = 0.3): number {
  if (age < 0 || age > life) return 0;
  return Math.min(easeOut(age / inT), easeOut((life - age) / outT));
}
