// THE TRAILER WITHOUT A VOICE (render.ts --cut=v1; runs/trailer/v1): its own copy, so that version 2, one folder up, can go its own way.
// The cutting room, in the page (tools/trailer/render.ts loads it): puts one frame of a film (edl.ts) together on the
// graphics card. First the picture: one or two takes, moved, blurred along the way they move, split into panels, frozen
// into two inks on a hit. Then everything over it: lens streaks off the lamps, light leaks, the graphics (gfx.ts), and the
// faults of a bad line (rolling, tearing, snow) where the film asks for them.
import type { Film, Look } from "./edl.ts";
import { Gfx } from "./gfx.ts";

const VERT = `#version 300 es
out vec2 v; void main(){ v = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2.0; gl_Position = vec4(v * 2.0 - 1.0, 0, 1); }`;

const LAYER = `#version 300 es
precision highp float; in vec2 v; out vec4 o;
uniform sampler2D t; uniform vec2 S; // the film's size
uniform vec4 crop; // the part of the take: x, y, w, h (0..1, from the top left)
uniform vec4 box; // where it goes: x, y, w, h (0..1, from the top left)
uniform float edge; // nothing left of this (the replay wipe)
uniform float aspect, zoom, rot, skew, zblur, split, tear, duo, gain, time; uniform vec2 off, blur;
float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
vec3 tap(vec2 q, float ab){ // q: from the box's middle, in box heights
  float a = box.z * S.x / (box.w * S.y), hs = max(1.0, a / aspect);
  vec2 u = 0.5 + q / vec2(hs * aspect, hs);
  u = crop.xy + crop.zw * (crop.z < 0.99 ? clamp(u, 0.002, 0.998) : u);
  return texture(t, u).rgb; }
void main(){
  vec2 p = vec2(v.x, 1.0 - v.y);
  if (p.x < edge + (0.5 - p.y) * 0.19438 * S.y / S.x) discard;
  float lean = (0.5 - p.y) * skew * S.y / S.x;
  vec2 b = (p - box.xy - vec2(lean, 0.0)) / box.zw;
  if (b.x < 0.0 || b.x > 1.0 || b.y < 0.0 || b.y > 1.0) discard;
  vec2 q = (b - 0.5) * vec2(box.z * S.x / (box.w * S.y), 1.0);
  if (tear > 0.0) { float r = floor(b.y * 26.0), k = h(vec2(r, floor(time * 30.0)));
    if (k < tear) q.x += (h(vec2(r, 7.0 + floor(time * 30.0))) - 0.5) * 0.5 * tear; }
  float c = cos(rot), s = sin(rot);
  q = mat2(c, -s, s, c) * q / zoom + off;
  float moving = length(blur) + abs(zblur);
  int N = moving > 0.0005 ? 28 : 1;
  float j = h(gl_FragCoord.xy + time) - 0.5;
  vec3 sum = vec3(0.0);
  for (int i = 0; i < N; i++) {
    float k = N > 1 ? (float(i) + 0.5 + j) / float(N) - 0.5 : 0.0;
    vec2 w = q * (1.0 + zblur * k) + blur * k;
    if (split > 0.0) sum += vec3(tap(w + vec2(split, 0.0), 0.0).r, tap(w, 0.0).g, tap(w - vec2(split, 0.0), 0.0).b);
    else sum += tap(w, 0.0);
  }
  vec3 col = sum / float(N) * gain;
  if (duo > 0.0) { // two inks and the paper, with a screen
    float l = dot(col, vec3(0.35, 0.5, 0.15));
    vec2 g = mat2(0.8, -0.6, 0.6, 0.8) * gl_FragCoord.xy / 7.0; float d = length(fract(g) - 0.5) * 0.55;
    l = smoothstep(0.08, 1.05, l) + (0.27 - d) * 0.35;
    vec3 ink = vec3(0.039, 0.043, 0.059), sig = vec3(1.0, 0.357, 0.078), pap = vec3(0.949, 0.937, 0.91);
    col = mix(col, l < 0.3 ? ink : l < 0.62 ? sig : pap, duo); }
  o = vec4(col, 1.0); }`;

