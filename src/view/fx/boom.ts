// Car explosions (docs/decisions.md "Car explosions"): what goes up on top of fx.ts's blast sprites and the flying
// wreck when a car dies. A rolling fireball of soft billboards whose density and heat come from a tileable noise
// texture scrolled and warped through their life (white-yellow core cooling through orange and deep red into
// black smoke, rising and swelling), the fireball's smoke, a thick black column that keeps coming off the hulk for
// a few seconds and drifts, embers arcing out under gravity, a dust ring thrown along the ground, and flames with
// smoke streaming off the wheels, the roof weapon and the hulk while they fly. Sized by what killed the car (a
// plasma / rocket kill is bigger, a roof crash smaller, a stuck self-wreck mostly smoke); fire is never team
// coloured. Lighter on phones (coarse pointer, or ?fxlite). Reads the world and the car views, never writes them.
import * as THREE from "three";
import type { GameEvent, World } from "../../sim/world.ts";
import type { CarViews } from "../cars.ts";
import { Tile } from "./atlas.ts";
import { FX } from "./presets.ts";
import { Mode, fxAmbient, hx, spec, type Sprites } from "./sprites.ts";
import { rnd } from "../rand.ts";

/** Fireball size by what killed the car (forced cause first): 1 = a gatling kill. */
const CAUSE: Record<string, number> = {
  plasma: 1.35,
  rocket: 1.35,
  missile: 1.25,
  grenade: 1.25,
  mine: 1.3,
  bomb: 1.45,
  meteor: 1.45,
  crash: 0.8,
  lava: 1.1,
};

const STRIDE = 16;

const VERT = /* glsl */ `
uniform float uTime;
uniform vec3 uWind;
uniform float fogNear;
uniform float fogFar;
uniform float fogDensity;
attribute vec4 a0;
attribute vec4 a1;
attribute vec4 a2;
attribute vec4 a3;
varying vec2 vUv;
varying float vK;
varying float vHeat;
varying vec2 vSeed;
varying float vAlpha;
varying float vFog;
void main() {
  float age = uTime - a0.w;
  float life = a1.w;
  float k = age / life;
  vUv = uv;
  if (age < 0.0 || k >= 1.0) { gl_Position = vec4(0.0, 0.0, -2.0, 1.0); vAlpha = 0.0; return; }
  vec3 p = a0.xyz;
  float d = a3.y;
  float e = exp(-d * age);
  p += a1.xyz * (1.0 - e) / d;
  // buoyant: the rise builds up and levels off; smoke drifts on the wind
  p.y += a3.x * age * age / (1.0 + age * 0.9);
  p += uWind * age * (1.0 - a2.w * 0.7);
  float ease = 1.0 - pow(1.0 - k, 2.6);
  float size = mix(a2.x, a2.y, ease);
  p.y = max(p.y, a3.z + size * 0.32);
  float rot = a2.z * 6.2831 + age * (a2.z - 0.5) * 0.6;
  float c = cos(rot), s = sin(rot);
  vec2 q = (uv - 0.5) * size;
  vec4 mv = viewMatrix * vec4(p, 1.0);
  mv.xy += vec2(c * q.x - s * q.y, s * q.x + c * q.y);
  gl_Position = projectionMatrix * mv;
  vK = k;
  vHeat = a2.w;
  vSeed = vec2(a2.z, fract(a2.z * 7.13));
  // fade in fast, out over the last 40%; thin out where it fills the camera
  float near = smoothstep(0.6, 0.6 + size * 0.9, -mv.z);
  vAlpha = smoothstep(0.0, 0.05, k) * (1.0 - smoothstep(0.6, 1.0, k)) * near * a3.w;
  float fd = -mv.z;
  vFog = fogDensity > 0.0 ? 1.0 - exp(-fogDensity * fogDensity * fd * fd) : smoothstep(fogNear, fogFar, fd);
}`;

