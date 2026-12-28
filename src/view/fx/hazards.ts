// What the match rules put on the arena's own surfaces and in the air over them (src/view/rulesView.ts drives it):
// - `withRules`: the arena shader with the marks of the rules this match has, and only those: the closing ring's line, the
//   ground on its wrong side and the line it will stop at, lava's light on walls and ceilings, its hot edge and the cracks
//   that warn of it, the hill, the meteors' landing marks. Drawn by the surface itself, so they follow every ramp and deck.
// - materials: the lava, the energy curtain (ring and hill), the shell of light on a car, the halo over one.
// Brightness is in levels of the finished picture (glow.ts): `uRuleK.x` is one level in the scene's units at this hour.
import * as THREE from "three";
import type { Rules } from "../../sim/rules.ts";
import { noiseTexture } from "../noise.ts";
import { fxAmbient } from "./sprites.ts";

export const MARKS = 6;

/** Shared by reference, written once a frame. */
export const RULE_U = {
  /** One level in scene units; -; the meteors' radius; the stop line's strength. */
  uRuleK: { value: new THREE.Vector4(1, 0, 7, 0) },
  /** Radius, strength, how urgent (0..1), the radius it stops at. */
  uRing: { value: new THREE.Vector4(1e4, 0, 0, 0) },
  /** Surface height, heat, cracks in the floor, the height it comes up to. */
  uLava: { value: new THREE.Vector4(-1e4, 0, 0, -1e4) },
  /** Centre, radius; colour (times its strength), the holder's progress to the next point. */
  uHill: { value: new THREE.Vector4(0, -1e4, 0, 1) },
  uHillC: { value: new THREE.Vector4(0, 0, 0, 0) },
  /** Where a meteor lands, and how near that moment is (0: no mark .. 1). */
  uMark: { value: Array.from({ length: MARKS }, () => new THREE.Vector4()) },
};
export const RULE_NAMES = Object.keys(RULE_U);

/** Nothing on the ground (a match without the rules, or before its first frame). */
export function clearRules(): void {
  RULE_U.uRing.value.set(1e4, 0, 0, 0);
  RULE_U.uLava.value.set(-1e4, 0, 0, -1e4);
  RULE_U.uHill.value.set(0, -1e4, 0, 1);
  RULE_U.uHillC.value.set(0, 0, 0, 0);
  RULE_U.uRuleK.value.w = 0;
  for (const m of RULE_U.uMark.value) m.w = 0;
}

const RING = /* glsl */ `
  if (uRing.y > 0.0) {
    float rr = length(vPos.xz);
    vec2 rd = vPos.xz / max(rr, 0.01);
    float turn = atan(rd.y, rd.x) / 6.2831853;
    // (a line never thinner than a pixel or so, however far and flat the floor is seen)
    float dd = length(vec2(dot(rd, gPx.xz), dot(rd, gPy.xz)));
    float d = rr - uRing.x, w = max(0.17, dd * 1.4);
    float line = smoothstep(w, w * 0.3, abs(d)) * min(1.0, 0.5 + 0.17 / w);
    float beyond = smoothstep(0.0, 1.2, d);
    vec3 red = vec3(1.0, 0.1, 0.22);
    // the wrong side: the ground goes dull and red, and stripes run back toward the line
    col = mix(col, vec3(dot(col, vec3(0.3, 0.5, 0.2))) * vec3(0.95, 0.42, 0.46), beyond * 0.62 * uRing.y);
    float s = fract(turn * 64.0 + d * 0.16 + time * 0.55), fw = min(0.5, dd * 0.16 + 0.05);
    float stripe = smoothstep(0.0, fw, s) * smoothstep(0.42 + fw, 0.42, s) * up;
    col += red * u * stripe * beyond * uRing.y * (0.3 * exp(-d * 0.1) + 0.035);
    col += alb * red * u * uRing.y * exp(-abs(d) * (d > 0.0 ? 0.3 : 0.55)) * (1.5 + uRing.z);
    col += (red * 2.0 + vec3(0.35, 0.3, 0.3)) * u * uRing.y * line * (1.0 + 0.35 * uRing.z);
    // where it will stop
    if (uRuleK.w > 0.0) {
      float e = abs(rr - uRing.w), we = max(0.12, dd * 1.2);
      float dash = smoothstep(0.0, 0.06, abs(fract(turn * 72.0) - 0.5) - 0.18);
      col += vec3(1.0, 0.72, 0.22) * 1.35 * u * uRuleK.w * up * dash * smoothstep(we, we * 0.4, e);
    }
  }
`;

