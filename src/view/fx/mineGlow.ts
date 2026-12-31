// The light on a laid mine, on top of its model (mines.ts; docs/handoff/mineglow.md). The owner picked A; B, C and the
// plain model as it was (`current`) stay to compare. A beacon: a red lens on top that blinks twice and waits, a rim of
// lights with two heads running round it, their light on the ground (no lamp of an arena has either rhythm). B ground ring: hazard dashes at the distance
// that sets it off. C marker: an aerial with a spike of light in the owner's colour. A mine that can't hurt the viewer
// is dimmer and steady in all three. `?mineglow` (src/app/mineglow.ts) goes through them.
// Two draws for all mines (light on the ground, light in the air) and A's lens or C's aerial. The light covers a little
// as well as adding, so its colour holds on snow at noon. LOW and MOBILE: flat ground, no lens, dashes, sparks or sweep.
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { DAY_U } from "../day/relight.ts";
import { GLOW, glsl } from "../glow.ts";

export const MINE_LOOKS = {
  current: { name: "PLAIN", id: 0 },
  a: { name: "A  BEACON", id: 1 },
  b: { name: "B  GROUND RING", id: 2 },
  c: { name: "C  MARKER", id: 3 },
} as const;
export type MineLook = keyof typeof MINE_LOOKS;
export const MINE_PICK: MineLook = "a";

export const askedLook = (): string | null =>
  typeof location === "undefined" ? null : new URLSearchParams(location.search).get("mineglow");
const first = (askedLook() ?? "").toLowerCase();
export const mineLook: { now: MineLook } = { now: first in MINE_LOOKS ? (first as MineLook) : MINE_PICK };

/** Points round a mine where the ground's height is looked up. */
export const ROUND = 12;
/** A height where there is no ground. */
export const NONE = -9;
const STRIDE = 28;
/** Per look: how far its light on the ground reaches (m; B's: past the ring), the height of its lamp. */
const REACH = [0, 3, 1.1, 2.4];
const LAMP_Y = [0, 0.84, 0.8, 1.64];
/** The rim's lights: how many, how far out, how high. */
const RIM = { n: 12, r: 0.67, y: 0.4 };
/** `a`: radians past a head, the way it runs. How bright the rim is there: a tail behind each of two heads. */
const CHASE = /* glsl */ `
float chase(float a) { float u = fract(-a / 3.14159265); return exp(-u * 5.5) * smoothstep(1.0, 0.86, u); }`;

export interface ViewU {
  [k: string]: THREE.IUniform;
  uViewer: { value: number };
  uTime: { value: number };
  /** One level of the finished picture in the scene's units. */
  uLevel: { value: number };
  /** Metres a pixel covers at 1 m. */
  uPx: { value: number };
  /** MINE_LOOKS id. */
  uLook: { value: number };
}

const INSTANCE = /* glsl */ `
attribute vec4 i0; // foot, how far its light is out (0..1)
attribute vec4 i1; // up, its own moment (A: where the rim's heads are)
attribute vec4 i2; // colour, whose views it is safe in (bits)
attribute vec4 i3; // pulse, how close a car is, armed, size
uniform float uViewer; uniform float uTime; uniform float uLevel; uniform float uPx; uniform vec4 dyLamp;
varying vec4 vC; varying vec4 vS;
float mine() {
  float safe = mod(floor(i2.w / exp2(uViewer) + 0.01), 2.0);
  vC.rgb = i3.z < 1.0 ? vec3(1.0, 0.42, 0.05) : safe > 0.5 && LOOK < 3 ? vec3(0.12, 0.9, 0.3) : i2.rgb;
  vS = vec4(safe > 0.5 ? 0.4 : i3.x, safe > 0.5 ? 0.0 : i3.y, safe, i1.w);
  // (uLevel is for what shines: at night the picture takes a good stop more from levels under 1.5, src/view/post.ts)
  return uLevel * mix(1.3, 2.1, dyLamp.x) * (safe > 0.5 ? 0.45 : 1.0);
}
float far(float d) { return smoothstep(190.0, 110.0, d) * exp(-0.004 * max(d - 20.0, 0.0)); }`;

