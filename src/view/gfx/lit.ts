// The light on what moves (docs/handoff/gfx-scene.md): three.js's own lit materials (car paint, wheels, wings, weapons,
// rounds, wreck pieces, pickups) take the arena's key light with its shadows in place of the theme's stand-in sun, the
// moment's lights (other cars' headlights, explosions, pickup glows) as real directions, and the screen's occlusion on
// what is not direct light.
import * as THREE from "three";
import { SCREEN_GLSL, SCREEN_U } from "./screen.ts";
import { GFX } from "./settings.ts";
import { SHADOW_U, shadowGlsl } from "./shadows.ts";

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
};

const HEAD = /* glsl */ `
uniform vec4 uCar[4]; uniform vec4 uCarF[4]; uniform vec3 uCarC[4]; uniform vec3 uHead; uniform vec4 uPick[8]; uniform vec3 uPickC[8];
uniform vec4 uBoom[4]; uniform vec2 uLitK;
vec3 litKey(int k, vec3 p, vec3 n, out vec3 L) {
  vec3 e = keyAt(k, p, L) * uLitK.x;
  float l = dot(e, vec3(0.3, 0.5, 0.2));
  // (paint is not to burn out where the floor, struck flat, does not)
  e *= min(1.0, uLitK.y / max(l, 1e-4));
  return dot(n, L) > 0.0 && l > 0.002 ? e * keyVis(k, p, n, L) * 3.14159265 : vec3(0.0);
}`;

const BEGIN = THREE.ShaderChunk.lights_fragment_begin.replace(
  "getDirectionalLightInfo( directionalLight, directLight );",
  `getDirectionalLightInfo( directionalLight, directLight );
		if (uKeyN > 0) directLight.color = vec3(0.0); // (the arena's own key instead, below)`,
);
if (!BEGIN.includes("uKeyN")) throw new Error("three.js changed lights_fragment_begin: src/view/gfx/lit.ts");

/** Every light that moves or has a shadow, through one call of the material's lighting: written out once for each kind
 * it made a car's shader the dearest to compile of all. */
const LIGHTS = /* glsl */ `
vec3 litP = cameraPosition - vViewPosition * mat3(viewMatrix), litN = normalize(normal * mat3(viewMatrix));
${BEGIN}
#if defined( RE_Direct )
{
  IncidentLight at;
  at.visible = true;
  // 2 keys, 4 blasts, 4 cars' headlights, 8 pickups (uTaps[0] is only there so that nobody unrolls this)
  for (int j = 0; j < min(18, uTaps[0] + 18); j++) {
    vec3 L = vec3(0.0), c = vec3(0.0);
    if (j < 2) {
      if (j < uKeyN) c = litKey(j, litP, litN, L);
    } else if (j < 6) {
      vec4 b = uBoom[j - 2];
      if (b.w > 0.0) {
        L = b.xyz - litP;
        float r = length(L);
        c = vec3(1.0, 0.55, 0.22) * min(b.w * 0.9 / (1.0 + r * r * 0.02) * smoothstep(40.0, 4.0, r), 3.0);
        if (c.r > 0.002) c *= blastVis(j - 2, litN, -L);
      }
    } else if (j < 10) {
      vec4 h = uCar[j - 6];
      L = h.xyz - litP;
      float r = length(L), ca = dot(-L, uCarF[j - 6].xyz) / max(r, 0.01);
      if (h.w > 0.0 && ca > 0.7)
        c = h.w * uCarC[j - 6] * min(uHead * (smoothstep(0.7, 0.97, ca) / (1.0 + r * r * 0.0035) * smoothstep(60.0, 20.0, r) * smoothstep(0.0, 3.0, r) * 0.05), vec3(1.6)) * headVis(j - 6, litP, litN, -L);
    } else {
      vec4 q = uPick[j - 10];
      L = q.xyz - litP;
      float a = max(1.0 - length(L) / max(q.w, 0.001), 0.0);
      if (q.w > 0.0) c = uPickC[j - 10] * a * a;
    }
    if (c.r + c.g + c.b <= 0.0) continue;
    at.color = j < 2 ? c : c * 3.14159265;
    at.direction = mat3(viewMatrix) * (L / max(length(L), 0.01));
    RE_Direct( at, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
  }
}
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
    key = m.customProgramCacheKey.call(m);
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
      .replace("#include <lights_fragment_begin>", LIGHTS)
      .replace("#include <aomap_fragment>", OCCLUDE);
  };
  m.customProgramCacheKey = () => `${key}|${plain ? 0 : GFX.shadows}`;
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
