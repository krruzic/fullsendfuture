// The HUD's canvas calls on WebGL (docs/handoff/perf2-cpu.md): the handful of CanvasRenderingContext2D methods the HUD
// uses per frame (src/app/hud.ts, rulesHud.ts), recorded as instances of one quad and drawn in one call from the sprite
// atlas (src/app/hudKit.ts: text and panels are still rasterised by the 2D canvas, once). The picture is the 2D
// canvas's: sprites are copied texel for pixel, and everything with an edge (rects at fractional places, the rivals'
// triangles, strokes, the damage arcs) gets the exact area it covers of each pixel, which is what the canvas's own
// anti-aliasing approximates (tools/hudcmp.ts compares the two). It is a transparent canvas of its own over the game's, at the screen's resolution whatever
// the render scale, outside the grade. Long polylines (the rules' rings on the ground) go to a 2D canvas under it.
import type { SpriteCache } from "./hudKit.ts";

/** What the HUD needs of its context (a CanvasRenderingContext2D has it all: the fallback, &hud2d). */
export type HudCtx = Pick<
  CanvasRenderingContext2D,
  | "beginPath"
  | "clearRect"
  | "clip"
  | "ellipse"
  | "fill"
  | "fillRect"
  | "fillStyle"
  | "globalAlpha"
  | "lineCap"
  | "lineTo"
  | "lineWidth"
  | "moveTo"
  | "rect"
  | "restore"
  | "rotate"
  | "save"
  | "stroke"
  | "strokeRect"
  | "strokeStyle"
  | "translate"
> & {
  drawImage(
    c: HTMLCanvasElement,
    sx: number,
    sy: number,
    sw: number,
    sh: number,
    dx: number,
    dy: number,
    dw: number,
    dh: number,
  ): void;
};

const VERT = `#version 300 es
in vec2 q; in vec4 aBox, aP, aQ, aCol, aClip; in float aKind;
uniform vec2 uSize;
flat out vec4 vP, vQ, vCol, vClip; flat out int vKind;
void main() {
  vP = aP; vQ = aQ; vCol = aCol; vClip = aClip; vKind = int(aKind);
  vec2 p = mix(aBox.xy, aBox.zw, q) / uSize * 2.0 - 1.0;
  gl_Position = vec4(p.x, -p.y, 0.0, 1.0);
}`;
const FRAG = `#version 300 es
precision highp float; precision highp int;
flat in vec4 vP, vQ, vCol, vClip; flat in int vKind;
uniform vec2 uSize; uniform sampler2D uAtlas;
out vec4 o;
// the share of the pixel at c (its corner) inside a box (at the box's own corners as the canvas's GPU rects have it)
float box(vec2 c, vec4 r) {
  vec2 d = clamp(min(c + 1.0, r.zw) - max(c, r.xy), 0.0, 1.0);
  return min(d.x, d.y);
}
float F(float x) { return x <= 0.0 ? 0.0 : x >= 1.0 ? x - 0.5 : 0.5 * x * x; }
// the signed area left of an edge inside the unit pixel: summed round a polygon, the area it covers
float edge(vec2 a, vec2 b) {
  float y0 = clamp(a.y, 0.0, 1.0), y1 = clamp(b.y, 0.0, 1.0);
  if (y0 == y1) return 0.0;
  float k = (b.x - a.x) / (b.y - a.y);
  float x0 = a.x + (y0 - a.y) * k, x1 = a.x + (y1 - a.y) * k;
  float d = x1 - x0;
  return (y1 - y0) * (abs(d) < 1e-3 ? clamp(0.5 * (x0 + x1), 0.0, 1.0) : (F(x1) - F(x0)) / d);
}
// the share of a pixel on the inner side of a line at signed distance d from its centre
float side(float d, vec2 n) {
  n = abs(n);
  float a = max(n.x, n.y), b = min(n.x, n.y), t = 0.5 * (a + b), e = abs(d), s;
  if (e >= t) s = 1.0;
  else if (e <= 0.5 * (a - b)) s = 0.5 + e / a;
  else s = 1.0 - (t - e) * (t - e) / (2.0 * a * b);
  return d < 0.0 ? 1.0 - s : s;
}
void main() {
  vec2 c = vec2(gl_FragCoord.x, uSize.y - gl_FragCoord.y) - 0.5;
  c = floor(c + 0.5);
  float k = box(c, vClip);
  if (vKind == 0) { o = texelFetch(uAtlas, ivec2(c + vP.xy), 0) * (vCol.a * k); return; }
  if (vKind == 1) k *= box(c, vP);
  else if (vKind == 2) {
    vec2 a = vP.xy - c, b = vP.zw - c, d = vQ.xy - c, e = vQ.zw - c;
    k *= min(1.0, abs(edge(a, b) + edge(b, d) + edge(d, e) + edge(e, a)));
  } else if (vKind == 3) k *= box(c, vP) - box(c, vQ);
  else {
    // an arc of the ellipse round vP.xy with radii vP.zw from angle vQ.x to vQ.y, vQ.z wide: the nearest point's angle
    vec2 p = c + 0.5 - vP.xy, r = vP.zw;
    float t = atan(p.y / r.y, p.x / r.x);
    for (int i = 0; i < 4; i++) {
      vec2 e = r * vec2(cos(t), sin(t)), d1 = r * vec2(-sin(t), cos(t));
      t -= dot(e - p, d1) / (dot(d1, d1) - dot(e - p, e));
    }
    vec2 tg = normalize(r * vec2(-sin(t), cos(t))), n = vec2(tg.y, -tg.x);
    float d = dot(p - r * vec2(cos(t), sin(t)), n), w = 0.5 * vQ.z;
    k *= max(0.0, side(w - d, n) - side(-w - d, n));
    vec2 u0 = normalize(r * vec2(-sin(vQ.x), cos(vQ.x))), u1 = normalize(r * vec2(-sin(vQ.y), cos(vQ.y)));
    k *= side(dot(p - r * vec2(cos(vQ.x), sin(vQ.x)), u0), u0) * side(dot(r * vec2(cos(vQ.y), sin(vQ.y)) - p, u1), u1);
  }
  o = vCol * k;
}`;

