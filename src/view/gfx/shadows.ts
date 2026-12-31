// Live shadows (docs/handoff/gfx-scene.md). One depth atlas serves every view, as all of it is in the lights' frames:
// - a map of everything that stands still per key light (sun, moon, the Stadium's two towers), fitted to the arena and
//   drawn once, again only when the key moves; it is also what sharpens the bake's own shadows;
// - a coarse map per key of the loose moving things (rounds, mines, wreck pieces), and per car two small fine ones:
//   its shadow from each key, or from the key and the lamp that lights it most. Cleared and drawn once a frame;
// - what stands still as each car's headlights see it (two cars a frame, in turn, by night), and as a blast sees it, six
//   ways, drawn once when it goes off: headVis(), blastVis().
// The key's direct light is not in the base bake (tools/bake.ts <arena>.b): shaders add it times keyVis(). A lamp's is: it
// is taken off the baked light where the lamp's map has the car in the way.
// Where a day goes by (src/view/day) the keys come from outside, by the hour, on every preset: with shadows OFF only the
// still map is there, read by the least of shaders (keyGlsl), as no light map has such an arena's sun in it.
// Edges are as wide as the light's real size makes them at the caster's distance: sharp at a wheel, soft under a bridge. How
// far off a car is is known; for the still map a few comparisons further and further from the surface tell, and only where
// the first taps disagree (almost everywhere they do not, and six reads are all it takes).
import * as THREE from "three";
import type { Arena, ArenaDef } from "../../sim/arena.ts";
import type { CarViews } from "../cars.ts";
import { forReuse } from "../reuse.ts";
import { BEAMS, placesOf, type Culler } from "../cull.ts";
import { CASTER_VERT, type Casters, LOOSE, trio } from "./casters.ts";
import { blockersOf, lampAt, lampsOf, ownKeys, type KeyLight, type Lamp } from "./keys.ts";
import type { Level } from "./settings.ts";
import { KEY_BIT, LAMP_BIT, type LightGrid } from "../lightGrid.ts";

/** Texels: a key's still map (one key, two keys), its loose map, a car's map. */
const SIZE = [
  // (level 0: only where a day goes by, whose sun is in no light map: what stands still, and nothing that moves)
  { still: [2048, 1024], loose: 0, car: 0 },
  { still: [2048, 1536], loose: 1024, car: 256 },
  { still: [4096, 3072], loose: 2048, car: 512 },
] as const;
/** The widest the filter goes (m on the light's plane): the arena's shadows, a car's. */
const WIDE = 0.75,
  NARROW = 0.35;
/** A headlight map: how far to the sides, up and down it looks (tangents, round the beam's middle), from how far behind
 * the lamps (inside the car: a nose against a wall does not see past it), how near and how far (m). */
const HEAD = { side: 1.3, up: 0.35, down: 0.6, back: 1, near: 0.3, far: 80 };
/** One face of a blast's: the tangent it looks to (past 1: room for the filter), how near and how far. */
const FACE = { wide: 1.12, near: 0.3, far: 45 };
/** Dressing with more triangles than this is left out of both. */
const PLAIN = 2000;
/** Half the width of a car's map (m), wings in and out. */
const REACH = [3.3, 4.6];

const v4 = (n: number) => Array.from({ length: n }, () => new THREE.Vector4());
const m4s = (n: number) => Array.from({ length: n }, () => new THREE.Matrix4());

/** Until there is an atlas: something a shadow sampler may be bound to (three.js's own stand-in is not comparable). */
const NONE = new THREE.DepthTexture(1, 1, THREE.UnsignedShortType);
NONE.compareFunction = THREE.LessEqualCompare;
NONE.needsUpdate = true;
// (cached: a match's teardown frees what its materials hold, src/app/game.ts disposeTree; these outlive it)
NONE.userData.cached = true;

/** Shared by every shader that is lit (by reference: one write a frame). */
export const SHADOW_U = {
  tShadow: { value: NONE as THREE.Texture },
  /** Keys: how many; world -> its map (0..1, w); toward it (w 0) or where it is (w 1); colour. */
  uKeyN: { value: 0 },
  /** The filter's reads, its first look's, and maps a point may lie in: the loops' ends as numbers the compiler does not
   * know, or it writes them all out and a shader takes four times as long to compile. */
  uTaps: { value: [16, 6, 2] },
  uKeyM: { value: m4s(2) },
  uKeyP: { value: v4(2) },
  uKeyC: { value: v4(2) },
  /** Map units per metre across (x, y), depth per metre (all over w, w^2 for a key with a place), tangent of the light's
   * half angle. */
  uKeyS: { value: v4(2) },
  /** Cones (3 a key): axis + the cosine it ends at; softness, power. */
  uKeyA: { value: v4(6) },
  uKeyB: { value: v4(6) },
  /** Where in the atlas: scale and offset of each key's still map, its loose map. */
  uStillR: { value: v4(2) },
  uLooseR: { value: v4(2) },
  /** A car's map as a window on its key's: middle and 1 / size (z 0: not in use). Index car * 2 + map. */
  uCarT: { value: v4(8) },
  uCarW: { value: v4(8) },
  /** Its middle's depth on the key's map, its distance from the lamp. */
  uCarZ: { value: new Array<number>(8).fill(0) },
  /** Its lamp: world -> map; place + strength (w 0: none); colour + radius; cone axis + cosine; softness, power. */
  uLampM: { value: m4s(8) },
  uLampP: { value: v4(8) },
  uLampC: { value: v4(8) },
  uLampA: { value: v4(8) },
  uLampB: { value: v4(8) },
  /** Each car's headlight map: world -> map; its place in the atlas (x 0: none). */
  uHeadM: { value: m4s(4) },
  uHeadR: { value: v4(4) },
  /** The first of a blast's six faces in the atlas, the others beside it (x 0: none). */
  uBlastR: { value: v4(4) },
};
export const SHADOW_NAMES = Object.keys(SHADOW_U);

const disc = (n: number) =>
  Array.from({ length: n }, (_, i) => {
    const r = Math.sqrt((i + 0.5) / n),
      a = i * 2.39996323;
    return `vec2(${(Math.cos(a) * r).toFixed(4)}, ${(Math.sin(a) * r).toFixed(4)})`;
  }).join(", ");