const POST = `#version 300 es
precision highp float; in vec2 v; out vec4 o;
uniform sampler2D pic, over; uniform vec2 S; uniform float time, streak, leak, leakAt, flash, dark, line, bars, vig, grain, split, roll; uniform vec3 flashC;
float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + 1.0), f.x), f.y); }
vec3 shot(vec2 u){
  vec3 c = texture(pic, u).rgb;
  // grade: a little more contrast, cool shade, warm light
  float l = dot(c, vec3(0.3, 0.55, 0.15));
  c = mix(vec3(l), c, 1.1);
  c = mix(c, c * c * (3.0 - 2.0 * c), 0.38);
  c += vec3(-0.008, 0.0, 0.014) * (1.0 - l) + vec3(0.016, 0.006, -0.012) * l;
  if (streak > 0.0) { vec3 s = vec3(0.0);
    for (int i = -14; i <= 14; i++) { float d = float(i) / 14.0; float w = exp(-abs(d) * 3.2);
      vec3 q = textureLod(pic, u + vec2(d * abs(d) * 0.42, 0.0), 3.2).rgb; float m = max(q.r, max(q.g, q.b));
      s += q * smoothstep(0.72, 1.0, m) * w; }
    c += s * vec3(1.0, 0.62, 0.38) * streak * 0.11; }
  vec2 d = u - 0.5; return c * (1.0 - vig * smoothstep(0.32, 0.86, length(d * vec2(0.95, 0.9)))); }
vec3 whole(vec2 u){ vec4 g = texture(over, u); return mix(shot(u), g.rgb / max(g.a, 1e-4), g.a); }
void main(){
  vec2 u = v; float T = floor(time * 60.0);
  if (roll != 0.0) u.y = fract(u.y + roll);
  if (line > 0.0) { // a line that will not hold
    float r = floor(u.y * 90.0), b = floor(u.y * 7.0 + T * 0.13);
    u.x += (h(vec2(r, T)) - 0.5) * 0.012 * line + step(1.0 - 0.32 * line, h(vec2(b, floor(T / 3.0)))) * (h(vec2(b, T + 3.0)) - 0.5) * 0.22 * line;
  }
  vec3 c;
  float sp = split + 0.004 * line;
  if (sp > 0.0) c = vec3(whole(u + vec2(sp, 0)).r, whole(u).g, whole(u - vec2(sp, 0)).b); else c = whole(u);
  if (bars > 0.0) { float x = floor(v.x * 7.0 + (v.y - 0.5) * 0.7);
    vec3 b = x < 1.0 ? vec3(0.95, 0.94, 0.91) : x < 2.0 ? vec3(1.0, 0.75, 0.13) : x < 3.0 ? vec3(0.19, 0.75, 0.6) : x < 4.0 ? vec3(1.0, 0.357, 0.078) : x < 5.0 ? vec3(0.85, 0.2, 0.45) : x < 6.0 ? vec3(0.16, 0.36, 1.0) : vec3(0.04);
    c = mix(c, b * 0.8, bars); }
  if (line > 0.0) { float s = h(gl_FragCoord.xy * 0.5 + T); c = mix(c, vec3(s), clamp(line - 0.55, 0.0, 1.0) * 1.6 * step(0.25, h(vec2(floor(u.y * 40.0), T))) );
    c *= 1.0 - 0.22 * min(line, 1.0) * (0.5 + 0.5 * sin(gl_FragCoord.y * 2.094)); }
  if (leak > 0.0) { vec2 p = vec2(v.x * S.x / S.y, v.y);
    float a = n(p * 1.6 + vec2(leakAt * 3.0, leakAt)) * 0.6 + n(p * 3.1 - leakAt * 2.0) * 0.4;
    float e = smoothstep(0.75, 0.0, abs(v.x - (leakAt * 1.7 - 0.35)) ) ;
    c = 1.0 - (1.0 - c) * (1.0 - vec3(1.0, 0.42, 0.1) * leak * smoothstep(0.25, 0.85, a * e + e * 0.35)) * (1.0 - vec3(1.0, 0.85, 0.6) * leak * 0.8 * smoothstep(0.7, 1.1, a * e + e * 0.5)); }
  c += (h(gl_FragCoord.xy + T * 1.7) - 0.5) * grain * (1.2 - dot(c, vec3(0.33)));
  c = mix(c, flashC, clamp(flash, 0.0, 1.0)); c *= 1.0 - dark;
  o = vec4(clamp(c, 0.0, 1.0), 1.0); }`;

