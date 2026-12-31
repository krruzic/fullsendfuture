// A street's upper storeys: window bays as geometry, one drawn many times (the blocks round the Station). A bay is its piece of wall
// with an opening in it, the reveal, a sill, a head, sash bars; behind the glass the ray goes on into a room (lit or not, blinds,
// furniture against the light), so one looks in and past the frame as one walks by.
import * as THREE from "three";
import { DAY_GLSL, DAY_ON_GLSL, DAY_U } from "../day/relight.ts";
import type { Herd } from "../herds.ts";
import { ENV_GLSL, envL, envUniforms, type EnvLayer } from "./envTex.ts";
import { INSIDE, ROOM_GLSL, roomCount, roomOf } from "../interiors.ts";
import { airUniforms, FOG_GLSL, HASH_GLSL, type Air, type V3 } from "./kit.ts";

export interface Bay {
  /** Its foot on the left, as one stands before it. */
  p: V3;
  n: [number, number];
  w: number;
  h: number;
  col: V3;
  trim: V3;
  tex: EnvLayer;
  seed: number;
}
/** [across, up]: a share of the bay's size and metres on top of it; out of the wall (m). */
type C = [au: number, ou: number, ay: number, oy: number, d: number];
const PART = { wall: 0, trim: 1, sash: 2, glass: 3 };

function shape(lite: boolean): { at: number[]; d: number[]; nor: number[] } {
  const at: number[] = [],
    d: number[] = [],
    nor: number[] = [];
  const quad = (q: C[], n: V3, part: number) => {
    for (const i of [0, 1, 2, 0, 2, 3]) {
      at.push(...q[i].slice(0, 4));
      d.push(q[i][4], part);
      nor.push(...n);
    }
  };
  const L: [number, number] = [0, 0.78],
    R: [number, number] = [1, -0.78],
    B: [number, number] = [0, 0.95],
    T: [number, number] = [1, -0.55],
    A: [number, number] = [0, 0],
    Z: [number, number] = [1, 0];
  const c = (u: [number, number], y: [number, number], e: number): C => [...u, ...y, e];
  const flat = (
    u0: [number, number],
    u1: [number, number],
    y0: [number, number],
    y1: [number, number],
    e: number,
    p: number,
  ) => quad([c(u0, y0, e), c(u1, y0, e), c(u1, y1, e), c(u0, y1, e)], [0, 0, 1], p);
  const add = (a: [number, number], v: number): [number, number] => [a[0], a[1] + v];
  flat(A, L, A, Z, 0, PART.wall);
  flat(R, Z, A, Z, 0, PART.wall);
  flat(L, R, A, B, 0, PART.wall);
  flat(L, R, T, Z, 0, PART.wall);
  const deep = -0.34;
  quad([c(L, B, 0), c(L, B, deep), c(L, T, deep), c(L, T, 0)], [1, 0, 0], PART.trim);
  quad([c(R, B, deep), c(R, B, 0), c(R, T, 0), c(R, T, deep)], [-1, 0, 0], PART.trim);
  quad([c(L, T, deep), c(R, T, deep), c(R, T, 0), c(L, T, 0)], [0, -1, 0], PART.trim);
  quad([c(L, B, 0), c(R, B, 0), c(R, B, deep), c(L, B, deep)], [0, 1, 0], PART.trim);
  // the sill, the head
  const bar = (
    u0: [number, number],
    u1: [number, number],
    y0: [number, number],
    y1: [number, number],
    e: number,
    p: number,
    under = true,
  ) => {
    flat(u0, u1, y0, y1, e, p);
    quad([c(u0, y1, e), c(u1, y1, e), c(u1, y1, 0), c(u0, y1, 0)], [0, 1, 0], p);
    if (under) quad([c(u0, y0, 0), c(u1, y0, 0), c(u1, y0, e), c(u0, y0, e)], [0, -1, 0], p);
  };
  bar(add(L, -0.14), add(R, 0.14), add(B, -0.2), B, 0.16, PART.trim);
  bar(add(L, -0.2), add(R, 0.2), T, add(T, 0.3), 0.1, PART.trim);
  // a string course at the floor
  bar(A, Z, A, add(A, 0.16), 0.07, PART.trim);
  flat(L, R, B, T, deep + 0.02, PART.glass);
  if (!lite) {
    const f = deep + 0.08,
      t = 0.075;
    flat(L, add(L, t), B, T, f, PART.sash);
    flat(add(R, -t), R, B, T, f, PART.sash);
    flat(L, R, B, add(B, t), f, PART.sash);
    flat(L, R, add(T, -t), T, f, PART.sash);
    flat([0.5, -t / 2], [0.5, t / 2], B, T, f, PART.sash);
    flat(L, R, [0.55, -t / 2], [0.55, t / 2], f + 0.03, PART.sash);
  }
  return { at, d, nor };
}

