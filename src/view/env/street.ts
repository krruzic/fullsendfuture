// The street kit (shared by the city arenas' surroundings; docs/handoff/street-kit.md): what a street seen from
// above or from a deck edge is made of. A plan of straight roads (main streets, an avenue with a planted median,
// alleys, driveways) drives everything so the pieces agree with each other:
//  - streetGround: the ground as one shader (asphalt with lanes, centre lines, parking bays, stop lines, zebra
//    crossings, kerbs with rounded corners, paved pavements, plots), lit by the plan's street lamps as pools of
//    light, by extra point lights and by the shopfronts of the buildings on it; crisp at any distance (analytic AA).
//  - lampPosts / signals / tree / busStop / bin: street furniture for a Builder, standing where the shader lights.
//  - vehicles: low-poly saloons, taxis, vans and buses (one instanced draw, lit by the same lamps) that drive the
//    roads or stand parked; trafficFlow fills the roads with platoons on a green wave (cross streets never meet in a
//    junction) and returns the head / tail lamp sprites that ride on the cars.
// Deco only. Right-hand traffic. A road along x at z = c has u = x, v = z - c; along z at x = c: u = z, v = x - c.
import * as THREE from "three";
import type { Herd } from "../herds.ts";
import {
  airUniforms,
  HASH_GLSL,
  lin,
  mul,
  rng,
  type Air,
  type Builder,
  type Lamp,
  type Spark,
  type V3,
} from "./kit.ts";
import { as, ENV_GLSL, envL, envUniforms } from "./envTex.ts";
import { DAY_GLSL, DAY_ON_GLSL, DAY_U } from "../day/relight.ts";

export const RoadKind = { Main: 0, Avenue: 1, Alley: 2, Drive: 3 } as const;
export interface Road {
  axis: "x" | "z";
  /** The centre line's z (axis x) or x (axis z). */
  c: number;
  t0: number;
  t1: number;
  /** Half the carriageway (m): Main 8 (two lanes a side + parking), Avenue 11 (median, two lanes, parking). */
  hw: number;
  kind: number;
  /** Lamp spacing along the road (0 = none) and the first lamp's u. */
  gap?: number;
  off?: number;
}
export interface StreetPlan {
  y: number;
  roads: Road[];
  /** Lamp height over the street (m), colour x strength, ambient light on the ground. */
  lampH: number;
  lamp: V3;
  amb: V3;
  /** Extra point pools on the ground: wall lamps, entrances (xyz, radius; colour). */
  points?: { p: V3; r: number; col: V3 }[];
  /** Building footprints [x0, z0, x1, z1]: their shopfronts light the pavement. */
  rects?: [number, number, number, number][];
  shop?: V3;
  /** A hillside: the ground's height at (x, z) instead of `y` (furniture and lamps stand on it; the ground mesh
   * follows it; vehicles ride it through the `lift` GLSL given to vehicles()). */
  height?: (x: number, z: number) => number;
}
const NR = 28,
  NL = 28,
  NB = 40;

/** World position of (u, v) on a road, h above the street. */
export function onRoad(plan: StreetPlan, r: Road, u: number, v: number, h = 0): V3 {
  const x = r.axis === "x" ? u : r.c + v,
    z = r.axis === "x" ? r.c + v : u;
  return [x, (plan.height ? plan.height(x, z) : plan.y) + h, z];
}
/** Is (x, z) on a carriageway (within m of one)? */
export function onCarriageway(plan: StreetPlan, x: number, z: number, m = 0): boolean {
  return plan.roads.some((r) => {
    const u = r.axis === "x" ? x : z,
      v = (r.axis === "x" ? z : x) - r.c;
    return Math.abs(v) < r.hw + m && u > r.t0 - m && u < r.t1 + m;
  });
}
/** Every lamp of the plan: [luminaire position, the post's foot, the road]. */
export function planLamps(plan: StreetPlan, within = 1e9): { p: V3; foot: V3; road: Road; side: number }[] {
  const out: { p: V3; foot: V3; road: Road; side: number }[] = [];
  for (const r of plan.roads) {
    if (!r.gap) continue;
    const off = r.off ?? 0;
    for (let u = off + Math.ceil((r.t0 + 4 - off) / r.gap) * r.gap; u < r.t1 - 4; u += r.gap) {
      for (const s of [-1, 1]) {
        const p = onRoad(plan, r, u, s * (r.hw - 1.2), plan.lampH),
          foot = onRoad(plan, r, u, s * (r.hw + 0.9));
        if (Math.hypot(p[0], p[2]) > within) continue;
        // not in a crossing street or an alley's mouth
        if (
          plan.roads.some(
            (o) => o !== r && o.axis !== r.axis && onCarriageway({ ...plan, roads: [o] }, foot[0], foot[2], 1),
          )
        )
          continue;
        out.push({ p, foot, road: r, side: s });
        if (r.kind === RoadKind.Avenue)
          out.push({
            p: onRoad(plan, r, u, s * 3.2, plan.lampH),
            foot: onRoad(plan, r, u, s * 0.01),
            road: r,
            side: -s,
          });
      }
    }
  }
  return out;
}
/** The plan's lamps as Builder bake lamps (what stands on the street gets their light). */
export function bakeLamps(plan: StreetPlan, within: number, k = 1.6): Lamp[] {
  const out: Lamp[] = planLamps(plan, within).map((l) => ({ p: l.p, col: mul(plan.lamp, k), r: 9, down: true }));
  for (const q of plan.points ?? []) out.push({ p: q.p, col: mul(q.col, k * 0.6), r: q.r });
  return out;
}

function streetUniforms(plan: StreetPlan) {
  const A: THREE.Vector4[] = [],
    B: THREE.Vector4[] = [];
  if (plan.roads.length > NR) throw new Error(`street plan: ${plan.roads.length} roads (max ${NR})`);
  for (let i = 0; i < NR; i++) {
    const r = plan.roads[i];
    A.push(r ? new THREE.Vector4(r.c, r.t0, r.t1, r.hw) : new THREE.Vector4());
    B.push(r ? new THREE.Vector4(r.axis === "x" ? 0 : 1, r.kind, r.gap ?? 0, r.off ?? 0) : new THREE.Vector4());
  }
  const pts = (plan.points ?? []).slice(0, NL),
    rects = (plan.rects ?? []).slice(0, NB);
  const PL: THREE.Vector4[] = [],
    PC: THREE.Vector3[] = [],
    RC: THREE.Vector4[] = [];
  for (let i = 0; i < NL; i++) {
    const q = pts[i];
    PL.push(q ? new THREE.Vector4(q.p[0], q.p[1], q.p[2], q.r) : new THREE.Vector4());
    PC.push(q ? new THREE.Vector3(...q.col) : new THREE.Vector3());
  }
  for (let i = 0; i < NB; i++) RC.push(rects[i] ? new THREE.Vector4(...rects[i]) : new THREE.Vector4());
  return {
    stA: { value: A },
    stB: { value: B },
    stN: { value: plan.roads.length },
    stPL: { value: PL },
    stPC: { value: PC },
    stNL: { value: pts.length },
    stRect: { value: RC },
    stNB: { value: rects.length },
    stAmb: { value: new THREE.Vector3(...plan.amb) },
    stLamp: { value: new THREE.Vector3(...plan.lamp) },
    stShop: { value: new THREE.Vector3(...(plan.shop ?? [0, 0, 0])) },
    stY: { value: plan.y },
    stH: { value: plan.lampH },
  };
}

