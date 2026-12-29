// Road Kill's PULSE filling station: its signage (nothing here collides or is baked; sim/arenas/roadkillDress.ts and
// battle.ts have what does, and every piece stands over a solid one or above the cars).
//   pylon     the road sign over the old pole board: a steel head with the logo box, four grades with seven-segment
//             prices, a partners' strip; the clad post below carries a blade of service signs
//   canopy    a lit fascia all round (the brand's heartbeat runs along it) and a logo box on each side
//   station   toppers on the pumps, numbered wraps on the columns, the shop's sign
//   board     the brand's poster on the catwalk
//   pools     what the signs throw on the ground
// One canvas atlas drawn here (brand marks as shapes, the rest in our fonts), one draw, and one for the pools. The faces
// are plain acrylic by day; their tubes come on with the arena's lamps (dyLamp.x), strengths in glow.ts.
import * as THREE from "three";
import { dressing, TEX } from "./assets.ts";
import { SKY_TIME } from "./backdrop.ts";
import { RAW } from "./caps.ts";
import { DAY_GLSL, DAY_ON_GLSL, DAY_U } from "./day/relight.ts";
import { airUniforms, envFonts, FOG_GLSL, FONTS, HASH_GLSL, lin, type Air, type V3 } from "./env/kit.ts";
import { glsl, GLOW } from "./glow.ts";

type G = CanvasRenderingContext2D;
type P2 = [number, number];

const PINK = "#f0148c",
  DEEP = "#8c0a5a",
  WHITE = "#fff6fb",
  INK = "#0b080d",
  AMBER = "#ffc81e";

// ── the brand ── (all lengths in the atlas are centimetres)

function path(g: G, pts: P2[]): void {
  g.beginPath();
  pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
}

/** One beat of the trace, the disc's radius 1. */
const BEAT: P2[] = [
  [-1.2, 0.1],
  [-0.52, 0.1],
  [-0.2, -0.62],
  [0.17, 0.66],
  [0.46, 0.1],
  [1.2, 0.1],
];
/** The mark: a disc cut in two by a heartbeat. */
function emblem(g: G, x: number, y: number, r: number, disc: string, trace: string): void {
  g.save();
  g.translate(x, y);
  g.scale(r, r);
  g.beginPath();
  g.arc(0, 0, 1, 0, 7);
  g.fillStyle = disc;
  g.fill();
  g.clip();
  path(g, BEAT);
  g.lineWidth = 0.21;
  g.miterLimit = 8;
  g.strokeStyle = trace;
  g.stroke();
  g.restore();
}

/** The wordmark's letters: strokes on a cell 1 high; [width, strokes of corners x, y, radius]. */
const LETTERS: [number, [number, number, number][][]][] = [
  [
    0.74,
    [
      [
        [0.11, 1, 0],
        [0.11, 0.11, 0],
        [0.63, 0.11, 0.2],
        [0.63, 0.6, 0.2],
        [0.11, 0.6, 0],
      ],
    ],
  ],
  [
    0.76,
    [
      [
        [0.11, 0, 0],
        [0.11, 0.89, 0.24],
        [0.65, 0.89, 0.24],
        [0.65, 0, 0],
      ],
    ],
  ],
  [
    0.6,
    [
      [
        [0.11, 0, 0],
        [0.11, 0.89, 0],
        [0.6, 0.89, 0],
      ],
    ],
  ],
  [
    0.74,
    [
      [
        [0.71, 0.11, 0],
        [0.11, 0.11, 0.19],
        [0.11, 0.5, 0.19],
        [0.63, 0.5, 0.19],
        [0.63, 0.89, 0.19],
        [0.03, 0.89, 0],
      ],
    ],
  ],
  [
    0.68,
    [
      [
        [0.68, 0.11, 0],
        [0.11, 0.11, 0],
        [0.11, 0.89, 0],
        [0.68, 0.89, 0],
      ],
      [
        [0.11, 0.5, 0],
        [0.62, 0.5, 0],
      ],
    ],
  ],
];
const GAP = 0.13,
  SLANT = 0.14;
/** The wordmark's width at height 1. */
const WORD = LETTERS.reduce((w, l) => w + l[0], GAP * 4) + SLANT;
function wordmark(g: G, x: number, y: number, h: number, color: string): void {
  g.save();
  g.translate(x, y);
  g.scale(h, h);
  g.transform(1, 0, -SLANT, 1, SLANT, 0);
  g.lineWidth = 0.22;
  g.miterLimit = 4;
  g.strokeStyle = color;
  for (const [w, strokes] of LETTERS) {
    for (const s of strokes) {
      g.beginPath();
      g.moveTo(s[0][0], s[0][1]);
      for (let i = 1; i < s.length - 1; i++) {
        if (s[i][2]) g.arcTo(s[i][0], s[i][1], s[i + 1][0], s[i + 1][1], s[i][2]);
        else g.lineTo(s[i][0], s[i][1]);
      }
      const e = s[s.length - 1];
      g.lineTo(e[0], e[1]);
      g.stroke();
    }
    g.translate(w + GAP, 0);
  }
  g.restore();
}

