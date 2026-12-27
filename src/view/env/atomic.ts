// Atomic's surroundings: the arena is the reactor yard of a working power plant at night. A service road with
// sodium lamps rings it inside a security fence; beyond, the turbine hall (lit ribbon windows), the containment dome, a
// switchyard of transformers and gantries feeding transmission lines that march away on lattice pylons, three
// cooling towers on their leg rings venting lit steam, a banded stack, tank farms with pipe racks, warning beacons
// everywhere; a town's lights and more works on the horizon (rings) under a low, sodium-lit cloud deck.
// Everything solid is textured from the arena's own layers (data/textures.json atomic: shell, clad, tank, panel,
// asphalt, gravel, scrub ...) by world-space projection over the baked vertex light; the ground is one disc whose
// shader lays the materials out (apron, gravel, the ring road and its spurs with painted lines, pads, scrub) with
// noisy transitions and puts the lamps' pools on it. Also here, inside the walls but not solid: the lenses of the
// yard wall's lamps, the obstruction lights and steam of the two towers in the arena, the vapour in the shaft.
import * as THREE from "three";
import { GLOW } from "../glow.ts";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import {
  ATOMIC_BEACONS,
  ATOMIC_BOWL,
  ATOMIC_LAMPS,
  ATOMIC_PUMPS,
  ATOMIC_SUMPS,
  ATOMIC_TOWER_R,
} from "../../sim/arenas/battle.ts";
import { layerIndex, whenArenaArrays } from "../arenaTextures.ts";
import type { EnvCtx, Surround } from "../surround.ts";
import {
  airUniforms,
  Builder,
  cones,
  envGroup,
  FOG_GLSL,
  HASH_GLSL,
  lin,
  mul,
  puffs,
  rings,
  rng,
  sparks,
  wire,
  type Air,
  type Bake,
  type Lamp,
  type Spark,
  type V3,
} from "./kit.ts";
import { ENV_GLSL, envUniforms } from "./envTex.ts";

const TOWERS: [number, number, number][] = [
  [-250, 330, 1],
  [-60, 420, 1.1],
  [300, 300, 0.95],
];
const DOME = { x: -255, z: -150, r: 34, h: 38 };
const HALL = { x: 0, z: -245, w: 190, d: 56, h: 36 };
const YARD = { x: 245, z: -40 };
const STACK = { x: 150, z: -290 };
const FARM = { x: -140, z: -250 };
/** Ground starts at the wall's outer face. */
const R_IN = ATOMIC_BOWL.back - 0.6;
const ROAD = { r: 146, hw: 6 };
const FENCE_R = 178;
const N_LAMPS = 20;
/** Roads off the ring: [x0, z0, x1, z1]. */
const SPURS: [number, number, number, number][] = [
  [0, -146, 0, -208],
  [-150, -208, 190, -208],
  [150, -18, 208, -36],
  [-104, 104, -196, 262],
  [-150, -208, -330, -150],
  [-330, -150, -560, 80],
  [190, -208, 560, -330],
];

function gnd(x: number, z: number): number {
  const r = Math.hypot(x, z);
  return r < 420 ? 0 : ((r - 420) / 200) ** 2 * 20 * (0.6 + 0.4 * Math.sin(Math.atan2(z, x) * 3));
}

/** The static pieces' shader: baked vertex light times a layer of the arena's texture array, projected in world
 * space (tops from above, walls from the side, blended round curves); aLay = layer (-1: plain colour), metres. */
