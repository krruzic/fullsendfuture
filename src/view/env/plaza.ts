// Plaza's surroundings: a civic centre on a grey evening, laid out on a street grid (streets every 170 m from the
// boulevard round the arena, centre lines at |x|, |z| = 126). North: the galleria (open galleries of shopfronts on
// four levels behind a glazed front, a barrel-vault glass roof, people); north-east a department store; a covered
// skybridge on piers down the east side to the office campus in the south-east (podium, three glass towers with lit
// crowns); a transit plaza east, mid-rise blocks south, a hotel south-west, the forecourt fountain west, a public
// car park north-west; blocks of towers beyond and two skyline rings. The streets are one mesh drawn by its own
// shader (asphalt, lane lines, crossings, kerbs, pavers, lawns, the lamps' pools); traffic is instanced low-poly
// cars carrying their head and tail lights; every street lamp is a post with a head. Deco only: nothing inside the
// air fence (test/surround.ts).
import * as THREE from "three";
import type { EnvCtx, Surround } from "../surround.ts";
import { noiseTexture } from "../noise.ts";
import { building, type Bldg } from "./city.ts";
import {
  airUniforms,
  Builder,
  envGroup,
  envMaterial,
  FONTS,
  glazing,
  labels,
  lin,
  mul,
  puffs,
  rings,
  rng,
  shopRow,
  SHOP_H,
  sparks,
  Win,
  type Air,
  type Label,
  type Lamp,
  type Spark,
  type V3,
  HASH_GLSL,
} from "./kit.ts";
import { as, ENV_GLSL, envL, envUniforms } from "./envTex.ts";

/** Street grid: centre lines at C0 + PITCH * k on both axes (mirrored), carriageway half width RW, pavement to SW. */
const C0 = 126,
  PITCH = 170,
  RW = 9,
  SW = 15;
/** Lamps along a street (folded coordinate): at 143 + 34 j, alternating sides, the head over the kerb. */
const LAMP0 = 143,
  LAMP_STEP = 34,
  LAMP_LAT = 8.6,
  LAMP_H = 9;
const GROUND0 = 108.9;

const MALL = { x: -10, z0: 150, w: 210, d: 56, h: 27, gal: 7, lv: 6.5 };
const STORE = { x: 182.5, z: 190, w: 87, d: 80, h: 25 };
const BRIDGE = { x: 143, y: 22, z0: 150, z1: -150 };
const CAMPUS = { x: 214, z: -218.5, w: 146, d: 137, h: 9 };
const OFFICE: [number, number, number, number, string][] = [
  [195, -205, 40, 170, "KRONODYNE"],
  [258, -178, 34, 130, "OMNITEK"],
  [170, -262, 30, 120, "VOLTEX"],
];
const FOUNTAIN = { x: -200, z: 0 };
const CARPARK = { x: -200, z: 200, w: 84, d: 60, lv: 3.4, n: 5 };

const FOG_GLSL = /* glsl */ `
uniform vec3 fogCol; uniform vec3 hazeCol; uniform float fogDensity;
vec3 air(vec3 c, float d) {
  float f = 1.0 - exp(-fogDensity * max(d - 8.0, 0.0));
  return mix(c, mix(fogCol, hazeCol, smoothstep(120.0, 600.0, d)), f);
}`;

/** The street lamps of the grid within `reach` m: [x, z, toward-road x, toward-road z]. */
function streetLamps(reach: number): [number, number, number, number][] {
  const out: [number, number, number, number][] = [];
  const centres = [C0, C0 + PITCH, C0 + 2 * PITCH].filter((c) => c < reach);
  for (const cc of centres)
    for (let j = -4; LAMP0 + LAMP_STEP * j < reach; j++) {
      const along = LAMP0 + LAMP_STEP * j;
      const side = ((j % 2) + 2) % 2 === 0 ? 1 : -1;
      for (const sa of [-1, 1])
        for (const sc of [-1, 1]) {
          // a north-south street at x = sc * cc, an east-west one at z = sc * cc
          out.push([sc * (cc + side * (LAMP_LAT + 1.6)), sa * along, -sc * side, 0]);
          out.push([sa * along, sc * (cc + side * (LAMP_LAT + 1.6)), 0, -sc * side]);
        }
    }
  return out;
}

