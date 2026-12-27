// Road Kill's air at sunset (docs/handoff/mood-roadkill.md): the low sun's light made visible in the dust.
//   shafts   under the flyover and the viaduct the sun comes in sideways between the piers: vertical curtains along
//            the sun's bearing from the deck's sunward edge down to where its shadow line meets the ground, one every
//            few metres, only where a ray toward the baked sun (data/lights.json moon.dir) is clear of the piers and
//            everything else, so they land on the baked stripes of sun on the asphalt. Additive, one draw
//   cones    a soft cone under every bulkhead (sodium), every street lamp head and the station's canopy panels (white)
// Nothing here is lit geometry; phones get half the curtains.
import * as THREE from "three";
import { GLOW } from "./glow.ts";
import type { Arena } from "../sim/arena.ts";
import LIGHTS from "../../data/lights.json" with { type: "json" };
import { SKY_TIME } from "./backdrop.ts";
import { airUniforms, cones, FOG_GLSL, HASH_GLSL, lin, mul, type Air, type V3 } from "./env/kit.ts";

const RK = (LIGHTS as unknown as { roadkill: { moon: { dir: V3; color: string }; lamps: { p: V3; color: string }[] } })
  .roadkill;

/** Deck edges that face the sun (x0, z0 -> x1, z1) and the soffit's height there. */
const EDGES: [number, number, number, number, number][] = [
  // the flyover's east edge: south span, the crossing, the stub before the gap, the north span
  [8, -122, 8, 32, 12.8],
  [8, 46, 8, 122, 12.8],
  // the viaduct's south edge
  [-99, -9, 99, -9, 6.8],
];

