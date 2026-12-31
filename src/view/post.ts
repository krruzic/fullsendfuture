// The picture after the scene (docs/handoff/gfx-image.md): the views' linear HDR target -> bloom (what is still very
// bright once exposed and brought to the arena's level, spread down and up a short chain of halved targets) -> one grade
// pass (haze from the depth, exposure, the arena's level, bloom, AgX, contrast, colour) -> edge AA -> sharpen and scale
// to the canvas. With no AA and no scaling the grade writes the canvas itself (MOBILE, LOW). Split screen is one
// picture here: passes that read neighbours stay inside the pixel's own view.
import * as THREE from "three";
import type { Theme } from "./themes.ts";
import type { DayState } from "./day/state.ts";
import { BLOOM } from "./glow.ts";
import { RAW, STORE } from "./caps.ts";

export type AA = "off" | "fast" | "full";

const quadVert = "varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }";

/** Exposure and the arena's level (Theme.dim, toe): what is only lit comes down, the deep shade a little less; what
 * shines comes down less too, and is held under a ceiling, so a lamp is bright but no pixel is a floodlight. */
const LEVEL = /* glsl */ `
uniform vec4 expo;
uniform vec4 tone; // the mids' level, the deep shade's, the player's brightness, the highlights'
vec3 level(vec3 c, float e) {
  c *= e;
  float top = max(c.r, max(c.g, c.b));
  c *= mix(mix(tone.y, tone.x, smoothstep(0.0, 0.12, top)), tone.w, smoothstep(1.5, 9.0, top));
  top = max(c.r, max(c.g, c.b));
  float over = max(top - ${BLOOM.shoulder.toFixed(2)}, 0.0), room = ${(BLOOM.ceiling - BLOOM.shoulder).toFixed(2)};
  return c * ((top - over + over * room / (over + room)) / max(top, 1e-4));
}
// the share of a pixel that glows: nothing under the threshold, a soft knee over it
vec3 glows(vec3 c) {
  float l = max(c.r, max(c.g, c.b));
  float s = clamp(l - ${(BLOOM.threshold - BLOOM.knee).toFixed(2)}, 0.0, ${(2 * BLOOM.knee).toFixed(2)});
  return c * (max(s * s / ${(4 * BLOOM.knee).toFixed(2)}, l - ${BLOOM.threshold.toFixed(2)}) / max(l, 1e-4));
}
// (a pixel that is not a number, an interpolant past its end or this card's driver, would spread as a black square)
bool bad(vec3 c) { return any(equal(floatBitsToUint(c) & 0x7f800000u, uvec3(0x7f800000u))); }
`;

const CELL = /* glsl */ `
uniform vec2 cells; // the views across and down
vec2 cellOf(vec2 uv) { return min(floor(uv * cells), cells - 1.0); }
vec2 inCell(vec2 uv, vec2 cell, vec2 px) { return clamp(uv, (cell + 0.5 * px * cells) / cells, (cell + 1.0 - 0.5 * px * cells) / cells); }
`;

const brightFrag = /* glsl */ `uniform sampler2D t; uniform vec2 px; varying vec2 vUv;
${LEVEL}${CELL}
void main(){
  vec2 cell = cellOf(vUv);
  int vi = int(cell.x + (cells.y - 1.0 - cell.y) * cells.x);
  float e = expo[vi];
  vec4 sum = vec4(0.0);
  for (int i = 0; i < 4; i++) {
    vec2 o = vec2(i & 1, i >> 1) * 2.0 - 1.0;
    vec3 c = texture2D(t, inCell(vUv + px * o, cell, px)).rgb * UNSTORE;
    if (bad(c)) continue;
    c = glows(level(c, e));
    // (weighted down by its own brightness: a lamp a pixel wide does not flicker the whole glow)
    float w = 1.0 / (1.0 + max(c.r, max(c.g, c.b)));
    sum += vec4(c * w, w);
  }
  gl_FragColor = vec4(sum.rgb / max(sum.a, 1e-4), 1.0); }`;

const downFrag = /* glsl */ `uniform sampler2D t; uniform vec2 px; varying vec2 vUv;
${CELL}
void main(){ vec2 cell = cellOf(vUv);
  vec3 c = texture2D(t, vUv).rgb * 4.0;
  c += texture2D(t, inCell(vUv + px, cell, px)).rgb + texture2D(t, inCell(vUv - px, cell, px)).rgb;
  c += texture2D(t, inCell(vUv + vec2(px.x, -px.y), cell, px)).rgb + texture2D(t, inCell(vUv + vec2(-px.x, px.y), cell, px)).rgb;
  gl_FragColor = vec4(c / 8.0, 1.0); }`;

