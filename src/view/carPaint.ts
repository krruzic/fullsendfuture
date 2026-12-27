// Car paint (docs/decisions.md "Car look"): the body material and the environments it reflects. A physical
// material with a clear coat over the zone paint (solid paints: a glossy base under a mirror coat; metallic paints:
// a metal base with flake under the coat), the livery decal in the base colour, the body texture's baked shade
// normalised so a white car is white, the car's baked local light and the arena's rim light on top (in game), and
// the reflections from an environment: a studio of softboxes and strips for the menus' stage, a cheap per-arena one
// from the theme (sky, the arena's light colours as strips and lamps) in game. tools/carlook.ts measures the result.
import * as THREE from "three";
import { carMask } from "./carMask.ts";
import { capsOf } from "./caps.ts";
import type { Theme } from "./themes.ts";

/** Palette colours painted as metallics (flake, metal base). */
export const METALLIC = new Set(["silver", "gunmetal"]);

/** The body texture's paint shade on a lit panel (linear; ~p85 over the 13 bodies): normalised to 1. */
const SHADE_REF = 0.22;

/** In-game paint look, shared by every game body (the theme sets it); menu stages give their bodies their own. */
export const GAME_LOOK = {
  /** Paint saturation before the grade (cancels the arena grade's desaturation on the paint only). */
  uPaintSat: { value: 1 },
  /** Environment as diffuse fill (0: the arena's hemi + baked local light do the diffuse). */
  uEnvDiff: { value: 0 },
  /** Environment reflections follow the baked light where the car is (1) or not (0). */
  uEnvLocal: { value: 1 },
  /** Rim (fresnel edge) exponent: higher = a thinner edge. */
  uRimPow: { value: 4 },
};
let gameEnv: THREE.Texture | null = null;

type U = Record<string, THREE.IUniform>;

/** The reflections, as bright as the car's place is. */
const ENV_LIGHT = `#include <lights_fragment_maps>
        #if defined( USE_ENVMAP ) && defined( RE_IndirectSpecular )
          float envK = mix(1.0, clamp(0.45 + 1.4 * max(uLocal.r, max(uLocal.g, uLocal.b)), 0.45, 1.4), uEnvLocal);
          radiance *= envK;
          #ifdef USE_CLEARCOAT
            clearcoatRadiance *= envK;
          #endif
        #endif
        #if defined( USE_ENVMAP ) && defined( RE_IndirectDiffuse )
          iblIrradiance *= uEnvDiff;
        #endif`;
/** The baked light where the car is, from where it comes. */
const LOCAL_LIGHT = `#include <lights_fragment_end>
        {
          // the baked light where the car is, from where it comes: form on the body, and the lamp in the clear coat
          vec3 wn = inverseTransformDirection(normal, viewMatrix);
          float up = max(uToward.y, 0.3);
          float lit = max(dot(wn, uToward), 0.0) / up;
          reflectedLight.indirectDiffuse += material.diffuseColor * uLocal * (0.34 + 0.16 * wn.y + 0.62 * min(lit, 1.9));
          vec3 hv = normalize(uToward + inverseTransformDirection(geometryViewDir, viewMatrix));
          float nh = max(dot(wn, hv), 0.0);
          reflectedLight.directSpecular += uLocal / up * (pow(nh, 220.0) * 2.4 + pow(nh, 24.0) * 0.1) * (1.0 - uBurn);
        }`;