const LAVA = /* glsl */ `
  if (uLava.y > 0.0) {
    float h = vPos.y - uLava.x;
    float flick = 0.86 + 0.14 * sin(time * 2.3 + vPos.x * 0.21) * sin(time * 1.7 + vPos.z * 0.17);
    // lit from below: ceilings most, walls half, floors above it next to nothing
    float g = uLava.y * flick * exp(-max(h, 0.0) * 0.26) * (0.54 - 0.5 * n.y);
    col += alb * vec3(1.0, 0.3, 0.07) * u * 3.4 * g;
    if (h > -0.05 && h < 1.6) {
      float lick = noiseW(vec2(0.21), vec2(time * 0.03, 0.0)).g;
      float w = max(0.1 + 0.16 * lick, length(vec2(gPx.y, gPy.y)) * 1.4);
      col = mix(col, col * 0.35, uLava.y * smoothstep(1.3, 0.2, h) * 0.7);
      col += vec3(0.85, 0.1, 0.012) * u * uLava.y * smoothstep(0.35 + 0.8 * lick, 0.0, h) * 0.8;
      col += vec3(1.9, 0.85, 0.2) * u * uLava.y * smoothstep(w, w * 0.25, h);
    }
  }
  if (uLava.z > 0.0 && n.y > 0.5 && vPos.y < uLava.w + 0.1) {
    // the floor cracks before it comes, and cools after it has gone
    float a = noiseW(vec2(1.0 / 27.0), vec2(0.0)).r, b = noiseW(vec2(1.0 / 21.0), vec2(0.37)).g;
    float c = max(1.0 - abs(a * 2.0 - 1.0) * 9.0, (1.0 - abs(b * 2.0 - 1.0) * 10.0) * 0.8);
    c = smoothstep(1.0 - 0.95 * uLava.z, 1.15, c);
    float wide = smoothstep(0.75, 1.0, 1.0 - abs(a * 2.0 - 1.0));
    col = mix(col, col * 0.5, uLava.z * wide * 0.7);
    col += (vec3(1.9, 0.5, 0.06) * c + vec3(0.7, 0.07, 0.01) * wide * uLava.z * 0.4) * u * min(uLava.z * 1.5, 1.0);
  }
`;

const HILL = /* glsl */ `
  if (abs(vPos.y - uHill.y) < 6.0) {
    vec2 q = vPos.xz - uHill.xz;
    float rr = length(q);
    if (rr < uHill.w + 5.0) {
      vec2 rd = q / max(rr, 0.01);
      float turn = atan(rd.y, rd.x) / 6.2831853 + 0.5;
      float dd = length(vec2(dot(rd, gPx.xz), dot(rd, gPy.xz)));
      float d = rr - uHill.w, w = max(0.16, dd * 1.4);
      float inside = smoothstep(0.0, -0.4, d) * up;
      float near = smoothstep(6.0, 4.0, abs(vPos.y - uHill.y));
      float wave = fract(rr * 0.24 + time * 0.45), tick = smoothstep(0.04, 0.0, abs(fract(turn * 24.0) - 0.5) - 0.32);
      vec3 c = uHillC.rgb * u * near;
      col += alb * c * exp(-max(d, 0.0) * 0.8) * (0.5 + 0.5 * up) * 0.8;
      col += c * inside * (0.05 + 0.26 * smoothstep(0.75, 1.0, wave) * smoothstep(0.0, uHill.w, rr));
      col += c * 1.9 * smoothstep(w, w * 0.3, abs(d));
      // the holder's next point fills the band inside the edge
      float band = smoothstep(w, 0.0, abs(d + 0.95) - 0.38) * up;
      col += c * band * (turn < uHillC.a ? 1.5 : 0.22) * tick;
    }
  }
`;