/** Mark and wordmark side by side, centred on (x, y): the disc's radius is 0.66 of the letters' height. */
function lockup(g: G, x: number, y: number, h: number, fg = WHITE, trace = PINK): void {
  const r = h * 0.66,
    gap = h * 0.26,
    w = r * 2 + gap + WORD * h;
  emblem(g, x - w / 2 + r, y, r, fg, trace);
  wordmark(g, x - w / 2 + r * 2 + gap, y - h / 2, h, fg);
}

function field(g: G, w: number, h: number): void {
  const f = g.createLinearGradient(0, 0, 0, h);
  f.addColorStop(0, "#ff2a9c");
  f.addColorStop(1, "#e00d80");
  g.fillStyle = f;
  g.fillRect(0, 0, w, h);
}

function text(g: G, s: string, x: number, y: number, h: number, color: string, o: { w?: number; body?: boolean } = {}) {
  g.save();
  g.font = `${o.body ? 800 : 900} ${h}px ${o.body ? FONTS.body : FONTS.display}`;
  g.textBaseline = "middle";
  g.fillStyle = color;
  g.translate(x, y + h * 0.04);
  if (o.w) g.scale(Math.min(1, o.w / g.measureText(s).width), 1);
  g.fillText(s, 0, 0);
  g.restore();
}

/** The service signs, in a box of +-1. */
const ICONS: ((g: G) => void)[] = [
  // fuel
  (g) => {
    g.fillRect(-0.6, -0.75, 0.8, 1.5);
    g.clearRect(-0.44, -0.58, 0.48, 0.42);
    g.lineWidth = 0.14;
    path(g, [
      [0.2, 0.1],
      [0.42, 0.1],
      [0.42, 0.5],
      [0.66, 0.5],
      [0.66, -0.25],
      [0.4, -0.55],
    ]);
    g.stroke();
  },
  // charging
  (g) => {
    path(g, [
      [0.18, -0.85],
      [-0.52, 0.14],
      [-0.06, 0.14],
      [-0.2, 0.85],
      [0.52, -0.2],
      [0.06, -0.2],
    ]);
    g.fill();
  },
  // coffee
  (g) => {
    path(g, [
      [-0.6, -0.25],
      [0.36, -0.25],
      [0.24, 0.65],
      [-0.48, 0.65],
    ]);
    g.fill();
    g.lineWidth = 0.13;
    g.beginPath();
    g.arc(0.38, 0.1, 0.24, -1.5, 1.7);
    g.stroke();
    for (const x of [-0.34, -0.02]) {
      path(g, [
        [x, -0.4],
        [x + 0.12, -0.56],
        [x, -0.7],
        [x + 0.12, -0.86],
      ]);
      g.stroke();
    }
  },
  // repairs
  (g) => {
    g.save();
    g.rotate(0.78);
    g.fillRect(-0.14, -0.4, 0.28, 1.2);
    g.beginPath();
    g.arc(0, -0.5, 0.38, 0, 7);
    g.fill();
    g.clearRect(-0.14, -0.95, 0.28, 0.46);
    g.restore();
  },
  // tyres and air
  (g) => {
    g.lineWidth = 0.26;
    g.beginPath();
    g.arc(0, 0, 0.62, 0, 7);
    g.stroke();
    g.beginPath();
    g.arc(0, 0, 0.2, 0, 7);
    g.fill();
  },
];
/** An icon in one colour on the tile under it (its holes show the tile). */
function icon(g: G, i: number, x: number, y: number, r: number, color: string): void {
  const c = document.createElement("canvas");
  c.width = c.height = 192;
  const k = c.getContext("2d")!;
  k.translate(96, 96);
  k.scale(92, 92);
  k.fillStyle = k.strokeStyle = color;
  ICONS[i](k);
  g.drawImage(c, x - r, y - r, r * 2, r * 2);
}

// segments a b c d e f g: from, to on a digit 1 wide, 2 high
const SEG: [number, number, number, number][] = [
  [0, 0, 1, 0],
  [1, 0, 1, 1],
  [1, 1, 1, 2],
  [0, 2, 1, 2],
  [0, 1, 0, 2],
  [0, 0, 0, 1],
  [0, 1, 1, 1],
];
const DIGIT = ["abcdef", "bc", "abged", "abgcd", "fgbc", "afgcd", "afgedc", "abc", "abcdefg", "abcdfg"];
function digit(g: G, n: number, w: number, h: number): void {
  const L = 34;
  g.save();
  g.translate(w / 2 - L / 2 + 3, h / 2 - L);
  g.transform(1, 0, -0.09, 1, 3, 0);
  g.lineCap = "butt";
  SEG.forEach(([x0, y0, x1, y1], i) => {
    const dx = x1 - x0,
      dy = y1 - y0,
      T = 5.2,
      a = 1.1;
    const at = (t: number, o: number): P2 => [x0 * L + dx * t - dy * o, y0 * L + dy * t + dx * o];
    path(g, [at(a, 0), at(a + T, -T), at(L - a - T, -T), at(L - a, 0), at(L - a - T, T), at(a + T, T)]);
    g.fillStyle = DIGIT[n].includes("abcdefg"[i]) ? "#ffffff" : "#20141d";
    g.fill();
  });
  g.restore();
}

// ── the atlas ──

