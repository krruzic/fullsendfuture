// GPU sprites: stateless particles in a fixed ring buffer, one instanced draw per system. Each sprite is written
// once when it spawns (start position, velocity, life, sizes, colours, tile...) and the vertex shader computes where
// it is from its age: ballistic flight with gravity and exponential drag in closed form, a floor it slides on, size
// and colour over life. No per-frame CPU work per particle and no allocations: a burst writes a few floats and the
// frame uploads only the slots that changed. Blending is premultiplied, so one draw holds additive glows (add = 1),
// alpha smoke (add = 0) and anything between (fire). Modes: billboard, streak (stretched along the screen-space
// velocity by a shutter time: sparks, tracers), plane (lies in the plane whose normal is the velocity slot: decals,
// light pools, shock rings) and puff (a billboard nudged toward the camera so it cuts less into the ground).
// Immediate systems are rewritten every frame (live projectiles). A `spray` system (wheels.ts) is the same program with
// a few things more: lumps, no light of its own on top of the tint's, fading by distance and in front of a lens.
import * as THREE from "three";
import { ATLAS_GLSL, fxAtlas } from "./atlas.ts";
import { rnd } from "../rand.ts";

export const enum Mode {
  Billboard = 0,
  Streak = 1,
  Plane = 2,
  Puff = 3,
  /** `spray` systems only: a billboard that bounces once on its floor and lies there (`shutter`: height over width). */
  Lump = 4,
}

export type R = number | readonly [number, number];

/** A sprite preset (colours are CSS strings, `i0` / `i1` are intensity multipliers for the bloom). */
export interface SpecDef {
  tile: number;
  /** Pick a random tile in [tile, tile + tiles). */
  tiles?: number;
  mode?: Mode;
  life: R;
  size: R;
  /** End size multiplier. */
  grow?: R;
  speed?: R;
  /** Cone half-angle around the burst direction (default PI: a sphere). */
  cone?: number;
  flat?: boolean;
  up?: R;
  gravity?: number;
  drag?: number;
  c0: string;
  c1?: string;
  i0?: number;
  i1?: number;
  a0?: number;
  a1?: number;
  shutter?: number;
  spin?: number;
  fadeIn?: number;
  /** 1 = additive, 0 = alpha blended. */
  add?: number;
  jitter?: number;
  /** Share of the emitter velocity passed on. */
  inherit?: number;
}

export interface Spec {
  tile: number;
  tiles: number;
  mode: number;
  life: [number, number];
  size: [number, number];
  grow: [number, number];
  speed: [number, number];
  cone: number;
  flat: boolean;
  up: [number, number];
  gravity: number;
  drag: number;
  c0: [number, number, number];
  c1: [number, number, number];
  a0: number;
  a1: number;
  shutter: number;
  spin: number;
  fadeIn: number;
  add: number;
  jitter: number;
  inherit: number;
}

const rng2 = (r: R | undefined, d: number): [number, number] =>
  r === undefined ? [d, d] : typeof r === "number" ? [r, r] : [r[0], r[1]];
const col = new THREE.Color();
const lin = (c: string, k: number): [number, number, number] => {
  col.set(c);
  return [col.r * k, col.g * k, col.b * k];
};

export function spec(d: SpecDef): Spec {
  return {
    tile: d.tile,
    tiles: d.tiles ?? 1,
    mode: d.mode ?? Mode.Billboard,
    life: rng2(d.life, 1),
    size: rng2(d.size, 1),
    grow: rng2(d.grow, 1),
    speed: rng2(d.speed, 0),
    cone: d.cone ?? Math.PI,
    flat: !!d.flat,
    up: rng2(d.up, 0),
    gravity: d.gravity ?? 0,
    drag: d.drag ?? 0,
    c0: lin(d.c0, d.i0 ?? 1),
    c1: lin(d.c1 ?? d.c0, d.i1 ?? d.i0 ?? 1),
    a0: d.a0 ?? 1,
    a1: d.a1 ?? 0,
    shutter: d.shutter ?? 0,
    spin: d.spin ?? 0,
    fadeIn: d.fadeIn ?? 0,
    add: d.add ?? 1,
    jitter: d.jitter ?? 0,
    inherit: d.inherit ?? 0,
  };
}