/** keyAt(): a key's direction and level at p. keyVis(): how much of it reaches p (normal n). lampShade(): what the cars'
 * lamp shadows leave of the baked light `irr` at p (`kd`, `kl`: where that comes from, and how much of it from there). */
const KEYAT = /* glsl */ `vec3 keyAt(int k, vec3 p, out vec3 L) {
  vec4 P = uKeyP[k];
  if (P.w < 0.5) { L = P.xyz; return uKeyC[k].rgb; }
  vec3 d = P.xyz - p;
  float d2 = dot(d, d);
  L = d * inversesqrt(d2);
  float e = 0.0;
  for (int i = k * 3; i < k * 3 + 3; i++) {
    float t = clamp((dot(-L, uKeyA[i].xyz) - uKeyA[i].w) * uKeyB[i].x, 0.0, 1.0);
    e += uKeyB[i].y * t * t * (3.0 - 2.0 * t);
  }
  return uKeyC[k].rgb * e / d2;
}`;
/** The least there is: the key through the still map, four of the card's own comparisons. */
export const keyGlsl = /* glsl */ `
precision highp sampler2DShadow;
uniform sampler2DShadow tShadow;
uniform mat4 uKeyM[2]; uniform vec4 uKeyP[2]; uniform vec4 uKeyC[2]; uniform vec4 uKeyA[6]; uniform vec4 uKeyB[6]; uniform vec4 uStillR[2];
${KEYAT}
float keyVis(int k, vec3 p, vec3 n, vec3 L, int cars) {
  float sn = sqrt(max(1.0 - dot(n, L) * dot(n, L), 0.0));
  vec4 q = uKeyM[k] * vec4(p + n * (uKeyC[k].w * (0.5 + 1.2 * sn)), 1.0);
  q.xyz /= q.w;
  if (q.x <= 0.0 || q.y <= 0.0 || q.x >= 1.0 || q.y >= 1.0) return 1.0;
  vec4 R = uStillR[k];
  vec2 u = q.xy * R.xy + R.zw, t = 1.1 / vec2(textureSize(tShadow, 0));
  #ifdef LITE
  return textureLod(tShadow, vec3(u, q.z), 0.0);
  #else
  return 0.25 * (textureLod(tShadow, vec3(u + t, q.z), 0.0) + textureLod(tShadow, vec3(u - t, q.z), 0.0)
    + textureLod(tShadow, vec3(u + vec2(t.x, -t.y), q.z), 0.0) + textureLod(tShadow, vec3(u + vec2(-t.x, t.y), q.z), 0.0));
  #endif
}`;
/** (`level` 1: the plain filter, also what cars take on HIGH: their own shade is small and seen moving) */
export const shadowGlsl = (level: Level): string => /* glsl */ `
precision highp sampler2DShadow;
uniform sampler2DShadow tShadow;
uniform int uKeyN; uniform int uTaps[3]; uniform mat4 uKeyM[2]; uniform vec4 uKeyP[2]; uniform vec4 uKeyC[2]; uniform vec4 uKeyS[2];
uniform vec4 uKeyA[6]; uniform vec4 uKeyB[6]; uniform vec4 uStillR[2]; uniform vec4 uLooseR[2];
uniform vec4 uCarT[8]; uniform vec4 uCarW[8]; uniform float uCarZ[8];
uniform mat4 uLampM[8]; uniform vec4 uLampP[8]; uniform vec4 uLampC[8]; uniform vec4 uLampA[8]; uniform vec4 uLampB[8];
uniform mat4 uHeadM[4]; uniform vec4 uHeadR[4]; uniform vec4 uBlastR[4];
#define TAPS ${level > 1 ? 16 : 5}
const vec2 DISC[TAPS] = vec2[TAPS](${disc(level > 1 ? 16 : 5)});
const vec2 RING[6] = vec2[6](${disc(6)});
float shadowTap(vec2 q, float z, vec4 R) { return textureLod(tShadow, vec3(clamp(q * R.xy + R.zw, R.zw + 0.0003, R.zw + R.xy - 0.0003), z), 0.0); }
// q: place in the map (0..1) and depth; r: the disc in map units; R: the map's place in the atlas; cs: its turn
// (the disc's two axes on the atlas once: a read is two sums, the map's edge and the fetch)
float discShadow(vec3 q, vec2 r, vec4 R, vec2 cs) {
  float s = 0.0;
  r *= R.xy;
  vec2 u = cs * r, v = vec2(-cs.y, cs.x) * r, c = q.xy * R.xy + R.zw, lo = R.zw + 0.0003, hi = R.zw + R.xy - 0.0003;
  for (int i = 0; i < min(uTaps[0], TAPS); i++) {
    vec2 d = DISC[i];
    s += textureLod(tShadow, vec3(clamp(c + d.x * u + d.y * v, lo, hi), q.z), 0.0);
  }
  return s / float(min(uTaps[0], TAPS));
}
// the still map. m: map units and depth per metre; size: tangent of the light's half angle
float stillShadow(vec3 q, vec3 m, float size, vec4 R, vec2 cs) {
  ${
    level > 1
      ? `vec2 w = m.xy * ${WIDE.toFixed(2)};
  float s = 0.0;
  for (int i = 0; i < uTaps[1]; i++) s += shadowTap(q.xy + RING[i] * w, q.z - 0.1 * m.z, R);
  if (s < 0.001 || s > 5.999) return s / 6.0;
  // how much of what is in the way is still there 2, 7, 20 metres nearer the light
  float far = 0.0;
  for (int i = 0; i < uTaps[1]; i += 2) {
    vec2 u = q.xy + RING[i] * w * 0.7;
    float o = 1.0 - shadowTap(u, q.z - 0.1 * m.z, R);
    far += o * (1.0 + 3.0 * (1.0 - shadowTap(u, q.z - 2.0 * m.z, R)) + 9.0 * (1.0 - shadowTap(u, q.z - 7.0 * m.z, R)) + 20.0 * (1.0 - shadowTap(u, q.z - 20.0 * m.z, R)));
    s += o * 100.0;
  }
  float n = floor(s / 100.0 + 0.06);
  far = n > 0.0 ? far / n : 3.0;
  return discShadow(q, m.xy * clamp(far * size, 0.06, ${WIDE.toFixed(2)}), R, cs);`
      : `return discShadow(q, m.xy * 0.16, R, cs);`
  }
}
vec2 shadowTurn() { float a = 6.2831853 * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))); return vec2(cos(a), sin(a)); }
${KEYAT}
// (cars: whose shadow may fall here, a bit each)
float keyVis(int k, vec3 p, vec3 n, vec3 L, int cars) {
  vec4 S = uKeyS[k];
  // (off the surface by a texel or so, more the flatter the light strikes: no acne on a lit floor)
  float sn = sqrt(max(1.0 - dot(n, L) * dot(n, L), 0.0));
  vec4 q = uKeyM[k] * vec4(p + n * (uKeyC[k].w * (0.35 + sn)), 1.0);
  q.xyz /= q.w;
  vec3 m = vec3(S.xy / q.w, S.z / (q.w * q.w));
  if (q.x <= 0.0 || q.y <= 0.0 || q.x >= 1.0 || q.y >= 1.0) return 1.0;
  vec2 turn = shadowTurn();
  float s = stillShadow(q.xyz - vec3(0.0, 0.0, 0.03 * m.z), m, S.w, uStillR[k], turn);
  if (s <= 0.0) return 0.0;
  if (uLooseR[k].x > 0.0) s *= textureLod(tShadow, vec3(q.xy * uLooseR[k].xy + uLooseR[k].zw, q.z - 0.06 * m.z), 0.0);
  if (cars == 0) return s;
  // the cars, each in its own window
  vec4 qc = uKeyM[k] * vec4(p + n * 0.025, 1.0);
  qc.xyz /= qc.w;
  // (found first and filtered after, two at most: a compiler that unrolls both loops has half the work)
  ivec2 hit = ivec2(-1);
  for (int i = 0; i < 4; i++) {
    if ((cars >> i & 1) == 0) continue;
    vec4 T = uCarT[i * 2 + k];
    vec2 c = abs((qc.xy - T.xy) * T.zw);
    if (T.z > 0.0 && max(c.x, c.y) < 0.5) hit = ivec2(i, hit.x);
  }
  for (int h = 0; h < uTaps[2]; h++) {
    int i = h == 0 ? hit.x : hit.y;
    if (i < 0) break;
    vec4 T = uCarT[i * 2 + k];
    vec2 c = (qc.xy - T.xy) * T.zw + 0.5;
    float off = max((qc.z - uCarZ[i * 2 + k]) / m.z, 0.4);
    s *= discShadow(vec3(c, qc.z - 0.02 * m.z), m.xy * T.zw * clamp(off * S.w, 0.018, ${NARROW.toFixed(2)}), uCarW[i * 2 + k], turn);
  }
  return s;
}
// The lamps' maps here, the last two of those the point lies in: which (+ 1, 4 bits) and how much is in the way (12), in
// 16 bits each
uint lampTaps(vec3 p, vec3 n, int near) {
  uint o = 0u;
  if (near == 0) return o;
  ivec2 hit = ivec2(-1);
  for (int i = 0; i < 8; i++) {
    if ((near >> i & 1) == 0 || uLampP[i].w <= 0.0) continue;
    vec4 q = uLampM[i] * vec4(p + n * 0.03, 1.0);
    if (q.w > 0.0 && q.x > 0.0 && q.y > 0.0 && q.x < q.w && q.y < q.w) hit = ivec2(i, hit.x);
  }
  for (int h = 0; h < uTaps[2]; h++) {
    int i = h == 0 ? hit.x : hit.y;
    if (i < 0) break;
    vec4 q = uLampM[i] * vec4(p + n * 0.03, 1.0);
    q.xyz /= q.w;
    vec3 d = uLampP[i].xyz - p;
    float d2 = dot(d, d), dl = sqrt(d2);
    // B.z: map units per metre at 1 m; B.w: depth per metre at 1 m
    vec4 B = uLampB[i];
    float r = clamp(max(dl - uCarZ[i], 0.4) * uLampC[i].w / max(uCarZ[i], 1.0), 0.02, ${NARROW.toFixed(2)});
    float s = discShadow(vec3(q.xy, q.z - 0.03 * B.w / d2), vec2(B.z / dl * r), uCarW[i], shadowTurn());
    if (s < 1.0) o |= (uint(i + 1) << 12 | uint((1.0 - s) * 4095.0)) << (16 * h);
  }
  return o;
}
vec3 lampShade(vec3 irr, uint taps, vec3 p, vec3 n, vec3 kd, float kl, float exposure) {
  vec3 cut = vec3(0.0);
  for (int h = 0; h < uTaps[2]; h++) {
    uint t = (taps >> (16 * h)) & 65535u;
    if (t == 0u) continue;
    int i = int(t >> 12) - 1;
    vec4 P = uLampP[i];
    vec3 d = P.xyz - p;
    float d2 = dot(d, d);
    vec3 L = d * inversesqrt(d2);
    float e = exposure * max(dot(n, L), 0.0) / d2;
    vec4 A = uLampA[i], B = uLampB[i];
    if (B.y > 0.0) { float t = clamp((dot(-L, A.xyz) - A.w) * B.x, 0.0, 1.0); e *= B.y * t * t * (3.0 - 2.0 * t); }
    // (a spot whose light comes from elsewhere has a wall between it and this lamp)
    e *= smoothstep(-0.1, 0.45, dot(kd, L)) * smoothstep(0.05, 0.3, kl);
    cut += min(uLampC[i].rgb * e, irr * 0.85) * (float(t & 4095u) / 4095.0) * P.w;
  }
  return max(irr - cut, irr * 0.12);
}
// How much of car i's headlights reaches p (normal n; d: from the lamps to p). The point is lifted off its surface the
// further away it is, as a floor is seen ever flatter; the filter is wide to the sides, where walls end, and thin in height
float headVis(int i, vec3 p, vec3 n, vec3 d) {
  vec4 R = uHeadR[i];
  if (R.x <= 0.0) return 1.0;
  float r = max(length(d), 0.01);
  vec4 q = uHeadM[i] * vec4(p + n * (0.12 + 0.012 * r) - d / r * min(0.3 + 0.01 * r, 0.5 * r), 1.0);
  if (q.w <= ${HEAD.near.toFixed(1)}) return 1.0;
  q.xyz /= q.w;
  vec2 m = min(q.xy, 1.0 - q.xy);
  // (past the map's edge nothing is known: lit, and no line there)
  float k = smoothstep(0.0, 0.06, min(m.x, m.y));
  if (k <= 0.0) return 1.0;
  float j = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))), s = 0.0, sum = 0.0;
  for (int t = 0; t < uTaps[1]; t++) {
    float x = (float(t) + j) / float(uTaps[1]) * 2.0 - 1.0, w = 1.0 - 0.8 * x * x;
    s += w * shadowTap(q.xy + vec2(x * 0.011, 0.0), min(q.z, 1.0), R);
    sum += w;
  }
  return mix(1.0, s / sum, k);
}
// The same of blast i (d: from it to p)
float blastVis(int i, vec3 n, vec3 d) {
  vec4 R = uBlastR[i];
  if (R.x <= 0.0) return 1.0;
  float r = max(length(d), 0.01);
  vec3 v = d + n * (0.15 + 0.04 * r) - d / r * min(0.25 + 0.02 * r, 0.5 * r), a = abs(v);
  // (which face: the longest way; shadows.ts face())
  vec3 c = a.x >= a.y && a.x >= a.z ? vec3(v.z, v.y, v.x) : a.y >= a.z ? vec3(v.x, v.z, v.y) : v;
  float f = (a.x >= a.y && a.x >= a.z ? 0.0 : a.y >= a.z ? 2.0 : 4.0) + (c.z < 0.0 ? 1.0 : 0.0), m = abs(c.z);
  if (m <= ${FACE.near.toFixed(1)}) return 1.0;
  vec2 q = c.xy / m * ${(0.5 / FACE.wide).toFixed(5)} + 0.5, turn = shadowTurn();
  float z = min(${(FACE.far / (FACE.far - FACE.near)).toFixed(6)} * (1.0 - ${FACE.near.toFixed(1)} / m), 1.0), s = 0.0;
  R.z += f * R.x;
  for (int t = 0; t < uTaps[1]; t++) {
    vec2 e = RING[t];
    s += shadowTap(q + vec2(e.x * turn.x - e.y * turn.y, e.x * turn.y + e.y * turn.x) * 0.018, z, R);
  }
  return s / float(uTaps[1]);
}`;

