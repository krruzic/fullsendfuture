// Traffic, and cars standing about, outside an arena: the game's own parked cars (parkedCars.ts: its file, its atlas) in the
// surroundings' light. One draw a body; they come with the dressing, a little after the arena.
import * as THREE from "three";
import { assetUrl, dressing } from "../assets.ts";
import { DAY_GLSL, DAY_ON_GLSL, DAY_U } from "../day/relight.ts";
import type { Herd } from "../herds.ts";
import { loadImage } from "../images.ts";
import type { Body } from "../parkedAt.ts";
import { airUniforms, FOG_GLSL, HASH_GLSL, type Air, type V3 } from "./kit.ts";

export interface CityCar {
  body: Body;
  /** Drives p0 -> p1 and round again (`speed` lengths a second), or stands at p0 facing p1. */
  p0: V3;
  p1: V3;
  speed: number;
  phase: number;
  paint: V3;
  second?: V3;
  /** parkedAt.ts: 1 taxi sign, 2 roof rails, 8 lettering, 16 roof box. */
  has?: number;
  wheel?: number;
  plate?: number;
  firm?: number;
  dirt?: number;
  /** 0 off, 1 on. */
  lamps?: number;
}
const CELL = 304 / 2048,
  PLATE = 178 / 2048;
type Head = Record<Body, { near: [number, number, number]; far: [number, number, number] }>;

