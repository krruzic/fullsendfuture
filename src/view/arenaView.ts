// The arena mesh, straight from the collision triangles (what you see is what you hit), in ONE draw with one
// shader: each face carries its material id (floor, wall, ramp, metal, ice, glow, deck, brick, boost), and the
// arena's texture table (src/view/arenaTextures.ts, data/textures.json) picks a layer of the arena's KTX2 arrays
// (or the shared ones) for its tops, sides, bottom band, top cap, deck edges and ceilings. Light is BAKED (pnpm bake:
// src/view/lightmap.ts): the lightmap gives each texel the light arriving there (strip lights, pools, sky, bounce,
// shadows and contact darkening), times exposure; on top, cheap dynamic light: car headlights, pickup glows and
// explosion flashes. Tiling is broken up by a world-space noise texture (macro colour / brightness variation, a
// rotated second sample on stochastic layers, grime at wall feet and streaks from the tops, worn edges).
// Emissive output goes above 1 into the half-float target, so the bloom pass picks it up.
import * as THREE from "three";
import { Mat, type Arena } from "../sim/arena.ts";
import { showColor, type Theme } from "./themes.ts";
import {
  AWNINGS,
  hasTextures,
  loadArenaArrays,
  loadShops,
  ROOMS,
  SHOPS,
  texName,
  texTable,
  usesShops,
} from "./arenaTextures.ts";
import { lightmapLayout, loadLightmap, type Lightmap } from "./lightmap.ts";
import { drawnTris } from "./coplanar.ts";
import { noiseTexture } from "./noise.ts";
import { floorPaint } from "./floorPaint.ts";
import { shopOffset } from "./shopPick.ts";
import { shopBays, sideSpans } from "./shopBays.ts";
import lightsJson from "../../data/lights.json" with { type: "json" };
export { sideSpans };
import shops from "../../data/shops.json" with { type: "json" };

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
varying float vShop;
varying vec2 vSpan;
varying vec2 vCanv;
varying vec3 vTint;
varying float vMat;
varying vec3 vTuv;
varying vec3 vEdge;
varying vec2 vDir;
varying vec3 vPos;
varying vec3 vN;
varying vec3 vCol;
varying float vFog;
varying vec2 vLm;
varying vec3 vBnd;
void main() {
  vSpan = aSpan; vCanv = aCanv; vShop = aShop;
  vMat = aMat; vTuv = aTuv; vTint = aTint; vEdge = aEdge; vDir = aDir; vCol = color; vLm = aLm; vBnd = aBnd;
  vPos = position; vN = normal;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vFog = -mv.z;
  gl_Position = projectionMatrix * mv;
}`;

const frag = /* glsl */ `
precision highp sampler2DArray;
uniform vec3 ambient; uniform vec3 fill; uniform vec3 neonA; uniform vec3 skyTop; uniform vec3 skyHor;
uniform vec3 fogCol; uniform float fogDensity; uniform float fogNear;
uniform vec3 fogSun; uniform vec3 fogSunDir;
uniform float time;
uniform vec4 uShowP[2]; uniform vec3 uShowC[2];
uniform sampler2DArray tAlb; uniform sampler2DArray tNrm; uniform sampler2DArray sAlb; uniform sampler2DArray sNrm;
uniform sampler2D tLm; uniform float lmOn; uniform float lmRange; uniform float lmExp;
uniform sampler2D tModel; uniform float modelOn; uniform sampler2D tProps; uniform float propsOn;
uniform sampler2D tNoise;
uniform float ready;
uniform float uLayer[48]; uniform float uBaseH[16]; uniform float uScale[28]; uniform float uGlow[28];
uniform vec3 uTint[28]; uniform float uVary[28]; uniform float uBomb[28]; uniform float uVar[28];
uniform vec4 uZoneR[24]; uniform vec4 uZoneP[24]; uniform int uZoneN; // paving plan: rects (x0, z0, x1, z1); layer, y0, y1, Mat bitmask
uniform vec4 uBlend[28]; // a second (and third) material in macro patches: layer, amount, layer, amount (layer -1 none)
uniform vec4 uPave[28]; // bomb 4 (pavers): tile w, h (m), bond (row shift; < 0 random), joint (m); bomb 3 (hex): cell (repeats), turn, snap
uniform sampler2D sShop; uniform vec4 uShop; uniform float shopOn;
uniform sampler2D sRoom; uniform float roomOn; uniform vec4 uRoom; // pier, sill, head (m), depth (m)
uniform vec3 uAwnA[16]; uniform vec3 uAwnB[16];
uniform vec4 uGnd; uniform vec4 uGndY; // facades: the ground against walls without a base band (textures.json facade.ground)
uniform vec2 uBlock; uniform vec4 uFac; // facades: bays fitted to the shop bays below, shortest storey (m), exact storeys, parapet panels
uniform vec4 uStrips[4]; uniform vec2 uStripK[4]; uniform vec3 uStrip; // pavements: rects, kerb sides, layers + mats
uniform float uCeil; uniform float uModelGain; uniform float uPropGain; uniform float uPropWear; uniform float uGlowTint; uniform vec2 uZone; uniform vec2 uZoneC; uniform vec4 uFoot; uniform float uFootM; uniform vec4 uWallWear; uniform float uWallWearL;
uniform vec3 uCap; // layer, height (m), mats bitmask
uniform vec3 uEdgeT; // layer, width (m), mats bitmask (tops)
uniform float uGrime;
uniform vec4 uSnow; // lying snow: layer (-1 none), drift height at wall feet (m), feather over ice edges (m), rime
uniform sampler2D tPaint; uniform vec4 uPaint; uniform float paintOn; uniform float uPaintRef; // floor paint map: x0, z0, 1/w, 1/d; the floor's mean albedo
uniform vec4 uPaintStrip[3]; uniform vec4 uPaintStripTo[3]; // painted decks: world rect; map x, z, swap, deck y
uniform vec4 uPaintBox; uniform vec3 uPaintCell; // container markings: map x0, z0, scale, columns; cell w, h, end x
uniform vec4 uGrow; // overgrowth: moss layer (-1 none), amount, puddles on floors, streak strength
uniform vec4 uLamp;
uniform vec4 uWet; uniform sampler2D tWet; // damp street: strength, dry share, shop walls' |x|, 1 / arena size; rough in uWetR
uniform float uWetR; uniform vec3 uOccA[16]; uniform vec3 uOccB[16]; uniform int uOccN; // what hides the shop rows from the wet floor
uniform vec4 uScr; uniform vec4 uScrC; // a screen's light: centre + strength; colour + the lowest lit height
uniform vec4 uIce; uniform vec4 uGlint; uniform vec4 uGlintC; uniform float uLensTint; // mood (themes.ts iceGlow, glint, lensTint)
uniform vec4 uFlare; uniform vec4 uFlareC; // themes.ts flare: toward it + power; colour + the shade level
uniform vec4 uCar[4]; uniform vec3 uCarF[4]; uniform vec3 uHead;
uniform vec4 uPick[8]; uniform vec3 uPickC[8];
uniform vec4 uBoom[4];
uniform vec4 uCoreP; uniform vec4 uSweep; uniform vec4 uSweepC; uniform vec2 uSweepO; uniform vec2 uLowFog; // theme corePulse, beacons, lowFog
uniform float uWarmNeutral; // theme warmNeutral: warm light reads warm on a strongly tinted surface (0 = off)
varying float vMat; varying vec3 vEdge; varying vec2 vDir; varying vec3 vPos; varying vec3 vN; varying vec3 vCol;
varying float vFog; varying vec2 vLm; varying vec3 vBnd; varying vec3 vTuv; varying vec3 vTint; varying vec2 vSpan; varying vec2 vCanv; varying float vShop;

float h21(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }

vec2 h22(vec2 p) { vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973)); q += dot(q, q.yzx + 33.33); return fract((q.xx + q.yz) * q.zy); }

bool hasMat(float mask, int m) { return mod(floor(mask / exp2(float(m))), 2.0) > 0.5; }