const hexCache = new Map<string, THREE.Color>();
/** A cached linear colour for a CSS hex (no parsing or allocation after the first call). */
export function hx(s: string): THREE.Color {
  let c = hexCache.get(s);
  if (!c) hexCache.set(s, (c = new THREE.Color(s)));
  return c;
}

const STRIDE = 28;

const VERT = /* glsl */ `
uniform float uTime;
uniform float fogNear;
uniform float fogFar;
uniform float fogDensity;
uniform vec3 fogColor;
uniform vec3 uAmbient;
#ifdef SPRAY
uniform float uFar;
uniform vec4 uGlare;
#endif
attribute vec4 a0;
attribute vec4 a1;
attribute vec4 a2;
attribute vec4 a3;
attribute vec4 a4;
attribute vec4 a5;
attribute vec4 a6;
varying vec2 vUv;
varying vec4 vCol;
varying float vTile;
varying vec2 vGround;
void main() {
  vGround = vec2(1e5, 1.0);
  float age = uTime - a0.w;
  float life = a1.w;
  float k = age / life;
  vUv = uv;
  vTile = a5.x;
  if (age < 0.0 || k >= 1.0) { gl_Position = vec4(0.0, 0.0, -2.0, 1.0); vCol = vec4(0.0); return; }
  int mode = int(a6.z + 0.5);
  vec3 p = a0.xyz;
  vec3 v = a1.xyz;
  float g = a2.z, d = a2.w, turned = age;
  #ifdef SPRAY
  if (mode == 4) {
    float t1 = (v.y + sqrt(max(v.y * v.y + 2.0 * g * max(p.y - a6.x, 0.0), 0.0))) / g;
    if (age < t1) { p += v * age; p.y -= 0.5 * g * age * age; }
    else {
      float vb = 0.3 * (g * t1 - v.y), t2 = 2.0 * vb / g, t = min(age - t1, t2);
      p.xz += v.xz * (t1 + 0.4 * t);
      p.y = a6.x + vb * t - 0.5 * g * t * t;
      turned = min(age, t1 + t2);
    }
    p.y += a2.x * 0.2;
  } else
  #endif
  if (mode != 2) {
    if (d > 1e-4) {
      float e = exp(-d * age);
      float f = (1.0 - e) / d;
      p += v * f;
      p.y -= g / d * (age - f);
      v *= e;
      v.y -= g / d * (1.0 - e);
    } else {
      p += v * age;
      p.y -= 0.5 * g * age * age;
      v.y -= g * age;
    }
    if (p.y < a6.x) { p.y = a6.x; v.y = 0.0; }
  }
  float ease = 1.0 - (1.0 - k) * (1.0 - k);
  float size = mix(a2.x, a2.y, ease);
  float rot = a5.z + a5.w * turned;
  float c = cos(rot), s = sin(rot);
  vec2 q = position.xy;
  #ifdef SPRAY
  if (mode == 4) q.y *= a5.y;
  #endif
  vec4 mv;
  float nearFade = 1.0;
  if (mode == 2) {
    vec3 n = normalize(v);
    vec3 t = normalize(cross(n, abs(n.y) < 0.95 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0)));
    vec3 b = cross(n, t);
    vec2 r = vec2(c * q.x - s * q.y, s * q.x + c * q.y) * size;
    mv = viewMatrix * vec4(p + t * r.x + b * r.y + n * 0.03, 1.0);
  } else if (mode == 1) {
    mv = viewMatrix * vec4(p, 1.0);
    vec2 vv = (viewMatrix * vec4(v, 0.0)).xy;
    float vl = length(vv);
    vec2 dir = vl > 1e-4 ? vv / vl : vec2(1.0, 0.0);
    float len = size + vl * a5.y;
    mv.xy += dir * (q.x - 0.5) * len + vec2(-dir.y, dir.x) * q.y * size;
    nearFade = smoothstep(0.3, 1.5, -mv.z);
  } else {
    mv = viewMatrix * vec4(p, 1.0);
    vec2 off = vec2(c * q.x - s * q.y, s * q.x + c * q.y) * size;
    mv.xy += off;
    // soft against the ground: fade toward where the sprite cuts the floor (the floor slot holds the ground height)
    float wy = p.y + viewMatrix[1][0] * off.x + viewMatrix[1][1] * off.y;
    vGround = vec2(wy - a6.x, size * 0.35);
    if (mode == 3) mv.z += min(size * 0.2, max(0.0, -mv.z - 0.5));
    nearFade = smoothstep(0.4, 0.4 + size * 0.8, -mv.z);
    #ifdef SPRAY
    if (mode == 4) vGround = vec2(1e5, 1.0);
    #endif
  }
  #ifdef SPRAY
  float off = -mv.z;
  if (mode >= 3) nearFade = 1.0;
  if (mode == 3)
    nearFade = smoothstep(1.2, 4.0, off) * mix(0.42, 1.0, smoothstep(5.0, 13.0, off)) * (1.0 - 0.8 * smoothstep(0.4, 1.1, size / max(off, 0.1))) * (1.0 - smoothstep(uFar * 0.65, uFar, off));
  else {
    nearFade *= smoothstep(0.8, 2.2, off) * (1.0 - smoothstep(uFar * 0.4, uFar * 0.6, off)) * (1.0 - smoothstep(0.7, 1.0, k));
    if (a6.w > 0.5) nearFade *= 0.25 + 1.5 * pow(0.5 + 0.5 * sin(a5.z * 40.0 + age * 23.0), 4.0);
  }
  if (nearFade < 0.01) { gl_Position = vec4(0.0, 0.0, -2.0, 1.0); vCol = vec4(0.0); return; }
  #endif
  gl_Position = projectionMatrix * mv;
  vec3 colr = mix(a3.rgb, a4.rgb, k);
  float alpha = mix(a3.a, a4.a, k) * nearFade;
  if (a6.y > 0.0) alpha *= smoothstep(0.0, a6.y, k);
  float add = a6.w;
  #ifdef SPRAY
  if (mode == 3) colr *= 1.0 + uGlare.w * pow(max(dot(normalize(p - cameraPosition), uGlare.xyz), 0.0), 5.0);
  #else
  colr *= mix(uAmbient, vec3(1.0), add);
  #endif
  // no sprite may blow a view out: cap its emission, and additive glows fade out close to the camera (own-car
  // effects in a chase view, a shot passing the lens)
  colr = min(colr, vec3(2.5));
  alpha *= mix(1.0, smoothstep(1.5, 5.0, -mv.z), add);
  float fd = -mv.z;
  float fogF = fogDensity > 0.0 ? 1.0 - exp(-fogDensity * fogDensity * fd * fd) : smoothstep(fogNear, fogFar, fd);
  colr = mix(colr, fogColor * (1.0 - add), fogF);
  vCol = vec4(colr * alpha, alpha * (1.0 - add));
}`;

