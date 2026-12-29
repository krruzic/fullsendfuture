// Paint on the ground, for every arena's markings: quads multiplied into the lit floor (dst x paint), in one draw.
//  - lines, dashes and hazard stripes are not pictures: each quad carries its own measures in metres, and the shader works
//    out how much of a pixel the line covers. Sharp at the bumper, no stairs at a glancing angle, thin far away;
//  - arrows, words and numbers come from the arena's atlas of glyphs, their edges sharpened where a texel is larger than
//    a pixel;
//  - wear is a pattern of its own, read from the noise texture and so filtered like any other: chips (more at the edges),
//    patches scrubbed thin by tyres, hair cracks. A chipped place keeps a trace of its paint;
//  - rubber: a car's two tracks along a line, fading in and out.
import * as THREE from "three";
import { RAW } from "./caps.ts";
import { noiseTexture } from "./noise.ts";

/** Room round a line for the pixels it covers in part (m). */
const ROOM = 0.12;
const SOLID = 1,
  OPEN = 2,
  HATCH = 3,
  RUBBER = 4;
const CORNERS: [number, number][] = [
  [0, 0],
  [1, 0],
  [1, 1],
  [0, 0],
  [1, 1],
  [0, 1],
];
type Col = THREE.Color | number[];

export class Paint {
  private pos: number[] = [];
  private uv: number[] = [];
  private col: number[] = [];
  private loc: number[] = [];
  private kind: number[] = [];

  /** `glyphs`: what the atlas's cells x cells squares hold, `inset` of its width left out round each. */
  constructor(
    private glyphs: string[],
    private cells: number,
    private inset = 0.008,
  ) {}

  /**
   * A mark on a flat: centre c, half its width r, half its height u (world vectors), a colour (times k). `glyph`: one of
   * the atlas's, or "solid" (a line, a box), "open" (a piece of a longer line: its ends meet the next one's), "hatch"
   * (hazard stripes, "bump": broad ones). wear 0: none, for soft things (stains, smears).
   */
  add(c: number[], r: number[], u: number[], glyph: string, col: Col, k = 1, wear = 1): void {
    const hw = Math.hypot(...r),
      hh = Math.hypot(...u);
    this.patch(
      (s, t) => {
        const a = s * 2 - 1,
          b = t * 2 - 1;
        return [c[0] + r[0] * a + u[0] * b, c[1] + r[1] * a + u[1] * b, c[2] + r[2] * a + u[2] * b];
      },
      1,
      1,
      hw,
      hh,
      glyph,
      col,
      k,
      wear,
    );
  }

  /** The same over a curved place: f(s, t), 0..1 from left to right and up, in nu x nv pieces; hw, hh its half sizes. */
  patch(
    f: (s: number, t: number) => number[],
    nu: number,
    nv: number,
    hw: number,
    hh: number,
    glyph: string,
    col: Col,
    k = 1,
    wear = 1,
  ): void {
    const drawn = glyph === "solid" || glyph === "open" || glyph === "hatch" || glyph === "bump";
    const kind = !drawn ? 0 : glyph === "solid" ? SOLID : glyph === "open" ? OPEN : HATCH;
    // (whole stripes along the longer side, so that a row of these runs on from one to the next)
    const long = 2 * Math.max(hw, hh);
    const want = Math.min(1, Math.max(0.45, 2 * Math.min(hw, hh))) * (glyph === "bump" ? 1.7 : 1);
    const pitch = kind === HATCH ? long / Math.max(1, Math.round(long / want)) : 0;
    const es = drawn ? ROOM / (2 * hw) : 0,
      et = drawn && kind !== OPEN && kind !== HATCH ? ROOM / (2 * hh) : 0;
    const i = drawn ? 0 : this.glyphs.indexOf(glyph);
    const n = this.cells,
      m = this.inset,
      d = 1 / n - 2 * m;
    const u0 = (i % n) / n + m,
      v0 = Math.floor(i / n) / n + m;
    const [cr, cg, cb] = Array.isArray(col) ? col : [col.r, col.g, col.b];
    // (a line's room is across it: a hatch in a row has its neighbours beside it)
    const ax = kind === HATCH && hw >= hh ? 0 : es,
      ay = kind === HATCH && hw >= hh ? ROOM / (2 * hh) : et;
    for (let a = 0; a < nu; a++)
      for (let b = 0; b < nv; b++)
        for (const [x, y] of CORNERS) {
          const s = (a + x) / nu,
            t = (b + y) / nv;
          const S = s * (1 + 2 * ax) - ax,
            T = t * (1 + 2 * ay) - ay;
          this.pos.push(...f(S, T));
          this.uv.push(u0 + d * s, 1 - (v0 + d * (1 - t)));
          this.col.push(cr * k, cg * k, cb * k, wear);
          // (a row of stripes goes on past this piece's end)
          this.loc.push(
            (S * 2 - 1) * hw,
            (T * 2 - 1) * hh,
            ay && kind === HATCH ? 1e3 : hw,
            ax && kind === HATCH ? 1e3 : hh,
          );
          this.kind.push(kind, pitch);
        }
  }

