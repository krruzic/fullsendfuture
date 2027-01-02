// The rounds that fly (docs/weapons.md "Projectiles"): real models for the grenade canister, the RPG round, the
// guided missile and the gatling's shell casings (public/models/projectiles/projectiles.glb: Tripo meshes cleaned up
// by tools/blender/proj_build.py, one atlas + mask: r = paint in the weapon's colour, g = glow), one instanced draw
// per kind, with their effects on the shared GPU sprite / trail systems:
//   grenade  tumbles in the air, rolls like a can once it rolls (the sim's `rolling`), its fuse light blinks faster
//            as the fuse runs down, a faint green ribbon
//   rocket   nose along its flight; motor flame, glow and thick smoke while it burns; at burnout a pop of smoke, then
//            it tumbles down trailing a thin dying wisp
//   missile  fast and bright: a long white-hot exhaust, a thin smoke trail, the seeker tip blinking
//   casings  ejected from the gatling's breech, bouncing and settling on the floor, then shrinking away (CPU, pooled)
// Reads the world, never writes it. Nothing allocates per frame.
import { litBy } from "../gfx/lit.ts";
import * as THREE from "three";
import { loadImage } from "../images.ts";
import { loadGlb } from "../assets.ts";
import projData from "../../../data/projectiles.json" with { type: "json" };
import type { GameEvent, Shot, World } from "../../sim/world.ts";
import { sizeOf } from "../../sim/world.ts";
import type { Tuning } from "../../sim/tuning.ts";
import { Tile } from "./atlas.ts";
import { Mode, hx, spec, type Sprites, fxSize, setFxSize } from "./sprites.ts";
import { newHead, type TrailHead, type Trails } from "./trails.ts";
import { rnd } from "../rand.ts";

type Kind = "grenade" | "rocket" | "missile" | "casing";
const ITEMS = projData.items as Record<Kind, { size: number[]; points: Record<string, number[]> }>;
const CAP: Record<Kind, number> = { grenade: 64, rocket: 48, missile: 64, casing: 192 };
/** Model scale in the game (the rounds read at split-screen size; the casing is a cartoon one). */
const SCALE: Record<Kind, number> = { grenade: 1.25, rocket: 1.3, missile: 0.8, casing: 1.8 };

