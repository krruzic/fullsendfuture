// The ooze's own shaders (src/view/ooze.ts): the pool with the stained floor round it, and the coat on a car's flanks.
// Brightness is in levels of the finished picture (glow.ts) times the hour's `unit`.
import * as THREE from "three";
import { noiseTexture } from "../noise.ts";
import { PROBE_GLSL } from "../probes.ts";

/** Light over what is there, the picture's alpha ("a car is here", src/view/carMask.ts) left alone. */
const OVER = {
  transparent: true,
  depthWrite: false,
  premultipliedAlpha: true,
  blending: THREE.CustomBlending,
  blendSrc: THREE.OneFactor,
  blendDst: THREE.OneMinusSrcAlphaFactor,
  blendSrcAlpha: THREE.ZeroFactor,
  blendDstAlpha: THREE.OneFactor,
} as const;

/** What the pools share, written once a frame. */
export const poolShared = () => ({
  uT: { value: 0 },
  /** The glow's level now; the breath of it. */
  uK: { value: new THREE.Vector2(1, 1) },
  uKeyD: { value: new THREE.Vector3(0, 1, 0) },
  /** Per car: x, z, its nose's direction; how close to the floor it is, its half width and length. */
  uCarP: { value: [0, 1, 2, 3].map(() => new THREE.Vector4()) },
  uCarS: { value: [0, 1, 2, 3].map(() => new THREE.Vector3()) },
});