const STREET_GLSL = /* glsl */ `
#define NR ${NR}
#define NL ${NL}
#define NB ${NB}
uniform vec4 stA[NR]; uniform vec4 stB[NR]; uniform int stN;
uniform vec4 stPL[NL]; uniform vec3 stPC[NL]; uniform int stNL;
uniform vec4 stRect[NB]; uniform int stNB;
uniform vec3 stAmb; uniform vec3 stLamp; uniform vec3 stShop; uniform float stY; uniform float stH;
// light from the street lamps (a pair every gap m, luminaires over the lane edge; the avenue's median carries
// two more) and the extra points, at world point w
vec3 stLight(vec3 w) {
  vec3 L = vec3(0.0);
  float h = max(stY + stH - w.y, 1.5);
  for (int i = 0; i < NR; i++) {
    if (i >= stN) break;
    vec4 A = stA[i], B = stB[i];
    if (B.z <= 0.0) continue;
    bool ax = B.x < 0.5;
    float u = ax ? w.x : w.z, v = (ax ? w.z : w.x) - A.x;
    if (abs(v) > A.w + 40.0 || u < A.y - 30.0 || u > A.z + 30.0) continue;
    float lu = floor((u - B.w) / B.z + 0.5) * B.z + B.w;
    float du = u - lu, e = A.w - 1.2;
    vec2 dv = vec2(v - e, v + e);
    vec2 f = pow(1.0 + (du * du + dv * dv) / (h * h), vec2(-1.5));
    float s = f.x + f.y;
    if (B.y > 0.5 && B.y < 1.5) {
      dv = vec2(v - 3.2, v + 3.2);
      f = pow(1.0 + (du * du + dv * dv) / (h * h), vec2(-1.5));
      s += f.x + f.y;
    }
    // (past a road's end its lamps fade: they were cut off in a straight line across the square there)
    L += stLamp * s * (1.0 - smoothstep(6.0, 30.0, max(A.y - u, u - A.z)));
  }
  for (int i = 0; i < NL; i++) {
    if (i >= stNL) break;
    vec3 d = w - stPL[i].xyz;
    L += stPC[i] * pow(1.0 + dot(d, d) / (stPL[i].w * stPL[i].w), -1.5);
  }
  return L;
}`;

/** Lamps in a damp road: the street lamps mirrored at world point w (r = the reflected view ray): a streak toward the
 * eye under each, wider the farther the mirrored ray has gone. */
const GLINT_GLSL = /* glsl */ `
vec3 stGlint(vec3 w, vec3 r, float rough) {
  if (r.y < 0.02) return vec3(0.0);
  float t = stH / r.y;
  vec2 q = w.xz + r.xz * t;
  float s2 = pow(0.6 + rough * t, 2.0);
  vec3 L = vec3(0.0);
  for (int i = 0; i < NR; i++) {
    if (i >= stN) break;
    vec4 A = stA[i], B = stB[i];
    if (B.z <= 0.0) continue;
    bool ax = B.x < 0.5;
    float u = ax ? q.x : q.y, v = (ax ? q.y : q.x) - A.x;
    if (abs(v) > A.w + 12.0 || u < A.y - 12.0 || u > A.z + 12.0) continue;
    float du = u - (floor((u - B.w) / B.z + 0.5) * B.z + B.w), e = A.w - 1.2;
    vec2 dv = vec2(v - e, v + e);
    vec2 f = exp(-(du * du + dv * dv) / s2);
    L += stLamp * (f.x + f.y);
  }
  return L * min(1.0, 2.5 / s2 + 0.12);
}`;