const COVERS = {
  transparent: true,
  depthWrite: false,
  side: THREE.DoubleSide,
  // (the picture's alpha says what is a car: src/view/carMask.ts)
  blending: THREE.CustomBlending,
  blendSrc: THREE.OneFactor,
  blendDst: THREE.OneMinusSrcAlphaFactor,
  blendSrcAlpha: THREE.ZeroFactor,
  blendDstAlpha: THREE.OneFactor,
} as const;

/** A round sheet: x = its angle in turns, y = its share of the reach. */
function sheet(seg: number, rings: number[]): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  const p: number[] = [],
    ix: number[] = [];
  for (const r of rings) for (let k = 0; k <= seg; k++) p.push(k / seg, r, 0);
  for (let i = 0; i + 1 < rings.length; i++)
    for (let k = 0; k < seg; k++) {
      const a = i * (seg + 1) + k,
        b = a + seg + 1;
      ix.push(a, b, a + 1, a + 1, b, b + 1);
    }
  g.setAttribute("position", new THREE.Float32BufferAttribute(p, 3));
  g.setIndex(ix);
  return g;
}

function groundMaterial(u: ViewU, look: number, lite: boolean, ring: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    ...COVERS,
    uniforms: { ...u, dyLamp: DAY_U.dyLamp },
    defines: { LOOK: look, ...(lite ? { LITE: "" } : {}), RING: glsl(ring) },
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -4,
    vertexShader: /* glsl */ `
${INSTANCE}
#ifndef LITE
attribute vec4 h0; attribute vec4 h1; attribute vec4 h2;
#endif
varying vec2 vP; varying float vOn;
void main() {
  float lvl = mine();
  float reach = ${look === 2 ? `RING * 1.06` : glsl(REACH[look])}, a = position.x * 6.28318531, r = position.y * reach;
  vP = vec2(cos(a), sin(a)) * r;
  vec3 X = normalize(vec3(i1.y, -i1.x, 0.0)), Z = cross(X, i1.xyz);
  vec3 w = i0.xyz + X * vP.x + Z * vP.y;
  vOn = 1.0;
#ifndef LITE
  // (the heights are the ring's; the ground from the mine out to it is taken for straight)
  float H[${ROUND}] = float[${ROUND}](h0.x, h0.y, h0.z, h0.w, h1.x, h1.y, h1.z, h1.w, h2.x, h2.y, h2.z, h2.w);
  float k = position.x * ${ROUND}.0;
  int i = int(floor(k)) % ${ROUND}, j = (i + 1) % ${ROUND};
  float f = fract(k), p = H[i], q = H[j], pOn = step(-8.0, p), qOn = step(-8.0, q);
  vOn = position.y < 0.01 ? 1.0 : mix(pOn, qOn, f);
  w.y += mix(p * pOn, q * qOn, f) * r / RING;
#endif
  w += i1.xyz * 0.03;
  float d = distance(cameraPosition, w);
  vC.a = lvl * far(d) * i0.w;
  vec4 mv = viewMatrix * vec4(w, 1.0);
  mv.xyz *= 0.996;
  gl_Position = projectionMatrix * mv;
  if (i0.w < 0.01) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
}`,
    fragmentShader: /* glsl */ `
uniform float uTime; uniform float uLevel;
varying vec4 vC; varying vec4 vS; varying vec2 vP; varying float vOn;
${CHASE}
void main() {
  float r = length(vP), on = smoothstep(0.35, 0.9, vOn), light, cover;
  vec3 c = vC.rgb;
#if LOOK == 2
  // hazard amber, redder as a car comes; it runs out to its place while the mine arms
  c = mix(c, vec3(1.0, 0.16, 0.02), 0.7 * vS.y);
  float px = max(fwidth(r), 1e-4), breath = 0.72 + 0.28 * sin(uTime * 1.9 + vS.w);
  float w = 0.05 + 0.015 * breath;
  float line = clamp((w + 0.5 * px - abs(r - RING)) / px, 0.0, 1.0) * min(1.0, 5.0 * w / px);
  float dash = 0.0;
  #ifndef LITE
  float band = smoothstep(2.0 * px, 0.0, max(RING - 0.46 - r, r - RING + 0.14));
  float turn = fract(atan(vP.y, vP.x) / 6.28318531 * 20.0 + (r - RING) * 1.1);
  float soft = clamp(px * 1.2, 0.02, 0.24);
  dash = band * smoothstep(0.25 - soft, 0.25 + soft, abs(turn - 0.5)) * (1.0 - vS.z) * min(1.0, 0.2 / px);
  #endif
  float spill = exp(-r * r * 2.2) * 0.3 + exp(-(r - RING) * (r - RING) * 10.0) * 0.1;
  light = ${glsl(GLOW.mineRing)} * (line + 0.5 * dash + spill) * breath * (1.0 + 0.5 * vS.y);
  cover = max(0.75 * line, 0.6 * dash) + 0.15 * spill;
#else
  float R = ${glsl(REACH[look])}, w = max(1.0 - r * r / (R * R), 0.0);
  float pool = w * w * (0.32 / (r * r + 0.32) + 0.4 * exp(-r * r * 0.9));
  #if LOOK == 1
  // (the heads throw theirs outward: two beams that go round)
  float beam = (1.0 - vS.z) * chase(atan(vP.y, vP.x) - vS.w) * smoothstep(0.45, 0.8, r);
  float lit = 0.22 + 0.5 * vS.x;
  light = ${glsl(GLOW.minePool)} * (pool * lit + 0.55 * w * w * beam);
  cover = w * w * (0.4 * lit + 0.35 * beam);
  #else
  light = ${glsl(GLOW.minePool)} * 0.45 * pool * (0.75 + 0.25 * vS.x);
  cover = 0.2 * w * w;
  #ifndef LITE
  // a line that goes round, its light dying away behind it
  float back = fract((uTime * (1.6 + 2.5 * vS.y) + vS.w - atan(vP.y, vP.x)) / 6.28318531);
  float sweep = (exp(-back * 9.0) * 0.35 + exp(-back * 60.0) * 0.8) * smoothstep(0.35, 0.7, r) * smoothstep(R, R * 0.8, r) * (1.0 - vS.z);
  light += ${glsl(GLOW.minePool)} * 0.6 * sweep;
  cover += 0.3 * sweep;
  #endif
  #endif
#endif
  float k = on * vC.a;
  gl_FragColor = vec4(c * light * k, min(cover * on * min(vC.a / uLevel, 1.0), 0.85));
}`,
  });
}