const FRAG = /* glsl */ `
uniform sampler2D uNoise;
uniform vec3 uAmbient;
uniform vec3 fogColor;
varying vec2 vUv;
varying float vK;
varying float vHeat;
varying vec2 vSeed;
varying float vAlpha;
varying float vFog;
vec3 ramp(float h) {
  vec3 c = mix(vec3(0.12, 0.02, 0.008), vec3(0.75, 0.13, 0.02), smoothstep(0.0, 0.3, h));
  c = mix(c, vec3(1.5, 0.48, 0.06), smoothstep(0.3, 0.6, h));
  c = mix(c, vec3(1.85, 1.1, 0.3), smoothstep(0.6, 0.88, h));
  return mix(c, vec3(1.9, 1.45, 0.75), smoothstep(0.9, 1.0, h));
}
void main() {
  if (vAlpha < 0.003) discard;
  vec2 q = vUv * 2.0 - 1.0;
  float r = length(q);
  // billowing: two scrolled noise samples, the second warped by the first, the edge eaten more as it ages
  vec2 nuv = vUv * 0.6 + vSeed;
  vec4 n1 = texture2D(uNoise, nuv + vec2(0.0, -vK * 0.45));
  vec4 n2 = texture2D(uNoise, nuv * 2.3 + (n1.xy - 0.5) * 0.5 + vec2(vK * 0.25, -vK * 0.7));
  float n = n1.z * 0.55 + n2.w * 0.45;
  float edge = r + (0.5 - n) * (0.75 + 0.6 * vK);
  float dens = smoothstep(0.98, 0.5, edge) * (0.75 + 0.45 * n2.y);
  if (dens < 0.004) discard;
  // heat: a hot core early, cooling outward and with age, broken into tongues by the noise
  float heat = vHeat * clamp((1.25 - edge * 1.2) * (1.0 - vK * 1.35) * (0.4 + 1.2 * n2.x * n1.w) * 2.0, 0.0, 1.0);
  vec3 fire = ramp(heat);
  // smoke: dark, lit from above by the arena, an ember glow underneath while the fire is young
  vec3 smoke = mix(vec3(0.045, 0.04, 0.036), vec3(0.15, 0.13, 0.115), n) * uAmbient * (0.55 + 0.7 * vUv.y);
  smoke += vec3(0.5, 0.13, 0.02) * vHeat * (1.0 - vK) * (1.0 - vK) * (1.0 - vUv.y) * 0.3;
  float hot = smoothstep(0.04, 0.3, heat);
  vec3 rgb = mix(smoke, fire, hot);
  float a = dens * vAlpha;
  rgb = mix(rgb, fogColor * (1.0 - hot), vFog);
  // premultiplied: hot fire adds light, smoke covers
  gl_FragColor = vec4(rgb * a, a * (1.0 - hot * 0.75));
}`;

/** A tileable 128 px RGBA value-noise fBm (four independent channels), made once. */
let noiseTex: THREE.DataTexture | null = null;
function noise(): THREE.DataTexture {
  if (noiseTex) return noiseTex;
  const N = 128;
  const data = new Uint8Array(N * N * 4);
  let s = 1234567;
  const rnd = () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296;
  for (let ch = 0; ch < 4; ch++) {
    const oct = [4, 8, 16, 32].map((cells) => ({ cells, g: Float32Array.from({ length: cells * cells }, rnd) }));
    for (let y = 0; y < N; y++)
      for (let x = 0; x < N; x++) {
        let v = 0,
          a = 0.5,
          t = 0;
        for (const o of oct) {
          const fx = (x / N) * o.cells,
            fy = (y / N) * o.cells;
          const x0 = Math.floor(fx),
            y0 = Math.floor(fy);
          const tx = fx - x0,
            ty = fy - y0;
          const sx = tx * tx * (3 - 2 * tx),
            sy = ty * ty * (3 - 2 * ty);
          const at = (i: number, j: number) => o.g[(j % o.cells) * o.cells + (i % o.cells)];
          const top = at(x0, y0) + (at(x0 + 1, y0) - at(x0, y0)) * sx;
          const bot = at(x0, y0 + 1) + (at(x0 + 1, y0 + 1) - at(x0, y0 + 1)) * sx;
          v += (top + (bot - top) * sy) * a;
          t += a;
          a *= 0.5;
        }
        data[(y * N + x) * 4 + ch] = Math.round((v / t) * 255);
      }
  }
  noiseTex = new THREE.DataTexture(data, N, N, THREE.RGBAFormat);
  noiseTex.wrapS = noiseTex.wrapT = THREE.RepeatWrapping;
  noiseTex.magFilter = THREE.LinearFilter;
  noiseTex.minFilter = THREE.LinearMipmapLinearFilter;
  noiseTex.generateMipmaps = true;
  noiseTex.needsUpdate = true;
  return noiseTex;
}

