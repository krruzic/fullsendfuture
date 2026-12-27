// The surroundings' shared materials (data/envtex.json, tools/env_tex.py -> public/textures/env_alb.ktx2): concrete,
// cladding, brick, roofing, rock, foliage ... in one array, every layer brought to the same mean, so a surface keeps
// the colour it was given and the layer gives it its grain. The kit's Builder writes a layer per triangle:
//   as("steel", lin("#30343a"))   a colour that carries its material (mul() keeps it)
//   anything else gets one from what it is (layerFor): bars are steel, roofs felt, warm walls brick ...
// Other surroundings shaders take ENV_GLSL and envUniforms() and sample by layer number (envL).
import * as THREE from "three";
import cfg from "../../../data/envtex.json" with { type: "json" };

export type EnvLayer = keyof typeof cfg.layers;
const NAMES = Object.keys(cfg.layers) as EnvLayer[];
const L = Object.values(cfg.layers) as { m: number; free?: boolean; cell?: number[]; gloss?: number }[];
export const envL = (n: EnvLayer): number => NAMES.indexOf(n);

/** The array, once loaded (arenaTextures.ts loads it with the arena's own). */
export const ENV = { tex: { value: null as THREE.Texture | null }, on: { value: 0 } };
export const envUniforms = () => ({ sEnv: ENV.tex, envOn: ENV.on });

type Col = [number, number, number];
/** Colours by material; "none" = plain (glass, paint, things lit from inside). */
const TAG = new WeakMap<Col, EnvLayer | "none">();
export function as(n: EnvLayer | "none", c: Col): Col {
  const k: Col = [c[0], c[1], c[2]];
  TAG.set(k, n);
  return k;
}
export const tagOf = (c: Col): EnvLayer | "none" | undefined => TAG.get(c);

export const green = (c: Col) => c[1] > c[0] * 1.15 && c[1] > c[2] * 1.12;
const warm = (c: Col) => c[0] > c[2] * 1.9;

/** The material of a surface nobody named: from its facade style (kit.ts Win / Steel, surfaces.ts Surf), its size
 * (hu x hv m), whether it lies flat, and its colour. -1 = none. */
export function layerFor(c: Col, style: number, seed: number, hu: number, hv: number, flat: boolean): number {
  const t = TAG.get(c);
  if (t) return t === "none" ? -1 : envL(t);
  switch (style) {
    case 0:
      break;
    case 10:
    case 11:
    case 13:
      return envL("clad");
    case 4:
      return envL(warm(c) ? "brick" : "clad");
    case 20:
      return envL("membrane");
    case 22:
    case 24:
      return envL("concrete");
    case 23:
      return envL("plant");
    case 25:
      return envL("timber");
    case 26:
      return envL("brick");
    case 12:
    case 21:
    case 6:
      return -1;
    default: {
      // a building's wall behind its windows
      if (warm(c)) return envL("brick");
      const h = Math.abs(Math.sin(Math.floor(seed) * 12.9898) * 43758.5453) % 1;
      return envL(h < 0.4 ? "panels" : h < 0.7 ? "render" : "ashlar");
    }
  }
  if (green(c)) return envL(flat && Math.min(hu, hv) > 3 ? "grass" : "leaf");
  const small = Math.min(hu, hv) < 0.75 || Math.max(hu, hv) < 1.3;
  if (small) return envL("steel");
  if (flat && Math.min(hu, hv) > 5) return envL("membrane");
  return envL("concrete");
}

/** `vec3 envTex(float layer, vec2 q)`: the layer's grain at q (m), 1 on average; the same in every shader, `q` in
 * metres. Call it outside any branch (it takes its own derivatives). Needs HASH_GLSL (n2). */
