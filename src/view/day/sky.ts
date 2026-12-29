// The sky over an arena with a day and a night (docs/handoff/daynight.md). Three pictures, all drawn here, a little of
// them a frame, whatever the views do:
// - the air: a small panorama of the scattered sunlight (state.ts AIR: the same numbers light the arena), the night's own
//   colours and, round its hour, the arena's designed sky;
// - the clouds: a map of the whole sky (from the zenith out to the horizon), one layer of cumulus with a height and an
//   inside, marched toward the sun or the moon, and high wisps. It holds how much light reaches each spot, not a colour:
//   the colours are the hour's. Two finished maps are blended and carried on with the wind while a third is drawn;
// - the dome, per view: those two, the sun, the moon (its phase fixed) and the stars where they are now.
import * as THREE from "three";
import { RAW } from "../caps.ts";
import type { Theme } from "../themes.ts";
import { onPath, sunAt, type Path } from "./plan.ts";
import { AIR, DUSK, type DayState } from "./state.ts";

const vec = (v: readonly number[]) => `vec${v.length}(${v.map((x) => x.toExponential(6)).join(", ")})`;
const quad = "varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }";
const TAU = "6.2831853";

/** A tile of noise, drawn once: r billows, g their fine bumps, b combed streaks, a broad fields. */
const noiseFrag = /* glsl */ `${RAW}
varying vec2 vUv;
vec2 h2(vec2 p) { vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973)); q += dot(q, q.yzx + 33.33); return fract((q.xx + q.yz) * q.zy); }
float grad(vec2 p, float n) {
  vec2 i = floor(p), f = fract(p), u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  #define G(o) dot(normalize(h2(mod(i + o, n)) - 0.5 + 1e-4), f - o)
  return mix(mix(G(vec2(0.0)), G(vec2(1.0, 0.0)), u.x), mix(G(vec2(0.0, 1.0)), G(vec2(1.0)), u.x), u.y);
}
float cells(vec2 p, float n) {
  vec2 i = floor(p), f = fract(p);
  float d = 1.0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 o = vec2(float(x), float(y)), r = o + h2(mod(i + o, n) + 7.0) - f;
    d = min(d, dot(r, r));
  }
  return 1.0 - sqrt(d);
}
float perlin(vec2 p, float n) { float s = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { s += a * grad(p * n, n); n *= 2.0; a *= 0.5; } return s; }
float worley(vec2 p, float n) { return cells(p * n, n) * 0.6 + cells(p * n * 2.0, n * 2.0) * 0.27 + cells(p * n * 4.0, n * 4.0) * 0.13; }
void main() {
  float p = clamp(perlin(vUv, 5.0) * 1.3 + 0.5, 0.0, 1.0);
  float w = worley(vUv, 7.0);
  float r = clamp((p - (1.0 - w) * 0.42) / 0.62 + 0.12, 0.0, 1.0);
  float g = worley(vUv + 0.31, 14.0);
  vec2 q = vUv + 0.035 * vec2(perlin(vUv + 0.17, 4.0), perlin(vUv + 0.61, 4.0));
  float b = clamp(0.5 + 1.1 * (perlin(q * vec2(1.0, 3.0), 4.0) + 0.5 * perlin(q * vec2(1.0, 9.0) + 0.4, 5.0)), 0.0, 1.0);
  float a = clamp(perlin(vUv + 0.77, 3.0) * 1.5 + 0.5, 0.0, 1.0);
  gl_FragColor = vec4(r, g, b, a);
}`;

/** A block of noise, drawn once a slice at a time: r billows, finer and finer; it repeats every way. */
const BLOCK = 64;
const blockFrag = /* glsl */ `${RAW}
varying vec2 vUv; uniform float slice;
vec3 h33(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.xxy + p.yxx) * p.zyx); }
float cells(vec3 p, float n) {
  p *= n;
  vec3 i = floor(p), f = fract(p);
  float d = 1.0;
  for (int k = 0; k < 27; k++) {
    vec3 o = vec3(float(k % 3), float(k / 3 % 3), float(k / 9)) - 1.0, r = o + h33(mod(i + o, n) + n * 3.7) - f;
    d = min(d, dot(r, r));
  }
  return 1.0 - sqrt(d);
}
void main() {
  vec3 p = vec3(vUv, slice);
  float a = cells(p, 4.0), b = cells(p, 8.0), c = cells(p, 16.0);
  gl_FragColor = vec4(clamp(a * 0.55 + b * 0.3 + c * 0.15, 0.0, 1.0), clamp(b * 0.6 + c * 0.4, 0.0, 1.0), 0.0, 1.0);
}`;

