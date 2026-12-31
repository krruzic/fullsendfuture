// What closes the view: mountain ranges on rings round the arena (photographed-looking strips, src/view/env/horizonTex.ts,
// mirrored where they repeat; two or three at different radii and sizes slide against each other), and pines on cards
// that turn to the view. Both are lit by the hour: the sky on all of it, the sun warmer and stronger on the side of the
// ring it shines on.
import * as THREE from "three";
import type { Herd } from "../herds.ts";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { DAY_GLSL, DAY_U } from "../day/relight.ts";
import { HORIZON } from "./horizonTex.ts";
import { airUniforms, FOG_GLSL, type Air, type Card, type V3 } from "./kit.ts";
import cardData from "../../../data/cards.json" with { type: "json" };

export interface Range {
  r: number;
  y0: number;
  h: number;
  /** Metres of ring one strip covers, and where it starts (in strips). */
  len: number;
  off: number;
  /** How much of the horizon's haze lies on it (0..1). */
  haze: number;
}

export function ranges(
  list: Range[],
  a: Air,
  look: { light: V3; /** Crisper, with scrub finer than the strip has. */ sharp?: boolean },
): THREE.Mesh {
  const geos = list.map((R) => {
    const seg = 48,
      // (whole pairs of mirrored strips round the ring: no seam)
      n = Math.max(1, Math.round((Math.PI * R.r) / R.len)) * 2;
    const pos: number[] = [],
      uv: number[] = [];
    for (let i = 0; i < seg; i++)
      for (const [k, t] of [
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 0],
        [1, 1],
        [0, 1],
      ]) {
        const f = (i + k) / seg,
          an = (f + R.off) * Math.PI * 2;
        pos.push(Math.cos(an) * R.r, R.y0 + t * R.h, Math.sin(an) * R.r);
        uv.push(f * n, 1 - t, R.haze);
      }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("aUv", new THREE.Float32BufferAttribute(uv, 3));
    return g;
  });
  // (the nearest first: what it hides is not worked out again)
  const g = mergeGeometries(geos)!;
  g.computeBoundingSphere();
  const m = new THREE.Mesh(
    g,
    new THREE.ShaderMaterial({
      defines: look.sharp ? { SHARP: "" } : {},
      uniforms: {
        ...airUniforms(a),
        ...DAY_U,
        map: HORIZON.ridge,
        on: HORIZON.on,
        look: { value: new THREE.Vector3(...look.light) },
      },
      side: THREE.DoubleSide,
      vertexShader: /* glsl */ `
        attribute vec3 aUv; varying vec3 vUv3; varying vec3 vW;
        void main() {
          vUv3 = aUv;
          vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz;
          gl_Position = projectionMatrix * viewMatrix * w;
        }`,
      fragmentShader: /* glsl */ `
        ${FOG_GLSL}
        ${DAY_GLSL}
        uniform sampler2D map; uniform float on; uniform vec3 look;
        varying vec3 vUv3; varying vec3 vW;
        void main() {
          vec4 t = texture2D(map, vUv3.xy);
          // (the ridgeline a pixel sharp whatever the mip)
          if (on < 0.5 || t.a < 0.5) discard;
          #ifdef SHARP
          t.rgb = max(t.rgb + (t.rgb - texture2D(map, vUv3.xy, 2.2).rgb) * 0.6, t.rgb * 0.35);
          vec2 sc = vec2(atan(vW.z, vW.x) * 900.0, vW.y);
          vec2 si = floor(sc / vec2(2.6, 1.7)), sf = fract(sc / vec2(2.6, 1.7)) - 0.5;
          float sr = fract(sin(dot(si, vec2(12.9898, 78.233))) * 43758.5453);
          // (bushes, more of them in the darker folds)
          t.rgb *= 1.0 - 0.45 * step(0.62 + 0.9 * dot(t.rgb, vec3(0.333)), sr) * smoothstep(0.5, 0.2, length(sf + (sr - 0.8) * 0.8));
          #endif
          vec2 q = normalize(vW.xz);
          float side = 0.5 - 0.5 * dot(q, normalize(dyDir.xz + vec2(1e-4)));
          // the forms' own light and dark, read off the strip, turned up where the sun rakes across them
          float lum = dot(t.rgb, vec3(0.3, 0.5, 0.2));
          vec3 day = dySky * 0.75 + dyKey.rgb * (0.12 + 0.5 * side) * (0.6 + 0.9 * lum);
          vec3 c = t.rgb * mix(day, look, dyKey.w);
          c = mix(c, hazeCol, vUv3.z * (0.75 + 0.25 * vUv3.y));
          gl_FragColor = vec4(air(c, length(vW - cameraPosition) * 0.6), 1.0);
        }`,
    }),
  );
  // behind everything else out there: after it, so only what shows of it is worked out
  m.renderOrder = 900;
  return m;
}

export interface Tree {
  p: V3;
  h: number;
  kind: number;
  shade: number;
}
/** Width over height of the four pines in the sheet. */
const SHAPE = [0.353, 0.525, 0.385, 0.41];
interface Look {
  sky: V3;
  key: V3;
  dir: V3;
}