/** The streets: four big quads round the arena, everything drawn in the fragment shader from world x, z. */
function streets(a: Air, lite: boolean): THREE.Mesh {
  const pos: number[] = [];
  const E = 900,
    y = -0.03;
  const rect = (x0: number, z0: number, x1: number, z1: number) =>
    pos.push(x0, y, z0, x0, y, z1, x1, y, z1, x0, y, z0, x1, y, z1, x1, y, z0);
  rect(-E, GROUND0, E, E);
  rect(-E, -E, E, -GROUND0);
  rect(GROUND0, -GROUND0, E, GROUND0);
  rect(-E, -GROUND0, -GROUND0, GROUND0);
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.computeBoundingSphere();
  return new THREE.Mesh(
    g,
    new THREE.ShaderMaterial({
      uniforms: { ...airUniforms(a), ...envUniforms(), tNoise: { value: noiseTexture() } },
      defines: lite ? { LITE: "" } : {},
      vertexShader: /* glsl */ `
        varying vec3 vW;
        void main() { vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
      fragmentShader: /* glsl */ `
        ${FOG_GLSL}
        uniform sampler2D tNoise;
        varying vec3 vW;
        ${HASH_GLSL}
        ${ENV_GLSL}
        const float C0 = ${C0.toFixed(1)}, PITCH = ${PITCH.toFixed(1)}, RW = ${RW.toFixed(1)}, SW = ${SW.toFixed(1)};
        float nearC(float a) { return C0 + PITCH * max(0.0, floor((a - C0) / PITCH + 0.5)); }
        // a painted line of half width w at distance d, box filtered over aa (m a pixel): thin lines fade, never alias
        float line(float d, float w, float aa) { return clamp((w - d) / aa + 0.5, 0.0, 1.0) * min(1.0, 2.0 * w / aa + 0.15); }
        float pool(float lat, float along) {
          float j = max(-4.0, floor((along - ${LAMP0.toFixed(1)}) / ${LAMP_STEP.toFixed(1)} + 0.5));
          float side = mod(j, 2.0) < 0.5 ? 1.0 : -1.0;
          vec2 d = vec2(lat - side * ${LAMP_LAT.toFixed(1)}, along - (${LAMP0.toFixed(1)} + ${LAMP_STEP.toFixed(1)} * j));
          return 1.0 / (1.0 + dot(d, d) / 26.0);
        }
        void main() {
          vec2 q = abs(vW.xz);
          float cx = nearC(q.x), cz = nearC(q.y);
          float lx = q.x - cx, lz = q.y - cz;
          float ax = abs(lx), az = abs(lz);
          bool onX = ax < RW, onZ = az < RW;
          vec4 n0 = texture2D(tNoise, vW.xz / 57.0), n1 = texture2D(tNoise, vW.xz / 7.3 + 0.31);
          // (once, before the branches: a derivative inside one reads undefined neighbours along its edge)
          vec2 fw = fwidth(vW.xz);
          float aa = max(length(fw), 1e-3);
          vec3 gRoad = envTex(${envL("asphalt")}.0, vW.xz), gPave = envTex(${envL("terrace")}.0, vW.xz), gLawn = envTex(${envL("grass")}.0, vW.xz);
          vec3 col;
          if (onX || onZ) {
            // asphalt: patches, darker wheel tracks, lighter worn crown
            col = vec3(0.10, 0.10, 0.112) * (0.78 + 0.34 * n1.r) * (0.82 + 0.36 * n0.g) * gRoad;
            col = mix(col, col * vec3(0.6, 0.58, 0.56), smoothstep(0.55, 0.85, n0.a) * 0.6);
            if (!(onX && onZ)) {
              float lat = onX ? lx : lz, along = onX ? q.y : q.x, dj = onX ? az : ax;
              float al = abs(lat);
              col *= 1.0 - 0.16 * (1.0 - smoothstep(0.3, 1.1, abs(abs(al - 4.6) - 1.0))) * (0.5 + 0.5 * n1.g);
              float wear = 0.5 + 0.5 * smoothstep(0.2, 0.7, n1.b);
              float open = step(RW + 8.2, dj);
              float da = (onX ? fw.y : fw.x) / 9.0;
              float dash = mix(step(fract(along / 9.0), 0.34), 0.34, smoothstep(0.3, 0.8, da));
              float white = max(line(abs(al - 4.6), 0.07, aa) * dash, line(abs(al - 8.45), 0.07, aa)) * open;
              // zebra crossings and stop lines before each junction
              float zb = step(RW + 1.6, dj) * step(dj, RW + 5.4);
              float bars = mix(step(fract(lat / 1.3 + 0.25), 0.5), 0.5, smoothstep(0.3, 0.8, (onX ? fw.x : fw.y) / 1.3));
              white = max(white, zb * bars);
              white = max(white, line(abs(dj - (RW + 7.0)), 0.22, aa));
              col = mix(col, vec3(0.62, 0.62, 0.6), white * wear);
              col = mix(col, vec3(0.72, 0.5, 0.08), line(abs(al - 0.2), 0.07, aa) * open * wear);
            }
          } else {
            float d = min(ax, az);
            if (d < RW + 0.4) {
              col = vec3(0.3, 0.29, 0.28) * (0.75 + 0.4 * n1.g);
            } else if (d < SW) {
              // pavers with joints, a darker strip at the kerb (grime), gratings of noise
              vec2 uvp = vW.xz / 1.25;
              vec2 gp = abs(fract(uvp) - 0.5);
              float joint = (1.0 - smoothstep(0.455, 0.49, max(gp.x, gp.y))) ;
              joint = mix(joint, 0.93, smoothstep(0.25, 0.7, max(fw.x, fw.y) / 1.25));
              col = vec3(0.2, 0.195, 0.2) * (0.8 + 0.35 * n1.r) * (0.9 + 0.2 * n0.g) * (0.72 + 0.28 * joint) * gPave;
              col *= 0.8 + 0.2 * smoothstep(RW + 0.4, RW + 2.0, d);
            } else {
              // inside the blocks: big paving slabs, lawns with a mown edge
              vec2 uvp = vW.xz / 3.0;
              vec2 gp = abs(fract(uvp) - 0.5);
              float joint = 1.0 - smoothstep(0.47, 0.495, max(gp.x, gp.y));
              joint = mix(joint, 0.95, smoothstep(0.25, 0.7, max(fw.x, fw.y) / 3.0));
              col = vec3(0.15, 0.15, 0.165) * (0.8 + 0.35 * n0.g) * (0.9 + 0.2 * n1.r) * (0.75 + 0.25 * joint) * gPave;
              // lawns: square beds with a stone edge between the paths, in some cells of the block
              vec2 bc = vW.xz / 26.0;
              vec2 bf = abs(fract(bc) - 0.5);
              float bd = 0.38 - max(bf.x, bf.y);
              float has = step(0.42, h21(floor(bc))) * smoothstep(SW + 5.0, SW + 7.0, d) * step(${(GROUND0 + 12).toFixed(1)}, max(q.x, q.y));
              float baa = max(fw.x, fw.y) / 26.0;
              col = mix(col, vec3(0.3, 0.29, 0.28), has * smoothstep(-0.012 - baa, -0.012, bd) * (1.0 - smoothstep(0.0, baa, bd)));
              col = mix(col, vec3(0.04, 0.085, 0.04) * (0.75 + 0.5 * n1.g) * (0.85 + 0.3 * n0.r) * gLawn, has * smoothstep(0.0, baa, bd));
            }
          }
          // the forecourt west of the plaza: rings of pale stone round the fountain, its water light
          float fr = length(vW.xz - vec2(${FOUNTAIN.x.toFixed(1)}, ${FOUNTAIN.z.toFixed(1)}));
          vec3 light = vec3(0.3, 0.31, 0.46);
          if (fr < 44.0 && !onX && !onZ) {
            float ring = abs(fract(fr / 6.0) - 0.5);
            float spoke = abs(fract(atan(vW.z - ${FOUNTAIN.z.toFixed(1)}, vW.x - ${FOUNTAIN.x.toFixed(1)}) * 3.8197) - 0.5);
            float j = min(smoothstep(0.0, 0.03 + aa * 0.2, ring), smoothstep(0.0, 0.02 + aa * 0.1, spoke));
            col = mix(vec3(0.24, 0.235, 0.23), vec3(0.17, 0.17, 0.18), step(0.5, fract(fr / 12.0))) * (0.8 + 0.3 * n1.r) * (0.7 + 0.3 * j) * gPave;
            light += vec3(0.25, 0.9, 1.1) * 1.4 / (1.0 + fr * fr / 150.0);
          }
          // light: the evening sky, the lamps' pools along both streets, shop light off the frontages
          float L = pool(lx, q.y) * step(ax, 45.0) + pool(lz, q.x) * step(az, 45.0);
          light += vec3(1.25, 1.36, 1.6) * L;
          col *= light;
          // damp paving: the lamps mirrored in it, the evening sky at a slant
          {
            float dist = length(vW - cameraPosition);
            vec3 vd = (vW - cameraPosition) / dist;
            vec3 rd = reflect(vd, normalize(vec3((gRoad.r - 1.0) * 0.05, 1.0, (gRoad.b - 1.0) * 0.05)));
            float gl = envGloss(${envL("asphalt")}.0, onX || onZ ? gRoad : gPave, dist * 0.6) * (0.3 + 0.7 * smoothstep(0.35, 0.65, n0.g));
            float fr = 0.05 + 0.95 * pow(1.0 - max(-vd.y, 0.0), 4.0);
            vec2 m = abs(vW.xz + rd.xz * ${LAMP_H.toFixed(1)} / max(rd.y, 0.03));
            float mx = pool(m.x - nearC(m.x), m.y), mz = pool(m.y - nearC(m.y), m.x);
            col += gl * (vec3(1.25, 1.36, 1.6) * (pow(mx, 6.0) + pow(mz, 6.0)) * (0.12 + fr) * 1.6 + hazeCol * fr * 0.9);
          }
          gl_FragColor = vec4(air(col, length(vW - cameraPosition)), 1.0);
        }`,
    }),
  );
}

interface Car {
  p0: V3;
  p1: V3;
  /** Lengths a second (0: parked at p0, nose toward p1). */
  speed: number;
  phase: number;
  col: V3;
  /** Shrink away at the segment's ends (a street running off into the haze). */
  fade?: boolean;
  van?: boolean;
}

/** Low-poly cars on segments (one instanced draw): a body, a glazed cabin, wheels, lit head and tail lamps. */
function carMesh(list: Car[], a: Air, time: { value: number }): THREE.Mesh {
  const pos: number[] = [],
    nor: number[] = [],
    part: number[] = [];
  // a hexahedron from two rectangles (bottom y0: half width w0, z from za0 to zb0; top y1: w1, za1..zb1)
  const hexa = (
    y0: number,
    w0: number,
    za0: number,
    zb0: number,
    y1: number,
    w1: number,
    za1: number,
    zb1: number,
    k: number,
    top = true,
  ) => {
    const P: V3[] = [
      [-w0, y0, za0],
      [w0, y0, za0],
      [w0, y0, zb0],
      [-w0, y0, zb0],
      [-w1, y1, za1],
      [w1, y1, za1],
      [w1, y1, zb1],
      [-w1, y1, zb1],
    ];
    const F = [[0, 4, 5, 1], [2, 6, 7, 3], [1, 5, 6, 2], [3, 7, 4, 0], ...(top ? [[4, 7, 6, 5]] : [])];
    for (const f of F) {
      const [p, q, r] = [P[f[0]], P[f[1]], P[f[2]]];
      const u = [q[0] - p[0], q[1] - p[1], q[2] - p[2]],
        v = [r[0] - p[0], r[1] - p[1], r[2] - p[2]];
      const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
      const l = Math.hypot(...n) || 1;
      for (const i of [0, 1, 2, 0, 2, 3]) {
        pos.push(...P[f[i]]);
        nor.push(n[0] / l, n[1] / l, n[2] / l);
        part.push(k);
      }
    }
  };
  const quadZ = (x0: number, x1: number, y0: number, y1: number, z: number, k: number) => {
    const s = Math.sign(z);
    const P: V3[] = [
      [x0, y0, z],
      [x1, y0, z],
      [x1, y1, z],
      [x0, y1, z],
    ];
    for (const i of s > 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]) {
      pos.push(...P[i]);
      nor.push(0, 0, s);
      part.push(k);
    }
  };
  // parts: 0 body (the instance's colour), 1 glass, 2 dark (sills, wheels), 3 head lamps, 4 tail lamps
  hexa(0.28, 0.9, -2.15, 2.15, 0.62, 0.92, -2.2, 2.2, 0, false);
  hexa(0.62, 0.92, -2.2, 2.2, 0.86, 0.86, -2.12, 2.05, 0);
  hexa(0.86, 0.8, -1.5, 0.75, 1.36, 0.66, -1.05, 0.2, 1);
  hexa(1.36, 0.66, -1.05, 0.2, 1.4, 0.62, -0.98, 0.14, 0);
  hexa(0.06, 0.93, -1.72, -1.0, 0.66, 0.93, -1.72, -1.0, 2, false);
  hexa(0.06, 0.93, 1.0, 1.72, 0.66, 0.93, 1.0, 1.72, 2, false);
  hexa(0.16, 0.84, -2.05, 2.05, 0.3, 0.84, -2.05, 2.05, 2, false);
  for (const s of [-1, 1]) {
    quadZ(s * 0.78 - 0.14, s * 0.78 + 0.14, 0.58, 0.76, 2.215, 3);
    quadZ(s * 0.72 - 0.2, s * 0.72 + 0.2, 0.62, 0.76, -2.215, 4);
  }
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute("aPart", new THREE.Float32BufferAttribute(part, 1));
  const n = list.length;
  const p0 = new Float32Array(n * 3),
    p1 = new Float32Array(n * 3),
    an = new Float32Array(n * 4),
    col = new Float32Array(n * 3);
  list.forEach((c, i) => {
    p0.set(c.p0, i * 3);
    p1.set(c.p1, i * 3);
    an.set([c.speed, c.phase, c.fade ? 1 : 0, c.van ? 1 : 0], i * 4);
    col.set(c.col, i * 3);
  });
  g.setAttribute("aP0", new THREE.InstancedBufferAttribute(p0, 3));
  g.setAttribute("aP1", new THREE.InstancedBufferAttribute(p1, 3));
  g.setAttribute("aA", new THREE.InstancedBufferAttribute(an, 4));
  g.setAttribute("aC", new THREE.InstancedBufferAttribute(col, 3));
  g.instanceCount = n;
  const m = new THREE.Mesh(
    g,
    new THREE.ShaderMaterial({
      uniforms: { ...airUniforms(a), time },
      vertexShader: /* glsl */ `
        attribute float aPart; attribute vec3 aP0; attribute vec3 aP1; attribute vec4 aA; attribute vec3 aC;
        uniform float time;
        varying vec3 vC; varying vec3 vW; varying float vE;
        void main() {
          float t = aA.x != 0.0 ? fract(time * aA.x + aA.y) : 0.0;
          vec3 o = mix(aP0, aP1, t);
          vec3 f = normalize(vec3(aP1.x - aP0.x, 0.0, aP1.z - aP0.z));
          vec3 r = vec3(f.z, 0.0, -f.x);
          float s = aA.z > 0.5 && aA.x != 0.0 ? smoothstep(0.0, 0.02, t) * smoothstep(1.0, 0.98, t) : 1.0;
          vec3 l = position;
          // a van: a taller, longer cabin
          if (aA.w > 0.5 && l.y > 0.8) { l.y = 0.86 + (l.y - 0.86) * 1.7; l.z = l.z * 1.25 + (l.z > -0.5 ? 0.9 : -0.2); l.x *= 1.12; }
          vec3 w = o + (r * l.x + vec3(0.0, l.y, 0.0) + f * l.z) * s;
          vec3 n = r * normal.x + vec3(0.0, normal.y, 0.0) + f * normal.z;
          float sh = 0.42 + 0.58 * max(n.y, 0.0) + 0.16 * abs(n.x + n.z);
          vec3 lightC = vec3(0.5, 0.54, 0.74);
          vE = 0.0;
          if (aPart < 0.5) vC = aC * lightC * sh;
          else if (aPart < 1.5) vC = vec3(0.03, 0.04, 0.055) + vec3(0.1, 0.12, 0.18) * max(n.y, 0.0) * 0.6;
          else if (aPart < 2.5) vC = vec3(0.012);
          else if (aPart < 3.5) { vC = aA.x != 0.0 ? vec3(3.2, 2.9, 2.2) : vec3(0.3, 0.3, 0.28); vE = 1.0; }
          else { vC = aA.x != 0.0 ? vec3(2.4, 0.12, 0.06) : vec3(0.16, 0.012, 0.01); vE = 1.0; }
          vW = w;
          gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        ${FOG_GLSL}
        varying vec3 vC; varying vec3 vW; varying float vE;
        void main() { gl_FragColor = vec4(air(vC, length(vW - cameraPosition)), 1.0); }`,
    }),
  );
  m.frustumCulled = false;
  return m;
}

const PAINTS = ["#b8bcc4", "#1c1e24", "#8a1c18", "#1c3a7a", "#d8d4c8", "#5a6068", "#c89a28", "#2a5a3a", "#7a7e86"].map(
  (c) => lin(c),
);

export function plaza(c: EnvCtx): Surround {
  const root = envGroup();
  c.air.haze = lin("#44598c");
  c.air.density *= 0.55;
  const R = rng(6);
  const cool = lin("#eef3ff"),
    warm = lin("#ffd8a8");
  const lamps: Lamp[] = [];
  const lights: Spark[] = [];
  const cars: Car[] = [];
  const signs: Label[] = [];
  const panes: [V3, V3, V3, V3][] = [];

  // ---- street lamps: a post, an arm over the kerb, a head with a lit lens; their pools are in the street shader
  const posts = streetLamps(c.lite ? 240 : 420);
  for (const [x, z, dx, dz] of posts) {
    const hx = x + dx * 1.6,
      hz = z + dz * 1.6;
    if (Math.hypot(x, z) < 260) lamps.push({ p: [hx, LAMP_H - 0.4, hz], col: mul(cool, 7), r: 5, down: true });
    lights.push({ p0: [hx, LAMP_H - 0.35, hz], col: mul(cool, 1.7), size: 0.8 });
  }
  // the galleria's and the store's frontage, the fountain, the campus forecourt
  lamps.push({ p: [MALL.x, 5, MALL.z0 - 6], col: mul(warm, 18), r: 14 });
  lamps.push({ p: [MALL.x - 70, 5, MALL.z0 - 6], col: mul(warm, 13), r: 12 });
  lamps.push({ p: [MALL.x + 70, 5, MALL.z0 - 6], col: mul(warm, 13), r: 12 });
  lamps.push({ p: [FOUNTAIN.x, 3, FOUNTAIN.z], col: mul(lin("#80e0ff"), 14), r: 10 });
  const b = new Builder({
    sky: mul(lin("#7c94c8"), 3.2),
    ground: mul(lin("#74809c"), 3.0),
    groundFall: 46,
    // the last of the dusk from the west: faces turned to it are lighter, so blocks read as volumes
    key: { dir: [-0.82, 0.38, 0.42], col: mul(lin("#9ab4dc"), 2.6) },
    lamps,
    fill: mul(lin("#8c9cc0"), 0.05),
  });
  const steel = lin("#3a3c44"),
    stone = lin("#a09c98"),
    concrete = lin("#8a8a90");
  for (const [x, z, dx, dz] of posts) {
    if (Math.hypot(x, z) > 330) continue;
    b.bar([x, 0, z], [x, LAMP_H, z], 0.11, steel);
    b.box(x, 0, z, 0.5, 0.9, 0.5, 0, steel, { sub: 1e3 });
    b.bar([x, LAMP_H - 0.1, z], [x + dx * 2.1, LAMP_H, z + dz * 2.1], 0.07, steel);
    const yaw = dx !== 0 ? 0 : Math.PI / 2;
    b.box(x + dx * 1.7, LAMP_H - 0.2, z + dz * 1.7, 1.1, 0.18, 0.42, yaw, lin("#2a2c32"), { sub: 1e3 });
    b.box(x + dx * 1.7, LAMP_H - 0.24, z + dz * 1.7, 0.9, 0.04, 0.3, yaw, mul(cool, 3.2), { emit: true, sub: 1e3 });
  }
  // floodlights on the plaza wall's coping, one over each baked pool that has no post (data/lights.json: the open
  // lots' lamps): a short mast, a cross-arm, two heads turned in and down
  const FLOODS: [number, number][] = [
    ...[-60, -20, 20, 60].flatMap((x) => [
      [x, -1],
      [x, 1],
    ]),
  ].map(([x, s]) => [x, s * 105.9] as [number, number]);
  const floods: [number, number, number, number][] = [
    ...FLOODS.map(([x, z]) => [x, z, 0, -Math.sign(z)] as [number, number, number, number]),
    ...[-24, 0, 24, 60, 80].map((z) => [105.9, z, -1, 0] as [number, number, number, number]),
    [78, 105.9, 0, -1],
    [-105.9, -80, 1, 0],
    [-78, -105.9, 0, 1],
    // (quality pass 2: the south-west and north-east corners were under the readability target)
    [-105.9, -97, 1, 0],
    [-96, -105.9, 0, 1],
    [105.9, 96, -1, 0],
  ];
  for (const [x, z, ix, iz] of floods) {
    const y = 16.4;
    b.box(x, y, z, 0.7, 0.25, 0.7, 0, steel, { sub: 1e3 });
    b.bar([x, y, z], [x, y + 3.2, z], 0.1, steel);
    const tx = -iz,
      tz = ix;
    b.bar([x - tx * 1.1, y + 3.1, z - tz * 1.1], [x + tx * 1.1, y + 3.1, z + tz * 1.1], 0.07, steel);
    for (const s of [-0.8, 0.8]) {
      const hx = x + tx * s,
        hz = z + tz * s;
      const yaw = ix !== 0 ? Math.PI / 2 : 0;
      b.box(hx, y + 2.72, hz, 0.8, 0.5, 0.36, yaw, lin("#22242a"), { sub: 1e3 });
      // the lens: on the face toward the plaza
      const f: V3 = [hx + ix * 0.19, y + 2.97, hz + iz * 0.19];
      b.quad(
        [f[0] - tx * 0.34, f[1] - 0.42, f[2] - tz * 0.34],
        [f[0] + tx * 0.34, f[1] - 0.42, f[2] + tz * 0.34],
        [f[0] + tx * 0.34, f[1], f[2] + tz * 0.34],
        [f[0] - tx * 0.34, f[1], f[2] - tz * 0.34],
        mul(cool, 5),
        [ix, 0, iz],
        { emit: true, sub: 1e3 },
      );
      lights.push({ p0: [hx + ix * 0.3, y + 2.76, hz + iz * 0.3], col: mul(cool, 1.5), size: 0.7 });
    }
  }
  // traffic lights at the boulevard's four corners
  for (const sx of [-1, 1])
    for (const sz of [-1, 1])
      for (const [ox, oz, k] of [
        [1, 1, 0],
        [-1, 1, 1],
        [-1, -1, 0],
        [1, -1, 1],
      ]) {
        const x = sx * (C0 + ox * (RW + 0.9)),
          z = sz * (C0 + oz * (RW + 0.9));
        b.bar([x, 0, z], [x, 5.2, z], 0.09, steel);
        b.box(x, 4.2, z, 0.36, 1.0, 0.36, 0, lin("#1a1a1e"), { sub: 1e3 });
        const ph = (sx * 0.13 + sz * 0.29 + 1) % 1;
        lights.push({
          p0: [x, 4.95, z],
          col: [3, 0.15, 0.08],
          size: 0.3,
          blink: 0.05,
          duty: 0.5,
          phase: (ph + k * 0.5) / 7,
        });
        lights.push({
          p0: [x, 4.45, z],
          col: [0.2, 2.6, 0.6],
          size: 0.3,
          blink: 0.05,
          duty: 0.5,
          phase: (ph + k * 0.5 + 0.5) / 7,
        });
      }

  // ---- palms and stone planters on the boulevard's outer pavement, clipped hedges between
  const trunk = lin("#8a7660"),
    frond = lin("#6ea05e"),
    frondDark = lin("#4c7c48");
  const palm = (x: number, z: number) => {
    b.box(x, 0, z, 2.6, 0.8, 2.6, 0, lin("#8e8a84"), { sub: 1e3 });
    b.box(x, 0.8, z, 2.2, 0.12, 2.2, 0, lin("#2a2620"), { faces: "Y", sub: 1e3 });
    const h = 10 + R() * 4.5;
    const lx = (R() - 0.5) * 1.6,
      lz = (R() - 0.5) * 1.6;
    // a trunk that leans and tapers
    b.bar([x, 0.8, z], [x + lx * 0.45, h * 0.55, z + lz * 0.45], 0.24, trunk);
    b.bar([x + lx * 0.45, h * 0.55, z + lz * 0.45], [x + lx, h, z + lz], 0.17, trunk);
    const tx = x + lx,
      tz = z + lz;
    const n = 9;
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2 + R();
      const len = 3.6 + R() * 1.4;
      const ca = Math.cos(a),
        sa = Math.sin(a);
      const sd: V3 = [-sa, 0, ca];
      const up = k % 2 ? 0.9 : 0.2;
      // two segments: rising from the crown, then drooping to the tip
      const m: V3 = [tx + ca * len * 0.5, h + up, tz + sa * len * 0.5];
      const t: V3 = [tx + ca * len, h + up - 1.5 - R(), tz + sa * len];
      const w0 = 0.22,
        w1 = 0.75;
      b.quad(
        [tx - sd[0] * w0, h + 0.2, tz - sd[2] * w0],
        [tx + sd[0] * w0, h + 0.2, tz + sd[2] * w0],
        [m[0] + sd[0] * w1, m[1], m[2] + sd[2] * w1],
        [m[0] - sd[0] * w1, m[1], m[2] - sd[2] * w1],
        k % 2 ? frond : frondDark,
        [0, 1, 0],
        { sub: 1e3 },
      );
      b.quad(
        [m[0] - sd[0] * w1, m[1], m[2] - sd[2] * w1],
        [m[0] + sd[0] * w1, m[1], m[2] + sd[2] * w1],
        [t[0] + sd[0] * 0.08, t[1], t[2] + sd[2] * 0.08],
        [t[0] - sd[0] * 0.08, t[1], t[2] - sd[2] * 0.08],
        k % 2 ? frondDark : frond,
        [ca * 0.5, 1, sa * 0.5],
        { sub: 1e3 },
      );
    }
  };
  const PL = C0 + RW + 3.6;
  for (let i = 0; i < 4; i++)
    for (let k = -3; k <= 3; k++) {
      const along = k * 34;
      const [x, z] = i === 0 ? [along, -PL] : i === 1 ? [PL, along] : i === 2 ? [along, PL] : [-PL, along];
      palm(x, z);
      // a hedge in a stone trough between palms
      if (k < 3 && !c.lite) {
        const [hx2, hz2] =
          i === 0 ? [along + 17, -PL] : i === 1 ? [PL, along + 17] : i === 2 ? [along + 17, PL] : [-PL, along + 17];
        const yaw = i % 2 ? Math.PI / 2 : 0;
        b.box(hx2, 0, hz2, 9, 0.6, 1.5, yaw, lin("#8e8a84"), { sub: 1e3 });
        b.box(hx2, 0.6, hz2, 8.6, 0.8, 1.1, yaw, lin("#2c5230"), { sub: 1e3 });
      }
    }

  // ---- the galleria (north): four levels of open galleries with shopfronts behind a glazed front
  {
    const { x, z0, w, d, h, gal, lv } = MALL;
    const x0 = x - w / 2,
      x1 = x + w / 2,
      zb = z0 + gal;
    const lit = mul(warm, 0.42);
    // the hall behind the galleries, its end walls
    b.box(x, 0, zb + (d - gal) / 2, w, h + 3, d - gal, 0, stone, {
      fac: [Win.OfficeHi, 3],
      top: lin("#4a4a52"),
      faces: "xXZY",
    });
    for (let k = 0; k < 4; k++) {
      const y = k * lv;
      // shopfronts along the back of each gallery (lit from inside), the bulkhead over them, a luminous ceiling
      b.quad([x1, y, zb], [x0, y, zb], [x0, y + SHOP_H, zb], [x1, y + SHOP_H, zb], [0.34, 0.33, 0.32], [0, 0, -1], {
        emit: true,
        fac: [Win.Shops, 20 + k * 3],
        sub: 1e3,
      });
      b.quad(
        [x1, y + SHOP_H, zb],
        [x0, y + SHOP_H, zb],
        [x0, y + lv, zb],
        [x1, y + lv, zb],
        mul(lit, 0.55),
        [0, 0, -1],
        {
          emit: true,
          sub: 1e3,
        },
      );
      b.quad(
        [x0, y + lv - 0.5, z0 + 0.3],
        [x1, y + lv - 0.5, z0 + 0.3],
        [x1, y + lv - 0.5, zb],
        [x0, y + lv - 0.5, zb],
        mul(lit, 0.9),
        [0, -1, 0],
        { emit: true, sub: 1e3 },
      );
      // rows of downlights in the ceiling
      for (let i = 0; i < (c.lite ? 0 : 20); i++)
        b.box(x0 + 5.25 + i * 10.5, y + lv - 0.56, z0 + gal * 0.5, 3.2, 0.06, 0.5, 0, mul(warm, 2.6), {
          emit: true,
          faces: "xXzZ",
          sub: 1e3,
        });
      // the floor slab's edge, a glass balustrade with a rail
      b.box(x, y + lv - 0.5, z0 + 0.35, w, 0.5, 0.7, 0, concrete, { faces: "zY", sub: 30 });
      if (k > 0) {
        b.box(x, y, z0 + 0.5, w, 1.05, 0.06, 0, mul(lin("#9ab8c8"), 0.5), { faces: "z", sub: 30 });
        b.box(x, y + 1.05, z0 + 0.5, w, 0.07, 0.1, 0, lin("#c8c8d0"), { faces: "zY", sub: 30 });
      }
      // the gallery floor (seen from the tower roof and the air)
      b.quad([x0, y + 0.02, z0], [x1, y + 0.02, z0], [x1, y + 0.02, zb], [x0, y + 0.02, zb], mul(lit, 0.5), [0, 1, 0], {
        emit: true,
        sub: 1e3,
      });
    }
    // end walls of the gallery zone, the roof slab oversailing the front, the cornice
    for (const ex of [x0, x1]) b.box(ex, 0, z0 + gal / 2, 1.2, h, gal, 0, stone);
    b.box(x, h - 1, z0 + gal / 2 - 0.9, w + 2.4, 1, gal + 1.8, 0, stone, { top: lin("#4a4a52") });
    b.box(x, h, z0 + gal / 2 - 0.9, w + 3, 0.5, gal + 2.4, 0, mul(stone, 1.12), { top: lin("#4a4a52") });
    // stone piers every 21 m, slim steel mullions between, the glass
    const bays = 10;
    for (let i = 0; i <= bays; i++) {
      const px = x0 + (w * i) / bays;
      b.box(px, 0, z0 - 0.3, 1.5, h - 1, 1.5, 0, stone, { sub: 7 });
      b.box(px, 0, z0 - 0.3, 1.9, 1.2, 1.9, 0, mul(stone, 0.8), { sub: 1e3 });
      // an uplight washing each pier
      lights.push({ p0: [px, 1.6, z0 - 1.3], col: mul(warm, 0.9), size: 0.5 });
      if (i < bays) {
        const bw = w / bays;
        if (!c.lite) {
          for (let j = 1; j < 4; j++) {
            const mx = px + (bw * j) / 4;
            b.bar([mx, 0, z0 - 0.05], [mx, h - 1, z0 - 0.05], 0.06, lin("#22242a"), true);
          }
          panes.push([
            [px + bw - 0.75, 0, z0 - 0.08],
            [px + 0.75, 0, z0 - 0.08],
            [px + 0.75, h - 1, z0 - 0.08],
            [px + bw - 0.75, h - 1, z0 - 0.08],
          ]);
        }
      }
    }
    // the entrance: a stone portal two bays wide standing proud of the front, the name over it
    const ex = x0 + w * 0.5;
    const ew = (w / bays) * 2;
    for (const s of [-1, 1]) b.box(ex + (s * ew) / 2, 0, z0 - 2.2, 2.6, h + 5, 3.2, 0, mul(stone, 1.05), { sub: 8 });
    b.box(ex, h - 1, z0 - 2.2, ew + 2.6, 6, 3.2, 0, mul(stone, 1.05), { top: lin("#4a4a52") });
    b.box(ex, 5.6, z0 - 3.2, ew - 2.6, 0.35, 3.4, 0, lin("#2a2c32"), { sub: 1e3 });
    b.box(ex, 5.55, z0 - 3.2, ew - 3.4, 0.05, 2.8, 0, mul(warm, 2.4), { emit: true, faces: "xXzZ", sub: 1e3 });
    signs.push({
      p: [ex, h + 0.4, z0 - 3.85],
      yaw: 180,
      w: ew - 2,
      h: 3.6,
      lit: [0, 0, 0],
      emit: 2.6,
      draw: (g, W, H) => {
        g.fillStyle = "#eaf6ff";
        g.textAlign = "center";
        g.textBaseline = "middle";
        g.font = `800 ${Math.round(H * 0.86)}px ${FONTS.display}`;
        const t = "CIVIC GALLERIA";
        const tw = g.measureText(t).width;
        g.save();
        g.translate(W / 2, H * 0.54);
        g.scale(Math.min(1.5, (W * 0.96) / tw), 1);
        g.fillText(t, 0, 0);
        g.restore();
      },
    });
    // the barrel-vault glass roof over the nave: lit from inside, steel ribs
    const vz = zb + (d - gal) / 2,
      vr = 13,
      vy = h + 3;
    const seg = 8;
    const arc = (i: number): [number, number] => {
      const a = (i / seg) * Math.PI;
      return [vz - Math.cos(a) * vr, vy + Math.sin(a) * vr * 0.62];
    };
    const vx0 = x0 + 8,
      vx1 = x1 - 8;
    for (let i = 0; i < seg; i++) {
      const [za, ya] = arc(i),
        [zc, yc] = arc(i + 1);
      const am = ((i + 0.5) / seg) * Math.PI;
      const glow = 0.2 + 0.2 * Math.sin(am);
      b.quad(
        [vx0, ya, za],
        [vx1, ya, za],
        [vx1, yc, zc],
        [vx0, yc, zc],
        mul(lin("#c8dcf0"), glow),
        [0, Math.sin(am), -Math.cos(am)],
        {
          emit: true,
          sub: 1e3,
        },
      );
    }
    for (let k = 0; k <= 18; k++) {
      const rx = vx0 + ((vx1 - vx0) * k) / 18;
      for (let i = 0; i < seg; i++) {
        const [za, ya] = arc(i),
          [zc, yc] = arc(i + 1);
        b.bar([rx, ya + 0.05, za], [rx, yc + 0.05, zc], k % 6 === 0 ? 0.22 : 0.09, lin("#2a2c34"), true);
      }
    }
    for (let i = 1; i < seg; i++) {
      const [za, ya] = arc(i);
      b.bar([vx0, ya + 0.06, za], [vx1, ya + 0.06, za], 0.07, lin("#2a2c34"), true);
    }
    // gable ends of the vault
    for (const gx of [vx0, vx1])
      for (let i = 0; i < seg; i++) {
        const [za, ya] = arc(i),
          [zc, yc] = arc(i + 1);
        b.quad(
          [gx, vy, za],
          [gx, vy, zc],
          [gx, yc, zc],
          [gx, ya, za],
          mul(lin("#c8dcf0"), 0.3),
          [gx === vx0 ? -1 : 1, 0, 0],
          {
            emit: true,
            sub: 1e3,
          },
        );
      }
    // roof plant
    for (let k = 0; k < 6; k++) b.box(x0 + 14 + k * 36, h + 3, zb + d - gal - 8, 7, 2.4, 4, 0, lin("#6a6c70"));
  }
  const person = (x: number, z: number, y = 0) => {
    const h = 1.6 + R() * 0.25;
    const coat = lin(["#1a1a22", "#2a2430", "#3a2a24", "#24303a", "#40383a"][Math.floor(R() * 5)]);
    b.box(x, y, z, 0.5, h * 0.82, 0.3, R() * 3, coat, { sub: 1e3 });
    b.box(x, y + h * 0.82, z, 0.24, h * 0.18, 0.24, 0, lin("#3a3028"), { sub: 1e3 });
  };
  for (let i = 0; i < (c.lite ? 30 : 110); i++) {
    const k = i % 4;
    person(MALL.x - MALL.w / 2 + 2 + R() * (MALL.w - 4), MALL.z0 + 1 + R() * (MALL.gal - 2.2), k * MALL.lv + 0.02);
  }
  for (let i = 0; i < (c.lite ? 10 : 40); i++) person(MALL.x - MALL.w / 2 + R() * MALL.w, MALL.z0 - 1.5 - R() * 7);

  // ---- the department store (north-east): stone with light slots, display windows on the street, its name
  {
    const { x, z, w, d, h } = STORE;
    shopRow(b, x, 0, z, w, d, 0, mul(stone, 0.8), 5);
    b.box(x, SHOP_H, z, w, h - SHOP_H, d, 0, stone, { top: lin("#4a4a52") });
    b.box(x, SHOP_H, z, w + 1.6, 0.5, d + 1.6, 0, mul(stone, 1.1), { sub: 30 });
    b.box(x, h, z, w + 1.2, 0.8, d + 1.2, 0, mul(stone, 1.1), { top: lin("#4a4a52"), sub: 30 });
    for (const y of [11, 17.5]) {
      b.box(x, y, z, w + 0.5, 0.35, d + 0.5, 0, mul(warm, 1.5), { emit: true, faces: "xXzZ", sub: 1e3 });
      b.box(x, y + 0.35, z, w + 1.2, 0.5, d + 1.2, 0, mul(stone, 0.9), { sub: 30 });
    }
    // vertical fins
    for (let k = 0; k < 14; k++) {
      b.box(x - w / 2 - 0.3, 18.4, z - d / 2 + 3 + k * 5.7, 0.6, h - 18.6, 0.5, 0, mul(stone, 0.85), { sub: 1e3 });
      b.box(x - w / 2 + 3 + k * 6.2, 18.4, z - d / 2 - 0.3, 0.5, h - 18.6, 0.6, 0, mul(stone, 0.85), { sub: 1e3 });
    }
    const name = (g: CanvasRenderingContext2D, W: number, H: number) => {
      g.fillStyle = "#fff0d8";
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.font = `300 ${Math.round(H * 0.8)}px ${FONTS.body}`;
      const t = "ORBIT & CO.";
      g.save();
      g.translate(W / 2, H * 0.54);
      g.scale(Math.min(1.6, (W * 0.94) / g.measureText(t).width), 1);
      g.fillText(t, 0, 0);
      g.restore();
    };
    signs.push({ p: [x - w / 2 - 0.1, 12.6, z - 8], yaw: 270, w: 30, h: 3.8, lit: [0, 0, 0], emit: 2.2, draw: name });
    signs.push({ p: [x - 10, 12.6, z - d / 2 - 0.1], yaw: 180, w: 30, h: 3.8, lit: [0, 0, 0], emit: 2.2, draw: name });
    for (let k = 0; k < 4; k++) b.box(x - 24 + k * 16, h + 0.8, z + 10, 6, 2.2, 4, 0, lin("#6a6c70"));
  }

  // ---- the skybridge: a glazed box truss on Y-headed piers from the store down the east side to the campus
  {
    const { x, y, z0, z1 } = BRIDGE;
    const zc = (z0 + z1) / 2,
      len = z0 - z1;
    const bw = 6.4,
      bh = 4.4;
    for (let z = z1 + 25; z <= z0 - 20; z += 31.25) {
      b.box(x, 0, z, 1.5, y - 3.2, 1.5, 0, concrete, { sub: 6 });
      b.box(x, 0, z, 2.2, 0.9, 2.2, 0, mul(concrete, 0.8), { sub: 1e3 });
      for (const s of [-1, 1]) b.bar([x, y - 3.4, z], [x + s * 2.6, y - 0.3, z], 0.42, concrete);
      b.box(x, y - 0.55, z, bw + 0.6, 0.5, 1.4, 0, concrete, { sub: 1e3 });
    }
    b.box(x, y - 0.1, zc, bw + 0.3, 0.75, len, 0, concrete, { sub: 20 });
    b.box(x, y + bh, zc, bw + 1.1, 0.45, len, 0, lin("#5a5c66"), { sub: 20 });
    // the lit ceiling, a floor that reads from above through the glass, truss posts and diagonals
    b.box(x, y + bh - 0.12, zc, bw - 0.6, 0.1, len, 0, mul(cool, 0.75), { emit: true, faces: "xXzZ", sub: 1e3 });
    b.quad(
      [x - bw / 2, y + bh - 0.01, z1],
      [x + bw / 2, y + bh - 0.01, z1],
      [x + bw / 2, y + bh - 0.01, z0],
      [x - bw / 2, y + bh - 0.01, z0],
      mul(cool, 0.5),
      [0, -1, 0],
      { emit: true, sub: 1e3 },
    );
    b.quad(
      [x - bw / 2, y + 0.66, z1],
      [x + bw / 2, y + 0.66, z1],
      [x + bw / 2, y + 0.66, z0],
      [x - bw / 2, y + 0.66, z0],
      mul(cool, 0.2),
      [0, 1, 0],
      { emit: true, sub: 1e3 },
    );
    const N = Math.round(len / 6.25);
    for (const s of [-1, 1]) {
      const fx = x + (s * bw) / 2;
      for (let i = 0; i <= N; i++) {
        const z = z1 + (len * i) / N;
        b.bar([fx, y + 0.65, z], [fx, y + bh, z], 0.1, lin("#7e8088"), true);
        if (i < N && !c.lite) {
          const zn = z1 + (len * (i + 1)) / N;
          b.bar([fx, y + (i % 2 ? bh : 0.65), z], [fx, y + (i % 2 ? 0.65 : bh), zn], 0.055, lin("#6a6c74"), true);
        }
      }
      b.bar([fx, y + 1.7, z1], [fx, y + 1.7, z0], 0.04, lin("#6a6c74"), true);
      if (!c.lite)
        panes.push([
          [fx + s * 0.04, y + 0.65, s > 0 ? z0 : z1],
          [fx + s * 0.04, y + 0.65, s > 0 ? z1 : z0],
          [fx + s * 0.04, y + bh, s > 0 ? z1 : z0],
          [fx + s * 0.04, y + bh, s > 0 ? z0 : z1],
        ]);
    }
    for (let i = 0; i < (c.lite ? 8 : 26); i++) person(x + (R() - 0.5) * 4.4, z1 + 6 + R() * (len - 12), y + 0.66);
    // where it lands: a glazed lift core on the campus podium
    b.box(x + 8, 0, z1 - 14, 30, y + bh + 6, 28, 0, lin("#6a7684"), { fac: [Win.OfficeHi, 41], top: lin("#33343c") });
    b.box(x + 8, y + bh + 6, z1 - 14, 31, 0.8, 29, 0, lin("#8a8c94"), { top: lin("#33343c") });
  }

  // ---- the office campus (south-east): a podium of shops and lobbies, three curtain-wall towers with lit crowns
  {
    shopRow(b, CAMPUS.x, 0, CAMPUS.z, CAMPUS.w, CAMPUS.d, 0, lin("#5c5c66"), 9);
    b.box(CAMPUS.x, SHOP_H, CAMPUS.z, CAMPUS.w, CAMPUS.h - SHOP_H, CAMPUS.d, 0, lin("#74747e"), {
      faces: "xXzZY",
      top: lin("#3c3c44"),
    });
    b.box(CAMPUS.x, CAMPUS.h, CAMPUS.z, CAMPUS.w + 0.8, 0.9, CAMPUS.d + 0.8, 0, lin("#84848e"), {
      top: lin("#3c3c44"),
    });
    for (const [x, z, w, h, name] of OFFICE) {
      const y0 = CAMPUS.h + 0.9;
      const col = lin("#6e7e90");
      b.box(x, y0, z, w, h, w, 0, col, { fac: [Win.OfficeHi, z * 0.01 + 2], faces: "xXzZ" });
      // corner piers proud of the glass
      for (const sx of [-1, 1])
        for (const sz of [-1, 1])
          b.box(x + (sx * w) / 2, y0, z + (sz * w) / 2, 1.6, h + 4, 1.6, 0, lin("#9a9ca4"), { sub: 16 });
      // the crown: a louvred plant floor, a lit band behind fins, a roof slab, a mast with a warning lamp
      const yc = y0 + h;
      b.box(x, yc, z, w - 0.6, 4, w - 0.6, 0, lin("#3a3c44"), { fac: [10, 3], faces: "xXzZ" });
      b.box(x, yc + 4, z, w - 3, 7, w - 3, 0, mul(lin("#cfe4ff"), 1.25), { emit: true, faces: "xXzZ", sub: 1e3 });
      const fins = Math.round(w / 2.6);
      for (let i = 0; i <= fins; i++) {
        const o = -w / 2 + 0.8 + ((w - 1.6) * i) / fins;
        for (const s of [-1, 1]) {
          b.box(x + o, yc + 4, z + s * (w / 2 - 1.2), 0.3, 7, 0.7, 0, lin("#2a2c34"), { faces: "xXzZ", sub: 1e3 });
          b.box(x + s * (w / 2 - 1.2), yc + 4, z + o, 0.7, 7, 0.3, 0, lin("#2a2c34"), { faces: "xXzZ", sub: 1e3 });
        }
      }
      b.box(x, yc + 11, z, w - 0.4, 1.2, w - 0.4, 0, lin("#80828c"), { top: lin("#33343c") });
      b.box(x, yc + 12.2, z, w * 0.3, 3.5, w * 0.3, 0, lin("#55575f"));
      b.bar([x, yc + 15.7, z], [x, yc + 34, z], 0.22, lin("#3a3a40"), true);
      lights.push({ p0: [x, yc + 34.5, z], col: [4, 0.2, 0.06], size: 1.2, blink: 0.4, duty: 0.5, phase: x * 0.01 });
      // the tenant's name under the crown, toward the plaza
      const draw = (g: CanvasRenderingContext2D, W: number, H: number) => {
        g.fillStyle = "#f4fbff";
        g.textAlign = "center";
        g.textBaseline = "middle";
        g.font = `800 ${Math.round(H * 0.9)}px ${FONTS.display}`;
        g.save();
        g.translate(W / 2, H * 0.54);
        g.scale(Math.min(1.4, (W * 0.96) / g.measureText(name).width), 1);
        g.fillText(name, 0, 0);
        g.restore();
      };
      const sw = w * 0.72,
        sh = Math.max(3.4, w * 0.11);
      signs.push({ p: [x - w / 2 - 0.12, yc - sh - 1.2, z], yaw: 270, w: sw, h: sh, lit: [0, 0, 0], emit: 3, draw });
      signs.push({ p: [x, yc - sh - 1.2, z + w / 2 + 0.12], yaw: 0, w: sw, h: sh, lit: [0, 0, 0], emit: 3, draw });
    }
  }

  // ---- the forecourt fountain (west): basin, lit water, a jet, a ring of bollard lights
  b.lathe(
    FOUNTAIN.x,
    FOUNTAIN.z,
    [
      [16.6, 0],
      [16.6, 0.9],
      [15.6, 0.9],
      [15.2, 0.45],
    ],
    32,
    lin("#a8a49c"),
  );
  b.disc(FOUNTAIN.x, FOUNTAIN.z, 15.3, 15.3, 0.5, (x, z) => {
    const r = Math.hypot(x - FOUNTAIN.x, z - FOUNTAIN.z);
    return mul(lin("#60d0ff"), 0.35 + 0.5 * Math.exp(-r * r * 0.012));
  });
  b.lathe(
    FOUNTAIN.x,
    FOUNTAIN.z,
    [
      [2.6, 0.4],
      [2.0, 2.4],
      [4.2, 2.9],
      [4.4, 3.2],
      [0.6, 3.2],
      [0.5, 5.2],
    ],
    16,
    lin("#a8a49c"),
  );
  for (let k = 0; k < 16; k++) {
    const a = (k / 16) * Math.PI * 2;
    const x = FOUNTAIN.x + Math.cos(a) * 22,
      z = FOUNTAIN.z + Math.sin(a) * 22;
    b.box(x, 0, z, 0.3, 0.9, 0.3, 0, steel, { sub: 1e3 });
    lights.push({ p0: [x, 1.0, z], col: mul(lin("#a0e8ff"), 0.9), size: 0.35 });
  }
  // two four-storey blocks closing the forecourt north and south, shops under them
  const blocks: Bldg[] = [];
  let seed = 11;
  for (const z of [-82, 82])
    blocks.push({ x: -206, z, w: 110, d: 34, h: 19, g: 0, seed: seed++, style: Win.FlatsHi, col: lin("#a89c8c") });

  // ---- the public car park (north-west): open decks, lit soffits, a ramp core
  {
    const { x, z, w, d, lv, n } = CARPARK;
    for (let k = 0; k <= n; k++) {
      const y = k * lv;
      if (k > 0) b.box(x, y - 0.45, z, w, 0.45, d, 0, concrete, { top: lin("#55565c"), sub: 20 });
      if (k < n) {
        // the spandrel upstand, the lit soffit of the deck above, columns
        b.box(x, y, z, w + 0.3, 1.05, d + 0.3, 0, mul(concrete, 0.95), { faces: "xXzZ", sub: 20 });
        b.quad(
          [x - w / 2, y + lv - 0.46, z - d / 2],
          [x + w / 2, y + lv - 0.46, z - d / 2],
          [x + w / 2, y + lv - 0.46, z + d / 2],
          [x - w / 2, y + lv - 0.46, z + d / 2],
          mul(cool, 0.32),
          [0, -1, 0],
          { emit: true, sub: 1e3 },
        );
        b.box(x, y + 1.05, z, w - 12, lv - 1.5, d - 12, 0, mul(cool, 0.1), { emit: true, faces: "xXzZ", sub: 1e3 });
        for (let i = 0; i <= 8; i++)
          for (const s of [-1, 1]) {
            b.box(x - w / 2 + 0.4 + ((w - 0.8) * i) / 8, y, z + s * (d / 2 - 0.4), 0.7, lv, 0.7, 0, concrete, {
              sub: 1e3,
            });
            if (i < 6)
              b.box(x + s * (w / 2 - 0.4), y, z - d / 2 + 0.4 + ((d - 0.8) * (i + 1)) / 7, 0.7, lv, 0.7, 0, concrete, {
                sub: 1e3,
              });
          }
        // parked cars on the edge bays of each deck
        if (!c.lite)
          for (let i = 0; i < 14; i++) {
            if (R() < 0.35) continue;
            const cx = x - w / 2 + 6 + i * 5.5;
            cars.push({
              p0: [cx, y + 0.02, z - d / 2 + 3.4],
              p1: [cx, y + 0.02, z - d / 2 - 10],
              speed: 0,
              phase: 0,
              col: PAINTS[Math.floor(R() * PAINTS.length)],
              van: R() < 0.2,
            });
          }
      }
    }
    b.box(x + w / 2 + 3.5, 0, z + 6, 7, n * lv + 4, 9, 0, lin("#7a7c84"), { top: lin("#3c3c44") });
    signs.push({
      p: [x + w / 2 + 7.02, n * lv - 3.2, z + 6],
      yaw: 90,
      w: 5,
      h: 5,
      lit: [0, 0, 0],
      emit: 2.4,
      draw: (g, W, H) => {
        g.fillStyle = "#1c4fd0";
        g.fillRect(0, 0, W, H);
        g.fillStyle = "#fff";
        g.textAlign = "center";
        g.textBaseline = "middle";
        g.font = `900 ${Math.round(H * 0.86)}px ${FONTS.display}`;
        g.fillText("P", W / 2, H * 0.55);
      },
    });
  }

  // ---- the blocks: east a transit plaza with two slabs behind, south a row of mid-rises, a hotel south-west
  blocks.push({ x: 236, z: -62, w: 64, d: 40, h: 50, g: 0, seed: seed++, style: Win.FlatsHi, col: lin("#9a9088") });
  blocks.push({ x: 244, z: 52, w: 52, d: 72, h: 66, g: 0, seed: seed++, style: Win.OfficeHi, col: lin("#72808e") });
  for (let i = 0; i < 6; i++)
    blocks.push({
      x: -92 + i * 37,
      z: -166,
      w: 32,
      d: 30,
      h: 16 + R() * 16,
      g: 0,
      seed: seed++,
      style: i % 3 === 1 ? Win.OfficeHi : Win.FlatsHi,
      col: i % 3 === 1 ? lin("#70808c") : undefined,
    });
  blocks.push({ x: -60, z: -236, w: 70, d: 50, h: 58, g: 0, seed: seed++ });
  blocks.push({ x: 46, z: -240, w: 60, d: 60, h: 84, g: 0, seed: seed++ });
  const HOTEL = { x: -196, z: -200, w: 56, d: 38, h: 78 };
  blocks.push({ ...HOTEL, g: 0, seed: seed++, style: Win.FlatsHi, col: lin("#b0a898") });
  blocks.push({ x: -258, z: -246, w: 40, d: 60, h: 30, g: 0, seed: seed++, style: Win.FlatsHi });
  blocks.push({ x: -250, z: 250, w: 50, d: 44, h: 44, g: 0, seed: seed++ });
  blocks.push({ x: 60, z: 252, w: 90, d: 50, h: 52, g: 0, seed: seed++ });
  blocks.push({ x: -90, z: 256, w: 80, d: 44, h: 40, g: 0, seed: seed++ });
  blocks.push({ x: 250, z: 255, w: 56, d: 50, h: 70, g: 0, seed: seed++ });
  {
    const draw = (g: CanvasRenderingContext2D, W: number, H: number) => {
      g.fillStyle = "#ffd9a0";
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.font = `700 ${Math.round(H * 0.8)}px ${FONTS.body}`;
      const t = "HOTEL LUMINA";
      g.save();
      g.translate(W / 2, H * 0.54);
      g.scale(Math.min(1.5, (W * 0.96) / g.measureText(t).width), 1);
      g.fillText(t, 0, 0);
      g.restore();
    };
    // channel letters on a frame on the roof, toward the plaza
    const y = HOTEL.h + 1.6;
    signs.push({ p: [HOTEL.x, y, HOTEL.z + HOTEL.d / 2 - 2], yaw: 0, w: 40, h: 5, lit: [0, 0, 0], emit: 2.6, draw });
    signs.push({ p: [HOTEL.x + HOTEL.w / 2 - 2, y, HOTEL.z], yaw: 90, w: 30, h: 5, lit: [0, 0, 0], emit: 2.6, draw });
    for (let k = -2; k <= 2; k++) {
      b.bar(
        [HOTEL.x + k * 9, HOTEL.h, HOTEL.z + HOTEL.d / 2 - 2.1],
        [HOTEL.x + k * 9, y + 5, HOTEL.z + HOTEL.d / 2 - 2.1],
        0.1,
        steel,
        true,
      );
      b.bar(
        [HOTEL.x + HOTEL.w / 2 - 2.1, HOTEL.h, HOTEL.z + k * 6.5],
        [HOTEL.x + HOTEL.w / 2 - 2.1, y + 5, HOTEL.z + k * 6.5],
        0.1,
        steel,
        true,
      );
    }
  }
  // the grid beyond the first ring of blocks
  const cols = [-381, -211, 0, 211, 381];
  for (const bx of cols)
    for (const bz of cols) {
      if (Math.max(Math.abs(bx), Math.abs(bz)) < 300) continue;
      const wx = bx === 0 ? 200 : 140,
        wz = bz === 0 ? 200 : 140;
      const n = bx === 0 || bz === 0 ? 3 : 2;
      for (let k = 0; k < n; k++) {
        const along = bx === 0 ? "x" : "z";
        const o = ((k + 0.5) / n - 0.5) * (along === "x" ? wx : wz);
        const far = Math.max(Math.abs(bx), Math.abs(bz)) > 340;
        blocks.push({
          x: bx + (along === "x" ? o : (R() - 0.5) * 30),
          z: bz + (along === "z" ? o : (R() - 0.5) * 30),
          w: along === "x" ? wx / n - 12 : 60 + R() * 40,
          d: along === "z" ? wz / n - 12 : 60 + R() * 40,
          h: 26 + R() * (far ? 120 : 70),
          g: 0,
          seed: seed++,
        });
      }
    }
  // (lighter than Downtown's brick: pale stone, concrete and glass that still read under the evening sky)
  const WALLS = ["#b4aca0", "#9aa0aa", "#c0b8a8", "#8c96a4", "#a8a098", "#b8b4b0"].map((k) => lin(k));
  for (const o of blocks) {
    o.col ??= WALLS[o.seed % WALLS.length];
    building(b, o, R, lights, { signs: false, tanks: false, shops: o.h < 90 });
  }
  // rooftop signs: channel letters on a steel frame, made-up sponsors (brands.md), toward the plaza
  const roofSign = (o: Bldg, text: string, colour: string, face: "n" | "s" | "e" | "w") => {
    const top = o.h;
    const along = face === "n" || face === "s" ? o.w : o.d;
    const w = Math.min(along * 0.8, text.length * 3.4),
      h = Math.min(6, (w / text.length) * 1.9);
    const sx = face === "e" ? 1 : face === "w" ? -1 : 0,
      sz = face === "n" ? 1 : face === "s" ? -1 : 0;
    const x = o.x + sx * (o.w / 2 - 1.5),
      z = o.z + sz * (o.d / 2 - 1.5);
    const yaw = face === "n" ? 0 : face === "e" ? 90 : face === "s" ? 180 : 270;
    signs.push({
      p: [x, top + 2.2, z],
      yaw,
      w,
      h,
      lit: [0, 0, 0],
      emit: 2.4,
      draw: (g, W, H) => {
        g.fillStyle = colour;
        g.textAlign = "center";
        g.textBaseline = "middle";
        g.font = `900 ${Math.round(H * 0.92)}px ${FONTS.display}`;
        g.save();
        g.translate(W / 2, H * 0.55);
        g.scale(Math.min(1.5, (W * 0.97) / g.measureText(text).width), 1);
        g.fillText(text, 0, 0);
        g.restore();
      },
    });
    const n = Math.max(2, Math.round(w / 6));
    for (let k = 0; k <= n; k++) {
      const u = -w / 2 + (w * k) / n;
      const px = x + (sz !== 0 ? u : -sx * 0.25),
        pz = z + (sx !== 0 ? u : -sz * 0.25);
      b.bar([px, top, pz], [px, top + 2.2 + h, pz], 0.09, steel, true);
      b.bar([px, top + 2.2 + h, pz], [px - sx * 2.4, top, pz - sz * 2.4], 0.06, steel, true);
    }
    for (const yy of [2.2, 2.2 + h]) {
      const e0: V3 = [x + (sz !== 0 ? -w / 2 : -sx * 0.25), top + yy, z + (sx !== 0 ? -w / 2 : -sz * 0.25)];
      const e1: V3 = [x + (sz !== 0 ? w / 2 : -sx * 0.25), top + yy, z + (sx !== 0 ? w / 2 : -sz * 0.25)];
      b.bar(e0, e1, 0.07, steel, true);
    }
  };
  const SIGNED: [number, string, string, "n" | "s" | "e" | "w"][] = [
    [2, "PULSE", "#ff5ad0", "w"],
    [3, "HELIONEX", "#ffe04a", "w"],
    [5, "NOVA COLA", "#ff4a3a", "n"],
    [7, "IGNIQ", "#4ab8ff", "n"],
    [10, "ZEPHYR OIL", "#8ad8ff", "n"],
    [13, "LUMENX", "#e8f6ff", "e"],
    [15, "AEROVANCE", "#bfe4ff", "s"],
    [16, "SLIPSTREAM", "#6ae8ff", "s"],
    [17, "TURBOLUX", "#ffc84a", "w"],
  ];
  for (const [i, text, colour, face] of SIGNED) if (blocks[i]) roofSign(blocks[i], text, colour, face);

  // ---- traffic: cars round the boulevard (both ways, two lanes) and along the grid's streets, parked cars at the
  // kerbs; each moving car carries its lamps (sprites on the same loop)
  const head = mul(lin("#fff2d8"), 2.0),
    tail: V3 = [2.2, 0.1, 0.05];
  const drive = (p0: V3, p1: V3, speed: number, phase: number, fade: boolean) => {
    const L = Math.hypot(p1[0] - p0[0], p1[2] - p0[2]);
    const f: V3 = [(p1[0] - p0[0]) / L, 0, (p1[2] - p0[2]) / L],
      r: V3 = [f[2], 0, -f[0]];
    const sp = speed / L;
    cars.push({ p0, p1, speed: sp, phase, col: PAINTS[Math.floor(R() * PAINTS.length)], fade, van: R() < 0.15 });
    for (const s of [-0.78, 0.78]) {
      const at = (p: V3, o: number): V3 => [p[0] + f[0] * o + r[0] * s, 0.7, p[2] + f[2] * o + r[2] * s];
      lights.push({ p0: at(p0, 2.3), p1: at(p1, 2.3), speed: sp, phase, col: head, size: 0.4 });
      lights.push({ p0: at(p0, -2.3), p1: at(p1, -2.3), speed: sp, phase, col: tail, size: 0.34 });
    }
  };
  // the boulevard: the same phases on each side, so a car leaving one side's end enters the next side's start
  const nLoop = c.lite ? 3 : 5;
  const loopPh = Array.from({ length: nLoop }, (_, i) => (i + R() * 0.5) / nLoop);
  for (const [lane, dirn, v] of [
    [2.3, 1, 11],
    [6.8, 1, 9],
    [2.3, -1, 12],
    [6.8, -1, 9.5],
  ]) {
    // dirn 1: anticlockwise seen from above on the outer lanes (drive on the right)
    const e = C0 + dirn * lane;
    const cs: V3[] = [
      [e, 0.02, -e],
      [e, 0.02, e],
      [-e, 0.02, e],
      [-e, 0.02, -e],
    ];
    if (dirn < 0) cs.reverse();
    for (let s = 0; s < 4; s++)
      for (let i = 0; i < nLoop; i++) drive(cs[s], cs[(s + 1) % 4], v, (loopPh[i] + lane * 0.37) % 1, false);
  }
  // the streets running out from the boulevard's corners and the next streets of the grid
  for (const cc of [C0, C0 + PITCH])
    for (const sc of [-1, 1])
      for (const dirn of [-1, 1]) {
        const n = c.lite ? 2 : cc === C0 ? 4 : 5;
        for (let i = 0; i < n; i++) {
          const ph = (i + R() * 0.7) / n;
          const v = 10 + R() * 5;
          const o = sc * cc + dirn * 2.4;
          const far = 560;
          if (cc === C0) {
            // beyond the boulevard's corners only (the ring carries the traffic between them)
            const a = C0 + RW + 4;
            for (const sa of [-1, 1]) {
              const [u0, u1] = dirn * sa > 0 ? [sa * a, sa * far] : [sa * far, sa * a];
              drive([o, 0.02, u0], [o, 0.02, u1], v, ph, true);
              drive([u1, 0.02, o], [u0, 0.02, o], v, (ph + 0.4) % 1, true);
            }
          } else {
            drive([o, 0.02, -dirn * far], [o, 0.02, dirn * far], v, ph, true);
            drive([dirn * far, 0.02, o], [-dirn * far, 0.02, o], v, (ph + 0.4) % 1, true);
          }
        }
      }
  // parked along the boulevard's outer kerb and in front of the galleria
  if (!c.lite) {
    const e = C0 + RW - 1.3;
    for (let i = 0; i < 4; i++)
      for (let k = -9; k <= 9; k++) {
        if (R() < 0.45 || Math.abs(k * 11.5) > 104) continue;
        const a = k * 11.5 + (R() - 0.5) * 2;
        const [x, z, dx, dz] =
          i === 0 ? [a, -e, 1, 0] : i === 1 ? [e, a, 0, 1] : i === 2 ? [a, e, -1, 0] : [-e, a, 0, -1];
        cars.push({
          p0: [x, 0.02, z],
          p1: [x + dx, 0.02, z + dz],
          speed: 0,
          phase: 0,
          col: PAINTS[Math.floor(R() * PAINTS.length)],
          van: R() < 0.2,
        });
      }
  }

  const mat = envMaterial(c.air, c.time);
  root.add(streets(c.air, c.lite));
  root.add(...b.meshes(mat));
  root.add(carMesh(cars, c.air, c.time));
  root.add(labels(signs, c.air));
  if (panes.length) root.add(glazing(panes, c.air, [0.01, 0.014, 0.02], [0.05, 0.06, 0.09]));
  root.add(sparks(lights, c.air, c.time));
  root.add(
    puffs(
      "steam",
      [
        {
          p: [FOUNTAIN.x, 5, FOUNTAIN.z],
          r: 0.8,
          h: 9,
          n: 18,
          col: mul(lin("#d0e8ff"), 0.25),
          lit: mul(lin("#a0e8ff"), 0.45),
        },
      ],
      c.air,
      c.time,
    ),
  );
  root.add(
    rings(
      [
        { r: 640, y0: 0, h: 200, style: "city", seed: 17, col: lin("#262f48"), haze: 0.3, acc: lin("#e0e8ff") },
        {
          r: 790,
          y0: 0,
          h: 150,
          style: "city",
          seed: 19,
          col: lin("#2f3b5a"),
          haze: 0.55,
          acc: mul(lin("#ffd8a8"), 0.8),
        },
      ],
      c.air,
      c.time,
    ),
  );
  return { root };
}
