// What use has done to the ramps, laid over each one's own surface (view only; one draw an arena, multiplied into the lit
// ramp): the paint on Atomic's steel (its plates are bare in the texture; orange here, worn through where tyres run,
// chipped along the edges and the foot), hazard chevrons at a kicker's lip, rubber up the wheel tracks, dirt carried on at
// the foot. The boost ramps keep their own look.
import * as THREE from "three";
import { RAW } from "./caps.ts";
import { Mat, profile, type ArenaDef } from "../sim/arena.ts";
import { noiseTexture } from "./noise.ts";
import { COVER_GLSL } from "./paint.ts";

interface Look {
  /** The ramp's own mean brightness (linear): what a paint's colour is measured against. */
  base: number;
  /** Its coat (linear); none: as the texture has it. */
  coat?: [number, number, number];
  /** Hazard chevrons at the lip of its kickers. */
  lip?: boolean;
  /** Rubber, 0..1. */
  rubber: number;
  /** What the wheels carry on to it (a multiplier of what is there). */
  foot?: [number, number, number];
}
const LOOKS: Record<string, Look> = {
  atomic: { base: 0.16, coat: [0.6, 0.22, 0.014], lip: true, rubber: 0.8, foot: [0.62, 0.6, 0.58] },
  stadium: { base: 0.075, lip: true, rubber: 0.7, foot: [1.5, 0.8, 0.5] },
  melee: { base: 0.16, lip: true, rubber: 0.65 },
  downtown: { base: 0.2, lip: true, rubber: 0.6 },
  roadkill: { base: 0.2, lip: true, rubber: 0.75, foot: [1.25, 1.2, 1.1] },
  hirise: { base: 0.3, rubber: 0.6 },
  plaza: { base: 0.2, rubber: 0.5 },
  station: { base: 0.16, lip: true, rubber: 0.7, foot: [0.7, 0.66, 0.6] },
};

