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
  uCarF: { value: [0, 1, 2, 3].map(() => new THREE.Vector3()) },
  uHead: { value: new THREE.Color() },
  uPick: { value: Array.from({ length: 8 }, () => new THREE.Vector4()) },
  uPickC: { value: Array.from({ length: 8 }, () => new THREE.Vector3()) },
  uBoom: { value: [0, 1, 2, 3].map(() => new THREE.Vector4()) },
  /** Per blast: the lowest and highest it reaches (floors between decks stop it). */
  uBoomY: { value: [0, 1, 2, 3].map(() => new THREE.Vector2(-1e4, 1e4)) },
  /** The arena bake's exposure; the most a key may put on paint (level). */
  uLitK: { value: new THREE.Vector2(1, 2.4) },
};

const HEAD = /* glsl */ `
uniform vec4 uCar[4]; uniform vec3 uCarF[4]; uniform vec3 uHead; uniform vec4 uPick[8]; uniform vec3 uPickC[8];
uniform vec4 uBoom[4]; uniform vec2 uBoomY[4]; uniform vec2 uLitK;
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
		if (uKeyN > 0) {
			vec3 L;
			directLight.color = litKey(0, litP, litN, L);
			directLight.direction = mat3(viewMatrix) * L;
		}`,
);
if (!BEGIN.includes("litKey")) throw new Error("three.js changed lights_fragment_begin: src/view/gfx/lit.ts");

const LIGHTS = /* glsl */ `
vec3 litP = cameraPosition - vViewPosition * mat3(viewMatrix), litN = normalize(normal * mat3(viewMatrix));
${BEGIN}
#if defined( RE_Direct )
{
  IncidentLight at;
  at.visible = true;
  if (uKeyN > 1) {
    vec3 L;
    at.color = litKey(1, litP, litN, L);
    at.direction = mat3(viewMatrix) * L;
    RE_Direct( at, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
  }
  // (only the light's direct part: these are bright and near, and every one of them moves)
  for (int i = 0; i < 4; i++) {
    if (uBoom[i].w > 0.0 && litP.y > uBoomY[i].x && litP.y < uBoomY[i].y) {
      vec3 d = uBoom[i].xyz - litP;
      float r = length(d);
      at.color = vec3(1.0, 0.55, 0.22) * min(uBoom[i].w * 0.9 / (1.0 + r * r * 0.02) * smoothstep(40.0, 4.0, r), 3.0) * 3.14159265;
      at.direction = mat3(viewMatrix) * (d / max(r, 0.01));
      if (r < 40.0) RE_Direct( at, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
    }
    if (uCar[i].w > 0.0) {
      vec3 d = litP - uCar[i].xyz;
      float r = length(d);
      vec3 u = d / max(r, 0.01);
      float ca = dot(u, uCarF[i]);
      if (ca > 0.7 && r < 60.0) {
        float a = smoothstep(0.7, 0.97, ca) / (1.0 + r * r * 0.0035) * smoothstep(60.0, 20.0, r) * smoothstep(0.0, 3.0, r);
        at.color = min(uHead * a * 0.05, vec3(1.6)) * 3.14159265;
        at.direction = mat3(viewMatrix) * -u;
        RE_Direct( at, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
      }
    }
  }
  for (int i = 0; i < 8; i++) {
    vec3 d = uPick[i].xyz - litP;
    float r = length(d);
    if (r >= uPick[i].w) continue;
    float a = 1.0 - r / uPick[i].w;
    at.color = uPickC[i] * a * a * 3.14159265;
    at.direction = mat3(viewMatrix) * (d / max(r, 0.01));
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
  m.onBeforeCompile = (sh, gl) => {
    own.call(m, sh, gl);
    if (!GFX.shadows) return;
    Object.assign(sh.uniforms, SHADOW_U, SCREEN_U, MOMENT_U);
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", `#include <common>\n${shadowGlsl(GFX.shadows)}\n${SCREEN_GLSL}\n${HEAD}`)
      .replace("#include <lights_fragment_begin>", LIGHTS)
      .replace("#include <aomap_fragment>", OCCLUDE);
  };
  m.customProgramCacheKey = () => `${key}|${GFX.shadows}`;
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
