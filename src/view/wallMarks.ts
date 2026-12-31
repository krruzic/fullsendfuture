// Marks on walls, each placed once where it belongs, multiplied into the lit wall like the floors' paint (paint.ts), so they
// take the lightmap, the lamps and the hour: water run down, rust, repairs, scrapes, graffiti, posters, stencils. One draw of
// flat quads a finger off the faces. Runs, stains, scrapes and roller patches are worked out in the shader from their own seed:
// no two alike; the rest is the arena's picture atlas. Who uses it: roadkillWalls.ts, stationWalls.ts.
import * as THREE from "three";
import { RAW } from "./caps.ts";
import { loadImage } from "./images.ts";
import { noiseTexture } from "./noise.ts";
import { COVER_GLSL } from "./paint.ts";

export type V3 = [number, number, number];
export const ART = 0,
  STENCIL = 1,
  RUN = 2,
  STAIN = 3,
  ROLLER = 4,
  SCRAPE = 5,
  CHEVRON = 6,
  JOINT = 7;

/** The concrete's own mean (linear): a colour is written over it. */
export const BASE = 0.125,
  RIM = 0.085;
// (what is there, times this)
export const BLACK: V3 = [0.34, 0.32, 0.3],
  WET: V3 = [0.55, 0.52, 0.47],
  RUST: V3 = [1.05, 0.5, 0.22],
  LIME: V3 = [2.1, 2.1, 2.0],
  MOSS: V3 = [0.55, 0.7, 0.36],
  SOOT: V3 = [0.3, 0.29, 0.29],
  DROPPINGS: V3 = [3.4, 3.4, 3.2],
  RUBBER: V3 = [0.24, 0.24, 0.25],
  SCUFF: V3 = [1.7, 1.66, 1.58];
export const GREYS: V3[] = [
  [1.2, 1.2, 1.18],
  [0.86, 0.92, 1.0],
  [1.32, 1.24, 1.08],
  [0.62, 0.65, 0.68],
  [1.08, 0.92, 0.78],
];
export const INK: V3 = [0.3, 0.3, 0.32],
  CHALK: V3 = [5.2, 5.1, 4.7],
  YELLOW: V3 = [5.4, 3.2, 0.4];

/** An upright face: u metres along it from `o`, y up from the ground, looking along n; what is at `top(u)` ends it. */
export interface Face {
  o: [number, number];
  n: [number, number];
  L: number;
  top: (u: number) => number;
}

