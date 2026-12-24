// Snowfall round the camera (Tundra). Flakes in three depth layers (near 24 m, mid 60 m, far 130 m boxes wrapped
// round the camera, so parallax reads), each flake with hashed random position, size, fall speed and its own sway
// (two sines plus a slow gust on the wind) on game time, so the arena-select loops repeat. Near flakes are bigger,
// faster and softer; far ones small points. Soft irregular sprites (a lobed disc). Lit by the arena's lights (its
// skylight banks and lamps from data/lights.json as a few soft point lights, plus the moonlit sky), brighter as they
// pass a lamp. They fade at their box's edges (no pop on the wrap) and close to the camera, and never fall under a
// roof: a heightmap of the arena's highest surface per 2 m cell hides flakes below it (bridges, decks, the tower).
import * as THREE from "three";
import { buildArena, type ArenaDef } from "../../sim/arena.ts";
import lightsJson from "../../../data/lights.json" with { type: "json" };
import { airUniforms, lin, rng, type Air, type V3 } from "./kit.ts";

const LAYERS = [
  { box: 22, share: 0.45, size: [0.04, 0.075], fall: [1.1, 1.7] },
  { box: 56, share: 0.35, size: [0.06, 0.1], fall: [0.9, 1.4] },
  { box: 120, share: 0.2, size: [0.1, 0.16], fall: [0.8, 1.2] },
];
const CELL = 2;
const MAXL = 24;

/** The arena's top surface height per cell (highest up-facing drawn face over it), as a float texture. */
function roofMap(def: ArenaDef): { tex: THREE.DataTexture; half: number; n: number } {
  const half = def.size / 2 + 8;
  const n = Math.ceil((half * 2) / CELL);
  const h = new Float32Array(n * n).fill(-50);
  const a = buildArena(def);
  for (const t of a.tris) {
    if (t.hidden) continue;
    const ux = t.b.x - t.a.x,
      uy = t.b.y - t.a.y,
      uz = t.b.z - t.a.z,
      vx = t.c.x - t.a.x,
      vy = t.c.y - t.a.y,
      vz = t.c.z - t.a.z;
    const ny = uz * vx - ux * vz,
      l = Math.hypot(uy * vz - uz * vy, ny, ux * vy - uy * vx);
    if (l < 1e-6 || ny / l < 0.3) continue;
    // rasterise: each cell centre inside the triangle (in xz) takes the triangle's height there
    const i0 = Math.max(0, Math.floor((Math.min(t.a.x, t.b.x, t.c.x) + half) / CELL)),
      i1 = Math.min(n - 1, Math.floor((Math.max(t.a.x, t.b.x, t.c.x) + half) / CELL)),
      j0 = Math.max(0, Math.floor((Math.min(t.a.z, t.b.z, t.c.z) + half) / CELL)),
      j1 = Math.min(n - 1, Math.floor((Math.max(t.a.z, t.b.z, t.c.z) + half) / CELL));
    const det = (t.b.x - t.a.x) * (t.c.z - t.a.z) - (t.c.x - t.a.x) * (t.b.z - t.a.z);
    if (Math.abs(det) < 1e-9) continue;
    for (let j = j0; j <= j1; j++)
      for (let i = i0; i <= i1; i++) {
        // the cell's centre and corners: the triangle covers the cell if any of them is inside
        let best = -Infinity;
        for (const [ox, oz] of [
          [0.5, 0.5],
          [0.05, 0.05],
          [0.95, 0.05],
          [0.05, 0.95],
          [0.95, 0.95],
        ]) {
          const x = (i + ox) * CELL - half,
            z = (j + oz) * CELL - half;
          const u = ((x - t.a.x) * (t.c.z - t.a.z) - (t.c.x - t.a.x) * (z - t.a.z)) / det,
            v = ((t.b.x - t.a.x) * (z - t.a.z) - (x - t.a.x) * (t.b.z - t.a.z)) / det;
          if (u < -1e-4 || v < -1e-4 || u + v > 1 + 1e-4) continue;
          best = Math.max(best, t.a.y + u * (t.b.y - t.a.y) + v * (t.c.y - t.a.y));
        }
        if (best > h[j * n + i]) h[j * n + i] = best;
      }
  }
  const tex = new THREE.DataTexture(h, n, n, THREE.RedFormat, THREE.FloatType);
  tex.magFilter = tex.minFilter = THREE.NearestFilter;
  tex.needsUpdate = true;
  return { tex, half, n };
}