export function cityCars(
  list: CityCar[],
  a: Air,
  time: { value: number },
  own: { sky: V3; ground: V3; sun: V3; key: V3; foot: number },
  near: boolean,
  lite: boolean,
): THREE.Group {
  const root = new THREE.Group();
  if (typeof document === "undefined" || !list.length) return root;
  const map = { value: null as THREE.Texture | null };
  const v3 = (v: V3) => ({ value: new THREE.Vector3(...v) });
  const m = new THREE.ShaderMaterial({
    uniforms: {
      ...airUniforms(a),
      ...DAY_U,
      time,
      map,
      ownSky: v3(own.sky),
      ownGround: v3(own.ground),
      ownSun: v3(own.sun),
      ownKey: v3(own.key),
      foot: { value: own.foot },
    },
    vertexShader: /* glsl */ `
      attribute float aKind; attribute vec3 aP0; attribute vec3 aP1; attribute vec4 aA; attribute vec4 iP; attribute vec4 iS; attribute vec4 iW;
      uniform float time;
      varying vec2 vAt; varying vec3 vL; varying vec3 vW; varying vec3 vN; flat varying vec4 vPaint; flat varying vec4 vSecond;
      void main() {
        float t = fract(time * aA.x + aA.y);
        vec3 o = aA.x != 0.0 ? mix(aP0, aP1, t) : aP0;
        float s = aA.x != 0.0 ? smoothstep(0.0, 0.012, t) * smoothstep(1.0, 0.988, t) : 1.0;
        vec3 f = normalize(vec3(aP1.x - aP0.x, 0.0, aP1.z - aP0.z)), r = vec3(f.z, 0.0, -f.x);
        float row = floor(aKind / 16.0 + 0.01), part = aKind - row * 16.0;
        if (part > 0.5 && (int(aA.z + 0.5) >> int(part - 0.5) & 1) != 1) s = 0.0;
        vAt = uv;
        if (row > 2.5) vAt += vec2(mod(iW.z, 2.0), floor(iW.z * 0.5) * 0.5) * ${CELL.toFixed(6)};
        else if (row > 1.5) vAt.x += iW.y * ${PLATE.toFixed(6)};
        else if (row > 0.5) vAt += vec2(mod(iW.x, 2.0), floor(iW.x * 0.5)) * ${CELL.toFixed(6)};
        vL = position; vW = o + (r * position.x + vec3(0.0, position.y, 0.0) + f * position.z) * s;
        vN = r * normal.x + vec3(0.0, normal.y, 0.0) + f * normal.z;
        vPaint = iP; vSecond = vec4(iS.rgb, aA.w);
        gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      ${FOG_GLSL}
      ${HASH_GLSL}
      ${DAY_GLSL}
      ${DAY_ON_GLSL}
      uniform sampler2D map; uniform vec3 ownSky; uniform vec3 ownGround; uniform vec3 ownSun; uniform vec3 ownKey; uniform float foot;
      varying vec2 vAt; varying vec3 vL; varying vec3 vW; varying vec3 vN; flat varying vec4 vPaint; flat varying vec4 vSecond;
      void main() {
        vec4 A = texture2D(map, vAt);
        float second = min(A.g, A.b), paint = A.g - second, glass = A.b - second, lamp = A.a, other = max(1.0 - paint - glass - second - lamp, 0.0);
        bool nose = vL.z > 0.0;
        vec3 alb = paint * A.r * vPaint.rgb + second * A.r * vSecond.rgb + glass * A.r * vec3(0.022, 0.027, 0.032)
          + lamp * A.r * (nose ? vec3(0.42, 0.44, 0.47) : vec3(0.3, 0.012, 0.01)) + other * A.r * A.r * vec3(0.8);
        float low = smoothstep(0.75, 0.12, vL.y) * (0.2 + vPaint.a * 0.8);
        alb = mix(alb, vec3(0.13, 0.105, 0.078), low * (1.0 - glass) * 0.8);
        vec3 n = normalize(vN), v = vW - cameraPosition;
        float d = length(v);
        v /= d;
        vec3 zen = mix(dySky, ownSky, dyKey.w), sunC = mix(dyKey.rgb, ownKey, dyKey.w), sunD = mix(dyDir, normalize(ownSun), dyKey.w);
        vec3 L = mix(dayOn(n), ownSky * (0.5 + 0.5 * n.y) + ownGround * (0.5 - 0.5 * n.y) + ownKey * max(dot(n, normalize(ownSun)), 0.0), dyKey.w);
        L += vec3(1.0, 0.82, 0.58) * dyLamp.x * (0.12 + 0.5 * max(n.y, 0.0));
        L *= mix(0.35, 1.0, smoothstep(0.0, 0.6, vL.y));
        float shine = clamp(paint + second + glass + lamp, 0.0, 1.0) * (1.0 - low);
        float fr = shine * (0.05 + 0.75 * pow(1.0 - max(-dot(n, v), 0.0), 4.0) + 0.06 * glass);
        vec3 r = reflect(v, n);
        vec3 refl = mix(hazeCol * 0.3, mix(hazeCol, zen, smoothstep(0.0, 0.5, r.y)), smoothstep(-0.05, 0.1, r.y)) + sunC * pow(max(dot(r, sunD), 0.0), 90.0) * 1.5;
        vec3 c = alb * L * (1.0 - fr) + refl * fr;
        c += lamp * A.r * A.r * vSecond.a * dyLamp.x * (nose ? vec3(2.6, 2.3, 1.8) : vec3(1.6, 0.05, 0.02));
        gl_FragColor = vec4(air(c, d), 1.0);
      }`,
  });
  m.userData.day = "none";
  const load = async (): Promise<void> => {
    const [file, tex] = await Promise.all([
      fetch(assetUrl("models/arena/parked.bin")).then((r) => {
        if (!r.ok) throw new Error(`parked.bin: ${r.status}`);
        return r.arrayBuffer();
      }),
      loadImage(`models/arena/parked${lite ? "_lo" : ""}.webp`, { flipY: false, aniso: 8, arena: true }),
    ]);
    map.value = tex;
    const n = new DataView(file).getUint32(0, true);
    const head = JSON.parse(new TextDecoder().decode(new Uint8Array(file, 4, n))) as Head;
    for (const body of new Set(list.map((c) => c.body))) {
      const mine = list.filter((c) => c.body === body);
      const [at, nv, ni] = head[body][near ? "near" : "far"],
        o = 4 + n + at;
      const p = new Int16Array(file, o, nv * 4),
        pos = new Float32Array(nv * 3),
        kind = new Float32Array(nv);
      for (let i = 0; i < nv; i++) {
        for (let k = 0; k < 3; k++) pos[i * 3 + k] = p[i * 4 + k] / 1000;
        kind[i] = p[i * 4 + 3];
      }
      const g = new THREE.InstancedBufferGeometry();
      g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
      g.setAttribute("aKind", new THREE.BufferAttribute(kind, 1));
      g.setAttribute("normal", new THREE.BufferAttribute(new Int8Array(file, o + nv * 8, nv * 4), 4, true));
      g.setAttribute("uv", new THREE.BufferAttribute(new Uint16Array(file, o + nv * 12, nv * 2), 2, true));
      g.setIndex(new THREE.BufferAttribute(new Uint16Array(file, o + nv * 16, ni), 1));
      const inst = (name: string, k: number, f: (c: CityCar) => number[]) => {
        const v = new Float32Array(mine.length * k);
        mine.forEach((c, i) => v.set(f(c), i * k));
        g.setAttribute(name, new THREE.InstancedBufferAttribute(v, k));
      };
      inst("aP0", 3, (c) => c.p0);
      inst("aP1", 3, (c) => c.p1);
      inst("aA", 4, (c) => [c.speed, c.phase, c.has ?? 0, c.lamps ?? 0]);
      inst("iP", 4, (c) => [...c.paint, c.dirt ?? 0.2]);
      inst("iS", 4, (c) => [...(c.second ?? c.paint), 0]);
      inst("iW", 4, (c) => [c.wheel ?? 0, c.plate ?? 0, c.firm ?? 0, 0]);
      g.instanceCount = mine.length;
      const box = new THREE.Box3();
      for (const c of mine)
        (box.expandByPoint(new THREE.Vector3(...c.p0)), c.speed && box.expandByPoint(new THREE.Vector3(...c.p1)));
      g.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
      g.boundingSphere.radius += 4;
      const o3 = new THREE.Mesh(g, m);
      // (whichever way it is turned)
      let r = 0,
        y0 = 0,
        y1 = 0;
      for (let i = 0; i < nv; i++) {
        r = Math.max(r, Math.hypot(pos[i * 3], pos[i * 3 + 2]));
        y0 = Math.min(y0, pos[i * 3 + 1]);
        y1 = Math.max(y1, pos[i * 3 + 1]);
      }
      o3.userData.herd = { r, y0, y1, time } satisfies Herd;
      o3.userData.day = "none";
      root.add(o3);
    }
  };
  dressing(load()).catch((e: unknown) => console.error("no cars in the street:", e));
  return root;
}
