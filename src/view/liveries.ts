// Liveries (docs/cars.md "Liveries"): each car wears a sheet of its five square-on views (left, right, top, front,
// rear) in the car's own metres, which the body shader (src/view/carPaint.ts) projects back onto it by the surface's
// facing. Designs are drawn to the body's anchors (data/liveries.json: doors, bonnet, flank, arches), so nothing is
// stretched to a box, both flanks read the right way round and shapes keep their size in metres on every car.
// A standard sheet is a mask (r = livery colour, g = plate, b = ink), so a change of colour redraws nothing.
import * as THREE from "three";
import DATA from "../../data/liveries.json" with { type: "json" };
import { carTuning } from "../sim/cars.ts";
import { defaultTuning } from "../sim/tuning.ts";
import { TEX } from "./assets.ts";

export const LIVERIES = ["flames", "stripes", "checks", "camo", "number", "split", "chevrons", "lightning"];
/** A car's own skins (src/view/specials.ts), after the liveries any car can wear. */
export const SPECIAL_LIVERIES = ["special", "special2", "special3", "special4"];
export const isSpecial = (l: string | null | undefined): boolean => !!l && SPECIAL_LIVERIES.includes(l);

export interface Layout {
  top0?: number;
  belt: number;
  sill: number;
  nose: number;
  tail: number;
  hood: number[];
  stripe: number[];
  split: number;
  side: number[][];
  top: number[][];
  rear: number[][];
  absorb: boolean;
  keep: number[] | null;
}
export const layoutOf = (id: string): Layout => (DATA as unknown as Record<string, Layout>)[id] ?? DATA.cabbie;

export type View = "left" | "right" | "top" | "front" | "rear";
export const VIEWS: View[] = ["left", "right", "top", "front", "rear"];
const PAD = 0.08;

/** Where the five views sit on a car's sheet (metres from the top left corner), from its box. */
export class SheetPlan {
  readonly w: number;
  readonly h: number;
  readonly at: Record<View, [number, number]>;
  readonly size: Record<View, [number, number]>;
  constructor(readonly box: THREE.Box3) {
    const { min, max } = box;
    const L = max.z - min.z,
      W = max.x - min.x,
      H = max.y - min.y;
    this.size = { left: [L, H], right: [L, H], top: [L, W], front: [W, H], rear: [W, H] };
    this.at = {
      left: [PAD, PAD],
      right: [PAD, H + 2 * PAD],
      top: [PAD, 2 * H + 3 * PAD],
      front: [L + 2 * PAD, PAD],
      rear: [L + 2 * PAD, H + 2 * PAD],
    };
    this.w = L + W + 3 * PAD;
    this.h = 2 * H + W + 4 * PAD;
  }
}

export type Ctx = CanvasRenderingContext2D;

/** Draws on one view in the car's metres: a side takes (z, y), the top (z, x), front and rear (x, y). */
export class Pen {
  constructor(
    readonly g: Ctx,
    readonly plan: SheetPlan,
    readonly px: number,
  ) {}

  /** Runs `f` clipped to a view with its axes set (a mirrored view mirrors shapes: words go through `text`). */
  view(v: View, f: (g: Ctx) => void): void {
    const { g, px, plan } = this;
    const { min, max } = plan.box;
    const [ax, ay] = plan.at[v];
    const [w, h] = plan.size[v];
    g.save();
    g.setTransform(px, 0, 0, px, 0, 0);
    g.beginPath();
    g.rect(ax - PAD / 2, ay - PAD / 2, w + PAD, h + PAD);
    g.clip();
    const sx = v === "left" || v === "rear" ? -1 : 1;
    const ox = v === "left" ? ax + max.z : v === "rear" ? ax + max.x : v === "front" ? ax - min.x : ax - min.z;
    const oy = ay + (v === "top" ? max.x : max.y);
    g.transform(sx, 0, 0, -1, ox, oy);
    f(g);
    g.restore();
  }