const upFrag = /* glsl */ `uniform sampler2D t; uniform vec2 px; uniform float k; varying vec2 vUv;
${CELL}
void main(){ vec2 cell = cellOf(vUv); vec3 c = vec3(0.0);
  for (int i = 0; i < 4; i++) {
    vec2 o = vec2(i & 1, i >> 1) * 2.0 - 1.0;
    c += texture2D(t, inCell(vUv + px * o * 0.5, cell, px)).rgb * 2.0;
    c += texture2D(t, inCell(vUv + px * (i < 2 ? vec2(o.x, 0.0) : vec2(0.0, o.x)), cell, px)).rgb;
  }
  gl_FragColor = vec4(c / 12.0, k); }`;

/** The grade is drawn a view at a time: what is one view's own comes with its corners, not looked up at every pixel. */
const gradeVert = /* glsl */ `
attribute float aView;
uniform vec4 expo;
uniform vec4 views[4];
uniform int nViews;
uniform vec4 flash[4];
uniform vec4 warn[4]; // a homing shot on its way: where from in the view (right, up), how strong, how wide
uniform vec4 edge[4]; // a hazard's colour licking in from the view's edges
uniform vec4 camP[4]; uniform vec3 camR[4]; uniform vec3 camU[4]; uniform vec3 camF[4]; // position + near, right and up x the half-angles' tangents, forward
uniform float camFar[4];
uniform vec4 airH;
uniform vec4 pulse; // a blow just taken, a view each
uniform vec4 hit[4]; // where in the view, the blur out of it, the drawn frame (0: none)
varying vec2 vUv; varying vec2 vIn; varying vec3 vRay;
flat varying vec4 vRect, vFlash, vEdge, vEye;
flat varying vec4 vMore; // exposure, far, the air's thickness at the eye, the pulse
flat varying vec4 vHit, vWarn;
void main() {
  int i = int(aView);
  vRect = views[i];
  vUv = vRect.xy + uv * vRect.zw;
  vIn = uv;
  // (three views: the empty quarter)
  if (i >= nViews) { i = 0; vRect = views[0]; vIn = vUv; }
  vec2 q = vIn * 2.0 - 1.0;
  vRay = camF[i] + camR[i] * q.x + camU[i] * q.y;
  vFlash = flash[i];
  vEdge = edge[i];
  vEye = camP[i];
  vHit = hit[i];
  vWarn = warn[i];
  vMore = vec4(expo[i], camFar[i], exp(-max(camP[i].y - airH.x, 0.0) * airH.y), pulse[i]);
  // (nothing lights the haze of a dark level: Theme.under)
  vMore.z *= camP[i].y < airH.w ? 0.12 : 1.0;
  gl_Position = vec4(vUv * 2.0 - 1.0, 0.0, 1.0);
}`;

