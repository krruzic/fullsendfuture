// Car paint (docs/decisions.md "Car look"): the body material and the environments it reflects. A physical
// material with a clear coat over the zone paint (solid paints: a glossy base under a mirror coat; metallic paints:
// a metal base with flake under the coat), the livery decal in the base colour, the body texture's baked shade
// normalised so a white car is white, the car's baked local light and the arena's rim light on top (in game), and
// the reflections from an environment: a studio of softboxes and strips for the menus' stage, a cheap per-arena one
// from the theme (sky, the arena's light colours as strips and lamps) in game. tools/carlook.ts measures the result.
import * as THREE from "three";
import { carMask } from "./carMask.ts";
import { capsOf } from "./caps.ts";
import { LAMPS } from "./carLamps.ts";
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
  /** The most a window gives back before it is pressed together (a sun glint, not a flare); set with the exposure. */
  uGlassCap: { value: 1.5 },
};
let gameEnv: THREE.Texture | null = null;
/** What a car reflects before the arena has been looked at (src/view/probes.ts). */
export const gameEnvNow = (): THREE.Texture | null => gameEnv;

type U = Record<string, THREE.IUniform>;

/** three.js's reads of the environment, the one for diffuse light only where that is used (the battle's cars get theirs from
 * the arena: a dear read, times nothing). */
