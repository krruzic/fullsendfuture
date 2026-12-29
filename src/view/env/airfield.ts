// The airfield round Melee's hangar (docs/handoff/melee2.md): concrete aprons with their stands, taxilines and aircraft,
// a parallel taxiway and a runway with their markings and lights, the terminal, the squadron's flight line, hangars with
// their doors open, a fuel farm, a fire station, radar, windsocks, the FSF LIVE compound, the landside road and car park,
// a town and hills. Two groups. `low` is what ends under the hall's 12 m wall as seen from its floor: it is drawn only for a
// camera outside the hall, or one over the wall's top that has the open door in view. `high` is what shows over the wall
// through the door and the clerestory: the heavy lifter's tail just outside, a mast, the control tower and the head office
// on the door's axis, the town's towers, lamps up the hills, an airliner that climbs out across the doorway.
import * as THREE from "three";
import type { EnvCtx } from "../surround.ts";
import { JET } from "../../sim/arenas/models/jet.ts";
import { DAY_GLSL, DAY_U } from "../day/relight.ts";
import { GLOW } from "../glow.ts";
import { noiseTexture } from "../noise.ts";
import { as, ENV_GLSL, envL, envUniforms } from "./envTex.ts";
import { ground, wall } from "./facadeTex.ts";
import { DOOR, HG } from "./hangar.ts";
import {
  airUniforms,
  type Air,
  Builder,
  cones,
  envMaterial,
  FOG_GLSL,
  FONTS,
  HASH_GLSL,
  type Label,
  labels,
  type Lamp,
  lin,
  mul,
  rng,
  type Spark,
  sparks,
  type V3,
} from "./kit.ts";
import { apronWear, BASE } from "./apronWear.ts";
import { heli } from "./heli.ts";
import { jetMesh } from "./meleeBits.ts";
import { Surf } from "./surfaces.ts";
import { placed, type PlaneAt, planes } from "./planes.ts";
import { type Car, carMesh } from "./plaza.ts";
import { cards, guest, ranges, treeCard } from "./ranges.ts";
import { dish } from "./stadiumOut.ts";
import { building } from "./city.ts";
import { LOW, raise, shed, TALL, works } from "./towers.ts";
import { traffic } from "./traffic.ts";
import { groundCrew } from "./groundCrew.ts";

const RWY = -400,
  TAXI = -310;
/** The apron's edges. */
const AP = { x0: -268, x1: 430, z0: -240, z1: 278 };
/** Links from the apron to the runway. */
const LINKS = [-60, 300];
const TOWER = { x: 332, z: -30 };
/** Flood masts: where, and how high (their pools: the ground's shader). */
const MASTS: V3[] = [
  [232, 34, 22],
  [212, 34, -62],
  [238, 34, 88],
  [334, 34, 112],
  [334, 34, -112],
  [122, 34, -112],
  [0, 34, -122],
  [0, 34, 122],
  [-126, 34, -118],
  [-126, 34, 122],
  [-236, 34, 0],
  [-236, 34, 82],
  [75, 30, 264],
  [145, 30, 264],
  [215, 30, 264],
];
const RAD = Math.PI / 180;

/** The heavy stands across the doorway, just towed out: its fin is the first thing seen from the hall. */
const HEAVY: PlaneAt = { p: [152, 0, 24], yaw: 60 * RAD, livery: 1, flood: 1 };
const LINERS: PlaneAt[] = [
  { p: [40, 0, 226], yaw: 0, livery: 0, flood: 1 },
  { p: [110, 0, 226], yaw: 0, livery: 2, flood: 1 },
  { p: [250, 0, 226], yaw: 0, livery: 3, flood: 1 },
  { p: [-286, 0, -72], yaw: 90 * RAD, livery: 1, flood: 0.55 },
  { p: [372, 0, 62], yaw: -90 * RAD, livery: 0, flood: 0.8 },
  { p: [-190, 0, 206], yaw: 145 * RAD, livery: 2, flood: 0.7 },
  { p: [-62, 0, 222], yaw: 0, livery: 3, flood: 0.8 },
  // (off the doors' north side, boarding by stairs)
  { p: [190, 0, 124], yaw: -90 * RAD, livery: 1, flood: 1 },
];
/** The strike jets: on the flight line, one half inside its hangar, one on the run-up spot; x, z, yaw, scale. */
const JETS: [number, number, number, number][] = [
  [140, -138, 0, 1],
  [178, -138, 0, 1],
  [216, -138, 0, 1],
  [292, -138, 0, 1],
  [-272, 30, 90 * RAD, 1],
  [-190, -150, 40 * RAD, 1],
  [28, -138, 0, 1],
  [62, -138, 0, 1],
  [96, -138, 0, 1],
  [-196, 62, 90 * RAD, 1],
  [-196, 96, 90 * RAD, 1],
];

/** Yellow lines a nose wheel follows: x0, z0, x1, z1. */
const TAXILINES: [number, number, number, number][] = [
  [108, 0, 430, 0],
  [262, -185, 262, 165],
  [-150, 165, 262, 165],
  [-150, -185, 262, -185],
  [-150, -185, -150, 165],
  [262, -185, 300, -240],
  [-100, -185, -60, -240],
  [-60, -240, -60, -377],
  [300, -240, 300, -377],
  [152 - 26, 0, 178, 38],
  ...[-62, 40, 110, 180, 250].map((x): [number, number, number, number] => [x, 165, x, 239]),
  ...[28, 62, 96, 140, 178, 216, 254, 292].map((x): [number, number, number, number] => [x, -185, x, -128]),
  [262, 124, 172, 124],
  ...[62, 96].map((z): [number, number, number, number] => [-150, z, -188, z]),
  [262, 62, 392, 62],
  ...[-72, 30, 130].map((z): [number, number, number, number] => [-268, z, -150, z]),
];
/** Red clearance boxes round the stands: middle x, z, half sizes. */
const BOXES: [number, number, number, number][] = [
  ...[40, 110, 180, 250].map((x): [number, number, number, number] => [x, 226, 24, 26]),
  [370, 62, 27, 24],
  [190, 124, 25, 21.5],
];
/** The strike jets' stands, white at their corners: middle x, z. */
const TEES: [number, number][] = [
  ...[28, 62, 96, 140, 178, 216, 254, 292].map((x): [number, number] => [x, -138]),
  [-196, 62],
  [-196, 96],
];
/** Quarter turns off the taxilines onto the stands: centre x, z, radius, quadrant (0 = +x +z, 1 = -x +z, 2 = -x -z, 3). */
const TR = 13;
const TURNS: [number, number, number, number][] = [
  ...[40, 110, 180, 250].map((x): [number, number, number, number] => [x - TR, 165 + TR, TR, 3]),
  [-62 + TR, 165 + TR, TR, 2],
  ...[28, 62, 96, 140, 178, 216].map((x): [number, number, number, number] => [x + TR, -185 + TR, TR, 2]),
  [292 - TR, -185 + TR, TR, 3],
  [262 - TR, 124 + TR, TR, 3],
  [262 + TR, 62 + TR, TR, 2],
  [262 - TR, TR, TR, 3],
  [262 - TR, 165 - TR, TR, 0],
  [262 - TR, -185 + TR, TR, 3],
  [-150 + TR, 165 - TR, TR, 1],
  [-150 + TR, -185 + TR, TR, 2],
  ...[-72, 30, 62, 96, 130].map((z): [number, number, number, number] => [-150 - TR, z + TR, TR, 3]),
];
/** Service roads (7 m, white): their middles. The one round the hall is the shader's own. */
const ROADS: [number, number, number, number][] = [
  [104, 95.5, 104, 257],
  [-131.5, 95.5, -131.5, 257],
];
/** Slot drains. */
const DRAINS: [number, number, number, number][] = [
  [-128, 157, 250, 157],
  [-140, -176, 330, -176],
  [272, -120, 272, 200],
  [-158, -200, -158, 200],
];
/** Yards with a painted edge: middle x, z, half sizes, how wide their bays are (0: none). FSF LIVE, the equipment park,
 * the bowsers. */
const YARDS: [number, number, number, number, number][] = [
  [-76, 130, 36, 23, 0],
  [74, 131, 23, 21, 5.75],
  [-70, -134, 38, 17, 9.5],
];
const PAD = { x: 27, z: 130, r: 15 };

/** The landside car park: bays 2.6 m wide in double rows along x. */
const LOT = { x0: -30, x1: 330, z0: 366, z1: 434, bay: 2.6, row: 17 };