/** A dropped connection is asked again. */
async function ask(url: string, o?: RequestInit): Promise<Response> {
  for (let k = 0; ; k++)
    try {
      return await fetch(url, o);
    } catch (e) {
      if (k > 5) throw e;
      await new Promise((r) => setTimeout(r, 100 * (k + 1)));
    }
}

export interface Setup {
  film: Film;
  /** Where render.ts serves the takes and takes the frames. */
  files: string;
  liveries: string[];
}

export class Room {
  readonly gl: WebGL2RenderingContext;
  readonly out = document.createElement("canvas");
  readonly gfx: Gfx;
  private layer: WebGLProgram;
  private post: WebGLProgram;
  private pic: WebGLTexture;
  private fb: WebGLFramebuffer;
  private over: WebGLTexture;
  private tex: { t: WebGLTexture; key: string; aspect: number }[] = [];
  private bits = new Map<string, Promise<ImageBitmap>>();
  private film: Film;

  constructor(private s: Setup) {
    this.film = s.film;
    const { W, H } = s.film;
    this.out.width = W;
    this.out.height = H;
    document.body.replaceChildren(this.out);
    this.gfx = new Gfx(W, H, s.files);
    const gl = (this.gl = this.out.getContext("webgl2", {
      alpha: false,
      antialias: false,
      preserveDrawingBuffer: true,
    })!);
    const prog = (frag: string) => {
      const p = gl.createProgram()!;
      for (const [k, src] of [
        [gl.VERTEX_SHADER, VERT],
        [gl.FRAGMENT_SHADER, frag],
      ] as const) {
        const x = gl.createShader(k)!;
        gl.shaderSource(x, src);
        gl.compileShader(x);
        if (!gl.getShaderParameter(x, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(x) ?? "shader");
        gl.attachShader(p, x);
      }
      gl.linkProgram(p);
      return p;
    };
    this.layer = prog(LAYER);
    this.post = prog(POST);
    const tex = (mip: boolean, wrap: number) => {
      const t = gl.createTexture()!;
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mip ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
      return t;
    };
    this.pic = tex(true, gl.CLAMP_TO_EDGE);
    gl.texStorage2D(gl.TEXTURE_2D, 6, gl.RGBA8, W, H);
    this.fb = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.pic, 0);
    this.over = tex(false, gl.CLAMP_TO_EDGE);
    // (mirrored: a picture on the move has no edge)
    for (let i = 0; i < 5; i++) this.tex.push({ t: tex(false, gl.MIRRORED_REPEAT), key: "", aspect: 16 / 9 });
    gl.bindVertexArray(gl.createVertexArray());
  }
  load(): Promise<void> {
    return this.gfx.load(this.s.liveries);
  }

  private bitmap(key: string): Promise<ImageBitmap> {
    let b = this.bits.get(key);
    if (!b) {
      b = ask(`${this.s.files}/${key}.jpg`)
        .then((r) => (r.ok ? r.blob() : Promise.reject(new Error(`no ${key}`))))
        .then((x) => createImageBitmap(x));
      this.bits.set(key, b);
      if (this.bits.size > 40) {
        const old = this.bits.keys().next().value!;
        void this.bits.get(old)!.then(
          (x) => x.close(),
          () => 0,
        );
        this.bits.delete(old);
      }
    }
    return b;
  }
  /** Asks for a frame's pictures ahead of time. */
  ahead(f: number): void {
    if (f < this.film.frames)
      for (const l of this.film.look(f).layers) if (l.key) void this.bitmap(l.key).catch(() => 0);
  }