export const ENV_GLSL = /* glsl */ `
precision highp sampler2DArray;
uniform sampler2DArray sEnv; uniform float envOn;
const float ENVM[${L.length}] = float[${L.length}](${L.map((l) => (l.free ? -l.m : l.m).toFixed(2)).join(", ")});
const vec2 ENVC[${L.length}] = vec2[${L.length}](${L.map((l) => `vec2(${(l.cell?.[0] ?? 0).toFixed(2)}, ${(l.cell?.[1] ?? 1).toFixed(2)})`).join(", ")});
vec3 envTexG(float layer, vec2 q, vec2 gx, vec2 gy) {
  int i = clamp(int(layer + 0.5), 0, ${L.length - 1});
  float m = ENVM[i];
  vec2 uv = q / abs(m);
  uv.y = -uv.y;
  gx = vec2(gx.x, -gx.y) / abs(m);
  gy = vec2(gy.x, -gy.y) / abs(m);
  vec3 a = textureGrad(sEnv, vec3(uv, float(i)), gx, gy).rgb;
  // (a layer with no grid in it: a turned second sample in patches, so the repeat does not show)
  float n = n2(q * 0.11 + layer * 7.0);
  float k = m < 0.0 ? smoothstep(0.35, 0.65, n) : 0.0;
  vec3 t = a;
  if (k > 0.0) t = mix(a, textureGrad(sEnv, vec3(vec2(-uv.x, uv.y) * 0.71 + 0.37, float(i)), vec2(-gx.x, gx.y) * 0.71, vec2(-gy.x, gy.y) * 0.71).rgb, k);
  // what carries at a distance, where the grain has averaged out: big soft blotches, rain streaks (along v), and
  // for what is made of sheets or slabs each one its own tone (until they get under a pixel or two)
  float mac = (0.76 + 0.48 * n2(q * 0.037 + layer * 3.0)) * (0.9 + 0.2 * n2(vec2(q.x * 0.7, q.y * 0.06) + layer));
  vec2 cs = ENVC[i];
  if (cs.x > 0.0) {
    vec2 ci = floor(q / cs);
    float px = max(length(gx * abs(m) / cs), length(gy * abs(m) / cs));
    mac *= 1.0 + (0.3 * h21(ci + layer) - 0.15) * (1.0 - smoothstep(0.4, 1.0, px));
  }
  return mix(vec3(1.0), t * ${(1 / 0.3).toFixed(4)} * mac, envOn);
}
const float ENVS[${L.length}] = float[${L.length}](${L.map((l) => (l.gloss ?? 0.1).toFixed(2)).join(", ")});
// how mirror-like a layer is here (0..1): its own gloss, less where the grain is light and dry, none past 170 m
float envGloss(float layer, vec3 grain, float d) {
  int i = clamp(int(layer + 0.5), 0, ${L.length - 1});
  return envOn * ENVS[i] * smoothstep(1.9, 0.5, grain.g) * (1.0 - smoothstep(90.0, 170.0, d));
}
vec3 envTex(float layer, vec2 q) { return envTexG(layer, q, dFdx(q), dFdy(q)); }`;

/** A layer on a three.js material (Lambert / Basic) that had a flat colour: laid on by which way each face looks, in
 * world metres. `glsl` is kit.ts's HASH_GLSL (passed in: kit imports this file). */
export function envMat<T extends THREE.Material>(m: T, layer: EnvLayer, glsl: string): T {
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, envUniforms());
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vEnvW;")
      .replace(
        "#include <project_vertex>",
        "#include <project_vertex>\nvEnvW = (modelMatrix * vec4(transformed, 1.0)).xyz;",
      );
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", `#include <common>\nvarying vec3 vEnvW;\n${glsl}\n${ENV_GLSL}`)
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        vec3 envN = abs(cross(dFdx(vEnvW), dFdy(vEnvW)));
        vec2 envQ = envN.y > max(envN.x, envN.z) ? vEnvW.xz : envN.x > envN.z ? vEnvW.zy : vEnvW.xy;
        vec2 envA = envN.y > max(envN.x, envN.z) ? vec2(0.0) : vec2(1.0);
        vec3 envDx = dFdx(vEnvW), envDy = dFdy(vEnvW);
        vec2 envGx = envA.x < 0.5 ? envDx.xz : envN.x > envN.z ? envDx.zy : envDx.xy;
        vec2 envGy = envA.x < 0.5 ? envDy.xz : envN.x > envN.z ? envDy.zy : envDy.xy;
        if (max(diffuseColor.r, diffuseColor.b) < 1.0) diffuseColor.rgb *= envTexG(${envL(layer).toFixed(1)}, envQ, envGx, envGy);`,
      );
  };
  m.customProgramCacheKey = () => `env-${layer}`;
  return m;
}