/** The fireball / smoke billboards: a ring buffer like the sprite systems, positions computed on the GPU from age. */
class Balls {
  readonly mesh: THREE.Mesh;
  readonly uTime = { value: 0 };
  private data: Float32Array;
  private buf: THREE.InstancedInterleavedBuffer;
  private geo: THREE.InstancedBufferGeometry;
  private head = 0;
  private used = 0;
  private from = -1;
  private n = 0;

  constructor(readonly cap: number) {
    this.data = new Float32Array(cap * STRIDE);
    for (let i = 0; i < cap; i++) {
      this.data[i * STRIDE + 3] = 1e9;
      this.data[i * STRIDE + 7] = 1;
    }
    this.buf = new THREE.InstancedInterleavedBuffer(this.data, STRIDE, 1).setUsage(THREE.DynamicDrawUsage);
    const base = new THREE.PlaneGeometry(1, 1);
    this.geo = new THREE.InstancedBufferGeometry();
    this.geo.index = base.index;
    this.geo.setAttribute("position", base.getAttribute("position"));
    this.geo.setAttribute("uv", base.getAttribute("uv"));
    for (let k = 0; k < 4; k++)
      this.geo.setAttribute(`a${k}`, new THREE.InterleavedBufferAttribute(this.buf, 4, k * 4));
    this.geo.instanceCount = 0;
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: this.uTime,
        uWind: { value: new THREE.Vector3(0.9, 0, 0.5) },
        uNoise: { value: noise() },
        uAmbient: { value: fxAmbient() },
        fogColor: { value: new THREE.Color() },
        fogNear: { value: 1 },
        fogFar: { value: 2000 },
        fogDensity: { value: 0 },
      },
      vertexShader: VERT,
      fragmentShader: FRAG,
      transparent: true,
      depthWrite: false,
      fog: true,
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      blendSrcAlpha: THREE.ZeroFactor,
      blendDstAlpha: THREE.OneFactor,
      premultipliedAlpha: true,
    });
    this.mesh = new THREE.Mesh(this.geo, mat);
    this.mesh.frustumCulled = false;
    // over the smoke sprites, under the additive glows
    this.mesh.renderOrder = 4;
  }

  /** One billboard: start, velocity (drag d), born, life, start / end size, heat (1 fire .. 0 smoke), rise, alpha. */
  put(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    born: number,
    life: number,
    s0: number,
    s1: number,
    heat: number,
    rise: number,
    drag: number,
    floor: number,
    alpha: number,
  ): void {
    const i = this.head;
    this.head = (this.head + 1) % this.cap;
    if (this.used < this.cap) this.used++;
    if (this.from < 0) this.from = i;
    this.n++;
    const d = this.data,
      o = i * STRIDE;
    d[o] = x;
    d[o + 1] = y;
    d[o + 2] = z;
    d[o + 3] = born;
    d[o + 4] = vx;
    d[o + 5] = vy;
    d[o + 6] = vz;
    d[o + 7] = life;
    d[o + 8] = s0;
    d[o + 9] = s1;
    d[o + 10] = rnd();
    d[o + 11] = heat;
    d[o + 12] = rise;
    d[o + 13] = Math.max(0.05, drag);
    d[o + 14] = floor;
    d[o + 15] = alpha;
  }

  flush(): void {
    this.geo.instanceCount = this.used;
    this.mesh.visible = this.used > 0;
    if (!this.n) return;
    const a = this.buf;
    a.clearUpdateRanges();
    if (this.n >= this.cap) a.addUpdateRange(0, this.cap * STRIDE);
    else {
      const end = this.from + this.n;
      if (end <= this.cap) a.addUpdateRange(this.from * STRIDE, this.n * STRIDE);
      else {
        a.addUpdateRange(this.from * STRIDE, (this.cap - this.from) * STRIDE);
        a.addUpdateRange(0, (end - this.cap) * STRIDE);
      }
    }
    a.needsUpdate = true;
    this.from = -1;
    this.n = 0;
  }
}

