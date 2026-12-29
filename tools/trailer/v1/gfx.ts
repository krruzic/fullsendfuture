// THE TRAILER WITHOUT A VOICE (render.ts --cut=v1; runs/trailer/v1): its own copy, so that version 2, one folder up, can go its own way.
// The trailer's graphics package, drawn on a canvas over the picture in the network's own type and colours (docs/style.md
// "Brand", "Menus"): the ident, the bug, the ON AIR clock, venue slates, the drivers' tower, the livery wall, the results
// feed, the logo out of timing bars, the end card. Everything is a function of the film's frame. W x H is the film's size:
// landscape or upright.
import { ARENA_ACCENT, BRANDS, PCOL, SIGNAL } from "../../../src/ui/identity.ts";

export const INK = "#0a0b0f",
  PAPER = "#f2efe8",
  RED = "#ff2a2a";
const SLANT = Math.tan((11 * Math.PI) / 180);

export const clamp = (x: number, a = 0, b = 1) => Math.max(a, Math.min(b, x));
export const out3 = (x: number) => 1 - (1 - clamp(x)) ** 3;
export const in3 = (x: number) => clamp(x) ** 3;
export const inOut = (x: number) => ((x = clamp(x)), x * x * (3 - 2 * x));
export const rnd = (n: number) => {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
};

export class Gfx {
  readonly canvas = document.createElement("canvas");
  readonly g: CanvasRenderingContext2D;
  private img: Record<string, HTMLImageElement> = {};
  readonly up: boolean;
  /** One hundredth of the short side times a bit: the size everything is drawn in. */
  readonly u: number;
  constructor(
    readonly W: number,
    readonly H: number,
    private files: string,
  ) {
    this.canvas.width = W;
    this.canvas.height = H;
    this.g = this.canvas.getContext("2d")!;
    this.up = H > W;
    this.u = this.up ? W / 1080 : H / 1080;
  }

  async load(liveries: string[]): Promise<void> {
    // (here, not above: node reads this file too, and cannot read a font)
    await (await import("../../../src/ui/broadcast.ts")).loadBroadcastFonts();
    const get = (key: string, src: string) =>
      new Promise<void>((done, fail) => {
        const i = new Image();
        i.crossOrigin = "anonymous";
        i.onload = () => ((this.img[key] = i), done());
        i.onerror = () => fail(new Error(src));
        i.src = src;
      });
    await Promise.all([
      get("logo", "/ui2/logo.svg"),
      get("mark", "/ui2/mark.svg"),
      ...BRANDS.map(([id]) => get(id, `/ui2/brands/${id}.webp`)),
      ...liveries.map((l) => get(`liv/${l}`, `${this.files}/liveries/${l}.png`)),
    ]);
    // (each face once, so the first frame has it)
    this.g.fillText("", 0, 0);
    for (const f of ['900 80px "Big Shoulders"', '900 30px "Archivo"', '700 20px "JetBrains Mono"'])
      await document.fonts.load(f, "AB01");
  }

  clear(): void {
    this.g.setTransform(1, 0, 0, 1, 0, 0);
    this.g.globalAlpha = 1;
    this.g.clearRect(0, 0, this.W, this.H);
  }

