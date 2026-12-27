// The Stadium's hoop, its lights (the steel is the arena's: src/sim/arenas/battle.ts hoop()): an LED band in the
// channel of the ring's inner face, a pixel grid laid round it in whole pixels, and a ring of lamp blocks on each face.
// The chase climbs both sides from the foot and meets at the top, so the pattern has no seam; when a car goes through,
// everything flashes and a white wave runs up from the foot. Strengths: src/view/glow.ts.
import * as THREE from "three";
import { HOOP } from "../sim/arenas/battle.ts";
import { GLOW, glsl } from "./glow.ts";

/** Pixels round the band and across it (square ones, 10 cm), lamp blocks round each face. */
const NX = 432,
  NY = 12,
  BLOCKS = 72;
const SEG = 144;

export class HoopLights {
  mesh: THREE.Mesh;
  private u = { uTime: { value: 0 }, uFlash: { value: -10 } };

  constructor(accents: [string, string], fog: THREE.Color, fogDensity: number) {
    const pos: number[] = [],
      uv: number[] = [],
      kind: number[] = [];
    const { x, y, z, ri, ro, hw } = HOOP;
    /** A strip round the ring from (r0, z0) to (r1, z1); u runs once round from the foot, v across. */
    const strip = (r0: number, z0: number, r1: number, z1: number, k: number) => {
      const p = (i: number, r: number, dz: number) => {
        const a = (i / SEG) * Math.PI * 2;
        return [x + Math.sin(a) * r, y - Math.cos(a) * r, z + dz];
      };
      for (let i = 0; i < SEG; i++) {
        const A = p(i, r0, z0),
          B = p(i + 1, r0, z0),
          C = p(i + 1, r1, z1),
          D = p(i, r1, z1);
        const u0 = i / SEG,
          u1 = (i + 1) / SEG;
        pos.push(...A, ...B, ...C, ...A, ...C, ...D);
        uv.push(u0, 0, u1, 0, u1, 1, u0, 0, u1, 1, u0, 1);
        for (let j = 0; j < 6; j++) kind.push(k);
      }
    };
    const w = hw - 0.18;
    strip(ri + 0.09, -w, ri + 0.09, w, 0);
    const mid = (ri + ro) / 2 + 0.05;
    for (const s of [-1, 1]) strip(mid - 0.24, s * (hw + 0.02), mid + 0.24, s * (hw + 0.02), 1);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    geo.setAttribute("aKind", new THREE.Float32BufferAttribute(kind, 1));
    const col = (c: string) => new THREE.Color(c);
    this.mesh = new THREE.Mesh(
      geo,
      new THREE.ShaderMaterial({
        uniforms: {
          ...this.u,
          uA: { value: col(accents[0]) },
          uB: { value: col(accents[1]) },
          fogCol: { value: fog.clone().convertSRGBToLinear() },
          fogDensity: { value: fogDensity },
        },
        vertexShader: `attribute float aKind; varying vec2 vUv; varying float vK; varying float vD;
          void main(){ vUv = uv; vK = aKind; vec4 mv = modelViewMatrix * vec4(position, 1.0); vD = -mv.z;
            gl_Position = projectionMatrix * mv; }`,
        fragmentShader: `uniform float uTime; uniform float uFlash; uniform vec3 uA; uniform vec3 uB;
          uniform vec3 fogCol; uniform float fogDensity; varying vec2 vUv; varying float vK; varying float vD;
          // the picture at h (0 the foot, 1 the top, both sides alike): a comet of the first accent chasing over the second
          vec3 pic(float h, float c){
            float t = h * 5.0 - uTime * 0.9 - c;
            float f = 1.0 - fract(-t);
            float head = smoothstep(0.90, 0.95, f), tail = f * f;
            vec3 col = mix(uB * 0.9, uA * 1.6, smoothstep(0.35, 0.8, tail));
            col = mix(col, vec3(1.0, 0.93, 0.82) * 1.9, head);
            // a car through it: one flash, then a wave up from the foot
            float s = uTime - uFlash;
            float on = step(0.0, s) * step(s, 2.4);
            float strobe = exp(-s * 3.0) + 0.55 * exp(-s * 1.2) * step(0.5, fract(s * 7.0));
            float wave = exp(-pow((h - fract(s * 1.6) * 1.2) * 7.0, 2.0)) * exp(-s * 0.8);
            return mix(col, vec3(1.0, 0.95, 0.86) * 3.4, on * clamp(strobe + wave, 0.0, 1.0));
          }
          // the gaps between pixels, gone once a pixel is too small to show one
          float grid(vec2 p, vec2 gap){
            vec2 w = fwidth(p), d = abs(fract(p) - 0.5);
            vec2 m = 1.0 - smoothstep(0.5 - gap - w, 0.5 - gap + w, d);
            vec2 fade = smoothstep(0.25, 0.6, w);
            m = mix(m, 1.0 - 2.0 * gap, fade);
            return m.x * m.y;
          }
          void main(){
            vec3 c;
            if (vK < 0.5) {
              vec2 p = vUv * vec2(${NX}.0, ${NY}.0);
              vec2 q = floor(p) + 0.5;
              float h = 1.0 - abs(q.x / ${NX}.0 * 2.0 - 1.0);
              // chevrons: the middle rows run ahead
              float lead = -abs(q.y - ${(NY / 2).toFixed(1)}) / ${(NY / 2).toFixed(1)} * 0.3;
              c = pic(h, lead) * grid(p, vec2(0.12));
            } else {
              vec2 p = vec2(vUv.x * ${BLOCKS}.0, vUv.y);
              float h = 1.0 - abs((floor(p.x) + 0.5) / ${BLOCKS}.0 * 2.0 - 1.0);
              c = pic(h, 0.0) * grid(p, vec2(0.14, 0.08));
            }
            c = c * ${glsl(GLOW.sign * 1.9)} + 0.006;
            gl_FragColor = vec4(mix(c, fogCol, (1.0 - exp(-fogDensity * vD)) * 0.6), 1.0); }`,
        side: THREE.DoubleSide,
      }),
    );
  }
  /** A car is about to go through (called while it closes in: the first call counts). */
  flash(now: number): void {
    if (now - this.u.uFlash.value > 1) this.u.uFlash.value = now;
  }
  update(now: number): void {
    // (a new match starts the clock again)
    if (now < this.u.uFlash.value) this.u.uFlash.value = -10;
    this.u.uTime.value = now;
  }
}