/** Floats per instance: box, two parameter sets, colour, clip, kind. */
const N = 21;
const ATTRS: [string, number][] = [
  ["aBox", 4],
  ["aP", 4],
  ["aQ", 4],
  ["aCol", 4],
  ["aClip", 4],
  ["aKind", 1],
];
type RGBA = readonly [number, number, number, number];

const colours = new Map<string, RGBA>();
/** A CSS colour as the HUD writes them (#rrggbb, rgb(), rgba()), 0..1, not premultiplied. */
function parse(css: string): RGBA {
  let c = colours.get(css);
  if (c) return c;
  if (css[0] === "#") {
    const h = css.length === 4 ? css.replace(/[0-9a-f]/gi, "$&$&") : css;
    const n = parseInt(h.slice(1, 7), 16);
    c = [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255, 1];
  } else {
    const v = css
      .slice(css.indexOf("(") + 1)
      .split(",")
      .map(parseFloat);
    // (the canvas keeps a colour's alpha in 8 bits)
    c = [v[0] / 255, v[1] / 255, v[2] / 255, v.length > 3 ? Math.round(Math.min(1, v[3]) * 255) / 255 : 1];
  }
  if (colours.size > 400) colours.clear();
  colours.set(css, c);
  return c;
}

export class HudGl implements HudCtx {
  fillStyle: string | CanvasGradient | CanvasPattern = "#000000";
  strokeStyle: string | CanvasGradient | CanvasPattern = "#000000";
  globalAlpha = 1;
  lineWidth = 1;
  lineCap: CanvasLineCap = "butt";
  /** The canvas under this one, for long polylines; made when first needed. */
  private under: CanvasRenderingContext2D | null = null;
  private underUsed = false;
  private data = new Float32Array(256 * N);
  private n = 0;
  private cap = 0;
  private prog: WebGLProgram;
  private uSize: WebGLUniformLocation | null;
  private buf: WebGLBuffer;
  private page: WebGLTexture | null = null;
  /** Panels too big for the atlas, by canvas: their texture and the frame they were last drawn in. */
  private big = new Map<HTMLCanvasElement, { t: WebGLTexture; at: number }>();
  private frame = 0;
  /** The texture the recorded sprites come from (null: none recorded yet). */
  private tex: HTMLCanvasElement | null = null;
  private cx0 = 0;
  private cy0 = 0;
  private cx1 = 0;
  private cy1 = 0;
  private m = [1, 0, 0, 1, 0, 0];
  private stack: number[] = [];
  private pts: number[] = [];
  private subs: number[] = [];
  private arc: number[] | null = null;
  private isRect = false;

