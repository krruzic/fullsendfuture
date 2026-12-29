// What the Stadium stands in (docs/handoff/stadium2.md): its own outside (two open concourses, a glazed club level, folded
// cladding with the name in letters, four gates, four ramp towers, the floodlight masts' footings), an apron with stalls
// and the broadcast compound, a ring road, car parks full of cars, four avenues, a boulevard and a city on a street grid,
// hills behind it and the FSF LIVE blimp. Deco only. Two groups: `low` ends under the bowl's rim, so nobody under the rim
// inside the bowl can see any of it, and it is drawn only for a camera that is outside or over the rim (`beforeView`);
// `high` (towers, hills, blimp) shows over the rim from the arena floor.
import * as THREE from "three";
import type { EnvCtx, Surround } from "../surround.ts";
import { DAY_GLSL, DAY_ON_GLSL, DAY_U } from "../day/relight.ts";
import { GLOW, glsl } from "../glow.ts";
import { noiseTexture } from "../noise.ts";
import { as, ENV_GLSL, envL, envUniforms } from "./envTex.ts";
import { ground, wall, type Ground } from "./facadeTex.ts";
import {
  airUniforms,
  Builder,
  envGroup,
  envMaterial,
  FOG_GLSL,
  FONTS,
  HASH_GLSL,
  labels,
  lin,
  mul,
  rng,
  sparks,
  type Air,
  type Label,
  type Lamp,
  type Spark,
  type V3,
} from "./kit.ts";
import { carMesh, type Car } from "./plaza.ts";
import { cards, guest, ranges, treeCard } from "./ranges.ts";
import { LOW, raise, TALL } from "./towers.ts";
import { traffic, type Stream } from "./traffic.ts";

/** The bowl's rim (stadium.ts RIM): what ends below it is hidden from inside. */
const RIM = { r: 152.3, y: 51 };
/** The street grid's pitch; the boulevard is its third line, the avenues its middle ones. */
const P = 352 / 3;
const BOUL = 352;
const RING = { r0: 187, r1: 204.5 };
/** Car parks: bays 2.7 x 5.2 m either side of a 6.6 m aisle, 22 to a row, then a cross aisle with the lamp masts. */
const PARK = { r: 216, out: 336, in: 24, u0: 26, mx: 68, mz: 17, bay: 2.7, n: 22 };
/** The broadcast compound, in the car park beside the west gate: x0, z0, x1, z1. */
const TV = [-318, -78, -222, -26] as const;
const MASTS = [30, 90, 150, 210, 270, 330];
const RAD = Math.PI / 180;

const at = (a: number, r: number, y: number): V3 => [Math.sin(a) * r, y, Math.cos(a) * r];

function hu(x: number): number {
  x >>>= 0;
  x ^= x >>> 16;
  x = Math.imul(x, 0x7feb352d) >>> 0;
  x ^= x >>> 15;
  x = Math.imul(x, 0x846ca68b) >>> 0;
  x ^= x >>> 16;
  return x >>> 0;
}
const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const inTv = (x: number, z: number, m = 0) => x > TV[0] - m && x < TV[2] + m && z > TV[1] - m && z < TV[3] + m;

/** Every taken bay (the ground's shader darkens the tarmac under the same ones). */
function parked(R: () => number, share: number): Car[] {
  const out: Car[] = [];
  for (let q = 0; q < 4; q++)
    for (let ix = 0; ix < 5; ix++)
      for (let iz = 0; iz < 19; iz++)
        for (let k = 0; k < PARK.n; k++)
          for (let side = 0; side < 2; side++) {
            const ax = PARK.u0 + ix * PARK.mx + (k + 0.5) * PARK.bay,
              az = PARK.u0 + iz * PARK.mz + (side ? PARK.mz - 2.6 : 2.6);
            const x = q & 1 ? ax : -ax,
              z = q & 2 ? az : -az;
            const r = Math.hypot(x, z);
            if (r < PARK.r + 3 || Math.max(ax, az) > PARK.out - 3 || inTv(x, z, 3)) continue;
            const s = hu(q * 65536 + iz * 1024 + (ix * PARK.n + k) * 2 + side);
            const full = 0.95 - 0.45 * smooth(270, 440, r);
            if (s / 4294967296 >= full) continue;
            if (share < 1 && R() > share) continue;
            const nose = R() < 0.7 ? 1 : -1;
            const zz = z + (R() - 0.5) * 0.5;
            out.push({
              p0: [x + (R() - 0.5) * 0.25, 0, zz],
              p1: [x + (R() - 0.5) * 0.06, 0, zz + nose],
              speed: 0,
              phase: 0,
              col: PAINT[Math.floor(R() * PAINT.length)],
              van: R() < 0.16,
            });
          }
  return out;
}
const PAINT = [
  "#d8d8d4",
  "#c4c6c8",
  "#8c9096",
  "#55595f",
  "#1a1c20",
  "#16181c",
  "#1e3a78",
  "#3a6ab0",
  "#9a1e18",
  "#c03a1a",
  "#2c5a3c",
  "#c8a040",
  "#8a7a62",
  "#e0a018",
].map(lin);