/** Up to three quads a mine (z): its lamp's point and halo, A's rim or C's spike of light, C's sparks. */
function quads(n: number): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  const p: number[] = [],
    ix: number[] = [];
  for (let k = 0; k < n; k++) {
    p.push(-1, -1, k, 1, -1, k, 1, 1, k, -1, 1, k);
    ix.push(...[0, 1, 2, 0, 2, 3].map((i) => i + 4 * k));
  }
  g.setAttribute("position", new THREE.Float32BufferAttribute(p, 3));
  g.setIndex(ix);
  return g;
}

function airMaterial(u: ViewU, look: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    ...COVERS,
    uniforms: { ...u, dyLamp: DAY_U.dyLamp },
    defines: { LOOK: look },
    vertexShader: /* glsl */ `
${INSTANCE}
varying vec3 vQ; varying float vFar; varying float vAz;
void main() {
  float lvl = mine();
  vAz = 0.0;
  // (C's aerial comes up once it lies)
  float up = ${glsl(LAMP_Y[look])} * i3.w;
#if LOOK == 3
  up = mix(0.8 * i3.w, up, i0.w);
#endif
#if LOOK == 1
  // (some pixels clear of the rim's bar, however far)
  up += 2.5 * uPx * max(distance(cameraPosition, i0.xyz) - 15.0, 0.0);
#endif
  vec3 lamp = i0.xyz + i1.xyz * up;
  vec3 e = cameraPosition - lamp;
  float d = max(length(e), 0.1);
  vQ = position;
  vFar = smoothstep(12.0, 38.0, d);
  vC.a = lvl * far(d);
  vec4 mv = viewMatrix * vec4(lamp, 1.0);
  if (position.z < 0.5) {
    // a point of light and the haze of it: it holds its size on the screen for a while, and a few pixels always
    float r = ${glsl(look === 1 ? 0.55 : 0.5)} * clamp(d / 15.0, 1.0, 3.0) * (1.0 - 0.35 * vS.z);
    r = max(r, ${glsl(look === 1 ? 5.5 : 5)} * d * uPx);
    float k = 1.0 - min(0.2 * d, min(r, 0.7) + 0.15) / d;
    mv.xyz *= k;
    mv.xy += position.xy * r * k;
#if LOOK == 1
  } else {
    // the rim's haze, as wide as the rim: under the lamp's point a bar of light, which is what tells it from a lamp far off
    lamp = i0.xyz + i1.xyz * ${glsl(RIM.y)} * i3.w;
    e = cameraPosition - lamp;
    d = max(length(e), 0.1);
    vAz = atan(e.z, e.x) - i1.w;
    float k = 1.0 - min(0.25 * d, 0.85) / d;
    mv = viewMatrix * vec4(lamp, 1.0);
    mv.xyz *= k;
    vec2 tilt = normalize((viewMatrix * vec4(i1.xyz, 0.0)).xy + vec2(0.0, 1e-4));
    float flat_ = abs(dot(e / d, i1.xyz));
    mv.xy += k * (vec2(tilt.y, -tilt.x) * position.x * max(0.84, 6.5 * d * uPx) + tilt * position.y * max(0.16 + 0.5 * flat_, 2.4 * d * uPx));
    vC.a *= smoothstep(0.0, 0.3, i0.w) * smoothstep(0.75, 0.45, flat_);
  }
#else
  } else if (position.z < 1.5) {
    float top = vS.z > 0.5 ? 1.5 : 2.9, y = mix(0.75, top, (position.y * 0.5 + 0.5) * i0.w);
    vec3 at = i0.xyz + i1.xyz * y, side = normalize(cross(i1.xyz, cameraPosition - at) + vec3(1e-5, 0.0, 0.0));
    at += side * position.x * max(0.17, 2.8 * d * uPx);
    mv = viewMatrix * vec4(at, 1.0);
    vC.a *= step(0.01, i0.w);
  } else {
    mv.xy += position.xy * 0.75;
    vC.a *= (1.0 - vS.z) * i0.w * smoothstep(50.0, 30.0, d);
  }
#endif
  gl_Position = projectionMatrix * mv;
  if (vC.a <= 0.0) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
}`,
    fragmentShader: /* glsl */ `
uniform float uTime; uniform float uLevel; uniform vec4 dyLamp;
varying vec4 vC; varying vec4 vS; varying vec3 vQ; varying float vFar; varying float vAz;
${CHASE}
float hash(float n) { return fract(sin(n * 91.7) * 4375.5); }
void main() {
  vec3 c = vec3(0.0);
  float r2 = dot(vQ.xy, vQ.xy), hot = ${glsl(GLOW.mineCore)} * mix(1.0, 0.62, dyLamp.x);
  if (vQ.z < 0.5) {
    float edge = max(1.0 - r2, 0.0), haze = edge * edge * exp(-r2 * 4.0), point = edge * exp(-r2 * 30.0);
    float on = LOOK == 2 ? 0.45 + 0.35 * vS.y : 0.12 + 0.88 * vS.x;
    c = vC.rgb * ${glsl(GLOW.mineHalo)} * haze * on;
    c += mix(vC.rgb, vec3(1.0, 0.86, 0.62), 0.45 * point) * point * on * mix(0.35, 1.0, vFar) * hot;
  }
#if LOOK == 1
  else {
    float x = clamp(vQ.x * 1.05, -1.0, 1.0), y2 = vQ.y * vQ.y, run = vS.z > 0.5 ? 0.7 : 0.3 + chase(vAz - asin(x));
    c = mix(vC.rgb, vec3(1.0, 0.7, 0.45), 0.35 * run) * ${glsl(GLOW.mineRim)} * run * (1.0 - y2) * exp(-y2 * 5.0) * smoothstep(1.0, 0.8, abs(vQ.x)) * mix(0.25, 1.0, vFar);
  }
#elif LOOK == 3
  else if (vQ.z < 1.5) {
    float y = vQ.y * 0.5 + 0.5, x2 = vQ.x * vQ.x;
    float run = 0.72 + 0.28 * sin(y * 17.0 - uTime * (6.0 + 9.0 * vS.y) + vS.w);
    c = vC.rgb * ${glsl(GLOW.mineSpike)} * (exp(-x2 * 5.0) * 0.55 + exp(-x2 * 40.0)) * max(1.0 - x2, 0.0) * pow(max(1.0 - y, 0.0), 0.8)
      * smoothstep(0.0, 0.08, y) * run * (0.7 + 0.3 * vS.x);
  } else {
    // a spit of sparks off the tip now and then, more as a car comes
    float beat = uTime * 1.3 + vS.w, n = floor(beat), t = fract(beat);
    float s = 0.0;
    for (float i = 0.0; i < 6.0; i++) {
      float a = hash(n + i * 7.1 + vS.w) * 6.283, v = 0.4 + 0.9 * hash(n * 1.7 + i);
      vec2 p = vec2(cos(a), 0.6 * sin(a) + 0.5) * v * t * 1.1 - vec2(0.0, t * t * 1.5);
      s += exp(-dot(vQ.xy - p, vQ.xy - p) * 1100.0);
    }
    c = mix(vC.rgb, vec3(1.0, 0.8, 0.45), 0.6) * hot * s * (1.0 - t) * step(hash(n + vS.w), 0.45 + 0.5 * vS.y);
  }
#endif
  float most = max(c.r, max(c.g, c.b));
  gl_FragColor = vec4(c * vC.a, min(0.5 * most * min(vC.a / uLevel, 1.0), 0.6));
}`,
  });
}

