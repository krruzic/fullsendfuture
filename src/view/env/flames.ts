// Open fires: tongues of flame on upright cards that turn to the view, drawn by noise that rises through them, and sparks going
// up. One draw for all of them, out of the battle's clock.
import * as THREE from "three";
import { glsl } from "../glow.ts";
import { noiseTexture } from "../noise.ts";

/** `at`: x, y, z of the foot, half its width, its height (m). */
export function flames(at: [number, number, number, number, number][], time: { value: number }): THREE.Mesh {
  const pos: number[] = [],
    uv: number[] = [],
    c: number[] = [];
  at.forEach(([x, y, z, w, h], k) => {
    // (three cards a fire, one behind the other as seen: the last is its sparks)
    for (let i = 0; i < 3; i++) {
      const sw = i === 2 ? w * 1.5 : w * (1 - 0.25 * i),
        sh = i === 2 ? h * 2.6 : h * (1 - 0.2 * i);
      for (const [a, b] of [
        [-1, 0],
        [1, 0],
        [1, 1],
        [-1, 0],
        [1, 1],
        [-1, 1],
      ]) {
        // prettier-ignore
        pos.push(x, y + b * sh, z);
        uv.push(a * sw, b, i === 2 ? 1 : 0);
        c.push(a, k * 3.7 + i * 1.9, i * 0.16 * w);
      }
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("aU", new THREE.Float32BufferAttribute(uv, 3));
  g.setAttribute("aC", new THREE.Float32BufferAttribute(c, 3));
  const m = new THREE.Mesh(
    g,
    new THREE.ShaderMaterial({
      uniforms: { time, tNoise: { value: noiseTexture() } },
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */ `
        attribute vec3 aU; attribute vec3 aC; varying vec3 vU; varying float vS;
        void main() {
          vec3 to = cameraPosition - position; to.y = 0.0;
          vec3 f = to / max(length(to), 0.01);
          vec3 p = position + vec3(f.z, 0.0, -f.x) * aU.x + f * aC.z;
          vU = vec3(aC.x, aU.y, aU.z); vS = aC.y;
          gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform float time; uniform sampler2D tNoise; varying vec3 vU; varying float vS;
        void main() {
          float x = vU.x, y = vU.y;
          if (vU.z > 0.5) {
            // sparks: one to a cell of a grid that climbs
            vec2 q = vec2(x * 5.0 + sin(y * 6.0 + time * 1.3 + vS) * 0.5, y * 9.0 - time * 2.2);
            vec2 i = floor(q), o = fract(q) - 0.5;
            float h = fract(sin(dot(i, vec2(127.1, 311.7)) + vS) * 43758.5);
            float s = step(0.86, h) * smoothstep(0.13, 0.02, length(o - vec2(h - 0.93, 0.0) * 4.0)) * (1.0 - y) * (1.0 - x * x);
            gl_FragColor = vec4(vec3(1.0, 0.5, 0.16) * s * ${glsl(3)}, 1.0);
            return;
          }
          float n = texture2D(tNoise, vec2(x * 0.16 + vS, y * 0.2 - time * 0.34)).g * 0.65 + texture2D(tNoise, vec2(x * 0.37 - vS, y * 0.45 - time * 0.72)).r * 0.35;
          // (wide at the foot, torn at the top)
          float body = 1.0 - abs(x + (n - 0.5) * 0.9 * y) * (1.0 + 1.5 * y * y);
          float f = body * 1.25 - y * 1.15 + (n - 0.5) * 1.7;
          float a = smoothstep(0.02, 0.5, f) * smoothstep(0.0, 0.08, y + 0.03);
          vec3 c = mix(vec3(0.9, 0.12, 0.01), vec3(1.0, 0.55, 0.12), smoothstep(0.1, 0.55, f));
          c = mix(c, vec3(1.0, 0.86, 0.5), smoothstep(0.6, 1.1, f));
          gl_FragColor = vec4(c * a * ${glsl(1.5)}, 1.0);
        }`,
    }),
  );
  m.material.userData.day = "none";
  m.userData.day = "none";
  m.userData.air = true;
  m.renderOrder = 3;
  return m;
}