/** The panorama: x the bearing, y the height (finer toward the horizon). */
const airFrag = /* glsl */ `${RAW}
varying vec2 vUv;
uniform vec3 sun; uniform float day; uniform float dusk; uniform float haze; uniform float sig;
uniform vec3 zen; uniform vec3 hor; uniform vec3 glow; uniform vec3 city;
uniform vec3 mist; uniform float mistFall;
#ifdef DUSK
uniform vec3 dTop; uniform vec3 dMid; uniform vec3 dGlow; uniform vec3 dRose; uniform vec3 dFar; uniform vec3 dBelt; uniform vec3 dCity;
uniform vec3 sigSun; uniform vec3 sigCol; uniform float sigGlow;
#endif
const float R = ${AIR.R.toExponential(3)};
const vec3 RAY = ${vec(AIR.ray)}; const vec3 OZ = ${vec(AIR.ozone)}; const float MIE = ${AIR.mie.toExponential(3)};
float depth(float h, float c, float H) {
  float X = R / H, x = h / H, k = sqrt(X + x);
  if (c >= 0.0) return H * k * exp(-x) / (k * c + 1.0);
  float x0 = sqrt(max(0.0, 1.0 - c * c)) * (X + x);
  return H * (2.0 * sqrt(x0) * exp(min(X - x0, 50.0)) - k * exp(-x) / (1.0 - k * c));
}
vec3 through(float h, float c) {
  return exp(-min(vec3(80.0), (RAY + OZ * 3.0) * depth(h, c, ${AIR.hr.toFixed(1)}) + MIE * haze * 1.1 * depth(h, c, ${AIR.hm.toFixed(1)})));
}
vec3 scatter(vec3 d) {
  float up = max(d.y, 0.012);
  // (R up squared is past what a float holds to the metre: the same thing, factored)
  float b = R * up, k = 2.0 * R * 60e3 + 3.6e9, far = k / (b + sqrt(b * b + k));
  float mu = dot(d, sun), g = 0.76;
  float pr = 0.0597 * (1.0 + mu * mu), pm = 0.1194 * (1.0 - g * g) * (1.0 + mu * mu) / ((2.0 + g * g) * pow(1.0 + g * g - 2.0 * g * mu, 1.5));
  vec3 sum = vec3(0.0);
  float ro = 0.0, mo = 0.0, t0 = 0.0;
  for (int i = 0; i < 20; i++) {
    float f = float(i + 1) / 20.0, t1 = far * f * f, ds = t1 - t0, t = 0.5 * (t0 + t1);
    t0 = t1;
    float q = t * t + 2.0 * R * t * up, h = q / (R + sqrt(R * R + q));
    float r = exp(-h / ${AIR.hr.toFixed(1)}) * ds, m = exp(-h / ${AIR.hm.toFixed(1)}) * ds;
    float c = (sun.y * (R + up * t) + t * (mu - sun.y * up)) / (R + h);
    vec3 a = exp(-((RAY + OZ) * (ro + 0.5 * r) + MIE * haze * 1.1 * (mo + 0.5 * m)));
    sum += a * through(h, c) * (RAY * r * (pr + ${AIR.many.toFixed(3)}) + MIE * haze * m * (pm + ${AIR.many.toFixed(3)}));
    ro += r; mo += m;
  }
  return sum;
}
vec3 twilight(vec3 d) {
  float a = dot(normalize(d.xz + 1e-4), normalize(sun.xz + 1e-4)) * 0.5 + 0.5, a2 = a * a;
  vec3 low = mix(${vec(DUSK.far)}, ${vec(DUSK.sun)}, a2 * a2), band = mix(${vec(DUSK.belt)}, ${vec(DUSK.rose)}, a2);
  vec3 c = mix(low, band, smoothstep(0.0, 0.1 + 0.1 * a, d.y));
  return mix(c, ${vec(DUSK.top)}, smoothstep(0.08, 0.5 + 0.15 * a, d.y));
}
void main() {
  float az = vUv.x * ${TAU}, el = vUv.y * vUv.y * 1.5707963;
  vec3 d = vec3(cos(az) * cos(el), sin(el), sin(az) * cos(el));
  float t = d.y;
  vec3 c = day > 0.0 ? scatter(d) * day : vec3(0.0);
  c = max(mix(vec3(dot(c, vec3(0.3, 0.5, 0.2))), c, 1.0 + 0.45 * smoothstep(0.35, 0.02, sun.y)), 0.0);
  if (dusk > 0.0) c += twilight(d) * dusk;
  c += mix(hor, zen, pow(t, 0.45)) + glow * 0.55 * exp(-t * 14.0) + city * (exp(-t * 7.0) + 0.25 * exp(-t * 2.0));
  #ifdef DUSK
  if (sig > 0.0) {
    // the designed dusk: embers on the horizon under a rose band toward the sun, the earth's shadow under the pink belt
    // opposite, both up through violet into the dark overhead
    float a1 = dot(normalize(d.xz + 1e-4), normalize(sigSun.xz)) * 0.5 + 0.5, a2 = a1 * a1;
    vec3 low = mix(dFar, dGlow, a2 * a2), band = mix(dBelt, dRose, a2);
    vec3 s = mix(low, band, smoothstep(0.0, 0.1 + 0.12 * a1, t));
    s = mix(s, dMid, smoothstep(0.08 + 0.06 * a1, 0.36 + 0.1 * a1, t));
    s = mix(s, dTop, smoothstep(0.3, 0.9, t));
    s += dCity * 0.22 * exp(-t * 16.0);
    s += sigCol * sigGlow * a2 * a1 * exp(-max(t - sigSun.y, 0.0) * 5.0) * 0.8 + sigCol * sigGlow * pow(max(dot(d, sigSun), 0.0), 60.0) * 1.5;
    c = mix(c, s, sig);
  }
  #endif
  c += mist * exp(-t * mistFall);
  #ifdef BYTES
  c = sqrt(c * 0.25);
  #endif
  gl_FragColor = vec4(c, 1.0);
}`;