const PUFF = { tile: Tile.Puff0, tiles: 4, mode: Mode.Puff } as const;
const P = {
  rocketSmoke: spec({
    ...PUFF,
    life: [1.6, 2.4],
    size: [0.55, 0.75],
    grow: [3.5, 4.5],
    speed: [0.2, 1],
    drag: 1.2,
    gravity: -0.5,
    spin: 1,
    c0: "#e2e2e2",
    c1: "#8e9096",
    a0: 0.6,
    add: 0,
    fadeIn: 0.04,
  }),
  missileSmoke: spec({
    ...PUFF,
    life: [0.8, 1.2],
    size: [0.28, 0.38],
    grow: [3, 4],
    speed: [0.1, 0.5],
    drag: 1.5,
    gravity: -0.3,
    spin: 1,
    c0: "#f2f4f8",
    c1: "#b4b8c0",
    a0: 0.45,
    add: 0,
    fadeIn: 0.03,
  }),
  wisp: spec({
    ...PUFF,
    life: [0.8, 1.3],
    size: [0.25, 0.4],
    grow: [2.5, 3.5],
    speed: [0.2, 0.8],
    drag: 1.5,
    gravity: -0.8,
    c0: "#55565a",
    c1: "#3a3a3e",
    a0: 0.5,
    add: 0,
  }),
  burnout: spec({
    ...PUFF,
    life: [0.7, 1.1],
    size: [0.5, 0.8],
    grow: [2.5, 3.5],
    speed: [1, 3],
    drag: 2.5,
    gravity: -0.6,
    c0: "#6a6a70",
    c1: "#3a3a40",
    a0: 0.7,
    add: 0,
  }),
  embers: spec({
    tile: Tile.Core,
    life: [0.3, 0.6],
    size: [0.08, 0.14],
    speed: [2, 6],
    gravity: 9,
    drag: 1,
    c0: "#ffd080",
    i0: 3,
    c1: "#ff5010",
    i1: 1,
  }),
  plume: spec({
    tile: Tile.Core,
    life: [0.1, 0.2],
    size: [0.18, 0.3],
    grow: 0.4,
    speed: [8, 14],
    cone: 0.18,
    drag: 4,
    c0: "#fff0c0",
    i0: 2.2,
    c1: "#ff6a10",
    i1: 0.8,
  }),
  arc: spec({ tile: Tile.Arc, life: [0.06, 0.12], size: [1.2, 2.4], grow: 1.3, spin: 8, c0: "#ffffff", i0: 2.6 }),
  live: spec({ tile: Tile.Core, life: 1, size: 1, c0: "#ffffff", a1: 1 }),
  liveGlow: spec({ tile: Tile.Glow, life: 1, size: 1, c0: "#ffffff", a1: 1 }),
  flame: spec({ tile: Tile.Flame, mode: Mode.Streak, life: 1, size: 1, c0: "#ffffff", a1: 1, shutter: 1 }),
  ring: spec({ tile: Tile.Ring, mode: Mode.Plane, life: 1, size: 1, c0: "#ffffff", a1: 1 }),
  shadow: spec({ tile: Tile.Disc, mode: Mode.Plane, life: 1, size: 1, c0: "#000000", a1: 1, add: 0 }),
  pool: spec({ tile: Tile.Disc, mode: Mode.Plane, life: 1, size: 1, c0: "#ffffff", a1: 1 }),
  backblast: spec({
    ...PUFF,
    life: [0.6, 1.0],
    size: [0.6, 1.0],
    grow: 3,
    speed: [3, 7],
    cone: 0.35,
    drag: 3,
    gravity: -1,
    c0: "#c8c8cc",
    a0: 0.55,
    add: 0,
    inherit: 0.6,
  }),
};

/** One material for every round: the atlas, paint = the instance colour, glow = the instance colour x aGlow. */
function roundMaterial(map: THREE.Texture, mask: THREE.Texture): THREE.MeshPhongMaterial {
  const m = new THREE.MeshPhongMaterial({ map, shininess: 70, specular: 0x666666 });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uMask = { value: mask };
    sh.vertexShader = sh.vertexShader
      .replace(
        "#include <common>",
        "#include <common>\nattribute float aGlow;\nvarying float vGlow;\nvarying vec3 vPaint;",
      )
      .replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\nvGlow = aGlow;\n#ifdef USE_INSTANCING_COLOR\nvPaint = instanceColor;\n#else\nvPaint = vec3(1.0);\n#endif",
      )
      .replace("#include <color_vertex>", "");
    sh.fragmentShader = sh.fragmentShader
      .replace(
        "#include <common>",
        "#include <common>\nuniform sampler2D uMask;\nvarying float vGlow;\nvarying vec3 vPaint;",
      )
      .replace("#include <color_fragment>", "")
      .replace(
        "#include <map_fragment>",
        `#include <map_fragment>
        vec3 wm = texture2D(uMask, vMapUv).rgb;
        diffuseColor.rgb = mix(diffuseColor.rgb, vPaint * diffuseColor.g * 2.0, wm.r);`,
      )
      .replace(
        "#include <emissivemap_fragment>",
        "#include <emissivemap_fragment>\ntotalEmissiveRadiance += wm.g * vPaint * vGlow + diffuseColor.rgb * 0.18;",
      );
  };
  m.customProgramCacheKey = () => "round";
  return m;
}

interface RoundState {
  q: THREE.Quaternion;
  axis: THREE.Vector3;
  roll: number;
  head: TrailHead;
  lx: number;
  ly: number;
  lz: number;
  acc: number;
  seen: number;
}

interface Casing {
  p: THREE.Vector3;
  v: THREE.Vector3;
  q: THREE.Quaternion;
  w: THREE.Vector3;
  floor: number;
  life: number;
  rest: boolean;
  size: number;
}

