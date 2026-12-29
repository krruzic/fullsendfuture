// The arena mesh, straight from the collision triangles (what you see is what you hit; its buffers are built by
// src/view/arenaGeo.ts in a worker), in ONE draw with one shader: each face carries its material id (floor, wall, ramp, metal, ice, glow, deck, brick, boost), and the
// arena's texture table (src/view/arenaTextures.ts, data/textures.json) picks a layer of the arena's KTX2 arrays
// (or the shared ones) for its tops, sides, bottom band, top cap, deck edges and ceilings. Light is BAKED (pnpm bake:
// src/view/lightmap.ts): the lightmap gives each texel the light arriving there (strip lights, pools, sky, bounce,
// shadows and contact darkening), times exposure; on top, cheap dynamic light: car headlights, pickup glows and
// explosion flashes. Tiling is broken up by a world-space noise texture (macro colour / brightness variation, a
// rotated second sample on stochastic layers, grime at wall feet and streaks from the tops, worn edges).
// Emissive output goes above 1 into the half-float target, so the bloom pass picks it up.
import * as THREE from "three";
import { clearRules, RULE_NAMES, RULE_U, withRules, type RuleFeats } from "./fx/hazards.ts";
import { GLOW, glsl } from "./glow.ts";
import { arenaImages, loadImage } from "./images.ts";
import type { Arena, ArenaDef } from "../sim/arena.ts";
import { showColor, type Theme } from "./themes.ts";
import {
  AWNINGS,
  hasTextures,
  layerIndex,
  loadArenaArrays,
  SHARED_AT,
  SKINS,
  SLOTS,
  loadShops,
  ROOMS,
  SHOPS,
  texName,
  texTable,
  usesShops,
} from "./arenaTextures.ts";
import { fetchLightmap, loadLightmap, type Lightmap } from "./lightmap.ts";
import { arenaGeo, arenaGeometry } from "./arenaPrep.ts";
import { noiseTexture } from "./noise.ts";
import { foldUniforms } from "./foldUniforms.ts";
import { LightGrid } from "./lightGrid.ts";
import { floorPaint } from "./floorPaint.ts";
import { LAWN_REACH, lawnMap } from "./lawn.ts";
import { MAX_PROBES, PROBE_GLSL, type ProbeSet } from "./probes.ts";
import { ownKeys } from "./gfx/keys.ts";
import type { Day } from "./day/index.ts";
import { MOMENT_U } from "./gfx/lit.ts";
import { SCREEN_GLSL, SCREEN_NAMES, SCREEN_U } from "./gfx/screen.ts";
import { GFX } from "./gfx/settings.ts";
import { keyGlsl, SHADOW_NAMES, SHADOW_U, shadowGlsl } from "./gfx/shadows.ts";
import { lampSpots } from "./day/lamps.ts";
import lightsJson from "../../data/lights.json" with { type: "json" };

const vert = /* glsl */ `
attribute float aMat;
attribute vec3 aEdge; // height above the face's foot (the ground for sunk walls), below its highest, above its true lowest point
attribute vec2 aDir;
attribute vec2 aLm;
attribute vec3 aBnd; // distance (m) to each of the face's outer edges (inner diagonals: far)
attribute vec3 aTuv; // curved pieces: unrolled (u along, v across) metres, z = 1
attribute vec3 aTint;
attribute vec2 aSpan; // side faces: the face's extent along the wall (u min, max), for facade cells
attribute vec2 aCanv; // awnings: the wall's tangent (aSpan = the wall's span), so stripes follow its shops
attribute float aShop; // shop walls: the first bay's offset into the shop atlas (src/view/shopPick.ts)
flat varying float vShop;
flat varying vec2 vSpan;
flat varying vec3 vTint;
flat varying float vMat;
varying vec3 vTuv;
varying vec3 vEdge;
flat varying vec2 vDir;
varying vec3 vPos;
varying vec3 vN;
varying vec3 vCol;
varying float vFog;
varying vec2 vLm;
varying vec3 vBnd;
invariant gl_Position;
void main() {
  vSpan = aSpan; vShop = aShop;
  vMat = aMat; vTuv = aTuv; vTint = aTint; vEdge = aEdge; vDir = floor(aMat + 0.5) == 14.0 ? aCanv : aDir; vCol = color; vLm = aLm; vBnd = aBnd;
  vPos = position; vN = normal;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vFog = -mv.z;
  gl_Position = projectionMatrix * mv;
}`;

/** Where the headlights and the explosions' light end: in the shader, and in the grid that says where it need not
 * look (src/view/lightGrid.ts). A light that ends elsewhere, or not at all, has to change both. */
const BEAM = { range: 75, cone: 0.62 };
const BLAST = 40;