const METEORS = /* glsl */ `
  for (int i = 0; i < ${MARKS}; i++) {
    vec4 m = uMark[i];
    if (m.w <= 0.0 || abs(vPos.y - m.y) > 3.5) continue;
    vec2 q = vPos.xz - m.xz;
    float rr = length(q), R = uRuleK.z;
    if (rr > R * 2.3) continue;
    vec2 rd = q / max(rr, 0.01);
    float dd = length(vec2(dot(rd, gPx.xz), dot(rd, gPy.xz))), w = max(0.13, dd * 1.4);
    float turn = atan(rd.y, rd.x) / 6.2831853 + time * 0.12;
    // the blast's reach, a second ring closing on it as the rock comes down, and the ground heating under it
    float edge = smoothstep(w, w * 0.3, abs(rr - R)) * smoothstep(0.0, 0.05, abs(fract(turn * 12.0) - 0.5) - 0.1);
    float to = R * (0.12 + 2.0 * (1.0 - m.w) * (1.0 - m.w));
    float close = smoothstep(w * 1.3, w * 0.4, abs(rr - to)) * smoothstep(0.0, 0.15, m.w);
    float heat = exp(-rr * rr / (R * R * 0.16)) * m.w * m.w;
    float on = smoothstep(0.0, 0.08, m.w) * up;
    col = mix(col, col * vec3(0.8, 0.45, 0.4), on * 0.5 * smoothstep(R, R - 0.6, rr));
    col += (vec3(1.0, 0.13, 0.05) * (2.1 * edge + 0.16 * smoothstep(R, 0.0, rr)) + vec3(1.0, 0.5, 0.12) * 1.9 * close
      + vec3(1.7, 0.45, 0.06) * heat) * u * on;
  }
`;

export interface RuleFeats {
  ring: boolean;
  lava: boolean;
  hill: boolean;
  meteors: boolean;
}

export function ruleFeats(r: Rules): RuleFeats {
  // (the roulette may call a meteor storm)
  return { ring: r.shrink, lava: r.lava, hill: r.mode === "koth", meteors: r.meteors !== "off" || r.roulette > 0 };
}

/** The arena's fragment shader with the marks this match can have; without any, as it was. */
export function withRules(src: string, f: RuleFeats | null): string {
  const parts: [boolean, string, string][] = f
    ? [
        [f.ring, "uniform vec4 uRing;", RING],
        [f.lava, "uniform vec4 uLava;", LAVA],
        [f.hill, "uniform vec4 uHill; uniform vec4 uHillC;", HILL],
        [f.meteors, `uniform vec4 uMark[${MARKS}];`, METEORS],
      ]
    : [];
  const on = parts.filter((p) => p[0]);
  if (!on.length) return src;
  return src
    .replace(
      "//@RULES",
      `uniform vec4 uRuleK;\n${on.map((p) => p[1]).join("\n")}
vec3 ruled(vec3 col, vec3 alb, vec3 n) {
  float u = uRuleK.x, up = smoothstep(0.35, 0.75, n.y);
  ${on.map((p) => `{${p[2]}}`).join("\n")}
  return col;
}`,
    )
    .replace("//@RULED", "col = ruled(col, alb, n);");
}

const FOG_U = () => ({
  fogColor: { value: new THREE.Color() },
  fogNear: { value: 1 },
  fogFar: { value: 2000 },
  fogDensity: { value: 0 },
});
/** Light over what is there, the picture's alpha left alone (src/view/carMask.ts). */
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