const FRAG = /* glsl */ `
uniform sampler2D uAtlas;
varying vec2 vUv;
varying vec4 vCol;
varying float vTile;
varying vec2 vGround;
${ATLAS_GLSL}
void main() {
  vec4 t = texture2D(uAtlas, atlasUv(floor(vTile + 0.5), vUv));
  t.a *= clamp(vGround.x / vGround.y, 0.0, 1.0);
  vec4 o = vec4(vCol.rgb * t.rgb * t.a, vCol.a * t.a);
  if (o.r + o.g + o.b + o.a < 0.002) discard;
  gl_FragColor = o;
}`;

/** (what is written anew every frame is always of now) */
const liveTime = { value: 0 };
const shared = { uTime: { value: 0 }, uAmbient: { value: new THREE.Color(0.6, 0.6, 0.6) } };

/** The fx clock as a uniform, for the other systems that run on it. */
export const FX_TIME: { value: number } = shared.uTime;

/** How much light the alpha-blended sprites (smoke, dust, debris) get in this arena (additive ones are emissive). */
export function setFxAmbient(c: THREE.Color): void {
  shared.uAmbient.value.copy(c);
}

/** The fx clock shared by every sprite system (seconds; stops when the game is paused). */
export function setFxTime(t: number): void {
  shared.uTime.value = liveTime.value = t;
}
/** A view drawn some time behind (src/view/past.ts). */
export function setViewTime(t: number): void {
  shared.uTime.value = t;
}
export function fxTime(): number {
  return shared.uTime.value;
}