const arenaFrag = /* glsl */ `
precision highp sampler2DArray;
uniform vec3 ambient; uniform vec3 fill; uniform vec3 bounce; uniform vec3 neonA; uniform vec3 skyTop; uniform vec3 skyHor;
uniform vec3 fogCol; uniform float fogDensity; uniform float fogNear;
uniform float time;
uniform vec4 uShowP[2]; uniform vec3 uShowC[2];
uniform mediump sampler2DArray tAlb; uniform sampler2DArray tNrm; uniform mediump sampler2DArray sAlb; uniform sampler2DArray sNrm;
uniform mediump sampler2D tLm; uniform float lmOn; uniform float lmRange; uniform float lmExp;
uniform mediump sampler2D tModel; uniform float modelOn; uniform mediump sampler2D tProps; uniform float propsOn;
uniform mediump sampler2D tNoise;
uniform float ready;
uniform float uLayer[48]; uniform float uUnder[16]; uniform float uSkin[${SKINS * 3}]; // skin: top, side, under
 uniform float uBaseH[16]; uniform float uScale[${SLOTS}]; uniform mediump float uGlow[${SLOTS}];
uniform mediump vec3 uTint[${SLOTS}]; uniform mediump float uVary[${SLOTS}]; uniform float uBomb[${SLOTS}]; uniform float uVar[${SLOTS}];
uniform vec4 uZoneR[24]; uniform vec4 uZoneP[24]; uniform int uZoneN; // paving plan: rects (x0, z0, x1, z1); layer, y0, y1, Mat bitmask
uniform vec2 uBlendK[${SLOTS}]; uniform vec4 uBlend[${SLOTS}]; // a second (and third) material in macro patches: layer, amount, layer, amount (layer -1 none)
uniform vec4 uPave[${SLOTS}]; // bomb 4 (pavers): tile w, h (m), bond (row shift; < 0 random), joint (m); bomb 3 (hex): cell (repeats), turn, snap
uniform mediump sampler2D sShop; uniform vec4 uShop; uniform float shopOn;
uniform mediump sampler2D sRoom; uniform float roomOn; uniform vec4 uRoom; // pier, sill, head (m), depth (m)
uniform mediump vec3 uAwnA[16]; uniform mediump vec3 uAwnB[16];
uniform vec4 uGnd; uniform vec4 uGndY; // facades: the ground against walls without a base band (textures.json facade.ground)
uniform vec2 uBlock; uniform vec4 uFac; // facades: bays fitted to the shop bays below, shortest storey (m), exact storeys, parapet panels
uniform vec4 uStrips[4]; uniform vec2 uStripK[4]; uniform vec3 uStrip; // pavements: rects, kerb sides, layers + mats
uniform float uCeil; uniform float uModelGain; uniform float uPropGain; uniform float uPropWear; uniform float uGlowTint; uniform vec2 uZone; uniform vec2 uZoneC; uniform vec4 uFoot; uniform float uFootM; uniform vec4 uWallWear; uniform float uWallWearL;
uniform vec3 uCap; // layer, height (m), mats bitmask
uniform vec3 uEdgeT; // layer, width (m), mats bitmask (tops)
uniform float uGrime;
uniform vec4 uSnow; // lying snow: layer (-1 none), drift height at wall feet (m), feather over ice edges (m), rime
uniform mediump sampler2D tPaint; uniform vec4 uPaint; uniform float paintOn; uniform float uPaintRef; // floor paint map: x0, z0, 1/w, 1/d; the floor's mean albedo
uniform vec4 uPaintStrip[3]; uniform vec4 uPaintStripTo[3]; // painted decks: world rect; map x, z, swap, deck y
uniform vec4 uPaintBox; uniform vec3 uPaintCell; // container markings: map x0, z0, scale, columns; cell w, h, end x
uniform mediump sampler2D tLawn; uniform float lawnOn; uniform vec3 uLawn; uniform vec3 uLawnD; uniform vec3 uLawnL; // lawns (src/view/lawn.ts): the map's place, the raised one's outline, layers: grass, bed, worn
uniform vec4 uGrow; // overgrowth: moss layer (-1 none), amount, puddles on floors, streak strength
uniform vec4 uLamp;
uniform vec4 uWet; uniform mediump sampler2D tWet; // damp street: strength, dry share, shop walls' |x|, 1 / arena size; rough in uWetR
uniform float uWetR; uniform vec3 uOccA[16]; uniform vec3 uOccB[16]; uniform int uOccN; // what hides the shop rows from the wet floor
uniform vec4 uScr; uniform vec4 uScrC; // a screen's light: centre + strength; colour + the lowest lit height
uniform vec4 uIce; uniform vec4 uGlint; uniform vec4 uGlintC; uniform float uLensTint; // mood (themes.ts iceGlow, glint, lensTint)
uniform vec4 uFlare; uniform vec4 uFlareC; // themes.ts flare: toward it + power; colour + the shade level
uniform vec4 uCar[4]; uniform vec4 uCarF[4]; uniform vec3 uCarC[4]; uniform vec3 uHead;
uniform vec4 uPick[8]; uniform vec3 uPickC[8];
uniform vec4 uBoom[4]; uniform vec2 uBoomY[4]; uniform vec2 uPickY[8];
uniform highp usampler2D tLights; uniform vec4 uLightMap; // which of those reach here (src/view/lightGrid.ts): bits 0 cars, 4 pickups, 12 explosions, 16 and 24 the cars' shadows
uniform vec4 uCoreP; uniform vec4 uSweep; uniform vec4 uSweepC; uniform vec2 uSweepO; // theme corePulse, beacons
uniform mediump sampler2D tLmD; uniform float dirOn; // light direction (world) + ambient occlusion (src/view/lightmap.ts)
uniform vec4 uPbr[${SLOTS}]; // roughness, metalness, roughness contrast, the texture's own mean roughness
uniform float uMirror; uniform vec4 uLook; // reflections, highlights of the baked light, relief under it, emissive gain
uniform vec4 uDay; // by the hour (src/view/day): lamps lit at dusk, signs and windows
uniform float uWarmNeutral; // theme warmNeutral: warm light reads warm on a strongly tinted surface (0 = off)
flat varying float vMat; varying vec3 vEdge; flat varying vec2 vDir; varying vec3 vPos; varying vec3 vN; varying vec3 vCol;
varying vec2 vLm; varying vec3 vBnd; varying vec3 vTuv; flat varying vec3 vTint; flat varying vec2 vSpan; flat varying float vShop;

// Derivatives, taken once at the top of main(). Everything below that needs one uses these with explicit gradients:
// inside a branch only some pixels of a 2x2 quad take (a wall's cap or base band against the wall, a snow line, a
// painted strip), dFdx and a texture's own LOD read the idle neighbours' leftovers, and the pixels along the line
// took another value every frame.
vec2 gUx; vec2 gUy; // uv
vec2 gTx; vec2 gTy; // vTuv.xy
vec3 gEx; vec3 gEy; // vEdge
vec3 gPx; vec3 gPy; // vPos
// (once more where they are needed again: cheaper than registers held through the whole surface. The factor is only there so
// that the compiler does not see that it is the same thing. Never inside a branch)
void gradsAgain(float k) { gPx = dFdx(vPos * k) / k; gPy = dFdy(vPos * k) / k; gEx = dFdx(vEdge * k) / k; gEy = dFdy(vEdge * k) / k; }
mediump vec4 noiseG(vec2 p, vec2 dx, vec2 dy) { return textureGrad(tNoise, p, dx, dy); }
// the noise at top-down world positions times k
mediump vec4 noiseW(vec2 k, vec2 o) { return textureGrad(tNoise, vPos.xz * k + o, gPx.xz * k, gPy.xz * k); }

${PROBE_GLSL}
// (the scene passes, src/view/gfx: put in by passes() below, with SHADOWS, KEYS and SCREEN, when they are on)
//@PASSES
// GGX highlight: roughness a (squared), n.h, n.l, n.v -> D * V
float ggx(float a, float nh, float nl, float nv) {
  float a2 = a * a, d = nh * nh * (a2 - 1.0) + 1.0;
  return a2 / (3.14159 * d * d) * 0.5 / max(nl * sqrt(nv * nv * (1.0 - a2) + a2) + nv * sqrt(nl * nl * (1.0 - a2) + a2), 1e-3);
}
float h21(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }

vec2 h22(vec2 p) { vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973)); q += dot(q, q.yzx + 33.33); return fract((q.xx + q.yz) * q.zy); }

bool hasMat(float mask, int m) { return ((int(mask) >> m) & 1) == 1; }

void fetchL(float L, vec2 tuv, vec2 gx, vec2 gy, out mediump vec4 A, out vec3 N) {
  if (L >= 99.5) {
    vec3 c = vec3(tuv, L - 100.0);
    A = textureGrad(sAlb, c, gx, gy); N = textureGrad(sNrm, c, gx, gy).rgb;
  } else {
    vec3 c = vec3(tuv, L);
    A = textureGrad(tAlb, c, gx, gy); N = textureGrad(tNrm, c, gx, gy).rgb;
  }
}

// Stochastic sampling for surfaces without structure (asphalt, dirt, concrete, snow: textures.json bomb "hex"): the
// plane is cut into a triangle lattice, each lattice point shows the layer at its own random offset (and turn, unless
// the layer has a grain; snap keeps offsets on a lattice the texture repeats on, so a tread pattern stays whole),
// the three nearest blended with sharpened weights: the texture's period is gone. Points that weigh nothing are not read.
void hexOne(float L, vec3 P, vec2 vtx, float w, vec2 uv, float k, inout mediump vec4 A, inout vec3 N, inout float sum) {
  if (w < 0.015) return;
  vec2 h = h22(vtx + L * 7.31);
  float a = P.y > 0.5 ? floor(h.x * 16.0) * 0.3927 : 0.0;
  mat2 R = mat2(cos(a), sin(a), -sin(a), cos(a));
  vec2 off = P.z > 0.5 ? floor(h.yx * P.z + vec2(h.x * 3.0, 0.0)) / P.z : h.yx + h.x * 3.7;
  mediump vec4 a1; vec3 n1;
  fetchL(L, R * (uv * k) + off, R * (gUx * k), R * (gUy * k), a1, n1);
  A += a1 * w; sum += w;
  N += vec3(transpose(R) * (n1.rg * 2.0 - 1.0), n1.b) * w;
}
void hexL(float L, vec3 P, vec2 uv, float k, out mediump vec4 A, out vec3 N) {
  vec2 st = uv * (k * 3.4641 / P.x);
  vec2 sk = vec2(st.x - 0.57735027 * st.y, 1.15470054 * st.y);
  vec2 base = floor(sk);
  vec3 t = vec3(fract(sk), 0.0);
  t.z = 1.0 - t.x - t.y;
  float s = step(0.0, -t.z), s2 = 2.0 * s - 1.0;
  vec3 w = vec3(-t.z * s2, s - t.y * s2, s - t.x * s2);
  w = w * w * w; w *= w;
  w /= w.x + w.y + w.z;
  A = vec4(0.0); N = vec3(0.0);
  float sum = 0.0;
  hexOne(L, P, base + vec2(s), w.x, uv, k, A, N, sum);
  hexOne(L, P, base + vec2(s, 1.0 - s), w.y, uv, k, A, N, sum);
  hexOne(L, P, base + vec2(1.0 - s, s), w.z, uv, k, A, N, sum);
  A /= sum; N /= sum;
  N.rg = N.rg * 0.5 + 0.5;
}

// Pavers / slabs / floor tiles (textures.json pave): the layer is the jointless material; the joints are drawn here
// on the world grid, and every tile shows its own window of the material (random offset, turned by quarter turns),
// with its own tint, sheen and tilt, now and then a newer or damper one: no two pavers alike, the grid stays true.
void paveL(float L, in vec4 P, float sc, vec2 uv, float vary, float dirt, out mediump vec4 A, out vec3 N) {
  // (a negative height: sheets with a grain or a pattern, never turned)
  bool turn = P.y > 0.0;
  P.y = abs(P.y);
  vec2 p = uv / P.xy;
  float row = floor(p.y);
  p.x += P.z < 0.0 ? h21(vec2(row, 7.3 + L)) : P.z * row;
  vec2 id = floor(p), f = fract(p);
  vec2 h = h22(id + L * 13.7);
  float h0 = h21(id.yx * 1.7 + 31.1 + L);
  float q = abs(P.x - P.y) < 0.01 ? 1.0 : 2.0;
  float k = turn ? floor(h0 * 4.0 / q) * q : 0.0;
  vec2 cs = k < 0.5 ? vec2(1.0, 0.0) : k < 1.5 ? vec2(0.0, 1.0) : k < 2.5 ? vec2(-1.0, 0.0) : vec2(0.0, -1.0);
  mat2 R = mat2(cs.x, cs.y, -cs.y, cs.x);
  vec2 c = (f - 0.5) * P.xy;
  fetchL(L, R * c / sc + h * 5.0, R * gUx / sc, R * gUy / sc, A, N);
  vec2 n2 = transpose(R) * (N.rg * 2.0 - 1.0);
  // the tile's own value and warmth; one in fourteen is a newer (cleaner) or a damper (darker) one
  float odd = step(0.95, h21(id + 5.5 + L));
  A.rgb *= 1.0 + vary * ((h.x - 0.5) * 0.36 + odd * (h.y > 0.5 ? 0.16 : -0.14));
  A.rgb *= 1.0 + vary * 0.16 * (h.y - 0.5) * vec3(1.0, 0.1, -1.0);
  N.b = clamp(N.b + (h0 - 0.5) * 0.08 * vary + odd * 0.04, 0.04, 1.0);
  n2 += (h - 0.5) * 0.025;
  // the joint: dirt in it (wider and darker where the floor is dirty), an arris that catches the light
  vec2 e = min(f, 1.0 - f) * P.xy;
  float d = min(e.x, e.y);
  float px = max(length(gUx), length(gUy));
  float jw = P.w * (0.35 + 0.5 * dirt);
  float j = clamp((jw - d) / max(px, 1e-4) + 0.5, 0.0, 1.0) * min(1.0, 2.0 * jw / max(px, 1e-4));
  float soil = (1.0 - smoothstep(jw, jw + 0.03 + 0.07 * dirt, d)) * dirt;
  A.rgb *= (1.0 - 0.72 * j) * (1.0 - 0.16 * soil);
  N.b = mix(N.b, 0.95, max(j, soil * 0.5));
  vec2 dirn = e.x < e.y ? vec2(sign(f.x - 0.5), 0.0) : vec2(0.0, sign(f.y - 0.5));
  n2 += dirn * (1.0 - smoothstep(jw * 0.5, jw + 0.025, d)) * 0.5 * clamp(0.012 / max(px, 1e-4) - 0.3, 0.0, 1.0);
  N.rg = n2 * 0.5 + 0.5;
}

// A facade: cells fitted to the wall face (whole bays across it; storeys up from v0, the plain wall above the last
// storey that fits; a bottom band is one row of cells and uses all the variants), each cell one of vr variant layers (or a front from the shop atlas when vr < 0), picked by a
// hash of the cell. u runs right to left in the wall's uv, so it is mirrored to read the right way round.
// which building of a long wall a bay belongs to: uBlock.x bays on average, the joints jittered
float bldg(float ix) {
  float b = ix / uBlock.x + h21(vSpan * 0.71) * 7.0;
  float bi = floor(b);
  return fract(b) < h21(vec2(bi, vSpan.x)) * 0.45 ? bi - 1.0 : bi;
}
// the same over a shop row: a building is two shops (now and then one or three), its party walls on shop lines
float bldgS(float shop) {
  float b = shop * 0.5 + floor(h21(vSpan * 0.71) * 7.0);
  float bi = floor(b);
  return fract(b) > 0.25 && h21(vec2(bi, vSpan.x)) < 0.35 ? bi + 1.0 : bi;
}

// a whole building on a face of its own (textures.json skins "kind"; src/sim/arenas/downtownWall.ts): one grid of
// openings, the prim's tint its brick. ty 1 tenement, 2 blind gable, 3 warehouse (its layers follow the tenement's:
// lit window, dark window, loading door)
float gOwn = 0.0;
// a window whose lamps are out: the sheets have the lit room painted in, so by day it is glass with a dim room in it
void unlit(inout mediump vec4 A) {
  float off = smoothstep(0.04, 0.3, A.a) * (1.0 - uDay.x);
  A.rgb = mix(A.rgb, vec3(0.035, 0.045, 0.06) + 0.13 * dot(A.rgb, vec3(0.4, 0.4, 0.2)), off);
  A.a *= 1.0 - off;
}
void building(float L, float ty, float W, vec2 id, vec2 f, float vy, float nV, float ch, float cw, float h, vec2 t, vec2 gx, vec2 gy, out mediump vec4 A, out vec3 N) {
  gOwn = 1.0;
  float rb = h21(vSpan * 0.37 + 3.0);
  float g0 = abs(vPos.x) > uGnd.x ? (vPos.z < uGnd.y ? uGndY.z : uGndY.w) : (vPos.z < uGnd.z ? uGndY.x : uGndY.y);
  bool gnd = abs(id.y - floor(g0 / ch + 0.01)) < 0.5;
  bool blind = W < 5.5 || (ty > 1.5 && ty < 2.5);
  float k = 0.0;
  if (!blind && id.y < nV - 0.5) {
    float share = 0.3 + 0.35 * rb;
    if (gnd) k = ty > 2.5 && h < 0.45 ? 8.0 : 0.0;
    else if (ty > 2.5) k = h < share ? 6.0 : 7.0;
    else k = h < share ? (h < share * 0.3 ? 1.0 : h < share * 0.55 ? 2.0 : h < share * 0.85 ? 4.0 : 5.0) : 3.0;
  }
  // (plain brick: the module's lower half over and over, without its string course)
  if (k < 0.5) t.y = 1.0 - fract(vy * 0.5) * 0.5;
  fetchL(L + k, t, gx, gy, A, N);
  // (the big openings keep their own colours)
  float open = k > 7.5 ? step(abs(f.x - 0.5), 0.375) * step(f.y, 0.825) : k > 5.5 ? step(abs(f.x - 0.5), 0.338) * step(abs(f.y - 0.5), 0.3) : 0.0;
  float lum = dot(A.rgb, vec3(0.4, 0.4, 0.2));
  A.rgb = mix(A.rgb, lum * sqrt(vTint) * 4.2, 0.92 * (1.0 - smoothstep(0.05, 0.3, A.a)) * (1.0 - open));
  A.a *= k > 5.5 ? 0.35 + 0.65 * h21(id * 1.7 + rb) : 1.0;
  unlit(A);
  if (gnd && ty < 2.5) {
    // the ground storey: rusticated stone, courses of half a metre, a string course over it
    float row = floor(vy * 2.0);
    vec2 q = vec2(f.x * cw + mod(row, 2.0) * 0.5, vy);
    vec2 e = vec2(min(fract(q.x), 1.0 - fract(q.x)), min(fract(q.y * 2.0), 1.0 - fract(q.y * 2.0)) * 0.5);
    float aw = max(length(vec2(gUx.x, gUy.x)), length(vec2(gEx.x, gEy.x))) + 1e-4;
    float j = (1.0 - smoothstep(0.02, 0.02 + aw, min(e.x, e.y))) * min(1.0, 0.05 / aw);
    float top = smoothstep(0.93, 0.935, f.y);
    A.rgb = mix(vec3(lum * 1.6), vec3(0.3), 0.6) * vec3(1.25, 1.17, 1.06) * (0.9 + 0.2 * h21(floor(vec2(q.x, row)))) * mix(1.0 - 0.6 * j, 1.35, top);
    A.a = 0.0;
  }
}

void facade(float L, float vr, float sc, float u, float v0, bool band, out mediump vec4 A, out vec3 N) {
  float W = vSpan.y - vSpan.x;
  float ch = vr < 0.0 ? uShop.y : sc;
  float cw = W / max(1.0, floor(W / (vr < 0.0 ? uShop.x : sc) + 0.5));
  // over a shop row the bays are a whole number to a shop, so piers, windows and party walls stand on the shop lines
  float shopCw = W / max(1.0, floor(W / uShop.x + 0.5));
  bool over = uFac.x > 0.5 && vr >= 0.0 && !band && v0 > 0.0;
  float per = max(1.0, floor(shopCw / sc + 0.5));
  if (over) cw = shopCw / per;
  // (exact storeys on a wall with no base band count from the world's zero: the terraces are whole storeys up)
  float vy = uFac.z > 0.5 && !band && vr >= 0.0 && v0 <= 0.0 ? vPos.y : vEdge.x - v0;
  float Hf = vy + vEdge.y;
  float nV = band ? 1.0 : uFac.z > 0.5 ? floor(Hf / ch + 0.01) : floor(Hf / ch + 0.35);
  if (!band && Hf < uFac.y) nV = 0.0;
  float chv = band || nV < 0.5 || uFac.z > 0.5 ? ch : min(Hf / nV, ch * 1.15);
  vec2 c = vec2((vSpan.y - u) / cw, vy / chv);
  vec2 id = floor(c), f = fract(c);
  // (c's gradient, v flipped as t below; vPos.y and vEdge.x differ by a constant on a wall)
  vec2 gx = vec2(-gUx.x / cw, -gEx.x / chv), gy = vec2(-gUy.x / cw, -gEy.x / chv);
  float h = h21(id + vec2(vSpan.x * 0.173 + 17.0, vSpan.y * 0.311));
  vec2 t = vec2(f.x, 1.0 - f.y);
  if (vr < 0.0) {
    // walking along the face steps 7 fronts through the atlas (coprime with 16): no two neighbours alike
    float k = mod(id.x * 7.0 + vShop + id.y * 3.0, uShop.w);
    vec2 o = vec2(mod(k, uShop.z), floor(k / uShop.z));
    vec2 fuv = (o + clamp(t, 0.002, 0.998)) / uShop.z;
    A = textureGrad(sShop, fuv, gx / uShop.z, gy / uShop.z) * shopOn;
    N = vec3(0.5, 0.5, mix(0.6, 0.15, A.a));
    // the room behind the glass (tools/shoprooms.py: a one-point-perspective box room per shop, alpha = the front's
    // glass): interior mapping, so the fittings sit metres behind the frames and slide against them as you pass
    float gl = roomOn > 0.5 ? textureGrad(sRoom, fuv, gx / uShop.z, gy / uShop.z).a : 0.0;
    if (gl > 0.02) {
      vec3 wn = normalize(vN);
      vec3 rdw = normalize(vPos - cameraPosition);
      vec2 tw = normalize(vec2(-wn.z, wn.x));
      vec4 win = vec4(uRoom.x / cw, uRoom.y / chv, 1.0 - uRoom.x / cw, uRoom.z / chv); // x0, y0, x1, y1 in the cell
      vec2 sz = vec2((win.z - win.x) * cw, (win.w - win.y) * chv);
      vec2 p = (vec2(f.x, f.y) - win.xy) / (win.zw - win.xy);
      vec3 rd = vec3(-(rdw.x * tw.x + rdw.z * tw.y) / sz.x, rdw.y / sz.y, max(-dot(rdw, wn), 1e-4) / uRoom.w);
      vec2 rxy = mix(rd.xy, vec2(1e-5), lessThan(abs(rd.xy), vec2(1e-5)));
      vec2 tx = (step(0.0, rxy) - p) / rxy;
      float tt = min(min(tx.x, tx.y), 1.0 / rd.z);
      vec3 hit = vec3(p, 0.0) + rd * tt;
      vec2 ruv = 0.5 + (hit.xy - 0.5) / (1.0 + clamp(hit.z, 0.0, 1.0));
      ruv = clamp(vec2(ruv.x, 1.0 - ruv.y), 0.004, 0.996);
      float sh = 1.0 / (1.0 + clamp(hit.z, 0.0, 1.0));
      vec3 room = textureGrad(sRoom, (o + ruv) / uShop.z, gx * sh / uShop.z, gy * sh / uShop.z).rgb;
      // the glass: a little street light and sky in it, more at a glancing angle
      float fr = pow(1.0 - max(-dot(rdw, wn), 0.0), 3.0);
      room = mix(room, skyHor * 0.6 + vec3(0.02), 0.06 + 0.5 * fr);
      A = vec4(mix(A.rgb, room, gl), mix(A.a, 0.85 - 0.5 * fr, gl));
      N = vec3(0.5, 0.5, mix(N.z, 0.08, gl));
    }
  } else if (fract(L) > 0.06) {
    building(floor(L), floor(fract(L) * 8.0 + 0.5), W, id, f, vy, nV, ch, cw, h, t, gx, gy, A, N);
  } else {
    float k = band ? min(floor(h * vr), vr - 1.0) : id.y < nV - 0.5 ? 1.0 + min(floor(h * (vr - 1.0)), vr - 2.0) : 0.0;
    // a long wall as a row of buildings (uBlock: bays per building, the shortest wall that gets them): each its own
    // brick, height (the party wall of the one behind shows above its cornice) and share of lit rooms
    vec3 bt = vec3(1.0);
    float corn = 0.0, joint = 0.0, lit = 1.0, bk = 0.0;
    if (uBlock.x > 0.5 && !band && W > uBlock.y) {
      float bi = over ? bldgS(floor(id.x / per)) : bldg(id.x);
      float bl = over ? bldgS(floor((id.x - 1.0) / per)) : bldg(id.x - 1.0), br = over ? bldgS(floor((id.x + 1.0) / per)) : bldg(id.x + 1.0);
      float r0 = h21(vec2(bi * 3.1 + 1.0, vSpan.y + 5.0)), r1 = h21(vec2(bi * 7.7 + 2.0, vSpan.x + 9.0));
      float nS = nV - (nV > 2.5 ? floor(r1 * 3.0) : 0.0);
      bk = r0 < 0.34 ? 0.0 : r0 < 0.5 ? 1.0 : r0 < 0.66 ? 2.0 : r0 < 0.84 ? 3.0 : 4.0;
      lit = 0.5 + 1.1 * h21(vec2(bi + 4.0, vSpan.x));
      joint = (bl != bi ? 1.0 - smoothstep(0.0, 0.03, f.x) : 0.0) + (br != bi ? smoothstep(0.985, 1.0, f.x) * 0.6 : 0.0);
      if (nV < 0.5) lit = 0.0;
      else if (id.y > nS - 0.5) { k = 0.0; bk = 5.0; bt = vec3(0.55, 0.52, 0.56) * (0.8 + 0.4 * r0); lit = 0.0; joint *= 0.3; }
      else if (id.y > nS - 1.5 && uFac.z < 0.5) corn = smoothstep(0.9, 0.91, f.y);
      else if (id.y > nS - 1.5) corn = smoothstep(0.93, 0.94, f.y);
    }
    // the storey that stands on the ground (a terrace, a roof): blind, under a string course
    bool gnd = false;
    if (uGnd.w > 0.5 && uFac.z > 0.5 && !band && v0 <= 0.0) {
      float gy = abs(vPos.x) > uGnd.x
        ? (vPos.z < uGnd.y ? uGndY.z : uGndY.w)
        : (vPos.z < uGnd.z ? uGndY.x : uGndY.y);
      gnd = abs(id.y - floor(gy / ch + 0.01)) < 0.5 && id.y < nV - 0.5;
      if (gnd) { k = 0.0; lit = 0.0; corn = smoothstep(0.9, 0.91, f.y); }
    }
    fetchL(L + k, t, gx, gy, A, N);
    // a storey too low for rooms (the head of a one-storey shop row): a brick parapet with a sunk panel over each
    // shop, framed by a header course
    if (over && nV < 0.5 && uFac.w > 0.5) {
      float px = fract((vSpan.y - u) / shopCw) * shopCw, py = vy;
      vec2 lo = vec2(0.8, 0.5), hi = vec2(shopCw - 0.8, Hf - 1.3);
      vec2 dd = min(vec2(px, py) - lo, hi - vec2(px, py));
      float din = min(dd.x, dd.y);
      float aw = max(abs(gUx.x) + abs(gUy.x), abs(gEx.x) + abs(gEy.x)) + 1e-4;
      float inside = smoothstep(-aw, aw, din);
      float frame = smoothstep(-0.09 - aw, -0.09, din) * (1.0 - inside);
      A.rgb *= 1.0 - 0.3 * inside * (0.55 + 0.45 * smoothstep(0.0, 0.3, hi.y - py));
      A.rgb = mix(A.rgb, vec3(dot(A.rgb, vec3(0.33))) * vec3(1.25, 1.2, 1.12) + 0.03, frame * 0.7);
    }
    // the building's brick: red as painted, yellow stock, grey render, cream paint, dark purple engineering brick
    if (bk > 0.5 && bk < 4.5) {
      float lum = dot(A.rgb, vec3(0.4, 0.4, 0.2));
      vec3 pc = bk < 1.5 ? vec3(1.9, 1.5, 0.85) : bk < 2.5 ? vec3(1.25, 1.3, 1.4) : bk < 3.5 ? vec3(2.1, 1.95, 1.65) : vec3(0.95, 0.72, 0.85);
      A.rgb = mix(A.rgb, lum * pc, (bk < 1.5 ? 0.75 : bk < 3.5 ? 0.88 : 0.7) * (1.0 - smoothstep(0.05, 0.3, A.a)));
    }
    A.rgb *= bt * (1.0 - 0.6 * joint);
    A.a *= lit;
    unlit(A);
    if (corn > 0.0) {
      float dent = step(0.5, fract(f.x * 14.0)) * step(f.y, 0.94);
      A = vec4(mix(A.rgb, vec3(0.5, 0.47, 0.43) * (0.7 + 0.3 * smoothstep(0.9, 1.0, f.y)) * (1.0 - 0.35 * dent), corn), A.a * (1.0 - corn));
    }
  }
}

// An awning over a shop row: the shop below it (the same cell / pick as facade()) gives its colours; stripes
// ~0.45 m across the shop, a dark gap between shops; awnings with no shop data stripe in the palette by cell.
vec3 awning() {
  if (dot(vDir, vDir) < 0.5) return vec3(1.0);
  float u = dot(vPos.xz, vDir);
  float W = vSpan.y - vSpan.x;
  float cw = W / max(1.0, floor(W / uShop.x + 0.5));
  float cx = (vSpan.y - u) / cw;
  float id = floor(cx), f = fract(cx);
  float k = mod(id * 7.0 + vShop, uShop.w);
  vec3 a = uAwnA[int(k)], b = uAwnB[int(k)];
  float ns = max(2.0, floor(cw / 0.45 + 0.5));
  float st = step(0.5, fract(f * ns * 0.5));
  float aa = fwidth(f * ns) * 2.0;
  st = mix(st, 0.5, clamp(aa, 0.0, 1.0));
  vec3 c = mix(a, b, st);
  c *= mix(0.25, 1.0, smoothstep(0.0, 0.025, min(f, 1.0 - f) * cw));
  return c * 1.25;
}

//@RULES
void main() {
  mediump float snowLip = 0.0, retro = 0.0;
  vec3 n = normalize(vN);
  // What the shadow maps and the screen's occlusion say of this spot, before the surface is worked out: the graphics card
  // keeps as many pixels in flight as the shader's fullest moment has room for, and with a whole surface in hand these
  // reads were that moment.
  #if SCREEN > 0
  mediump float so = occlusion(-(viewMatrix * vec4(vPos, 1.0)).z);
  #endif
  int reach = int(texelFetch(tLights, ivec2((vPos.xz - uLightMap.xy) * uLightMap.zw), 0).r);
  #if SHADOWS > 0
  uint shade = lampTaps(vPos, n, reach >> 16 & 255);
  #endif
  #if KEYS > 0
  mediump float keyS[KEYS];
  for (int k = 0; k < KEYS; k++) {
    vec3 L;
    vec3 e = keyAt(k, vPos, L) * lmExp;
    keyS[k] = dot(n, L) <= 0.0 || e.r + e.g + e.b < 0.003 ? 0.0 : keyVis(k, vPos, n, L, reach >> 24 & 15);
  }
  #endif
  int m = int(floor(vMat + 0.5));
  mediump vec3 alb = vCol;
  mediump vec3 emit = vec3(0.0);
  float rough = 0.8;
  mediump float metal = 0.0;
  vec2 dir = length(vDir) > 0.01 ? normalize(vDir) : vec2(0.0, 1.0);
  vec2 uv;
  bool side = abs(n.y) < 0.5;
  // (a lens's tint says when it burns: lensHours() below)
  vec3 tint = vTint;
  mediump float burns = 1.0;
  if (m == 5 && vTint.r > 5.0) {
    float turn = floor(vTint.r / 10.0) - 1.0;
    tint.r = vTint.r - 10.0 * (turn + 1.0);
    if (turn > 0.5) {
      // each at its own moment of the dusk, with a stutter as it strikes
      float x = (uDay.x * 1.12 - (turn - 0.5) / 9.0) * 16.0;
      burns = clamp(x, 0.0, 1.0) * (x > 0.0 && x < 1.0 ? step(0.45, fract(time * 7.0 + turn * 0.37)) : 1.0);
    }
  }
  if (vTuv.z > 1.1 && vTuv.z < 1.4) {
    // a curved piece's own coordinates (a lathe's wrap): one sheet from its flat foot to its upright top
    uv = vec2(vTuv.x, -vTuv.y);
  } else if (!side) {
    if (m == 2 || m == 8) {
      vec2 d = m == 8 ? dir : -dir;
      uv = vec2(dot(vPos.xz, vec2(d.y, -d.x)), -dot(vPos.xz, d));
    } else uv = vPos.xz;
  } else {
    vec2 t = normalize(vec2(-n.z, n.x));
    uv = vTuv.z > 0.5 ? vec2(vTuv.x, -vTuv.y) : vec2(dot(vPos.xz, t), -vEdge.x);
  }
  gUx = dFdx(uv); gUy = dFdy(uv);
  gTx = dFdx(vTuv.xy); gTy = dFdy(vTuv.xy);
  gEx = dFdx(vEdge); gEy = dFdy(vEdge);
  gPx = dFdx(vPos); gPy = dFdy(vPos);
  float bnd = min(vBnd.x, min(vBnd.y, vBnd.z));
  float L = n.y > 0.5 ? uLayer[m * 3] : uLayer[m * 3 + 1];
  if (n.y < -0.5) L = uUnder[m] >= 0.0 ? uUnder[m] : uCeil >= 0.0 ? uCeil : L;
  float baseL = uLayer[m * 3 + 2];
  // a part or set piece with a material of its own (textures.json skins)
  int sk = int((vMat - float(m)) * 128.0 + 0.5);
  if (sk > 0) {
    float sL = uSkin[sk * 3 - 3 + (n.y > 0.5 ? 0 : n.y < -0.5 ? 2 : 1)];
    if (sL >= 0.0) { L = sL; baseL = -1.0; }
  }
  if (side && baseL >= 0.0 && vEdge.x < uBaseH[m]) L = baseL;
  if (side && uCap.x >= 0.0 && vEdge.y < uCap.y && vEdge.x > 1.0 && hasMat(uCap.z, m) && fract(L) < 0.06) L = uCap.x;
  if (n.y > 0.5 && uEdgeT.x >= 0.0 && bnd < uEdgeT.y && hasMat(uEdgeT.z, m)) L = uEdgeT.x;
  if (m == 0 && n.y > 0.5 && uZone.y >= 0.0 && length(vPos.xz - uZoneC) < uZone.x) L = uZone.y;
  // the paving plan (textures.json zones): tops inside a rect and height range take its layer; later rects win
  if (n.y > 0.5)
    for (int i = 0; i < 24; i++) {
      if (i >= uZoneN) break;
      vec4 r = uZoneR[i], q = uZoneP[i];
      if (vPos.x >= r.x && vPos.x < r.z && vPos.z >= r.y && vPos.z < r.w && vPos.y > q.y && vPos.y < q.z && hasMat(q.w, m)) L = q.x;
    }
  // flush pavements: their layer inside the rects, a kerb course along the street side, a dirty gutter beyond it
  mediump float gutter = 0.0;
  if (uStrip.x >= 0.0 && n.y > 0.5 && hasMat(uStrip.z, m)) {
    for (int i = 0; i < 4; i++) {
      vec4 r = uStrips[i];
      if (r.z < r.x || vPos.z < r.y || vPos.z > r.w) continue;
      vec2 k = uStripK[i];
      // distance past the kerb's outer face (negative: on the pavement)
      float d = k.x > 0.5 ? vPos.x - r.z : k.x < -0.5 ? r.x - vPos.x : k.y > 0.5 ? vPos.z - r.w : r.y - vPos.z;
      bool inX = vPos.x >= r.x && vPos.x <= r.z;
      if (abs(k.x) > 0.5 || inX) {
        if (d <= 0.0 && inX) L = d > -0.32 ? uStrip.y : uStrip.x;
        else if (d > 0.0 && d < 0.9) gutter = 1.0 - d / 0.9;
      }
    }
  }
  // lawns and flower beds in the paving, flush (src/view/lawn.ts): metres inside each, on the ground and on the deck
  mediump vec4 turf = vec4(0.0);
  mediump float inLawn = -9.0, inBed = -9.0;
  if (HAS_LAWN && lawnOn > 0.5 && n.y > 0.5 && (m == 0 || m == 9)) {
    bool up = abs(vPos.x) < uLawnD.x && vPos.z > uLawnD.y && vPos.z < uLawnD.z;
    if (up ? vPos.y > 2.6 && vPos.y < 5.04 : vPos.y < 0.04) {
      turf = textureLod(tLawn, (vPos.xz - uLawn.xy) * uLawn.z, 0.0);
      inLawn = (turf.r - 0.5) * ${(2 * LAWN_REACH).toFixed(1)}; inBed = (turf.g - 0.5) * ${(2 * LAWN_REACH).toFixed(1)};
      if (inBed > 0.0) L = uLawnL.y; else if (inLawn > 0.0) L = uLawnL.x;
    }
  }
  int slot = L >= 99.5 ? ${SHARED_AT} + int(L - 100.0 + 0.5) : int(L + 0.5);
  // (repeats a metre: held alone, the metres a repeat read again where they are wanted)
  float inv = 1.0 / uScale[slot];
  if (m == 8 && !side && vTuv.z > 0.2 && vTuv.z < 0.3) uv.x += 0.5 * uScale[slot] - vTuv.x;
  // world noise: macro (60 m), mid (17 m), streaks
  vec2 wn = side ? uv : vPos.xz;
  mediump vec4 nz0 = texture2D(tNoise, wn / 61.0);
  mediump vec4 nz1 = texture2D(tNoise, wn / 17.0 + 0.37);
  // (what the layers want of it first, as a few numbers: over: how much of a layer's other two states, twice: of its second
  // sample, dirt, damp. The noise itself is read again after them: two cheap reads for eight numbers not held through)
  uint over = 0u;
  if (HAS_BLEND) {
    vec2 k = uBlendK[slot];
    mediump float fine = texture2D(tNoise, wn / 5.3 + 0.11).r;
    vec2 msk = vec2(nz1.r * 0.45 + nz0.g * 0.55, nz1.a * 0.45 + nz0.b * 0.55) + (fine - 0.5) * 0.22;
    // a negative amount: a weathered state of a wall (rain streaks): never turned, in tall patches that
    // gather under the top of the piece
    if (side && min(k.x, k.y) < 0.0) {
      mediump float ns = noiseG(uv / vec2(9.0, 47.0) + 0.23, gUx / vec2(9.0, 47.0), gUy / vec2(9.0, 47.0)).r;
      float up = ns * 0.55 + nz0.g * 0.45 + (fine - 0.5) * 0.12 + 0.2 * (1.0 - smoothstep(0.0, 7.0, vEdge.y));
      msk = vec2(k.x < 0.0 ? up : msk.x, k.y < 0.0 ? up : msk.y);
    }
    vec2 w = smoothstep(0.0, 0.07, msk - (1.0 - abs(k) * 0.62));
    // (upright states below zero)
    if (max(w.x * abs(k.x), w.y * abs(k.y)) > 0.0) over = packHalf2x16(w * sign(k));
  }
  mediump float twice = HAS_TWICE ? smoothstep(0.38, 0.62, nz1.r * 0.7 + nz0.g * 0.3) : 0.0;
  mediump float dirt = HAS_PAVE ? smoothstep(0.35, 0.75, nz1.a * 0.6 + nz0.b * 0.4) : 0.0;
  mediump float damp = uGrow.x >= 0.0 ? nz1.r * 0.55 + nz0.g * 0.45 : 0.0;
  vec3 nt = vec3(0.0, 0.0, 1.0);
  // a generated model (Prim "mesh"): its own albedo at its uvs (aTuv z = 2), no layer tint or normal map
  // (an awning's stripes, before the layers: what they are made from need not wait through those)
  mediump vec3 cloth = HAS_AWNING && m == 14 ? awning() : vec3(1.0);
  bool model = vTuv.z > 1.5;
  if (model) {
    // (the generated albedo is a studio render's, lighter than the arena layers': brought down to their level)
    // (aTuv z = 3: the props every arena shares, models/arena/props.webp, at their own gain)
    bool shared = vTuv.z > 2.5;
    mediump vec4 mt = shared
      ? (propsOn > 0.5 ? textureGrad(tProps, vTuv.xy, gTx, gTy) : vec4(0.45, 0.45, 0.45, 1.0))
      : (modelOn > 0.5 ? textureGrad(tModel, vTuv.xy, gTx, gTy) : vec4(0.6, 0.6, 0.6, 1.0));
    alb = mt.rgb * (shared ? uPropGain : uModelGain);
    nt = vec3(0.0, 0.0, 1.0);
    rough = 0.7;
    // (of its material's layer only the metal, bare where that layer's alpha says)
    metal = abs(uPbr[slot].y);
    if (ready > 0.5 && uPbr[slot].y < 0.0) metal *= (L >= 99.5 ? textureGrad(sAlb, vec3(uv * inv, L - 100.0), gUx * inv, gUy * inv) : textureGrad(tAlb, vec3(uv * inv, L), gUx * inv, gUy * inv)).a;
    // (alpha under 1: lit parts, windows and screens)
    emit = mt.rgb * (1.0 - mt.a) * uDay.y * ${glsl(1.4 * GLOW.model)};
    alb *= tint;
    // worn paint on the shared props (textures.json propWear; Melee's containers): rust blooms, chalky fade, grime at
    // each box's foot (2.62 m a level), and tops scuffed to bare steel with tyre streaks along them
    if (shared && uPropWear > 0.0) {
      // painted markings (Prim mesh mark; src/view/floorPaint.ts boxes): the line's name, ID codes, data panels,
      // corner castings, streaks and dents, laid over the container's long sides and closed end by its atlas uvs
      float mk = floor((vTuv.z - 3.0) * 16.0 + 0.5);
      if (mk > 0.5 && paintOn > 0.5 && uPaintBox.z > 0.0) {
        vec2 px = vTuv.xy * vec2(4096.0, 2048.0), pxx = gTx * vec2(4096.0, 2048.0), pxy = gTy * vec2(4096.0, 2048.0);
        vec3 f = vec3(-1.0); // along (m, reading direction), up (m), 0 side / 1 end
        vec2 fx = vec2(0.0), fy = vec2(0.0); // its screen derivatives
        if (px.x > 811.0 && px.x < 1228.0 && px.y > 57.0 && px.y < 1019.5) { f = vec3((px.y - 57.0) / 80.2, (px.x - 811.0) / 160.4, 0.0); fx = pxx.yx / vec2(80.2, 160.4); fy = pxy.yx / vec2(80.2, 160.4); }
        else if (px.x > 1230.5 && px.x < 1647.0 && px.y > 58.0 && px.y < 1020.5) { f = vec3(12.0 - (px.y - 58.0) / 80.2, (1647.0 - px.x) / 160.2, 0.0); fx = pxx.yx / vec2(-80.2, -160.2); fy = pxy.yx / vec2(-80.2, -160.2); }
        else if (px.x > 1652.0 && px.x < 2036.0 && px.y > 813.0 && px.y < 1023.0) { f = vec3((2036.0 - px.x) / 157.0, (px.y - 813.0) / 80.7, 1.0); fx = pxx / vec2(-157.0, 80.7); fy = pxy / vec2(-157.0, 80.7); }
        if (f.x >= 0.0) {
          float idx = mk - 1.0;
          // (half a step inside: 3 / 3 comes out a hair under 1 on some GPUs, and that box got the wrong cell: no lettering)
          float row = floor((idx + 0.5) / uPaintBox.w);
          vec2 cell = vec2(idx - row * uPaintBox.w, row) * uPaintCell.xy;
          vec2 c = uPaintBox.xy + cell + vec2(f.z * uPaintCell.z + f.x * uPaintBox.z, (2.6 - f.y) * uPaintBox.z);
          vec2 fk = vec2(uPaintBox.z, -uPaintBox.z) * uPaint.zw;
          vec4 P = textureGrad(tPaint, (c - uPaint.xy) * uPaint.zw, fx * fk, fy * fk);
          // (the sheet's corrugation shows through the paint)
          float cg = propsOn > 0.5 ? clamp(dot(mt.rgb, vec3(0.33)) / 0.78, 0.45, 1.15) : 1.0;
          alb = mix(alb, P.rgb / max(P.a, 0.004) * 0.62 * cg, P.a);
        }
      }
      vec4 w0 = noiseG(vPos.xz / 3.3 + vPos.y * 0.37, gPx.xz / 3.3 + gPx.y * 0.37, gPy.xz / 3.3 + gPy.y * 0.37);
      vec4 w1 = noiseG(vPos.zx / 0.83 + vPos.y * 1.31, gPx.zx / 0.83 + gPx.y * 1.31, gPy.zx / 0.83 + gPy.y * 1.31);
      float lum = dot(alb, vec3(0.3, 0.6, 0.1));
      alb *= 0.8 + 0.4 * w0.g;
      float rust = smoothstep(0.66, 0.8, w0.r * 0.62 + w1.g * 0.38) * uPropWear;
      alb = mix(alb, vec3(1.5, 0.62, 0.26) * lum * (0.5 + 0.6 * w1.b), rust * 0.8);
      float foot = 1.0 - smoothstep(0.0, 0.2 + 0.45 * w1.r, mod(vPos.y + 0.02, 2.62));
      alb *= 1.0 - 0.55 * foot * uPropWear * step(vN.y, 0.5);
      if (vN.y > 0.5) {
        float st = noiseW(vec2(0.9, 0.035), vec2(0.0)).r;
        alb = mix(alb, vec3(0.95, 0.97, 1.0) * lum * (0.7 + 0.5 * w1.a), (0.4 + 0.4 * w0.b) * uPropWear);
        alb *= 1.0 - 0.5 * smoothstep(0.5, 0.72, st) * uPropWear;
      }
    }
  } else {
    if (ready > 0.5) {
      mediump vec4 A; vec3 N;
      float vr = uVar[slot];
      bool fac = HAS_FACADE && side && vr != 0.0 && vTuv.z < 0.5 && vSpan.y > vSpan.x;
      bool band = L == baseL;
      float bm = fac ? 0.0 : uBomb[slot];
      if (fac) facade(L, vr, uScale[slot], uv.x, band || baseL < 0.0 ? 0.0 : uBaseH[m], band, A, N);
      else if (HAS_PAVE && bm > 3.5 && bm < 4.5) paveL(L, uPave[slot], uScale[slot], uv, uVary[slot], dirt, A, N);
      else if (HAS_HEX && bm > 2.5 && bm < 3.5) hexL(L, uPave[slot].xyz, uv, inv, A, N);
      else {
        fetchL(L, uv * inv, gUx * inv, gUy * inv, A, N);
      if (HAS_TWICE && bm > 0.5) {
        // a second sample rotated ~127 degrees and shifted, blended in by noise: no two patches repeat
        // (bomb 2 / 5, for layers with a grain such as planks or strips: shifted along the grain only (v / u), so the
        // seams stay put)
        bool grain = bm > 1.5;
        mat2 R = grain ? mat2(1.0, 0.0, 0.0, 1.0) : mat2(-0.6, 0.8, -0.8, -0.6);
        mediump vec4 A2; vec3 N2;
        fetchL(L, R * (uv * inv) + (bm > 4.5 ? vec2(0.43, 0.0) : grain ? vec2(0.0, 0.43) : vec2(0.31, 0.57)), R * gUx * inv, R * gUy * inv, A2, N2);
        float w = twice;
        vec2 n2 = transpose(R) * (N2.rg * 2.0 - 1.0);
        A = mix(A, A2, w);
        N = mix(N, vec3(n2 * 0.5 + 0.5, N2.b), w);
      }
      }
      if (HAS_BLEND && !fac && over != 0u) {
        // other states of the same ground in patches the size of the place, not the texture (churned dirt and mud in
        // packed clay, patch repairs in asphalt, drifts on a track): the darker / rougher texel wins the edge
        vec2 bl = uBlend[slot].xz;
        for (int i = 0; i < 2; i++) {
          float bL = i == 0 ? bl.x : bl.y, s = i == 0 ? unpackHalf2x16(over).x : unpackHalf2x16(over).y, w = abs(s);
          if (w <= 0.0) continue;
          bool up = s < 0.0;
          int bs = bL >= 99.5 ? ${SHARED_AT} + int(bL - 100.0 + 0.5) : int(bL + 0.5);
          // (sheets with a grain, pave h < 0, and upright states: the other state keeps the grain, e.g. streaks down
          // a wall)
          mat2 R = up || (uBomb[slot] > 3.5 && uBomb[slot] < 4.5 && uPave[slot].y < 0.0) ? mat2(1.0, 0.0, 0.0, 1.0) : mat2(-0.6, 0.8, -0.8, -0.6);
          mediump vec4 A2; vec3 N2;
          fetchL(bL, R * uv / uScale[bs] + 0.37, R * gUx / uScale[bs], R * gUy / uScale[bs], A2, N2);
          A = mix(A, vec4(A2.rgb * (uTint[bs] / uTint[slot]), A2.a), w);
          N = mix(N, vec3((transpose(R) * (N2.rg * 2.0 - 1.0)) * 0.5 + 0.5, N2.b), w);
        }
      }
      if (uGrow.x >= 0.0 && vTuv.z < 1.5 && uGlow[slot] == 0.0 && (m < 3 || m == 6 || m == 9 || m == 10)) {
        // moss / damp grown over the stone in noisy patches: thicker at wall feet and along the edges of floors
        int gs = int(uGrow.x + 0.5);
        float gsc = uScale[gs];
        mediump vec4 A2; vec3 N2;
        fetchL(uGrow.x, uv / gsc, gUx / gsc, gUy / gsc, A2, N2);
        float bias = side ? 0.34 * (1.0 - smoothstep(0.2, 3.2, vEdge.x)) - 0.1 * smoothstep(6.0, 14.0, vEdge.x)
          : n.y > 0.0 ? 0.3 * (1.0 - smoothstep(0.0, 2.6, bnd)) : -0.04;
        float gm = damp + bias + (dot(A2.rgb, vec3(0.33)) - 0.2) * 0.25;
        float w = smoothstep(0.66, 0.84, gm) * uGrow.y;
        A.rgb = mix(A.rgb, A2.rgb * (uTint[gs] / uTint[slot]), w) * (1.0 - 0.25 * smoothstep(0.5, 0.7, gm) * uGrow.y);
        N = mix(N, N2, w);
      }
      alb = A.rgb;
      nt = vec3(N.rg * 2.0 - 1.0, 0.0);
      nt.z = sqrt(max(1.0 - dot(nt.xy, nt.xy), 0.0));
      // (a negative metalness: painted steel, bare only where the paint is gone: the albedo's alpha says where)
      float bare = uPbr[slot].y < 0.0 ? A.a : 1.0;
      metal = abs(uPbr[slot].y) * bare;
      rough = clamp(uPbr[slot].x + (N.b - uPbr[slot].w) * uPbr[slot].z - (uPbr[slot].y < 0.0 ? 0.12 * bare : 0.0), 0.05, 1.0);
      float g = uGlow[slot] * A.a;
      if (m == 8) g *= 0.55 + 0.9 * pow(fract(uv.y * inv * 0.333 + time * 1.4), 4.0);
      // (the chevrons in a deeper green: a pale one burns out to white)
      emit += (m == 8 ? A.rgb * A.rgb * 1.5 : A.rgb) * g * (m == 8 ? ${glsl(2 * GLOW.boost)} : m == 5 ? ${glsl(2 * GLOW.lens)} : ${glsl(2 * GLOW.sign)}) * (uGlowTint > 0.5 ? tint * 1.25 : vec3(1.0)) * (m == 5 ? burns : m == 8 ? 1.0 : uDay.y);
      if (m == 5 && uLensTint > 0.5) emit *= tint * tint;
    }
    // lamp lenses (Mat.Glow where the arena sets a lamp colour): a plain lit diffuser, brighter toward its middle
    bool lens = m == 5 && uLamp.a > 0.0;
    if (lens) { alb = vec3(0.05); emit = uLamp.rgb * uLamp.a * ${glsl(GLOW.lens)} * (0.55 + 0.45 * smoothstep(0.0, 0.12, bnd)) * (uLensTint > 0.5 ? tint * tint : vec3(1.0)) * burns; rough = 0.3; }
    // colour: per-layer tint, macro brightness / dirt variation
    alb *= gOwn > 0.5 ? uTint[slot] : uTint[slot] * tint;
    // a used arena wall (textures.json wallWear; the Stadium's painted panels): every panel its own fade, shade
    // gathering toward the foot (the floodlights are overhead), rubber scraped on at bumper height, clay thrown up
    // and dust settled along the foot, runs down from the cap
    if (uWallWear.a > 0.0 && side && abs(L - uWallWearL) < 0.5) {
      float ww = uWallWear.a, h = vEdge.x;
      float tu = uv.x * inv, pf = fract(tu);
      // (the layer's two panel joints)
      float id = 2.0 * floor(tu) + (pf < 0.265 ? 0.0 : pf < 0.815 ? 1.0 : 2.0);
      vec4 pn = textureLod(tNoise, vec2(id * 0.173 + 0.31, id * 0.071 + 0.6), 0.0);
      vec2 wx = vec2(gUx.x, gEx.x), wy = vec2(gUy.x, gEy.x);
      vec4 w1 = noiseG(vec2(uv.x, h) / vec2(9.0, 4.0) + 0.21, wx / vec2(9.0, 4.0), wy / vec2(9.0, 4.0));
      vec4 w2 = noiseG(vec2(uv.x, h) / vec2(1.7, 0.6) + 0.63, wx / vec2(1.7, 0.6), wy / vec2(1.7, 0.6));
      alb *= 1.0 + ww * 0.34 * (pn.r - 0.5);
      alb = mix(alb, dot(alb, vec3(0.3, 0.6, 0.1)) * vec3(1.02, 1.0, 0.72), ww * 0.3 * smoothstep(0.62, 0.8, pn.g));
      alb *= mix(1.0, mix(0.3, 1.15, smoothstep(0.0, 9.0, h + (w1.g - 0.5) * 3.0)), ww);
      float scr = noiseG(vec2(uv.x, h) / vec2(13.0, 0.45) + 0.4, wx / vec2(13.0, 0.45), wy / vec2(13.0, 0.45)).r;
      float bump = smoothstep(0.3, 0.8, h) * smoothstep(2.4, 1.2, h);
      alb *= 1.0 - ww * 0.7 * bump * smoothstep(0.46, 0.64, scr * 0.7 + w1.b * 0.3);
      float st = noiseG(vec2(uv.x / 2.1, vEdge.y / 40.0) + 0.77, vec2(gUx.x / 2.1, gEx.y / 40.0), vec2(gUy.x / 2.1, gEy.y / 40.0)).g;
      alb *= 1.0 - ww * 0.4 * smoothstep(0.52, 0.8, st) * (1.0 - smoothstep(0.4, 4.0 + 4.0 * w1.a, vEdge.y));
      float dh = 0.8 + 2.4 * w1.r * w1.r + 0.7 * w2.g;
      float dust = (1.0 - smoothstep(dh * 0.25, dh, h)) * (0.5 + 0.5 * w2.r);
      alb = mix(alb, uWallWear.rgb * (0.7 + 0.6 * w2.b), ww * 0.85 * dust);
      rough = mix(rough, 0.95, dust);
    }
  }
  gradsAgain(2.0);
  // (a whole turn on: the noise repeats)
  nz0 = texture2D(tNoise, (side ? uv + 61.0 : vPos.xz + 61.0) / 61.0);
  nz1 = texture2D(tNoise, (side ? uv + 23.29 : vPos.xz + 23.29) / 17.0);
  if (HAS_AWNING) alb *= cloth;
  // the gas station canopy's fascia: a red band round the middle
  if (m == 15 && side) alb = mix(alb, vec3(0.55, 0.04, 0.03), step(abs(vEdge.x - 0.4), 0.17));
  alb *= 1.0 - 0.45 * gutter * gutter * (0.6 + 0.8 * nz1.b);
  mediump float vary = uVary[slot];
  float macro = (nz0.r - 0.5) * 1.3 + (nz1.g - 0.5) * 0.6;
  alb *= 1.0 + vary * macro;
  float blot = smoothstep(0.35, 0.9, nz0.a) * vary;
  alb = mix(alb, alb * vec3(0.62, 0.58, 0.52), blot);
  rough = clamp(rough + blot * 0.3 - (nz1.b - 0.5) * 0.15 * vary, 0.04, 1.0);
  if (HAS_LAWN && inLawn > -0.6 && ready > 0.5) {
    float px = max(length(gPx.xz), length(gPy.xz)) + 1e-4;
    if (inLawn > 0.0) {
      if (inBed <= 0.0) {
        // worn beside the ways across it: thin yellow grass, then earth
        float worn = smoothstep(0.42, 0.72, turf.b * 0.95 + (nz1.r - 0.5) * 0.7 * step(0.02, turf.b));
        if (worn > 0.01) {
          int ws = int(uLawnL.z + 0.5);
          float wk = 1.0 / uScale[ws];
          mediump vec4 WA; vec3 WN;
          fetchL(uLawnL.z, vPos.xz * wk, gPx.xz * wk, gPy.xz * wk, WA, WN);
          alb = mix(alb, WA.rgb * uTint[ws], worn);
          nt = normalize(mix(nt, vec3(WN.rg * 2.0 - 1.0, 1.0), worn));
        }
        // mown in stripes: the blades lie one way and back, pale looking along them, dark against; straight and strong on
        // the deck's lawns, faint on the others, the edges soft by the mower's wheels
        float formal = vPos.y > 2.5 ? 1.0 : 0.47;
        vec2 way = formal > 0.7 ? vec2(1.0, 0.0) : vec2(0.7071, 0.7071);
        float s = sin(dot(vPos.xz, vec2(-way.y, way.x)) * 2.4 + (nz1.g - 0.5) * 0.7), sw = clamp(s * 3.0, -1.0, 1.0) * clamp(0.5 / px, 0.0, 1.0);
        vec3 eye = normalize(vPos - cameraPosition);
        alb *= 1.0 + (1.0 - worn) * sw * (0.025 + 0.075 * dot(eye.xz, way)) * (0.35 + 0.65 * formal);
        // clumps leaning their own way, a little yellower or bluer
        alb *= 1.0 + 0.3 * (nz1.a - 0.5) + vec3(0.22, 0.0, -0.18) * (nz0.g - 0.5);
        // long and lush where the mower does not reach
        alb *= mix(vec3(0.6, 0.74, 0.62), vec3(1.0), smoothstep(0.02, 0.55, inLawn + (nz1.b - 0.5) * 0.3));
        rough = max(rough, 0.8);
      }
      // a steel edging round a bed
      alb *= 1.0 - 0.7 * (1.0 - smoothstep(0.03, 0.03 + px, abs(inBed))) * clamp(0.06 / px, 0.0, 1.0);
      metal = 0.0;
    }
    // the kerb: a slim course of the paving's own stone, flush with both
    float kb = smoothstep(-0.2 - px, -0.2 + px, inLawn) * (1.0 - smoothstep(-px, px, inLawn)) * clamp(0.2 / px, 0.0, 1.0);
    float st = (vPos.x + vPos.z) * 0.8, jd = abs(fract(st) - 0.5);
    vec3 stone = mix(vec3(0.03, 0.031, 0.034), vec3(0.05, 0.042, 0.03), step(2.0, vPos.y)) * (0.8 + 0.4 * h21(vec2(floor(st + 0.5), 3.0))) * (0.75 + 0.5 * nz1.b);
    stone *= 1.0 - 0.6 * (1.0 - smoothstep(0.008, 0.02 + px, jd)) * clamp(0.02 / px, 0.0, 1.0);
    alb = mix(alb, stone, kb);
    rough = mix(rough, 0.55, kb);
  }
  // painted floor markings and stains (src/view/floorPaint.ts): a top-down map mixed into the ground floor's albedo,
  // worn through by noise and by the texture's own dark detail (joints, cracks), so it sits in the surface
  if (paintOn > 0.5 && m == 0 && n.y > 0.5 && abs(vPos.y) < 0.05) {
    vec4 P = textureGrad(tPaint, (vPos.xz - uPaint.xy) * uPaint.zw, gPx.xz * uPaint.zw, gPy.xz * uPaint.zw);
    float fine = noiseW(vec2(1.0 / 2.3), vec2(0.0)).b;
    float wear = smoothstep(0.2, 0.62, fine * 0.55 + nz1.r * 0.45 + (nz0.a - 0.5) * 0.3);
    float detail = clamp(dot(alb, vec3(0.33)) / uPaintRef, 0.0, 1.3);
    // (dark paint = stains: they soak in, no wear)
    vec3 pc = P.rgb / max(P.a, 0.004); // (premultiplied map)
    float isPaint = step(0.1, dot(pc, vec3(0.33)));
    float a = P.a * mix(0.7, mix(0.4, 1.0, wear) * smoothstep(0.25, 0.6, detail), isPaint);
    alb = mix(alb, pc * mix(1.0, 0.6 + 0.4 * detail, isPaint), a);
    rough = mix(rough, 0.5, a * 0.6);
    retro = a * isPaint;
  }
  // the same on raised decks (FloorPaint.strips): each deck top's strip of the map
  if (paintOn > 0.5 && n.y > 0.5 && !model) {
    for (int i = 0; i < 3; i++) {
      vec4 r = uPaintStrip[i], to = uPaintStripTo[i];
      if (abs(vPos.y - to.w) > 0.05 || vPos.x < r.x || vPos.x > r.z || vPos.z < r.y || vPos.z > r.w) continue;
      vec2 d = vPos.xz - r.xy;
      bool sw = to.z > 0.5;
      vec4 P = textureGrad(tPaint, (to.xy + (sw ? d.yx : d) - uPaint.xy) * uPaint.zw, (sw ? gPx.zx : gPx.xz) * uPaint.zw, (sw ? gPy.zx : gPy.xz) * uPaint.zw);
      float fine = noiseW(vec2(1.0 / 2.3), vec2(0.0)).b;
      float wear = smoothstep(0.2, 0.62, fine * 0.55 + nz1.r * 0.45 + (nz0.a - 0.5) * 0.3);
      vec3 pc = P.rgb / max(P.a, 0.004);
      float isPaint = step(0.1, dot(pc, vec3(0.33)));
      // (chequer plate: the paint wears off the raised studs, not out of joints)
      float lum = dot(alb, vec3(0.33));
      float a = P.a * mix(1.0, mix(0.45, 1.0, wear), isPaint);
      alb = mix(alb, pc * mix(1.0, 0.55 + 4.0 * lum, isPaint), a);
      rough = mix(rough, 0.55, a * isPaint * 0.5);
      retro = a * isPaint;
    }
  }
  if (uGrow.z > 0.0 && m == 0 && n.y > 0.9) {
    // standing water in the hollows of the floor: dark, flat, glossy
    float pd = noiseW(vec2(1.0 / 27.0), vec2(0.71)).g * 0.7 + nz0.b * 0.3;
    float pw = smoothstep(0.68, 0.78, pd) * uGrow.z;
    alb *= 1.0 - 0.5 * pw;
    rough = mix(rough, 0.1, pw);
    metal *= 1.0 - pw;
    nt = normalize(mix(nt, vec3(0.0, 0.0, 1.0), pw));
  }
  // grime: dark wall feet (soft, noisy line), streaks running down from the tops, worn (lighter) outer edges
  if (side) {
    float foot = 1.0 - smoothstep(0.0, 0.7 + 1.4 * nz1.b, vEdge.x);
    alb *= 1.0 - uGrime * 0.55 * foot;
    float streak = noiseG(vec2(uv.x / 2.3, vEdge.y / 31.0), vec2(gUx.x / 2.3, gEx.y / 31.0), vec2(gUy.x / 2.3, gEy.y / 31.0)).b;
    alb *= 1.0 - uGrime * 0.4 * uGrow.w * smoothstep(0.45, 0.85, streak) * smoothstep(0.0, 1.5, vEdge.y) * (1.0 - foot);
  } else if (n.y > 0.5 && bnd < 0.6) {
    alb *= mix(0.7, 1.0, smoothstep(0.0, 0.6, bnd));
  }
  if (bnd < 0.07 && m != 0) alb = mix(alb, vec3(dot(alb, vec3(0.33)) * 1.6 + 0.05), 0.5 * uGrime);
  // ice lit from within (themes.ts iceGlow): the pale veins carry it, deep patches breathe slowly; the snow over it hides it
  if (uIce.a > 0.0 && m == 4 && ready > 0.5) {
    float lum = dot(alb, vec3(0.33));
    float deep = 0.75 + 0.25 * sin(time * 0.6 + nz0.r * 9.0 + vPos.x * 0.05);
    emit += uIce.rgb * uIce.a * ${glsl(GLOW.ice)} * (0.3 + 1.5 * smoothstep(0.3, 0.8, lum)) * (0.6 + 0.8 * nz0.g) * deep * (side ? 0.6 : 1.0);
  }
  // lying snow (Tundra): drifts against whatever stands on the ground, rime creeping down from snowy tops, snow
  // blown over the edges of ice and in streaks across it: no hard line where snow, ice and structure meet
  if (uSnow.x >= 0.0 && ready > 0.5 && !model && m != 5 && m != 8) {
    float sw = 0.0;
    vec2 suv = vPos.xz, sx = gPx.xz, sy = gPy.xz;
    if (side) {
      float footY = vPos.y - vEdge.z;
      float ground = max(step(abs(footY), 0.35), step(abs(footY + 3.0), 0.35));
      float hgt = uSnow.y * (0.25 + 1.6 * nz1.r * nz1.r + 0.6 * nz0.b);
      sw = ground * (1.0 - smoothstep(hgt * 0.55, hgt, vEdge.z));
      float rime = (1.0 - smoothstep(0.0, 0.1 + 0.55 * nz1.a * nz1.a, vEdge.y)) * step(0.9, vEdge.z + vEdge.y);
      sw = max(sw, rime * uSnow.w);
      // a lip a hand high (the lakes' ice sheets): buried, and lit like the snow round it
      if (ground > 0.5 && vEdge.z + vEdge.y < 0.2) { sw = 1.0; snowLip = 1.0; }
      suv = vec2(uv.x, vPos.y); sx = vec2(gUx.x, gPx.y); sy = vec2(gUy.x, gPy.y);
    } else if (n.y > 0.5 && m == 4) {
      float d = bnd + (nz1.r - 0.5) * 1.1 * uSnow.z + (nz0.g - 0.5) * 0.8 * uSnow.z;
      sw = 1.0 - smoothstep(0.0, uSnow.z * 0.6, d);
      float dust = noiseW(vec2(0.009, 0.06), vec2(0.21)).g * 0.75 + nz1.b * 0.25;
      sw = max(sw, smoothstep(0.56, 0.74, dust) * 0.6);
    }
    if (sw > 0.004) {
      float ssc = uScale[int(uSnow.x + 0.5)];
      mediump vec4 SA; vec3 SN;
      fetchL(uSnow.x, suv / ssc, sx / ssc, sy / ssc, SA, SN);
      // a harder line where the albedo under it is dark or bumpy: the snow fills the low spots first
      sw = smoothstep(0.0, 1.0, sw * 1.25 + (SA.g - 0.75) * 0.5 * sw * (1.0 - sw) * 4.0);
      alb = mix(alb, SA.rgb * uTint[int(uSnow.x + 0.5)] * (1.0 + 0.25 * (nz1.g - 0.5)), sw);
      nt = normalize(mix(nt, vec3(SN.rg * 2.0 - 1.0, 1.0), sw));
      rough = mix(rough, 0.72, sw);
      metal *= 1.0 - sw;
      emit *= 1.0 - sw;
    }
  }
  // (the surface's frame, as uv lies on it)
  vec3 T, B;
  if (vTuv.z > 1.1 && vTuv.z < 1.4) { T = normalize(vec3(-n.z, 0.0, n.x)); B = cross(n, T); }
  else if (side) { vec2 t = normalize(vec2(-n.z, n.x)); T = vec3(t.x, 0.0, t.y); B = vec3(0.0, -1.0, 0.0); }
  else if (m == 2 || m == 8) { vec2 d = m == 8 ? dir : -dir; T = vec3(d.y, 0.0, -d.x); B = -vec3(d.x, 0.0, d.y); }
  else { T = vec3(1.0, 0.0, 0.0); B = vec3(0.0, 0.0, 1.0); }
  vec3 nw = normalize(T * nt.x + B * nt.y + n * nt.z);
  if (side && hasMat(uFootM, m)) {
    float strip = smoothstep(0.03, 0.06, vEdge.x) * smoothstep(0.37, 0.33, vEdge.x);
    emit += uFoot.rgb * uFoot.a * ${glsl(GLOW.foot)} * (strip * 2.2 + smoothstep(1.4, 0.3, vEdge.x) * 0.12);
  }
  // a damp street: wetter in patches, where it is darker and smoother
  mediump float wet = 0.0;
  if (uWet.x > 0.0 && m == 0 && n.y > 0.9 && abs(vPos.x) < uWet.z) {
    float wp = noiseW(vec2(1.0 / 23.0), vec2(0.37)).g * 0.65 + nz0.b * 0.35;
    wet = uWet.x * mix(uWet.y, 1.0, smoothstep(0.38, 0.62, wp));
    alb *= 1.0 - 0.22 * wet;
    rough = mix(rough, uWetR, wet);
  }
  vec3 v = normalize(cameraPosition - vPos);
  float nv = clamp(dot(nw, v), 0.02, 1.0);
  float gloss = (1.0 - rough) * (1.0 - rough);
  // (normal maps finer than a pixel roughen the surface instead of sparkling)
  vec3 dnx = dFdx(nw), dny = dFdy(nw);
  rough = clamp(sqrt(rough * rough + min(0.5 * (dot(dnx, dnx) + dot(dny, dny)), 0.25)), 0.05, 1.0);
  // the surface: metalness / roughness, GGX. Diffuse light on what Fresnel leaves; the baked light's highlight toward
  // where it comes from; the arena's own reflections (src/view/probes.ts), dimmed where the spot is darker than the
  // probe's surroundings or shut in
  // (a highlight is so much times f0 and so much without it, summed as each light is looked at, before the colour is final:
  // no light's direction has to be kept for later)
  mediump vec3 specF = vec3(0.0), spec1 = vec3(0.0);
  // light: baked (or a flat ambient fallback), then the dynamic lights
  mediump vec3 irr;
  // where the baked light comes from, how directional it is there, and how open the spot is
  vec3 kd = n;
  mediump float kl = 0.0, ao = 1.0;
  if (dirOn > 0.5) {
    vec4 q = texture2D(tLmD, vLm);
    kd = q.xyz * 2.0 - 1.0;
    kl = min(length(kd), 1.0);
    kd = kd / max(kl, 1e-3);
    ao = q.a;
  }
  if (lmOn > 0.5) {
    mediump vec4 lm = texture2D(tLm, vLm);
    irr = lm.rgb * lm.a * lmRange * lmExp;
  } else {
    irr = ambient * mix(0.5, 1.0, nw.y * 0.5 + 0.5) * mix(0.45, 1.0, smoothstep(0.0, 2.0, side ? vEdge.x : 2.0));
  }
  #if SHADOWS > 0
  irr = lampShade(irr, shade, vPos, n, kd, kl, lmExp);
  #endif
  // the screen's occlusion on what is not direct light, for as much as the bake (which has the arena's own) does not
  // know of: cars, dressing, and the last hand's breadth of a corner that is finer than its texels
  mediump float open = 1.0;
  #if SCREEN > 0
  {
    open = mix(min(1.0, (so + 0.05) / (min(ao * 1.15, 1.0) + 0.05)), so, 0.35);
    irr *= mix(1.0, open, mix(1.0, 0.4, kl));
  }
  #endif
  // a readability floor: soft hemispheric fill (bounce off everything), so nothing you drive on goes near-black
  // relief: the same light on the bumps, turned toward it or away (a flat texel keeps the baked level)
  float nk = max(dot(n, kd), 0.15);
  mediump vec3 key = irr / nk;
  float kn = max(dot(nw, kd), 0.0);
  irr *= mix(1.0, min(kn / nk, 2.2), uLook.z * kl);
  if (kn > 0.0 && kl > 0.0) {
    vec3 h = normalize(kd + v);
    // (a lamp has a size and the bake one direction for all of them: never a pinpoint)
    float ra = max(rough, 0.3);
    float vh = 1.0 - max(dot(v, h), 0.0), vh2 = vh * vh, f = vh2 * vh2 * vh;
    vec3 e = min(key, vec3(3.0)) * min(ggx(ra * ra, max(dot(nw, h), 0.0), kn, nv) * 3.14159 * kn, 5.0) * uLook.y * kl * kl;
    specF += e * (1.0 - f);
    spec1 += e * f;
  }
  #if KEYS > 0
  // the key light itself, through its shadow map (the bake here has only its bounce)
  float keyOn = 0.0;
  for (int k = 0; k < KEYS; k++) {
    vec3 L;
    vec3 e = keyAt(k, vPos, L) * lmExp;
    float s = keyS[k];
    if (s <= 0.0) continue;
    keyOn = max(keyOn, s);
    e *= s;
    irr += e * mix(dot(n, L), max(dot(nw, L), 0.0), min(uLook.z, 1.0));
    float nl = max(dot(nw, L), 0.0);
    if (nl <= 0.0 || e.r + e.g <= 0.0) continue;
    vec3 h = normalize(L + v);
    float ra = max(rough, 0.3);
    float vh = 1.0 - max(dot(v, h), 0.0), vh2 = vh * vh, f = vh2 * vh2 * vh;
    e = min(e, vec3(mix(2.2, 6.0, uDay.z))) * min(ggx(ra * ra, max(dot(nw, h), 0.0), nl, nv) * 3.14159 * nl, 5.0) * uLook.y * 0.4;
    specF += e * (1.0 - f);
    spec1 += e * f;
  }
  #endif
  #ifdef BAREKEY
  irr += uKeyC[0].rgb * lmExp * (1.0 - uKeyP[0].w) * max(dot(nw, uKeyP[0].xyz), 0.0) * ao * ao * 0.7;
  #endif
  // (where the bake is all but black, under a deck or a pad: what bounces about there, so a floor is never a hole)
  irr += open * bounce * (0.7 + 0.3 * nw.y) * (1.0 - smoothstep(0.02, 0.18, dot(irr, vec3(0.3, 0.5, 0.2))));
  irr += open * fill * (0.55 + 0.45 * nw.y) * (0.25 + 0.75 * ao * ao) * (1.0 + 3.0 * snowLip);
  // show lighting (themes.ts show: the Stadium's screens): big soft coloured sources, no shadow; w = ref distance^2
  for (int i = 0; i < 2; i++) {
    if (uShowP[i].w <= 0.0) continue;
    vec3 d = uShowP[i].xyz - vPos;
    float d2 = dot(d, d);
    irr += uShowC[i] * min(uShowP[i].w / d2, 2.5) * (0.35 + 0.65 * max(dot(nw, d * inversesqrt(d2)), 0.0));
  }
  if (uCoreP.z > 0.0) irr *= 1.0 + uCoreP.z * sin(time * uCoreP.w) * smoothstep(uCoreP.y, uCoreP.x, length(vPos.xz));
  if (uWarmNeutral > 0.0) {
    // an orange lamp on teal steel multiplies out to olive green: under warm light the surface gives up some of its
    // own hue, so the pool of light keeps the lamp's colour
    float warm = clamp((irr.r - irr.b) / max(irr.r + irr.b, 0.02) * 2.4, 0.0, 1.0);
    alb = mix(alb, vec3(dot(alb, vec3(0.25, 0.6, 0.15))), uWarmNeutral * warm);
  }
  mediump vec3 f0 = mix(vec3(0.04), alb * 1.6, metal);
  vec4 br = rough * vec4(-1.0, -0.0275, -0.572, 0.022) + vec4(1.0, 0.0425, 1.04, -0.04);
  float a004 = min(br.x * br.x, exp2(-9.28 * nv)) * br.x + br.y;
  mediump vec2 ab = vec2(-1.04, 1.04) * a004 + br.zw;
  mediump vec3 fenv = f0 * ab.x + ab.y;
  mediump vec3 col = f0 * specF + spec1;
  mediump vec3 dyn = vec3(0.0);
  mediump float beam = 0.0;
  // (read once more: cheaper than a register held since the top)
  reach = int(texelFetch(tLights, ivec2((vPos.xz + 64.0 - uLightMap.xy) * uLightMap.zw - 64.0 * uLightMap.zw), 0).r);
  if ((reach & 65535) != 0) {
  for (int i = 0; i < 4; i++) {
    if ((reach & (1 << i)) == 0) continue;
    vec3 d = vPos - uCar[i].xyz;
    float dist = length(d);
    vec3 dn = d / max(dist, 0.001);
    // (two lamps, uCarF.w to either side: a pool each, one where they meet)
    #ifdef LITE
    float ca = dot(dn, uCarF[i].xyz), spot = smoothstep(${BEAM.cone.toFixed(2)}, 0.97, ca) * (0.5 + 0.5 * smoothstep(0.93, 0.995, ca));
    #else
    vec3 off = normalize(vec3(uCarF[i].z, 1e-4, -uCarF[i].x)) * uCarF[i].w;
    vec2 ca = vec2(dot(normalize(d - off), uCarF[i].xyz), dot(normalize(d + off), uCarF[i].xyz));
    ca = smoothstep(${BEAM.cone.toFixed(2)}, 0.97, ca) * (0.5 + 0.5 * smoothstep(0.93, 0.995, ca));
    float spot = 0.5 * (ca.x + ca.y);
    #endif
    // (a dipped beam: cut off just above level, so it lights the road and what stands on it, not the ceiling)
    float cone = uCar[i].w * spot * (1.0 - smoothstep(0.0, 0.09, dn.y - uCarF[i].y - 0.12));
    float att = cone / (1.0 + dist * dist * 0.0035) * (1.0 - smoothstep(20.0, ${BEAM.range.toFixed(1)}, dist));
    #if SHADOWS
    if (att > 0.0005) att *= headVis(i, vPos, normalize(vN), d);
    #endif
    beam += att;
    dyn += uHead * uCarC[i] * att * (0.3 * smoothstep(0.0, 8.0, dist) * (1.0 + 3.5 * max(nw.y, 0.0)) + 0.32 * max(dot(nw, -dn), 0.0));
  }
  for (int i = 0; i < 8; i++) {
    if ((reach & (16 << i)) == 0) continue;
    vec3 d = uPick[i].xyz - vPos;
    float dist = length(d);
    // (what is past the floor under it or the ceiling over it: fades, no line)
    float past = max(uPickY[i].x - vPos.y, vPos.y - uPickY[i].y);
    float att = (1.0 - smoothstep(0.0, uPick[i].w, dist)) * smoothstep(2.5, 0.0, past);
    dyn += uPickC[i] * att * att * max(dot(nw, d / max(dist, 0.001)) * 0.8 + 0.2, 0.0);
  }
  for (int i = 0; i < 4; i++) {
    if ((reach & (4096 << i)) == 0) continue;
    vec3 d = uBoom[i].xyz - vPos;
    float dist = length(d);
    float att = uBoom[i].w / (1.0 + dist * dist * 0.02) * smoothstep(${BLAST.toFixed(1)}, 4.0, dist);
    #if SHADOWS
    if (att > 0.0005) att *= blastVis(i, normalize(vN), -d);
    #else
    // (no maps: floors between decks take it, over most of a storey)
    att *= smoothstep(7.0, 0.0, max(uBoomY[i].x - vPos.y, vPos.y - uBoomY[i].y));
    #endif
    dyn += vec3(1.0, 0.55, 0.22) * att * max(dot(nw, d / max(dist, 0.001)) * 0.8 + 0.2, 0.0);
  }
  }
  // a far flickering source (themes.ts flare: Road Kill's refinery flares): on what faces it and is not deep in shade
  if (uFlare.w > 0.0) {
    float fl = 0.6 + 0.26 * sin(time * 2.3) * sin(time * 0.71 + 1.3) + 0.14 * sin(time * 11.0 + sin(time * 3.1) * 2.0);
    float lit = smoothstep(uFlareC.a, uFlareC.a * 3.0, dot(irr, vec3(0.3, 0.5, 0.2)));
    dyn += uFlareC.rgb * uFlare.w * fl * lit * max(dot(nw, uFlare.xyz), 0.0);
  }
  // a screen facing -z (Downtown's LED wall): its changing colour on the ground in front of it
  if (uScr.w > 0.0 && vPos.y > uScrC.w) {
    vec3 d = uScr.xyz - vPos;
    float dist = length(d);
    vec3 dn = d / max(dist, 0.001);
    float att = uScr.w * max(dn.z, 0.0) / (1.0 + dist * dist * 0.008) * smoothstep(95.0, 35.0, dist);
    dyn += uScrC.rgb * att * max(dot(nw, dn), 0.0);
  }
  // opt-in per theme: the core's light breathing, rotating beacons (one evaluated: the nearest on its ring)
  if (uSweep.z > 0.5) {
    float sec = 6.2831853 / uSweep.z;
    float k = floor((atan(vPos.x, vPos.z) - uSweepO.x) / sec + 0.5);
    float ba = k * sec + uSweepO.x;
    vec3 d = vPos - vec3(sin(ba) * uSweep.x, uSweep.y, cos(ba) * uSweep.x);
    float dist = length(d);
    vec3 dn = d / max(dist, 0.001);
    float ph = time * uSweep.w + k * 2.4;
    float c = (dn.x * sin(ph) + dn.z * cos(ph)) / max(length(dn.xz), 0.05);
    float c2 = c * c, c8 = c2 * c2 * c2 * c2;
    float att = (c8 * c8 * c8 + 0.004) / (1.0 + dist * dist * 0.006) * smoothstep(uSweepC.a, uSweepC.a * 0.35, dist);
    dyn += uSweepC.rgb * att * max(dot(nw, -dn) * 0.8 + 0.2, 0.0);
  }
  float lvl = dot(irr + dyn, vec3(0.3, 0.5, 0.2));
  col += alb * (1.0 - 0.75 * metal) * (1.0 - fenv) * (irr + dyn);
  vec3 r = reflect(-v, nw);
  if (uEnvN > 0) {
    int pk = probeOf(vPos + n * 0.05);
    mediump vec3 er = envAt(envBox(vPos, r, pk), rough, pk);
    float here = clamp(0.25 + 0.75 * lvl / (uEnvLo[pk].w * 2.5), 0.25, 1.5);
    float shut = min(ao, open);
    float so = clamp(pow(nv + shut, exp2(-16.0 * rough - 1.0)) - 1.0 + shut, 0.0, 1.0);
    er *= mix(1.0, here, 0.35 + 0.65 * rough) * so;
    #if SCREEN > 1
    // what the screen itself shows of the mirror image (cars, blasts, lamps where they are now) in place of the probe,
    // which only knows the empty arena; the bumps push it about, a rougher floor blurs it and then lets it go
    if (n.y > 0.9) {
      vec3 tilt = (viewMatrix * vec4(nw - n, 0.0)).xyz;
      vec4 mr = mirror(vec2(tilt.x, tilt.y) * vec2(0.09, 0.16) * uMirror, smoothstep(0.12, 0.38, rough)) * smoothstep(0.68, 0.42, rough);
      er = er * (1.0 - mr.a) + mr.rgb;
    }
    #endif
    col += er * fenv * uLook.x * smoothstep(-0.25, 0.05, dot(r, n));
  } else {
    vec3 env = mix(skyHor * 1.5, skyTop, clamp(r.y * 1.5, 0.0, 1.0)) * 0.6 + (irr + dyn) * 0.35;
    col += env * fenv;
  }
  // pickups, blasts: their glow in whatever is glossy
  #ifndef LITE
  if (gloss > 0.06) {
    float pw = 4.0 + 120.0 * gloss * gloss, pn = (0.1 + 2.0 * gloss) * (0.04 + ab.y);
    // (the squared cosine under which that power is less than a millionth: most lights are nowhere near the ray)
    float cut = exp2(-40.0 / pw);
    // (all twelve asked first, without a branch, as it is mostly none of them)
    int hit = 0;
    for (int i = 0; i < 12; i++) {
      vec4 q = i < 8 ? uPick[i] : uBoom[i - 8];
      vec3 d = q.xyz - vPos;
      float rd = dot(r, d);
      hit |= int(q.w > 0.0 && rd > 0.0 && rd * rd >= cut * dot(d, d)) << i;
    }
    if (hit != 0)
      for (int i = 0; i < 12; i++) {
        if ((hit >> i & 1) == 0) continue;
        vec4 q = i < 8 ? uPick[i] : uBoom[i - 8];
        vec3 d = q.xyz - vPos;
        float d2 = dot(d, d), p = pn * pow(dot(r, d) * inversesqrt(d2), pw);
        col += i < 8 ? uPickC[i] * (p * 6.0 / (1.0 + d2 * 0.02)) : vec3(1.0, 0.55, 0.22) * (q.w * p * 4.0 / (1.0 + d2 * 0.01));
      }
  }
  #endif
  if (wet > 0.0) {
    // the shop rows mirrored in the wet: the ray off the (calmed) surface to the wall it meets, the colour of the
    // shop there, smeared tall as a rough road does
    vec3 nf = normalize(mix(nw, n, 0.55));
    vec3 rr = reflect(-v, nf);
    if (abs(rr.x) > 0.03) {
      float sx = sign(rr.x);
      float tw = (sx * uWet.z - vPos.x) / rr.x;
      float hy = rr.y * tw;
      float lvl = floor(clamp((vPos.y + 4.0) / 8.0, 0.0, 2.0));
      vec3 sc = textureLod(tWet, vec2((vPos.z + rr.z * tw) * uWet.w + 0.5, (lvl * 2.0 + (sx > 0.0 ? 1.5 : 0.5)) / 6.0), 0.0).rgb;
      float band = smoothstep(0.2, 2.6, hy) * smoothstep(12.0, 4.6, hy);
      float fr = 0.03 + 0.97 * pow(1.0 - max(dot(nf, v), 0.0), 5.0);
      // what stands in the way (textures.json wet.occ): the length of the ray inside a box fades the mirror out
      float open = 1.0;
      vec3 ro = vPos + vec3(0.0, 0.05, 0.0), inv = 1.0 / (rr + vec3(1e-5));
      for (int i = 0; i < 16; i++) {
        if (i >= uOccN) break;
        vec3 t0 = (uOccA[i] - ro) * inv, t1 = (uOccB[i] - ro) * inv;
        vec3 lo = min(t0, t1), hi = max(t0, t1);
        float tn = max(max(lo.x, lo.y), max(lo.z, 0.0)), tf = min(min(hi.x, hi.y), min(hi.z, tw));
        open *= 1.0 - clamp((tf - tn) / 0.5, 0.0, 1.0);
      }
      col += sc * uDay.y * band * fr * wet * smoothstep(60.0, 15.0, tw) * open;
    }
  }
  gradsAgain(4.0);
  float deep = dot(cameraPosition - vPos, vec3(viewMatrix[0].z, viewMatrix[1].z, viewMatrix[2].z));
  // the key's glitter (themes.ts glint): a streak toward the moon on gloss, sparkles on snow and ice where it is lit
  if (uGlint.w > 0.0 && nw.y > 0.3) {
    #if KEYS > 0
    float lit = keyOn;
    #else
    float lit = smoothstep(uGlintC.a, uGlintC.a * 2.2, lvl);
    #endif
    float streak = pow(max(dot(r, uGlint.xyz), 0.0), mix(18.0, 260.0, gloss)) * (0.15 + 2.2 * gloss);
    vec4 sp = noiseW(vec2(1.9), vec2(0.0));
    vec3 fn = normalize(nw + (sp.rgb - 0.5) * 0.9);
    vec3 hv = normalize(v + uGlint.xyz);
    float spark = pow(max(dot(fn, hv), 0.0), 240.0) * smoothstep(90.0, 20.0, deep) * step(0.55, sp.a);
    col += uGlintC.rgb * uGlint.w * lit * (streak + spark * 5.0);
  }
  // road paint and hazard stripes are retroreflective: in the headlights they answer straight back
  col += alb * uHead * beam * retro * 1.6;
  col += emit * uLook.w;
  //@RULED
  float fog = (1.0 - exp(-fogDensity * max(length(cameraPosition - vPos) - fogNear, 0.0)));
  // (the surroundings' own fog, env/kit.ts: no seam at the wall's top)
  gl_FragColor = vec4(mix(col, mix(fogCol, skyHor, smoothstep(120.0, 600.0, deep)), fog), 1.0);
}`;

