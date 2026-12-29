// The camera crew, in the page (tools/trailer/shoot.ts loads it): stages a shot from shots.ts in the running game and
// films it. The battle is stepped in small pieces (SUBS a frame, each a share of the shot's own speed, so slow motion is
// really simulated), several of them are rendered and averaged in linear light (motion blur; with `lens`, the camera moves
// over an aperture too: depth of field), and the frames are posted to shoot.ts as JPEGs with a log of what happened when.
import * as THREE from "three";
import type { Shot } from "./shots.ts";

/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;
const rb = (window as Any).rb;
const RAD = Math.PI / 180;
const IDLE = { steer: 0, throttle: 0, brake: 0, pitch: 0, handbrake: false, wings: false, fire: false, drop: false };

export type P3 = [number, number, number];
export interface Cam {
  pos: P3 | THREE.Vector3;
  look: P3 | THREE.Vector3;
  fov: number;
  roll?: number;
  /** Metres to what is sharp (default: the look point), with Shot.lens. */
  focus?: number;
}
/** A straight frame of reference: s metres along, `off` to the left, `up`. */
export interface Lane {
  x: number;
  y: number;
  z: number;
  yaw: number;
}

export class Ctx {
  /** Seconds of film, seconds of battle since the shot began, film seconds a rendered step. */
  t = 0;
  T = 0;
  dt = 1 / 60;
  mem: Record<string, Any> = {};
  constructor(readonly shot: Shot) {}
  get w(): Any {
    return rb.world;
  }
  get rb(): Any {
    return rb;
  }
  car(i: number): Any {
    return rb.world.cars[i];
  }
  at(i: number): THREE.Vector3 {
    // (a wreck is the view's: the battle leaves its body where it died)
    const w = this.car(i).alive ? null : rb.carViews.views[i]?.root.position;
    const p = w ?? this.car(i).body.pos;
    return new THREE.Vector3(p.x, p.y, p.z);
  }
  yaw(i: number): number {
    const q = this.car(i).body.q;
    return Math.atan2(2 * (q.x * q.z + q.w * q.y), 1 - 2 * (q.x * q.x + q.y * q.y));
  }
  speed(i: number): number {
    const v = this.car(i).body.vel;
    return Math.hypot(v.x, v.y, v.z);
  }
  /** A point beside a car: left, up, ahead (level, by its heading; `a`: a heading in degrees instead). */
  by(i: number, left: number, up: number, ahead: number, a?: number): THREE.Vector3 {
    const y = a === undefined ? this.yaw(i) : a * RAD;
    const p = this.at(i);
    return new THREE.Vector3(
      p.x + Math.sin(y) * ahead + Math.cos(y) * left,
      p.y + up,
      p.z + Math.cos(y) * ahead - Math.sin(y) * left,
    );
  }
  /** Round a car: degrees from its nose, metres out, metres up. */
  round(i: number, deg: number, r: number, up: number): THREE.Vector3 {
    const y = this.yaw(i) + deg * RAD;
    const p = this.at(i);
    return new THREE.Vector3(p.x + Math.sin(y) * r, p.y + up, p.z + Math.cos(y) * r);
  }
  on(l: Lane, s: number, off = 0, up = 0): THREE.Vector3 {
    const a = l.yaw * RAD;
    return new THREE.Vector3(
      l.x + Math.sin(a) * s + Math.cos(a) * off,
      l.y + up,
      l.z + Math.cos(a) * s - Math.sin(a) * off,
    );
  }
  /** Puts a car down (on a lane), rolling at v; `turn` degrees off the lane. */
  put(i: number, l: Lane, s: number, off: number, v = 0, turn = 0, up = 0.9): void {
    const c = this.car(i),
      b = c.body,
      a = (l.yaw + turn) * RAD,
      p = this.on(l, s, off, up);
    b.pos = { x: p.x, y: p.y, z: p.z };
    b.vel = { x: Math.sin(a) * v, y: 0, z: Math.cos(a) * v };
    b.q = { x: 0, y: Math.sin(a / 2), z: 0, w: Math.cos(a / 2) };
    b.w = { x: 0, y: 0, z: 0 };
    b.steer = 0;
    b.knockT = 0;
    b.wingsOpen = 0;
    b.boostT = 0;
    b.airTime = 0;
    for (const w of b.wheels) w.lost = false;
    c.hp = 1e5;
    c.safeUntil = 0;
    c.shieldUntil = c.invisUntil = 0;
    c.nextFire = 0;
    rb.override[i] = { ...IDLE };
  }
  /** Out of the picture, asleep: where, `park` says once everybody else is in place. */
  private asleep: number[] = [];
  away(...ids: number[]): void {
    this.asleep = ids;
  }
  /** The sleepers, on the spawns farthest from the first car. */
  park(): void {
    const at = this.at(0);
    const far = this.w.spec.arena.spawns
      .map((x: Any) => x.p as P3)
      .sort((a: P3, b: P3) => Math.hypot(b[0] - at.x, b[2] - at.z) - Math.hypot(a[0] - at.x, a[2] - at.z));
    this.asleep.forEach((i, k) => {
      this.put(i, { x: far[k][0], y: far[k][1] - 1.2, z: far[k][2], yaw: 0 }, 0, 0);
      // (the brake would back it away)
      rb.override[i] = { ...IDLE, handbrake: true };
    });
  }
  arm(i: number, weapon: string, ammo = 99): void {
    const c = this.car(i);
    c.weapon = weapon;
    c.ammo = ammo;
    c.nextFire = 0;
  }
  /** Drives a car along a lane at `off`, holding a speed. */
  hold(i: number, l: Lane, off: number, v: number, more: object = {}): void {
    const p = this.at(i),
      a = l.yaw * RAD;
    const e = (p.x - l.x) * Math.cos(a) - (p.z - l.z) * Math.sin(a) - off;
    this.aim(i, l.yaw - Math.max(-25, Math.min(25, e * 5)), v, more);
  }
  /** Drives a car on a heading (degrees). */
  aim(i: number, deg: number, v: number, more: object = {}): void {
    let e = deg * RAD - this.yaw(i);
    e = Math.atan2(Math.sin(e), Math.cos(e));
    const s = this.speed(i);
    rb.override[i] = {
      ...IDLE,
      steer: Math.max(-1, Math.min(1, -e * 2.4)),
      throttle: s < v ? 1 : 0,
      brake: s > v + 6 ? 0.6 : 0,
      ...more,
    };
  }
  cmd(i: number, more: object): void {
    rb.override[i] = { ...IDLE, ...more };
  }
  /** Over a ramp with the wings out (they level it by themselves). */
  fly(i: number, more: object = {}): void {
    const b = this.car(i).body;
    const m = (this.mem[`air${i}`] ??= { t: -1 });
    if (m.t === -1 && b.airTime > 0.1) m.t = this.T;
    const up = m.t !== -1;
    this.cmd(i, { throttle: 1, wings: up && this.T - m.t > 0.2, ...more });
  }
  /** Held about 7 m up Atomic's bank, whatever the size of the steps. */
  bank(i: number, h = 5, v = 36): void {
    const { pos: p, vel: V, q } = this.car(i).body;
    const s = Math.hypot(V.x, V.y, V.z);
    const lx = 1 - 2 * (q.y * q.y + q.z * q.z),
      lz = 2 * (q.x * q.z - q.w * q.y),
      ly = 2 * (q.x * q.y + q.w * q.z);
    const out = (lx * p.x + lz * p.z) / Math.hypot(p.x, p.z) + ly;
    const climb = V.y / Math.max(5, s),
      nose = 2 * (q.y * q.z - q.w * q.x);
    const e = Math.max(-0.3, Math.min(0.3, (h - p.y) * 0.06)) - climb;
    const steer = -Math.sign(out) * (e - 0.4 * (nose - climb)) * 2;
    this.cmd(i, { throttle: s < v ? 1 : 0, steer: Math.max(-1, Math.min(1, steer)) });
  }
  /** Follows a moving target softly (rate per second of film). */
  damp(key: string, to: THREE.Vector3, rate: number): THREE.Vector3 {
    const v = (this.mem[key] ??= to.clone()) as THREE.Vector3;
    v.lerp(to, 1 - Math.exp(-rate * this.dt));
    return v.clone();
  }
  ease(a: number, b: number, t = this.t): number {
    const x = Math.max(0, Math.min(1, (t - a) / (b - a)));
    return x * x * (3 - 2 * x);
  }
  mix(a: P3, b: P3, k: number): P3 {
    return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
  }
  /** A pyrotechnic of the game's own, with nobody in it. */
  boom(p: THREE.Vector3, kind = "rocket", radius = 7): void {
    const e = { type: "explode", pos: { x: p.x, y: p.y, z: p.z }, radius, kind };
    rb.show([e]);
    log.push({ ...e, f: frame });
  }
  /** Wrecks a car from the script, with all that the battle's own wrecks set off (its step clears what came before it). */
  kill(i: number, by: number, weapon: string): void {
    const w = this.w;
    if (!w.cars[i].alive) return;
    w.events = [];
    w.kill(w.cars[i], by, weapon);
    const ev = w.events;
    w.events = [];
    rb.show(ev);
    rb.onEvents?.(w, ev);
  }
  once(key: string, when: boolean, f: () => void): void {
    if (when && !this.mem[key]) {
      this.mem[key] = true;
      f();
    }
  }
  /** The newest round a car has in the air. */
  round1(owner: number): Any {
    const s = this.w.shots.filter((x: Any) => x.owner === owner);
    return s[s.length - 1] ?? null;
  }
  seed(n: number): number {
    const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
    return x - Math.floor(x);
  }
}