  both(f: (g: Ctx) => void): void {
    this.view("left", f);
    this.view("right", f);
  }

  /** Upright, unmirrored drawing round a point of a view (y down, metres); on the top, up is the car's nose. */
  upright(v: View, a: number, b: number, f: (g: Ctx) => void): void {
    this.view(v, (g) => {
      g.translate(a, b);
      if (v === "top") g.rotate(-Math.PI / 2);
      const flip = v === "left" || v === "rear";
      g.scale(flip ? -1 : 1, -1);
      f(g);
    });
  }

  /** A word centred on a point of a view, `h` tall (capitals), squeezed to `max` wide. */
  text(v: View, s: string, a: number, b: number, h: number, o: TextOpts = {}): void {
    this.upright(v, a, b, (g) => word(g, s, h, o));
  }
}

export interface TextOpts {
  fill?: string;
  max?: number;
  weight?: number;
  slant?: number;
  stroke?: string;
  /** Outline width, as a part of the height. */
  line?: number;
  font?: string;
}
const CAP = 0.73;
export function word(g: Ctx, s: string, h: number, o: TextOpts = {}): void {
  g.save();
  // (drawn large and scaled down: canvas fonts below a pixel are not laid out)
  g.font = `${o.weight ?? 900} 100px ${o.font ?? "LiveryBS"}, "Big Shoulders Display", "Arial Narrow", sans-serif`;
  g.textAlign = "center";
  g.textBaseline = "alphabetic";
  const k = h / (100 * CAP);
  const w = g.measureText(s).width * k;
  g.transform(1, 0, -(o.slant ?? 0), 1, 0, 0);
  g.scale(k * (o.max && w > o.max ? o.max / w : 1), k);
  g.translate(0, 50 * CAP);
  if (o.stroke) {
    g.lineJoin = "round";
    g.lineWidth = (o.line ?? 0.16) * 100;
    g.strokeStyle = o.stroke;
    g.strokeText(s, 0, 0);
  }
  g.fillStyle = o.fill ?? "#000";
  g.fillText(s, 0, 0);
  g.restore();
}

// the three mask channels
const LIV = "#f00",
  PLATE = "#0f0",
  INK = "#00f";

const poly = (g: Ctx, p: number[][], fill: string) => {
  g.fillStyle = fill;
  g.beginPath();
  p.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
  g.closePath();
  g.fill();
};

/**
 * A flame front running toward -a (the tail): solid ahead of `a0`, `n` tongues between `b0` and `b1` with the lengths
 * in `len`, a round gap between each pair, the tips swept toward b1.
 */
function flames(g: Ctx, a1: number, a0: number, b0: number, b1: number, len: number[], sweep: number): void {
  const n = len.length;
  const p = (b1 - b0) / n;
  g.beginPath();
  g.moveTo(a1, b0);
  g.lineTo(a0 - len[0] * 0.2, b0);
  for (let i = 0; i < n; i++) {
    const lo = b0 + p * i,
      hi = lo + p,
      L = len[i],
      tip = lo + p * (0.5 + sweep);
    // the lower edge sags, then curls up to the tip; the upper one swells and dives back into the round gap
    g.bezierCurveTo(a0 - L * 0.3, lo - p * 0.16, a0 - L * 0.62, lo - p * 0.02, a0 - L, tip);
    g.bezierCurveTo(a0 - L * 0.72, lo + p * 0.42, a0 - L * 0.5, hi + p * 0.12, a0 - L * 0.06, hi - p * 0.26);
    if (i < n - 1) g.bezierCurveTo(a0 + p * 0.42, hi - p * 0.36, a0 + p * 0.42, hi + p * 0.2, a0, hi + p * 0.1);
  }
  g.lineTo(a1, b1);
  g.closePath();
  g.fill();
}

type Draw = (p: Pen, l: Layout, c: { front: number; rear: number; r: number; number: string }) => void;

