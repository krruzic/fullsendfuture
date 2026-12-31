// Roof weapons and pickup models (docs/weapons.md). public/models/weapons/weapons.glb holds the 9 weapons, 3
// power-up icons and the dropped mine (Tripo meshes rebaked and procedural ones, tools/blender/weapon_build.py), all on
// one atlas with a mask (r = paint: the car's zone 1 colour, g = glow: the weapon's colour, emissive, b = bare metal:
// a stronger, tighter highlight). The held weapon sits on the car's roof at
// its mount, the battering ram's hazard-striped plate on its nose, the mine dropper on its rear bumper with the next
// mines in it (the dropped mine's own model; data/cars.json, src/sim/mounts.ts), and is
// animated from the car's state: a pop when it changes, recoil, gatling barrels spinning up, the grenade drum
// turning, the RPG reloading its warhead, missiles leaving the pod, the dropper's
// gate letting a mine go and the next sliding down, the sonic dish
// pulsing, the plasma coils flickering, the ram punching on a hit. The same models float in the pickup beams.
import * as THREE from "three";
import { carMask } from "./carMask.ts";
import { loadImage } from "./images.ts";
import { TEX, loadGlb } from "./assets.ts";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { mountOf, muzzleName, WEAPON_MODELS, weaponMountOf, type Mount } from "../sim/mounts.ts";
import { TUNING } from "../sim/tuning.ts";
import { GLOW } from "./glow.ts";
import { pushPoints } from "./shieldFit.ts";
import { rpgLoad, type Car } from "../sim/world.ts";

const tpls = new Map<string, THREE.Object3D>();
let maskTex: THREE.Texture | null = null;
let loadedLite = false;

/** Glow colours: the weapon's pickup colour; amber lamps on the (black) ram. */
function glowOf(kind: string): string {
  if (kind === "ram") return "#ffae20";
  const w = (TUNING.weapons as Record<string, { color?: string }>)[kind];
  const p = (TUNING.powerups as Record<string, { color?: string }>)[kind];
  return w?.color ?? p?.color ?? "#ffffff";
}

export async function loadWeaponModels(): Promise<void> {
  // (once per preset: MOBILE has its own file with the atlas at 1024 px)
  if (tpls.size && loadedLite === TEX.lite) return;
  loadedLite = TEX.lite;
  const [g, mask] = await Promise.all([
    loadGlb("models/weapons/weapons.glb"),
    loadImage("models/weapons/weapons_mask.webp"),
  ]);
  maskTex = mask;
  for (const kind of Object.keys(WEAPON_MODELS)) {
    const root = g.scene.getObjectByName(kind);
    if (root) tpls.set(kind, root);
  }
}

export function weaponModelsLoaded(): boolean {
  return tpls.size > 0;
}

interface Shared {
  uLocal: { value: THREE.Color };
  uRim: { value: THREE.Color };
}