/** Which lamp a map of car `car` shows, and how much of its shadow (eased: lamps change as it drives). */
interface LampSlot {
  lamp: Lamp | null;
  k: number;
}

const tmp = new THREE.Vector3(),
  at = new THREE.Vector3(),
  box = new THREE.Box3();
/** World -> clip of face `f` (0..5: +x, -x, +y, -y, +z, -z) of what is seen from `p`, as blastVis() reads it. */
function face(f: number, p: THREE.Vector3, M: THREE.Matrix4): THREE.Matrix4 {
  const axis = f >> 1,
    way = f & 1 ? -1 : 1,
    e = new Array<number>(16).fill(0);
  const row = (r: number, a: number, k: number, w = 0) => {
    e[r * 4 + a] = k;
    e[r * 4 + 3] = w - k * p.getComponent(a);
  };
  const { near: n, far: q, wide } = FACE;
  row(0, axis === 0 ? 2 : 0, 1 / wide);
  row(1, axis === 1 ? 2 : 1, 1 / wide);
  row(2, axis, (way * (q + n)) / (q - n), (-2 * q * n) / (q - n));
  row(3, axis, way);
  return M.set(...(e as Parameters<THREE.Matrix4["set"]>));
}

/** The moment's lights as the arena shader has them (lit.ts MOMENT_U). */
export interface Moment {
  uCar: { value: THREE.Vector4[] };
  uCarF: { value: THREE.Vector4[] };
  uHead: { value: THREE.Color };
  uBoom: { value: THREE.Vector4[] };
}