/** cm wide, cm high, pixels a metre. */
interface Cell {
  w: number;
  h: number;
  px: number;
  draw: (g: G, w: number, h: number) => void;
}
const GRADES: [name: string, octane: string, price: string, chip: string, ink: string, led: string][] = [
  ["REGULAR", "87", "204", WHITE, "#2a0a1e", "#ffe6f2"],
  ["PLUS", "91", "227", WHITE, "#2a0a1e", "#ffe6f2"],
  ["SUPER", "98", "247", WHITE, "#2a0a1e", "#ffe6f2"],
  ["ROCKET", "130", "490", AMBER, "#2a0a1e", AMBER],
];
const DW = 55,
  ROW = 122;

const trace = (g: G, x0: number, x1: number, y: number, beat: number | null, amp: number) => {
  const pts: P2[] = [[x0 - 5, y]];
  if (beat !== null) for (const [a, b] of BEAT.slice(1, 5)) pts.push([beat + a * amp * 1.15, y + (b - 0.1) * amp]);
  pts.push([x1 + 5, y]);
  path(g, pts);
  g.strokeStyle = WHITE;
  g.lineWidth = 7;
  g.miterLimit = 8;
  g.stroke();
};
const fascia = (beat: boolean) => (g: G, w: number, h: number) => {
  field(g, w, h);
  g.fillStyle = DEEP;
  g.fillRect(0, h - 13, w, 13);
  trace(g, 0, w, h * 0.45, beat ? w / 2 : null, 42);
};
const wrap = (n: string) => (g: G, w: number, h: number) => {
  field(g, w, h);
  emblem(g, w * 0.5, h * 0.35, h * 0.25, WHITE, PINK);
  g.fillStyle = WHITE;
  g.fillRect(0, h * 0.68, w, h * 0.32);
  g.textAlign = "center";
  text(g, `PUMP ${n}`, w / 2, h * 0.84, h * 0.26, "#2a0a1e");
};