/** The body material: `u` holds the paint uniforms made by makeBody (src/view/carModels.ts). */
export function bodyMaterial(map: THREE.Texture, u: U): THREE.MeshPhysicalMaterial {
  for (const [k, v] of Object.entries(GAME_LOOK)) u[k] ??= v;
  const m = new THREE.MeshPhysicalMaterial({
    map,
    roughness: 0.45,
    metalness: 0,
    clearcoat: 1,
    clearcoatRoughness: 0.06,
    envMap: gameEnv,
    envMapIntensity: 1,
  });
  m.onBeforeCompile = (sh, gl) => {
    carMask(sh, gl);
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vLP;\nvarying vec3 vLN;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvLP = position;\nvLN = normal;");
    sh.fragmentShader = sh.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        varying vec3 vLP;
        varying vec3 vLN;
        uniform sampler2D uMask, uLiv;
        uniform vec3 uZ1, uZ2, uZ3, uLivCol, uLivInk, uLivKeep, uBoxMin, uBoxMax, uLocal, uRim, uMetal, uToward;
        uniform vec2 uLivAt[5], uLivSize;
        uniform vec3 uLivMore;
        uniform float uLivOn, uBurn, uDbg, uPaintSat, uEnvDiff, uEnvLocal, uRimPow, uLivLit;
        float flakeHash(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }`,
      )
      .replace(
        "#include <map_fragment>",
        `#include <map_fragment>
        vec3 zm = texture2D(uMask, vMapUv).rgb;
        float paintW = min(1.0, zm.r + zm.g + zm.b);
        vec3 zw = zm / max(1e-3, zm.r + zm.g + zm.b);
        vec3 paint = zw.r * uZ1 + zw.g * uZ2 + zw.b * uZ3;
        // (the models' texture keeps traces of its green mock-up at some arches: under a special they are paint)
        if (uLivOn > 1.5) paintW = max(paintW, smoothstep(0.015, 0.06, diffuseColor.g - max(diffuseColor.r, diffuseColor.b)));
        // (and of its purple on the Apex's side pods)
        if (uLivOn > 1.5) paintW = max(paintW, smoothstep(0.008, 0.03, min(diffuseColor.r, diffuseColor.b) - diffuseColor.g));
        float metW = dot(zw, uMetal);
        float livA = 0.0;
        float livLit = 0.0;
        if (uLivOn > 0.5) {
          // the sheet of square-on views (src/view/liveries.ts): the one this surface faces
          vec3 n = normalize(vLN);
          vec3 lo = vLP - uBoxMin, hi = uBoxMax - vLP;
          vec2 q;
          vec2 at;
          if (n.y > 0.62 || (abs(vLP.x) < uLivMore.z && abs(n.x) >= abs(n.z))) { q = vec2(lo.z, hi.x); at = uLivAt[2]; }
          else if (abs(n.x) * 1.15 >= abs(n.z)) {
            if (n.x > 0.0) { q = vec2(hi.z, hi.y); at = uLivAt[0]; } else { q = vec2(lo.z, hi.y); at = uLivAt[1]; }
          } else if (n.z > 0.0 || (uLivOn > 1.5 && vLP.z > 1.0)) { q = vec2(lo.x, hi.y); at = uLivAt[3]; } // (a front bumper's back is no tail)
          else { q = vec2(hi.x, hi.y); at = uLivAt[4]; }
          // (mips from the surface's own size in metres: a jump between views is no edge)
          float mpp = max(length(dFdx(vLP)), length(dFdy(vLP)));
          vec4 lv = textureLod(uLiv, (at + q) / uLivSize, log2(max(1.0, mpp * float(textureSize(uLiv, 0).x) / uLivSize.x)) - 0.4);
          if (uLivOn > 1.5) {
            paint = lv.rgb;
            livA = 1.0;
            metW = uLivMore.y;
            livLit = smoothstep(0.3, 0.6, max(lv.r, max(lv.g, lv.b)) - min(lv.r, min(lv.g, lv.b))) * uLivLit;
          } else {
          float keep = uLivKeep.x < 0.5 || (vLP.z < uLivKeep.y && vLP.y > uLivKeep.z) ? 1.0 : 0.0;
          paint = zw.r * uZ1 + zw.g * mix(uZ1, uZ2, keep) + zw.b * uZ3;
          lv.r *= zw.r + zw.g * (1.0 - keep);
          lv.gb *= max(uLivMore.x, 1.0 - zw.b);
          livA = lv.r + lv.g + lv.b;
          paint = paint * max(0.0, 1.0 - livA) + uLivCol * lv.r + vec3(0.87) * lv.g + uLivInk * lv.b;
          livA = clamp(livA, 0.0, 1.0);
          metW = dot(vec3(zw.r + zw.g * (1.0 - keep), zw.g * keep, zw.b), uMetal) * (1.0 - livA);
          }
        }
        paint = max(mix(vec3(dot(paint, vec3(0.2126, 0.7152, 0.0722))), paint, uPaintSat), 0.0);
        float shade = pow(clamp(diffuseColor.g / ${SHADE_REF.toFixed(3)}, 0.0, 1.0), 0.7);
        diffuseColor.rgb = mix(diffuseColor.rgb, paint * shade, paintW);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.05, 0.045, 0.04), uBurn);`,
      )
      .replace(
        "#include <roughnessmap_fragment>",
        `#include <roughnessmap_fragment>
        roughnessFactor = mix(mix(0.55, mix(0.42, 0.32, metW), paintW), 0.9, uBurn);`,
      )
      .replace(
        "#include <metalnessmap_fragment>",
        "#include <metalnessmap_fragment>\nmetalnessFactor = metW * paintW * 0.65 * (1.0 - uBurn);",
      )
      .replace(
        "#include <emissivemap_fragment>",
        "#include <emissivemap_fragment>\ntotalEmissiveRadiance += paint * livLit * paintW * (1.0 - uBurn);",
      )
      .replace(
        "#include <normal_fragment_maps>",
        `#include <normal_fragment_maps>
        {
          // metallic flake: a fine random tilt of the base normal (the coat stays smooth), faded out where the
          // cells get smaller than a pixel
          vec3 fp = vLP * 220.0;
          float fade = 1.0 - smoothstep(0.35, 1.0, length(fwidth(fp)));
          vec3 fl = vec3(flakeHash(floor(fp)), flakeHash(floor(fp) + 17.0), flakeHash(floor(fp) + 41.0)) - 0.5;
          normal = normalize(normal + fl * 0.32 * metW * paintW * fade);
        }`,
      )
      .replace(
        "#include <lights_physical_fragment>",
        `#include <lights_physical_fragment>
        material.clearcoat *= mix(0.3, 1.0, paintW) * (1.0 - uBurn);
        // (a special's black stays black: a full coat over it is all reflection)
        if (uLivOn > 1.5) material.clearcoat *= mix(0.12, 0.9, smoothstep(0.01, 0.16, dot(paint, vec3(0.3333))));
        // solid paint: the gloss is the coat's; the base under it is nearly matt (no broad sheen of every light)
        float baseSpec = mix(1.0, 0.2, paintW * (1.0 - metW));
        material.specularColorBlended *= baseSpec;
        material.specularF90 *= baseSpec;`,
      )
      .replace("#include <lights_fragment_maps>", ENV_LIGHT)
      .replace("#include <lights_fragment_end>", LOCAL_LIGHT)
      .replace(
        "#include <opaque_fragment>",
        `outgoingLight += uRim * pow(1.0 - saturate(dot(normal, normalize(vViewPosition))), uRimPow) * (1.0 - uBurn);
        #include <opaque_fragment>`,
      )
      .replace(
        "#include <fog_fragment>",
        `#include <fog_fragment>
        if (uDbg > 2.5) gl_FragColor = vec4(uDbg > 3.5 ? vec3(metW, paintW, livA) : diffuseColor.rgb * 4.0, 1.0);
        else if (uDbg > 0.5) {
          vec3 code = paintW < 0.5 ? vec3(-1.0) : livA > 0.5 ? vec3(0.0, 1.0, 1.0)
            : zm.r >= max(zm.g, zm.b) ? vec3(1.0, 0.0, 1.0) : zm.g >= zm.b ? vec3(1.0, 1.0, 0.0) : vec3(0.0, 0.0, 1.0);
          gl_FragColor = vec4(code.r < 0.0 ? vec3(0.0) : (uDbg > 1.5 ? 1.0 - code : code) * 0.8, 1.0);
        }`,
      );
  };
  m.customProgramCacheKey = () => "carpaint";
  return m;
}