const gradeFrag = /* glsl */ `
uniform sampler2D tScene;
uniform sampler2D tMask;
uniform sampler2D tDepth;
uniform sampler2D tBloom;
uniform float bloom;
uniform float saturation;
uniform float contrast;
uniform float vignette;
${LEVEL}
uniform vec3 lift;
uniform vec3 gain;
uniform vec4 accentA; uniform vec4 accentB; // the arena's own hues: direction in (blue, red) off grey, how much of the rest stays
uniform vec4 hotAt; uniform float hotR; // the same over one hot thing: where it is, how strong, how wide
uniform vec3 heat; // shimmer over lava: its height, strength, the clock
uniform vec4 airC; uniform vec4 airH; uniform vec4 airS; uniform vec3 airSC; // colour + the most it hides; y0, 1 / h, density; sun dir + g; its colour
varying vec2 vUv; varying vec2 vIn; varying vec3 vRay;
flat varying vec4 vRect, vFlash, vEdge, vEye;
flat varying vec4 vMore;
flat varying vec4 vHit, vWarn;
// AgX (Troy Sobotka's display transform, Benjamin Wrensch's fit): bright colours run to white the way film does
// instead of clipping to neon, the toe keeps detail in the shade
vec3 agx(vec3 c) {
  c = mat3(0.842479062253094, 0.0423282422610123, 0.0423756549057051, 0.0784335999999992, 0.878468636469772, 0.0784336,
    0.0792237451477643, 0.0791661274605434, 0.879142973793104) * max(c, vec3(1e-7));
  vec3 x = clamp((log2(max(c, vec3(1e-7))) + 12.47393) / 16.5, 0.0, 1.0);
  vec3 x2 = x * x, x4 = x2 * x2;
  return 15.5 * x4 * x2 - 40.14 * x4 * x + 31.96 * x4 - 6.868 * x2 * x + 0.4298 * x2 + 0.1191 * x - 0.00232;
}
vec3 agxOut(vec3 c) {
  c = mat3(1.19687900512017, -0.0528968517574562, -0.0529716355144438, -0.0980208811401368, 1.15190312990417, -0.0980434501171241,
    -0.0990297440797205, -0.0989611768448433, 1.15107367264116) * c;
  // (AgX's own 2.2 and the sRGB curve in one power; the curve's straight foot, below 0.0727 here, only where it is)
  c = max(c, vec3(0.0));
  vec3 s = 1.055 * pow(c, vec3(2.2 / 2.4)) - 0.055;
  vec3 foot = step(c, vec3(0.07268));
  return foot == vec3(0.0) ? s : mix(s, pow(c, vec3(2.2)) * 12.92, foot);
}
float h12(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
void main() {
  vec2 p = vIn;
  float nr = vEye.w, fr = vMore.y;
  vec2 at = vUv;
  if (heat.y > 0.0) {
    float zh = nr * fr / max(fr - texture2D(tDepth, vUv).r * (fr - nr), 1e-4);
    float y = vEye.y - heat.x + vRay.y * zh;
    float k = heat.y * smoothstep(9.0, 0.5, y) * smoothstep(-1.5, 0.0, y) * smoothstep(8.0, 32.0, zh);
    vec2 o = vec2(sin(p.y * 95.0 - heat.z * 9.0 + 2.0 * sin(p.x * 31.0 + heat.z * 2.3)), 0.6 * sin(p.x * 70.0 + p.y * 40.0 - heat.z * 7.0));
    at = clamp(vUv + o * k * 0.0017 * vRect.zw, vRect.xy + 1e-3, vRect.xy + vRect.zw - 1e-3);
  }
  if (hotAt.w > 0.0) {
    vec3 ray = vRay, to = hotAt.xyz - vEye.xyz;
    float t = dot(to, ray) / dot(ray, ray);
    vec3 q = (ray * t - to) / hotR;
    float k = t > 0.5 ? hotAt.w * exp(-dot(q.xz, q.xz) * 5.0) * smoothstep(-0.3, 0.25, q.y) * smoothstep(1.7, 0.4, q.y) / t : 0.0;
    if (k > 0.002) {
      vec2 o = vec2(sin(q.y * 26.0 - heat.z * 13.0 + 3.0 * sin(q.x * 9.0 + q.z * 9.0)), 0.5 * sin(q.x * 21.0 + q.z * 17.0 - heat.z * 11.0));
      at = clamp(at + o * k * 0.013 * vRect.zw, vRect.xy + 1e-3, vRect.xy + vRect.zw - 1e-3);
    }
  }
  vec4 src = texture2D(tScene, at);
  if (vMore.w > 0.0) {
    // a blow: the colours part toward the view's edges
    vec2 o = (p - 0.5) * dot(p - 0.5, p - 0.5) * vMore.w * 0.025 * vRect.zw;
    vec2 lo = vRect.xy + 1e-3, hi = vRect.xy + vRect.zw - 1e-3;
    src.r = texture2D(tScene, clamp(at + o, lo, hi)).r;
    src.b = texture2D(tScene, clamp(at - o, lo, hi)).b;
  }
  if (vHit.z > 0.0) {
    // the view rushes out from the blow; its middle, and whatever is near it, stays sharp
    vec2 from = vHit.xy - p;
    float far = smoothstep(0.12, 0.6, length(from)) * vHit.z;
    vec2 lo = vRect.xy + 1e-3, hi = vRect.xy + vRect.zw - 1e-3;
    vec3 sum = src.rgb;
    float jog = h12(gl_FragCoord.xy);
    for (int i = 1; i < 7; i++) sum += min(texture2D(tScene, clamp(at + from * vRect.zw * (float(i) - jog) * 0.028 * far, lo, hi)).rgb, vec3(16.0));
    src.rgb = sum / 7.0;
  }
  // (a pixel that is not a number takes a neighbour's)
  for (int i = 0; i < 4 && bad(src.rgb); i++)
    src = texelFetch(tScene, ivec2(gl_FragCoord.xy) + ivec2(i < 2 ? 1 - 2 * i : 0, i < 2 ? 0 : 5 - 2 * i), 0);
  vec3 hdr = bad(src.rgb) ? vec3(0.0) : src.rgb * UNSTORE;
  // (src/view/carMask.ts)
  float car = 1.0 - (APART ? texture2D(tMask, at).r : clamp(src.a, 0.0, 1.0));
  float z = nr * fr / max(fr - texture2D(tDepth, at).r * (fr - nr), 1e-4);
  if (airH.z > 0.0) {
    // the air: an exponential height haze between the eye and what is there, lit toward the sun / moon
    vec3 ray = vRay;
    float len = length(ray);
    float dist = min(z * len, 700.0);
    ray /= len;
    float dy = ray.y * dist * airH.y;
    float od = airH.z * vMore.z * (abs(dy) > 1e-3 ? (1.0 - exp(-clamp(dy, -8.0, 40.0))) / dy : 1.0) * max(dist - 24.0, 0.0);
    float g = airS.w, mu = dot(ray, airS.xyz);
    float ph = (1.0 - g) * (1.0 - g) * (1.0 - g) / pow(max(1.0 + g * g - 2.0 * g * mu, 1e-3), 1.5);
    hdr = mix(hdr, airC.rgb + airSC * ph, (1.0 - exp(-od)) * airC.a * (1.0 - 0.6 * car));
  }
  // a rival far down the straight stands out of the dark a little
  hdr *= 1.0 + 1.1 * car * smoothstep(35.0, 110.0, z);
  hdr = level(hdr, vMore.x);
  // (what glows is spread, not added)
  hdr += (texture2D(tBloom, vUv).rgb - glows(hdr)) * bloom;
  hdr *= tone.z;
  // per-arena grade in linear: highlight tint (gain), a tint in the shade (lift)
  hdr = hdr * gain + lift * (1.0 - clamp(hdr * 3.0, 0.0, 1.0)) * 0.12;
  vec2 dv = p - 0.5;
  hdr *= 1.0 - dot(dv, dv) * (vignette + 0.9 * vMore.w);
  // the look, on AgX's log-ish values: contrast about middle grey, saturation
  vec3 c = agx(hdr);
  // (an S about the middle: shade goes down and lights go up; a plain power only pulls everything down, flat)
  c = clamp(c, 0.0, 1.0);
  vec3 up = step(0.5, c), bend = 0.5 * pow(mix(2.0 * c, 2.0 - 2.0 * c, up), vec3(contrast));
  c = mix(bend, 1.0 - bend, up);
  // colour: the arena's one or two hues keep theirs, the others give some up; none of that on a car; and colour goes
  // out of the shade, as it does for an eye at night
  float lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
  vec2 hue = normalize(vec2(c.b, c.r) - c.g + 1e-4);
  float own = max(smoothstep(accentA.z, 1.0, dot(hue, accentA.xy)), smoothstep(accentB.z, 1.0, dot(hue, accentB.xy)));
  float keep = mix(mix(accentA.w, 1.0, own), 1.0, car);
  c = mix(vec3(lum), c, saturation * keep * mix(mix(0.7, 1.0, car), 1.0, smoothstep(0.05, 0.4, lum)));
  c = agxOut(c);
  if (vHit.w > 0.0) {
    // the drawn frame: cars and fire white on black, streaks out of the blow; then its negative, on paper
    vec2 d = (p - vHit.xy) * vec2(abs(dFdy(p.y) / dFdx(p.x)), 1.0);
    float r = length(d), turn = atan(d.y, d.x) * 14.0;
    float n = h12(vec2(floor(turn), vHit.w * 7.0)), in1 = abs(fract(turn) - 0.5);
    float streak = step(0.55, n) * step(in1, 0.5 * smoothstep(0.1 + 0.25 * n, 0.9, r));
    float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
    float on = max(max(step(0.5, car), smoothstep(0.7, 0.8, l)), streak);
    c = vHit.w < 1.5 ? mix(vec3(0.03, 0.03, 0.05) + 0.16 * l, vec3(0.95, 0.93, 0.88), on)
      : mix(vec3(0.8, 0.78, 0.73) - 0.25 * (1.0 - l), vec3(0.04, 0.04, 0.06), on);
  }
  // damage flash: a red rim
  c = mix(c, vFlash.rgb, vFlash.a * smoothstep(0.18, 0.5, max(abs(dv.x), abs(dv.y))));
  if (vEdge.a > 0.0) {
    float along = abs(dv.x) > abs(dv.y) ? dv.y : dv.x + 1.7;
    float lick = 0.5 + 0.28 * sin(along * 33.0 + heat.z * 4.1) + 0.22 * sin(along * 61.0 - heat.z * 6.7);
    c = mix(c, vEdge.rgb, vEdge.a * smoothstep(0.4 - 0.1 * lick, 0.54, max(abs(dv.x), abs(dv.y))));
  }
  if (vWarn.z > 0.0) {
    // only the edge, and most of it on the side the shot comes from
    float from = smoothstep(-0.1, 0.95, dot(dv, vWarn.xy) / max(length(dv), 1e-3));
    float rim = smoothstep(0.47 - vWarn.w * mix(0.05, 0.14, from), 0.51, max(abs(dv.x), abs(dv.y)));
    c = mix(c, vec3(1.0, 0.06, 0.03), vWarn.z * mix(0.35, 1.0, from) * rim);
  }
  // (half a step of noise: no bands in dark skies and haze)
  c += (h12(gl_FragCoord.xy) - 0.5) / 255.0;
  gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
}
`;

