// The hot potato (the rule `bomb`): a cast-iron bomb chained into a cradle on the carrier's boot (model and pictures:
// tools/blender/skin_props.py `bomb`, in the car extras' own material: src/view/skinProps.ts). The countdown is on the thing
// itself: its fuse burns down, the cracks in its shell go from dull red to white, it ticks, faster and faster. Bumped
// across, it leaps to the other car in an arc and lands in the cradle there. Where it is and how hot follows from the match
// state's clock; only its bounce and the fuse's sway are the view's own.
import * as THREE from "three";
import type { GameEvent, World } from "../../sim/world.ts";
import type { CarViews } from "../cars.ts";
import { propLight } from "../carPaint.ts";
import { GFX } from "../gfx/settings.ts";
import { litTree } from "../gfx/lit.ts";
import { GLOW, glsl } from "../glow.ts";
import { rnd } from "../rand.ts";
import type { PropModel, Shared } from "../skinProps.ts";
import { Tile } from "./atlas.ts";
import { RULE_U } from "./hazards.ts";
import { FX } from "./presets.ts";
import { Mode, spec, type Sprites } from "./sprites.ts";

/** Where each body carries it: height and place of the deck behind its cab, clear of the roof weapon (car's frame), size. */
const MOUNTS: Record<string, [y: number, z: number, scale: number]> = {
  vortex: [0.335, -1.97, 0.9],
  brawler: [-0.07, -1.97, 1],
  pip: [0.6, -1.42, 0.8],
  interceptor: [-0.03, -1.86, 1],
  hauler: [-0.04, -2.08, 0.95],
  stomper: [0.38, -1.5, 1.05],
  glider: [0.13, -2.03, 0.9],
  sandstorm: [0.53, -1.6, 0.8],
  freighter: [1.12, -1.95, 1],
  inferno: [-0.11, -1.95, 0.95],
  monarch: [0.32, -1.85, 0.95],
  apex: [0.09, -2.2, 0.75],
  cabbie: [0.0, -1.95, 0.95],
};
/** The model's own measures (tools/blender/skin_props.py): the middle's height, how far it leans back, the collar's mouth. */
const MID = 0.385,
  LEAN = (24 * Math.PI) / 180,
  MOUTH = 0.4;
/** The fuse when it is lit (m), its points and sides. */
const FUSE = 0.62,
  PTS = 22,
  SIDES = 7;
/** s in the air from one car to the next; the last seconds. */
const LEAP = 0.46,
  LAST = 3;

const P = {
  spark: spec({
    tile: Tile.Streak,
    mode: Mode.Streak,
    life: [0.12, 0.36],
    size: [0.035, 0.075],
    speed: [1.6, 5],
    gravity: 9,
    drag: 0.8,
    shutter: 0.028,
    c0: "#fff0c0",
    i0: 4,
    c1: "#ff7020",
    i1: 1.8,
    inherit: 0.92,
  }),
  wisp: spec({
    tile: Tile.Puff0,
    tiles: 4,
    mode: Mode.Puff,
    life: [0.7, 1.3],
    size: [0.1, 0.17],
    grow: [3.5, 5],
    speed: [0.05, 0.3],
    up: [0.5, 1.1],
    drag: 1.4,
    spin: 1,
    c0: "#c8c4bc",
    c1: "#8a8884",
    a0: 0.3,
    fadeIn: 0.1,
    add: 0,
    inherit: 0.35,
  }),
  trail: spec({
    tile: Tile.Glow,
    life: [0.3, 0.6],
    size: [0.28, 0.6],
    grow: 0.3,
    speed: [0.1, 0.8],
    gravity: 2,
    c0: "#ffc060",
    i0: 2.4,
    c1: "#ff3a00",
    i1: 0.8,
  }),
  iron: spec({
    tile: Tile.Shard,
    life: [1.2, 2.2],
    size: [0.16, 0.42],
    speed: [14, 28],
    up: [2, 9],
    gravity: 20,
    drag: 0.5,
    spin: 18,
    c0: "#ff9a40",
    i0: 1.6,
    c1: "#2a1c18",
    i1: 1,
    a1: 0.6,
    add: 0.3,
  }),
  front: spec({
    tile: Tile.Shock,
    mode: Mode.Plane,
    life: 0.5,
    size: 3,
    grow: 9,
    c0: "#ffd090",
    i0: 1.9,
    c1: "#ff5a18",
    i1: 0.3,
  }),
  scald: spec({
    tile: Tile.Scorch,
    mode: Mode.Plane,
    life: 3,
    size: 1,
    c0: "#ff7a20",
    i0: 1.5,
    c1: "#a01400",
    i1: 0.4,
  }),
};