/** Which lamp a lens is of, and so when it burns: into its tint (red + 10: all day; + 20 .. 90: from its own moment of the
 * dusk). Once an arena: its buffers are kept for a rematch. */
function lensHours(def: ArenaDef, geo: THREE.BufferGeometry): void {
  if (geo.userData.lenses) return;
  geo.userData.lenses = true;
  const mat = geo.getAttribute("aMat"),
    tint = geo.getAttribute("aTint"),
    pos = geo.getAttribute("position");
  const L = lampSpots(def);
  for (let i = 0; i < mat.count; i += 3) {
    if (Math.floor(mat.getX(i) + 0.5) !== 5) continue;
    const c = [0, 1, 2].map(
      (k) => (pos.getComponent(i, k) + pos.getComponent(i + 1, k) + pos.getComponent(i + 2, k)) / 3,
    );
    let best = 1e9,
      all = false,
      turn = 1;
    for (const l of L) {
      const d = (l.p[0] - c[0]) ** 2 + (l.p[1] - c[1]) ** 2 + (l.p[2] - c[2]) ** 2;
      if (d >= best) continue;
      best = d;
      all = l.all;
      turn = 1 + (Math.abs(Math.round(l.p[0] * 7.3 + l.p[2] * 3.1 + l.p[1])) % 8);
    }
    // (a lens with no lamp near it is a sign, a strip, a marker: always lit)
    if (best > 64) all = true;
    for (let v = i; v < i + 3; v++) tint.setX(v, tint.getX(v) + 10 * (all ? 1 : 1 + turn));
  }
  tint.needsUpdate = true;
}

