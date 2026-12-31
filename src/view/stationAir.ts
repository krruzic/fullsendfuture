// The Station's air (nothing here collides or is baked). What it shows is worked out from where the light really comes from:
//   shafts   the sun (by night the moon) through the hall's twelve arched windows: upright curtains along its bearing from each
//            window to the floor, barred by the window's iron. They turn with the hour. Seen from the side; whoever drives at a
//            window looks along them and sees none: nobody is blinded by them
//   dust     motes in the hall, each lit only while the way from it to the sun goes out through a window
//   glows    halos round the lamps, cones under the tubes, the failing tubes, the jumps' signals, the tracks' edges when a train
//            is due, its light in the tunnel before it comes
//   panes    old glass in the windows: dust that takes the light, a little of the hall in it
import * as THREE from "three";
import {
  BED,
  HALL,
  HE,
  HN,
  JUMPS,
  jumpAt,
  PN,
  signalAt,
  TN,
  TRACK,
  WINDOWS,
  windowFoot,
} from "../sim/arenas/station.ts";
import type { ArenaDef } from "../sim/arena.ts";
import type { World } from "../sim/world.ts";
import { warningOn } from "../sim/trains.ts";
import { FLICK } from "./stationFlicker.ts";
import { DAY_GLSL, DAY_U } from "./day/relight.ts";
import { airUniforms, FOG_GLSL, HASH_GLSL, lin, type Air, type V3 } from "./env/kit.ts";
import { GLOW, glsl } from "./glow.ts";

const R0 = WINDOWS.w / 2,
  SPRING = HALL + WINDOWS.spring;
/** The windows as [n, foot] by side (-1 the plan's west, game +x). */
const FEET = ([-1, 1] as const).map((s) => WINDOWS.n.map((n) => [n, HALL + windowFoot(s, n)]));
/** Is (n, y) on that long wall in a window? `side` 0: game +x. The iron's bars leave their share. */
const WINDOW_GLSL = /* glsl */ `
uniform vec2 winA[6]; uniform vec2 winB[6];
float inWindow(float z, float y, float side) {
  float w = 0.0;
  for (int i = 0; i < 6; i++) {
    vec2 q = side < 0.5 ? winA[i] : winB[i];
    float d = abs(z - q.x);
    float top = ${glsl(SPRING)} + sqrt(max(${glsl(R0 * R0)} - d * d, 0.0));
    w = max(w, smoothstep(${glsl(R0)}, ${glsl(R0 - 0.7)}, d) * smoothstep(q.y, q.y + 0.6, y) * smoothstep(top, top - 0.6, y));
  }
  return w;
}`;
const winUniforms = () => ({
  winA: { value: FEET[0].map(([n, y]) => new THREE.Vector2(n, y)) },
  winB: { value: FEET[1].map(([n, y]) => new THREE.Vector2(n, y)) },
});

const M = {
  steady: 0,
  dusk: 1,
  edge1: 3,
  edge2: 4,
  green1: 5,
  green2: 6,
  red1: 7,
  red2: 8,
  tunnel1: 9,
  tunnel2: 10,
  clockwork: 11,
  flick: 12,
} as const;
/** What each kind burns at, now (written once a frame). */
const burn = { value: new Float32Array(16).fill(1) };
const BURN_GLSL = /* glsl */ `
uniform float burn[16]; uniform float time;
float burning(float mode, float ph) { return burn[int(mode + 0.5)]; }`;