const CELLS = {
  blank: { w: 8, h: 8, px: 100, draw: (g, w, h) => ((g.fillStyle = "#fff"), g.fillRect(0, 0, w, h)) },
  head: {
    w: 850,
    h: 180,
    px: 120,
    draw(g, w, h) {
      field(g, w, h);
      lockup(g, w / 2, h / 2, 112);
    },
  },
  canopy: {
    w: 800,
    h: 126,
    px: 120,
    draw(g, w, h) {
      field(g, w, h);
      lockup(g, w / 2, h / 2, 78);
      trace(g, 0, 62, h * 0.6, null, 0);
      trace(g, w - 62, w, h * 0.6, null, 0);
    },
  },
  line: { w: 366, h: 88, px: 90, draw: fascia(false) },
  beat: { w: 366, h: 88, px: 90, draw: fascia(true) },
  side: { w: 500, h: 88, px: 90, draw: fascia(true) },
  digits: {
    w: DW * 10,
    h: ROW,
    px: 160,
    draw(g, w, h) {
      g.fillStyle = INK;
      g.fillRect(0, 0, w, h);
      for (let i = 0; i < 10; i++) {
        g.save();
        g.translate(i * DW, 0);
        digit(g, i, DW, h);
        g.restore();
      }
    },
  },
  point: {
    w: 16,
    h: ROW,
    px: 160,
    draw(g, w, h) {
      g.fillStyle = INK;
      g.fillRect(0, 0, w, h);
      g.fillStyle = "#fff";
      g.fillRect(2, h / 2 + 29, 11, 11);
    },
  },
  // nine tenths, a gallon
  tenths: {
    w: 50,
    h: ROW,
    px: 160,
    draw(g, w, h) {
      g.fillStyle = INK;
      g.fillRect(0, 0, w, h);
      g.textAlign = "center";
      text(g, "9", w / 2 - 2, 37, 42, "#fff");
      g.fillStyle = "#fff";
      g.fillRect(8, 58, 30, 4);
      text(g, "10", w / 2 - 2, 77, 30, "#fff");
      text(g, "GAL", w / 2 - 2, 102, 13, "#b9a8b2", { body: true });
    },
  },
  strip: {
    w: 850,
    h: 50,
    px: 140,
    draw(g, w, h) {
      const third = w / 3;
      const part = (i: number, bg: string, name: string, fg: string, offer: string, col: string) => {
        g.fillStyle = bg;
        g.fillRect(i * third, 0, third, h);
        g.textAlign = "left";
        text(g, name, i * third + 14, h / 2, 34, fg, { w: 130 });
        g.textAlign = "right";
        text(g, offer, (i + 1) * third - 14, h / 2, 22, col, { w: 122, body: true });
      };
      part(0, "#d3121c", "NOVA COLA", "#fff", "ICE COLD 99¢", "#ffe3a0");
      part(1, "#ffce1a", "PITSTOP 49", "#15120c", "SERVICE BAY", "#15120c");
      part(2, "#43108a", "ZAPRA", "#c8ff2e", "2 FOR $3", "#fff");
    },
  },
  blade: {
    w: 100,
    h: 630,
    px: 110,
    draw(g, w, h) {
      field(g, w, h);
      const S = 88,
        P = (h - 12) / 6;
      for (let i = 0; i < 6; i++) {
        const y = 6 + P * (i + 0.5);
        g.fillStyle = WHITE;
        g.beginPath();
        g.roundRect(w / 2 - S / 2, y - S / 2, S, S, 12);
        g.fill();
        if (i) icon(g, i - 1, w / 2, y, 35, "#c40b72");
        else {
          g.textAlign = "center";
          text(g, "24", w / 2, y - 12, 58, "#c40b72");
          text(g, "HOURS", w / 2, y + 26, 18, "#2a0a1e", { body: true, w: 70 });
        }
      }
    },
  },
  topper: {
    w: 170,
    h: 46,
    px: 200,
    draw(g, w, h) {
      field(g, w, h);
      lockup(g, w / 2, h / 2, 26);
    },
  },
  one: { w: 118, h: 118, px: 130, draw: wrap("1") },
  two: { w: 118, h: 118, px: 130, draw: wrap("2") },
  shop: {
    w: 960,
    h: 104,
    px: 105,
    draw(g, w, h) {
      field(g, w, h);
      lockup(g, w * 0.32, h / 2, 62);
      g.fillStyle = WHITE;
      g.beginPath();
      g.moveTo(w * 0.62 + 16, 0);
      g.lineTo(w, 0);
      g.lineTo(w, h);
      g.lineTo(w * 0.62, h);
      g.fill();
      g.textAlign = "center";
      text(g, "FOOD MART", w * 0.815, h / 2, 74, "#c40b72", { w: 310 });
    },
  },
  board: {
    w: 1400,
    h: 600,
    px: 84,
    draw(g, w, h) {
      field(g, w, h);
      g.fillStyle = "#1a0714";
      path(g, [
        [w * 0.66, 0],
        [w, 0],
        [w, h],
        [w * 0.58, h],
      ]);
      g.fill();
      lockup(g, w * 0.315, h * 0.42, 128);
      trace(g, 0, w * 0.6, h * 0.8, w * 0.3, 60);
      g.textAlign = "right";
      text(g, "FILL UP.", w * 0.965, h * 0.32, 150, WHITE, { w: 420 });
      text(g, "LIGHT UP.", w * 0.965, h * 0.58, 150, AMBER, { w: 420 });
      text(g, "NEXT TO THE GAP. OPEN 24 HOURS", w * 0.965, h * 0.82, 32, "#e9b8d2", { body: true, w: 420 });
    },
  },
  ...Object.fromEntries(
    GRADES.map(([name, octane, , chip, ink], i) => [
      `grade${i}`,
      {
        w: 179,
        h: ROW,
        px: 160,
        draw(g: G, w: number, h: number) {
          g.fillStyle = chip;
          g.fillRect(0, 0, w, h);
          g.fillStyle = PINK;
          g.fillRect(0, 0, 11, h);
          g.textAlign = "left";
          text(g, name, 23, h * 0.36, 60, ink, { w: w - 34 });
          text(g, octane, 23, h * 0.77, 34, "#c40b72");
          text(g, "OCTANE", octane.length > 2 ? 72 : 60, h * 0.775, 17, ink, { body: true });
        },
      },
    ]),
  ),
} satisfies Record<string, Cell>;
const cellOf = (k: string): Cell => (CELLS as Record<string, Cell>)[k];

const S = 2048,
  GUTTER = 5;
type Rect = { x: number; y: number; w: number; h: number };
/** Shelves, the tallest first. */
function pack(): Record<string, Rect> {
  const out: Record<string, Rect> = {};
  let x = GUTTER,
    y = GUTTER,
    row = 0;
  for (const k of Object.keys(CELLS).sort((a, b) => cellOf(b).h * cellOf(b).px - cellOf(a).h * cellOf(a).px)) {
    const c = cellOf(k),
      w = Math.ceil((c.w * c.px) / 100),
      h = Math.ceil((c.h * c.px) / 100);
    if (x + w + GUTTER > S) ((x = GUTTER), (y += row + GUTTER * 2), (row = 0));
    out[k] = { x, y, w, h };
    x += w + GUTTER * 2;
    row = Math.max(row, h);
  }
  return out;
}

function paint(cv: HTMLCanvasElement, at: Record<string, Rect>): void {
  const g = cv.getContext("2d")!;
  const k = cv.width / S;
  g.setTransform(k, 0, 0, k, 0, 0);
  g.fillStyle = INK;
  g.fillRect(0, 0, S, S);
  for (const [name, r] of Object.entries(at)) {
    const c = cellOf(name);
    g.save();
    g.beginPath();
    g.rect(r.x, r.y, r.w, r.h);
    g.clip();
    g.translate(r.x, r.y);
    g.scale(r.w / c.w, r.h / c.h);
    c.draw(g, c.w, c.h);
    g.restore();
    // (its edges carried on into the gutter: the small mips take nothing from the neighbours)
    const G = GUTTER,
      e = 1 / k;
    const copy = (x: number, y: number, w: number, h: number, X: number, Y: number, W: number, H: number) =>
      g.drawImage(cv, x * k, y * k, w * k, h * k, X, Y, W, H);
    copy(r.x, r.y, r.w, e, r.x, r.y - G, r.w, G);
    copy(r.x, r.y + r.h - e, r.w, e, r.x, r.y + r.h, r.w, G);
    copy(r.x, r.y - G, e, r.h + G * 2, r.x - G, r.y - G, G, r.h + G * 2);
    copy(r.x + r.w - e, r.y - G, e, r.h + G * 2, r.x + r.w, r.y - G, G, r.h + G * 2);
  }
}

