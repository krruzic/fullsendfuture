// What traffic and weather have done to the grating of Atomic's four bridges: one draw multiplied into the lit bars, worked
// out from where a spot is on the arena, over the panels and not by them. Bright lanes where cars run, dirt and rust from
// the kerbs in and out of some of the joints, soot toward the shaft, worn hazard paint at both ends; a few panels are
// newer, older or bent. The bars themselves are clean (tools/deck_tex.py).
import * as THREE from "three";
import { RAW } from "./caps.ts";
import { noiseTexture } from "./noise.ts";
import { COVER_GLSL } from "./paint.ts";

/** The decks (src/sim/arenas/battle.ts atomic()): from the apex's edge to the ramps' heads, half their width, their top. */
const R0 = 9.5,
  R1 = 32,
  HALF = 5,
  TOP = 10;

export function makeDeckWear(fogDensity: number): THREE.Mesh {
  const pos: number[] = [],
    at: number[] = [];
  for (let i = 0; i < 4; i++) {
    const s = [0, 1, 0, -1][i],
      c = [1, 0, -1, 0][i];
    for (const [a, b] of [
      [-1, 0],
      [1, 1],
      [1, 0],
      [-1, 0],
      [-1, 1],
      [1, 1],
    ]) {
      const x = a * HALF,
        r = b ? R1 : R0;
      pos.push(c * x + s * r, TOP + 0.012, -s * x + c * r);
      at.push(x, r);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("aAt", new THREE.Float32BufferAttribute(at, 2));
  const mesh = new THREE.Mesh(
    geo,
    new THREE.ShaderMaterial({
      uniforms: { tNoise: { value: noiseTexture() }, fogDensity: { value: fogDensity } },
      vertexShader: `attribute vec2 aAt; varying vec2 vA; varying vec2 vW; varying float vD;
        void main(){ vA = aAt; vW = position.xz;
        vec4 mv = modelViewMatrix * vec4(position, 1.0); vD = -mv.z; gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `${RAW}uniform sampler2D tNoise; uniform float fogDensity;
        varying vec2 vA; varying vec2 vW; varying float vD;
        ${COVER_GLSL}
        float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
        void main(){
          float edge = ${HALF.toFixed(1)} - abs(vA.x), r = vA.y, px = max(wide(vA.x), wide(vA.y));
          vec4 big = texture2D(tNoise, vW / 47.0 + 0.13), mid = texture2D(tNoise, vW.yx / 13.7 + 0.41);
          vec4 low = texture2D(tNoise, vW / 3.9 + 0.7);
          float f = low.b * 0.5 + low.g * 0.25 + texture2D(tNoise, vW / 0.9).g * 0.25;
          // along the bridge, drawn out: what wheels drag with them
          float drag = texture2D(tNoise, vec2(vA.x / 3.1 + dot(vW, vec2(0.017, 0.029)), r / 41.0)).g;
          vec3 c = vec3(0.56 + 0.3 * big.g + 0.24 * (mid.r - 0.5));
          // a few panels (3 x 1 m, every other row half a panel on: textures.json grate)
          vec2 q = vec2(vW.x / 3.0, vW.y); q.x += 0.5 * floor(q.y);
          vec2 id = floor(q), u = fract(q);
          float h = hash(id + 41.0);
          if (h > 0.955) c *= vec3(1.42, 1.44, 1.46);
          else if (h > 0.92) c *= vec3(0.66, 0.5, 0.38);
          else if (h > 0.895) c *= mix(0.42, 1.5, smoothstep(0.1, 0.9, u.x + 0.35 * (u.y - 0.5)));
          // the lanes: polished by tyres, wandering, never to the same width; dull between them
          float x = vA.x + (mid.g - 0.5) * 0.7 + (big.r - 0.5) * 1.1;
          float a = (abs(x) - 0.84) / (0.3 + 0.25 * mid.b), b = (abs(abs(x) - 2.3) - 0.84) / 0.4;
          float lane = exp(-a * a) + 0.4 * exp(-b * b) * smoothstep(0.35, 0.6, big.b);
          lane = min(lane, 1.0) * (0.35 + 0.9 * drag);
          c *= 1.0 + 1.15 * lane;
          // dirt and rust, in from the kerbs in tongues
          float reach = 0.35 + 2.3 * mid.r * mid.r + 0.5 * low.g;
          float in0 = exp(-max(edge - 0.3, 0.0) / reach);
          c *= 1.0 - 0.5 * in0 * (0.5 + 0.7 * low.r) * (1.0 - 0.7 * lane);
          float rust = smoothstep(0.42, 0.66, mid.g * 0.5 + f * 0.5 + 0.22 * in0 - 0.2 * lane);
          // and out of the joints, where water stands: not at every one
          vec2 e = (0.5 - abs(u - 0.5)) * vec2(3.0, 1.0);
          float seam = exp(-min(e.x, e.y) / (0.03 + 0.2 * low.g * low.g)) * smoothstep(0.5, 0.66, mid.b * 0.4 + big.a * 0.2 + low.r * 0.4);
          c = mix(c, c * vec3(1.02, 0.56, 0.31), clamp(rust * (0.25 + 0.75 * in0) + 0.8 * seam, 0.0, 0.9));
          // what the shaft breathes out
          float soot = smoothstep(25.0, 11.0, r + (mid.r - 0.5) * 9.0 + (low.g - 0.5) * 3.0);
          c *= mix(vec3(1.0), vec3(0.56, 0.56, 0.52), soot * (1.0 - 0.6 * lane));
          // (the painted kerb strip keeps most of its yellow)
          c = mix(c, vec3(0.62 + 0.45 * f), 0.75 * (1.0 - smoothstep(0.38, 0.42 + px, edge)));
          // hazard paint across both ends, gone where the lanes cross it
          float band = max(lineIn(r - 31.1, 0.6, px), lineIn(r - 10.5, 0.4, px));
          float v = (vA.x + r) / 1.1;
          vec3 sign = mix(vec3(0.16), vec3(2.6, 1.55, 0.14), stripes(v, wide(v)));
          c = mix(c, sign * (0.8 + 0.4 * mid.b), band * left(f, clamp(0.28 + 0.75 * lane + 0.25 * drag, 0.0, 1.0), px));
          gl_FragColor = vec4(mix(vec3(1.0), c, exp(-fogDensity * vD)), 1.0); }`,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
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