const P = {
  // embers thrown high, arcing down on long streaks
  embers: spec({
    tile: Tile.Streak,
    mode: Mode.Streak,
    life: [0.9, 1.8],
    size: [0.05, 0.09],
    speed: [7, 17],
    cone: 1.2,
    gravity: 9,
    drag: 0.6,
    shutter: 0.05,
    c0: "#ffd27a",
    i0: 3,
    c1: "#ff4a10",
    i1: 1.2,
    a1: 0.2,
  }),
  // a dust ring thrown out along the floor
  dustRing: spec({
    tile: Tile.Puff0,
    tiles: 4,
    mode: Mode.Puff,
    life: [0.8, 1.4],
    size: [0.9, 1.5],
    grow: [2.6, 3.6],
    speed: [9, 15],
    flat: true,
    up: [0.2, 0.8],
    drag: 3.2,
    spin: 0.8,
    c0: "#ffffff",
    a0: 0.5,
    add: 0,
    fadeIn: 0.03,
  }),
};

export interface BoomHooks {
  /** Floor height under a point (null: none within range). */
  ground(x: number, y: number, z: number, range: number): number | null;
  /** Dust colour of the surface the last ground() found. */
  dust(): THREE.Color;
  cars(): CarViews | null;
}

interface Boom {
  car: number;
  born: number;
  s: number;
  /** 0 a real blast .. 1 a stuck self-wreck (mostly smoke). */
  fizz: number;
  floor: number;
  colAcc: number;
  trailAcc: number;
}

const tint = new THREE.Color();
const v3 = new THREE.Vector3();
const r = (a: number, b: number) => a + rnd() * (b - a);

export class BoomView {
  readonly root = new THREE.Group();
  private balls: Balls;
  private booms: Boom[] = [];
  private lite: boolean;
  /** ?noboom: none of this (perf A/B against the old explosion). */
  private off: boolean;
  private now = 0;

  constructor(
    private world: World,
    private sys: { glow: Sprites; smoke: Sprites },
    private hooks: BoomHooks,
  ) {
    const q = typeof location !== "undefined" ? new URLSearchParams(location.search) : null;
    this.lite =
      !!q?.has("fxlite") || (typeof window !== "undefined" && !!window.matchMedia?.("(pointer: coarse)").matches);
    this.off = !!q?.has("noboom");
    this.balls = new Balls(this.lite ? 160 : 320);
    this.root.add(this.balls.mesh);
  }

  /** How many billboards / sprites to spend: the phone preset and fx.ts's frame-time density. */
  private get k(): number {
    return (this.lite ? 0.5 : 1) * this.sys.smoke.density;
  }

  handle(events: readonly GameEvent[]): void {
    if (this.off) return;
    events.forEach((e, i) => {
      if (e.type !== "explode" || e.kind !== "car") return;
      // the kill that goes with it (next in the list) says what did it
      const kill = events.slice(i + 1).find((x) => x.type === "kill");
      const victim = kill?.type === "kill" ? kill.victim : -1;
      const cause = kill?.type === "kill" ? (kill.forced ?? kill.weapon) : "";
      let s = CAUSE[cause] ?? 1;
      const size = e.size ?? 1;
      let fizz = 0;
      const car = victim >= 0 ? this.world.cars[victim] : null;
      if (cause === "wreck" && car) {
        const C = car.T.car;
        if (car.body.roofHit > C.roofCrashSpeed) s = 0.75;
        else if (car.stuckT > C.stuckWreckTime || car.upsideT > C.flipWreckTime) ((s = 0.6), (fizz = 1));
        else s = 0.65;
      }
      this.blast(e.pos.x, e.pos.y, e.pos.z, s * size, fizz, victim);
    });
  }