/** Soft point lights for the flakes, in their own colours: the light banks (data/lights.json's spots), the station's
 * mast flood and door lamps, and a spread of the amber bank lamps. */
function flakeLights(): { pos: THREE.Vector4[]; col: THREE.Vector3[] } {
  const pos: THREE.Vector4[] = [],
    col: THREE.Vector3[] = [];
  const add = (p: number[], dy: number, w: number, c: string) => {
    if (pos.length >= MAXL) return;
    pos.push(new THREE.Vector4(p[0], p[1] + dy, p[2], w));
    col.push(new THREE.Vector3(...lin(c)));
  };
  for (const g of tundraLights.spots ?? []) add(g.p, -2, g.power / 3600, g.color);
  const lamps = tundraLights.lamps ?? [];
  const big = lamps.filter((l) => l.p[1] > 1.5),
    small = lamps.filter((l) => l.p[1] <= 1.5);
  for (const L of big) add(L.p, 0, Math.min(L.power / 900, 9), L.color);
  const step = Math.max(1, Math.ceil(small.length / Math.max(1, MAXL - pos.length)));
  for (let i = 0; i < small.length; i += step)
    add(small[i].p, 1.5, (small[i].power / 700) * Math.min(step, 3), small[i].color);
  while (pos.length < MAXL) add([0, -999, 0], 0, 0, "#000000");
  return { pos, col };
}

const tundraLights = lightsJson.tundra as unknown as {
  spots?: { p: number[]; power: number; color: string }[];
  lamps?: { p: number[]; power: number; color: string }[];
};

