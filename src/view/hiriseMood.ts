// HIRISE's air (the lighting-mood pass; nothing here collides or is baked): what the baked lamps look like in the
// haze of a car park at night, drawn from the arena's own light list (src/sim/arenas/hirise.ts `lights`, by tag):
//   halos    a soft glow round every lit fitting (tubes, the corkscrew's bulkheads, pole lamps, lobby doors, the
//            aviation lanterns, the lights of the few parked cars left on)
//   cones    the light hanging under each tube and pole lamp, the shaft down the atrium from the gantry's lamp
//   flicker  the tubes on their way out: the tube itself, its halo, its cone and its pool on the floor stutter
//            together (the bake holds a dim share of their light, so the bay is never black)
// Three instanced draws and one small mesh, all additive; a phone gets the halos and the flicker only.
import * as THREE from "three";
import { GLOW, glsl } from "./glow.ts";
import type { ArenaDef } from "../sim/arena.ts";
import { DAY_U } from "./day/relight.ts";
import { ATRIUM, CRADLE, LEVELS } from "../sim/arenas/hirise.ts";

const FLICK = `
float hsh(float n){ return fract(sin(n * 91.3458) * 47453.5453); }
// 0 steady; 1 a failing tube (mostly lit, stuttering in bursts, sometimes out for a moment); 2 a slow beacon pulse; 3 on from dusk to dawn
uniform vec4 dyLamp;
float fxOf(float fx, float ph, float t){
  if (fx < 0.5) return 1.0;
  if (fx > 2.5) return dyLamp.x;
  if (fx > 1.5) return 0.35 + 0.65 * smoothstep(0.55, 1.0, sin(t * 2.6 + ph * 6.283) * 0.5 + 0.5);
  float slow = hsh(floor(t * 0.9 + ph * 7.0) + ph * 13.0);
  float fast = hsh(floor(t * 17.0) + ph * 29.0);
  float lit = slow > 0.45 ? 1.0 : (slow > 0.12 ? step(0.45, fast) : 0.0);
  return 0.06 + 0.94 * lit * (0.85 + 0.15 * fast);
}`;

type Spot = { p: number[]; c: THREE.Color; s: [number, number]; fx: number; k: number; ph?: number };

function instanced(spots: Spot[], quad: number[]): THREE.InstancedBufferGeometry {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(quad, 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  const at = new Float32Array(spots.length * 3),
    col = new Float32Array(spots.length * 3),
    par = new Float32Array(spots.length * 4);
  spots.forEach((q, i) => {
    at.set(q.p, i * 3);
    col.set([q.c.r * q.k, q.c.g * q.k, q.c.b * q.k], i * 3);
    par.set([q.s[0], q.s[1], q.fx, q.ph ?? 0.5], i * 4);
  });
  g.setAttribute("aAt", new THREE.InstancedBufferAttribute(at, 3));
  g.setAttribute("aCol", new THREE.InstancedBufferAttribute(col, 3));
  g.setAttribute("aPar", new THREE.InstancedBufferAttribute(par, 4));
  g.instanceCount = spots.length;
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 12, 0), 140);
  return g;
}