/** The ground out to the hills, one shader: slabs, tarmac, paint, rubber, grass, the masts' pools, the aircraft's shade. */
function groundMesh(
  a: Air,
  shade: { p: V3; yaw: number; l: number; w: number; r: number }[],
  worn: THREE.Texture | null,
  lite: boolean,
) {
  const pos: number[] = [];
  const rect = (x0: number, z0: number, x1: number, z1: number) =>
    pos.push(x0, 0, z0, x0, 0, z1, x1, 0, z1, x0, 0, z0, x1, 0, z1, x1, 0, z0);
  const E = 1000,
    X = HG.X + 0.3,
    Z = HG.Z + 0.3;
  rect(-E, Z, E, E);
  rect(-E, -E, E, -Z);
  rect(X, -Z, E, Z);
  rect(-E, -Z, -X, Z);
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.computeBoundingSphere();
  const v4 = (l: number[][]) => `vec4[${l.length}](${l.map((v) => `vec4(${v.map((x) => x.toFixed(2)).join(",")})`)})`;
  return new THREE.Mesh(
    g,
    new THREE.ShaderMaterial({
      defines: lite ? { LITE: "" } : {},
      uniforms: {
        ...airUniforms(a),
        ...envUniforms(),
        ...DAY_U,
        tNoise: { value: noiseTexture() },
        tWear: { value: worn },
      },
      vertexShader: /* glsl */ `
        varying vec3 vW;
        void main() { vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
      fragmentShader: /* glsl */ `
        ${FOG_GLSL}
        uniform sampler2D tNoise; uniform sampler2D tWear;
        varying vec3 vW;
        ${HASH_GLSL}
        ${ENV_GLSL}
        ${DAY_GLSL}
        const vec4 SEG[${TAXILINES.length}] = ${v4(TAXILINES)};
        const vec4 BOX[${BOXES.length}] = ${v4(BOXES)};
        const vec2 TEE[${TEES.length}] = vec2[${TEES.length}](${TEES.map((t) => `vec2(${t[0].toFixed(1)}, ${t[1].toFixed(1)})`)});
        const vec4 TURN[${TURNS.length}] = ${v4(TURNS)};
        const vec4 ROAD[${ROADS.length}] = ${v4(ROADS)};
        const vec4 DRAIN[${DRAINS.length}] = ${v4(DRAINS)};
        const vec4 YARD[${YARDS.length}] = ${v4(YARDS.map((y) => y.slice(0, 4)))};
        const float BAY[${YARDS.length}] = float[${YARDS.length}](${YARDS.map((y) => y[4].toFixed(2))});
        const vec4 MAST[${MASTS.length}] = ${v4(MASTS.map(([x, y, z]) => [x, z, y, 0]))};
        const vec4 CRAFT[${shade.length}] = ${v4(shade.map((s) => [s.p[0], s.p[2], Math.sin(s.yaw), Math.cos(s.yaw)]))};
        const vec4 CSIZE[${shade.length}] = ${v4(shade.map((s) => [s.l, s.w, s.r, s.r * 1.7]))};
        float line(float d, float w, float aa) { return clamp((w - d) / aa + 0.5, 0.0, 1.0) * min(1.0, 2.0 * w / aa + 0.12); }
        float seg(vec2 p, vec2 a, vec2 b) { vec2 q = p - a, d = b - a; return length(q - d * clamp(dot(q, d) / dot(d, d), 0.0, 1.0)); }
        float dash(float x, float len, float duty, float aa) { return mix(step(fract(x / len), duty), duty, smoothstep(0.3, 0.8, aa / len)); }
        float inside(vec2 p, vec2 c, vec2 h, float aa) { vec2 d = h - abs(p - c); return clamp(min(d.x, d.y) / aa + 0.5, 0.0, 1.0); }
        void main() {
          vec2 w = vW.xz;
          vec4 n0 = texture2D(tNoise, w / 83.0), n1 = texture2D(tNoise, w / 11.3 + 0.31), n2_ = texture2D(tNoise, w / 310.0 + 0.7);
          vec2 fw = fwidth(w);
          float aa = max(length(fw), 1e-3);
          vec3 gTar = envTex(${envL("asphalt")}.0, w), gGrass = envTex(${envL("grass")}.0, w);
          float ax = abs(w.x);
          float wear = 0.5 + 0.5 * smoothstep(0.2, 0.65, n1.b);
          vec3 tar = vec3(0.075, 0.077, 0.082) * (0.8 + 0.4 * n1.r) * (0.78 + 0.45 * n0.g) * gTar;
          // grass: mown in long passes along the runway, drier in patches
          vec3 grass = mix(vec3(0.062, 0.088, 0.026), vec3(0.15, 0.125, 0.055), smoothstep(0.35, 0.7, n2_.r * 0.7 + n0.r * 0.3)) * (0.75 + 0.5 * n1.g) * gGrass;
          grass *= 1.0 + 0.16 * (smoothstep(-0.1, 0.1, sin(w.y * 0.35)) - 0.5) * (1.0 - smoothstep(4.0, 9.0, aa)) * step(w.y, 320.0);
          vec3 col = grass;
          vec3 yellow = vec3(0.72, 0.43, 0.025), white = vec3(0.6);
          float slabs = inside(w, vec2(${((AP.x0 + AP.x1) / 2).toFixed(1)}, ${((AP.z0 + AP.z1) / 2).toFixed(1)}), vec2(${((AP.x1 - AP.x0) / 2).toFixed(1)}, ${((AP.z1 - AP.z0) / 2).toFixed(1)}), aa);
          // tarmac: the parallel taxiway, the links, the runway with its shoulders
          float link = 0.0;
          float lx = min(abs(w.x + 60.0), abs(w.x - 300.0));
          link = step(w.y, ${AP.z0.toFixed(1)}) * step(${RWY.toFixed(1)}, w.y) * clamp((11.0 + 9.0 * smoothstep(14.0, 0.0, min(abs(w.y - ${(TAXI + 11).toFixed(1)}), min(abs(w.y - ${(TAXI - 11).toFixed(1)}), abs(w.y + 377.0)))) - lx) / aa + 0.5, 0.0, 1.0);
          float tl = abs(w.y - ${TAXI.toFixed(1)}), rl = abs(w.y - ${RWY.toFixed(1)});
          float taxi = max(link, clamp((11.5 - tl) / aa + 0.5, 0.0, 1.0) * step(ax, 640.0));
          float shoulder = max(clamp((30.0 - rl) / aa + 0.5, 0.0, 1.0) * step(ax, 668.0), clamp((16.0 - tl) / aa + 0.5, 0.0, 1.0) * step(ax, 646.0));
          col = mix(col, vec3(0.13, 0.12, 0.1) * (0.7 + 0.6 * n1.r) * gTar, shoulder);
          col = mix(col, tar * 1.25, taxi);
          vec3 worn = vec3(1.0);
          if (slabs > 0.0) {
            // one pour's grey all over: broomed, a little stone in it; joints 7.5 m apart that only show close by, the wider
            // ones every fourth a little farther. What use has done to it is a picture of the whole apron (apronWear.ts)
            vec2 rw = mat2(0.829, -0.559, 0.559, 0.829) * w;
            float close = 1.0 - smoothstep(0.05, 0.3, aa);
            float grain = (texture2D(tNoise, w / 1.9).g - 0.5) * 0.24 + (texture2D(tNoise, rw * vec2(0.9, 0.11)).b - 0.5) * 0.2;
            float slow = (texture2D(tNoise, rw / 171.0 + 0.13).r - 0.5) * 0.17 + (texture2D(tNoise, rw / 47.0 + 0.7).g - 0.5) * 0.1;
            vec3 s = vec3(0.212, 0.207, 0.196) * (1.0 + slow + grain * close);
            vec2 f = abs(fract(w / 7.5) - 0.5) * 7.5, f4 = abs(fract(w / 30.0) - 0.5) * 30.0;
            s *= 1.0 - 0.4 * line(3.75 - max(f.x, f.y), 0.028, aa) * smoothstep(0.6, 0.1, aa);
            s *= 1.0 - 0.34 * line(15.0 - max(f4.x, f4.y), 0.05, aa);
            #ifndef NOWEAR
            vec2 uw = (w - vec2(${AP.x0.toFixed(1)}, ${AP.z0.toFixed(1)})) / vec2(${(AP.x1 - AP.x0).toFixed(1)}, ${(AP.z1 - AP.z0).toFixed(1)});
            worn = texture2D(tWear, uw).rgb * ${(255 / BASE).toFixed(4)};
            // (its edges broken up finer than it is drawn)
            worn = pow(max(worn, 0.02), vec3(1.0 + 0.7 * (n1.g - 0.5) + 0.9 * grain * close));
            #endif
            s *= worn;
            float dr = 1e3;
            for (int i = 0; i < ${DRAINS.length}; i++) dr = min(dr, seg(w, DRAIN[i].xy, DRAIN[i].zw));
            s = mix(s, vec3(0.018), line(dr, 0.16, aa) * (0.75 + 0.25 * step(0.4, fract((w.x + w.y) / 0.3))));
            s *= 1.0 - 0.25 * line(abs(dr - 0.36), 0.05, aa);
            col = mix(col, s, slabs);
          }
          // paint wears where the apron does
          wear *= mix(1.0, clamp(dot(worn, vec3(0.42)), 0.3, 1.0), slabs);
          // yellow lines, black edged on the pale slabs
          float yl = 1e3;
          for (int i = 0; i < ${TAXILINES.length}; i++) yl = min(yl, seg(w, SEG[i].xy, SEG[i].zw));
          for (int i = 0; i < ${TURNS.length}; i++) {
            vec2 q = w - TURN[i].xy;
            int k = int(TURN[i].w + 0.5);
            vec2 sg = vec2(k == 0 || k == 3 ? 1.0 : -1.0, k < 2 ? 1.0 : -1.0);
            if (q.x * sg.x > 0.0 && q.y * sg.y > 0.0) yl = min(yl, abs(length(q) - TURN[i].z));
          }
          if (ax < 640.0) yl = min(yl, tl);
          col = mix(col, vec3(0.02), line(yl, 0.42, aa) * slabs * 0.75);
          // rubber and soot down the middle of the ways
          col *= 1.0 - 0.3 * smoothstep(5.0, 0.5, yl) * (0.4 + 0.6 * n1.a);
          col = mix(col, yellow, line(yl, 0.17, aa) * wear);
          float ye = min(abs(tl - 11.0) + step(lx, 20.0) * 9.0 + step(640.0, ax) * 99.0, abs(lx - 10.5) + step(${AP.z0.toFixed(1)}, w.y) * 99.0 + step(w.y, -372.0) * 99.0 + step(tl, 20.0) * 99.0);
          col = mix(col, yellow, line(min(ye, abs(ye - 0.45)), 0.09, aa) * wear);
          // hold short of the runway: two bars and two rows of dashes on the links
          if (lx < 10.5 && w.y < -350.0 && w.y > -360.0) {
            float q = w.y + 352.0;
            float bar = max(line(abs(q), 0.17, aa), line(abs(q + 0.9), 0.17, aa));
            bar = max(bar, max(line(abs(q + 1.8), 0.17, aa), line(abs(q + 2.7), 0.17, aa)) * dash(lx, 1.8, 0.5, aa));
            col = mix(col, yellow, bar);
          }
          // stands: a red box each, white corner marks
          for (int i = 0; i < ${BOXES.length}; i++) {
            vec2 d = abs(w - BOX[i].xy) - BOX[i].zw;
            float e = abs(max(d.x, d.y));
            col = mix(col, vec3(0.5, 0.02, 0.015), line(e, 0.14, aa) * wear);
          }
          for (int i = 0; i < ${TEES.length}; i++) {
            vec2 d = abs(w - TEE[i]), e = d - vec2(15.6, 16.5);
            float c = max(line(abs(e.x), 0.12, aa) * step(-3.0, e.y) * step(e.y, 0.12), line(abs(e.y), 0.12, aa) * step(-3.0, e.x) * step(e.x, 0.12));
            col = mix(col, white, c * wear);
          }
          for (int i = 0; i < ${YARDS.length}; i++) {
            vec2 q = w - YARD[i].xy, e = YARD[i].zw - abs(q);
            float m = min(e.x, e.y);
            if (m < -0.4) continue;
            col = mix(col, yellow, max(line(abs(m), 0.16, aa), line(abs(m - 0.7), 0.1, aa)) * wear);
            if (BAY[i] > 0.0) col = mix(col, white, line((0.5 - abs(fract(q.x / BAY[i]) - 0.5)) * BAY[i], 0.08, aa) * step(2.0, m) * step(3.5, abs(q.y)) * wear);
          }
          // the helipad: a ring, the letter, eight ticks
          vec2 hp = w - vec2(${PAD.x.toFixed(1)}, ${PAD.z.toFixed(1)});
          float hr = length(hp);
          if (hr < ${(PAD.r + 2).toFixed(1)}) {
            float field = clamp((${(PAD.r - 2).toFixed(1)} - hr) / aa + 0.5, 0.0, 1.0);
            col = mix(col, vec3(0.03, 0.115, 0.075) * (0.75 + 0.5 * n1.r) * worn, 0.8 * field);
            vec2 hh = abs(hp);
            float H_ = max(inside(hh, vec2(2.9, 0.0), vec2(0.65, 4.6), aa), inside(hh, vec2(0.0), vec2(2.9, 0.65), aa));
            float at8 = abs(fract(atan(hp.y, hp.x) * 1.2732) - 0.5);
            float ring = max(line(abs(hr - ${(PAD.r - 2).toFixed(1)}), 0.3, aa), line(abs(hr - ${PAD.r.toFixed(1)}), 0.5, aa) * step(at8, 0.16));
            col = mix(col, white, max(H_, ring) * wear);
          }
          // the hangar's own apron: a hatched keep-clear by the doors, a white service road with its dashes
          vec2 hq = vec2(w.x - ${(HG.X + 13).toFixed(1)}, abs(w.y) - 40.0);
          if (abs(hq.x) < 7.0 && abs(hq.y) < 26.0) col = mix(col, vec3(0.5, 0.02, 0.015), max(line(abs(fract((hq.x + hq.y) / 3.6) - 0.5) * 3.6 * 0.7, 0.3, aa), line(min(7.0 - abs(hq.x), 26.0 - abs(hq.y)), 0.22, aa)) * wear);
          vec2 sr = abs(w - vec2(-9.0, 0.0)) - vec2(${(HG.X + 15).toFixed(1)}, ${(HG.Z + 18).toFixed(1)});
          float sd = max(sr.x, sr.y);
          if (w.x < 104.0) {
            col = mix(col, white, line(min(abs(sd), abs(sd - 7.0)), 0.1, aa) * wear);
            col = mix(col, white, line(abs(sd - 3.5), 0.08, aa) * dash(sr.x > sr.y ? w.y : w.x, 6.0, 0.5, aa) * wear);
          }
          for (int i = 0; i < ${ROADS.length}; i++) {
            float d = abs(w.x - ROAD[i].x);
            if (d < 4.0 && w.y > ROAD[i].y + 3.5 && w.y < ROAD[i].w)
              col = mix(col, white, max(line(abs(d - 3.5), 0.1, aa), line(d, 0.08, aa) * dash(w.y, 6.0, 0.5, aa)) * wear);
          }
          float vr = w.y - 262.0;
          if (w.x > -150.0 && w.x < 330.0 && abs(vr) < 5.0) {
            col = mix(col, tar * 1.4, 0.75);
            col = mix(col, white, max(line(abs(abs(vr) - 4.4), 0.1, aa), line(abs(vr), 0.08, aa) * dash(w.x, 6.0, 0.5, aa)) * wear);
          }
          // the runway
          if (rl < 23.0 && ax < 650.0) {
            float lat = rl;
            col = tar * (0.95 + 0.18 * step(0.5, fract(w.y / 7.6))) ;
            col *= 1.0 - 0.12 * line(abs(fract(w.x / 2.4) - 0.5) * 2.4, 0.03, aa);
            // tyres' rubber where they come down, both ends
            float rub = exp(-pow((ax - 430.0) / 95.0, 2.0)) * (exp(-pow((lat - 4.2) / 2.3, 2.0)) + 0.5 * exp(-lat * lat / 30.0)) * (0.55 + 0.6 * texture2D(tNoise, vec2(w.x / 190.0, w.y / 2.6)).r);
            float m = 0.0;
            m = max(m, line(abs(lat - 21.9), 0.45, aa) * step(ax, 615.0));
            m = max(m, line(lat, 0.45, aa) * step(ax, 545.0) * dash(ax + 6.0, 50.0, 0.6, fw.x));
            m = max(m, step(583.0, ax) * step(ax, 613.0) * step(2.0, lat) * step(lat, 20.6) * mix(step(fract((lat - 2.0) / 3.1), 0.58), 0.58, smoothstep(0.3, 0.8, aa / 3.1)));
            m = max(m, step(400.0, ax) * step(ax, 448.0) * step(6.0, lat) * step(lat, 14.0));
            for (int k = 0; k < 3; k++) {
              float c = k == 0 ? 508.0 : k == 1 ? 340.0 : 270.0, n = k == 0 ? 3.0 : k == 1 ? 2.0 : 1.0;
              m = max(m, step(abs(ax - c), 11.5) * step(7.0, lat) * step(lat, 7.0 + n * 3.0) * step(fract((lat - 7.0) / 3.0), 0.62));
            }
            col = mix(col, vec3(0.62), m * (0.6 + 0.4 * wear));
            col = mix(col, vec3(0.012), clamp(rub, 0.0, 0.82));
            // the blast pad's chevrons
            if (ax > 615.0) col = mix(tar, yellow, line(abs(fract((ax - lat * 0.9) / 14.0) - 0.5) * 14.0, 0.45, aa));
          }
          // landside: a road, the car park, the perimeter track
          float rd = abs(w.y - 344.0);
          if (rd < 8.0 && ax < 840.0) {
            col = rd > 7.2 ? vec3(0.28) * (0.8 + 0.3 * n1.g) : tar;
            col = mix(col, white, max(line(abs(rd - 6.7), 0.09, aa), line(abs(rd - 3.4), 0.08, aa) * dash(w.x, 9.0, 0.36, aa)) * wear);
            col = mix(col, yellow, line(abs(rd - 0.2), 0.08, aa) * wear);
          }
          vec2 lp = w - vec2(${LOT.x0.toFixed(1)}, ${LOT.z0.toFixed(1)});
          if (lp.x > -4.0 && lp.x < ${(LOT.x1 - LOT.x0 + 4).toFixed(1)} && lp.y > -4.0 && lp.y < ${(LOT.z1 - LOT.z0 + 4).toFixed(1)}) {
            col = tar * 1.35;
            float fy = mod(lp.y, ${LOT.row.toFixed(1)}), dz = min(fy, ${LOT.row.toFixed(1)} - fy);
            if (dz < 5.2 && lp.x > 0.0 && lp.x < ${(LOT.x1 - LOT.x0).toFixed(1)} && lp.y > 0.0) {
              float bx = (fract(lp.x / ${LOT.bay.toFixed(1)}) - 0.5) * ${LOT.bay.toFixed(1)};
              col = mix(col, white, max(line(${(LOT.bay / 2).toFixed(2)} - abs(bx), 0.06, aa), line(dz, 0.07, aa)) * wear);
              vec2 d = max(abs(vec2(bx, dz - 2.6)) - vec2(0.7, 1.95), 0.0);
              col *= 1.0 - 0.45 * smoothstep(0.7, 0.0, length(d));
            }
          }
          float pr = min(abs(w.y + 470.0) + step(720.0, ax) * 99.0, abs(ax - 722.0) + step(344.0, w.y) * 99.0 + step(w.y, -470.0) * 99.0);
          col = mix(col, tar * 1.6, clamp((3.2 - pr) / aa + 0.5, 0.0, 1.0));
          // the town's streets, the fields past them
          if (w.y > 460.0 || w.x > 740.0) {
            vec2 l = abs(mod(w + 45.0, 90.0) - 45.0);
            float e = min(l.x, l.y);
            float far = smoothstep(860.0, 900.0, length(w));
            col = mix(col, e < 6.0 ? tar : e < 8.5 ? vec3(0.16) * (0.8 + 0.3 * n1.r) : col * 0.9, 1.0 - far);
          }
          // under the aircraft: soft dark all day, and by day their shade thrown the sun's way
          vec2 off = -dyDir.xz / max(dyDir.y, 0.25) * 4.0;
          float amb = 1.0, sun = 1.0;
          for (int i = 0; i < ${shade.length}; i++) {
            vec2 q = w - CRAFT[i].xy;
            if (dot(q, q) > 3600.0) continue;
            vec2 dir = CRAFT[i].zw, rt = vec2(dir.y, -dir.x);
            vec4 S = CSIZE[i];
            vec2 a = vec2(dot(q, rt), dot(q, dir)), b = a - vec2(dot(off, rt), dot(off, dir));
            float body = length(vec2(a.x, max(abs(a.y) - S.x, 0.0)));
            amb *= 1.0 - 0.62 * smoothstep(S.z * 1.8, 0.0, body);
            float bb = length(vec2(b.x, max(abs(b.y) - S.x, 0.0))) - S.z;
            float ww = max(abs(b.y - S.x * 0.12 + abs(b.x) * 0.42) - S.w * (1.35 - 0.8 * abs(b.x) / S.y), abs(b.x) - S.y);
            sun = min(sun, smoothstep(-0.6, 1.4, min(bb, ww)));
          }
          // and the hall's own, from its walls' foot out
          vec2 hd = dyDir.xz / max(dyDir.y, 0.05);
          vec2 inv = 1.0 / (abs(hd) + 1e-4) * sign(hd + 1e-6);
          vec2 t0 = (-vec2(${(HG.X + 4).toFixed(1)}, ${(HG.Z + 1).toFixed(1)}) * sign(hd + 1e-6) - w) * inv, t1 = (vec2(${(HG.X + 4).toFixed(1)}, ${(HG.Z + 1).toFixed(1)}) * sign(hd + 1e-6) - w) * inv;
          float ta = max(max(t0.x, t0.y), 0.0), tb = min(t1.x, t1.y);
          if (tb > ta) sun *= smoothstep(39.0, 42.0, ta);
          vec2 hb = max(abs(w) - vec2(${HG.X.toFixed(1)}, ${HG.Z.toFixed(1)}), 0.0);
          amb *= 1.0 - 0.45 * exp(-length(hb) / 2.5);
          vec3 light = mix(dySky * amb + dyKey.rgb * max(dyDir.y, 0.0) * sun * mix(amb, 1.0, 0.6), vec3(0.66, 0.78, 1.05) * amb, dyKey.w);
          if (dyLamp.x > 0.0) {
            float pool = 0.0;
            for (int i = 0; i < ${MASTS.length}; i++) {
              vec2 d = w - MAST[i].xy;
              pool += pow(1.0 + dot(d, d) / 640.0, -1.3);
            }
            // sodium lamps along the hall's walls and the car park, white ones over the terminal's stands
            float along = hb.x > hb.y ? w.y : w.x;
            vec2 k = vec2((fract(along / 30.0 + 0.5) - 0.5) * 30.0, length(hb) - 3.0);
            float packs = 1.0 / (1.0 + dot(k, k) / 34.0);
            vec2 rk = vec2((fract(w.x / 36.0) - 0.5) * 36.0, w.y - 336.0), lk = vec2((fract(lp.x / 40.0) - 0.5) * 40.0, (fract(lp.y / 34.0) - 0.25) * 34.0);
            float road = 1.0 / (1.0 + dot(rk, rk) / 70.0) * step(ax, 800.0);
            if (lp.y > -6.0 && lp.y < 74.0 && lp.x > -6.0 && lp.x < 366.0) road += 1.0 / (1.0 + dot(lk, lk) / 110.0);
            float shop = w.x > 5.0 && w.x < 275.0 ? 1.0 / (1.0 + pow((w.y - 279.0) / 9.0, 2.0)) : 0.0;
            // what falls out of the hall's open door
            float door = smoothstep(16.0, 8.0, abs(w.y) - (w.x - 104.0) * 0.3) * exp(-max(w.x - 104.0, 0.0) / 30.0) * step(100.0, w.x);
            light += amb * dyLamp.x * (vec3(6.2, 6.8, 7.8) * pool + vec3(4.6, 2.9, 1.4) * (packs + road) + vec3(3.0, 2.4, 1.6) * shop + vec3(1.0, 2.0, 2.1) * door);
          }
          col *= light;
          vec3 v = normalize(vW - cameraPosition);
          col += hazeCol * pow(1.0 - max(-v.y, 0.0), 5.0) * 0.2 * smoothstep(0.35, 0.7, n0.g) * max(slabs, taxi);
          gl_FragColor = vec4(air(col, length(vW - cameraPosition)), 1.0);
        }`,
    }),
  );
}

const CLADS: V3[] = [
  [0.27, 0.33, 0.35],
  [0.4, 0.4, 0.38],
  [0.2, 0.28, 0.25],
  [0.34, 0.3, 0.24],
];
const GALV = as("galv", [0.38, 0.39, 0.4]),
  STEEL = as("steel", [0.16, 0.17, 0.18]),
  CONC = as("concrete", [0.42, 0.41, 0.39]),
  WHITE = as("clad", [0.62, 0.63, 0.63]);

const words =
  (t: string, fg: string, bg: string | null = null) =>
  (g: CanvasRenderingContext2D, w: number, h: number) => {
    if (bg) {
      g.fillStyle = bg;
      g.fillRect(0, 0, w, h);
    }
    g.fillStyle = fg;
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.font = `900 ${h * (bg ? 0.78 : 1.05)}px ${FONTS.display}`;
    g.fillText(t, w / 2, h * 0.54, w * 0.95);
  };

/** An arched hangar, its doors slid back on `gap` of the front: a lit hall inside, ribs, a store along the back wall. */
function openHangar(
  b: Builder,
  o: {
    x: number;
    z: number;
    w: number;
    d: number;
    h: number;
    yaw: number;
    gap: number;
    name: string;
    col: V3;
    seed: number;
  },
  lamps: Lamp[],
  signs: Label[],
  lights: Spark[],
): void {
  const { x, z, w, d, h, yaw, gap } = o;
  const c = Math.cos(yaw),
    s = Math.sin(yaw);
  /** u across the front, v out of it (0 the front wall). */
  const P = (u: number, y: number, v: number): V3 => [x + u * c + v * s, y, z - u * s + v * c];
  const N = (u: number, y: number, v: number): V3 => [u * c + v * s, y, -u * s + v * c];
  const clad = as("none", o.col),
    trim = mul(clad, 0.45),
    inner = as("clad", [0.4, 0.42, 0.42]);
  const hw = w / 2,
    rise = w * 0.1,
    K = 8;
  const arch = (k: number): [number, number] => {
    const t = (k / K) * 2 - 1;
    return [t * (hw + 0.6), h + rise * (1 - t * t)];
  };
  // outside: side and back walls on a block dado, the front over the doors
  b.box(...P(0, 0, -d / 2), w + 0.5, 3.2, d + 0.5, yaw, [0.9, 0.9, 0.88], {
    fac: [ground("service"), w],
    faces: "xXz",
  });
  const sheets = { fac: [Surf.Sheet, Math.round(h) * 16 + o.seed] as [number, number] };
  b.box(...P(0, 3.2, -d / 2), w, h - 3.2, d, yaw, clad, { faces: "xXz", ...sheets });
  b.box(...P(0, 3.1, -d / 2), w + 0.9, 0.3, d + 0.9, yaw, trim, { faces: "xXzY" });
  const doorH = h - 4.5;
  b.quad(P(-hw, doorH, 0), P(hw, doorH, 0), P(hw, h, 0), P(-hw, h, 0), clad, N(0, 0, 1), sheets);
  for (const e of [-1, 1])
    b.quad(
      P(e * hw, 0, 0),
      P(e * (hw - 2.4), 0, 0),
      P(e * (hw - 2.4), doorH, 0),
      P(e * hw, doorH, 0),
      clad,
      N(0, 0, 1),
      sheets,
    );
  for (let k = 0; k < K; k++) {
    const [u0, y0] = arch(k),
      [u1, y1] = arch(k + 1);
    const glass = k === 2 || k === 5;
    b.quad(
      P(u0, y0, 0.8),
      P(u0, y0, -d - 0.8),
      P(u1, y1, -d - 0.8),
      P(u1, y1, 0.8),
      as("none", [0.36, 0.375, 0.375]),
      N(0, 1, 0),
      { sub: 30, fac: [Surf.SheetRoof, k + o.seed] },
    );
    if (glass)
      for (let v = -5; v > -d + 5; v -= 11)
        b.quad(
          P(u0 + 1, y0 + 0.2, v),
          P(u1 - 1, y1 + 0.2, v),
          P(u1 - 1, y1 + 0.2, v - 6),
          P(u0 + 1, y0 + 0.2, v - 6),
          as("none", [0.06, 0.085, 0.1]),
          N(0, 1, 0),
          { sub: 40 },
        );
    b.quad(P(u0, y0 - 0.3, 0), P(u1, y1 - 0.3, 0), P(u1, y1 - 0.3, -d), P(u0, y0 - 0.3, -d), inner, N(0, -1, 0), {
      sub: 12,
    });
    for (const [v, e] of [
      [0, 1],
      [-d, -1],
    ])
      b.quad(P(u0, h - 0.1, v), P(u1, h - 0.1, v), P(u1, y1, v), P(u0, y0, v), clad, N(0, 0, e), sheets);
  }
  for (let v = -8; v > -d + 4; v -= 14) b.lathe(P(0, 0, v)[0], P(0, 0, v)[2], [[0.9, h + rise - 0.2], [0.9, h + rise + 1], [1.3, h + rise + 1.1], [0.1, h + rise + 1.8]], 10, GALV); // prettier-ignore
  b.box(...P(0, h - 0.4, 0.9), w + 1.4, 0.7, 0.5, yaw, trim);
  // inside: floor, back wall, side walls, ribs, benches and racks
  const li: Lamp[] = [];
  for (const u of [-w * 0.28, 0, w * 0.28])
    for (const v of [-d * 0.25, -d * 0.7]) li.push({ p: P(u, h - 2, v), col: [15, 14, 12], r: 9, down: true });
  lamps.push(...li);
  b.quad(
    P(-hw, 0.03, 0),
    P(hw, 0.03, 0),
    P(hw, 0.03, -d),
    P(-hw, 0.03, -d),
    as("concrete", [0.12, 0.145, 0.145]),
    N(0, 1, 0),
    { sub: 8 },
  );
  b.quad(
    P(-hw + 0.3, 0, -d + 0.4),
    P(hw - 0.3, 0, -d + 0.4),
    P(hw - 0.3, h, -d + 0.4),
    P(-hw + 0.3, h, -d + 0.4),
    inner,
    N(0, 0, 1),
    { sub: 8 },
  );
  for (const e of [-1, 1]) {
    b.quad(
      P(e * (hw - 0.3), 0, 0),
      P(e * (hw - 0.3), 0, -d),
      P(e * (hw - 0.3), h, -d),
      P(e * (hw - 0.3), h, 0),
      inner,
      N(-e, 0, 0),
      { sub: 10 },
    );
    for (let v = -6; v > -d; v -= 9)
      b.box(...P(e * (hw - 0.7), 0, v), 0.7, h, 0.5, yaw, as("steel", [0.5, 0.36, 0.05]));
  }
  for (const u of [-w * 0.3, -w * 0.12, w * 0.12, w * 0.3]) {
    b.box(...P(u, 0, -d + 1.6), w * 0.13, 3.6, 1.6, yaw, as("steel", [0.12, 0.2, 0.32]));
    b.box(...P(u, 1.2, -d + 2.45), w * 0.12, 0.8, 0.1, yaw, as("none", [0.4, 0.26, 0.08]));
  }
  for (const u of [-w * 0.28, 0, w * 0.28]) for (const v of [-d * 0.25, -d * 0.7]) b.box(...P(u, h - 1.2, v), 1.2, 0.25, 7, yaw, mul([4, 3.9, 3.6], GLOW.lens), { emit: true, faces: "yz" }); // prettier-ignore
  // the leaves, slid back either side in three tracks
  const leaf = (w * (1 - gap) - 4.8) / 2;
  for (const e of [-1, 1])
    for (let k = 0; k < 3; k++) {
      const u = e * (hw - 2.4 - leaf / 2 - (k * leaf) / 9);
      b.box(
        ...P(u, 0, 0.5 + k * 0.65),
        leaf * 0.94,
        doorH + 0.2,
        0.4,
        yaw,
        as("none", mul([0.56, 0.57, 0.57], 0.95 - k * 0.07)),
        {
          fac: [Surf.Sheet, Math.round(doorH) * 16 + 1 + k],
          faces: "xXZ",
        },
      );
    }
  b.box(...P(0, doorH, 1.1), w - 2, 0.7, 2.6, yaw, STEEL, { faces: "xXZYy" });
  signs.push({ p: P(0, h - 0.2, 0.95), yaw: yaw / RAD, w: w * 0.5, h: rise * 0.62, px: 22, lit: [0.5, 0.52, 0.55], emit: 0.5 * GLOW.sign, draw: words(o.name, "#f4f4ee") }); // prettier-ignore
  for (const u of [-hw + 2, hw - 2]) {
    lamps.push({ p: P(u, h - 2, 3), col: [6, 4, 2], r: 8, down: true });
    lights.push({ p0: P(u, h - 1.5, 1.6), col: [2.6, 1.8, 0.9], size: 0.8 });
  }
}

/** Every mast: a pole that tapers, a ring of heads turned down, a cabinet and its hoop of paint. */
function mast(b: Builder, [x, h, z]: V3): void {
  b.lathe(x, z, [[0.55, 1], [0.38, h * 0.5], [0.22, h]], 8, GALV); // prettier-ignore
  b.box(x, 0, z, 2.2, 1.1, 2.2, 0, as("concrete", [0.55, 0.4, 0.06]));
  b.lathe(x, z, [[1.9, h - 0.3], [1.9, h]], 12, STEEL); // prettier-ignore
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2,
      hx = x + Math.cos(a) * 2.2,
      hz = z + Math.sin(a) * 2.2;
    b.box(hx, h - 0.55, hz, 1, 0.5, 0.9, -a, STEEL);
    b.box(hx + Math.cos(a) * 0.1, h - 0.62, hz + Math.sin(a) * 0.1, 0.8, 0.07, 0.7, -a, mul([5, 5.4, 6], GLOW.lens), { emit: true, faces: "yxXzZ" }); // prettier-ignore
  }
}

function controlTower(b: Builder, lights: Spark[]): void {
  const { x, z } = TOWER;
  const shaft = as("concrete", [0.52, 0.51, 0.48]),
    dark = as("clad", [0.05, 0.065, 0.085]);
  // four fins round a core, the cab flared out on them, a gallery, the roof with its aerials and a radome
  b.lathe(x, z, [[4.4, 0], [3.8, 52]], 14, shaft); // prettier-ignore
  for (let k = 0; k < 4; k++) {
    const a = (k / 4) * Math.PI * 2 + 0.785,
      n: V3 = [Math.cos(a), 0, Math.sin(a)],
      t: V3 = [-n[2] * 0.6, 0, n[0] * 0.6];
    const q = (r: number, y: number, e: number): V3 => [x + n[0] * r + t[0] * e, y, z + n[2] * r + t[2] * e];
    for (const e of [-1, 1]) {
      b.quad(q(3, 0, e), q(7.4, 0, e), q(5, 40, e), q(3, 40, e), shaft, [t[0] * e, 0, t[2] * e]);
      b.quad(q(3, 40, e), q(5, 40, e), q(8.6, 54, e), q(3, 54, e), shaft, [t[0] * e, 0, t[2] * e]);
    }
    b.quad(q(7.4, 0, -1), q(7.4, 0, 1), q(5, 40, 1), q(5, 40, -1), shaft, n);
    b.quad(q(5, 40, -1), q(5, 40, 1), q(8.6, 54, 1), q(8.6, 54, -1), shaft, [n[0], -0.3, n[2]]);
  }
  // a stair's windows up the core, on the side the hall sees
  for (let y = 8; y < 50; y += 5) b.box(x - 4.05, y, z, 0.4, 2, 1.1, 0, [1.6, 1.15, 0.6], { emit: true, faces: "x" });
  b.lathe(x, z, [[4, 51], [9.4, 54.5], [9.4, 56.2], [8.6, 56.3]], 16, dark); // prettier-ignore
  b.lathe(x, z, [[8.3, 56.3], [8.3, 59.2]], 16, [0.95, 0.96, 0.97], { fac: [wall("ribbon"), 4] }); // prettier-ignore
  b.lathe(x, z, [[10.4, 59.2], [10.4, 59.6], [7.6, 59.7]], 16, shaft); // prettier-ignore
  // (the cab's glass leans out; dim inside, screens glowing along the desk)
  b.lathe(x, z, [[7.6, 59.7], [7.6, 60.7]], 16, dark); // prettier-ignore
  b.lathe(x, z, [[7.7, 60.7], [9.3, 65]], 16, mul([0.42, 0.62, 0.72], 1.5), { emit: true }); // prettier-ignore
  b.lathe(x, z, [[7.8, 60.75], [7.95, 61.2]], 16, mul([0.5, 1.4, 1.9], 1.2), { emit: true }); // prettier-ignore
  for (let k = 0; k < 16; k++) {
    const a = (k / 16) * Math.PI * 2;
    b.bar([x + Math.cos(a) * 7.8, 60.7, z + Math.sin(a) * 7.8], [x + Math.cos(a) * 9.4, 65, z + Math.sin(a) * 9.4], 0.11, STEEL); // prettier-ignore
    b.bar([x + Math.cos(a) * 10.3, 59.6, z + Math.sin(a) * 10.3], [x + Math.cos(a) * 10.3, 60.7, z + Math.sin(a) * 10.3], 0.05, GALV); // prettier-ignore
  }
  b.lathe(x, z, [[10.3, 65], [10.3, 65.9], [3, 66.8], [0.1, 66.9]], 16, WHITE); // prettier-ignore
  b.lathe(x - 3, z + 3, [[1.6, 66.4], [2.1, 67.6], [1.6, 69], [0.1, 69.8]], 12, WHITE); // prettier-ignore
  for (const [dx, dz, h] of [[3, 2, 9], [4, -3, 5], [-1, -4, 6.5]]) b.bar([x + dx, 66, z + dz], [x + dx, 66 + h, z + dz], 0.09, GALV); // prettier-ignore
  lights.push(
    { p0: [x + 3, 75.4, z + 2], col: [4.5, 0.15, 0.06], size: 1.6, blink: 0.55, duty: 0.5 },
    { p0: [x, 67.6, z], col: [0.4, 4, 0.9], size: 2, blink: 0.4, duty: 0.2 },
    { p0: [x, 67.6, z], col: [4, 4, 4], size: 2, blink: 0.4, duty: 0.2, phase: 0.5 },
  );
  for (let k = 0; k < 4; k++) {
    const a = (k / 4) * Math.PI * 2 + 0.785;
    lights.push({ p0: [x + Math.cos(a) * 9.6, 55.4, z + Math.sin(a) * 9.6], col: [4, 0.14, 0.05], size: 0.9 });
  }
}

export interface Airfield {
  low: THREE.Group;
  high: THREE.Group;
  /** Letters that show from the hall. */
  signs: Label[];
  /** The hangar's own outside goes in here (hangar.ts): `finish` makes the meshes. */
  lo: Builder;
  lamps: Lamp[];
  lowSigns: Label[];
  near: Spark[];
  finish(): void;
  beforeView(cam: THREE.Camera): void;
  update(t: number): void;
}

export function airfield(c: EnvCtx): Airfield {
  const low = new THREE.Group(),
    high = new THREE.Group();
  const air: Air = { fog: c.air.fog, haze: lin("#22304a"), density: c.air.density * 0.42 };
  const R = rng(1903);
  const lamps: Lamp[] = [],
    near: Spark[] = [],
    far: Spark[] = [],
    signs: Label[] = [],
    lowSigns: Label[] = [];
  const bake = {
    sky: mul(lin("#8c9ab8"), 2),
    ground: mul(lin("#8a8478"), 1.5),
    groundFall: 26,
    key: { dir: [-0.5, 0.55, 0.88] as V3, col: mul(lin("#b4c6dc"), 1.5) },
    lamps,
    fill: mul(lin("#8c9cc0"), 0.04),
  };
  const lo = new Builder(bake, 6);
  const hiLamps: Lamp[] = [
    // (floods at the control tower's and the head office's feet)
    { p: [TOWER.x - 20, 4, TOWER.z + 10], col: [9, 9.6, 11], r: 22 },
    { p: [TOWER.x - 16, 4, TOWER.z - 16], col: [9, 9.6, 11], r: 22 },
    { p: [TOWER.x - 14, 46, TOWER.z + 3], col: [3, 3.2, 3.6], r: 10 },
    { p: [498, 4, 62], col: [8, 8, 9], r: 24 },
  ];
  const hi = new Builder({ ...bake, lamps: hiLamps }, 2);

  // ---- what the doorway shows
  controlTower(hi, far);
  for (const m of MASTS) {
    mast(hi, m);
    lamps.push({ p: [m[0], m[1] - 1, m[2]], col: [9, 9.8, 11], r: 24, down: true });
    far.push({ p0: [m[0], m[1] - 0.5, m[2]], col: [4.4, 4.8, 5.4], size: 3 });
  }
  {
    // the head office: a slab of glass with the firm's name on it, the sign's light on its crown
    const top = raise(
      hi,
      {
        x: 520,
        z: 66,
        w: 30,
        d: 54,
        y0: 0,
        top: 76,
        seed: 71,
        wall: "curtain",
        ground: true,
        detail: 1,
        flat: true,
        lights: far,
      },
      rng(71),
    );
    signs.push({ p: [504.4, 63, 66], yaw: 270, w: 46, h: 8.4, px: 12, lit: [0.2, 0.2, 0.2], emit: 1.7 * GLOW.sign, draw: words("AEROVANCE", "#dff2ff") }); // prettier-ignore
    far.push({ p0: [520, top.y + 3, 48], col: [4, 0.15, 0.05], size: 1.4, blink: 0.45, duty: 0.5 });
    // a crane over the next block going up
    const [cx, cz] = [486, -96];
    hi.bar([cx, 0, cz], [cx, 88, cz], 1.1, as("steel", [0.55, 0.3, 0.02]));
    hi.bar([cx - 22, 88, cz - 8], [cx + 46, 88, cz + 17], 0.7, as("steel", [0.55, 0.3, 0.02]));
    hi.bar([cx, 98, cz], [cx + 40, 88.5, cz + 15], 0.12, STEEL);
    hi.bar([cx, 98, cz], [cx - 20, 88.5, cz - 7], 0.12, STEEL);
    hi.bar([cx, 88, cz], [cx, 98, cz], 0.6, as("steel", [0.55, 0.3, 0.02]));
    for (const [px, py, pz] of [[cx, 98.6, cz], [cx + 46, 89, cz + 17], [cx - 22, 89, cz - 8]]) far.push({ p0: [px, py, pz], col: [4.4, 0.16, 0.05], size: 1.3 }); // prettier-ignore
    raise(
      hi,
      { x: 512, z: -90, w: 34, d: 34, y0: 0, top: 52, seed: 23, wall: "eggcrate", ground: true, detail: 0 },
      rng(23),
    );
  }
  {
    // the town: towers in the east and the north, low blocks between them on the ground's streets
    const T = rng(505);
    const MID = [
      { x: 700, z: 180, h: 130, s: 110 },
      { x: 690, z: -170, h: 105, s: 100 },
      { x: 120, z: 690, h: 150, s: 140 },
      { x: -330, z: 640, h: 80, s: 110 },
    ];
    for (let i = -9; i < 10; i++)
      for (let j = -9; j < 10; j++) {
        const x = (i + 0.5) * 90,
          z = (j + 0.5) * 90,
          r = Math.hypot(x, z);
        if (r > 850 || !(z > 480 || x > 750) || (z < -430 && x < 750)) continue;
        for (const [u, v] of [
          [-18, -18],
          [18, 18],
          [-18, 18],
          [18, -18],
        ]) {
          if (T() < 0.25) continue;
          let h = 8 + T() * T() * 20;
          for (const m of MID)
            h += m.h * Math.exp(-(((x + u - m.x) ** 2 + (z + v - m.z) ** 2) / m.s ** 2)) * (0.3 + 0.8 * T());
          const tall = h > 40,
            list = tall ? TALL : LOW;
          raise(tall ? hi : lo, { x: x + u, z: z + v, w: 20 + T() * 11, d: 20 + T() * 11, y0: 0, top: h, seed: 900 + i * 31 + j * 7 + u, wall: list[Math.floor(T() * list.length)], detail: 0, lights: far, mast: h > 90 && T() < 0.4 }, T); // prettier-ignore
        }
      }
    // lamps up the hills' flanks: villages, a road that climbs, masts with red lamps
    for (let k = 0; k < (c.lite ? 90 : 230); k++) {
      const a = T() * Math.PI * 2,
        knot = Math.sin(a * 5 + 1) + Math.sin(a * 11);
      if (knot < T() * 1.4 - 0.5) continue;
      const y = 16 + T() * T() * 70;
      far.push({
        p0: [Math.cos(a) * 828, y, Math.sin(a) * 828],
        col: mul(lin(T() < 0.75 ? "#ffc68a" : "#dcecff"), 1.5),
        size: 1.3,
      });
    }
    for (let k = 0; k < 34; k++) {
      const a = -0.34 + k * 0.02;
      far.push({
        p0: [Math.cos(a) * 826, 34 + k * 1.7 + 5 * Math.sin(k * 0.7), Math.sin(a) * 826],
        col: [2.4, 1.5, 0.7],
        size: 1.2,
      });
    }
    for (const a of [-0.12, 0.2, 1.4, 2.6, 4.4]) {
      const [x, z] = [Math.cos(a) * 835, Math.sin(a) * 835];
      hi.bar([x, 60, z], [x, 168, z], 0.5, STEEL);
      for (const y of [120, 168])
        far.push({ p0: [x, y, z], col: [4.4, 0.15, 0.05], size: 1.7, blink: 0.35, duty: 0.55, phase: a });
    }
  }

  // ---- runway and taxiway lights
  {
    const W: V3 = [4.2, 3.9, 3.3],
      G: V3 = [0.35, 3.6, 0.7],
      B: V3 = [0.25, 0.75, 5],
      RED: V3 = [4.6, 0.14, 0.06],
      AMB: V3 = [4, 2.3, 0.3];
    const put = (x: number, z: number, col: V3, size = 0.8, y = 0.4) => near.push({ p0: [x, y, z], col, size });
    for (let x = -600; x <= 600; x += 30) for (const s of [-1, 1]) put(x, RWY + s * 23.6, Math.abs(x) > 480 && x * 1 > 0 ? AMB : W, 0.95); // prettier-ignore
    for (let x = -600; x <= 600; x += 15) put(x, RWY, W, 0.55, 0.2);
    for (const e of [-1, 1]) {
      for (let k = -8; k <= 8; k++) put(e * 616, RWY + k * 2.9, k % 2 ? RED : G, 0.95);
      for (let x = 330; x <= 585; x += 30) for (const s of [-1, 1]) for (let q = 0; q < 3; q++) put(e * x, RWY + s * (9.5 + q * 1.5), W, 0.5, 0.2); // prettier-ignore
      // the approach: bars every 30 m out over the grass, a long one half way, a flash that runs in along them
      for (let k = 1; k <= 7; k++) {
        const x = e * (625 + k * 30);
        for (let q = -2; q <= 2; q++) put(x, RWY + q * 1.4, W, 0.95, 1.2);
        if (k === 4) for (let q = 3; q <= 12; q++) for (const s of [-1, 1]) put(x, RWY + s * q * 1.8, W, 0.85, 1.2);
        if (k < 4) for (const s of [-1, 1]) for (let q = 0; q < 3; q++) put(x, RWY + s * (8 + q * 1.4), RED, 0.7, 1.2);
        near.push({ p0: [x, 1.6, RWY], col: [9, 9.6, 11], size: 2.2, blink: 0.9, duty: 0.07, phase: (k * 0.075) / 7 });
        lo.box(x, 0, RWY, 0.3, 1.1, 6.4, 0, as("steel", [0.5, 0.2, 0.02]));
      }
      // PAPI: four boxes by the aiming point, two white and two red: on the slope
      for (let q = 0; q < 4; q++) {
        lo.box(e * 424, 0.3, RWY + 32 + q * 4, 1.4, 0.7, 1.6, 0, as("none", [0.6, 0.28, 0.02]));
        put(e * 425, RWY + 32 + q * 4, q < 2 ? RED : W, 1.5, 0.8);
      }
    }
    for (let x = -630; x <= 630; x += 21) for (const s of [-1, 1]) if (s < 0 || LINKS.every((l) => Math.abs(l - x) > 15)) put(x, TAXI + s * 12.4, B, 0.8); // prettier-ignore
    for (let x = -630; x <= 630; x += 15) put(x, TAXI, G, 0.4, 0.15);
    for (const l of LINKS) {
      for (let z = -372; z < AP.z0; z += 11) {
        if (Math.abs(z - TAXI) < 14) continue;
        for (const s of [-1, 1]) put(l + s * 11.8, z, B, 0.8);
        put(l, z, G, 0.4, 0.15);
      }
      // the bar across the hold line, amber lamps winking either side of it
      for (let q = -4; q <= 4; q++) put(l + q * 2.4, -350.8, RED, 0.55, 0.2);
      for (const s of [-1, 1]) for (const k of [0, 1]) near.push({ p0: [l + s * 14 + k * 0.7, 1.1, -350], col: AMB, size: 0.9, blink: 0.8, duty: 0.5, phase: k * 0.5 / 7 }); // prettier-ignore
      // its signs: a black letter on yellow, white on red
      for (const s of [-1, 1]) {
        lo.box(l + s * 17, 0.3, -350, 4.4, 1.5, 0.4, 0, STEEL);
        lowSigns.push({ p: [l + s * 17, 0.45, -349.75], yaw: 0, w: 4.1, h: 1.25, px: 30, lit: [0.3, 0.3, 0.3], emit: GLOW.sign, draw: words(s < 0 ? (l < 0 ? "A" : "C") : "09-27", s < 0 ? "#111" : "#fff", s < 0 ? "#ffcc20" : "#c01818") }); // prettier-ignore
      }
    }
    for (let x = AP.x0; x <= AP.x1; x += 14) if (LINKS.every((l) => Math.abs(l - x) > 16)) put(x, AP.z0 + 0.5, B, 0.7);
    // (letters on the ground: the runway's numbers, the stands')
    const flat = (
      t: string,
      x: number,
      z: number,
      yaw: number,
      w: number,
      h: number,
      col: string,
      bg: string | null = null,
    ): void => {
      const k = col.startsWith("#e") ? 1.15 : 0.6;
      lowSigns.push({
        p: [x, 0.07, z],
        yaw,
        w,
        h,
        px: 12,
        flat: true,
        lit: [k, k * 1.02, k * 1.05],
        draw: words(t, col, bg),
      });
    };
    flat("09", -566, RWY, 270, 17, 18, "#e8e8e4");
    flat("27", 566, RWY, 90, 17, 18, "#e8e8e4");
    [40, 110, 180, 250].forEach((x, i) => flat(`${i + 1}`, x + 9, 196, 180, 7, 9, "#f0c030"));
    [140, 178, 216, 254, 292].forEach((x, i) => flat(`S${i + 1}`, x + 10, -160, 180, 8, 6, "#f0c030"));
    flat("HANGAR 2", 124, -66, 90, 24, 5, "#e8e8e0");
    flat("NO ENTRY", 118, 112, 90, 15, 4.4, "#e8e8e0", "#8a1410");
    flat("NO ENTRY", -10, -106, 180, 20, 5, "#e8e8e0", "#8a1410");
    flat("EQUIPMENT", 74, 131, 0, 26, 4, "#e8e8e0");
    flat("BOWSERS", -70, -134, 0, 24, 4.4, "#e8e8e0");
    flat("6", 216, 116, 270, 6, 8, "#f0c030");
    [28, 62, 96].forEach((x, i) => flat(`S${i + 6}`, x + 9, -162, 180, 7, 5, "#f0c030"));
    flat("H2", 188, 0, 270, 9, 8, "#f0c030");
  }

  // ---- the terminal: a glazed hall under a roof in waves, its name in lights, bridges out to the stands
  {
    const x0 = 5,
      x1 = 275,
      n = 9,
      L = (x1 - x0) / n;
    lo.box(140, 0, 300, x1 - x0, 14.5, 38, 0, [0.95, 0.96, 0.97], { fac: [wall("curtain"), 81], faces: "xXzZ" });
    lo.box(140, 0, 280.4, x1 - x0 - 2, 5, 1.6, 0, [0.92, 0.93, 0.95], { fac: [ground("arcade"), 82], faces: "z" });
    lo.box(140, 0, 319.8, x1 - x0 - 2, 5.6, 1.6, 0, [0.92, 0.93, 0.95], { fac: [ground("lobby"), 83], faces: "Z" });
    for (let k = 0; k < n; k++)
      for (let q = 0; q < 6; q++) {
        const y = (t: number) => 14.6 + 3.6 * Math.sin(Math.PI * t);
        const a = x0 + L * (k + q / 6),
          e = x0 + L * (k + (q + 1) / 6),
          ya = y(q / 6),
          ye = y((q + 1) / 6);
        const sheet = as("zinc", [0.5, 0.52, 0.54]);
        lo.quad([a, ya, 272], [e, ye, 272], [e, ye, 326], [a, ya, 326], sheet, [0, 1, 0], { sub: 40 });
        lo.quad([a, ya - 0.5, 272], [e, ye - 0.5, 272], [e, ye - 0.5, 326], [a, ya - 0.5, 326], WHITE, [0, -1, 0], {
          sub: 40,
        });
        for (const [z, s] of [[272, -1], [326, 1]]) lo.quad([a, ya - 0.6, z], [e, ye - 0.6, z], [e, ye + 0.1, z], [a, ya + 0.1, z], WHITE, [0, 0, s], { sub: 40 }); // prettier-ignore
        for (const [z, s] of [[281, -1], [319, 1]]) lo.quad([a, 14.4, z], [e, 14.4, z], [e, ye - 0.4, z], [a, ya - 0.4, z], as("none", [0.1, 0.13, 0.15]), [0, 0, s], { sub: 40 }); // prettier-ignore
      }
    for (let k = 0; k <= n; k++) {
      const x = x0 + L * k;
      for (const z of [273.5, 324.5]) lo.bar([x, 0, z], [x, 14.6, z], 0.3, WHITE);
      lamps.push({ p: [x, 6, 277], col: [6, 4.8, 3.2], r: 7 }, { p: [x, 6, 325], col: [6, 4.8, 3.2], r: 7 });
    }
    for (const [z, yaw] of [[271.6, 180], [326.4, 0]]) lowSigns.push({ p: [140, 18.6, z], yaw, w: 60, h: 7, px: 14, lit: [0.3, 0.3, 0.3], emit: 1.6 * GLOW.sign, draw: words("FULL SEND FIELD", "#fff4e0") }); // prettier-ignore
    for (const dx of [-24, 0, 24])
      for (const z of [272.4, 325.6]) lo.bar([140 + dx, 14, z], [140 + dx, 19, z], 0.14, STEEL);
    for (const x of [40, 110, 180, 250]) {
      const skin = as("clad", [0.55, 0.57, 0.58]);
      const px = x + 7.5,
        zc = 239;
      lo.box(px, 4, 260, 3.2, 3, 34, 0, skin, { faces: "xXzZYy" });
      for (const e of [-1, 1]) lo.box(px + e * 1.62, 4.9, 260, 0.06, 1.3, 32, 0, [0.9, 0.92, 0.94], { fac: [wall("curtain"), x + e], faces: e > 0 ? "X" : "x" }); // prettier-ignore
      lo.lathe(px, 277, [[2.8, 0], [2.8, 7.4], [3.1, 7.5], [3.1, 7.9], [0.1, 8.4]], 14, skin); // prettier-ignore
      // the cab turned in to the aircraft's door, on its wheeled column
      lo.box(px - 1.6, 3.7, zc + 1.4, 5.6, 3.6, 4, 0, mul(skin, 0.8), { faces: "xXzZYy" });
      lo.box(px, 0, zc + 9, 0.8, 4, 0.8, 0, as("steel", [0.55, 0.36, 0.04]));
      lo.box(px, 0.2, zc + 9, 3.6, 0.9, 1, 0, as("none", [0.03, 0.03, 0.03]));
    }
    // landside: a canopy over the kerb
    lo.box(140, 6.2, 331, 200, 0.5, 7, 0, WHITE, { faces: "xXzZYy" });
    for (let x = 45; x <= 235; x += 19) lo.box(x, 0, 333.5, 0.4, 6.2, 0.4, 0, STEEL);
  }

  // ---- hangars: three down the west side with their doors open, one by the taxiway
  const H = (
    x: number,
    z: number,
    w: number,
    d: number,
    h: number,
    yaw: number,
    gap: number,
    name: string,
    k: number,
  ) => openHangar(lo, { x, z, w, d, h, yaw: yaw * RAD, gap, name, col: CLADS[k], seed: k * 2 }, lamps, lowSigns, near);
  H(-268, -72, 84, 56, 21, 90, 0.62, "HANGAR 3", 0);
  H(-268, 30, 76, 50, 19, 90, 0.5, "HANGAR 4", 2);
  H(-268, 130, 84, 56, 21, 90, 0.34, "HANGAR 5", 3);
  H(-190, -232, 60, 34, 14, 0, 0.6, "PAINT SHOP", 1);

  // ---- the squadron: shelters over the flight line, two blocks behind it, a sign
  for (const [i, x] of [140, 178, 216, 254, 292].entries()) {
    const z = -140;
    for (const e of [-1, 1]) for (const v of [-11, 0, 11]) lo.box(x + e * 17.4, 0, z + v, 0.5, 9.6, 0.5, 0, WHITE);
    if (i % 2) continue;
    for (let k = -5; k < 5; k++) {
      const y = (t: number) => 9.6 + 3.4 * (1 - (t / 5) ** 2);
      const a = x + k * 3.6,
        e = a + 3.6;
      lo.quad([a, y(k), z - 15], [e, y(k + 1), z - 15], [e, y(k + 1), z + 15], [a, y(k), z + 15], as("clad", [0.55, 0.55, 0.52]), [0, 1, 0], { sub: 40 }); // prettier-ignore
      lo.quad([a, y(k) - 0.2, z - 15], [e, y(k + 1) - 0.2, z - 15], [e, y(k + 1) - 0.2, z + 15], [a, y(k) - 0.2, z + 15], WHITE, [0, -1, 0], { sub: 40 }); // prettier-ignore
      for (const [v, s] of [[-15, -1], [15, 1]]) lo.quad([a, y(k) - 0.5, z + v], [e, y(k + 1) - 0.5, z + v], [e, y(k + 1), z + v], [a, y(k), z + v], STEEL, [0, 0, s], { sub: 40 }); // prettier-ignore
    }
    lamps.push({ p: [x, 9, z], col: [6, 6.4, 7], r: 8, down: true });
    lo.box(x, 9.4 + 2.4, z, 0.6, 0.2, 14, 0, mul([4, 4.2, 4.6], GLOW.lens), { emit: true, faces: "y" });
  }
  for (const [x, z, w, d, h, wl] of [
    [380, -160, 26, 54, 13, "council"],
    [380, -92, 26, 46, 17, "sash"],
    [396, 190, 34, 60, 14, "balcony"],
  ] as const)
    raise(
      lo,
      { x, z, w, d, y0: 0, top: h, seed: 40 + x + z, wall: wl, ground: true, detail: 2, flat: true },
      rng(x + 7),
    );
  lo.box(366.6, 0, -126, 0.6, 4.4, 15, 0, CONC);
  lowSigns.push({ p: [366.2, 0.7, -126], yaw: 270, w: 14, h: 3.2, px: 26, lit: [0.5, 0.52, 0.55], emit: 0.4, draw: words("49 SQN  FULL SEND", "#ffd040", "#16244a") }); // prettier-ignore

  // ---- the tower's block, the fire station with its tenders out, the radar on its trestle
  lo.box(TOWER.x + 16, 0, TOWER.z, 30, 8, 24, 0, [0.95, 0.95, 0.95], {
    fac: [wall("ribbon"), 4],
    top: as("membrane", [0.36, 0.36, 0.35]),
  });
  lo.box(TOWER.x + 16, 8, TOWER.z, 31, 0.8, 25, 0, CONC);
  {
    const [x, z] = [120, -262];
    lo.box(x, 0, z, 58, 9, 20, 0, as("brick", [0.4, 0.13, 0.08]), { top: as("membrane", [0.3, 0.3, 0.3]) });
    lo.box(x, 8.6, z, 59, 0.8, 21, 0, WHITE);
    lo.box(x - 34, 0, z + 2, 9, 19, 9, 0, as("brick", [0.4, 0.13, 0.08]), { top: CONC });
    for (let k = 0; k < 5; k++) {
      const u = x - 22 + k * 11;
      lo.box(u, 0.1, z - 10.1, 8.6, 6.6, 0.3, 0, k % 2 ? as("clad", [0.5, 0.03, 0.02]) : [1.1, 0.95, 0.7], {
        emit: k % 2 === 0,
        faces: "z",
      });
      lamps.push({ p: [u, 6, z - 14], col: [4, 3.4, 2.4], r: 7 });
    }
    lowSigns.push({ p: [x, 6.9, z - 10.3], yaw: 180, w: 24, h: 1.7, px: 26, lit: [0.5, 0.5, 0.5], emit: GLOW.sign, draw: words("AIRFIELD FIRE RESCUE", "#ffffff") }); // prettier-ignore
  }
  const RADAR: V3 = [-150, 26, -262];
  for (const [u, v] of [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ]) {
    lo.bar(
      [RADAR[0] + u * 4, 0, RADAR[2] + v * 4],
      [RADAR[0] + u * 2, 25, RADAR[2] + v * 2],
      0.22,
      as("steel", [0.5, 0.2, 0.02]),
    );
    for (let k = 0; k < 5; k++) {
      const s = (t: number) => 4 - (2 * t) / 5;
      const [u2, v2] = [-v, u];
      lo.bar([RADAR[0] + u * s(k), k * 5, RADAR[2] + v * s(k)], [RADAR[0] + u2 * s(k + 1), (k + 1) * 5, RADAR[2] + v2 * s(k + 1)], 0.1, WHITE); // prettier-ignore
    }
  }
  lo.box(RADAR[0], 25, RADAR[2], 6, 0.5, 6, 0, STEEL);
  lo.box(RADAR[0] - 9, 0, RADAR[2], 7, 3.4, 5, 0, CONC);
  const scan = new Builder(bake, 1);
  {
    // the sail: a curved grid of bars on its turntable
    scan.lathe(0, 0, [[1.1, 0], [0.9, 1.8]], 10, STEEL); // prettier-ignore
    for (let q = 0; q <= 6; q++) {
      const y = 1.8 + q * 0.62;
      for (let k = -8; k < 8; k++) {
        const f = (u: number): V3 => [u * 0.82, y, 1.4 - (u * u) / 26 + ((q - 3) * (q - 3)) / -14];
        scan.bar(f(k), f(k + 1), 0.07, as("steel", [0.55, 0.16, 0.03]));
        if (q < 6 && k % 2 === 0) scan.bar(f(k), [f(k)[0], y + 0.62, f(k)[2] + 0.02], 0.05, WHITE);
      }
    }
    scan.bar([0, 2, 0], [0, 2.6, 4.6], 0.12, STEEL);
    scan.box(0, 2.3, 4.6, 1.6, 0.7, 0.5, 0, STEEL);
  }

  // ---- the fuel farm: tanks in their bund, pipes, the loading rack
  {
    const [x, z] = [-330, 236];
    const T = as("tank", [0.62, 0.62, 0.6]);
    for (let k = 0; k < 6; k++) {
      const tx = x - 26 + (k % 3) * 26,
        tz = z + (k > 2 ? 28 : 0),
        r = k % 3 === 1 ? 10 : 8.4,
        h = k % 3 === 1 ? 13 : 11;
      lo.lathe(tx, tz, [[r, 0], [r, h], [r * 0.6, h + 1.4], [0.1, h + 1.9]], 22, T); // prettier-ignore
      lo.lathe(tx, tz, [[r + 0.07, h - 2.6], [r + 0.07, h - 1.4]], 22, as("none", k % 2 ? [0.6, 0.14, 0.01] : [0.02, 0.05, 0.2])); // prettier-ignore
      for (let q = 0; q < 14; q++) {
        const a = (q / 14) * 4.4,
          e = ((q + 1) / 14) * 4.4;
        lo.bar([tx + Math.cos(a) * (r + 0.5), (q / 14) * h, tz + Math.sin(a) * (r + 0.5)], [tx + Math.cos(e) * (r + 0.5), ((q + 1) / 14) * h, tz + Math.sin(e) * (r + 0.5)], 0.13, GALV); // prettier-ignore
      }
    }
    for (const [cx, cz, w, d] of [[x, z - 13, 84, 0.5], [x, z + 41, 84, 0.5], [x - 42, z + 14, 0.5, 54], [x + 42, z + 14, 0.5, 54], [x, z + 14, 84, 0.5]]) lo.box(cx, 0, cz, w, 1.5, d, 0, CONC); // prettier-ignore
    for (const y of [0.6, 1.1, 1.6])
      lo.tube([x - 30, y, z - 15 - y], [x + 62, y, z - 15 - y], 0.22, 8, as("galv", [0.5, 0.5, 0.48]));
    lo.box(x + 62, 5.4, z - 4, 11, 0.5, 26, 0, WHITE, { faces: "xXzZYy" });
    for (const u of [-4.6, 4.6])
      for (const v of [-12, 0, 12]) lo.box(x + 62 + u, 0, z - 4 + v, 0.4, 5.4, 0.4, 0, STEEL);
    for (const v of [-10, 0, 10]) lamps.push({ p: [x + 62, 5, z - 4 + v], col: [5, 4.6, 3.6], r: 6 });
    lamps.push({ p: [x, 17, z + 14], col: [9, 8, 6], r: 14 });
    lowSigns.push({ p: [x + 67.6, 5.35, z - 4], yaw: 90, w: 18, h: 0.65, px: 40, lit: [0.4, 0.4, 0.4], emit: GLOW.sign, draw: words("JET A-1   ·   NO NAKED LIGHTS", "#ffffff", "#a01818") }); // prettier-ignore
  }

  // ---- cargo: a shed, rows of air containers
  shed(lo, { x: -40, z: 300, w: 78, d: 36, h: 13, seed: 12, col: CLADS[0], detail: 2 }, rng(12));
  for (let k = 0; k < 26; k++) {
    const [x, z] = [-128 + (k % 9) * 3.4, 214 + Math.floor(k / 9) * 5];
    lo.box(x, 0.3, z, 2.9, 2.2, 1.9 + (k % 2), 0, [as("tank", [0.6, 0.61, 0.62]), as("tank", [0.05, 0.16, 0.42]), as("tank", [0.62, 0.3, 0.03])][(k * 7) % 3]); // prettier-ignore
  }

  // ---- FSF LIVE by the hall's north wall: five trucks, dishes, a presenters' stage, a crane, tents, its fence
  {
    const [cx, cz, hx, hz] = YARDS[0];
    const x0 = cx - hx + 9;
    for (let k = 0; k < 5; k++) {
      const x = x0 + k * 9.6,
        z = cz + 9,
        body = as("none", [[0.02, 0.045, 0.16], [0.85, 0.2, 0.02], [0.6, 0.61, 0.62], [0.02, 0.045, 0.16], [0.6, 0.61, 0.62]][k] as V3); // prettier-ignore
      lo.box(x, 1, z, 3.1, 3.1, 14, 0, body);
      lo.box(x, 0.3, z, 2.6, 0.7, 12, 0, as("none", [0.02, 0.02, 0.022]), { faces: "xXzZ" });
      lo.box(x, 0.5, z - 9.2, 2.6, 2.7, 2.6, 0, as("none", [0.6, 0.6, 0.6]));
      lo.box(x, 1.8, z - 10.52, 2.3, 1, 0.06, 0, as("none", [0.02, 0.025, 0.03]), { faces: "z" });
      lo.box(x + 2.1, 1.3, z + 1, 1.3, 2.5, 8, 0, mul(body, 0.85));
      for (const u of [-3.5, 0, 3.5]) lo.box(x, 4.1, z + u, 1.7, 0.6, 1.5, 0, as("galv", [0.45, 0.45, 0.45]));
      for (const e of [-1, 1]) lowSigns.push({ p: [x + (e > 0 ? 2.78 : -1.56), 1.7, z + 1], yaw: e * 90, w: e > 0 ? 7.6 : 11, h: 1.7, px: 24, lit: [0.9, 0.9, 0.9], draw: words(`FSF LIVE  OB${k + 1}`, "#f6f4ee", k === 1 ? "#ff5b14" : "#16244a") }); // prettier-ignore
      if (k % 2) dish(lo, x, 4.7, z - 5, 1.5, R, 1.5);
      lo.bar([x + 2, 0.08, z - 6], [cx + 6, 0.08, cz - hz + 5], 0.12, as("none", [0.015, 0.015, 0.015]));
    }
    // the farm: three big dishes looking east over the field
    dish(lo, cx + hx - 9, 0, cz + 13, 3.8, R, 1.45);
    dish(lo, cx + hx - 9, 0, cz + 2, 3, R, 1.45);
    dish(lo, cx + hx - 9, 0, cz - 6, 2.3, R, 1.45);
    // the stage: a deck, a roof on a truss, the show's name along it, a camera on its pedestal
    const [sx, sz] = [cx - 16, cz - 14];
    lo.box(sx, 0, sz, 13, 1.1, 7, 0, STEEL, { top: as("timber", [0.24, 0.2, 0.15]) });
    for (const u of [-6, 6]) for (const v of [-3, 3]) lo.bar([sx + u, 1, sz + v], [sx + u, 6.2, sz + v], 0.16, GALV);
    lo.box(sx, 6.2, sz, 13.6, 0.8, 7.6, 0, as("none", [0.85, 0.2, 0.02]), { top: as("none", [0.7, 0.7, 0.7]) });
    lo.box(sx, 1.1, sz + 3.2, 12, 5, 0.2, 0, [0.35, 0.9, 1.9], { emit: true, faces: "z" });
    lamps.push({ p: [sx, 5.6, sz - 1], col: [8, 8, 8.6], r: 6 });
    lowSigns.push({ p: [sx, 6.25, sz - 3.86], yaw: 180, w: 9, h: 0.7, px: 40, lit: [0.4, 0.4, 0.4], emit: 1.4 * GLOW.sign, draw: words("FSF LIVE", "#ffffff") }); // prettier-ignore
    lowSigns.push({ p: [sx, 7.06, sz], yaw: 0, w: 12, h: 5, px: 16, flat: true, lit: [0.5, 0.5, 0.52], draw: words("FSF LIVE", "#ff5b14") }); // prettier-ignore
    // the camera crane, its jib up over the fence toward the aircraft
    const [jx, jz] = [cx + 8, cz - 12];
    lo.box(jx, 0, jz, 3.4, 1.7, 3.4, 0.4, as("none", [0.05, 0.05, 0.055]));
    lo.bar([jx, 1.7, jz], [jx, 6.4, jz], 0.34, STEEL);
    const tail: V3 = [jx - 6.4, 4, jz + 3],
      tip: V3 = [jx + 22, 16.5, jz - 9];
    const m = (t: number, dy: number): V3 => [tail[0] + (tip[0] - tail[0]) * t, tail[1] + (tip[1] - tail[1]) * t + dy * (1 - 0.7 * t), tail[2] + (tip[2] - tail[2]) * t]; // prettier-ignore
    const JIB = as("none", [0.85, 0.42, 0.02]);
    for (const dy of [0, 1.2]) lo.bar(m(0, dy), m(1, dy), 0.12, JIB);
    for (let k = 0; k < 14; k++) lo.bar(m(k / 14, k % 2 ? 1.2 : 0), m((k + 1) / 14, k % 2 ? 0 : 1.2), 0.06, JIB);
    lo.box(tail[0], tail[1] - 1, tail[2], 2, 2, 2, 0.4, as("none", [0.03, 0.03, 0.033]));
    lo.box(tip[0], tip[1] - 1.6, tip[2], 0.9, 1, 1.7, 0.9, as("none", [0.03, 0.03, 0.033]));
    near.push({ p0: [tip[0], tip[1] - 0.4, tip[2]], col: [4, 0.15, 0.05], size: 0.8, blink: 1, duty: 0.5 });
    // tents for the crew, the link mast, generators
    for (const [tx, tz, col] of [
      [cx + 2, cz - 17, [0.85, 0.2, 0.02]],
      [cx + 2, cz - 9.5, [0.62, 0.62, 0.6]],
      [cx - 30, cz - 14, [0.02, 0.045, 0.16]],
    ] as [number, number, V3][]) {
      // prettier-ignore
      const t = as("none", col);
      for (const [u, v] of [[-2.6, -2.6], [2.6, -2.6], [2.6, 2.6], [-2.6, 2.6]]) lo.bar([tx + u, 0, tz + v], [tx + u, 2.5, tz + v], 0.06, GALV); // prettier-ignore
      for (const [u, v] of [[0, 1], [1, 0], [0, -1], [-1, 0]]) lo.quad([tx + (u - v) * 2.8, 2.5, tz + (v + u) * 2.8], [tx + (u + v) * 2.8, 2.5, tz + (v - u) * 2.8], [tx, 4.2, tz], [tx, 4.2, tz], t, [u, 1, v], { sub: 60 }); // prettier-ignore
    }
    for (const u of [0, 3.6]) lo.box(cx - 32 + u, 0, cz + 19, 2.4, 2.3, 5, 0, as("none", [0.6, 0.38, 0.02]));
    for (const [u, v] of [[-1, -1], [1, -1], [0, 1]]) lo.bar([cx + 17 + u, 0, cz + 18 + v], [cx + 17 + u * 0.3, 11.6, cz + 18 + v * 0.3], 0.08, GALV); // prettier-ignore
    for (const e of [-1, 1]) {
      if (!c.lite)
        for (let u = -hx; u <= hx; u += 4) lo.bar([cx + u, 0, cz + e * hz], [cx + u, 2.1, cz + e * hz], 0.05, GALV);
      if (!c.lite)
        for (let v = -hz; v <= hz; v += 4.6) lo.bar([cx + e * hx, 0, cz + v], [cx + e * hx, 2.1, cz + v], 0.05, GALV);
      for (const y of [0.35, 2.1]) {
        lo.bar([cx - hx, y, cz + e * hz], [cx + hx, y, cz + e * hz], 0.045, GALV);
        lo.bar([cx + e * hx, y, cz - hz], [cx + e * hx, y, cz + hz], 0.045, GALV);
      }
      // (printed mesh on it)
      lowSigns.push({ p: [cx, 0.5, cz + e * hz + e * 0.1], yaw: e > 0 ? 0 : 180, w: 46, h: 1.4, px: 16, lit: [0.75, 0.75, 0.78], draw: words("FSF LIVE   ·   FULL SEND FUTURE   ·   FSF LIVE", "#f6f4ee", "#16244a") }); // prettier-ignore
    }
    lamps.push({ p: [cx - 8, 10, cz - 4], col: [8, 8.4, 9.4], r: 14 }, { p: [cx + 22, 10, cz + 6], col: [7, 7.4, 8.2], r: 12 }); // prettier-ignore
  }
  heli(lo, PAD.x, PAD.z, 0.95);
  for (let k = 0; k < 12; k++) {
    const a = (k / 12) * Math.PI * 2;
    near.push({ p0: [PAD.x + Math.cos(a) * (PAD.r + 1), 0.25, PAD.z + Math.sin(a) * (PAD.r + 1)], col: [0.5, 4, 0.9], size: 0.7 }); // prettier-ignore
  }

  // ---- windsocks, the localiser at the runway's end, its wavy fence of aerials
  for (const [x, z] of [
    [-470, -346],
    [470, -346],
    [40, -282],
  ]) {
    lo.bar([x, 0, z], [x, 8, z], 0.12, WHITE);
    for (let k = 0; k < 5; k++) {
      const p = (t: number): V3 => [x + 0.3 + t * 0.95, 7.8 - t * t * 0.07, z + t * 0.42];
      lo.tube(p(k), p(k + 1), 0.55 - k * 0.06, 10, as("none", k % 2 ? [0.6, 0.6, 0.58] : [0.72, 0.17, 0.01]));
    }
    near.push({ p0: [x, 8.3, z], col: [4, 0.15, 0.05], size: 0.8 });
    lamps.push({ p: [x + 2, 10, z], col: [3, 3, 3], r: 5 });
  }
  for (const e of [-1, 1]) for (let q = -7; q <= 7; q++) lo.bar([e * 880, 0, RWY + q * 2.6], [e * 880, 3.2, RWY + q * 2.6], 0.14, as("steel", [0.6, 0.16, 0.02])); // prettier-ignore

  // ---- the fence: posts and rails between the field and the road, down both ends
  if (!c.lite)
    for (const [ax, az, ex, ez] of [
      [-700, 332, -10, 332],
      [290, 332, 700, 332],
      [700, 332, 700, -455],
      [-700, 332, -700, -455],
      [-700, -455, 700, -455],
    ]) {
      const L = Math.hypot(ex - ax, ez - az),
        n = Math.round(L / 12);
      for (let k = 0; k < n; k++) {
        const p = (t: number, y: number): V3 => [ax + ((ex - ax) * t) / n, y, az + ((ez - az) * t) / n];
        lo.bar(p(k, 0), p(k, 2.8), 0.06, GALV);
        for (const y of [1.4, 2.7]) lo.bar(p(k, y), p(k + 1, y), 0.03, GALV);
      }
    }

  // ---- everything on wheels
  groundCrew(lo, near, R);

  // ---- landside: lamps, cars, trees, a hotel; works to the west
  for (let x = -774; x <= 792; x += 36) {
    lo.bar([x, 0, 335], [x, 9, 335], 0.1, STEEL);
    lo.bar([x, 9, 335], [x, 9.1, 338], 0.07, STEEL);
    near.push({ p0: [x, 8.8, 337.6], col: [2.6, 1.6, 0.75], size: 0.95 });
  }
  for (let x = LOT.x0 + 20; x < LOT.x1; x += 40)
    for (const z of [LOT.z0 + 8.5, LOT.z0 + 42.5]) {
      lo.bar([x, 0, z], [x, 9, z], 0.1, STEEL);
      near.push({ p0: [x, 9.1, z], col: [2.6, 1.6, 0.75], size: 1.1 });
    }
  building(lo, { x: -110, z: 392, w: 60, d: 22, h: 34, g: 0, seed: 77, wall: "balcony" }, rng(77), near, {
    shops: false,
    flat: true,
  });
  lowSigns.push({ p: [-110, 27, 380.6], yaw: 180, w: 30, h: 4, px: 16, lit: [0.3, 0.3, 0.3], emit: 1.5 * GLOW.sign, draw: words("CRASHPAD HOTEL", "#ffd27a") }); // prettier-ignore
  works(lo, { n: c.lite ? 5 : 9, r0: 600, r1: 690, seed: 43, a0: 2.75, a1: 3.35 }, near);
  const PAINT = ["#d8d8d4", "#8c9096", "#1a1c20", "#1e3a78", "#9a1e18", "#c4c6c8", "#2c5a3c", "#c8a040", "#55595f"].map(
    lin,
  );
  const cars: Car[] = [];
  for (let k = 0; k < Math.floor((LOT.x1 - LOT.x0) / LOT.bay); k++)
    for (let r = 0; r < 8; r++) {
      if (R() < 0.24 || (c.lite && k % 2)) continue;
      const x = LOT.x0 + (k + 0.5) * LOT.bay,
        z = LOT.z0 + Math.floor(r / 2) * LOT.row + (r % 2 ? LOT.row - 2.6 : 2.6);
      cars.push({ p0: [x, 0, z], p1: [x + (R() - 0.5) * 0.06, 0, z + (R() < 0.7 ? 1 : -1)], speed: 0, phase: 0, col: PAINT[Math.floor(R() * PAINT.length)], van: R() < 0.14 }); // prettier-ignore
    }
  const plant = (x: number, z: number, h: number) =>
    lo.cards.push(treeCard([x, 0, z], h * (0.8 + R() * 0.5), R() < 0.6 ? 2 : 3, R, [0.05, 0.045, 0.03]));
  for (let x = -690; x < 700; x += c.lite ? 28 : 14)
    if (R() < 0.8) plant(x + R() * 6, 358 + (x > -40 && x < 340 ? 0 : R() * 24), 9);
  for (let k = 0; k < (c.lite ? 60 : 200); k++) {
    const a = R() * Math.PI * 2,
      r = 735 + R() * 90;
    plant(Math.cos(a) * r, Math.sin(a) * r, 11);
  }
  for (let k = 0; k < (c.lite ? 14 : 46); k++) {
    const s = [HEAVY.p, LINERS[0].p, LINERS[1].p, LINERS[2].p, [216, 0, -160], [-240, 0, 30], [-84, 0, 116]][k % 7];
    lo.cards.push(guest([s[0] + (R() - 0.5) * 34, 0, s[2] - 4 + (R() - 0.5) * 30], R));
  }

  // ---- aircraft that move: an airliner out along the taxiway; one that takes off and climbs away across the doorway
  const liner = planes("airliner", LINERS, air),
    roller = planes("airliner", [{ p: [0, 0, 0], yaw: 0, livery: 3, flood: 0.35 }], air);
  const lampsOf = (): Spark[] => [
    { p0: [17.8, 6.2, -5.4], col: [4, 0.1, 0.05], size: 0.8 },
    { p0: [-17.8, 6.2, -5.4], col: [0.1, 4, 0.4], size: 0.8 },
    { p0: [0, 2.2, 15], col: [9, 8.6, 7.4], size: 1.8 },
    { p0: [2.4, 2.4, 6], col: [9, 8.6, 7.4], size: 1.5 },
    { p0: [-2.4, 2.4, 6], col: [9, 8.6, 7.4], size: 1.5 },
    { p0: [0, 6.2, 0], col: [5, 0.15, 0.05], size: 1.1, blink: 1, duty: 0.14 },
    { p0: [17.8, 6.2, -5.6], col: [9, 9, 10], size: 1.8, blink: 0.9, duty: 0.07, phase: 0.05 },
    { p0: [-17.8, 6.2, -5.6], col: [9, 9, 10], size: 1.8, blink: 0.9, duty: 0.07, phase: 0.05 },
  ];
  const roll = new THREE.Group(),
    climb = new THREE.Group();
  roll.add(sparks(lampsOf(), air, c.time));
  climb.add(sparks(lampsOf(), air, c.time));
  roll.userData.moves = climb.userData.moves = true;
  const flyer = planes("airliner", [{ p: [0, 0, 0], yaw: 0, livery: 0, flood: 0.12 }], air);
  // (each goes with its lamps: moved as a whole, no buffer of theirs is written to while a battle runs)
  roll.add(roller);
  climb.add(flyer);
  const jets = jetMesh(JET, air, JETS.length, lo);
  JETS.forEach(([x, z, yaw, s], i) => jets.setMatrixAt(i, placed([x, 0, z], yaw, 0, 0, s)));
  const sail = new THREE.Group();

  const set = (g: THREE.Group, x: number, y: number, z: number, yaw: number, pitch: number, bank: number) => {
    g.position.set(x, y, z);
    g.rotation.set(-pitch, yaw, bank, "YXZ");
  };
  /** Along the runway from the west, off the ground past the middle, a long left turn over the town, in front of the door. */
  const way = (t: number): V3 => {
    const go = 1.55 * t * t;
    const s = t < 26 ? go : 1.55 * 676 + (t - 26) * 80.6;
    const lift = Math.max(0, s - 640);
    const y = lift < 200 ? (lift * lift) / 2000 : 20 + (lift - 200) * 0.2;
    const x = -580 + s,
      turn = 420;
    if (x < 340) return [x, y, RWY];
    const a = (x - 340) / turn;
    if (a < 1.9) return [340 + Math.sin(a) * turn, y, RWY + (1 - Math.cos(a)) * turn];
    const r = x - 340 - 1.9 * turn;
    return [340 + Math.sin(1.9) * turn + Math.cos(1.9) * r, y, RWY + (1 - Math.cos(1.9)) * turn + Math.sin(1.9) * r];
  };
  const lifter = planes("heavy", [HEAVY], air);
  let aloft = false;
  const ball = new THREE.Sphere(new THREE.Vector3(), 24);
  const update = (t: number) => {
    const u = ((t + 20) % 100) / 84;
    const x = -640 + Math.min(1, u) * 1270;
    roll.visible = u <= 1;
    set(roll, x, 0, TAXI, Math.PI / 2, 0, 0);
    // (lined up a few seconds, 26 of run, half a minute of climb; the next one after a while)
    const f = ((t + 34) % 78) - 4,
      out = f > 48;
    aloft = !out;
    if (!out) {
      const k = Math.max(0, f),
        p = way(k),
        q = way(k + 0.2);
      const dx = q[0] - p[0],
        dz = q[2] - p[2],
        far_ = Math.hypot(dx, dz);
      const turning = p[0] > 345 || p[2] > RWY + 1;
      const rise = f > 0 && far_ > 0.01 ? Math.atan2(q[1] - p[1], far_) : 0;
      set(climb, p[0], p[1], p[2], far_ > 0.001 ? Math.atan2(dx, dz) : Math.PI / 2, rise * 1.35, turning ? -0.38 : 0);
    }
    sail.rotation.y = t * 0.9;
  };

  const frustum = new THREE.Frustum(),
    pv = new THREE.Matrix4(),
    door = new THREE.Box3(new THREE.Vector3(HG.X, HG.top, DOOR.z0), new THREE.Vector3(HG.X + 4, 34, DOOR.z1));
  return {
    low,
    high,
    signs,
    lo,
    lamps,
    lowSigns,
    near,
    finish() {
      const mat = envMaterial(air, c.time);
      mat.defines.SHEET = "";
      const look = { sky: [0.16, 0.19, 0.28] as V3, key: [0.1, 0.12, 0.17] as V3, dir: bake.key.dir };
      const shade = [
        { p: HEAVY.p, yaw: HEAVY.yaw, l: 25, w: 29, r: 3.6 },
        ...LINERS.map((q) => ({ p: q.p, yaw: q.yaw, l: 17, w: 16.5, r: 1.9 })),
        ...JETS.map(([x, z, yaw]) => ({ p: [x, 0, z] as V3, yaw, l: 12, w: 13, r: 1.7 })),
      ];
      const behind = (ex: number[], y: number) => ex.map((x): [number, number] => [x, y]);
      const worn = apronWear(
        {
          area: AP,
          lines: TAXILINES,
          turns: TURNS,
          craft: [
            { x: HEAVY.p[0], z: HEAVY.p[2], yaw: HEAVY.yaw, engines: [[-20, 2], [-10.6, 8], [10.6, 8], [20, 2]], soot: 30, use: 0.9 }, // prettier-ignore
            ...LINERS.map((q, i) => ({ x: q.p[0], z: q.p[2], yaw: q.yaw, engines: behind([-5.7, 5.7], 4), soot: 34, use: [1, 1, 0.9, 0.5, 0.9, 0.7, 0.9, 0.8][i] ?? 0.8 })), // prettier-ignore
            ...TEES.map(([x, z], i) => ({ x, z, yaw: x < 0 ? Math.PI / 2 : 0, engines: behind([-0.9, 0.9], -13), soot: 26, use: 0.7 + 0.3 * ((i * 5) % 3) / 2 })), // prettier-ignore
            { x: 180, z: 226, yaw: 0, engines: behind([-5.7, 5.7], 4), soot: 34, use: 1 },
          ],
          roads: [...ROADS, [-131, 95.5, 104, 95.5], [-131, -95.5, 104, -95.5], [-131.5, -95.5, -131.5, 95.5]],
          drains: DRAINS,
        },
        c.lite,
      );
      const flow = traffic(
        [
          { a: [-131, 0, 93.8], b: [103, 0, 93.8], n: 2, speed: 7, seed: 21, trucks: 0, vans: 0.9 },
          { a: [103, 0, 97.2], b: [-131, 0, 97.2], n: 2, speed: 6, seed: 22, trucks: 0, vans: 0.9 },
          { a: [105.7, 0, 99], b: [105.7, 0, 257], n: 2, speed: 7, seed: 23, trucks: 0, vans: 0.9 },
          { a: [102.3, 0, 257], b: [102.3, 0, 99], n: 1, speed: 7, seed: 24, trucks: 0, vans: 0.9 },
          { a: [103, 0, -93.8], b: [-131, 0, -93.8], n: 2, speed: 7, seed: 25, trucks: 0, vans: 0.9 },
          { a: [-131, 0, -97.2], b: [103, 0, -97.2], n: 1, speed: 6, seed: 26, trucks: 0, vans: 0.9 },
          { a: [-830, 0, 339], b: [830, 0, 339], n: c.lite ? 12 : 26, speed: 15, seed: 5, trucks: 0.12 },
          { a: [830, 0, 349], b: [-830, 0, 349], n: c.lite ? 12 : 26, speed: 15, seed: 6, trucks: 0.12 },
          { a: [-150, 0, 260], b: [330, 0, 260], n: 4, speed: 7, seed: 8, trucks: 0, vans: 0.8 },
          { a: [330, 0, 264.4], b: [-150, 0, 264.4], n: 4, speed: 7, seed: 9, trucks: 0, vans: 0.8 },
          { a: [-700, 0, -470], b: [700, 0, -470], n: 3, speed: 9, seed: 12, trucks: 0, vans: 0.6 },
        ],
        air,
        c.time,
        { sky: [0.5, 0.56, 0.72], lamp: [0.7, 0.55, 0.36], glow: 0.9 },
      );
      sail.add(...scan.meshes(envMaterial(air, c.time)));
      sail.position.set(RADAR[0], 25.5, RADAR[2]);
      low.add(groundMesh(air, shade, worn, c.lite), ...lo.meshes(mat), liner, jets, sail, roll);
      low.add(carMesh(cars, air, c.time), flow.mesh, cards(lo.cards, air, look), labels(lowSigns, air));
      low.add(sparks([...near, ...flow.lights], air, c.time));
      if (!c.lite)
        low.add(cones(MASTS.map((p) => ({ p: [p[0], p[1] - 0.8, p[2]], w: 4, d: 4, h: p[1] - 1, spread: 15, col: [0.02, 0.023, 0.028] })), air)); // prettier-ignore
      // (drawn whole when it is drawn: nothing for the culler to walk)
      low.userData.moves = true;
      high.add(...hi.meshes(envMaterial(air, c.time)), lifter, climb, sparks(far, air, c.time));
      high.add(
        ranges(
          [
            { r: 850, y0: -10, h: 118, len: 1100, off: 0.7, haze: 0.15 },
            { r: 930, y0: 0, h: 200, len: 1600, off: 0.25, haze: 0.35 },
          ],
          air,
          { light: [0.15, 0.185, 0.27], sharp: true },
        ),
      );
      update(0);
    },
    beforeView(cam) {
      const e = cam.matrixWorld.elements;
      const hall = Math.abs(e[12]) < HG.X && Math.abs(e[14]) < HG.Z && e[13] < 40;
      frustum.setFromProjectionMatrix(
        pv.multiplyMatrices((cam as THREE.PerspectiveCamera).projectionMatrix, cam.matrixWorldInverse),
      );
      const through = !hall || frustum.intersectsBox(door);
      // (over the wall's top and out of the door, the line down to the ground lands on the apron, not past it)
      low.visible = !hall || (through && (e[13] - HG.top) * (AP.x1 - HG.X) > (HG.X - e[12]) * HG.top);
      lifter.visible = through;
      ball.center.copy(climb.position);
      climb.visible = aloft && (!hall || climb.position.y > 25) && frustum.intersectsSphere(ball);
    },
    update,
  };
}