/** A's lens on the mine's top, red glass with a hot diode deep in it, and its rim of lights. C's aerial: a dark whip, its tip lit. */
function partMaterial(u: ViewU, look: number, lamp: string): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { ...u, dyLamp: DAY_U.dyLamp },
    defines: { LOOK: look },
    vertexShader: /* glsl */ `${lamp}
varying vec3 vCol; varying vec3 vN; varying vec3 vE; varying vec3 vK;
#if LOOK == 1
attribute float aSeg; // which of the rim's lights; -1: the lens
varying float vRim;
${CHASE}
#endif
void main() {
  float safe; vec3 hot = lampColor(safe);
  vCol = hot / max(max(hot.r, max(hot.g, hot.b)), 1e-3);
  vK = vec3(safe > 0.5 ? 0.25 : aState.x, position.y, normal.y);
#if LOOK == 1
  // (while it arms they come on one after another)
  float at = (aSeg + 0.5) / ${glsl(RIM.n)};
  vRim = aSeg < 0.0 ? -1.0 : aState.y < 1.0 ? step(at, aState.y) * 0.8 : safe > 0.5 ? 0.24 : 0.2 + 1.5 * chase(at * 6.28318531 - aState.w);
#endif
  mat4 m = modelViewMatrix * instanceMatrix;
  vec4 mv = m * vec4(position, 1.0);
  vN = mat3(m) * normal; vE = -mv.xyz;
  gl_Position = projectionMatrix * mv;
}`,
    fragmentShader: /* glsl */ `
uniform float uLevel; uniform vec4 dyLamp;
varying vec3 vCol; varying vec3 vN; varying vec3 vE; varying vec3 vK;
#if LOOK == 1
varying float vRim;
#endif
void main() {
  float nv = max(dot(normalize(vN), normalize(vE)), 0.0), on = 0.12 + 0.88 * vK.x;
  float day = 1.0 - dyLamp.x;
  vec3 c;
#if LOOK == 1
  if (vRim >= 0.0) {
    c = vCol * (0.06 + 0.16 * day) + vec3(0.03 + 0.2 * day) * pow(1.0 - nv, 4.0);
    c += vRim * ${glsl(GLOW.mineCore)} * mix(1.25, 1.0, day) * mix(vCol, vec3(1.0, 0.8, 0.6), min(0.55 * vRim, 0.8));
    gl_FragColor = vec4(c * uLevel, 1.0);
    return;
  }
  float core = pow(nv, 7.0);
  c = vCol * (0.1 + 0.2 * day) + vec3(0.05 + 0.3 * day) * pow(1.0 - nv, 4.0);
  c += on * ${glsl(GLOW.mineCore)} * (vCol * (0.25 + 0.45 * nv) + mix(vCol, vec3(1.0, 0.8, 0.55), 0.6) * core);
#else
  c = vec3(0.025 + 0.1 * day) * (0.7 + 0.6 * vK.z) + 0.03 * vCol;
  if (vK.y > 1.57) c = vCol * (0.15 + on * ${glsl(GLOW.mineCore)} * (0.4 + 0.6 * nv));
#endif
  gl_FragColor = vec4(c * uLevel, 1.0);
}`,
  });
}