/** The ground: quads over `rects` ([x0, z0, x1, z1], outside the play space) at the plan's height. One draw. */
export function streetGround(
  plan: StreetPlan,
  rects: [number, number, number, number][],
  air: Air,
  /** On a hillside (plan.height varying along z only): the z values where the slope changes. */
  breaks: number[] = [],
): THREE.Mesh {
  const pos: number[] = [];
  const H = (x: number, z: number) => (plan.height ? plan.height(x, z) : plan.y);
  for (const [x0, z0, x1, z1] of rects) {
    const zs = [z0, ...breaks.filter((z) => z > z0 && z < z1).sort((a, b) => a - b), z1];
    for (let i = 0; i < zs.length - 1; i++) {
      const za = zs[i],
        zb = zs[i + 1];
      pos.push(
        x0,
        H(x0, za),
        za,
        x0,
        H(x0, zb),
        zb,
        x1,
        H(x1, zb),
        zb,
        x0,
        H(x0, za),
        za,
        x1,
        H(x1, zb),
        zb,
        x1,
        H(x1, za),
        za,
      );
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.computeBoundingSphere();
  const m = new THREE.Mesh(
    g,
    new THREE.ShaderMaterial({
      uniforms: { ...airUniforms(air), ...streetUniforms(plan), ...envUniforms(), ...DAY_U },
      vertexShader: /* glsl */ `
        varying vec3 vW;
        void main() { vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
      fragmentShader: /* glsl */ `
        uniform vec3 fogCol; uniform vec3 hazeCol; uniform float fogDensity;
        vec3 air(vec3 c, float d) {
          float f = 1.0 - exp(-fogDensity * max(d - 8.0, 0.0));
          return mix(c, mix(fogCol, hazeCol, smoothstep(120.0, 600.0, d)), f);
        }
        ${HASH_GLSL}
        ${ENV_GLSL}
        ${STREET_GLSL}
        ${GLINT_GLSL}
        ${DAY_GLSL}
        varying vec3 vW;
        // how much of [a, b] a pixel of width w centred on x covers
        float band(float x, float a, float b, float w) { return clamp((min(b, x + 0.5 * w) - max(a, x - 0.5 * w)) / w, 0.0, 1.0); }
        void main() {
          vec2 p = vW.xz;
          // (the materials' grain, sampled before the branches)
          vec3 gRoad = envTex(${envL("asphalt")}.0, p), gPave = envTex(${envL("terrace")}.0, p), gLawn = envTex(${envL("grass")}.0, p);
          float aa = max(length(vec2(dFdx(p.x), dFdy(p.x))), length(vec2(dFdx(p.y), dFdy(p.y)))) + 1e-4;
          float d1 = 1e9, d2 = 1e9; vec2 q1 = vec2(0.0), q2 = vec2(0.0); vec4 A1 = vec4(0.0), B1 = vec4(0.0), A2 = vec4(0.0), B2 = vec4(0.0);
          for (int i = 0; i < NR; i++) {
            if (i >= stN) break;
            vec4 A = stA[i], B = stB[i];
            bool ax = B.x < 0.5;
            float u = ax ? p.x : p.y, v = (ax ? p.y : p.x) - A.x;
            float sd = max(abs(v) - A.w, max(A.y - u, u - A.z));
            if (sd < d1) { d2 = d1; q2 = q1; A2 = A1; B2 = B1; d1 = sd; q1 = vec2(u, v); A1 = A; B1 = B; }
            else if (sd < d2) { d2 = sd; q2 = vec2(u, v); A2 = A; B2 = B; }
          }
          // the kerb line: the carriageways' union with rounded corners where two streets meet
          bool small = B1.y > 1.5 || B2.y > 1.5;
          float R = small ? 2.0 : 5.0;
          float dr = d1;
          if (d1 > 0.0 && d2 < R && B1.x != B2.x) { vec2 k = vec2(R - d1, R - d2); if (k.x > 0.0 && k.y > 0.0) dr = R - length(k); }
          int kind = int(B1.y + 0.5);
          float n0 = n2(p * 0.045), n1 = n2(p * 0.37 + 11.0), n3 = n2(p * 2.3 + 5.0), n4 = n2(p * 9.0);
          vec3 alb;
          float u = q1.x, v = q1.y, av = abs(v), hw = A1.w;
          if (dr < 0.0) {
            // ---- asphalt: mottled, patched, sealed cracks, polished wheel tracks, manholes
            float tone = 0.8 + 0.3 * n0 + 0.2 * (n1 - 0.5) + 0.12 * (n3 - 0.5) + 0.1 * (n4 - 0.5) * (1.0 - smoothstep(0.02, 0.2, aa));
            alb = vec3(0.066, 0.068, 0.075) * tone * gRoad;
            if (kind == 2) alb = vec3(0.085, 0.087, 0.092) * tone * gRoad;
            vec2 pc = floor(p / vec2(9.0, 13.0)); float ph = h21(pc + 3.0);
            vec2 pf = fract(p / vec2(9.0, 13.0));
            float ptc = step(0.78, ph) * band(pf.x, 0.15, 0.2 + 0.6 * h21(pc + 9.0), aa / 9.0) * band(pf.y, 0.1, 0.25 + 0.6 * h21(pc + 5.0), aa / 13.0);
            alb *= 1.0 - 0.28 * ptc * (ph > 0.9 ? -0.6 : 1.0);
            float crack = 1.0 - smoothstep(0.0, 0.012 + aa * 0.06, abs(n2(p * 0.21 + 40.0) - 0.5));
            alb *= 1.0 - 0.22 * crack * smoothstep(0.45, 0.6, n0) * smoothstep(0.4, 0.6, n1);
            vec2 mc = floor(p / 23.0); vec2 mp = (mc + 0.25 + 0.5 * vec2(h21(mc), h21(mc + 7.0))) * 23.0;
            float md = length(p - mp);
            alb = mix(alb, vec3(0.05, 0.048, 0.045), band(md, 0.0, 0.42, aa));
            alb = mix(alb, vec3(0.13), band(md, 0.42, 0.5, aa) * 0.7);
            // the second road as far as markings care (alleys and drives do not interrupt them)
            float far = B2.y > 1.5 ? 99.0 : d2;
            bool xing = d2 < 0.0 && B2.y < 1.5;
            vec3 white = vec3(0.62, 0.62, 0.58), yellow = vec3(0.62, 0.44, 0.07);
            float wear = 0.55 + 0.45 * smoothstep(0.25, 0.6, n2(p * 1.7 + 3.0)) ;
            float paint = 0.0; vec3 pcol = white;
            if (d1 < 0.0 && !xing && kind < 2) {
              float lanes = step(7.5, far);
              float w0 = kind == 1 ? 2.0 : 0.0;        // the avenue's median edge
              float l1 = kind == 1 ? 5.35 : 3.0;       // lane line
              float pk = kind == 1 ? 8.7 : 6.0;        // parking line
              // wheel tracks: two darker, smoother bands a lane
              float lc = av < pk ? (av - w0 < l1 - w0 ? (w0 + l1) * 0.5 : (l1 + pk) * 0.5) : -9.0;
              float tr = exp(-pow((abs(av - lc) - 0.8) / 0.35, 2.0));
              alb *= 1.0 - 0.14 * tr;
              // oil where cars wait
              alb *= 1.0 - 0.22 * exp(-pow((far - 9.0) / 6.0, 2.0)) * exp(-pow((av - lc) / 0.7, 2.0)) * step(far, 30.0);
              if (kind == 0) {
                float cl = band(av, 0.1, 0.22, aa) * lanes;
                if (cl > 0.0) { paint = cl; pcol = yellow; }
              } else {
                // median: kerb and lawn, nosed off before a junction
                float mEnd = smoothstep(7.0, 9.0, far);
                float med = band(av, -1.0, 2.0, aa) * mEnd;
                vec3 lawn = vec3(0.022, 0.04, 0.02) * (0.7 + 0.6 * n1) * gLawn;
                vec3 mk = vec3(0.3, 0.3, 0.29);
                alb = mix(alb, mix(lawn, mk, band(av, 1.7, 2.0, aa)), med);
                paint = band(av, 2.25, 2.37, aa) * lanes; pcol = yellow;
              }
              float dash = band(abs(av - l1), 0.0, 0.07, aa) * band(mod(u, 9.0), 0.0, 3.0, aa) * lanes;
              float park = step(13.0, far) * max(band(abs(av - pk), 0.0, 0.05, aa), band(mod(u, 6.0), 0.0, 0.1, aa) * step(pk, av) * step(av, hw - 0.2));
              // stop line on the approach side, the crossing's bars
              float toX = sign(A2.x - u) * (B1.x < 0.5 ? 1.0 : -1.0);
              float stop = band(far, 5.2, 5.7, aa) * step(0.0, v * toX) * step(w0, av);
              float zebra = band(far, 1.3, 4.3, aa) * band(mod(v + 0.3, 1.2), 0.0, 0.6, aa);
              float wp = max(max(dash, park * 0.8), max(stop, zebra));
              if (wp > paint) { paint = wp; pcol = white; }
            }
            if (kind == 3 && d1 < 0.0) { paint = band(av, 0.0, 0.08, aa); pcol = white; }
            if (kind == 2 && d1 < 0.0) {
              // an alley: a drain channel down the middle, yellow no-parking edges
              alb *= 1.0 - 0.3 * band(av, 0.0, 0.2, aa);
              paint = band(av, hw - 0.45, hw - 0.33, aa) * 0.8; pcol = yellow;
            }
            alb = mix(alb, pcol * wear, paint);
            // the gutter
            alb *= 1.0 - 0.3 * smoothstep(-0.7, 0.0, dr);
          } else {
            // ---- kerb, pavement slabs, then the plot's pavers
            float pw = small ? 1.8 : (kind == 1 ? 6.0 : 5.0);
            float slab = dr < pw ? 0.8 : 1.6;
            vec2 sc = p / slab; vec2 si = floor(sc), sf = fract(sc);
            float jw = clamp(aa / slab, 0.0, 1.0);
            float joint = max(band(sf.x, 0.0, 0.03, jw), band(sf.y, 0.0, 0.03, jw));
            float fade = 1.0 - smoothstep(0.15, 0.5, jw);
            vec3 pav = (dr < pw ? vec3(0.19, 0.19, 0.19) : vec3(0.12, 0.12, 0.125)) * (0.82 + 0.3 * mix(0.5, h21(si), fade)) * (0.85 + 0.3 * n0);
            pav *= 1.0 - 0.4 * joint;
            pav *= (0.9 + 0.2 * n1) * gPave;
            // gum, stains
            pav *= 1.0 - 0.25 * smoothstep(0.7, 0.9, n2(p * 0.8 + 70.0));
            alb = mix(vec3(0.33, 0.33, 0.32) * (0.85 + 0.3 * n3), pav, band(dr, 0.32, 99.0, aa));
          }
          // (by day the sky and the sun, the lamps out: scaled up together the pools bleached the road)
          vec3 L = mix(dySky + dyKey.rgb * max(dyDir.y, 0.0), stAmb, dyKey.w) + stLight(vec3(p.x, stY, p.y)) * dyLamp.x;
          // shopfronts light the pavement in front of them (a patch a front, each its own tone); a dark foot
          for (int i = 0; i < NB; i++) {
            if (i >= stNB) break;
            vec4 r = stRect[i];
            vec2 o = max(max(r.xy - p, p - r.zw), 0.0);
            float dOut = length(o);
            if (dOut > 14.0) continue;
            float along = o.x > o.y ? p.y : p.x;
            float fr = floor(along / 6.25);
            float hsh = h11(fr * 1.3 + float(i) * 7.7);
            vec3 tone = mix(vec3(1.0, 0.8, 0.55), vec3(0.75, 0.9, 1.0), step(0.7, hsh));
            float gap = 0.55 + 0.45 * smoothstep(0.0, 0.25, abs(fract(along / 6.25) - 0.5) * -1.0 + 0.5);
            L += dyLamp.x * stShop * tone * (0.4 + 0.9 * h11(fr * 3.1 + float(i))) * gap * exp(-dOut / 3.2) * step(0.001, dOut);
            L *= 0.55 + 0.45 * smoothstep(0.0, 1.2, dOut);
          }
          vec3 c = alb * L;
          // damp: the lamps stand in the asphalt and the sky lies on it at a slant, in patches (dry on the crowns)
          float dist = length(vW - cameraPosition);
          float wet = dr < 0.0 ? 0.35 + 0.65 * smoothstep(0.35, 0.65, n0 * 0.6 + n1 * 0.4) : 0.3;
          float gl = wet * envGloss(${envL("asphalt")}.0, dr < 0.0 ? gRoad : gPave, dist * 0.6);
          vec3 vd = (vW - cameraPosition) / dist;
          vec3 rd = reflect(vd, normalize(vec3((gRoad.r - 1.0) * 0.05, 1.0, (gRoad.b - 1.0) * 0.05)));
          float fr = 0.05 + 0.95 * pow(1.0 - max(-vd.y, 0.0), 4.0);
          c += gl * (stGlint(vec3(p.x, stY, p.y), rd, 0.1) * dyLamp.x * (0.12 + fr) * 1.6 + hazeCol * fr * mix(0.35, 0.9, dyKey.w));
          gl_FragColor = vec4(air(c, dist), 1.0);
        }`,
    }),
  );
  return m;
}

// ------------------------------------------------------------------------------------------------ furniture

const POLE = as("galv", lin("#30343a"));
/** Street lamps as objects: a tapered post at the kerb, an arm over the lane, the luminaire (lit underneath) and its
 * glow sprite. `within`: only the lamps this close to the origin get a post (the rest only light the ground). */
export function lampPosts(b: Builder, plan: StreetPlan, lights: Spark[], within: number): void {
  const glow = mul(plan.lamp, 2.2 / Math.max(plan.lamp[0], 1e-3));
  for (const l of planLamps(plan, within * 1.7)) {
    const [fx, fy, fz] = l.foot,
      [px, py, pz] = l.p;
    if (Math.hypot(px, pz) > within) {
      lights.push({ p0: [px, py - 0.3, pz], col: mul(glow, 1.1), size: 0.85 });
      continue;
    }
    const dx = px - fx,
      dz = pz - fz;
    const len = Math.hypot(dx, dz) || 1;
    b.bar([fx, fy, fz], [fx, py - 0.9, fz], 0.11, POLE, true);
    b.box(fx, fy, fz, 0.42, 0.9, 0.42, 0, POLE);
    // the arm: up and out to the head
    b.bar([fx, py - 0.9, fz], [fx + dx * 0.3, py - 0.1, fz + dz * 0.3], 0.07, POLE, true);
    b.bar([fx + dx * 0.3, py - 0.1, fz + dz * 0.3], [px, py, pz], 0.06, POLE, true);
    const yaw = Math.atan2(dx / len, dz / len);
    b.box(px, py - 0.14, pz, 0.34, 0.14, 1.0, yaw, lin("#555a62"), { faces: "xXzZY" });
    b.box(px, py - 0.2, pz, 0.26, 0.06, 0.8, yaw, mul(glow, 1.6), { emit: true, faces: "xXzZ" });
    const hx = (dx / len) * 0.4,
      hz = (dz / len) * 0.4,
      wx = (dz / len) * 0.13,
      wz = (-dx / len) * 0.13;
    b.quad(
      [px - hx - wx, py - 0.2, pz - hz - wz],
      [px - hx + wx, py - 0.2, pz - hz + wz],
      [px + hx + wx, py - 0.2, pz + hz + wz],
      [px + hx - wx, py - 0.2, pz + hz - wz],
      mul(glow, 1.8),
      [0, -1, 0],
      { emit: true, sub: 1e3 },
    );
    lights.push({ p0: [px, py - 0.3, pz], col: mul(glow, 1.1), size: 0.85 });
  }
}

/** A tree: trunk, two or three leaf masses with their own tones (lit from below by the lamps through the bake). */
export function tree(b: Builder, x: number, y: number, z: number, R: () => number, s = 1, lod = 0): void {
  const h = (3.4 + R() * 2.0) * s;
  b.bar([x, y, z], [x, y + h, z], 0.14 * s, as("timber", lin("#2e261f")), true);
  // the pit's grate
  if (!lod) b.box(x, y, z, 1.3, 0.04, 1.3, 0, lin("#3a3a3c"), { faces: "Y" });
  const leaf = mul(
    (
      [
        [0.085, 0.14, 0.045],
        [0.11, 0.155, 0.045],
        [0.07, 0.125, 0.055],
        [0.13, 0.15, 0.05],
      ] as V3[]
    )[Math.floor(R() * 4)],
    0.8 + R() * 0.4,
  );
  // a crown of overlapping clumps round a taller middle one, the lower ones in its shade
  const n = lod ? 2 : 5;
  const a0 = R() * 6.28;
  for (let k = 0; k < n; k++) {
    const mid = k === n - 1,
      a = a0 + k * 1.7,
      out = mid ? 0.15 : 0.85 + R() * 0.4;
    const r = (mid ? 1.75 : 1.15 + R() * 0.35) * s * (lod ? 1.25 : 1),
      y0 = y + h - 1.3 * s + (mid ? 0.75 : R() * 0.5) * s;
    const seg = lod ? 6 : 8,
      rows = lod ? 3 : 4;
    const prof: [number, number][] = [];
    for (let q = 0; q <= rows; q++) {
      const t = 0.12 + (q / rows) * 0.8;
      prof.push([r * Math.sin(t * Math.PI) * (0.92 + 0.16 * R()), y0 + r * 0.85 * (1 - Math.cos(t * Math.PI))]);
    }
    b.lathe(x + Math.cos(a) * out * s, z + Math.sin(a) * out * s, prof, seg, as("leaf", mul(leaf, mid ? 1.15 : 0.85)), {
      top: as("leaf", mul(leaf, 1.35)),
    });
  }
}

/** A bus shelter: glass back and end (lit), a roof, a bench, an ad panel; long side along `yaw`. */
export function busStop(b: Builder, x: number, y: number, z: number, yaw: number, lights: Spark[]): void {
  const c = Math.cos(yaw),
    s = Math.sin(yaw);
  const at = (u: number, v: number): [number, number] => [x + u * c + v * s, z - u * s + v * c];
  const steel = lin("#3a3e46");
  for (const u of [-2.1, 2.1]) {
    const [px, pz] = at(u, -0.6);
    b.bar([px, y, pz], [px, y + 2.5, pz], 0.05, steel, true);
  }
  b.box(x, y + 2.5, z, 4.6, 0.12, 1.7, yaw, lin("#4a4e58"));
  const [gx, gz] = at(0, -0.62);
  b.box(gx, y + 0.3, gz, 4.2, 2.0, 0.05, yaw, mul(lin("#9ab8d0"), 0.35), { emit: true });
  const [ax, az] = at(2.15, 0);
  b.box(ax, y + 0.4, az, 0.12, 1.9, 1.3, yaw, mul(lin("#ffe8c0"), 1.5), { emit: true });
  const [bx, bz] = at(-0.4, -0.3);
  b.box(bx, y + 0.45, bz, 2.6, 0.08, 0.4, yaw, as("timber", lin("#6a5a48")));
  // the light under the roof
  b.box(x, y + 2.44, z, 3.6, 0.05, 0.12, yaw, mul(lin("#e8f0ff"), 2), { emit: true, faces: "xXzZ" });
  lights.push({ p0: [x, y + 2.3, z], col: mul(lin("#e8f0ff"), 0.9), size: 0.7 });
}

/** Small things on a pavement: a litter bin, a bench, a planter, a newspaper box, a hydrant. */
export function bits(b: Builder, x: number, y: number, z: number, yaw: number, kind: number): void {
  if (kind === 0) b.box(x, y, z, 0.55, 0.95, 0.55, yaw, lin("#2a3a30"));
  else if (kind === 1) {
    b.box(x, y + 0.4, z, 1.8, 0.08, 0.5, yaw, as("timber", lin("#6a5a48")));
    b.box(x, y, z, 1.6, 0.4, 0.1, yaw, lin("#2a2a2e"));
  } else if (kind === 2) {
    b.box(x, y, z, 1.4, 0.55, 1.4, yaw, lin("#6a6a6c"));
    b.lathe(
      x,
      z,
      [
        [0.5, y + 0.55],
        [0.75, y + 1.0],
        [0.3, y + 1.5],
      ],
      6,
      lin("#2c5a30"),
      { top: lin("#3a6a34") },
    );
  } else if (kind === 3)
    b.box(x, y, z, 0.5, 1.1, 0.45, yaw, lin(["#a83028", "#2850a0", "#c8a030"][Math.floor(Math.abs(x + z)) % 3]));
  else b.box(x, y, z, 0.3, 0.7, 0.3, yaw, lin("#a02820"));
}

/** A skip / dumpster for an alley. */
export function dumpster(b: Builder, x: number, y: number, z: number, yaw: number, col: V3): void {
  b.box(x, y + 0.15, z, 2.0, 1.15, 1.2, yaw, col);
  b.box(x, y + 1.3, z, 2.1, 0.08, 1.3, yaw, lin("#1c1c20"));
}

/** Traffic signals at the junction of two main roads: a mast arm over each approach with a head whose green / red
 * follow the same cycle the traffic flow keeps (`cycle` s, the junction's grid indices i, j). */
export function signals(
  b: Builder,
  plan: StreetPlan,
  rx: Road,
  rz: Road,
  i: number,
  j: number,
  lights: Spark[],
  cycle = TRAFFIC.T,
): void {
  // rx runs along x (at z = rx.c), rz along z (at x = rz.c)
  const y = plan.height ? plan.height(rz.c, rx.c) : plan.y;
  const green: V3 = [0.2, 2.6, 1.0],
    red: V3 = [3.0, 0.15, 0.08];
  const ph = (((i + j) % 2) + 2) % 2;
  for (const [ax, sg] of [
    ["x", 1],
    ["x", -1],
    ["z", 1],
    ["z", -1],
  ] as ["x" | "z", number][]) {
    // traffic heading +u (sg 1) on road `ax` stops before the junction; its mast stands on its right, past the
    // crossing, with the arm reaching back over its lanes
    const along = ax === "x" ? rx : rz,
      cross = ax === "x" ? rz : rx;
    const right = ax === "x" ? sg : -sg; // v side of the lanes heading sg
    const u0 = cross.c - sg * (cross.hw + 1.2),
      v0 = right * (along.hw + 1.0);
    const foot = onRoad(plan, along, u0, v0),
      tip = onRoad(plan, along, u0, right * 2.2, 6.4);
    b.bar(foot, [foot[0], y + 6.6, foot[2]], 0.12, POLE, true);
    b.bar([foot[0], y + 6.5, foot[2]], tip, 0.07, POLE, true);
    for (const vv of [right * 2.4, right * 5.2]) {
      const hp = onRoad(plan, along, u0, vv, 5.5);
      const w = ax === "x" ? 0.3 : 0.42,
        d = ax === "x" ? 0.42 : 0.3;
      b.box(hp[0], hp[1], hp[2], w, 1.1, d, 0, lin("#16181c"));
      const face = onRoad(plan, along, u0 - sg * 0.24, vv, 0);
      // E-W traffic (along x) has green in the first part of the cycle at even (i + j), N-S in the second
      const g0 = ((ax === "x" ? 0 : 0.5) + ph * 0.5) % 1;
      const phase = (-g0 + 2) / 7;
      lights.push({ p0: [face[0], y + 5.72, face[2]], col: green, size: 0.3, blink: 1 / cycle, duty: 0.46, phase });
      lights.push({
        p0: [face[0], y + 6.4, face[2]],
        col: red,
        size: 0.3,
        blink: 1 / cycle,
        duty: 0.54,
        phase: (-g0 - 0.46 + 3) / 7,
      });
    }
  }
}

// ------------------------------------------------------------------------------------------------ vehicles

export const VehicleKind = { Saloon: 0, Van: 1, Bus: 2, Taxi: 3 } as const;
export interface Vehicle {
  /** Drives p0 -> p1 and loops (`speed` lengths a second, `phase` 0..1), or stands at p0 facing p1 (speed 0). */
  p0: V3;
  p1: V3;
  speed: number;
  phase: number;
  kind: number;
  col: V3;
}
export const CAR_PAINT = [
  "#c8ccd0",
  "#e8e8e4",
  "#22252a",
  "#3a3e46",
  "#8a1c1c",
  "#1c3c7a",
  "#56606a",
  "#b8b0a0",
  "#2a5a4a",
  "#101216",
  "#7a7e84",
  "#a84a1c",
].map(lin);

/** A variant's geometry (x forward, y up, z right); aK = base colour + mode (0 plain, 1 the instance's paint,
 * 2 lit, 3 lit only on a taxi). */
function vehicleGeometry(kind: number): { pos: number[]; nor: number[]; k: number[] } {
  const pos: number[] = [],
    nor: number[] = [],
    k: number[] = [];
  const quad = (a: V3, b: V3, c: V3, d: V3, col: number[]) => {
    const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]],
      e2 = [d[0] - a[0], d[1] - a[1], d[2] - a[2]];
    const n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    const l = Math.hypot(n[0], n[1], n[2]) || 1;
    for (const p of [a, b, c, a, c, d]) {
      pos.push(...p);
      nor.push(n[0] / l, n[1] / l, n[2] / l);
      k.push(...col);
    }
  };
  /** A hexahedron: bottom rect (x0..x1, z half w0) at y0, top rect (x2..x3, half w1) at y1; faces coloured. */
  const hull = (
    x0: number,
    x1: number,
    y0: number,
    w0: number,
    x2: number,
    x3: number,
    y1: number,
    w1: number,
    side: number[],
    top: number[],
    front = side,
    back = side,
  ) => {
    const B: V3[] = [
        [x0, y0, -w0],
        [x1, y0, -w0],
        [x1, y0, w0],
        [x0, y0, w0],
      ],
      T: V3[] = [
        [x2, y1, -w1],
        [x3, y1, -w1],
        [x3, y1, w1],
        [x2, y1, w1],
      ];
    quad(T[0], T[3], T[2], T[1], top);
    quad(B[1], T[1], T[2], B[2], front);
    quad(B[3], T[3], T[0], B[0], back);
    quad(B[0], T[0], T[1], B[1], side);
    quad(B[2], T[2], T[3], B[3], side);
  };
  const PAINT = [1, 1, 1, 1],
    GLASS = [0.02, 0.028, 0.04, 0],
    DARK = [0.012, 0.012, 0.014, 0],
    HEAD = [3.2, 2.9, 2.2, 2],
    TAIL = [2.4, 0.1, 0.05, 2],
    SHADOW = [0.0, 0.0, 0.0, 0];
  const lamps = (xf: number, xb: number, y: number, w: number, h = 0.16) => {
    for (const s of [-1, 1]) {
      const z0 = s * (w - 0.42),
        z1 = s * (w - 0.06);
      quad([xf, y, z0], [xf, y + h, z0], [xf, y + h, z1], [xf, y, z1], HEAD);
      quad([xb, y + 0.1, z0], [xb, y + 0.1 + h, z0], [xb, y + 0.1 + h, z1], [xb, y + 0.1, z1], TAIL);
    }
  };
  // (axles: the tyres as one dark block across the car, standing a little proud of the body)
  const wheels = (xs: number[], w: number, r = 0.33) => {
    for (const x of xs) hull(x - r, x + r, 0, w + 0.03, x - r * 0.7, x + r * 0.7, r * 2, w + 0.03, DARK, DARK);
  };
  const shadow = (l: number, w: number) => quad([-l, 0.03, -w], [-l, 0.03, w], [l, 0.03, w], [l, 0.03, -w], SHADOW);
  if (kind === VehicleKind.Saloon) {
    // a saloon (4.4 x 1.8 x 1.4) and, on a taxi, its roof sign
    shadow(2.35, 1.0);
    wheels([-1.35, 1.35], 0.88);
    hull(-2.2, 2.2, 0.26, 0.88, -2.15, 2.1, 0.8, 0.86, PAINT, PAINT);
    hull(-1.55, 0.95, 0.8, 0.82, -1.05, 0.4, 1.36, 0.68, GLASS, PAINT);
    lamps(2.21, -2.21, 0.5, 0.88);
    hull(-0.5, -0.1, 1.36, 0.42, -0.48, -0.12, 1.56, 0.4, [2.6, 2.0, 0.4, 3], [2.6, 2.0, 0.4, 3]);
  } else if (kind === VehicleKind.Van) {
    // a van (5.4 x 2 x 2.5): a box body behind a cab
    shadow(2.9, 1.15);
    wheels([-1.7, 1.75], 1.0, 0.4);
    hull(-2.7, 1.2, 0.5, 1.02, -2.7, 1.2, 2.55, 1.02, [0.82, 0.82, 0.8, 0], [0.7, 0.7, 0.68, 0]);
    hull(1.2, 2.7, 0.4, 0.98, 1.2, 2.2, 1.0, 0.98, PAINT, PAINT);
    hull(1.2, 2.2, 1.0, 0.96, 1.2, 1.75, 1.8, 0.9, GLASS, PAINT);
    lamps(2.71, -2.71, 0.6, 0.98);
  } else {
    // a bus (11.4 x 2.5 x 3.1): lit windows, roof units, a destination sign
    shadow(6.0, 1.4);
    wheels([-3.6, 3.7], 1.24, 0.48);
    hull(-5.7, 5.7, 0.35, 1.26, -5.7, 5.7, 1.45, 1.26, PAINT, PAINT);
    hull(-5.7, 5.7, 1.45, 1.26, -5.7, 5.6, 2.45, 1.24, [1.5, 1.35, 1.0, 2], PAINT, GLASS, [0.6, 0.55, 0.4, 2]);
    hull(-5.7, 5.6, 2.45, 1.24, -5.6, 5.45, 3.05, 1.18, PAINT, [0.75, 0.75, 0.73, 0], [2.6, 1.3, 0.2, 2]);
    hull(-3.4, -1.2, 3.05, 0.8, -3.3, -1.3, 3.3, 0.75, [0.3, 0.3, 0.32, 0], [0.4, 0.4, 0.42, 0]);
    hull(1.2, 3.4, 3.05, 0.8, 1.3, 3.3, 3.3, 0.75, [0.3, 0.3, 0.32, 0], [0.4, 0.4, 0.42, 0]);
    lamps(5.71, -5.71, 0.7, 1.24, 0.2);
  }
  return { pos, nor, k };
}

/** Vehicles: an instanced draw per body (saloons and taxis, vans, buses), lit by the plan's lamps as they pass
 * under them. */
export function vehicles(
  list: Vehicle[],
  plan: StreetPlan,
  air: Air,
  time: { value: number },
  /** GLSL `float envLift(vec3 p)`: the ground's height where a vertex is (vehicles given at y = 0 ride a hillside). */
  lift = "",
  /** The same here, by z. */
  rise?: (z: number) => number,
): THREE.Mesh[] {
  const uniforms = { ...airUniforms(air), ...streetUniforms(plan), ...DAY_U, time };
  const mat = new THREE.ShaderMaterial({
    uniforms,
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      attribute vec4 aK; attribute vec3 aP0; attribute vec3 aP1; attribute vec4 aA; attribute vec3 aC;
      uniform float time;
      varying vec3 vW; varying vec3 vN; varying vec4 vK; varying vec3 vC; varying float vLift;
      ${lift}
      void main() {
        float t = fract(time * aA.x + aA.y);
        vec3 o = aA.x != 0.0 ? mix(aP0, aP1, t) : aP0;
        float s = aA.x != 0.0 ? smoothstep(0.0, 0.012, t) * smoothstep(1.0, 0.988, t) : 1.0;
        vK = aK;
        if (aK.a > 2.5) { if (aA.z < 2.5) s = 0.0; vK.a = 2.0; }
        vec3 f = normalize(vec3(aP1.x - aP0.x, 0.0, aP1.z - aP0.z));
        vec3 r = vec3(-f.z, 0.0, f.x);
        vec3 w = o + (f * position.x + vec3(0.0, position.y, 0.0) + r * position.z) * s;
        vLift = ${lift ? "envLift(w)" : "0.0"};
        w.y += vLift;
        vW = w; vN = f * normal.x + vec3(0.0, normal.y, 0.0) + r * normal.z; vC = aC;
        gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 fogCol; uniform vec3 hazeCol; uniform float fogDensity;
      ${STREET_GLSL}
      ${DAY_GLSL}
      ${DAY_ON_GLSL}
      varying vec3 vW; varying vec3 vN; varying vec4 vK; varying vec3 vC; varying float vLift;
      void main() {
        vec3 n = normalize(vN);
        if (!gl_FrontFacing) n = -n;
        vec3 base = vK.a > 0.5 && vK.a < 1.5 ? vC * vK.rgb : vK.rgb;
        vec3 c;
        if (vK.a > 1.5) c = mix(base * 0.12, base, dyLamp.x);
        else {
          vec3 lamp = stLight(vec3(vW.x, vW.y - vLift, vW.z));
          lamp *= dyLamp.x;
          vec3 L = mix(dayOn(n), stAmb * (0.55 + 0.45 * n.y), dyKey.w) + lamp * (0.22 + 0.78 * max(n.y, 0.0));
          c = base * L;
          // a little sheen on paint and glass facing up: the lamps and the sky in the clear coat
          float up = max(n.y, 0.0);
          c += (lamp * 0.05 + hazeCol * 0.06) * up * step(0.015, base.r + base.b);
        }
        float d = length(vW - cameraPosition);
        float f = 1.0 - exp(-fogDensity * max(d - 8.0, 0.0));
        gl_FragColor = vec4(mix(c, mix(fogCol, hazeCol, smoothstep(120.0, 600.0, d)), f), 1.0);
      }`,
  });
  const out: THREE.Mesh[] = [];
  for (const kind of [VehicleKind.Saloon, VehicleKind.Van, VehicleKind.Bus]) {
    const mine = list.filter((v) => (v.kind === VehicleKind.Taxi ? VehicleKind.Saloon : v.kind) === kind);
    if (!mine.length) continue;
    const G = vehicleGeometry(kind);
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(G.pos, 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(G.nor, 3));
    g.setAttribute("aK", new THREE.Float32BufferAttribute(G.k, 4));
    const n = mine.length;
    const p0 = new Float32Array(n * 3),
      p1 = new Float32Array(n * 3),
      a = new Float32Array(n * 4),
      c = new Float32Array(n * 3);
    mine.forEach((v, i) => {
      p0.set(v.p0, i * 3);
      p1.set(v.p1, i * 3);
      a.set([v.speed, v.phase, v.kind, 0], i * 4);
      c.set(v.col, i * 3);
    });
    g.setAttribute("aP0", new THREE.InstancedBufferAttribute(p0, 3));
    g.setAttribute("aP1", new THREE.InstancedBufferAttribute(p1, 3));
    g.setAttribute("aA", new THREE.InstancedBufferAttribute(a, 4));
    g.setAttribute("aC", new THREE.InstancedBufferAttribute(c, 3));
    g.instanceCount = n;
    const m = new THREE.Mesh(g, mat);
    m.frustumCulled = false;
    m.userData.herd = { r: 6.5, y0: -0.1, y1: 3.5, time, lift: rise } satisfies Herd;
    out.push(m);
  }
  return out;
}

/** The head / tail lamp sprites (and the soft pool the headlights throw on the road) that ride on a vehicle. */
export function vehicleLights(v: Vehicle, out: Spark[], pool = true): void {
  const dx = v.p1[0] - v.p0[0],
    dz = v.p1[2] - v.p0[2];
  const L = Math.hypot(dx, dz) || 1;
  const fx = dx / L,
    fz = dz / L;
  const half = v.kind === VehicleKind.Bus ? 5.75 : v.kind === VehicleKind.Van ? 2.75 : 2.25,
    w = v.kind === VehicleKind.Bus ? 1.0 : 0.64,
    y = v.kind === VehicleKind.Bus ? 0.8 : 0.6;
  const at = (p: V3, f: number, s: number, h: number): V3 => [p[0] + fx * f - fz * s, p[1] + h, p[2] + fz * f + fx * s];
  for (const s of [-w, w]) {
    out.push({
      p0: at(v.p0, half, s, y),
      p1: at(v.p1, half, s, y),
      speed: v.speed,
      phase: v.phase,
      col: [2.3, 2.1, 1.7],
      size: 0.42,
    });
    out.push({
      p0: at(v.p0, -half, s, y + 0.1),
      p1: at(v.p1, -half, s, y + 0.1),
      speed: v.speed,
      phase: v.phase,
      col: [2.4, 0.1, 0.05],
      size: 0.36,
    });
  }
  if (pool)
    out.push({
      p0: at(v.p0, half + 5, 0, 0.3),
      p1: at(v.p1, half + 5, 0, 0.3),
      speed: v.speed,
      phase: v.phase,
      col: [0.11, 0.1, 0.08],
      size: 5.5,
    });
}

/** The traffic's rhythm: every junction of the grid (roads `D` m apart both ways) gives E-W and N-S traffic half
 * of a `T` s cycle each, offset by half a cycle from one junction to the next, and everything drives at D / (T / 2):
 * platoons roll through on green in both directions and never meet a crossing one. */
export const TRAFFIC = { T: 20, D: 150, v: 15 };

function pickVehicle(R: () => number): { kind: number; col: V3 } {
  const k = R();
  if (k < 0.06) return { kind: VehicleKind.Taxi, col: lin("#d8a814") };
  if (k < 0.17) return { kind: VehicleKind.Van, col: CAR_PAINT[Math.floor(R() * CAR_PAINT.length)] };
  if (k < 0.21) return { kind: VehicleKind.Bus, col: lin(["#b83020", "#2a5aa0", "#d8d4c8"][Math.floor(R() * 3)]) };
  return { kind: VehicleKind.Saloon, col: CAR_PAINT[Math.floor(R() * CAR_PAINT.length)] };
}

/** Moving traffic on one road between u = a and u = b (b - a a multiple of 2 D), in the lanes at |v| = `lanes`:
 * platoons timed to the green wave of junction column / row (`x0`, `z0`: a junction of the grid). `fill` 0..1. */
export function trafficFlow(
  plan: StreetPlan,
  r: Road,
  a: number,
  b: number,
  lanes: number[],
  grid: { x0: number; z0: number },
  fill: number,
  seed: number,
  cars: Vehicle[],
  lights: Spark[],
): void {
  const { T, D, v } = TRAFFIC;
  const P = 2 * D,
    L = b - a;
  const R = rng(seed);
  // this road's index across the grid, and a junction along it
  const idx = Math.round((r.c - (r.axis === "x" ? grid.z0 : grid.x0)) / D);
  const ref = r.axis === "x" ? grid.x0 : grid.z0;
  // E-W passes its reference junction (index 0 along it) in [idx T/2, idx T/2 + w); N-S half a cycle later
  const t0 = ((idx % 2) * T) / 2 + (r.axis === "x" ? 0 : T / 2);
  const slots = 5,
    step = 1.25;
  for (const dir of [1, -1])
    for (let m = 0; m < Math.round(L / P); m++)
      for (const [li, lane] of lanes.entries())
        for (let k = 0; k < slots; k++) {
          if (R() > fill) continue;
          const pick = pickVehicle(R);
          // buses keep to the kerb lane and need room
          if (pick.kind === VehicleKind.Bus && (li !== lanes.length - 1 || k === 0)) pick.kind = VehicleKind.Saloon;
          const tau = t0 + 0.9 + k * step + (li % 2) * 0.5 + (R() - 0.5) * 0.35;
          const dist = dir > 0 ? ref - a : b - ref;
          const s = ((((dist - v * tau) % P) + P) % P) + m * P;
          const side = (r.axis === "x" ? 1 : -1) * dir * lane;
          const p0 = onRoad(plan, r, dir > 0 ? a : b, side),
            p1 = onRoad(plan, r, dir > 0 ? b : a, side);
          const car: Vehicle = { p0, p1, speed: v / L, phase: s / L, ...pick };
          cars.push(car);
          vehicleLights(car, lights);
        }
}

/** Cars parked along a road's kerbs between u0 and u1 (every bay with probability `fill`), clear of junctions. */
export function parkedCars(
  plan: StreetPlan,
  r: Road,
  u0: number,
  u1: number,
  fill: number,
  R: () => number,
  cars: Vehicle[],
  sides = [-1, 1],
): void {
  const v = r.hw - 1.05;
  for (let u = Math.ceil(u0 / 6) * 6 + 3; u < u1; u += 6)
    for (const s of sides) {
      if (R() > fill) continue;
      const p = onRoad(plan, r, u, s * v);
      // clear of crossings (13 m: where the bays stop) and other roads' mouths
      if (plan.roads.some((o) => o !== r && onCarriageway({ ...plan, roads: [o] }, p[0], p[2], o.kind >= 2 ? 2 : 14)))
        continue;
      const pick = pickVehicle(R);
      if (pick.kind === VehicleKind.Bus || pick.kind === VehicleKind.Taxi) pick.kind = VehicleKind.Saloon;
      const dir = (r.axis === "x" ? 1 : -1) * s;
      const q = onRoad(plan, r, u + dir, s * v);
      cars.push({ p0: p, p1: q, speed: 0, phase: 0, ...pick });
    }
}