export function makeHiriseMood(
  def: ArenaDef,
  fogDensity: number,
  lite: boolean,
): { root: THREE.Group; update(time: number): void } {
  const root = new THREE.Group();
  const time = { value: 0 };
  const lin = (hex: string) => new THREE.Color(hex).convertSRGBToLinear();
  const halos: Spot[] = [],
    cones: Spot[] = [],
    pools: Spot[] = [];
  const tubes: number[] = [],
    tubeCol: number[] = [],
    tubePh: number[] = [];
  for (const l of def.lights ?? []) {
    const c = lin(l.color);
    const [x, y, z] = l.p;
    // (a phase from where the lamp is: the same tube's halo, cone and pool stutter together)
    const ph = (Math.abs(x * 0.173 + z * 0.311 + y * 0.057) % 1) + 0.01;
    switch (l.tag) {
      case "tube":
        halos.push({ p: [x, y + 0.12, z], c, s: [2.3, 1.1], fx: 0, k: 0.5 });
        cones.push({ p: [x, y + 0.1, z], c, s: [5.2, 4.4], fx: 0, k: 0.1 });
        break;
      case "flicker": {
        halos.push({ p: [x, y + 0.12, z], c, s: [2.3, 1.1], fx: 1, k: 0.5, ph });
        cones.push({ p: [x, y + 0.1, z], c, s: [5.2, 4.4], fx: 1, k: 0.1, ph });
        pools.push({ p: [x, y - 5.16, z], c, s: [7.5, 7.5], fx: 1, k: 0.16, ph });
        // the tube itself (its prim is drawn dead)
        const b = new THREE.BoxGeometry(2.5, 0.075, 0.11).translate(x, y + 0.185, z).toNonIndexed();
        const pos = b.getAttribute("position").array as Float32Array;
        tubes.push(...pos);
        for (let i = 0; i < pos.length / 3; i++) {
          tubeCol.push(c.r * 5, c.g * 5, c.b * 5);
          tubePh.push(ph);
        }
        break;
      }
      case "helix":
        halos.push({ p: [x, y + 0.3, z], c, s: [1.6, 1.3], fx: 0, k: 0.45 });
        break;
      case "pole":
        halos.push({ p: [x, y - 0.3, z], c, s: [2.0, 2.0], fx: 3, k: 0.3 });
        cones.push({ p: [x, y - 0.3, z], c, s: [9.5, 6.3], fx: 3, k: 0.045 });
        break;
      case "flood":
        halos.push({ p: [x, y + 0.2, z], c, s: [2.6, 2.6], fx: 3, k: 0.5 });
        break;
      case "lobby":
        halos.push({ p: [x, y, z], c, s: [3.4, 3.0], fx: 0, k: 0.22 });
        break;
      case "avi":
        halos.push({ p: [x, y - 0.6, z], c, s: [3.2, 3.2], fx: 2, k: 1.5, ph });
        break;
      case "head":
        halos.push({ p: [x, y, z], c, s: [2.4, 1.2], fx: 3, k: 0.9 });
        break;
      case "tail":
        halos.push({ p: [x, y, z], c, s: [2.6, 1.0], fx: 3, k: 0.8 });
        break;
      case "gantry":
        halos.push({ p: [x, y, z], c, s: [4, 4], fx: 0, k: 0.7 });
        // the shaft down the atrium: from the gantry's lamp to the ground deck
        cones.push({
          p: [x, y, z],
          c,
          s: [Math.min(ATRIUM.x1 - ATRIUM.x0, ATRIUM.z1 - ATRIUM.z0) * 0.8, y - LEVELS[0] - 0.4],
          fx: 0,
          k: 0.11,
        });
        cones.push({ p: [x, y, z], c, s: [(CRADLE.x1 - CRADLE.x0) * 1.2, y - CRADLE.y], fx: 0, k: 0.1 });
        break;
    }
  }
  const common = {
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  };
  const head = `attribute vec3 aAt; attribute vec3 aCol; attribute vec4 aPar; uniform float time; uniform float fogDensity;
    varying vec2 vQ; varying vec3 vC; ${FLICK}`;
  // halos: camera-facing, wider than tall for a tube; they thin out as you close in (no white-out against the lens)
  const haloMat = new THREE.ShaderMaterial({
    ...common,
    uniforms: { ...DAY_U, time, fogDensity: { value: fogDensity } },
    vertexShader: `${head}
      void main(){ vQ = position.xy;
        vec4 mv = viewMatrix * vec4(aAt, 1.0);
        float d = -mv.z;
        vC = aCol * fxOf(aPar.z, aPar.w, time) * exp(-fogDensity * d) * smoothstep(1.5, 9.0, d);
        // (the haze spreads a far light: a little bigger with distance)
        mv.xy += position.xy * aPar.xy * (1.0 + min(d, 90.0) * 0.012);
        gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `varying vec2 vQ; varying vec3 vC;
      void main(){ float r = length(vQ); float a = pow(max(1.0 - r, 0.0), 2.6); gl_FragColor = vec4(vC * a * ${glsl(GLOW.halo)}, 1.0); }`,
  });
  const halo = new THREE.Mesh(instanced(halos, [-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), haloMat);
  halo.renderOrder = 6;
  halo.matrixAutoUpdate = false;
  root.add(halo);
  if (!lite && cones.length) {
    // cones: upright quads turned to the camera about the vertical, top at the lamp; narrow at the top, spreading
    // down, fading toward the floor and the edges; gone as the camera comes inside one
    const coneMat = new THREE.ShaderMaterial({
      ...common,
      uniforms: { ...DAY_U, time, fogDensity: { value: fogDensity } },
      vertexShader: `${head}
        void main(){ vQ = position.xy;
          vec3 to = cameraPosition - aAt; float dh = length(to.xz);
          vec2 r = dh > 0.001 ? vec2(to.z, -to.x) / dh : vec2(1.0, 0.0);
          vec3 w = aAt + vec3(r.x, 0.0, r.y) * position.x * aPar.x - vec3(0.0, position.y * aPar.y, 0.0);
          vec4 mv = viewMatrix * vec4(w, 1.0);
          vC = aCol * fxOf(aPar.z, aPar.w, time) * exp(-fogDensity * dh) * smoothstep(aPar.x * 0.6, aPar.x * 1.8, dh);
          gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `varying vec2 vQ; varying vec3 vC;
        void main(){ float hw = mix(0.22, 1.0, vQ.y); float e = abs(vQ.x) / hw;
          float a = pow(max(1.0 - e, 0.0), 1.5) * (1.0 - vQ.y) * (1.0 - vQ.y) * smoothstep(0.0, 0.04, vQ.y) / hw;
          gl_FragColor = vec4(vC * a, 1.0); }`,
    });
    const cone = new THREE.Mesh(instanced(cones, [-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0]), coneMat);
    cone.renderOrder = 5;
    cone.matrixAutoUpdate = false;
    root.add(cone);
  }
  if (pools.length) {
    const poolMat = new THREE.ShaderMaterial({
      ...common,
      uniforms: { ...DAY_U, time, fogDensity: { value: fogDensity } },
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
      vertexShader: `${head}
        void main(){ vQ = position.xz;
          vec4 mv = viewMatrix * vec4(aAt + vec3(position.x * aPar.x, 0.0, position.z * aPar.y), 1.0);
          vC = aCol * fxOf(aPar.z, aPar.w, time) * exp(fogDensity * mv.z);
          gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `varying vec2 vQ; varying vec3 vC;
        void main(){ float r = length(vQ); float a = pow(max(1.0 - r, 0.0), 1.6); gl_FragColor = vec4(vC * a, 1.0); }`,
    });
    const pool = new THREE.Mesh(instanced(pools, [-1, 0, -1, -1, 0, 1, 1, 0, 1, 1, 0, -1]), poolMat);
    pool.renderOrder = 3;
    pool.matrixAutoUpdate = false;
    root.add(pool);
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(tubes, 3));
    g.setAttribute("aCol", new THREE.Float32BufferAttribute(tubeCol, 3));
    g.setAttribute("aPh", new THREE.Float32BufferAttribute(tubePh, 1));
    const tube = new THREE.Mesh(
      g,
      new THREE.ShaderMaterial({
        uniforms: { ...DAY_U, time, fogDensity: { value: fogDensity } },
        vertexShader: `attribute vec3 aCol; attribute float aPh; uniform float time; uniform float fogDensity;
          varying vec3 vC; ${FLICK}
          void main(){ vec4 mv = modelViewMatrix * vec4(position, 1.0);
            vC = aCol * fxOf(1.0, aPh, time) * exp(fogDensity * mv.z); gl_Position = projectionMatrix * mv; }`,
        fragmentShader: `varying vec3 vC; void main(){ gl_FragColor = vec4(vC + vec3(0.02), 1.0); }`,
      }),
    );
    tube.matrixAutoUpdate = false;
    root.add(tube);
  }
  // (the decks' tubes burn all day)
  for (const o of root.children) o.userData.day = "sign";
  return {
    root,
    update(t: number) {
      time.value = t;
    },
  };
}