export interface SpriteOpts {
  cap: number;
  order: number;
  immediate?: boolean;
  /** Decals: depth-offset toward the camera so they sit on the ground without z-fighting. */
  decal?: boolean;
  /** What the wheels kick up (wheels.ts): its tints are lit already. */
  spray?: boolean;
}

const dirV = new THREE.Vector3();
const tA = new THREE.Vector3();
const tB = new THREE.Vector3();

/** The size in force: everything drawn by these systems (Sprites, Trails, Marks) is this much bigger, and flies this much
 * faster, until it is set back to 1. For a giant's or a tiny car's rounds, blasts and wheels (src/view/fx.ts). */
export let fxSize = 1;
export function setFxSize(k: number): void {
  fxSize = k;
}

export class Sprites {
  readonly mesh: THREE.Mesh;
  readonly cap: number;
  /** Scales burst counts (quality setting). */
  density = 1;
  private data: Float32Array;
  private buf: THREE.InstancedInterleavedBuffer;
  private geo: THREE.InstancedBufferGeometry;
  private head = 0;
  private dirtyFrom = -1;
  private dirtyN = 0;
  private used = 0;
  /** When the last sprite written is gone (the fx clock): nothing is drawn after that. */
  private until = 0;
  private immediate: boolean;
  private reach = { value: 105 };
  private glareAt = new THREE.Vector4(0, 1, 0, 0);