const ENV_READS = THREE.ShaderChunk.lights_fragment_maps.replace(
  "iblIrradiance += getIBLIrradiance(",
  "if (uEnvDiff > 0.0) iblIrradiance += getIBLIrradiance(",
);
if (!ENV_READS.includes("uEnvDiff")) throw new Error("three.js changed lights_fragment_maps: src/view/carPaint.ts");
/** The reflections, as bright as the car's place is. */
export const ENV_LIGHT = `${ENV_READS}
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
export const LOCAL_LIGHT = `#include <lights_fragment_end>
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
    if (u.uDbg?.value > 0) sh.fragmentShader = `#define CAR_CODES\n${sh.fragmentShader}`;
    sh.vertexShader = sh.vertexShader
      .replace(
        "#include <common>",
        "#include <common>\nvarying vec3 vLP;\nvarying vec3 vLN;\nvarying vec3 vGN;\nuniform vec3 uGlassN[3];",
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        vLP = position;
        vLN = normal;
        {
          // a window is one clean pane, a little crowned: its own plane (data/glass.json), not the mesh's normals
          vec3 g = abs(normal.x) > 0.7 ? uGlassN[0] * vec3(sign(normal.x), 1.0, 1.0) : normal.z > 0.0 ? uGlassN[1] : uGlassN[2];
          if (dot(g, g) < 0.1) g = normal;
          else g += (abs(normal.x) > 0.7 ? vec3(0.0, 0.0, position.z + 0.25) : vec3(position.x, 0.0, 0.0)) * 0.24;
          vGN = normalMatrix * g;
        }`,
      );
    sh.fragmentShader = sh.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        varying vec3 vLP;
        varying vec3 vLN;
        varying vec3 vGN;
        uniform mediump sampler2D uMask, uLiv;
        uniform vec3 uZ1, uZ2, uZ3, uLivCol, uLivInk, uLivKeep, uBoxMin, uBoxMax, uLocal, uRim, uMetal, uToward;
        uniform vec2 uLivAt[5], uLivSize;
        uniform vec3 uLivMore;
        uniform float uLivOn, uBurn, uDbg, uPaintSat, uEnvDiff, uEnvLocal, uRimPow, uLivLit, uGlassCap;
        uniform vec3 uGlass;
        uniform vec2 uGlassY;
        uniform vec4 uLensA[${LAMPS}], uLensB[${LAMPS}], uLensG[${LAMPS}], uLensK;
        uniform vec3 uLensC;
        mediump vec3 lampGlow;
        mediump float lens;
        mediump vec3 shard; // (a wreck's window: which piece, x y, and how near a crack)
        float flakeHash(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }`,
      )
      .replace(
        "#include <map_fragment>",
        `#include <map_fragment>
        mediump vec3 zm = texture2D(uMask, vMapUv).rgb;
        // the windows (tools/blender/car_glass.py): what all three zones share is the distance to a pane's edge
        float pane = min(zm.r, min(zm.g, zm.b));
        float paneW = clamp(fwidth(pane), 0.03, 0.4);
        mediump float glass = smoothstep(0.5 - paneW, 0.5 + paneW, pane), seal = smoothstep(0.04, 0.2, pane) * (1.0 - glass);
        zm = max(zm - pane, 0.0) / max(1.0 - pane, 0.05);
        mediump float paintW = min(1.0, zm.r + zm.g + zm.b);
        mediump vec3 zw = zm / max(1e-3, zm.r + zm.g + zm.b);
        mediump vec3 paint = zw.r * uZ1 + zw.g * uZ2 + zw.b * uZ3;
        // (the models' texture keeps traces of its green mock-up at some arches: under a special they are paint)
        if (uLivOn > 1.5) paintW = max(paintW, smoothstep(0.006, 0.03, diffuseColor.g - max(diffuseColor.r, diffuseColor.b)));
        // (and of its purple on the Apex's side pods)
        if (uLivOn > 1.5) paintW = max(paintW, smoothstep(0.008, 0.03, min(diffuseColor.r, diffuseColor.b) - diffuseColor.g));
        paintW *= 1.0 - max(glass, seal);
        // the lamps (data/carlights.json): each lens a rounded box on the nose or the tail
        lens = 0.0;
        lampGlow = vec3(0.0);
        mediump vec3 lensCol = vec3(0.0);
        float lpx = max(length(fwidth(vLP)), 0.0005);
        float flatZ = normalize(cross(dFdx(vLP), dFdy(vLP))).z;
        for (int i = 0; i < ${LAMPS}; i++) {
          vec4 A = uLensA[i], B = uLensB[i], G = uLensG[i];
          float code = floor(B.w), kind = floor(code * 0.1 + 0.01), type = code - kind * 10.0;
          if (A.z <= 0.0 || abs(vLP.z - B.x) > B.y || (type > 4.5 ? abs(flatZ) < 0.25 : vLN.z * (kind < 0.5 ? 1.0 : -1.0) < 0.1)) continue;
          vec2 p = vec2(A.x == 0.0 ? vLP.x : abs(vLP.x) - A.x, vLP.y - A.y);
          p.y -= (fract(B.w) - 0.5) * p.x;
          vec2 q = abs(p) - A.zw + B.z, e = p / A.zw;
          float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - B.z;
          float in1 = 1.0 - smoothstep(-0.5 * lpx, 0.5 * lpx, d), k = kind < 0.5 ? uLensK.x : kind < 1.5 ? uLensK.y : uLensK.z;
          // its glass: what the light goes through (cut), and where the bulb is behind it (core)
          float cut, core, cell = type < 0.5 ? 0.016 : type < 1.5 ? 0.02 : type < 2.5 ? 0.05 : 0.018;
          float fine = 1.0 - smoothstep(0.25, 0.7, lpx / cell);
          vec2 g = p / cell;
          if (type < 0.5) { cut = 0.72 + 0.28 * cos(g.x * 6.2832); core = exp(-1.8 * dot(e, e)); }
          else if (type < 1.5) { cut = 0.75 + 0.25 * cos(g.x * 6.2832); core = exp(-3.5 * dot(e, e)); }
          else if (type < 2.5) { cut = 0.35 + 0.65 * smoothstep(0.5, 0.36, abs(fract(g.x) - 0.5)); core = 1.0 - e.y * e.y; }
          else if (type < 3.5) { vec2 c = abs(fract(g) - 0.5); cut = 0.4 + 0.6 * smoothstep(0.5, 0.25, max(c.x, c.y)); core = exp(-0.9 * dot(e, e)); }
          else if (type < 4.5) { cut = smoothstep(0.03, 0.2, diffuseColor.g); core = 0.8; fine = 1.0; }
          else { cut = 1.0; core = 1.0; }
          cut = mix(0.75, cut, fine);
          float edge = smoothstep(0.0, 0.012, -d);
          k *= vLP.x < 0.0 ? G.y : G.x;
          vec3 off = (kind < 0.5 ? vec3(0.34, 0.36, 0.38) : kind < 1.5 ? vec3(0.26, 0.01, 0.008) : vec3(0.4)) * (0.35 + 0.65 * cut) * (0.5 + 0.5 * edge);
          if (G.w > 1.5) {
            // crayon on card: strokes in a dark outline
            float stroke = mix(0.7, 0.5 + 0.5 * sin((p.x + p.y * 0.8) * 520.0 + 2.0 * sin(p.y * 90.0)), 1.0 - smoothstep(0.003, 0.009, lpx));
            float line = smoothstep(0.004, 0.007, -d);
            off = mix(vec3(0.02), (kind < 0.5 ? vec3(0.9, 0.6, 0.05) : vec3(0.7, 0.03, 0.02)) * (0.6 + 0.4 * stroke), line);
            cut = line * (0.6 + 0.4 * stroke);
            core = 0.6;
          } else if (G.w > 0.5) {
            // years of dust, thickest along the bottom
            float dust = clamp(0.55 + 0.3 * sin(p.x * 61.0 + 2.0 * sin(p.y * 83.0)) * sin(p.y * 47.0 + p.x * 29.0) - 0.35 * e.y, 0.0, 1.0);
            off = mix(off, vec3(0.2, 0.15, 0.1), 0.75 * dust);
            cut *= 1.0 - 0.7 * dust;
          }
          if (G.z > 0.5) {
            // a cage of steel bars
            vec2 b = abs(fract(p / 0.042) - 0.5) * 0.042;
            float bar = mix(0.3, 1.0 - smoothstep(0.0045 - 0.5 * lpx, 0.0045 + 0.5 * lpx, min(b.x, b.y)), 1.0 - smoothstep(0.012, 0.03, lpx));
            off = mix(off, vec3(0.05, 0.055, 0.06), bar);
            cut *= 1.0 - 0.96 * bar;
          }
          vec3 c = kind < 0.5 ? uLensC : kind < 1.5 ? vec3(1.0, 0.035, 0.012) : vec3(1.0, 0.95, 0.86);
          // (and a little of it on the housing round it)
          lampGlow += k * c * (in1 * (0.35 + 0.65 * edge) * cut * (0.5 + 0.75 * core) + (1.0 - in1) * 0.1 * exp(-max(d, 0.0) * 45.0));
          lensCol = mix(lensCol, off, in1);
          lens = max(lens, in1);
        }
        paintW *= 1.0 - lens;
        mediump float metW = dot(zw, uMetal);
        mediump float livA = 0.0;
        mediump float livLit = 0.0;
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
          mediump vec4 lv = textureLod(uLiv, (at + q) / uLivSize, log2(max(1.0, mpp * float(textureSize(uLiv, 0).x) / uLivSize.x)) - 0.4);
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
        diffuseColor.rgb = mix(diffuseColor.rgb, lensCol, lens);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.05, 0.045, 0.04), uBurn);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.012), seal);
        diffuseColor.rgb = mix(diffuseColor.rgb, uGlass * mix(1.7, 0.6, smoothstep(uGlassY.x, uGlassY.y, vLP.y)), glass);
        shard = vec3(0.0);
        if (uBurn > 0.01 && glass > 0.0) {
          // a wreck's windows are crazed
          vec2 c = (abs(vLN.x) > 0.7 ? vLP.zy : vLP.xy) * 8.0, i = floor(c);
          float a = 9.0, b = 9.0;
          for (int k = 0; k < 9; k++) {
            vec2 q = i + vec2(float(k % 3), float(k / 3)) - 1.0;
            vec2 h = vec2(flakeHash(vec3(q, 1.0)), flakeHash(vec3(q, 7.0)));
            float d = length(q + h - c);
            if (d < a) { b = a; a = d; shard.xy = h - 0.5; } else b = min(b, d);
          }
          shard.z = 1.0 - smoothstep(0.02, 0.07, b - a);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.16), shard.z * glass);
        }`,
      )
      .replace(
        "#include <roughnessmap_fragment>",
        `#include <roughnessmap_fragment>
        roughnessFactor = mix(mix(0.55, mix(0.42, 0.32, metW), paintW), 0.9, uBurn);
        roughnessFactor = mix(roughnessFactor, 0.04 + 0.7 * shard.z, glass);
        roughnessFactor = mix(roughnessFactor, 0.16, lens * (1.0 - uBurn));`,
      )
      .replace(
        "#include <metalnessmap_fragment>",
        "#include <metalnessmap_fragment>\nmetalnessFactor = metW * paintW * 0.65 * (1.0 - uBurn);",
      )
      .replace(
        "#include <emissivemap_fragment>",
        "#include <emissivemap_fragment>\ntotalEmissiveRadiance += paint * livLit * paintW * (1.0 - uBurn) + lampGlow;",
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
          vec3 gn = normalize(vGN);
          if (dot(gn, normal) > 0.4) {
            normal = normalize(mix(normal, gn + vec3(shard.xy, 0.0) * 0.3, glass));
            nonPerturbedNormal = normalize(mix(nonPerturbedNormal, normal, glass));
          }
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
        material.specularF90 *= baseSpec;
        // glass: a mirror that wakes up toward the edge of sight
        material.clearcoat = mix(mix(material.clearcoat, 0.1, seal), 1.0 - 0.8 * uBurn, glass);
        material.clearcoat = mix(material.clearcoat, 1.0 - 0.8 * uBurn, lens);
        material.specularColorBlended = mix(material.specularColorBlended, vec3(0.1), glass);
        material.specularF90 = mix(material.specularF90, 1.0, glass);`,
      )
      .replace("#include <lights_fragment_maps>", ENV_LIGHT)
      .replace("#include <lights_fragment_end>", LOCAL_LIGHT)
      .replace(
        "#include <opaque_fragment>",
        `outgoingLight += uRim * pow(1.0 - saturate(dot(normal, normalize(vViewPosition))), uRimPow) * (1.0 - uBurn);
        {
          float l = max(outgoingLight.r, max(outgoingLight.g, outgoingLight.b)), c = uGlassCap;
          if (l > c) outgoingLight *= mix(1.0, (c + 0.4 * c * (1.0 - exp((c - l) / c))) / l, glass);
        }
        #include <opaque_fragment>`,
      )
      .replace(
        "#include <fog_fragment>",
        `#include <fog_fragment>
        #ifdef CAR_CODES
        if (uDbg > 2.5) gl_FragColor = vec4(uDbg > 3.5 ? vec3(metW, paintW, livA) : diffuseColor.rgb * 4.0, 1.0);
        else if (uDbg > 0.5) {
          vec3 code = paintW < 0.5 ? vec3(-1.0) : livA > 0.5 ? vec3(0.0, 1.0, 1.0)
            : zm.r >= max(zm.g, zm.b) ? vec3(1.0, 0.0, 1.0) : zm.g >= zm.b ? vec3(1.0, 1.0, 0.0) : vec3(0.0, 0.0, 1.0);
          gl_FragColor = vec4(code.r < 0.0 ? vec3(0.0) : (uDbg > 1.5 ? 1.0 - code : code) * 0.8, 1.0);
        }
        #endif`,
      );
  };
  // (the zones as flat colours, for tools: a shader of their own, or every car's pixel carries what they show)
  const dbg = u.uDbg;
  if (dbg) {
    let v = dbg.value as number;
    Object.defineProperty(dbg, "value", {
      get: () => v,
      set: (x: number) => {
        if (x > 0 !== v > 0) m.needsUpdate = true;
        v = x;
      },
      enumerable: true,
      configurable: true,
    });
  }
  m.customProgramCacheKey = () => (u.uDbg?.value > 0 ? "carpaint codes" : "carpaint");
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
const filters = new WeakMap<THREE.WebGLRenderer, THREE.PMREMGenerator>();
const rooms = new WeakMap<THREE.WebGLRenderer, THREE.Scene>();
function bake(gl: THREE.WebGLRenderer, scene: THREE.Scene, blur: number, keep = false): THREE.Texture | null {
  // (three.js filters it in half floats; no reflections then, the lights alone)
  if (!capsOf(gl.getContext() as WebGL2RenderingContext).float) return null;
  const pm = keep ? (filters.get(gl) ?? new THREE.PMREMGenerator(gl)) : new THREE.PMREMGenerator(gl);
  const rt = pm.fromScene(scene, blur);
  // (the studio's is asked for again after every battle: its shaders stay, its working picture goes)
  if (keep) {
    filters.set(gl, pm);
    (pm as unknown as { _pingPongRenderTarget: THREE.WebGLRenderTarget | null })._pingPongRenderTarget?.dispose();
  } else pm.dispose();
  const done = keep ? rooms.get(gl) : scene;
  if (keep) rooms.set(gl, scene);
  targets.set(rt.texture, rt);
  done?.traverse((o) => {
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
  const tex = bake(gl, s, 0.02, true);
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
  GAME_LOOK.uGlassCap.value = 1.5 / th.exposure;
  GAME_LOOK.uPaintSat.value = Math.min(1.25, 1 / Math.max(0.5, th.saturation));
}