const ALL_FEATS = { FACADE: true, PAVE: true, HEX: true, TWICE: true, BLEND: true, AWNING: true, LAWN: true };

/** Which of the shader's ways to lay a layer any face of this arena can take: what it has none of is left out of its shader
 * (a table read by a number that varies tells the compiler nothing, even when all of it is zero). */
function featsOf(
  u: Record<"uLayer" | "uUnder" | "uSkin" | "uBomb" | "uVar", { value: number[] }> &
    Record<"uZoneP" | "uBlend", { value: THREE.Vector4[] }> &
    Record<"uStrip" | "uCap" | "uEdgeT", { value: THREE.Vector3 }> & {
      uCeil: { value: number };
      uZone: { value: THREE.Vector2 };
      lawnOn: { value: number };
    },
  geo: THREE.BufferGeometry,
): Record<keyof typeof ALL_FEATS, boolean> {
  const layers = [u.uLayer, u.uUnder, u.uSkin].flatMap((x) => x.value).concat(u.uZoneP.value.map((z) => z.x));
  layers.push(u.uStrip.value.x, u.uStrip.value.y, u.uCap.value.x, u.uEdgeT.value.x, u.uZone.value.y, u.uCeil.value);
  const slots = [...new Set(layers.filter((l) => l >= 0))].map((l) =>
    l >= 99.5 ? SHARED_AT + Math.round(l - 100) : Math.floor(l + 0.5),
  );
  const bomb = (f: (b: number) => boolean) => slots.some((i) => f(u.uBomb.value[i]));
  const mat = geo.getAttribute("aMat");
  let awning = false;
  for (let i = 0; i < mat.count && !awning; i += 3) awning = Math.floor(mat.getX(i) + 0.5) === 14;
  return {
    FACADE: slots.some((i) => u.uVar.value[i] !== 0),
    PAVE: bomb((b) => b === 4),
    HEX: bomb((b) => b === 3),
    TWICE: bomb((b) => b === 1 || b === 2 || b === 5),
    BLEND: slots.some((i) => u.uBlend.value[i].y !== 0 || u.uBlend.value[i].w !== 0),
    AWNING: awning,
    LAWN: u.lawnOn.value > 0,
  };
}