/** The number on its plate: a white disc, a ring in the livery colour and a keyline, the figure in ink. */
function roundel(p: Pen, v: View, a: number, b: number, d: number, n: string): void {
  p.upright(v, a, b, (g) => {
    const r = d / 2;
    for (const [k, c] of [
      [1, INK],
      [0.955, LIV],
      [0.86, PLATE],
    ] as const) {
      g.fillStyle = c;
      g.beginPath();
      g.arc(0, 0, r * k, 0, Math.PI * 2);
      g.fill();
    }
    word(g, n, d * 0.66, { fill: INK, max: d * 0.68 });
  });
}

const DRAW: Record<string, Draw> = {
  number(p, l, c) {
    const b = p.plan.box;
    // the stripe behind the roundels: over the top, and along the flank
    p.view("top", (g) => {
      g.fillStyle = LIV;
      const w = Math.min(0.24, l.hood[2] * 0.42);
      g.fillRect(b.min.z, -w, b.max.z - b.min.z, w * 2);
    });
    for (const v of ["front", "rear"] as View[])
      p.view(v, (g) => {
        g.fillStyle = LIV;
        const w = Math.min(0.24, l.hood[2] * 0.42);
        g.fillRect(-w, b.min.y, w * 2, b.max.y - b.min.y);
      });
    const [y, h] = l.stripe;
    p.both((g) => {
      g.fillStyle = LIV;
      g.fillRect(b.min.z, y - h * 0.3, b.max.z - b.min.z, h * 0.6);
    });
    for (const [z, y2, d] of l.side) for (const v of ["left", "right"] as View[]) roundel(p, v, z, y2, d, c.number);
    for (const [z, x, d] of l.top) roundel(p, "top", z, x, d, c.number);
    for (const [x, y2, d] of l.rear) roundel(p, "rear", x, y2, d, c.number);
  },
  stripes(p, l) {
    const b = p.plan.box;
    const s = Math.min(1, l.hood[2] / 0.75);
    const twin = (g: Ctx, along: (g: Ctx, x0: number, w: number) => void) => {
      for (const sx of [-1, 1]) {
        g.fillStyle = LIV;
        along(g, sx > 0 ? 0.05 * s : -0.29 * s, 0.24 * s);
        along(g, sx > 0 ? 0.325 * s : -0.355 * s, 0.03 * s);
      }
    };
    p.view("top", (g) => twin(g, (q, x, w) => q.fillRect(b.min.z, x, b.max.z - b.min.z, w)));
    for (const v of ["front", "rear"] as View[])
      p.view(v, (g) => twin(g, (q, x, w) => q.fillRect(x, b.min.y, w, b.max.y - b.min.y)));
    const [y, h] = l.stripe;
    p.both((g) => {
      g.fillStyle = LIV;
      g.fillRect(b.min.z, y - h / 2, b.max.z - b.min.z, h);
      g.fillRect(b.min.z, y + h * 0.72, b.max.z - b.min.z, h * 0.2);
    });
  },
  checks(p, l) {
    const b = p.plan.box;
    const fh = l.belt - l.sill;
    const q = Math.min(0.24, fh / 3.2);
    const top = Math.min(l.belt - 0.04, l.stripe[0] + q * 1.6);
    p.both((g) => {
      g.fillStyle = LIV;
      for (let k = Math.floor(b.min.z / q); k * q < b.max.z; k++)
        g.fillRect(k * q, top - q * (k & 1 ? 2 : 1), q + 0.001, q);
      g.fillRect(b.min.z, top + q * 0.12, b.max.z - b.min.z, q * 0.14);
      g.fillRect(b.min.z, top - q * 2.26, b.max.z - b.min.z, q * 0.14);
    });
    const t = Math.min(0.24, l.hood[2] / 2);
    p.view("top", (g) => {
      g.fillStyle = LIV;
      for (let k = Math.floor(b.min.z / t); k * t < b.max.z; k++)
        for (let j = -2; j < 2; j++) if ((k + j) & 1) g.fillRect(k * t, j * t, t + 0.001, t);
    });
    for (const v of ["front", "rear"] as View[])
      p.view(v, (g) => {
        g.fillStyle = LIV;
        for (let k = Math.floor(b.min.y / t); k * t < b.max.y; k++)
          for (let j = -2; j < 2; j++) if ((k + j) & 1) g.fillRect(j * t, k * t, t + 0.001, t);
      });
  },
  camo(p) {
    const { min, max } = p.plan.box;
    const q = 0.07;
    const hash = (x: number, y: number, z: number) => {
      const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453;
      return s - Math.floor(s);
    };
    const f = (t: number) => t * t * (3 - 2 * t);
    const noise = (x: number, y: number, z: number) => {
      const i = [Math.floor(x), Math.floor(y), Math.floor(z)];
      const u = [f(x - i[0]), f(y - i[1]), f(z - i[2])];
      let s = 0;
      for (let k = 0; k < 8; k++) {
        const d = [k & 1, (k >> 1) & 1, k >> 2];
        s += hash(i[0] + d[0], i[1] + d[1], i[2] + d[2]) * d.reduce((m, e, j) => m * (e ? u[j] : 1 - u[j]), 1);
      }
      return s;
    };
    // the pattern lives in the car's space, so the views agree where they meet
    const at = (x: number, y: number, z: number) => {
      const a =
        noise(x * 2.2 + z * 0.7 + 7, y * 3 + z * 0.9 + 3, z * 1.7 - y) +
        0.55 * (noise(x * 5, y * 5 + z, z * 4.2 + 9) - 0.5);
      const k =
        noise(x * 2.4 - z * 0.6 + 31, y * 3 - z * 0.8 + 11, z * 1.9 + y + 5) +
        0.55 * (noise(x * 5 + 5, y * 5 - z, z * 4.2) - 0.5);
      return k > 0.7 ? INK : a > 0.5 ? LIV : null;
    };
    const fill = (v: View, a0: number, a1: number, b0: number, b1: number, pt: (a: number, b: number) => number[]) =>
      p.view(v, (g) => {
        for (let a = Math.floor(a0 / q); a * q < a1; a++)
          for (let b = Math.floor(b0 / q); b * q < b1; b++) {
            const [x, y, z] = pt((a + 0.5) * q, (b + 0.5) * q);
            const c = at(x, y, z);
            if (!c) continue;
            g.fillStyle = c;
            g.fillRect(a * q, b * q, q + 0.002, q + 0.002);
          }
      });
    const hw = max.x * 0.9;
    fill("left", min.z, max.z, min.y, max.y, (z, y) => [hw, y, z]);
    fill("right", min.z, max.z, min.y, max.y, (z, y) => [-hw, y, z]);
    fill("top", min.z, max.z, min.x, max.x, (z, x) => [x, 0, z]);
    fill("front", min.x, max.x, min.y, max.y, (x, y) => [x, y, max.z]);
    fill("rear", min.x, max.x, min.y, max.y, (x, y) => [x, y, min.z]);
  },
  split(p, l) {
    const b = p.plan.box;
    // the cut leans back from the belt to the sill, and runs straight across the top at the belt's z
    const lean = 0.75;
    const zAt = (y: number) => l.split + (y - l.belt) * lean;
    p.both((g) => {
      const cut = (d0: number, d1: number, c: string) =>
        poly(
          g,
          [
            [zAt(b.max.y) + d0, b.max.y],
            [zAt(b.min.y) + d0, b.min.y],
            [d1 < -5 ? b.min.z - 1 : zAt(b.min.y) + d1, b.min.y],
            [d1 < -5 ? b.min.z - 1 : zAt(b.max.y) + d1, b.max.y],
          ],
          c,
        );
      cut(0, -9, LIV);
      cut(0.07, 0, PLATE);
      cut(0.26, 0.15, LIV);
    });
    p.view("top", (g) => {
      const z = l.split;
      g.fillStyle = LIV;
      g.fillRect(b.min.z - 1, b.min.x - 1, z - b.min.z + 1, 4);
      g.fillRect(z + 0.15, b.min.x - 1, 0.11, 4);
      g.fillStyle = PLATE;
      g.fillRect(z, b.min.x - 1, 0.07, 4);
    });
    p.view("rear", (g) => {
      g.fillStyle = LIV;
      g.fillRect(b.min.x - 1, b.min.y - 1, 5, 5);
    });
  },
  chevrons(p, l) {
    const b = p.plan.box;
    const chev = (g: Ctx, a: number, mid: number, half: number, t: number, dir: number, fill = LIV) =>
      poly(
        g,
        [
          [a, mid],
          [a - dir * half * 0.8, mid + half],
          [a - dir * (half * 0.8 + t), mid + half],
          [a - dir * t, mid],
          [a - dir * (half * 0.8 + t), mid - half],
          [a - dir * half * 0.8, mid - half],
        ],
        fill,
      );
    const half = (l.belt - l.sill) / 2,
      mid = (l.belt + l.sill) / 2;
    p.both((g) => {
      const step = half * 0.98;
      for (let k = 0, a = l.nose; a > l.tail; k++, a -= step) chev(g, a, mid, half * 1.04, step * 0.5, 1);
    });
    p.view("top", (g) => {
      const w = Math.min(0.5, l.hood[2] * 0.62);
      const step = 0.4 * (w / 0.5) + 0.06;
      for (let a = b.max.z; a > b.min.z; a -= step) chev(g, a, 0, w, step * 0.5, 1);
    });
    p.view("rear", (g) => {
      const w = 0.24;
      g.fillStyle = LIV;
      for (let k = -8; k < 9; k++)
        for (const s of [-1, 1])
          poly(
            g,
            [
              [0, k * w * 2],
              [0, k * w * 2 + w],
              [s * 1.2, k * w * 2 + w - 1.0],
              [s * 1.2, k * w * 2 - 1.0],
            ],
            LIV,
          );
    });
  },
  lightning(p, l) {
    // a bolt of three strokes striking back from the nose, thick at the front, with a keyline
    const bolt = (g: Ctx, a0: number, a1: number, lo: number, hi: number) => {
      const L = a0 - a1,
        H = hi - lo;
      const at = (u: number, v: number) => [a0 - u * L, lo + v * H];
      const pts = [
        at(0, 0.98),
        at(0.4, 0.62),
        at(0.36, 0.9),
        at(0.7, 0.46),
        at(0.665, 0.7),
        at(1, 0.1),
        at(0.6, 0.3),
        at(0.635, 0.06),
        at(0.3, 0.38),
        at(0.335, 0.12),
        at(0, 0.45),
      ];
      g.lineJoin = "miter";
      g.lineWidth = 0.05;
      g.strokeStyle = PLATE;
      g.beginPath();
      pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
      g.closePath();
      g.stroke();
      poly(g, pts, LIV);
    };
    p.both((g) => bolt(g, l.nose + 0.1, l.tail, l.sill - 0.02, l.belt + 0.02));
    p.view("top", (g) => {
      const w = Math.min(0.42, l.hood[2] * 0.62);
      bolt(g, l.hood[1] + 0.1, l.hood[0] - 0.05, -w, w);
      if (l.tail < -1.9) bolt(g, -0.1, l.tail, -w, w);
    });
  },
  flames(p, l, c) {
    const b = p.plan.box;
    const H = l.belt - l.sill;
    p.both((g) => {
      g.fillStyle = LIV;
      const n = Math.max(3, Math.min(5, Math.round(H / 0.19)));
      // solid over the front arch, the tongues licking back along the doors
      const root = c.front - c.r * 0.62;
      const reach = root - (c.rear + c.r * 0.55);
      const k = [0.62, 1, 0.74, 1.12, 0.8];
      flames(
        g,
        b.max.z + 0.1,
        root,
        l.sill - 0.25,
        l.belt + (H < 0.7 ? 0.06 : 0),
        k.slice(0, n).map((x) => x * reach),
        0.32,
      );
    });
    p.view("top", (g) => {
      g.fillStyle = LIV;
      const [z0, z1, w] = l.hood;
      const L = (z1 - z0) * 0.8;
      const root = z1 - (z1 - z0) * 0.3;
      const W = Math.min(b.max.x, w + 0.15);
      // the two halves mirror each other about the centreline, the longest licks beside it
      for (const s of [1, -1]) {
        g.save();
        g.scale(1, s);
        flames(g, b.max.z + 0.1, root, 0, W, [L * 1.02, L * 0.66, L * 0.95], 0.12);
        g.restore();
      }
    });
    p.view("front", (g) => {
      g.fillStyle = LIV;
      g.fillRect(b.min.x - 0.1, b.min.y - 0.1, 4, 4);
    });
  },
};

