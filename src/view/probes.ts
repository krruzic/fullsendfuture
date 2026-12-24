// Image-based light (docs/handoff/look.md): each arena's reflections come from the arena itself. When it has loaded,
// the scene (sky, surroundings, lit arena; no cars or effects) is rendered into a cube at each of the theme's probes,
// prefiltered with GGX for five roughness levels and laid out as octahedral tiles in one half-float atlas (levels
// across, probes down), so the arena shader needs a single extra sampler. Each probe has a box: a point takes the
// first probe whose box holds it, and the reflected ray is carried to that box's walls (parallax), so lamps and walls
// stand where they are in a polished floor. The first probe's cube also becomes the cars' environment.
import * as THREE from "three";

/** p: where the cube is taken; box: the space it stands for [x0, y0, z0, x1, y1, z1]. */
export interface Probe {
  p: [number, number, number];
  box: [number, number, number, number, number, number];
}
export const MAX_PROBES = 4;
const TILE = 128;
const LEVELS = 5;
/** Roughness of each level. */
const ROUGH = [0.06, 0.22, 0.42, 0.68, 1.0];

export interface ProbeSet {
  tex: THREE.Texture;
  n: number;
  lo: THREE.Vector4[];
  hi: THREE.Vector4[];
  pos: THREE.Vector3[];
  /** Mean radiance of each probe (its light level: reflections in a darker spot are scaled by it), in lo.w. */
  car: THREE.Texture;
  dispose(): void;
}

/** GLSL for a shader that reads the atlas: envAt(dir, roughness, probe) and envBox(point, dir, probe). */
export const PROBE_GLSL = /* glsl */ `
uniform sampler2D tEnv; uniform int uEnvN; uniform vec4 uEnvLo[${MAX_PROBES}]; uniform vec4 uEnvHi[${MAX_PROBES}]; uniform vec3 uEnvP[${MAX_PROBES}];
vec2 octa(vec3 d) {
  d /= abs(d.x) + abs(d.y) + abs(d.z);
  vec2 e = d.y >= 0.0 ? d.xz : (1.0 - abs(d.zx)) * vec2(d.x >= 0.0 ? 1.0 : -1.0, d.z >= 0.0 ? 1.0 : -1.0);
  return e * 0.5 + 0.5;
}
int probeOf(vec3 p) {
  for (int i = 0; i < ${MAX_PROBES}; i++) {
    if (i >= uEnvN) break;
    if (all(greaterThan(p, uEnvLo[i].xyz)) && all(lessThan(p, uEnvHi[i].xyz))) return i;
  }
  return 0;
}
vec3 envTile(vec2 o, float lv, int k) {
  vec2 q = (o * ${(TILE - 4).toFixed(1)} + 2.0) / ${TILE.toFixed(1)};
  return texture2D(tEnv, vec2((lv + q.x) / ${LEVELS.toFixed(1)}, (float(k) + q.y) / ${MAX_PROBES.toFixed(1)})).rgb;
}
vec3 envAt(vec3 d, float rough, int k) {
  float l = rough < ${ROUGH[1]} ? (rough - ${ROUGH[0]}) / ${(ROUGH[1] - ROUGH[0]).toFixed(3)}
    : rough < ${ROUGH[2]} ? 1.0 + (rough - ${ROUGH[1]}) / ${(ROUGH[2] - ROUGH[1]).toFixed(3)}
    : rough < ${ROUGH[3]} ? 2.0 + (rough - ${ROUGH[2]}) / ${(ROUGH[3] - ROUGH[2]).toFixed(3)}
    : 3.0 + (rough - ${ROUGH[3]}) / ${(1 - ROUGH[3]).toFixed(3)};
  l = clamp(l, 0.0, ${(LEVELS - 1).toFixed(1)});
  #ifdef LITE
  return envTile(octa(d), floor(l + 0.5), k);
  #endif
  float a = min(floor(l), ${(LEVELS - 2).toFixed(1)});
  vec2 o = octa(d);
  return mix(envTile(o, a, k), envTile(o, a + 1.0, k), l - a);
}
vec3 envBox(vec3 p, vec3 r, int k) {
  vec3 q = vec3(abs(r.x) < 1e-4 ? 1e-4 : r.x, abs(r.y) < 1e-4 ? 1e-4 : r.y, abs(r.z) < 1e-4 ? 1e-4 : r.z);
  vec3 a = (uEnvLo[k].xyz - p) / q, b = (uEnvHi[k].xyz - p) / q;
  vec3 m = max(a, b);
  float t = max(min(m.x, min(m.y, m.z)), 0.0);
  return normalize(p + r * t - uEnvP[k]);
}`;