// edge AA on the finished picture (after Timothy Lottes' FXAA 3.11): finds the edge's ends along it and shifts the pixel
// by where it stands between them. What multisampling does not see: speculars, thin bright lines, sprites, cut-outs
const edgeFrag = /* glsl */ `uniform sampler2D t; uniform vec2 px; uniform float sub; varying vec2 vUv;
float L(vec2 uv) { return dot(texture2D(t, uv).rgb, vec3(0.299, 0.587, 0.114)); }
void main(){
  vec4 mid = texture2D(t, vUv);
  float m = dot(mid.rgb, vec3(0.299, 0.587, 0.114));
  float n = L(vUv + vec2(0.0, px.y)), s = L(vUv - vec2(0.0, px.y)), e = L(vUv + vec2(px.x, 0.0)), w = L(vUv - vec2(px.x, 0.0));
  float hi = max(m, max(max(n, s), max(e, w))), lo = min(m, min(min(n, s), min(e, w)));
  float range = hi - lo;
  if (range < max(0.045, hi * 0.14)) { gl_FragColor = mid; return; }
  float ne = L(vUv + px), sw = L(vUv - px), nw = L(vUv + vec2(-px.x, px.y)), se = L(vUv + vec2(px.x, -px.y));
  bool flatE = abs(nw + sw - 2.0 * w) + 2.0 * abs(n + s - 2.0 * m) + abs(ne + se - 2.0 * e)
    >= abs(nw + ne - 2.0 * n) + 2.0 * abs(w + e - 2.0 * m) + abs(sw + se - 2.0 * s);
  float a = flatE ? s : w, b = flatE ? n : e;
  float ga = abs(a - m), gb = abs(b - m);
  float stepL = flatE ? px.y : px.x;
  float g = 0.25 * max(ga, gb), avg;
  if (ga >= gb) { stepL = -stepL; avg = 0.5 * (a + m); } else avg = 0.5 * (b + m);
  vec2 q = vUv + (flatE ? vec2(0.0, stepL * 0.5) : vec2(stepL * 0.5, 0.0));
  vec2 o = flatE ? vec2(px.x, 0.0) : vec2(0.0, px.y);
  vec2 p1 = q - o, p2 = q + o;
  float d1 = 0.0, d2 = 0.0; bool r1 = false, r2 = false;
  for (int i = 0; i < 9; i++) {
    float k = i < 4 ? 1.0 : i < 7 ? 2.0 : 4.0;
    if (!r1) { d1 = L(p1) - avg; r1 = abs(d1) >= g; if (!r1) p1 -= o * k; }
    if (!r2) { d2 = L(p2) - avg; r2 = abs(d2) >= g; if (!r2) p2 += o * k; }
    if (r1 && r2) break;
  }
  float l1 = flatE ? vUv.x - p1.x : vUv.y - p1.y, l2 = flatE ? p2.x - vUv.x : p2.y - vUv.y;
  float off = ((l1 < l2 ? d1 : d2) < 0.0) != (m < avg) ? 0.5 - min(l1, l2) / (l1 + l2) : 0.0;
  float all = (2.0 * (n + s + e + w) + ne + nw + se + sw) / 12.0;
  float f = smoothstep(0.0, 1.0, clamp(abs(all - m) / range, 0.0, 1.0));
  off = max(off, f * f * sub);
  gl_FragColor = texture2D(t, vUv + (flatE ? vec2(0.0, off * stepL) : vec2(off * stepL, 0.0)));
}`;