let font: Promise<void> | null = null;
/** The livery lettering's face (a sheet drawn before it is there is drawn again). */
export function liveryFont(): Promise<void> {
  return (font ??= (async () => {
    const f = new FontFace(
      "LiveryBS",
      `url(${new URL("../../assets/fonts/BigShouldersDisplay.woff2", import.meta.url).href})`,
      { weight: "100 900" },
    );
    document.fonts.add(await f.load());
  })().catch(() => undefined));
}

export interface Sheet {
  tex: THREE.Texture;
  /** Offsets of the views in uv, and uv per metre (the shader's uniforms). */
  plan: SheetPlan;
}
const sheets = new Map<string, Sheet>();
const KEEP = 12;
const T = defaultTuning();

/** Texture width: about 200 px a metre (half that on a phone). */
export const sheetPx = () => (TEX.lite ? 768 : 1536);

export function canvasSheet(plan: SheetPlan, width: number, draw: (p: Pen) => void): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  const px = width / plan.w;
  c.width = width;
  c.height = Math.round(plan.h * px);
  const paint = () => {
    const g = c.getContext("2d")!;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, c.width, c.height);
    draw(new Pen(g, plan, px));
  };
  paint();
  const t = new THREE.CanvasTexture(c);
  t.flipY = false;
  t.anisotropy = 8;
  if (!document.fonts.check('900 10px "LiveryBS"'))
    void liveryFont().then(() => {
      paint();
      t.needsUpdate = true;
    });
  return t;
}