export const pines = (list: Tree[], a: Air, look: Look): THREE.Mesh =>
  cards(
    list.map((t, i) => ({
      p: t.p,
      h: t.h,
      cell: [(t.kind + 0.002) / 4, 0, (t.kind + 0.998) / 4, 1, SHAPE[t.kind]],
      flip: i % 2 > 0,
      shade: t.shade,
      lit: [0, 0, 0],
    })),
    a,
    look,
    HORIZON.pines,
  );

/** A tree in leaf: 0 fan palm, 1 date palm, 2 plane, 3 honey locust. */
export const treeCard = (p: V3, h: number, kind: number, R: () => number, lit: V3 = [0, 0, 0]): Card => ({
  p,
  h,
  cell: cardData.trees[kind],
  flip: R() < 0.5,
  shade: 0.85 + R() * 0.3,
  lit,
});
/** Somebody standing about (7: the barman). */
export const guest = (p: V3, R: () => number, who = Math.floor(R() * 7), lit: V3 = [0.5, 0.34, 0.2]): Card => ({
  p,
  h: 1.62 + R() * 0.2,
  cell: cardData.people[who],
  flip: R() < 0.5,
  shade: 0.9 + R() * 0.2,
  lit,
});

/** Pictures standing up, turned to the view and, seen from above, leaning back a little toward it. */
export function cards(
  list: Card[],
  a: Air,
  look: Look,
  map: { value: THREE.Texture | null } = HORIZON.cards,
): THREE.Mesh {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute([-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0], 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  const at = new Float32Array(list.length * 4),
    uv = new Float32Array(list.length * 4),
    k = new Float32Array(list.length * 4),
    w = new Float32Array(list.length);
  list.forEach((t, i) => {
    const [u0, v0, u1, v1, wide] = t.cell;
    at.set([...t.p, t.h], i * 4);
    uv.set(t.flip ? [u1, v0, u0, v1] : [u0, v0, u1, v1], i * 4);
    k.set([...t.lit, t.shade], i * 4);
    w[i] = wide;
  });
  g.setAttribute("aAt", new THREE.InstancedBufferAttribute(at, 4));
  g.setAttribute("aUv", new THREE.InstancedBufferAttribute(uv, 4));
  g.setAttribute("aK", new THREE.InstancedBufferAttribute(k, 4));
  g.setAttribute("aW", new THREE.InstancedBufferAttribute(w, 1));
  g.instanceCount = list.length;
  const m = new THREE.Mesh(
    g,
    new THREE.ShaderMaterial({
      uniforms: {
        ...airUniforms(a),
        ...DAY_U,
        map,
        on: HORIZON.on,
        lkSky: { value: new THREE.Vector3(...look.sky) },
        lkKey: { value: new THREE.Vector3(...look.key) },
        lkDir: { value: new THREE.Vector3(...look.dir).normalize() },
      },
      side: THREE.DoubleSide,
      vertexShader: /* glsl */ `
        attribute vec4 aAt; attribute vec4 aUv; attribute vec4 aK; attribute float aW;
        varying vec2 vUv; varying vec3 vW; varying vec4 vK; varying vec2 vR; varying float vY;
        void main() {
          vec3 e = cameraPosition - aAt.xyz;
          vec2 to = normalize(e.xz + vec2(1e-4));
          vec3 r = vec3(to.y, 0.0, -to.x);
          float lean = 0.55 * smoothstep(0.15, 0.9, e.y / max(length(e), 0.1));
          vec3 up = normalize(vec3(-to.x * lean, 1.0, -to.y * lean));
          vec3 p = aAt.xyz + r * position.x * aW * aAt.w + up * position.y * aAt.w;
          vUv = mix(aUv.xw, aUv.zy, vec2(position.x + 0.5, position.y));
          vK = aK; vY = position.y;
          // which way this side of the crown looks
          vR = to + r.xz * position.x * 2.4;
          vW = p;
          gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        ${FOG_GLSL}
        ${DAY_GLSL}
        uniform sampler2D map; uniform float on; uniform vec3 lkSky; uniform vec3 lkKey; uniform vec3 lkDir;
        varying vec2 vUv; varying vec3 vW; varying vec4 vK; varying vec2 vR; varying float vY;
        void main() {
          vec4 t = texture2D(map, vUv);
          float d = length(vW - cameraPosition);
          // (twigs average away in the small mips: a lower bar there keeps the crown whole)
          if (on < 0.5 || t.a < mix(0.45, 0.28, smoothstep(60.0, 300.0, d))) discard;
          vec3 n = normalize(vec3(vR.x, 0.55, vR.y));
          vec3 day = (dySky * 0.8 + dyKey.rgb * (0.12 + 0.88 * max(dot(n, dyDir), 0.0))) * 0.62;
          vec3 night = lkSky + lkKey * (0.1 + 0.9 * max(dot(n, lkDir), 0.0));
          vec3 c = t.rgb * (vK.a * mix(day, night, dyKey.w) * (0.72 + 0.28 * smoothstep(0.0, 0.35, vY)) + vK.rgb * dyLamp.x);
          gl_FragColor = vec4(air(c, d), 1.0);
        }`,
    }),
  );
  m.frustumCulled = false;
  m.userData.herd = { card: true, at: "aAt" } satisfies Herd;
  return m;
}