export interface RoundHooks {
  /** Floor height under a point (null: none within range); sets `n` to its normal. */
  ground(x: number, y: number, z: number, range: number): number | null;
  readonly n: { x: number; y: number; z: number };
}

export interface RoundSystems {
  live: Sprites;
  livePools: Sprites;
  glow: Sprites;
  smoke: Sprites;
  trails: Trails;
}

const Z = new THREE.Vector3(0, 0, 1);
const UP = new THREE.Vector3(0, 1, 0);
const v = new THREE.Vector3();
const v2 = new THREE.Vector3();
const qa = new THREE.Quaternion();
const qb = new THREE.Quaternion();
const m4 = new THREE.Matrix4();
const sc = new THREE.Vector3();
const tint = new THREE.Color();
const WHITE = new THREE.Color(1, 1, 1);

let loaded: Record<Kind, THREE.BufferGeometry> | null = null;
let loadedMat: THREE.MeshPhongMaterial | null = null;
let loading: Promise<void> | null = null;

/** Loads public/models/projectiles once (the views add their meshes when it lands). */
export function loadRounds(): Promise<void> {
  loading ??= (async () => {
    const [g, mask] = await Promise.all([
      loadGlb("models/projectiles/projectiles.glb"),
      loadImage("models/projectiles/projectiles_mask.webp"),
    ]);
    const geos: Partial<Record<Kind, THREE.BufferGeometry>> = {};
    let map: THREE.Texture | null = null;
    g.scene.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      map ??= (mesh.material as THREE.MeshStandardMaterial).map;
      // the casing flies as its light LOD; the others as LOD0
      const name = mesh.name as string;
      const kind = (name === "casing_lod1" ? "casing" : name) as Kind;
      if (name === "casing" || !(kind in CAP)) return;
      mesh.updateWorldMatrix(true, false);
      geos[kind] = mesh.geometry.clone().applyMatrix4(mesh.matrixWorld);
    });
    if (!map) throw new Error("projectiles.glb: no texture");
    loadedMat = roundMaterial(map, mask);
    litBy(loadedMat);
    loaded = geos as Record<Kind, THREE.BufferGeometry>;
  })();
  loading.catch(() => (loading = null));
  return loading;
}

class Batch {
  mesh: THREE.InstancedMesh | null = null;
  glow: THREE.InstancedBufferAttribute | null = null;
  n = 0;
  constructor(
    readonly kind: Kind,
    private root: THREE.Object3D,
  ) {}

  ready(): boolean {
    if (this.mesh) return true;
    if (!loaded || !loadedMat || !loaded[this.kind]) return false;
    const cap = CAP[this.kind];
    const geo = loaded[this.kind].clone();
    this.glow = new THREE.InstancedBufferAttribute(new Float32Array(cap), 1);
    geo.setAttribute("aGlow", this.glow);
    this.mesh = new THREE.InstancedMesh(geo, loadedMat, cap);
    this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3);
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    this.root.add(this.mesh);
    return true;
  }

  put(p: THREE.Vector3, q: THREE.Quaternion, s: number, paint: THREE.Color, glow: number): void {
    if (!this.mesh || this.n >= CAP[this.kind]) return;
    m4.compose(p, q, sc.setScalar(s));
    this.mesh.setMatrixAt(this.n, m4);
    this.mesh.setColorAt(this.n, paint);
    this.glow!.setX(this.n, glow);
    this.n++;
  }

  end(): void {
    if (!this.mesh) return;
    this.mesh.count = this.n;
    this.mesh.visible = this.n > 0;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    this.glow!.needsUpdate = true;
    this.n = 0;
  }
}

/** A round in powered flight: its model's nose (+z) exactly along the unit velocity (dx, dy, dz), rolled `roll` about
 * that axis (a stable spin; the tumble after the RPG's burnout is separate). */
export function flightPose(out: THREE.Quaternion, dx: number, dy: number, dz: number, roll: number): THREE.Quaternion {
  out.setFromUnitVectors(Z, fv.set(dx, dy, dz));
  return out.multiply(fq.setFromAxisAngle(Z, roll));
}
const fv = new THREE.Vector3();
const fq = new THREE.Quaternion();

