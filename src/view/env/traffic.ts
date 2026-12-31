// Traffic for the surroundings (shared: Road Kill's freeways; Downtown, Plaza and HIRISE streets can use it): low-poly
// vehicles that CARRY the head- and tail-lights (the owner: lights floating with no car under them are "stupid").
// One instanced draw of a 44-triangle car (body, cabin, two lamps each end) stretched per instance into saloons,
// vans and box trucks, driven along straight or arc streams in the vertex shader on the world clock; the glow sprites
// that make the lamps read at distance come back as Sparks riding the same clock (add them to the arena's sparks()).
//   const t = traffic([{ a, b, n: 26, speed: 30, seed: 1 }, { arc: { c, r, a0, a1 }, n: 6, speed: 16, seed: 2 }], air, time, { sky, lamp });
//   root.add(t.mesh); lights.push(...t.lights);
import * as THREE from "three";
import type { Herd } from "../herds.ts";
import { airUniforms, rng, type Air, type Spark, type V3 } from "./kit.ts";
import { DAY_GLSL, DAY_ON_GLSL, DAY_U } from "../day/relight.ts";
import { HORIZON } from "./horizonTex.ts";
import cardData from "../../../data/cards.json" with { type: "json" };

export interface Stream {
  /** A straight run from a to b (vehicles loop along it), at road height. */
  a?: V3;
  b?: V3;
  /** Or an arc about c (its y = road height) of radius r from angle a0 to a1 (rad; x = cos, z = sin). */
  arc?: { c: V3; r: number; a0: number; a1: number };
  /** Vehicles on it, their speed (m/s). */
  n: number;
  speed: number;
  seed: number;
  /** Share of box trucks (default 0.15) and vans (0.2). */
  trucks?: number;
  vans?: number;
  /** Standing: no lamps on. */
  parked?: boolean;
}
export interface TrafficLook {
  /** Light on the bodies: from above (sky + street lamps) and from below / the sides (linear). */
  sky: V3;
  lamp: V3;
  /** Lamp colours (linear, above 1 blooms). */
  head?: V3;
  tail?: V3;
  /** Glow sprite sizes (m); 0 = no sprites. */
  glow?: number;
}

const PAINT: V3[] = [
  [0.5, 0.5, 0.52],
  [0.07, 0.07, 0.08],
  [0.6, 0.6, 0.58],
  [0.3, 0.05, 0.04],
  [0.06, 0.12, 0.3],
  [0.25, 0.26, 0.28],
  [0.45, 0.36, 0.2],
  [0.1, 0.22, 0.14],
];

/** The unit vehicle: position = (x -0.5..0.5, y level 0..2, z -0.5..0.5), aPart 0 body, 1 cabin, 2 head lamp, 3 tail. */
function unitCar(): { pos: number[]; nor: number[]; part: number[] } {
  const pos: number[] = [],
    nor: number[] = [],
    part: number[] = [];
  const quad = (a: number[], b: number[], c: number[], d: number[], n: number[], p: number) => {
    for (const v of [a, b, c, a, c, d]) {
      pos.push(...v);
      nor.push(...n);
      part.push(p);
    }
  };
  const box = (p: number, top: boolean) => {
    const x = 0.5,
      z = 0.5;
    quad([-x, 0, z], [x, 0, z], [x, 1, z], [-x, 1, z], [0, 0, 1], p);
    quad([x, 0, -z], [-x, 0, -z], [-x, 1, -z], [x, 1, -z], [0, 0, -1], p);
    quad([x, 0, z], [x, 0, -z], [x, 1, -z], [x, 1, z], [1, 0, 0], p);
    quad([-x, 0, -z], [-x, 0, z], [-x, 1, z], [-x, 1, -z], [-1, 0, 0], p);
    if (top) quad([-x, 1, z], [x, 1, z], [x, 1, -z], [-x, 1, -z], [0, 1, 0], p);
  };
  box(0, true);
  box(1, true);
  // a truck's trailer and its running gear (nothing on the others: three axles as dark blocks)
  box(4, true);
  for (const k of [5, 6, 7]) box(k, false);
  for (const sx of [-1, 1]) {
    const x0 = sx * 0.2,
      x1 = sx * 0.44;
    quad(
      [Math.min(x0, x1), 0, 0.5],
      [Math.max(x0, x1), 0, 0.5],
      [Math.max(x0, x1), 1, 0.5],
      [Math.min(x0, x1), 1, 0.5],
      [0, 0, 1],
      2,
    );
    quad(
      [Math.max(x0, x1), 0, -0.5],
      [Math.min(x0, x1), 0, -0.5],
      [Math.min(x0, x1), 1, -0.5],
      [Math.max(x0, x1), 1, -0.5],
      [0, 0, -1],
      3,
    );
  }
  return { pos, nor, part };
}

