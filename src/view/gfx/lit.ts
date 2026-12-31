// The light on what moves (docs/handoff/gfx-scene.md): three.js's own lit materials (car paint, wheels, wings, weapons,
// rounds, wreck pieces, pickups) take the arena's key light with its shadows in place of the theme's stand-in sun, the
// moment's lights (other cars' headlights, explosions, pickup glows) as real directions, and the screen's occlusion on
// what is not direct light.
import * as THREE from "three";
import { SCREEN_GLSL, SCREEN_U } from "./screen.ts";
import { GFX } from "./settings.ts";
import { SHADOW_U, shadowGlsl } from "./shadows.ts";

/** Until there is an arena: no light anywhere. */
const DARK = new THREE.DataTexture(new Uint32Array(1), 1, 1, THREE.RedIntegerFormat, THREE.UnsignedIntType);
DARK.internalFormat = "R32UI";
DARK.needsUpdate = true;
DARK.userData.cached = true;

/** The arena shader's moving lights (src/view/arenaView.ts sets the values). */
export const MOMENT_U = {
  uCar: { value: [0, 1, 2, 3].map(() => new THREE.Vector4()) },
  /** w: half the way from one lamp to the other. */
  uCarF: { value: [0, 1, 2, 3].map(() => new THREE.Vector4()) },
  /** Each car's headlights beside the arena's colour for them. */
  uCarC: { value: [0, 1, 2, 3].map(() => new THREE.Color(1, 1, 1)) },
  uHead: { value: new THREE.Color() },
  uPick: { value: Array.from({ length: 8 }, () => new THREE.Vector4()) },
  uPickC: { value: Array.from({ length: 8 }, () => new THREE.Vector3()) },
  uBoom: { value: [0, 1, 2, 3].map(() => new THREE.Vector4()) },
  /** Per blast: the floor under it and the ceiling over it, for the shader without shadow maps (it fades past them). */
  uBoomY: { value: [0, 1, 2, 3].map(() => new THREE.Vector2(-1e4, 1e4)) },
  /** The arena bake's exposure; the most a key may put on paint (level). */
  uLitK: { value: new THREE.Vector2(1, 2.4) },
  /** Which of those lights reach where (src/view/lightGrid.ts). */
  tLights: { value: DARK as THREE.Texture },
  uLightMap: { value: new THREE.Vector4() },
};

const HEAD = /* glsl */ `
uniform vec4 uCar[4]; uniform vec4 uCarF[4]; uniform vec3 uCarC[4]; uniform vec3 uHead; uniform vec4 uPick[8]; uniform vec3 uPickC[8];
uniform vec4 uBoom[4]; uniform vec2 uLitK;
uniform highp usampler2D tLights; uniform vec4 uLightMap;
vec3 litKey(int k, vec3 p, out vec3 L) {
  vec3 e = keyAt(k, p, L) * uLitK.x;
  float l = dot(e, vec3(0.3, 0.5, 0.2));
  // (paint is not to burn out where the floor, struck flat, does not)
  return l > 0.002 ? e * min(1.0, uLitK.y / l) : vec3(0.0);
}
vec3 litHead(int i, vec3 L) {
  vec4 h = uCar[i];
  float r = length(L), ca = dot(-L, uCarF[i].xyz) / max(r, 0.01);
  if (h.w <= 0.0 || ca <= 0.7) return vec3(0.0);
  return h.w * uCarC[i] * min(uHead * (smoothstep(0.7, 0.97, ca) / (1.0 + r * r * 0.0035) * smoothstep(60.0, 20.0, r) * smoothstep(0.0, 3.0, r) * 0.05), vec3(1.6));
}
vec3 litBoom(int i, vec3 L) {
  vec4 b = uBoom[i];
  float r = length(L);
  return b.w > 0.0 ? vec3(1.0, 0.55, 0.22) * min(b.w * 0.9 / (1.0 + r * r * 0.02) * smoothstep(40.0, 4.0, r), 3.0) : vec3(0.0);
}
// What the shadow maps say at p, before the material is worked out (they are the shader's fullest moment: arenaView.ts).
// on: the lights that reach, a bit each (2 keys, 4 blasts, 4 cars' headlights, 8 pickups); key: how much of each key;
// vis: of each blast and each car's headlights, 8 bits each
void litSee(vec3 p, vec3 n, out int on, out vec2 key, out uvec2 vis) {
  on = 0; key = vec2(0.0); vis = uvec2(4294967295u);
  // (past the arena's edge nothing is known of the cars' shadows: all of them looked at)
  ivec2 at = ivec2(floor((p.xz - uLightMap.xy) * uLightMap.zw)), end = textureSize(tLights, 0) - 1, cell = clamp(at, ivec2(0), end);
  int reach = int(texelFetch(tLights, cell, 0).r), cars = cell == at ? reach >> 24 & 15 : 15;
  for (int k = 0; k < uKeyN; k++) {
    vec3 L, e = litKey(k, p, L);
    if (dot(n, L) <= 0.0 || e.r + e.g + e.b <= 0.0) continue;
    key[k] = keyVis(k, p, n, L, cars);
    if (key[k] > 0.0) on |= 1 << k;
  }
  if ((reach & 65535) == 0) return;
  on |= (reach >> 12 & 15) << 2 | (reach & 15) << 6 | (reach >> 4 & 255) << 10;
  for (int i = 0; i < min(4, uTaps[0] + 4); i++) {
    if ((on & 4 << i) != 0) {
      vec3 d = p - uBoom[i].xyz;
      if (litBoom(i, d).r > 0.002) vis.x ^= uint((1.0 - blastVis(i, n, d)) * 255.0 + 0.5) << (8 * i);
    }
    if ((on & 64 << i) != 0) {
      vec3 d = p - uCar[i].xyz, c = litHead(i, -d);
      if (c.r + c.g + c.b > 0.0) vis.y ^= uint((1.0 - headVis(i, p, n, d)) * 255.0 + 0.5) << (8 * i);
      else on &= ~(64 << i);
    }
  }
}`;