/** A deterministic-looking per-id hash in [0, 1) (view only). */
const hash = (i: number, k = 0) => {
  const x = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453;
  return x - Math.floor(x);
};

export class RoundViews {
  readonly root = new THREE.Group();
  private batches: Record<Kind, Batch>;
  private state = new Map<number, RoundState>();
  private casings: Casing[] = [];
  private casingNext = 0;
  private frame = 0;
  private paint: Record<string, THREE.Color> = {};

  constructor(
    private world: World,
    private T: Tuning,
    private sys: RoundSystems,
    private hooks: RoundHooks,
  ) {
    this.batches = {
      grenade: new Batch("grenade", this.root),
      rocket: new Batch("rocket", this.root),
      missile: new Batch("missile", this.root),
      casing: new Batch("casing", this.root),
    };
    for (const k of ["grenade", "rocket", "missile"] as const)
      this.paint[k] = new THREE.Color(T.weapons[k].color).multiplyScalar(k === "missile" ? 0.8 : 1);
    this.paint.casing = new THREE.Color(1, 1, 1);
    loadRounds().catch((e) => console.warn("projectile models failed", e));
  }

  /** The shots this module draws (fx.ts draws the rest: peas, gatling tracers, plasma, meteors). */
  owns(s: Shot): boolean {
    return !s.meteor && (s.kind === "grenade" || s.kind === "rocket" || s.kind === "missile");
  }

  handle(events: readonly GameEvent[]): void {
    const S = this.sys;
    for (const e of events) {
      if (e.type === "fire") {
        const b = this.world.cars[e.car]?.body;
        if (!b) continue;
        const d = e.dir,
          k = this.world.cars[e.car].T.car.size;
        setFxSize(k);
        if (e.weapon === "gatling") this.ejectCasing(e.pos, d, b.vel, e.car);
        else if (e.weapon === "rocket")
          // the RPG's backblast out of the venturi
          S.smoke.burst(
            P.backblast,
            6,
            e.pos.x - d.x * 2 * k,
            e.pos.y - d.y * 2 * k,
            e.pos.z - d.z * 2 * k,
            -d.x,
            -d.y + 0.15,
            -d.z,
            1,
            -1e5,
            b.vel.x,
            b.vel.y,
            b.vel.z,
          );
        setFxSize(1);
      } else if (e.type === "burnout") {
        const { x, y, z } = e.pos;
        S.smoke.burst(P.burnout, 5, x, y, z, 0, 0, 0, 1);
        S.glow.burst(P.embers, 10, x, y, z, 0, 0, 0, 1, -1e5, 0, 0, 0, tint.copy(hx("#ffb060")));
      }
    }
  }

  private ejectCasing(
    p: { x: number; y: number; z: number },
    d: { x: number; y: number; z: number },
    bv: { x: number; y: number; z: number },
    car: number,
  ): void {
    const c = this.casings.length < CAP.casing ? null : this.casings[this.casingNext++ % CAP.casing];
    const k = c ?? {
      p: new THREE.Vector3(),
      v: new THREE.Vector3(),
      q: new THREE.Quaternion(),
      w: new THREE.Vector3(),
      floor: -1e5,
      life: 0,
      rest: false,
      size: 1,
    };
    if (!c) this.casings.push(k);
    // out of the right side of the breech (the ammo box is on the left), up and a little back
    v.set(d.x, 0, d.z).normalize();
    v2.crossVectors(v, UP).normalize();
    const r = rnd();
    k.size = this.world.cars[car].T.car.size;
    k.p.set(p.x - (d.x - v2.x * 0.2) * k.size, p.y - 0.05, p.z - (d.z - v2.z * 0.2) * k.size);
    k.v
      .set(bv.x, bv.y, bv.z)
      .addScaledVector(v2, 3 + r * 2)
      .addScaledVector(UP, 2.5 + rnd() * 1.5)
      .addScaledVector(v, -1 - rnd());
    k.q.setFromUnitVectors(Z, v2);
    k.w.set(rnd() * 30 - 15, rnd() * 30 - 15, rnd() * 10 - 5);
    const gy = this.hooks.ground(k.p.x, k.p.y, k.p.z, 6);
    k.floor = gy ?? -1e5;
    k.life = 2.2 + rnd() * 0.6;
    k.rest = false;
  }