// ── the pieces ──

const Kind = { Metal: 0, Face: 1, Led: 2, Digit: 3 } as const;
interface Look {
  cell?: string;
  tint?: string;
  kind?: number;
  emit?: number;
  seed?: number;
  /** A digit: what it shows; how it behaves (1: its price changes now and then, 2: it stutters). */
  digit?: number;
  how?: number;
}

class Build {
  pos: number[] = [];
  nor: number[] = [];
  uv: number[] = [];
  tint: number[] = [];
  q: number[] = [];
  k: number[] = [];
  readonly at: Record<string, Rect>;
  constructor(at: Record<string, Rect>) {
    this.at = at;
  }
  /** A quad: centre, half-right, half-up. */
  quad(c: V3, r: V3, u: V3, o: Look): void {
    const n = new THREE.Vector3(...r).cross(new THREE.Vector3(...u)).normalize();
    const w = Math.hypot(...r) * 2,
      h = Math.hypot(...u) * 2;
    const cell = this.at[o.cell ?? "blank"];
    const cw = o.digit !== undefined ? cell.w / 10 : cell.w;
    const col = lin(o.tint ?? "#ffffff");
    for (const [s, t] of [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 0],
      [1, 1],
      [0, 1],
    ]) {
      const a = s * 2 - 1,
        b = t * 2 - 1;
      this.pos.push(c[0] + r[0] * a + u[0] * b, c[1] + r[1] * a + u[1] * b, c[2] + r[2] * a + u[2] * b);
      this.nor.push(n.x, n.y, n.z);
      this.uv.push((cell.x + cw * s) / S, 1 - (cell.y + cell.h * (1 - t)) / S);
      this.tint.push(...col, o.emit ?? 0);
      this.q.push(w * s, h * t, w, h);
      this.k.push(o.kind ?? Kind.Metal, o.seed ?? 0, o.digit ?? 0, o.how ?? 0);
    }
  }
}

/** A frame of reference: its foot at (x, z), facing yaw (deg, 0 = +z). */
class Frame {
  readonly b: Build;
  readonly x: number;
  readonly z: number;
  readonly r: V3;
  readonly n: V3;
  constructor(b: Build, x: number, z: number, yaw: number) {
    const a = (yaw * Math.PI) / 180;
    this.b = b;
    this.x = x;
    this.z = z;
    this.r = [Math.cos(a), 0, -Math.sin(a)];
    this.n = [Math.sin(a), 0, Math.cos(a)];
  }
  p(s: number, y: number, out: number): V3 {
    return [this.x + this.r[0] * s + this.n[0] * out, y, this.z + this.r[2] * s + this.n[2] * out];
  }
  /** A face: its middle (s, y), `out` in front of the frame's plane. */
  face(s: number, y: number, out: number, w: number, h: number, o: Look): void {
    this.b.quad(this.p(s, y, out), [(this.r[0] * w) / 2, 0, (this.r[2] * w) / 2], [0, h / 2, 0], o);
  }
  /** A box from `back` to `front`; `open`: without its front and back. */
  box(s: number, y: number, back: number, front: number, w: number, h: number, tint: string, open = false): void {
    const { r, n, b } = this;
    const d = (front - back) / 2,
      m = (front + back) / 2;
    const R: V3 = [(r[0] * w) / 2, 0, (r[2] * w) / 2],
      N: V3 = [n[0] * d, 0, n[2] * d],
      U: V3 = [0, h / 2, 0];
    const neg = (v: V3): V3 => [-v[0], -v[1], -v[2]];
    const o = { tint, seed: s + y };
    if (!open) {
      b.quad(this.p(s, y, front), R, U, o);
      b.quad(this.p(s, y, back), neg(R), U, o);
    }
    b.quad(this.p(s + w / 2, y, m), neg(N), U, o);
    b.quad(this.p(s - w / 2, y, m), N, U, o);
    b.quad(this.p(s, y + h / 2, m), R, neg(N), o);
    b.quad(this.p(s, y - h / 2, m), R, N, o);
  }
  /** Four bars round a face. */
  rim(s: number, y: number, out: number, w: number, h: number, t: number, tint: string): void {
    for (const k of [-1, 1]) {
      this.box(s, y + (k * h) / 2, out - 0.05, out + 0.06, w + t, t, tint);
      this.box(s + (k * w) / 2, y, out - 0.05, out + 0.06, t, h - t, tint);
    }
  }
}

const STEEL = "#b4aeb8",
  DARK = "#7a7480",
  TRIM = "#ebe7ed";

/** The road sign, over billboardTower(10, 8, 4) at (-56, 60) turned 45: its board is 8.6 x 4.6 x 0.65 m from y 9.7,
 * its post 1.2 m thick. */