// to the canvas: averaged down when the picture is larger, then sharpened by how much room its neighbours leave
// (after AMD's CAS: no halo on an edge that is sharp already)
const outFrag = /* glsl */ `uniform sampler2D t; uniform vec2 to; uniform float down; uniform float sharp; varying vec2 vUv;
vec3 S(vec2 uv) { return texture2D(t, uv).rgb; }
void main(){
  vec2 q = to * 0.25;
  vec3 c = down > 0.5 ? 0.25 * (S(vUv + q) + S(vUv - q) + S(vUv + vec2(q.x, -q.y)) + S(vUv + vec2(-q.x, q.y))) : S(vUv);
  vec3 n = S(vUv + vec2(0.0, to.y)), s = S(vUv - vec2(0.0, to.y)), e = S(vUv + vec2(to.x, 0.0)), w = S(vUv - vec2(to.x, 0.0));
  vec3 lo = min(c, min(min(n, s), min(e, w))), hi = max(c, max(max(n, s), max(e, w)));
  float room = sqrt(clamp(min(lo.g, 1.0 - hi.g) / max(hi.g, 1e-3), 0.0, 1.0));
  float k = -room * sharp * 0.2;
  gl_FragColor = vec4(clamp((c + (n + s + e + w) * k) / (1.0 + 4.0 * k), 0.0, 1.0), 1.0);
}`;

export interface PostSize {
  /** The scene's size, and the canvas's. */
  w: number;
  h: number;
  cw: number;
  ch: number;
  aa: AA;
}

