// The special skins' solid extras (docs/cars.md "Special liveries"): modelled light bars, lamps, the ice-cream cone, the
// giant pencil ... public/models/cars/props/<skin>.glb with its three pictures (tools/blender/skin_props.py). The solid
// part takes the same light as the car's paint (src/view/carPaint.ts: the baked light where the car is, the lamp in the
// clear coat, the arena's reflections) with coat, roughness and metal from a picture; the lenses are glass over a lit
// inside; each lamp has a halo in the air and may lay a pool of light on the panel round it.
import * as THREE from "three";
import { assetUrl, loadGlb } from "./assets.ts";
import { carMask } from "./carMask.ts";
import { propLight } from "./carPaint.ts";
import { GLOW } from "./glow.ts";
import { loadImage } from "./images.ts";

/** A lamp's beat: 0 / 1 the sides of a flasher, 2 steady, 3 + phase a place in a chase. */
interface Rig {
  lamps: { at: number[]; size: number; color: string; beat: number }[];
  pools: { at: number[]; a: number[]; b: number[]; color: string; beat: number }[];
}
interface PropModel {
  solid: THREE.BufferGeometry;
  lens: THREE.BufferGeometry | null;
  rig: Rig;
  map: THREE.Texture;
  normal: THREE.Texture;
  mat: THREE.Texture;
}
export type Shared = Record<string, { value: unknown }>;

const models = new Map<string, PropModel>();
const waits = new Map<string, Promise<PropModel>>();
export const propModel = (skin: string): PropModel | null => models.get(skin) ?? null;

/** A skin's model and pictures, once per preset's files. */
export function loadProps(skin: string): Promise<PropModel> {
  const base = `models/cars/props/${skin}`;
  const key = assetUrl(`${base}_a.webp`);
  let p = waits.get(key);
  if (!p) {
    const img = (t: string, srgb = false) =>
      loadImage(`${base}_${t}.webp`, { srgb, flipY: false, aniso: 8, later: true });
    p = Promise.all([loadGlb(`${base}.glb`), img("a", true), img("n"), img("m")]).then(([g, map, normal, mat]) => {
      const part = (n: string) => (g.scene.getObjectByName(n) as THREE.Mesh | undefined)?.geometry ?? null;
      const rig = JSON.parse(g.scene.getObjectByName("solid")!.userData.rig as string) as Rig;
      const m = { solid: part("solid")!, lens: part("lens"), rig, map, normal, mat };
      models.set(skin, m);
      return m;
    });
    p.catch(() => waits.delete(key));
    waits.set(key, p);
  }
  return p;
}
/** Takes their pictures off the GPU (they go up again when something draws them). */
export function restProps(): void {
  for (const m of models.values()) (m.map.dispose(), m.normal.dispose(), m.mat.dispose());
}

/** How lit a beat is: `k` (side 0, side 1, steady), `run` (where the chase is, how bright). */
const BEAT = `
  float beatOf(float b, vec3 k, vec2 run) {
    if (b > 2.9) { float p = fract(run.x - (b - 3.0)); return run.y * (0.22 + 0.78 * smoothstep(0.0, 0.08, p) * (1.0 - smoothstep(0.3, 0.72, p))); }
    return b < 0.5 ? k.x : b < 1.5 ? k.y : k.z;
  }`;