function partShape(look: number): THREE.BufferGeometry {
  if (look === 1) {
    const lens = new THREE.SphereGeometry(0.15, 16, 6, 0, Math.PI * 2, 0, Math.PI / 2).translate(0, 0.7, 0);
    const seg = (g: THREE.BufferGeometry, k: number) =>
      g.setAttribute("aSeg", new THREE.BufferAttribute(new Float32Array(g.getAttribute("position").count).fill(k), 1));
    const list = [seg(lens, -1)];
    // (LatheGeometry turns from +z toward +x: a light's middle at its angle from +x toward +z)
    const wide = ((Math.PI * 2) / RIM.n) * 0.76;
    for (let k = 0; k < RIM.n; k++) {
      const a = ((k + 0.5) / RIM.n) * Math.PI * 2;
      const prof = [
        [RIM.r - 0.05, RIM.y - 0.055],
        [RIM.r + 0.012, RIM.y - 0.04],
        [RIM.r + 0.012, RIM.y + 0.03],
        [RIM.r - 0.06, RIM.y + 0.062],
      ].map(([r, y]) => new THREE.Vector2(r, y));
      list.push(seg(new THREE.LatheGeometry(prof, 2, Math.PI / 2 - a - wide / 2, wide), k));
    }
    return mergeGeometries(list)!;
  }
  return new THREE.LatheGeometry(
    [
      [0.05, 0.28],
      [0.045, 0.34],
      [0.02, 0.38],
      [0.01, 1.14],
      [0.036, 1.16],
      [0.042, 1.2],
      [0.028, 1.235],
      [0, 1.25],
    ].map(([r, y]) => new THREE.Vector2(r, y)),
    8,
  ).translate(0, 0.44, 0);
}