const SEE = /* glsl */ `
vec3 litP = cameraPosition - vViewPosition * mat3(viewMatrix), litN = normalize(normal * mat3(viewMatrix));
int litOn; vec2 litKeys; uvec2 litVis;
litSee(litP, litN, litOn, litKeys, litVis);
#include <emissivemap_fragment>`;

// (three.js's sun is one more light of the loop below, where no key of the arena's takes its place; and a car is never drawn
// by a camera without perspective)
const BEGIN = THREE.ShaderChunk.lights_fragment_begin
  .replace(
    /(getDirectionalLightInfo[^]*?)RE_Direct\( directLight[^;]*;/,
    "$1litSun = directLight.color; litSunL = directLight.direction;",
  )
  .replace(
    /(getPointLightInfo[^]*?)(RE_Direct\( directLight[^;]*;)/,
    "$1\n#if NUM_POINT_LIGHTS == 1\n// (the point light: below)\n#else\n$2\n#endif\n",
  )
  .replace("( isOrthographic ) ? vec3( 0, 0, 1 ) :", "");
if (!BEGIN.includes("litSunL") || !BEGIN.includes("the point light: below") || BEGIN.includes("isOrthographic"))
  throw new Error("three.js changed lights_fragment_begin: src/view/gfx/lit.ts");

/** Every light that moves or has a shadow, through one call of the material's lighting: written out once for each kind
 * it made a car's shader the dearest to compile of all. */
const LIGHTS = /* glsl */ `
vec3 litSun = vec3(0.0), litSunL = vec3(0.0);
${BEGIN}
#if defined( RE_Direct )
if (uKeyN == 0) litOn |= 1 << 18;
if (litOn != 0) {
  #ifdef STANDARD
  // (three.js's RE_Direct_Physical, term for term, with what its lobes share worked out once. The material waits in half
  // floats, two to a register, and the sums are in 16 bits on cards that have them: held through every light, they were what
  // the shader's registers went to)
  uvec4 held = uvec4(packHalf2x16(material.diffuseColor.rg), packHalf2x16(vec2(material.diffuseColor.b, 1.0 - material.metalness)),
    packHalf2x16(material.specularColorBlended.rg), packHalf2x16(vec2(material.specularColorBlended.b, 1.0 / (material.dfg.x + material.dfg.y) - 1.0)));
  float mF90 = material.specularF90;
  mediump vec3 sumD = vec3(0.0), sumS = vec3(0.0);
  float aBase = pow2(material.roughness), nv = saturate(dot(geometryNormal, geometryViewDir));
  #ifdef USE_CLEARCOAT
  mediump vec3 sumC = vec3(0.0);
  float aCoat = pow2(material.clearcoatRoughness), nvCoat = saturate(dot(geometryClearcoatNormal, geometryViewDir));
  #endif
  #else
  IncidentLight at;
  at.visible = true;
  #endif
  // (uTaps[0] is only there so that nobody unrolls this)
  for (int j = 0; j < min(19, uTaps[0] + 19); j++) {
    if ((litOn >> j & 1) == 0) continue;
    vec3 L = vec3(0.0), c = vec3(0.0);
    if (j < 2) c = litKey(j, litP, L) * litKeys[j];
    else if (j < 6) {
      L = uBoom[j - 2].xyz - litP;
      c = litBoom(j - 2, L) * (float(litVis.x >> (8 * j - 16) & 255u) / 255.0);
    } else if (j < 10) {
      L = uCar[j - 6].xyz - litP;
      c = litHead(j - 6, L) * (float(litVis.y >> (8 * j - 48) & 255u) / 255.0);
    } else if (j < 18) {
      vec4 q = uPick[j - 10];
      L = q.xyz - litP;
      float a = max(1.0 - length(L) / max(q.w, 0.001), 0.0);
      if (q.w > 0.0) c = uPickC[j - 10] * a * a;
    } else c = litSun;
    if (c.r + c.g + c.b <= 0.0) continue;
    if (j < 18) {
      c *= 3.14159265;
      L = mat3(viewMatrix) * (L / max(length(L), 0.01));
    } else L = litSunL;
    #ifdef STANDARD
    vec3 h = normalize(L + geometryViewDir);
    float vh = saturate(dot(geometryViewDir, h)), fr = exp2((-5.55473 * vh - 6.98316) * vh);
    #ifdef USE_CLEARCOAT
    float nlCoat = saturate(dot(geometryClearcoatNormal, L));
    float coat = nlCoat * V_GGX_SmithCorrelated(aCoat, nlCoat, nvCoat) * D_GGX(aCoat, saturate(dot(geometryClearcoatNormal, h)));
    sumC += min(c * (coat * (0.04 * (1.0 - fr) + fr)), vec3(3e4));
    #endif
    vec4 m0 = vec4(unpackHalf2x16(held.x), unpackHalf2x16(held.y)), m1 = vec4(unpackHalf2x16(held.z), unpackHalf2x16(held.w));
    float nl = saturate(dot(geometryNormal, L));
    float base = nl * V_GGX_SmithCorrelated(aBase, nl, nv) * D_GGX(aBase, saturate(dot(geometryNormal, h)));
    sumS += min(c * base * (m1.rgb * (1.0 - fr) + mF90 * fr) * (1.0 + m1.rgb * m1.a), vec3(3e4));
    sumD += c * (nl * RECIPROCAL_PI * m0.a) * m0.rgb * (1.0 - (material.specularColor * (1.0 - fr) + mF90 * fr));
    #else
    at.color = c;
    at.direction = L;
    RE_Direct( at, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
    #endif
  }
  #ifdef STANDARD
  material.diffuseColor = vec3(unpackHalf2x16(held.x), unpackHalf2x16(held.y).x);
  material.diffuseContribution = material.diffuseColor * unpackHalf2x16(held.y).y;
  material.specularColorBlended = vec3(unpackHalf2x16(held.z), unpackHalf2x16(held.w).x);
  reflectedLight.directDiffuse += sumD; reflectedLight.directSpecular += sumS;
  #ifdef USE_CLEARCOAT
  clearcoatSpecularDirect += sumC;
  #endif
  #endif
}
#if NUM_POINT_LIGHTS == 1
// The lift's lamp (HIRISE), three.js's own point light, for the few cars it reaches
// (after the others: worked out before them it held the whole material, two waves a SIMD instead of three)
getPointLightInfo(pointLights[0], geometryPosition, directLight);
if (directLight.color.r + directLight.color.g + directLight.color.b > 0.0)
  RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
#endif
#endif`;

const OCCLUDE = /* glsl */ `#include <aomap_fragment>
{ float o = occlusion(vViewPosition.z); reflectedLight.indirectDiffuse *= o; reflectedLight.indirectSpecular *= 0.35 + 0.65 * o; }`;

const known = new Set<THREE.Material>();

/** Makes a lit material take the passes that are on; nothing for any other kind. */
export function litBy(m: THREE.Material): void {
  if (known.has(m) || m.transparent) return;
  if (
    !(m instanceof THREE.MeshPhongMaterial || m instanceof THREE.MeshLambertMaterial) &&
    !(m instanceof THREE.MeshStandardMaterial)
  )
    return;
  known.add(m);
  // (some are shared by every match: freed with one, drawn again in the next, and patched once)
  if (m.userData.lit) return;
  m.userData.lit = true;
  const own = m.onBeforeCompile,
    ownKey = m.customProgramCacheKey,
    // (three.js's own key is the text of onBeforeCompile, which is about to be this one's)
    fixed = ownKey === THREE.Material.prototype.customProgramCacheKey ? ownKey.call(m) : null;
  let plain = false;
  m.userData.degrade = () => {
    if (plain || !GFX.shadows) return false;
    plain = m.needsUpdate = true;
    return true;
  };
  m.onBeforeCompile = (sh, gl) => {
    own.call(m, sh, gl);
    if (!GFX.shadows || plain) return;
    Object.assign(sh.uniforms, SHADOW_U, SCREEN_U, MOMENT_U);
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", `#include <common>\n${shadowGlsl(1)}\n${SCREEN_GLSL}\n${HEAD}`)
      .replace("vec4 diffuseColor = vec4(", "mediump vec4 diffuseColor = vec4(")
      .replace("vec3 totalEmissiveRadiance =", "mediump vec3 totalEmissiveRadiance =")
      .replace("#include <emissivemap_fragment>", SEE)
      .replace("#include <lights_fragment_begin>", LIGHTS)
      .replace("#include <aomap_fragment>", OCCLUDE);
  };
  m.customProgramCacheKey = () => `${fixed ?? ownKey.call(m)}|${plain ? 0 : GFX.shadows}`;
  m.needsUpdate = true;
  m.addEventListener("dispose", () => known.delete(m));
}

export function litTree(o: THREE.Object3D): void {
  o.traverse((c) => {
    const m = (c as THREE.Mesh).material;
    if (m) for (const x of Array.isArray(m) ? m : [m]) litBy(x);
  });
}

/** The switches changed: every such shader again. */
export function relit(): void {
  for (const m of known) m.needsUpdate = true;
}
