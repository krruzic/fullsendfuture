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
import { keep } from "./assets.ts";
import { arenaImages, loadImage } from "./images.ts";
import type { Arena, ArenaDef } from "../sim/arena.ts";
import { showColor, type Theme } from "./themes.ts";
import {
  AWNINGS,
  hasTextures,
  layerIndex,
  loadArenaArrays,
  loadKtx,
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
import { fetchLightmap, FLICK_COLORS, loadLightmap, type Lightmap } from "./lightmap.ts";
import { FLICK, flicker } from "./stationFlicker.ts";
import { arenaGeo, arenaGeometry } from "./arenaPrep.ts";
import { noiseTexture } from "./noise.ts";
import { foldUniforms } from "./foldUniforms.ts";
import { LightGrid } from "./lightGrid.ts";
import { floorPaint } from "./floorPaint.ts";
import { LAWN_REACH, LAWN_ROWS, LAWN_SIZE, lawnMap } from "./lawn.ts";
import { SEAM_N, SEAM_Y, type SeamMap } from "./seams.ts";
import { ROW_HI, ROW_LO, ROW_STEP } from "./shopBays.ts";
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
attribute float aShop; // shop walls: the first bay's offset into the shop atlas, the row's ends (src/view/shopBays.ts)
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
  // (ice in the mass has a draw of its own: iceMass)
  if (aTuv.z > 7.5) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
}`;

/** Where the headlights and the explosions' light end: in the shader, and in the grid that says where it need not
 * look (src/view/lightGrid.ts). A light that ends elsewhere, or not at all, has to change both. */
const BEAM = { range: 75, cone: 0.62 };
const BLAST = 40;

/** The width of a lawn's kerb (m). */
const KERB = 0.22;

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
uniform float uAge[${SLOTS}]; uniform vec4 uAgeDeck[2]; uniform vec2 uAgeY; uniform vec3 uAgeLane[6]; uniform vec4 uAgeJoint; // weathered by its place (textures.json age)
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
uniform mediump sampler2D tPaint; uniform vec4 uPaint; uniform float paintOn; uniform vec2 uPaintRef; // floor paint map: x0, z0, 1/w, 1/d; the floor's mean albedo, texels a metre
uniform vec4 uPaintStrip[3]; uniform vec4 uPaintStripTo[3]; // painted decks: world rect; map x, z, swap, deck y
uniform vec4 uPaintBox; uniform vec3 uPaintCell; // container markings: map x0, z0, scale, columns; cell w, h, end x
uniform float inlayOn; uniform vec4 uInlay; uniform vec4 uInlayAt; uniform vec2 uInlay2; uniform vec4 uInlayL; uniform vec3 uInlayC[5]; uniform vec3 uInlayB; // inlaid marble (textures.json inlay): its map is in tLawn
uniform mediump sampler2D tLawn; uniform float lawnOn; uniform vec3 uLawn; uniform vec3 uLawnD; uniform vec4 uLawnP; uniform vec3 uLawnL; // lawns (src/view/lawn.ts): the map's place, the raised one's outline, layers: grass, bed, worn
uniform mediump sampler2D tSeam; uniform float seamOn; uniform vec2 uSeam; uniform vec2 uSeamR; uniform vec4 uSeamE; // where two grounds meet (src/view/seams.ts): the map's x0 = z0, 1 / size; its reach (m), a step of it; built edges: joint, dirt, course (m), its layer
uniform float uSeamK[${SLOTS}]; uniform vec3 uSeamL; // 1 lies under, 2 over, 3 on top; the layers of those (-1: not drawn)
uniform vec4 uSeamO; uniform vec4 uSeamT; uniform vec4 uSeamX; // over, top: shift, noise, fine noise, softness (m); their streaks, more shift on built things, litter
uniform vec4 uIceMap; uniform float uPatchW; // the river's one sheet of ice: layer, 1 / its metres along and across, what lies at z 0; how soft a patch's edge is
uniform mediump sampler2D tGround; uniform vec4 uGround; uniform vec2 uGroundK; uniform vec3 uGroundC; // the snow's own map (tools/tundra_ground.py): x0, z0, 1 / w, 1 / d; the layer it is of, relief; what packed snow makes of its colour
uniform vec2 uMass; // ice in the mass: the layer of its skin, of its inside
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
#ifdef UNDER
uniform mediump sampler2D tFlick; uniform vec3 uFlick[4]; uniform vec4 uBelow; // lamps that flicker, a set a channel; the dark level's own readability floor, its top
#endif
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

int slotOf(float L) { return L >= 99.5 ? ${SHARED_AT} + int(L - 100.0 + 0.5) : int(L + 0.5); }
// another layer laid over (weight, below zero for upright states; layer), in 16 bits
uint laid(float w, float L) { return w == 0.0 || L < 0.0 ? 0u : uint(abs(w) * 127.0 + 0.5) | (w < 0.0 ? 128u : 0u) | uint(L + 0.5) << 8; }

// the floor paint's edge: where a texel of the map is larger than a pixel, brought to a pixel's width
float crisp(float a, vec2 gx, vec2 gy) {
  return clamp((a - 0.5) * clamp(1.0 / (uPaintRef.y * max(length(gx), length(gy)) + 1e-4), 1.0, 8.0) + 0.5, 0.0, 1.0);
}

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

mediump vec4 layerA(float L, vec2 t, vec2 gx, vec2 gy) {
  return L >= 99.5 ? textureGrad(sAlb, vec3(t, L - 100.0), gx, gy) : textureGrad(tAlb, vec3(t, L), gx, gy);
}
vec3 layerN(float L, vec2 t, vec2 gx, vec2 gy) {
  return (L >= 99.5 ? textureGrad(sNrm, vec3(t, L - 100.0), gx, gy) : textureGrad(tNrm, vec3(t, L), gx, gy)).rgb;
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
// the stretch of a shop wall its shops stand on (src/view/shopBays.ts shopRow()): past it the wall is plain brick
vec2 shopRow() {
  float c = floor(vShop / ${ROW_LO}.0);
  return vSpan + vec2(mod(c, ${ROW_HI / ROW_LO}.0), -floor(c / ${ROW_HI / ROW_LO}.0)) * ${ROW_STEP};
}
bool offRow(float u) { vec2 r = shopRow(); return u < r.x || u > r.y; }
// the same over a shop row: a building is two shops (now and then one or three), its party walls on shop lines
float bldgS(float shop) {
  float b = shop * 0.5 + floor(h21(vSpan * 0.71) * 7.0);
  float bi = floor(b);
  return fract(b) > 0.25 && h21(vec2(bi, vSpan.x)) < 0.35 ? bi + 1.0 : bi;
}

// a whole building on a face of its own (textures.json skins "kind"; src/sim/arenas/downtownWall.ts): one grid of
// openings, the prim's tint its brick. ty 1 tenement, 2 blind gable, 3 warehouse (its layers follow the tenement's:
// lit window, dark window, loading door), 3.5 one without loading doors (under 4: half a layer up is the next one)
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
    if (gnd) k = ty > 2.5 && ty < 3.25 && h < 0.45 ? 8.0 : 0.0;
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
  bool over = uFac.x > 0.5 && vr >= 0.0 && !band && v0 > 0.0;
  float ch = vr < 0.0 ? uShop.y : sc;
  // (a wall with storeys over its shops keeps its windows on the whole face)
  bool low = over && vEdge.x - v0 + vEdge.y < sc;
  vec2 S = vr < 0.0 || low ? shopRow() : vSpan;
  float W = S.y - S.x;
  float cw = W / max(1.0, floor(W / (vr < 0.0 ? uShop.x : sc) + 0.5));
  // over a shop row the bays are a whole number to a shop, so piers, windows and party walls stand on the shop lines
  float shopCw = W / max(1.0, floor(W / uShop.x + 0.5));
  float per = max(1.0, floor(shopCw / sc + 0.5));
  if (over) cw = shopCw / per;
  // (exact storeys on a wall with no base band count from the world's zero: the terraces are whole storeys up)
  float vy = uFac.z > 0.5 && !band && vr >= 0.0 && v0 <= 0.0 ? vPos.y : vEdge.x - v0;
  float Hf = vy + vEdge.y;
  float nV = band ? 1.0 : uFac.z > 0.5 ? floor(Hf / ch + 0.01) : floor(Hf / ch + 0.35);
  if (!band && Hf < uFac.y) nV = 0.0;
  float chv = band || nV < 0.5 || uFac.z > 0.5 ? ch : min(Hf / nV, ch * 1.15);
  vec2 c = vec2((S.y - u) / cw, vy / chv);
  vec2 id = floor(c), f = fract(c);
  // (c's gradient, v flipped as t below; vPos.y and vEdge.x differ by a constant on a wall)
  vec2 gx = vec2(-gUx.x / cw, -gEx.x / chv), gy = vec2(-gUy.x / cw, -gEy.x / chv);
  float h = h21(id + vec2(vSpan.x * 0.173 + 17.0, vSpan.y * 0.311));
  vec2 t = vec2(f.x, 1.0 - f.y);
  if (vr < 0.0) {
    // walking along the face steps 7 fronts through the atlas (coprime with 16): no two neighbours alike
    float k = mod(id.x * 7.0 + mod(vShop, 16.0) + id.y * 3.0, uShop.w);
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
    building(floor(L), floor(fract(L) * 16.0 + 0.5) * 0.5, W, id, f, vy, nV, ch, cw, h, t, gx, gy, A, N);
  } else {
    float k = band ? min(floor(h * vr), vr - 1.0) : id.y < nV - 0.5 ? 1.0 + min(floor(h * (vr - 1.0)), vr - 2.0) : 0.0;
    // (below the storeys, where a shop row stops: the plain module's lower half over and over, without its string course)
    bool foot = over && id.y < -0.5;
    if (foot) { k = 0.0; t.y = min(1.0 - fract(vy * 0.5) * 0.5, 0.985); }
    // a long wall as a row of buildings (uBlock: bays per building, the shortest wall that gets them): each its own
    // brick, height (the party wall of the one behind shows above its cornice) and share of lit rooms
    vec3 bt = vec3(1.0);
    float corn = 0.0, joint = 0.0, lit = 1.0, bk = 0.0;
    if (uBlock.x > 0.5 && !band && vSpan.y - vSpan.x > uBlock.y) {
      float bi = over ? bldgS(floor(id.x / per)) : bldg(id.x);
      float bl = over ? bldgS(floor((id.x - 1.0) / per)) : bldg(id.x - 1.0), br = over ? bldgS(floor((id.x + 1.0) / per)) : bldg(id.x + 1.0);
      float r0 = h21(vec2(bi * 3.1 + 1.0, vSpan.y + 5.0)), r1 = h21(vec2(bi * 7.7 + 2.0, vSpan.x + 9.0));
      float nS = nV - (nV > 2.5 ? floor(r1 * 3.0) : 0.0);
      bk = r0 < 0.34 ? 0.0 : r0 < 0.5 ? 1.0 : r0 < 0.66 ? 2.0 : r0 < 0.84 ? 3.0 : 4.0;
      lit = 0.5 + 1.1 * h21(vec2(bi + 4.0, vSpan.x));
      joint = (bl != bi ? 1.0 - smoothstep(0.0, 0.03, f.x) : 0.0) + (br != bi ? smoothstep(0.985, 1.0, f.x) * 0.6 : 0.0);
      if (nV < 0.5 || foot) lit = 0.0;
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
    if (over && nV < 0.5 && uFac.w > 0.5 && !offRow(u)) {
      float px = fract((S.y - u) / shopCw) * shopCw, py = vy;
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
  float k = mod(id * 7.0 + mod(vShop, 16.0), uShop.w);
  vec3 a = uAwnA[int(k)], b = uAwnB[int(k)];
  float ns = max(2.0, floor(cw / 0.45 + 0.5));
  float st = step(0.5, fract(f * ns * 0.5));
  float aa = fwidth(f * ns) * 2.0;
  st = mix(st, 0.5, clamp(aa, 0.0, 1.0));
  vec3 c = mix(a, b, st);
  c *= mix(0.25, 1.0, smoothstep(0.0, 0.025, min(f, 1.0 - f) * cw));
  return c * 1.25;
}

// The lawns' outline, side by side, from the table under their map (src/view/lawn.ts)
vec3 lawnRow(int i, int k) { return floor(texelFetch(tLawn, ivec2(i * 5 + k, ${LAWN_SIZE}), 0).rgb * 255.0 + 0.5); }
float lawnNum(int i, int k) { return dot(lawnRow(i, k), vec3(65536.0, 256.0, 1.0)) / 16777215.0 * 256.0 - 128.0; }
// side i at p: metres on the lawn's side of it; w: the way there; s: metres along it, and how long a kerb stone is; f: what it
// is (1, 2 a ring, + 4 by a wall, + 8 the corner after it is the paving's), the sides after and before it
float lawnSide(int i, vec2 p, out vec2 w, out vec3 s, out vec3 f) {
  vec2 a = vec2(lawnNum(i, 0), lawnNum(i, 1)), b = vec2(lawnNum(i, 2), lawnNum(i, 3)), q = p - a;
  f = lawnRow(i, 4);
  float kind = mod(f.x, 4.0);
  if (kind > 0.5) {
    float r = length(q), k = kind < 1.5 ? 1.0 : -1.0, way = 6.28319 * b.x;
    w = q / max(r, 1e-3) * k;
    s = vec3(atan(q.y, q.x) * b.x, way / floor(way / 0.8 + 0.5), 1e4);
    return (r - b.x) * k;
  }
  vec2 u = b - a;
  float l = length(u);
  u /= l;
  w = vec2(-u.y, u.x);
  s = vec3(dot(q, u), l > 2.0 ? l / max(floor(l / 0.9 + 0.5), 1.0) : 0.9, l);
  return dot(q, w);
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
  if (side && baseL >= 0.0 && vEdge.x < uBaseH[m] && !(HAS_FACADE && vShop >= 16.0 && offRow(uv.x))) L = baseL;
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
  // an inlaid floor: which stone lies here, brass strips between them, how trodden it is; the edges are distances, so what a
  // pixel holds of two stones is known
  mediump vec3 inlaid = vec3(0.0);
  mediump float brassy = 0.0, trod = 0.0;
  if (HAS_INLAY && n.y > 0.9 && m == 6 && sk > 0 && L == uInlayAt.z && abs(vPos.y - uInlayAt.x) < 0.05) {
    vec2 at = (vPos.xz - uInlay.xy) * uInlay.zw, gx = gPx.xz * uInlay.zw * vec2(0.5, 1.0), gy = gPy.xz * uInlay.zw * vec2(0.5, 1.0);
    at.x = clamp(at.x, 0.0005, 0.9995) * 0.5;
    vec3 a = textureGrad(tLawn, at, gx, gy).rgb, b = textureGrad(tLawn, at + vec2(0.5, 0.0), gx, gy).rgb;
    float px = max(length(gPx.xz), length(gPy.xz)) + 1e-4, far = uInlayAt.y / 0.498;
    vec4 on = clamp(0.5 + (vec4(a.r, a.b, b.r, b.g) - 0.502) * far / px, 0.0, 1.0);
    brassy = clamp(0.5 + (a.g - 0.502) * far / px, 0.0, 1.0);
    trod = b.b;
    int top = 0;
    vec3 mean = uInlayC[0];
    for (int i = 0; i < 4; i++) {
      mean = mix(mean, uInlayC[i + 1], on[i]);
      if (on[i] > 0.5) { top = i + 1; L = uInlayL[i]; }
    }
    if (top == 0 && h21(floor(vPos.xz / 2.4) * 1.7 + 5.3) < uInlay2.y) L = uInlay2.x;
    inlaid = mean - uInlayC[top];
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
      turf = textureLod(tLawn, (vPos.xz - uLawn.xy) * uLawn.z * vec2(1.0, ${(LAWN_SIZE / LAWN_ROWS).toFixed(8)}), 0.0);
      inLawn = (turf.r - 0.5) * ${(2 * LAWN_REACH).toFixed(1)}; inBed = (turf.g - 0.5) * ${(2 * LAWN_REACH).toFixed(1)};
      if (inBed > 0.0) L = uLawnL.y; else if (inLawn > 0.0) L = uLawnL.x;
    }
  }
  // world noise: macro (60 m), mid (17 m), streaks
  vec2 wn = side ? uv : vPos.xz;
  mediump vec4 nz0 = texture2D(tNoise, wn / 61.0);
  mediump vec4 nz1 = texture2D(tNoise, wn / 17.0 + 0.37);
  // where two grounds meet: which of them is drawn here, and what of the others lies over it. Zero on the map is the line
  // their faces meet at; both sides of it work out the same mixture, so the line itself is nowhere to be seen
  mediump vec2 lay = vec2(0.0);
  mediump float joint = 0.0, frost = 0.0;
  if (HAS_BAKED && !side && n.y > 0.0 && vTuv.z < 1.5) {
    // (worked out beforehand, seams.ts bakeSeams: how much of the loose lies here, the frost on what is under it)
    int own = int(uSeamK[slotOf(L)] + 0.5);
    if (own > 0) {
      mediump vec4 q = textureLod(tSeam, (vPos.xz - uSeam.x) * uSeam.y, 0.0);
      if (abs(vPos.y - q.b * ${glsl(SEAM_Y[1])} - ${glsl(SEAM_Y[0])}) < 2.0) {
        lay.x = own == 2 && q.a < 0.5 ? 1.0 : q.r;
        frost = q.g;
        #if defined(LITE) || SHADOWS == 0
        lay.x = step(0.15 + 0.7 * noiseW(vec2(0.43), vec2(0.6)).b, lay.x);
        #endif
        // (a worn rim is an edge's: where the one runs out over the other the ground carries on)
        if (own == 1 ? lay.x > 0.0 : lay.x < 1.0) bnd = 1000.0;
        float was = L;
        if (lay.x >= 1.0) L = uSeamL.y;
        else if (own == 2) L = uSeamL.x;
        if (L != was) { uv = vPos.xz; gUx = gPx.xz; gUy = gPy.xz; }
        if (lay.x >= 1.0) lay.x = 0.0;
      }
    }
  } else if (HAS_SEAM && !side && n.y > 0.0 && vTuv.z < 1.5) {
    vec2 at = (vPos.xz - uSeam.x) * uSeam.y;
    mediump vec4 q = texelFetch(tSeam, ivec2(clamp(at, 0.0, 0.999) * ${glsl(SEAM_N)}), 0);
    mediump vec2 d = abs(q.rg * 2.0 - 1.0);
    int own = 0;
    if (min(d.x, d.y) < 0.98 && abs(vPos.y - q.b * ${glsl(SEAM_Y[1])} - ${glsl(SEAM_Y[0])}) < 2.0 && (own = int(uSeamK[slotOf(L)] + 0.5)) > 0) {
      // (which side it is on the face itself knows; and no place is nearer than the map's next one says less a step: past the
      // end of a line the map changes sides without one)
      d = max(abs(textureLod(tSeam, at, 0.0).rg * 2.0 - 1.0), d - uSeamR.y) * uSeamR.x * vec2(own == 1 ? -1.0 : 1.0, own == 3 ? 1.0 : -1.0);
      if (HAS_EDGE) {
        // two built things: the line stays, with a joint in it, a course laid along it, and what the wind and the wheels
        // leave against it
        float a = abs(d.x), px = max(length(gPx.xz), length(gPy.xz)) + 1e-4;
        bool course = own == 2 && uSeamE.w >= 0.0;
        joint = 1.0 - smoothstep(uSeamE.x * 0.5, uSeamE.x * 0.5 + px, course ? min(a, abs(a - uSeamE.z)) : a);
        joint *= clamp(uSeamE.x / px, 0.0, 1.0);
        gutter = max(gutter, 1.0 - smoothstep(0.0, uSeamE.y * (0.3 + 1.4 * noiseW(vec2(0.31), vec2(0.3)).g), a));
        if (course && a < uSeamE.z) L = uSeamE.w;
        own = 0;
      }
      if (own > 0) {
      // (a worn rim is an edge's: here the ground carries on)
      if (min(abs(d.x), abs(d.y)) < 1.0) bnd = 1000.0;
      // (one read for both: drawn out along the wind where there are streaks)
      mediump vec4 ns = noiseW(uSeamX.x > 0.0 ? vec2(0.012, 0.09) : vec2(0.31), vec2(0.21));
      mediump vec3 e = vec3(nz1.r * 0.6 + nz0.g * 0.4, uSeamX.x > 0.0 ? ns.b : ns.g, ns.g) - 0.5;
      lay = vec2(d.x + dot(e, vec3(uSeamO.yz, uSeamX.x)) + uSeamO.x, (uSeamX.w > 0.5 ? -abs(d.x) : d.y) + dot(e, vec3(uSeamT.yz, uSeamX.y)) + uSeamT.x);
      if (q.a < 0.5) lay.x = own == 1 ? lay.x + uSeamX.z : 9.0;
      lay = smoothstep(-vec2(uSeamO.w, uSeamT.w), vec2(uSeamO.w, uSeamT.w), lay);
      if (uSeamL.y < 0.0) lay.x = own == 1 ? 0.0 : 1.0;
      if (uSeamL.z < 0.0 || (uSeamX.w > 1.5 && own == 1)) lay.y = 0.0;
      #if defined(LITE) || SHADOWS == 0
      // (one layer a pixel: the edge crumbles instead of fading)
      lay = step(vec2(0.15 + 0.7 * noiseW(vec2(0.43), vec2(0.6)).b), lay);
      #endif
      float was = L;
      if (lay.y >= 1.0) L = uSeamL.z;
      else if (lay.x >= 1.0) { if (own != 2) L = uSeamL.y; }
      else if (own != 1) L = uSeamL.x;
      if (L != was) { uv = vPos.xz; gUx = gPx.xz; gUy = gPy.xz; }
      lay = vec2(lay.x >= 1.0 ? 0.0 : lay.x, lay.y >= 1.0 ? 0.0 : lay.y);
      }
    }
  }
  int slot = slotOf(L);
  // (repeats a metre: held alone, the metres a repeat read again where they are wanted)
  float inv = 1.0 / uScale[slot];
  if (HAS_AGE && side && vTuv.z < 0.5 && uAge[slot] > 0.0 && uAge[slot] < 2.5) {
    // cast in place: lifts counted from the ground, the bays' joints behind the buttresses (Road Kill's stand every 6 m, up
    // from each ramp's own foot), no two walls with the same bays
    float c = abs(n.x) > 0.5 ? vPos.z : vPos.x, e = abs(c) < (abs(n.x) > 0.5 ? 9.0 : 8.0) ? 0.0 : sign(c);
    uv = vec2(uv.x + (uAge[slot] > 1.5 ? 7.3 : uPave[slot].x > 5.5 ? (abs(n.x) > 0.5 ? -n.x : 5.5 * n.z) * e + 96.0 * e : 0.0), -vPos.y);
    gUx.y = -gPx.y; gUy.y = -gPy.y;
  }
  if (m == 8 && !side && vTuv.z > 0.2 && vTuv.z < 0.3) uv.x += 0.5 * uScale[slot] - vTuv.x;
  // (what the layers want of it first, as a few numbers: over: how much of a layer's other two states, twice: of its second
  // sample, dirt, damp. The noise itself is read again after them: two cheap reads for eight numbers not held through)
  uint over = 0u;
  if (HAS_BLEND) {
    vec2 k = uBlendK[slot], w = vec2(0.0);
    vec4 bl = uBlend[slot];
    if (uPatchW < 0.0 && !side && k.x > 0.0) {
      // repairs in a built surface: cut out square, filled with new, the cut sealed with tar
      vec2 cell = vec2(9.0, 7.5), id = floor(vPos.xz / cell), h = h22(id + 3.7), g = h22(id * 1.7 + 41.3);
      vec2 hs = mix(vec2(0.7, 0.6), vec2(2.7, 2.1), g * g);
      vec2 q = abs(vPos.xz - (id + 0.5) * cell - (h - 0.5) * (cell - 2.0 * hs - 0.6)) - hs;
      float e = max(q.x, q.y), px = max(length(gPx.xz), length(gPy.xz)) + 1e-4;
      bool cut = h21(id + 17.1) < k.x * 0.9;
      w = vec2(cut ? clamp(0.5 - e / px, 0.0, 1.0) : 0.0, 0.0);
      if (cut) joint = max(joint, 0.7 * (1.0 - smoothstep(0.03, 0.03 + px, abs(e))) * clamp(0.06 / px, 0.0, 1.0));
    } else if (k.x != 0.0 || k.y != 0.0) {
      // (loose snow lies in sheets along the wind, which blows along x)
      mediump float fine = texture2D(tNoise, HAS_GROUND && !side ? wn * vec2(0.035, 0.12) + 0.11 : wn / 5.3 + 0.11).r;
      vec2 msk = vec2(nz1.r * 0.45 + nz0.g * 0.55, nz1.a * 0.45 + nz0.b * 0.55) + (fine - 0.5) * (HAS_GROUND && !side ? 0.6 : 0.22);
      // a negative amount: a weathered state of a wall (rain streaks): never turned, in tall patches that
      // gather under the top of the piece
      if (side && min(k.x, k.y) < 0.0) {
        mediump float ns = noiseG(uv / vec2(9.0, 47.0) + 0.23, gUx / vec2(9.0, 47.0), gUy / vec2(9.0, 47.0)).r;
        float up = ns * 0.55 + nz0.g * 0.45 + (fine - 0.5) * 0.12 + 0.2 * (1.0 - smoothstep(0.0, 7.0, vEdge.y));
        msk = vec2(k.x < 0.0 ? up : msk.x, k.y < 0.0 ? up : msk.y);
      }
      // (upright states below zero)
      w = smoothstep(0.0, side ? 0.07 : abs(uPatchW), msk - (1.0 - abs(k) * 0.62)) * sign(k);
    }
    if (HAS_SEAM && lay.x > abs(w.x)) { w.x = lay.x; bl.x = uSeamL.y; }
    if (HAS_SEAM && lay.y > abs(w.y)) { w.y = lay.y; bl.z = uSeamL.z; }
    over = laid(w.x, bl.x) | laid(w.y, bl.z) << 16;
  }
  mediump float twice = HAS_TWICE ? smoothstep(0.38, 0.62, nz1.r * 0.7 + nz0.g * 0.3) : 0.0;
  mediump float dirt = HAS_PAVE ? smoothstep(0.35, 0.75, nz1.a * 0.6 + nz0.b * 0.4) : 0.0;
  mediump float damp = uGrow.x >= 0.0 ? nz1.r * 0.55 + nz0.g * 0.45 : 0.0;
  vec3 nt = vec3(0.0, 0.0, 1.0), bent = vec3(0.0);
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
      // the snow's map: how packed it is, which way it slopes (wind ridges, wheel ruts), and how much of the place is snow
      mediump vec3 gm = vec3(0.0, 0.5, 0.5);
      mediump float sn = 0.0;
      if (HAS_GROUND && !side && n.y > 0.0) {
        sn = L == uGroundK.x ? 1.0 : HAS_BLEND ? float(over & 127u) / 127.0 : 0.0;
        if (L == uGroundK.x) bnd = 1000.0;
        // (and on the decks: where the wheels keep them clear)
        gm = textureGrad(tGround, (vPos.xz - uGround.xy) * uGround.zw, gPx.xz * uGround.zw, gPy.xz * uGround.zw).rgb;
      }
      // (whose gloss and metal the place has: what covers most of it)
      int skin = slot;
      float vr = uVar[slot];
      bool fac = HAS_FACADE && side && vr != 0.0 && vTuv.z < 0.5 && vSpan.y > vSpan.x;
      bool band = L == baseL;
      float bm = fac ? 0.0 : uBomb[slot];
      // (another state that covers this one whole: what is under it is not read. Not beside an inlaid floor's numbers: 84
      // registers instead of 64 on Raven, three waves a SIMD instead of four)
      bool bare0 = HAS_BLEND && !HAS_INLAY && !fac && ((over & 127u) == 127u || (over >> 16 & 127u) == 127u);
      if (bare0) { A = vec4(0.0); N = vec3(0.5, 0.5, 0.0); }
      else if (fac) facade(L, vr, uScale[slot], uv.x, band || baseL < 0.0 ? 0.0 : uBaseH[m], band, A, N);
      else if (HAS_PAVE && bm > 3.5 && bm < 4.5) paveL(L, uPave[slot], uScale[slot], uv, uVary[slot], dirt, A, N);
      else if (HAS_HEX && bm > 2.5 && bm < 3.5) hexL(L, uPave[slot].xyz, uv, inv, A, N);
      else {
        // (of two samples the one that weighs nothing is not read)
        float w = HAS_TWICE && bm > 0.5 ? twice : 0.0;
        if (w < 1.0) fetchL(L, uv * inv, gUx * inv, gUy * inv, A, N);
        else { A = vec4(0.0); N = vec3(0.0); }
      if (HAS_TWICE && w > 0.0) {
        // a second sample rotated ~127 degrees and shifted, blended in by noise: no two patches repeat
        // (bomb 2 / 5, for layers with a grain such as planks or strips: shifted along the grain only (v / u), so the
        // seams stay put)
        bool grain = bm > 1.5;
        mat2 R = grain ? mat2(1.0, 0.0, 0.0, 1.0) : mat2(-0.6, 0.8, -0.8, -0.6);
        mediump vec4 A2; vec3 N2;
        fetchL(L, R * (uv * inv) + (bm > 4.5 ? vec2(0.43, 0.0) : grain ? vec2(0.0, 0.43) : vec2(0.31, 0.57)), R * gUx * inv, R * gUy * inv, A2, N2);
        vec2 n2 = transpose(R) * (N2.rg * 2.0 - 1.0);
        A = mix(A, A2, w);
        N = mix(N, vec3(n2 * 0.5 + 0.5, N2.b), w);
      }
      }
      if (HAS_GROUND && L == uGroundK.x) A.rgb *= mix(vec3(1.0), uGroundC, gm.r);
      // the river's ice: one sheet, painted whole (its long cracks, its deep and its milky places), with the tile close up; white
      // with frost toward its banks. Lit from within (themes.ts iceGlow), what lies on it hides that
      if (HAS_ICE && !side && L == uSeamL.x) {
        vec2 c = vec2(uIceMap.y * sign(vPos.x), uIceMap.z);
        mediump vec3 sheet = textureGrad(tAlb, vec3(vPos.xz * c + vec2(0.0, uIceMap.w), uIceMap.x), gPx.xz * c, gPy.xz * c).rgb;
        mediump float fine = dot(A.rgb, vec3(1.85));
        mediump float rime = HAS_BAKED ? frost : smoothstep(-5.5, 0.5, (textureLod(tSeam, (vPos.xz - uSeam.x) * uSeam.y, 0.0).r * 2.0 - 1.0) * uSeamR.x + (nz1.g - 0.5) * 2.5 - 1.0);
        A.rgb = mix(sheet * (0.3 + 0.6 * fine) * (0.55 + 2.0 * dot(sheet, vec3(0.33))), vec3(0.22, 0.36, 0.45) * (0.6 + 0.4 * fine), rime * 0.6);
        N.b += 0.3 * rime;
        mediump vec3 glare = uIce.rgb * uIce.a * ${glsl(GLOW.ice)} * (0.3 + 1.5 * smoothstep(0.2, 0.8, dot(A.rgb, vec3(0.33)))) * 0.5 * (0.6 + 0.8 * nz0.g) * (0.75 + 0.25 * sin(time * 0.6 + nz0.r * 9.0 + vPos.x * 0.05));
        emit += glare * (1.0 - float(over & 127u) / 127.0) * (1.0 - float(over >> 16 & 127u) / 127.0);
      }
      // ice in the mass (the arch, the spires, cut blocks): nothing is laid on it by its faces. Its skin, carved by melt, is
      // read along whichever world axes it looks, at two sizes that never meet; behind the skin its inside, seen at two depths
      // that slide against each other as you pass; frost where it is scoured, snow on what looks up
      mediump float frosty = 0.0;
      if (HAS_MASS && L == uMass.x) {
        // (its own noise: the surface's is read by which way a face looks, and jumps where a round body turns)
        mediump vec4 big = noiseG(vec2(vPos.x * 0.6 + vPos.z, vPos.y + vPos.x * 0.5) / 17.0, vec2(gPx.x * 0.6 + gPx.z, gPx.y + gPx.x * 0.5) / 17.0, vec2(gPy.x * 0.6 + gPy.z, gPy.y + gPy.x * 0.5) / 17.0);
        // (the arch's feet are laid out by where round them a place is, not by every flute: their pictures do not shear)
        bool arch = abs(vPos.x - 30.0) < 6.0 && abs(vPos.z) < 21.0;
        vec3 off = vPos - vec3(30.0, 1.2, 15.6 * sign(vPos.z));
        vec3 g = arch ? normalize(mix(normalize(vec3(off.x, 0.1, off.z)), n, smoothstep(3.4, 4.8, vPos.y))) : n;
        vec3 w = g * g; w *= w; w *= w; w = max(w - 0.05 * max(w.x, max(w.y, w.z)), 0.0); w /= w.x + w.y + w.z;
        vec3 e = normalize(vPos - cameraPosition), slide = (e - g * dot(e, g)) / max(-dot(e, g), 0.45);
        vec3 in1 = vPos + slide * 0.3, in2 = vPos + slide * 0.9;
        float up = n.y + (big.r - 0.5) * 0.35;
        // the snow on it: deep along the edges, worn off where they drive (under it nothing else is worked out)
        float lane = arch && vPos.y > 6.6 ? smoothstep(2.9, 1.1, abs(vPos.x - 30.0 + (big.b - 0.5) * 1.8)) : 0.0;
        mediump float lies = smoothstep(0.42, 0.72, up) * (1.0 - 0.92 * lane);
        mediump vec3 skinC = vec3(0.0), deepC = vec3(0.0);
        float k = smoothstep(0.44, 0.56, noiseG(vec2(vPos.z + vPos.x, vPos.y) / 7.3, vec2(gPx.z + gPx.x, gPx.y) / 7.3, vec2(gPy.z + gPy.x, gPy.y) / 7.3).g);
        // (turned out of the upright: no row of hollows ever lines up with an edge)
        const mat2 R1 = mat2(0.819, 0.574, -0.574, 0.819), R2 = mat2(-0.454, 0.891, -0.891, -0.454);
        for (int i = 0; i < 3; i++) {
          if (w[i] < 0.02 || lies > 0.97) continue;
          vec2 q = i == 0 ? vPos.zy : i == 1 ? vPos.xz : vPos.xy, q1 = i == 0 ? in1.zy : i == 1 ? in1.xz : in1.xy, q2 = i == 0 ? in2.zy : i == 1 ? in2.xz : in2.xy;
          vec2 a = i == 0 ? gPx.zy : i == 1 ? gPx.xz : gPx.xy, b = i == 0 ? gPy.zy : i == 1 ? gPy.xz : gPy.xy;
          mediump vec4 S = vec4(0.0); vec2 M = vec2(0.0);
          for (int j = 0; j < 2; j++) {
            float part = j == 0 ? 1.0 - k : k, s = j == 0 ? 0.31 : 0.21;
            if (part < 0.01) continue;
            mat2 R = j == 0 ? R1 : R2;
            mediump vec4 S1; vec3 M1;
            fetchL(L, R * q * s, R * a * s, R * b * s, S1, M1);
            S += S1 * part; M += transpose(R) * (M1.rg * 2.0 - 1.0) * part;
          }
          skinC += S.rgb * w[i];
          bent += (i == 0 ? vec3(0.0, M.y, M.x) : i == 1 ? vec3(M.x, 0.0, M.y) : vec3(M.x, M.y, 0.0)) * w[i] * 0.9;
          mediump vec3 D1 = textureGrad(tAlb, vec3(R2 * q1 * 0.15 + 0.3, uMass.y), R2 * a * 0.15, R2 * b * 0.15).rgb;
          mediump vec3 D2 = textureGrad(tAlb, vec3(R1 * q2 * 0.083 + 0.7, uMass.y), R1 * a * 0.083, R1 * b * 0.083).rgb;
          deepC += (D1 * 0.55 + D2 * vec3(0.5, 0.62, 0.62)) * w[i];
        }
        // old ice in the large: white with frost and air along its brow and where the spray froze on low down, clear and dark in
        // the belly between, in layers laid down winter by winter
        mediump float year = noiseG(vec2((vPos.x + vPos.z) / 53.0, vPos.y / 5.1 + big.g * 0.13), vec2((gPx.x + gPx.z) / 53.0, gPx.y / 5.1), vec2((gPy.x + gPy.z) / 53.0, gPy.y / 5.1)).g;
        float white = (big.g - 0.5) * 1.1 + (year - 0.5) * 0.9 + (dot(skinC, vec3(0.33)) - 0.4) * 1.1;
        white += arch ? 0.85 * smoothstep(5.3, 6.7, vPos.y) + 0.6 * smoothstep(0.9, -1.0, vPos.y) - 0.05 : 0.2;
        frosty = clamp(smoothstep(-0.15, 0.95, white) + 0.35 * smoothstep(0.1, 0.6, up), 0.0, 1.0);
        A.rgb = mix(deepC * vec3(0.72, 0.88, 0.88), vec3(0.44, 0.53, 0.57) * (0.55 + 0.9 * dot(skinC, vec3(0.33))), 0.1 + 0.85 * frosty);
        // (light that goes through it: the key from behind; by night the lamps frozen into the arch's feet)
        float core = arch ? exp(-0.1 * dot(off, off)) + 0.28 * exp(-0.018 * dot(off, off)) : 0.06;
        float thin = pow(clamp(dot(e, uGlint.xyz), 0.0, 1.0), 4.0) * 0.45 + 0.34 * smoothstep(0.75, -0.6, dot(n, uGlint.xyz));
        mediump vec3 lum = deepC * (1.0 - 0.45 * frosty) + vec3(0.03, 0.05, 0.05) * frosty;
        emit += lum * vec3(0.6, 0.95, 0.95) * uGlintC.rgb * uGlint.w * thin * (1.0 - 0.6 * uDay.x);
        emit += lum * vec3(0.42, 0.95, 0.88) * uDay.x * 0.85 * core;
        if (lies > 0.004) {
          int s = int(uSnow.x + 0.5);
          mediump vec4 SA; vec3 SN;
          fetchL(uSnow.x, vPos.xz / uScale[s], gPx.xz / uScale[s], gPy.xz / uScale[s], SA, SN);
          A.rgb = mix(A.rgb, SA.rgb * uTint[s] / uTint[slot], lies);
          bent = mix(bent, vec3(SN.r * 2.0 - 1.0, 0.0, SN.g * 2.0 - 1.0), lies);
          emit *= 1.0 - lies;
          frosty = max(frosty, lies);
        }
        N = vec3(0.5, 0.5, N.b);
      }
      if (HAS_BLEND && !fac && over != 0u) {
        // other states of the same ground in patches the size of the place, not the texture (churned dirt and mud in
        // packed clay, patch repairs in asphalt, drifts on a track): the darker / rougher texel wins the edge
        for (int i = 0; i < 2; i++) {
          if (i == 0 && (over >> 16 & 127u) == 127u) continue;
          uint o = over >> (i * 16) & 65535u;
          float w = float(o & 127u) / 127.0, bL = float(o >> 8);
          if (w <= 0.0) continue;
          bool up = (o & 128u) != 0u;
          int bs = slotOf(bL);
          // (sheets with a grain, pave h < 0, and upright states: the other state keeps the grain, e.g. streaks down
          // a wall)
          mat2 R = up || (uBomb[slot] > 3.5 && uBomb[slot] < 4.5 && uPave[slot].y < 0.0) ? mat2(1.0, 0.0, 0.0, 1.0) : mat2(-0.6, 0.8, -0.8, -0.6);
          mediump vec4 A2; vec3 N2;
          // (with a map of its own, the states of a wall are drawn to the same joints: one lies exactly over the other)
          fetchL(bL, R * uv / uScale[bs] + (up && HAS_GROUND ? 0.0 : 0.37), R * gUx / uScale[bs], R * gUy / uScale[bs], A2, N2);
          if (HAS_GROUND && bL == uGroundK.x) A2.rgb *= mix(vec3(1.0), uGroundC, gm.r);
          // (wheels carry it off a deck, and what they leave is a glaze)
          if (HAS_GROUND && !up && bL == uGroundK.x) w *= 1.0 - 0.9 * gm.r * (1.0 - w * w);
          // what lies loose fills the low places first (the normal map's third number falls with the height)
          if (!up && uPatchW > 0.0) w = clamp(w + (N.b - uPbr[slot].w) * 3.0 * w * (1.0 - w), 0.0, 1.0);
          A = mix(A, vec4(A2.rgb * (uTint[bs] / uTint[slot]), A2.a), w);
          N = mix(N, vec3((transpose(R) * (N2.rg * 2.0 - 1.0)) * 0.5 + 0.5, N2.b), w);
          if (HAS_SEAM && w > 0.5) skin = bs;
        }
      }
      if (uGrow.x >= 0.0 && vTuv.z < 1.5 && uGlow[slot] == 0.0 && (m < 3 || m == 6 || m == 9 || m == 10)) {
        // moss / damp grown over the stone in noisy patches: thicker at wall feet and along the edges of floors
        int gs = int(uGrow.x + 0.5);
        float gsc = uScale[gs];
        float bias = side ? 0.34 * (1.0 - smoothstep(0.2, 3.2, vEdge.x)) - 0.1 * smoothstep(6.0, 14.0, vEdge.x)
          : n.y > 0.0 ? 0.3 * (1.0 - smoothstep(0.0, 2.6, bnd)) : -0.04;
        // (its colour only where it could be, its relief only where it is)
        if (damp + bias > 0.3) {
          mediump vec4 A2 = layerA(uGrow.x, uv / gsc, gUx / gsc, gUy / gsc);
          float gm = damp + bias + (dot(A2.rgb, vec3(0.33)) - 0.2) * 0.25;
          float w = smoothstep(0.66, 0.84, gm) * uGrow.y;
          A.rgb = mix(A.rgb, A2.rgb * (uTint[gs] / uTint[slot]), w) * (1.0 - 0.25 * smoothstep(0.5, 0.7, gm) * uGrow.y);
          if (w > 0.0) N = mix(N, layerN(uGrow.x, uv / gsc, gUx / gsc, gUy / gsc), w);
        }
      }
      alb = A.rgb;
      nt = vec3(N.rg * 2.0 - 1.0, 0.0);
      if (HAS_GROUND) nt.xy = clamp(nt.xy + (gm.yz - 0.5) * (uGroundK.y * sn), -0.7, 0.7);
      nt.z = sqrt(max(1.0 - dot(nt.xy, nt.xy), 0.0));
      // (a negative metalness: painted steel, bare only where the paint is gone: the albedo's alpha says where)
      vec4 pbr = uPbr[skin];
      float bare = pbr.y < 0.0 ? A.a : 1.0;
      metal = abs(pbr.y) * bare;
      rough = clamp(pbr.x + (N.b - pbr.w) * pbr.z - (pbr.y < 0.0 ? 0.12 * bare : 0.0), 0.05, 1.0);
      if (HAS_GROUND) {
        rough = clamp(rough - 0.16 * gm.r * sn, 0.05, 1.0);
        if (HAS_MASS && L == uMass.x) rough = 0.09 + 0.62 * frosty * frosty;
        else if (sn < 1.0) { float used = gm.r * (1.0 - sn); alb *= 1.0 - 0.3 * used; rough = max(rough - 0.3 * used, 0.3); }
      }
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
      // the joints between the panels: a dark gap, the edge beside it catching the light, a cover strip's screws
      float jw = max(abs(wx.x) + abs(wy.x), 1e-4), jm = 1.0 / max(inv, 1e-4);
      float jd = min(abs(pf - 0.265), abs(pf - 0.815)) * jm, jr = (pf > 0.54 ? pf - 0.815 : pf - 0.265) * jm;
      float jf = clamp(0.05 / jw, 0.0, 1.0);
      alb *= 1.0 - ww * 0.8 * jf * (1.0 - smoothstep(0.018, 0.026 + jw, jd));
      alb *= 1.0 + ww * 0.4 * jf * smoothstep(0.02, 0.03, jr) * (1.0 - smoothstep(0.045, 0.06 + jw, jr));
      vec2 sq = vec2(jd - 0.11, (fract(h / 1.1 + 0.3) - 0.5) * 1.1);
      alb *= 1.0 - ww * 0.65 * (1.0 - smoothstep(0.018, 0.03 + jw, length(sq))) * clamp(0.02 / jw, 0.0, 1.0);
      // the foot: wet clay thrown up and dried in splashes, a tide line of dirt right down on the ledge
      float sp = smoothstep(0.62, 0.7, w2.g * 0.75 + w1.b * 0.25 + 0.12 * smoothstep(1.6, 0.1, h)) * smoothstep(3.2, 0.3, h);
      alb = mix(alb, uWallWear.rgb * 0.55, ww * 0.8 * sp);
      alb *= 1.0 - ww * 0.55 * smoothstep(0.55, 0.0, h - 0.25 * w2.b);
      float dh = 0.8 + 2.4 * w1.r * w1.r + 0.7 * w2.g;
      float dust = (1.0 - smoothstep(dh * 0.25, dh, h)) * (0.5 + 0.5 * w2.r);
      alb = mix(alb, uWallWear.rgb * (0.7 + 0.6 * w2.b), ww * 0.85 * dust);
      rough = mix(rough, 0.95, dust);
      // where cars have leaned on it: a tyre's arc laid on in black rubber, two or three passes over each other
      for (int i = 0; i < 2; i++) {
        float cw = i == 0 ? 6.7 : 9.3, ci = floor(uv.x / cw), hv = h21(vec2(ci, float(i) * 7.0 + 2.0)), hu = h21(vec2(ci, float(i) * 5.0 + 9.0));
        float x = uv.x - (ci + 0.35 + 0.3 * hu) * cw, half_ = cw * (0.2 + 0.14 * hv);
        float y = h - (0.7 + 1.3 * hv) - (hu - 0.5) * x * 0.3 - x * x * (0.02 + 0.05 * hu);
        float mark = (1.0 - smoothstep(0.13, 0.19 + jw, abs(y))) * (1.0 - smoothstep(half_ * 0.5, half_, abs(x)));
        float tread = mix(step(0.35, fract((x + y * 0.7) / 0.13)), 0.65, clamp(jw / 0.06, 0.0, 1.0));
        alb = mix(alb, vec3(0.012), ww * step(0.2, hu) * mark * (0.6 + 0.4 * tread) * smoothstep(0.2, 0.45, w2.r + 0.15));
      }
    }
  }
  gradsAgain(2.0);
  // (a whole turn on: the noise repeats)
  nz0 = texture2D(tNoise, (side ? uv + 61.0 : vPos.xz + 61.0) / 61.0);
  nz1 = texture2D(tNoise, (side ? uv + 23.29 : vPos.xz + 23.29) / 17.0);
  if (HAS_AWNING) alb *= cloth;
  // the gas station canopy's fascia: a red band round the middle
  if (m == 15 && side) alb = mix(alb, vec3(0.55, 0.04, 0.03), step(abs(vEdge.x - 0.4), 0.17));
  if (HAS_EDGE || uPatchW < 0.0) { alb *= 1.0 - 0.75 * joint; rough = mix(rough, 0.85, joint); }
  alb *= 1.0 - 0.45 * gutter * gutter * (0.6 + 0.8 * nz1.b);
  if (HAS_AGE && !model && uAge[slot] > 0.0 && n.y < 0.5 && ready > 0.5) {
    // what the years have done to it here, by the place and not by the tile: nothing below comes round again
    float kind = uAge[slot], y = vPos.y;
    mediump vec3 w = vec3(1.0);
    // under a deck: no rain, the exhaust of whatever waits there
    float under = 0.0, queue = 0.0;
    for (int i = 0; i < 2; i++) {
      vec4 r = uAgeDeck[i];
      float Y = i == 0 ? uAgeY.x : uAgeY.y;
      if (vPos.x > r.x - 0.3 && vPos.x < r.z + 0.3 && vPos.z > r.y - 0.3 && vPos.z < r.w + 0.3 && y < Y + 0.05) under = max(under, 1.0 - smoothstep(0.0, 4.5, Y - y));
    }
    if (under > 0.0) {
      // (a soft spot round each lane, no exponentials)
      for (int i = 0; i < 6; i++) {
        vec2 d = (vPos.xz - uAgeLane[i].xy) / (uAgeLane[i].z * 1.8);
        float s = max(1.0 - dot(d, d), 0.0);
        queue += s * s;
      }
      queue = min(queue, 1.0);
    }
    if (side) {
      if (kind < 1.5) {
        // every bay its own pour, every lift its own batch: lighter, darker, yellower, bluer, now and then a new one
        vec2 id = floor(uv / abs(uPave[slot].xy));
        float a = h21(id + 3.3), b = h21(id.yx * 1.3 + 17.7), c = h21(vec2(id.x, 9.1));
        w *= 1.0 + 0.24 * (a - 0.5) + 0.26 * (c - 0.5) + 0.16 * step(0.92, b);
        w *= 1.0 + 0.13 * (b - 0.5) * vec3(1.0, 0.1, -1.1);
        #ifndef LITE
        // the formwork's tie holes, in rows with the lifts; some still plugged
        float px = max(length(gUx), length(gUy)) + 1e-4;
        if (px < 0.12) {
          vec2 cell = abs(uPave[slot].xy) * vec2(0.25, 0.5), q = uv / cell;
          float r = length((fract(q) - 0.5) * cell);
          w *= 1.0 - 0.62 * (1.0 - smoothstep(0.026, 0.034 + px, r)) * clamp(0.045 / px, 0.0, 1.0) * step(0.3, h21(floor(q) + 5.0));
        }
        #endif
      } else if (kind > 2.5) {
        // a row of warehouses: each its own brick
        vec2 q = abs(vPos.xz);
        float h = h21(floor(q / 53.0 + (q.y > 103.9 ? 7.0 : 0.0)) + sign(vPos.xz) * 3.7);
        w *= mix(vec3(0.78, 0.84, 0.95), vec3(1.3, 1.5, 1.35), h);
      }
      // water down the face, dark where dirt sticks to it and pale where lime comes out: here and there, not everywhere
      vec2 rk = vec2(1.0 / 2.7, 1.0 / 37.0);
      mediump vec4 run = noiseG(vec2(uv.x, y) * rk + 0.13, vec2(gUx.x, gPx.y) * rk, vec2(gUy.x, gPy.y) * rk);
      float here = smoothstep(0.4, 0.66, nz0.g * 0.5 + nz1.r * 0.5) * (1.0 - 0.7 * under);
      w *= 1.0 - 0.46 * here * smoothstep(0.42, 0.74, run.g * 0.6 + run.b * 0.4);
      w *= 1.0 + 0.4 * smoothstep(0.56, 0.72, nz0.b * 0.5 + nz1.g * 0.5) * smoothstep(0.55, 0.8, run.b * 0.7 + run.r * 0.3);
      // damp up from the ground, green in it, a line of salts where it dries
      float rise = 0.25 + 3.4 * nz0.g * nz1.g * (0.6 + 0.8 * nz1.r), d = 1.0 - smoothstep(rise * 0.45, rise, y + (run.b - 0.5) * 0.7);
      w *= mix(vec3(1.0), mix(vec3(0.6, 0.57, 0.52), vec3(0.52, 0.6, 0.4), smoothstep(0.4, 0.7, nz1.b)), d * 0.85);
      w *= 1.0 + 0.45 * smoothstep(0.42, 0.62, nz1.a * 0.4 + nz0.a * 0.6) * (1.0 - smoothstep(0.0, 0.22, abs(y - rise - 0.06)));
      rough = mix(rough, 0.55, d * 0.6);
      // soot, thick up against a deck
      w *= 1.0 - under * (0.3 + 0.42 * queue) * (0.55 + 0.75 * nz1.g);
    } else {
      // the underside: black over the queues, water through the joints with its lime, a drip groove along the edges
      w *= 1.0 - (0.14 + 0.5 * queue) * smoothstep(0.1, 0.75, nz0.r * 0.4 + nz1.g * 0.6 + queue * 0.25);
      vec4 jd = abs(vPos.x - uAgeJoint);
      float j = y < uAgeY.x + 0.1 ? min(min(jd.x, jd.y), min(jd.z, jd.w)) - 1.3 : 9.0;
      float wide = 0.3 + 2.6 * nz1.r * nz1.g;
      w *= 1.0 - 0.45 * (1.0 - smoothstep(wide * 0.5, wide, abs(j)));
      w *= 1.0 + 0.7 * smoothstep(0.45, 0.6, nz1.b) * (1.0 - smoothstep(0.0, 0.2, abs(abs(j) - wide)));
      float leak = nz1.a * 0.5 + nz0.a * 0.5;
      w *= 1.0 - 0.35 * smoothstep(0.62, 0.74, leak) + 0.4 * (1.0 - smoothstep(0.0, 0.03, abs(leak - 0.61)));
      w *= 1.0 - 0.5 * (1.0 - smoothstep(0.02, 0.05, abs(bnd - 0.3)));
      w *= mix(0.72, 1.0, smoothstep(0.0, 1.6, bnd));
    }
    alb *= w;
  }
  mediump float vary = uVary[slot];
  float macro = (nz0.r - 0.5) * 1.3 + (nz1.g - 0.5) * 0.6;
  alb *= 1.0 + vary * macro;
  // (round and soft: on a floor hardly any, or it is the shadow of nothing)
  float blot = smoothstep(0.35, 0.9, nz0.a) * vary * (n.y > 0.5 ? 0.3 : 1.0);
  alb = mix(alb, alb * vec3(0.62, 0.58, 0.52), blot);
  rough = clamp(rough + blot * 0.3 - (nz1.b - 0.5) * 0.15 * vary, 0.04, 1.0);
  // the paved ring round each landmark: three courses of stones laid round it, the outer one dark
  if (HAS_LAWN && inLawn > -8.9 && vPos.y > 2.5 && ready > 0.5) {
    vec2 q = vec2(abs(vPos.x) - uLawnP.x, vPos.z - uLawnP.y);
    float r = length(q), px = max(length(gPx.xz), length(gPy.xz)) + 1e-4;
    if (r > uLawnP.z - 0.3 && r < uLawnP.w) {
      float cw = (uLawnP.w - uLawnP.z) / 3.0, c = clamp((r - uLawnP.z) / cw, 0.0, 2.999), ci = floor(c);
      float n = floor(6.28319 * (uLawnP.z + (ci + 0.5) * cw) / (ci > 1.5 ? 0.62 : 0.95) + 0.5);
      float a = atan(q.y, q.x) / 6.28319 * n + 0.5 * mod(ci, 2.0), f = fract(a);
      vec2 e = vec2(min(f, 1.0 - f) / n * 6.28319 * r, min(fract(c), 1.0 - fract(c)) * cw);
      float j = (1.0 - smoothstep(0.006, 0.012 + px, min(e.x, e.y))) * clamp(0.018 / px, 0.0, 1.0);
      float h = h21(vec2(mod(floor(a), n), ci * 7.0 + step(0.0, vPos.x)));
      mediump vec3 stone = (ci > 1.5 ? vec3(0.0145, 0.0145, 0.0155) : vec3(0.052, 0.044, 0.031)) * (0.84 + 0.32 * h) * (0.8 + 0.4 * nz1.b);
      stone *= 0.8 + 0.4 * noiseW(vec2(0.9), vec2(0.0)).g;
      alb = stone * (1.0 - 0.65 * j);
      nt = normalize(vec3((h - 0.5) * 0.02, (fract(h * 7.0) - 0.5) * 0.02, 1.0));
      rough = mix(ci > 1.5 ? 0.42 : 0.5, 0.9, j);
      metal = 0.0;
    }
  }
  if (HAS_LAWN && inLawn > -0.6 && ready > 0.5) {
    float px = max(length(gPx.xz), length(gPy.xz)) + 1e-4;
    float edge = inLawn;
    vec2 way = vec2(1.0, 0.0);
    vec3 along = vec3(0.0, 0.9, 1e4), what = vec3(0.0);
    if (inLawn < 0.75) {
      // the true distance to the outline, by the sides the texels about here name; at a corner both
      vec2 g = (vPos.xz - uLawn.xy) * uLawn.z * ${LAWN_SIZE}.0 - 0.5;
      ivec2 g0 = ivec2(floor(g)), near = ivec2(step(0.5, fract(g)));
      int had = -1;
      for (int k = 0; k < 4; k++) {
        ivec2 o = ivec2((k & 1) ^ near.x, (k >> 1) ^ near.y);
        int id = int(texelFetch(tLawn, g0 + o, 0).b * 255.0 + 0.5);
        if (id > 250 || id == had) continue;
        vec2 w; vec3 s, f;
        float d = lawnSide(id, vPos.xz, w, s, f);
        bool first = had < 0;
        bool turns = (what.x > 7.5 && int(what.y) == id) || (f.x > 7.5 && int(f.y) == had);
        if (first || (turns ? d > edge : d < edge)) { edge = d; way = w; along = s; what = f; had = id; }
      }
      // (past a panel's corner the texels name one side of it only: the other is asked too)
      for (int k = 0; k < 2; k++) {
        int id = int(k == 0 ? what.y : what.z);
        if (id > 250 || (k == 0 ? along.z - along.x : along.x) > 0.7) continue;
        vec2 w; vec3 s, f;
        float d = lawnSide(id, vPos.xz, w, s, f);
        if ((k == 0 ? what.x : f.x) > 7.5 ? d > edge : d < edge) { edge = d; way = w; along = s; what = f; }
      }
    }
    // (at the foot of a wall the course lies on the lawn's side: nothing stands proud there either)
    bool wall = mod(what.x, 8.0) > 3.5;
    float across = wall ? edge - ${KERB.toFixed(2)} : edge;
    if (inLawn > 0.0 && inBed <= 0.0) {
      // mown in stripes: the blades lie one way and back, pale looking along them, dark against; straight on the deck's
      // lawns, faint on the others, the edges soft by the mower's wheels
      float formal = vPos.y > 2.5 ? 1.0 : 0.47;
      vec2 mow = formal > 0.7 ? vec2(1.0, 0.0) : vec2(0.7071, 0.7071);
      float s = sin(dot(vPos.xz, vec2(-mow.y, mow.x)) * 2.4 + (nz1.g - 0.5) * 0.7), sw = clamp(s * 3.0, -1.0, 1.0) * clamp(0.5 / px, 0.0, 1.0);
      vec3 eye = normalize(vPos - cameraPosition);
      alb *= 1.0 + sw * (0.025 + 0.075 * dot(eye.xz, mow)) * (0.35 + 0.65 * formal);
      // clumps leaning their own way, a little yellower or bluer
      alb *= 1.0 + 0.3 * (nz1.a - 0.5) + vec3(0.22, 0.0, -0.18) * (nz0.g - 0.5);
      // long and lush where the mower does not reach
      alb *= mix(vec3(0.6, 0.74, 0.62), vec3(1.0), smoothstep(0.1, 0.6, across + (nz1.b - 0.5) * 0.3));
      rough = max(rough, 0.8);
    }
    if (inLawn > 0.0) {
      // a steel edging round a bed
      alb *= 1.0 - 0.7 * (1.0 - smoothstep(0.03, 0.03 + px, abs(inBed))) * clamp(0.06 / px, 0.0, 1.0);
      metal = 0.0;
    }
    if (across > -${KERB.toFixed(2)} - 0.2 && across < 0.3) {
      // the cut edge of the turf: a hand of bare earth, the grass leaning over it unevenly
      float fine = noiseW(vec2(2.7), vec2(0.0)).g;
      float soil = (1.0 - smoothstep(0.05, 0.09 + px, across - 0.09 * fine)) * step(0.0, across) * clamp(0.12 / px, 0.0, 1.0);
      alb = mix(alb, vec3(0.0085, 0.0062, 0.0042) * (0.6 + 0.9 * fine), soil);
      // the kerb: precast units end to end, ${KERB.toFixed(2)} wide, their upper edges bevelled, mitred where two sides meet
      float in0 = -across, in1 = across + ${KERB.toFixed(2)}, rim = min(in0, in1);
      float kb = smoothstep(-px, px, in0) * smoothstep(-px, px, in1) * clamp(${KERB.toFixed(2)} / px, 0.0, 1.0);
      if (kb > 0.0) {
        float u = along.x / along.y, f = fract(u), gap = min(f, 1.0 - f) * along.y, id = h21(vec2(floor(u), along.y * 91.0));
        mediump vec3 stone = vPos.y > 2.5 ? vec3(0.062, 0.055, 0.044) : vec3(0.034, 0.0345, 0.035);
        stone *= (0.86 + 0.28 * id) * (0.78 + 0.44 * fine) * (0.85 + 0.3 * nz1.b);
        // earth washed on from the lawn's side, a dark foot where the paving meets it
        stone *= mix(vec3(0.62, 0.56, 0.48), vec3(1.0), smoothstep(0.0, 0.09, in0 + 0.05 * (nz1.r - 0.5)));
        float joint = (1.0 - smoothstep(0.004, 0.009 + px, gap)) * clamp(0.014 / px, 0.0, 1.0);
        float foot = (1.0 - smoothstep(0.0, 0.012 + px, rim)) * clamp(0.02 / px, 0.0, 1.0);
        stone *= 1.0 - 0.72 * max(joint, foot);
        // (bevels: tilted away from the middle; they catch the light or lose it)
        float bev = (1.0 - smoothstep(0.018, 0.034, rim)) * clamp(0.03 / px, 0.0, 1.0);
        vec2 tilt = way * (in0 < in1 ? 1.0 : -1.0) * bev * 0.75;
        tilt += vec2(way.y, -way.x) * (f < 0.5 ? -1.0 : 1.0) * (1.0 - smoothstep(0.01, 0.026, gap)) * clamp(0.02 / px, 0.0, 1.0) * 0.5;
        alb = mix(alb, stone * (1.0 + 0.25 * bev), kb);
        nt = normalize(mix(nt, vec3(tilt, 1.0), kb));
        rough = mix(rough, 0.62 + 0.25 * max(joint, foot), kb);
        metal *= 1.0 - kb;
      }
    }
  }
  // painted floor markings and stains (src/view/floorPaint.ts): a top-down map mixed into the ground floor's albedo,
  // worn through by noise and by the texture's own dark detail (joints, cracks), so it sits in the surface
  if (paintOn > 0.5 && m == 0 && n.y > 0.5 && abs(vPos.y) < 0.05) {
    vec4 P = textureGrad(tPaint, (vPos.xz - uPaint.xy) * uPaint.zw, gPx.xz * uPaint.zw, gPy.xz * uPaint.zw);
    float fine = noiseW(vec2(1.0 / 2.3), vec2(0.0)).b;
    float wear = smoothstep(0.2, 0.62, fine * 0.55 + nz1.r * 0.45 + (nz0.a - 0.5) * 0.3);
    float detail = clamp(dot(alb, vec3(0.33)) / uPaintRef.x, 0.0, 1.3);
    // (dark paint = stains: they soak in, no wear)
    vec3 pc = P.rgb / max(P.a, 0.004); // (premultiplied map)
    float isPaint = step(0.1, dot(pc, vec3(0.33)));
    float a = mix(P.a * 0.7, crisp(P.a, gPx.xz, gPy.xz) * mix(0.4, 1.0, wear) * smoothstep(0.25, 0.6, detail), isPaint);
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
      float a = mix(P.a, crisp(P.a, gPx.xz, gPy.xz) * mix(0.45, 1.0, wear), isPaint);
      alb = mix(alb, pc * mix(1.0, 0.55 + 4.0 * lum, isPaint), a);
      rough = mix(rough, 0.55, a * isPaint * 0.5);
      retro = a * isPaint;
    }
  }
  if (HAS_INLAY) {
    alb = max(alb + inlaid, 0.0);
    alb = mix(alb, uInlayB * (0.8 + 0.4 * nz1.g), brassy);
    metal = mix(metal, 0.92, brassy);
    rough = mix(mix(rough, rough * 0.5, trod), 0.2, brassy);
    alb *= 1.0 + 0.08 * trod;
  }
  if (uGrow.z > 0.0 && m == 0 && n.y > 0.9) {
    // standing water in the hollows of the floor, the stone round it dark with damp to a ragged edge, and the pale line
    // the lime left where it dried back from; the water is a mirror, the damp only smoother than the dry stone
    float pd = noiseW(vec2(1.0 / 27.0), vec2(0.71)).g * 0.7 + nz0.b * 0.3 + (noiseW(vec2(1.0 / 2.9), vec2(0.4)).g - 0.5) * 0.07;
    float soak = smoothstep(0.6, 0.66, pd) * uGrow.z, pw = smoothstep(0.735, 0.75, pd) * uGrow.z;
    alb *= (1.0 - 0.36 * soak) * (1.0 - 0.2 * pw) * (1.0 + 0.45 * uGrow.z * (1.0 - smoothstep(0.0, 0.014, abs(pd - 0.604))));
    rough = mix(mix(rough, 0.4, soak), 0.05, pw);
    metal *= 1.0 - pw;
    nt = normalize(mix(nt, vec3(0.0, 0.0, 1.0), pw));
  }
  // grime: dark wall feet (soft, noisy line), streaks running down from the tops, worn (lighter) outer edges
  if (side) {
    float foot = 1.0 - smoothstep(0.0, 0.7 + 1.4 * nz1.b, vEdge.x);
    alb *= 1.0 - uGrime * 0.55 * foot;
    // (what is weathered by its place has its own runs)
    if (!HAS_AGE || uAge[slot] == 0.0) {
      float streak = noiseG(vec2(uv.x / 2.3, vEdge.y / 31.0), vec2(gUx.x / 2.3, gEx.y / 31.0), vec2(gUy.x / 2.3, gEy.y / 31.0)).b;
      alb *= 1.0 - uGrime * 0.4 * uGrow.w * smoothstep(0.45, 0.85, streak) * smoothstep(0.0, 1.5, vEdge.y) * (1.0 - foot);
    }
  } else if (n.y > 0.5 && bnd < 0.6) {
    alb *= mix(0.7, 1.0, smoothstep(0.0, 0.6, bnd));
  }
  if (bnd < 0.07 && m != 0) alb = mix(alb, vec3(dot(alb, vec3(0.33)) * 1.6 + 0.05), 0.5 * uGrime);
  // ice lit from within (themes.ts iceGlow): the pale veins carry it, deep patches breathe slowly; the snow over it hides it
  if (uIce.a > 0.0 && m == 4 && side && ready > 0.5 && !(HAS_MASS && L == uMass.x)) {
    float lum = dot(alb, vec3(0.33));
    float deep = 0.75 + 0.25 * sin(time * 0.6 + nz0.r * 9.0 + vPos.x * 0.05);
    emit += uIce.rgb * uIce.a * ${glsl(GLOW.ice)} * (0.3 + 1.5 * smoothstep(0.3, 0.8, lum)) * (0.6 + 0.8 * nz0.g) * deep * 0.6;
  }
  // lying snow (Tundra): drifts against whatever stands on the ground, rime creeping down from snowy tops, snow
  // blown over the edges of ice and in streaks across it: no hard line where snow, ice and structure meet
  if (uSnow.x >= 0.0 && ready > 0.5 && !model && m != 5 && m != 8) {
    float sw = 0.0;
    vec2 suv = vPos.xz, sx = gPx.xz, sy = gPy.xz;
    if (side) {
      float footY = vPos.y - vEdge.z;
      float ground = max(step(abs(footY), 0.35), step(abs(footY + 2.0), 0.35));
      float hgt = uSnow.y * (0.25 + 1.6 * nz1.r * nz1.r + 0.6 * nz0.b);
      sw = ground * (1.0 - smoothstep(hgt * 0.55, hgt, vEdge.z));
      float rime = (1.0 - smoothstep(0.0, 0.1 + 0.55 * nz1.a * nz1.a, vEdge.y)) * step(0.9, vEdge.z + vEdge.y);
      sw = max(sw, rime * uSnow.w);
      // a lip a hand high (the lakes' ice sheets): buried, and lit like the snow round it
      if (ground > 0.5 && vEdge.z + vEdge.y < 0.2) { sw = 1.0; snowLip = uSnow.w; }
      suv = vec2(uv.x, vPos.y); sx = vec2(gUx.x, gPx.y); sy = vec2(gUy.x, gPy.y);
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
  vec3 nw = normalize(T * nt.x + B * nt.y + n * nt.z + bent);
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
  mediump float below = 0.0;
  #ifdef UNDER
  // a level where most lamps are dead, and some come and go (src/view/stationFlicker.ts)
  {
    below = 1.0 - smoothstep(uBelow.w - 1.0, uBelow.w, vPos.y);
    if (below > 0.0) {
      mediump vec4 f = texture2D(tFlick, vLm);
      f *= f;
      irr += (uFlick[0] * f.x + uFlick[1] * f.y + uFlick[2] * f.z + uFlick[3] * f.w) * lmExp;
    }
  }
  #endif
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
  irr += (1.0 - below) * open * bounce * (0.7 + 0.3 * nw.y) * (1.0 - smoothstep(0.02, 0.18, dot(irr, vec3(0.3, 0.5, 0.2))));
  #ifdef UNDER
  mediump vec3 floors = mix(fill, uBelow.rgb, below);
  #else
  #define floors fill
  #endif
  irr += open * floors * (0.55 + 0.45 * nw.y) * (0.25 + 0.75 * ao * ao) * (1.0 + 3.0 * snowLip);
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
    #ifdef UNDER
    // (over the beam's cut, or too far off: what follows comes to nothing. Lights on at every hour, and a floor over them)
    if (dn.y - uCarF[i].y >= 0.2101 || dist >= ${BEAM.range.toFixed(1)}) continue;
    #endif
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
  #ifdef UNDER
  // (as strong as they have to be to reach into the dark, two cars nose to nose burnt the floor between them white)
  dyn /= 1.0 + 0.26 * below * dyn.g;
  #endif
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
    // (past that roughness it shows nothing: not asked for)
    if (n.y > 0.9 && rough < 0.68) {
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
  if (uGlint.w > 0.0 && nw.y > 0.3 && lvl > 0.0) {
    #if KEYS > 0
    float lit = keyOn;
    #else
    float lit = smoothstep(uGlintC.a, uGlintC.a * 2.2, lvl);
    #endif
    // (by the roughness its bumps have at this distance: finer than a pixel they are a sheen, not specks)
    float gl = (1.0 - rough) * (1.0 - rough);
    float streak = pow(max(dot(r, uGlint.xyz), 0.0), mix(18.0, 200.0, gl)) * (0.15 + 2.0 * gl);
    // crystals: here and there one that faces the right way for a moment; each a few pixels wide, or not drawn at all
    float spark = 0.0, near = smoothstep(17.0, 6.0, deep) * lit;
    if (near > 0.0) {
      vec2 q = vPos.xz * 21.0, id = floor(q), h = h22(id);
      if (h.x > 0.965) {
        vec3 fn = normalize(nw + vec3(fract(h.x * 91.7) - 0.5, 0.0, h.y - 0.5) * 0.9);
        spark = pow(max(dot(fn, normalize(v + uGlint.xyz)), 0.0), 90.0) * smoothstep(0.5, 0.1, length(q - id - 0.5)) * near;
      }
    }
    col += uGlintC.rgb * uGlint.w * (lit * streak + spark * 2.2);
  }
  // road paint and hazard stripes are retroreflective: in the headlights they answer straight back
  #ifdef UNDER
  col += alb * uHead * beam * retro * 1.6 / (1.0 + 0.16 * below * uHead.g * beam);
  #else
  col += alb * uHead * beam * retro * 1.6;
  #endif
  col += emit * uLook.w;
  //@RULED
  // (the hour's fog has its light from the sky)
  float fog = (1.0 - exp(-fogDensity * max(length(cameraPosition - vPos) - fogNear, 0.0))) * (1.0 - 0.85 * below);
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

const ALL_FEATS = {
  FACADE: true,
  PAVE: true,
  HEX: true,
  TWICE: true,
  BLEND: true,
  AWNING: true,
  LAWN: true,
  SEAM: true,
  EDGE: true,
  ICE: true,
  BAKED: false,
  GROUND: true,
  INLAY: true,
  MASS: true,
  AGE: true,
};

/** What the ice's own draw has of it. */
const ICE_ONLY = {
  MASS: true,
  INLAY: false,
  BLEND: false,
  SEAM: false,
  BAKED: false,
  ICE: false,
  PAVE: false,
  HEX: false,
  TWICE: false,
};

/** Which of the shader's ways to lay a layer any face of this arena can take: what it has none of is left out of its shader
 * (a table read by a number that varies tells the compiler nothing, even when all of it is zero). */
function featsOf(
  u: Record<"uLayer" | "uUnder" | "uSkin" | "uBomb" | "uVar" | "uAge", { value: number[] }> &
    Record<"uZoneP" | "uBlend", { value: THREE.Vector4[] }> &
    Record<"uStrip" | "uCap" | "uEdgeT", { value: THREE.Vector3 }> & {
      uCeil: { value: number };
      uZone: { value: THREE.Vector2 };
      lawnOn: { value: number };
      inlayOn: { value: number };
      seamOn: { value: number };
      uIceMap: { value: THREE.Vector4 };
      uSeamE: { value: THREE.Vector4 };
      uGroundK: { value: THREE.Vector2 };
      uMass: { value: THREE.Vector2 };
    },
  geo: THREE.BufferGeometry,
  baked: boolean,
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
    BLEND:
      (u.seamOn.value > 0 && u.uSeamE.value.x === 0) ||
      slots.some((i) => u.uBlend.value[i].y !== 0 || u.uBlend.value[i].w !== 0),
    AWNING: awning,
    LAWN: u.lawnOn.value > 0,
    INLAY: u.inlayOn.value > 0,
    SEAM: u.seamOn.value > 0,
    EDGE: u.uSeamE.value.x > 0,
    ICE: u.uIceMap.value.x >= 0,
    BAKED: baked,
    GROUND: u.uGroundK.value.x >= 0,
    // (its own draw: iceMass)
    MASS: NOFOLD,
    AGE: slots.some((i) => u.uAge.value[i] > 0),
  };
}

/** The triangles whose skin is ice in the mass, as a geometry of their own: its shader is dear, and in the arena's own shader it
 * was paid for on every pixel. The arena's keeps them for its depth and shadows, marked so that its colours leave them out. */
function iceMass(
  geo: THREE.BufferGeometry,
  layer: number,
  layers: number[],
  skins: number[],
): THREE.BufferGeometry | null {
  if (geo.userData.ice !== undefined) return geo.userData.ice as THREE.BufferGeometry | null;
  const mat = geo.getAttribute("aMat"),
    nor = geo.getAttribute("normal"),
    tuv = geo.getAttribute("aTuv");
  const own: number[] = [];
  for (let i = 0; i < mat.count; i += 3) {
    if (tuv.getZ(i) > 1.5) continue;
    const m = Math.floor(mat.getX(i) + 0.5),
      sk = Math.round((mat.getX(i) - m) * 128);
    let is = false;
    for (let k = i; k < i + 3; k++) {
      const y = nor.getY(k),
        face = y > 0.5 ? 0 : y < -0.5 ? 2 : 1;
      const l = sk > 0 ? skins[sk * 3 - 3 + face] : -1;
      is ||= (l >= 0 ? l : layers[m * 3 + (face ? 1 : 0)]) === layer;
    }
    if (is) own.push(i);
  }
  const out = own.length ? new THREE.BufferGeometry() : null;
  if (out)
    for (const [name, a] of Object.entries(geo.attributes)) {
      const n = a.itemSize,
        v = new Float32Array(own.length * 3 * n);
      own.forEach((i, k) => v.set((a.array as Float32Array).subarray(i * n, (i + 3) * n), k * 3 * n));
      out.setAttribute(name, new THREE.BufferAttribute(v, n));
    }
  for (const i of own) for (let k = i; k < i + 3; k++) tuv.setZ(k, 8);
  tuv.needsUpdate = true;
  geo.userData.ice = out;
  return out;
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

/** The map of meetings on the graphics card: one arena's at a time, kept for a rematch as its buffers are. */
let seams: { of: SeamMap; tex: THREE.DataTexture } | null = null;
function seamTexture(of: SeamMap): THREE.Texture {
  if (seams?.of === of) return seams.tex;
  seams?.tex.dispose();
  const tex = new THREE.DataTexture(of.data, of.n, of.n, THREE.RGBAFormat);
  tex.magFilter = tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  seams = { of, tex: keep(tex) };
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
  "uFlick",
  "uBelow",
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
    tFlick: { value: null as THREE.Texture | null },
    uFlick: { value: [0, 1, 2, 3].map(() => new THREE.Vector3()) },
    uBelow: { value: new THREE.Vector4(0, 0, 0, th.under?.y ?? -1e4) },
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
    uAge: { value: new Array(SLOTS).fill(0) as number[] },
    uAgeDeck: { value: Array.from({ length: 2 }, () => new THREE.Vector4(0, 0, -1, -1)) },
    uAgeY: { value: new THREE.Vector2() },
    uAgeLane: { value: Array.from({ length: 6 }, () => new THREE.Vector3(0, 0, 1)) },
    uAgeJoint: { value: new THREE.Vector4() },
    uWallWear: { value: new THREE.Vector4(0, 0, 0, 0) },
    uWallWearL: { value: -1 },
    uCap: { value: new THREE.Vector3(-1, 0, 0) },
    uEdgeT: { value: new THREE.Vector3(-1, 0, 0) },
    uGrime: { value: th.grime },
    uSnow: { value: new THREE.Vector4(-1, 0, 0, 0) },
    tPaint: { value: null as THREE.Texture | null },
    uPaint: { value: new THREE.Vector4(0, 0, 1, 1) },
    paintOn: { value: 0 },
    uPaintRef: { value: new THREE.Vector2(0.15, 1) },
    uPaintStrip: { value: [0, 1, 2].map(() => new THREE.Vector4(0, 0, 0, 0)) },
    uPaintStripTo: { value: [0, 1, 2].map(() => new THREE.Vector4(0, 0, 0, -1e4)) },
    uPaintBox: { value: new THREE.Vector4(0, 0, 0, 1) },
    uPaintCell: { value: new THREE.Vector3(1, 1, 1) },
    tLawn: { value: null as THREE.Texture | null },
    lawnOn: { value: 0 },
    inlayOn: { value: 0 },
    uInlay: { value: new THREE.Vector4() },
    uInlayAt: { value: new THREE.Vector4() },
    uInlay2: { value: new THREE.Vector2() },
    uInlayL: { value: new THREE.Vector4() },
    uInlayC: { value: [0, 1, 2, 3, 4].map(() => new THREE.Vector3()) },
    uInlayB: { value: new THREE.Vector3() },
    uLawn: { value: new THREE.Vector3() },
    uLawnD: { value: new THREE.Vector3() },
    uLawnP: { value: new THREE.Vector4() },
    uLawnL: { value: new THREE.Vector3() },
    tSeam: { value: null as THREE.Texture | null },
    seamOn: { value: 0 },
    uSeam: { value: new THREE.Vector2() },
    uSeamR: { value: new THREE.Vector2(6, 0.1) },
    uSeamE: { value: new THREE.Vector4(0, 0, 0, -1) },
    uSeamK: { value: new Array(SLOTS).fill(0) },
    uSeamL: { value: new THREE.Vector3(-1, -1, -1) },
    uSeamO: { value: new THREE.Vector4(0, 0, 0, 1) },
    uSeamT: { value: new THREE.Vector4(0, 0, 0, 1) },
    uSeamX: { value: new THREE.Vector4() },
    uIceMap: { value: new THREE.Vector4(-1, 1, 1, 0) },
    uPatchW: { value: 0.07 },
    tGround: { value: null as THREE.Texture | null },
    uGround: { value: new THREE.Vector4(0, 0, 1, 1) },
    uGroundK: { value: new THREE.Vector2(-1, 0) },
    uGroundC: { value: new THREE.Vector3(1, 1, 1) },
    uMass: { value: new THREE.Vector2(-1, -1) },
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
  /** What `under` takes its share of: the theme's own floor and bounce, whatever the hour. */
  const floor = u.fill.value.clone().add(u.bounce.value.clone().multiplyScalar(0.6));
  const showTmp: [number, number, number] = [0, 0, 0];
  const name = texName(arena.def.theme ?? arena.def.name);
  let loaded: Promise<unknown> = Promise.resolve();
  const am: ArenaMesh = {
    mesh: null as unknown as THREE.Mesh,
    update: (time) => {
      u.time.value = time;
      if (th.under) {
        flicker(time);
        u.uFlick.value.forEach((v, i) => {
          const c = FLICK_COLORS[i];
          v.set(c.r, c.g, c.b).multiplyScalar(FLICK[i]);
        });
        const f = GFX.shadows ? th.under.fill : th.under.flat;
        u.uBelow.value.set(floor.r * f, floor.g * f, floor.b * f, th.under.y);
      }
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
    u.uAge.value = t.age;
    u.uAgeDeck.value = t.ageDecks;
    u.uAgeY.value = t.ageY;
    u.uAgeLane.value = t.ageLanes;
    u.uAgeJoint.value = t.ageJoints;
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
    u.uPatchW.value = t.patchSoft;
    u.uMass.value = t.mass;
    if (built.seams) {
      u.uSeam.value.set(built.seams.x0, built.seams.k);
      u.uSeamR.value.set(built.seams.reach, 1.06 / (built.seams.k * built.seams.n * built.seams.reach));
      u.uSeamE.value = t.seam.edge;
      u.uSeamK.value = t.seam.kind;
      u.uSeamL.value = t.seam.layers;
      u.uSeamO.value = t.seam.over;
      u.uSeamT.value = t.seam.top;
      u.uSeamX.value = t.seam.more;
      u.uIceMap.value = t.seam.ice;
      u.tSeam.value = seamTexture(built.seams);
      u.seamOn.value = 1;
    }
    const gm = t.ground0;
    if (gm) {
      u.uGround.value = gm.rect;
      u.uGroundK.value.set(gm.layer, gm.relief);
      u.uGroundC.value = gm.packed;
    }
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
    const own = gm ? loadKtx(gl, gm.map) : null;
    loaded = Promise.all([loadArenaArrays(gl, name), shops, own]).then(([a, , g]) => {
      u.tGround.value = g;
      u.tAlb.value = a.alb;
      u.tNrm.value = a.nrm;
      u.sAlb.value = a.sAlb;
      u.sNrm.value = a.sNrm;
      u.ready.value = 1;
    });
  }
  const lawn = gl ? lawnMap(name) : null;
  let lawnLoad: Promise<void> | undefined;
  const inl = gl && hasTextures(name) ? texTable(name).inlay : null;
  if (inl) {
    lawnLoad = loadImage(`textures/${inl.map}.webp`, { aniso: 8, arena: true })
      .then((t) => void (u.tLawn.value = t))
      .catch(() => void (u.inlayOn.value = 0));
    u.inlayOn.value = 1;
    u.uInlay.value = inl.rect;
    u.uInlayAt.value = inl.at;
    u.uInlay2.value = inl.second;
    u.uInlayL.value = inl.layers;
    u.uInlayC.value = inl.mean;
    u.uInlayB.value = inl.brass;
  }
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
    u.uLawnP.value.copy(lawn.post);
    u.uLawnL.value.set(layerIndex(name, "lawn"), layerIndex(name, "blooms"), layerIndex(name, "worn"));
  }
  const fp = gl ? floorPaint(name) : null;
  if (fp) {
    u.tPaint.value = fp.tex;
    u.uPaint.value.set(fp.rect[0], fp.rect[1], 1 / fp.rect[2], 1 / fp.rect[3]);
    u.paintOn.value = 1;
    u.uPaintRef.value.set(fp.ref, (fp.tex.image as HTMLCanvasElement).width / fp.rect[2]);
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
    u.tFlick.value = lm.flick;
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
  const has = NOFOLD ? ALL_FEATS : featsOf(u, geo, !!built.seams?.baked);
  const material = new THREE.ShaderMaterial({
    vertexShader: vert,
    // (the shader for all arenas has a table for everything: more uniforms than most browsers allow. It is only ever
    // compiled trimmed, by compose())
    fragmentShader: NOFOLD ? passes(frag, 0, has) : waitFrag,
    // (phones: one roughness level per reflection, no pickup glints)
    defines: { ...(LITE_PROPS() ? { LITE: "" } : {}), ...(th.under ? { UNDER: "" } : {}) },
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
  const iceGeo = u.uMass.value.x >= 0 && !NOFOLD ? iceMass(geo, u.uMass.value.x, u.uLayer.value, u.uSkin.value) : null;
  const ice = iceGeo ? material.clone() : null;
  if (ice) {
    ice.uniforms = u;
    ice.vertexShader = vert.replace(/ *\/\/ \(ice in the mass has a draw[^\n]*\n[^\n]*\n/, "");
    ice.userData = { live, degrade: () => (material.userData.degrade as () => boolean)() };
  }
  // The shader for this arena alone (foldUniforms.ts), once everything it asks about is in; the same material, so its
  // place in the draw order stays. `?nofold` keeps the one shader for all, whose uniforms can be changed live.
  let plain = 0;
  const compose = (): void => {
    if (plain > 1) {
      for (const m of [material, ice])
        if (m) {
          m.fragmentShader = waitFrag;
          m.needsUpdate = true;
        }
      return;
    }
    const src = passes(frag, am.lightmap?.base ? keys : 0, has, plain > 0);
    // (samplers of what this arena does not have: WebGL only promises 16, and the passes need two)
    const none = [
      ["sShop", u.shopOn.value > 0],
      ["sRoom", u.roomOn.value > 0],
      ["tPaint", u.paintOn.value > 0],
      ["tLawn", u.lawnOn.value > 0 || u.inlayOn.value > 0],
      ["tSeam", u.seamOn.value > 0],
      ["tGround", u.uGroundK.value.x >= 0],
      ["tModel", u.modelOn.value > 0],
      ["tProps", u.propsOn.value > 0],
      ["tWet", u.uWet.value.x > 0],
    ].flatMap(([k, on]) => (on ? [] : [k as string]));
    material.fragmentShader = NOFOLD ? src : foldUniforms(src, u, kept, none);
    material.needsUpdate = true;
    if (ice) {
      const only = { ...has, ...ICE_ONLY };
      ice.fragmentShader = foldUniforms(passes(frag, am.lightmap?.base ? keys : 0, only, plain > 0), u, kept, none);
      ice.needsUpdate = true;
    }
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
  if (iceGeo && ice) {
    const m = new THREE.Mesh(iceGeo, ice);
    m.matrixAutoUpdate = false;
    m.renderOrder = 800;
    mesh.add(m);
  }
  // (and its colours after everything solid that stands in front of it, before only the ranges and the sky. Where
  // something lies exactly in its surface that still wins: the arena is one step of depth further away)
  mesh.renderOrder = 800;
  for (const m of [pre.material, material, ...(ice ? [ice] : [])]) {
    m.polygonOffset = true;
    m.polygonOffsetFactor = 0;
    m.polygonOffsetUnits = 1;
  }
  return am;
}