export class Post {
  readonly u: Record<string, THREE.IUniform>;
  private scene = new THREE.Scene();
  private cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private quad: THREE.Mesh;
  /** A quad a view. */
  private quads = new THREE.BufferGeometry();
  private whole = new THREE.PlaneGeometry(2, 2);
  /** One triangle over everything: no seam down the middle, whose pixels two would each shade. Not for the bloom: there
   * a pixel may lie exactly between two views, and the last bit of vUv says whose it is. */
  private tri = new THREE.BufferGeometry();
  private grade: THREE.ShaderMaterial;
  private bright: THREE.ShaderMaterial;
  private down: THREE.ShaderMaterial;
  private up: THREE.ShaderMaterial;
  private edge: THREE.ShaderMaterial;
  private out: THREE.ShaderMaterial;
  /** The bloom's chain: a quarter of the scene, then halves. */
  private chain: THREE.WebGLRenderTarget[] = [];
  /** The graded picture (before / after edge AA) when it is not written to the canvas at once. */
  private pic: (THREE.WebGLRenderTarget | null)[] = [null, null];
  private size: PostSize = { w: 4, h: 4, cw: 4, ch: 4, aa: "off" };
  private spread: number = BLOOM.spread;
  private cells = new THREE.Vector2(1, 1);