  async frame(f: number): Promise<void> {
    const gl = this.gl,
      { W, H } = this.film;
    const look: Look = this.film.look(f);
    const u = (p: WebGLProgram, n: string) => gl.getUniformLocation(p, n);
    const maps = await Promise.all(look.layers.map((l) => (l.key ? this.bitmap(l.key) : null)));
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fb);
    gl.viewport(0, 0, W, H);
    gl.clearColor(0.039, 0.043, 0.059, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(this.layer);
    const P = this.layer;
    gl.uniform2f(u(P, "S"), W, H);
    gl.uniform1f(u(P, "time"), f / 60);
    gl.activeTexture(gl.TEXTURE0);
    look.layers.forEach((l, i) => {
      const m = maps[i];
      if (!m) return;
      const slot = this.tex.find((x) => x.key === l.key) ?? this.tex[i % 5];
      gl.bindTexture(gl.TEXTURE_2D, slot.t);
      if (slot.key !== l.key) {
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, m);
        slot.key = l.key!;
        slot.aspect = m.width / m.height;
      }
      gl.uniform4fv(u(P, "crop"), l.crop ?? [0, 0, 1, 1]);
      gl.uniform4fv(u(P, "box"), l.box ?? [0, 0, 1, 1]);
      gl.uniform1f(u(P, "edge"), l.from ?? -9);
      gl.uniform1f(u(P, "aspect"), slot.aspect * ((l.crop?.[2] ?? 1) / (l.crop?.[3] ?? 1)));
      for (const k of ["zoom", "rot", "skew", "zblur", "split", "tear", "duo", "gain"] as const)
        gl.uniform1f(u(P, k), l[k] ?? (k === "zoom" || k === "gain" ? 1 : 0));
      gl.uniform2fv(u(P, "off"), l.off ?? [0, 0]);
      gl.uniform2fv(u(P, "blur"), l.blur ?? [0, 0]);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    });
    gl.bindTexture(gl.TEXTURE_2D, this.pic);
    gl.generateMipmap(gl.TEXTURE_2D);
    this.gfx.clear();
    look.draw(this.gfx);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.over);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, this.gfx.canvas);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.useProgram(this.post);
    const Q = this.post;
    gl.uniform1i(u(Q, "pic"), 0);
    gl.uniform1i(u(Q, "over"), 1);
    gl.uniform2f(u(Q, "S"), W, H);
    gl.uniform1f(u(Q, "time"), f / 60);
    const D: Record<string, number> = { streak: 0.8, vig: 0.34, grain: 0.035 };
    for (const k of [
      "streak",
      "leak",
      "leakAt",
      "flash",
      "dark",
      "line",
      "bars",
      "vig",
      "grain",
      "split",
      "roll",
    ] as const)
      gl.uniform1f(u(Q, k), look.post[k] ?? D[k] ?? 0);
    gl.uniform3fv(u(Q, "flashC"), look.post.flashC ?? [1, 0.97, 0.92]);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.activeTexture(gl.TEXTURE0);
  }

  async run(from: number, to: number, step = 1): Promise<number> {
    const sent: Promise<unknown>[] = [];
    for (let f = from; f < to; f += step) {
      for (let k = 1; k < 8; k++) this.ahead(f + k * step);
      await this.frame(f);
      // (its bytes, not the blob: some hundreds of those fill the browser's store)
      const blob = await (
        await new Promise<Blob>((done) => this.out.toBlob((b) => done(b!), "image/jpeg", 0.98))
      ).arrayBuffer();
      sent.push(ask(`${this.s.files}/out/${f}`, { method: "POST", body: blob }));
      if (sent.length > 8) await sent.shift();
    }
    await Promise.all(sent);
    return to - from;
  }
}