  /** The rubber of a car that went along these points (x, z pairs), `half` of its marks' width with room; `k`: how much. */
  rubber(line: number[], y: number, k: number, half = 1.05): void {
    // (rounded: the points are metres apart)
    const P: [number, number][] = [];
    const n = line.length / 2;
    const at = (i: number): [number, number] => {
      const j = Math.max(0, Math.min(n - 1, i));
      return [line[j * 2], line[j * 2 + 1]];
    };
    for (let i = 0; i < n - 1; i++)
      for (let q = 0; q < 3; q++) {
        const t = q / 3;
        const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
        const mix = (o: 0 | 1) =>
          0.5 *
          (2 * b[o] +
            (c[o] - a[o]) * t +
            (2 * a[o] - 5 * b[o] + 4 * c[o] - d[o]) * t * t +
            (3 * b[o] - a[o] - 3 * c[o] + d[o]) * t * t * t);
        P.push([mix(0), mix(1)]);
      }
    P.push(at(n - 1));
    const run = [0];
    for (let i = 1; i < P.length; i++) run.push(run[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]));
    const total = run[run.length - 1];
    const side = P.map((_, i) => {
      const a = P[Math.max(0, i - 1)],
        b = P[Math.min(P.length - 1, i + 1)];
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      return [(b[1] - a[1]) / l, -(b[0] - a[0]) / l];
    });
    for (let i = 0; i < P.length - 1; i++)
      for (const [x, y1] of CORNERS) {
        const j = i + y1,
          s = (x * 2 - 1) * half;
        this.pos.push(P[j][0] + side[j][0] * s, y, P[j][1] + side[j][1] * s);
        this.uv.push(0, 0);
        this.col.push(0.42, 0.42, 0.43, k);
        this.loc.push(s, run[j], half, total);
        this.kind.push(RUBBER, 0);
      }
  }

  geometry(): THREE.BufferGeometry {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(this.pos, 3));
    geo.setAttribute("uv", new THREE.Float32BufferAttribute(this.uv, 2));
    geo.setAttribute("color", new THREE.Float32BufferAttribute(this.col, 4));
    geo.setAttribute("aLoc", new THREE.Float32BufferAttribute(this.loc, 4));
    geo.setAttribute("aKind", new THREE.Float32BufferAttribute(this.kind, 2));
    return geo;
  }
}

/** How much of the pixels round x stripes of half the period cover (x in periods, w a pixel's width in them); and what a
 * line covers of a pixel. Shared with src/view/rampWear.ts. */
export const COVER_GLSL = /* glsl */ `
float lineIn(float d, float h, float px) { return clamp(min(d + px * 0.5, h) - max(d - px * 0.5, -h), 0.0, px) / px; }
float half1(float x) { return floor(x) * 0.5 + min(fract(x), 0.5); }
float stripes(float x, float w) { w = max(w, 1e-4); return (half1(x + 0.5 * w) - half1(x - 0.5 * w)) / w; }
float wide(float v) { return length(vec2(dFdx(v), dFdy(v))) + 1e-5; }
// paint left where the noise f is over the worn share w; far off, where a chip is less than a pixel, the share itself
float left(float f, float w, float px) {
  float th = mix(0.24, 0.76, w), s = 0.018 + 0.24 * clamp(px / 0.07, 0.0, 1.0);
  return smoothstep(th - s, th + s, f);
}`;

export interface PaintLook {
  /** How worn, 0..1 (default 1). */
  wear?: number;
  /** Chalk or dust: the edges this soft (m), the chips crumbled. */
  soft?: number;
  /** Where the ground is torn up (the Stadium's map: red ruts, blue churned soil) and its width (m): the paint goes. */
  torn?: { map: THREE.Texture; size: number };
}