  constructor(
    private gl: THREE.WebGLRenderer,
    look: { saturation: number; contrast: number; vignette: number },
    /** Half-float pictures (src/view/caps.ts); without them the scene comes as a share of its light in 8 bits. */
    private float: boolean,
    /** The car mask is the scene target's second picture (src/view/packed.ts). */
    private apart: boolean,
  ) {
    const four = <T>(f: () => T) => [0, 1, 2, 3].map(f);
    const shared = { expo: { value: new THREE.Vector4(1, 1, 1, 1) }, tone: { value: new THREE.Vector4(1, 1, 1, 1) } };
    const cells = { value: this.cells };
    const mat = (fragmentShader: string, uniforms: Record<string, THREE.IUniform>, more = {}) =>
      new THREE.ShaderMaterial({
        vertexShader: quadVert,
        fragmentShader: `${RAW}const float UNSTORE = ${(float ? 1 : 1 / STORE).toFixed(3)};\nconst bool APART = ${apart};\n${fragmentShader}`,
        uniforms,
        depthTest: false,
        depthWrite: false,
        ...more,
      });
    this.u = {
      ...shared,
      tScene: { value: null },
      tMask: { value: null },
      tDepth: { value: null },
      tBloom: { value: null },
      bloom: { value: BLOOM.strength },
      camP: { value: four(() => new THREE.Vector4()) },
      camR: { value: four(() => new THREE.Vector3()) },
      camU: { value: four(() => new THREE.Vector3()) },
      camF: { value: four(() => new THREE.Vector3()) },
      camFar: { value: [1, 1, 1, 1] },
      airC: { value: new THREE.Vector4() },
      airH: { value: new THREE.Vector4() },
      airS: { value: new THREE.Vector4(0, 1, 0, 0) },
      airSC: { value: new THREE.Vector3() },
      saturation: { value: look.saturation },
      contrast: { value: look.contrast },
      vignette: { value: look.vignette },
      lift: { value: new THREE.Color(0, 0, 0) },
      gain: { value: new THREE.Color(1, 1, 1) },
      accentA: { value: new THREE.Vector4(1, 0, 2, 1) },
      accentB: { value: new THREE.Vector4(1, 0, 2, 1) },
      views: { value: four(() => new THREE.Vector4(0, 0, 1, 1)) },
      nViews: { value: 1 },
      edge: { value: four(() => new THREE.Vector4()) },
      warn: { value: four(() => new THREE.Vector4()) },
      pulse: { value: new THREE.Vector4() },
      hit: { value: four(() => new THREE.Vector4(0.5, 0.5, 0, 0)) },
      hotAt: { value: new THREE.Vector4() },
      hotR: { value: 1 },
      heat: { value: new THREE.Vector3() },
      flash: { value: four(() => new THREE.Vector4(0.8, 0.05, 0.02, 0)) },
    };
    const px = () => ({ value: new THREE.Vector2() });
    this.grade = mat(gradeFrag, this.u, { vertexShader: gradeVert });
    this.bright = mat(brightFrag, { ...shared, cells, t: this.u.tScene, px: px() });
    this.down = mat(downFrag, { cells, t: { value: null }, px: px() });
    this.up = mat(
      upFrag,
      { cells, t: { value: null }, px: px(), k: { value: 0.5 } },
      { transparent: true, blending: THREE.NormalBlending },
    );
    this.edge = mat(edgeFrag, { t: { value: null }, px: px(), sub: { value: 0.4 } });
    this.out = mat(outFrag, { t: { value: null }, to: px(), down: { value: 0 }, sharp: { value: 0.4 } });
    this.tri.setAttribute("position", new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    this.tri.setAttribute("uv", new THREE.Float32BufferAttribute([0, 0, 2, 0, 0, 2], 2));
    this.quad = new THREE.Mesh(this.whole, this.grade);
    const each = [0, 1, 2, 3];
    const put = (name: string, of: number[], n: number) =>
      this.quads.setAttribute(name, new THREE.Float32BufferAttribute(of, n));
    const corners = [0, 0, 1, 0, 1, 1, 0, 1];
    put("position", new Array(48).fill(0) as number[], 3);
    put(
      "uv",
      each.flatMap(() => corners),
      2,
    );
    put(
      "aView",
      each.flatMap((i) => [i, i, i, i]),
      1,
    );
    this.quads.setIndex(each.flatMap((i) => [0, 1, 2, 0, 2, 3].map((k) => i * 4 + k)));
    this.quad.frustumCulled = false;
    this.scene.add(this.quad);
  }

  setTheme(th: Theme): void {
    const U = this.u;
    const [strength, spread] = th.bloom ?? [BLOOM.strength, BLOOM.spread];
    U.bloom.value = strength;
    this.spread = spread;
    const lin3 = (h: string) => new THREE.Color(h);
    const A = th.air;
    (U.airH.value as THREE.Vector4).set(A?.y0 ?? 0, 1 / (A?.h ?? 1), A?.density ?? 0, th.under?.y ?? -1e4);
    if (A) {
      const c = lin3(A.color);
      (U.airC.value as THREE.Vector4).set(c.r, c.g, c.b, A.max ?? 0.85);
      const d = new THREE.Vector3(...(A.sun?.dir ?? [0, 1, 0])).normalize();
      (U.airS.value as THREE.Vector4).set(d.x, d.y, d.z, A.sun?.g ?? 0);
      const sc = lin3(A.sun?.color ?? "#000000");
      (U.airSC.value as THREE.Vector3).set(sc.r, sc.g, sc.b);
    }
    const stops = th.dim ?? 0;
    const tone = U.tone.value as THREE.Vector4;
    tone.x = 2 ** -stops;
    tone.y = 2 ** (-stops * (th.toe ?? 0.55));
    tone.w = 2 ** (-stops * BLOOM.highlights);
    // (on AgX's own flat curve: its look needs more of both than a clamped picture did)
    U.saturation.value = th.saturation * 1.32;
    U.contrast.value = th.contrast * 1.4;
    (U.lift.value as THREE.Color).set(th.lift);
    (U.gain.value as THREE.Color).set(th.gain).convertSRGBToLinear();
    const [a, b] = th.accents ?? [];
    this.accent(U.accentA.value as THREE.Vector4, a, th.rest ?? 0.75);
    this.accent(U.accentB.value as THREE.Vector4, b ?? a, th.rest ?? 0.75);
  }

  /** The grade and the haze of the hour (src/view/day/state.ts). */
  daily(S: DayState): void {
    const U = this.u;
    const A = S.air;
    if (A.density > 0) {
      (U.airH.value as THREE.Vector4).z = A.density;
      (U.airC.value as THREE.Vector4).set(A.color.r, A.color.g, A.color.b, A.max);
      (U.airS.value as THREE.Vector4).set(A.dir.x, A.dir.y, A.dir.z, A.g);
      (U.airSC.value as THREE.Vector3).set(A.sun.r, A.sun.g, A.sun.b);
    }
    const tone = U.tone.value as THREE.Vector4;
    tone.x = 2 ** -S.dim;
    tone.y = 2 ** (-S.dim * S.toe);
    tone.w = 2 ** (-S.dim * BLOOM.highlights);
    U.saturation.value = S.saturation * 1.32;
    U.contrast.value = S.contrast * 1.4;
    (U.lift.value as THREE.Color).copy(S.lift);
    (U.gain.value as THREE.Color).copy(S.gain);
    (U.accentA.value as THREE.Vector4).w = (U.accentB.value as THREE.Vector4).w = S.rest;
  }

  /** A hue as the grade compares it; no hue: everything keeps its colour. */
  private accent(v: THREE.Vector4, hex: string | undefined, rest: number): void {
    if (!hex) return void v.set(1, 0, 2, 1);
    const n = parseInt(hex.slice(1), 16);
    const g = (n >> 8) & 255;
    const x = (n & 255) - g,
      y = (n >> 16) - g;
    const l = Math.hypot(x, y) || 1;
    v.set(x / l, y / l, 0.55, rest);
  }

  /** `views`: how many the scene target holds (the bloom keeps to each one's part). */
  resize(s: PostSize, views: number): void {
    this.cells.set(views > 2 ? 2 : 1, views > 1 ? 2 : 1);
    const o = this.size;
    if (s.w === o.w && s.h === o.h && s.cw === o.cw && s.ch === o.ch && s.aa === o.aa && this.chain.length) return;
    this.size = { ...s };
    // the coarsest level is some 30 rows high whatever the resolution: the glow is as wide on any screen
    const n = Math.max(2, Math.min(6, Math.round(Math.log2(s.h / 4 / BLOOM.rows)) + 1));
    while (this.chain.length > n) this.chain.pop()!.dispose();
    while (this.chain.length < n)
      this.chain.push(
        new THREE.WebGLRenderTarget(4, 4, {
          depthBuffer: false,
          ...(this.apart
            ? { format: THREE.RGBFormat, type: THREE.UnsignedInt101111Type }
            : this.float
              ? { type: THREE.HalfFloatType }
              : { colorSpace: THREE.SRGBColorSpace }),
        }),
      );
    this.chain.forEach((t, i) => t.setSize(Math.max(1, s.w >> (2 + i)), Math.max(1, s.h >> (2 + i))));
    const scaled = s.w !== s.cw || s.h !== s.ch;
    const need = s.aa === "full" || (s.aa === "fast" && scaled) ? 2 : s.aa === "fast" || scaled ? 1 : 0;
    for (let i = 0; i < 2; i++) {
      if (i >= need) {
        this.pic[i]?.dispose();
        this.pic[i] = null;
        continue;
      }
      this.pic[i] ??= new THREE.WebGLRenderTarget(4, 4, { depthBuffer: false });
      this.pic[i]!.setSize(s.w, s.h);
    }
  }

  private shape(m: THREE.ShaderMaterial): THREE.BufferGeometry {
    return m === this.grade ? this.quads : m === this.edge || m === this.out ? this.tri : this.whole;
  }

  /** Where the finished picture goes instead of the canvas (photo mode). */
  private to: THREE.WebGLRenderTarget | null = null;

  private pass(m: THREE.ShaderMaterial, into: THREE.WebGLRenderTarget | null): void {
    const to = into ?? this.to;
    this.quad.material = m;
    this.quad.geometry = this.shape(m);
    this.gl.setRenderTarget(to);
    if (!to) this.gl.setViewport(0, 0, this.size.cw, this.size.ch);
    this.gl.render(this.scene, this.cam);
  }

  /** What run() draws, to compile it by: `last`, those that may be the one on the canvas. */
  samples(): { all: THREE.Scene; last: THREE.Scene } {
    const sheet = (mats: THREE.ShaderMaterial[]) => {
      const s = new THREE.Scene();
      for (const m of mats) s.add(new THREE.Mesh(this.shape(m), m));
      return s;
    };
    const last = [this.grade, this.edge, this.out];
    return { all: sheet([this.bright, this.down, this.up, this.grade, this.edge]), last: sheet(last) };
  }

  /** From the scene's target to the canvas, or `to` a target of the canvas's size. */
  run(target: THREE.WebGLRenderTarget, to: THREE.WebGLRenderTarget | null = null): void {
    this.to = to;
    const s = this.size;
    const U = this.u;
    U.tScene.value = target.texture;
    if (this.apart) U.tMask.value = target.textures[1];
    U.tDepth.value = target.depthTexture;
    const at = (m: THREE.ShaderMaterial, t: THREE.WebGLRenderTarget) => {
      m.uniforms.t.value = t.texture;
      (m.uniforms.px.value as THREE.Vector2).set(1 / t.width, 1 / t.height);
    };
    const C = this.chain;
    if (U.bloom.value > 0) {
      (this.bright.uniforms.px.value as THREE.Vector2).set(1 / s.w, 1 / s.h);
      this.pass(this.bright, C[0]);
      for (let i = 1; i < C.length; i++) {
        at(this.down, C[i - 1]);
        this.pass(this.down, C[i]);
      }
      this.up.uniforms.k.value = this.spread;
      for (let i = C.length - 1; i > 0; i--) {
        at(this.up, C[i]);
        this.pass(this.up, C[i - 1]);
      }
    }
    U.tBloom.value = C[0].texture;
    const n = U.nViews.value as number;
    // (three views: the fourth quad is the empty quarter)
    if (n === 3) (U.views.value as THREE.Vector4[])[3].set(0.5, 0, 0.5, 0.5);
    this.quads.setDrawRange(0, 6 * (n === 3 ? 4 : n));
    const [a, b] = this.pic;
    this.pass(this.grade, a);
    if (!a) return;
    let last = a;
    if (s.aa !== "off") {
      at(this.edge, a);
      // (multisampled edges are smooth already: only the hard ones left, and no softening of texture)
      this.edge.uniforms.sub.value = s.aa === "full" ? 0.2 : 0.5;
      this.pass(this.edge, b);
      if (!b) return;
      last = b;
    }
    const O = this.out.uniforms;
    O.t.value = last.texture;
    (O.to.value as THREE.Vector2).set(1 / s.cw, 1 / s.ch);
    O.down.value = s.w > s.cw * 1.05 ? 1 : 0;
    O.sharp.value = s.w > s.cw * 1.05 ? 0.35 : s.w < s.cw * 0.98 ? 0.8 : 0.5;
    this.pass(this.out, null);
  }
}