// ── the clock: nothing moves but by step()
let clock = performance.now();
let frame = 0;
let log: Any[] = [];
let drive: Any[] = [];

function step(h: number, c: Ctx | null, camera: boolean): void {
  const w = rb.world;
  w.mods.base.gameSpeed = h * 60;
  w.mods.r.gameSpeed = h * 60;
  c?.shot.drive?.(c);
  rb.tick();
  if (c) c.T += h;
  clock += h * 1000;
  if (!camera) return;
  const v = rb.views(h);
  rb.fx.update(h, w.time, v[0]?.cam);
  rb.ooze?.update(h, w.time, rb.renderer.unit, rb.day, rb.fx.spray.density);
  for (let i = 0; i < 4; i++) rb.hud.hurt[i] = Math.max(0, rb.hud.hurt[i] - h * 1.6);
}

// ── frames averaged in linear light on a canvas of their own
class Film {
  readonly out = document.createElement("canvas");
  private gl: WebGL2RenderingContext;
  private src: WebGLTexture;
  private sum: WebGLTexture;
  private fb: WebGLFramebuffer;
  private add: WebGLProgram;
  private dev: WebGLProgram;
  private paper = document.createElement("canvas");
  private g: CanvasRenderingContext2D;
  constructor(
    readonly w: number,
    readonly h: number,
  ) {
    this.out.width = this.paper.width = w;
    this.out.height = this.paper.height = h;
    this.g = this.paper.getContext("2d")!;
    const gl = (this.gl = this.out.getContext("webgl2", {
      preserveDrawingBuffer: true,
      alpha: false,
      antialias: false,
    })!);
    gl.getExtension("EXT_color_buffer_float");
    gl.getExtension("EXT_float_blend");
    const tex = (int: number, type: number) => {
      const t = gl.createTexture()!;
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texImage2D(gl.TEXTURE_2D, 0, int, w, h, 0, gl.RGBA, type, null);
      for (const [k, v] of [
        [gl.TEXTURE_MIN_FILTER, gl.LINEAR],
        [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
        [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
        [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
      ])
        gl.texParameteri(gl.TEXTURE_2D, k, v);
      return t;
    };
    this.src = tex(gl.RGBA8, gl.UNSIGNED_BYTE);
    this.sum = tex(gl.RGBA16F, gl.HALF_FLOAT);
    this.fb = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.sum, 0);
    const prog = (frag: string) => {
      const p = gl.createProgram()!;
      for (const [k, s] of [
        [
          gl.VERTEX_SHADER,
          "#version 300 es\nout vec2 v; void main(){ v = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2.0; gl_Position = vec4(v * 2.0 - 1.0, 0, 1); }",
        ],
        [
          gl.FRAGMENT_SHADER,
          `#version 300 es\nprecision highp float; in vec2 v; out vec4 o; uniform sampler2D t; uniform float k; ${frag}`,
        ],
      ] as const) {
        const x = gl.createShader(k)!;
        gl.shaderSource(x, s);
        gl.compileShader(x);
        gl.attachShader(p, x);
      }
      gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) ?? "link");
      return p;
    };
    // (what is nearly white counts for more than white: lamps leave streaks and discs instead of grey smears)
    this.add = prog(`void main(){ vec3 c = pow(texture(t, v).rgb, vec3(2.2)); float l = max(c.r, max(c.g, c.b));
      o = vec4(c * (1.0 + 2.5 * smoothstep(0.75, 1.0, l)) * k, 1.0); }`);
    this.dev = prog(`void main(){ vec3 c = texture(t, vec2(v.x, v.y)).rgb; float l = max(c.r, max(c.g, c.b));
      float m = l > 0.75 ? 0.75 + 0.25 * (1.0 - exp(-(l - 0.75) * 1.6)) : l; o = vec4(pow(c * (m / max(l, 1e-4)), vec3(1.0 / 2.2)), 1.0); }`);
    gl.bindVertexArray(gl.createVertexArray());
  }
  clear(): void {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fb);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
  }
  take(from: HTMLCanvasElement, share: number): void {
    const gl = this.gl;
    gl.viewport(0, 0, this.w, this.h);
    gl.bindTexture(gl.TEXTURE_2D, this.src);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, from);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fb);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.useProgram(this.add);
    gl.uniform1f(gl.getUniformLocation(this.add, "k"), share);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.disable(gl.BLEND);
  }
  develop(over: HTMLCanvasElement[]): Promise<Blob> {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.bindTexture(gl.TEXTURE_2D, this.sum);
    gl.useProgram(this.dev);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    this.g.drawImage(this.out, 0, 0);
    for (const c of over) this.g.drawImage(c, 0, 0, this.w, this.h);
    return new Promise((done) => this.paper.toBlob((b) => done(b!), "image/jpeg", 0.95));
  }
}

