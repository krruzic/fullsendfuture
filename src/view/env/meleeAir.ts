// Melee's light in the air (the hangar on the night shift, docs/handoff/mood-melee.md): moonlight standing in the
// haze under each skylight bay and each bay of the north clerestory (the same openings and moon direction the bake's
// blockers use: tools/meleelights.py, so every shaft ends on its baked patch of floor), the two show spots' beams
// onto the jet, the crane's lamps on its pallet, the apron's floodlight as a soft sheet through the east door, and the
// beacons: red obstruction lamps on the door jambs, amber flashers on the fuel tanks, the crane and the store rooms.
// Additive sprites, no lights: nothing here costs more than its fill.
import { DAY_GLSL, DAY_U } from "../day/relight.ts";
import * as THREE from "three";
import { GLOW } from "../glow.ts";
import { airUniforms, FOG_GLSL, sparks, type Air, type Spark, type V3 } from "./kit.ts";
import { HG, JET_SPOTS } from "./hangar.ts";

/** Toward the moon (themes.ts melee sky, data/lights.json melee moon). */
export const MOON: V3 = [-0.5, 0.55, 0.88];
const ML = Math.hypot(...MOON);
/** Amber flashers (x, y, z): the fuel tanks, the crane's spreader. */
export const AMBER_LAMPS: V3[] = [
  [-90, 7.1, -8],
  [90, 7.1, 8],
  [-5.5, 14.3, 0],
  [5.5, 14.3, 0],
];

/** `sky`: what comes in from the sky, and goes the way the sun or the moon stands: 1 through the roof, 2 through the
 * north windows (only while the light is on that side). */
type Beam = { top: V3[]; bot: V3[]; col: V3; fade: number; sky?: number };

/** A shaft from a quad down the moon's rays to y = stop. */
function moonShaft(q: V3[], stop: number, col: V3, sky = 1): Beam {
  return {
    top: q,
    // (stopped at the far walls: the shell is drawn from outside too)
    bot: q.map((p): V3 => {
      const dx = -MOON[0] / ML,
        dy = MOON[1] / ML,
        dz = -MOON[2] / ML;
      const t = Math.min((p[1] - stop) / dy, (HG.X - 2 - p[0]) / dx, (p[2] + HG.Z - 2) / -dz);
      return [p[0] + dx * t, p[1] - dy * t, p[2] + dz * t];
    }),
    col,
    fade: 0.45,
    sky,
  };
}

export function meleeAir(air: Air, lite: boolean): { root: THREE.Group; update(t: number): void } {
  const root = new THREE.Group();
  const time = { value: 0 };
  const beams: Beam[] = [];
  const moon: V3 = [0.012, 0.019, 0.036];
  // skylight strips (roof panels 5 and 14: z -37..-29.6 and 29.6..37), one shaft per truss bay
  const yRoof = 42.4;
  for (const [z0, z1] of [
    [-37, -29.6],
    [29.6, 37],
  ])
    for (let x = -100; x < 100; x += lite ? 40 : 20)
      beams.push(
        moonShaft(
          [
            [x + 1.5, yRoof, z0],
            [x + 18.5, yRoof, z0],
            [x + 18.5, yRoof, z1],
            [x + 1.5, yRoof, z1],
          ],
          0,
          moon,
        ),
      );
  // the north clerestory (z 74, y 20.5..27.5), one per bay between the columns
  if (!lite)
    for (let x = -100; x < 100; x += 20)
      beams.push(
        moonShaft(
          [
            [x + 1.2, HG.sill, HG.Z],
            [x + 18.8, HG.sill, HG.Z],
            [x + 18.8, HG.head, HG.Z],
            [x + 1.2, HG.head, HG.Z],
          ],
          0,
          [moon[0] * 0.7, moon[1] * 0.7, moon[2] * 0.7],
          2,
        ),
      );
  // the jet's show spots: a cone from each can to the aircraft
  for (const [p, at] of JET_SPOTS) {
    const d = new THREE.Vector3(at[0] - p[0], at[1] - p[1], at[2] - p[2]);
    const len = d.length();
    d.normalize();
    const u = new THREE.Vector3(0, 1, 0).cross(d).normalize(),
      v = d.clone().cross(u);
    const ring = (o: number, r: number): V3[] =>
      [0, 1, 2, 3, 4, 5, 6, 7].map((k): V3 => {
        const a = (k / 8) * Math.PI * 2;
        return [
          p[0] + d.x * o + (u.x * Math.cos(a) + v.x * Math.sin(a)) * r,
          p[1] + d.y * o + (u.y * Math.cos(a) + v.y * Math.sin(a)) * r,
          p[2] + d.z * o + (u.z * Math.cos(a) + v.z * Math.sin(a)) * r,
        ];
      });
    beams.push({ top: ring(1, 0.36), bot: ring(len, len * 0.36), col: [0.085, 0.075, 0.055], fade: 1.6 });
  }
  // the crane's lamps down onto its pallet in the gantry gap
  beams.push({
    top: [
      [-2.4, 12.5, -0.2],
      [2.4, 12.5, -0.2],
      [2.4, 12.5, 0.2],
      [-2.4, 12.5, 0.2],
    ],
    bot: [
      [-4, 6.35, -2.2],
      [4, 6.35, -2.2],
      [4, 6.35, 2.2],
      [-4, 6.35, 2.2],
    ],
    col: [0.05, 0.085, 0.066],
    fade: 0.8,
  });
  // the apron's floodlight through the door (z -13..13 over the 12 m wall): a sheet of lit air sloping down the hall
  beams.push({
    top: [
      [HG.X, 12.3, -13],
      [HG.X, 12.3, 13],
      [HG.X, 33.4, 13],
      [HG.X, 33.4, -13],
    ],
    bot: [
      [10, 0.3, -17.2],
      [10, 0.3, 17.2],
      [10, 23.6, 17.2],
      [10, 23.6, -17.2],
    ],
    col: [0.016, 0.021, 0.03],
    fade: 1.1,
  });
  root.add(shafts(beams, air));

  const lights: Spark[] = [];
  AMBER_LAMPS.forEach((p, i) =>
    lights.push({ p0: p, col: [3.2, 1.5, 0.1], size: 0.6, blink: 1.1, duty: 0.35, phase: i * 0.37 }),
  );
  // store-room shutters, the door jambs, the roof steel's obstruction lamps
  for (const s of [-1, 1]) {
    lights.push({
      p0: [s * 84.2, 4.5, s * 61],
      col: [3.2, 1.5, 0.1],
      size: 0.4,
      blink: 0.9,
      duty: 0.4,
      phase: s * 0.2,
    });
    for (const y of [14, 23, 32]) lights.push({ p0: [HG.X - 0.6, y, s * 14], col: [3.0, 0.1, 0.05], size: 0.5 });
  }
  root.add(sparks(lights, air, time));
  return { root, update: (t) => void (time.value = t) };
}