  /** The batches there are models for by now. */
  ready(): void {
    for (const k in this.batches) this.batches[k as Kind].ready();
  }

  /** The battle jumps to another moment: no trail across it. */
  cut(): void {
    this.state.clear();
  }

  update(dt: number, now: number): void {
    this.frame++;
    const w = this.world;
    this.ready();
    for (const s of w.shots) {
      if (!this.owns(s)) continue;
      let st = this.state.get(s.id);
      if (!st) {
        st = {
          q: new THREE.Quaternion().setFromUnitVectors(Z, v.set(s.vel.x, s.vel.y, s.vel.z).normalize()),
          axis: new THREE.Vector3(hash(s.id) - 0.5, hash(s.id, 1) - 0.5, hash(s.id, 2) - 0.5).normalize(),
          roll: 0,
          head: newHead(),
          lx: s.pos.x,
          ly: s.pos.y,
          lz: s.pos.z,
          acc: 0,
          seen: 0,
        };
        this.state.set(s.id, st);
      }
      st.seen = this.frame;
      setFxSize(sizeOf(s));
      if (s.kind === "grenade") this.grenade(s, st, dt, now);
      else if (s.kind === "rocket") this.rocket(s, st, dt, now);
      else this.missile(s, st, dt, now);
    }
    setFxSize(1);
    if (this.frame % 30 === 0) for (const [id, st] of this.state) if (st.seen !== this.frame) this.state.delete(id);
    this.casingStep(dt);
    for (const b of Object.values(this.batches)) b.end();
  }

  private grenade(s: Shot, st: RoundState, dt: number, now: number): void {
    const G = this.T.weapons.grenade;
    const age = this.world.time - s.born;
    const sp = Math.hypot(s.vel.x, s.vel.y, s.vel.z);
    if (s.rolling && sp > 0.05) {
      // a can rolling: its long axis across the motion, turning about it at v / r
      v.set(s.vel.x, 0, s.vel.z).normalize();
      v2.crossVectors(UP, v).normalize();
      st.roll += (sp / (0.17 * (SCALE.grenade * fxSize))) * dt;
      qa.setFromUnitVectors(Z, v2);
      qb.setFromAxisAngle(Z, st.roll);
      qa.multiply(qb);
      st.q.slerp(qa, Math.min(1, dt * 14));
    } else if (!s.rolling) {
      qa.setFromAxisAngle(st.axis, (6 + sp * 0.25) * dt);
      st.q.premultiply(qa);
    }
    v.set(s.pos.x, s.pos.y, s.pos.z);
    // the fuse light: blinks faster as the fuse runs down
    const left = Math.max(0, G.fuse - age);
    const rate = 3 + 22 * (1 - left / G.fuse) ** 2;
    const on = Math.sin(age * rate * Math.PI * 2) > 0 ? 1 : 0.12;
    this.batches.grenade.put(v, st.q, SCALE.grenade * fxSize, this.paint.grenade, 0.6 + on * 2.5);
    const lp = ITEMS.grenade.points.light;
    v2.set(lp[0], lp[1], lp[2])
      .multiplyScalar(SCALE.grenade * fxSize)
      .applyQuaternion(st.q)
      .add(v);
    const wc = this.paint.grenade;
    const L = this.sys.live;
    L.put(
      v2.x,
      v2.y,
      v2.z,
      0,
      0,
      0,
      1,
      0.35 + on * 0.25,
      0,
      P.live,
      P.live.tile,
      0,
      -1e5,
      now,
      on,
      tint.copy(wc).lerp(WHITE, 0.4).multiplyScalar(5),
    );
    L.put(v2.x, v2.y, v2.z, 0, 0, 0, 1, 1.4, 0, P.liveGlow, P.liveGlow.tile, 0, -1e5, now, 0.3 * on, tint.copy(wc));
    if (!s.rolling)
      this.sys.trails.extend(
        st.head,
        s.pos.x,
        s.pos.y,
        s.pos.z,
        0.1,
        0.1,
        tint.copy(wc).multiplyScalar(1.3),
        0.4,
        0.25,
        0,
        1,
      );
    else st.head.live = false;
    this.shadow(s.pos.x, s.pos.y, s.pos.z, 0.7, 0.55, now);
  }