const BIAS = new THREE.Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);

export class Shadows {
  keys: KeyLight[] = [];
  private lamps: Lamp[] = [];
  private level: Level = 0;
  private rt: THREE.WebGLRenderTarget | null = null;
  private still = new THREE.Scene();
  private stillMat = new THREE.ShaderMaterial({
    uniforms: { uM: { value: new THREE.Matrix4() } },
    vertexShader: "uniform mat4 uM; void main() { gl_Position = uM * modelMatrix * vec4(position, 1.0); }",
    fragmentShader: "void main() {}",
    side: THREE.DoubleSide,
    colorWrite: false,
  });
  private mats = trio({
    uniforms: { uT: { value: m4s(10) }, uR: { value: v4(10) } },
    vertexShader: `${CASTER_VERT}
      uniform mat4 uT[10]; uniform vec4 uR[10];
      out vec3 vL;
      void main() {
        int car, sub;
        mat4 M = casterMatrix(car, sub);
        int id = car * 2 + sub;
        vec4 q = uT[id] * (M * vec4(position, 1.0));
        vL = q.xyw;
        vec4 R = uR[id];
        // (a map that is not in use this frame: nowhere)
        gl_Position = R.x > 0.0 ? vec4(q.xy * R.xy + R.zw * q.w, q.z, q.w) : vec4(2.0, 2.0, 2.0, 1.0);
      }`,
    // (a map ends at its own edge: its neighbours lie past it)
    fragmentShader: "in vec3 vL; void main() { if (max(abs(vL.x), abs(vL.y)) > vL.z) discard; }",
    colorWrite: false,
  });
  private box = new THREE.Box3();
  private cam = new THREE.Camera();
  private slots: LampSlot[] = Array.from({ length: 8 }, () => ({ lamp: null, k: 0 }));
  /** The lamp each map is on its way to. */
  private want: (Lamp | null)[] = new Array(8).fill(null);
  private frame = 0;
  /** What one frame's shadows leave for the next, to be put back: the lamps, whose turn it is, which maps hold something. */
  remember(): () => void {
    const { frame } = this,
      slots = this.slots.map((s) => ({ ...s })),
      want = [...this.want];
    const maps = [...SHADOW_U.uHeadR.value, ...SHADOW_U.uBlastR.value, ...this.blasts],
      was = maps.map((r) => r.clone());
    return () => {
      this.frame = frame;
      slots.forEach((s, i) => Object.assign(this.slots[i], s));
      want.forEach((l, i) => (this.want[i] = l));
      was.forEach((r, i) => maps[i].copy(r));
    };
  }
  private rects: {
    still: THREE.Vector4[];
    loose: THREE.Vector4[];
    car: THREE.Vector4[];
    head: THREE.Vector4[];
    blast: THREE.Vector4[];
    live: THREE.Vector4;
  } | null = null;
  /** The arena and its smaller dressing, for the headlight and blast maps. */
  private solid = new THREE.Scene();
  /** The same for the headlights, cut to what each has in its beam (Culler.lamp). */
  private beams = new THREE.Scene();
  private cull: Culler | null = null;
  private view = new THREE.Matrix4();
  private seen = new THREE.Frustum();
  /** Where the blast was that each slot's faces show (w 0: none). */
  private blasts = v4(4);
  /** World -> clip of each key. */
  private keyVP = m4s(2);
  private arena: Arena | null = null;
  /** Where the cars' shadows can fall, for the shaders (null: no arena). */
  private grid: LightGrid | null = null;