export function bays(
  list: Bay[],
  a: Air,
  own: { sky: V3; ground: V3; sun: V3; key: V3; foot: number },
  lite: boolean,
  /** The rooms are pictures (src/view/interiors.ts), one to a bay. */
  rooms = false,
): THREE.Mesh {
  const g = new THREE.InstancedBufferGeometry();
  const S = shape(lite);
  g.setAttribute("position", new THREE.Float32BufferAttribute(S.nor, 3));
  g.setAttribute("aAt", new THREE.Float32BufferAttribute(S.at, 4));
  g.setAttribute("aD", new THREE.Float32BufferAttribute(S.d, 2));
  const inst = (k: number, f: (b: Bay) => number[]) => {
    const v = new Float32Array(list.length * k);
    list.forEach((b, i) => v.set(f(b), i * k));
    return new THREE.InstancedBufferAttribute(v, k);
  };
  g.setAttribute(
    "iP",
    inst(4, (b) => [...b.p, b.w]),
  );
  g.setAttribute(
    "iN",
    inst(4, (b) => [...b.n, b.h, b.seed]),
  );
  g.setAttribute(
    "iC",
    inst(4, (b) => [...b.col, envL(b.tex)]),
  );
  g.setAttribute(
    "iT",
    inst(3, (b) => b.trim),
  );
  g.instanceCount = list.length;
  const box = new THREE.Box3();
  for (const b of list)
    box.expandByPoint(new THREE.Vector3(...b.p)).expandByPoint(new THREE.Vector3(b.p[0], b.p[1] + b.h, b.p[2]));
  g.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
  g.boundingSphere.radius += 5;
  const v3 = (v: V3) => ({ value: new THREE.Vector3(...v) });
  const up = ["living", "kitchen", "bedroom", "office", "dining", "study", "oldkitchen"].map((n) =>
    roomOf("station", n),
  );
  const m = new THREE.ShaderMaterial({
    defines: rooms ? { ROOMS: "" } : {},
    uniforms: {
      ...(rooms ? { inShell: INSIDE.station.shell, inCards: INSIDE.station.cards } : {}),
      ...airUniforms(a),
      ...DAY_U,
      ...envUniforms(),
      ownSky: v3(own.sky),
      ownGround: v3(own.ground),
      ownSun: v3(own.sun),
      ownKey: v3(own.key),
      foot: { value: own.foot },
    },
    vertexShader: /* glsl */ `
      attribute vec4 aAt; attribute vec2 aD; attribute vec4 iP; attribute vec4 iN; attribute vec4 iC; attribute vec3 iT;
      varying vec3 vW; varying vec3 vN; varying vec2 vL; flat varying float vPart; flat varying vec4 vC; flat varying vec3 vT; flat varying vec4 vS; flat varying vec3 vR;
      void main() {
        vec3 r = vec3(iN.y, 0.0, -iN.x), n = vec3(iN.x, 0.0, iN.y);
        vL = vec2(aAt.x * iP.w + aAt.y, aAt.z * iN.z + aAt.w);
        vW = iP.xyz + r * vL.x + vec3(0.0, vL.y, 0.0) + n * aD.x;
        vN = r * position.x + vec3(0.0, position.y, 0.0) + n * position.z;
        vPart = aD.y; vC = iC; vT = iT; vS = vec4(iP.w, iN.z, iN.w, 0.0); vR = r;
        gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      ${FOG_GLSL}
      ${HASH_GLSL}
      ${DAY_GLSL}
      ${DAY_ON_GLSL}
      ${ENV_GLSL}
      #ifdef ROOMS
      ${ROOM_GLSL}
      const vec3 UP[${up.length}] = vec3[${up.length}](${up.map((r) => `vec3(${r.layer}.0, ${r.at.map((z) => z.toFixed(3)).join(", ")})`).join(", ")});
      #endif
      uniform vec3 ownSky; uniform vec3 ownGround; uniform vec3 ownSun; uniform vec3 ownKey; uniform float foot;
      varying vec3 vW; varying vec3 vN; varying vec2 vL; flat varying float vPart; flat varying vec4 vC; flat varying vec3 vT; flat varying vec4 vS; flat varying vec3 vR;
      void main() {
        vec3 n = normalize(vN), v = vW - cameraPosition;
        float d = length(v);
        v /= d;
        int part = int(vPart + 0.5);
        vec2 q = vec2(dot(vW.xz, vR.xz), vW.y);
        vec3 grain = envTex(part == 0 ? vC.a : ${envL("render")}.0, q);
        vec3 zen = mix(dySky, ownSky, dyKey.w), sunC = mix(dyKey.rgb, ownKey, dyKey.w), sunD = mix(dyDir, normalize(ownSun), dyKey.w);
        vec3 L = mix(dayOn(n), ownSky * (0.5 + 0.5 * n.y) + ownGround * (0.5 - 0.5 * n.y) + ownKey * max(dot(n, normalize(ownSun)), 0.0), dyKey.w);
        // (the street's lamps from below)
        L += vec3(1.0, 0.8, 0.55) * dyLamp.x * 0.55 * exp(-max(vW.y - foot, 0.0) / 9.0) * (0.6 + 0.4 * max(-n.y, 0.0)) + 0.012;
        vec3 c;
        if (part == 3) {
          // the room: two bays wide, the ray carried on to whichever of its sides it meets
          float seed = vS.z;
          #ifdef ROOMS
          // (one bay, one room: a picture of it, src/view/interiors.ts)
          float dice = h11(seed * 1.37 + 5.0);
          float lit = step(h11(seed * 0.73 + 1.0), 0.5) * dyLamp.y;
          vec3 tone = mix(vec3(1.0, 0.8, 0.55), vec3(0.95, 0.97, 1.0), step(0.72, h11(seed * 2.9)));
          vec3 size = vec3(vS.x, vS.y - 0.25, 4.6);
          vec3 room = roomSee(vL / size.xy, vec3(dot(v, vR), v.y, max(-dot(v, n), 0.03)) / size, vec4(UP[int(dice * ${up.length - 0.01})], step(0.5, fract(dice * 17.0))), ${roomCount("station")}.0)
            * (tone * lit * 2.6 + zen * 0.45);
          #else
          vec2 id = vec2(floor(seed * 0.5), 0.0);
          float side = seed - id.x * 2.0;
          float lit = step(h21(vec2(id.x, 3.0)), 0.5) * dyLamp.y;
          vec3 tone = mix(vec3(1.0, 0.76, 0.46), vec3(0.88, 0.95, 1.0), step(0.72, h21(vec2(id.x, 7.0))));
          vec3 rd = vec3(dot(v, vR), v.y, max(-dot(v, n), 0.03));
          vec3 p = vec3(vL.x + side * vS.x, vL.y, 0.0);
          float rw = vS.x * 2.0, ch = vS.y - 0.25, deep = 5.5;
          float tx = rd.x > 0.0 ? (rw - p.x) / rd.x : -p.x / min(rd.x, -1e-4);
          float ty = rd.y > 0.0 ? (ch - p.y) / rd.y : -p.y / min(rd.y, -1e-4);
          float t = max(min(tx, min(ty, deep / rd.z)), 0.0);
          vec3 h = p + rd * t;
          vec3 paper = mix(vec3(0.5, 0.42, 0.32), vec3(0.32, 0.4, 0.38), h21(vec2(id.x, 5.0)));
          vec3 see;
          vec2 lampAt = h.xz - vec2(rw, deep) * 0.5;
          if (t == ty && rd.y > 0.0) see = vec3(0.62) + 2.2 * exp(-dot(lampAt, lampAt) * 3.0) * lit;
          else if (t == ty) see = vec3(0.2, 0.13, 0.08) * (0.8 + 0.4 * step(0.5, fract(h.x * 3.0)));
          else {
            see = paper * (0.75 + 0.25 * smoothstep(0.0, 1.0, h.y));
            // a picture, a door, a shelf on the back wall
            if (t != tx) {
              float k = h21(vec2(id.x, 13.0));
              vec2 pic = abs(vec2(h.x - rw * (0.25 + 0.5 * k), h.y - 1.7)) - vec2(0.5, 0.36);
              see = mix(see, mix(vec3(0.1, 0.16, 0.2), vec3(0.4, 0.2, 0.1), k), step(max(pic.x, pic.y), 0.0));
              vec2 dr = abs(vec2(h.x - rw * (0.8 - 0.55 * k), h.y - 1.05)) - vec2(0.45, 1.05);
              see = mix(see, vec3(0.16, 0.1, 0.06), step(max(dr.x, dr.y), 0.0));
            }
          }
          // a table and a chair before it, against the light
          vec3 fp = p + rd * (1.9 / rd.z);
          if (1.9 / rd.z < t) {
            float k = h21(vec2(id.x, 17.0)), x = fp.x - rw * (0.3 + 0.4 * k);
            float solid = max(step(abs(x), 0.8) * step(abs(fp.y - 0.74), 0.05), step(abs(abs(x) - 0.7), 0.05) * step(fp.y, 0.74));
            solid = max(solid, step(abs(x - 1.15), 0.24) * step(fp.y, 0.5) + step(abs(x - 1.36), 0.04) * step(fp.y, 1.0));
            see = mix(see, vec3(0.05, 0.035, 0.025), clamp(solid, 0.0, 1.0));
          }
          float fall = 1.0 / (1.0 + 0.09 * dot(h - vec3(rw * 0.5, ch, deep * 0.5), h - vec3(rw * 0.5, ch, deep * 0.5)));
          vec3 room = see * (tone * lit * 2.1 * fall + zen * 0.22 * exp(-h.z * 0.45));
          #endif
          // a blind part of the way down, a curtain at each side
          float bl = step(0.62, h11(seed * 1.7)) * step(vS.y - 0.55 - (vS.y - 1.5) * (0.15 + 0.55 * h11(seed * 2.3)), vL.y);
          float cu = step(0.4, h11(seed * 3.1)) * step(vS.x * 0.5 - 0.78 - 0.34 - 0.06 * sin(vL.y * 2.0 + seed), abs(vL.x - vS.x * 0.5));
          vec3 cloth = mix(vec3(0.42, 0.38, 0.3), vec3(0.3, 0.12, 0.09), step(0.6, h11(seed * 5.3)));
          room = mix(room, cloth * (0.8 + 0.2 * sin(vL.x * 40.0)) * (L * 0.35 + tone * lit * 0.55), max(bl, cu));
          float fr = 0.05 + 0.95 * pow(1.0 - max(-dot(v, n), 0.0), 4.5);
          vec3 r = reflect(v, normalize(n + (vec3(h11(seed * 7.0), h11(seed * 9.0), h11(seed * 4.0)) - 0.5) * 0.04));
          vec3 up = mix(hazeCol, zen * 0.85, smoothstep(0.0, 0.5, r.y));
          vec3 refl = mix(hazeCol * 0.22 + zen * 0.05, up, smoothstep(0.1, 0.16, r.y)) + sunC * pow(max(dot(r, sunD), 0.0), 260.0) * 2.0;
          c = room * (1.0 - fr) * 0.85 + refl * (fr + 0.05);
        } else {
          vec3 alb = part == 0 ? vC.rgb : part == 1 ? vT : mix(vec3(0.5, 0.48, 0.43), vec3(0.05, 0.08, 0.07), step(0.5, h11(floor(vC.r * 97.0) + 2.0)));
          // rain down from the sills, dirt in the reveals
          float run = part == 0 ? 0.82 + 0.3 * n2(vec2(q.x * 1.6, q.y * 0.16)) : 1.0;
          c = alb * grain * L * run * (part == 1 && n.z * n.z + n.x * n.x < 0.5 ? 0.8 : 1.0);
        }
        gl_FragColor = vec4(air(c, d), 1.0);
      }`,
  });
  m.userData.day = "none";
  const o = new THREE.Mesh(g, m);
  // (its place is its foot at one end; sills and heads stand out by less than half a metre)
  const most = (k: "w" | "h") => list.reduce((s, b) => Math.max(s, b[k]), 0);
  o.userData.herd = { at: "iP", r: most("w") + 0.5, y0: -0.5, y1: most("h") + 0.5 } satisfies Herd;
  o.userData.day = "none";
  return o;
}
