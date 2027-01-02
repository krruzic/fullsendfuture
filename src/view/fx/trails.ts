// Trails: ribbons made of segments in a ring buffer, one instanced draw per system (same idea as sprites.ts). An
// emitter (TrailHead) remembers its last point; each frame it moves, one segment from there to here is written with
// both ends' birth times, so the ribbon fades from the tail on the GPU. Ribbons face the camera (wingtip vortices,
// missile cores, boost streaks) or lie flat along a given side vector (skid marks). Dead segments collapse.
import * as THREE from "three";
import { fxAmbient, fxTime, fxSize } from "./sprites.ts";

export const enum TrailMode {
  Face = 0,
  Flat = 1,
}

export interface TrailHead {
  x: number;
  y: number;
  z: number;
  t: number;
  sx: number;
  sy: number;
  sz: number;
  u: number;
  live: boolean;
}

export const newHead = (): TrailHead => ({ x: 0, y: 0, z: 0, t: 0, sx: 1, sy: 0, sz: 0, u: 0, live: false });

const STRIDE = 24;

const VERT = /* glsl */ `
uniform float uTime;
uniform float fogNear;
uniform float fogFar;
uniform float fogDensity;
uniform vec3 fogColor;
uniform vec3 uAmbient;
attribute vec4 b0;
attribute vec4 b1;
attribute vec4 b2;
attribute vec4 b3;
attribute vec4 b4;
attribute vec4 b5;
varying vec4 vCol;
varying vec2 vQ;
varying vec2 vAt;
void main() {
  float life = b2.z;
  float kA = (uTime - b0.w) / life, kB = (uTime - b1.w) / life;
  if ((kA >= 1.0 && kB >= 1.0) || kA < -0.01) { gl_Position = vec4(0.0, 0.0, -2.0, 1.0); vCol = vec4(0.0); return; }
  float e = position.x + 0.5;
  vec3 p = mix(b0.xyz, b1.xyz, e);
  float age = uTime - mix(b0.w, b1.w, e);
  float k = clamp(age / life, 0.0, 1.0);
  float w = mix(b2.x, b2.y, e) + b2.w * age;
  vec3 side;
  if (b5.w > 0.5) side = normalize(mix(b4.xyz, b5.xyz, e));
  else {
    vec3 tng = b1.xyz - b0.xyz;
    if (dot(tng, tng) < 1e-8) tng = vec3(1.0, 0.0, 0.0);
    side = normalize(cross(tng, cameraPosition - p));
  }
  p += side * position.y * w;
  vec4 mv = viewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  float a = b3.a * (1.0 - k) * (1.0 - k);
  float add = b4.w;
  float fd = -mv.z;
  float fogF = fogDensity > 0.0 ? 1.0 - exp(-fogDensity * fogDensity * fd * fd) : smoothstep(fogNear, fogFar, fd);
  vec3 c = mix(min(b3.rgb, vec3(2.5)) * mix(uAmbient, vec3(1.0), add), fogColor * (1.0 - add), fogF);
  vCol = vec4(c * a, a * (1.0 - add));
  vQ = vec2(e, position.y * 2.0);
  vAt = p.xz;
}`;

const FRAG = /* glsl */ `
varying vec4 vCol;
varying vec2 vQ;
void main() {
  float x = abs(vQ.y);
  float m = exp(-x * x * 3.0) * (1.0 - smoothstep(0.8, 1.0, x));
  gl_FragColor = vCol * m;
}`;

const FRAG_SKID = /* glsl */ `
varying vec4 vCol;
varying vec2 vQ;
void main() {
  float x = abs(vQ.y);
  float tread = 0.75 + 0.25 * sin(vQ.y * 18.0);
  float m = (1.0 - smoothstep(0.7, 1.0, x)) * tread;
  gl_FragColor = vCol * m;
}`;

/** What wet tyres leave (Atomic's ooze): blots and gaps, thicker at the edges of the tread, no two metres alike. */
const FRAG_WET = /* glsl */ `
varying vec4 vCol;
varying vec2 vQ;
varying vec2 vAt;
void main() {
  float x = abs(vQ.y);
  vec2 p = vAt * 2.1;
  float n = 0.5 + 0.25 * sin(p.x + 1.7 * sin(p.y * 1.3)) + 0.25 * sin(p.y * 2.3 + 1.9 * sin(p.x * 1.9));
  float f = 0.5 + 0.25 * sin(p.x * 7.1 + 2.0 * sin(p.y * 5.3)) + 0.25 * sin(p.y * 8.7 + 2.0 * sin(p.x * 6.1));
  float edge = 0.78 + 0.22 * n - 0.2 * f;
  float m = (1.0 - smoothstep(edge - 0.3, edge, x)) * (0.55 + 0.45 * smoothstep(0.1, 0.7, x));
  m *= smoothstep(0.12, 0.5, n * 0.6 + f * 0.4);
  gl_FragColor = vCol * m;
}`;

const c = new THREE.Color();

