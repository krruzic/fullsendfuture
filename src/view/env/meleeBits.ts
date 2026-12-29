// Pieces of Melee's airfield (airfield.ts) that are more shader than building: the lit air on the
// horizon at night, the strike jet's own model lit like what stands round it.
import * as THREE from "three";
import { meshArrays, type MeshModel } from "../../sim/arena.ts";
import { DAY_GLSL, DAY_ON_GLSL, DAY_U } from "../day/relight.ts";
import { loadImage } from "../images.ts";
import { type Air, airUniforms, type Builder, lin, mul, type V3 } from "./kit.ts";

/** The airfield's lit air on the horizon: a band of glow all round, strongest to the east where the apron's floods
 * are, fading up into the dark sky. From the floor the 12 m wall hides the apron itself, so this is what the open
 * doorway shows (it was a white blob on black). Opaque, behind the far ridge. */
export function horizonGlow(th: { skyTop: string }): THREE.Mesh {
  const top = lin(th.skyTop);
  // (height at the ring's radius: 0, 3, 8, 18 and 38 degrees up from the hangar)
  const stops: [number, V3][] = [
    [-20, [0.1, 0.2, 0.25]],
    [47, [0.07, 0.15, 0.2]],
    [127, [0.04, 0.09, 0.13]],
    [294, [0.018, 0.042, 0.064]],
    [700, top],
  ];
  const pos: number[] = [],
    col: number[] = [];
  const N = 48,
    R = 905;
  const at = (i: number, k: number) => {
    const a = (i / N) * Math.PI * 2;
    const f = 0.3 + 0.7 * Math.max(0, Math.cos(a)) ** 2;
    const [y, c] = stops[k];
    pos.push(Math.cos(a) * R, y, Math.sin(a) * R);
    col.push(top[0] + (c[0] - top[0]) * f, top[1] + (c[1] - top[1]) * f, top[2] + (c[2] - top[2]) * f);
  };
  for (let i = 0; i < N; i++)
    for (let k = 0; k < stops.length - 1; k++) {
      at(i, k);
      at(i + 1, k);
      at(i + 1, k + 1);
      at(i, k);
      at(i + 1, k + 1);
      at(i, k + 1);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  g.computeBoundingSphere();
  const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, fog: false }));
  // (gives way to the sky itself as the night ends)
  m.userData.day = "fade";
  return m;
}

/** Decoded jet geometry (shared by every instance), its texture, and an instanced mesh lit like the surroundings: a
 * hemisphere (inside the hangar's fill / the apron's floods by height) and the model's albedo. */
let jetGeo: THREE.BufferGeometry | null = null;
const jetTex = { value: null as THREE.Texture | null };
export function jetMesh(m: MeshModel, a: Air, n: number, b: Builder): THREE.InstancedMesh {
  if (!jetGeo) {
    const { pos, nrm, uv, idx } = meshArrays(m);
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    g.setAttribute("normal", new THREE.BufferAttribute(nrm, 3));
    g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    g.computeBoundingSphere();
    jetGeo = g;
  }
  jetTex.value = null;
  // (the parked jet's own atlas, the same way up: it was turned over, which put every panel on the wrong part)
  if (typeof document !== "undefined")
    void loadImage(`models/arena/${m.tex}.webp`, { srgb: true, aniso: 4, arena: true })
      .then((t) => (jetTex.value = t))
      .catch(() => undefined);
  const sky = b.light([0, 10, 0], [0, 1, 0]);
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      ...airUniforms(a),
      ...DAY_U,
      map: jetTex,
      sky: { value: new THREE.Vector3(...sky) },
      flood: { value: new THREE.Vector3(...mul(lin("#d8e8ff"), 0.9)) },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv; varying vec3 vN; varying vec3 vW;
      void main() {
        vUv = uv;
        mat4 m = modelMatrix;
        #ifdef USE_INSTANCING
        m = m * instanceMatrix;
        #endif
        vN = normalize(mat3(m) * normal);
        vec4 w = m * vec4(position, 1.0); vW = w.xyz;
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 fogCol; uniform vec3 hazeCol; uniform float fogDensity;
      uniform sampler2D map; uniform vec3 sky; uniform vec3 flood;
      varying vec2 vUv; varying vec3 vN; varying vec3 vW;
      ${DAY_GLSL}
      ${DAY_ON_GLSL}
      void main() {
        vec3 alb = texture2D(map, vUv).rgb * 0.8;
        vec3 n = normalize(vN);
        // apron floods from above-front, the moon and sky, ground bounce
        float up = 0.5 + 0.5 * n.y;
        vec3 L = sky * up + flood * (0.35 * max(0.0, dot(n, normalize(vec3(-0.6, 0.7, 0.2)))) + 0.12 * up);
        L = mix(dayOn(n) + flood * 0.25 * up * dyLamp.x, L, dyKey.w);
        vec3 c = alb * L;
        // a hint of clear-coat sheen from the floods
        vec3 v = normalize(cameraPosition - vW);
        c += mix(dySky, flood, dyKey.w) * 0.08 * pow(1.0 - max(dot(n, v), 0.0), 4.0);
        float d = length(vW - cameraPosition);
        float f = 1.0 - exp(-fogDensity * max(d - 8.0, 0.0));
        gl_FragColor = vec4(mix(c, mix(fogCol, hazeCol, smoothstep(120.0, 600.0, d)), f), 1.0);
      }`,
  });
  const im = new THREE.InstancedMesh(jetGeo, mat, n);
  im.frustumCulled = false;
  return im;
}