interface Spot {
  p: V3;
  c: V3;
  /** Half width, half height (halos), or half width at the foot and height (cones), or half sizes on the floor (pools). */
  s: [number, number];
  mode: number;
  k: number;
}
function instanced(list: Spot[], quad: number[]): THREE.InstancedBufferGeometry {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(quad, 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  const at = new Float32Array(list.length * 4),
    col = new Float32Array(list.length * 3),
    par = new Float32Array(list.length * 3);
  list.forEach((q, i) => {
    at.set([...q.p, (Math.abs(q.p[0] * 0.173 + q.p[2] * 0.311) % 1) + 0.01], i * 4);
    col.set(
      q.c.map((v) => v * q.k),
      i * 3,
    );
    par.set([...q.s, q.mode], i * 3);
  });
  g.setAttribute("aAt", new THREE.InstancedBufferAttribute(at, 4));
  g.setAttribute("aCol", new THREE.InstancedBufferAttribute(col, 3));
  g.setAttribute("aPar", new THREE.InstancedBufferAttribute(par, 3));
  g.instanceCount = list.length;
  return g;
}

export function makeStationAir(def: ArenaDef, air: Air, lite: boolean): { root: THREE.Group; update(w: World): void } {
  const root = new THREE.Group();
  const time = { value: 0 };
  const add = (g: THREE.BufferGeometry, m: THREE.ShaderMaterial, order: number, name: string): THREE.Mesh => {
    m.userData.day = "none";
    const o = new THREE.Mesh(g, m);
    o.renderOrder = order;
    o.frustumCulled = false;
    o.matrixAutoUpdate = false;
    o.userData.air = true;
    o.userData.day = "none";
    o.name = name;
    root.add(o);
    return o;
  };
  const additive = { transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending };

  // ── the shafts ──
  {
    const pos: number[] = [],
      q: number[] = [];
    const slats = lite ? 2 : 4;
    FEET.forEach((list, side) =>
      list.forEach(([n, foot], i) => {
        for (let k = 0; k < slats; k++) {
          const o = ((k + 0.5) / slats - 0.5) * (WINDOWS.w - 1.6);
          const head = SPRING + Math.sqrt(R0 * R0 - o * o) - 0.3;
          const x = (side ? -1 : 1) * (HE + 0.4);
          for (const [t, up] of [
            [0, 0],
            [1, 0],
            [1, 1],
            [0, 0],
            [1, 1],
            [0, 1],
          ]) {
            pos.push(x, up ? head : foot, n + o);
            q.push(t, up, head - foot, side * 6 + i + k * 0.37);
          }
        }
      }),
    );
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("aQ", new THREE.Float32BufferAttribute(q, 4));
    add(
      g,
      new THREE.ShaderMaterial({
        uniforms: { ...airUniforms(air), ...DAY_U, time },
        ...additive,
        vertexShader: /* glsl */ `
          ${DAY_GLSL}
          attribute vec4 aQ; varying vec4 vQ; varying vec3 vW; varying vec2 vR; varying float vK; varying vec3 vP;
          void main() {
            vec3 S = normalize(dyDir);
            // (only the wall the light comes in by; a sun too high or too much along the wall throws none)
            float into = S.x * sign(position.x);
            float t = (position.y - ${glsl(HALL)}) / max(S.y, 0.08);
            t = min(t, ${glsl(2 * HE)} / max(into, 0.05));
            vec3 w = position - S * t * aQ.x;
            vQ = aQ; vW = w; vR = vec2(position.y, t * aQ.x);
            vP = normalize(cross(vec3(0.0, 1.0, 0.0), S));
            vK = smoothstep(0.12, 0.5, into) * smoothstep(0.02, 0.12, S.y);
            gl_Position = vK < 0.01 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * viewMatrix * vec4(w, 1.0);
          }`,
        fragmentShader: /* glsl */ `
          ${FOG_GLSL}
          ${HASH_GLSL}
          ${DAY_GLSL}
          uniform float time;
          varying vec4 vQ; varying vec3 vW; varying vec2 vR; varying float vK; varying vec3 vP;
          void main() {
            float up = vQ.y, along = vR.y;
            // the bars across, blurred out with the way they have come
            float bar = abs(fract(vR.x / 1.55) - 0.5) * 2.0;
            float iron = mix(smoothstep(0.0, 0.25, bar), 0.85, smoothstep(4.0, 34.0, along));
            float a = smoothstep(0.0, 0.08, up) * smoothstep(1.0, 0.86, up) * iron;
            float dust = 0.15 + 1.7 * n2(vec2(along * 0.16 - time * 0.05, vR.x * 0.5 + vQ.w * 3.0 + time * 0.03));
            a *= dust * exp(-along * 0.022) * smoothstep(0.0, 2.0, along) * smoothstep(0.0, 1.6, vW.y - ${glsl(HALL)});
            vec3 to = vW - cameraPosition;
            float d = length(to);
            to /= d;
            float face = 0.16 + 0.84 * pow(abs(dot(to, vP)), 1.3);
            a *= face * smoothstep(2.5, 16.0, d) * exp(-d / 34.0) * vK;
            gl_FragColor = vec4(dyKey.rgb * a * ${glsl((lite ? 0.06 : 0.027) * GLOW.cone)}, 1.0);
          }`,
      }),
      4,
      "station shafts",
    );
  }

  // ── the dust in them ──
  if (!lite) {
    const n = 1500;
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    const a = new Float32Array(n * 4);
    let s = 7;
    const R = () => (s = (Math.imul(s, 1103515245) + 12345) >>> 0) / 4294967296;
    for (let i = 0; i < n; i++) a.set([R(), R(), R(), R()], i * 4);
    g.setAttribute("aS", new THREE.InstancedBufferAttribute(a, 4));
    g.instanceCount = n;
    add(
      g,
      new THREE.ShaderMaterial({
        uniforms: { ...DAY_U, ...winUniforms(), time },
        ...additive,
        vertexShader: /* glsl */ `
          ${DAY_GLSL}
          ${WINDOW_GLSL}
          attribute vec4 aS; uniform float time; varying vec2 vQ; varying vec3 vC;
          void main() {
            // a cloud of them that goes with the eye: the same mote stays where it is until it is far behind
            vec3 box = vec3(56.0, 20.0, 56.0);
            vec3 p = aS.xyz * box + vec3(sin(time * 0.11 + aS.w * 40.0) * 1.6 + time * 0.12, sin(time * 0.17 + aS.w * 23.0) * 1.1 - time * 0.05, cos(time * 0.09 + aS.w * 31.0) * 1.6);
            vec3 base = cameraPosition - box * 0.5;
            p = base + mod(p - base, box);
            vec3 S = normalize(dyDir);
            float side = S.x > 0.0 ? 0.0 : 1.0;
            float t = ((side < 0.5 ? 1.0 : -1.0) * ${glsl(HE + 0.4)} - p.x) / (abs(S.x) > 0.02 ? S.x : 0.02);
            vec3 at = p + S * t;
            float lit = inWindow(at.z, at.y, side) * step(${glsl(HALL)}, p.y) * step(abs(p.x), ${glsl(HE)}) * step(abs(p.z), ${glsl(HN)});
            vec4 mv = viewMatrix * vec4(p, 1.0);
            float d = -mv.z;
            float twinkle = 0.35 + 0.65 * pow(0.5 + 0.5 * sin(time * (0.7 + aS.w) + aS.w * 60.0), 3.0);
            vC = dyKey.rgb * lit * twinkle * smoothstep(1.0, 4.0, d) * smoothstep(28.0, 12.0, d) * 0.5;
            float r = max(0.012 + 0.014 * aS.w, d * 0.0011);
            mv.xy += position.xy * r;
            vQ = position.xy;
            gl_Position = vC.r + vC.b < 0.002 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * mv;
          }`,
        fragmentShader: `varying vec2 vQ; varying vec3 vC;
          void main() { gl_FragColor = vec4(vC * max(1.0 - dot(vQ, vQ), 0.0), 1.0); }`,
      }),
      5,
      "station dust",
    );
  }

  // ── the panes ──
  {
    const pos: number[] = [],
      uv: number[] = [];
    FEET.forEach((list, side) =>
      list.forEach(([n, foot]) => {
        const x = (side ? -1 : 1) * (HE + 1.02);
        const pts: [number, number][] = [
          [n - R0, foot],
          [n + R0, foot],
        ];
        for (let k = 0; k <= 16; k++) {
          const a = (k / 16) * Math.PI;
          pts.push([n + Math.cos(a) * R0, SPRING + Math.sin(a) * R0]);
        }
        for (let k = 1; k < pts.length - 1; k++)
          for (const [z, y] of [pts[0], pts[k], pts[k + 1]]) {
            pos.push(x, y, z);
            uv.push(z, y);
          }
      }),
    );
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    add(
      g,
      new THREE.ShaderMaterial({
        uniforms: { ...airUniforms(air), ...DAY_U, warm: { value: new THREE.Vector3(...lin("#ffd8a0")) } },
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        vertexShader: `varying vec2 vUv; varying vec3 vW; void main() { vUv = uv; vW = position; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }`,
        fragmentShader: /* glsl */ `
          ${FOG_GLSL}
          ${HASH_GLSL}
          ${DAY_GLSL}
          uniform vec3 warm; varying vec2 vUv; varying vec3 vW;
          void main() {
            vec3 v = normalize(vW - cameraPosition);
            float sx = sign(vW.x);
            // every pane set a little differently in its putty: each has its own tilt, its own dirt
            vec2 cell = floor(vec2(vUv.x / 1.5, vUv.y / 1.55));
            float h = h21(cell + sx * 17.0), h2 = h21(cell.yx + 5.0);
            float fres = pow(1.0 - abs(v.x), 3.0);
            float dirt = 0.35 + 0.4 * n2(vUv * 0.9) + 0.35 * n2(vUv * vec2(3.1, 0.7) + 9.0);
            float corner = 1.0 - smoothstep(0.0, 0.35, min(min(fract(vUv.x / 1.5), 1.0 - fract(vUv.x / 1.5)), min(fract(vUv.y / 1.55), 1.0 - fract(vUv.y / 1.55))));
            // the sun in the dust on it: a soft lift, never a white pane
            float sun = max(dyDir.x * sx, 0.0);
            vec3 c = min(dySky * (0.22 + 0.2 * h), vec3(0.5)) + min(dyKey.rgb * sun * (0.02 + 0.03 * dirt), vec3(0.34, 0.24, 0.13)) + warm * dyLamp.x * (0.03 + 0.12 * fres) * (0.6 + 0.8 * h2);
            float al = 0.1 + 0.1 * dirt + 0.16 * corner + 0.35 * fres + 0.06 * h;
            gl_FragColor = vec4(air(c, length(vW - cameraPosition)), clamp(al, 0.0, 0.7));
          }`,
      }),
      3,
      "station panes",
    );
  }

  // ── the lamps' glow ──
  const halos: Spot[] = [],
    cones: Spot[] = [],
    pools: Spot[] = [];
  const tube: number[] = [],
    tubeC: number[] = [],
    tubeP: number[] = [];
  for (const l of def.lights ?? []) {
    const c = lin(l.color) as V3,
      [x, y, z] = l.p as V3;
    const tag = l.tag ?? "";
    if (tag === "failing glow") {
      // (a machine on its last legs, a fire in a drum: each with one of the bad tubes' times)
      const mode = M.flick + (Math.round(Math.abs(x) + Math.abs(z)) % 3);
      halos.push({ p: [x, y, z], c, s: [1.5, 1.5], mode, k: 0.5 });
      pools.push({ p: [x, 0.03, z], c, s: [2.6, 2.6], mode, k: 0.3 });
    } else if (tag.startsWith("tube") || tag.startsWith("flick")) {
      const mode = tag.startsWith("flick") ? M.flick + Number(tag[5]) : M.steady;
      if (Math.abs(z) > PN) {
        halos.push({ p: [x, y, z], c, s: [1.6, 1.6], mode, k: 0.4 });
        continue;
      }
      halos.push({ p: [x, y + 0.24, z], c, s: [2.3, 1.1], mode, k: 0.5 });
      cones.push({ p: [x, y + 0.2, z], c, s: [3.8, 4.7], mode, k: 0.1 });
      if (mode !== M.steady) {
        const across = tag.endsWith("across");
        const b = new THREE.BoxGeometry(across ? 1.76 : 0.1, 0.09, across ? 0.1 : 1.76)
          .translate(x, y + 0.215, z)
          .toNonIndexed();
        const a = b.getAttribute("position").array as Float32Array;
        tube.push(...a);
        for (let i = 0; i < a.length / 3; i++) {
          tubeC.push(...c.map((v) => v * 3.4));
          tubeP.push(mode);
        }
      }
    } else if (l.power < 1000 && l.color === "#48ff90")
      halos.push({ p: [x, y + 0.54, z], c, s: [1.7, 1.1], mode: M.steady, k: 0.4 });
    else if (l.power < 200 && l.color === "#ff4a24")
      halos.push({ p: [x, y + 0.1, z - 1.3], c, s: [1.0, 1.0], mode: M.steady, k: 0.35 });
    else if (tag === "hall" && l.power > 15000)
      halos.push({ p: [x, y + 1.6, z], c, s: [6.5, 3.6], mode: M.dusk, k: 0.3 });
    else if (tag === "hall") halos.push({ p: [x, y, z], c, s: [1.7, 1.7], mode: M.dusk, k: 0.26 });
    else if (tag === "sign" && y > HALL) halos.push({ p: [x, y, z], c, s: [2.6, 2.6], mode: M.steady, k: 0.1 });
  }
  // signals: red over green, each a disc and its glow, on the side a car comes from
  const lens: Spot[] = [];
  for (const j of JUMPS) {
    const { dir } = jumpAt(j),
      [e, n] = signalAt(j);
    const t = j.e < 0 ? 0 : 1;
    for (const [y, c, mode] of [
      [2.98, "#ff2a18", M.red1 + t],
      [2.46, "#28ff70", M.green1 + t],
    ] as const) {
      const p: V3 = [-(e - dir[0] * 0.16), y + 0.14, n - dir[1] * 0.16];
      lens.push({ p, c: lin(c) as V3, s: [0.17, 0.17], mode, k: 3.4 });
      halos.push({ p, c: lin(c) as V3, s: [1.3, 1.3], mode, k: 0.95 });
      pools.push({ p: [-(e - dir[0] * 2.2), 0.035, n - dir[1] * 2.2], c: lin(c) as V3, s: [2.8, 2.8], mode, k: 0.22 });
    }
  }
  // the edges when one is due: over each stud a flash and its light along the bed
  for (const p of def.prims)
    if (p.fixture?.kind === "stud") {
      const [x, , z] = (p as unknown as { p: V3 }).p;
      const mode = x > 0 ? M.edge1 : M.edge2;
      halos.push({ p: [x, 0.14, z], c: lin("#ff3420") as V3, s: [0.9, 0.9], mode, k: 1.3 });
      pools.push({ p: [x, 0.03, z], c: lin("#ff3018") as V3, s: [2.2, 2.6], mode, k: 0.5 });
    }
  // a train's light in the tunnel it comes from, before it is there
  for (const t of [0, 1]) {
    const x = (t ? -1 : 1) * ((TRACK.in + TRACK.out) / 2),
      from = (t ? -1 : 1) * (TN - 1.5);
    halos.push({ p: [x, 1.6, from], c: lin("#ffe6b8") as V3, s: [7.5, 5], mode: M.tunnel1 + t, k: 2.2 });
    pools.push({ p: [x, -BED + 0.4, from * 0.93], c: lin("#ffdca8") as V3, s: [3.8, 13], mode: M.tunnel1 + t, k: 0.9 });
  }
  const U = { time, burn, fogDensity: { value: air.density } };
  const head = `attribute vec4 aAt; attribute vec3 aCol; attribute vec3 aPar; uniform float fogDensity; varying vec2 vQ; varying vec3 vC; ${BURN_GLSL}`;
  const gone = `if (vC.r + vC.g + vC.b < 0.002) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);`;
  add(
    instanced(halos, [-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]),
    new THREE.ShaderMaterial({
      uniforms: U,
      ...additive,
      vertexShader: `${head}
        void main() { vQ = position.xy;
          vec4 mv = viewMatrix * vec4(aAt.xyz, 1.0);
          float d = -mv.z;
          vC = aCol * burning(aPar.z, aAt.w) * exp(-fogDensity * d) * smoothstep(1.2, 8.0, d);
          mv.xy += position.xy * aPar.xy * (1.0 + min(d, 90.0) * 0.01);
          gl_Position = projectionMatrix * mv; ${gone} }`,
      fragmentShader: `varying vec2 vQ; varying vec3 vC;
        void main() { float a = pow(max(1.0 - length(vQ), 0.0), 2.6); gl_FragColor = vec4(vC * a * ${glsl(GLOW.halo)}, 1.0); }`,
    }),
    6,
    "station halos",
  );
  add(
    instanced(lens, [-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]),
    new THREE.ShaderMaterial({
      uniforms: U,
      vertexShader: `${head}
        void main() { vQ = position.xy;
          vec4 mv = viewMatrix * vec4(aAt.xyz, 1.0);
          vC = aCol * (0.03 + burning(aPar.z, aAt.w)) * exp(fogDensity * mv.z);
          mv.xy += position.xy * aPar.xy; mv.z += 0.06;
          gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `varying vec2 vQ; varying vec3 vC;
        void main() { float r = length(vQ); if (r > 1.0) discard; vec2 q = fract(vQ * 4.0) - 0.5;
          gl_FragColor = vec4(vC * (1.0 - 0.45 * r) * (0.75 + 0.5 * smoothstep(0.5, 0.1, length(q))), 1.0); }`,
    }),
    0,
    "station signals",
  );
  add(
    instanced(pools, [-1, 0, -1, -1, 0, 1, 1, 0, 1, 1, 0, -1]),
    new THREE.ShaderMaterial({
      uniforms: U,
      ...additive,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
      vertexShader: `${head}
        void main() { vQ = position.xz;
          vec4 mv = viewMatrix * vec4(aAt.xyz + vec3(position.x * aPar.x, 0.0, position.z * aPar.y), 1.0);
          vC = aCol * burning(aPar.z, aAt.w) * exp(fogDensity * mv.z);
          gl_Position = projectionMatrix * mv; ${gone} }`,
      fragmentShader: `varying vec2 vQ; varying vec3 vC;
        void main() { float a = pow(max(1.0 - length(vQ), 0.0), 1.6); gl_FragColor = vec4(vC * a, 1.0); }`,
    }),
    3,
    "station pools",
  );
  if (tube.length) {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(tube, 3));
    g.setAttribute("aCol", new THREE.Float32BufferAttribute(tubeC, 3));
    g.setAttribute("aPh", new THREE.Float32BufferAttribute(tubeP, 1));
    add(
      g,
      new THREE.ShaderMaterial({
        uniforms: U,
        vertexShader: `attribute vec3 aCol; attribute float aPh; uniform float fogDensity; varying vec3 vC; ${BURN_GLSL}
          void main() { vec4 mv = viewMatrix * vec4(position, 1.0); vC = aCol * burning(aPh, 0.0) * exp(fogDensity * mv.z); gl_Position = projectionMatrix * mv; }`,
        fragmentShader: `varying vec3 vC; void main() { gl_FragColor = vec4(vC + vec3(0.02, 0.018, 0.012), 1.0); }`,
      }),
      0,
      "station bad tubes",
    );
  }
  if (!lite)
    add(
      instanced(cones, [-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0]),
      new THREE.ShaderMaterial({
        uniforms: U,
        ...additive,
        vertexShader: `${head}
          void main() { vQ = position.xy;
            vec3 to = cameraPosition - aAt.xyz; float dh = length(to.xz);
            vec2 r = dh > 0.001 ? vec2(to.z, -to.x) / dh : vec2(1.0, 0.0);
            vec3 w = aAt.xyz + vec3(r.x, 0.0, r.y) * position.x * aPar.x - vec3(0.0, position.y * aPar.y, 0.0);
            vC = aCol * burning(aPar.z, aAt.w) * exp(-fogDensity * dh) * smoothstep(3.0, 9.0, dh) * smoothstep(70.0, 40.0, dh);
            gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0); ${gone} }`,
        fragmentShader: `varying vec2 vQ; varying vec3 vC;
          void main() { float hw = mix(0.25, 1.0, vQ.y), e = abs(vQ.x) / hw;
            float a = pow(max(1.0 - e, 0.0), 1.5) * (1.0 - vQ.y) * (1.0 - vQ.y) * smoothstep(0.0, 0.04, vQ.y) / hw;
            gl_FragColor = vec4(vC * a, 1.0); }`,
      }),
      5,
      "station cones",
    );

  return {
    root,
    update(w: World) {
      time.value = w.time % 3600;
      const D = def.trains!,
        T = w.spec.tuning.train,
        b = burn.value;
      b[M.steady] = 1;
      b[M.dusk] = DAY_U.dyLamp.value.x;
      b.set(FLICK, M.flick);
      for (const t of [0, 1]) {
        const q = warningOn(D, T, w.spec.seed, w.time, t);
        const red = q.level >= 3;
        // (green blinks for a second and a half before it goes)
        const soon = !red && q.due < T.warnRed + 1.6;
        b[M.red1 + t] = red ? 1 : 0;
        b[M.green1 + t] = red ? 0 : soon ? (Math.floor(w.time * 5) % 2 ? 1 : 0.1) : 1;
        const beat = 0.5 + 0.5 * Math.sin(w.time * (red ? 11 : 7));
        b[M.edge1 + t] = q.level >= 2 ? beat * beat * (red ? 1.2 : 0.8) : 0;
        b[M.tunnel1 + t] =
          q.due > 0 && q.due < 3.2 ? ((3.2 - q.due) / 3.2) ** 2 : q.due <= 0 && q.due > -0.4 ? 1 + q.due * 2.5 : 0;
      }
    },
  };
}