/** The ground out to the hills: apron, ring road, verges, avenues, car parks, boulevard, the city's streets and yards. */
function groundMesh(a: Air, lite: boolean): THREE.Mesh {
  const pos: number[] = [];
  const N = 64,
    radii = [153, 215, 360, 1050];
  for (let j = 0; j < 3; j++)
    for (let i = 0; i < N; i++) {
      const a0 = (i / N) * Math.PI * 2,
        a1 = ((i + 1) / N) * Math.PI * 2;
      const A = at(a0, radii[j], 0),
        B = at(a1, radii[j], 0),
        C = at(a1, radii[j + 1], 0),
        D = at(a0, radii[j + 1], 0);
      pos.push(...A, ...D, ...C, ...A, ...C, ...B);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.computeBoundingSphere();
  return new THREE.Mesh(
    g,
    new THREE.ShaderMaterial({
      defines: lite ? { LITE: "" } : {},
      uniforms: { ...airUniforms(a), ...envUniforms(), ...DAY_U, tNoise: { value: noiseTexture() } },
      vertexShader: /* glsl */ `
        varying vec3 vW;
        void main() { vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
      fragmentShader: /* glsl */ `
        ${FOG_GLSL}
        uniform sampler2D tNoise;
        varying vec3 vW;
        ${HASH_GLSL}
        ${ENV_GLSL}
        ${DAY_GLSL}
        const float P = ${P.toFixed(4)};
        uint hu(uint x) { x ^= x >> 16u; x *= 0x7feb352du; x ^= x >> 15u; x *= 0x846ca68bu; x ^= x >> 16u; return x; }
        float line(float d, float w, float aa) { return clamp((w - d) / aa + 0.5, 0.0, 1.0) * min(1.0, 2.0 * w / aa + 0.1); }
        float dash(float x, float len, float duty, float aa) { return mix(step(fract(x / len), duty), duty, smoothstep(0.3, 0.8, aa / len)); }
        // a carriageway: worn tarmac, a line along each edge, dashes between lanes, yellow down the middle
        vec3 road(vec3 c, float lat, float hw, float lane, float along, float open, float aa, float wear) {
          float al = abs(lat);
          c *= 1.0 - 0.18 * (1.0 - smoothstep(0.2, 1.0, abs(abs(al - lane * 0.5) - 0.9)));
          float w = max(line(abs(al - hw + 0.5), 0.09, aa), line(abs(al - lane), 0.08, aa) * dash(along, 9.0, 0.36, aa)) * open;
          c = mix(c, vec3(0.55), w * wear);
          return mix(c, vec3(0.6, 0.38, 0.05), line(abs(al - 0.2), 0.08, aa) * open * wear);
        }
        void main() {
          vec2 w = vW.xz, q = abs(w);
          float r = length(w), mx = max(q.x, q.y), mn = min(q.x, q.y);
          vec4 n0 = texture2D(tNoise, w / 71.0), n1 = texture2D(tNoise, w / 9.7 + 0.31), n2_ = texture2D(tNoise, w / 263.0 + 0.7);
          float aa = max(length(fwidth(w)), 1e-3);
          vec3 gRoad = envTex(${envL("asphalt")}.0, w), gPave = envTex(${envL("paving")}.0, w), gLawn = envTex(${envL("grass")}.0, w);
          float an = atan(w.x, w.y) * 0.15915494 + 0.5;
          vec3 tar = vec3(0.062, 0.063, 0.068) * (0.78 + 0.4 * n1.r) * (0.75 + 0.5 * n0.g) * gRoad;
          vec3 pave = vec3(0.2, 0.192, 0.18) * (0.8 + 0.35 * n1.r) * (0.85 + 0.3 * n0.g) * gPave;
          vec3 lawn = vec3(0.05, 0.085, 0.022) * (0.7 + 0.5 * n1.g) * (0.7 + 0.6 * n0.r) * gLawn;
          vec3 kerb = vec3(0.32, 0.31, 0.3) * (0.8 + 0.3 * n1.g);
          float wear = 0.45 + 0.5 * smoothstep(0.25, 0.7, n1.b);
          vec3 col = tar;
          float lamps = 0.0, cool = 0.0;
          bool ave = mn < 13.0 && r > ${RING.r1.toFixed(1)};
          if (r < 186.0) {
            // the apron: courses of slabs round the stadium, an orange walk to each gate, bays marked for the queues
            float course = floor((r - 153.0) / 5.5);
            col = pave * (0.82 + 0.26 * mod(course, 2.0));
            float jr = abs(fract((r - 153.0) / 5.5) - 0.5) * 5.5, ja = abs(fract(an * 192.0) - 0.5) * r * 0.0327;
            col *= 1.0 - 0.4 * max(line(2.75 - jr, 0.05, aa), line(ja, 0.04, aa));
            col = mix(col, vec3(0.62, 0.17, 0.02) * (0.7 + 0.4 * n1.r), line(abs(mn - 9.0), 0.8, aa) * wear);
            col = mix(col, vec3(0.5), line(abs(mn - 3.0), 0.09, aa) * step(168.0, r) * wear);
          } else if (r < ${RING.r1.toFixed(1)} && r > ${RING.r0.toFixed(1)}) {
            float lat = r - ${((RING.r0 + RING.r1) / 2).toFixed(2)};
            float cross_ = step(mn, 11.0);
            col = road(tar, lat, ${((RING.r1 - RING.r0) / 2).toFixed(2)}, 4.4, an * 1230.0, 1.0 - step(mn, 15.0), aa, wear);
            col = mix(col, vec3(0.58), cross_ * mix(step(fract(mn / 1.4 + 0.25), 0.5), 0.5, smoothstep(0.3, 0.8, aa / 1.4)) * wear * step(abs(lat), 7.8));
          } else if (r < 205.3) col = kerb;
          else if (ave && mx < ${(BOUL - 10).toFixed(1)}) {
            col = mn < 1.7 ? (mn > 1.4 ? kerb : lawn) : road(tar, mn - 1.7, 11.3, 5.6, mx, step(212.0, r) * step(mx, 334.0), aa, wear);
          } else if (mn < 13.4 && mx < ${(BOUL - 10).toFixed(1)}) col = kerb;
          else if (mn < 19.0 && mx < ${(BOUL - 10).toFixed(1)}) col = pave;
          else if (r < 214.0) col = mix(pave, lawn, smoothstep(206.8, 207.0, r));
          else if (w.x > ${TV[0].toFixed(1)} && w.x < ${TV[2].toFixed(1)} && w.y > ${TV[1].toFixed(1)} && w.y < ${TV[3].toFixed(1)}) {
            col = tar * 1.5;
            col = mix(col, vec3(0.6, 0.4, 0.04), 0.7 * line(min(min(w.x - ${TV[0].toFixed(1)}, ${TV[2].toFixed(1)} - w.x), min(w.y - ${TV[1].toFixed(1)}, ${TV[3].toFixed(1)} - w.y)) - 1.0, 0.1, aa));
          } else if (mx < ${PARK.out.toFixed(1)}) {
            if (mn < ${PARK.in.toFixed(1)}) col = lawn;
            else {
              vec2 c = q - ${PARK.u0.toFixed(1)};
              vec2 id = floor(c / vec2(${PARK.mx.toFixed(1)}, ${PARK.mz.toFixed(1)}));
              vec2 f = c - id * vec2(${PARK.mx.toFixed(1)}, ${PARK.mz.toFixed(1)});
              float k = floor(f.x / ${PARK.bay.toFixed(1)});
              bool row = f.x < ${(PARK.bay * PARK.n).toFixed(1)};
              float side = step(8.5, f.y), dz = min(f.y, ${PARK.mz.toFixed(1)} - f.y);
              col = tar * 1.35;
              if (row && dz < 5.2 && r > ${(PARK.r + 1).toFixed(1)}) {
                float bx = f.x - (k + 0.5) * ${PARK.bay.toFixed(1)};
                col = mix(col, vec3(0.5), max(line(${(PARK.bay / 2).toFixed(2)} - abs(bx), 0.06, aa), line(dz, 0.07, aa)) * wear);
                uint qd = (w.x > 0.0 ? 1u : 0u) + (w.y > 0.0 ? 2u : 0u);
                float s = float(hu(qd * 65536u + uint(max(id.y, 0.0)) * 1024u + uint(max(id.x, 0.0) * ${PARK.n}.0 + k) * 2u + uint(side))) / 4294967296.0;
                float full = 0.95 - 0.45 * smoothstep(270.0, 440.0, r);
                vec2 d = max(abs(vec2(bx, dz - 2.6)) - vec2(0.7, 1.95), 0.0);
                if (s < full) col *= 1.0 - 0.75 * smoothstep(0.65, 0.0, length(d));
                else col *= 1.0 - 0.35 * smoothstep(0.55, 0.85, n1.a);
              } else if (!row && abs(f.x - ${((PARK.mx + PARK.bay * PARK.n) / 2).toFixed(2)}) < 1.4 && dz < 5.2) col = dz < 5.0 && abs(f.x - ${((PARK.mx + PARK.bay * PARK.n) / 2).toFixed(2)}) < 1.2 ? lawn : kerb;
              else {
                // arrows down the aisles
                float ay = abs(f.y - 8.5), ax = mod(f.x, 19.8) - 9.9;
                float arrow = max(line(ay, 0.08, aa) * step(abs(ax), 1.4), step(abs(ax - 1.4 + ay * 1.1), 0.3) * step(ay, 0.7));
                col = mix(col, vec3(0.5), arrow * wear * (row ? 1.0 : 0.0) * (1.0 - smoothstep(0.3, 0.8, aa)));
              }
              vec2 m = vec2(f.x - ${((PARK.mx + PARK.bay * PARK.n) / 2).toFixed(2)}, mod(c.y, 34.0) - 8.5);
              m.x -= ${PARK.mx.toFixed(1)} * floor(m.x / ${PARK.mx.toFixed(1)} + 0.5); m.y -= 34.0 * floor(m.y / 34.0 + 0.5);
              cool = 1.0 / (1.0 + dot(m, m) / 170.0);
            }
          } else if (mx < 340.0) col = lawn;
          else if (mx < 342.0) col = pave;
          else {
            // the boulevard and the city's grid
            vec2 cl = P * floor(q / P + 0.5), l = q - cl;
            vec2 hw = mix(mix(vec2(6.5), vec2(10.0), step(abs(cl - ${BOUL.toFixed(1)}), vec2(1.0))), vec2(13.0), step(cl, vec2(1.0)));
            vec2 e = abs(l) - hw;
            bool onX = e.x < 0.0, onZ = e.y < 0.0;
            float d = min(e.x, e.y);
            if (onX || onZ) {
              col = tar;
              if (!(onX && onZ)) {
                float open = step(7.0, onX ? e.y : e.x);
                col = road(tar, onX ? l.x : l.y, onX ? hw.x : hw.y, (onX ? hw.x : hw.y) * 0.5, onX ? q.y : q.x, open, aa, wear);
                float dj = onX ? e.y : e.x, across = onX ? l.x : l.y;
                col = mix(col, vec3(0.55), step(1.5, dj) * step(dj, 5.0) * mix(step(fract(across / 1.3), 0.5), 0.5, smoothstep(0.3, 0.8, aa / 1.3)) * wear);
              }
            } else if (d < 0.5) col = kerb;
            else if (d < 5.0) col = pave;
            else {
              // yards, gardens, lots
              vec2 b = floor(w / (P * 0.25));
              float h = h21(b + 3.0);
              col = h < 0.36 ? lawn : h < 0.7 ? tar * 1.4 : pave * 0.8;
            }
            float al = mod((onX || e.x < e.y ? q.y : q.x) + 9.0, 39.11) - 19.5;
            lamps = 1.0 / (1.0 + (al * al + max(d + 1.0, 0.0) * max(d + 1.0, 0.0) * 4.0) / 60.0);
            // past the last streets: fields
            vec3 field = mix(lawn * 1.1, vec3(0.16, 0.13, 0.07) * gLawn, smoothstep(0.4, 0.6, n2_.r));
            col = mix(col, field, smoothstep(800.0, 840.0, r));
            lamps *= 1.0 - smoothstep(780.0, 830.0, r);
          }
          if (r > 180.0 && r < 225.0) {
            vec2 d = vec2((fract(an * 48.0) - 0.5) * r * 0.1309, r - 206.4);
            lamps = 1.0 / (1.0 + dot(d, d) / 80.0);
          }
          if (mn < 24.0 && mx < 345.0 && r > 210.0) {
            vec2 d = vec2(mod(mx, 34.0) - 17.0, mn - 15.0);
            lamps = 1.0 / (1.0 + dot(d, d) / 90.0);
          }
          // the stadium's own shade by day: the drum between here and the sun
          vec2 sd = dyDir.xz / max(dyDir.y, 0.05);
          float A = dot(sd, sd) + 1e-5, B = dot(w, sd), C = r * r - 157.0 * 157.0, D = B * B - A * C;
          float sun = 1.0;
          if (D > 0.0 && B < 0.0) sun = 1.0 - smoothstep(0.0, 0.12, D / (B * B)) * smoothstep(53.0, 47.0, (-B - sqrt(D)) / A);
          vec3 light = mix(dySky + dyKey.rgb * max(dyDir.y, 0.0) * sun, vec3(0.58, 0.64, 0.84), dyKey.w);
          light += dyLamp.x * (vec3(7.5, 5.0, 2.7) * lamps + vec3(6.5, 7.0, 8.0) * cool + vec3(3.0, 2.0, 1.1) / (1.0 + pow(max(r - 156.0, 0.0) / 13.0, 2.0)));
          col *= light;
          // damp tarmac gives a little of the sky back at a slant
          vec3 v = normalize(vW - cameraPosition);
          float fr = pow(1.0 - max(-v.y, 0.0), 5.0);
          col += hazeCol * fr * 0.18 * smoothstep(0.35, 0.7, n0.g);
          gl_FragColor = vec4(air(col, length(vW - cameraPosition)), 1.0);
        }`,
    }),
  );
}

/** Lettering for a label: a line of text on a panel, or on nothing. */
const text =
  (t: string, fg: string, bg: string | null = null, bar: string | null = null) =>
  (g: CanvasRenderingContext2D, w: number, h: number) => {
    if (bg) {
      g.fillStyle = bg;
      g.fillRect(0, 0, w, h);
    }
    if (bar) {
      g.fillStyle = bar;
      g.fillRect(0, h * 0.9, w, h * 0.1);
    }
    g.fillStyle = fg;
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.font = `900 ${h * (bg ? 0.78 : 1.02)}px ${FONTS.display}`;
    g.fillText(t, w / 2, h * (bar ? 0.49 : 0.54), w * 0.92);
  };

const GATES = ["NOVA COLA GATE", "HYPERGRIP GATE", "ZAPRA GATE", "CRASHCOVE GATE"];
const NAVY = as("clad", lin("#1c2c56")),
  WHITE = as("clad", lin("#eceef2")),
  GREY = as("clad", lin("#8e949e")),
  ORANGE = as("clad", lin("#ff8a2a")),
  CONC = as("concrete", lin("#aeb0b2")),
  DARK = as("concrete", lin("#5e6064")),
  STEEL = as("steel", lin("#4a4f58")),
  GALV = as("galv", lin("#9aa0a8"));
const WARM: V3 = [2.5, 1.55, 0.75],
  COOL: V3 = [1.9, 2.1, 2.5];

/** The stadium from the street. */
function shell(b: Builder, lamps: Lamp[], signs: Label[], lights: Spark[], lite: boolean): void {
  const N = 64,
    DA = (Math.PI * 2) / N;
  /** A wall along the curve, seen from outside. */
  const face = (a0: number, a1: number, r: number, y0: number, y1: number, col: V3, o: object = {}) => {
    const am = (a0 + a1) / 2;
    b.quad(at(a0, r, y0), at(a1, r, y0), at(a1, r, y1), at(a0, r, y1), col, [Math.sin(am), 0, Math.cos(am)], {
      sub: 20,
      ...o,
    });
  };
  const flat = (a0: number, a1: number, r0: number, r1: number, y: number, col: V3, up = 1, o: object = {}) =>
    b.quad(at(a0, r0, y), at(a1, r0, y), at(a1, r1, y), at(a0, r1, y), col, [0, up, 0], { sub: 20, ...o });
  const nearMast = (a: number, m: number) => MASTS.some((d) => Math.abs(((a / RAD - d + 540) % 360) - 180) < m);
  // (lamps first: the builder lights a face as it is made)
  for (let i = 0; i < N; i++) {
    const a = i * DA;
    for (const y of [12, 18.6]) lamps.push({ p: at(a, 156, y), col: mul(WARM, 1.7), r: 4.5 });
    if (i % 2) lamps.push({ p: at(a, 161, 1), col: mul(WARM, 2.6), r: 9 });
    if (i % 4 === 2) lamps.push({ p: at(a, 164, 27), col: mul(COOL, 2.4), r: 13 });
  }
  const FOOT: Ground[] = ["arcade", "service", "lobby", "arcade"];
  for (let i = 0; i < N; i++) {
    const am = i * DA,
      a0 = am - DA / 2,
      a1 = am + DA / 2;
    const gate = i % 16 === 0;
    face(a0, a1, 154.4, 0, 6.2, [0.9, 0.9, 0.88], { fac: [ground(gate ? "lobby" : FOOT[i % 4]), 40 + i] });
    // slabs with their fascias
    for (const [y, r1, col] of [
      [6.2, 158.2, NAVY],
      [13, 158.2, CONC],
      [19.6, 158.2, CONC],
      [27, 158.4, NAVY],
    ] as [number, number, V3][]) {
      face(a0, a1, r1, y, y + 1.1, col);
      flat(a0, a1, 153.4, r1, y, DARK, -1);
      flat(a0, a1, 153.4, r1, y + 1.1, CONC);
    }
    // two open concourses: a lit back wall with doors in it, a glazed rail, columns
    for (const y of [7.3, 14.1]) {
      face(a0, a1, 153.8, y, y + 5.6, mul(CONC, 0.85) as V3);
      const dw = DA * 0.12;
      for (const f of [-0.25, 0.25]) face(am + f * DA - dw, am + f * DA + dw, 153.9, y, y + 2.9, lin("#2a2420"));
      face(a0, a1, 158.1, y, y + 1.15, as("none", [0.09, 0.13, 0.16]));
      face(a0, a1, 158.15, y + 1.15, y + 1.24, GALV, { sub: 40 });
      flat(a0 + DA * 0.1, a1 - DA * 0.1, 155.2, 155.7, y + 5.5, mul(WARM, GLOW.lens), -1, { emit: true });
      b.box(...at(a0, 157.6, y), 0.6, 5.7, 0.6, a0, CONC, { faces: "xXZ", sub: 40 });
    }
    // the club level behind its glass
    face(a0, a1, 157.4, 20.7, 27, [0.85, 0.9, 0.95], { fac: [wall("curtain"), 90 + (i >> 2)] });
    // folded cladding: leaves that stand out at one edge, white running to navy round the bowl, orange blades between
    const n = lite ? 3 : 5;
    for (let k = 0; k < n; k++) {
      const c0 = a0 + (DA * k) / n,
        c1 = a0 + (DA * (k + 1)) / n;
      const u = i * n + k;
      const wave = Math.sin(((c0 + c1) / 2) * 4 + 0.6);
      const top = 47.6 + 1.6 * wave,
        low = 28.1;
      const cut = low + (top - low) * (0.42 + 0.3 * wave);
      const m = (c0 + c1) / 2,
        want: V3 = [Math.sin(m), 0, Math.cos(m)];
      const leaf = (y0: number, y1: number, col: V3) =>
        b.quad(at(c0, 156.6, y0), at(c1, 158.4, y0), at(c1, 158.4, y1), at(c0, 156.6, y1), col, want, { sub: 12 });
      const blade = u % 40 === 7 || u % 40 === 9;
      leaf(low, cut, blade ? ORANGE : NAVY);
      leaf(cut, top, blade ? ORANGE : u % 7 === 3 ? GREY : WHITE);
      b.quad(at(c1, 156.6, low), at(c1, 158.4, low), at(c1, 158.4, top), at(c1, 156.6, top), GREY, at(m + 1.57, 1, 0), {
        sub: 40,
      });
    }
    // a line of light under the cladding, the rim's tube and its ties
    face(a0, a1, 158.5, 27.55, 27.8, [3.2 * GLOW.sign, 1.05 * GLOW.sign, 0.2 * GLOW.sign], { emit: true });
    b.bar(at(a0, 158.6, 49.9), at(a1, 158.6, 49.9), 0.32, GALV);
    b.bar(at(a0, 158.6, 49.9), at(a0, 153, 50.4), 0.14, GALV);
    b.bar(at(a0, 158.6, 49.9), at(a0, 156.8, 45), 0.14, GALV);
    // raking piers from the apron up to the club level
    if (!nearMast(a0, 3.4) && i % 16 > 1 && Math.abs((i % 16) - 8) > 1.6) {
      const t: V3 = [Math.cos(a0) * 0.55, 0, -Math.sin(a0) * 0.55];
      const q = (r: number, y: number, s: number): V3 => {
        const p = at(a0, r, y);
        return [p[0] + t[0] * s, y, p[2] + t[2] * s];
      };
      for (const s of [-1, 1])
        b.quad(q(158.2, 0, s), q(166, 0, s), q(159.6, 27, s), q(158.2, 27, s), CONC, [t[0] * s, 0, t[2] * s]);
      b.quad(q(166, 0, -1), q(166, 0, 1), q(159.6, 27, 1), q(159.6, 27, -1), CONC, [Math.sin(a0), 0.2, Math.cos(a0)]);
    }
  }
  // the name, a letter at a time round the curve over each gate
  const NAME = "FULL SEND STADIUM";
  for (let g = 0; g < 4; g++) {
    const ga = (g * Math.PI) / 2;
    [...NAME].forEach((ch, k) => {
      if (ch === " ") return;
      const a = ga - ((k - (NAME.length - 1) / 2) * -4.5) / 159;
      const p = at(a, 159.1, 36);
      signs.push({
        p,
        yaw: a / RAD,
        w: 4.6,
        h: 7.4,
        px: 18,
        lit: [0.25, 0.25, 0.25],
        emit: 1.5 * GLOW.sign,
        draw: text(ch, k < 9 ? "#ff6a1e" : "#f6f4ee"),
      });
    });
    gateHouse(b, ga, g, lamps, signs);
  }
  // the video screens' backs over the north and south gates (stadium.ts): the show's name
  for (const a of [0, Math.PI]) {
    b.box(...at(a, 157.6, 56.5), 38, 15, 0.5, a, NAVY, { sub: 20 });
    b.box(...at(a, 157.95, 57.2), 36.6, 0.5, 0.2, a, mul([1, 0.33, 0.06], 1.6 * GLOW.sign), { emit: true, faces: "Z" });
    signs.push({
      p: at(a, 157.9, 58.6),
      yaw: a / RAD,
      w: 35,
      h: 11,
      px: 14,
      lit: [0.3, 0.3, 0.3],
      emit: 1.5 * GLOW.sign,
      draw: text("FSF LIVE", "#f6f4ee"),
    });
  }
  for (let g = 0; g < 4; g++) rampTower(b, (g + 0.5) * (Math.PI / 2), lamps);
  // the floodlight masts' footings (the masts: stadium.ts): a plinth, a base plate, a cabinet, a fence round it
  for (const d of MASTS) {
    const a = d * RAD;
    b.box(...at(a, 162.4, 0), 9.4, 2.4, 9.2, a, CONC);
    b.box(...at(a, 162.4, 2.4), 7.6, 0.25, 7.6, a, STEEL);
    const [x, , z] = at(a + 6.4 / 165, 165.5, 0);
    b.box(x, 0, z, 1.4, 2.2, 3.2, a, GREY);
    for (let k = 0; k < 6; k++) {
      const c = at(a + ((k - 2.5) * 2.4) / 168.5, 168.5, 0);
      b.bar(c, [c[0], 2, c[2]], 0.05, GALV);
    }
    b.bar(at(a - 6 / 168.5, 168.5, 2), at(a + 6 / 168.5, 168.5, 2), 0.05, GALV);
    lights.push({ p0: at(a, 164, 3), col: [1.8, 1.4, 0.9], size: 0.7 });
  }
}

/** A gate: two pylons and a beam across them with the gate's name, a glazed hall, a canopy over the turnstiles. */
function gateHouse(b: Builder, a: number, g: number, lamps: Lamp[], signs: Label[]): void {
  const c = Math.cos(a),
    s = Math.sin(a);
  /** t along the wall, r out from the middle. */
  const p = (t: number, r: number, y = 0): V3 => [s * r + c * t, y, c * r - s * t];
  for (const t of [-13, 0, 13]) lamps.push({ p: p(t, 171, 4.6), col: mul(WARM, 3.2), r: 6 });
  for (const t of [-18.5, 18.5]) lamps.push({ p: p(t, 172, 1), col: mul(COOL, 3), r: 12 });
  b.box(...p(0, 161.5), 32, 21, 7, a, [0.85, 0.9, 0.95], { fac: [wall("curtain"), 7 + g], faces: "xXZ" });
  b.box(...p(0, 161.5, 21), 32.4, 0.6, 7.6, a, CONC);
  for (const e of [-1, 1]) {
    b.box(...p(e * 18.5, 163), 5, 33, 7, a, NAVY);
    b.box(...p(e * 18.5, 166.6, 1.5), 1, 30, 0.3, a, mul([1, 0.33, 0.06], 1.6 * GLOW.sign), {
      emit: true,
      faces: "xXZ",
    });
  }
  b.box(...p(0, 164), 0.1, 0.1, 0.1, a, STEEL);
  b.box(...p(0, 164.4, 23.5), 32, 7, 4.4, a, ORANGE);
  signs.push({
    p: p(0, 166.6, 24.2),
    yaw: a / RAD,
    w: 30,
    h: 5.6,
    px: 20,
    lit: [0.3, 0.3, 0.3],
    emit: 1.4 * GLOW.sign,
    draw: text(GATES[g], "#f6f4ee", null),
  });
  // canopy, its columns, the turnstiles, the barriers that sort the queue, two ticket kiosks
  b.box(...p(0, 171, 5.6), 38, 0.7, 12, a, WHITE, { faces: "xXzZYy" });
  for (const t of [-13, -4.5, 4.5, 13]) {
    b.box(...p(t, 176), 0.5, 5.6, 0.5, a, STEEL, { faces: "xXzZ" });
    b.box(...p(t, 171, 5.5), 3, 0.1, 0.7, a, mul(COOL, GLOW.lens), { emit: true, faces: "y" });
  }
  for (let k = 0; k < 15; k++) b.box(...p((k - 7) * 1.7, 169.4), 0.35, 1.1, 1.8, a, k % 3 ? GALV : ORANGE);
  for (let k = 0; k < 8; k++) {
    const t = (k - 3.5) * 3.4;
    b.bar(p(t, 171.5, 1), p(t, 180, 1), 0.05, GALV);
    for (const r of [171.5, 175.7, 180]) b.bar(p(t, r, 0), p(t, r, 1), 0.05, GALV);
  }
  for (const e of [-1, 1]) {
    b.box(...p(e * 25, 175), 6, 3.4, 3.4, a, NAVY);
    b.box(...p(e * 25, 175, 3.4), 7, 0.3, 4.6, a, WHITE);
    signs.push({
      p: p(e * 25, 176.75, 1.3),
      yaw: a / RAD,
      w: 5,
      h: 1.5,
      px: 24,
      lit: [0.3, 0.3, 0.3],
      emit: GLOW.sign,
      draw: text("TICKETS", "#14181f", "#ffcc33"),
    });
  }
}

/** A tower of ramps: a helix of deck and parapet round a core, bridges across to the concourses. */
function rampTower(b: Builder, a: number, lamps: Lamp[]): void {
  const [cx, , cz] = at(a, 171.5, 0);
  const seg = 24,
    TURN = 6.7,
    turns = 3,
    r0 = 5.2,
    r1 = 11;
  const p = (k: number, r: number, y: number): V3 => {
    const t = (k / seg) * Math.PI * 2 + a;
    return [cx + Math.sin(t) * r, y, cz + Math.cos(t) * r];
  };
  for (let t = 0; t < turns; t++)
    for (const k of [0, 8, 16]) lamps.push({ p: p(k, 8, t * TURN + 5.4), col: WARM, r: 5 });
  b.lathe(
    cx,
    cz,
    [
      [2.6, 0],
      [2.6, 25],
    ],
    12,
    DARK,
  );
  for (let k = 0; k < seg * turns; k++) {
    const y0 = (k / seg) * TURN + 0.5,
      y1 = ((k + 1) / seg) * TURN + 0.5;
    const out = p(k + 0.5, 1, 0);
    const want: V3 = [out[0] - cx, 0, out[2] - cz];
    b.quad(p(k, r0, y0), p(k + 1, r0, y1), p(k + 1, r1, y1), p(k, r1, y0), CONC, [0, 1, 0], { sub: 40 });
    b.quad(p(k, r0, y0 - 0.5), p(k + 1, r0, y1 - 0.5), p(k + 1, r1, y1 - 0.5), p(k, r1, y0 - 0.5), DARK, [0, -1, 0], {
      sub: 40,
    });
    b.quad(p(k, r1, y0 - 0.6), p(k + 1, r1, y1 - 0.6), p(k + 1, r1, y1 + 1.1), p(k, r1, y0 + 1.1), CONC, want, {
      sub: 40,
      tex: "concrete",
    });
    b.quad(
      p(k, r1 - 0.05, y0),
      p(k + 1, r1 - 0.05, y1),
      p(k + 1, r1 - 0.05, y1 + 1.1),
      p(k, r1 - 0.05, y0 + 1.1),
      CONC,
      [-want[0], 0, -want[2]],
      { sub: 40 },
    );
    if (k % 6 === 0) b.bar(p(k, r1 - 0.7, 0), p(k, r1 - 0.7, y0), 0.3, CONC);
  }
  for (const y of [6.2, 13, 19.6]) {
    const q = at(a, 160, y);
    b.box(q[0], y + 0.3, q[2], 5, 0.8, 5, a, CONC, { faces: "xXYy" });
  }
  b.lathe(
    cx,
    cz,
    [
      [12, 23.4],
      [12, 23.9],
      [3, 26.2],
      [0.2, 26.6],
    ],
    24,
    WHITE,
  );
}

/** Between the stadium and the ring road: stalls, buses, bollards; the broadcast compound and its trucks. */
function apron(b: Builder, R: () => number, lamps: Lamp[], signs: Label[], lights: Spark[], lite: boolean): void {
  const TENT = ["#ff8a2a", "#f2efe8", "#4a7ac8", "#e8c030", "#d84a38"].map((c) => as("none", lin(c)));
  for (let i = 0; i < 40; i++) {
    const a = ((i + 0.5) / 40) * Math.PI * 2;
    const off = Math.abs(((a / RAD + 45) % 90) - 45);
    // (clear of the gates, the ramps and the masts)
    if (off < 13 || off > 39 || MASTS.some((d) => Math.abs(d - a / RAD) < 4)) continue;
    const [x, , z] = at(a, 175 + (i % 2) * 3.4, 0);
    const w = 5.5,
      col = TENT[i % TENT.length],
      c = Math.cos(a),
      s = Math.sin(a);
    const q = (u: number, v: number, y: number): V3 => [
      x + (c * u + s * v) * w * 0.5,
      y,
      z + (-s * u + c * v) * w * 0.5,
    ];
    for (const [u, v] of [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ])
      b.bar(q(u, v, 0), q(u, v, 2.6), 0.06, GALV);
    lamps.push({ p: [x, 2.3, z], col: WARM, r: 3 });
    for (const [u0, v0, u1, v1] of [
      [-1, -1, 1, -1],
      [1, -1, 1, 1],
      [1, 1, -1, 1],
      [-1, 1, -1, -1],
    ]) {
      const n: V3 = [c * (u0 + u1) + s * (v0 + v1), 1, -s * (u0 + u1) + c * (v0 + v1)];
      b.quad(q(u0, v0, 2.6), q(u1, v1, 2.6), q(0, 0, 4.3), q(0, 0, 4.3), col, n, { sub: 40 });
      b.quad(q(u0, v0, 2.2), q(u1, v1, 2.2), q(u1, v1, 2.6), q(u0, v0, 2.6), mul(col, 0.85) as V3, [n[0], 0, n[2]], {
        sub: 40,
      });
    }
    b.box(x, 0, z, 3.6, 1.05, 1.2, a, as("timber", lin("#8a6844")));
  }
  // coaches drawn up along the apron by the south gate
  for (let k = 0; k < 9; k++) {
    const a = Math.PI + (k < 5 ? 0.17 + k * 0.034 : -0.17 - (k - 5) * 0.034) * 1.05;
    const [x, , z] = at(a, 171, 0);
    const col = [NAVY, WHITE, ORANGE, GREY][k % 4];
    const paint = as("none", [col[0], col[1], col[2]] as V3);
    b.box(x, 0.45, z, 2.5, 1.3, 11.6, a, paint);
    b.box(x, 1.75, z, 2.46, 1.05, 11.5, a, as("none", [0.03, 0.036, 0.045]), { faces: "xXzZ" });
    b.box(x, 2.8, z, 2.5, 0.5, 11.6, a, paint);
    b.box(x, 0, z, 2.3, 0.45, 9.4, a, as("none", [0.02, 0.02, 0.02]), { faces: "xXzZ" });
  }
  // ── FSF LIVE ──
  const [x0, z0, x1, z1] = TV;
  const cx = (x0 + x1) / 2;
  for (const [x, z] of [
    [x0 + 16, z0 + 26],
    [cx, z0 + 26],
    [x1 - 16, z0 + 26],
  ])
    lamps.push({ p: [x, 10, z], col: mul(COOL, 5), r: 9 });
  for (let k = 0; k < 5; k++) {
    const x = x0 + 13 + k * 17.5,
      z = z0 + 15 + (k % 2) * 3;
    const body = k === 2 ? ORANGE : k % 2 ? NAVY : WHITE;
    b.box(x, 1, z, 3.1, 3.1, 14, 0, body);
    b.box(x, 0.3, z, 2.6, 0.7, 12, 0, as("none", [0.02, 0.02, 0.022]), { faces: "xXzZ" });
    b.box(x, 0.5, z + 9.3, 2.6, 2.7, 2.6, 0, as("none", [0.2, 0.05, 0.02]));
    b.box(x, 1.8, z + 10.62, 2.3, 1, 0.06, 0, as("none", [0.03, 0.036, 0.045]), { faces: "Z" });
    // the side that slides out over the racks, its steps, the cables off to the bowl
    b.box(x + 2.1, 1.3, z - 1, 1.3, 2.5, 8, 0, mul(body, 0.9) as V3);
    b.box(x + 3.2, 0, z - 1, 1, 0.8, 1.6, 0, STEEL);
    b.bar([x, 0.1, z - 7], [x + 4, 0.1, z0 + 2], 0.14, as("none", [0.015, 0.015, 0.015]));
    for (const s of [-1, 1])
      signs.push({
        p: [x + (s > 0 ? 2.78 : -1.56), 1.7, z - 1],
        yaw: s * 90,
        w: s > 0 ? 7.6 : 11,
        h: 1.7,
        px: 24,
        lit: [0.9, 0.9, 0.9],
        draw: text(k === 2 ? "● FSF LIVE" : `FSF LIVE  OB${k + 1}`, "#f6f4ee", k === 2 ? "#ff5b14" : "#16244a"),
      });
    if (k % 2) dish(b, x, 4.1, z - 4, 1.5, R);
  }
  dish(b, x1 - 14, 0, z1 - 12, 3.4, R);
  dish(b, x1 - 26, 0, z1 - 11, 2.6, R);
  // a camera crane over the compound, a mast with links on it, tents for the crew, the fence
  const crane: V3 = [x0 + 12, 0, z1 - 12];
  b.box(crane[0], 0, crane[2], 3, 1.6, 3, 0.4, STEEL);
  b.bar([crane[0], 1.6, crane[2]], [crane[0], 7, crane[2]], 0.35, STEEL);
  const tip: V3 = [crane[0] + 21, 17, crane[2] - 8],
    tail: V3 = [crane[0] - 6.5, 3.8, crane[2] + 2.5];
  for (const dy of [0, 1.1]) b.bar([tail[0], tail[1] + dy, tail[2]], [tip[0], tip[1] + dy * 0.3, tip[2]], 0.09, ORANGE);
  for (let k = 0; k < 14; k++) {
    const m = (t: number, dy: number): V3 => [
      tail[0] + (tip[0] - tail[0]) * t,
      tail[1] + (tip[1] - tail[1]) * t + dy * (1 - 0.7 * t),
      tail[2] + (tip[2] - tail[2]) * t,
    ];
    b.bar(m(k / 14, k % 2 ? 1.1 : 0), m((k + 1) / 14, k % 2 ? 0 : 1.1), 0.05, ORANGE);
  }
  b.box(tail[0], tail[1] - 0.8, tail[2], 1.8, 1.8, 1.8, 0.4, DARK);
  b.box(tip[0], tip[1] - 1.5, tip[2], 0.8, 0.9, 1.5, 0.9, as("none", [0.02, 0.02, 0.022]));
  const mx = cx + 4,
    mz = z1 - 8;
  for (const [u, v] of [
    [-1, -1],
    [1, -1],
    [0, 1],
  ])
    b.bar([mx + u, 0, mz + v], [mx + u * 0.3, 34, mz + v * 0.3], 0.09, GALV);
  for (let y = 2; y < 33; y += 2.6) {
    const s = 1 - (0.7 * y) / 34;
    b.bar([mx - s, y, mz - s], [mx + s, y + 1.3, mz - s], 0.05, GALV);
    b.bar([mx + s, y + 1.3, mz - s], [mx, y + 2.6, mz + s], 0.05, GALV);
  }
  lights.push({ p0: [mx, 34.6, mz], col: [4, 0.15, 0.05], size: 0.9, blink: 0.6, duty: 0.5 });
  if (lite) return;
  for (let x = x0; x <= x1; x += 4) for (const z of [z0, z1]) b.bar([x, 0, z], [x, 2.2, z], 0.05, GALV);
  for (const z of [z0, z1]) for (const y of [0.3, 2.2]) b.bar([x0, y, z], [x1, y, z], 0.04, GALV);
}

export function dish(b: Builder, x: number, y: number, z: number, r: number, R: () => number, turn = 3.6): void {
  b.box(x, y, z, r * 0.5, r * 0.9, r * 0.5, 0, STEEL);
  // (pointed up at the south-west: a shallow cone and its horn)
  const yaw = turn + R() * 0.3,
    el = 0.75;
  const f: V3 = [Math.sin(yaw) * Math.cos(el), Math.sin(el), Math.cos(yaw) * Math.cos(el)],
    u: V3 = [Math.cos(yaw), 0, -Math.sin(yaw)],
    v: V3 = [f[1] * u[2] - f[2] * u[1], f[2] * u[0] - f[0] * u[2], f[0] * u[1] - f[1] * u[0]];
  const c: V3 = [x, y + r * 1.1, z];
  const p = (k: number, rr: number, d: number): V3 => {
    const t = (k / 14) * Math.PI * 2,
      cu = Math.cos(t) * rr,
      cv = Math.sin(t) * rr;
    return [0, 1, 2].map((i) => c[i] + u[i] * cu + v[i] * cv + f[i] * d) as V3;
  };
  for (let k = 0; k < 14; k++)
    for (const [ra, da, rb, db] of [
      [0, 0, r * 0.6, r * 0.1],
      [r * 0.6, r * 0.1, r, r * 0.32],
    ]) {
      b.quad(p(k, rb, db), p(k + 1, rb, db), p(k + 1, ra, da), p(k, ra, da), WHITE, f, { sub: 40 });
      b.quad(
        p(k, rb, db - 0.04),
        p(k + 1, rb, db - 0.04),
        p(k + 1, ra, da - 0.04),
        p(k, ra, da - 0.04),
        GREY,
        mul(f, -1),
        {
          sub: 40,
        },
      );
    }
  b.bar(p(0, r * 0.9, r * 0.3), p(0, 0, r * 0.9), 0.05, STEEL);
  b.bar(p(7, r * 0.9, r * 0.3), p(0, 0, r * 0.9), 0.05, STEEL);
}

/** The airship: hull, fins, gondola; the show's name in lights along both flanks. */
function blimp(a: Air, time: { value: number }): THREE.Mesh {
  const pos: number[] = [],
    nor: number[] = [],
    uv: number[] = [];
  const L = 36,
    W = 9.5;
  const hull = (t: number, k: number): [V3, V3] => {
    // fuller forward: a drop's outline
    const x = -L + 2 * L * t,
      s = Math.sin(Math.PI * Math.pow(t, 0.86)) ** 0.62 * W,
      an = (k / 28) * Math.PI * 2;
    return [
      [Math.cos(an) * s, Math.sin(an) * s, x],
      [Math.cos(an), Math.sin(an), (t - 0.55) * 0.9],
    ];
  };
  const put = (v: [V3, V3][], kind: number, uvs?: number[][]) => {
    for (const i of [0, 1, 2, 0, 2, 3]) {
      pos.push(...v[i][0]);
      const n = new THREE.Vector3(...v[i][1]).normalize();
      nor.push(n.x, n.y, n.z);
      uv.push(...(uvs?.[i] ?? [0, 0]), kind);
    }
  };
  const S = 30;
  for (let j = 0; j < S; j++)
    for (let k = 0; k < 28; k++) {
      const q = [hull(j / S, k), hull(j / S, k + 1), hull((j + 1) / S, k + 1), hull((j + 1) / S, k)];
      const t = (jj: number, kk: number) => [jj / S, (kk % 28) / 28];
      put(q, 0, [t(j, k), [j / S, (k + 1) / 28], [(j + 1) / S, (k + 1) / 28], t(j + 1, k)]);
    }
  const box = (c: V3, h: V3, kind: number) => {
    for (let ax = 0; ax < 3; ax++)
      for (const s of [-1, 1]) {
        const u = (ax + 1) % 3,
          v = (ax + 2) % 3;
        const n: V3 = [0, 0, 0];
        n[ax] = s;
        const p = (du: number, dv: number): [V3, V3] => {
          const o: V3 = [...c];
          o[ax] += h[ax] * s;
          o[u] += h[u] * du * s;
          o[v] += h[v] * dv;
          return [o, n];
        };
        put([p(-1, -1), p(1, -1), p(1, 1), p(-1, 1)], kind);
      }
  };
  box([0, -W - 0.7, 4], [1.5, 1.3, 5], 1);
  for (const [x, y] of [
    [0, 1],
    [0, -1],
    [1, 0],
    [-1, 0],
  ])
    box([x * 6.4, y * 6.4, -L + 6.5], [x ? 4 : 0.22, y ? 4 : 0.22, 4.4], 2);
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute("aUv", new THREE.Float32BufferAttribute(uv, 3));
  let map: THREE.Texture | null = null;
  if (typeof document !== "undefined") {
    const cv = document.createElement("canvas");
    cv.width = 1024;
    cv.height = 256;
    const c = cv.getContext("2d")!;
    const paint = () => {
      c.fillStyle = "#000";
      c.fillRect(0, 0, 1024, 256);
      text("FSF LIVE", "#ffffff")(c, 1024, 256);
      if (map) map.needsUpdate = true;
    };
    paint();
    map = new THREE.CanvasTexture(cv);
    void document.fonts?.ready.then(paint);
  }
  const m = new THREE.Mesh(
    g,
    new THREE.ShaderMaterial({
      uniforms: { ...airUniforms(a, 0.6), ...DAY_U, map: { value: map }, time },
      vertexShader: /* glsl */ `
        attribute vec3 aUv; varying vec3 vUv3; varying vec3 vN; varying vec3 vW; varying vec3 vL;
        void main() { vUv3 = aUv; vL = position; vN = mat3(modelMatrix) * normal; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz;
          gl_Position = projectionMatrix * viewMatrix * w; }`,
      fragmentShader: /* glsl */ `
        ${FOG_GLSL}
        ${DAY_GLSL}
        ${DAY_ON_GLSL}
        uniform sampler2D map; uniform float time;
        varying vec3 vUv3; varying vec3 vN; varying vec3 vW; varying vec3 vL;
        void main() {
          vec3 n = normalize(vN);
          vec3 alb = vec3(0.62, 0.63, 0.65), glow = vec3(0.0);
          if (vUv3.z < 0.5) {
            // panels, a navy belly, an orange band; the lettering reads the right way on both sides
            float t = vUv3.x, side = sign(vL.x), y = vL.y;
            alb *= 1.0 - 0.12 * step(0.92, fract(t * 15.0));
            alb = mix(alb, vec3(0.02, 0.035, 0.1), step(y, -4.6));
            alb = mix(alb, vec3(0.75, 0.13, 0.01), step(abs(y + 4.2), 0.45));
            vec2 q = vec2(0.5 + side * -vL.z / 40.0, 0.5 + (y - 1.2) / 10.0);
            float ink = all(lessThan(abs(q - 0.5), vec2(0.5))) ? texture2D(map, q).r : 0.0;
            alb = mix(alb, vec3(0.02, 0.035, 0.1), ink * 0.95);
            glow = ink * vec3(1.0, 0.36, 0.08) * ${glsl(2.6 * GLOW.sign)};
            // lit from within a little by night
            glow += (1.0 - ink) * vec3(0.12, 0.13, 0.17);
          } else if (vUv3.z < 1.5) { alb = vec3(0.03, 0.035, 0.05); glow = vec3(1.6, 1.2, 0.7) * step(abs(vL.y + 9.9), 0.35) * step(0.25, fract(vL.z * 0.8)); }
          else alb = vec3(0.75, 0.13, 0.01);
          vec3 c = alb * mix(dayOn(n), vec3(0.16, 0.19, 0.28) * (0.6 + 0.4 * n.y), dyKey.w) + glow * dyLamp.x;
          float tail = length(vL - vec3(0.0, 10.4, -29.5));
          c += vec3(3.0, 0.1, 0.05) * step(tail, 0.6) * step(0.5, fract(time * 0.5));
          gl_FragColor = vec4(air(c, length(vW - cameraPosition)), 1.0);
        }`,
    }),
  );
  m.userData.moves = true;
  return m;
}

/** The city beyond the boulevard: a block a cell of the grid, tall round two middles, low between. */
function city(lo: Builder, hi: Builder, lights: Spark[], lite: boolean): void {
  const R = rng(4111);
  const MID = [
    { x: -430, z: -500, h: 235, s: 190 },
    { x: 590, z: 300, h: 175, s: 140 },
    { x: -90, z: 610, h: 185, s: 150 },
    { x: 330, z: -620, h: 120, s: 110 },
  ];
  for (let i = -7; i < 7; i++)
    for (let j = -7; j < 7; j++) {
      const cx = (i + 0.5) * P,
        cz = (j + 0.5) * P;
      const far = Math.hypot(cx, cz);
      if (Math.max(Math.abs(cx), Math.abs(cz)) < BOUL || far > 800) continue;
      const lots = far < 560 && !lite ? 2 : R() < 0.5 ? 2 : 1;
      for (let u = 0; u < lots; u++)
        for (let v = 0; v < lots; v++) {
          const big = lots === 1;
          const x = cx + (big ? 0 : (u - 0.5) * 48),
            z = cz + (big ? 0 : (v - 0.5) * 48);
          if (R() < 0.12) continue;
          let h = 11 + R() * R() * 26;
          for (const m of MID) {
            const d = Math.hypot(x - m.x, z - m.z) / m.s;
            h += m.h * Math.exp(-d * d) * (0.35 + 0.75 * R());
          }
          const tall = h > 46;
          const w = big ? 44 + R() * 34 : 26 + R() * 15,
            d = big ? 40 + R() * 30 : 26 + R() * 15;
          const list = tall ? TALL : LOW;
          raise(
            tall ? hi : lo,
            {
              x,
              z,
              w: tall ? Math.min(w, 40) : w,
              d: tall ? Math.min(d, 38) : d,
              y0: 0,
              top: Math.min(h, tall ? 250 : 45),
              yaw: 0,
              seed: 700 + (i + 8) * 97 + (j + 8) * 13 + u * 3 + v,
              wall: list[Math.floor(R() * list.length)],
              ground: !tall,
              detail: far < 520 && !lite ? 1 : 0,
              lights,
              mast: h > 110 && R() < 0.45,
            },
            R,
          );
        }
    }
}

export function stadiumOut(c: EnvCtx): Surround {
  const root = envGroup();
  const low = new THREE.Group(),
    high = new THREE.Group();
  root.add(low, high);
  // (the bowl's fog is for the air under the floodlights: out here it would swallow the city)
  const air: Air = { fog: c.air.fog, haze: lin("#2a3250"), density: c.air.density * 0.36 };
  const R = rng(2049);
  const lamps: Lamp[] = [],
    near: Spark[] = [],
    far: Spark[] = [],
    signs: Label[] = [];
  const bake = {
    sky: mul(lin("#8c9ab8"), 2.1),
    ground: mul(lin("#8a7864"), 2),
    groundFall: 30,
    key: { dir: [-0.5, 0.58, -0.64] as V3, col: mul(lin("#b4c0d6"), 1.5) },
    lamps,
    fill: mul(lin("#8c9cc0"), 0.04),
  };
  const lo = new Builder(bake, 4),
    hi = new Builder({ ...bake, lamps: undefined }, 2);

  // street lamps: posts round the ring road, along the avenues, masts in the car parks (their pools: groundMesh)
  const post = (x: number, z: number, h: number, dx: number, dz: number, two: boolean, col: V3) => {
    lo.bar([x, 0, z], [x, h, z], 0.12, STEEL);
    for (const s of two ? [-1, 1] : [1]) {
      const hx = x + dx * 1.7 * s,
        hz = z + dz * 1.7 * s;
      lo.bar([x, h - 0.1, z], [hx, h, hz], 0.07, STEEL);
      near.push({ p0: [hx, h - 0.2, hz], col: mul(col, 0.9), size: 0.95 });
    }
  };
  for (let i = 0; i < 48; i++) {
    const a = ((i + 0.5) / 48) * Math.PI * 2;
    const [x, , z] = at(a, 206.4, 0);
    if (Math.min(Math.abs(x), Math.abs(z)) > 14) post(x, z, 9, -Math.sin(a), -Math.cos(a), false, WARM);
  }
  for (const s of [-1, 1])
    for (const e of [-1, 1])
      for (let d = 221; d < 340; d += 34) {
        post(s * d, e * 15, 9, 0, -e, false, WARM);
        post(e * 15, s * d, 9, -e, 0, false, WARM);
      }
  for (let q = 0; q < 4; q++)
    for (let ix = 0; ix < 5; ix++)
      for (let iz = 0; iz < 10; iz++) {
        const ax = PARK.u0 + ix * PARK.mx + (PARK.mx + PARK.bay * PARK.n) / 2,
          az = PARK.u0 + iz * 34 + 8.5;
        const x = q & 1 ? ax : -ax,
          z = q & 2 ? az : -az;
        if (Math.hypot(x, z) < PARK.r + 2 || Math.max(ax, az) > PARK.out || inTv(x, z)) continue;
        post(x, z, 13, 1, 0, true, COOL);
      }
  shell(lo, lamps, signs, near, c.lite);
  apron(lo, R, lamps, signs, near, c.lite);
  city(lo, hi, far, c.lite);

  // trees along the ring, the avenues' middles and pavements, the ends of the car park's rows
  const plant = (x: number, z: number, h: number) =>
    lo.cards.push(treeCard([x, 0, z], h * (0.85 + R() * 0.35), R() < 0.6 ? 2 : 3, R, [0.05, 0.045, 0.03]));
  for (let i = 0; i < (c.lite ? 60 : 120); i++) {
    const a = (i / (c.lite ? 60 : 120)) * Math.PI * 2;
    const [x, , z] = at(a, 210.5, 0);
    if (Math.min(Math.abs(x), Math.abs(z)) > 21) plant(x, z, 9);
  }
  for (const s of [-1, 1])
    for (let d = 216; d < 335; d += c.lite ? 22 : 11)
      for (const l of [0, -21.5, 21.5]) {
        plant(s * d, l, l ? 9.5 : 7);
        plant(l, s * d, l ? 9.5 : 7);
      }
  for (let q = 0; q < 4; q++)
    for (let ix = 0; ix < 5; ix++)
      for (let iz = 0; iz < 19; iz += c.lite ? 2 : 1) {
        const ax = PARK.u0 + ix * PARK.mx + (PARK.mx + PARK.bay * PARK.n) / 2,
          az = PARK.u0 + iz * PARK.mz;
        const x = q & 1 ? ax : -ax,
          z = q & 2 ? az : -az;
        if (Math.hypot(x, z) > PARK.r + 4 && Math.max(ax, az) < PARK.out - 2 && !inTv(x, z, 3)) plant(x, z, 7);
      }
  for (let i = 0; i < 150 && !c.lite; i++) {
    const a = R() * Math.PI * 2;
    plant(...((p): [number, number] => [p[0], p[2]])(at(a, 366 + R() * 420, 0)), 11);
  }
  // people at the gates
  for (let i = 0; i < (c.lite ? 40 : 170); i++) {
    const g = (Math.floor(R() * 4) * Math.PI) / 2,
      r = 171 + R() * 14;
    lo.cards.push(guest(at(g + ((R() - 0.5) * 60) / r, r, 0), R));
  }

  const mat = envMaterial(air, c.time);
  const look = { sky: [0.16, 0.2, 0.32] as V3, key: [0.1, 0.12, 0.17] as V3, dir: [-0.5, 0.58, -0.64] as V3 };
  const cars = parked(R, c.lite ? 0.35 : 1);
  const run: Stream[] = [
    { arc: { c: [0, 0, 0], r: 200.2, a0: 0, a1: Math.PI * 2 }, n: 20, speed: 12, seed: 3, trucks: 0.06 },
    { arc: { c: [0, 0, 0], r: 191.4, a0: Math.PI * 2, a1: 0 }, n: 18, speed: 11, seed: 4, trucks: 0.06 },
  ];
  for (const s of [-1, 1])
    for (const e of [-1, 1]) {
      // (on the right of the road, in to the ring and out to the hills)
      const q = 6;
      run.push({ a: [s * 208, 0, s * e * q], b: [s * 900, 0, s * e * q], n: 12, speed: e * 14, seed: 10 + s + e * 3 });
      run.push({
        a: [-s * e * q, 0, s * 208],
        b: [-s * e * q, 0, s * 900],
        n: 12,
        speed: e * 14,
        seed: 20 + s + e * 3,
      });
      for (const [k, n] of [
        [3, 22],
        [4, 14],
        [5, 10],
      ]) {
        run.push({
          a: [-820, 0, s * k * P + e * 4],
          b: [820, 0, s * k * P + e * 4],
          n,
          speed: e * 13,
          seed: 30 + k * 7 + s + e * 3,
        });
        run.push({
          a: [s * k * P - e * 4, 0, -820],
          b: [s * k * P - e * 4, 0, 820],
          n,
          speed: e * 13,
          seed: 60 + k * 7 + s + e * 3,
        });
      }
    }
  // (a stream drives from a to b: one that comes the other way is turned round)
  for (const s of run) if (s.speed < 0) ((s.speed = -s.speed), ([s.a, s.b] = [s.b, s.a]));
  const flow = traffic(c.lite ? run.map((s) => ({ ...s, n: Math.ceil(s.n / 2) })) : run, air, c.time, {
    sky: [0.5, 0.58, 0.8],
    lamp: [0.8, 0.6, 0.36],
    glow: 0.95,
  });
  low.add(groundMesh(air, c.lite), ...lo.meshes(mat), carMesh(cars, air, c.time), flow.mesh);
  low.add(cards(lo.cards, air, look), labels(signs, air), sparks([...near, ...flow.lights], air, c.time));
  // (drawn whole when they are drawn at all, which is not in a battle: the culler has nothing to walk here)
  low.userData.moves = true;
  const ship = blimp(air, c.time);
  high.add(...hi.meshes(envMaterial(air, c.time)), sparks(far, air, c.time), ship);
  high.add(
    ranges(
      [
        { r: 880, y0: -8, h: 105, len: 1100, off: 0.3, haze: 0.2 },
        { r: 980, y0: 0, h: 150, len: 1500, off: 0.7, haze: 0.45 },
      ],
      air,
      { light: [0.05, 0.06, 0.09] },
    ),
  );
  root.userData.beforeView = (cam: THREE.Camera) => {
    const e = cam.matrixWorld.elements;
    low.visible = Math.hypot(e[12], e[14]) > RIM.r - 2 || e[13] > RIM.y - 1;
  };
  const sail = (t: number) => {
    // once round in seven minutes, nose first, swaying a little
    const a = 2.5 - (t / 420) * Math.PI * 2;
    ship.position.set(Math.sin(a) * 390, 148 + 3 * Math.sin(t * 0.13), Math.cos(a) * 390);
    ship.rotation.set(0.03 * Math.sin(t * 0.21), a - Math.PI / 2, 0);
  };
  sail(0);
  return { root, update: sail };
}

/** Sponsors out here (billboards.ts): on the cladding, and on legs in the car parks, facing the avenues. */
export function stadiumOutBoards(): {
  p: V3;
  yaw: number;
  w: number;
  h: number;
  kind: "wide";
  lit: number;
  frame: number;
  legs?: number;
}[] {
  const out = [];
  for (const d of [19.5, 40, 70.5, 109.5, 131, 160.5, 199.5, 220, 250.5, 289.5, 311, 340.5])
    out.push({
      p: at(d * RAD, 160.4, 29.5),
      yaw: d,
      w: 19,
      h: 4.6,
      kind: "wide" as const,
      lit: 0.8,
      frame: 0.4,
    });
  for (const [sx, sz] of [
    [1, 1],
    [1, -1],
    [-1, 1],
    [-1, -1],
  ])
    out.push({
      p: [sx * 345, 13, sz * 200] as V3,
      yaw: sx * 90,
      w: 20,
      h: 4.8,
      kind: "wide" as const,
      lit: 0.8,
      frame: 0.5,
      legs: 13,
    });
  return out;
}