export function makeRoadkillAir(arena: Arena, air: Air, lite: boolean): THREE.Group {
  const root = new THREE.Group();
  const S = new THREE.Vector3(...RK.moon.dir).normalize();
  const hl = Math.hypot(S.x, S.z);
  // away from the sun along the ground, and the fall of a ray per metre of it
  const ax = -S.x / hl,
    az = -S.z / hl,
    fall = S.y / hl;
  const sunCol = lin(RK.moon.color);
  const world = arena.world;
  const clear = (x: number, y: number, z: number) => {
    // the ray through (x, y, z) toward the sun, started where it lands
    const t = (y - 0.2) / fall;
    const o = { x: x + ax * t, y: 0.2, z: z + az * t };
    return !world.raycast(o, { x: S.x, y: S.y, z: S.z }, 260);
  };
  const pos: number[] = [],
    q: number[] = [];
  const step = lite ? 7 : 3.5;
  let seed = 0;
  for (const [x0, z0, x1, z1, top] of EDGES) {
    const len = Math.hypot(x1 - x0, z1 - z0);
    for (let d = step / 2; d < len; d += step) {
      const x = x0 + ((x1 - x0) * d) / len,
        z = z0 + ((z1 - z0) * d) / len;
      const ys = [1.2, 3.5, 6, 8.5, 11].filter((y) => y < top - 0.6);
      const lit = ys.filter((y) => clear(x, y, z)).length / ys.length;
      seed++;
      if (lit < 0.6) continue;
      // a triangle in the vertical plane along the sun's bearing: the edge's foot, the soffit at the edge, and
      // where the shadow line from the soffit meets the ground (plus a little before the edge, faded in)
      const run = top / fall,
        pre = 5;
      const P = (s: number, y: number) => {
        pos.push(x + ax * s, y, z + az * s);
        q.push(s, y, top, seed + lit * 0.5);
      };
      P(-pre, 0);
      P(run, 0);
      P(-pre, top + pre * fall);
    }
  }
  if (pos.length) {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("aQ", new THREE.Float32BufferAttribute(q, 4));
    const shafts = new THREE.Mesh(
      g,
      new THREE.ShaderMaterial({
        uniforms: {
          ...airUniforms(air),
          time: SKY_TIME,
          sunDir: { value: S },
          sunCol: { value: new THREE.Vector3(...mul(sunCol, (lite ? 0.3 : 0.2) * 1.4 * GLOW.cone)) },
          fall: { value: fall },
          plane: { value: new THREE.Vector3(-az, 0, ax) },
        },
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        vertexShader: /* glsl */ `
          attribute vec4 aQ; varying vec4 vQ; varying vec3 vW;
          void main() { vQ = aQ; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz;
            gl_Position = projectionMatrix * viewMatrix * w; }`,
        fragmentShader: /* glsl */ `
          ${FOG_GLSL}
          ${HASH_GLSL}
          uniform float time; uniform float fall; uniform vec3 sunDir; uniform vec3 sunCol; uniform vec3 plane;
          varying vec4 vQ; varying vec3 vW;
          void main() {
            float s = vQ.x, y = vQ.y, top = vQ.z;
            // under the deck's shadow line, soft; in from the edge; off the ground
            float under = smoothstep(0.0, 1.6, top - s * fall - y);
            float a = under * smoothstep(-5.0, 1.0, s) * smoothstep(0.0, 1.2, y);
            // streaks along the rays (constant along a ray: its height where it passes the edge), drifting dust
            float r = y + s * fall;
            float streak = 0.45 + 0.55 * vn(r * 1.9 + vQ.w * 7.3) * (0.7 + 0.6 * vn(r * 6.0 - vQ.w * 3.1));
            float dust = 0.75 + 0.5 * n2(vec2(s * 0.35 - time * 0.12, y * 0.5 + vQ.w));
            vec3 to = vW - cameraPosition;
            float d = length(to);
            to /= d;
            // dust scatters forward: brightest looking up the beam toward the sun
            float fwd = 0.4 + 1.6 * pow(max(dot(to, sunDir), 0.0), 3.0);
            float face = pow(abs(dot(to, plane)), 0.7);
            float f = 1.0 - exp(-fogDensity * max(d - 8.0, 0.0));
            float nearFade = smoothstep(2.5, 14.0, d);
            gl_FragColor = vec4(sunCol * a * streak * dust * fwd * face * nearFade * (1.0 - f), 1.0);
          }`,
      }),
    );
    shafts.renderOrder = 3;
    shafts.frustumCulled = false;
    shafts.userData.air = true;
    // (cut for the designed hour's sun)
    shafts.userData.day = "look";
    root.add(shafts);
  }
  // lamp cones: bulkheads under the two decks, the station's canopy panels, the street lamps' heads
  const list: Parameters<typeof cones>[0] = [];
  for (const { p, color } of RK.lamps) {
    const [x, y, z] = p;
    const c = lin(color);
    if (Math.abs(z) < 9 && Math.abs(y - 6.6) < 0.01)
      list.push({ p: [x, 6.55, z], w: 1.2, d: 0.3, h: 6.5, spread: 2.6, col: mul(c, 0.022) });
    else if (Math.abs(x) < 8 && y > 12 && y < 12.7)
      list.push({ p: [x, 12.55, z], w: 0.3, d: 1.2, h: 9, spread: 3, col: mul(c, 0.022) });
  }
  if (!lite)
    for (const l of arena.def.lights ?? [])
      if (!l.at)
        list.push({
          p: [l.p[0], l.p[1], l.p[2]],
          w: 0.5,
          d: 0.5,
          h: l.p[1],
          spread: 2.8,
          col: mul(lin(l.color), 0.03),
        });
  // the canopy's six recessed panels (sim/arenas/roadkillDress.ts soffitLights(-40, 6.0, 40, 28, 16))
  for (let i = 0; i < 3; i++)
    for (let k = 0; k < 2; k++)
      list.push({
        p: [-40 + ((i + 0.5) / 3 - 0.5) * 28, 5.85, 40 + ((k + 0.5) / 2 - 0.5) * 16],
        w: 5,
        d: 1.3,
        h: 5.8,
        spread: 1.6,
        col: mul(lin("#eaf2ff"), 0.035),
      });
  root.add(cones(list, air));
  return root;
}