/** The arena shader with the scene passes that are on (src/view/gfx); `keys`: how many key lights are drawn live. */
function passes(src: string, keys: number, has: Record<string, boolean>, none = false): string {
  const s = none ? 0 : GFX.shadows,
    screen = none ? 0 : GFX.refl ? 2 : GFX.ao ? 1 : 0;
  // (the plainer shader has no shadow map: a sun with none, as far as the spot is open)
  const live = none ? 0 : keys,
    bare = none && keys > 0;
  const flags = Object.entries(has)
    .map(([k, on]) => `#define HAS_${k} ${on}\n`)
    .join("");
  const head = `${flags}#define SHADOWS ${s}\n#define KEYS ${live}\n#define SCREEN ${screen}\n`;
  return (
    head +
    src.replace(
      "//@PASSES",
      `${s ? shadowGlsl(s) : live ? keyGlsl : bare ? "#define BAREKEY\nuniform vec4 uKeyP[2]; uniform vec4 uKeyC[2];" : ""}\n${screen ? SCREEN_GLSL : ""}`,
    )
  );
}

/** The arena until its textures are in (seconds, on a slow line): its own colours in its baked light, once that is there,
 * and the headlights. Some twenty uniforms: it links anywhere. */
const waitFrag = /* glsl */ `
uniform vec3 ambient; uniform vec3 fill; uniform vec3 fogCol; uniform float fogDensity; uniform float fogNear;
uniform sampler2D tLm; uniform float lmOn; uniform float lmRange; uniform float lmExp; uniform sampler2D tNoise;
uniform vec4 uCar[4]; uniform vec4 uCarF[4]; uniform vec3 uHead; uniform vec4 uKeyP[2]; uniform vec4 uKeyC[2];
flat varying float vMat; varying vec3 vPos; varying vec3 vN; varying vec3 vCol; flat varying vec3 vTint; varying float vFog; varying vec2 vLm; varying vec3 vEdge;
void main() {
  vec3 n = normalize(vN);
  int m = int(floor(vMat + 0.5));
  bool side = abs(n.y) < 0.5;
  vec4 nz = texture2D(tNoise, (side ? vec2(vPos.x + vPos.z, vPos.y) : vPos.xz) / 23.0);
  vec4 nf = texture2D(tNoise, (side ? vec2(vPos.x + vPos.z, vPos.y) : vPos.xz) / 3.7);
  // (the flat colours are only there to be covered: next to black. Lifted to what the textures come to)
  vec3 alb = (vCol * 2.0 + 0.09) * (0.55 + 0.6 * nz.r + 0.35 * nf.g);
  vec4 lm = texture2D(tLm, vLm);
  vec3 irr = lmOn > 0.5 ? lm.rgb * lm.a * lmRange * lmExp : ambient * (0.75 + 0.25 * n.y) * mix(0.45, 1.0, smoothstep(0.0, 2.0, side ? vEdge.x : 2.0));
  // (enough to drive by: with no light map yet every wall and floor has to be seen for what it is)
  // (the hour's sun, where the map leaves it out)
  irr += uKeyC[0].rgb * lmExp * (1.0 - uKeyP[0].w) * max(dot(n, uKeyP[0].xyz), 0.0) * 0.6;
  irr += fill * (0.8 + 0.4 * n.y) + (lmOn > 0.5 ? 0.15 : 1.1) * (0.65 + 0.35 * n.y);
  for (int i = 0; i < 4; i++) {
    vec3 d = vPos - uCar[i].xyz;
    float r = length(d);
    vec3 u = d / max(r, 0.01);
    irr += uCar[i].w * uHead * smoothstep(${BEAM.cone.toFixed(2)}, 0.97, dot(u, uCarF[i].xyz)) / (1.0 + r * r * 0.0035) * smoothstep(${BEAM.range.toFixed(1)}, 20.0, r)
      * (0.3 * smoothstep(0.0, 11.0, r) * max(n.y, 0.0) + 0.2 * max(dot(n, -u), 0.0));
  }
  // (lamps and boost strips show from the start)
  vec3 col = alb * irr + (m == 5 || m == 8 ? vCol * vTint * 1.5 : vec3(0.0));
  float fog = 1.0 - exp(-fogDensity * max(vFog - fogNear, 0.0));
  gl_FragColor = vec4(mix(col, fogCol, fog), 1.0);
}`;
/** `?nofold`: the one shader for all arenas, its uniforms open to a tool (needs some 1,100 uniform vectors). */
const NOFOLD = typeof location !== "undefined" && location.search.includes("nofold");