  constructor(
    private gl: THREE.WebGLRenderer,
    private casters: Casters,
  ) {
    this.cam.matrixAutoUpdate = false;
    this.still.matrixWorldAutoUpdate = false;
    this.solid.matrixWorldAutoUpdate = this.beams.matrixWorldAutoUpdate = false;
    this.still.overrideMaterial = this.solid.overrideMaterial = this.beams.overrideMaterial = this.stillMat;
  }

  private plains: THREE.BufferGeometry[] = [];
  /** `g` by its places alone (cull.ts placesOf): a map needs a fifth of the vertices the picture does. */
  private plain(g: THREE.BufferGeometry, most = false): THREE.BufferGeometry {
    const at = placesOf(g);
    if (!at) return g;
    const p = new THREE.BufferGeometry();
    p.setAttribute("position", g.attributes.position);
    // (the arena's, where its headlights are always on: the largest by far, and drawn most)
    const order = most ? at.slice() : at;
    if (most) forReuse(order, 0, order.length / 3);
    p.setIndex(new THREE.BufferAttribute(order, 1));
    p.boundingBox = g.boundingBox;
    p.boundingSphere = g.boundingSphere;
    this.plains.push(p);
    return p;
  }

  get on(): boolean {
    return this.level > 0 && !!this.rt;
  }
  /** Its keys come from outside, by the hour (src/view/day): setKeys, colour. */
  keyed = false;

  /** A new match: what stands still in it, `extra` beside the arena's own mesh. `baked`: the base bake is there, so the
   * keys are drawn live (without it only the lamps' shadows are). `day`: they follow the hour. */
  setArena(
    arena: Arena,
    mesh: THREE.Mesh,
    extra: THREE.Mesh[],
    level: Level,
    baked: boolean,
    day: boolean,
    cull: Culler | null,
  ): void {
    this.cull = cull;
    const def: ArenaDef = arena.def;
    this.arena = arena;
    this.grid = (mesh.userData.grid as LightGrid | undefined) ?? null;
    this.level = level;
    this.still.clear();
    this.solid.clear();
    this.beams.clear();
    for (const g of this.plains) {
      // (its places are another geometry's: only the index is its own)
      g.deleteAttribute("position");
      g.dispose();
    }
    this.plains = [];
    for (const r of [...SHADOW_U.uHeadR.value, ...SHADOW_U.uBlastR.value, ...this.blasts]) r.set(0, 0, 0, 0);
    this.slots.forEach((s) => ((s.lamp = null), (s.k = 0)));
    SHADOW_U.uLampP.value.forEach((p) => (p.w = 0));
    SHADOW_U.uCarT.value.forEach((p) => p.set(0, 0, 0, 0));
    SHADOW_U.uKeyN.value = 0;
    SHADOW_U.uKeyC.value.forEach((p) => p.set(0, 0, 0, 0));
    this.keys = [];
    this.keyed = day && baked;
    if (!level && !this.keyed) return this.free();
    const add = (g: THREE.BufferGeometry, side?: THREE.Mesh) => {
      const m = new THREE.Mesh(this.plain(g, !!cull && g === mesh.geometry));
      m.matrixAutoUpdate = m.frustumCulled = false;
      if (side) m.matrixWorld.copy(side.matrixWorld);
      this.still.add(m);
      const tris = (g.index?.count ?? g.attributes.position.count) / 3;
      // (leaves let headlights and blasts through)
      if (!level || g === roof || (side && (tris >= PLAIN || side.userData.leaves))) return;
      this.solid.add(m.clone());
      if (!cull) return;
      // (the headlights' maps: only the triangles in their beams, by the culler's trees)
      const b = m.clone();
      b.geometry = g;
      if (!cull.join(side ?? mesh, b, true)) b.geometry = m.geometry;
      this.beams.add(b);
    };
    const roof = blockersOf(def);
    add(mesh.geometry);
    for (const m of extra) add(m.geometry, m);
    if (roof) add(roof);
    this.box.copy(mesh.geometry.boundingBox!);
    this.lamps = lampsOf(def);
    const keys = baked ? ownKeys(def) : [];
    this.layout(keys.length);
    this.setKeys(keys);
  }

  /** The keys' colours alone, their maps as they are. */
  colour(keys: KeyLight[]): void {
    const C = SHADOW_U.uKeyC.value;
    for (let i = 0; i < this.keys.length; i++) {
      const c = keys[i]?.color;
      C[i].set(c?.r ?? 0, c?.g ?? 0, c?.b ?? 0, C[i].w);
    }
  }

  /** The key lights as they are now; the still maps are drawn again. For a sun that moves: call it when it has moved by
   * more than a shadow's edge shows (a map takes about a third of a millisecond of the GPU). */
  setKeys(keys: KeyLight[]): void {
    this.keys = keys;
    const U = SHADOW_U;
    U.uKeyN.value = keys.length;
    for (let i = keys.length; i < 2; i++) U.uKeyC.value[i].set(0, 0, 0, 0);
    keys.forEach((k, i) => {
      const S = this.fitKey(k, this.keyVP[i], U.uKeyS.value[i]);
      U.uKeyM.value[i].multiplyMatrices(BIAS, this.keyVP[i]);
      if (k.dir) U.uKeyP.value[i].set(k.dir.x, k.dir.y, k.dir.z, 0);
      else U.uKeyP.value[i].set(k.pos!.x, k.pos!.y, k.pos!.z, 1);
      U.uKeyC.value[i].set(k.color.r, k.color.g, k.color.b, S);
      for (let c = 0; c < 3; c++) {
        const q = k.cones[c];
        U.uKeyA.value[i * 3 + c].set(q?.axis.x ?? 0, q?.axis.y ?? 0, q?.axis.z ?? 0, q?.cos ?? 2);
        U.uKeyB.value[i * 3 + c].set(q?.soft ?? 0, q?.power ?? 0, 0, 0);
      }
    });
    this.drawStill();
  }

