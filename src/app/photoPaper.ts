// What photo mode lays over the picture (src/app/photo.ts), drawn the same on the screen and on the print, whatever its
// size: the other cars' name tags, and a frame: FSF LIVE's (the network bug, LIVE, a lower third with the arena) or the
// logo alone. The broadcast's own look: docs/style.md.
import { PCOL } from "../ui/identity.ts";

export type FrameId = "off" | "live" | "logo";
export interface TagAt {
  /** Where on the picture (0..1), how far off (m), the car's name and team. */
  x: number;
  y: number;
  far: number;
  name: string;
  team: number;
}
export interface Paper {
  tags: TagAt[];
  frame: FrameId;
  arena: string;
  line: string;
  accent: string;
}

const INK = "#0a0b0f",
  PAPER = "#f2efe8",
  SIGNAL = "#ff5b14",
  RED = "#e3122d";
type G = CanvasRenderingContext2D;

let logo: HTMLImageElement | null = null;
/** The logo, asked for when the mode opens. */
export function loadPaper(): void {
  if (logo) return;
  logo = new Image();
  logo.src = "ui2/logo.svg";
}

const bs = (px: number) => `900 ${px}px "Big Shoulders", sans-serif`;
const jb = (px: number) => `700 ${px}px "JetBrains Mono", monospace`;

function text(g: G, s: string, x: number, y: number, font: string, colour: string, gap = 0): number {
  g.font = font;
  g.fillStyle = colour;
  g.letterSpacing = `${gap}px`;
  g.fillText(s, x, y);
  const w = g.measureText(s).width;
  g.letterSpacing = "0px";
  return w;
}
function width(g: G, s: string, font: string, gap = 0): number {
  g.font = font;
  g.letterSpacing = `${gap}px`;
  const w = g.measureText(s).width;
  g.letterSpacing = "0px";
  return w;
}

export function drawPaper(g: G, W: number, H: number, p: Paper): void {
  const u = Math.min(H / 1080, W / 1500);
  g.save();
  g.textBaseline = "middle";
  g.textAlign = "left";
  for (const t of [...p.tags].sort((a, b) => b.far - a.far)) tag(g, t, W, H, u);
  if (p.frame === "live") live(g, W, H, u, p);
  else if (p.frame === "logo" && logo?.complete && logo.naturalWidth) {
    const w = 250 * u,
      h = (w * logo.naturalHeight) / logo.naturalWidth;
    g.globalAlpha = 0.92;
    g.drawImage(logo, W - w - 54 * u, H - h - 48 * u, w, h);
  }
  g.restore();
}

function tag(g: G, t: TagAt, W: number, H: number, u: number): void {
  const k = u * Math.max(0.62, Math.min(1.15, 16 / Math.max(8, t.far)));
  const font = bs(30 * k),
    w = width(g, t.name, font) + 30 * k,
    h = 38 * k;
  const x = Math.round(t.x * W - w / 2),
    y = Math.round(t.y * H - h - 14 * k);
  const c = PCOL[t.team % PCOL.length];
  g.fillStyle = "rgba(10,11,15,0.86)";
  g.fillRect(x, y, w, h);
  g.fillStyle = c;
  g.fillRect(x, y, 7 * k, h);
  g.beginPath();
  g.moveTo(x + w / 2 - 8 * k, y + h);
  g.lineTo(x + w / 2 + 8 * k, y + h);
  g.lineTo(x + w / 2, y + h + 10 * k);
  g.fill();
  text(g, t.name, x + 18 * k, y + h * 0.54, font, PAPER);
}

function live(g: G, W: number, H: number, u: number, p: Paper): void {
  const m = 54 * u;
  // the network bug, top left; LIVE, top right
  const sq = 66 * u;
  g.fillStyle = SIGNAL;
  g.fillRect(m, m, sq * 1.24, sq);
  text(g, "FSF", m + 14 * u, m + sq * 0.54, bs(43 * u), INK);
  g.fillStyle = PAPER;
  const net = "FULL SEND FUTURE",
    nf = jb(14 * u),
    nw = width(g, net, nf, 1.6 * u) + 36 * u;
  g.fillRect(m + sq * 1.24, m, nw, sq);
  text(g, "LIVE", m + sq * 1.24 + 18 * u, m + sq * 0.36, bs(31 * u), INK);
  text(g, net, m + sq * 1.24 + 18 * u, m + sq * 0.77, nf, INK, 1.6 * u);
  const lf = bs(34 * u),
    lw = width(g, "LIVE", lf, 2 * u) + 62 * u;
  g.fillStyle = RED;
  g.fillRect(W - m - lw, m, lw, 52 * u);
  g.fillStyle = "#fff";
  g.beginPath();
  g.arc(W - m - lw + 24 * u, m + 26 * u, 8 * u, 0, Math.PI * 2);
  g.fill();
  text(g, "LIVE", W - m - lw + 42 * u, m + 28 * u, lf, "#fff", 2 * u);
  // the lower third
  const af = bs(92 * u),
    kf = jb(17 * u);
  const w = Math.max(width(g, p.arena, af), width(g, p.line, kf, 2.4 * u)) + 76 * u,
    h = 150 * u,
    y = H - m - h;
  g.fillStyle = "rgba(10,11,15,0.92)";
  g.fillRect(m, y, w, h);
  g.fillStyle = p.accent;
  g.fillRect(m, y, 12 * u, h);
  text(g, p.arena, m + 36 * u, y + 57 * u, af, PAPER);
  text(g, p.line, m + 38 * u, y + 122 * u, kf, p.accent, 2.4 * u);
}