/** `rich`: reflections and bubbles; `waves`: the ripple texture, or none; `sky`: the arena shader's own uniforms. */
export function poolMaterial(
  map: THREE.Texture,
  at: THREE.Vector4,
  drain: THREE.Vector3,
  waves: THREE.Texture | null,
  rich: boolean,
  shared: ReturnType<typeof poolShared>,
  sky: Record<string, THREE.IUniform>,
): THREE.ShaderMaterial {
  const from = (...names: string[]) => Object.fromEntries(names.map((k) => [k, sky[k]]));
  return new THREE.ShaderMaterial({
    ...OVER,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -6,
    defines: { ...(rich ? { RICH: "" } : {}), ...(waves ? { WAVES: "" } : {}) },
    uniforms: {
      ...shared,
      ...from("skyTop", "skyHor", "fogCol", "fogDensity"),
      ...(rich ? from("tEnv", "uEnvN", "uEnvLo", "uEnvHi", "uEnvP") : {}),
      ...(waves ? { tWave: { value: waves } } : {}),
      tMap: { value: map },
      tNoise: { value: noiseTexture() },
      uAt: { value: at },
      uDrain: { value: drain },
      uLit: { value: new THREE.Color(0.3, 0.3, 0.3) },
      uKeyC: { value: new THREE.Color(0, 0, 0) },
    },
    vertexShader: /* glsl */ `
uniform sampler2D tMap; uniform vec4 uAt;
#ifdef WAVES
uniform sampler2D tWave;
#endif
varying vec3 vP;
void main() {
  vec2 uv = position.xz * uAt.z + 0.5;
  float d = textureLod(tMap, uv, 0.0).r;
  float y = 0.004 + 0.035 * smoothstep(0.02, -0.25, d);
  #ifdef WAVES
  // (its troughs would go under the floor: those are in the slopes only)
  float h = textureLod(tWave, uv, 0.0).r;
  y += h > 0.0 ? h * 0.9 : h * 0.08;
  #endif
  vP = vec3(position.x + uAt.x, max(y, 0.004) + uAt.w, position.z + uAt.y);
  gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.0);
}`,
    fragmentShader: /* glsl */ `
uniform sampler2D tMap; uniform sampler2D tNoise; uniform vec4 uAt; uniform vec3 uDrain; uniform float uT; uniform vec2 uK;
uniform vec3 uLit; uniform vec3 uKeyC; uniform vec3 uKeyD; uniform vec4 uCarP[4]; uniform vec3 uCarS[4];
uniform vec3 skyTop; uniform vec3 skyHor; uniform vec3 fogCol; uniform float fogDensity;
#ifdef WAVES
uniform sampler2D tWave;
#endif
#ifdef RICH
${PROBE_GLSL}
#endif
varying vec3 vP;
vec3 h32(vec2 p) { vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973)); q += dot(q, q.yxz + 33.33); return fract((q.xxy + q.yzz) * q.zyx); }
void main() {
  vec2 p = vP.xz, q = p - uAt.xy, uv = q * uAt.z + 0.5;
  // edge: metres from it, which way it lies, how far the floor round it is stained
  vec4 M = texture2D(tMap, uv);
  vec3 V = cameraPosition - vP;
  float dist = length(V);
  V /= dist;
  vec4 nf = texture2D(tNoise, p / 2.3), nm = texture2D(tNoise, p / 11.0 + 0.3);
  float d = M.r + (texture2D(tNoise, p / 5.5).g - 0.5) * 0.3 + (nf.r - 0.5) * 0.05, px = fwidth(M.r) * 1.2 + 0.012;
  float liq = 1.0 - smoothstep(-px, px, d);
  float fade = smoothstep(0.5, 0.42, max(abs(uv.x - 0.5), abs(uv.y - 0.5)));
  // the floor round it: dark where it is wet, stained in patches further out, lit by it
  float wet = 1.0 - smoothstep(0.05, 0.3 + 1.7 * nm.r * nm.r, d);
  float old = M.a * smoothstep(0.36, 0.62, nm.g * 0.6 + nf.r * 0.4);
  float a = max(wet * 0.84, old * 0.62) * fade;
  vec3 col = vec3(0.014, 0.03, 0.01) * uLit * a;
  vec3 green = vec3(0.13, 1.0, 0.045);
  col += green * uK.x * exp(-max(d, 0.0) * 0.8) * (0.012 + 0.05 * nf.b + 0.05 * wet) * fade;
  col += mix(skyHor, skyTop, 0.5) * wet * fade * 0.12 * pow(1.0 - max(V.y, 0.0), 3.0);
  // what stands over it keeps the sky out
  float open = 1.0;
  for (int i = 0; i < 4; i++) {
    if (uCarS[i].x <= 0.0) continue;
    vec2 r = p - uCarP[i].xy;
    vec2 l = abs(vec2(r.x * uCarP[i].w - r.y * uCarP[i].z, dot(r, uCarP[i].zw))) - uCarS[i].yz;
    open = min(open, 1.0 - 0.75 * uCarS[i].x * (1.0 - smoothstep(-0.25, 0.55, max(l.x, l.y))));
  }
  if (liq > 0.0) {
    float deep = smoothstep(0.1, 2.1, -d + (nm.b - 0.5) * 1.6);
    // two sheets of it turning slowly through each other
    vec2 warp = texture2D(tNoise, p / 19.0 + uT * vec2(0.0035, -0.0025)).rg - 0.5;
    vec4 s0 = texture2D(tNoise, p / 8.5 + warp * 0.9 + uT * vec2(0.006, 0.0035));
    vec4 s1 = texture2D(tNoise, p.yx / 3.7 - warp * 1.4 + (s0.rg - 0.5) * 0.35 - uT * vec2(0.005, 0.008));
    float s = s0.r * 0.62 + s1.g * 0.38;
    float vein = smoothstep(0.075, 0.0, abs(s - 0.5)), skin = smoothstep(0.42, 0.62, s0.g * 0.5 + s1.r * 0.5);
    // (the edge stands up round, as a drop's does)
    vec2 g = M.gb * 0.5 * smoothstep(-0.3, 0.0, d) + (s0.ba - 0.5) * 0.16 + (s1.ba - 0.5) * 0.09;
    float froth = 0.0, crest = 0.0;
    #ifdef WAVES
    vec4 W = texture2D(tWave, uv);
    g -= W.gb * 1.5;
    crest = W.r;
    froth = clamp(W.a, 0.0, 1.0);
    #endif
    float dome = 0.0;
    #ifdef RICH
    if (dist < 70.0) {
      // bubbles: each cell's rises, swells, bursts into a ring, and starts again somewhere else in the cell
      vec2 bc = p / 0.95, id = floor(bc);
      vec3 h0 = h32(id);
      float T = 1.8 + 3.4 * h0.x, now = uT / T + h0.y, ph = fract(now);
      vec3 h1 = h32(id + floor(now) * 1.73);
      if (h1.z > 0.5 && d < -0.35) {
        vec2 w = fract(bc) - 0.5 - (h1.xy - 0.5) * 0.45;
        float r = (0.07 + 0.17 * h0.z) * smoothstep(0.0, 0.7, ph), l = length(w) + 1e-4;
        if (ph < 0.82) {
          float in01 = 1.0 - smoothstep(r - 0.02, r, l);
          g += w / max(r, 0.02) * 1.3 * in01;
          dome = in01 * (0.25 + 0.75 * smoothstep(r * 0.45, r, l));
        } else {
          float k = (ph - 0.82) / 0.18, ring = smoothstep(0.06, 0.0, abs(l - r - k * 0.22)) * (1.0 - k);
          g += w / l * ring * 0.7;
          dome = ring * 0.8;
        }
      }
    }
    #endif
    vec3 N = normalize(vec3(g.x, 1.0, g.y));
    froth *= smoothstep(0.3, 0.62, nf.r * 0.55 + s1.b * 0.45 + froth * 0.25);
    // lit from within: bright where it is thin, dark and strong in colour where it is deep
    vec3 e = mix(vec3(0.085, 0.66, 0.025), vec3(0.003, 0.11, 0.012), deep * 0.95) * (0.6 + 0.7 * s0.b);
    e += vec3(0.32, 1.0, 0.07) * vein * (0.42 - 0.16 * deep) + vec3(0.2, 0.75, 0.05) * exp(d * 5.0) * 0.4;
    e *= 1.0 - 0.45 * skin * deep;
    e = e * (1.0 + clamp(crest * 9.0, -0.6, 2.2)) + vec3(0.3, 1.0, 0.1) * (dome * 0.5 + froth * 0.6);
    vec3 alb = mix(mix(vec3(0.085, 0.27, 0.028), vec3(0.012, 0.085, 0.012), deep), vec3(0.26, 0.42, 0.13), max(froth, dome * 0.4));
    vec3 c = (e * uK.x * uK.y + alb * uLit * open) * mix(1.0, open, 0.45);
    // the lamps, the walls and the sky in it
    vec3 R = reflect(-V, N);
    R.y = abs(R.y);
    float F = 0.035 + 0.965 * pow(1.0 - max(dot(N, V), 0.0), 5.0);
    F = min(F, 0.55) * smoothstep(0.0, -0.16, d) * (1.0 - 0.6 * froth);
    vec3 env = mix(skyHor * 1.2, skyTop, clamp(R.y * 1.6, 0.0, 1.0)) * 0.6;
    #ifdef RICH
    if (uEnvN > 0) { int k = probeOf(vP + vec3(0.0, 0.05, 0.0)); env = envAt(envBox(vP, R, k), 0.09, k); }
    #endif
    c = c * (1.0 - F) + env * F * 1.15 * open;
    float hl = max(dot(R, uKeyD), 0.0);
    c += uKeyC * (pow(hl, 420.0) * 2.4 + pow(hl, 40.0) * 0.06) * open;
    col = mix(col, c, liq);
    a = mix(a, 1.0, liq);
  }
  // the drain it runs into: an iron grating, the ooze going down between its bars
  vec2 dq = q - uDrain.xy;
  float rr = length(dq);
  if (rr < uDrain.z + 0.12) {
    float on = 1.0 - smoothstep(uDrain.z + 0.12 - px, uDrain.z + 0.12, rr);
    float ap = clamp(px * 9.0, 0.02, 0.5);
    float bar = smoothstep(0.24 - ap, 0.24 + ap, abs(fract(dq.x * 6.5) - 0.5));
    bar = max(bar, smoothstep(uDrain.z - px, uDrain.z, rr));
    vec3 iron = vec3(0.05, 0.055, 0.05) * uLit * (0.6 + 0.8 * nf.r) + green * uK.x * 0.05;
    vec3 down = green * uK.x * 0.42 * (0.6 + 0.8 * nf.g);
    col = mix(col, mix(down, iron, bar), on);
    a = mix(a, 1.0, on);
  }
  if (a + col.g < 0.002) discard;
  float fog = 1.0 - exp(-fogDensity * max(dist - 8.0, 0.0));
  gl_FragColor = vec4(mix(col, fogCol * a, fog), a);
}`,
  });
}