  /** A key's frustum round the arena; the scales its shader needs; returns a texel's size in metres. */
  private fitKey(k: KeyLight, vp: THREE.Matrix4, S: THREE.Vector4): number {
    // what may be shaded: the arena and the air cars fly in; what may be in the way: all of the still scene
    const { max } = this.box;
    const mid = this.box.getCenter(new THREE.Vector3());
    const z = k.dir ? k.dir.clone() : k.pos!.clone().sub(mid).normalize();
    const up = Math.abs(z.y) > 0.99 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
    const view = new THREE.Matrix4();
    const x = up.cross(z).normalize(),
      y = z.clone().cross(x);
    view
      .makeBasis(x, y, z)
      .setPosition(k.pos ?? mid)
      .invert();
    const corners = (b: THREE.Box3, top: number) =>
      [0, 1, 2, 3, 4, 5, 6, 7].map((i) =>
        new THREE.Vector3(i & 1 ? b.max.x : b.min.x, i & 2 ? top : b.min.y, i & 4 ? b.max.z : b.min.z).applyMatrix4(
          view,
        ),
      );
    const lit = corners(this.box, max.y + 10);
    box.makeEmpty();
    for (const m of this.still.children as THREE.Mesh[]) {
      if (!m.geometry.boundingBox) m.geometry.computeBoundingBox();
      box.union(m.geometry.boundingBox!);
    }
    const all = corners(box, box.max.y);
    const P = new THREE.Matrix4();
    const size = this.rects!.still[0].x * this.rt!.width;
    if (k.dir) {
      const X = lit.map((c) => c.x),
        Y = lit.map((c) => c.y);
      const l = Math.min(...X),
        r = Math.max(...X),
        b = Math.min(...Y),
        t = Math.max(...Y);
      const near = -Math.max(...all.map((c) => c.z), ...lit.map((c) => c.z)) - 1,
        far = -Math.min(...lit.map((c) => c.z)) + 1;
      P.makeOrthographic(l, r, t, b, near, far);
      S.set(1 / (r - l), 1 / (t - b), 1 / (far - near), k.size);
      vp.multiplyMatrices(P, view);
      return Math.max(r - l, t - b) / size;
    }
    const tx = lit.map((c) => c.x / -c.z),
      ty = lit.map((c) => c.y / -c.z);
    const near = Math.max(10, -Math.max(...all.map((c) => c.z)) * 0.9),
      far = -Math.min(...lit.map((c) => c.z)) + 5;
    const l = Math.min(...tx),
      r = Math.max(...tx),
      b = Math.min(...ty),
      t = Math.max(...ty);
    P.makePerspective(l * near, r * near, t * near, b * near, near, far);
    vp.multiplyMatrices(P, view);
    const dist = k.pos!.distanceTo(mid);
    S.set(1 / (r - l), 1 / (t - b), (near * far) / (far - near), k.size / dist);
    return (Math.max(r - l, t - b) * dist) / size;
  }

  /** The atlas: the still maps side by side, under them the loose maps and the cars'. */
  private layout(keys: number): void {
    const Z = SIZE[this.level];
    const still = keys ? Z.still[keys - 1] : 0,
      loose = keys === 1 ? Z.loose : (Z.loose * 3) / 4;
    // (two rows of cars' maps, and under them one of the same height for the headlights and the blasts)
    const cw = Z.car * 4,
      ch = Z.car * 3;
    const W = Math.max(still * keys, (keys ? loose * keys : 0) + cw),
      H = still + (keys ? Math.max(loose, ch) : ch);
    if (this.rt?.width !== W || this.rt.height !== H) {
      this.free();
      const depth = new THREE.DepthTexture(W, H, THREE.UnsignedShortType);
      depth.userData.cached = true;
      depth.compareFunction = THREE.LessEqualCompare;
      depth.minFilter = depth.magFilter = THREE.LinearFilter;
      this.rt = new THREE.WebGLRenderTarget(W, H, {
        format: THREE.RedFormat,
        type: THREE.UnsignedByteType,
        minFilter: THREE.NearestFilter,
        magFilter: THREE.NearestFilter,
        depthTexture: depth,
        generateMipmaps: false,
      });
      this.dropColour();
    }
    const R = (x: number, y: number, s: number) => new THREE.Vector4(s / W, s / H, x / W, y / H);
    this.rects = {
      still: [0, 1].map((i) => R(i * still, 0, still)),
      loose: [0, 1].map((i) => R(i * loose, still, loose)),
      car: Array.from({ length: 8 }, (_, i) =>
        R(keys * loose + (i % 4) * Z.car, still + Math.floor(i / 4) * Z.car, Z.car),
      ),
      head: [0, 1, 2, 3].map((i) =>
        R(keys * loose + i * Z.car, still + Z.car * 2, Z.car).multiply(new THREE.Vector4(1, 0.5, 1, 1)),
      ),
      blast: [0, 1, 2, 3].map((i) =>
        R(keys * loose + (i & 1) * 1.5 * Z.car, still + (2.5 + (i >> 1) / 4) * Z.car, Z.car / 4),
      ),
      live: new THREE.Vector4(0, still, W, H - still),
    };
    // (an arena without a key draws nothing into it before the reflection probes read it: it has to be there by then)
    this.into(0, 0, W, H, () => undefined);
    const U = SHADOW_U;
    U.tShadow.value = this.rt!.depthTexture!;
    for (let i = 0; i < 2; i++) {
      U.uStillR.value[i].copy(this.rects.still[i]);
      if (i < keys && loose) U.uLooseR.value[i].copy(this.rects.loose[i]);
      else U.uLooseR.value[i].set(0, 0, 0, 0);
    }
    this.rects.car.forEach((r, i) => U.uCarW.value[i].copy(r));
  }

  /** The arena is taken down: a frame before the next one is there must not draw what is freed. */
  clear(): void {
    this.still.clear();
    this.solid.clear();
    this.beams.clear();
    this.cull = null;
  }

  free(): void {
    this.rt?.depthTexture?.dispose();
    this.rt?.dispose();
    this.rt = null;
    SHADOW_U.tShadow.value = NONE;
  }