/** Cloud heights (m), and the radius their shell bends down to the horizon on. */
const LOW = 1500,
  THICK = 1100,
  BEND = 5e5,
  /** The height a finished map's clouds are carried on at: the middle of what one sees of them, not their foot. Measured
   * against maps drawn for the moment: a third to a half less error than at LOW. */
  CARRY = LOW / 0.8;
const cloudFrag = /* glsl */ `${RAW}
#define THICK ${THICK.toFixed(1)}
varying vec2 vUv;
precision highp sampler3D;
uniform sampler2D tNoise; uniform sampler3D tBlock; uniform vec3 light; uniform vec2 wind; uniform float cover; uniform float cirrus; uniform float turn;
float shell(float y, float h) { float b = ${BEND.toExponential(1)} * y, k = 2.0 * ${BEND.toExponential(1)} * h + h * h; return k / (b + sqrt(b * b + k)); }
// how much cloud at p (metres; z01: 0 at the foot of the layer, 1 at its top)
float dens(vec2 p, float z, float lod) {
  // (every read is made only where the ones before it leave a chance of a cloud: two in three are not)
  // (flat below, heaped above: the thickest parts stand the tallest)
  float d = textureLod(tNoise, p / 15000.0, lod).r * 0.95 + 0.07 - (1.0 - cover) - z * z * 0.42 - 0.1 * smoothstep(0.12, 0.0, z);
  if (d <= -0.3) return 0.0;
  d += (textureLod(tNoise, p / 71000.0 + 0.3, 0.0).a - 0.5) * 0.6;
  if (d <= 0.0) return 0.0;
  vec3 q = vec3(p.x, z * THICK, p.y);
  float near = 1.0 - 0.2 * lod;
  float e = mix(0.55, textureLod(tBlock, q / 2300.0 + vec3(0.0, turn, 0.0), 0.0).r, min(near + 0.25, 1.0));
  d -= (1.0 - e) * 0.42 * (0.5 + 0.7 * z);
  if (d <= 0.0) return 0.0;
  float e2 = mix(0.5, textureLod(tBlock, q / 610.0 + vec3(0.3, turn * 3.0, 0.7), 0.0).r, max(near, 0.0));
  d -= (1.0 - e2) * 0.12;
  return clamp(d * 3.4, 0.0, 1.0);
}
// (sixteen starting points in blocks of four by four: the dome reads whole blocks, and the steps are gone)
float bayer(ivec2 p) {
  p &= 3;
  const float M[16] = float[16](0.0, 8.0, 2.0, 10.0, 12.0, 4.0, 14.0, 6.0, 3.0, 11.0, 1.0, 9.0, 15.0, 7.0, 13.0, 5.0);
  return (M[p.x + 4 * p.y] + 0.5) / 16.0;
}
void main() {
  vec2 q = (vUv * 2.0 - 1.0) * 1.03;
  float r2 = dot(q, q), y = (1.0 - r2) / (1.0 + r2);
  vec3 d = vec3(2.0 * q.x / (1.0 + r2), y, 2.0 * q.y / (1.0 + r2));
  gl_FragColor = vec4(0.0);
  if (y < -0.02) return;
  y = max(y, 0.0);
  float a = shell(y, ${LOW.toFixed(1)}), b = shell(y, ${(LOW + THICK).toFixed(1)});
  float lod = clamp(log2(a / 5000.0), 0.0, 4.0);
  const int N = 48;
  float ds = (b - a) / float(N), t = a + ds * bayer(ivec2(gl_FragCoord.xy));
  float T = 1.0, sunlit = 0.0, sky = 0.0;
  // (a long way through the layer at the horizon is still only so much cloud)
  float sigma = 0.011 * min(1.0, 260.0 / ds) ;
  for (int i = 0; i < N; i++, t += ds) {
    float h = d.y * t + t * t * (1.0 - d.y * d.y) / (2.0 * ${BEND.toExponential(1)});
    float z = clamp((h - ${LOW.toFixed(1)}) / ${THICK.toFixed(1)}, 0.0, 1.0);
    vec2 p = d.xz * t + wind;
    float c = dens(p, z, lod);
    if (c <= 0.0) continue;
    // toward the light: what is in its way
    float o = 0.0, s = 90.0, at = 40.0;
    for (int j = 0; j < 5; j++) {
      vec3 g = light * at;
      float zz = z + g.y / ${THICK.toFixed(1)};
      if (zz < 1.0) o += dens(p + g.xz, zz, lod + 0.5) * s;
      at += s; s *= 1.7;
    }
    float e = exp(-o * 0.0075), k = 1.0 - exp(-c * sigma * ds);
    sunlit += T * k * (e * 0.75 + 0.25 * exp(-o * 0.0016)) * (1.0 - 0.5 * exp(-c * 3.0));
    sky += T * k * (0.42 + 0.58 * z);
    T *= 1.0 - k;
    if (T < 0.02) break;
  }
  // high wisps, combed along the wind
  vec2 w = d.xz * shell(y, 8000.0) + wind * 0.6;
  float f = textureLod(tNoise, vec2(w.x + w.y * 0.35, w.y - w.x * 0.2) / vec2(90000.0, 52000.0), 0.0).b;
  float f2 = textureLod(tNoise, w / 23000.0 + 0.4, 0.0).b, f3 = textureLod(tNoise, w / 160000.0, 0.0).a;
  float wisp = smoothstep(0.42, 0.95, f * 0.7 + f2 * 0.3 + (f3 - 0.5) * 0.6) * cirrus;
  float edge = smoothstep(-0.01, 0.045, d.y);
  float al = (1.0 - T) * edge;
  gl_FragColor = vec4(sunlit * edge, sky * edge, al, wisp * smoothstep(0.0, 0.16, d.y));
}`;