/** `mask`: r where there is a floor or a wall under the sheet, g the distance to the nearest wall (of 8 m). */
export function lavaMaterial(mask: THREE.Texture, size: number, lite: boolean): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    defines: lite ? { LITE: "" } : {},
    fog: true,
    uniforms: {
      ...FOG_U(),
      uRuleK: RULE_U.uRuleK,
      uLava: RULE_U.uLava,
      uAmb: { value: fxAmbient() },
      uT: { value: 0 },
      uSize: { value: 1 / size },
      tMask: { value: mask },
      tNoise: { value: noiseTexture() },
      /** Per car: x, z, how much it stirs the lava. */
      uStir: { value: [0, 1, 2, 3].map(() => new THREE.Vector3()) },
    },
    vertexShader: /* glsl */ `
varying vec3 vP; varying float vD;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vP = wp.xyz;
  vec4 mv = viewMatrix * wp;
  vD = -mv.z;
  gl_Position = projectionMatrix * mv;
}`,
    fragmentShader: /* glsl */ `
uniform vec4 uRuleK; uniform vec4 uLava; uniform vec3 uAmb; uniform float uT; uniform float uSize;
uniform sampler2D tMask; uniform sampler2D tNoise; uniform vec3 uStir[4];
uniform vec3 fogColor; uniform float fogNear; uniform float fogFar;
varying vec3 vP; varying float vD;
vec2 h2(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  q += dot(q, q.yzx + 33.33);
  return fract((q.xx + q.yz) * q.zy);
}
void main() {
  vec2 p = vP.xz;
  vec2 m = texture2D(tMask, p * uSize + 0.5).rg;
  if (m.r < 0.4) discard;
  vec4 n0 = texture2D(tNoise, p / 63.0 + uT * vec2(0.0042, -0.0026));
  vec4 n1 = texture2D(tNoise, p / 19.0 + (n0.rg - 0.5) * 0.1 + uT * vec2(-0.008, 0.005));
  // the plates: cells that drift with the flow, each turning in its own place; the melt shows between them
  vec2 q = p / 4.4 + (n0.rg - 0.5) * 1.1 + uT * vec2(0.045, 0.026);
  float seen = length(fwidth(q));
  float e, id;
  #ifdef LITE
    e = abs(n1.r * 2.0 - 1.0) * 1.1; id = n0.a;
  #else
    vec2 c = floor(q), f = q - c;
    float a = 9.0, b = 9.0;
    id = 0.0;
    for (int j = -1; j <= 1; j++)
      for (int i = -1; i <= 1; i++) {
        vec2 g = vec2(i, j), h = h2(c + g);
        vec2 o = g + 0.5 + 0.4 * sin(uT * 0.33 + 6.2831 * h) - f;
        float d = length(o);
        if (d < a) { b = a; a = d; id = h.x; } else b = min(b, d);
      }
    e = b - a + (n1.b - 0.5) * 0.12;
  #endif
  float gap = mix(0.035, 0.15, smoothstep(0.4, 0.68, n1.g)) * (0.85 + 0.3 * sin(uT * 0.8 + id * 6.28));
  float hot = 1.0 - smoothstep(gap * 0.5, gap * 2.0 + seen * 0.6, e);
  // open melt where the flow is strong, hairlines in the plates
  float open = smoothstep(0.62, 0.78, n0.g);
  hot = max(hot, open * (0.55 + 0.45 * n1.g));
  hot = max(hot, smoothstep(0.93, 1.0, 1.0 - abs(n1.b * 2.0 - 1.0)) * 0.42);
  hot = mix(hot, 0.34 + 0.3 * open, smoothstep(0.4, 1.4, seen));
  // it works hardest at the walls, and round a car
  hot = max(hot, (1.0 - smoothstep(0.02, 0.2, m.g)) * (0.62 + 0.38 * n1.g));
  for (int i = 0; i < 4; i++) {
    float d = length(p - uStir[i].xy);
    if (uStir[i].z > 0.0 && d < 7.0) hot = max(hot, uStir[i].z * smoothstep(4.8, 1.0, d + 1.6 * n1.g + 0.5 * sin(d * 4.0 - uT * 9.0)));
  }
  hot *= uLava.y;
  float u = uRuleK.x;
  vec3 col = vec3(0.05, 0.041, 0.038) * (0.55 + 0.6 * id + 0.7 * n1.a) * uAmb;
  col += vec3(0.42, 0.035, 0.005) * u * exp(-e * 5.0) * uLava.y * 0.8;
  col = mix(col, vec3(0.62, 0.05, 0.008) * u, smoothstep(0.05, 0.36, hot));
  col = mix(col, vec3(1.55, 0.27, 0.02) * u, smoothstep(0.32, 0.72, hot));
  col = mix(col, vec3(2.1, 0.8, 0.11) * u, smoothstep(0.76, 1.0, hot));
  gl_FragColor = vec4(mix(col, fogColor, smoothstep(fogNear, fogFar, vD) * 0.8), 1.0);
}`,
  });
}