function lensMaterial(m: PropModel, k: THREE.IUniform, run: THREE.IUniform, body: Shared): THREE.ShaderMaterial {
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      k,
      run,
      map: { value: m.map },
      nor: { value: m.normal },
      uLocal: body.uLocal,
      uToward: body.uToward ?? { value: new THREE.Vector3(0, 1, 0) },
      uBurn: body.uBurn,
    },
    vertexShader: `attribute vec2 uv1; attribute vec3 color; uniform vec3 k; uniform vec2 run;
      varying vec2 vUv; varying vec3 vC, vN, vP; varying float vOn;
      ${BEAT}
      void main(){ vUv = uv; vC = color; vOn = beatOf(uv1.x * 8.0, k, run);
        vN = normalize(mat3(modelMatrix) * normal);
        vec4 w = modelMatrix * vec4(position, 1.0); vP = w.xyz;
        gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: `uniform sampler2D map, nor; uniform vec3 uLocal, uToward; uniform float uBurn;
      varying vec2 vUv; varying vec3 vC, vN, vP; varying float vOn;
      void main(){
        vec3 v = normalize(cameraPosition - vP), n = normalize(vN);
        vec3 t = texture2D(map, vUv).rgb;
        // the flutes bend the shine only
        n = normalize(n + 0.35 * (texture2D(nor, vUv).x * 2.0 - 1.0) * normalize(cross(vec3(0.0, 1.0, 0.001), n)));
        float nv = max(dot(n, v), 0.0), hot = max(t.r, max(t.g, t.b));
        vec3 room = uLocal + vec3(0.05);
        vec3 c = vC * t * (0.10 + 0.5 * room);                                     // unlit: tinted plastic over the cups
        c += vC * t * vOn * (1.7 + 1.3 * hot * nv) + vec3(0.5) * pow(hot, 4.0) * nv * nv * vOn * vOn * step(0.01, vOn) * t;
        c += room * (0.05 + 0.75 * pow(1.0 - nv, 4.0)) * (0.4 + 0.6 * max(n.y, 0.0));  // the sky in the glass
        c += room * 1.4 * pow(max(dot(n, normalize(normalize(uToward) + v)), 0.0), 90.0);
        gl_FragColor = vec4(mix(c, vec3(0.02), min(1.0, uBurn * 1.5)), 1.0);
        #include <colorspace_fragment>
        #include <dithering_fragment>
      }`,
  });
  mat.onBeforeCompile = carMask;
  return mat;
}

/** Quads of light: a lamp's halo facing the eye (a zero second axis), or a pool lying on a panel. */
function lightQuads(rig: Rig, k: THREE.IUniform, run: THREE.IUniform): THREE.Mesh | null {
  const mid: number[] = [],
    a: number[] = [],
    b: number[] = [],
    uv: number[] = [],
    col: number[] = [],
    beat: number[] = [],
    idx: number[] = [];
  const quad = (at: number[], ax: number[], bx: number[], color: string, bt: number, s: number) => {
    const n = beat.length;
    const c = new THREE.Color(color).multiplyScalar(s);
    for (const [u, v] of [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ]) {
      mid.push(...at);
      a.push(...ax);
      b.push(...bx);
      uv.push(u, v);
      col.push(c.r, c.g, c.b);
      beat.push(bt);
    }
    idx.push(n, n + 1, n + 2, n, n + 2, n + 3);
  };
  for (const l of rig.lamps) quad(l.at, [l.size, 0, 0], [0, 0, 0], l.color, l.beat, GLOW.lampHalo);
  for (const p of rig.pools) quad(p.at, p.a, p.b, p.color, p.beat, GLOW.lampPool);
  if (!beat.length) return null;
  const g = new THREE.BufferGeometry();
  const set = (n: string, v: number[], size: number) => g.setAttribute(n, new THREE.Float32BufferAttribute(v, size));
  set("position", mid, 3);
  set("aA", a, 3);
  set("aB", b, 3);
  set("uv", uv, 2);
  set("aCol", col, 3);
  set("aBeat", beat, 1);
  g.setIndex(idx);
  const m = new THREE.ShaderMaterial({
    uniforms: { k, run },
    vertexShader: `attribute vec3 aA, aB, aCol; attribute float aBeat; uniform vec3 k; uniform vec2 run; varying vec2 vUv; varying vec3 vC;
      ${BEAT}
      void main(){ vUv = uv; vC = aCol * beatOf(aBeat, k, run);
        vec4 mv;
        if (dot(aB, aB) < 1e-6) { mv = modelViewMatrix * vec4(position, 1.0); mv.xy += uv * aA.x; mv.z += 0.1; }
        else mv = modelViewMatrix * vec4(position + aA * uv.x + aB * uv.y, 1.0);
        gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `varying vec2 vUv; varying vec3 vC;
      void main(){ float a = max(0.0, 1.0 - length(vUv)); gl_FragColor = vec4(vC * a * a, 0.0); }`,
    transparent: true,
    depthWrite: false,
    // (added light; the battle's car mask in the alpha is left as it is)
    blending: THREE.CustomBlending,
    blendEquation: THREE.AddEquation,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneFactor,
    blendSrcAlpha: THREE.ZeroFactor,
    blendDstAlpha: THREE.OneFactor,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const mesh = new THREE.Mesh(g, m);
  mesh.renderOrder = 3;
  mesh.frustumCulled = false;
  return mesh;
}

/** A skin's extras for one car. `k`: how lit the flashers' sides and the steady lamps are; `run`: the chase's place
 * (0..1) and level. */
export function propMeshes(m: PropModel, body: Shared, k: THREE.Vector3, run: THREE.Vector2): THREE.Object3D[] {
  const ku = { value: k },
    ru = { value: run };
  const out: THREE.Object3D[] = [new THREE.Mesh(m.solid, propLight(m.map, m.normal, m.mat, body))];
  if (m.lens) out.push(new THREE.Mesh(m.lens, lensMaterial(m, ku, ru, body)));
  const q = lightQuads(m.rig, ku, ru);
  if (q) out.push(q);
  return out;
}
