// A car's lamps as others see them: two tail lights (brighter while it slows hard) with their red on the road behind,
// two headlights at the front. Additive quads on the body, so a car shows from any side against a dark arena; the
// light the headlights throw is the arena shader's (src/view/arenaView.ts).
import * as THREE from "three";
import { GLOW, glsl } from "./glow.ts";

const vert = `attribute vec3 aCol; attribute vec3 aMid; varying vec2 vUv; varying vec3 vC; varying float vFace;
  void main(){ vUv = uv * 2.0 - 1.0; vC = aCol;
    vec4 at = modelViewMatrix * vec4(aMid, 1.0);
    // (from 45 m on they stay the size they have there: a car far off is still two lights)
    vec4 mv = modelViewMatrix * vec4(aMid + (position - aMid) * clamp(-at.z / 45.0, 1.0, 3.0), 1.0);
    vFace = smoothstep(0.02, 0.5, dot(normalize(normalMatrix * normal), normalize(-mv.xyz)));
    gl_Position = projectionMatrix * mv; }`;
const mat = (frag: string, side: THREE.Side = THREE.FrontSide) =>
  new THREE.ShaderMaterial({
    uniforms: { k: { value: new THREE.Vector2(1, 1) } },
    vertexShader: vert,
    fragmentShader: `uniform vec2 k; varying vec2 vUv; varying vec3 vC; varying float vFace; void main(){ ${frag} }`,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side,
  });

function quads(list: { p: number[]; u: number[]; v: number[]; n: number[]; c: number[] }[]): THREE.BufferGeometry {
  const pos: number[] = [],
    nor: number[] = [],
    uv: number[] = [],
    col: number[] = [],
    mid: number[] = [],
    idx: number[] = [];
  for (const q of list) {
    const b = pos.length / 3;
    for (const [s, t] of [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ]) {
      pos.push(...[0, 1, 2].map((i) => q.p[i] + q.u[i] * s + q.v[i] * t));
      nor.push(...q.n);
      uv.push((s + 1) / 2, (t + 1) / 2);
      col.push(...q.c);
      mid.push(...q.p);
    }
    idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute("aCol", new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute("aMid", new THREE.Float32BufferAttribute(mid, 3));
  g.setIndex(idx);
  return g;
}

export class CarLamps {
  /** On the body (its own frame). */
  readonly lamps: THREE.Mesh;
  /** On the ground, under the contact shadow's transform (x right, y back). */
  readonly pool: THREE.Mesh;
  private k = new THREE.Vector2(1, 1);
  private speed = 0;
  private brake = 0;

  /** `box`: the body's bounds. */
  constructor(box: { min: THREE.Vector3; max: THREE.Vector3 }) {
    const w = (box.max.x - box.min.x) / 2,
      y = box.min.y + (box.max.y - box.min.y) * 0.44;
    const list = [];
    for (const s of [-1, 1]) {
      list.push({
        p: [s * w * 0.66, y, box.min.z - 0.03],
        u: [-0.5, 0, 0],
        v: [0, 0.22, 0],
        n: [0, 0, -1],
        c: [1, 0.07, 0],
      });
      list.push({
        p: [s * w * 0.62, y, box.max.z + 0.03],
        u: [0.55, 0, 0],
        v: [0, 0.4, 0],
        n: [0, 0, 1],
        c: [1, 0.86, 0.62],
      });
    }
    // a bright bar (the lens) in a soft halo
    const m = mat(`float r = length(vUv);
      float bar = smoothstep(0.62, 0.4, abs(vUv.x)) * smoothstep(0.3, 0.12, abs(vUv.y));
      float halo = pow(max(1.0 - r, 0.0), 2.0) * 0.5;
      float rear = step(vC.g, 0.5);
      gl_FragColor = vec4(vC * (bar * 1.3 + halo) * mix(k.y * ${glsl(GLOW.head)}, k.x * ${glsl(GLOW.tail)}, rear) * vFace, 1.0);`);
    m.uniforms.k.value = this.k;
    this.lamps = new THREE.Mesh(quads(list), m);
    this.lamps.renderOrder = 3;
    const pm = mat(`float r = length(vUv); float a = max(1.0 - r, 0.0); gl_FragColor = vec4(vC * a * a * k.x, 1.0);`);
    pm.uniforms.k.value = this.k;
    pm.polygonOffset = true;
    pm.polygonOffsetFactor = pm.polygonOffsetUnits = -4;
    this.pool = new THREE.Mesh(
      quads([{ p: [0, 4.1, 0], u: [2.3, 0, 0], v: [0, 2.6, 0], n: [0, 0, 1], c: [0.3, 0.012, 0.008] }]),
      pm,
    );
    this.pool.renderOrder = 2;
  }

  update(speed: number, dt: number): void {
    if (dt <= 0) return;
    const slowing = (this.speed - speed) / dt > 9 ? 1 : 0;
    this.speed = speed;
    this.brake += (slowing - this.brake) * Math.min(1, dt * 12);
    this.k.x = 1 + 1.6 * this.brake;
  }
}