/** A wall of light round the unit circle, scaled to its place: `inside` its colour from within, `outside` from beyond it. */
export function curtainMaterial(inside: THREE.Color, outside: THREE.Color, height: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    ...OVER,
    side: THREE.DoubleSide,
    uniforms: {
      uRuleK: RULE_U.uRuleK,
      uIn: { value: inside },
      uOut: { value: outside },
      uT: { value: 0 },
      /** Strength, how urgent, floor height, height. */
      uK: { value: new THREE.Vector4(1, 0, 0, height) },
      tNoise: { value: noiseTexture() },
      /** Per car: where, and how hard it presses on the wall. */
      uTouch: { value: [0, 1, 2, 3].map(() => new THREE.Vector4()) },
    },
    vertexShader: /* glsl */ `
varying vec3 vP; varying vec3 vN; varying float vTurn;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vP = wp.xyz; vN = vec3(position.x, 0.0, position.z); vTurn = uv.x;
  gl_Position = projectionMatrix * viewMatrix * wp;
}`,
    fragmentShader: /* glsl */ `
uniform vec4 uRuleK; uniform vec3 uIn; uniform vec3 uOut; uniform float uT; uniform vec4 uK; uniform sampler2D tNoise; uniform vec4 uTouch[4];
varying vec3 vP; varying vec3 vN; varying float vTurn;
void main() {
  vec3 to = cameraPosition - vP;
  float dist = length(to), h = vP.y - uK.z;
  float v = clamp(h / uK.w, 0.0, 1.0);
  float fade = pow(max(1.0 - v, 0.0), 1.7);
  // two sheets of threads running up it, one through the other, and bars that climb
  vec4 a = texture2D(tNoise, vec2(vTurn * 8.0 + uT * 0.004, vP.y / 30.0 - uT * 0.085));
  vec4 b = texture2D(tNoise, vec2(vTurn * 24.0 - uT * 0.007, vP.y / 14.0 - uT * 0.19));
  float thread = pow(max(1.0 - abs(a.g * 2.0 - 1.0), 0.0), 9.0) * (0.35 + b.r) + 0.4 * pow(max(1.0 - abs(b.g * 2.0 - 1.0), 0.0), 12.0);
  float bar = fract(vP.y / 4.2 - uT * (0.3 + 0.5 * uK.y));
  bar = smoothstep(0.86, 0.985, bar) * smoothstep(1.0, 0.985, bar);
  float press = 0.0;
  for (int i = 0; i < 4; i++) {
    float d = length(vP - uTouch[i].xyz);
    if (uTouch[i].w > 0.0 && d < 14.0) press += uTouch[i].w * exp(-d * 0.42) * (0.65 + 0.35 * sin(d * 4.0 - uT * 14.0));
  }
  // thin where the eye is close to it or looks along it: a car behind it stays a car
  float thin = mix(0.18, 1.0, smoothstep(2.0, 16.0, dist)) * mix(0.45, 1.0, smoothstep(0.03, 0.3, abs(dot(normalize(vN), to / dist))));
  float far = smoothstep(25.0, 110.0, dist);
  vec3 c = gl_FrontFacing ? uOut : uIn;
  float beat = 1.0 + uK.y * (0.35 + 0.35 * sin(uT * 7.0));
  float light = (0.11 + 0.1 * far + 0.5 * thread + 0.17 * bar + 0.5 * exp(-max(h, 0.0) * 0.9)) * beat * fade * thin + press * fade;
  float cover = (0.13 + 0.13 * far + 0.1 * thread) * fade * thin;
  gl_FragColor = vec4((c * light + c * c * cover * 0.5) * uRuleK.x, cover) * uK.x;
}`,
  });
}