export interface Order {
  id: string;
  post: string;
  /** The shot list it is in (a cut's own shots.ts). */
  list: string;
  /** Only every n-th frame, one sample each: a look at the shot. */
  peek?: number;
}

export async function shootShot(o: Order): Promise<{ frames: number; log: number }> {
  const { SHOTS } = (await import(/* @vite-ignore */ o.list)) as { SHOTS: Record<string, Shot> };
  const shot = SHOTS[o.id];
  if (!shot) throw new Error(`no shot ${o.id}`);
  const raf = window.requestAnimationFrame;
  // (the page's own frames stop here; its clock is ours)
  window.requestAnimationFrame = () => 0;
  performance.now = () => clock;
  rb.clip = true;
  const say = rb.onEvents;
  const subs = shot.subs ?? 5,
    N = Math.ceil(subs * 1.6);
  const ctx = new Ctx(shot);
  // a battle found by what happens in it: played once to look, again to film
  let skip = shot.skip ?? 0.5;
  if (shot.find) {
    rb.newMatch();
    await rb.arenaLoaded;
    const seen: Any[] = [];
    rb.onEvents = (w: Any, ev: Any[]) => ev.forEach((e) => seen.push({ ...e, t: w.time }));
    const states: Any[] = [];
    while (rb.world.time < shot.find.until) {
      step(1 / 60 / N, null, false);
      if (rb.world.tick % (N * 6) === 0)
        states.push({
          t: rb.world.time,
          cars: rb.world.cars.map((c: Any) => ({
            p: { ...c.body.pos },
            v: Math.hypot(c.body.vel.x, c.body.vel.z),
            alive: c.alive,
          })),
        });
    }
    let best = -1e9;
    for (let t = shot.find.from; t < shot.find.until - shot.secs; t += 0.25) {
      const s = shot.find.score(
        seen.filter((e) => e.t >= t && e.t < t + shot.secs).map((e) => ({ ...e, t: e.t - t })),
        states.filter((x) => x.t >= t && x.t < t + shot.secs),
      );
      if (s > best) [best, skip] = [s, t];
    }
    ctx.mem.found = { at: skip, score: best };
  }
  rb.newMatch();
  await rb.arenaLoaded;
  const w = rb.world;
  if (!shot.pickups) for (const p of [...w.pickups, ...w.powers]) p.readyAt = 1e9;
  rb.hud.canvas.style.display = shot.hud ? "" : "none";
  rb.renderer.setBrightness(shot.bright ?? 0.35);
  log = [];
  drive = [];
  frame = -1;
  const hour = (t: number) => {
    if (rb.day && shot.hour !== undefined) {
      const h = typeof shot.hour === "number" ? shot.hour : shot.hour(t);
      if (rb.day.hold !== h) {
        rb.day.hold = h;
        if (typeof shot.hour !== "number") {
          rb.day.last = -1e9;
          rb.renderer.gfx.screen.without(() => {
            rb.renderer.once.begin();
            rb.renderer.probeCam?.step();
          });
        }
      }
    }
  };
  hour(0);
  const cam = new THREE.PerspectiveCamera(40, 16 / 9, shot.near ?? 0.2, 2400);
  let sample = 0;
  if (shot.cam)
    rb.camera = () => {
      const c = shot.cam!(ctx);
      const V = (p: P3 | THREE.Vector3) => (Array.isArray(p) ? new THREE.Vector3(...p) : p.clone());
      const pos = V(c.pos),
        look = V(c.look);
      cam.aspect = innerWidth / innerHeight;
      // (upright, a wider lens: the width a car needs is what runs out)
      cam.fov = cam.aspect < 1 ? (2 * Math.atan(Math.tan((c.fov * RAD) / 2) * (shot.tall ?? 1.15))) / RAD : c.fov;
      cam.position.copy(pos);
      cam.up.set(0, 1, 0);
      cam.lookAt(look);
      if (shot.lens && sample >= 0) {
        // over the aperture, turned to keep the plane of focus still
        const f = c.focus ?? pos.distanceTo(look);
        const at = pos.clone().add(new THREE.Vector3(0, 0, -f).applyQuaternion(cam.quaternion));
        const a = sample * 2.39996,
          r = shot.lens * Math.sqrt((sample + 0.5) / subs);
        cam.position.add(new THREE.Vector3(Math.cos(a) * r, Math.sin(a) * r, 0).applyQuaternion(cam.quaternion));
        cam.lookAt(at);
      }
      if (c.roll) cam.rotateZ(c.roll * RAD);
      cam.updateProjectionMatrix();
      cam.updateMatrixWorld();
      return [{ cam, rect: { x: 0, y: 0, w: rb.renderer.width, h: rb.renderer.height }, car: shot.viewer ?? 0 }];
    };
  const draw = () => rb.frame();
  // up to the shot (nobody but the CPUs)
  while (w.time < skip) step(1 / 60 / N, null, w.time > skip - 1.5);
  ctx.dt = 1 / 60 / N;
  shot.setup?.(ctx);
  ctx.park();
  // it is already going when the film starts
  const pre = shot.pre ?? 0.4;
  for (let k = 0; k < Math.round(pre * 60); k++) {
    for (let n = 0; n < N; n++) step(1 / 60 / N, ctx, true);
    if (k > pre * 60 - 14) draw();
  }
  for (let k = 0; k < 10; k++) draw();
  for (const k in ctx.mem) if (k.startsWith("air") && ctx.mem[k].t !== -1) ctx.mem[k].t -= ctx.T;
  ctx.T = 0;
  rb.onEvents = (W: Any, ev: Any[]) => {
    say?.(W, ev);
    for (const e of ev) {
      const p = e.pos ?? (W.cars[e.car ?? e.victim ?? 0]?.body.pos as Any);
      const v = p ? new THREE.Vector3(p.x, p.y, p.z) : null;
      const d = v ? v.distanceTo((shot.cam ? cam : rb.cams[0].cam).position) : 0;
      const x = v ? v.project(shot.cam ? cam : rb.cams[0].cam).x : 0;
      log.push({
        ...e,
        dir: undefined,
        normal: undefined,
        f: frame,
        d: +d.toFixed(1),
        pan: +Math.max(-1, Math.min(1, x)).toFixed(2),
      });
    }
  };
  const cv = rb.renderer.gl.domElement as HTMLCanvasElement;
  const film = new Film(cv.width, cv.height);
  const total = Math.round(shot.secs * 60);
  const sent: Promise<unknown>[] = [];
  let made = 0;
  for (frame = 0; frame < total; frame++) {
    ctx.t = frame / 60;
    hour(ctx.t);
    const rate = shot.rate ? shot.rate(ctx.t) : 1;
    const h = rate / 60 / N;
    const show = !o.peek || frame % o.peek === 0;
    film.clear();
    for (let n = 0; n < N; n++) {
      ctx.t = (frame + n / N) / 60;
      sample = o.peek ? -1 : n;
      step(h, ctx, true);
      if (show && (o.peek ? n === 0 : n < subs)) {
        draw();
        film.take(cv, o.peek ? 1 : 1 / subs);
      }
    }
    const f = shot.follow ?? 0;
    const b = w.cars[f].body;
    drive.push([
      +Math.hypot(b.vel.x, b.vel.y, b.vel.z).toFixed(2),
      rb.override[f]?.throttle ?? 1,
      b.gear,
      b.airTime > 0.1 ? 1 : 0,
      +rate.toFixed(3),
      w.cars[f].alive ? 1 : 0,
    ]);
    if (!show) continue;
    const blob = await film.develop(
      shot.hud ? [...rb.hud.canvas.querySelectorAll("canvas")].filter((c: Any) => c.style.display !== "none") : [],
    );
    sent.push(fetch(`${o.post}/${o.id}/${String(made++).padStart(4, "0")}.jpg`, { method: "POST", body: blob }));
    if (sent.length > 6) await sent.shift();
  }
  await Promise.all(sent);
  const keep = new Set([
    "fire",
    "hit",
    "kill",
    "explode",
    "impact",
    "bounce",
    "crash",
    "land",
    "wings",
    "wingboost",
    "sonic",
    "boost",
    "mine",
    "wheelOff",
    "respawn",
    "rule",
    "scrape",
    "pickup",
  ]);
  await fetch(`${o.post}/${o.id}/log.json`, {
    method: "POST",
    body: JSON.stringify({
      id: o.id,
      frames: total,
      car: w.cars[shot.follow ?? 0].model,
      found: ctx.mem.found,
      drive,
      events: log.filter((e) => keep.has(e.type)),
    }),
  });
  window.requestAnimationFrame = raf;
  return { frames: made, log: log.length };
}