  private rocket(s: Shot, st: RoundState, dt: number, now: number): void {
    const R = this.T.weapons.rocket;
    const age = this.world.time - s.born;
    const sp = Math.hypot(s.vel.x, s.vel.y, s.vel.z) || 1;
    const dx = s.vel.x / sp,
      dy = s.vel.y / sp,
      dz = s.vel.z / sp;
    if (s.burnt) {
      qa.setFromUnitVectors(Z, v.set(dx, dy, dz));
      // out of fuel: it tumbles, faster as it falls
      st.roll += Math.min(7, (age - R.burn) * 6) * dt;
      qb.setFromAxisAngle(st.axis, st.roll);
      qa.multiply(qb);
      st.q.slerp(qa, Math.min(1, dt * 20));
    } else {
      // nose exactly along the flight, a slow corkscrew spin from the fins
      st.roll += 5 * dt;
      flightPose(st.q, dx, dy, dz, st.roll);
    }
    v.set(s.pos.x, s.pos.y, s.pos.z);
    this.batches.rocket.put(v, st.q, SCALE.rocket * fxSize, this.paint.rocket, s.burnt ? 0.3 : 1.6);
    const np = ITEMS.rocket.points.nozzle;
    v2.set(np[0], np[1], np[2])
      .multiplyScalar(SCALE.rocket * fxSize)
      .applyQuaternion(st.q)
      .add(v);
    const nx = v2.x,
      ny = v2.y,
      nz = v2.z;
    const L = this.sys.live;
    if (!s.burnt) {
      // the motor sputters in its last 0.3 s
      const dying = Math.min(1, Math.max(0, (R.burn - age) / 0.3));
      const k = 0.35 + 0.65 * dying * (rnd() < 0.8 ? 1 : 0.3);
      this.motor(nx, ny, nz, dx, dy, dz, 1, k, dt, now);
      this.puffs(st, nx, ny, nz, 0.35, P.rocketSmoke, 1);
      this.sys.trails.extend(st.head, nx, ny, nz, 0.22, 0.3, hx("#ffffff"), 0.35, 0.6, 0.9, 0.15);
      this.underGlow(nx, ny, nz, hx("#ff8a30"), 2.6, 0.3 * k, now);
    } else {
      // a dying wisp for a moment after burnout
      const left = 1 - (age - R.burn) / 1.2;
      if (left > 0) {
        this.puffs(st, nx, ny, nz, 0.4 / Math.max(0.3, left), P.wisp, 0.6 + 0.4 * left);
        // the nozzle cooling from orange to nothing
        L.put(
          nx,
          ny,
          nz,
          0,
          0,
          0,
          1,
          0.5,
          0,
          P.live,
          P.live.tile,
          0,
          -1e5,
          now,
          left * left,
          tint.copy(hx("#ff7a30")).multiplyScalar(3),
        );
      }
      st.head.live = false;
    }
  }

