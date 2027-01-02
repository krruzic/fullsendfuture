// Dropped land mines: the generated `landmine` model (public/models/weapons/weapons.glb: a squat gunmetal puck with a
// domed top, hazard band, trigger prongs, an owner-coloured ring (mask r) and a lamp (mask g)) with its six spikes
// as a separate part that pops out once it lands; a simple lathed stand-in until the models load. Instanced (body,
// spikes) plus one additive halo per lamp. The lamp is per view: hostile mines tick amber while arming, then blink
// red, faster as an enemy car closes in; a mine that can't hurt the viewer (their own, a teammate's) glows a calm
// green. One from a car leaves its dropper as it was held there (src/view/weapons.ts), turning flat and growing to full
// size as it falls; one from the sky tumbles. It lands flush on slopes with a squash and settle, and lays a soft contact shadow.
// More light on one, to be seen from further off: mineGlow.ts.
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { World } from "../../sim/world.ts";
import { sizeOf } from "../../sim/world.ts";
import { rearMountOf } from "../../sim/mounts.ts";
import { landmineModel, MINE_HELD, MINE_POSE } from "../weapons.ts";
import { MINE_LOOKS, MineGlow, mineColor, mineLook, NONE, ROUND, type MineLight, type ViewU } from "./mineGlow.ts";

const SPIKES_IN = 0.74;
/** What a height in the model (made as a puck, 0.4 m) becomes on the ground: it stands on a foot, its side is twice as
 * tall and its cap a dome, 0.84 m to the top of the lamp. */
const STAND = [
  [-0.04, 0.13],
  [0, 0.14],
  [0.13, 0.38],
  [0.16, 0.43],
  [0.3, 0.71],
  [0.396, 0.84],
];
/** Down flat it is as tall as the puck: in the dropper, in the air, and under a car it doesn't go off for. */
const DOWN = 0.47;

/** The model stood up; its normals with it. */
function stand(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const p = g.getAttribute("position"),
    n = g.getAttribute("normal"),
    v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i);
    let k = 1;
    while (k < STAND.length - 1 && y > STAND[k][0]) k++;
    const [a, b] = [STAND[k - 1], STAND[k]],
      slope = (b[1] - a[1]) / (b[0] - a[0]);
    p.setY(i, a[1] + (y - a[0]) * slope);
    v.fromBufferAttribute(n, i);
    v.y /= slope;
    v.normalize();
    n.setXYZ(i, v.x, v.y, v.z);
  }
  return g;
}

/** `add` in one plain colour of the atlas: that of the vertex of `g` which `score` likes best. */
function join(
  g: THREE.BufferGeometry,
  add: THREE.BufferGeometry[],
  score: (i: number) => number,
): THREE.BufferGeometry {
  const uv = g.getAttribute("uv");
  let best = 0;
  for (let i = 1; i < uv.count; i++) if (score(i) > score(best)) best = i;
  const flat = (h: THREE.BufferGeometry) => {
    const o = h.index ? h.toNonIndexed() : h,
      t = new Float32Array(o.getAttribute("position").count * 2);
    for (let i = 0; i < t.length; i += 2) ((t[i] = uv.getX(best)), (t[i + 1] = uv.getY(best)));
    o.setAttribute("uv", new THREE.BufferAttribute(t, 2));
    return o;
  };
  const own = g.index ? g.toNonIndexed() : g;
  for (const k of Object.keys(own.attributes)) if (!["position", "normal", "uv"].includes(k)) own.deleteAttribute(k);
  return mergeGeometries([own, ...add.map(flat)])!;
}

/** Six horns out of the dome, between the spikes: a mine's outline from any side. */
function horns(): THREE.BufferGeometry[] {
  return Array.from({ length: 6 }, (_, i) =>
    new THREE.ConeGeometry(0.06, 0.32, 7)
      .translate(0, 0.13, 0)
      .rotateZ(-0.86)
      .translate(0.36, 0.59, 0)
      .rotateY((i / 6) * Math.PI * 2),
  );
}
const foot = () => new THREE.CylinderGeometry(0.52, 0.44, 0.17, 20, 1, true).translate(0, 0.07, 0);