void fetchL(float L, vec2 tuv, vec2 gx, vec2 gy, out vec4 A, out vec3 N) {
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
void hexOne(float L, vec3 P, vec2 vtx, float w, vec2 tuv, vec2 gx, vec2 gy, inout vec4 A, inout vec3 N, inout float sum) {
  if (w < 0.015) return;
  vec2 h = h22(vtx + L * 7.31);
  float a = P.y > 0.5 ? floor(h.x * 16.0) * 0.3927 : 0.0;
  mat2 R = mat2(cos(a), sin(a), -sin(a), cos(a));
  vec2 off = P.z > 0.5 ? floor(h.yx * P.z + vec2(h.x * 3.0, 0.0)) / P.z : h.yx + h.x * 3.7;
  vec4 a1; vec3 n1;
  fetchL(L, R * tuv + off, R * gx, R * gy, a1, n1);
  A += a1 * w; sum += w;
  N += vec3(transpose(R) * (n1.rg * 2.0 - 1.0), n1.b) * w;
}
void hexL(float L, vec3 P, vec2 tuv, vec2 gx, vec2 gy, out vec4 A, out vec3 N) {
  vec2 st = tuv * (3.4641 / P.x);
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
  hexOne(L, P, base + vec2(s), w.x, tuv, gx, gy, A, N, sum);
  hexOne(L, P, base + vec2(s, 1.0 - s), w.y, tuv, gx, gy, A, N, sum);
  hexOne(L, P, base + vec2(1.0 - s, s), w.z, tuv, gx, gy, A, N, sum);
  A /= sum; N /= sum;
  N.rg = N.rg * 0.5 + 0.5;
}

// Pavers / slabs / floor tiles (textures.json pave): the layer is the jointless material; the joints are drawn here
// on the world grid, and every tile shows its own window of the material (random offset, turned by quarter turns),
// with its own tint, sheen and tilt, now and then a newer or damper one: no two pavers alike, the grid stays true.
void paveL(float L, in vec4 P, float sc, vec2 uv, float vary, float dirt, out vec4 A, out vec3 N) {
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
  fetchL(L, R * c / sc + h * 5.0, R * dFdx(uv) / sc, R * dFdy(uv) / sc, A, N);
  vec2 n2 = transpose(R) * (N.rg * 2.0 - 1.0);
  // the tile's own value and warmth; one in fourteen is a newer (cleaner) or a damper (darker) one
  float odd = step(0.95, h21(id + 5.5 + L));
  A.rgb *= 1.0 + vary * ((h.x - 0.5) * 0.36 + odd * (h.y > 0.5 ? 0.16 : -0.14));
  A.rgb *= 1.0 + vary * 0.16 * (h.y - 0.5) * vec3(1.0, 0.1, -1.0);
  N.b = clamp(N.b + (h0 - 0.5) * 0.22 * vary + odd * 0.1, 0.04, 1.0);
  n2 += (h - 0.5) * 0.05;
  // the joint: dirt in it (wider and darker where the floor is dirty), an arris that catches the light
  vec2 e = min(f, 1.0 - f) * P.xy;
  float d = min(e.x, e.y);
  float px = max(length(dFdx(uv)), length(dFdy(uv)));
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

void facade(float L, float vr, float sc, float u, float v0, bool band, out vec4 A, out vec3 N) {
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
  vec2 gx = dFdx(c), gy = dFdy(c);
  gx.y = -gx.y; gy.y = -gy.y;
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
      float aw = max(fwidth(px), fwidth(py)) + 1e-4;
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
    if (corn > 0.0) {
      float dent = step(0.5, fract(f.x * 14.0)) * step(f.y, 0.94);
      A = vec4(mix(A.rgb, vec3(0.5, 0.47, 0.43) * (0.7 + 0.3 * smoothstep(0.9, 1.0, f.y)) * (1.0 - 0.35 * dent), corn), A.a * (1.0 - corn));
    }
  }
}

// An awning over a shop row: the shop below it (the same cell / pick as facade()) gives its colours; stripes
// ~0.45 m across the shop, a dark gap between shops; awnings with no shop data stripe in the palette by cell.
vec3 awning(vec3 alb) {
  if (dot(vCanv, vCanv) < 0.5) return alb;
  float u = dot(vPos.xz, vCanv);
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
  return alb * c * 1.25;
}

void main() {
  float snowLip = 0.0;
  vec3 n = normalize(vN);
  vec3 v = normalize(cameraPosition - vPos);
  int m = int(floor(vMat + 0.5));
  vec3 alb = vCol;
  vec3 emit = vec3(0.0);
  float rough = 0.8;
  vec2 dir = length(vDir) > 0.01 ? normalize(vDir) : vec2(0.0, 1.0);
  vec2 uv; vec3 T; vec3 B;
  bool side = abs(n.y) < 0.5;
  if (!side) {
    if (m == 2 || m == 8) {
      vec2 d = m == 8 ? dir : -dir;
      uv = vec2(dot(vPos.xz, vec2(d.y, -d.x)), -dot(vPos.xz, d));
      T = vec3(d.y, 0.0, -d.x); B = -vec3(d.x, 0.0, d.y);
    } else { uv = vec2(vPos.x, vPos.z); T = vec3(1.0, 0.0, 0.0); B = vec3(0.0, 0.0, 1.0); }
  } else {
    vec2 t = normalize(vec2(-n.z, n.x));
    uv = vTuv.z > 0.5 ? vec2(vTuv.x, -vTuv.y) : vec2(dot(vPos.xz, t), -vEdge.x);
    T = vec3(t.x, 0.0, t.y); B = vec3(0.0, -1.0, 0.0);
  }
  float bnd = min(vBnd.x, min(vBnd.y, vBnd.z));
  float L = n.y > 0.5 ? uLayer[m * 3] : uLayer[m * 3 + 1];
  if (n.y < -0.5 && uCeil >= 0.0) L = uCeil;
  float baseL = uLayer[m * 3 + 2];
  if (side && baseL >= 0.0 && vEdge.x < uBaseH[m]) L = baseL;
  if (side && uCap.x >= 0.0 && vEdge.y < uCap.y && vEdge.x > 1.0 && hasMat(uCap.z, m)) L = uCap.x;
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
  float gutter = 0.0;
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
  int slot = L >= 99.5 ? 16 + int(L - 100.0 + 0.5) : int(L + 0.5);
  float sc = uScale[slot];
  if (m == 8 && !side && vTuv.z > 0.2 && vTuv.z < 0.3) uv.x += 0.5 * sc - vTuv.x;
  vec2 tuv = uv / sc;
  vec2 gx = dFdx(uv) / sc, gy = dFdy(uv) / sc;
  // world noise: macro (60 m), mid (17 m), streaks
  vec2 wn = side ? uv : vPos.xz;
  vec4 nz0 = texture2D(tNoise, wn / 61.0);
  vec4 nz1 = texture2D(tNoise, wn / 17.0 + 0.37);
  vec3 nt = vec3(0.0, 0.0, 1.0);
  float vary = uVary[slot];
  if (ready > 0.5) {
    vec4 A; vec3 N;
    float vr = uVar[slot];
    bool fac = side && vr != 0.0 && vTuv.z < 0.5 && vSpan.y > vSpan.x;
    bool band = L == baseL;
    float bm = fac ? 0.0 : uBomb[slot];
    if (fac) facade(L, vr, sc, uv.x, band || baseL < 0.0 ? 0.0 : uBaseH[m], band, A, N);
    else if (bm > 3.5 && bm < 4.5) paveL(L, uPave[slot], sc, uv, vary, smoothstep(0.35, 0.75, nz1.a * 0.6 + nz0.b * 0.4), A, N);
    else if (bm > 2.5 && bm < 3.5) hexL(L, uPave[slot].xyz, tuv, gx, gy, A, N);
    else fetchL(L, tuv, gx, gy, A, N);
    if (bm > 0.5 && (bm < 2.5 || bm > 4.5)) {
      // a second sample rotated ~127 degrees and shifted, blended in by noise: no two patches repeat
      // (bomb 2 / 5, for layers with a grain such as planks or strips: shifted along the grain only (v / u), so the
      // seams stay put)
      bool grain = bm > 1.5;
      mat2 R = grain ? mat2(1.0, 0.0, 0.0, 1.0) : mat2(-0.6, 0.8, -0.8, -0.6);
      vec4 A2; vec3 N2;
      fetchL(L, R * tuv + (bm > 4.5 ? vec2(0.43, 0.0) : grain ? vec2(0.0, 0.43) : vec2(0.31, 0.57)), R * gx, R * gy, A2, N2);
      float w = smoothstep(0.38, 0.62, nz1.r * 0.7 + nz0.g * 0.3);
      vec2 n2 = transpose(R) * (N2.rg * 2.0 - 1.0);
      A = mix(A, A2, w);
      N = mix(N, vec3(n2 * 0.5 + 0.5, N2.b), w);
    }
    if (!fac && abs(uBlend[slot].y) + abs(uBlend[slot].w) > 0.0) {
      // other states of the same ground in patches the size of the place, not the texture (churned dirt and mud in
      // packed clay, patch repairs in asphalt, drifts on a track): the darker / rougher texel wins the edge
      vec4 bl = uBlend[slot];
      float fine = texture2D(tNoise, wn / 5.3 + 0.11).r;
      for (int i = 0; i < 2; i++) {
        float bL = i == 0 ? bl.x : bl.z, amt = i == 0 ? bl.y : bl.w;
        if (amt == 0.0) continue;
        float msk = (i == 0 ? nz1.r * 0.45 + nz0.g * 0.55 : nz1.a * 0.45 + nz0.b * 0.55) + (fine - 0.5) * 0.22;
        // a negative amount: a weathered state of a wall (rain streaks): never turned, in tall patches that
        // gather under the top of the piece
        bool up = amt < 0.0;
        amt = abs(amt);
        if (up && side) {
          vec4 ns = texture2D(tNoise, vec2(uv.x / 9.0, uv.y / 47.0) + 0.23);
          msk = ns.r * 0.55 + nz0.g * 0.45 + (fine - 0.5) * 0.12 + 0.2 * (1.0 - smoothstep(0.0, 7.0, vEdge.y));
        }
        float w = smoothstep(0.0, 0.07, msk - (1.0 - amt * 0.62));
        if (w <= 0.0) continue;
        int bs = bL >= 99.5 ? 16 + int(bL - 100.0 + 0.5) : int(bL + 0.5);
        // (sheets with a grain, pave h < 0, and upright states: the other state keeps the grain, e.g. streaks down
        // a wall)
        mat2 R = up || (bm > 3.5 && bm < 4.5 && uPave[slot].y < 0.0) ? mat2(1.0, 0.0, 0.0, 1.0) : mat2(-0.6, 0.8, -0.8, -0.6);
        vec4 A2; vec3 N2;
        fetchL(bL, R * uv / uScale[bs] + 0.37, R * dFdx(uv) / uScale[bs], R * dFdy(uv) / uScale[bs], A2, N2);
        A = mix(A, vec4(A2.rgb * (uTint[bs] / uTint[slot]), A2.a), w);
        N = mix(N, vec3((transpose(R) * (N2.rg * 2.0 - 1.0)) * 0.5 + 0.5, N2.b), w);
      }
    }
    if (uGrow.x >= 0.0 && vTuv.z < 1.5 && uGlow[slot] == 0.0 && (m < 3 || m == 6 || m == 9 || m == 10)) {
      // moss / damp grown over the stone in noisy patches: thicker at wall feet and along the edges of floors
      int gs = int(uGrow.x + 0.5);
      float gsc = uScale[gs];
      vec4 A2; vec3 N2;
      fetchL(uGrow.x, uv / gsc, dFdx(uv) / gsc, dFdy(uv) / gsc, A2, N2);
      float bias = side ? 0.34 * (1.0 - smoothstep(0.2, 3.2, vEdge.x)) - 0.1 * smoothstep(6.0, 14.0, vEdge.x)
        : n.y > 0.0 ? 0.3 * (1.0 - smoothstep(0.0, 2.6, bnd)) : -0.04;
      float gm = nz1.r * 0.55 + nz0.g * 0.45 + bias + (dot(A2.rgb, vec3(0.33)) - 0.2) * 0.25;
      float w = smoothstep(0.66, 0.84, gm) * uGrow.y;
      A.rgb = mix(A.rgb, A2.rgb * (uTint[gs] / uTint[slot]), w) * (1.0 - 0.25 * smoothstep(0.5, 0.7, gm) * uGrow.y);
      N = mix(N, N2, w);
    }
    alb = A.rgb;
    nt = vec3(N.rg * 2.0 - 1.0, 0.0);
    nt.z = sqrt(max(1.0 - dot(nt.xy, nt.xy), 0.0));
    rough = N.b;
    float g = uGlow[slot] * A.a;
    if (m == 8) g *= 0.55 + 0.9 * pow(fract(tuv.y * 0.333 + time * 1.4), 4.0);
    emit += A.rgb * g * 2.0 * (uGlowTint > 0.5 ? vTint * 1.25 : vec3(1.0));
    if (m == 5 && uLensTint > 0.5) emit *= vTint * vTint;
  }
  // a generated model (Prim "mesh"): its own albedo at its uvs (aTuv z = 2), no layer tint or normal map
  bool model = vTuv.z > 1.5;
  if (model) {
    // (the generated albedo is a studio render's, lighter than the arena layers': brought down to their level)
    // (aTuv z = 3: the props every arena shares, models/arena/props.webp, at their own gain)
    bool shared = vTuv.z > 2.5;
    vec4 mt = shared
      ? (propsOn > 0.5 ? texture2D(tProps, vTuv.xy) : vec4(0.45, 0.45, 0.45, 1.0))
      : (modelOn > 0.5 ? texture2D(tModel, vTuv.xy) : vec4(0.6, 0.6, 0.6, 1.0));
    alb = mt.rgb * (shared ? uPropGain : uModelGain);
    nt = vec3(0.0, 0.0, 1.0);
    rough = 0.7;
    // (alpha under 1: lit parts, windows and screens)
    emit = mt.rgb * (1.0 - mt.a) * 1.4;
  }
  // lamp lenses (Mat.Glow where the arena sets a lamp colour): a plain lit diffuser, brighter toward its middle
  bool lens = m == 5 && uLamp.a > 0.0;
  if (lens) { alb = vec3(0.05); emit = uLamp.rgb * uLamp.a * (0.55 + 0.45 * smoothstep(0.0, 0.12, bnd)); rough = 0.3; }
  // colour: per-layer tint, macro brightness / dirt variation
  alb *= model ? vTint : uTint[slot] * vTint;
  // a used arena wall (textures.json wallWear; the Stadium's painted panels): every panel its own fade, shade
  // gathering toward the foot (the floodlights are overhead), rubber scraped on at bumper height, clay thrown up
  // and dust settled along the foot, runs down from the cap
  if (uWallWear.a > 0.0 && side && !model && abs(L - uWallWearL) < 0.5) {
    float ww = uWallWear.a, h = vEdge.x;
    float tu = uv.x / sc, pf = fract(tu);
    // (the layer's two panel joints)
    float id = 2.0 * floor(tu) + (pf < 0.265 ? 0.0 : pf < 0.815 ? 1.0 : 2.0);
    vec4 pn = texture2D(tNoise, vec2(id * 0.173 + 0.31, id * 0.071 + 0.6));
    vec4 w1 = texture2D(tNoise, vec2(uv.x / 9.0, h / 4.0) + 0.21);
    vec4 w2 = texture2D(tNoise, vec2(uv.x / 1.7, h / 0.6) + 0.63);
    alb *= 1.0 + ww * 0.34 * (pn.r - 0.5);
    alb = mix(alb, dot(alb, vec3(0.3, 0.6, 0.1)) * vec3(1.02, 1.0, 0.72), ww * 0.3 * smoothstep(0.62, 0.8, pn.g));
    alb *= mix(1.0, mix(0.3, 1.15, smoothstep(0.0, 9.0, h + (w1.g - 0.5) * 3.0)), ww);
    float scr = texture2D(tNoise, vec2(uv.x / 13.0, h / 0.45) + 0.4).r;
    float bump = smoothstep(0.3, 0.8, h) * smoothstep(2.4, 1.2, h);
    alb *= 1.0 - ww * 0.7 * bump * smoothstep(0.46, 0.64, scr * 0.7 + w1.b * 0.3);
    float st = texture2D(tNoise, vec2(uv.x / 2.1, vEdge.y / 40.0) + 0.77).g;
    alb *= 1.0 - ww * 0.4 * smoothstep(0.52, 0.8, st) * (1.0 - smoothstep(0.4, 4.0 + 4.0 * w1.a, vEdge.y));
    float dh = 0.8 + 2.4 * w1.r * w1.r + 0.7 * w2.g;
    float dust = (1.0 - smoothstep(dh * 0.25, dh, h)) * (0.5 + 0.5 * w2.r);
    alb = mix(alb, uWallWear.rgb * (0.7 + 0.6 * w2.b), ww * 0.85 * dust);
    rough = mix(rough, 0.95, dust);
  }
  // worn paint on the shared props (textures.json propWear; Melee's containers): rust blooms, chalky fade, grime at
  // each box's foot (2.62 m a level), and tops scuffed to bare steel with tyre streaks along them
  if (model && vTuv.z > 2.5 && uPropWear > 0.0) {
    // painted markings (Prim mesh mark; src/view/floorPaint.ts boxes): the line's name, ID codes, data panels,
    // corner castings, streaks and dents, laid over the container's long sides and closed end by its atlas uvs
    float mk = floor((vTuv.z - 3.0) * 16.0 + 0.5);
    if (mk > 0.5 && paintOn > 0.5 && uPaintBox.z > 0.0) {
      vec2 px = vTuv.xy * vec2(4096.0, 2048.0);
      vec3 f = vec3(-1.0); // along (m, reading direction), up (m), 0 side / 1 end
      if (px.x > 811.0 && px.x < 1228.0 && px.y > 57.0 && px.y < 1019.5) f = vec3((px.y - 57.0) / 80.2, (px.x - 811.0) / 160.4, 0.0);
      else if (px.x > 1230.5 && px.x < 1647.0 && px.y > 58.0 && px.y < 1020.5) f = vec3(12.0 - (px.y - 58.0) / 80.2, (1647.0 - px.x) / 160.2, 0.0);
      else if (px.x > 1652.0 && px.x < 2036.0 && px.y > 813.0 && px.y < 1023.0) f = vec3((2036.0 - px.x) / 157.0, (px.y - 813.0) / 80.7, 1.0);
      if (f.x >= 0.0) {
        float idx = mk - 1.0;
        vec2 cell = vec2(mod(idx, uPaintBox.w), floor(idx / uPaintBox.w)) * uPaintCell.xy;
        vec2 c = uPaintBox.xy + cell + vec2(f.z * uPaintCell.z + f.x * uPaintBox.z, (2.6 - f.y) * uPaintBox.z);
        vec4 P = texture2D(tPaint, (c - uPaint.xy) * uPaint.zw);
        // (the sheet's corrugation shows through the paint)
        float cg = propsOn > 0.5 ? clamp(dot(texture2D(tProps, vTuv.xy).rgb, vec3(0.33)) / 0.78, 0.45, 1.15) : 1.0;
        alb = mix(alb, P.rgb / max(P.a, 0.004) * 0.62 * cg, P.a);
      }
    }
    vec4 w0 = texture2D(tNoise, vPos.xz / 3.3 + vPos.y * 0.37);
    vec4 w1 = texture2D(tNoise, vPos.zx / 0.83 + vPos.y * 1.31);
    float lum = dot(alb, vec3(0.3, 0.6, 0.1));
    alb *= 0.8 + 0.4 * w0.g;
    float rust = smoothstep(0.66, 0.8, w0.r * 0.62 + w1.g * 0.38) * uPropWear;
    alb = mix(alb, vec3(1.5, 0.62, 0.26) * lum * (0.5 + 0.6 * w1.b), rust * 0.8);
    float foot = 1.0 - smoothstep(0.0, 0.2 + 0.45 * w1.r, mod(vPos.y + 0.02, 2.62));
    alb *= 1.0 - 0.55 * foot * uPropWear * step(vN.y, 0.5);
    if (vN.y > 0.5) {
      float st = texture2D(tNoise, vec2(vPos.x * 0.9, vPos.z * 0.035)).r;
      alb = mix(alb, vec3(0.95, 0.97, 1.0) * lum * (0.7 + 0.5 * w1.a), (0.4 + 0.4 * w0.b) * uPropWear);
      alb *= 1.0 - 0.5 * smoothstep(0.5, 0.72, st) * uPropWear;
    }
  }
  if (m == 14) alb = awning(alb);
  // the gas station canopy's fascia: a red band round the middle
  if (m == 15 && side) alb = mix(alb, vec3(0.55, 0.04, 0.03), step(abs(vEdge.x - 0.4), 0.17));
  alb *= 1.0 - 0.45 * gutter * gutter * (0.6 + 0.8 * nz1.b);
  float macro = (nz0.r - 0.5) * 1.3 + (nz1.g - 0.5) * 0.6;
  alb *= 1.0 + vary * macro;
  float blot = smoothstep(0.35, 0.9, nz0.a) * vary;
  alb = mix(alb, alb * vec3(0.62, 0.58, 0.52), blot);
  rough = clamp(rough + blot * 0.3 - (nz1.b - 0.5) * 0.15 * vary, 0.04, 1.0);
  // painted floor markings and stains (src/view/floorPaint.ts): a top-down map mixed into the ground floor's albedo,
  // worn through by noise and by the texture's own dark detail (joints, cracks), so it sits in the surface
  if (paintOn > 0.5 && m == 0 && n.y > 0.5 && abs(vPos.y) < 0.05) {
    vec4 P = texture2D(tPaint, (vPos.xz - uPaint.xy) * uPaint.zw);
    float fine = texture2D(tNoise, vPos.xz / 2.3).b;
    float wear = smoothstep(0.2, 0.62, fine * 0.55 + nz1.r * 0.45 + (nz0.a - 0.5) * 0.3);
    float detail = clamp(dot(alb, vec3(0.33)) / uPaintRef, 0.0, 1.3);
    // (dark paint = stains: they soak in, no wear)
    vec3 pc = P.rgb / max(P.a, 0.004); // (premultiplied map)
    float isPaint = step(0.1, dot(pc, vec3(0.33)));
    float a = P.a * mix(1.0, mix(0.4, 1.0, wear) * smoothstep(0.25, 0.6, detail), isPaint);
    alb = mix(alb, pc * mix(1.0, 0.6 + 0.4 * detail, isPaint), a);
    rough = mix(rough, 0.55, a * isPaint * 0.6);
  }
  // the same on raised decks (FloorPaint.strips): each deck top's strip of the map
  if (paintOn > 0.5 && n.y > 0.5 && !model) {
    for (int i = 0; i < 3; i++) {
      vec4 r = uPaintStrip[i], to = uPaintStripTo[i];
      if (abs(vPos.y - to.w) > 0.05 || vPos.x < r.x || vPos.x > r.z || vPos.z < r.y || vPos.z > r.w) continue;
      vec2 d = vPos.xz - r.xy;
      vec4 P = texture2D(tPaint, (to.xy + (to.z > 0.5 ? d.yx : d) - uPaint.xy) * uPaint.zw);
      float fine = texture2D(tNoise, vPos.xz / 2.3).b;
      float wear = smoothstep(0.2, 0.62, fine * 0.55 + nz1.r * 0.45 + (nz0.a - 0.5) * 0.3);
      vec3 pc = P.rgb / max(P.a, 0.004);
      float isPaint = step(0.1, dot(pc, vec3(0.33)));
      // (chequer plate: the paint wears off the raised studs, not out of joints)
      float lum = dot(alb, vec3(0.33));
      float a = P.a * mix(1.0, mix(0.45, 1.0, wear), isPaint);
      alb = mix(alb, pc * mix(1.0, 0.55 + 4.0 * lum, isPaint), a);
      rough = mix(rough, 0.55, a * isPaint * 0.5);
    }
  }
  if (uGrow.z > 0.0 && m == 0 && n.y > 0.9) {
    // standing water in the hollows of the floor: dark, flat, glossy
    float pd = texture2D(tNoise, vPos.xz / 27.0 + 0.71).g * 0.7 + nz0.b * 0.3;
    float pw = smoothstep(0.68, 0.78, pd) * uGrow.z;
    alb *= 1.0 - 0.5 * pw;
    rough = mix(rough, 0.42, pw);
    nt = normalize(mix(nt, vec3(0.0, 0.0, 1.0), pw));
  }
  // grime: dark wall feet (soft, noisy line), streaks running down from the tops, worn (lighter) outer edges
  if (side) {
    float foot = 1.0 - smoothstep(0.0, 0.7 + 1.4 * nz1.b, vEdge.x);
    alb *= 1.0 - uGrime * 0.55 * foot;
    float streak = texture2D(tNoise, vec2(uv.x / 2.3, vEdge.y / 31.0)).b;
    alb *= 1.0 - uGrime * 0.4 * uGrow.w * smoothstep(0.45, 0.85, streak) * smoothstep(0.0, 1.5, vEdge.y) * (1.0 - foot);
  } else if (n.y > 0.5 && bnd < 0.6) {
    alb *= mix(0.7, 1.0, smoothstep(0.0, 0.6, bnd));
  }
  if (bnd < 0.07 && m != 0) alb = mix(alb, vec3(dot(alb, vec3(0.33)) * 1.6 + 0.05), 0.5 * uGrime);
  // ice lit from within (themes.ts iceGlow): the pale veins carry it, deep patches breathe slowly; the snow over it hides it
  if (uIce.a > 0.0 && m == 4 && ready > 0.5) {
    float lum = dot(alb, vec3(0.33));
    float deep = 0.75 + 0.25 * sin(time * 0.6 + nz0.r * 9.0 + vPos.x * 0.05);
    emit += uIce.rgb * uIce.a * (0.3 + 1.5 * smoothstep(0.3, 0.8, lum)) * (0.6 + 0.8 * nz0.g) * deep * (side ? 0.6 : 1.0);
  }
  // lying snow (Tundra): drifts against whatever stands on the ground, rime creeping down from snowy tops, snow
  // blown over the edges of ice and in streaks across it: no hard line where snow, ice and structure meet
  if (uSnow.x >= 0.0 && ready > 0.5 && !model && m != 5 && m != 8) {
    float sw = 0.0;
    vec2 suv = vPos.xz;
    if (side) {
      float footY = vPos.y - vEdge.z;
      float ground = max(step(abs(footY), 0.35), step(abs(footY + 3.0), 0.35));
      float hgt = uSnow.y * (0.25 + 1.6 * nz1.r * nz1.r + 0.6 * nz0.b);
      sw = ground * (1.0 - smoothstep(hgt * 0.55, hgt, vEdge.z));
      float rime = (1.0 - smoothstep(0.0, 0.1 + 0.55 * nz1.a * nz1.a, vEdge.y)) * step(0.9, vEdge.z + vEdge.y);
      sw = max(sw, rime * uSnow.w);
      // a lip a hand high (the lakes' ice sheets): buried, and lit like the snow round it
      if (ground > 0.5 && vEdge.z + vEdge.y < 0.2) { sw = 1.0; snowLip = 1.0; }
      suv = vec2(uv.x, vPos.y);
    } else if (n.y > 0.5 && m == 4) {
      float d = bnd + (nz1.r - 0.5) * 1.1 * uSnow.z + (nz0.g - 0.5) * 0.8 * uSnow.z;
      sw = 1.0 - smoothstep(0.0, uSnow.z * 0.6, d);
      float dust = texture2D(tNoise, vPos.xz * vec2(0.009, 0.06) + 0.21).g * 0.75 + nz1.b * 0.25;
      sw = max(sw, smoothstep(0.56, 0.74, dust) * 0.6);
    }
    if (sw > 0.004) {
      float ssc = uScale[int(uSnow.x + 0.5)];
      vec4 SA; vec3 SN;
      fetchL(uSnow.x, suv / ssc, dFdx(suv) / ssc, dFdy(suv) / ssc, SA, SN);
      // a harder line where the albedo under it is dark or bumpy: the snow fills the low spots first
      sw = smoothstep(0.0, 1.0, sw * 1.25 + (SA.g - 0.75) * 0.5 * sw * (1.0 - sw) * 4.0);
      alb = mix(alb, SA.rgb * uTint[int(uSnow.x + 0.5)] * (1.0 + 0.25 * (nz1.g - 0.5)), sw);
      nt = normalize(mix(nt, vec3(SN.rg * 2.0 - 1.0, 1.0), sw));
      rough = mix(rough, 0.72, sw);
      emit *= 1.0 - sw;
    }
  }
  vec3 nw = normalize(T * nt.x + B * nt.y + n * nt.z);
  if (side && hasMat(uFootM, m)) {
    float strip = smoothstep(0.03, 0.06, vEdge.x) * smoothstep(0.37, 0.33, vEdge.x);
    emit += uFoot.rgb * uFoot.a * (strip * 2.2 + smoothstep(1.4, 0.3, vEdge.x) * 0.12);
  }
  // light: baked (or a flat ambient fallback), then the dynamic lights
  vec3 irr;
  if (lmOn > 0.5) {
    vec4 lm = texture2D(tLm, vLm);
    irr = lm.rgb * lm.a * lmRange * lmExp;
  } else {
    irr = ambient * mix(0.5, 1.0, nw.y * 0.5 + 0.5) * mix(0.45, 1.0, smoothstep(0.0, 2.0, side ? vEdge.x : 2.0));
  }
  // a readability floor: soft hemispheric fill (bounce off everything), so nothing you drive on goes near-black
  irr += fill * (0.55 + 0.45 * nw.y) * (1.0 + 3.0 * snowLip);
  // show lighting (themes.ts show: the Stadium's screens): big soft coloured sources, no shadow; w = ref distance^2
  for (int i = 0; i < 2; i++) {
    if (uShowP[i].w <= 0.0) continue;
    vec3 d = uShowP[i].xyz - vPos;
    float d2 = dot(d, d);
    irr += uShowC[i] * min(uShowP[i].w / d2, 2.5) * (0.35 + 0.65 * max(dot(nw, d * inversesqrt(d2)), 0.0));
  }
  vec3 dyn = vec3(0.0);
  for (int i = 0; i < 4; i++) {
    if (uCar[i].w < 0.5) continue;
    vec3 d = vPos - uCar[i].xyz;
    float dist = length(d);
    vec3 dn = d / max(dist, 0.001);
    float cone = smoothstep(0.80, 0.97, dot(dn, uCarF[i]));
    float att = cone / (1.0 + dist * dist * 0.012) * smoothstep(45.0, 6.0, dist);
    dyn += uHead * att * max(dot(nw, -dn), 0.0);
  }
  for (int i = 0; i < 8; i++) {
    if (uPick[i].w <= 0.0) continue;
    vec3 d = uPick[i].xyz - vPos;
    float dist = length(d);
    float att = 1.0 - smoothstep(0.0, uPick[i].w, dist);
    dyn += uPickC[i] * att * att * max(dot(nw, d / max(dist, 0.001)) * 0.8 + 0.2, 0.0);
  }
  for (int i = 0; i < 4; i++) {
    if (uBoom[i].w <= 0.0) continue;
    vec3 d = uBoom[i].xyz - vPos;
    float dist = length(d);
    float att = uBoom[i].w / (1.0 + dist * dist * 0.02) * smoothstep(40.0, 4.0, dist);
    dyn += vec3(1.0, 0.55, 0.22) * att * max(dot(nw, d / max(dist, 0.001)) * 0.8 + 0.2, 0.0);
  }
  // a far flickering source (themes.ts flare: Road Kill's refinery flares): on what faces it and is not deep in shade
  if (uFlare.w > 0.0) {
    float fl = 0.6 + 0.26 * sin(time * 2.3) * sin(time * 0.71 + 1.3) + 0.14 * sin(time * 11.0 + sin(time * 3.1) * 2.0);
    float open = smoothstep(uFlareC.a, uFlareC.a * 3.0, dot(irr, vec3(0.3, 0.5, 0.2)));
    dyn += uFlareC.rgb * uFlare.w * fl * open * max(dot(nw, uFlare.xyz), 0.0);
  }
  // a screen facing -z (Downtown's LED wall): its changing colour on the ground in front of it
  if (uScr.w > 0.0 && vPos.y > uScrC.w) {
    vec3 d = uScr.xyz - vPos;
    float dist = length(d);
    vec3 dn = d / max(dist, 0.001);
    float att = uScr.w * max(dn.z, 0.0) / (1.0 + dist * dist * 0.008) * smoothstep(95.0, 35.0, dist);
    dyn += uScrC.rgb * att * max(dot(nw, dn), 0.0);
  }
  // a damp street: wetter in patches, where it is darker and smoother
  float wet = 0.0;
  if (uWet.x > 0.0 && m == 0 && n.y > 0.9 && abs(vPos.x) < uWet.z) {
    float wp = texture2D(tNoise, vPos.xz / 23.0 + 0.37).g * 0.65 + nz0.b * 0.35;
    wet = uWet.x * mix(uWet.y, 1.0, smoothstep(0.38, 0.62, wp));
    alb *= 1.0 - 0.22 * wet;
    rough = mix(rough, uWetR, wet);
  }
  // opt-in per theme: the core's light breathing, rotating beacons (one evaluated: the nearest on its ring)
  if (uCoreP.z > 0.0) irr *= 1.0 + uCoreP.z * sin(time * uCoreP.w) * smoothstep(uCoreP.y, uCoreP.x, length(vPos.xz));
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
  if (uWarmNeutral > 0.0) {
    // an orange lamp on teal steel multiplies out to olive green: under warm light the surface gives up some of its
    // own hue, so the pool of light keeps the lamp's colour
    float warm = clamp((irr.r - irr.b) / max(irr.r + irr.b, 0.02) * 2.4, 0.0, 1.0);
    alb = mix(alb, vec3(dot(alb, vec3(0.25, 0.6, 0.15))), uWarmNeutral * warm);
  }
  vec3 col = alb * (irr + dyn);
  // gloss: the surroundings' light in reflections (sky in the open, the local light level everywhere)
  float gloss = (1.0 - rough) * (1.0 - rough);
  vec3 r = reflect(-v, nw);
  float fres = pow(1.0 - max(dot(nw, v), 0.0), 4.0);
  float lvl = dot(irr + dyn, vec3(0.3, 0.5, 0.2));
  vec3 env = mix(skyHor * 1.5, skyTop, clamp(r.y * 1.5, 0.0, 1.0)) * 0.6 + (irr + dyn) * 0.35;
  env += neonA * 0.05 * smoothstep(0.25, 0.0, abs(r.y - 0.05)) * min(lvl * 4.0, 1.0);
  col = mix(col, env, gloss * (0.03 + 0.55 * fres));
  col += (irr + dyn) * pow(max(r.y, 0.0), 6.0 + 60.0 * gloss) * gloss * 0.25;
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
      vec3 sc = texture2D(tWet, vec2((vPos.z + rr.z * tw) * uWet.w + 0.5, (lvl * 2.0 + (sx > 0.0 ? 1.5 : 0.5)) / 6.0)).rgb;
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
      col += sc * band * fr * wet * smoothstep(60.0, 15.0, tw) * open;
    }
  }
  // the key's glitter (themes.ts glint): a streak toward the moon on gloss, sparkles on snow and ice where it is lit
  if (uGlint.w > 0.0 && nw.y > 0.3) {
    float lit = smoothstep(uGlintC.a, uGlintC.a * 2.2, lvl);
    float streak = pow(max(dot(r, uGlint.xyz), 0.0), mix(18.0, 260.0, gloss)) * (0.15 + 2.2 * gloss);
    vec4 sp = texture2D(tNoise, vPos.xz * 1.9);
    vec3 fn = normalize(nw + (sp.rgb - 0.5) * 0.9);
    vec3 hv = normalize(v + uGlint.xyz);
    float spark = pow(max(dot(fn, hv), 0.0), 240.0) * smoothstep(90.0, 20.0, vFog) * step(0.55, sp.a);
    col += uGlintC.rgb * uGlint.w * lit * (streak + spark * 5.0);
  }
  col += emit;
  float fog = (1.0 - exp(-fogDensity * (1.0 + uLowFog.x * exp(-max(vPos.y, 0.0) * uLowFog.y)) * max(vFog - fogNear, 0.0)));
  // (themes.ts fogSun: the haze toward a low sun glows; zero elsewhere)
  float sunward = max(dot(-v, fogSunDir), 0.0);
  gl_FragColor = vec4(mix(col, fogCol + fogSun * sunward * sunward * sunward * sunward, fog), 1.0);
}`;

const lin = (c: string) => new THREE.Color(c).convertSRGBToLinear();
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

/** Awnings (Mat.Canvas): per piece (triangles joined by shared corners) the wall's tangent (from the outward lean of
 * its top) and the wall's span (the awning stops 1 m short of each end), into aSpan / aCanv. */
function awningSpans(arena: Arena, span: Float32Array): Float32Array {
  const tris = drawnTris(arena);
  const out = new Float32Array(tris.length * 6);
  const idx = tris.flatMap((t, i) => (t.mat === Mat.Canvas && !t.hidden ? [i] : []));
  const parent = new Map(idx.map((i) => [i, i]));
  const find = (i: number): number => (parent.get(i) === i ? i : (parent.set(i, find(parent.get(i)!)), parent.get(i)!));
  const key = (p: { x: number; y: number; z: number }) =>
    `${Math.round(p.x * 100)},${Math.round(p.y * 100)},${Math.round(p.z * 100)}`;
  const seen = new Map<string, number>();
  for (const i of idx)
    for (const p of [tris[i].a, tris[i].b, tris[i].c]) {
      const k = key(p);
      const j = seen.get(k);
      if (j === undefined) seen.set(k, i);
      else parent.set(find(i), find(j));
    }
  const groups = new Map<number, number[]>();
  for (const i of idx) {
    const r = find(i);
    if (!groups.has(r)) groups.set(r, []);
    groups.get(r)!.push(i);
  }
  for (const g of groups.values()) {
    let ox = 0,
      oz = 0;
    for (const i of g) {
      const t = tris[i];
      const ux = t.b.x - t.a.x,
        uy = t.b.y - t.a.y,
        uz = t.b.z - t.a.z,
        vx = t.c.x - t.a.x,
        vy = t.c.y - t.a.y,
        vz = t.c.z - t.a.z;
      const nx = uy * vz - uz * vy,
        ny = uz * vx - ux * vz,
        nz = ux * vy - uy * vx;
      // area-weighted, upward faces only: the top's lean points away from the wall
      if (ny > 0.5 * Math.hypot(nx, ny, nz)) {
        ox += nx;
        oz += nz;
      }
    }
    const l = Math.hypot(ox, oz);
    if (l < 1e-6) continue;
    const tx = -oz / l,
      tz = ox / l;
    let lo = Infinity,
      hi = -Infinity;
    for (const i of g)
      for (const p of [tris[i].a, tris[i].b, tris[i].c]) {
        const u = p.x * tx + p.z * tz;
        lo = Math.min(lo, u);
        hi = Math.max(hi, u);
      }
    for (const i of g)
      for (let k = 0; k < 3; k++) {
        span.set([lo - 1, hi + 1], i * 6 + k * 2);
        out.set([tx, tz], i * 6 + k * 2);
      }
  }
  return out;
}

/** Per-vertex distances to the face's outer edges (edges no coplanar neighbour shares). */
function boundaryDistances(arena: Arena): Float32Array {
  const tris = drawnTris(arena);
  const out = new Float32Array(tris.length * 9);
  // corners and normals rounded to the centimetre / percent get a number each; an edge is (normal, corner, corner)
  // (the same grouping as keying on the rounded values' text, without building ~25 strings a triangle)
  const ids = new Map<number, number>();
  const id = (x: number, y: number, z: number) => {
    // (17 bits a coordinate in cm: one exact integer)
    if (Math.abs(x) > 650 || Math.abs(y) > 650 || Math.abs(z) > 650) throw new Error("arena too big for the edge keys");
    const k =
      ((Math.round(x * 100) + 65536) * 131072 + Math.round(y * 100) + 65536) * 131072 + Math.round(z * 100) + 65536;
    let v = ids.get(k);
    if (v === undefined) ids.set(k, (v = ids.size));
    return v;
  };
  const n3 = new THREE.Vector3(),
    m3 = new THREE.Vector3();
  const nids = new Map<number, Map<number, number>>();
  const edge: number[] = new Array(tris.length * 3);
  const count: number[] = [];
  for (let i = 0; i < tris.length; i++) {
    const t = tris[i];
    const n = n3
      .set(t.b.x - t.a.x, t.b.y - t.a.y, t.b.z - t.a.z)
      .cross(m3.set(t.c.x - t.a.x, t.c.y - t.a.y, t.c.z - t.a.z))
      .normalize();
    const nk = ((Math.round(n.x * 100) + 128) * 256 + Math.round(n.y * 100) + 128) * 256 + Math.round(n.z * 100) + 128;
    let byPair = nids.get(nk);
    if (!byPair) nids.set(nk, (byPair = new Map()));
    const v = [id(t.a.x, t.a.y, t.a.z), id(t.b.x, t.b.y, t.b.z), id(t.c.x, t.c.y, t.c.z)];
    for (let e = 0; e < 3; e++) {
      const p = v[(e + 1) % 3],
        q = v[(e + 2) % 3];
      // (corners < 2^26: exact in a double)
      const k = Math.min(p, q) * 67108864 + Math.max(p, q);
      let ei = byPair.get(k);
      if (ei === undefined) (byPair.set(k, (ei = count.length)), count.push(0));
      edge[i * 3 + e] = ei;
      count[ei]++;
    }
  }
  const P = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  for (let i = 0; i < tris.length; i++) {
    const t = tris[i];
    if (t.ns) {
      out.fill(1000, i * 9, i * 9 + 9);
      continue;
    }
    P[0].set(t.a.x, t.a.y, t.a.z);
    P[1].set(t.b.x, t.b.y, t.b.z);
    P[2].set(t.c.x, t.c.y, t.c.z);
    const area2 = P[1].clone().sub(P[0]).cross(P[2].clone().sub(P[0])).length();
    for (let e = 0; e < 3; e++) {
      // edge e is opposite vertex e
      const outer = count[edge[i * 3 + e]] === 1;
      const alt = area2 / Math.max(1e-6, P[(e + 1) % 3].distanceTo(P[(e + 2) % 3]));
      for (let k = 0; k < 3; k++) out[i * 9 + k * 3 + e] = outer ? (k === e ? alt : 0) : 1000;
    }
  }
  return out;
}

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
  for (const b of shopBays(arena)) {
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

export interface ArenaMesh {
  mesh: THREE.Mesh;
  update(time: number): void;
  loaded: Promise<void>;
  lightmap: Lightmap | null;
  /** Light that is neither baked nor a frame's event (Downtown's LED wall): added to `out` for a thing at p. */
  ambientAt?(p: { x: number; y: number; z: number }, out: THREE.Color): void;
  /** Dynamic lights for this frame: cars' headlights (pos, forward), pickups (pos, radius, colour), explosions. */
  lights(
    cars: { pos: THREE.Vector3; fwd: THREE.Vector3; on: boolean }[],
    picks: { pos: THREE.Vector3; r: number; color: THREE.Color }[],
    booms: { pos: THREE.Vector3; k: number }[],
  ): void;
}

export function buildArenaMesh(arena: Arena, th: Theme, gl?: THREE.WebGLRenderer): ArenaMesh {
  const tris = drawnTris(arena);
  const pos = new Float32Array(tris.length * 9);
  const nor = new Float32Array(tris.length * 9);
  const col = new Float32Array(tris.length * 9);
  const mat = new Float32Array(tris.length * 3);
  const edge = new Float32Array(tris.length * 9);
  const dir = new Float32Array(tris.length * 6);
  const tuv = new Float32Array(tris.length * 9);
  const tint = new Float32Array(tris.length * 9).fill(1);
  const tintOf = new Map<string, THREE.Color>();
  const albedo: Record<number, THREE.Color> = {
    [Mat.Floor]: lin(th.floor),
    [Mat.Wall]: lin(th.wall),
    [Mat.Ramp]: lin(th.deck),
    [Mat.Boost]: lin(th.stripeB),
    [Mat.Metal]: lin(th.metal),
    [Mat.Ice]: lin(th.ice),
    [Mat.Glow]: lin("#ffffff"),
    [Mat.Deck]: lin(th.deck),
    [Mat.Brick]: lin(th.brick),
  };
  const a = new THREE.Vector3(),
    b = new THREE.Vector3(),
    d = new THREE.Vector3(),
    n = new THREE.Vector3();
  tris.forEach((t, i) => {
    if (t.hidden) return;
    a.set(t.a.x, t.a.y, t.a.z);
    b.set(t.b.x, t.b.y, t.b.z);
    d.set(t.c.x, t.c.y, t.c.z);
    n.copy(b).sub(a).cross(d.clone().sub(a)).normalize();
    // wall feet below the ground (perimeter boxes start at -1) count from the ground; curved / bevelled pieces
    // count from the whole piece's foot
    const lo = t.span ? t.span[0] : Math.min(a.y, b.y, d.y),
      hi = t.span ? t.span[1] : Math.max(a.y, b.y, d.y);
    const minY = Math.max(lo, Math.min(0, hi)),
      maxY = hi;
    const c = albedo[t.mat] ?? albedo[Mat.Wall];
    const sx = t.dir ? t.dir[0] : -n.x,
      sz = t.dir ? t.dir[1] : -n.z;
    let boostMid: number | null = null;
    if (t.mat === Mat.Boost && t.dir && n.y > 0.5) {
      const dl = Math.hypot(sx, sz) || 1;
      const cross = [a, b, d].map((p) => (p.x * sz - p.z * sx) / dl);
      boostMid = (Math.min(...cross) + Math.max(...cross)) / 2;
    }
    [a, b, d].forEach((p, k) => {
      pos.set([p.x, p.y, p.z], i * 9 + k * 3);
      const sn = t.ns?.[k] ?? n;
      nor.set([sn.x, sn.y, sn.z], i * 9 + k * 3);
      col.set([c.r, c.g, c.b], i * 9 + k * 3);
      mat[i * 3 + k] = t.mat;
      edge.set([p.y - minY, maxY - p.y, p.y - lo], i * 9 + k * 3);
      dir.set([sx, sz], i * 6 + k * 2);
      if (t.tint) {
        let c = tintOf.get(t.tint);
        if (!c) tintOf.set(t.tint, (c = lin(t.tint)));
        tint.set([c.r, c.g, c.b], i * 9 + k * 3);
      }
      // (z: 2 = the arena's own model atlas, 3 = the shared props', + mark / 16)
      if (t.tex)
        tuv.set(
          [t.tex.uv[k * 2], t.tex.uv[k * 2 + 1], t.tex.name === "props" ? 3 + (t.tex.mark ?? 0) / 16 : 2],
          i * 9 + k * 3,
        );
      else if (t.lm) tuv.set([t.lm.uv[k * 2], t.lm.uv[k * 2 + 1], 1], i * 9 + k * 3);
      // (z 0.25: a boost strip's top; x = its centre line across the push, so the chevrons sit centred on the strip
      // wherever it stands in the world)
      else if (boostMid !== null) tuv.set([boostMid, 0, 0.25], i * 9 + k * 3);
    });
  });
  const layout = lightmapLayout(arena);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  geo.setAttribute("normal", new THREE.BufferAttribute(nor, 3));
  geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
  geo.setAttribute("aMat", new THREE.BufferAttribute(mat, 1));
  geo.setAttribute("aEdge", new THREE.BufferAttribute(edge, 3));
  geo.setAttribute("aDir", new THREE.BufferAttribute(dir, 2));
  geo.setAttribute("aLm", new THREE.BufferAttribute(layout.uv, 2));
  geo.setAttribute("aTuv", new THREE.BufferAttribute(tuv, 3));
  geo.setAttribute("aTint", new THREE.BufferAttribute(tint, 3));
  geo.setAttribute("aBnd", new THREE.BufferAttribute(boundaryDistances(arena), 3));
  const spans = sideSpans(arena);
  geo.setAttribute("aCanv", new THREE.BufferAttribute(awningSpans(arena, spans), 2));
  geo.setAttribute("aSpan", new THREE.BufferAttribute(spans, 2));
  const shopOff = new Float32Array(tris.length * 3);
  for (let i = 0; i < shopOff.length; i++)
    if (spans[i * 2 + 1] > spans[i * 2]) shopOff[i] = shopOffset(spans[i * 2], spans[i * 2 + 1], shops.shops.length);
  geo.setAttribute("aShop", new THREE.BufferAttribute(shopOff, 1));
  geo.computeBoundingSphere();
  const u = {
    ambient: { value: lin(th.hemiSky).multiplyScalar(th.ambient) },
    fill: { value: lin(th.fillColor).multiplyScalar(th.fill) },
    uWarmNeutral: { value: th.warmNeutral ?? 0 },
    neonA: { value: lin(th.neonA) },
    skyTop: { value: lin(th.skyTop) },
    skyHor: { value: lin(th.skyHorizon) },
    fogCol: { value: lin(th.fog) },
    fogDensity: { value: th.fogDensity },
    fogNear: { value: 8 },
    fogSun: { value: lin(th.fogSun?.color ?? "#000000") },
    fogSunDir: { value: new THREE.Vector3(...(th.fogSun?.dir ?? [1, 0, 0])).normalize() },
    time: { value: 0 },
    tAlb: { value: null as THREE.Texture | null },
    tNrm: { value: null as THREE.Texture | null },
    sAlb: { value: null as THREE.Texture | null },
    sNrm: { value: null as THREE.Texture | null },
    tLm: { value: null as THREE.Texture | null },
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
    uBaseH: { value: new Array(16).fill(0) },
    uScale: { value: new Array(28).fill(4) },
    uGlow: { value: new Array(28).fill(0) },
    uTint: { value: Array.from({ length: 28 }, () => new THREE.Vector3(1, 1, 1)) },
    uVary: { value: new Array(28).fill(0.3) },
    uBomb: { value: new Array(28).fill(0) },
    uZoneR: { value: Array.from({ length: 24 }, () => new THREE.Vector4()) },
    uZoneP: { value: Array.from({ length: 24 }, () => new THREE.Vector4()) },
    uZoneN: { value: 0 },
    uBlend: { value: Array.from({ length: 28 }, () => new THREE.Vector4(-1, 0, -1, 0)) },
    uPave: { value: Array.from({ length: 28 }, () => new THREE.Vector4(1, 1, 0, 0.02)) },
    uVar: { value: new Array(28).fill(0) },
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
    uLowFog: { value: new THREE.Vector2(0, 0) },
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
    uCar: { value: [0, 1, 2, 3].map(() => new THREE.Vector4()) },
    uCarF: { value: [0, 1, 2, 3].map(() => new THREE.Vector3()) },
    uHead: { value: lin(th.headlights).multiplyScalar(th.headlightPower) },
    uPick: { value: Array.from({ length: MAX_PICKS }, () => new THREE.Vector4()) },
    uPickC: { value: Array.from({ length: MAX_PICKS }, () => new THREE.Vector3()) },
    uBoom: { value: [0, 1, 2, 3].map(() => new THREE.Vector4()) },
    uShowP: {
      value: [0, 1].map(
        (i) => new THREE.Vector4(...(th.show?.pos[i] ?? [0, 0, 0]), th.show?.pos[i] ? th.show.ref ** 2 : 0),
      ),
    },
    uShowC: { value: [0, 1].map(() => new THREE.Vector3()) },
  };
  if (th.corePulse) u.uCoreP.value.set(th.corePulse.r0, th.corePulse.r1, th.corePulse.amp, th.corePulse.rate);
  if (th.lowFog) u.uLowFog.value.set(th.lowFog.k, 1 / th.lowFog.h);
  if (th.beacons && !LITE_PROPS()) {
    const k = th.beacons;
    const c = lin(k.color).multiplyScalar(k.power);
    u.uSweep.value.set(k.r, k.y, k.n, k.rate);
    u.uSweepC.value.set(c.r, c.g, c.b, k.reach);
    u.uSweepO.value.set((k.off * Math.PI) / 180, 0);
  }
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
          if (sh.pos[i]) c.fromArray(showColor(sh, i, time, showTmp)).multiplyScalar(sh.power);
        });
    },
    loaded: Promise.resolve(),
    lightmap: null,
    lights(cars, picks, booms) {
      cars.forEach((c, i) => {
        if (i > 3) return;
        u.uCar.value[i].set(c.pos.x, c.pos.y, c.pos.z, c.on ? 1 : 0);
        u.uCarF.value[i].copy(c.fwd);
      });
      for (let i = cars.length; i < 4; i++) u.uCar.value[i].w = 0;
      for (let i = 0; i < MAX_PICKS; i++) {
        const p = picks[i];
        if (p) {
          u.uPick.value[i].set(p.pos.x, p.pos.y, p.pos.z, p.r);
          u.uPickC.value[i].set(p.color.r, p.color.g, p.color.b);
        } else u.uPick.value[i].w = 0;
      }
      for (let i = 0; i < 4; i++) {
        const bm = booms[i];
        if (bm) u.uBoom.value[i].set(bm.pos.x, bm.pos.y, bm.pos.z, bm.k);
        else u.uBoom.value[i].w = 0;
      }
    },
  };
  if (gl && hasTextures(name)) {
    const t = texTable(name);
    u.uLayer.value = t.layer;
    u.uBaseH.value = t.baseH;
    u.uScale.value = t.scale;
    u.uGlow.value = t.glow;
    u.uTint.value = t.tint;
    u.uVary.value = t.vary;
    // (phones: the stochastic layers fall back to the two-sample blend)
    u.uBomb.value = LITE_PROPS() ? t.bomb.map((b, i) => (b === 3 ? (t.pave[i].y > 0.5 ? 1 : 2) : b)) : t.bomb;
    u.uPave.value = t.pave;
    u.uBlend.value = t.blend;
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
        const fl = 0.92 + 0.08 * Math.sin(time * 2.3);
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
  const lmLoad = loadLightmap(arena, layout).then((lm) => {
    am.lightmap = lm;
    if (!lm) return;
    u.tLm.value = lm.tex;
    u.lmOn.value = 1;
    u.lmRange.value = lm.range;
    u.lmExp.value = lm.exposure;
  });
  // a generated model's albedo (one per arena: the first Prim "mesh" drawn)
  // (and the shared props' atlas beside it, when the arena draws any of them)
  const model = tris.find((t) => t.tex && !t.hidden && t.tex.name !== "props")?.tex?.name;
  const propsLoad = !tris.some((t) => t.tex?.name === "props" && !t.hidden)
    ? Promise.resolve()
    : new THREE.TextureLoader()
        .loadAsync(`models/arena/${LITE_PROPS() ? "props_lo" : "props"}.webp`)
        .then((tx) => {
          tx.colorSpace = THREE.SRGBColorSpace;
          tx.flipY = false;
          tx.anisotropy = 4;
          tx.needsUpdate = true;
          u.tProps.value = tx;
          u.propsOn.value = 1;
        })
        .catch(() => undefined);
  const modelLoad = !model
    ? Promise.resolve()
    : new THREE.TextureLoader()
        .loadAsync(`models/arena/${model}.webp`)
        .then((tx) => {
          tx.colorSpace = THREE.SRGBColorSpace;
          tx.flipY = false;
          tx.anisotropy = 4;
          tx.needsUpdate = true;
          u.tModel.value = tx;
          u.modelOn.value = 1;
        })
        .catch(() => undefined);
  am.loaded = Promise.all([loaded, lmLoad, modelLoad, propsLoad]).then(() => undefined);
  const material = new THREE.ShaderMaterial({
    vertexShader: vert,
    fragmentShader: frag,
    uniforms: u,
    vertexColors: true,
  });
  const mesh = new THREE.Mesh(geo, material);
  mesh.matrixAutoUpdate = false;
  am.mesh = mesh;
  return am;
}