const domeVert = `varying vec3 vP; void main() { vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position.z = gl_Position.w; }`;
const domeFrag = /* glsl */ `
varying vec3 vP;
uniform sampler2D tAir; uniform sampler2D tC0; uniform sampler2D tC1; uniform sampler2D tNoise;
uniform float blend; uniform vec4 carry; uniform float level; uniform float time;
uniform vec3 sun; uniform vec3 sunCol; uniform vec3 moon; uniform vec3 moonCol; uniform float moonSize; uniform float moonHalo;
uniform vec3 cloudSun; uniform vec3 cloudSky; uniform vec3 cloudDir; uniform vec3 ground; uniform float stars; uniform mat3 turn;
uniform float aurora; uniform vec2 auroraCS;
vec3 h33(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.xxy + p.yxx) * p.zyx); }
float n2(vec2 p) { return textureLod(tNoise, p / 48.0, 0.0).a; }
vec3 airAt(vec3 d) {
  float az = atan(d.z, d.x) / ${TAU};
  vec3 c = textureLod(tAir, vec2(az, sqrt(asin(clamp(d.y, 0.0, 1.0)) / 1.5707963)), 0.0).rgb;
  #ifdef BYTES
  c *= c * 4.0;
  #endif
  return c;
}
// a cloud map, its clouds carried on by \`by\` (heights of the layer) since it was drawn
vec4 cloudAt(sampler2D t, vec3 d, vec2 by) {
  d.xz += by * (d.y + 0.03);
  d = normalize(d);
  vec2 uv = d.xz / (1.0 + max(d.y, -0.02)) / 1.03 * 0.5 + 0.5, o = 1.0 / vec2(textureSize(t, 0));
  return 0.25 * (textureLod(t, uv + o, 0.0) + textureLod(t, uv - o, 0.0) + textureLod(t, uv + vec2(o.x, -o.y), 0.0) + textureLod(t, uv + vec2(-o.x, o.y), 0.0));
}
void main() {
  vec3 d = normalize(vP);
  vec3 e = vec3(d.x, max(d.y, 0.0), d.z);
  vec3 c = airAt(e);
  vec4 k = d.y > -0.02 ? mix(cloudAt(tC0, d, carry.xy), cloudAt(tC1, d, carry.zw), blend) : vec4(0.0);
  float clear = (1.0 - k.b) * (1.0 - 0.6 * k.a);
  vec3 far = vec3(0.0);
  if (stars > 0.0 && d.y > 0.0) {
    // a star here and there on a grid that turns with the sky: round, never smaller than a pixel, a few of them tinted
    vec3 s = turn * d;
    float px = length(fwidth(s)) * 0.7;
    for (int i = 0; i < 2; i++) {
      float n = i == 0 ? 90.0 : 210.0;
      vec3 q = floor(s * n), h = h33(q + float(i) * 57.0);
      if (h.x > (i == 0 ? 0.989 : 0.992)) {
        vec3 at = normalize(q + 0.5 + (h33(q + 9.0) - 0.5) * 0.7);
        float r = max(i == 0 ? 0.0011 : 0.0007, px), u = length(s - at) / r;
        float m = (i == 0 ? 0.35 + 2.6 * h.y * h.y * h.y : 0.4 * h.y) * min(1.0, 0.0011 / r);
        far += mix(vec3(1.0, 0.9, 0.8), vec3(0.8, 0.89, 1.0), h.z) * m * exp(-u * u * 1.4);
      }
    }
    // (the band of the milky way)
    float b = dot(s, vec3(0.48, 0.6, 0.64));
    far += vec3(0.05, 0.055, 0.075) * exp(-b * b * 22.0) * (0.3 + n2(s.xz * 21.0 + s.y * 9.0) + 0.6 * n2(s.zy * 60.0));
    far *= stars * smoothstep(0.0, 0.22, d.y);
  }
  #ifdef AURORA
  if (aurora > 0.0 && d.y > 0.02) {
    // curtains: folds along a slow wave, bright at their foot, fading up; green with a violet top
    vec2 r = vec2(d.x * auroraCS.y - d.z * auroraCS.x, d.x * auroraCS.x + d.z * auroraCS.y);
    vec2 q = r / (d.y + 0.25);
    float fold = sin(q.x * 1.3 + sin(q.y * 0.7 + time * 0.05) * 2.0 + time * 0.03);
    float band = exp(-pow((q.y + fold * 0.6 - 1.2) * 1.4, 2.0)) + 0.4 * exp(-pow((q.y + fold * 0.8 - 2.1) * 2.2, 2.0));
    float rays = 0.45 + 0.75 * n2(vec2(q.x * 26.0 + q.y * 6.0, time * 0.25)) * (0.6 + 0.8 * n2(vec2(q.x * 7.0, time * 0.1 + 9.0)));
    float h = smoothstep(0.02, 0.12, d.y) * smoothstep(0.78, 0.22, d.y);
    vec3 ac = mix(vec3(0.1, 1.0, 0.45), vec3(0.5, 0.2, 0.85), smoothstep(0.3, 0.7, d.y) * 0.8);
    far += ac * band * rays * h * aurora * 0.55;
  }
  #endif
  float mu = dot(d, sun);
  // (a little larger than life, and its glare in the haze)
  far += sunCol * smoothstep(0.99988, 0.99994, mu) * step(-0.002, d.y);
  c += sunCol * 0.012 * (pow(max(mu, 0.0), 1800.0) + 0.25 * pow(max(mu, 0.0), 200.0)) * smoothstep(-0.03, 0.02, d.y) * (1.0 - 0.7 * k.b);
  float md = dot(d, moon);
  if (md > 0.9 && d.y > -0.01) {
    vec3 x = normalize(cross(vec3(0.0, 1.0, 0.0), moon)), z = cross(moon, x);
    vec2 q = vec2(dot(d, x), dot(d, z)) / moonSize;
    float r2 = dot(q, q), w = fwidth(q.x) * 1.5 + 0.02;
    float disc = 1.0 - smoothstep(1.0 - w, 1.0, sqrt(r2));
    vec3 n = vec3(q, sqrt(max(1.0 - r2, 0.0)));
    // nearly full; its seas
    float lit = smoothstep(-0.05, 0.25, dot(n, normalize(vec3(0.62, 0.22, 0.75))));
    float sea = smoothstep(0.42, 0.7, n2(q * 5.0 + 3.0) * 0.65 + n2(q * 13.0) * 0.35);
    vec3 face = moonCol * lit * (1.0 - 0.38 * sea);
    far = mix(far, face * 2.2, disc);
    c += moonCol * moonHalo * (0.35 * pow(md, 500.0) + 0.1 * pow(md, 40.0)) * (1.0 + 1.2 * k.b);
  }
  c += far * clear;
  // the clouds: silver round the light, the sky's own colour in their shade; the farthest melt into the air
  float cm = max(dot(d, cloudDir), 0.0);
  float sil = 0.8 + 0.9 * pow(cm, 6.0) + 2.4 * pow(cm, 60.0) * (1.0 - k.b * 0.6);
  vec3 cc = cloudSun * k.r * sil + cloudSky * k.g;
  float dist = 1.0 - exp(-0.028 / (max(d.y, 0.0) + 0.035));
  vec3 air = c;
  c = c * (1.0 - k.b) + mix(cc, air * k.b, dist * 0.75);
  vec3 wc = cloudSun * (0.34 + 0.9 * pow(cm, 5.0)) + cloudSky * 0.5;
  c = mix(c, max(wc, c * 0.8), k.a * 0.42 * (1.0 - k.b));
  // below the horizon: the haze the ground lies in
  c = mix(c, ground, smoothstep(0.0, -0.1, d.y));
  gl_FragColor = vec4(c * level, 1.0);
}`;