  constructor(o: SpriteOpts) {
    this.cap = o.cap;
    this.immediate = !!o.immediate;
    this.data = new Float32Array(o.cap * STRIDE);
    // start dead: born far in the future
    for (let i = 0; i < o.cap; i++) {
      this.data[i * STRIDE + 3] = 1e9;
      this.data[i * STRIDE + 7] = 1;
    }
    this.buf = new THREE.InstancedInterleavedBuffer(this.data, STRIDE, 1).setUsage(THREE.DynamicDrawUsage);
    const base = new THREE.PlaneGeometry(1, 1);
    this.geo = new THREE.InstancedBufferGeometry();
    this.geo.index = base.index;
    this.geo.setAttribute("position", base.getAttribute("position"));
    this.geo.setAttribute("uv", base.getAttribute("uv"));
    for (let k = 0; k < 7; k++)
      this.geo.setAttribute(`a${k}`, new THREE.InterleavedBufferAttribute(this.buf, 4, k * 4));
    this.geo.instanceCount = 0;
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: o.immediate ? liveTime : shared.uTime,
        uAmbient: shared.uAmbient,
        uAtlas: { value: fxAtlas() },
        fogColor: { value: new THREE.Color() },
        fogNear: { value: 1 },
        fogFar: { value: 2000 },
        fogDensity: { value: 0 },
        ...(o.spray ? { uFar: this.reach, uGlare: { value: this.glareAt } } : {}),
      },
      ...(o.spray ? { defines: { SPRAY: 1 } } : {}),
      vertexShader: VERT,
      fragmentShader: FRAG,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      fog: true,
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      blendSrcAlpha: THREE.ZeroFactor,
      blendDstAlpha: THREE.OneFactor,
      premultipliedAlpha: true,
    });
    if (o.decal) {
      mat.polygonOffset = true;
      mat.polygonOffsetFactor = -2;
      mat.polygonOffsetUnits = -4;
    }
    this.mesh = new THREE.Mesh(this.geo, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = o.order;
  }

  /** `spray`: how far off it is drawn (m). */
  set far(m: number) {
    this.reach.value = m;
  }
  /** `spray`: puffs between the eye and the light toward `dir` shine through by `k`. */
  glare(dir: THREE.Vector3 | null, k: number): void {
    if (dir) this.glareAt.set(dir.x, dir.y, dir.z, k);
    else this.glareAt.w = 0;
  }

  /** Immediate systems: start this frame's list. */
  begin(): void {
    this.head = 0;
  }

  /** A slot to write (ring: overwrites the oldest; immediate: null when full). */
  /** Sprites written since the last flush (perf overlay). */
  written = 0;

  private alloc(): number {
    this.written++;
    if (this.immediate) return this.head < this.cap ? this.head++ : -1;
    const i = this.head;
    this.head = (this.head + 1) % this.cap;
    if (this.dirtyFrom < 0) this.dirtyFrom = i;
    this.dirtyN++;
    if (this.used < this.cap) this.used++;
    return i;
  }

  /** Raw write of one sprite. Returns false when an immediate system is full. */
  put(
    px: number,
    py: number,
    pz: number,
    vx: number,
    vy: number,
    vz: number,
    life: number,
    s0: number,
    s1: number,
    sp: Spec,
    tile: number,
    rot: number,
    floor = -1e5,
    born = shared.uTime.value,
    alpha = 1,
    tint: THREE.Color | null = null,
  ): boolean {
    const i = this.alloc();
    if (i < 0) return false;
    const d = this.data;
    const o = i * STRIDE;
    d[o] = px;
    d[o + 1] = py;
    d[o + 2] = pz;
    d[o + 3] = born;
    d[o + 4] = vx;
    d[o + 5] = vy;
    d[o + 6] = vz;
    d[o + 7] = life;
    if (born + life > this.until) this.until = born + life;
    d[o + 8] = s0 * fxSize;
    d[o + 9] = s1 * fxSize;
    d[o + 10] = sp.gravity;
    d[o + 11] = sp.drag;
    const tr = tint ? tint.r : 1,
      tg = tint ? tint.g : 1,
      tb = tint ? tint.b : 1;
    d[o + 12] = sp.c0[0] * tr;
    d[o + 13] = sp.c0[1] * tg;
    d[o + 14] = sp.c0[2] * tb;
    d[o + 15] = sp.a0 * alpha;
    d[o + 16] = sp.c1[0] * tr;
    d[o + 17] = sp.c1[1] * tg;
    d[o + 18] = sp.c1[2] * tb;
    d[o + 19] = sp.a1 * alpha;
    d[o + 20] = tile;
    d[o + 21] = sp.shutter;
    d[o + 22] = rot;
    d[o + 23] = sp.spin * (rnd() * 2 - 1);
    d[o + 24] = floor;
    d[o + 25] = sp.fadeIn;
    d[o + 26] = sp.mode;
    d[o + 27] = sp.add;
    return true;
  }

  /**
   * A burst of n sprites at (x, y, z): directions in the spec's cone around (dx, dy, dz) (zero: a sphere), sizes and
   * speeds times `scale`, plus `inherit` x (ivx, ivy, ivz). `tint` multiplies the colours (team / weapon colours).
   */
  burst(
    sp: Spec,
    n: number,
    x: number,
    y: number,
    z: number,
    dx = 0,
    dy = 0,
    dz = 0,
    scale = 1,
    floor = -1e5,
    ivx = 0,
    ivy = 0,
    ivz = 0,
    tint: THREE.Color | null = null,
  ): void {
    const count = Math.round(n * this.density);
    const dl = Math.hypot(dx, dy, dz);
    const cone = dl > 1e-6 ? sp.cone : Math.PI;
    if (dl > 1e-6) {
      dirV.set(dx / dl, dy / dl, dz / dl);
      tA.set(0, 1, 0);
      if (Math.abs(dirV.y) > 0.95) tA.set(1, 0, 0);
      tA.crossVectors(tA, dirV).normalize();
      tB.crossVectors(dirV, tA);
    }
    const now = shared.uTime.value;
    const r = rnd;
    for (let k = 0; k < count; k++) {
      let ux: number, uy: number, uz: number;
      if (sp.flat) {
        const a = r() * Math.PI * 2;
        ux = Math.cos(a);
        uy = 0;
        uz = Math.sin(a);
      } else if (cone >= Math.PI - 1e-3) {
        const u = r() * 2 - 1,
          a = r() * Math.PI * 2,
          s = Math.sqrt(1 - u * u);
        ux = s * Math.cos(a);
        uy = u;
        uz = s * Math.sin(a);
      } else {
        const cz = 1 - r() * (1 - Math.cos(cone)),
          sz = Math.sqrt(Math.max(0, 1 - cz * cz)),
          a = r() * Math.PI * 2;
        const ca = Math.cos(a) * sz,
          sa = Math.sin(a) * sz;
        ux = tA.x * ca + tB.x * sa + dirV.x * cz;
        uy = tA.y * ca + tB.y * sa + dirV.y * cz;
        uz = tA.z * ca + tB.z * sa + dirV.z * cz;
      }
      const spd = (sp.speed[0] + r() * (sp.speed[1] - sp.speed[0])) * scale * fxSize;
      const up = sp.up[0] + r() * (sp.up[1] - sp.up[0]);
      const j = sp.jitter * scale * fxSize;
      const s0 = (sp.size[0] + r() * (sp.size[1] - sp.size[0])) * scale;
      const g = sp.grow[0] + r() * (sp.grow[1] - sp.grow[0]);
      const ok = this.put(
        x + (r() - 0.5) * j,
        y + (r() - 0.5) * j * 0.5,
        z + (r() - 0.5) * j,
        ux * spd + ivx * sp.inherit,
        uy * spd + up * scale * fxSize + ivy * sp.inherit,
        uz * spd + ivz * sp.inherit,
        sp.life[0] + r() * (sp.life[1] - sp.life[0]),
        s0,
        s0 * g,
        sp,
        sp.tile + (sp.tiles > 1 ? Math.floor(r() * sp.tiles) : 0),
        r() * Math.PI * 2,
        floor,
        now,
        1,
        tint,
      );
      if (!ok) return;
    }
  }

  /** A single decal / plane sprite lying on the plane with normal (nx, ny, nz). */
  plane(
    sp: Spec,
    x: number,
    y: number,
    z: number,
    nx: number,
    ny: number,
    nz: number,
    size: number,
    tint: THREE.Color | null = null,
    alpha = 1,
    rot = rnd() * Math.PI * 2,
  ): void {
    const g = sp.grow[0] + rnd() * (sp.grow[1] - sp.grow[0]);
    const life = sp.life[0] + rnd() * (sp.life[1] - sp.life[0]);
    this.put(x, y, z, nx, ny, nz, life, size, size * g, sp, sp.tile, rot, -1e5, shared.uTime.value, alpha, tint);
  }

  /** Upload what changed this frame. */
  flush(): void {
    this.written = 0;
    const attr = this.buf;
    if (this.immediate) {
      this.geo.instanceCount = this.head;
      this.mesh.visible = this.head > 0;
      if (this.head > 0) {
        attr.clearUpdateRanges();
        attr.addUpdateRange(0, this.head * STRIDE);
        attr.needsUpdate = true;
      }
      return;
    }
    this.geo.instanceCount = this.used;
    // (the fx clock can stand still or start over with a new match, never run back within one)
    this.mesh.visible = this.used > 0 && shared.uTime.value < this.until;
    if (this.dirtyN === 0) return;
    // (three.js clears them once they are on the GPU: a clip steps many times between two pictures)
    if (attr.updateRanges.length > 60) this.dirtyN = this.cap;
    if (this.dirtyN >= this.cap) attr.clearUpdateRanges();
    if (this.dirtyN >= this.cap) attr.addUpdateRange(0, this.cap * STRIDE);
    else {
      const end = this.dirtyFrom + this.dirtyN;
      if (end <= this.cap) attr.addUpdateRange(this.dirtyFrom * STRIDE, this.dirtyN * STRIDE);
      else {
        attr.addUpdateRange(this.dirtyFrom * STRIDE, (this.cap - this.dirtyFrom) * STRIDE);
        attr.addUpdateRange(0, (end - this.cap) * STRIDE);
      }
    }
    attr.needsUpdate = true;
    this.dirtyFrom = -1;
    this.dirtyN = 0;
  }

  /** Kill everything (new match). */
  clear(): void {
    for (let i = 0; i < this.cap; i++) this.data[i * STRIDE + 3] = 1e9;
    this.dirtyFrom = 0;
    this.dirtyN = this.cap;
  }

  dispose(): void {
    this.geo.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}

/** The shared ambient colour object (trails use it too). */
export function fxAmbient(): THREE.Color {
  return shared.uAmbient.value;
}