  /** three.js gives every target a colour picture; nothing here is ever drawn into it, and it is a third of the atlas. */
  private dropColour(): void {
    const { gl } = this,
      ctx = gl.getContext() as WebGL2RenderingContext;
    const was = gl.getRenderTarget(),
      at = gl.properties.get(this.rt!.texture) as { __webglTexture?: WebGLTexture };
    gl.setRenderTarget(this.rt);
    if (at.__webglTexture) {
      ctx.framebufferTexture2D(ctx.FRAMEBUFFER, ctx.COLOR_ATTACHMENT0, ctx.TEXTURE_2D, null, 0);
      if (ctx.checkFramebufferStatus(ctx.FRAMEBUFFER) === ctx.FRAMEBUFFER_COMPLETE)
        ctx.deleteTexture(at.__webglTexture);
      else ctx.framebufferTexture2D(ctx.FRAMEBUFFER, ctx.COLOR_ATTACHMENT0, ctx.TEXTURE_2D, at.__webglTexture, 0);
    }
    gl.setRenderTarget(was);
  }

  private held = false;
  private into(x: number, y: number, w: number, h: number, draw: (() => void) | null, clear = true): void {
    const { gl } = this,
      rt = this.rt!;
    const was = gl.getRenderTarget(),
      auto = gl.autoClear;
    rt.viewport.set(0, 0, rt.width, rt.height);
    rt.scissor.set(x, y, w, h);
    rt.scissorTest = true;
    gl.autoClear = false;
    gl.setRenderTarget(rt);
    if (clear) gl.clearDepth();
    draw?.();
    gl.autoClear = auto;
    // (a frame's maps go into the atlas in one go: leaving it and coming back costs more than a map)
    if (!this.held) gl.setRenderTarget(was);
  }

  private drawStill(): void {
    if (this.rt && this.rects) this.keys.forEach((_, i) => this.tile(this.still, this.keyVP[i], this.rects!.still[i]));
  }

  /** What stands still, through `T` (world -> clip), into the atlas at R. */
  private tile(what: THREE.Scene, T: THREE.Matrix4, R: THREE.Vector4): void {
    const { width: W, height: H } = this.rt!;
    this.stillMat.uniforms.uM.value
      .set(R.x, 0, 0, R.x + 2 * R.z - 1, 0, R.y, 0, R.y + 2 * R.w - 1, 0, 0, 1, 0, 0, 0, 0, 1)
      .multiply(T);
    this.into(R.z * W, R.w * H, R.x * W, R.y * H, () => this.gl.render(what, this.cam));
  }

  /** The solid arena from close by: only the pieces that are in the picture. */
  private near(T: THREE.Matrix4, R: THREE.Vector4, what = this.solid): void {
    this.seen.setFromProjectionMatrix(T);
    for (const m of what.children as THREE.Mesh[]) {
      if (!m.geometry.boundingBox) m.geometry.computeBoundingBox();
      m.visible = this.seen.intersectsBox(box.copy(m.geometry.boundingBox!).applyMatrix4(m.matrixWorld));
    }
    this.tile(what, T, R);
  }