function paint(g: THREE.BufferGeometry, hex: string, part = 0): THREE.BufferGeometry {
  const ng = g.index ? g.toNonIndexed() : g;
  ng.deleteAttribute("uv");
  ng.computeVertexNormals();
  const n = ng.getAttribute("position").count;
  const c = new THREE.Color(hex).convertSRGBToLinear();
  const col = new Float32Array(n * 3);
  const prt = new Float32Array(n).fill(part);
  for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3);
  ng.setAttribute("color", new THREE.BufferAttribute(col, 3));
  ng.setAttribute("part", new THREE.BufferAttribute(prt, 1));
  return ng;
}

const lathe = (pts: number[][], seg = 28) =>
  new THREE.LatheGeometry(
    pts.map(([r, y]) => new THREE.Vector2(r, y)),
    seg,
  );

/** Yellow / black hazard chevrons round a lathed band: each triangle by the angle of its centre. */
function hazard(g: THREE.BufferGeometry, n: number): THREE.BufferGeometry {
  const ng = paint(g, "#000000");
  const p = ng.getAttribute("position");
  const c = ng.getAttribute("color");
  const y = new THREE.Color("#ffb400").convertSRGBToLinear();
  const k = new THREE.Color("#141416").convertSRGBToLinear();
  for (let t = 0; t < p.count; t += 3) {
    let ax = 0,
      az = 0,
      ay = 0;
    for (let j = 0; j < 3; j++) {
      ax += p.getX(t + j);
      ay += p.getY(t + j);
      az += p.getZ(t + j);
    }
    const a = Math.atan2(az, ax) + (ay / 3) * 6;
    const on = Math.floor(((a + Math.PI * 4) / (Math.PI * 2)) * n) % 2 === 0;
    for (let j = 0; j < 3; j++) c.setXYZ(t + j, ...((on ? y : k).toArray() as [number, number, number]));
  }
  return ng;
}

function bodyGeometry(): THREE.BufferGeometry {
  const list = [
    paint(
      lathe([
        [0, 0],
        [0.6, 0],
        [0.645, 0.03],
      ]),
      "#3a3e46",
    ),
    hazard(
      lathe(
        [
          [0.645, 0.03],
          [0.645, 0.1],
        ],
        56,
      ),
      16,
    ),
    paint(
      lathe([
        [0.645, 0.1],
        [0.6, 0.13],
        [0.5, 0.135],
      ]),
      "#5a5f68",
    ),
    paint(
      lathe([
        [0.5, 0.135],
        [0.47, 0.16],
        [0.42, 0.215],
        [0.33, 0.262],
        [0.2, 0.29],
        [0, 0.3],
      ]),
      "#6a707a",
    ),
    paint(new THREE.CylinderGeometry(0.1, 0.11, 0.05, 16).translate(0, 0.305, 0), "#16171a"),
  ];
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + 0.5;
    list.push(
      paint(
        new THREE.CylinderGeometry(0.022, 0.03, 0.08, 6).translate(Math.cos(a) * 0.24, 0.29, Math.sin(a) * 0.24),
        "#c8ccd2",
      ),
    );
  }
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const b = new THREE.BoxGeometry(0.05, 0.03, 0.05)
      .rotateY(-a)
      .translate(Math.cos(a) * 0.56, 0.135, Math.sin(a) * 0.56);
    list.push(paint(b, "#9a9ea6"));
  }
  return mergeGeometries(list)!;
}

/** Six radial spikes (base inside the body); scaled in x / z they slide in and out of the side wall. */
function spikeGeometry(): THREE.BufferGeometry {
  const list: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
    const g = new THREE.ConeGeometry(0.055, 0.42, 6).rotateZ(-Math.PI / 2 - 0.12).translate(0.6, 0.04, 0);
    list.push(paint(g.rotateY(a), "#b8bcc4"));
  }
  return mergeGeometries(list)!;
}

/** Part 0 = owner ring (the shoulder ring and a thin band round the side), 1 = the lamp. */
function glowGeometry(): THREE.BufferGeometry {
  return mergeGeometries([
    paint(new THREE.TorusGeometry(0.5, 0.024, 6, 40).rotateX(Math.PI / 2).translate(0, 0.14, 0), "#ffffff", 0),
    paint(new THREE.TorusGeometry(0.647, 0.014, 4, 40).rotateX(Math.PI / 2).translate(0, 0.065, 0), "#ffffff", 0),
    paint(new THREE.SphereGeometry(0.075, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2).translate(0, 0.325, 0), "#ffffff", 1),
  ])!;
}