/** What stands on a body (src/view/skinProps.ts): its own pictures (`mat`: r coat, g roughness, b metal; the vertex colours
 * are occlusion) in the body's light; `body`: that body's uniforms. */
export function propLight(
  map: THREE.Texture,
  normal: THREE.Texture,
  mat: THREE.Texture,
  body: Record<string, { value: unknown }>,
): THREE.MeshPhysicalMaterial {
  const none = () => ({ value: new THREE.Color(0, 0, 0) });
  const u: U = {
    ...GAME_LOOK,
    uLocal: body.uLocal ?? none(),
    uRim: body.uRim ?? none(),
    uToward: body.uToward ?? { value: new THREE.Vector3(0, 1, 0) },
    uBurn: body.uBurn ?? { value: 0 },
    // (the menus' stage knows a body's paint by it)
    uMetal: { value: new THREE.Vector3() },
  };
  const m = new THREE.MeshPhysicalMaterial({
    map,
    normalMap: normal,
    roughnessMap: mat,
    metalnessMap: mat,
    clearcoatMap: mat,
    roughness: 1,
    metalness: 1,
    clearcoat: 1,
    clearcoatRoughness: 0.07,
    vertexColors: true,
    envMap: gameEnv,
    envMapIntensity: 1,
  });
  m.userData.u = u;
  m.onBeforeCompile = (sh, gl) => {
    carMask(sh, gl);
    Object.assign(sh.uniforms, u);
    sh.fragmentShader = sh.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        uniform vec3 uLocal, uRim, uToward;
        uniform float uBurn, uEnvDiff, uEnvLocal, uRimPow;`,
      )
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.05, 0.045, 0.04), uBurn);`,
      )
      .replace(
        "#include <lights_physical_fragment>",
        `#include <lights_physical_fragment>
        material.clearcoat *= 1.0 - uBurn;
        // (metal has no diffuse to take the baked light with: a little of its colour stands in)
        vec3 metalFill = diffuseColor.rgb * metalnessFactor * 0.35;`,
      )
      .replace("#include <lights_fragment_maps>", ENV_LIGHT)
      .replace(
        "#include <lights_fragment_end>",
        `${LOCAL_LIGHT}
        reflectedLight.indirectDiffuse += metalFill * uLocal * vColor.r;
        reflectedLight.indirectSpecular *= vColor.r;`,
      )
      .replace(
        "#include <opaque_fragment>",
        `outgoingLight += uRim * pow(1.0 - saturate(dot(normal, normalize(vViewPosition))), uRimPow) * vColor.r * (1.0 - uBurn);
        #include <opaque_fragment>`,
      );
  };
  m.customProgramCacheKey = () => "carprop";
  return m;
}