/** One mine's numbers for its light. */
export interface MineLight {
  foot: THREE.Vector3;
  up: THREE.Vector3;
  color: THREE.Color;
  /** How far the light is out: 0 in the air, 1 armed. */
  out: number;
  seed: number;
  safe: number;
  pulse: number;
  close: number;
  armed: number;
  size: number;
  /** The ground round it at the ring, against the mine's own plane (m), or NONE. */
  round: Float32Array;
}

const RED = new THREE.Color(1, 0.06, 0.03);
const AMBER = new THREE.Color(1, 0.4, 0.03);
const WHITE = new THREE.Color(1, 1, 1);
/** A look's colour for a mine; `team`: its owner's. A: red is danger whoever laid it. B: hazard paint. C: whose it is. */
export function mineColor(look: MineLook, team: THREE.Color, into: THREE.Color): THREE.Color {
  if (look !== "c") return into.copy(look === "b" ? AMBER : RED);
  // (blue is the darkest of the four as light)
  const l = 0.2126 * team.r + 0.7152 * team.g + 0.0722 * team.b;
  return into.copy(team).lerp(WHITE, l < 0.25 ? (0.25 - l) / (1 - l) : 0);
}

export class MineGlow {
  readonly root = new THREE.Group();
  /** A's lens or C's aerial: its matrices are the mines'. */
  part: THREE.InstancedMesh | null = null;
  private buf: THREE.InstancedInterleavedBuffer;
  private draws: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>[] = [];