  /** Throws when the context can't do it (the HUD then draws in 2D). */
  constructor(
    private gl: WebGL2RenderingContext,
    private kit: SpriteCache,
  ) {
    const sh = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      return s;
    };
    const p = (this.prog = gl.createProgram()!);
    gl.attachShader(p, sh(gl.VERTEX_SHADER, VERT));
    gl.attachShader(p, sh(gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(`HUD shader: ${gl.getProgramInfoLog(p)}`);
    this.uSize = gl.getUniformLocation(p, "uSize");
    const quad = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, quad);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
    const q = gl.getAttribLocation(p, "q");
    gl.enableVertexAttribArray(q);
    gl.vertexAttribPointer(q, 2, gl.FLOAT, false, 0, 0);
    this.buf = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
    let off = 0;
    for (const [k, n] of ATTRS) {
      const a = gl.getAttribLocation(p, k);
      gl.enableVertexAttribArray(a);
      gl.vertexAttribPointer(a, n, gl.FLOAT, false, N * 4, off * 4);
      gl.vertexAttribDivisor(a, 1);
      off += n;
    }
    // the context is the HUD's alone: its state is set once
    gl.useProgram(p);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    // (the atlas starts over: what is recorded was drawn from it as it was)
    kit.onClear = () => {
      this.flush();
      for (const b of this.big.values()) gl.deleteTexture(b.t);
      this.big.clear();
    };
  }

  /** A new frame: everything transparent. */
  clearRect(_x: number, _y: number, w: number, h: number): void {
    const gl = this.gl;
    gl.viewport(0, 0, w, h);
    gl.uniform2f(this.uSize, w, h);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    this.n = 0;
    this.frame++;
    for (const [c, b] of this.big)
      if (b.at < this.frame - 1) {
        gl.deleteTexture(b.t);
        this.big.delete(c);
      }
    this.cx0 = this.cy0 = 0;
    this.cx1 = w;
    this.cy1 = h;
    this.stack.length = 0;
    this.m[0] = this.m[3] = 1;
    this.m[1] = this.m[2] = this.m[4] = this.m[5] = 0;
    if (this.underUsed) {
      this.under!.clearRect(0, 0, this.under!.canvas.width, this.under!.canvas.height);
      this.under!.canvas.style.display = "none";
      this.underUsed = false;
    }
  }