/** 1 per zone painted in a metallic. */
export function metalZones(zones: readonly string[]): THREE.Vector3 {
  return new THREE.Vector3(...[0, 1, 2].map((i) => (METALLIC.has(zones[i]) ? 1 : 0)));
}

// ── environments ──

const emissive = (c: THREE.ColorRepresentation, k: number) =>
  new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(k), side: THREE.DoubleSide, fog: false });

function panel(w: number, h: number, mat: THREE.Material, pos: number[], look: number[] = [0, 0, 0]): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
  m.position.set(pos[0], pos[1], pos[2]);
  m.lookAt(look[0], look[1], look[2]);
  return m;
}

const targets = new WeakMap<THREE.Texture, THREE.WebGLRenderTarget>();
function bake(gl: THREE.WebGLRenderer, scene: THREE.Scene, blur: number): THREE.Texture | null {
  // (three.js filters it in half floats; no reflections then, the lights alone)
  if (!capsOf(gl.getContext() as WebGL2RenderingContext).float) return null;
  const pm = new THREE.PMREMGenerator(gl);
  const rt = pm.fromScene(scene, blur);
  pm.dispose();
  targets.set(rt.texture, rt);
  scene.traverse((o) => {
    const m = o as THREE.Mesh;
    m.geometry?.dispose();
    (m.material as THREE.Material | undefined)?.dispose();
  });
  return rt.texture;
}

/** A gradient room: `top` above, `horizon` round the middle, `floor` below (a sphere, vertex colours). */
function room(top: THREE.Color, horizon: THREE.Color, floor: THREE.Color): THREE.Mesh {
  const g = new THREE.SphereGeometry(40, 48, 24);
  const p = g.attributes.position;
  const c: number[] = [];
  const t = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i) / 40;
    if (y >= 0) t.copy(horizon).lerp(top, Math.pow(y, 0.6));
    else t.copy(horizon).lerp(floor, Math.min(1, -y * 4));
    c.push(t.r, t.g, t.b);
  }
  g.setAttribute("color", new THREE.Float32BufferAttribute(c, 3));
  return new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false }));
}

/** The last accent's, per renderer (6 MB each). */
const studioCache = new Map<string, { accent: string; tex: THREE.Texture | null }>();

/**
 * The menus' studio (per renderer and accent): a dark room, a big overhead softbox, two long strips overhead
 * running front to back (the long highlights down the bonnet and shoulders), tall strip boxes either side for the
 * flanks, a low front fill card, and a low strip in the accent behind (a coloured line along the clear coat's edges).
 */