export class Trails {
  readonly mesh: THREE.Mesh;
  private data: Float32Array;
  private buf: THREE.InstancedInterleavedBuffer;
  private geo: THREE.InstancedBufferGeometry;
  private head = 0;
  private dirtyFrom = -1;
  private dirtyN = 0;
  private used = 0;
  /** When the last segment written is gone (the fx clock): nothing is drawn after that. */
  private until = 0;

  constructor(
    readonly cap: number,
    order: number,
    /** Flat on the floor: rubber, or something wet. */
    skid: boolean | "wet" = false,
  ) {
    this.data = new Float32Array(cap * STRIDE);
    for (let i = 0; i < cap; i++) {
      this.data[i * STRIDE + 3] = 1e9;
      this.data[i * STRIDE + 7] = 1e9;
      this.data[i * STRIDE + 10] = 1;
    }
    this.buf = new THREE.InstancedInterleavedBuffer(this.data, STRIDE, 1).setUsage(THREE.DynamicDrawUsage);
    const base = new THREE.PlaneGeometry(1, 1);
    this.geo = new THREE.InstancedBufferGeometry();
    this.geo.index = base.index;
    this.geo.setAttribute("position", base.getAttribute("position"));
    for (let k = 0; k < 6; k++)
      this.geo.setAttribute(`b${k}`, new THREE.InterleavedBufferAttribute(this.buf, 4, k * 4));
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uAmbient: { value: fxAmbient() },
        fogColor: { value: new THREE.Color() },
        fogNear: { value: 1 },
        fogFar: { value: 2000 },
        fogDensity: { value: 0 },
      },
      vertexShader: VERT,
      fragmentShader: skid === "wet" ? FRAG_WET : skid ? FRAG_SKID : FRAG,
      transparent: true,
      depthWrite: false,
      fog: true,
      side: THREE.DoubleSide,
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      blendSrcAlpha: THREE.ZeroFactor,
      blendDstAlpha: THREE.OneFactor,
      premultipliedAlpha: true,
      polygonOffset: !!skid,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -2,
    });
    this.mesh = new THREE.Mesh(this.geo, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = order;
    this.mesh.onBeforeRender = () => {
      mat.uniforms.uTime.value = fxTime();
    };
  }

  /** Start (or restart) a head at a point without drawing. */
  start(h: TrailHead, x: number, y: number, z: number, sx = 1, sy = 0, sz = 0): void {
    h.x = x;
    h.y = y;
    h.z = z;
    h.sx = sx;
    h.sy = sy;
    h.sz = sz;
    h.t = fxTime();
    h.live = true;
  }

  /**
   * Extend head h to (x, y, z): a segment of width w0 -> w1 (m), colour (CSS, times intensity), alpha, life (s),
   * widening by `grow` m/s, additive share `add`. Flat ribbons need the side vector (unit, across the mark).
   */
  extend(
    h: TrailHead,
    x: number,
    y: number,
    z: number,
    w0: number,
    w1: number,
    color: string | THREE.Color,
    alpha: number,
    life: number,
    grow = 0,
    add = 1,
    flat = false,
    sx = 1,
    sy = 0,
    sz = 0,
    minStep = 0.05,
  ): void {
    if (!h.live) {
      this.start(h, x, y, z, sx, sy, sz);
      return;
    }
    const dx = x - h.x,
      dy = y - h.y,
      dz = z - h.z;
    const d2 = dx * dx + dy * dy + dz * dz;
    if (d2 < minStep * minStep) return;
    if (d2 > 400) {
      this.start(h, x, y, z, sx, sy, sz);
      return;
    }
    const now = fxTime();
    const i = this.head;
    this.head = (this.head + 1) % this.cap;
    if (this.dirtyFrom < 0) this.dirtyFrom = i;
    this.dirtyN++;
    if (this.used < this.cap) this.used++;
    if (typeof color === "string") c.set(color);
    else c.copy(color);
    const D = this.data,
      o = i * STRIDE;
    D[o] = h.x;
    D[o + 1] = h.y;
    D[o + 2] = h.z;
    D[o + 3] = h.t;
    D[o + 4] = x;
    D[o + 5] = y;
    D[o + 6] = z;
    D[o + 7] = now;
    D[o + 8] = w0 * fxSize;
    D[o + 9] = w1 * fxSize;
    D[o + 10] = life;
    if (now + life > this.until) this.until = now + life;
    D[o + 11] = grow * fxSize;
    D[o + 12] = c.r;
    D[o + 13] = c.g;
    D[o + 14] = c.b;
    D[o + 15] = alpha;
    D[o + 16] = h.sx;
    D[o + 17] = h.sy;
    D[o + 18] = h.sz;
    D[o + 19] = add;
    D[o + 20] = sx;
    D[o + 21] = sy;
    D[o + 22] = sz;
    D[o + 23] = flat ? 1 : 0;
    h.x = x;
    h.y = y;
    h.z = z;
    h.t = now;
    h.sx = sx;
    h.sy = sy;
    h.sz = sz;
  }

  flush(): void {
    this.geo.instanceCount = this.used;
    this.mesh.visible = this.used > 0 && fxTime() < this.until;
    if (this.dirtyN === 0) return;
    const attr = this.buf;
    attr.clearUpdateRanges();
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

  dispose(): void {
    this.geo.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}
