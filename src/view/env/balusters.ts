// The balusters of a long balustrade: one turned shape, drawn many times (the Station's parapet, terrace and windows' feet).
import * as THREE from "three";
import { DAY_GLSL, DAY_ON_GLSL, DAY_U } from "../day/relight.ts";
import { airUniforms, FOG_GLSL, HASH_GLSL, type Air, type Builder, type V3 } from "./kit.ts";
import { TURNED, type Turned } from "./masonry.ts";

export function balusters(
  list: Turned[],
  b: Builder,
  col: V3,
  a: Air,
  own: { sky: V3; ground: V3; sun: V3; key: V3 },
): THREE.Mesh {
  const g = new THREE.InstancedBufferGeometry();
  const S = 7,
    pos: number[] = [],
    nor: number[] = [],
    idx: number[] = [];
  TURNED.forEach(([r, y], i) => {
    const [r0, y0] = TURNED[Math.max(0, i - 1)],
      [r1, y1] = TURNED[Math.min(TURNED.length - 1, i + 1)];
    const l = Math.hypot(y1 - y0, r1 - r0) || 1;
    for (let k = 0; k <= S; k++) {
      const t = (k / S) * Math.PI * 2;
      pos.push(Math.cos(t) * r, y, Math.sin(t) * r);
      nor.push((Math.cos(t) * (y1 - y0)) / l, (r0 - r1) / l, (Math.sin(t) * (y1 - y0)) / l);
      if (i && k < S) {
        const [p, q] = [(i - 1) * (S + 1) + k, i * (S + 1) + k];
        idx.push(p, q, p + 1, p + 1, q, q + 1);
      }
    }
  });
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  g.setIndex(idx);
  const P = new Float32Array(list.length * 4),
    L = new Float32Array(list.length * 3);
  const box = new THREE.Box3();
  list.forEach((q, i) => {
    P.set([...q.p, q.h], i * 4);
    L.set(b.lampsAt([q.p[0] + q.n[0] * 0.3, q.p[1] + q.h / 2, q.p[2] + q.n[2] * 0.3], q.n), i * 3);
    box.expandByPoint(new THREE.Vector3(...q.p));
  });
  g.setAttribute("iP", new THREE.InstancedBufferAttribute(P, 4));
  g.setAttribute("iL", new THREE.InstancedBufferAttribute(L, 3));
  g.instanceCount = list.length;
  g.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
  g.boundingSphere.radius += 3;
  const v3 = (v: V3) => ({ value: new THREE.Vector3(...v) });
  const m = new THREE.ShaderMaterial({
    uniforms: {
      ...airUniforms(a),
      ...DAY_U,
      col: v3(col),
      ownSky: v3(own.sky),
      ownGround: v3(own.ground),
      ownSun: { value: new THREE.Vector3(...own.sun).normalize() },
      ownKey: v3(own.key),
    },
    vertexShader: /* glsl */ `
      attribute vec4 iP; attribute vec3 iL;
      varying vec3 vW; varying vec3 vN; varying vec3 vL; varying float vY;
      void main() {
        vW = iP.xyz + position * vec3(min(iP.w, 1.25), iP.w, min(iP.w, 1.25)); vN = normal; vL = iL; vY = position.y;
        gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      ${FOG_GLSL}
      ${HASH_GLSL}
      ${DAY_GLSL}
      ${DAY_ON_GLSL}
      uniform vec3 col; uniform vec3 ownSky; uniform vec3 ownGround; uniform vec3 ownSun; uniform vec3 ownKey;
      varying vec3 vW; varying vec3 vN; varying vec3 vL; varying float vY;
      void main() {
        vec3 n = normalize(vN);
        float up = 0.5 + 0.5 * n.y;
        vec3 own = ownSky * up + ownGround * (1.0 - up) + ownKey * max(dot(n, ownSun), 0.0);
        vec3 L = mix(dayOn(n), own, dyKey.w) * (0.62 + 0.38 * smoothstep(0.0, 0.3, vY) * smoothstep(1.02, 0.86, vY));
        float grime = 0.8 + 0.28 * n2(vW.xz * 1.7 + vW.y * 3.0);
        vec3 c = col * grime * (L + vL * dyLamp.x * (0.75 + 0.5 * max(-n.y, 0.0)));
        gl_FragColor = vec4(air(c, length(vW - cameraPosition)), 1.0);
      }`,
  });
  m.userData.day = "none";
  const o = new THREE.Mesh(g, m);
  o.userData.day = "none";
  return o;
}