  private missile(s: Shot, st: RoundState, dt: number, now: number): void {
    const sp = Math.hypot(s.vel.x, s.vel.y, s.vel.z) || 1;
    const dx = s.vel.x / sp,
      dy = s.vel.y / sp,
      dz = s.vel.z / sp;
    st.roll += 3 * dt;
    flightPose(st.q, dx, dy, dz, st.roll);
    v.set(s.pos.x, s.pos.y, s.pos.z);
    const blink = Math.sin(now * 20 + s.id) > 0 ? 1 : 0.2;
    this.batches.missile.put(v, st.q, SCALE.missile * fxSize, this.paint.missile, 0.8 + 2.5 * blink);
    const wc = this.paint.missile;
    const L = this.sys.live;
    const tp = ITEMS.missile.points.tip;
    v2.set(tp[0], tp[1], tp[2])
      .multiplyScalar(SCALE.missile * fxSize)
      .applyQuaternion(st.q)
      .add(v);
    L.put(
      v2.x,
      v2.y,
      v2.z,
      0,
      0,
      0,
      1,
      0.5,
      0,
      P.live,
      P.live.tile,
      0,
      -1e5,
      now,
      blink,
      tint.copy(wc).multiplyScalar(5),
    );
    const np = ITEMS.missile.points.nozzle;
    v2.set(np[0], np[1], np[2])
      .multiplyScalar(SCALE.missile * fxSize)
      .applyQuaternion(st.q)
      .add(v);
    const nx = v2.x,
      ny = v2.y,
      nz = v2.z;
    // a small motor: the same look at ~half the size (longer as it spools up out of the pod)
    this.motor(nx, ny, nz, dx, dy, dz, 0.5 + Math.min(0.15, sp / 400), 1, dt, now);
    this.puffs(st, nx, ny, nz, 0.4, P.missileSmoke, 0.8);
    this.sys.trails.extend(st.head, nx, ny, nz, 0.07, 0.15, hx("#ffffff"), 0.3, 0.7, 0.4, 0.1);
    this.underGlow(nx, ny, nz, hx("#ff9a50"), 1.6, 0.2, now);
  }

  /**
   * A rocket motor at the nozzle (n, burning along -d), `size` 1 for the RPG, `k` its strength (sputter): a hot
   * white-yellow core, an orange flame cone behind it (two streaks laid from the nozzle back, so nothing pokes out
   * ahead of the round) that flickers, a short bright plume of sparks blown back, and a soft orange heat glow on the
   * body. Emission stays near 1-3 so the bloom only softens it.
   */
  private motor(
    nx: number,
    ny: number,
    nz: number,
    dx: number,
    dy: number,
    dz: number,
    size: number,
    k: number,
    dt: number,
    now: number,
  ): void {
    const L = this.sys.live;
    const f1 = 0.75 + rnd() * 0.5,
      f2 = 0.8 + rnd() * 0.4;
    // the outer flame: orange, ~1.6 m, its centre half a length behind the nozzle (a streak is centred on its point)
    const lo = 1.6 * size * k * f1 * fxSize;
    L.put(
      nx - dx * lo * 0.5,
      ny - dy * lo * 0.5,
      nz - dz * lo * 0.5,
      -dx * lo,
      -dy * lo,
      -dz * lo,
      1,
      0.42 * size,
      0,
      P.flame,
      P.flame.tile,
      0,
      -1e5,
      now,
      0.9,
      tint.copy(hx("#ff7a1e")).multiplyScalar(2.2 * k),
    );
    // the inner cone: yellow-white, shorter
    const li = 0.7 * size * k * f2 * fxSize;
    L.put(
      nx - dx * li * 0.5,
      ny - dy * li * 0.5,
      nz - dz * li * 0.5,
      -dx * li,
      -dy * li,
      -dz * li,
      1,
      0.24 * size,
      0,
      P.flame,
      P.flame.tile,
      0,
      -1e5,
      now,
      1,
      tint.copy(hx("#fff0b0")).multiplyScalar(2.8 * k),
    );
    // the hot core in the nozzle
    L.put(
      nx,
      ny,
      nz,
      0,
      0,
      0,
      1,
      0.42 * size * f2,
      0,
      P.live,
      P.live.tile,
      0,
      -1e5,
      now,
      1,
      tint.copy(hx("#fff6d8")).multiplyScalar(2.6 * k),
    );
    // heat glow round the tail (lights the body softly)
    L.put(
      nx + dx * 0.3 * size * fxSize,
      ny + dy * 0.3 * size * fxSize,
      nz + dz * 0.3 * size * fxSize,
      0,
      0,
      0,
      1,
      1.5 * size,
      0,
      P.liveGlow,
      P.liveGlow.tile,
      0,
      -1e5,
      now,
      0.32 * k,
      tint.copy(hx("#ff9a50")),
    );
    // the plume: a few short-lived sparks blown back
    if (rnd() < dt * 45 * k)
      this.sys.glow.burst(P.plume, 1, nx, ny, nz, -dx, -dy, -dz, size, -1e5, 0, 0, 0, tint.copy(hx("#ffc070")));
  }