const lin = (c: string) => new THREE.Color(c).convertSRGBToLinear();
/** Theme.bounce in a soft tint of the fill's colour, at that level whatever the colour. */
function bounceOf(th: Theme): THREE.Color {
  const c = lin(th.fillColor);
  c.multiplyScalar(1 / (0.3 * c.r + 0.5 * c.g + 0.2 * c.b)).lerp(new THREE.Color(1, 1, 1), 0.5);
  return c.multiplyScalar(th.bounce ?? 0.2);
}
const MAX_PICKS = 8;
/** Phones (and ?envlite / ?fxlite) take the shared props' atlas at half size. */
const LITE_PROPS = (): boolean => {
  const q = typeof location !== "undefined" ? new URLSearchParams(location.search) : null;
  return (
    !!q?.has("envlite") ||
    !!q?.has("fxlite") ||
    (typeof window !== "undefined" && !!window.matchMedia?.("(pointer: coarse)").matches)
  );
};

/** The colour of the shop standing at each z of the walls x = +-wallX, per terrace (rows: level x 2 + side), for the
 * wet street's reflections: the same colours the bake spills from the signs (data/lights.json shopSpill). */
function shopRowMap(arena: Arena, wallX: number, name: string): THREE.DataTexture {
  const W = 512,
    H = 6;
  const px = new Uint8Array(W * H * 4);
  const cols = (
    (lightsJson as unknown as Record<string, { shopSpill?: { colors: string[] } }>)[name]?.shopSpill?.colors ?? [
      "#ffffff",
    ]
  ).map((c) => new THREE.Color(c));
  const size = arena.def.size;
  for (const b of arenaGeo(arena.def).bays) {
    if (Math.abs(Math.abs(b.o[0]) - wallX) > 0.1 || b.n[0] * b.o[0] > 0) continue;
    const row = Math.min(2, Math.max(0, Math.round(b.o[1] / 8))) * 2 + (b.o[0] > 0 ? 1 : 0);
    const z0 = Math.min(b.o[2], b.o[2] + b.a[2] * b.w),
      z1 = Math.max(b.o[2], b.o[2] + b.a[2] * b.w);
    const c = cols[b.shop % cols.length];
    // (a pier's width of dark between neighbours)
    const i0 = Math.ceil(((z0 + 0.5) / size + 0.5) * W),
      i1 = Math.floor(((z1 - 0.5) / size + 0.5) * W);
    for (let i = Math.max(0, i0); i <= Math.min(W - 1, i1); i++) {
      const o = (row * W + i) * 4;
      px[o] = c.r * 255;
      px[o + 1] = c.g * 255;
      px[o + 2] = c.b * 255;
      px[o + 3] = 255;
    }
  }
  // soft edges: a rough road does not mirror a shop's outline
  const R = 5;
  const src = px.slice();
  for (let r = 0; r < H; r++)
    for (let i = 0; i < W; i++)
      for (let k = 0; k < 3; k++) {
        let a = 0;
        for (let d = -R; d <= R; d++) a += src[(r * W + Math.min(W - 1, Math.max(0, i + d))) * 4 + k];
        px[(r * W + i) * 4 + k] = a / (2 * R + 1);
      }
  const tex = new THREE.DataTexture(px, W, H, THREE.RGBAFormat);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

/** Starts the arena's downloads ahead of its match (beside the worker building its geometry). The last arena's
 * textures leave the GPU: only while nothing draws it. */
export function fetchArena(def: ArenaDef, gl: THREE.WebGLRenderer): void {
  const name = texName(def.theme ?? def.name);
  if (hasTextures(name)) void loadArenaArrays(gl, name).catch(() => undefined);
  fetchLightmap(def.name, 2048, GFX.shadows > 0 && ownKeys(def).length > 0);
}

export interface ArenaMesh {
  mesh: THREE.Mesh;
  update(time: number): void;
  loaded: Promise<void>;
  lightmap: Lightmap | null;
  /** The arena's reflections, once they have been captured (null: off). */
  setProbes(set: ProbeSet | null): void;
  /** Light that is neither baked nor a frame's event (Downtown's LED wall): added to `out` for a thing at p. */
  ambientAt?(p: { x: number; y: number; z: number }, out: THREE.Color): void;
  /** Dynamic lights for this frame: cars' headlights (between them, forward, half the way across, how far on, their tint), pickups
   * (pos, radius, colour), explosions; `y`: the floor and the ceiling that keep one in. */
  lights(
    cars: { pos: THREE.Vector3; fwd: THREE.Vector3; half: number; on: number; tint: THREE.Color }[],
    picks: { pos: THREE.Vector3; r: number; color: THREE.Color; y: THREE.Vector2 }[],
    /** By slot: a blast keeps its own for as long as it burns. */
    booms: ({ pos: THREE.Vector3; k: number; y: THREE.Vector2 } | undefined)[],
  ): void;
  /** The hour's light into the shader's own numbers (src/view/day). */
  daily(): void;
  /** The scene passes were switched (src/view/gfx/settings.ts): the light map and the shader that go with them. */
  repass(): Promise<void>;
}

/** The uniforms written in place while a battle runs; the others are sent again only when their value is replaced
 * (src/view/submit.ts UniformsOnce). A new per-frame uniform has to be named here. */
const DAILY = [
  "fill",
  "bounce",
  "skyTop",
  "skyHor",
  "fogCol",
  "fogDensity",
  "uDay",
  "uHead",
  "uGlint",
  "uGlintC",
  "uFlare",
  "uSweepC",
];
const LIVE = [
  "uShowC",
  "uScrC",
  "uCar",
  "uCarF",
  "uCarC",
  "uPick",
  "uPickC",
  "uPickY",
  "uBoom",
  "uBoomY",
  ...SHADOW_NAMES,
  ...SCREEN_NAMES,
  ...RULE_NAMES,
];
/** What stays a uniform in the shader compiled for one arena: those, the clock, and the reflection probes, which are taken
 * of the finished arena, after its shader is compiled. */
const KEPT = new Set([...LIVE, "time", "uEnvN", "uEnvLo", "uEnvHi", "uEnvP"]);

/** `rules`: the marks the match's rules may lay on the ground (src/view/fx/hazards.ts). */
export function buildArenaMesh(
  arena: Arena,
  th: Theme,
  gl?: THREE.WebGLRenderer,
  day: Day | null = null,
  rules: RuleFeats | null = null,
): ArenaMesh {
  clearRules();
  const frag = withRules(arenaFrag, rules);
  arenaImages(arena.def.name);
  const built = arenaGeo(arena.def);
  const geo = arenaGeometry(built);
  if (day) lensHours(arena.def, geo);
  const grid = new LightGrid(geo.boundingBox!);
  MOMENT_U.tLights.value = grid.tex;
  MOMENT_U.uLightMap.value.copy(grid.map);
  const u = {
    ambient: { value: lin(th.hemiSky).multiplyScalar(th.ambient) },
    fill: { value: lin(th.fillColor).multiplyScalar(th.fill) },
    bounce: { value: bounceOf(th) },
    uDay: { value: new THREE.Vector4(1, 1, 1, 1) },
    uWarmNeutral: { value: th.warmNeutral ?? 0 },
    neonA: { value: lin(th.neonA) },
    skyTop: { value: lin(th.skyTop) },
    skyHor: { value: lin(th.skyHorizon) },
    fogCol: { value: lin(th.fog) },
    fogDensity: { value: th.fogDensity },
    fogNear: { value: 8 },
    time: { value: 0 },
    tAlb: { value: null as THREE.Texture | null },
    tNrm: { value: null as THREE.Texture | null },
    sAlb: { value: null as THREE.Texture | null },
    sNrm: { value: null as THREE.Texture | null },
    tLm: { value: null as THREE.Texture | null },
    tLmD: { value: null as THREE.Texture | null },
    dirOn: { value: 0 },
    uPbr: { value: Array.from({ length: SLOTS }, () => new THREE.Vector4(0.8, 0, 1, 0.8)) },
    uLook: {
      value: new THREE.Vector4(th.reflect ?? 1, th.keySpec ?? 1, th.relief ?? 0.85, th.emit ?? 2),
    },
    tEnv: { value: null as THREE.Texture | null },
    uEnvN: { value: 0 },
    uEnvLo: { value: Array.from({ length: MAX_PROBES }, () => new THREE.Vector4()) },
    uEnvHi: { value: Array.from({ length: MAX_PROBES }, () => new THREE.Vector4()) },
    uEnvP: { value: Array.from({ length: MAX_PROBES }, () => new THREE.Vector3()) },
    lmOn: { value: 0 },
    lmRange: { value: 8 },
    lmExp: { value: 1 },
    tModel: { value: null as THREE.Texture | null },
    modelOn: { value: 0 },
    tProps: { value: null as THREE.Texture | null },
    propsOn: { value: 0 },
    tNoise: { value: noiseTexture() },
    ready: { value: 0 },
    uLayer: { value: new Array(48).fill(0) },
    uUnder: { value: new Array(16).fill(-1) },
    uSkin: { value: new Array(SKINS * 3).fill(-1) },
    uBaseH: { value: new Array(16).fill(0) },
    uScale: { value: new Array(SLOTS).fill(4) },
    uGlow: { value: new Array(SLOTS).fill(0) },
    uTint: { value: Array.from({ length: SLOTS }, () => new THREE.Vector3(1, 1, 1)) },
    uVary: { value: new Array(SLOTS).fill(0.3) },
    uBomb: { value: new Array(SLOTS).fill(0) },
    uZoneR: { value: Array.from({ length: 24 }, () => new THREE.Vector4()) },
    uZoneP: { value: Array.from({ length: 24 }, () => new THREE.Vector4()) },
    uZoneN: { value: 0 },
    /** uBlend's amounts alone (what is read together is held together). */
    uBlendK: { value: Array.from({ length: SLOTS }, () => new THREE.Vector2()) },
    uBlend: { value: Array.from({ length: SLOTS }, () => new THREE.Vector4(-1, 0, -1, 0)) },
    uPave: { value: Array.from({ length: SLOTS }, () => new THREE.Vector4(1, 1, 0, 0.02)) },
    uVar: { value: new Array(SLOTS).fill(0) },
    sShop: SHOPS.tex,
    shopOn: SHOPS.on,
    sRoom: ROOMS.tex,
    roomOn: ROOMS.on,
    uRoom: { value: new THREE.Vector4(0.3, 0.45, 3.35, 4.5) },
    uShop: { value: new THREE.Vector4(6, 5, 4, 16) },
    uBlock: { value: new THREE.Vector2(0, 0) },
    uFac: { value: new THREE.Vector4(0, 0, 0, 0) },
    uGnd: { value: new THREE.Vector4(0, 0, 0, 0) },
    uGndY: { value: new THREE.Vector4(0, 0, 0, 0) },
    uStrips: { value: [0, 1, 2, 3].map(() => new THREE.Vector4(0, 0, -1, -1)) },
    uStripK: { value: [0, 1, 2, 3].map(() => new THREE.Vector2()) },
    uStrip: { value: new THREE.Vector3(-1, -1, 0) },
    uAwnA: { value: AWNINGS.a },
    uAwnB: { value: AWNINGS.b },
    uCeil: { value: -1 },
    uModelGain: { value: 0.4 },
    uPropGain: { value: 0.4 },
    uPropWear: { value: 0 },
    uGlowTint: { value: 0 },
    uZone: { value: new THREE.Vector2(0, -1) },
    uZoneC: { value: new THREE.Vector2(0, 0) },
    uCoreP: { value: new THREE.Vector4(0, 0, 0, 0) },
    uSweep: { value: new THREE.Vector4(0, 0, 0, 0) },
    uSweepC: { value: new THREE.Vector4(0, 0, 0, 1) },
    uSweepO: { value: new THREE.Vector2(0, 0) },
    uFoot: { value: new THREE.Vector4(0, 0, 0, 0) },
    uFootM: { value: 0 },
    uWallWear: { value: new THREE.Vector4(0, 0, 0, 0) },
    uWallWearL: { value: -1 },
    uCap: { value: new THREE.Vector3(-1, 0, 0) },
    uEdgeT: { value: new THREE.Vector3(-1, 0, 0) },
    uGrime: { value: th.grime },
    uSnow: { value: new THREE.Vector4(-1, 0, 0, 0) },
    tPaint: { value: null as THREE.Texture | null },
    uPaint: { value: new THREE.Vector4(0, 0, 1, 1) },
    paintOn: { value: 0 },
    uPaintRef: { value: 0.15 },
    uPaintStrip: { value: [0, 1, 2].map(() => new THREE.Vector4(0, 0, 0, 0)) },
    uPaintStripTo: { value: [0, 1, 2].map(() => new THREE.Vector4(0, 0, 0, -1e4)) },
    uPaintBox: { value: new THREE.Vector4(0, 0, 0, 1) },
    uPaintCell: { value: new THREE.Vector3(1, 1, 1) },
    tLawn: { value: null as THREE.Texture | null },
    lawnOn: { value: 0 },
    uLawn: { value: new THREE.Vector3() },
    uLawnD: { value: new THREE.Vector3() },
    uLawnL: { value: new THREE.Vector3() },
    uGrow: { value: new THREE.Vector4(-1, 0, 0, 1) },
    uLamp: { value: new THREE.Vector4(0, 0, 0, 0) },
    uWet: { value: new THREE.Vector4(0, 0, 0, 0) },
    uWetR: { value: 0.4 },
    uOccA: { value: Array.from({ length: 16 }, () => new THREE.Vector3()) },
    uOccB: { value: Array.from({ length: 16 }, () => new THREE.Vector3()) },
    uOccN: { value: 0 },
    tWet: { value: null as THREE.Texture | null },
    uScr: { value: new THREE.Vector4(0, 0, 0, 0) },
    uScrC: { value: new THREE.Vector4(0, 0, 0, 0) },
    uIce: {
      value: th.iceGlow ? new THREE.Vector4(...lin(th.iceGlow.color).toArray(), th.iceGlow.power) : new THREE.Vector4(),
    },
    uGlint: {
      value: th.glint
        ? new THREE.Vector4(...new THREE.Vector3(...th.glint.dir).normalize().toArray(), th.glint.power)
        : new THREE.Vector4(),
    },
    uGlintC: {
      value: th.glint ? new THREE.Vector4(...lin(th.glint.color).toArray(), th.glint.lit) : new THREE.Vector4(),
    },
    uLensTint: { value: th.lensTint ? 1 : 0 },
    uFlare: {
      value: th.flare
        ? new THREE.Vector4(...new THREE.Vector3(...th.flare.dir).normalize().toArray(), th.flare.power)
        : new THREE.Vector4(),
    },
    uFlareC: {
      value: th.flare ? new THREE.Vector4(...lin(th.flare.color).toArray(), th.flare.shade) : new THREE.Vector4(),
    },
    uCar: { value: MOMENT_U.uCar.value },
    uCarF: { value: MOMENT_U.uCarF.value },
    uCarC: { value: MOMENT_U.uCarC.value },
    uHead: { value: lin(th.headlights).multiplyScalar(th.headlightPower) },
    uPick: { value: MOMENT_U.uPick.value },
    uPickC: { value: MOMENT_U.uPickC.value },
    uPickY: { value: Array.from({ length: MAX_PICKS }, () => new THREE.Vector2(-1e4, 1e4)) },
    uBoom: { value: MOMENT_U.uBoom.value },
    uBoomY: { value: MOMENT_U.uBoomY.value },
    uMirror: { value: 1 },
    ...SHADOW_U,
    ...SCREEN_U,
    ...RULE_U,
    tLights: MOMENT_U.tLights,
    uLightMap: MOMENT_U.uLightMap,
    uShowP: {
      value: [0, 1].map(
        (i) => new THREE.Vector4(...(th.show?.pos[i] ?? [0, 0, 0]), th.show?.pos[i] ? th.show.ref ** 2 : 0),
      ),
    },
    uShowC: { value: [0, 1].map(() => new THREE.Vector3()) },
  };
  if (th.corePulse) u.uCoreP.value.set(th.corePulse.r0, th.corePulse.r1, th.corePulse.amp, th.corePulse.rate);
  if (th.beacons && !LITE_PROPS()) {
    const k = th.beacons;
    const c = lin(k.color).multiplyScalar(k.power);
    u.uSweep.value.set(k.r, k.y, k.n, k.rate);
    u.uSweepC.value.set(c.r, c.g, c.b, k.reach);
    u.uSweepO.value.set((k.off * Math.PI) / 180, 0);
  }
  const sweep = th.beacons && !LITE_PROPS() ? lin(th.beacons.color).multiplyScalar(th.beacons.power) : null;
  const head = u.uHead.value.clone();
  const showTmp: [number, number, number] = [0, 0, 0];
  const name = texName(arena.def.theme ?? arena.def.name);
  let loaded: Promise<unknown> = Promise.resolve();
  const am: ArenaMesh = {
    mesh: null as unknown as THREE.Mesh,
    update: (time) => {
      u.time.value = time;
      const sh = th.show;
      if (sh)
        u.uShowC.value.forEach((c, i) => {
          if (sh.pos[i])
            c.fromArray(showColor(sh, i, time, showTmp)).multiplyScalar(sh.power * (day ? day.S.lamps : 1));
        });
    },
    loaded: Promise.resolve(),
    lightmap: null,
    repass: () => Promise.resolve(),
    daily: () => {
      if (!day) return;
      const S = day.S;
      const set = (k: "fill" | "bounce" | "skyTop" | "skyHor" | "fogCol", c: THREE.Color) => u[k].value.copy(c);
      set("fill", S.fill);
      set("bounce", S.under);
      set("skyTop", S.dome.cloudSky);
      set("skyHor", S.haze);
      set("fogCol", S.fog);
      u.fogDensity.value = S.fogDensity;
      u.uDay.value.set(S.lamps, S.signs, S.sig, 1);
      u.uHead.value.copy(head).multiplyScalar(S.head);
      MOMENT_U.uHead.value.copy(u.uHead.value);
      if (th.glint) {
        const g = u.uGlint.value,
          c = S.key.color,
          l = Math.max(0.3 * c.r + 0.5 * c.g + 0.2 * c.b, 1e-3);
        g.set(
          S.key.dir.x,
          S.key.dir.y,
          S.key.dir.z,
          th.glint.power * Math.min(1, l * 1.2) * (S.sig + (1 - S.sig) * 0.7),
        );
        u.uGlintC.value.set(c.r / l, c.g / l, c.b / l, th.glint.lit);
      }
      if (th.flare) u.uFlare.value.w = th.flare.power * (0.25 + 0.75 * S.lamps);
      if (sweep) u.uSweepC.value.set(sweep.r * S.beams, sweep.g * S.beams, sweep.b * S.beams, th.beacons!.reach);
    },
    setProbes: (set) => {
      u.uEnvN.value = set?.n ?? 0;
      u.tEnv.value = set?.tex ?? null;
      if (!set) return;
      u.uEnvLo.value = set.lo;
      u.uEnvHi.value = set.hi;
      u.uEnvP.value = set.pos;
    },
    lights(cars, picks, booms) {
      grid.begin();
      cars.forEach((c, i) => {
        if (i > 3) return;
        u.uCar.value[i].set(c.pos.x, c.pos.y, c.pos.z, c.on > 0.01 ? c.on : 0);
        u.uCarF.value[i].set(c.fwd.x, c.fwd.y, c.fwd.z, c.half);
        u.uCarC.value[i].copy(c.tint);
        // (one cone from a little behind has both lamps' in it)
        if (c.on > 0.01)
          grid.add(
            i,
            c.pos.x - c.fwd.x * c.half,
            c.pos.z - c.fwd.z * c.half,
            BEAM.range + 2 * c.half,
            c.fwd,
            BEAM.cone - 0.01,
          );
      });
      for (let i = cars.length; i < 4; i++) u.uCar.value[i].w = 0;
      for (let i = 0; i < MAX_PICKS; i++) {
        const p = picks[i];
        if (p) {
          u.uPick.value[i].set(p.pos.x, p.pos.y, p.pos.z, p.r);
          u.uPickC.value[i].set(p.color.r, p.color.g, p.color.b);
          u.uPickY.value[i].copy(p.y);
          if (p.r > 0) grid.add(4 + i, p.pos.x, p.pos.z, p.r);
        } else u.uPick.value[i].w = 0;
      }
      for (let i = 0; i < 4; i++) {
        const bm = booms[i];
        if (bm) {
          u.uBoom.value[i].set(bm.pos.x, bm.pos.y, bm.pos.z, bm.k);
          u.uBoomY.value[i].copy(bm.y);
          if (bm.k > 0) grid.add(12 + i, bm.pos.x, bm.pos.z, BLAST);
        } else u.uBoom.value[i].w = 0;
      }
      grid.end();
    },
  };
  if (gl && hasTextures(name)) {
    const t = texTable(name);
    u.uLayer.value = t.layer;
    u.uUnder.value = t.under;
    u.uSkin.value = t.skin;
    u.uBaseH.value = t.baseH;
    u.uScale.value = t.scale;
    u.uGlow.value = t.glow;
    u.uTint.value = t.tint;
    u.uPbr.value = t.pbr;
    u.uVary.value = t.vary;
    // (phones: the stochastic layers fall back to the two-sample blend)
    u.uBomb.value = LITE_PROPS() ? t.bomb.map((b, i) => (b === 3 ? (t.pave[i].y > 0.5 ? 1 : 2) : b)) : t.bomb;
    u.uPave.value = t.pave;
    u.uBlend.value = t.blend;
    u.uBlendK.value = t.blend.map((b) => new THREE.Vector2(b.y, b.w));
    u.uZoneR.value = t.zoneR;
    u.uZoneP.value = t.zoneP;
    u.uZoneN.value = t.zoneN;
    u.uVar.value = t.vari;
    if (t.atlas.x > 0) u.uShop.value = t.atlas;
    u.uBlock.value = t.blocks;
    u.uFac.value = t.facade;
    u.uGnd.value = t.ground;
    u.uGndY.value = t.groundY;
    u.uStrips.value = t.strips;
    u.uStripK.value = t.stripK;
    u.uStrip.value = t.strip;
    u.uCeil.value = t.ceil;
    u.uModelGain.value = t.modelGain;
    u.uPropGain.value = t.propGain;
    u.uPropWear.value = t.propWear;
    u.uGlowTint.value = t.glowTint;
    u.uZone.value = t.zone;
    u.uZoneC.value = t.zoneC;
    u.uFoot.value = t.foot;
    u.uFootM.value = t.footMats;
    u.uWallWear.value = t.wallWear;
    u.uWallWearL.value = t.wallWearL;
    u.uCap.value = t.cap;
    u.uEdgeT.value = t.edge;
    u.uSnow.value = t.snow;
    const shops = usesShops(name) ? loadShops(gl, t.atlas.x > 0) : null;
    u.uGrow.value = t.grow;
    u.uLamp.value = t.lamp;
    // (phones keep the dry street: the mirror costs a texture read on every floor pixel)
    if (t.wet && !LITE_PROPS()) {
      u.uWet.value.set(t.wet.k, t.wet.dry, t.wet.x, 1 / arena.def.size);
      u.uWetR.value = t.wet.rough;
      const occ = (t.wet.occ ?? []).slice(0, 16);
      occ.forEach((o, i) => {
        u.uOccA.value[i].set(o[0], o[1], o[2]);
        u.uOccB.value[i].set(o[3], o[4], o[5]);
      });
      u.uOccN.value = occ.length;
      u.tWet.value = shopRowMap(arena, t.wet.x, name);
    }
    if (t.screen) {
      const sc = t.screen;
      const cols = sc.colors.map(lin);
      u.uScr.value.set(sc.p[0], sc.p[1], sc.p[2], sc.k);
      u.uScrC.value.w = sc.minY;
      am.update = (time) => {
        u.time.value = time;
        // the ad on screen and the one wiping in over the last 14% of its hold (downtownFronts.ts makeScreen)
        const tt = time / sc.hold,
          i = Math.floor(tt) % cols.length,
          w = THREE.MathUtils.smoothstep(tt - Math.floor(tt), 0.86, 1);
        const c = cols[i].clone().lerp(cols[(i + 1) % cols.length], w);
        // (the picture flickers a little as its highlights move)
        const fl = (0.92 + 0.08 * Math.sin(time * 2.3)) * (day ? day.S.signs : 1);
        u.uScrC.value.set(c.r * fl, c.g * fl, c.b * fl, sc.minY);
      };
      // the same light on whatever stands in front of the screen (cars: src/view/arenaLights.ts)
      am.ambientAt = (p, out) => {
        if (p.y < sc.minY) return;
        const dx = sc.p[0] - p.x,
          dy = sc.p[1] - p.y,
          dz = sc.p[2] - p.z;
        const dist = Math.hypot(dx, dy, dz) || 1;
        const att =
          ((sc.k * Math.max(dz / dist, 0)) / (1 + dist * dist * 0.008)) *
          (1 - THREE.MathUtils.smoothstep(dist, 35, 95));
        const c = u.uScrC.value;
        out.r += c.x * att;
        out.g += c.y * att;
        out.b += c.z * att;
      };
    }
    loaded = Promise.all([loadArenaArrays(gl, name), shops]).then(([a]) => {
      u.tAlb.value = a.alb;
      u.tNrm.value = a.nrm;
      u.sAlb.value = a.sAlb;
      u.sNrm.value = a.sNrm;
      u.ready.value = 1;
    });
  }
  const lawn = gl ? lawnMap(name) : null;
  let lawnLoad: Promise<void> | undefined;
  if (lawn) {
    lawnLoad = lawn.tex
      .then((t) => {
        u.tLawn.value = t;
      })
      // (it did not come: plain paving)
      .catch(() => void (u.lawnOn.value = 0));
    u.lawnOn.value = 1;
    u.uLawn.value.copy(lawn.rect);
    u.uLawnD.value.copy(lawn.deck);
    u.uLawnL.value.set(layerIndex(name, "lawn"), layerIndex(name, "blooms"), layerIndex(name, "worn"));
  }
  const fp = gl ? floorPaint(name) : null;
  if (fp) {
    u.tPaint.value = fp.tex;
    u.uPaint.value.set(fp.rect[0], fp.rect[1], 1 / fp.rect[2], 1 / fp.rect[3]);
    u.paintOn.value = 1;
    u.uPaintRef.value = fp.ref;
    (fp.strips ?? []).slice(0, 3).forEach((s, i) => {
      u.uPaintStrip.value[i].set(...s.world);
      u.uPaintStripTo.value[i].set(s.to[0], s.to[1], s.swap ? 1 : 0, s.y);
    });
    if (fp.boxes) {
      const b = fp.boxes;
      u.uPaintBox.value.set(b.x0, b.z0, b.k, b.cols);
      u.uPaintCell.value.set(b.cellW, b.cellH, b.endX);
    }
  }
  MOMENT_U.uHead.value.copy(u.uHead.value);
  const keys = ownKeys(arena.def).length;
  const light = async (): Promise<void> => {
    const lm = await loadLightmap(arena, built, GFX.shadows > 0 && keys > 0, day?.S ?? null);
    am.lightmap = lm;
    if (!lm) return;
    if (gl && day) lm.mix?.whole(gl, day.S);
    MOMENT_U.uLitK.value.x = lm.exposure;
    u.tLm.value = lm.tex;
    u.lmOn.value = 1;
    u.lmRange.value = lm.range;
    u.lmExp.value = lm.exposure;
    if (lm.dir) ((u.tLmD.value = lm.dir), (u.dirOn.value = 1));
  };
  const lmLoad = light();
  // a generated model's albedo (one per arena: the first Prim "mesh" drawn)
  // (and the shared props' atlas beside it, when the arena draws any of them)
  const model = built.model;
  const propsLoad = !built.props
    ? Promise.resolve()
    : loadImage(`models/arena/${LITE_PROPS() ? "props_lo" : "props"}.webp`, { srgb: true, aniso: 4, arena: true })
        .then((tx) => {
          u.tProps.value = tx;
          u.propsOn.value = 1;
        })
        .catch(() => undefined);
  const modelLoad = !model
    ? Promise.resolve()
    : loadImage(`models/arena/${model}.webp`, { srgb: true, aniso: 4, arena: true })
        .then((tx) => {
          u.tModel.value = tx;
          u.modelOn.value = 1;
        })
        .catch(() => undefined);
  am.loaded = Promise.all([loaded, lmLoad, modelLoad, propsLoad, lawnLoad]).then(() => undefined);
  const has = NOFOLD ? ALL_FEATS : featsOf(u, geo);
  const material = new THREE.ShaderMaterial({
    vertexShader: vert,
    // (the shader for all arenas has a table for everything: more uniforms than most browsers allow. It is only ever
    // compiled trimmed, by compose())
    fragmentShader: NOFOLD ? passes(frag, 0, has) : waitFrag,
    // (phones: one roughness level per reflection, no pickup glints)
    defines: LITE_PROPS() ? { LITE: "" } : {},
    uniforms: u,
    vertexColors: true,
  });
  // (what follows the hour stays a uniform, and is sent every frame)
  const unused = [
    ...(th.glint ? [] : ["uGlint", "uGlintC"]),
    ...(th.flare ? [] : ["uFlare"]),
    ...(sweep ? [] : ["uSweepC"]),
  ];
  const daily = DAILY.filter((k) => !unused.includes(k));
  const live = day ? [...LIVE, ...daily] : LIVE;
  const kept = day ? new Set([...KEPT, ...daily]) : KEPT;
  material.userData.live = live;
  const mesh = new THREE.Mesh(geo, material);
  mesh.matrixAutoUpdate = false;
  am.mesh = mesh;
  mesh.userData.grid = grid;
  // The shader for this arena alone (foldUniforms.ts), once everything it asks about is in; the same material, so its
  // place in the draw order stays. `?nofold` keeps the one shader for all, whose uniforms can be changed live.
  let plain = 0;
  const compose = (): void => {
    if (plain > 1) {
      material.fragmentShader = waitFrag;
      material.needsUpdate = true;
      return;
    }
    const src = passes(frag, am.lightmap?.base ? keys : 0, has, plain > 0);
    // (samplers of what this arena does not have: WebGL only promises 16, and the passes need two)
    const none = [
      ["sShop", u.shopOn.value > 0],
      ["sRoom", u.roomOn.value > 0],
      ["tPaint", u.paintOn.value > 0],
      ["tLawn", u.lawnOn.value > 0],
      ["tModel", u.modelOn.value > 0],
      ["tProps", u.propsOn.value > 0],
      ["tWet", u.uWet.value.x > 0],
    ].flatMap(([k, on]) => (on ? [] : [k as string]));
    material.fragmentShader = NOFOLD ? src : foldUniforms(src, u, kept, none);
    material.needsUpdate = true;
  };
  // (it did not link: without the scene passes; then the one that never fails, and the arena is there, if plain)
  material.userData.degrade = () => {
    if (++plain > 2) return false;
    compose();
    return true;
  };
  if (gl) am.loaded = am.loaded.then(compose);
  am.repass = async () => {
    await light();
    compose();
  };
  // Depth first: the arena is one mesh in no particular order and its fragment shader is the dearest thing on screen,
  // so hidden surfaces were shaded and then covered. The same triangles go down depth-only before everything else
  // (the same invariant gl_Position: the same depth to the bit), so the colour pass shades each pixel once.
  const pre = new THREE.Mesh(
    geo,
    new THREE.ShaderMaterial({
      vertexShader: `invariant gl_Position;
        void main() { vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mv; }`,
      fragmentShader: "void main() {}",
      colorWrite: false,
    }),
  );
  pre.matrixAutoUpdate = false;
  pre.renderOrder = -1;
  mesh.add(pre);
  // (and its colours after everything solid that stands in front of it, before only the ranges and the sky. Where
  // something lies exactly in its surface that still wins: the arena is one step of depth further away)
  mesh.renderOrder = 800;
  for (const m of [pre.material, material]) {
    m.polygonOffset = true;
    m.polygonOffsetFactor = 0;
    m.polygonOffsetUnits = 1;
  }
  return am;
}