/** Dull red to white heat, as levels of the picture. */
const HEAT_GLSL = /* glsl */ `
vec3 heatOf(float t) {
  vec3 c = mix(vec3(0.0), vec3(0.30, 0.012, 0.002), smoothstep(0.0, 0.3, t));
  c = mix(c, vec3(0.92, 0.12, 0.008), smoothstep(0.25, 0.55, t));
  c = mix(c, vec3(1.0, 0.42, 0.06), smoothstep(0.5, 0.78, t));
  return mix(c, vec3(1.0, 0.86, 0.60), smoothstep(0.76, 1.0, t)) * ${glsl(GLOW.bomb)};
}`;

/** The extras' material with the glow in its cracks: the coat's channel says where (nothing on it is lacquered). */
function ironMaterial(m: PropModel, body: Shared, heat: THREE.IUniform): THREE.Material {
  const mat = propLight(m.map, m.normal, m.mat, body);
  const own = mat.onBeforeCompile;
  mat.onBeforeCompile = (sh, gl) => {
    own.call(mat, sh, gl);
    sh.uniforms.uHeat = heat;
    sh.uniforms.uRuleK = RULE_U.uRuleK;
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", `#include <common>\nuniform float uHeat; uniform vec4 uRuleK;\n${HEAT_GLSL}`)
      .replace("material.clearcoat *= 1.0 - uBurn;", "material.clearcoat = 0.0;")
      .replace(
        "#include <emissivemap_fragment>",
        `#include <emissivemap_fragment>
        float crack = texture2D(roughnessMap, vRoughnessMapUv).r;
        totalEmissiveRadiance += heatOf(crack > 0.03 ? clamp(uHeat * 1.18 - (1.0 - crack) * (1.16 - 0.22 * uHeat), 0.0, 1.0) : 0.0) * uRuleK.x;`,
      );
  };
  mat.customProgramCacheKey = () => "bombiron";
  return mat;
}

/** Braided cord, charred and glowing toward its burning end (v runs along it, 1 at the end). */
function cordMaterial(): THREE.Material {
  const N = 32,
    px = new Uint8Array(N * N * 4);
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      const a = Math.sin(((x + y) / N) * Math.PI * 4),
        b = Math.sin(((x - y) / N) * Math.PI * 4);
      const k =
        0.45 + 0.55 * Math.max(Math.abs(a) ** 0.7 * (a > b ? 1 : 0.55), Math.abs(b) ** 0.7 * (b > a ? 1 : 0.55));
      const red = (y + x) % N < 7;
      px.set([(red ? 170 : 214) * k, (red ? 52 : 190) * k, (red ? 36 : 146) * k, 255], (y * N + x) * 4);
    }
  const map = new THREE.DataTexture(px, N, N);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.magFilter = THREE.LinearFilter;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.generateMipmaps = map.needsUpdate = true;
  map.repeat.set(2, 7);
  const m = new THREE.MeshLambertMaterial({ map });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uRuleK = RULE_U.uRuleK;
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nvarying float vBurn;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvBurn = uv.y;");
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying float vBurn; uniform vec4 uRuleK;")
      .replace(
        "#include <map_fragment>",
        "#include <map_fragment>\ndiffuseColor.rgb *= 1.0 - 0.9 * smoothstep(0.7, 0.93, vBurn);",
      )
      .replace(
        "#include <emissivemap_fragment>",
        "#include <emissivemap_fragment>\ntotalEmissiveRadiance += vec3(1.0, 0.34, 0.05) * 1.6 * uRuleK.x * smoothstep(0.88, 1.0, vBurn);",
      );
  };
  m.customProgramCacheKey = () => "bombcord";
  return m;
}