let noise: THREE.WebGLRenderTarget | null = null;
let block: THREE.WebGL3DRenderTarget | null = null;

/** Seconds a cloud goes on drifting between its map's strips; its wind (m/s, on the match's clock). */
const WIND = [34, 13];

export class SkyDome {
  readonly mesh: THREE.Mesh;
  private air: THREE.WebGLRenderTarget;
  private airMat: THREE.ShaderMaterial;
  private maps: { rt: THREE.WebGLRenderTarget; wind: THREE.Vector2 }[];
  private cloudMat: THREE.ShaderMaterial;
  private dome: THREE.ShaderMaterial;
  private scene = new THREE.Scene();
  private cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  /** Strips of the third map that are drawn, of how many. */
  private at = 0;
  private strips: number;
  private axis: { p: Path };
  private frame = 0;

  constructor(
    private gl: THREE.WebGLRenderer,
    private th: Theme,
    path: Path,
    /** The cloud map's size: 512 (MOBILE) to 1280. */
    size: number,
    float: boolean,
    /** Frames between two drawings of the sky's own light. */
    private every: number,
  ) {
    this.axis = { p: path };
    this.strips = size > 1000 ? 120 : size > 600 ? 90 : 60;
    const old = gl.getRenderTarget();
    this.quad.frustumCulled = false;
    this.scene.add(this.quad);
    if (!noise) {
      noise = new THREE.WebGLRenderTarget(512, 512, {
        depthBuffer: false,
        generateMipmaps: true,
        minFilter: THREE.LinearMipmapLinearFilter,
        magFilter: THREE.LinearFilter,
        wrapS: THREE.RepeatWrapping,
        wrapT: THREE.RepeatWrapping,
      });
      noise.texture.userData.cached = true;
      const m = new THREE.ShaderMaterial({
        vertexShader: quad,
        fragmentShader: noiseFrag,
        depthTest: false,
        depthWrite: false,
      });
      this.draw(m, noise);
      m.dispose();
      block = new THREE.WebGL3DRenderTarget(BLOCK, BLOCK, BLOCK, { depthBuffer: false });
      const t = block.texture;
      t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping;
      t.minFilter = t.magFilter = THREE.LinearFilter;
      t.userData.cached = true;
      const v = new THREE.ShaderMaterial({
        vertexShader: quad,
        fragmentShader: blockFrag,
        depthTest: false,
        depthWrite: false,
        uniforms: { slice: { value: 0 } },
      });
      this.quad.material = v;
      for (let i = 0; i < BLOCK; i++) {
        v.uniforms.slice.value = (i + 0.5) / BLOCK;
        gl.setRenderTarget(block, i);
        gl.render(this.scene, this.cam);
      }
      v.dispose();
    }
    const v3 = () => ({ value: new THREE.Vector3() });
    const deep = (c?: string) => ({ value: new THREE.Color(c ?? "#000000").convertSRGBToLinear() });
    const sk = th.sky ?? {};
    // (no half floats: the panorama's light as roots of a quarter)
    const bytes: Record<string, string> = float ? {} : { BYTES: "" };
    const sigSun = new THREE.Vector3(...(sk.sun?.dir ?? [1, 0, 0])).normalize();
    this.air = new THREE.WebGLRenderTarget(256, 128, {
      depthBuffer: false,
      type: float ? THREE.HalfFloatType : THREE.UnsignedByteType,
      wrapS: THREE.RepeatWrapping,
    });
    this.air.texture.userData.cached = true;
    this.airMat = new THREE.ShaderMaterial({
      vertexShader: quad,
      fragmentShader: airFrag,
      defines: { ...(sk.dusk ? { DUSK: "" } : {}), ...bytes },
      depthTest: false,
      depthWrite: false,
      uniforms: {
        sun: v3(),
        day: { value: 1 },
        dusk: { value: 0 },
        haze: { value: 1 },
        sig: { value: 0 },
        zen: v3(),
        hor: v3(),
        glow: v3(),
        city: v3(),
        mist: v3(),
        mistFall: { value: sk.haze?.fall ?? 1 },
        dTop: deep(sk.dusk?.top),
        dMid: deep(sk.dusk?.mid),
        dGlow: deep(sk.dusk?.glow),
        dRose: deep(sk.dusk?.rose),
        dFar: deep(sk.dusk?.far),
        dBelt: deep(sk.dusk?.belt),
        dCity: deep(sk.dusk?.city),
        sigSun: { value: sigSun },
        sigCol: deep(sk.sun?.color),
        sigGlow: { value: sk.sun?.glow ?? 0 },
      },
    });
    this.maps = [0, 1, 2].map(() => {
      const rt = new THREE.WebGLRenderTarget(size, size, { depthBuffer: false });
      rt.texture.userData.cached = true;
      return { rt, wind: new THREE.Vector2() };
    });
    this.cloudMat = new THREE.ShaderMaterial({
      vertexShader: quad,
      fragmentShader: cloudFrag,
      depthTest: false,
      depthWrite: false,
      blending: THREE.NoBlending,
      uniforms: {
        tNoise: { value: noise.texture },
        tBlock: { value: block!.texture },
        light: v3(),
        wind: { value: new THREE.Vector2() },
        cover: { value: 0.4 },
        cirrus: { value: 0.3 },
        turn: { value: 0 },
      },
    });
    this.dome = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      defines: { ...(sk.aurora ? { AURORA: "" } : {}), ...bytes },
      vertexShader: domeVert,
      fragmentShader: domeFrag,
      uniforms: {
        tAir: { value: this.air.texture },
        tC0: { value: this.maps[0].rt.texture },
        tC1: { value: this.maps[1].rt.texture },
        tNoise: { value: noise.texture },
        blend: { value: 0 },
        carry: { value: new THREE.Vector4() },
        level: { value: 1 },
        time: { value: 0 },
        sun: v3(),
        sunCol: v3(),
        moon: v3(),
        moonCol: v3(),
        moonSize: { value: sk.moon?.size ?? 0.03 },
        moonHalo: { value: sk.moon?.halo ?? 0.5 },
        cloudSun: v3(),
        cloudSky: v3(),
        cloudDir: v3(),
        ground: v3(),
        stars: { value: 0 },
        turn: { value: new THREE.Matrix3() },
        aurora: { value: 0 },
        auroraCS: { value: new THREE.Vector2(Math.sin(sk.auroraAz ?? 0), Math.cos(sk.auroraAz ?? 0)) },
      },
    });
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(900, 48, 24), this.dome);
    // last of the solid things, on the far plane: only the pixels nothing covers are shaded
    this.mesh.renderOrder = 1000;
    this.mesh.frustumCulled = false;
    this.mesh.userData.sky = true;
    gl.setRenderTarget(old);
  }

  private draw(m: THREE.ShaderMaterial, rt: THREE.WebGLRenderTarget, from = 0, to = 1): void {
    const { gl } = this;
    const was = gl.getRenderTarget(),
      auto = gl.autoClear;
    this.quad.material = m;
    const y0 = Math.floor(rt.height * from),
      y1 = Math.floor(rt.height * to);
    rt.scissorTest = to - from < 1;
    rt.scissor.set(0, y0, rt.width, y1 - y0);
    gl.autoClear = false;
    gl.setRenderTarget(rt);
    gl.render(this.scene, this.cam);
    gl.setRenderTarget(was);
    gl.autoClear = auto;
  }

  private airWas: number[] = [];
  /** Whether the panorama would look different now from when it was last drawn: by a level of the picture (1 / 256 of any of
   * its parts), or the sun a tenth of a degree on (a texel of it is 1.4). */
  private stirred(): boolean {
    const now: number[] = [];
    for (const k of ["sun", "day", "dusk", "haze", "sig", "zen", "hor", "glow", "city", "mist"]) {
      const v = this.airMat.uniforms[k].value as number | THREE.Vector3;
      if (typeof v === "number") now.push(v);
      else now.push(v.x, v.y, v.z);
    }
    const was = this.airWas;
    if (was.length && now.every((v, i) => Math.abs(v - was[i]) <= (i < 3 ? 0.0017 : Math.abs(was[i]) / 256)))
      return false;
    this.airWas = now;
    return true;
  }

  private col(u: Record<string, THREE.IUniform>, k: string, c: THREE.Color): void {
    (u[k].value as THREE.Vector3).set(c.r, c.g, c.b);
  }

  /** The hour of `S` at match time `time`. `whole`: all of it now (a new match, a jump in time). */
  update(S: DayState, time: number, whole = false): void {
    const O = S.dome,
      A = this.airMat.uniforms,
      C = this.cloudMat.uniforms,
      D = this.dome.uniforms;
    if (whole || this.frame++ % this.every === 0) {
      A.sun.value.copy(S.sun);
      A.day.value = O.day;
      A.dusk.value = O.dusk;
      A.haze.value = O.haze;
      A.sig.value = this.th.sky?.dusk ? S.sig : 0;
      this.col(A, "zen", O.top);
      this.col(A, "hor", O.horizon);
      this.col(A, "glow", O.glow);
      this.col(A, "city", O.city);
      const mist = this.th.sky?.haze;
      this.col(A, "mist", new THREE.Color(mist?.color ?? "#000000").convertSRGBToLinear().multiplyScalar(S.sig));
      if (this.stirred() || whole) this.draw(this.airMat, this.air);
    }
    const wind = new THREE.Vector2(WIND[0] * time, WIND[1] * time);
    const begin = () => {
      const m = this.maps[2];
      m.wind.copy(wind);
      C.wind.value.copy(wind);
      C.light.value.copy(O.cloudDir);
      C.cover.value = O.cover;
      C.cirrus.value = O.cirrus;
      C.turn.value = time * 0.0011;
    };
    const next = () => {
      this.maps.push(this.maps.shift()!);
      this.at = 0;
    };
    if (whole)
      for (let i = 0; i < 2; i++) {
        begin();
        this.draw(this.cloudMat, this.maps[2].rt);
        next();
      }
    else {
      if (this.at === 0) begin();
      this.draw(this.cloudMat, this.maps[2].rt, this.at / this.strips, (this.at + 1) / this.strips);
      if (++this.at >= this.strips) next();
    }
    const [a, b] = this.maps;
    D.tC0.value = a.rt.texture;
    D.tC1.value = b.rt.texture;
    D.blend.value = this.at / this.strips;
    D.carry.value.set(
      (wind.x - a.wind.x) / CARRY,
      (wind.y - a.wind.y) / CARRY,
      (wind.x - b.wind.x) / CARRY,
      (wind.y - b.wind.y) / CARRY,
    );
    D.level.value = S.skyLevel;
    D.time.value = time;
    D.sun.value.copy(S.sun);
    D.moon.value.copy(S.moon);
    this.col(D, "sunCol", O.sunCol);
    this.col(D, "moonCol", O.moonCol);
    this.col(D, "cloudSun", O.cloudSun);
    this.col(D, "cloudSky", O.cloudSky);
    D.cloudDir.value.copy(O.cloudDir);
    this.col(D, "ground", O.ground);
    D.stars.value = O.stars;
    D.aurora.value = O.aurora;
    // the stars go round with the sun
    const p = this.axis.p;
    const x = new THREE.Vector3(...onPath(p, sunAt(S.hour))),
      y = new THREE.Vector3(...onPath(p, sunAt(S.hour) + 90)),
      z = x.clone().cross(y);
    D.turn.value.set(x.x, x.y, x.z, y.x, y.y, y.z, z.x, z.y, z.z);
  }

  dispose(): void {
    this.air.dispose();
    for (const m of this.maps) m.rt.dispose();
    for (const m of [this.airMat, this.cloudMat, this.dome]) m.dispose();
    this.mesh.geometry.dispose();
    this.quad.geometry.dispose();
  }
}