/** Additive shafts: each a closed tube of quads from `top` to `bot` (any polygon), bright where you look through its
 * thickness, fading along its length (`fade`: 0 = even, more = quicker). One draw. */
function shafts(list: Beam[], a: Air): THREE.Mesh {
  const pos: number[] = [],
    from: number[] = [],
    t: number[] = [];
  for (const c of list) {
    const n = c.top.length;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const q = [c.top[i], c.top[j], c.bot[j], c.bot[i]],
        o = [c.top[i], c.top[j], c.top[j], c.top[i]];
      for (const k of [0, 1, 2, 0, 2, 3]) {
        pos.push(...q[k]);
        from.push(...o[k], c.sky ?? 0);
        t.push(k < 2 ? 0 : 1, ...c.col.map((x) => x * GLOW.cone), c.fade);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  const tb = new THREE.InterleavedBuffer(new Float32Array(t), 5);
  g.setAttribute("aT", new THREE.InterleavedBufferAttribute(tb, 4, 0));
  g.setAttribute("aF", new THREE.InterleavedBufferAttribute(tb, 1, 4));
  g.setAttribute("aS", new THREE.Float32BufferAttribute(from, 4));
  g.computeVertexNormals();
  const m = new THREE.Mesh(
    g,
    new THREE.ShaderMaterial({
      uniforms: { ...airUniforms(a), ...DAY_U },
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */ `
        ${DAY_GLSL}
        const vec3 OWN = vec3(${MOON.map((v) => (v / ML).toFixed(4))});
        attribute vec4 aT; attribute float aF; attribute vec4 aS; varying vec4 vT; varying float vF; varying vec3 vW;
        void main() {
          vT = aT; vF = aF;
          vec3 p = position;
          if (aS.w < 0.5) vT.yzw *= dyLamp.z;
          else if (dyDir.y < 1.0) {
            // (a match without a day leaves dyDir straight up)
            // down the hour's own light, to the floor or the far wall
            vec3 L = max(dyDir.y, 0.05) == dyDir.y ? dyDir : normalize(vec3(dyDir.x, 0.05, dyDir.z));
            float r = aS.y / L.y;
            if (abs(L.x) > 1e-3) r = min(r, (${(HG.X - 2).toFixed(1)} + sign(L.x) * aS.x) / abs(L.x));
            if (abs(L.z) > 1e-3) r = min(r, (${(HG.Z - 2).toFixed(1)} + sign(L.z) * aS.z) / abs(L.z));
            p = aS.xyz - L * max(r, 0.0) * aT.x;
            vT.yzw = mix(dyKey.rgb * 0.0042, aT.yzw, dyKey.w) * (aS.w > 1.5 ? mix(0.7 * smoothstep(0.0, 0.2, L.z), 1.0, smoothstep(0.9, 0.995, dot(L, OWN))) : 1.0);
          }
          vec4 w = modelMatrix * vec4(p, 1.0); vW = w.xyz;
          gl_Position = projectionMatrix * viewMatrix * w;
          // (the light stands on the hall's other side: a shaft with none in it is not drawn)
          if (vT.y + vT.z + vT.w <= 0.0) gl_Position = vec4(2.0, 2.0, 2.0, 1.0); }`,
      fragmentShader: /* glsl */ `
        ${FOG_GLSL}
        varying vec4 vT; varying float vF; varying vec3 vW;
        void main() {
          vec3 v = normalize(cameraPosition - vW), n = cross(dFdx(vW), dFdy(vW));
          float face = pow(abs(dot(v, n / max(length(n), 1e-9))), 1.3);
          float fall = pow(max(1.0 - vT.x * 0.92, 0.0), vF);
          float d = length(vW - cameraPosition);
          float f = 1.0 - exp(-fogDensity * max(d - 8.0, 0.0));
          gl_FragColor = vec4(vT.yzw * face * fall * smoothstep(3.0, 14.0, d) * (1.0 - f), 1.0);
        }`,
    }),
  );
  m.renderOrder = 3;
  m.frustumCulled = false;
  m.userData.air = true;
  m.userData.day = "none";
  return m;
}