export function makeRampWear(def: ArenaDef, fogDensity: number): THREE.Mesh | null {
  const L = LOOKS[def.name];
  if (!L) return null;
  const pos: number[] = [],
    at: number[] = [],
    more: number[] = [],
    grid: number[] = [];
  let seed = 0;
  for (const p of def.prims) {
    if (p.t !== "ramp" || p.skin !== "ramp" || (p.topMat ?? Mat.Ramp) !== Mat.Ramp) continue;
    seed++;
    const shape = p.shape ?? "linear",
      n = shape === "linear" ? 1 : 10,
      base = p.base ?? 0;
    // (the same joints as the wedge's own, src/sim/arena.ts; clear of the edge beams)
    const hw = p.w / 2 - 0.15;
    const line: [number, number][] = [];
    for (let i = 0; i <= n; i++) line.push([-p.d / 2 + (p.d * i) / n, base + p.h * profile(shape, i / n)]);
    if (shape === "hump") line[n][1] = base;
    if (p.top) line.push([p.d / 2 + p.top, line[n][1]]);
    const run = [0];
    for (let i = 1; i < line.length; i++)
      run.push(run[i - 1] + Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]));
    const long = run[run.length - 1];
    const yaw = ((p.yaw ?? 0) * Math.PI) / 180,
      s = Math.sin(yaw),
      c = Math.cos(yaw);
    const lip = L.lip && shape === "kicker" ? 1 : 0;
    for (let i = 0; i < line.length - 1; i++)
      for (const [a, b] of [
        [1, 0],
        [-1, 0],
        [-1, 1],
        [1, 0],
        [-1, 1],
        [1, 1],
      ]) {
        const [z, y] = line[i + b],
          x = a * hw;
        pos.push(p.p[0] + c * x + s * z, p.p[1] + y + 0.012, p.p[2] - s * x + c * z);
        at.push(x, run[i + b], hw, long);
        more.push(seed * 0.37, lip);
        // (where the arena's shader has this spot among its plates, src/view/arenaView.ts paveL)
        grid.push(-x - c * p.p[0] + s * p.p[2], z + s * p.p[0] + c * p.p[2]);
      }
  }
  if (!pos.length) return null;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("aAt", new THREE.Float32BufferAttribute(at, 4));
  geo.setAttribute("aMore", new THREE.Float32BufferAttribute(more, 2));
  geo.setAttribute("aGrid", new THREE.Float32BufferAttribute(grid, 2));
  const rel = (v: number[]) => new THREE.Vector3(...v).divideScalar(L.base);
  const mesh = new THREE.Mesh(
    geo,
    new THREE.ShaderMaterial({
      defines: L.coat ? { COAT: "" } : {},
      uniforms: {
        tNoise: { value: noiseTexture() },
        fogDensity: { value: fogDensity },
        uCoat: { value: rel(L.coat ?? [0, 0, 0]) },
        uYellow: { value: rel([0.72, 0.42, 0.03]) },
        uBlack: { value: rel([0.018, 0.018, 0.018]) },
        uFoot: { value: new THREE.Vector3(...(L.foot ?? [1, 1, 1])) },
        uRubber: { value: L.rubber },
      },
      vertexShader: `attribute vec4 aAt; attribute vec2 aMore; attribute vec2 aGrid; varying vec4 vA; flat varying vec2 vM; varying float vD; varying vec2 vG;
        void main(){ vA = aAt; vM = aMore; vG = aGrid;
        vec4 mv = modelViewMatrix * vec4(position, 1.0); vD = -mv.z; gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `${RAW}uniform sampler2D tNoise; uniform float fogDensity; uniform vec3 uCoat; uniform vec3 uYellow;
        uniform vec3 uBlack; uniform vec3 uFoot; uniform float uRubber;
        varying vec4 vA; flat varying vec2 vM; varying float vD; varying vec2 vG;
        ${COVER_GLSL}
        void main(){
          vec2 p = vA.xy;
          float edge = vA.z - abs(p.x), up = vA.w - p.y, px = max(wide(p.x), wide(p.y));
          vec4 n1 = texture2D(tNoise, p / vec2(5.3, 17.0) + vM.x), n2 = texture2D(tNoise, p / 2.3 + vM.x);
          float n3 = texture2D(tNoise, p / 0.83 + 0.4).g;
          float streak = texture2D(tNoise, vec2(p.x / 4.1 + vM.x, p.y / 53.0)).b;
          // where the wheels go: up the middle most of all, a second line either side where the ramp has the room
          float x = p.x + (n1.r - 0.5) * 0.5;
          float a = (abs(x) - 0.82) / 0.36, b = (abs(abs(x) - 2.7) - 0.82) / 0.4;
          float track = exp(-a * a) + 0.55 * exp(-b * b);
          float f = n2.b * 0.45 + n3 * 0.33 + n2.g * 0.22;
          vec3 c = vec3(1.0);
          float worn = 0.1 + 0.62 * track * (0.35 + 0.9 * n1.g) + 0.4 * exp(-max(edge, 0.0) / 0.16) + 0.4 * exp(-p.y / 0.7) + 0.3 * exp(-up / 0.09);
          #ifdef COAT
          c = mix(vec3(1.0 + 0.2 * track), uCoat * (0.78 + 0.44 * n1.b), left(f, clamp(worn, 0.0, 1.0), px));
          // the plates (3 m): one in nine painted again, or with what was in the shop; rust out of the joints where it will
          vec2 q = vG / 3.0, id = floor(q), e = (0.5 - abs(fract(q) - 0.5)) * 3.0;
          float h = fract(sin(dot(id, vec2(12.7, 78.2)) + vM.x * 9.0) * 4375.5);
          c *= h > 0.945 ? vec3(1.2, 1.12, 1.0) : h > 0.89 ? vec3(0.66, 0.7, 0.8) : vec3(0.93 + 0.14 * h);
          float rust = exp(-min(e.x, e.y) / (0.04 + 0.3 * n2.g * n2.g)) * smoothstep(0.42, 0.68, n1.g * 0.6 + n2.r * 0.4);
          c = mix(c, vec3(0.75, 0.3, 0.12), 0.75 * max(rust, 0.6 * smoothstep(0.66, 0.78, n1.g * 0.55 + f * 0.45) * exp(-max(edge, 0.0) / 1.1)));
          #endif
          // the lip: chevrons a metre and a half deep, their points up the ramp, a line under them
          if (vM.y > 0.5) {
            float v = (up + abs(p.x)) / 1.3, w = wide(v);
            float band = lineIn(up - 0.75, 0.75, px) , rule = lineIn(up - 1.62, 0.05, px);
            vec3 sign = mix(uBlack, uYellow, max(stripes(v, w) * band, rule));
            c = mix(c, sign, max(band, rule) * left(f, clamp(worn * 0.8, 0.0, 1.0), px));
          }
          c *= 1.0 - uRubber * min(track, 1.0) * smoothstep(0.36, 0.72, streak * 0.6 + n1.r * 0.4) * (0.55 + 0.5 * n2.g);
          c = mix(c, c * uFoot, 0.85 * exp(-p.y / (1.2 + 2.6 * n1.g)) * smoothstep(0.25, 0.6, f));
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
  mesh.frustumCulled = false;
  return mesh;
}