function yardMaterial(a: Air): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { ...airUniforms(a), ...envUniforms(), tAlb: { value: null }, ready: { value: 0 } },
    vertexShader: /* glsl */ `
      attribute vec4 aCol; attribute vec2 aLay; attribute vec4 aFac;
      varying vec4 vCol; varying vec2 vLay; varying vec3 vW; varying vec2 vQ;
      void main() {
        vCol = aCol; vLay = aLay; vQ = aFac.xy;
        vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz;
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */ `
      precision highp sampler2DArray;
      ${FOG_GLSL}
      ${HASH_GLSL}
      ${ENV_GLSL}
      uniform sampler2DArray tAlb; uniform float ready;
      varying vec4 vCol; varying vec2 vLay; varying vec3 vW; varying vec2 vQ;
      void main() {
        vec3 c = vCol.rgb;
        vec3 grain = envTex(vCol.a - 1.0, vQ);
        if (vLay.x < -0.5 && vCol.a > 0.5) c *= grain;
        if (vLay.x > -0.5 && vCol.a > 0.5) {
          vec3 N = normalize(cross(dFdx(vW), dFdy(vW)));
          float m = vLay.y;
          vec3 alb = vec3(0.36);
          if (ready > 0.5) {
            vec3 w = N * N;
            w = w * w;
            w /= w.x + w.y + w.z;
            vec3 t = texture(tAlb, vec3(vW.x / m, vW.z / m, vLay.x)).rgb * w.y;
            t += texture(tAlb, vec3(vW.z / m, -vW.y / m, vLay.x)).rgb * w.x;
            t += texture(tAlb, vec3(vW.x / m, -vW.y / m, vLay.x)).rgb * w.z;
            alb = t;
          }
          // macro variation: big soft blotches, so a tower or a hall wall is never one flat tone
          float mac = 0.8 + 0.4 * n2(vW.xz * 0.021 + vW.y * 0.033) * (0.6 + 0.8 * n2(vW.zy * 0.11 + vW.x * 0.07));
          c *= alb * 2.8 * mac;
        }
        float d = length(vW - cameraPosition);
        gl_FragColor = vec4(air(c, d), 1.0);
      }`,
  });
}

/** The ground: one disc from the wall's foot to the hills. */
function groundMesh(a: Air, lite: boolean): THREE.Mesh {
  const radii: number[] = [];
  for (let r = R_IN; r < 190; r += 8) radii.push(r);
  for (let r = 190; r < 430; r += 30) radii.push(r);
  for (let r = 430; r <= 640; r += 35) radii.push(r);
  const seg = 72;
  const pos: number[] = [],
    idx: number[] = [];
  radii.forEach((r) => {
    for (let i = 0; i < seg; i++) {
      const t = (i / seg) * Math.PI * 2;
      const x = Math.cos(t) * r,
        z = Math.sin(t) * r;
      pos.push(x, gnd(x, z), z);
    }
  });
  for (let k = 0; k < radii.length - 1; k++)
    for (let i = 0; i < seg; i++) {
      const p = k * seg + i,
        q = k * seg + ((i + 1) % seg);
      idx.push(p, q, p + seg, q, q + seg, p + seg);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeBoundingSphere();
  const L = (n: string) => layerIndex("atomic", n);
  const floods: THREE.Vector4[] = [],
    floodCol: THREE.Vector3[] = [];
  const flood = (x: number, z: number, h: number, col: V3) => {
    floods.push(new THREE.Vector4(x, z, h, 1));
    floodCol.push(new THREE.Vector3(...col));
  };
  const white = lin("#e8f0e0"),
    sodium = lin("#ffa040");
  for (const [x, z, s] of TOWERS)
    for (let k = 0; k < 3; k++) {
      const t = Math.atan2(-z, -x) + (k - 1) * 0.9;
      flood(x + Math.cos(t) * 78 * s, z + Math.sin(t) * 78 * s, 16, mul(white, 1.5));
    }
  flood(HALL.x - 50, HALL.z + HALL.d / 2 + 12, 14, mul(sodium, 1.6));
  flood(HALL.x + 50, HALL.z + HALL.d / 2 + 12, 14, mul(sodium, 1.6));
  flood(YARD.x - 10, YARD.z, 16, mul(white, 1.3));
  flood(DOME.x + 38, DOME.z + 38, 14, mul(white, 1.2));
  flood(FARM.x, FARM.z + 26, 14, mul(sodium, 0.7));
  flood(0, -186, 8, mul(white, 0.8));
  while (floods.length < 16) flood(0, 9000, 1, [0, 0, 0]);
  const m = new THREE.Mesh(
    g,
    new THREE.ShaderMaterial({
      uniforms: {
        ...airUniforms(a),
        tAlb: { value: null },
        ready: { value: 0 },
        LAY: { value: new THREE.Vector4(L("asphalt"), L("gravel"), L("floor"), L("scrub")) },
        SPUR: { value: SPURS.map((s) => new THREE.Vector4(...s)) },
        FLOOD: { value: floods },
        FLOODC: { value: floodCol },
        PAD: {
          value: [
            ...TOWERS.map(([x, z, s]) => new THREE.Vector3(x, z, 66 * s)),
            new THREE.Vector3(DOME.x, DOME.z, DOME.r + 10),
          ],
        },
        RECT: {
          value: [
            new THREE.Vector4(HALL.x - 8, HALL.z + 2, HALL.w / 2 + 26, HALL.d / 2 + 10),
            new THREE.Vector4(FARM.x, FARM.z, 52, 38),
            new THREE.Vector4(0, -190, 9, 7),
          ],
        },
        YARDR: { value: new THREE.Vector4(YARD.x - 4, YARD.z, 50, 56) },
      },
      vertexShader: /* glsl */ `
        varying vec3 vW;
        void main() { vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
      fragmentShader: /* glsl */ `
        precision highp sampler2DArray;
        ${FOG_GLSL}
        ${HASH_GLSL}
        uniform sampler2DArray tAlb; uniform float ready; uniform vec4 LAY;
        uniform vec4 SPUR[${SPURS.length}]; uniform vec4 FLOOD[16]; uniform vec3 FLOODC[16];
        uniform vec3 PAD[4]; uniform vec4 RECT[3]; uniform vec4 YARDR;
        varying vec3 vW;
        // a layer, with a rotated second sample blended in by noise: no visible repeat on the open ground
        vec3 lay(float l, vec2 p, float m, float nz) {
          if (ready < 0.5) return vec3(0.2);
          vec3 a = texture(tAlb, vec3(p / m, l)).rgb;
          ${lite ? "return a;" : "vec3 b = texture(tAlb, vec3(vec2(p.y, -p.x) / (m * 1.37) + 0.31, l)).rgb; return mix(a, b, smoothstep(0.35, 0.65, nz));"}
        }
        float box(vec2 p, vec4 r) { vec2 q = abs(p - r.xy) - r.zw; return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0); }
        void main() {
          vec2 p = vW.xz;
          float r = length(p), th = atan(p.y, p.x);
          float nA = n2(p * 0.045), nB = n2(p * 0.19 + 7.0), nC = n2(p * 0.9 + 3.0);
          float edge = (nB - 0.5) * 2.2 + (nC - 0.5) * 0.7;
          // roads: the ring and the spurs; s = metres along (for the dashes), dR = distance from the centre line
          float dR = abs(r - ${ROAD.r.toFixed(1)}), s = th * ${ROAD.r.toFixed(1)};
          for (int i = 0; i < ${SPURS.length}; i++) {
            vec2 a = SPUR[i].xy, b = SPUR[i].zw, ab = b - a;
            float len = length(ab);
            float t = clamp(dot(p - a, ab) / (len * len), 0.0, 1.0);
            float dd = length(p - a - ab * t);
            if (dd < dR) { dR = dd; s = t * len; }
          }
          float hw = ${ROAD.hw.toFixed(1)};
          float road = 1.0 - smoothstep(hw - 0.25, hw + 0.25, dR + edge * 0.18);
          // concrete: the apron at the wall, tower basins, the dome's ring, hall / farm / gatehouse slabs
          float dC = r - 133.0;
          for (int i = 0; i < 4; i++) dC = min(dC, length(p - PAD[i].xy) - PAD[i].z);
          for (int i = 0; i < 3; i++) dC = min(dC, box(p, RECT[i]));
          float conc = 1.0 - smoothstep(-0.5, 0.5, dC + edge * 0.35);
          // gravel inside the fence and in the switchyard, thinning into the scrub
          float dG = min(r - ${(FENCE_R + 4).toFixed(1)}, box(p, YARDR));
          dG = min(dG, dR - hw - 2.5);
          float grav = 1.0 - smoothstep(-2.0, 3.0, dG + edge * 2.2);
          // scrub: two scales of the layer over each other and a slow patchiness, so the open ground has no grid in it
          float nD = n2(p * 0.012 + 11.0);
          vec3 cS = lay(LAY.w, p, 9.0, nA) * mix(vec3(0.55, 0.6, 0.5), vec3(1.0, 1.02, 0.85), smoothstep(0.25, 0.75, nD * 0.6 + nB * 0.4));
          if (ready > 0.5) cS *= 0.55 + 1.5 * texture(tAlb, vec3(p.yx / 31.0 + 0.17, LAY.w)).g;
          vec3 cG = lay(LAY.y, p, 4.5, nA);
          vec3 cC = lay(LAY.z, p, 6.0, 0.0) * 1.15;
          vec3 cA = lay(LAY.x, p, 6.5, nA) * 0.9;
          vec3 c = mix(cS, cG, grav);
          c = mix(c, cC, conc);
          // dirt creeping onto the slabs' edges, a darker band where the gravel meets them
          c *= 1.0 - 0.3 * conc * smoothstep(-2.2, 0.0, dC + edge * 0.8);
          // the road: gravel spilt along its edges, a worn lighter track per lane, oil down the middle of each
          vec3 ra = cA * (0.92 + 0.16 * nA);
          float lane = abs(dR - hw * 0.5);
          ra *= 1.0 + 0.1 * (1.0 - smoothstep(0.5, 1.6, abs(lane - 0.9)));
          ra *= 1.0 - 0.16 * (1.0 - smoothstep(0.0, 0.7, lane)) * (0.4 + nB);
          float spill = smoothstep(hw - 1.5, hw, dR + edge * 0.5) * 0.55;
          ra = mix(ra, cG * 0.9, spill * nC);
          // paint: edge lines, a dashed centre line; worn through by the fine noise
          float aa = fwidth(dR) * 1.2;
          float ln = 1.0 - smoothstep(0.09, 0.09 + aa, abs(dR - (hw - 0.55)));
          float dash = step(fract(s / 9.0), 0.36);
          ln = max(ln, (1.0 - smoothstep(0.08, 0.08 + aa, dR)) * dash);
          ln *= smoothstep(0.25, 0.6, nC * 0.6 + nB * 0.6) * (1.0 - smoothstep(0.05, 0.6, aa));
          ra = mix(ra, vec3(0.62, 0.6, 0.5), ln * 0.8);
          c = mix(c, ra, road);
          // the fields past the works go dark and bare
          c = mix(c, cS * vec3(0.5, 0.6, 0.45), smoothstep(380.0, 470.0, r));
          c *= 0.75 + 0.5 * nA;
          // light: the night sky, the road's sodium lamps (their heads sit over the kerb), the works' floods
          vec3 L = vec3(0.075, 0.095, 0.1);
          float st = ${((Math.PI * 2) / N_LAMPS).toFixed(6)};
          float la = (floor(th / st) + 0.5) * st;
          vec2 lp = vec2(cos(la), sin(la)) * 155.2;
          float d2 = dot(p - lp, p - lp);
          L += vec3(1.0, 0.36, 0.05) * 2.6 / pow(1.0 + d2 / 110.0, 1.6);
          for (int i = 0; i < 16; i++) {
            vec2 q = p - FLOOD[i].xy;
            float h2 = FLOOD[i].z * FLOOD[i].z;
            L += FLOODC[i] / pow(1.0 + dot(q, q) / (h2 * 4.0), 1.5);
          }
          // contact shade at the wall's foot and under the towers' shells
          float ao = smoothstep(0.0, 5.0, r - ${R_IN.toFixed(1)});
          for (int i = 0; i < 3; i++) ao *= 0.35 + 0.65 * smoothstep(-8.0, 3.0, length(p - PAD[i].xy) - PAD[i].z + 8.0);
          c *= L * (0.45 + 0.55 * ao) * 2.6;
          // the road's lamps in the damp asphalt and on the slabs
          {
            float dist = length(vW - cameraPosition);
            vec3 vd = (vW - cameraPosition) / dist, rd = reflect(vd, vec3(0.0, 1.0, 0.0));
            float t = 10.0 / max(rd.y, 0.03);
            vec2 m = p + rd.xz * t;
            float ma = (floor(atan(m.y, m.x) / st) + 0.5) * st;
            vec2 md = m - vec2(cos(ma), sin(ma)) * 155.2;
            float s2 = pow(0.8 + 0.1 * t, 2.0);
            float gl = max(road, conc * 0.5) * (0.35 + 0.65 * nB) * (1.0 - smoothstep(120.0, 220.0, dist));
            c += gl * vec3(1.0, 0.36, 0.05) * 5.0 * exp(-dot(md, md) / s2) * min(1.0, 2.5 / s2 + 0.12) * (0.12 + pow(1.0 - max(-vd.y, 0.0), 4.0));
          }
          gl_FragColor = vec4(air(c, length(vW - cameraPosition)), 1.0);
        }`,
    }),
  );
  return m;
}