export function traffic(
  streams: Stream[],
  air: Air,
  time: { value: number },
  look: TrafficLook,
): { mesh: THREE.Mesh; lights: Spark[] } {
  const head = look.head ?? [3.4, 3.0, 2.2],
    tail = look.tail ?? [3.0, 0.16, 0.07];
  const glow = look.glow ?? 0.5;
  const P0: number[] = [],
    P1: number[] = [],
    A: number[] = [],
    S: number[] = [],
    C: number[] = [];
  const lights: Spark[] = [];
  for (const s of streams) {
    const R = rng(s.seed * 977 + 13);
    let L: number;
    if (s.arc) L = Math.abs(s.arc.a1 - s.arc.a0) * s.arc.r;
    else L = Math.hypot(s.b![0] - s.a![0], s.b![1] - s.a![1], s.b![2] - s.a![2]);
    const sp = s.speed / L;
    for (let j = 0; j < s.n; j++) {
      const ph = (j + 0.15 + R() * 0.7) / s.n;
      const k = R();
      const truck = k < (s.trucks ?? 0.15),
        van = !truck && k < (s.trucks ?? 0.15) + (s.vans ?? 0.2);
      // w, length, body height, cabin height; cabin from c0 to c1 along the body (-0.5 rear .. 0.5 nose), clearance
      const dim = truck
        ? [2.5, 11 + R() * 4.5, 2.2, 0.55, 0.28, 0.47, 0.55]
        : van
          ? [1.95, 4.8 + R() * 0.6, 0.85, 0.95, -0.5, 0.24, 0.3]
          : [1.8, 4.2 + R() * 0.5, 0.62, 0.55, -0.3, 0.14, 0.22];
      const col = truck && R() < 0.6 ? ([0.55, 0.55, 0.52] as V3) : PAINT[Math.floor(R() * PAINT.length)];
      if (s.arc) {
        P0.push(...s.arc.c);
        P1.push(s.arc.r, s.arc.a0, s.arc.a1);
      } else {
        P0.push(...s.a!);
        P1.push(...s.b!);
      }
      A.push(sp, ph, s.arc ? 1 : 0, dim[6]);
      S.push(dim[0], dim[1], dim[2], dim[3]);
      C.push(col[0], col[1], col[2], dim[4] * 10 + 5 + (dim[5] + 0.5) * 0.99);
      if (!s.arc && glow > 0 && !s.parked) {
        const d: V3 = [(s.b![0] - s.a![0]) / L, (s.b![1] - s.a![1]) / L, (s.b![2] - s.a![2]) / L];
        const y = dim[6] + dim[2] * 0.6;
        for (const [end, c, size] of [
          [1, head, glow],
          [-1, tail, glow * 0.9],
        ] as [number, V3, number][])
          for (const sx of [-1, 1]) {
            const o: V3 = [
              d[0] * end * dim[1] * 0.5 + d[2] * sx * dim[0] * 0.32,
              y,
              d[2] * end * dim[1] * 0.5 - d[0] * sx * dim[0] * 0.32,
            ];
            lights.push({
              p0: [s.a![0] + o[0], s.a![1] + o[1], s.a![2] + o[2]],
              p1: [s.b![0] + o[0], s.b![1] + o[1], s.b![2] + o[2]],
              speed: sp,
              phase: ph,
              col: [c[0] * 0.8, c[1] * 0.8, c[2] * 0.8],
              size,
            });
          }
      }
    }
  }
  const n = A.length / 4;
  const u = unitCar();
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(u.pos, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(u.nor, 3));
  g.setAttribute("aPart", new THREE.Float32BufferAttribute(u.part, 1));
  g.setAttribute("aP0", new THREE.InstancedBufferAttribute(new Float32Array(P0), 3));
  g.setAttribute("aP1", new THREE.InstancedBufferAttribute(new Float32Array(P1), 3));
  g.setAttribute("aA", new THREE.InstancedBufferAttribute(new Float32Array(A), 4));
  g.setAttribute("aS", new THREE.InstancedBufferAttribute(new Float32Array(S), 4));
  g.setAttribute("aC", new THREE.InstancedBufferAttribute(new Float32Array(C), 4));
  g.instanceCount = n;
  const mesh = new THREE.Mesh(
    g,
    new THREE.ShaderMaterial({
      uniforms: {
        ...airUniforms(air),
        time,
        ...DAY_U,
        map: HORIZON.cards,
        on: HORIZON.on,
        uSky: { value: new THREE.Vector3(...look.sky) },
        uLamp: { value: new THREE.Vector3(...look.lamp) },
        uHead: { value: new THREE.Vector3(...head) },
        uTail: { value: new THREE.Vector3(...tail) },
      },
      vertexShader: /* glsl */ `
        attribute float aPart; attribute vec3 aP0; attribute vec3 aP1; attribute vec4 aA; attribute vec4 aS; attribute vec4 aC;
        uniform float time;
        varying vec3 vCol; varying vec3 vN; varying vec3 vW; varying float vPart; varying float vY; varying vec3 vSide;
        void main() {
          float t = fract(time * aA.x + aA.y);
          vec3 c; vec3 dir;
          if (aA.z > 0.5) {
            float a = mix(aP1.y, aP1.z, t);
            c = aP0 + vec3(cos(a), 0.0, sin(a)) * aP1.x;
            dir = vec3(-sin(a), 0.0, cos(a)) * sign(aP1.z - aP1.y);
          } else {
            c = mix(aP0, aP1, t);
            dir = normalize(aP1 - aP0);
          }
          vec3 right = vec3(dir.z, 0.0, -dir.x);
          float w = aS.x, len = aS.y, bh = aS.z, ch = aS.w, clear = aA.w;
          float c0 = floor(aC.w) / 10.0 - 0.5, c1 = fract(aC.w) / 0.99 - 0.5;
          vec3 p = position;
          vec3 l;
          bool truck = clear > 0.5;
          // which of the sheet's four sides a truck carries, and where on it this corner is
          vSide = vec3(0.5 - p.z * sign(normal.x + 0.01), p.y, abs(normal.x) > 0.5 ? floor(fract(aA.y * 37.7 + len * 3.1) * 4.0) : -1.0);
          if (aPart > 4.5) {
            float k = aPart - 5.0;
            float z = truck ? (k < 0.5 ? 0.5 * len - 1.3 : k < 1.5 ? -0.5 * len + 2.6 : -0.5 * len + 1.3) : (k < 0.5 ? 0.31 * len : k < 1.5 ? -0.31 * len : -0.31 * len);
            float r = truck ? 0.5 : 0.32;
            l = vec3(p.x * (w + 0.04), p.y * r * 2.0, z + p.z * r * 2.0 * mix(1.0, 0.72, abs(p.y - 0.5) * 2.0));
          } else if (aPart > 3.5) l = truck ? vec3(p.x * w * 1.02, 1.05 + p.y * 2.85, mix(-0.5 * len, 0.5 * len - 2.7, p.z + 0.5)) : vec3(0.0);
          else if (aPart < 0.5) l = truck ? vec3(p.x * w * 0.94, clear + p.y * bh, 0.5 * len - 1.05 + p.z * (2.1 - 0.35 * p.y)) : vec3(p.x * w, clear + p.y * bh, p.z * len);
          else if (aPart < 1.5) {
            // the cabin: narrower, its roof shorter than its waist
            float z = mix(c0, c1, p.z + 0.5);
            float mid = (c0 + c1) * 0.5;
            z = mix(z, mix(z, mid, ch < 1.0 ? 0.22 : 0.02), p.y);
            l = vec3(p.x * w * mix(0.94, 0.82, p.y), clear + bh + p.y * ch, z * len);
          } else l = vec3(p.x * w, clear + bh * (0.5 + 0.28 * p.y), p.z * (len + 0.04));
          vec3 world = c + right * l.x + vec3(0.0, l.y, 0.0) + dir * l.z;
          vN = right * normal.x + vec3(0.0, normal.y, 0.0) + dir * normal.z;
          vCol = aC.rgb; vPart = aPart; vW = world;
          vY = truck ? (aPart < 0.5 ? (p.y - 0.42) * 1.9 : -1.0) : aPart < 1.5 && aPart > 0.5 ? p.y : -1.0;
          gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 fogCol; uniform vec3 hazeCol; uniform float fogDensity;
        uniform vec3 uSky; uniform vec3 uLamp; uniform vec3 uHead; uniform vec3 uTail;
        varying vec3 vCol; varying vec3 vN; varying vec3 vW; varying float vPart; varying float vY; varying vec3 vSide;
        uniform sampler2D map; uniform float on;
        ${DAY_GLSL}
        ${DAY_ON_GLSL}
        const vec2 STRIP[4] = vec2[4](${cardData.trucks.map((v) => `vec2(${v[0].toFixed(5)}, ${v[1].toFixed(5)})`).join(", ")});
        void main() {
          vec3 n = normalize(vN);
          vec3 c;
          float burn = mix(0.12, 1.0, dyLamp.x);
          vec2 st = STRIP[clamp(int(vSide.z + 0.5), 0, 3)];
          vec3 side = texture2D(map, vec2(clamp(vSide.x, 0.002, 0.998), mix(st.y, st.x, vSide.y))).rgb;
          bool wheel = vPart > 4.5, box = vPart > 3.5 && !wheel;
          if (vPart > 2.5 && vPart < 3.5) c = uTail * burn;
          else if (vPart > 1.5 && vPart < 2.5) c = uHead * burn;
          else {
            vec3 alb = vCol;
            if (wheel) alb = vec3(0.02);
            else if (box) {
              // the trailer: a side off the sheet; doors with their bars at the back; a pale roof
              alb = vSide.z > -0.5 && on > 0.5 ? side : vec3(0.42, 0.42, 0.4);
              if (vSide.z < -0.5 && abs(n.y) < 0.5) alb *= 0.75 + 0.25 * step(0.03, abs(fract(vSide.y * 3.0) - 0.5));
            }
            // the glasshouse: a dark band round the cabin's sides
            if (vY > 0.12 && vY < 0.86 && abs(n.y) < 0.5) alb = vec3(0.025, 0.03, 0.04);
            c = alb * mix(dayOn(n), uSky * (0.45 + 0.55 * n.y) + uLamp * (0.35 + 0.65 * max(n.y, 0.0)), dyKey.w);
            if (dyKey.w < 0.99) c += alb * uLamp * dyLamp.x * (1.0 - dyKey.w) * 0.5;
          }
          float d = length(vW - cameraPosition);
          float f = 1.0 - exp(-fogDensity * max(d - 8.0, 0.0));
          if (vPart > 1.5 && vPart < 3.5) f *= 0.35;
          gl_FragColor = vec4(mix(c, mix(fogCol, hazeCol, smoothstep(120.0, 600.0, d)), f), 1.0);
        }`,
    }),
  );
  mesh.frustumCulled = false;
  mesh.userData.herd = { r: 9.5, y0: -0.1, y1: 4.5, time, arcs: true, phased: true } satisfies Herd;
  return { mesh, lights };
}
