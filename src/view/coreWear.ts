// What the years have done to Atomic's reactor vessel (src/sim/arenas/atomicCore.ts), laid over its own plates: one draw,
// multiplied into the lit steel, nothing baked. Weld beads down and round the plates, plates replaced in another shade, the
// head's heat colours, rust run down from the closures, dirt climbing out of the shaft; damp and lime on the shield under it.
// Its coordinates go round the vessel once, so nothing in it comes back.
import * as THREE from "three";
import { ATOMIC_CORE } from "../sim/arenas/atomicCore.ts";
import { RAW } from "./caps.ts";
import { noiseTexture } from "./noise.ts";

export function makeCoreWear(fogDensity: number): THREE.Mesh {
  const C = ATOMIC_CORE;
  const pos: number[] = [],
    at: number[] = [],
    more: number[] = [];
  /** One strip round the vessel on its own facets: [radius, height] of its foot and its top; kind 0 concrete, 1 plate. */
  const strip = (r0: number, y0: number, r1: number, y1: number, yaw: number, kind: number, id: number) => {
    const long = Math.hypot(r1 - r0, y1 - y0);
    for (let i = 0; i < C.seg; i++)
      for (const [a, b] of [
        [0, 0],
        [1, 1],
        [1, 0],
        [0, 0],
        [0, 1],
        [1, 1],
      ]) {
        const t = (i + a) / C.seg;
        const w = Math.PI / 2 - t * Math.PI * 2 + (yaw * Math.PI) / 180;
        const r = (b ? r1 : r0) + 0.012;
        pos.push(Math.sin(w) * r, b ? y1 : y0, Math.cos(w) * r);
        at.push(t, b * long, long, b ? y1 : y0);
        more.push(kind, id);
      }
  };
  strip(C.shield.r, -21, C.shield.r, C.shield.y1, 0, 0, 0);
  C.strakes.forEach((s, i) => strip(s.r, s.y0, s.r, s.y1, s.yaw, 1, i + 1));
  strip(C.r, 6, C.head.r, C.head.y0, 4, 1, 6);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("aAt", new THREE.Float32BufferAttribute(at, 4));
  geo.setAttribute("aMore", new THREE.Float32BufferAttribute(more, 2));
  const mesh = new THREE.Mesh(
    geo,
    new THREE.ShaderMaterial({
      uniforms: { tNoise: { value: noiseTexture() }, fogDensity: { value: fogDensity } },
      vertexShader: `attribute vec4 aAt; attribute vec2 aMore; varying vec4 vA; flat varying vec2 vM; varying float vD;
        void main(){ vA = aAt; vM = aMore;
        vec4 mv = modelViewMatrix * vec4(position, 1.0); vD = -mv.z; gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `${RAW}uniform sampler2D tNoise; uniform float fogDensity;
        varying vec4 vA; flat varying vec2 vM; varying float vD;
        float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
        void main(){
          // t: once round is 1; up, down: metres from this strake's foot, from its top; y: the arena's height
          float t = vA.x, up = vA.y, down = vA.z - vA.y, y = vA.w, o = vM.y * 0.37;
          float px = length(vec2(dFdx(up), dFdy(up))) + 1e-4;
          vec4 n1 = texture2D(tNoise, vec2(t * 3.0, y / 13.0) + o), n2 = texture2D(tNoise, vec2(t * 13.0, y / 2.4) + o);
          vec4 st = texture2D(tNoise, vec2(t * 11.0, y / 23.0) + o * 1.7);
          float fine = texture2D(tNoise, vec2(t * 41.0, y / 0.8)).g;
          vec3 c;
          if (vM.x > 0.5) {
            // each plate its own age; one in six is a later one, in the primer it came in or fresher paint
            float p = t * 10.0, id = floor(p), h = hash(vec2(id, vM.y * 7.0 + 3.0)), g = hash(vec2(vM.y + 1.7, id * 3.0 + 5.0));
            c = vec3(0.74 + 0.3 * h) * mix(vec3(1.04, 1.0, 0.92), vec3(0.95, 1.0, 1.02), g);
            if (g > 0.83) c = h > 0.5 ? vec3(1.16, 1.15, 1.1) : vec3(0.6, 0.47, 0.38);
            // rust and dirt from the edge above, each run of its own length
            float run = smoothstep(0.56, 0.8, st.g * 0.75 + st.b * 0.25), far = 0.25 + 2.6 * st.r * st.r;
            c = mix(c, c * vec3(0.62, 0.42, 0.27), 0.85 * run * exp(-down / far));
            c *= 1.0 - 0.26 * smoothstep(0.48, 0.72, n1.g * 0.65 + n2.r * 0.35);
            // hands, ropes, hoses: the coat rubbed to its undercoat in patches
            c = mix(c, vec3(1.18, 1.14, 1.05) * (0.8 + 0.4 * fine), 0.5 * smoothstep(0.62, 0.72, n1.b * 0.4 + n2.g * 0.6));
            // welds: a rippled bead, dark at its toes, the plate burnt brown beside it
            float f = fract(p), v = min(f, 1.0 - f) * 3.1416, w = min(v, min(up, vM.y > 5.5 ? 9.0 : down));
            c = mix(c, c * vec3(0.68, 0.55, 0.42), 0.7 * exp(-w / 0.07) * (0.4 + 0.9 * n2.r));
            float bead = 1.0 - smoothstep(0.028, 0.034 + px, w), toe = (1.0 - smoothstep(0.034, 0.055 + px, w)) - bead;
            float along = v < min(up, down) ? up : t * 31.416;
            float rip = mix(0.5, 0.5 + 0.5 * sin(along * 130.0), clamp(0.016 / px - 0.3, 0.0, 1.0));
            c = mix(c, vec3(0.62, 0.58, 0.54) * (0.7 + 0.7 * rip), bead * clamp(0.05 / px, 0.0, 1.0));
            c *= 1.0 - 0.55 * max(toe, 0.0) * clamp(0.04 / px, 0.0, 1.0);
            // the head runs hot: straw, brown, then the blue of tempered steel, ragged and hotter on one side
            float hot = y + (n1.r - 0.5) * 2.4 + (st.g - 0.5) * 1.2 + 0.7 * sin(t * 6.2832 + 1.0);
            c = mix(c, c * vec3(1.02, 0.8, 0.5), smoothstep(3.4, 4.9, hot));
            c = mix(c, c * vec3(0.72, 0.6, 0.55), smoothstep(4.9, 5.9, hot));
            c = mix(c, vec3(0.36, 0.41, 0.52) * (0.8 + 0.4 * n2.g), 0.75 * smoothstep(5.8, 7.0, hot));
          } else {
            c = vec3(0.86 + 0.3 * n1.g);
            // damp in tongues, lime where it has dried, rust from the closure's studs
            c *= 1.0 - 0.45 * smoothstep(0.4, 0.62, n1.r * 0.6 + st.g * 0.4);
            c = mix(c, vec3(1.7, 1.68, 1.55), 0.55 * smoothstep(0.6, 0.74, st.b * 0.75 + n2.g * 0.25) * exp(-down / 5.0));
            c = mix(c, c * vec3(0.7, 0.42, 0.24), 0.9 * smoothstep(0.52, 0.76, st.g) * exp(-down / (0.6 + 3.5 * st.r * st.r)));
          }
          // what the shaft breathes out settles on it: thick at the bottom, in tongues up to the rim
          float soot = smoothstep(1.5, -9.0, y + (n1.r - 0.5) * 7.0 + (st.g - 0.5) * 5.0);
          c = mix(c, c * mix(vec3(0.5, 0.52, 0.44), vec3(0.3, 0.38, 0.24), n2.r), 0.85 * soot);
          c *= 1.0 - 0.4 * exp(-up / (0.05 + 0.22 * n2.g));
          gl_FragColor = vec4(mix(vec3(1.0), c, exp(-fogDensity * vD)), 1.0); }`,
      transparent: true,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendSrc: THREE.DstColorFactor,
      blendDst: THREE.ZeroFactor,
      blendEquation: THREE.AddEquation,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    }),
  );
  mesh.renderOrder = 1;
  mesh.matrixAutoUpdate = false;
  return mesh;
}