// shared per-view logic: is this mine safe to the viewer, and the lamp's colour
const LAMP = /* glsl */ `
uniform float uViewer;
uniform float uTime;
uniform float uLook;
attribute vec3 aTeam;
attribute vec4 aState;
vec3 lampColor(out float safe) {
  safe = mod(floor(aState.z / exp2(uViewer) + 0.01), 2.0);
  float blink = aState.x;
  if (aState.y < 1.0) return vec3(1.0, 0.55, 0.12) * (0.25 + 2.2 * blink);
  if (safe > 0.5) return vec3(0.25, 1.0, 0.35) * (uLook > 0.5 ? 0.7 : 0.7 + 0.35 * sin(uTime * 2.6 + aState.w));
  vec3 hot = uLook < 1.5 ? vec3(1.0, 0.1, 0.05) : uLook < 2.5 ? vec3(1.0, 0.45, 0.05) : aTeam;
  return hot * (0.18 + 5.5 * blink);
}`;

function glowMaterial(u: Record<string, THREE.IUniform>): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: u,
    vertexShader: /* glsl */ `${LAMP}
      attribute float part;
      varying vec3 vCol;
      void main() {
        float safe;
        vec3 lamp = lampColor(safe);
        float k = aState.y >= 1.0 && safe < 0.5 ? 1.0 + 0.7 * aState.x : 1.0;
        vCol = part > 0.5 ? lamp : aTeam * 1.6 * k;
        gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `varying vec3 vCol; void main() { gl_FragColor = vec4(vCol, 1.0); }`,
  });
}

function haloMaterial(u: Record<string, THREE.IUniform>): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: u,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `${LAMP}
      varying vec3 vCol;
      varying vec2 vUv;
      void main() {
        float safe;
        vCol = lampColor(safe) * (safe > 0.5 ? 0.3 : 0.42);
        vUv = position.xy;
        vec4 c = modelViewMatrix * instanceMatrix * vec4(0.0, 0.76, 0.0, 1.0);
        float s = max(0.4, -c.z * 0.012);
        c.xy += position.xy * s;
        c.z += 0.3;
        gl_Position = projectionMatrix * c;
      }`,
    fragmentShader: /* glsl */ `varying vec3 vCol; varying vec2 vUv;
      void main() { float d = length(vUv); float a = exp(-d * d * 9.0) * (1.0 - smoothstep(0.7, 1.0, d));
        gl_FragColor = vec4(vCol, a); }`,
  });
}

/** The landmine model's material: the weapons atlas, the mask's ring (r) in the owner's colour and lit from within,
 * the lamp (g) in the per-view lamp colour. */
function modelMaterial(u: Record<string, THREE.IUniform>, map: THREE.Texture, mask: THREE.Texture): THREE.Material {
  const m = new THREE.MeshLambertMaterial({ map });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u, { uMask: { value: mask } });
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", `#include <common>\n${LAMP}\nvarying vec3 vLamp; varying vec3 vRing;`)
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        float safe;
        vLamp = lampColor(safe) * 1.4;
        vRing = aTeam * (aState.y >= 1.0 && safe < 0.5 ? 1.0 + 0.8 * aState.x : 1.0);`,
      );
    sh.fragmentShader = sh.fragmentShader
      .replace(
        "#include <common>",
        "#include <common>\nuniform sampler2D uMask; varying vec3 vLamp; varying vec3 vRing;",
      )
      .replace(
        "#include <map_fragment>",
        `#include <map_fragment>
        vec3 wm = texture2D(uMask, vMapUv).rgb;
        diffuseColor.rgb = mix(diffuseColor.rgb, vRing * diffuseColor.g * 2.0, wm.r);`,
      )
      .replace(
        "#include <emissivemap_fragment>",
        `#include <emissivemap_fragment>
        totalEmissiveRadiance += wm.g * vLamp + wm.r * vRing * 0.9 + diffuseColor.rgb * 0.45
          + vec3(0.12) * pow(1.0 - abs(dot(normal, normalize(vViewPosition))), 3.0);`,
      );
  };
  m.customProgramCacheKey = () => "landmine";
  return m;
}

interface MineState {
  land: number;
  phase: number;
  armed: boolean;
  seen: number;
  q: THREE.Quaternion;
  gy: number;
  n: THREE.Vector3;
  /** Its size in the dropper (0: it came from the sky) and the car's attitude when it left. */
  held: number;
  from: THREE.Quaternion;
  /** The ground round it (MineLight.round), looked up when its light first needs it. */
  round: Float32Array | null;
  /** How far it is pressed down for a car over it, which way it lies, where its rim's heads are (radians). */
  duck: number;
  yaw: number;
  turn: number;
}

const up = new THREE.Vector3(0, 1, 0);
const qa = new THREE.Quaternion();
const qb = new THREE.Quaternion();
const e = new THREE.Euler();
const m4 = new THREE.Matrix4();
const pos = new THREE.Vector3();
const scl = new THREE.Vector3();
const FLAT = new Float32Array(ROUND);
/** A mine goes off for a car whose middle is its `trigger` and this near (World.updateMines). */
const BODY = 0.6;

export interface MineHooks {
  /** Ground under a point: y and normal, or null. */
  ground(x: number, y: number, z: number): { y: number; nx: number; ny: number; nz: number } | null;
  /** The contact shadow (a soft dark disc on the ground). */
  shadow(x: number, y: number, z: number, nx: number, ny: number, nz: number, size: number, alpha: number): void;
  /** The mine just armed (a small flash). */
  armed(x: number, y: number, z: number): void;
  /** It landed (a puff of dust). */
  landed(x: number, y: number, z: number): void;
}

export class MineViews {
  readonly root = new THREE.Group();
  private body: THREE.InstancedMesh;
  private spikes: THREE.InstancedMesh;
  private glow: THREE.InstancedMesh;
  private halo: THREE.InstancedMesh;
  /** As many as the world holds. */
  private cap: number;
  private team: THREE.InstancedBufferAttribute;
  private state: THREE.InstancedBufferAttribute;
  private u: ViewU = {
    uViewer: { value: 0 },
    uTime: { value: 0 },
    uLevel: { value: 1 },
    uPx: { value: 0.002 },
    uLook: { value: 0 },
  };
  private lit: MineGlow | null = null;
  private light: MineLight = {
    ...{ foot: pos, up: new THREE.Vector3(), color: new THREE.Color(), round: FLAT },
    ...{ out: 0, seed: 0, safe: 0, pulse: 0, close: 0, armed: 0, size: 1 },
  };
  /** LOW and MOBILE. */
  private lite = false;
  private st = new Map<number, MineState>();
  private modelled = false;
  private frame = 0;

  constructor(
    private world: World,
    private teamCols: THREE.Color[],
    private trigger: number,
  ) {
    const CAP = (this.cap = world.T.weapons.mine.live);
    this.team = new THREE.InstancedBufferAttribute(new Float32Array(CAP * 3), 3);
    this.state = new THREE.InstancedBufferAttribute(new Float32Array(CAP * 4), 4);
    const lit = new THREE.MeshLambertMaterial({ vertexColors: true, emissive: 0x2a2c30 });
    this.body = new THREE.InstancedMesh(stand(bodyGeometry()), lit, CAP);
    this.spikes = new THREE.InstancedMesh(stand(spikeGeometry()), lit, CAP);
    const gg = stand(glowGeometry());
    gg.setAttribute("aTeam", this.team);
    gg.setAttribute("aState", this.state);
    this.glow = new THREE.InstancedMesh(gg, glowMaterial(this.u), CAP);
    const hg = new THREE.PlaneGeometry(2, 2);
    hg.setAttribute("aTeam", this.team);
    hg.setAttribute("aState", this.state);
    this.halo = new THREE.InstancedMesh(hg, haloMaterial(this.u), CAP);
    this.halo.renderOrder = 6;
    for (const m of [this.body, this.spikes, this.glow, this.halo]) {
      m.frustumCulled = false;
      m.count = 0;
      this.root.add(m);
    }
    this.team.setUsage(THREE.DynamicDrawUsage);
    this.state.setUsage(THREE.DynamicDrawUsage);
    this.relook(trigger);
  }

  /** (at once: its shaders are to be there for the warm-up) */
  setLite(on: boolean): void {
    this.lite = on;
    this.relook(this.trigger);
  }

  /** The way they are lit, made anew when it (or the quality) is another. */
  private relook(trigger: number): void {
    const look = mineLook.now,
      now = this.lit;
    this.u.uLook.value = MINE_LOOKS[look].id;
    if (look === (now?.look ?? "current") && (!now || now.lite === this.lite)) return;
    now?.dispose();
    this.lit = null;
    if (look === "current") return;
    this.lit = new MineGlow(look, this.lite, this.cap, trigger + BODY, this.u, LAMP, this.team, this.state);
    this.root.add(this.lit.root);
  }

  /** The heights of the ground where the ring lies, against the mine's own plane. */
  private round(m: THREE.Vector3Like, s: MineState, r: number, hooks: MineHooks): Float32Array {
    const out = new Float32Array(ROUND),
      X = new THREE.Vector3(s.n.y, -s.n.x, 0).normalize(),
      Z = new THREE.Vector3().crossVectors(X, s.n);
    for (let i = 0; i < ROUND; i++) {
      const a = (i / ROUND) * Math.PI * 2,
        c = Math.cos(a) * r,
        k = Math.sin(a) * r;
      const y = s.gy + X.y * c + Z.y * k;
      const g = hooks.ground(m.x + X.x * c + Z.x * k, y + 0.6, m.z + X.z * c + Z.z * k);
      out[i] = g ? g.y - y : NONE;
    }
    return out;
  }

  /** Swap the stand-in shapes for the generated model once the weapon models have loaded. */
  useModel(): void {
    if (this.modelled) return;
    const lm = landmineModel();
    if (!lm) return;
    this.modelled = true;
    const mat = modelMaterial(this.u, lm.map, lm.mask);
    // (the underside's dark metal)
    const at = lm.body.getAttribute("position"),
      low = (i: number) => -at.getY(i) - 0.1 * Math.hypot(at.getX(i), at.getZ(i));
    for (const [mesh, g] of [
      [this.body, join(stand(lm.body), [foot()], low)],
      [this.spikes, join(stand(lm.spikes), horns(), () => 0)],
    ] as const) {
      g.setAttribute("aTeam", this.team);
      g.setAttribute("aState", this.state);
      mesh.geometry = g;
      mesh.material = mat;
    }
    this.glow.removeFromParent();
    this.glow.visible = false;
  }

  /** The view about to be drawn (car index): picks which mines read as safe. */
  setViewer(i: number, px: number, unit: number): void {
    this.u.uViewer.value = i;
    this.u.uPx.value = px;
    this.u.uLevel.value = unit;
  }

  update(now: number, dt: number, armTime: number, trigger: number, hooks: MineHooks): void {
    const w = this.world;
    this.frame++;
    this.useModel();
    this.relook(trigger);
    this.u.uTime.value = now;
    const lit = this.lit,
      L = this.light;
    const biggest = Math.max(...w.cars.map((c) => c.T.car.size));
    let n = 0;
    for (const m of w.mines) {
      if (n >= this.cap) break;
      const big = sizeOf(m);
      let s = this.st.get(m.id);
      if (!s) {
        s = {
          ...{ land: -1, phase: 0, armed: false, seen: 0, q: new THREE.Quaternion(), gy: 0, n: new THREE.Vector3() },
          ...{ held: 0, from: new THREE.Quaternion(), round: null },
          ...{ duck: 0, yaw: 0, turn: m.id * 2.399 },
        };
        const car = w.cars[m.owner];
        const mount = car && rearMountOf(car.model);
        if (mount) {
          s.held = MINE_HELD * mount.scale * big;
          s.from.copy(car.body.q as THREE.QuaternionLike);
        }
        this.st.set(m.id, s);
      }
      s.seen = this.frame;
      const age = w.time - m.born;
      if (m.resting && s.land < 0) {
        s.land = now;
        const g = hooks.ground(m.pos.x, m.pos.y, m.pos.z);
        s.n.set(g?.nx ?? 0, g?.ny ?? 1, g?.nz ?? 0);
        s.gy = g ? g.y : m.pos.y - 0.12 * big;
        qa.setFromUnitVectors(up, s.n);
        s.yaw = s.held ? heading(s.from) : (m.id * 2.399) % (Math.PI * 2);
        qb.setFromAxisAngle(up, s.yaw);
        s.q.copy(qa).multiply(qb);
        hooks.landed(m.pos.x, s.gy, m.pos.z);
      }
      // nearest car it would go off for: the blink quickens as one closes in
      let near = 1e9,
        over = false;
      for (const c of w.cars) {
        if (!c.alive) continue;
        const b = c.body.pos,
          hostile = w.mods.hostile(m.owner, c);
        // (one it won't go off for drives over it: it folds down, and nobody goes through a tall mine)
        if ((!hostile || age <= armTime) && Math.abs(b.y - m.pos.y) < 2) {
          const v = c.body.vel;
          over ||= Math.hypot(b.x - m.pos.x, b.z - m.pos.z) < 3.4 * big + 0.14 * Math.hypot(v.x, v.z);
        }
        if (!hostile) continue;
        near = Math.min(near, Math.hypot(b.x - m.pos.x, b.y - m.pos.y, b.z - m.pos.z));
      }
      const armed = age > armTime;
      const close = armed ? 1 - smooth(trigger * big + 1, lit ? 30 : 22, near) : 0;
      const rate = armed ? (lit ? 0.6 + (lit.look === "a" ? 1.8 : 4) * close * close : 1.4 + 8 * close) : 6;
      s.duck += ((over ? 1 : 0) - s.duck) * Math.min(1, dt * 16);
      s.turn = (s.turn + dt * Math.PI * 2 * (0.6 + 1.1 * close * close)) % (Math.PI * 2);
      s.phase += rate * dt;
      const p = s.phase % 1;
      let blink = smooth(0, 0.04, p) * (1 - smooth(armed ? 0.22 : 0.3, armed ? 0.36 : 0.5, p));
      if (lit && armed) {
        if (lit.look === "a") blink = Math.max(blip(p, 0), blip(p, 0.24));
        else if (lit.look === "b") blink = 0.22 + 0.4 * close;
        else blink = 0.55 + 0.3 * Math.sin(now * 23 + m.id) * Math.sin(now * 7.3 + m.id * 2) + 0.15 * close;
      }
      let safe = 0;
      w.cars.forEach((c, i) => {
        if (i < 4 && m.owner >= 0 && !w.mods.hostile(m.owner, c)) safe |= 1 << i;
      });
      let flash = 0;
      if (armed && !s.armed) {
        s.armed = true;
        hooks.armed(m.pos.x, m.pos.y, m.pos.z);
      }
      if (s.armed) flash = Math.max(0, 1 - (w.time - m.born - armTime) * 6);

      let spikeK = SPIKES_IN,
        tallK = DOWN;
      const size = s.held ? s.held + (big - s.held) * smooth(0.04, 0.3, age) : big;
      if (s.land < 0 && s.held) {
        qb.copy(s.from).multiply(MINE_POSE);
        qa.setFromAxisAngle(up, heading(s.from));
        qa.copy(qb.slerp(qa, smooth(0.02, 0.28, age)));
        pos
          .set(0, -0.15 * size, 0)
          .applyQuaternion(qa)
          .add(m.pos as THREE.Vector3Like);
        m4.compose(pos, qa, scl.set(size, size * DOWN, size));
      } else if (s.land < 0) {
        // falling: tumbling end over end, centred on its position
        e.set(age * 9 + m.id, m.id * 1.3, age * 5);
        qa.setFromEuler(e);
        pos
          .set(0, -0.15 * big, 0)
          .applyQuaternion(qa)
          .add(m.pos as THREE.Vector3Like);
        scl.set(big, big * DOWN, big);
        m4.compose(pos, qa, scl);
      } else {
        const t = now - s.land;
        // land: squash and settle; spikes pop out with an overshoot after a beat
        const sq = 1 - 0.32 * Math.exp(-t * 9) * Math.cos(t * 26);
        const wide = 1 + (1 - sq) * 0.45;
        const k = clamp01((t - 0.12) / 0.2);
        spikeK = SPIKES_IN + (1 - SPIKES_IN) * (k < 1 ? backOut(k) : 1);
        pos.copy(m.pos as THREE.Vector3).addScaledVector(s.n, -0.12 * big);
        // (it stands up as the spikes come out)
        const j = clamp01((t - 0.08) / 0.26);
        tallK = DOWN + (1 - DOWN) * (j < 1 ? backOut(j) : 1) * (1 - s.duck);
        scl.set(wide, sq * tallK, wide).multiplyScalar(size);
        m4.compose(pos, s.q, scl);
        const sh = 1 - 0.2 * Math.max(0, 1 - t * 4);
        hooks.shadow(pos.x, s.gy, pos.z, s.n.x, s.n.y, s.n.z, 1.9 * sh * big, 0.75);
      }
      this.body.setMatrixAt(n, m4);
      this.glow.setMatrixAt(n, m4);
      this.halo.setMatrixAt(n, m4);
      m4.multiply(new THREE.Matrix4().makeScale(spikeK, 1, spikeK));
      this.spikes.setMatrixAt(n, m4);
      if (lit) {
        const lies = s.land >= 0;
        if (lies && !lit.lite) s.round ??= this.round(m.pos, s, trigger * big + BODY * biggest, hooks);
        L.out = lies ? smooth(0, 1, Math.min((now - s.land) / 0.35, armed ? 1 : age / armTime)) : 0;
        L.up.copy(lies ? s.n : up);
        L.round = s.round ?? FLAT;
        // (A: the rim's heads, as angles in the world: the model is turned by its yaw)
        L.seed = lit.look === "a" ? s.turn - s.yaw : (m.id * 2.399) % 6.283;
        L.pulse = Math.max(blink, flash);
        L.armed = armed ? 1 : age / armTime;
        ((L.safe = safe), (L.close = close), (L.size = size * tallK));
      }
      const tc = m.owner >= 0 ? this.teamCols[(w.cars[m.owner]?.team ?? 0) % this.teamCols.length] : HAZARD;
      this.team.setXYZ(n, tc.r, tc.g, tc.b);
      if (lit) {
        mineColor(lit.look, tc, L.color);
        lit.put(n, L);
        // (the aerial slides out of the body as the light comes up)
        if (lit.part)
          lit.part.setMatrixAt(n, lit.look === "c" ? stretch(this.body, n, 0.3 + 0.7 * L.out) : bodyOf(this.body, n));
      }
      this.state.setXYZW(n, Math.max(blink, flash), armed ? 1 : age / armTime, safe, lit?.look === "a" ? s.turn : m.id);
      n++;
    }
    for (const m of [this.body, this.spikes, this.glow, this.halo]) {
      if (m === this.glow && this.modelled) continue;
      m.count = n;
      m.visible = n > 0 && (m !== this.halo || !lit);
      m.instanceMatrix.needsUpdate = true;
    }
    lit?.end(n);
    this.team.needsUpdate = this.state.needsUpdate = true;
    if (this.frame % 60 === 0) for (const [id, s] of this.st) if (s.seen !== this.frame) this.st.delete(id);
  }
}

const HAZARD = new THREE.Color("#ffb020");

function bodyOf(b: THREE.InstancedMesh, i: number): THREE.Matrix4 {
  b.getMatrixAt(i, m4);
  return m4;
}
const tall = new THREE.Matrix4();
const stretch = (b: THREE.InstancedMesh, i: number, k: number): THREE.Matrix4 =>
  bodyOf(b, i).multiply(tall.makeScale(1, k, 1));

/** Which way a car faces, about the vertical. */
function heading(q: THREE.Quaternion): number {
  return Math.atan2(2 * (q.x * q.z + q.w * q.y), 1 - 2 * (q.x * q.x + q.y * q.y));
}

function smooth(a: number, b: number, x: number): number {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
}

function clamp01(x: number): number {
  return x < 0 ? 0 : x > 1 ? 1 : x;
}

/** One of the beacon's two short blinks, from `at` on (shares of a beat). */
const blip = (p: number, at: number): number => smooth(at, at + 0.03, p) * (1 - smooth(at + 0.07, at + 0.17, p));

function backOut(t: number): number {
  const c = 2.2;
  return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2);
}