  private blast(x: number, y: number, z: number, s: number, fizz: number, car: number): void {
    const B = this.balls,
      t = this.now,
      k = this.k;
    const gy = this.hooks.ground(x, y, z, 8);
    const floor = gy ?? y - 1;
    const cy = y + 0.6;
    const n = (m: number) => Math.max(1, Math.round(m * k));
    // the fireball: hot billboards bursting out and up, a few later ones rolling up through it
    const fire = fizz ? 2 : n(8 + 4 * s);
    for (let i = 0; i < fire; i++) {
      v3.set(r(-1, 1), r(-0.2, 1), r(-1, 1))
        .normalize()
        .multiplyScalar(r(3, 7) * s);
      const late = i < fire * 0.7 ? r(0, 0.04) : r(0.08, 0.22);
      B.put(
        x + r(-0.8, 0.8) * s,
        cy + r(-0.2, 0.6) * s,
        z + r(-0.8, 0.8) * s,
        v3.x,
        v3.y + (late ? 2 : 0),
        v3.z,
        t + late,
        r(1.1, 1.6) * (0.75 + 0.25 * s),
        r(1.6, 2.2) * s,
        r(4.6, 6.4) * s,
        fizz ? 0.55 : 1,
        4,
        2.4,
        floor,
        1,
      );
    }
    // the fireball's own smoke, rolling up as it burns out
    const sm = n(fizz ? 8 : 5 + s);
    for (let i = 0; i < sm; i++)
      B.put(
        x + r(-1, 1) * s,
        cy + r(0.5, 1.8) * s,
        z + r(-1, 1) * s,
        r(-1.5, 1.5),
        r(2, 3.5),
        r(-1.5, 1.5),
        t + (fizz ? r(0, 0.3) : r(0.25, 0.6)),
        r(3, 4.5),
        r(1.8, 2.4) * Math.max(0.8, s),
        r(6, 8) * Math.max(0.8, s),
        fizz ? 0.06 : 0.12,
        1.2,
        1.2,
        floor,
        0.9,
      );
    const G = this.sys.glow,
      S = this.sys.smoke;
    if (!fizz) G.burst(P.embers, n(18 * s), x, cy, z, 0, 1, 0, 1, floor + 0.05);
    if (gy !== null && y - gy < 4)
      S.burst(P.dustRing, n(20 * s), x, gy + 0.35, z, 0, 0, 0, Math.max(0.7, s), gy, 0, 0, 0, this.hooks.dust());
    this.booms.push({ car, born: t, s, fizz, floor, colAcc: 0, trailAcc: 0 });
  }

  /** The fireballs at another time, for one view. */
  at(t: number): void {
    this.balls.uTime.value = t;
  }

  update(dt: number, now: number): void {
    this.now = now;
    this.balls.uTime.value = now;
    const cv = this.hooks.cars();
    const k = this.k;
    for (const b of this.booms) {
      const age = now - b.born;
      const view = cv && b.car >= 0 ? cv.views[b.car] : null;
      const alive = b.car >= 0 && this.world.cars[b.car]?.alive;
      // the black column off the hulk: thick at first, thinning; a stuck wreck smokes longer
      const colFor = b.fizz ? 5 : 3.5;
      if (view && !alive && age < colFor && dt > 0) {
        const p = view.root.position;
        b.colAcc += dt * (b.fizz ? 3.2 : 2.6) * k * (1 - (0.6 * age) / colFor);
        while (b.colAcc >= 1) {
          b.colAcc -= 1;
          this.balls.put(
            p.x + r(-0.5, 0.5),
            p.y + 1.2,
            p.z + r(-0.5, 0.5),
            r(-0.6, 0.6),
            r(2.5, 3.5),
            r(-0.6, 0.6),
            now,
            r(4, 5.5),
            r(1.4, 1.9),
            r(6, 7.5) * (0.8 + 0.25 * b.s),
            0.08 * (1 - age / colFor),
            0.9,
            1,
            b.floor,
            0.85,
          );
        }
      }
      // flames and smoke streaming off the flying pieces (wheels, roof weapon, hulk) while they're thrown
      if (view && !b.fizz && age < 1.8 && dt > 0) {
        b.trailAcc += dt * 26 * k;
        const steps = Math.floor(b.trailAcc);
        b.trailAcc -= steps;
        for (let j = 0; j < steps; j++) {
          const pc = this.piece(view);
          if (!pc) break;
          const S = this.sys.smoke;
          S.burst(FX.fire, 1, pc.x, pc.y, pc.z, 0, 0, 0, 0.9 + 0.3 * b.s);
          if (j % 2 === 0)
            S.burst(FX.dmgSmoke, 1, pc.x, pc.y, pc.z, 0, 0, 0, 0.9, -1e5, 0, 0, 0, tint.copy(hx("#2a2624")));
        }
      }
    }
    this.booms = this.booms.filter((b) => now - b.born < 6);
    this.balls.flush();
  }

  /** A random still-flying piece of a wreck (world position), or null. */
  private piece(view: CarViews["views"][number]): THREE.Vector3 | null {
    const opts: THREE.Vector3[] = [];
    for (const w of view.wheels) if (w.off && w.off.life > 4 && w.off.vel.lengthSq() > 4) opts.push(w.mesh.position);
    if (view.weaponOff && view.weaponOff.vel.lengthSq() > 4) opts.push(view.weapon.root.position);
    if (view.hulk && view.hulk.vel.lengthSq() > 4) opts.push(view.root.position);
    return opts.length ? opts[Math.floor(rnd() * opts.length)] : null;
  }
}