/** One material per car (or pickup): the atlas, paint and glow colours, burn, the car's local / rim light. */
function material(paint: THREE.Color, glow: THREE.Color, shared?: Shared): THREE.MeshPhongMaterial {
  const tpl = tpls.values().next().value as THREE.Object3D;
  let map: THREE.Texture | null = null;
  tpl.traverse((o) => {
    const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
    if (m?.map && !map) map = m.map;
  });
  const u = {
    uMask: { value: maskTex },
    uPaint: { value: paint },
    uGlow: { value: glow },
    uGlowK: { value: 1.6 },
    uPaintK: { value: 0 },
    uBurn: { value: 0 },
    uLift: { value: 0 },
    uLocal: shared?.uLocal ?? { value: new THREE.Color(0.25, 0.25, 0.28) },
    uRim: shared?.uRim ?? { value: new THREE.Color(0, 0, 0) },
  };
  const m = new THREE.MeshPhongMaterial({ map, shininess: 60, specular: 0x5a5a5a });
  m.onBeforeCompile = (sh, gl) => {
    carMask(sh, gl);
    Object.assign(sh.uniforms, u);
    sh.fragmentShader = sh.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        uniform sampler2D uMask;
        uniform vec3 uPaint, uGlow, uLocal, uRim;
        uniform float uGlowK, uPaintK, uBurn, uLift;`,
      )
      .replace(
        "#include <map_fragment>",
        `#include <map_fragment>
        vec3 wm = texture2D(uMask, vMapUv).rgb;
        diffuseColor.rgb = mix(diffuseColor.rgb, uPaint * diffuseColor.g * 2.0, wm.r);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.05, 0.045, 0.04), uBurn);`,
      )
      .replace(
        "#include <specularmap_fragment>",
        "float specularStrength = (0.2 + 0.8 * wm.r + 1.1 * wm.b) * (1.0 - uBurn);",
      )
      .replace(
        "#include <lights_phong_fragment>",
        "#include <lights_phong_fragment>\nmaterial.specularShininess = mix(shininess, 160.0, wm.b);",
      )
      .replace(
        "#include <emissivemap_fragment>",
        "#include <emissivemap_fragment>\ntotalEmissiveRadiance += (wm.g * uGlow * uGlowK + wm.r * uPaint * uPaintK) * (1.0 - uBurn);",
      )
      .replace(
        "#include <lights_fragment_end>",
        "#include <lights_fragment_end>\nreflectedLight.indirectDiffuse += diffuseColor.rgb * uLocal;",
      )
      .replace(
        "#include <opaque_fragment>",
        "outgoingLight += uGlow * uLift * (0.04 + 5.0 * max(diffuseColor.r - 0.12, 0.0));\noutgoingLight += uRim * pow(1.0 - saturate(dot(normal, normalize(vViewPosition))), 3.0) * (1.0 - uBurn);\n#include <opaque_fragment>",
      );
  };
  m.customProgramCacheKey = () => "weapon";
  m.userData.u = u;
  return m;
}

interface Built {
  root: THREE.Object3D;
  parts: Record<string, THREE.Object3D>;
  /** Rest positions of the parts. */
  rest: Record<string, THREE.Vector3>;
  muzzles: Record<string, THREE.Object3D>;
}

function instance(kind: string, mat: THREE.Material): Built | null {
  const tpl = tpls.get(kind);
  if (!tpl) return null;
  const root = tpl.clone(true);
  root.position.set(0, 0, 0);
  const b: Built = { root, parts: {}, rest: {}, muzzles: {} };
  for (const c of root.children) {
    const name = c.name.slice(kind.length).replace(/^[._]/, "");
    if ((c as THREE.Mesh).isMesh) {
      (c as THREE.Mesh).material = mat;
      b.parts[name] = c;
      b.rest[name] = c.position.clone();
    } else if (name.startsWith("muzzle")) b.muzzles[name] = c;
  }
  return b;
}

/** How far the mines in the dropper lean back (tools/blender/weapon_greybox.py MINE_TILT), and their size there
 * against one on the ground: it unfolds as it falls (src/view/fx/mines.ts). */
const MINE_TILT = (22 * Math.PI) / 180;
export const MINE_HELD = 0.5;
/** A held mine's attitude in the car's frame: its top faces back and up. */
export const MINE_POSE = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), MINE_TILT - Math.PI / 2);
const SEATS = [0, 1, 2].map((i) => new THREE.Vector3(...(WEAPON_MODELS.mine.muzzles[`seat_${i}`] as V3T)));
type V3T = [number, number, number];

/** Hangs the dropped mine's model on the dropper's three seats: mine_0 is the next to go. */
function loadMines(b: Built, mat: THREE.Material): void {
  const lm = landmineModel();
  if (!lm) return;
  SEATS.forEach((at, i) => {
    const m = new THREE.Mesh(lm.body, mat);
    m.position.copy(at);
    m.quaternion.copy(MINE_POSE);
    m.scale.setScalar(MINE_HELD);
    b.root.add(m);
    b.parts[`mine_${i}`] = m;
    b.rest[`mine_${i}`] = at;
  });
}

/** The held mines' material: the owner's ring faintly lit, the lamp waiting amber. */
function minesMaterial(ring: THREE.Color, shared?: Shared): THREE.MeshPhongMaterial {
  const m = material(ring.clone(), new THREE.Color("#ffae20"), shared);
  m.userData.u.uPaintK.value = GLOW.held;
  m.userData.u.uGlowK.value = GLOW.held * 0.5;
  return m;
}

/** The RPG tube's axis (tools/blender/weapon_greybox.py ROCKET_TILT = 12 degrees up). */
const RPG_DIR = new THREE.Vector3(0, Math.sin((12 * Math.PI) / 180), Math.cos((12 * Math.PI) / 180));

/** The cowl under a roof weapon: top radius (the turret ring), bottom radius, deepest reach below the origin (m,
 * weapon frame). */
const COWL_R = 0.25,
  COWL_B = 0.3,
  COWL_MAX = 0.18;
const DOWN = new THREE.Vector3(0, -1, 0);
const cowlMaterial = () =>
  new THREE.MeshPhongMaterial({ color: 0x24262b, shininess: 40, specular: 0x404040, side: THREE.DoubleSide });

const easeBack = (t: number) => {
  if (t >= 1) return 1;
  const s = 2.4;
  const x = t - 1;
  return 1 + x * x * ((s + 1) * x + s);
};

/** Per car body the cowl's triangles: 28 rays against the whole body, once per model instead of per car and match. */
const cowls = new WeakMap<THREE.BufferGeometry, number[]>();
function cowlRing(m: Mount, body: THREE.Object3D): number[] {
  body.updateWorldMatrix(true, true);
  const ray = new THREE.Raycaster();
  const N = 28;
  const s = m.scale;
  const pos: number[] = [];
  const top: number[] = [];
  const bot: number[] = [];
  for (let i = 0; i < N; i++) {
    const a = (i / N) * Math.PI * 2;
    const cx = Math.cos(a),
      cz = Math.sin(a);
    ray.set(new THREE.Vector3(m.at[0] + cx * COWL_B * s, m.at[1] + 0.6, m.at[2] + cz * COWL_B * s), DOWN);
    ray.far = 0.6 + COWL_MAX * s;
    const hit = ray.intersectObject(body, false)[0];
    const y = hit ? Math.max(-COWL_MAX, Math.min(-0.02, (hit.point.y - m.at[1]) / s - 0.03)) : -0.1;
    top.push(cx * COWL_R, 0.012, cz * COWL_R);
    bot.push(cx * COWL_B, y, cz * COWL_B);
  }
  // side band (top ring -> bottom ring) and a flat lid over the turret ring's open bottom
  for (let i = 0; i < N; i++) {
    const j = (i + 1) % N;
    const t0 = top.slice(i * 3, i * 3 + 3),
      t1 = top.slice(j * 3, j * 3 + 3),
      b0 = bot.slice(i * 3, i * 3 + 3),
      b1 = bot.slice(j * 3, j * 3 + 3);
    pos.push(...t0, ...b1, ...b0, ...t0, ...t1, ...b1);
    pos.push(0, 0.012, 0, ...t1, ...t0);
  }
  return pos;
}

/** The weapon a car holds. `root` goes on the car's root at its roof mount, at its nose mount for the battering
 * ram or on the rear bumper for the mines (the roof is empty then); the car views fling it on a wreck. */
export class RoofWeapon {
  readonly root = new THREE.Group();
  private inner = new THREE.Group();
  private mat: THREE.MeshPhongMaterial;
  private built = new Map<string, Built>();
  private cur: Built | null = null;
  kind = "";
  private popT = 9;
  private lastNext = -1;
  private lastAmmo = 0;
  private kick = 0;
  private spinVel = 0;
  private drum = 0;
  private pulse = 0;
  private ramT = 9;
  private slot = -1;
  private lastSlot = 0;
  private reload = 9;
  private dropT = 9;
  /** Seconds the emptied dropper stays on before the pea shooter takes over. */
  private emptyT = 0;
  private mines: THREE.MeshPhongMaterial | null = null;
  private readonly roof: Mount | null;

  /** `ring`: the owner's colour on the mines (the team's, as on the ground). */
  constructor(
    private model: string,
    paint: THREE.Color,
    private ring: THREE.Color,
    private shared?: Shared,
  ) {
    this.roof = mountOf(model);
    this.mat = material(paint.clone(), new THREE.Color(), shared);
    this.root.add(this.inner);
    this.reset();
  }

  private cowl: THREE.Mesh | null = null;

  /**
   * Seats the roof weapons on this car's body: a short dark cowl from the turret ring (r = COWL_R, the weapons'
   * origin) down onto the body, its bottom edge raycast onto the surface all round, so it hugs the roof (or pod,
   * airbox, sign...) with no gap. The body must be in the car frame (as the root is), not yet moved.
   */
  seat(body: THREE.Object3D): void {
    const m = this.roof;
    if (!m || this.cowl) return;
    const shape = (body as THREE.Mesh).geometry;
    let pos = cowls.get(shape);
    if (!pos) cowls.set(shape, (pos = cowlRing(m, body)));
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.computeVertexNormals();
    this.cowl = new THREE.Mesh(g, cowlMaterial());
    this.inner.add(this.cowl);
    this.reset();
  }

  /** One cowl material for a match's cars. (three.js draws by the order materials were made in, and where the cowl
   * meets the body at the same depth the later draw shows: call it when every car's own materials exist.) */
  static shareCowls(weapons: RoofWeapon[]): void {
    const mat = cowlMaterial();
    for (const w of weapons) if (w.cowl) w.cowl.material = mat;
  }

  /** Where the weapon shown sits. */
  get mount(): Mount | null {
    return weaponMountOf(this.model, this.kind);
  }

  /** On its mount (nose, rear bumper or roof): after a weapon change or a wreck that flung it. */
  reset(): void {
    const m = this.mount;
    if (this.cowl) this.cowl.visible = this.kind !== "ram" && this.kind !== "mine";
    this.root.visible = !!m;
    if (m) this.root.position.set(...m.at);
    this.root.quaternion.identity();
    this.root.scale.setScalar(m?.scale ?? 1);
    this.burn(0);
  }

  burn(k: number): void {
    this.mat.userData.u.uBurn.value = k;
    if (this.mines) this.mines.userData.u.uBurn.value = k;
  }

  /** Every point of the weapon on its mount, in the car's frame (for the shield's size). */
  points(out: number[], kind: string): void {
    const m = weaponMountOf(this.model, kind),
      b = this.build(kind);
    if (!m || !b) return;
    const at = new THREE.Matrix4().makeScale(m.scale, m.scale, m.scale).setPosition(...m.at);
    for (const [name, o] of Object.entries(b.parts)) {
      o.updateMatrix();
      const p = at.clone().multiply(o.matrix);
      pushPoints(out, (o as THREE.Mesh).geometry, p);
      // (it punches forward on a hit)
      if (name === "ram")
        pushPoints(out, (o as THREE.Mesh).geometry, new THREE.Matrix4().makeTranslation(0, 0, 0.35).multiply(p));
    }
  }

  /** A kind's model for this car, made once: in the scene from when it is first shown (what is there is walked every frame). */
  build(kind: string): Built | null {
    let b = this.built.get(kind) ?? null;
    if (b || !(b = instance(kind, this.mat))) return b;
    if (kind === "mine") loadMines(b, (this.mines = minesMaterial(this.ring, this.shared)));
    this.built.set(kind, b);
    return b;
  }

  private show(kind: string): void {
    if (this.cur) this.cur.root.visible = false;
    const b = this.build(kind);
    this.cur = b;
    if (b && !b.root.parent) this.inner.add(b.root);
    if (b) b.root.visible = true;
    this.mat.userData.u.uGlow.value.set(glowOf(kind));
    this.kind = kind;
    this.reset();
  }

  update(car: Car, time: number, dt: number): void {
    if (this.kind === "mine" && car.weapon === "pea" && car.nextFire !== this.lastNext) {
      // the last mine just went: the empty dropper stays while its gate is open
      this.lastNext = car.nextFire;
      this.emptyT = Math.max(0.01, car.nextFire - time);
      this.dropT = 0;
    }
    this.emptyT = car.weapon === "pea" ? Math.max(0, this.emptyT - dt) : 0;
    const empty = this.emptyT > 0;
    if (car.weapon !== this.kind && !empty) {
      const first = this.kind === "";
      this.show(car.weapon);
      this.popT = first ? 9 : 0;
      this.lastNext = car.nextFire;
      this.lastAmmo = car.ammo;
      this.spinVel = 0;
      this.pulse = 0;
      this.kick = 0;
      this.dropT = 9;
    }
    const b = this.cur;
    if (!b) return;
    const fired = car.nextFire !== this.lastNext;
    const used = car.ammo < this.lastAmmo;
    this.lastNext = car.nextFire;
    this.lastAmmo = car.ammo;
    this.popT += dt;
    const s = easeBack(Math.min(1, this.popT / 0.35));
    this.inner.scale.setScalar(Math.max(0.01, s));
    this.kick = fired ? 1 : this.kick * Math.exp(-dt * 11);
    // glow strengths stay near 1 so the HDR bloom only softens them (stronger rings bloomed into halos)
    let glowK = 1.0;
    let whole = 0.06;
    const P = b.parts;
    const R = b.rest;
    switch (this.kind) {
      case "pea":
        P.barrel?.position.set(R.barrel.x, R.barrel.y, R.barrel.z - this.kick * 0.14);
        glowK = 0.8 + 1.4 * this.kick;
        whole = 0.02;
        break;
      case "gatling":
        this.spinVel = fired ? Math.min(40, this.spinVel + 14) : this.spinVel * Math.exp(-dt * 1.6);
        if (P.spin) P.spin.rotation.z += this.spinVel * dt;
        glowK = 0.9 + this.spinVel * 0.015;
        whole = 0.025;
        break;
      case "grenade":
        if (fired) this.drum += Math.PI / 3;
        if (P.drum) P.drum.rotation.z += (this.drum - P.drum.rotation.z) * Math.min(1, dt * 14);
        P.barrel?.position.set(R.barrel.x, R.barrel.y, R.barrel.z - this.kick * 0.16);
        break;
      case "missile": {
        // three missiles on the pod fire in turn; the slot just fired reloads from below (a slide up over the refire) while
        // more than three remain, the last three go one by one
        if (fired) {
          this.slot = this.lastSlot;
          this.reload = 0;
        }
        this.lastSlot = car.ammo > 0 ? (car.ammo - 1) % 3 : 1;
        this.reload += dt;
        for (let i = 0; i < 3; i++) {
          const m = P[`missile_${i}`];
          if (!m) continue;
          const left = car.ammo < 0 ? 3 : car.ammo;
          const have = car.ammo < 0 || i < left || left > 3;
          // the fired slot reloads over most of the refire (TUNING: the live missile refire)
          const slide = (car.T ?? TUNING).weapons.missile.refire * 0.8;
          const back = i === this.slot ? Math.max(0, 1 - this.reload / slide) : 0;
          m.visible = have && back < 0.98;
          const r = R[`missile_${i}`];
          m.position.set(r.x, r.y - back * 0.25, r.z - back * 0.15);
        }
        glowK = 0.7;
        whole = 0.03;
        break;
      }
      case "sonic":
        this.pulse = fired ? 1 : this.pulse * Math.exp(-dt * 4);
        if (P.dish) {
          P.dish.rotation.y += dt * (1.2 + this.pulse * 8);
          P.dish.scale.setScalar(1 + 0.3 * this.pulse);
        }
        glowK = 0.5 + 0.12 * Math.sin(time * 7) + 0.8 * this.pulse;
        whole = 0;
        break;
      case "mine":
        this.dropMines(b, empty ? 0 : car.ammo < 0 ? 3 : Math.min(3, car.ammo), fired, dt, car);
        glowK = 0;
        whole = 0;
        break;
      case "plasma":
        glowK = 0.85 + 0.15 * Math.sin(time * 11) + 0.1 * Math.sin(time * 37) + 1.2 * this.kick;
        whole = 0.1;
        break;
      case "rocket": {
        // the RPG: the tube kicks back along its axis; the round on it is gone after a shot and a fresh one slides
        // in from the back of the tube before it can fire again, none when empty (rpgLoad: the car's state, so
        // remote / online cars show the same)
        const load = rpgLoad(car, time, (car.T ?? TUNING).weapons.rocket.reloadSlide);
        const back = this.kick * 0.18;
        P.tube?.position.set(R.tube.x, R.tube.y + back * RPG_DIR.y * -1, R.tube.z - back * RPG_DIR.z);
        if (P.warhead) {
          P.warhead.visible = load > 0;
          const k = 1 - load;
          const d = k * k * 0.9 + back;
          P.warhead.position.set(R.warhead.x, R.warhead.y - d * RPG_DIR.y, R.warhead.z - d * RPG_DIR.z);
        }
        glowK = 0.6;
        whole = 0.03;
        break;
      }
      case "ram":
        if (used) this.ramT = 0;
        this.ramT += dt;
        if (P.ram) {
          const t = this.ramT;
          const out = t < 0.08 ? t / 0.08 : Math.max(0, 1 - (t - 0.08) / 0.4);
          P.ram.position.set(R.ram.x, R.ram.y, R.ram.z + out * 0.35);
        }
        glowK = 1.2 + 0.3 * Math.sin(time * 3);
        whole = 0;
        break;
    }
    this.inner.position.z = -this.kick * whole;
    this.mat.userData.u.uGlowK.value = glowK;
  }

  /** The dropper: a drop throws the gate open and the mine is gone (it is in the world now), the ones above slide
   * down a seat and the gate shuts behind the next before it can go. */
  private dropMines(b: Built, left: number, fired: boolean, dt: number, car: Car): void {
    if (fired) this.dropT = 0;
    const t = this.dropT / (car.T ?? TUNING).weapons.mine.refire;
    this.dropT += dt;
    const slide = Math.min(1, Math.max(0, (t - 0.25) / 0.45)) ** 2;
    for (let i = 0; i < 3; i++) {
      const m = b.parts[`mine_${i}`];
      if (!m) continue;
      m.visible = i < left && (i < 2 || slide === 1);
      m.position.copy(b.rest[`mine_${i}`]);
      if (i < 2) m.position.lerp(b.rest[`mine_${i + 1}`], 1 - slide);
    }
    const open = Math.min(1, t / 0.12) * (1 - Math.min(1, Math.max(0, (t - 0.7) / 0.25)));
    if (b.parts.gate) b.parts.gate.rotation.x = -1.5 * open;
  }

  /** The current muzzle in world space (for effects that follow the gun); false when there is none. */
  muzzleWorld(car: Car, out: THREE.Vector3): boolean {
    const m = this.cur?.muzzles[muzzleName(this.kind, car.ammo)] ?? this.cur?.muzzles.muzzle;
    if (!m) return false;
    m.getWorldPosition(out);
    return true;
  }
}

/** The ram's plate on a car's nose beside whatever weapon it holds (EVERYONE'S A RAM), or null. */
export function ramNose(model: string, shared: Shared): THREE.Object3D | null {
  const m = weaponMountOf(model, "ram");
  if (!m) return null;
  const mat = material(new THREE.Color(), new THREE.Color(glowOf("ram")), shared);
  mat.userData.u.uGlowK.value = 1.2;
  const b = instance("ram", mat);
  if (!b) return null;
  const root = new THREE.Group();
  root.add(b.root);
  root.position.set(...m.at);
  root.scale.setScalar(m.scale);
  return root;
}

/** A pickup's floating model: the weapon / power-up centred on its middle, in its own colour, its parts merged into
 * one mesh (one draw); null until the models are loaded. */
export function pickupModel(kind: string, scale = 1.7): THREE.Object3D | null {
  if (!tpls.has(kind)) return null;
  // (the ram's is the pickup's own colour here, not the amber of its lamps on a car)
  const c = new THREE.Color(kind === "ram" ? TUNING.weapons.ram.color : glowOf(kind));
  // lit edges in the pickup's colour and some of it on the whole body: dark steel reads as that weapon from afar
  const mat = material(c.clone(), c.clone(), {
    uLocal: { value: new THREE.Color(0.3, 0.3, 0.32).add(c.clone().multiplyScalar(0.35)) },
    uRim: { value: c.clone().multiplyScalar(GLOW.pickupRim) },
  });
  mat.userData.u.uGlowK.value = kind === "sonic" || kind === "invis" ? 0.9 : 1.3;
  // (the ram's plate is flat black steel with no lamps: its hazard stripes shine, the black stays black)
  mat.userData.u.uLift.value = kind === "ram" ? 0.6 : 0.06;
  // the mines' beam holds a mine, not the dropper: from its back that is a bare plate
  const mine = kind === "mine";
  const b = instance(mine ? "landmine" : kind, mat)!;
  if (mine) b.root.rotation.x = 0.6;
  b.root.updateMatrixWorld(true);
  const geos = Object.values(b.parts).map((m) => {
    const g = (m as THREE.Mesh).geometry.clone().applyMatrix4(m.matrixWorld);
    for (const k of Object.keys(g.attributes)) if (!["position", "normal", "uv"].includes(k)) g.deleteAttribute(k);
    return g;
  });
  const geo = mergeGeometries(geos)!;
  geo.computeBoundingBox();
  geo.translate(...geo.boundingBox!.getCenter(new THREE.Vector3()).multiplyScalar(-1).toArray());
  const mesh = new THREE.Mesh(geo, mat);
  // the ram's plate is a car's width, a mine nearly that and the RPG a long tube: shrink them to the others' size
  mesh.scale.setScalar(scale * (kind === "ram" ? 0.62 : mine ? 0.7 : kind === "rocket" ? 0.8 : 1));
  return mesh;
}

/** The dropped land mine's model (src/view/fx/mines.ts): body and spikes geometry in the mine's frame (origin = the
 * bottom centre), the shared atlas and mask (r = owner ring, g = lamp); null until the models are loaded. */
export function landmineModel(): {
  body: THREE.BufferGeometry;
  spikes: THREE.BufferGeometry;
  map: THREE.Texture;
  mask: THREE.Texture;
} | null {
  const tpl = tpls.get("landmine");
  if (!tpl || !maskTex) return null;
  const geo = (part: string): THREE.BufferGeometry | null => {
    const m = tpl.children.find((c) => c.name.slice("landmine".length).replace(/^[._]/, "") === part) as
      THREE.Mesh | undefined;
    if (!m?.isMesh) return null;
    m.updateMatrix();
    return m.geometry.clone().applyMatrix4(m.matrix);
  };
  const body = geo("base"),
    spikes = geo("spikes");
  const map = (
    (tpl.children.find((c) => (c as THREE.Mesh).isMesh) as THREE.Mesh)?.material as THREE.MeshStandardMaterial
  )?.map;
  if (!body || !spikes || !map) return null;
  return { body, spikes, map, mask: maskTex };
}