/** Light on a car's own skin: burning from below (lava), crackling (outside the ring), or a steady rim (IT, the Juggernaut). */
export function shellMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    ...OVER,
    uniforms: {
      uRuleK: RULE_U.uRuleK,
      uC: { value: new THREE.Color() },
      /** Strength; crackle; how much of it only from below. */
      uK: { value: new THREE.Vector3() },
      uT: { value: 0 },
      tNoise: { value: noiseTexture() },
    },
    vertexShader: /* glsl */ `
varying vec3 vN; varying vec3 vV; varying vec3 vP;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vP = position; vN = normalize(mat3(modelMatrix) * normal); vV = cameraPosition - wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}`,
    fragmentShader: /* glsl */ `
uniform vec4 uRuleK; uniform vec3 uC; uniform vec3 uK; uniform float uT; uniform sampler2D tNoise;
varying vec3 vN; varying vec3 vV; varying vec3 vP;
void main() {
  float f = 1.0 - abs(dot(normalize(vN), normalize(vV)));
  float n = texture2D(tNoise, vP.zy * vec2(0.11, 0.2) + vec2(uT * 0.31, vP.x * 0.13 - uT * 0.23)).g;
  float arc = pow(max(1.0 - abs(n * 2.0 - 1.0), 0.0), 16.0);
  float a = 0.07 + 0.75 * f * f + uK.y * arc * 1.5;
  a *= mix(1.0, smoothstep(0.75, -0.35, vP.y) * 1.5, uK.z);
  gl_FragColor = vec4(uC * a * uK.x * uRuleK.x, 0.0);
}`,
  });
}

/** The turning ring of light round a car the rules single out. */
export function haloMaterial(color: THREE.Color): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    ...OVER,
    side: THREE.DoubleSide,
    uniforms: { uRuleK: RULE_U.uRuleK, uC: { value: color }, uK: { value: 0 }, uT: { value: 0 } },
    vertexShader:
      "varying vec2 vQ; void main() { vQ = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragmentShader: /* glsl */ `
uniform vec4 uRuleK; uniform vec3 uC; uniform float uK; uniform float uT; varying vec2 vQ;
void main() {
  float r = length(vQ), t = atan(vQ.y, vQ.x) / 6.2831853;
  float outer = smoothstep(0.07, 0.03, abs(r - 0.92)) * smoothstep(0.02, 0.06, abs(fract(t * 3.0 + uT * 0.35) - 0.5) - 0.06);
  float inner = smoothstep(0.05, 0.02, abs(r - 0.74)) * step(0.4, fract(t * 18.0 - uT * 0.9));
  float a = outer + 0.6 * inner + 0.12 * smoothstep(1.0, 0.6, r) * smoothstep(0.3, 0.7, r);
  gl_FragColor = vec4(uC * 1.7 * a, 0.25 * a) * uK * vec4(vec3(uRuleK.x), 1.0);
}`,
  });
}