  /** Smoke puffs laid every `spacing` m along the path since the last one. */
  private puffs(
    st: RoundState,
    x: number,
    y: number,
    z: number,
    spaced: number,
    sp: typeof P.wisp,
    scale: number,
  ): void {
    const spacing = spaced * fxSize;
    let ddx = x - st.lx,
      ddy = y - st.ly,
      ddz = z - st.lz;
    const dist = Math.hypot(ddx, ddy, ddz);
    if (dist > 30) {
      st.lx = x;
      st.ly = y;
      st.lz = z;
      return;
    }
    if (dist < spacing) return;
    ddx /= dist;
    ddy /= dist;
    ddz /= dist;
    for (let t = spacing; t <= dist; t += spacing) {
      st.lx += ddx * spacing;
      st.ly += ddy * spacing;
      st.lz += ddz * spacing;
      this.sys.smoke.burst(sp, 1, st.lx, st.ly, st.lz, 0, 0, 0, scale);
    }
  }

  private underGlow(x: number, y: number, z: number, c: THREE.Color, size: number, k: number, now: number): void {
    const gy = this.hooks.ground(x, y, z, 8);
    if (gy === null) return;
    const h = y - gy;
    const a = k * Math.max(0, 1 - h / 8);
    if (a < 0.02) return;
    const n = this.hooks.n;
    this.sys.livePools.put(
      x,
      gy,
      z,
      n.x,
      n.y,
      n.z,
      1,
      size * (1 + h * 0.15),
      0,
      P.pool,
      P.pool.tile,
      0,
      -1e5,
      now,
      a,
      c,
    );
  }

  private shadow(x: number, y: number, z: number, size: number, k: number, now: number): void {
    const gy = this.hooks.ground(x, y, z, 4);
    if (gy === null) return;
    const a = k * Math.max(0, 1 - (y - gy) / 4);
    if (a < 0.02) return;
    const n = this.hooks.n;
    this.sys.livePools.put(x, gy + 0.02, z, n.x, n.y, n.z, 1, size, 0, P.shadow, P.shadow.tile, 0, -1e5, now, a);
  }

  private casingStep(dt: number): void {
    const b = this.batches.casing;
    for (const c of this.casings) {
      if (c.life <= 0) continue;
      c.life -= dt;
      if (!c.rest) {
        c.v.y -= 22 * dt;
        c.v.multiplyScalar(Math.exp(-0.4 * dt));
        c.p.addScaledVector(c.v, dt);
        qa.setFromAxisAngle(v.copy(c.w).normalize(), c.w.length() * dt);
        c.q.premultiply(qa);
        if (c.p.y < c.floor + 0.04) {
          c.p.y = c.floor + 0.04;
          if (c.v.y < -1.2) {
            // a tinkling bounce: loses most of it, spin scrambled
            c.v.y = -c.v.y * 0.35;
            c.v.x *= 0.5;
            c.v.z *= 0.5;
            c.w.multiplyScalar(0.6).add(v.set(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).multiplyScalar(10));
          } else {
            c.rest = true;
            // settle on its side
            v.set(0, 0, 1).applyQuaternion(c.q);
            v.y = 0;
            if (v.lengthSq() < 1e-4) v.set(1, 0, 0);
            c.q.setFromUnitVectors(Z, v.normalize());
          }
        }
      }
      const s = SCALE.casing * c.size * Math.min(1, c.life / 0.4);
      b.put(c.p, c.q, s, this.paint.casing, 0);
    }
  }
}