const quad = "varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }";
const filterFrag = /* glsl */ `
uniform samplerCube tCube; uniform float rough; varying vec2 vUv;
vec3 deocta(vec2 e) {
  e = e * 2.0 - 1.0;
  vec3 d = vec3(e.x, 1.0 - abs(e.x) - abs(e.y), e.y);
  if (d.y < 0.0) d.xz = (1.0 - abs(d.zx)) * vec2(d.x >= 0.0 ? 1.0 : -1.0, d.z >= 0.0 ? 1.0 : -1.0);
  return normalize(d);
}
float vdc(uint b) {
  b = (b << 16u) | (b >> 16u); b = ((b & 0x55555555u) << 1u) | ((b & 0xAAAAAAAAu) >> 1u);
  b = ((b & 0x33333333u) << 2u) | ((b & 0xCCCCCCCCu) >> 2u); b = ((b & 0x0F0F0F0Fu) << 4u) | ((b & 0xF0F0F0F0u) >> 4u);
  b = ((b & 0x00FF00FFu) << 8u) | ((b & 0xFF00FF00u) >> 8u); return float(b) * 2.3283064365386963e-10;
}
void main() {
  // (two texels of border past the octahedron's edge, mirrored across it, so bilinear reads don't seam)
  vec2 e = (vUv * ${TILE.toFixed(1)} - 2.0) / ${(TILE - 4).toFixed(1)};
  if (e.x < 0.0) e = vec2(-e.x, 1.0 - e.y); else if (e.x > 1.0) e = vec2(2.0 - e.x, 1.0 - e.y);
  if (e.y < 0.0) e = vec2(1.0 - e.x, -e.y); else if (e.y > 1.0) e = vec2(1.0 - e.x, 2.0 - e.y);
  vec3 N = deocta(e);
  vec3 up = abs(N.y) < 0.99 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
  vec3 T = normalize(cross(up, N)), B = cross(N, T);
  float a = rough * rough, a2 = a * a;
  vec3 sum = vec3(0.0); float w = 0.0;
  for (uint i = 0u; i < 96u; i++) {
    vec2 x = vec2((float(i) + 0.5) / 96.0, vdc(i));
    float ph = 6.2831853 * x.x, ct = sqrt((1.0 - x.y) / (1.0 + (a2 - 1.0) * x.y)), st = sqrt(1.0 - ct * ct);
    vec3 H = T * (st * cos(ph)) + B * (st * sin(ph)) + N * ct;
    vec3 L = 2.0 * dot(N, H) * H - N;
    float nl = dot(N, L);
    if (nl <= 0.0) continue;
    float d = ct * ct * (a2 - 1.0) + 1.0, pdf = a2 / (3.14159 * d * d) * 0.25;
    float lod = 0.5 * log2(6.0 * 256.0 * 256.0 / (96.0 * pdf * 4.0 * 3.14159)) + 1.0;
    // (three's cubes are left-handed in x; a lamp's texel must not become a firefly)
    vec3 c = min(textureLod(tCube, vec3(-L.x, L.yz), clamp(lod, 0.0, 7.0)).rgb, vec3(24.0));
    sum += c * nl; w += nl;
  }
  gl_FragColor = vec4(sum / max(w, 1e-4), 1.0);
}`;