function pylon(b: Build): void {
  const X = -56,
    Z = 60,
    FACE = GLOW.station,
    LED = GLOW.stationDigit;
  const front = new Frame(b, X, Z, 225);
  // the head's sides, a rain cap, the post's cladding with its seams, the foot
  front.box(0, 12.36, -0.82, 0.16, 8.9, 5.48, STEEL, true);
  front.box(0, 15.14, -0.94, 0.28, 9.12, 0.1, DARK);
  front.box(0, 5.05, -0.62, 0.62, 1.24, 9.2, STEEL);
  front.box(0, 0.24, -0.75, 0.75, 1.5, 0.48, DARK);
  for (const y of [3.0, 9.52]) front.box(0, y, -0.76, 0.76, 1.36, 0.12, DARK);
  for (const [yaw, plane, seed] of [
    [225, 0.16, 1],
    [45, 0.82, 2],
  ]) {
    const f = new Frame(b, X, Z, yaw);
    f.face(0, 12.36, plane - 0.1, 8.8, 5.4, { tint: INK });
    f.face(0, 14.06, plane, 8.5, 1.8, { cell: "head", kind: Kind.Face, emit: FACE, seed });
    f.face(0, 10.25, plane, 8.5, 0.5, { cell: "strip", kind: Kind.Face, emit: FACE * 0.8, seed: seed + 20 });
    GRADES.forEach(([, , price, , , led], i) => {
      const y = i < 2 ? 12.45 : 11.17;
      let s = i % 2 ? 0.08 : -4.18;
      const put = (w: number, o: Look) => {
        f.face(s + w / 2, y, plane, w, ROW / 100, o);
        s += w;
      };
      put(1.79, { cell: `grade${i}`, kind: Kind.Face, emit: FACE * 0.8, seed: seed * 7 + i });
      [...price].forEach((c, k) => {
        put(DW / 100, {
          cell: "digits",
          kind: Kind.Digit,
          emit: LED,
          tint: led,
          digit: Number(c),
          how: k === 2 ? 1 : i === 2 && k === 1 ? 2 : 0,
          seed: i + 1,
        });
        if (!k) put(0.16, { cell: "point", kind: Kind.Led, emit: LED, tint: led });
      });
      put(0.5, { cell: "tenths", kind: Kind.Led, emit: LED, tint: led });
    });
    f.rim(0, 12.48, plane, 8.7, 5.16, 0.2, STEEL);
    f.box(0, 13.11, plane - 0.05, plane + 0.05, 8.5, 0.12, DARK);
    f.box(0, 11.81, plane - 0.05, plane + 0.05, 8.5, 0.08, DARK);
    f.box(0, 10.53, plane - 0.05, plane + 0.05, 8.5, 0.08, DARK);
    f.box(0, 11.81, plane - 0.05, plane + 0.05, 0.16, 2.5, DARK);
    f.face(0, 6.27, 0.73, 1.0, 6.3, { cell: "blade", kind: Kind.Face, emit: FACE * 0.85, seed: seed + 40 });
    f.rim(0, 6.27, 0.73, 1.06, 6.36, 0.1, DARK);
  }
}

/** The canopy's fascia (its slab: x -55..-25, z 31..49, y 6.0..6.8). */
function canopy(b: Build): void {
  const Y = 6.4,
    H = 0.88;
  for (const [x, z, yaw, len] of [
    [-40, 31, 180, 30],
    [-40, 49, 0, 30],
    [-55, 40, 270, 18],
    [-25, 40, 90, 18],
  ]) {
    const f = new Frame(b, x, z, yaw);
    f.box(0, Y, 0, 0.14, len + 0.28, H, STEEL, true);
    const cells = len > 20 ? ["line", "beat", "line"] : ["side"];
    const w = (len - 8) / 2 / cells.length;
    for (const side of [-1, 1])
      cells.forEach((cell, i) => {
        const s = side * (4 + w * (i + 0.5));
        f.face(s, Y, 0.14, w, H, { cell, kind: Kind.Face, emit: GLOW.station * 0.8, seed: yaw + s });
        if (i) f.box(side * (4 + w * i), Y, 0.1, 0.17, 0.05, H, DARK);
      });
    for (const side of [-1, 1]) f.box((side * len) / 2, Y, -0.1, 0.22, 0.36, H + 0.04, TRIM);
    // the logo's own box, standing proud and hanging a little lower
    f.box(0, 6.2, 0, 0.5, 8.12, 1.38, DARK, true);
    f.face(0, 6.2, 0.5, 8, 1.26, { cell: "canopy", kind: Kind.Face, emit: GLOW.station, seed: yaw });
    f.rim(0, 6.2, 0.5, 8.06, 1.32, 0.08, TRIM);
  }
}