/** The beacons' beams in the air: per beacon two opposite beams turning about its axis (the same phase as the arena
 * shader's light), each a flat and an upright additive blade that widens and fades along its length. One draw. */
function beaconBeams(
  list: { p: V3; phase: number }[],
  rate: number,
  col: V3,
  len: number,
  a: Air,
  time: { value: number },
): THREE.Mesh {
  const ctr: number[] = [],
    par: number[] = [];
  for (const b of list)
    for (const sign of [-1, 1])
      for (const plane of [0, 1])
        for (const [t, w] of [
          [0, -1],
          [1, -1],
          [1, 1],
          [0, -1],
          [1, 1],
          [0, 1],
        ]) {
          ctr.push(...b.p, b.phase);
          par.push(t, w, plane, sign);
        }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(new Float32Array((ctr.length / 4) * 3), 3));
  g.setAttribute("aC", new THREE.Float32BufferAttribute(ctr, 4));
  g.setAttribute("aQ", new THREE.Float32BufferAttribute(par, 4));
  const m = new THREE.Mesh(
    g,
    new THREE.ShaderMaterial({
      uniforms: {
        ...airUniforms(a, 0.6),
        time,
        uK: { value: new THREE.Vector2(rate, len) },
        uCol: { value: new THREE.Vector3(...col).multiplyScalar(GLOW.cone) },
      },
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */ `
        attribute vec4 aC; attribute vec4 aQ; uniform float time; uniform vec2 uK;
        varying vec2 vQ; varying float vD;
        void main() {
          float ph = time * uK.x + aC.w;
          vec3 dir = vec3(sin(ph), -0.06, cos(ph)) * aQ.w;
          float hw = mix(0.1, 0.75, aQ.x) * aQ.y;
          vec3 p = aC.xyz + dir * (aQ.x * uK.y) + (aQ.z < 0.5 ? vec3(dir.z, 0.0, -dir.x) : vec3(0.0, 1.0, 0.0)) * hw;
          vQ = aQ.xy;
          vec4 mv = viewMatrix * modelMatrix * vec4(p, 1.0);
          vD = -mv.z;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        ${FOG_GLSL}
        uniform vec3 uCol; varying vec2 vQ; varying float vD;
        void main() {
          float w = max(1.0 - vQ.y * vQ.y, 0.0);
          float fall = pow(max(1.0 - vQ.x, 0.0), 1.7) * smoothstep(0.0, 0.03, vQ.x);
          float f = 1.0 - exp(-fogDensity * max(vD - 8.0, 0.0));
          gl_FragColor = vec4(uCol * w * w * fall * (1.0 - f) * smoothstep(1.0, 6.0, vD), 1.0);
        }`,
    }),
  );
  m.frustumCulled = false;
  m.renderOrder = 3;
  m.userData.air = true;
  return m;
}