  /** What the headlights and the blasts can reach (by day the headlights are off, and have no maps). */
  private moment(M: Moment): void {
    const U = SHADOW_U,
      { rects, view, frame } = this,
      T = new THREE.Matrix4();
    const c = M.uHead.value,
      lit = c.r + c.g + c.b > 1e-4;
    for (let i = 0; i < 4; i++) {
      const car = M.uCar.value[i],
        R = U.uHeadR.value[i];
      if (!lit || car.w <= 0) {
        R.x = 0;
        continue;
      }
      // (every other frame: the matrix stays with its map, so all that is late is where the lamps are, by a frame)
      if (R.x > 0 && (frame + i) % 2) continue;
      const f = M.uCarF.value[i],
        { side, up, down, back, near, far } = HEAD;
      const z = tmp.set(-f.x, -f.y, -f.z);
      const x = (Math.abs(z.y) > 0.99 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0)).cross(z).normalize();
      view
        .makeBasis(x, at.crossVectors(z, x), z)
        .setPosition(car.x - f.x * back, car.y - f.y * back, car.z - f.z * back);
      this.cull?.lamp(BEAMS + i, view, side, Math.max(up, down), near);
      view.invert();
      T.makePerspective(-side * near, side * near, up * near, -down * near, near, far).multiply(view);
      this.near(T, rects!.head[i], this.cull ? this.beams : this.solid);
      this.cull?.end();
      U.uHeadM.value[i].multiplyMatrices(BIAS, T);
      R.copy(rects!.head[i]);
    }
    for (let i = 0; i < 4; i++) {
      const b = M.uBoom.value[i],
        had = this.blasts[i];
      if (b.w <= 0 || (had.w > 0 && had.x === b.x && had.y === b.y && had.z === b.z)) continue;
      had.copy(b);
      at.set(b.x, b.y, b.z);
      const R = rects!.blast[i];
      for (let f = 0; f < 6; f++) this.near(face(f, at, T), new THREE.Vector4(R.x, R.y, R.z + f * R.x, R.w));
      U.uBlastR.value[i].copy(R);
    }
  }

  /** The frame's moving shadows, before the views (the casters in place). `dt`: game time; `cams`: the views' to come. */
  update(cars: CarViews, dt: number, moment: Moment, cams: readonly THREE.Camera[]): void {
    if (!this.on || !this.rects) return;
    const U = SHADOW_U,
      T = this.mats[0].uniforms.uT.value as THREE.Matrix4[],
      R = this.mats[0].uniforms.uR.value as THREE.Vector4[];
    const clip = (i: number, r: THREE.Vector4 | null) => {
      if (r) R[i].set(r.x, r.y, r.x + 2 * r.z - 1, r.y + 2 * r.w - 1);
      else R[i].set(0, 0, 0, 0);
    };
    const nk = this.keys.length;
    this.grid?.beginShades();
    for (let k = 0; k < 2; k++) {
      clip(LOOSE * 2 + k, k < nk ? this.rects.loose[k] : null);
      if (k < nk) T[LOOSE * 2 + k].copy(this.keyVP[k]);
    }
    for (let i = 0; i < 4; i++) {
      const v = cars.views[i];
      const show = !!v && this.casters.shown[i];
      const reach = v ? REACH[0] + (REACH[1] - REACH[0]) * (v.wings[0]?.visible ? 1 : 0) : 0;
      const big = v?.body.scale.x ?? 1;
      for (let s = 0; s < 2; s++) {
        const id = i * 2 + s;
        U.uCarT.value[id].z = 0;
        clip(id, null);
        if (s < nk) {
          if (show) this.carKey(id, s, v.root.position, reach * Math.max(1, big), T[id], clip);
        } else this.carLamp(id, show ? v.root.position : null, reach * Math.max(1, big), dt, T[id], clip);
      }
    }
    this.grid?.end();
    this.frame++;
    this.casters.use(this.mats);
    const used = [0, 1, 2, 3, LOOSE].map((c) => (R[c * 2].x > 0 ? 1 : 0) | (R[c * 2 + 1].x > 0 ? 2 : 0));
    this.casters.forAtlas(used, cams);
    const was = this.gl.getRenderTarget();
    this.held = true;
    // (cleared apart: the blasts' maps between them stay)
    const L = this.rects.live,
      { width: W, height: H } = this.rt!,
      [a, b] = [this.rects.loose[Math.max(nk - 1, 0)], this.rects.car[7]],
      c = this.rects.car[0];
    if (nk) this.into(0, L.y, (a.x + a.z) * W, a.y * H, null);
    this.into(c.z * W, c.w * H, (b.z + b.x - c.z) * W, (b.w + b.y - c.w) * H, null);
    this.into(L.x, L.y, L.z, L.w, () => this.gl.render(this.casters.scene, this.cam), false);
    this.moment(moment);
    this.held = false;
    this.gl.setRenderTarget(was);
  }

  /** Car map `id` as a window of key `k`'s map round `p`. */
  private carKey(
    id: number,
    k: number,
    p: THREE.Vector3,
    r: number,
    T: THREE.Matrix4,
    clip: (i: number, r: THREE.Vector4) => void,
  ): void {
    const U = SHADOW_U,
      S = U.uKeyS.value[k];
    const q = new THREE.Vector4(p.x, p.y, p.z, 1).applyMatrix4(this.keyVP[k]);
    const x = q.x / q.w,
      y = q.y / q.w;
    U.uCarZ.value[id] = (q.z / q.w) * 0.5 + 0.5;
    // (its size on the map, 0..1)
    const w = (2 * r * S.x) / q.w,
      h = (2 * r * S.y) / q.w;
    U.uCarT.value[id].set(x * 0.5 + 0.5, y * 0.5 + 0.5, 1 / w, 1 / h);
    T.set(1 / w, 0, 0, -x / w, 0, 1 / h, 0, -y / h, 0, 0, 1, 0, 0, 0, 0, 1).multiply(this.keyVP[k]);
    this.grid?.shade(KEY_BIT + (id >> 1), this.keyVP[k], x, y, w, h, p, r * 2);
    clip(id, this.rects!.car[id]);
  }

  private carLamp(
    id: number,
    p: THREE.Vector3 | null,
    r: number,
    dt: number,
    T: THREE.Matrix4,
    clip: (i: number, r: THREE.Vector4) => void,
  ): void {
    const U = SHADOW_U,
      s = this.slots[id];
    // (the other map's lamp, in an arena with no key: this one takes the next best)
    const other = this.keys.length ? null : this.slots[id ^ 1];
    if (!p) this.want[id] = null;
    else if ((this.frame + id) % 4 === 0) this.want[id] = this.pick(p, s.lamp, id & 1 ? (other?.lamp ?? null) : null);
    const to = this.want[id];
    s.k += (to === s.lamp && to ? 1 : -1) * dt * 7;
    if (s.k <= 0) ((s.k = 0), (s.lamp = to));
    if (s.k > 1) s.k = 1;
    const l = s.lamp;
    U.uLampP.value[id].w = 0;
    if (!l || !p || s.k <= 0) return;
    const d = l.pos.distanceTo(p);
    if (d < r * 0.6) return;
    const near = Math.max(0.3, d - r - 1),
      far = d + 45;
    // (a lamp close by: the car fills more than a half space can hold; what is past 75 degrees is let go)
    const t = Math.min(3.5, r / Math.sqrt(Math.max(d * d - r * r, 0.3)));
    const z = tmp.copy(l.pos).sub(p).normalize().clone();
    const x = (Math.abs(z.y) > 0.95 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0)).cross(z).normalize();
    const view = new THREE.Matrix4().makeBasis(x, z.clone().cross(x), z).setPosition(l.pos).invert();
    T.makePerspective(-t * near, t * near, t * near, -t * near, near, far).multiply(view);
    this.grid?.shade(LAMP_BIT + id, T, 0, 0, 1, 1, p, r * 2);
    clip(id, this.rects!.car[id]);
    U.uLampM.value[id].multiplyMatrices(BIAS, T);
    U.uCarZ.value[id] = d;
    U.uLampP.value[id].set(l.pos.x, l.pos.y, l.pos.z, s.k * s.k * (3 - 2 * s.k));
    U.uLampC.value[id].set(l.color.r, l.color.g, l.color.b, l.r);
    const c = l.cone;
    U.uLampA.value[id].set(c?.axis.x ?? 0, c?.axis.y ?? 0, c?.axis.z ?? 0, c?.cos ?? 0);
    U.uLampB.value[id].set(c?.soft ?? 0, c?.power ?? 0, 1 / (2 * t), (near * far) / (far - near));
  }

  /** The lamp that lights a spot most and can be seen from it; the one there is unless another is clearly brighter. */
  private pick(p: THREE.Vector3, now: Lamp | null, not: Lamp | null): Lamp | null {
    at.set(p.x, p.y + 0.7, p.z);
    const best: { l: Lamp; e: number }[] = [];
    for (const l of this.lamps) {
      if (l === not || l.pos.y < p.y + 0.8) continue;
      const e = lampAt(l, at) * (l === now ? 1.3 : 1);
      if (e < 0.02 || (best.length === 3 && e < best[2].e)) continue;
      best.push({ l, e });
      best.sort((a, b) => b.e - a.e);
      best.length = Math.min(best.length, 3);
    }
    for (const { l } of best) {
      tmp.copy(l.pos).sub(at);
      const d = tmp.length();
      tmp.divideScalar(d);
      // (short of the lamp: its own fitting is in the way)
      if (!this.arena!.world.raycast(at, tmp, Math.max(0.1, d - Math.min(3.5, 1 + d * 0.2)))) return l;
    }
    return null;
  }
}