  /** Draws what was recorded (the end of a frame; earlier when the texture changes). */
  flush(): void {
    const gl = this.gl;
    if (this.n) {
      if (this.tex) this.bind(this.tex);
      if (this.n * N > this.cap) {
        this.cap = this.data.length;
        gl.bufferData(gl.ARRAY_BUFFER, this.cap * 4, gl.DYNAMIC_DRAW);
      }
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.data, 0, this.n * N);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.n);
      this.n = 0;
    }
    this.tex = null;
  }

  private bind(c: HTMLCanvasElement): void {
    const gl = this.gl;
    const page = c === this.kit.page;
    const was = page ? null : this.big.get(c);
    if (was) was.at = this.frame;
    let t = page ? this.page : (was?.t ?? null);
    if (!t) {
      t = gl.createTexture()!;
      gl.bindTexture(gl.TEXTURE_2D, t);
      for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.NEAREST);
      for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c);
      if (page) {
        this.page = t;
        this.kit.dirty.length = 0;
      } else this.big.set(c, { t, at: this.frame });
      return;
    }
    gl.bindTexture(gl.TEXTURE_2D, t);
    if (!page || !this.kit.dirty.length) return;
    for (const [x, y, w, h] of this.kit.dirty) {
      gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, x);
      gl.pixelStorei(gl.UNPACK_SKIP_ROWS, y);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, x, y, w, h, gl.RGBA, gl.UNSIGNED_BYTE, c);
    }
    gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, 0);
    gl.pixelStorei(gl.UNPACK_SKIP_ROWS, 0);
    this.kit.dirty.length = 0;
  }

  /** Records an instance over the pixels of x0..x1, y0..y1 (none when outside the clip). */
  private put(
    kind: number,
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    col: RGBA | null,
    a: number,
    b: number,
    c: number,
    d: number,
    e = 0,
    f = 0,
    g = 0,
    h = 0,
  ): void {
    x0 = Math.max(Math.floor(x0), Math.floor(this.cx0));
    y0 = Math.max(Math.floor(y0), Math.floor(this.cy0));
    x1 = Math.min(Math.ceil(x1), Math.ceil(this.cx1));
    y1 = Math.min(Math.ceil(y1), Math.ceil(this.cy1));
    if (!(x1 > x0 && y1 > y0)) return;
    let o = this.n * N;
    if (o + N > this.data.length) {
      const was = this.data;
      this.data = new Float32Array(was.length * 2);
      this.data.set(was);
    }
    this.n++;
    const D = this.data;
    const al = col ? col[3] * this.globalAlpha : this.globalAlpha;
    D[o++] = x0;
    D[o++] = y0;
    D[o++] = x1;
    D[o++] = y1;
    D[o++] = a;
    D[o++] = b;
    D[o++] = c;
    D[o++] = d;
    D[o++] = e;
    D[o++] = f;
    D[o++] = g;
    D[o++] = h;
    D[o++] = col ? col[0] * al : 0;
    D[o++] = col ? col[1] * al : 0;
    D[o++] = col ? col[2] * al : 0;
    D[o++] = al;
    D[o++] = this.cx0;
    D[o++] = this.cy0;
    D[o++] = this.cx1;
    D[o++] = this.cy1;
    D[o] = kind;
  }

  /** A sprite, always at its own size and on whole pixels. */
  drawImage(
    c: HTMLCanvasElement,
    sx: number,
    sy: number,
    _sw: number,
    _sh: number,
    dx: number,
    dy: number,
    dw: number,
    dh: number,
  ): void {
    if (this.tex !== c) {
      if (this.tex) this.flush();
      this.tex = c;
    }
    this.put(0, dx, dy, dx + dw, dy + dh, null, sx - dx, sy - dy, 0, 0);
  }

  fillRect(x: number, y: number, w: number, h: number): void {
    if (w > 0 && h > 0) this.put(1, x, y, x + w, y + h, parse(this.fillStyle as string), x, y, x + w, y + h);
  }

  strokeRect(x: number, y: number, w: number, h: number): void {
    const l = this.lineWidth / 2;
    const x1 = x + w,
      y1 = y + h;
    this.put(
      3,
      x - l,
      y - l,
      x1 + l,
      y1 + l,
      parse(this.strokeStyle as string),
      x - l,
      y - l,
      x1 + l,
      y1 + l,
      x + l,
      y + l,
      x1 - l,
      y1 - l,
    );
  }

  save(): void {
    this.stack.push(...this.m, this.cx0, this.cy0, this.cx1, this.cy1);
  }

  restore(): void {
    const s = this.stack,
      o = s.length - 10;
    if (o < 0) return;
    for (let i = 0; i < 6; i++) this.m[i] = s[o + i];
    this.cx0 = s[o + 6];
    this.cy0 = s[o + 7];
    this.cx1 = s[o + 8];
    this.cy1 = s[o + 9];
    s.length = o;
  }

  translate(x: number, y: number): void {
    const m = this.m;
    m[4] += m[0] * x + m[2] * y;
    m[5] += m[1] * x + m[3] * y;
  }

  rotate(a: number): void {
    const m = this.m,
      c = Math.cos(a),
      s = Math.sin(a);
    const [m0, m1, m2, m3] = m;
    m[0] = m0 * c + m2 * s;
    m[1] = m1 * c + m3 * s;
    m[2] = m2 * c - m0 * s;
    m[3] = m3 * c - m1 * s;
  }

  beginPath(): void {
    this.pts.length = this.subs.length = 0;
    this.arc = null;
    this.isRect = false;
  }

  moveTo(x: number, y: number): void {
    this.subs.push(this.pts.length);
    this.lineTo(x, y);
  }

  lineTo(x: number, y: number): void {
    const m = this.m;
    this.pts.push(m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]);
  }

  /** (only as the clip's shape) */
  rect(x: number, y: number, w: number, h: number): void {
    this.pts.push(x, y, x + w, y + h);
    this.isRect = true;
  }

  clip(): void {
    if (!this.isRect) return;
    const [x0, y0, x1, y1] = this.pts;
    this.cx0 = Math.max(this.cx0, x0);
    this.cy0 = Math.max(this.cy0, y0);
    this.cx1 = Math.min(this.cx1, x1);
    this.cy1 = Math.min(this.cy1, y1);
  }

  /** (an axis-aligned arc, stroked) */
  ellipse(x: number, y: number, rx: number, ry: number, _rot: number, a0: number, a1: number): void {
    this.arc = [x, y, rx, ry, a0, a1];
  }

  /** A triangle or a convex quad. */
  fill(): void {
    const p = this.pts;
    if (p.length < 6) return;
    this.quad(p[0], p[1], p[2], p[3], p[4], p[5], p[6] ?? p[4], p[7] ?? p[5], parse(this.fillStyle as string));
  }

  private quad(
    ax: number,
    ay: number,
    bx: number,
    by: number,
    cx: number,
    cy: number,
    dx: number,
    dy: number,
    col: RGBA,
  ): void {
    this.put(
      2,
      Math.min(ax, bx, cx, dx),
      Math.min(ay, by, cy, dy),
      Math.max(ax, bx, cx, dx),
      Math.max(ay, by, cy, dy),
      col,
      ax,
      ay,
      bx,
      by,
      cx,
      cy,
      dx,
      dy,
    );
  }

  stroke(): void {
    const l = this.lineWidth / 2;
    if (this.arc) {
      const [x, y, rx, ry, a0, a1] = this.arc;
      // the box round the arc: its ends, its middle and the axes it crosses
      let x0 = Infinity,
        y0 = Infinity,
        x1 = -Infinity,
        y1 = -Infinity;
      const see = (a: number) => {
        const px = x + rx * Math.cos(a),
          py = y + ry * Math.sin(a);
        x0 = Math.min(x0, px);
        x1 = Math.max(x1, px);
        y0 = Math.min(y0, py);
        y1 = Math.max(y1, py);
      };
      see(a0);
      see(a1);
      for (let q = Math.ceil(a0 / (Math.PI / 2)); q * (Math.PI / 2) < a1; q++) see(q * (Math.PI / 2));
      const pad = l + 1;
      this.put(
        4,
        x0 - pad,
        y0 - pad,
        x1 + pad,
        y1 + pad,
        parse(this.strokeStyle as string),
        x,
        y,
        rx,
        ry,
        a0,
        a1,
        this.lineWidth,
      );
      return;
    }
    const p = this.pts,
      s = this.subs;
    // separate straight lines
    if (s.length * 4 === p.length && s.length < 9) {
      const col = parse(this.strokeStyle as string);
      for (let o = 0; o < p.length; o += 4) {
        const dx = p[o + 2] - p[o],
          dy = p[o + 3] - p[o + 1];
        const k = l / (Math.hypot(dx, dy) || 1);
        const nx = -dy * k,
          ny = dx * k;
        this.quad(
          p[o] + nx,
          p[o + 1] + ny,
          p[o + 2] + nx,
          p[o + 3] + ny,
          p[o + 2] - nx,
          p[o + 3] - ny,
          p[o] - nx,
          p[o + 1] - ny,
          col,
        );
      }
      return;
    }
    this.polyline();
  }

  /** A path of many segments: the 2D canvas under this one. */
  private polyline(): void {
    const top = this.gl.canvas as HTMLCanvasElement;
    if (!this.under) {
      const c = document.createElement("canvas");
      c.style.cssText = top.style.cssText;
      top.before(c);
      this.under = c.getContext("2d")!;
    }
    const g = this.under,
      c = g.canvas;
    if (c.width !== top.width || c.height !== top.height) {
      c.width = top.width;
      c.height = top.height;
    }
    if (!this.underUsed) c.style.display = "";
    this.underUsed = true;
    g.save();
    g.beginPath();
    g.rect(this.cx0, this.cy0, this.cx1 - this.cx0, this.cy1 - this.cy0);
    g.clip();
    g.globalAlpha = this.globalAlpha;
    g.strokeStyle = this.strokeStyle;
    g.lineWidth = this.lineWidth;
    g.lineCap = this.lineCap;
    g.beginPath();
    const p = this.pts;
    let k = 0;
    for (let o = 0; o < p.length; o += 2)
      if (this.subs[k] === o) {
        g.moveTo(p[o], p[o + 1]);
        k++;
      } else g.lineTo(p[o], p[o + 1]);
    g.stroke();
    g.restore();
  }
}