export function atomic(c: EnvCtx): Surround {
  const root = envGroup();
  c.air.haze = lin("#4a4a36");
  c.air.density *= 0.32;
  const R = rng(4);
  const sodium = lin("#ffa040"),
    white = lin("#e8f0e0");
  const lamps: Lamp[] = [];
  const lights: Spark[] = [];
  // the service road's lamps
  for (let i = 0; i < N_LAMPS; i++) {
    const a = ((i + 0.5) / N_LAMPS) * Math.PI * 2;
    lamps.push({ p: [Math.cos(a) * 158, 11, Math.sin(a) * 158], col: mul(sodium, 30), r: 6 });
  }
  // floods washing up the towers, the hall, the yard, the dome, the farm
  for (const [x, z, s] of TOWERS)
    for (let k = 0; k < 5; k++) {
      const t = Math.atan2(-z, -x) + (k - 2) * 0.62;
      lamps.push({
        p: [x + Math.cos(t) * 84 * s, 4, z + Math.sin(t) * 84 * s],
        col: mul(white, 13 * s),
        r: 30,
      });
    }
  lamps.push({ p: [HALL.x - 50, 10, HALL.z + HALL.d / 2 + 16], col: mul(white, 14), r: 16 });
  lamps.push({ p: [HALL.x + 50, 10, HALL.z + HALL.d / 2 + 16], col: mul(white, 14), r: 16 });
  lamps.push({ p: [YARD.x - 20, 12, YARD.z], col: mul(white, 50), r: 12 });
  lamps.push({ p: [DOME.x + 42, 5, DOME.z + 42], col: mul(white, 34), r: 16 });
  lamps.push({ p: [DOME.x + 55, 5, DOME.z - 10], col: mul(white, 24), r: 16 });
  lamps.push({ p: [FARM.x, 12, FARM.z + 30], col: mul(lin("#ffd8a0"), 5), r: 14 });
  lamps.push({ p: [STACK.x - 14, 4, STACK.z + 14], col: mul(white, 30), r: 14 });
  const bake: Bake = {
    sky: mul(lin("#7a8a88"), 2.6),
    ground: mul(lin("#8a6a3c"), 1.6),
    lamps,
    fill: mul(lin("#90a8a0"), 0.05),
  };
  // one builder per texture layer (-1: plain colour), merged into six sector draws
  const layers: { b: Builder; l: number; m: number }[] = [];
  const tex = (name: string | null, m = 4): Builder => {
    const b = new Builder(bake);
    layers.push({ b, l: name ? layerIndex("atomic", name) : -1, m });
    return b;
  };
  const b = tex(null),
    shell = tex("shell", 16),
    clad = tex("clad", 8),
    conc = tex("panel", 7),
    tank = tex("tank", 6),
    plate = tex("plate", 4),
    mach = tex("machine", 5);
  const steel = lin("#4a4e50"),
    galv = mul(lin("#8a9090"), 0.22),
    dark = lin("#1a1c1c"),
    wht: V3 = [1, 1, 1];

  // lamp posts on the road: a tapered post, an arm over the kerb, the head
  for (const L of lamps.slice(0, N_LAMPS)) {
    const [x, , z] = L.p;
    const a = Math.atan2(z, x);
    const cx = Math.cos(a),
      cz = Math.sin(a);
    b.bar([x, 0, z], [x, 1.2, z], 0.3, galv, true);
    b.bar([x, 1.2, z], [x, 10.6, z], 0.16, galv, true);
    b.bar([x, 10.6, z], [x - cx * 2.6, 10.9, z - cz * 2.6], 0.1, galv, true);
    b.bar([x - cx * 2.0, 10.78, z - cz * 2.0], [x - cx * 3.2, 10.78, z - cz * 3.2], 0.24, mul(galv, 0.6), true);
    lights.push({ p0: [x - cx * 2.8, 10.45, z - cz * 2.8], col: mul(sodium, 3), size: 1.3 });
  }
  // security fence: posts with outriggers, rails, a mesh veil (dark, see-through at this distance), a gatehouse
  // with barriers on the gate road
  const NP = 150;
  const fcol = mul(lin("#7a8078"), 0.3);
  for (let i = 0; i < NP; i++) {
    const a0 = (i / NP) * Math.PI * 2,
      a1 = ((i + 1) / NP) * Math.PI * 2;
    const gate = (t: number) => Math.abs(Math.cos(t) * FENCE_R) < 7 && Math.sin(t) < 0;
    const p0: V3 = [Math.cos(a0) * FENCE_R, 0, Math.sin(a0) * FENCE_R],
      p1: V3 = [Math.cos(a1) * FENCE_R, 0, Math.sin(a1) * FENCE_R];
    b.bar(p0, [p0[0], 3.4, p0[2]], 0.07, fcol, true);
    b.bar([p0[0], 3.4, p0[2]], [p0[0] * 1.004, 4.0, p0[2] * 1.004], 0.05, fcol, true);
    if (gate(a0) && gate(a1)) continue;
    for (const y of [0.15, 1.7, 3.3]) b.bar([p0[0], y, p0[2]], [p1[0], y, p1[2]], 0.035, fcol, true);
    b.bar([p0[0] * 1.004, 3.95, p0[2] * 1.004], [p1[0] * 1.004, 3.95, p1[2] * 1.004], 0.02, fcol, true);
    // the mesh: thin diagonals (a coarse diamond that reads as chain-link from the arena)
    for (let k = 0; k < 4; k++) {
      const t0 = k / 4,
        t1 = (k + 1) / 4;
      const q = (t: number, y: number): V3 => [p0[0] + (p1[0] - p0[0]) * t, y, p0[2] + (p1[2] - p0[2]) * t];
      b.bar(q(t0, 0.15), q(t1, 3.3), 0.012, fcol, true);
      b.bar(q(t0, 3.3), q(t1, 0.15), 0.012, fcol, true);
    }
  }
  conc.box(-9, 0, -190, 7, 3.4, 5, 0, lin("#c8c8b8"));
  b.box(-9, 3.4, -190, 8.4, 0.35, 6.4, 0, dark);
  b.box(-9, 1.3, -187.45, 4.6, 1.5, 0.1, 0, mul(lin("#ffd8a0"), 1.6), { emit: true, faces: "Z" });
  b.box(-5.45, 1.3, -190, 0.1, 1.5, 3, 0, mul(lin("#ffd8a0"), 1.6), { emit: true, faces: "X" });
  for (const sx of [-1, 1]) {
    // barrier arms across each lane, red / white
    b.box(sx * 5.4, 0, -181, 0.5, 1.2, 0.5, 0, lin("#c8c8b8"));
    for (let k = 0; k < 5; k++)
      b.box(sx * (4.7 - k * 1.0), 1.0, -181, 1.0, 0.16, 0.12, 0, k % 2 ? [0.6, 0.04, 0.03] : [0.7, 0.7, 0.66], {
        emit: true,
      });
  }
  lights.push({ p0: [-5.2, 3.9, -187.2], col: [3, 1.6, 0.2], size: 0.5, blink: 0.8, duty: 0.5 });

  // turbine hall: a concrete plinth, profiled cladding above, a lit ribbon of glazing between piers, roller doors,
  // a clerestory along the ridge, roof vents; the lower annexe (offices: lit windows) at its west end
  const hallC = lin("#a8b0a0");
  const z0 = HALL.z + HALL.d / 2;
  conc.box(HALL.x, 0, HALL.z, HALL.w, 6, HALL.d, 0, lin("#b0b0a4"), { faces: "xXzZ" });
  clad.box(HALL.x, 6, HALL.z, HALL.w, HALL.h - 6, HALL.d, 0, hallC, { top: mul(hallC, 0.45) });
  b.box(HALL.x, HALL.h, HALL.z, HALL.w + 1.2, 0.8, HALL.d + 1.2, 0, mul(steel, 0.6));
  const glow = mul(lin("#ffd8a0"), 0.5),
    glowC = mul(lin("#d8e8d0"), 0.45);
  const bays = 16,
    bw = HALL.w / bays;
  for (let i = 0; i < bays; i++) {
    const x = HALL.x - HALL.w / 2 + (i + 0.5) * bw;
    // piers between the bays, the glazing set back between them; some bays dimmer (machines in front of the glass)
    conc.box(x - bw / 2, 0, z0 + 0.4, 1.4, HALL.h - 1, 0.8, 0, lin("#b0b0a4"), { faces: "xXZ" });
    const k = 0.55 + 0.45 * R();
    b.box(x, 15, z0 + 0.06, bw - 1.6, 13, 0.1, 0, mul(i % 5 === 2 ? glowC : glow, k), { emit: true, faces: "Z" });
    for (const y of [18.2, 21.5, 24.8])
      b.box(x, y, z0 + 0.14, bw - 1.6, 0.22, 0.1, 0, dark, { emit: true, faces: "Z" });
    for (const dx of [-0.25, 0.25])
      b.box(x + dx * bw, 15, z0 + 0.14, 0.2, 13, 0.1, 0, dark, { emit: true, faces: "Z" });
    // roller doors in a few bays (hazard plate), a lamp over each
    if (i % 4 === 1) {
      plate.box(x, 0, z0 + 0.12, bw - 3, 9, 0.2, 0, mul(wht, 0.8), { faces: "Z" });
      lights.push({ p0: [x, 10.2, z0 + 1.2], col: mul(sodium, 2.2), size: 0.9 });
    }
  }
  conc.box(HALL.x + HALL.w / 2, 0, z0 + 0.4, 1.4, HALL.h - 1, 0.8, 0, lin("#b0b0a4"), { faces: "xXZ" });
  clad.box(HALL.x, HALL.h + 0.8, HALL.z, HALL.w - 24, 5, 12, 0, mul(hallC, 0.8), { top: mul(hallC, 0.4) });
  b.box(HALL.x, HALL.h + 2.2, HALL.z + 6.06, HALL.w - 28, 2.4, 0.1, 0, mul(glowC, 0.8), { emit: true, faces: "Z" });
  for (let i = 0; i < 20; i++)
    b.box(HALL.x - (HALL.w - 28) / 2 + ((HALL.w - 28) * i) / 19, HALL.h + 2.2, HALL.z + 6.12, 0.3, 2.4, 0.1, 0, dark, {
      emit: true,
      faces: "Z",
    });
  for (let i = 0; i < 7; i++) {
    const x = HALL.x - 78 + i * 26;
    b.lathe(
      x,
      HALL.z - 14,
      [
        [1.6, HALL.h],
        [1.6, HALL.h + 4],
        [2.4, HALL.h + 4.6],
        [2.4, HALL.h + 5.6],
      ],
      10,
      mul(steel, 1.4),
      { top: dark },
    );
  }
  const ax = HALL.x - HALL.w / 2 - 16;
  conc.box(ax, 0, HALL.z + 8, 32, 20, 38, 0, lin("#b8b8ac"), { top: lin("#4a4a44") });
  for (let fl = 0; fl < 4; fl++)
    for (let i = 0; i < 7; i++) {
      const lit = R() < 0.55;
      const col = lit ? mul(R() < 0.7 ? glow : glowC, 0.5 + 0.5 * R()) : mul(lin("#141a1c"), 1);
      b.box(ax - 12.6 + i * 4.2, 3.2 + fl * 4.4, HALL.z + 27.06, 3.2, 1.9, 0.1, 0, col, { emit: true, faces: "Z" });
      if (i < 6)
        b.box(ax + 16.06, 3.2 + fl * 4.4, HALL.z - 6 + i * 5.4, 0.1, 1.9, 3.6, 0, lit ? mul(glow, 0.6) : dark, {
          emit: true,
          faces: "X",
        });
    }
  for (const sx of [-1, 1])
    lights.push({
      p0: [HALL.x + (sx * HALL.w) / 2, HALL.h + 1.6, z0],
      col: [3, 0.15, 0.05],
      size: 0.6,
      blink: 0.5,
      duty: 0.4,
    });

  // containment dome: drum with buttresses, a ring beam and gallery, the dome; an equipment hatch, a lit door
  const domeC = lin("#c0bcb0");
  shell.lathe(
    DOME.x,
    DOME.z,
    [
      [DOME.r, -1],
      [DOME.r, DOME.h * 0.5],
      [DOME.r, DOME.h],
    ],
    40,
    domeC,
  );
  conc.lathe(
    DOME.x,
    DOME.z,
    [
      [DOME.r + 1.0, DOME.h - 1.4],
      [DOME.r + 1.0, DOME.h + 1],
    ],
    40,
    mul(domeC, 0.75),
    { top: mul(domeC, 0.5) },
  );
  const dp: [number, number][] = [];
  for (let k = 0; k <= 10; k++) {
    const t = (k / 10) * (Math.PI / 2);
    dp.push([Math.cos(t) * DOME.r + 0.01, DOME.h + Math.sin(t) * DOME.r * 0.75]);
  }
  shell.lathe(DOME.x, DOME.z, dp, 40, domeC);
  for (let k = 0; k < 12; k++) {
    const t = (k / 12) * Math.PI * 2;
    conc.box(
      DOME.x + Math.cos(t) * (DOME.r + 0.6),
      0,
      DOME.z + Math.sin(t) * (DOME.r + 0.6),
      2.4,
      DOME.h - 1.4,
      1.6,
      -t + Math.PI / 2,
      mul(domeC, 0.9),
    );
  }
  {
    const t = Math.PI / 4;
    const hx = DOME.x + Math.cos(t) * (DOME.r + 0.3),
      hz = DOME.z + Math.sin(t) * (DOME.r + 0.3);
    plate.box(hx, 8, hz, 9, 9, 1.2, -t + Math.PI / 2, mul(wht, 0.8));
    b.box(hx + 7 * Math.sin(t), 0, hz - 7 * Math.cos(t), 2.2, 3, 1.0, -t + Math.PI / 2, mul(sodium, 1.3), {
      emit: true,
    });
  }
  lights.push({
    p0: [DOME.x, DOME.h + DOME.r * 0.75 + 1, DOME.z],
    col: [4, 0.2, 0.05],
    size: 1.2,
    blink: 0.6,
    duty: 0.35,
  });

  // cooling towers: hyperboloid shells on rings of raking legs over a basin, a dark throat, a walkway band and red
  // lamps at mid height and round the lip; steam from each
  const shellC = lin("#d0d0c4");
  const steamSrc: Parameters<typeof puffs>[1] = [];
  const SEG = c.lite ? 32 : 48;
  for (const [x, z, s] of TOWERS) {
    const H = 150 * s,
      rb = 58 * s,
      y0 = 9 * s;
    const NP2 = 16;
    const rAt = (t: number) =>
      rb * (0.56 + (0.44 * Math.abs(t - 0.78) ** 1.6) / 0.78 ** 1.6) + (t > 0.78 ? rb * 0.06 * (t - 0.78) : 0);
    const prof: [number, number][] = [];
    for (let k = 0; k <= NP2; k++) {
      const t = k / NP2;
      prof.push([rAt(t) * (1 - 0.03 * (1 - t)), y0 + t * (H - y0)]);
    }
    shell.lathe(x, z, prof, SEG, shellC);
    const top = prof[prof.length - 1];
    // the lip: a thickened ring, the inner wall seen over it
    conc.lathe(
      x,
      z,
      [
        [top[0] + 0.5, H - 2.4],
        [top[0] + 0.5, H + 0.4],
      ],
      SEG,
      mul(shellC, 0.7),
    );
    b.lathe(
      x,
      z,
      [
        [top[0] - 1.2, H + 0.4],
        [top[0] - 1.2, H - 24],
      ],
      SEG,
      mul(shellC, 0.16),
    );
    // stiffening rings on the shell
    for (const t of [0.3, 0.55]) {
      const rr = rAt(t) * (1 - 0.03 * (1 - t)) + 0.25,
        y = y0 + t * (H - y0);
      conc.lathe(
        x,
        z,
        [
          [rr, y - 0.6],
          [rr, y + 0.6],
        ],
        SEG,
        mul(shellC, 0.8),
      );
    }
    // the dark opening behind the legs, the legs (V pairs), the basin's kerb
    b.lathe(
      x,
      z,
      [
        [rb * 0.93, 0],
        [rb * 0.93, y0 + 0.2],
      ],
      SEG,
      mul(dark, 0.3),
    );
    const NL = c.lite ? 20 : 32;
    for (let k = 0; k < NL; k++) {
      const t0 = (k / NL) * Math.PI * 2,
        tm = ((k + 0.5) / NL) * Math.PI * 2,
        t1 = ((k + 1) / NL) * Math.PI * 2;
      const foot: V3 = [x + Math.cos(tm) * (rb + 2.5), 0, z + Math.sin(tm) * (rb + 2.5)];
      for (const t of [t0, t1])
        conc.bar(foot, [x + Math.cos(t) * rb * 0.99, y0 + 0.4, z + Math.sin(t) * rb * 0.99], 0.55 * s, shellC);
    }
    conc.lathe(
      x,
      z,
      [
        [rb + 5, 0],
        [rb + 5, 1.2],
        [rb + 4, 1.2],
      ],
      SEG,
      mul(shellC, 0.8),
    );
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2;
      lights.push({
        p0: [x + Math.cos(a) * top[0], H + 1.2, z + Math.sin(a) * top[0]],
        col: [4, 0.15, 0.05],
        size: 1.3,
        blink: 0.45,
        duty: 0.5,
        phase: 0,
      });
      const rm = rAt(0.55) + 0.6;
      lights.push({
        p0: [x + Math.cos(a + 0.39) * rm, y0 + 0.55 * (H - y0) + 1.2, z + Math.sin(a + 0.39) * rm],
        col: [3, 0.12, 0.04],
        size: 1.0,
      });
    }
    steamSrc.push({
      p: [x, H - 6, z],
      r: top[0] * 0.95,
      h: 230,
      n: c.lite ? 30 : 56,
      col: mul(lin("#8a9490"), 0.42),
      lit: mul(lin("#d8c8a8"), 0.62),
    });
  }
  // the stack: red / white bands, platforms, lamps
  for (let k = 0; k < 14; k++) {
    const y0 = k * 10;
    const band = k >= 10 && k % 2 === 0 ? lin("#c03a22") : k >= 10 ? lin("#e8e4dc") : lin("#b0aca0");
    conc.lathe(
      STACK.x,
      STACK.z,
      [
        [5.5 - k * 0.15, y0],
        [5.5 - (k + 1) * 0.15, y0 + 10],
      ],
      16,
      band,
    );
  }
  for (const y of [70, 138]) {
    b.lathe(
      STACK.x,
      STACK.z,
      [
        [5.6 - y * 0.015 + 1.6, y],
        [5.6 - y * 0.015 + 1.6, y + 1.1],
      ],
      16,
      mul(steel, 0.8),
      { top: mul(steel, 0.5) },
    );
    for (let k = 0; k < 3; k++) {
      const a = (k / 3) * Math.PI * 2 + 0.5;
      lights.push({
        p0: [STACK.x + Math.cos(a) * 6.4, y + 1.8, STACK.z + Math.sin(a) * 6.4],
        col: [4, 0.15, 0.05],
        size: 1.1,
        blink: 0.5,
        duty: 0.5,
      });
    }
  }
  steamSrc.push({
    p: [STACK.x, 140, STACK.z],
    r: 3,
    h: 70,
    n: 14,
    col: mul(lin("#6a6e66"), 0.2),
    lit: mul(lin("#c88a50"), 0.3),
  });
  // tank farm and pipe racks west of the hall: riveted tanks with roof rails and a bund wall round them
  for (let i = 0; i < 6; i++) {
    const x = FARM.x - 30 + (i % 3) * 30,
      z = FARM.z - 17 + Math.floor(i / 3) * 34;
    tank.lathe(
      x,
      z,
      [
        [11, 0],
        [11, 7],
        [11, 14],
        [8, 16],
        [0.5, 16.8],
      ],
      24,
      lin("#e0dccc"),
    );
    b.lathe(
      x,
      z,
      [
        [11.15, 13.6],
        [11.15, 14.1],
      ],
      24,
      mul(steel, 1.2),
    );
    b.bar([x + 11.3, 0, z], [x + 11.3, 14.6, z], 0.3, galv, true);
  }
  for (const [x, z, w, d] of [
    [FARM.x, FARM.z + 37, 104, 0.6],
    [FARM.x, FARM.z - 37, 104, 0.6],
    [FARM.x - 52, FARM.z, 0.6, 74],
    [FARM.x + 52, FARM.z, 0.6, 74],
  ])
    conc.box(x, 0, z, w, 1.6, d, 0, lin("#a8a89c"));
  for (let k = 0; k < 9; k++) {
    const x = -124 + k * 15;
    for (const z of [-209.5, -214.5]) b.bar([x, 0, z], [x, 9, z], 0.3, steel, true);
    b.bar([x, 9, -209], [x, 9, -215], 0.3, steel, true);
    b.bar([x, 6, -209], [x, 6, -215], 0.2, steel, true);
  }
  for (const [z, y, r, col] of [
    [-210.4, 9.9, 0.55, "#c8b040"],
    [-212, 9.8, 0.45, "#5a8acc"],
    [-213.6, 9.9, 0.55, "#b0b0a8"],
    [-211, 6.6, 0.4, "#b0b0a8"],
    [-213, 6.6, 0.4, "#a04a30"],
  ] as [number, number, number, string][])
    b.tube([-128, y, z], [0, y, z], r, 8, mul(lin(col), 0.9));
  // switchyard: transformers with radiator banks and bushings, bus gantries with insulator strings; lines leave
  // east and south on lattice pylons
  for (let i = 0; i < 9; i++) {
    const x = YARD.x - 30 + (i % 3) * 22,
      z = YARD.z - 30 + Math.floor(i / 3) * 30;
    mach.box(x, 0.6, z, 6, 4.6, 8, 0, lin("#a8b0a8"));
    conc.box(x, 0, z, 8, 0.6, 10, 0, lin("#a8a89c"));
    clad.box(x - 3.8, 1, z, 1.4, 3.6, 6.4, 0, lin("#909890"));
    clad.box(x + 3.8, 1, z, 1.4, 3.6, 6.4, 0, lin("#909890"));
    for (const dz of [-2.4, 0, 2.4]) {
      b.bar([x, 5.2, z + dz], [x, 7.6, z + dz], 0.22, lin("#8a5a3a"), false);
      b.bar([x, 7.6, z + dz], [x, 8.1, z + dz], 0.1, steel, true);
    }
    conc.box(x, 0, z + 15, 14, 5.5, 0.5, 0, lin("#a8a89c"));
    lights.push({ p0: [x + 3.2, 5.5, z + 4.1], col: mul(lin("#b0ffc0"), 1.2), size: 0.5 });
  }
  for (const z of [YARD.z - 45, YARD.z + 45]) {
    for (const x of [YARD.x - 40, YARD.x - 5, YARD.x + 30]) {
      for (const dx of [-1.2, 1.2]) b.bar([x + dx, 0, z], [x + dx * 0.4, 18, z], 0.22, steel, true);
      for (const y of [4, 8, 12, 16])
        b.bar([x - 1.2 + y * 0.045, y, z], [x + 1.2 - (y - 4) * 0.045, y - 4, z], 0.1, steel, true);
    }
    for (const y of [18, 16.6]) b.bar([YARD.x - 41, y, z], [YARD.x + 31, y, z], 0.25, steel, true);
    for (let k = 0; k < 24; k++)
      b.bar(
        [YARD.x - 40 + k * 3, k % 2 ? 18 : 16.6, z],
        [YARD.x - 37 + k * 3, k % 2 ? 16.6 : 18, z],
        0.08,
        steel,
        true,
      );
    for (let k = 0; k < 6; k++) {
      const x = YARD.x - 34 + k * 12;
      b.bar([x, 16.6, z], [x, 14.2, z], 0.16, lin("#8a5a3a"), true);
      wire(
        b,
        [x, 14.2, z],
        [x, 8.1, z + (z < YARD.z ? 15 : -15) + ((k % 3) - 1) * 2.4],
        0.6,
        0.05,
        mul(steel, 0.35),
        4,
      );
    }
  }
  const pylon = (x: number, z: number, yaw: number): V3[] => {
    const g = gnd(x, z);
    const ca = Math.cos(yaw),
      sa = Math.sin(yaw);
    const P = (u: number, y: number, v: number): V3 => [x + u * ca - v * sa, g + y, z + u * sa + v * ca];
    const H = 50;
    const w = (y: number) => 5 - (3.8 * y) / (H - 6);
    const C: [number, number][] = [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ];
    for (const [u, v] of C) {
      b.bar(P(u * 5, 0, v * 5), P(u * 1.2, H - 6, v * 1.2), 0.3, steel, true);
      conc.box(...P(u * 5, -0.3, v * 5), 1.6, 0.9, 1.6, -yaw, lin("#a8a89c"));
    }
    // lattice: a zig-zag on each face, a girt ring at each panel
    const Y = [0, 9, 17, 24, 30, 36, 41, 44];
    for (let k = 0; k < Y.length - 1; k++) {
      const wa = w(Y[k]),
        wb = w(Y[k + 1]);
      for (let f = 0; f < 4; f++) {
        const [u0, v0] = C[f],
          [u1, v1] = C[(f + 1) % 4];
        const flip = (k + f) % 2 === 0;
        b.bar(
          P((flip ? u0 : u1) * wa, Y[k], (flip ? v0 : v1) * wa),
          P((flip ? u1 : u0) * wb, Y[k + 1], (flip ? v1 : v0) * wb),
          0.1,
          steel,
          true,
        );
        b.bar(P(u0 * wb, Y[k + 1], v0 * wb), P(u1 * wb, Y[k + 1], v1 * wb), 0.09, steel, true);
      }
    }
    b.bar(P(0, H - 6, 0), P(0, H, 0), 0.35, steel, true);
    // cross arms along v (lines run along u): tapered, with insulator strings
    for (const y of [H - 14, H - 6]) {
      for (const sv of [-1, 1]) {
        b.bar(P(0, y + 0.9, sv * 1.2), P(0, y, sv * 12), 0.16, steel, true);
        b.bar(P(0, y - 0.9, sv * 1.2), P(0, y, sv * 12), 0.16, steel, true);
        b.bar(P(0, y, sv * 11), P(0, y - 1.6, sv * 11), 0.12, lin("#8a5a3a"), true);
      }
    }
    lights.push({ p0: P(0, H + 0.6, 0), col: [3, 0.12, 0.04], size: 1, blink: 0.5, duty: 0.5, phase: 0.3 });
    return [P(0, H - 15.7, -11), P(0, H - 15.7, 11), P(0, H - 7.7, -11), P(0, H - 7.7, 11)];
  };
  const line = (x0: number, z0: number, dx: number, dz: number, n: number) => {
    const yaw = Math.atan2(dz, dx);
    let prev: V3[] | null = null;
    for (let i = 0; i < n; i++) {
      const cur = pylon(x0 + dx * i, z0 + dz * i, yaw);
      if (prev) for (let k = 0; k < 4; k++) wire(b, prev[k], cur[k], 7, 0.07, mul(steel, 0.35), 6);
      prev = cur;
    }
  };
  line(YARD.x + 70, YARD.z - 30, 110, -12, 6);
  line(YARD.x + 70, YARD.z + 30, 104, 40, 6);
  line(YARD.x - 40, YARD.z + 80, -30, 110, 5);
  // yard lights on poles scattered over the works (each sprite has its pole), beacons on the far masts
  for (let i = 0; i < 40; i++) {
    const a = R() * Math.PI * 2,
      r = 200 + R() * 220,
      h = 3 + R() * 14;
    const x = Math.cos(a) * r,
      z = Math.sin(a) * r;
    const blink = R() < 0.3;
    const col: V3 = R() < 0.7 ? mul(sodium, 2.5) : [3, 1.4, 0.1];
    const inTower = TOWERS.some(([tx, tz, s]) => Math.hypot(x - tx, z - tz) < 64 * s);
    const inBox =
      (Math.abs(x - HALL.x + 8) < HALL.w / 2 + 28 && Math.abs(z - HALL.z) < HALL.d / 2 + 4) ||
      Math.hypot(x - DOME.x, z - DOME.z) < DOME.r + 3;
    if (inTower || inBox) continue;
    b.bar([x, 0, z], [x, h, z], 0.09 + h * 0.006, galv, true);
    lights.push({ p0: [x, h + 0.3, z], col, size: 0.9, blink: blink ? 0.7 : 0, duty: 0.5, phase: R() });
  }
  // the town on the north-west horizon: house lights, a few moving cars on the road out to it
  for (let i = 0; i < 160; i++) {
    const a = 2.1 + R() * 1.4,
      r = 470 + R() * 110;
    lights.push({
      p0: [Math.cos(a) * r, gnd(Math.cos(a) * r, Math.sin(a) * r) + 2 + R() * 6, Math.sin(a) * r],
      col: mul(lin("#ffb870"), 1 + R()),
      size: 0.7,
    });
  }
  for (let i = 0; i < 6; i++) {
    const [x0, z0, x1, z1] = SPURS[5];
    const o = i % 2 ? 1.6 : -1.6;
    const p0: V3 = [x0 + o, gnd(x0, z0) + 0.9, z0 + o],
      p1: V3 = [x1 + o, gnd(x1, z1) + 0.9, z1 + o];
    lights.push({
      p0: i % 2 ? p0 : p1,
      p1: i % 2 ? p1 : p0,
      speed: 0.03,
      phase: i / 6 + (i % 2) * 0.07,
      col: i % 2 ? [3, 0.2, 0.1] : mul(lin("#fff0d0"), 3),
      size: 0.8,
    });
  }

  // inside the walls (sprites only): the yard wall's lamp lenses, the two towers' lip lamps and steam, the shaft's
  // vapour
  // (the twelve sodium floods throw a cone of lit haze down the wall; the amber markers between them are small)
  const coneList: Parameters<typeof cones>[0] = [];
  ATOMIC_LAMPS.offs.forEach((off, k) => {
    const flood = k === 0;
    const col = mul(lin(ATOMIC_LAMPS.cols[k]), flood ? 3.4 : 1.5);
    for (let i = 0; i < ATOMIC_LAMPS.n; i++) {
      const a = ((off + (i * 360) / ATOMIC_LAMPS.n) * Math.PI) / 180;
      const r = ATOMIC_LAMPS.r - 0.1;
      const p: V3 = [Math.sin(a) * r, ATOMIC_LAMPS.y - 0.24, Math.cos(a) * r];
      lights.push({ p0: p, col, size: flood ? 1.0 : 0.5 });
      if (flood && !c.lite)
        coneList.push({
          p: [p[0] * 0.995, p[1], p[2] * 0.995],
          w: 0.8,
          d: 0.8,
          h: 11,
          spread: 7,
          col: mul(sodium, 0.06),
        });
    }
  });
  // the pump houses' mouth lamps and the sump caps' floods on the wall (fixtures: atomicPumpHouse, atomic())
  for (const a of ATOMIC_PUMPS.angles) {
    const s = Math.sin((a * Math.PI) / 180),
      cz = Math.cos((a * Math.PI) / 180);
    for (const e of [-1, 1]) {
      const z = ATOMIC_PUMPS.r + e * (ATOMIC_PUMPS.hd + 0.8);
      lights.push({ p0: [s * z, ATOMIC_PUMPS.h - 0.08, cz * z], col: mul(lin("#ffb050"), 2.2), size: 0.6 });
    }
  }
  for (const a0 of ATOMIC_SUMPS.angles) {
    const a = ((a0 + ATOMIC_SUMPS.off) * Math.PI) / 180;
    const p: V3 = [Math.sin(a) * 122.2, ATOMIC_LAMPS.y - 0.24, Math.cos(a) * 122.2];
    lights.push({ p0: p, col: mul(lin("#ffb050"), 3.4), size: 1.0 });
    if (!c.lite) coneList.push({ p, w: 0.9, d: 0.9, h: 11, spread: 7, col: mul(sodium, 0.05) });
  }
  // warning beacons on the coping (fixtures: atomicBeacons; their light on the arena: themes.ts atomic `beacons`)
  const beams: { p: V3; phase: number }[] = [];
  for (let i = 0; i < ATOMIC_BEACONS.n; i++) {
    const k = i < ATOMIC_BEACONS.n / 2 ? i : i - ATOMIC_BEACONS.n;
    const a = ((ATOMIC_BEACONS.off + (k * 360) / ATOMIC_BEACONS.n) * Math.PI) / 180;
    const p: V3 = [Math.sin(a) * ATOMIC_BEACONS.r, ATOMIC_BEACONS.y, Math.cos(a) * ATOMIC_BEACONS.r];
    lights.push({ p0: p, col: [4.5, 0.22, 0.08], size: 0.55 });
    beams.push({ p, phase: k * 2.4 });
  }
  for (const a of [45, 225]) {
    const x = Math.sin((a * Math.PI) / 180) * ATOMIC_TOWER_R,
      z = Math.cos((a * Math.PI) / 180) * ATOMIC_TOWER_R;
    const rl = 11 * (0.62 + 0.38 * (0.28 / 0.72) ** 1.6 * 0.55) + 0.1;
    for (let k = 0; k < 6; k++) {
      const t = ((k * 60 + 30 + a + 180) * Math.PI) / 180;
      lights.push({
        p0: [x + Math.sin(t) * rl, 30.65, z + Math.cos(t) * rl],
        col: [3.5, 0.14, 0.05],
        size: 0.45,
        blink: 0.45,
        duty: 0.5,
      });
    }
    for (let k = 0; k < 6; k++) {
      const t = (k * 60 * Math.PI) / 180;
      lights.push({ p0: [x + Math.sin(t) * 11.3, 1.0, z + Math.cos(t) * 11.3], col: mul(white, 1.6), size: 0.4 });
    }
    steamSrc.push({
      p: [x, 29, z],
      r: 6.4,
      h: 46,
      n: c.lite ? 10 : 18,
      col: mul(lin("#7a8ca0"), 0.3),
      lit: mul(lin("#d8e4ff"), 0.75),
    });
  }
  // the shaft's vapour climbs out past the rim, lit from below by the pool
  steamSrc.push({
    p: [0, -34, 0],
    r: 8,
    h: 70,
    n: c.lite ? 5 : 10,
    col: mul(lin("#2a8a72"), 0.14),
    lit: mul(lin("#50ffc8"), 0.34),
  });

  // merge: every layer's sector meshes into six draws
  const mat = yardMaterial(c.air);
  const bucket: THREE.BufferGeometry[][] = Array.from({ length: 6 }, () => []);
  for (const { b: bb, l, m } of layers)
    for (const mesh of bb.meshes(mat)) {
      const g = mesh.geometry;
      const n = g.getAttribute("position").count;
      const lay = new Float32Array(n * 2);
      for (let i = 0; i < n; i++) {
        lay[i * 2] = l;
        lay[i * 2 + 1] = m;
      }
      g.setAttribute("aLay", new THREE.BufferAttribute(lay, 2));
      const ctr = g.boundingSphere!.center;
      const s = Math.min(5, Math.floor(((Math.atan2(ctr.z, ctr.x) + Math.PI) / (Math.PI * 2)) * 6));
      bucket[s].push(g);
    }
  for (const list of bucket) {
    if (!list.length) continue;
    const g = list.length > 1 ? mergeGeometries(list) : list[0];
    g.computeBoundingSphere();
    root.add(new THREE.Mesh(g, mat));
  }
  const ground = groundMesh(c.air, c.lite);
  root.add(ground);
  whenArenaArrays("atomic", (a) => {
    for (const m of [mat, ground.material as THREE.ShaderMaterial]) {
      m.uniforms.tAlb.value = a.alb;
      m.uniforms.ready.value = 1;
    }
  });
  root.add(sparks(lights, c.air, c.time));
  if (coneList.length) root.add(cones(coneList, c.air));
  if (c.th.beacons && !c.lite) root.add(beaconBeams(beams, c.th.beacons.rate, [0.3, 0.014, 0.005], 18, c.air, c.time));
  root.add(puffs("steam", steamSrc, c.air, c.time));
  root.add(
    rings(
      [
        {
          r: 640,
          y0: 0,
          h: 70,
          style: "city",
          seed: 5,
          col: lin("#0c100c"),
          haze: 0.25,
          acc: mul(lin("#ffb870"), 0.9),
          a0: 1.9,
          a1: 3.9,
        },
        {
          r: 700,
          y0: 0,
          h: 90,
          style: "works",
          seed: 9,
          col: lin("#0e120e"),
          haze: 0.35,
          acc: mul(lin("#ffa040"), 1.2),
          a0: 3.9,
          a1: 8.2,
        },
        { r: 820, y0: -5, h: 120, style: "ridge", seed: 2, col: lin("#0a0e0c"), haze: 0.6, acc: lin("#141a16") },
      ],
      c.air,
      c.time,
    ),
  );
  return { root };
}