/** A soft light facing the eye, `ahead` of what it is on (m; less than nothing: behind it, a rim round it). It holds a least size on the screen, so a far car's bomb still shows. */
function flareMaterial(least: number, ahead: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { uC: { value: new THREE.Color() }, uSize: { value: 1 }, uRuleK: RULE_U.uRuleK },
    vertexShader: `uniform float uSize; varying vec2 vQ;
      void main() { vQ = position.xy * 2.0; vec4 mv = viewMatrix * modelMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        float s = max(uSize, -mv.z * ${glsl(least)});
        mv.xyz -= normalize(mv.xyz) * min(${glsl(ahead)}, -mv.z * 0.2);
        mv.xy += position.xy * s; gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `uniform vec3 uC; uniform vec4 uRuleK; varying vec2 vQ;
      void main() { float a = max(0.0, 1.0 - length(vQ)); gl_FragColor = vec4(uC * a * a * uRuleK.x, 0.0); }`,
    transparent: true,
    depthWrite: false,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneFactor,
    blendSrcAlpha: THREE.ZeroFactor,
    blendDstAlpha: THREE.OneFactor,
  });
}

interface Cradle {
  root: THREE.Object3D;
  /** How far it is up (0..1), eased. */
  up: number;
}

const { clamp, smoothstep } = THREE.MathUtils;
const AXIS = new THREE.Vector3(0, Math.cos(LEAN), -Math.sin(LEAN));

export class BombView {
  private cradles: Cradle[] = [];
  /** The bomb about its own middle, its fuse and its lights. */
  private ball = new THREE.Group();
  private fuse: THREE.Mesh<THREE.BufferGeometry>;
  private flare: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private halo: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private heat = { value: 0 };
  /** The light the carrier stands in. */
  private body = {
    uLocal: { value: new THREE.Color(0.25, 0.25, 0.28) },
    uRim: { value: new THREE.Color() },
    uToward: { value: new THREE.Vector3(0, 1, 0) },
    uBurn: { value: 0 },
  };
  private car = -1;
  /** s since it was thrown, and from where. */
  private t = 9;
  private from = new THREE.Vector3();
  private at = new THREE.Vector3();
  private last = new THREE.Vector3();
  /** On its springs: up and down, and rocking (about x, about z). */
  private sway = new THREE.Vector3();
  private rate = new THREE.Vector3();
  private vel = new THREE.Vector3();
  private bend = new THREE.Vector3(0, -0.4, -0.6);
  private tip = new THREE.Vector3();
  private acc = { spark: 0, wisp: 0 };
  private light = { pos: new THREE.Vector3(), r: 8, color: new THREE.Color() };
  private hot = new THREE.Vector4();
  private q = new THREE.Quaternion();
  private a = new THREE.Vector3();
  private b = new THREE.Vector3();
  private c = new THREE.Vector3();

  constructor(
    private world: World,
    private sys: { glow: Sprites; smoke: Sprites; pools: Sprites },
    model: PropModel,
    cars: CarViews,
    private root: THREE.Group,
  ) {
    cars.views.forEach((v, i) => {
      const u = (v.body.material as THREE.Material).userData.u as Shared;
      const o = new THREE.Mesh(model.near.solid, propLight(model.map, model.normal, model.mat, u));
      const [y, z] = this.mount(i);
      o.position.set(0, y, z);
      o.visible = false;
      litTree(o);
      v.root.add(o);
      this.cradles.push({ root: o, up: 0 });
    });
    this.ball.add(new THREE.Mesh(model.near.spin!, ironMaterial(model, this.body, this.heat)));
    this.fuse = new THREE.Mesh(this.cord(), cordMaterial());
    this.fuse.frustumCulled = false;
    this.ball.add(this.fuse);
    litTree(this.ball);
    const quad = new THREE.PlaneGeometry(1, 1);
    this.flare = new THREE.Mesh(quad, flareMaterial(0.022, 0.12));
    this.halo = new THREE.Mesh(quad, flareMaterial(0.06, -0.42));
    for (const m of [this.flare, this.halo]) {
      m.renderOrder = 6;
      m.frustumCulled = false;
      this.ball.add(m);
    }
    this.ball.visible = false;
    // (on a car from the start: the arena's reflections go to what hangs there)
    (cars.views[0]?.root ?? root).add(this.ball);
  }

  private mount(i: number): [number, number, number] {
    const car = this.world.cars[i],
      c = car.T.car;
    return MOUNTS[car.model] ?? [c.height * 0.4, -c.length * 0.36, 0.9];
  }

  private cord(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry(),
      n = PTS * (SIDES + 1);
    const uv = new Float32Array(n * 2),
      idx: number[] = [];
    for (let i = 0; i < PTS; i++)
      for (let k = 0; k <= SIDES; k++) {
        uv.set([k / SIDES, i / (PTS - 1)], (i * (SIDES + 1) + k) * 2);
        if (i < PTS - 1 && k < SIDES) {
          const a = i * (SIDES + 1) + k,
            b = a + SIDES + 1;
          idx.push(a, a + 1, b, b, a + 1, b + 1);
        }
      }
    for (const k of ["position", "normal"])
      g.setAttribute(k, new THREE.BufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
    g.setIndex(idx);
    return g;
  }

  /** The fuse as it hangs now, `len` of it left: out of the collar, then over with its weight and the wind. */
  private lay(len: number, time: number): void {
    const pos = this.fuse.geometry.attributes.position as THREE.BufferAttribute,
      nor = this.fuse.geometry.attributes.normal as THREE.BufferAttribute;
    const p = this.a.copy(AXIS).multiplyScalar(MOUTH - 0.02),
      d = this.b,
      n = this.c;
    const ds = len / (PTS - 1);
    for (let i = 0; i < PTS; i++) {
      const s = (i / (PTS - 1)) * (len / FUSE);
      const w = smoothstep(s, 0.05, 0.75);
      const flap = Math.sin(time * 11 - s * 7) * 0.1 * s;
      d.copy(AXIS)
        .multiplyScalar(1 - 0.85 * w)
        .addScaledVector(this.bend, 1.15 * w);
      d.x += flap;
      d.normalize();
      const r = 0.0165 * (i === PTS - 1 ? 0.55 : 1);
      for (let k = 0; k <= SIDES; k++) {
        const a = (k / SIDES) * Math.PI * 2;
        // (across the cord: along x and what is square to both)
        n.set(0, -d.z, d.y).normalize().multiplyScalar(Math.sin(a));
        n.x += Math.cos(a);
        const j = i * (SIDES + 1) + k;
        nor.setXYZ(j, n.x, n.y, n.z);
        pos.setXYZ(j, p.x + n.x * r, p.y + n.y * r, p.z + n.z * r);
      }
      if (i < PTS - 1) p.addScaledVector(d, ds);
    }
    this.tip.copy(p);
    pos.needsUpdate = nor.needsUpdate = true;
  }

  handle(events: readonly GameEvent[]): void {
    for (const e of events) if (e.type === "rule" && e.what === "bombBoom" && e.pos) this.boom(e.pos);
  }

  /** On top of the car's own explosion: a white flash, a wall of fire along the ground, the shell in pieces. */
  private boom(p: { x: number; y: number; z: number }): void {
    const { glow, smoke, pools } = this.sys;
    const g = this.world.arena.world.raycast({ x: p.x, y: p.y + 0.6, z: p.z }, { x: 0, y: -1, z: 0 }, 9);
    const floor = g ? g.point.y : -1e5,
      y = p.y + 0.8;
    glow.burst(FX.flash, 2, p.x, y, p.z, 0, 0, 0, 2.1);
    glow.burst(FX.fireCore, 7, p.x, y, p.z, 0, 0, 0, 1.9, floor);
    glow.burst(FX.shockAir, 2, p.x, y, p.z, 0, 0, 0, 2.6);
    smoke.burst(FX.fireball, 22, p.x, y, p.z, 0, 0, 0, 1.75, floor);
    smoke.burst(FX.boomSmoke, 12, p.x, y + 1, p.z, 0, 0, 0, 1.7, floor);
    glow.burst(FX.sparks, 90, p.x, y, p.z, 0, 1, 0, 1.5, floor + 0.05);
    glow.burst(FX.embers, 50, p.x, y, p.z, 0, 0, 0, 1.6, floor + 0.05);
    smoke.burst(P.iron, 34, p.x, y, p.z, 0, 0, 0, 1, floor + 0.08);
    if (!g || p.y - floor > 5) return;
    const n = g.normal;
    glow.burst(FX.mineColumn, 34, p.x, floor + 0.3, p.z, 0, 1, 0, 1.5, floor);
    pools.plane(P.front, p.x, floor + 0.03, p.z, n.x, n.y, n.z, 3.2);
    pools.plane(FX.shockGround, p.x, floor + 0.02, p.z, n.x, n.y, n.z, 4.5);
    pools.plane(P.scald, p.x, floor + 0.02, p.z, n.x, n.y, n.z, 9);
    for (let k = 0; k < 18; k++) {
      const a = (k / 18) * Math.PI * 2;
      smoke.burst(
        FX.fire,
        2,
        p.x + Math.cos(a) * 1.8,
        floor + 0.4,
        p.z + Math.sin(a) * 1.8,
        0,
        0,
        0,
        2.6,
        floor,
        Math.cos(a) * 17,
        0,
        Math.sin(a) * 17,
      );
    }
  }

  update(time: number, dt: number, cars: CarViews): void {
    const B = this.world.match.bomb,
      M = this.world.T.modes;
    this.cradles.forEach((c, i) => {
      const on = B?.car === i && cars.views[i].alive;
      if (dt > 0) c.up = clamp(c.up + (on ? dt / 0.16 : -dt / 0.3), 0, 1);
      if (!cars.views[i].alive) c.up = 0;
      c.root.visible = c.up > 0.01;
      const [y, z, s] = this.mount(i),
        scale = this.world.cars[i].T.car.size;
      c.root.position.set(0, y * scale, z * scale);
      c.root.scale.setScalar(s * scale * Math.max(0.01, c.up * (1 + 0.5 * Math.sin(c.up * Math.PI) * (on ? 1 : 0))));
    });
    this.ball.visible = !!B;
    if (!B) {
      this.car = -1;
      this.light.r = this.hot.w = 0;
      return;
    }
    const v = cars.views[B.car],
      body = this.world.cars[B.car].body;
    const scale = this.world.cars[B.car].T.car.size;
    const [my, mz, ms] = this.mount(B.car),
      s = ms * scale;
    if (this.car !== B.car) {
      const thrown = this.car >= 0;
      if (thrown) this.from.copy(this.at);
      this.t = thrown ? 0 : LEAP;
      this.car = B.car;
      this.sway.set(0, 0, 0);
      this.rate.set(thrown ? 0 : -1.2, 0, 0);
      if (thrown) this.sys.glow.burst(P.spark, 26, this.at.x, this.at.y, this.at.z, 0, 0, 0, 1.4);
    }
    // how far the clock has run, how hot that is, and the tick: it beats once a second, seven times at the end
    const left = Math.max(0, B.fuseAt - time),
      e = clamp(1 - left / M.bombFuse, 0, 1);
    const beat = 14 * e + 16 * e ** 6,
      tick = Math.exp(-(beat % 1) * 5),
      end = smoothstep(LAST - left, 0, LAST);
    const heat = 0.3 + 0.52 * e ** 1.5 + 0.13 * end + tick * (0.05 + 0.1 * end);
    this.heat.value = heat;

    const was = this.t;
    this.t = Math.min(LEAP, this.t + dt);
    const flying = this.t < LEAP;
    const u = (v.body.material as THREE.Material).userData.u as Record<string, { value: { copy(x: unknown): void } }>;
    this.body.uLocal.value.copy(u.uLocal.value as unknown as THREE.Color);
    this.body.uRim.value.copy(u.uRim.value as unknown as THREE.Color);
    this.body.uToward.value.copy(u.uToward.value as unknown as THREE.Vector3);
    if (dt > 0) this.spring(dt, body.vel, v.root.quaternion);
    const grow = 1 + 0.035 * tick * (0.4 + end);
    if (flying) {
      // over in an arc, end over end
      if (this.ball.parent !== this.root) this.root.add(this.ball);
      const k = this.t / LEAP;
      this.c
        .copy(v.root.position)
        .add(this.b.set(0, (my + MID * ms) * scale, mz * scale).applyQuaternion(v.root.quaternion));
      this.at.lerpVectors(this.from, this.c, k * (0.6 + 0.4 * k));
      this.at.y += Math.sin(k * Math.PI) * (1.5 + 0.1 * this.from.distanceTo(this.c));
      this.ball.position.copy(this.at);
      this.ball.quaternion
        .copy(v.root.quaternion)
        .multiply(this.q.setFromAxisAngle(this.b.set(1, 0, 0), (1 - k) * -Math.PI * 2));
      this.ball.scale.setScalar(s * 1.08);
    } else {
      if (this.ball.parent !== v.root) v.root.add(this.ball);
      if (was < LEAP) {
        // down with a clank
        this.rate.set(-2.4, 2.5, 0);
        const p = v.root.position;
        this.sys.glow.burst(
          FX.hitSparks,
          16,
          this.at.x,
          this.at.y - 0.25,
          this.at.z,
          0,
          1,
          0,
          0.8,
          -1e5,
          body.vel.x,
          body.vel.y,
          body.vel.z,
        );
        this.sys.smoke.burst(
          P.wisp,
          6,
          p.x,
          this.at.y - 0.2,
          p.z,
          0,
          0,
          0,
          2,
          -1e5,
          body.vel.x,
          body.vel.y,
          body.vel.z,
        );
      }
      this.ball.position.set(0, (my + (MID + this.sway.x) * ms) * scale, mz * scale);
      this.ball.rotation.set(this.sway.y, 0, this.sway.z);
      this.ball.scale.setScalar(s * grow);
      this.at.copy(this.ball.position).applyQuaternion(v.root.quaternion).add(v.root.position);
    }
    this.lay(FUSE * (0.07 + 0.93 * (left / M.bombFuse)), time);

    // its lights: the fuse's end, the haze round it, what it throws on the ground
    const flick = 0.8 + 0.2 * Math.sin(time * 41) * Math.sin(time * 27);
    this.flare.position.copy(this.tip);
    this.flare.material.uniforms.uSize.value = (0.5 + 0.25 * end) * flick * s;
    (this.flare.material.uniforms.uC.value as THREE.Color).setRGB(1, 0.62, 0.26).multiplyScalar(GLOW.fuse * flick);
    const glow = 0.16 + 0.5 * e * e + tick * (0.16 + 0.5 * end);
    this.halo.material.uniforms.uSize.value = (1.5 + 0.7 * end) * s;
    (this.halo.material.uniforms.uC.value as THREE.Color)
      .setRGB(1, 0.16 + 0.34 * e * e, 0.03 + 0.12 * end)
      .multiplyScalar(GLOW.bombHalo * glow * 1.5);
    // (from its very middle: it lights the car and the ground, not its own iron)
    this.light.pos.copy(this.at);
    this.light.r = 5 + 4 * e;
    this.light.color.setRGB(1, 0.2 + 0.25 * e, 0.04 + 0.12 * end).multiplyScalar(0.06 + 0.5 * glow);
    this.hot.set(this.at.x, this.at.y + 0.25, this.at.z, GFX.shadows > 0 ? smoothstep(e, 0.55, 1) : 0);

    // (a cloaked car's bomb does not give it away)
    if (dt <= 0 || (!flying && this.world.invisible(this.world.cars[B.car]))) return;
    const w = this.a
      .copy(this.tip)
      .multiplyScalar(this.ball.scale.x)
      .applyQuaternion(flying ? this.ball.quaternion : this.q.copy(v.root.quaternion).multiply(this.ball.quaternion));
    w.add(this.at);
    const { x, y, z } = body.vel;
    const lite = GFX.shadows > 0 ? 1 : 0.5;
    this.acc.spark += dt * lite * (70 + 170 * end + (flying ? 140 : 0));
    for (; this.acc.spark >= 1; this.acc.spark--)
      this.sys.glow.burst(P.spark, 1, w.x, w.y, w.z, 0, 0, 0, 1 + 0.5 * end, -1e5, x, y, z);
    this.acc.wisp += dt * lite * (16 + 14 * end);
    for (; this.acc.wisp >= 1; this.acc.wisp--)
      this.sys.smoke.burst(P.wisp, 1, w.x, w.y, w.z, 0, 0, 0, 1, -1e5, x, y, z);
    // the last seconds: it spits from its cracks on every beat
    if (end > 0 && rnd() < dt * 60 * end * tick) {
      const a = rnd() * Math.PI * 2,
        r = 0.32 * s;
      this.sys.glow.burst(
        P.spark,
        5,
        this.at.x + Math.cos(a) * r,
        this.at.y + 0.1,
        this.at.z + Math.sin(a) * r,
        Math.cos(a),
        0.7,
        Math.sin(a),
        1.5,
        -1e5,
        x,
        y,
        z,
      );
    }
    if (flying) {
      const d = this.last.distanceTo(this.at);
      const n = d < 6 ? Math.ceil(d / 0.14) : 1;
      for (let k = 0; k < n; k++) {
        this.b.lerpVectors(this.last, this.at, k / n);
        this.sys.glow.burst(P.trail, 2, this.b.x, this.b.y, this.b.z);
        this.sys.glow.burst(P.spark, 2, this.b.x, this.b.y, this.b.z);
        if (rnd() < 0.2) this.sys.smoke.burst(P.wisp, 1, this.b.x, this.b.y, this.b.z);
      }
    }
    this.last.copy(this.at);
  }

  /** The bomb gives in its chains to what the car does, the fuse to that and to the wind. */
  private spring(dt: number, vel: { x: number; y: number; z: number }, q: THREE.Quaternion): void {
    const inv = this.q.copy(q).invert();
    const a = this.b.set(vel.x, vel.y, vel.z).sub(this.vel);
    this.vel.set(vel.x, vel.y, vel.z);
    // (a respawn or a throw is no push)
    if (a.length() > 25) a.set(0, 0, 0);
    a.applyQuaternion(inv);
    const S = this.sway,
      R = this.rate;
    R.x -= clamp(a.y, -4, 4) * 0.12;
    R.y -= clamp(a.z, -4, 4) * 0.3;
    R.z += clamp(a.x, -4, 4) * 0.3;
    for (const k of ["x", "y", "z"] as const) {
      const stiff = k === "x" ? 420 : 260;
      const h = Math.min(dt, 0.02);
      R[k] += (-stiff * S[k] - 11 * R[k]) * h;
      S[k] = clamp(S[k] + R[k] * h, k === "x" ? -0.018 : -0.11, k === "x" ? 0.045 : 0.11);
    }
    const wind = this.c.copy(this.vel).applyQuaternion(inv).multiplyScalar(-0.045);
    const down = this.a.set(0, -0.62, 0).applyQuaternion(inv);
    wind.add(down).addScaledVector(a, -0.06);
    wind.z -= 0.3;
    wind.clampLength(0.5, 1.6).normalize();
    this.bend.lerp(wind, Math.min(1, dt * 7));
  }

  lamp(): { pos: THREE.Vector3; r: number; color: THREE.Color } | null {
    return this.ball.visible ? this.light : null;
  }

  shimmer(): THREE.Vector4 | null {
    return this.ball.visible && this.hot.w > 0 ? this.hot : null;
  }
}