export function snowfall(def: ArenaDef, a: Air, time: { value: number }, lite: boolean): THREE.Mesh {
  const total = lite ? 800 : 2200;
  const R = rng(97);
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  const A = new Float32Array(total * 4),
    B = new Float32Array(total * 4),
    C = new Float32Array(total * 4);
  let k = 0;
  for (const L of LAYERS)
    for (let i = 0; i < Math.round(total * L.share) && k < total; i++, k++) {
      // position in the layer's box (0..1), size, fall speed; sway frequencies / phases; layer box
      A.set([R(), R(), R(), L.size[0] + (L.size[1] - L.size[0]) * R() ** 1.6], k * 4);
      B.set([L.fall[0] + (L.fall[1] - L.fall[0]) * R(), 0.35 + R() * 0.8, 0.9 + R() * 1.6, R() * 6.283], k * 4);
      C.set([L.box, R() * 6.283, 0.25 + R() * 0.5, R()], k * 4);
    }
  g.setAttribute("aA", new THREE.InstancedBufferAttribute(A, 4));
  g.setAttribute("aB", new THREE.InstancedBufferAttribute(B, 4));
  g.setAttribute("aC", new THREE.InstancedBufferAttribute(C, 4));
  g.instanceCount = k;
  const roof = roofMap(def);
  const sky = lin("#8aa0c8");
  const fl = flakeLights();
  const m = new THREE.Mesh(
    g,
    new THREE.ShaderMaterial({
      uniforms: {
        ...airUniforms(a),
        time,
        roof: { value: roof.tex },
        roofHalf: { value: roof.half },
        lights: { value: fl.pos },
        lightC: { value: fl.col },
        skyL: { value: new THREE.Vector3(...(sky.map((v) => v * 0.9) as V3)) },
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */ `
        attribute vec4 aA; attribute vec4 aB; attribute vec4 aC;
        uniform float time; uniform sampler2D roof; uniform float roofHalf;
        uniform vec4 lights[${MAXL}]; uniform vec3 lightC[${MAXL}]; uniform vec3 skyL;
        varying vec2 vUv; varying vec3 vC; varying float vA; varying float vSoft; varying float vSeed; varying float vD;
        void main() {
          float box = aC.x, t = time;
          // wind with a slow gust, each flake's own sway (two sines) and fall
          float gust = 0.6 + 0.4 * sin(t * 0.13 + aC.y) * sin(t * 0.071);
          vec3 drift = vec3(0.9 * t + 0.6 * sin(t * 0.21), 0.0, 0.35 * t);
          vec3 sway = vec3(sin(t * aB.z + aB.w) * aB.y + sin(t * aB.z * 2.3 + aC.y) * aB.y * 0.35,
                           0.0,
                           cos(t * aB.z * 0.8 + aB.w * 1.7) * aB.y * 0.8);
          vec3 p0 = aA.xyz * box + drift * gust * (0.7 + 0.6 * aC.w) + sway + vec3(0.0, -aB.x * t, 0.0);
          // wrapped round the camera in this layer's box
          vec3 o = mod(p0 - cameraPosition + box * 0.5, box) - box * 0.5;
          vec3 p = cameraPosition + o;
          // fade at the box's edges (the wrap never pops)
          vec3 e = abs(o) / (box * 0.5);
          float edge = 1.0 - smoothstep(0.75, 1.0, max(max(e.x, e.y), e.z));
          // under a roof: hidden below the highest surface over this cell (out of the map: the sky)
          vec2 ruv = (p.xz + roofHalf) / (roofHalf * 2.0);
          float top = (ruv.x > 0.0 && ruv.x < 1.0 && ruv.y > 0.0 && ruv.y < 1.0) ? texture2D(roof, ruv).r : -50.0;
          float open = smoothstep(top - 0.2, top + 0.4, p.y);
          // light: the moonlit sky and the arena's lamps / banks
          vec3 L = skyL;
          for (int i = 0; i < ${MAXL}; i++) {
            vec3 d = lights[i].xyz - p;
            float d2 = dot(d, d);
            L += lightC[i] * lights[i].w / (1.0 + d2 * 0.004) * 0.08;
          }
          vec4 mv = viewMatrix * vec4(p, 1.0);
          float dist = -mv.z;
          // at least ~1.2 px; near flakes a little bigger and softer
          float pxm = 2.0 * dist / (projectionMatrix[1][1] * 540.0);
          float s = max(aA.w, pxm * 1.2);
          float near = smoothstep(6.0, 1.5, dist);
          s *= 1.0 + near * 0.8;
          mv.xy += position.xy * s;
          vUv = position.xy;
          vSoft = 0.3 + near * 0.5;
          vSeed = aC.y;
          vD = dist;
          // brightness: energy conserved as a flake grows past its size; close to the camera it fades
          vA = edge * open * smoothstep(0.4, 1.4, dist) * min(1.0, (aA.w / s) * (aA.w / s) * 2.0 + 0.35);
          vC = L;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 fogCol; uniform vec3 hazeCol; uniform float fogDensity;
        varying vec2 vUv; varying vec3 vC; varying float vA; varying float vSoft; varying float vSeed; varying float vD;
        void main() {
          // a lobed disc: the radius wobbles with the angle (a crystal clump, not a hard dot)
          float an = atan(vUv.y, vUv.x);
          float r = length(vUv) * (1.0 + 0.07 * sin(an * 5.0 + vSeed * 3.0) + 0.06 * sin(an * 2.0 - vSeed * 5.0));
          // a soft core and a fainter halo: clumped crystals, a little motion-soft
          float a = (1.0 - smoothstep(0.0, 1.0, r)) * (0.55 + 0.45 * (1.0 - smoothstep(0.2, 0.2 + vSoft, r)));
          float f = 1.0 - exp(-fogDensity * max(vD - 8.0, 0.0));
          a *= vA * (1.0 - f * 0.9);
          gl_FragColor = vec4(vC * a * 1.6, 1.0);
        }`,
    }),
  );
  m.frustumCulled = false;
  m.renderOrder = 2;
  return m;
}