/** A cached sheet (the oldest go when there are more than a battle and a car select need). */
export function cached(key: string, make: () => Sheet): Sheet {
  const had = sheets.get(key);
  if (had) {
    sheets.delete(key);
    sheets.set(key, had);
    return had;
  }
  const s = make();
  sheets.set(key, s);
  for (const [k, old] of sheets) {
    if (sheets.size <= KEEP) break;
    old.tex.dispose();
    sheets.delete(k);
  }
  return s;
}

/** The mask sheet of a standard livery on a body. */
export function liverySheet(id: string, livery: string, box: THREE.Box3, number: string): Sheet {
  const w = sheetPx();
  return cached(`${id}:${livery}:${livery === "number" ? number : ""}:${w}`, () => {
    const plan = new SheetPlan(box);
    const c = carTuning(T, id).car;
    const tex = canvasSheet(plan, w, (p) => {
      // (black ground: the channels are weights)
      p.g.fillStyle = "#000";
      p.g.fillRect(0, 0, p.g.canvas.width, p.g.canvas.height);
      DRAW[livery]?.(p, layoutOf(id), { front: c.wheelFront, rear: c.wheelBack, r: c.wheelRadius, number });
    });
    tex.colorSpace = THREE.NoColorSpace;
    return { tex, plan };
  });
}

/** Takes the sheets off the GPU (they upload again when something draws them). */
export function restLiveries(): void {
  for (const s of sheets.values()) s.tex.dispose();
}