/** Renders the probes. `hide`: what must not show in a reflection (cars, effects, pickups). */
export function captureProbes(
  gl: THREE.WebGLRenderer,
  scene: THREE.Scene,
  sky: THREE.Object3D,
  probes: Probe[],
  hide: THREE.Object3D[],
): ProbeSet {
  const cube = new THREE.WebGLCubeRenderTarget(256, {
    type: THREE.HalfFloatType,
    generateMipmaps: true,
    minFilter: THREE.LinearMipmapLinearFilter,
  });
  const cam = new THREE.CubeCamera(0.4, 2400, cube);
  const atlas = new THREE.WebGLRenderTarget(TILE * LEVELS, TILE * MAX_PROBES, {
    type: THREE.HalfFloatType,
    depthBuffer: false,
  });
  const mat = new THREE.ShaderMaterial({
    vertexShader: quad,
    fragmentShader: filterFrag,
    uniforms: { tCube: { value: cube.texture }, rough: { value: 0 } },
    depthTest: false,
    depthWrite: false,
  });
  const fs = new THREE.Scene();
  const tri = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
  tri.frustumCulled = false;
  fs.add(tri);
  const ortho = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const was = hide.map((o) => o.visible);
  hide.forEach((o) => (o.visible = false));
  const clear = gl.autoClear,
    target = gl.getRenderTarget();
  const set: ProbeSet = {
    tex: atlas.texture,
    n: Math.min(MAX_PROBES, probes.length),
    lo: [],
    hi: [],
    pos: [],
    car: null as unknown as THREE.Texture,
    dispose: () => {
      atlas.dispose();
      carRt?.dispose();
    },
  };
  let carRt: THREE.WebGLRenderTarget | null = null;
  const px = new Uint16Array(TILE * TILE * 4);
  for (let i = 0; i < MAX_PROBES; i++) {
    const P = probes[Math.min(i, set.n - 1)];
    set.pos.push(new THREE.Vector3(...P.p));
    set.lo.push(new THREE.Vector4(P.box[0], P.box[1], P.box[2], 0.1));
    set.hi.push(new THREE.Vector4(P.box[3], P.box[4], P.box[5], 1));
    if (i >= set.n) continue;
    gl.autoClear = true;
    gl.setScissorTest(false);
    cam.position.set(...P.p);
    sky.position.set(...P.p);
    sky.updateMatrixWorld(true);
    cam.updateMatrixWorld(true);
    cam.update(gl, scene);
    if (i === 0) {
      const pm = new THREE.PMREMGenerator(gl);
      carRt = pm.fromCubemap(cube.texture);
      pm.dispose();
      set.car = carRt.texture;
    }
    gl.autoClear = false;
    for (let l = 0; l < LEVELS; l++) {
      mat.uniforms.rough.value = ROUGH[l];
      atlas.viewport.set(l * TILE, i * TILE, TILE, TILE);
      gl.setRenderTarget(atlas);
      gl.render(fs, ortho);
    }
    gl.readRenderTargetPixels(atlas, (LEVELS - 1) * TILE, i * TILE, TILE, TILE, px);
    let sum = 0;
    for (let k = 0; k < px.length; k += 64)
      sum +=
        0.3 * THREE.DataUtils.fromHalfFloat(px[k]) +
        0.5 * THREE.DataUtils.fromHalfFloat(px[k + 1]) +
        0.2 * THREE.DataUtils.fromHalfFloat(px[k + 2]);
    set.lo[i].w = Math.max(0.005, sum / (px.length / 64));
  }
  gl.setRenderTarget(target);
  gl.autoClear = clear;
  hide.forEach((o, i) => (o.visible = was[i]));
  cube.dispose();
  mat.dispose();
  tri.geometry.dispose();
  return set;
}