/** Ooze on a car's flanks: gobs of it running down, thick at the sills, nothing over the waist. `lo`, `hi`: the body's
 * lowest point and where the coat ends (m, the body's own). */
export function coatMaterial(lo: number, hi: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    ...OVER,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -2,
    uniforms: {
      tNoise: { value: noiseTexture() },
      uB: { value: new THREE.Vector2(lo, hi) },
      /** How much of it, its level, the light it is in, the clock. */
      uC: { value: new THREE.Vector4() },
    },
    vertexShader: /* glsl */ `
varying vec3 vN; varying vec3 vV; varying vec3 vL;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vL = position; vN = normalize(mat3(modelMatrix) * normal); vV = cameraPosition - wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}`,
    fragmentShader: /* glsl */ `
uniform sampler2D tNoise; uniform vec2 uB; uniform vec4 uC;
varying vec3 vN; varying vec3 vV; varying vec3 vL;
void main() {
  float y = (vL.y - uB.x) / (uB.y - uB.x);
  if (y > 1.0) discard;
  float along = vL.z + vL.x * 0.8;
  float run = texture2D(tNoise, vec2(along * 0.31, vL.y * 0.07 + uC.w * 0.012)).b, gob = texture2D(tNoise, vec2(along * 0.16, vL.y * 0.2)).g;
  float m = smoothstep(0.0, 0.2, (run * 0.65 + gob * 0.35) + 0.16 - y * 0.95 - (1.0 - uC.x) * 0.55);
  if (m < 0.01) discard;
  float f = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 2.0);
  vec3 c = vec3(0.1, 1.0, 0.035) * uC.y * (0.16 + 0.35 * f + 0.6 * smoothstep(0.5, 0.62, run) + 0.3 * m * (1.0 - m) * 4.0) + vec3(0.07, 0.25, 0.03) * uC.z;
  float a = m * 0.86;
  gl_FragColor = vec4(c * a, a);
}`,
  });
}