/** `RECTS`: the atlas's pictures (u0, v0, u1, v1, width over height), `url` its image, `wall` the wall's own mean (linear). */
export function wallMarks<Art extends string>(
  RECTS: Record<Art, number[]>,
  url: string,
  fogDensity: number,
  lite: boolean,
  wall = BASE,
  /** What brings the wall's own colour back to grey under a picture. */
  hue: V3 = [1, 1, 1],
) {
  const pos: number[] = [],
    uv: number[] = [],
    col: number[] = [],
    loc: number[] = [],
    kind: number[] = [];
  let state = 2049;
  const R = (a = 0, b = 1): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return a + ((b - a) * ((t ^ (t >>> 14)) >>> 0)) / 4294967296;
  };
  const any = <T>(l: readonly T[]): T => l[Math.floor(R() * l.length)];

  /** A quad on a face: its middle (u, y), w x h, turned by `turn` (rad), `off` the face (m). */
  const put = (
    f: Face,
    u: number,
    y: number,
    w: number,
    h: number,
    k: number,
    c: V3,
    a: number,
    art?: Art,
    turn = 0,
    off = 0.022,
  ): void => {
    const [nx, nz] = f.n;
    const cs = Math.cos(turn),
      sn = Math.sin(turn);
    const q = art ? RECTS[art] : [0, 0, 0, 0, 1];
    const seed = R(0, 64);
    for (const [s, t] of [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 0],
      [1, 1],
      [0, 1],
    ]) {
      const x = (s - 0.5) * w,
        v = (t - 0.5) * h;
      const du = u + x * cs - v * sn,
        dy = y + x * sn + v * cs;
      pos.push(f.o[0] + nz * du + nx * off, dy, f.o[1] - nx * du + nz * off);
      uv.push(q[0] + (q[2] - q[0]) * s, q[1] + (q[3] - q[1]) * (1 - t));
      col.push(c[0], c[1], c[2], a);
      loc.push(x, h / 2 - v, w, h);
      kind.push(k, seed);
    }
  };
  /** The same on a ceiling (looked up at) or a floor: its middle (x, y, z), w along `turn`, h across it. */
  const flat = (
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    k: number,
    c: V3,
    a: number,
    art?: Art,
    turn = 0,
  ): void => {
    const cs = Math.cos(turn),
      sn = Math.sin(turn);
    const q = art ? RECTS[art] : [0, 0, 0, 0, 1];
    const seed = R(0, 64);
    for (const [s, t] of [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 0],
      [1, 1],
      [0, 1],
    ]) {
      const u = (s - 0.5) * w,
        v = (t - 0.5) * h;
      pos.push(x + u * cs - v * sn, y, z + u * sn + v * cs);
      uv.push(q[0] + (q[2] - q[0]) * s, q[1] + (q[3] - q[1]) * (1 - t));
      col.push(c[0], c[1], c[2], a);
      loc.push(u, h / 2 - v, w, h);
      kind.push(k, seed);
    }
  };
  const art = (f: Face, name: Art, u: number, y: number, w: number, turn = 0, a = 1, off = 0.03, base = wall): void =>
    put(f, u, y, w, w / RECTS[name][4], ART, [hue[0] / base, hue[1] / base, hue[2] / base], a, name, turn, off);
  const stencil = (f: Face, name: Art, u: number, y: number, h: number, c = CHALK, turn = 0, off = 0.034): void =>
    put(f, u, y, h * RECTS[name][4], h, STENCIL, c, 0.9, name, turn, off);
  /** Something run down from y, `len` long. */
  const run = (f: Face, u: number, y: number, w: number, len: number, c: V3, a = 1, off = 0.022): void => {
    if (len > 0.15) put(f, u, y - len / 2, w, len, RUN, c, a, undefined, 0, off);
  };
  const stain = (f: Face, u: number, y: number, w: number, h: number, c: V3, a = 1, off = 0.02): void =>
    put(f, u, y, w, h, STAIN, c, a, undefined, 0, off);
  const roller = (f: Face, u: number, y: number, w: number, h: number, c = any(GREYS), a = 0.86): void =>
    put(f, u, y, w, h, ROLLER, c, a, undefined, R(-0.02, 0.02), 0.026);
  const scrape = (f: Face, u: number, y: number, w: number, h: number, c: V3, a = 0.9, off = 0.028): void =>
    put(f, u, y, w, h, SCRAPE, c, a, undefined, R(-0.07, 0.07), off);
  /** Steel in the wall that has begun to rust, one to four of a cage together. */
  const rusty = (f: Face, u: number, y: number): void => {
    const n = 1 + Math.floor(R(0, 3.6)),
      p = R(0.22, 0.5);
    for (let i = 0; i < n; i++)
      run(
        f,
        u + i * p + R(-0.05, 0.05),
        y + R(-0.12, 0.12),
        R(0.16, 0.42),
        Math.min(y - 0.1, R(0.5, 3.4)),
        RUST,
        R(0.55, 1),
      );
  };

  /** The marks of a stretch of wall from u0 to u1; `under` what runs start from below the top, `rich` how many. */
  const weather = (f: Face, u0: number, u1: number, under: number, foot: number, rich = 1): void => {
    const few = lite ? 0.5 : 1;
    // from the joints in the parapet, metres apart but never the same number of them
    for (let u = u0 + R(0.4, 3); u < u1 - 0.3; u += R(1.3, 7.5) / (rich * few)) {
      const y = f.top(u) - under,
        room = y - foot;
      if (room < 0.8) continue;
      const deep = R() < 0.3 ? R(0.7, 1) : R(0.15, 0.55);
      const what = R();
      if (what < 0.62) run(f, u, y + 0.15, R(0.35, 1.9), room * deep, R() < 0.7 ? BLACK : WET, R(0.6, 1));
      else if (what < 0.84) {
        run(f, u, y + 0.15, R(0.5, 1.5), room * deep, WET, 0.8);
        run(f, u + R(-0.2, 0.2), y + 0.1, R(0.25, 0.9), room * deep * R(0.5, 0.9), LIME, R(0.5, 0.95));
      } else run(f, u, y + 0.1, R(0.15, 0.4), room * deep * 0.8, RUST, 0.8);
      // (a drip that never stops: green under it)
      if (deep > 0.8) stain(f, u, foot + 0.5, R(1.4, 3), R(1.2, 2.6), MOSS, 0.75);
    }
    for (let u = u0 + R(2, 14); u < u1 - 1; u += R(7, 24) / rich) {
      const h = f.top(u) - under - foot;
      if (h > 2.5) rusty(f, u, foot + R(0.35, 0.85) * h);
    }
    if (lite) return;
    // where cars have leaned on it, and hit it
    for (let u = u0 + R(1, 8); u < u1 - 2; u += R(4, 15)) {
      if (f.top(u) - under < foot + 1.6) continue;
      const y = foot + R(0.35, 1.05),
        w = R(1.3, 4.8);
      scrape(f, u + w / 2, y, w, R(0.18, 0.55), R() < 0.72 ? RUBBER : SCUFF, R(0.65, 1));
      if (R() < 0.45) scrape(f, u + w / 2 + R(-0.5, 0.8), y + R(-0.2, 0.3), w * R(0.4, 0.8), 0.14, SCUFF, 0.8);
      if (R() < 0.3) art(f, "chips" as Art, u + w * R(0.2, 0.9), y + 0.1, R(0.9, 1.9), R(-3, 3), 1, 0.03, BASE * 1.6);
    }
    for (let u = u0 + R(3, 16); u < u1 - 2; u += R(12, 34)) {
      const h = f.top(u) - under - foot;
      if (h < 3) continue;
      const y = foot + R(0.3, 0.75) * h;
      if (R() < 0.6) art(f, "crackrun" as Art, u, y, R(0.9, 1.6), R(-0.4, 0.4) + (R() < 0.5 ? Math.PI : 0), 0.9);
      else art(f, "cracks" as Art, u, y, R(1.4, 2.6), R(0, 6.28), 0.75);
    }
    // repairs: mortar squares, and grey over what was sprayed there
    for (let u = u0 + R(2, 13); u < u1 - 3; u += R(8, 23)) {
      const h = f.top(u) - under - foot;
      if (h < 2.6) continue;
      const y = foot + R(1.1, Math.min(2.3, h - 1));
      if (R() < 0.3) art(f, "mortar" as Art, u, y + 0.6, R(1.1, 2.2), R(-0.1, 0.1), 0.92, 0.03, BASE * R(2.4, 3.4));
      else {
        const w = R(1.2, 3.6),
          c = any(GREYS);
        roller(f, u, y, w, R(0.8, 1.7), c);
        if (R() < 0.5) roller(f, u + w * R(0.3, 0.7), y + R(-0.4, 0.5), R(0.8, 2), R(0.6, 1.3), any(GREYS));
      }
    }
  };
  const spall = (f: Face, which: Art, u: number, y: number, w: number, turn = 0): void => {
    const h = w / RECTS[which][4];
    stain(f, u, y, w * 1.5, h * 1.5, WET, 0.6);
    art(f, which, u, y, w, turn);
    run(f, u + w * R(-0.2, 0.2), y - h * 0.2, w * R(0.4, 0.7), Math.min(y - h * 0.2, R(1.2, 3)), RUST, 0.9);
  };
  /** A few posters side by side, pasted by somebody in a hurry. */
  const posters = (f: Face, u: number, y: number, names: Art[], w = 0.85, off = 0.03): void =>
    names.forEach((n, i) =>
      art(f, n, u + i * w * 1.06, y + R(-0.1, 0.1), w * R(0.94, 1.04), R(-0.05, 0.05), 0.96, off + i * 0.0015),
    );

  const mesh = (): THREE.Mesh => {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    geo.setAttribute("color", new THREE.Float32BufferAttribute(col, 4));
    geo.setAttribute("aLoc", new THREE.Float32BufferAttribute(loc, 4));
    geo.setAttribute("aKind", new THREE.Float32BufferAttribute(kind, 2));
    const map = { value: null as THREE.Texture | null },
      on = { value: 0 };
    void loadImage(url, { srgb: true, aniso: 8, arena: true })
      .then((t) => {
        map.value = t;
        on.value = 1;
      })
      .catch(() => undefined);
    const mesh = new THREE.Mesh(
      geo,
      new THREE.ShaderMaterial({
        uniforms: { map, mapOn: on, tNoise: { value: noiseTexture() }, fogDensity: { value: fogDensity } },
        vertexShader: `attribute vec4 color; attribute vec4 aLoc; attribute vec2 aKind;
          varying vec2 vUv; flat varying vec4 vC; varying vec2 vL; flat varying vec2 vS; flat varying vec2 vK; varying float vD;
          void main(){ vUv = uv; vC = color; vL = aLoc.xy; vS = aLoc.zw; vK = aKind;
            vec4 mv = modelViewMatrix * vec4(position, 1.0); vD = -mv.z; gl_Position = projectionMatrix * mv; }`,
        fragmentShader: `${RAW}uniform sampler2D map; uniform float mapOn; uniform sampler2D tNoise; uniform float fogDensity;
          varying vec2 vUv; flat varying vec4 vC; varying vec2 vL; flat varying vec2 vS; flat varying vec2 vK; varying float vD;
          ${COVER_GLSL}
          void main(){
            int k = int(vK.x + 0.5);
            vec2 p = vL + vK.y * vec2(3.17, 7.31), half_ = vS * 0.5;
            float px = max(wide(vL.x), wide(vL.y));
            float d = vL.y / vS.y, x = vL.x / half_.x;
            vec4 n1 = texture2D(tNoise, p / 4.3), n2 = texture2D(tNoise, p / 1.37 + 0.31);
            // (one more, laid the way each needs it: down a run, along a scrape)
            vec4 n3 = texture2D(tNoise, k == ${RUN} ? vec2(p.x / 2.3, p.y / 41.0) : k == ${SCRAPE} ? vec2(p.x / 9.0, p.y / 0.8) : k == ${ROLLER} ? vec2(p.x / 0.9, p.y / 11.0) : p / 0.53);
            vec4 t = texture2D(map, vUv) * mapOn;
            float f = n2.b * 0.4 + n3.g * 0.35 + n2.g * 0.25;
            vec3 c = vC.rgb;
            float a = 0.0;
            float rim = min(half_.x - abs(vL.x), min(vL.y, vS.y - vL.y));
            if (k == ${ART}) {
              // (weather in it: chalked, chipped, thinner where the wall sheds it)
              c = t.rgb * vC.rgb * (0.78 + 0.3 * n1.g);
              a = t.a * mix(0.62, 1.0, left(f, 0.24 + 0.22 * n1.r, px)) * (0.8 + 0.25 * n1.b);
            } else if (k == ${STENCIL}) {
              a = t.a * mix(0.5, 1.0, left(f, 0.16 + 0.3 * n1.r, px));
            } else if (k == ${RUN}) {
              // each thread of it as long as it got; narrow at the source, wider as it comes down
              float reach = 0.3 + 1.05 * n3.g * (0.5 + 0.7 * n3.r);
              float w = 0.45 + 0.55 * sqrt(d);
              a = (1.0 - smoothstep(w * 0.35, w, abs(x))) * smoothstep(0.16, 0.54, n3.b * 0.5 + n3.g * 0.5 + 0.12 * (1.0 - d));
              a = max(a, 0.8 * (1.0 - smoothstep(0.0, 0.16, abs(x + (n3.r - 0.5) * 0.5))) * (1.0 - smoothstep(0.55, 1.0, d)));
              a *= (1.0 - smoothstep(reach * 0.35, reach, d)) * smoothstep(0.0, 0.05, d) * (0.82 + 0.45 * n1.g) * (0.88 + 0.3 * n2.b);
            } else if (k == ${STAIN}) {
              float r = length(vec2(x, d * 2.0 - 1.0)) + (n1.r - 0.5) * 0.9 + (n2.g - 0.5) * 0.4;
              a = (1.0 - smoothstep(0.35, 0.95, r)) * (0.55 + 0.7 * n2.g) * smoothstep(0.0, 0.12, 1.0 - abs(x));
              // (at the foot of a wall it goes on into the ground)
              a *= smoothstep(0.0, 0.2, d);
            } else if (k == ${ROLLER}) {
              float e = rim + (n3.g - 0.5) * 0.07 + (n2.b - 0.5) * 0.05;
              a = smoothstep(0.0, 0.02 + px, e) * mix(0.72, 1.0, left(f, 0.2 + 0.25 * n1.r, px)) * (0.88 + 0.2 * n3.b);
            } else if (k == ${SCRAPE}) {
              a = smoothstep(0.44, 0.62, n3.g * 0.65 + n3.b * 0.35) * (1.0 - smoothstep(0.5, 1.0, abs(x) + (n1.g - 0.5) * 0.4));
              a *= (1.0 - smoothstep(0.55, 1.0, abs(d * 2.0 - 1.0))) * (0.6 + 0.6 * n2.g);
            } else if (k == ${CHEVRON}) {
              float v = (vL.y + vC.r * vL.x) / 0.62;
              c = mix(vC.g > 0.5 ? vec3(4.6, 4.5, 4.2) : vec3(0.2), vC.g > 0.5 ? vec3(3.2, 0.3, 0.22) : vec3(5.6, 3.5, 0.5), stripes(v, wide(v)));
              a = lineIn(vL.y - half_.y, half_.y, px) * left(f, 0.3 + 0.42 * n1.r + 0.2 * smoothstep(0.55, 1.0, d), px);
            } else {
              a = lineIn(vL.x, half_.x, px) * (0.7 + 0.5 * n2.g);
            }
            a = clamp(a * vC.a, 0.0, 1.0) * exp(-fogDensity * vD);
            gl_FragColor = vec4(mix(vec3(1.0), c, a), 1.0); }`,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.CustomBlending,
        blendSrc: THREE.DstColorFactor,
        blendDst: THREE.ZeroFactor,
        blendEquation: THREE.AddEquation,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      }),
    );
    mesh.renderOrder = 1;
    mesh.matrixAutoUpdate = false;
    mesh.frustumCulled = false;
    return mesh;
  };
  return { R, any, put, flat, art, stencil, run, stain, roller, scrape, rusty, weather, spall, posters, mesh };
}
