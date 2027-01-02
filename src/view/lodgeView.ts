// What of the Lodge (src/sim/arenas/lodgeDress.ts) is not the arena's own mesh: the rooms behind its windows, the chalets', the
// gondola station's and those of the cabins along the yard's wall (interiors.ts; none on LOW and MOBILE: there the pictures at the back of the
// frames show), and the panes of the gables, which have the real hall behind them. Two draws.
import * as THREE from "three";
import type { ArenaDef } from "../sim/arena.ts";
import { LODGE_OPENINGS } from "../sim/arenas/lodge.ts";
import { Mat } from "../sim/arena.ts";
import { DAY_GLSL, DAY_U } from "./day/relight.ts";
import { Interiors, interiorsOn, type Room, roomOf, Tone } from "./interiors.ts";
import { airUniforms, type Air, FOG_GLSL } from "./env/kit.ts";

type V3 = [number, number, number];
/** Which rooms look out of a window by chance: no library (its shelves came out empty), no landing. */
const ROOMS = ["guest", "sitting", "twin", "supper", "suite", "guest", "bunks", "cafe", "billiards", "twin", "skis", "suite", "range", "boots", "tickets"]; // prettier-ignore
const CREW = ["bunks", "radioroom", "range", "stores", "skis", "supper", "boots"];

export function makeLodgeView(def: ArenaDef, air: Air): THREE.Group {
  const root = new THREE.Group();
  if (interiorsOn()) root.add(rooms(def, air));
  root.add(glass(air));
  return root;
}

function rooms(def: ArenaDef, air: Air): THREE.Mesh {
  const all = new Interiors("lodge");
  const put = (foot: V3, yaw: number, w: number, h: number, lit: number, name: string, flip: boolean, out: number) => {
    const a: V3 = [Math.cos(yaw), 0, -Math.sin(yaw)],
      n: V3 = [Math.sin(yaw), 0, Math.cos(yaw)];
    const W = Math.max(3.3, w + 1.4),
      H = Math.max(2.8, h + 1.3),
      sill = 0.85;
    const r: Room = {
      o: [foot[0] - (a[0] * W) / 2, foot[1] - sill, foot[2] - (a[2] * W) / 2],
      a,
      n,
      w: W,
      h: H,
      d: 3.7,
      ...roomOf("lodge", name),
      flip,
      lit,
      tone: Tone.Own,
    };
    r.at = [Math.min(r.at[0], 0.94), Math.min(r.at[1], 0.96)];
    all.pane(r, (W - w) / 2, sill, (W + w) / 2, sill + h, out);
  };
  LODGE_OPENINGS.windows.forEach((q, i) =>
    put(q.p, (-q.to * Math.PI) / 180, q.w, q.h, q.lit ? 1 : 0.04, ROOMS[q.room % ROOMS.length], i % 2 > 0, 0.012),
  );
  // the cabins' lit windows: a pane on each lens, a room to every 3 m of it
  let k = 0;
  for (const p of def.prims) {
    if (p.t !== "box" || p.mat !== Mat.Glow || p.skin !== "pane" || p.tag !== "yard wall" || p.s[0] < 1) continue;
    const yaw = ((p.yaw ?? 0) * Math.PI) / 180,
      [w, h, d] = p.s;
    const parts = Math.max(1, Math.round(w / 3.2)),
      pw = w / parts;
    for (let i = 0; i < parts; i++) {
      const u = (i - (parts - 1) / 2) * pw;
      const foot: V3 = [
        p.p[0] + Math.cos(yaw) * u + (Math.sin(yaw) * d) / 2,
        p.p[1] - h / 2,
        p.p[2] - Math.sin(yaw) * u + (Math.cos(yaw) * d) / 2,
      ];
      put(foot, yaw, pw, h, 0.95, CREW[k++ % CREW.length], k % 3 === 0, 0.012);
    }
  }
  const m = all.mesh({
    fog: FOG_GLSL + "vec3 fogged(vec3 c, float d) { return air(c, d); }",
    fogU: airUniforms(air) as Record<string, THREE.IUniform>,
    sky: [0.02, 0.03, 0.06],
    gain: [0.7, 3.4],
    gloss: 0.1,
    reveal: 0.07,
  });
  return m;
}

/** The gables' panes: old glass, mostly to be looked through; the sky in it the flatter one looks. */
function glass(air: Air): THREE.Mesh {
  const pos: number[] = [],
    nor: number[] = [],
    uv: number[] = [],
    idx: number[] = [];
  for (const q of LODGE_OPENINGS.panes) {
    const yaw = (-q.to * Math.PI) / 180,
      a = [Math.cos(yaw), -Math.sin(yaw)],
      n = [Math.sin(yaw), Math.cos(yaw)],
      at = pos.length / 3;
    for (const [x, y] of [
      [-0.5, 0],
      [0.5, 0],
      [0.5, 1],
      [-0.5, 1],
    ]) {
      // prettier-ignore
      pos.push(q.p[0] + a[0] * x * q.w, q.p[1] + y * q.h, q.p[2] + a[1] * x * q.w);
      nor.push(n[0], 0, n[1]);
      uv.push(x * q.w, y * q.h);
    }
    idx.push(at, at + 1, at + 2, at, at + 2, at + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  const m = new THREE.Mesh(
    g,
    new THREE.ShaderMaterial({
      uniforms: { ...airUniforms(air), ...DAY_U },
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      vertexShader: /* glsl */ `
        varying vec3 vW; varying vec3 vN; varying vec2 vU;
        void main() { vW = position; vN = normal; vU = uv; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }`,
      fragmentShader: /* glsl */ `
        ${FOG_GLSL}
        ${DAY_GLSL}
        varying vec3 vW; varying vec3 vN; varying vec2 vU;
        void main() {
          vec3 v = vW - cameraPosition; float d = length(v); v /= d;
          float f = abs(dot(v, normalize(vN)));
          float k = 0.05 + 0.6 * pow(1.0 - f, 4.0);
          // (frost in the corners)
          vec2 e = vec2(1.2 - abs(vU.x), min(vU.y, 1.65 - vU.y));
          k += 0.34 * smoothstep(0.34, 0.0, min(e.x, e.y) + 0.1 * sin(vU.x * 23.0) * sin(vU.y * 19.0));
          vec3 sky = mix(dySky * 0.7 + dyKey.rgb * 0.08, vec3(0.05, 0.07, 0.13), dyKey.w);
          gl_FragColor = vec4(air(sky, d), min(k, 0.7));
        }`,
    }),
  );
  m.material.userData.day = "none";
  m.userData.day = "none";
  m.userData.air = true;
  m.renderOrder = 2;
  m.name = "lodge glass";
  return m;
}