export function studioEnv(gl: THREE.WebGLRenderer, accent: string): THREE.Texture | null {
  const id = (gl.domElement.dataset.envId ??= String(Math.random()));
  const last = studioCache.get(id);
  if (last?.accent === accent) return last.tex;
  const s = new THREE.Scene();
  const lin = (h: string) => new THREE.Color(h);
  s.add(room(lin("#14161c"), lin("#0a0b0f"), lin("#050507")));
  s.add(panel(12, 5, emissive("#fff6ec", 5), [0, 13, 1]));
  for (const x of [-4.5, 4.5]) {
    const strip = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 22), emissive("#ffffff", 16));
    strip.position.set(x, 9, 0);
    strip.rotation.x = Math.PI / 2;
    s.add(strip);
  }
  s.add(panel(2.2, 10, emissive("#f4f6ff", 5), [-12, 4, -2]));
  s.add(panel(2.2, 10, emissive("#fff2e4", 4), [12, 4, -3]));
  s.add(panel(10, 2.2, emissive("#e8ecf4", 1.4), [0, 1.5, 14]));
  s.add(panel(22, 0.7, emissive(accent, 1.4), [0, 0.5, -13]));
  s.add(panel(0.8, 5, emissive(accent, 0.6), [-11, 1.5, -8]));
  const tex = bake(gl, s, 0.02);
  if (last?.tex) targets.get(last.tex)?.dispose();
  studioCache.set(id, { accent, tex });
  return tex;
}

/** Lets a renderer's studio go (the stage at rest). */
export function dropStudio(gl: THREE.WebGLRenderer): void {
  const id = gl.domElement.dataset.envId ?? "";
  const last = studioCache.get(id);
  if (last?.tex) targets.get(last.tex)?.dispose();
  studioCache.delete(id);
}

/** The last arena's, per renderer (6 MB each: another arena's replaces it). */
const arenaCache = new Map<string, { key: string; tex: THREE.Texture | null }>();

/**
 * An arena's environment from its theme: the sky's colours above, the fog colour below, the arena's light colours
 * as a ring of strips at wall-foot height (neon), lamps overhead (the key colour) and a band of lit windows; dim,
 * so reflections show where the arena's lights are without lighting the car.
 */
export function arenaEnv(gl: THREE.WebGLRenderer, th: Theme): THREE.Texture | null {
  const id = (gl.domElement.dataset.envId ??= String(Math.random()));
  const key = [th.skyTop, th.skyHorizon, th.glow, th.fog, th.neonA, th.sun, th.rim, th.windows].join();
  const last = arenaCache.get(id);
  if (last?.key === key) return last.tex;
  const s = new THREE.Scene();
  const c = (h: string, k: number) => new THREE.Color(h).multiplyScalar(k);
  s.add(room(c(th.skyTop, 1.6), c(th.skyHorizon, 1.2).add(c(th.glow, 0.4)), c(th.fog, 0.6)));
  const neon = emissive(th.neonA, 3);
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2 + 0.2;
    s.add(panel(9, 0.35, neon, [Math.sin(a) * 30, 0.6, Math.cos(a) * 30]));
  }
  const lamp = emissive(th.sun, 5);
  for (let k = 0; k < 5; k++) {
    const a = (k / 5) * Math.PI * 2 + 0.6;
    s.add(panel(9, 2.2, lamp, [Math.sin(a) * 16, 16, Math.cos(a) * 16]));
  }
  const rim = emissive(th.rim, 1.6);
  s.add(panel(24, 3, rim, [0, 6, -30]), panel(24, 3, rim, [0, 6, 30]));
  const win = emissive(th.windows, 0.5);
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * Math.PI * 2;
    s.add(panel(8, 2.5, win, [Math.sin(a) * 34, 7, Math.cos(a) * 34]));
  }
  const tex = bake(gl, s, 0.035);
  if (last?.tex) targets.get(last.tex)?.dispose();
  arenaCache.set(id, { key, tex });
  return tex;
}

/** Lets the arena's stand-in environment go once the cars reflect the arena itself (src/view/probes.ts); the next match
 * makes its own. */
export function dropArenaEnv(gl: THREE.WebGLRenderer): void {
  const id = gl.domElement.dataset.envId ?? "";
  const last = arenaCache.get(id);
  if (last?.tex) targets.get(last.tex)?.dispose();
  arenaCache.delete(id);
  gameEnv = null;
}

/** The game's renderer calls this with each arena's theme: the env and the paint grade for the bodies made next. */
export function setGameLook(gl: THREE.WebGLRenderer, th: Theme): void {
  gameEnv = arenaEnv(gl, th);
  GAME_LOOK.uPaintSat.value = Math.min(1.25, 1 / Math.max(0.5, th.saturation));
}
