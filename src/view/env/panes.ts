// Window glass seen from outside (the Station's front, tower, arcades, the shops across the street): one draw, one-sided. It gives
// back the sky, the clouds and the sun as each pane hangs, a dark town below the horizon, and lets what is behind it through:
// little of it by day, when the room is darker than the street, nearly all by night.
import * as THREE from "three";
import { DAY_GLSL, DAY_U } from "../day/relight.ts";
import { airUniforms, FOG_GLSL, HASH_GLSL, type Air, type V3 } from "./kit.ts";

/** clear; ribbed or whitened, one sees light and no more; roof glass, dirty; still water; water that falls. */
export const GLASS = { clear: 0, frosted: 1, roof: 2, water: 3, fall: 4 } as const;
type Corner = [V3, number, number];

export class Panes {
  private pos: number[] = [];
  private nor: number[] = [];
  private uv: number[] = [];
  tri(a: Corner, b: Corner, c: Corner, n: V3, kind = 0): void {
    // (wound to face n)
    const [p, q, r] = [a[0], b[0], c[0]];
    const e = [q[0] - p[0], q[1] - p[1], q[2] - p[2]],
      f = [r[0] - p[0], r[1] - p[1], r[2] - p[2]];
    const s =
      (e[1] * f[2] - e[2] * f[1]) * n[0] + (e[2] * f[0] - e[0] * f[2]) * n[1] + (e[0] * f[1] - e[1] * f[0]) * n[2];
    for (const [v, x, y] of s < 0 ? [a, c, b] : [a, b, c]) {
      this.pos.push(...v);
      this.nor.push(...n);
      this.uv.push(x, y, kind);
    }
  }
  quad(a: Corner, b: Corner, c: Corner, d: Corner, n: V3, kind = 0): void {
    this.tri(a, b, c, n, kind);
    this.tri(a, c, d, n, kind);
  }
  mesh(a: Air, sky: V3, sun: V3, key: V3, time = { value: 0 }): THREE.Mesh {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute("aUv", new THREE.Float32BufferAttribute(this.uv, 3));
    g.computeBoundingSphere();
    const m = new THREE.ShaderMaterial({
      uniforms: {
        ...airUniforms(a),
        ...DAY_U,
        time,
        ownSky: { value: new THREE.Vector3(...sky) },
        ownSun: { value: new THREE.Vector3(...sun).normalize() },
        ownKey: { value: new THREE.Vector3(...key) },
      },
      transparent: true,
      depthWrite: false,
      vertexShader: `attribute vec3 aUv; varying vec3 vQ; varying vec3 vW; varying vec3 vN;
        void main() { vQ = aUv; vW = position; vN = normal; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }`,
      fragmentShader: /* glsl */ `
        ${FOG_GLSL}
        ${HASH_GLSL}
        ${DAY_GLSL}
        uniform float time; uniform vec3 ownSky; uniform vec3 ownSun; uniform vec3 ownKey;
        varying vec3 vQ; varying vec3 vW; varying vec3 vN;
        void main() {
          int kind = int(vQ.z + 0.5);
          vec3 v = vW - cameraPosition;
          float d = length(v);
          v /= d;
          // (each light in its own putty)
          vec2 cell = floor(vQ.xy / vec2(1.3, 1.6));
          float h = h21(cell + 3.0), h2 = h21(cell.yx + 11.0), still = 1.0 - smoothstep(40.0, 160.0, d);
          vec3 n = normalize(vN + (vec3(h, h2, h21(cell + 7.0)) - 0.5) * (kind == 3 ? 0.0 : 0.035) * still);
          float face = max(-dot(n, v), 0.0);
          float fr = 0.05 + 0.95 * pow(1.0 - face, 4.5);
          vec3 r = reflect(v, n);
          vec3 zen = mix(dySky, ownSky, dyKey.w), sunC = mix(dyKey.rgb, ownKey, dyKey.w), sunD = mix(dyDir, ownSun, dyKey.w);
          float cloud = smoothstep(0.45, 0.8, n2(r.xz / (max(r.y, 0.0) + 0.25) * 1.7 + 4.0));
          vec3 up = mix(hazeCol, zen * 0.85, smoothstep(0.0, 0.5, r.y)) + zen * 0.3 * cloud * smoothstep(0.02, 0.25, r.y);
          float az = atan(r.z, r.x) * 9.0;
          float roofs = 0.02 + 0.06 * h11(floor(az * 2.4) + 2.0);
          vec3 refl = mix(hazeCol * 0.22 + zen * 0.05, up, smoothstep(-0.02, 0.02, r.y - roofs));
          refl += sunC * pow(max(dot(r, sunD), 0.0), 260.0) * 2.0;
          // how much of the room gets out: the street is the brighter side by day
          float day = 1.0 - max(dyLamp.x, dyLamp.y * 0.6);
          float a = 0.1 + 0.38 * day + 0.06 * h;
          vec3 body = zen * (0.02 + 0.03 * h2);
          if (kind == 1) { a = 0.55; body = zen * 0.12 + vec3(1.0, 0.72, 0.4) * 0.35 * dyLamp.y; }
          else if (kind == 2) { a = 0.5; body = zen * (0.1 + 0.08 * n2(vQ.xy * 0.4)); fr *= 0.6; }
          else if (kind == 3) { a = 0.9; body = vec3(0.012, 0.03, 0.032) * (zen + 0.1); }
          else if (kind == 4) {
            float s = n2(vec2(vQ.x * 9.0, vQ.y * 1.6 + time * 5.0)) * 0.6 + n2(vec2(vQ.x * 23.0, vQ.y * 3.0 + time * 7.0)) * 0.4;
            a = 0.12 + 0.62 * smoothstep(0.35, 0.75, s);
            body = zen * 0.55 + sunC * 0.12 + vec3(0.5, 0.46, 0.38) * dyLamp.x;
            fr *= 0.25;
          }
          float o = clamp(a + fr, 0.0, 1.0);
          vec3 c = (refl * fr + body * a) / o;
          gl_FragColor = vec4(air(c, d), o);
        }`,
    });
    m.userData.day = "none";
    const o = new THREE.Mesh(g, m);
    o.userData.day = "none";
    o.renderOrder = 4;
    return o;
  }
}