function station(b: Build): void {
  for (const [x, cell] of [
    [-45, "one"],
    [-35, "two"],
  ] as [number, string][]) {
    for (const yaw of [0, 90, 180, 270]) {
      const w = new Frame(b, x, 42.2, yaw);
      w.face(0, 3.5, 0.61, 1.18, 1.18, { cell, kind: Kind.Face, emit: GLOW.station * 0.7, seed: x + yaw });
      w.rim(0, 3.5, 0.6, 1.18, 1.18, 0.07, DARK);
    }
    // on top of the two dispensers (they are 1.8 m high)
    for (const yaw of [90, 270]) {
      const t = new Frame(b, x, 40, yaw);
      t.face(0, 2.1, 0.12, 1.7, 0.46, { cell: "topper", kind: Kind.Face, emit: GLOW.station * 0.8, seed: x + yaw });
      t.rim(0, 2.1, 0.12, 1.72, 0.48, 0.05, DARK);
    }
    const t = new Frame(b, x, 40, 90);
    t.box(0, 2.1, -0.12, 0.12, 1.74, 0.5, DARK, true);
    for (const s of [-0.6, 0.6]) t.box(s, 1.82, -0.05, 0.05, 0.1, 0.1, DARK);
  }
  // over the shop's awnings, in front of the cornice (the wall is at z 58)
  const s = new Frame(b, -40, 58, 180);
  s.box(0, 5.55, 0.05, 0.95, 9.7, 1.14, STEEL, true);
  s.face(0, 5.55, 0.95, 9.6, 1.04, { cell: "shop", kind: Kind.Face, emit: GLOW.station, seed: 77 });
  s.rim(0, 5.55, 0.95, 9.66, 1.1, 0.09, TRIM);
  // the catwalk's board (box 14 x 6 x 0.4 at 18, 22, 59.2)
  for (const yaw of [180, 0])
    new Frame(b, 18, 59.2, yaw).face(0, 22, 0.3, 14, 6, {
      cell: "board",
      kind: Kind.Face,
      emit: GLOW.station * 0.8,
      seed: 90 + yaw,
    });
}

const VERT = /* glsl */ `
  attribute vec4 aTint; attribute vec4 aQ; attribute vec4 aK;
  uniform float time; uniform float digitU;
  varying vec2 vUv; varying vec3 vW; varying vec3 vN; varying vec4 vT; varying vec4 vQ; varying vec4 vK;
  ${HASH_GLSL}
  void main() {
    vUv = uv; vN = normal; vT = aTint; vQ = aQ; vK = aK;
    if (aK.x > 2.5) {
      // (the last figure of a price moves by a cent or two every so often, both faces together)
      float d = aK.z;
      if (aK.w > 0.5 && aK.w < 1.5) d = mod(d + floor(3.0 * h11(floor(time / 19.0 + aK.y * 0.37) + aK.y * 13.0)), 10.0);
      vUv.x += floor(d + 0.5) * digitU;
    }
    vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz;
    gl_Position = projectionMatrix * viewMatrix * w;
  }`;
const FRAG = /* glsl */ `
  ${FOG_GLSL}
  ${HASH_GLSL}
  ${DAY_GLSL}
  ${DAY_ON_GLSL}
  uniform sampler2D map; uniform float time;
  varying vec2 vUv; varying vec3 vW; varying vec3 vN; varying vec4 vT; varying vec4 vQ; varying vec4 vK;
  float tube(float id) { float r = h11(id + vK.y * 17.3); return r < 0.13 ? 0.62 : 0.92 + 0.08 * r; }
  // a bad ballast: mostly steady, now and then a second of stutter
  float stutter(float s) {
    return 1.0 - 0.75 * step(0.74, vn(time * 0.23 + s)) * step(0.52, vn(time * 13.0 + s * 3.0));
  }
  void main() {
    vec3 alb = texture2D(map, vUv).rgb * vT.rgb;
    vec3 n = normalize(vN);
    vec2 q = vQ.xy, px = fwidth(q);
    float lamp = dyLamp.x;
    // the hour's light; at the designed look what the arena's other signs get; the lot's lamps
    vec3 l = mix(dayOn(n), vec3(0.5, 0.42, 0.44) * (0.8 + 0.2 * n.y), dyKey.w) + vec3(0.2, 0.15, 0.125) * lamp;
    vec3 glow = vec3(0.0);
    if (vK.x < 0.5) {
      // painted steel: streaks, sheet seams, a row of bolts, splashed dirt at the foot
      float near = 1.0 - smoothstep(0.012, 0.04, max(px.x, px.y));
      alb *= 0.8 + 0.4 * n2(vec2(q.x * 7.0 + vK.y, q.y * 0.8)) * n2(q * 1.7 + vK.y) + 0.12 * n2(q * 23.0) * near;
      if (vQ.w > 0.9 && vQ.z > 0.9) {
        float seam = abs(fract(q.y / 1.84) - 0.5) * 1.84;
        alb *= 1.0 - 0.5 * (1.0 - smoothstep(0.008, 0.02 + px.y, 0.92 - seam)) * near;
        vec2 e = vec2(abs(fract(q.x / 0.31) - 0.5) * 0.31, 0.92 - seam - 0.08);
        float bolt = 1.0 - smoothstep(0.016, 0.022, length(e));
        alb *= 1.0 + bolt * near * (e.y > 0.0 ? 0.7 : -0.5);
      }
      float dirt = (1.0 - smoothstep(0.1, 1.9, vW.y)) * (0.45 + 0.55 * n2(vec2(q.x * 5.0, q.y * 1.6)));
      alb = mix(alb, vec3(0.085, 0.06, 0.042), dirt * 0.85);
    } else if (vK.x < 1.5) {
      // acrylic: grime in the bottom corners, tubes behind it, the light falling off to the box's edges
      vec2 b = min(q, vQ.zw - q);
      alb *= 1.0 - 0.22 * (1.0 - smoothstep(0.0, 0.3, q.y)) * n2(vec2(q.x * 4.0, q.y * 1.2) + vK.y);
      float x = (vQ.z > vQ.w ? q.x : q.y) / 0.58 - 0.5, id = floor(x), f = fract(x);
      float t = mix(tube(id), tube(id + 1.0), smoothstep(0.0, 1.0, f));
      t *= 0.93 + 0.07 * cos(6.2832 * f);
      if (h11(vK.y * 5.1) < 0.12) t *= mix(1.0, stutter(vK.y), exp(-pow((x - 1.5) * 0.7, 2.0)));
      t *= 0.76 + 0.24 * smoothstep(0.0, 0.22, min(b.x, b.y));
      glow = alb * vT.a * t * lamp;
      l *= 1.0 - 0.6 * lamp;
    } else {
      // diodes: lit all day, turned down at night
      float k = mix(1.0, 0.85, lamp);
      if (vK.w > 1.5) k *= stutter(4.0);
      glow = alb * vT.a * k;
      l *= 0.35;
    }
    gl_FragColor = vec4(air(alb * l + glow, length(vW - cameraPosition)), 1.0);
  }`;