  // ── pieces
  /** Text in one of the three faces; returns its width. */
  text(
    s: string,
    x: number,
    y: number,
    size: number,
    face: "head" | "label" | "mono",
    color = PAPER,
    o: { align?: CanvasTextAlign; track?: number; slant?: boolean; alpha?: number; wide?: boolean } = {},
  ): number {
    const g = this.g;
    g.save();
    g.globalAlpha *= o.alpha ?? 1;
    g.font = `${face === "mono" ? 700 : 900} ${size}px "${face === "head" ? "Big Shoulders" : face === "label" ? "Archivo" : "JetBrains Mono"}"`;
    (g as unknown as { letterSpacing: string }).letterSpacing =
      `${(o.track ?? (face === "head" ? 0.005 : 0.1)) * size}px`;
    if (face === "label") (g as unknown as { fontStretch: string }).fontStretch = "expanded";
    g.fillStyle = color;
    g.textAlign = o.align ?? "left";
    g.textBaseline = "alphabetic";
    g.translate(x, y);
    if (o.slant) g.transform(1, 0, -SLANT, 1, 0, 0);
    g.fillText(s, 0, 0);
    const w = g.measureText(s).width;
    g.restore();
    return w;
  }
  width(s: string, size: number, face: "head" | "label" | "mono", track?: number): number {
    const g = this.g;
    g.save();
    g.font = `${face === "mono" ? 700 : 900} ${size}px "${face === "head" ? "Big Shoulders" : face === "label" ? "Archivo" : "JetBrains Mono"}"`;
    (g as unknown as { letterSpacing: string }).letterSpacing =
      `${(track ?? (face === "head" ? 0.005 : 0.1)) * size}px`;
    if (face === "label") (g as unknown as { fontStretch: string }).fontStretch = "expanded";
    const w = g.measureText(s).width;
    g.restore();
    return w;
  }
  /** A slab leaning forward: x, y its lower left. */
  slab(x: number, y: number, w: number, h: number, color: string, alpha = 1): void {
    if (w <= 0) return;
    const g = this.g;
    g.save();
    g.globalAlpha *= alpha;
    g.fillStyle = color;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + h * SLANT, y - h);
    g.lineTo(x + w + h * SLANT, y - h);
    g.lineTo(x + w, y);
    g.fill();
    g.restore();
  }
  clipSlab(x: number, y: number, w: number, h: number, f: () => void): void {
    const g = this.g;
    g.save();
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + h * SLANT, y - h);
    g.lineTo(x + Math.max(0, w) + h * SLANT, y - h);
    g.lineTo(x + Math.max(0, w), y);
    g.clip();
    f();
    g.restore();
  }
  pic(key: string, x: number, y: number, w: number, h: number, alpha = 1): void {
    this.g.save();
    this.g.globalAlpha *= alpha;
    this.g.drawImage(this.img[key], x, y, w, h);
    this.g.restore();
  }

  // ── the network
  /** Top left: FSF, LIVE. Top right: STANDBY, then LIVE in red. */
  bug(live: boolean, f: number, tc: string, k = 1): void {
    const u = this.u,
      x = 56 * u,
      y = (this.up ? 150 : 52) * u,
      s = 58 * u;
    this.g.save();
    this.g.globalAlpha = k;
    this.pic("mark", x, y, s, s);
    this.text("LIVE", x + s + 14 * u, y + 32 * u, 38 * u, "head");
    this.text("FULL SEND FUTURE", x + s + 15 * u, y + 52 * u, 12.5 * u, "mono", PAPER, { track: 0.16, alpha: 0.75 });
    const w = (live ? 116 : 168) * u,
      r = this.W - 56 * u - w;
    if (live) {
      this.g.fillStyle = RED;
      this.g.fillRect(r, y + 6 * u, w, 40 * u);
      if (f % 60 < 40) {
        this.g.fillStyle = PAPER;
        this.g.beginPath();
        this.g.arc(r + 17 * u, y + 26 * u, 5.5 * u, 0, 7);
        this.g.fill();
      }
      this.text("LIVE", r + 31 * u, y + 34 * u, 21 * u, "label", PAPER, { track: 0.08 });
    } else {
      this.g.strokeStyle = PAPER;
      this.g.lineWidth = 2 * u;
      this.g.strokeRect(r, y + 6 * u, w, 40 * u);
      this.text("STANDBY", r + 14 * u, y + 34 * u, 20 * u, "label", PAPER, {
        track: 0.08,
        alpha: f % 48 < 34 ? 1 : 0.35,
      });
    }
    if (!this.up)
      this.text(tc, r - 18 * u, y + 34 * u, 21 * u, "mono", PAPER, { align: "right", track: 0.04, alpha: 0.85 });
    this.g.restore();
  }
  /** Dark enough along the bottom for a super to stand on. */
  foot(k: number, tall = 330): void {
    const h = tall * this.u,
      a = this.g.createLinearGradient(0, this.H - h, 0, this.H);
    a.addColorStop(0, "rgba(10,11,15,0)");
    a.addColorStop(1, `rgba(10,11,15,${0.78 * k})`);
    this.g.fillStyle = a;
    this.g.fillRect(0, this.H - h, this.W, h);
  }
  /** The run-up to air. */
  onAir(secs: number, k: number): void {
    const u = this.u,
      x = 58 * u,
      y = this.H - (this.up ? 330 : 64) * u;
    const t = Math.max(0, secs),
      hot = t < 3;
    this.g.save();
    this.g.globalAlpha = k;
    this.g.fillStyle = hot ? SIGNAL : PAPER;
    this.g.fillRect(x, y - 96 * u, 7 * u, 96 * u);
    this.text("ON AIR IN", x + 24 * u, y - 80 * u, 17 * u, "mono", PAPER, { track: 0.2, alpha: 0.85 });
    this.text(`${Math.floor(t)}`.padStart(2, "0"), x + 20 * u, y, 96 * u, "head", hot ? SIGNAL : PAPER);
    this.text(`.${Math.floor((t % 1) * 100)}`.padEnd(3, "0"), x + 104 * u, y, 46 * u, "head", hot ? SIGNAL : PAPER, {
      alpha: 0.8,
    });
    this.g.restore();
  }
  /** A camera's name and its clock, bottom right, and the finder's corners. */
  camera(n: string, place: string, clock: string, k: number): void {
    const u = this.u,
      g = this.g,
      r = this.W - 58 * u,
      y = this.H - (this.up ? 330 : 64) * u;
    g.save();
    g.globalAlpha = k;
    this.text(place, r, y - 34 * u, 54 * u, "head", PAPER, { align: "right" });
    this.text(`CAM ${n}   ${clock}`, r, y - 6 * u, 18 * u, "mono", PAPER, { align: "right", track: 0.14, alpha: 0.85 });
    g.strokeStyle = PAPER;
    g.globalAlpha = k * 0.5;
    g.lineWidth = 2 * u;
    const m = (this.up ? 90 : 190) * u,
      n0 = (this.up ? 520 : 190) * u,
      l = 34 * u;
    for (const [sx, sy] of [
      [0, 0],
      [1, 0],
      [0, 1],
      [1, 1],
    ]) {
      const cx = sx ? this.W - m : m,
        cy = sy ? this.H - n0 : n0;
      g.beginPath();
      g.moveTo(cx + (sx ? -l : l), cy);
      g.lineTo(cx, cy);
      g.lineTo(cx, cy + (sy ? -l : l));
      g.stroke();
    }
    g.restore();
  }
  /** The channel's ident: the mark, hard on and off. */
  ident(k: number, s = 1): void {
    const w = 330 * this.u * s;
    this.pic("mark", this.W / 2 - w / 2, this.H / 2 - w / 2, w, w, k);
  }

  // ── the logo out of timing bars
  /** n: frames since it began; on: the frame it is whole; `size`: its width over the film's. */
  logo(n: number, on: number, size: number, cy: number, k = 1): void {
    const g = this.g,
      w = this.W * size,
      h = (w * 364) / 1182,
      x0 = this.W / 2 - w / 2,
      y0 = this.H * cy - h / 2;
    const rows = 9,
      rh = h / rows;
    g.save();
    g.globalAlpha = k;
    for (let r = 0; r < rows; r++) {
      const late = [0, 3, 1, 5, 2, 6, 4, 7, 3][r];
      const a = out3((n - late) / (on * 0.5)); // the bar runs in
      const b = inOut((n - late - on * 0.42) / (on * 0.5)); // and off, leaving its slice
      if (a <= 0) continue;
      const y = y0 + (r + 1) * rh;
      const dir = r % 2 ? -1 : 1;
      const reach = w * [0.62, 0.95, 0.8, 1, 0.7, 0.9, 1, 0.75, 0.86][r];
      if (b > 0)
        this.clipSlab(dir > 0 ? x0 - rh * SLANT - 30 : x0 + w * (1 - b) - 30, y + 0.6, w * b + 60, rh + 1.2, () =>
          this.pic("logo", x0, y0, w, h),
        );
      if (b < 1) {
        const from = dir > 0 ? x0 + w * b : x0 + w - reach * a;
        const len = dir > 0 ? reach * a - w * b : reach * a - w * b;
        const c = [PAPER, SIGNAL, PAPER, PCOL[0], PAPER, PCOL[1], SIGNAL, PCOL[2], PAPER][r];
        this.slab(from, y - rh * 0.1, len, rh * 0.8, c);
        // (the row's number, as on a tower)
        if (len > rh * 3)
          this.text(String(r + 1).padStart(2, "0"), from + rh * 0.5, y - rh * 0.24, rh * 0.62, "mono", INK, {
            track: 0,
          });
      }
    }
    g.restore();
  }

  // ── venues, drivers
  slate(no: number, name: string, accent: string, n: number, len: number): void {
    const u = this.u * (this.up ? 0.9 : 1),
      a = out3(n / 11),
      z = in3((n - len + 7) / 7);
    const x = (this.up ? 60 : 96) * u,
      y = this.H - (this.up ? 420 : 150) * u,
      h = 136 * u;
    const w1 = 150 * u,
      w2 = this.width(name, 132 * u, "head") + 84 * u;
    this.g.save();
    this.g.translate(-z * this.W * 0.7, 0);
    this.clipSlab(x, y, (w1 + w2) * a, h, () => {
      this.slab(x, y, w1, h, accent);
      this.slab(x + w1, y, w2, h, INK, 0.9);
      this.text(String(no).padStart(2, "0"), x + 34 * u, y - 24 * u, 116 * u, "head", INK, { slant: true });
      this.text(name, x + w1 + 34 * u + (1 - out3((n - 3) / 14)) * 90 * u, y - 20 * u, 126 * u, "head", PAPER, {
        slant: true,
      });
    });
    this.slab(x - 10 * u + (w1 + w2) * a, y, 10 * u, h, PAPER, a < 1 ? 1 : 0);
    this.g.restore();
  }
  /** The running order down the left, the driver in the picture lit, and its name large. */
  tower(list: string[], at: number, n: number, k: number): void {
    const u = this.u,
      g = this.g,
      rh = 41 * u,
      x = 56 * u,
      top = 168 * u;
    g.save();
    g.globalAlpha = k;
    if (!this.up)
      list.forEach((name, i) => {
        const a = out3((n + (at > 0 ? 99 : 0) - i * 0.8) / 8);
        if (a <= 0) return;
        const y = top + i * (rh + 4 * u),
          on = i === at,
          w = (on ? 268 : 208) * u;
        g.fillStyle = on ? SIGNAL : INK;
        g.globalAlpha = k * (on ? 1 : i < at ? 0.86 : 0.45);
        g.fillRect(x, y, w * a, rh);
        if (a < 0.6) return;
        this.text(String(i + 1), x + 34 * u, y + 29 * u, 20 * u, "mono", on ? INK : PAPER, {
          align: "right",
          track: 0,
        });
        this.text(name, x + 50 * u, y + 32 * u, 30 * u, "head", on ? INK : PAPER, { track: 0.02 });
      });
    g.restore();
  }
  driver(name: string, kind: string, no: number, n: number): void {
    const u = this.u * (this.up ? 0.92 : 1),
      a = out3((n + 1) / 7),
      r = this.W - (this.up ? 50 : 70) * u,
      y = this.H - (this.up ? 400 : 118) * u;
    const w = this.width(name, 178 * u, "head");
    this.g.save();
    this.g.globalAlpha = clamp(n / 2 + 0.5);
    this.text(name, r - 30 * u + (1 - a) * 160 * u, y, 178 * u, "head", PAPER, { align: "right", slant: true });
    this.slab(r - 30 * u - w * a, y + 34 * u, w * a, 12 * u, SIGNAL);
    this.text(`${String(no).padStart(2, "0")}   ${kind.toUpperCase()}`, r - 34 * u, y + 74 * u, 21 * u, "mono", PAPER, {
      align: "right",
      track: 0.14,
      alpha: a,
    });
    this.g.restore();
  }
  /** Every special livery, a wall of monitors that comes on in a wave and flies past. */
  wall(keys: string[], n: number, len: number): void {
    const g = this.g,
      cols = this.up ? 4 : 8,
      rows = Math.ceil(keys.length / cols) + (keys.length % cols ? 0 : 0);
    const cw = this.W / (this.up ? 3.1 : 5.0),
      ch = cw * 0.625,
      gap = 8 * this.u;
    g.save();
    g.fillStyle = INK;
    g.fillRect(0, 0, this.W, this.H);
    // (a lean, and a camera that runs along it)
    const p = n / len;
    g.translate(this.W / 2, this.H / 2);
    g.transform(1, 0, -SLANT * 0.7, 1, 0, 0);
    g.translate(-(cols * (cw + gap)) * (0.5 - 0.1 + 0.2 * inOut(p)), -(rows * (ch + gap)) * (0.37 + 0.26 * inOut(p)));
    keys.forEach((key, i) => {
      const c = i % cols,
        r = Math.floor(i / cols);
      const a = clamp((n - (c + r) * 0.9 + 3) / 4);
      if (a <= 0) return;
      const x = c * (cw + gap) + (r % 2 ? 0 : -cw * 0.25),
        y = r * (ch + gap);
      const im = this.img[`liv/${key}`];
      g.globalAlpha = a;
      g.filter = "brightness(1.75) contrast(1.05)";
      // (the car alone: the still has room round it)
      g.drawImage(im, im.width * 0.17, im.height * 0.24, im.width * 0.66, im.height * 0.62, x, y, cw, ch);
      g.filter = "none";
      const lit = Math.floor(n / 3) % 7 === (i * 3) % 7;
      g.strokeStyle = lit ? SIGNAL : "#2a2d36";
      g.lineWidth = (lit ? 6 : 2) * this.u;
      g.strokeRect(x, y, cw, ch);
    });
    g.restore();
  }

  // ── results
  /** Who got whom, newest at the bottom, top right. n: frames since each. */
  feed(rows: { a: string; b: string; n: number; ca: string }[]): void {
    const u = this.u,
      h = 42 * u;
    const y0 = (this.up ? 260 : 132) * u;
    rows.slice(-5).forEach((r, i) => {
      const a = out3(r.n / 9);
      const wa = this.width(r.a, 28 * u, "head", 0.03) + 30 * u,
        wb = this.width(r.b, 28 * u, "head", 0.03) + 30 * u,
        w = wa + wb + 46 * u;
      const x = this.W - 56 * u - w + (1 - a) * (w + 80 * u),
        y = y0 + i * (h + 7 * u);
      this.g.save();
      this.g.globalAlpha = clamp((150 - r.n) / 20);
      this.g.fillStyle = r.ca;
      this.g.fillRect(x, y, wa, h);
      this.g.fillStyle = INK;
      this.g.fillRect(x + wa, y, w - wa, h);
      this.text(r.a, x + 15 * u, y + 32 * u, 28 * u, "head", r.ca === PCOL[2] || r.ca === SIGNAL ? INK : PAPER, {
        track: 0.03,
      });
      // (an arrow of the logo's)
      this.g.fillStyle = SIGNAL;
      this.g.beginPath();
      for (const [px, py] of [
        [12, 10],
        [22, 10],
        [34, 21],
        [22, 32],
        [12, 32],
        [24, 21],
      ])
        this.g.lineTo(x + wa + px * u, y + py * u);
      this.g.fill();
      this.text(r.b, x + wa + 48 * u, y + 32 * u, 28 * u, "head", PAPER, { track: 0.03, alpha: 0.75 });
      this.g.restore();
    });
  }
  /** SLOW MOTION brought to you by. */
  replay(brand: string, n: number, k: number): void {
    const u = this.u,
      a = out3(n / 12),
      h = 74 * u,
      x = 56 * u,
      y = this.H - (this.up ? 330 : 66) * u;
    this.g.save();
    this.g.globalAlpha = k;
    this.clipSlab(x, y, 470 * u * a, h, () => {
      this.slab(x, y, 300 * u, h, PAPER);
      this.slab(x + 300 * u, y, 170 * u, h, INK);
      this.text("SLO-MO", x + 34 * u, y - 17 * u, 60 * u, "head", INK, { slant: true });
      this.pic(brand, x + 338 * u, y - h + 4 * u, 84 * u, 66 * u);
    });
    this.g.restore();
  }
  /** The bomb's fuse. */
  fuse(k: number, secs: number, hot: boolean): void {
    const u = this.u,
      w = this.W * (this.up ? 0.7 : 0.36),
      x = this.W / 2 - w / 2,
      y = this.H - (this.up ? 380 : 100) * u;
    this.g.fillStyle = INK;
    this.g.globalAlpha = 0.7;
    this.g.fillRect(x, y, w, 12 * u);
    this.g.globalAlpha = 1;
    this.g.fillStyle = hot ? RED : SIGNAL;
    this.g.fillRect(x, y, w * k, 12 * u);
    this.text(secs.toFixed(2), this.W / 2, y - 18 * u, 78 * u, "head", hot ? RED : PAPER, { align: "center" });
  }
  /** The sponsors' crawl along the bottom. */
  ticker(f: number, k: number, lead: string): void {
    if (k <= 0) return;
    const u = this.u,
      g = this.g,
      h = 58 * u,
      y = this.H - (this.up ? 190 : 0) * u - h * k;
    g.save();
    g.fillStyle = INK;
    g.globalAlpha = 0.94;
    g.fillRect(0, y, this.W, h);
    g.globalAlpha = 1;
    let x = 230 * u - ((f * 2.4 * u) % (BRANDS.length * 420 * u));
    for (let r = 0; r < 2; r++)
      for (const [id, , line] of BRANDS) {
        const adv = 420 * u;
        if (x > -adv && x < this.W) {
          this.pic(id, x + 20 * u, y + 5 * u, 62 * u, 48 * u);
          this.text(line.toUpperCase(), x + 98 * u, y + 37 * u, 17 * u, "label", PAPER, { track: 0.03, alpha: 0.85 });
        }
        x += adv;
      }
    this.slab(-40 * u, y + h, 250 * u, h, SIGNAL);
    this.text(lead, 40 * u, y + 38 * u, 23 * u, "label", INK, { track: 0.08 });
    g.restore();
  }

  // ── cards
  end(n: number): void {
    const u = this.u,
      cx = this.W / 2,
      cy = this.up ? 0.4 : 0.4;
    const g = this.g,
      grow = 1 + 0.035 * out3(n / 260);
    g.save();
    g.translate(cx, this.H / 2);
    g.scale(grow, grow);
    g.translate(-cx, -this.H / 2);
    this.logo(n + 14, 22, this.up ? 0.84 : 0.52, cy);
    const a = out3((n - 18) / 14),
      b = out3((n - 27) / 16);
    const s1 = (this.up ? 46 : 52) * u,
      t1 = "PLAY FREE IN YOUR BROWSER",
      w1 = this.width(t1, s1, "head", 0.05) + 70 * u;
    const y1 = this.H * cy + (this.up ? 270 : 260) * u;
    this.clipSlab(cx - w1 / 2, y1, w1 * a, 74 * u, () => {
      this.slab(cx - w1 / 2, y1, w1, 74 * u, PAPER);
      this.text(t1, cx + 6 * u, y1 - 19 * u, s1, "head", INK, { align: "center", track: 0.05 });
    });
    const s2 = (this.up ? 98 : 124) * u;
    this.g.save();
    this.g.globalAlpha = b;
    this.text("FSF.COUCHBOX.GAMES", cx + (1 - b) * 60 * u, y1 + (this.up ? 120 : 138) * u, s2, "head", SIGNAL, {
      align: "center",
      track: 0.012,
    });
    this.g.restore();
    g.restore();
    // (a light goes over it on the beat)
    const s = ((n - 60) % 96) / 34;
    if (n > 60 && s < 1) {
      g.save();
      g.globalCompositeOperation = "source-atop";
      this.slab(-this.W * 0.3 + s * this.W * 1.5, this.H, 90 * u, this.H, "#ffffff", 0.35);
      g.restore();
    }
  }
  /** Something has gone wrong with the pictures. */
  sorry(n: number): void {
    const g = this.g,
      u = this.u;
    g.fillStyle = SIGNAL;
    g.fillRect(0, 0, this.W, this.H);
    // (the network's own test card: bars that lean)
    const c = [PAPER, "#c9c4b8", SIGNAL, PCOL[0], PCOL[1], PCOL[2], PCOL[3], INK];
    const w = this.W / 7;
    for (let i = -1; i < 9; i++) this.slab(i * w - w * 0.4, this.H, w + 1, this.H, c[(i + 9) % 8]);
    const t = "WE’LL BE RIGHT BACK",
      s = (this.up ? 92 : 132) * u,
      tw = this.width(t, s, "head") + 130 * u,
      h = 190 * u,
      y = this.H / 2 + h / 2;
    this.slab(this.W / 2 - tw / 2 - 20 * u, y, tw, h, INK);
    this.text(t, this.W / 2, y - h * 0.5 + s * 0.36, s, "head", PAPER, { align: "center", slant: true });
    void n;
  }
}
export { ARENA_ACCENT, PCOL, SIGNAL };