  constructor(
    readonly look: MineLook,
    readonly lite: boolean,
    cap: number,
    /** The distance that sets one off (m). */
    ring: number,
    u: ViewU,
    lampGlsl: string,
    team: THREE.InstancedBufferAttribute,
    state: THREE.InstancedBufferAttribute,
  ) {
    const id = MINE_LOOKS[look].id;
    this.buf = new THREE.InstancedInterleavedBuffer(new Float32Array(cap * STRIDE), STRIDE, 1);
    this.buf.setUsage(THREE.DynamicDrawUsage);
    const flat = lite ? sheet(20, [0, 0.5, 1]) : sheet(48, [0, 0.25, 0.5, 0.75, 1]);
    const draw = (base: THREE.BufferGeometry, mat: THREE.ShaderMaterial, names: string[], order: number) => {
      const g = new THREE.InstancedBufferGeometry();
      g.index = base.index;
      g.setAttribute("position", base.getAttribute("position"));
      names.forEach((k) => g.setAttribute(k, new THREE.InterleavedBufferAttribute(this.buf, 4, ATTRS.indexOf(k) * 4)));
      g.instanceCount = 0;
      const m = new THREE.Mesh(g, mat);
      m.frustumCulled = false;
      m.visible = false;
      m.renderOrder = order;
      this.draws.push(m);
      this.root.add(m);
    };
    draw(flat, groundMaterial(u, id, lite, ring), lite ? ATTRS.slice(0, 4) : ATTRS, 3);
    draw(quads(id === 2 ? 1 : id === 1 || lite ? 2 : 3), airMaterial(u, id), ATTRS.slice(0, 4), 6);
    if ((lite && id === 3) || id === 2) return;
    const shape = partShape(id);
    shape.setAttribute("aTeam", team);
    shape.setAttribute("aState", state);
    this.part = new THREE.InstancedMesh(shape, partMaterial(u, id, lampGlsl), cap);
    this.part.frustumCulled = false;
    this.part.visible = false;
    this.part.count = 0;
    this.root.add(this.part);
  }

  put(i: number, m: MineLight): void {
    const a = this.buf.array as Float32Array,
      o = i * STRIDE;
    m.foot.toArray(a, o);
    a[o + 3] = m.out;
    m.up.toArray(a, o + 4);
    a[o + 7] = m.seed;
    m.color.toArray(a, o + 8);
    a[o + 11] = m.safe;
    a[o + 12] = m.pulse;
    a[o + 13] = m.close;
    a[o + 14] = m.armed;
    a[o + 15] = m.size;
    a.set(m.round, o + 16);
  }

  end(n: number): void {
    this.buf.needsUpdate = true;
    for (const d of this.draws) {
      d.geometry.instanceCount = n;
      d.visible = n > 0;
    }
    if (!this.part) return;
    this.part.count = n;
    this.part.visible = n > 0;
    this.part.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    this.root.removeFromParent();
    for (const d of this.draws) (d.geometry.dispose(), d.material.dispose());
    this.part?.geometry.dispose();
    (this.part?.material as THREE.Material | undefined)?.dispose();
    this.part?.dispose();
  }
}
const ATTRS = ["i0", "i1", "i2", "i3", "h0", "h1", "h2"];