/** The signs' light on the lot: multiplies what is there (it keeps the asphalt's grain and the cars' shadows). */
function pools(air: Air): THREE.Mesh {
  const pos: number[] = [],
    q: number[] = [];
  // [x, z, half x, half z, reach, strength]: round a box of those halves, fading over the reach
  for (const [x, z, hx, hz, reach, k] of [
    [-40, 40, 15, 9, 6.5, 0.75],
    [-60.5, 55.5, 1, 1, 9, 1],
  ])
    for (const [a, c] of [
      [-1, -1],
      [1, 1],
      [1, -1],
      [-1, -1],
      [-1, 1],
      [1, 1],
    ]) {
      const dx = a * (hx + reach),
        dz = c * (hz + reach);
      pos.push(x + dx, 0.028, z + dz);
      q.push(dx, dz, hx, hz, reach, k);
    }
  const g = new THREE.BufferGeometry();
  const ib = new THREE.InterleavedBuffer(new Float32Array(q), 6);
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("aQ", new THREE.InterleavedBufferAttribute(ib, 4, 0));
  g.setAttribute("aR", new THREE.InterleavedBufferAttribute(ib, 2, 4));
  const m = new THREE.Mesh(
    g,
    new THREE.ShaderMaterial({
      uniforms: { fogDensity: { value: air.density }, ...DAY_U },
      vertexShader: `attribute vec4 aQ; attribute vec2 aR; varying vec4 vQ; varying vec2 vR; varying float vD;
        void main() { vQ = aQ; vR = aR; vec4 mv = modelViewMatrix * vec4(position, 1.0); vD = -mv.z;
          gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `${RAW}${DAY_GLSL}
        uniform float fogDensity; varying vec4 vQ; varying vec2 vR; varying float vD;
        void main() {
          vec2 e = abs(vQ.xy) - vQ.zw;
          float d = length(max(e, 0.0)) + min(max(e.x, e.y), 0.0);
          float f = max(1.0 - abs(d) / (d > 0.0 ? vR.x : 5.0), 0.0);
          gl_FragColor = vec4(vec3(1.0, 0.16, 0.5) * f * f * vR.y * ${glsl(GLOW.stationPool)} * dyLamp.x
            * exp(-fogDensity * vD), 1.0);
        }`,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.DstColorFactor,
      blendDst: THREE.OneFactor,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    }),
  );
  m.renderOrder = 2;
  m.matrixAutoUpdate = false;
  return m;
}

export function makeGasStation(air: Air): THREE.Group {
  const root = new THREE.Group();
  const at = pack();
  const b = new Build(at);
  pylon(b);
  canopy(b);
  station(b);
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(b.pos, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(b.nor, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(b.uv, 2));
  g.setAttribute("aTint", new THREE.Float32BufferAttribute(b.tint, 4));
  g.setAttribute("aQ", new THREE.Float32BufferAttribute(b.q, 4));
  g.setAttribute("aK", new THREE.Float32BufferAttribute(b.k, 4));
  const map = { value: null as THREE.Texture | null };
  const signs = new THREE.Mesh(
    g,
    new THREE.ShaderMaterial({
      uniforms: { ...airUniforms(air), ...DAY_U, map, time: SKY_TIME, digitU: { value: at.digits.w / 10 / S } },
      vertexShader: VERT,
      fragmentShader: FRAG,
    }),
  );
  signs.matrixAutoUpdate = false;
  root.add(signs, pools(air));
  if (typeof document === "undefined") {
    root.visible = false;
    return root;
  }
  const cv = document.createElement("canvas");
  cv.width = cv.height = TEX.lite ? S / 2 : S;
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  map.value = tex;
  paint(cv, at);
  void dressing(
    envFonts().then(() => {
      paint(cv, at);
      tex.needsUpdate = true;
    }),
  );
  return root;
}