export function paintMesh(paint: Paint, atlas: THREE.Texture, fogDensity: number, look: PaintLook = {}): THREE.Mesh {
  const mat = new THREE.ShaderMaterial({
    defines: { ...(look.soft ? { CHALK: "" } : {}), ...(look.torn ? { TORN: "" } : {}) },
    uniforms: {
      map: { value: atlas },
      tNoise: { value: noiseTexture() },
      fogDensity: { value: fogDensity },
      uWear: { value: new THREE.Vector2(look.wear ?? 1, look.soft ?? 0) },
      tTorn: { value: look.torn?.map ?? null },
      uTorn: { value: 1 / (look.torn?.size ?? 1) },
    },
    vertexShader: `attribute vec4 color; attribute vec4 aLoc; attribute vec2 aKind;
      varying vec2 vUv; varying vec4 vC; varying vec4 vL; flat varying vec2 vK; varying float vD; varying vec3 vW;
      void main(){ vUv = uv; vC = color; vL = aLoc; vK = aKind; vW = position;
        vec4 mv = modelViewMatrix * vec4(position, 1.0); vD = -mv.z; gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `${RAW}uniform sampler2D map; uniform sampler2D tNoise; uniform float fogDensity; uniform vec2 uWear;
      #ifdef TORN
      uniform sampler2D tTorn; uniform float uTorn;
      #endif
      varying vec2 vUv; varying vec4 vC; varying vec4 vL; flat varying vec2 vK; varying float vD; varying vec3 vW;
      ${COVER_GLSL}
      void main(){
        vec2 px = vec2(wide(vL.x), wide(vL.y));
        #ifdef CHALK
        px = sqrt(px * px + uWear.y * uWear.y);
        #endif
        vec2 gx = dFdx(vUv), gy = dFdy(vUv), w = vW.xz + vW.y * vec2(1.7, 1.3);
        float str = wide((vL.x + vL.y) / max(vK.y, 0.01));
        vec4 n1 = texture2D(tNoise, w / 9.7), n2 = texture2D(tNoise, w / 2.3 + 0.31);
        float n3 = texture2D(tNoise, w / 0.83 + 0.17).g;
        float a = 0.0, edge = 1.0;
        if (vK.x > 3.5) {
          // rubber: two ribbed tracks, laid down here and there
          float s = abs(vL.x) - 0.74 - 0.05 * sin(vL.y * 0.11 + vL.w);
          a = 1.0 - smoothstep(0.09, 0.14 + px.x, abs(s));
          a *= mix(1.0, 0.72 + 0.28 * cos(s * 105.0), clamp(1.2 - px.x / 0.025, 0.0, 1.0));
          a *= smoothstep(0.3, 0.62, texture2D(tNoise, vec2(vL.x * 0.05 + vL.w * 0.37, vL.y / 37.0)).r) * (0.75 + 0.5 * n2.g);
          a *= smoothstep(0.0, 7.0, vL.y) * smoothstep(0.0, 7.0, vL.w - vL.y) * vC.a;
        } else {
          if (vK.x < 0.5) {
            vec2 size = vec2(textureSize(map, 0));
            float texels = max(length(gx * size), length(gy * size));
            a = textureGrad(map, vUv, gx, gy).a;
            #ifndef CHALK
            if (vC.a > 0.001) a = clamp((a - 0.5) * max(1.0, 1.0 / texels) + 0.5, 0.0, 1.0);
            #endif
          } else {
            a = lineIn(vL.x, vL.z, px.x);
            edge = vL.z - abs(vL.x);
            if (vK.x < 1.5 || vK.x > 2.5) { a *= lineIn(vL.y, vL.w, px.y); edge = min(edge, vL.w - abs(vL.y)); }
            if (vK.x > 2.5) a *= stripes((vL.x + vL.y) / vK.y, str);
          }
          float k = vC.a * uWear.x, m = max(px.x, px.y);
          // scrubbed thin where tyres run, chipped through here and there and along the edges, cracked with the ground
          float scrub = smoothstep(0.42, 0.78, n1.g * 0.6 + n1.r * 0.4);
          float worn = k * (0.17 + 0.3 * scrub + 0.16 * exp(-max(edge, 0.0) / 0.025));
          float f = n2.b * 0.45 + n3 * 0.33 + n2.g * 0.22;
          #ifdef CHALK
          float stay = smoothstep(worn - 0.2, worn + 0.42, f);
          #else
          float stay = mix(1.0, left(f, worn, m), step(0.001, k));
          float crack = (1.0 - smoothstep(0.008, 0.02 + m * 0.5, abs(n2.g - 0.5))) * smoothstep(0.5, 0.62, n1.r) * clamp(1.3 - m / 0.05, 0.0, 1.0);
          stay *= 1.0 - 0.75 * crack * min(k, 1.0);
          #endif
          a *= mix(1.0 - 0.88 * min(k, 1.0), 1.0, stay) * (1.0 - k * (0.06 + 0.2 * scrub));
          #ifdef TORN
          vec3 torn = texture2D(tTorn, vW.xz * uTorn + 0.5).rgb;
          a *= (1.0 - 0.85 * smoothstep(0.1, 0.5, torn.b * (0.5 + n2.g))) * (1.0 - 0.7 * torn.r);
          #endif
        }
        a = clamp(a, 0.0, 1.0) * exp(-fogDensity * vD);
        gl_FragColor = vec4(mix(vec3(1.0), vC.rgb, a), 1.0); }`,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.CustomBlending,
    blendSrc: THREE.DstColorFactor,
    blendDst: THREE.ZeroFactor,
    blendEquation: THREE.AddEquation,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
  });
  const mesh = new THREE.Mesh(paint.geometry(), mat);
  mesh.renderOrder = 2;
  mesh.matrixAutoUpdate = false;
  mesh.frustumCulled = false;
  return mesh;
}
