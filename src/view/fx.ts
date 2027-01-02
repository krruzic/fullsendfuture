// Weapons and effects on screen. Reads the world and its events; never writes back. Everything is drawn by a few
// GPU systems (src/view/fx/): sprites (stateless ring-buffer particles: smoke, glows, sparks, decals, light pools),
// trails (wingtip vortices, missile smoke cores, boost streaks, persistent skid marks) and per-frame "live" sprites
// for projectiles, plus a handful of meshes (missile / rocket / grenade bodies, mines, pickup icons and beams, shield
// shells; the sonic blast is src/view/fx/sonic.ts, what a battle leaves behind fx/marks.ts and fx/litter.ts). Emission is rate-based (accumulators), so
// effects look the same at any frame rate; nothing allocates per frame except the arena raycasts. docs/decisions.md
// "Effects" has the reasoning.
import * as THREE from "three";
import { GLOW } from "./glow.ts";
import { pickupModel } from "./weapons.ts";
import { sizeOf, type GameEvent, type World } from "../sim/world.ts";
import type { Tuning, WeaponKind } from "../sim/tuning.ts";
import { Surface } from "../sim/collide.ts";
import { Sprites, fxSize, hx, setFxAmbient, setFxSize, setFxTime, setViewTime } from "./fx/sprites.ts";
import { THEMES } from "./themes.ts";
import { Trails, newHead, type TrailHead } from "./fx/trails.ts";
import { FX } from "./fx/presets.ts";
import { Loose } from "./fx/ground.ts";
import { WheelSpray } from "./fx/wheels.ts";
import { BattleMarks, MARKS } from "./fx/marks.ts";
import { Litter } from "./fx/litter.ts";
import { cloakMaterial, shieldMaterial } from "./fx/shells.ts";
import type { Fit } from "./shieldFit.ts";
import type { CarViews } from "./cars.ts";
import { wingTip } from "./carWings.ts";
import { MineViews } from "./fx/mines.ts";
import { RoundViews } from "./fx/rounds.ts";
import { SonicView } from "./fx/sonic.ts";
import { BoomView } from "./fx/boom.ts";
import { rnd } from "./rand.ts";
import { noiseTexture } from "./noise.ts";

/** A pickup beam's height (m). */
const BEAM_H = 34;
/** The boost on a button. */
const DASH = "#ff8a30";
/** The halo's radius up close (m). */
const HALO_R = 1.9;

/** Pickup light beams, all in one instanced draw (instance colour = the weapon colour). */
function beamMaterial(gain: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    fog: false,
    uniforms: { time: { value: 0 }, gain: { value: gain } },
    // soft and see-through: a fresnel falloff to nothing at the silhouette, a fade in off the ground and out toward
    // the top, slow rising shimmer; faint up close (never washes out a view), a little stronger far away (thin there)
    vertexShader: `varying vec2 vUv; varying float vFace; varying vec3 vCol; varying float vDist;
      void main(){ vUv = uv; vCol = instanceColor;
        vec4 mv = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
        vec3 n = normalize(normalMatrix * mat3(instanceMatrix) * normal); vFace = abs(dot(n, normalize(-mv.xyz)));
        vDist = length(mv.xyz);
        gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `uniform float time; uniform float gain; varying vec2 vUv; varying float vFace; varying vec3 vCol; varying float vDist;
      void main(){ float y = vUv.y;
        float h = y * ${BEAM_H.toFixed(1)};
        // (max: the interpolated v lands a hair past 1 at the top rim, and pow of a negative is NaN: one such pixel
        // comes out of the bloom as a black square in the sky)
        float vert = smoothstep(0.0, 2.5, h) * pow(max(1.0 - y, 0.0), 2.4);
        float soft = vFace * vFace * (3.0 - 2.0 * vFace);
        float core = pow(vFace, 10.0);
        float shim = 0.8 + 0.2 * sin(h * 0.9 - time * 5.0 + vUv.x * 18.85) * sin(h * 0.37 + time * 1.7);
        float near = smoothstep(5.0, 26.0, vDist);
        float far = mix(1.0, 1.7, smoothstep(20.0, 60.0, vDist)) * mix(1.0, 0.35, smoothstep(70.0, 190.0, vDist));
        float a = (0.07 * soft + 0.12 * core) * vert * shim * near * far * gain;
        gl_FragColor = vec4(vCol, a); }`,
  });
}

/** The halo behind each floating pickup: a soft disc in a thin bright ring (weapons) or diamond (power-ups:
 * instance scale 2), facing the camera and set back from the
 * model, so its silhouette stands dark-on-light. It grows a little with distance to stay readable in a quarter view. */
function haloMaterial(gain: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    fog: false,
    uniforms: { gain: { value: gain } },
    vertexShader: `varying vec2 vP; varying vec3 vCol; varying float vNear; varying float vPower;
      void main(){ vPower = step(1.5, instanceMatrix[1][1]); vP = position.xy; vCol = instanceColor;
        vec4 mv = modelViewMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        float d = length(mv.xyz);
        vNear = smoothstep(4.0, 14.0, d);
        mv.xyz += normalize(mv.xyz) * 1.3;
        mv.xy += position.xy * ${HALO_R.toFixed(2)} * (1.0 + 0.2 * vPower) * mix(1.0, 1.6, smoothstep(25.0, 90.0, d));
        gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `uniform float gain; varying vec2 vP; varying vec3 vCol; varying float vNear; varying float vPower;
      void main(){ float r = mix(length(vP), abs(vP.x) + abs(vP.y), vPower);
        if (r > 1.0) discard;
        float ring = smoothstep(0.1, 0.0, abs(r - 0.84));
        float disc = pow(1.0 - r, 1.5);
        gl_FragColor = vec4(vCol, (0.55 * disc + 0.6 * ring) * vNear * gain); }`,
  });
}

/** What is left of a pickup while its weapon is in somebody's hands: its outline in its colour, see-through. */
function placeMaterial(col: THREE.Color): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    fog: false,
    uniforms: { col: { value: col } },
    vertexShader: `varying vec3 vN; varying vec3 vV;
      void main(){ vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vN = normalMatrix * normal; vV = -mv.xyz; gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `uniform vec3 col; varying vec3 vN; varying vec3 vV;
      void main(){ float d = length(vV), e = 1.0 - abs(dot(normalize(vN), vV / d));
        gl_FragColor = vec4(col * 0.9, (0.16 + 0.6 * e * e) * smoothstep(3.0, 9.0, d)); }`,
  });
}

/** A pickup's colour as light: hues the eye sees darker (blue, red, magenta) are lifted to the yellow's and the
 * white's strength. */
function lightOf(color: THREE.Color): THREE.Color {
  const lum = 0.2126 * color.r + 0.7152 * color.g + 0.0722 * color.b;
  return color
    .clone()
    .lerp(WHITE, 0.06)
    .multiplyScalar(Math.min(2, Math.max(0.8, Math.sqrt(0.45 / Math.max(0.05, lum)))));
}

function iconGeometry(kind: string): THREE.BufferGeometry {
  switch (kind) {
    case "gatling":
      return new THREE.CylinderGeometry(0.35, 0.35, 1.8, 8).rotateX(Math.PI / 2);
    case "grenade":
      return new THREE.SphereGeometry(0.7, 10, 8);
    case "missile":
      return new THREE.ConeGeometry(0.5, 1.8, 8).rotateX(Math.PI / 2);
    case "sonic":
      return new THREE.TorusGeometry(0.75, 0.22, 8, 16);
    case "mine":
      return new THREE.CylinderGeometry(0.8, 0.8, 0.3, 12);
    case "plasma":
      return new THREE.IcosahedronGeometry(0.8, 0);
    case "rocket":
      return new THREE.CylinderGeometry(0.3, 0.3, 1.6, 8).rotateZ(Math.PI / 2);
    case "ram":
      return new THREE.BoxGeometry(1.4, 0.8, 0.8);
    case "repair":
      return new THREE.BoxGeometry(1.4, 0.4, 0.4);
    case "shield":
      return new THREE.TorusGeometry(0.7, 0.18, 6, 6);
    default:
      return new THREE.OctahedronGeometry(0.8, 0);
  }
}

/** Where a wreck lay: it smoulders on. */
interface Embers {
  x: number;
  y: number;
  z: number;
  t: number;
  /** The battle's time then. */
  when: number;
  acc: number;
}
/** Seconds a wreck's place smokes. */
const SMOULDER = 24;

interface ShotFx {
  head: TrailHead;
  lx: number;
  ly: number;
  lz: number;
  seen: number;
}

interface CarFx {
  skid: TrailHead[];
  hot: TrailHead[];
  tips: TrailHead[];
  boost: TrailHead[];
  smokeAcc: number;
  fireAcc: number;
  tyreAcc: number[];
  hubAcc: number;
  wreckAcc: number;
  airAcc: number;
  shield: THREE.Mesh;
  shieldMat: THREE.ShaderMaterial;
  shieldOn: number;
  /** The bubble's size now, on its way to the car's (weapon changes, wings). */
  shieldFit: Fit | null;
  cloak: THREE.Mesh | null;
  repairT: number;
  spawnT: number;
}

const SHOT_LOOK: Record<string, { core: number; glow: number; streak: number; shutter: number; i: number }> = {
  pea: { core: 0.75, glow: 2.4, streak: 0, shutter: 0, i: 5 },
  gatling: { core: 0.5, glow: 1.6, streak: 0.22, shutter: 0.055, i: 6 },
  plasma: { core: 2.6, glow: 6, streak: 1.2, shutter: 0.02, i: 5 },
  rocket: { core: 1.0, glow: 2.6, streak: 0, shutter: 0, i: 4 },
  missile: { core: 1.1, glow: 3.0, streak: 0, shutter: 0, i: 4 },
  grenade: { core: 0.45, glow: 1.4, streak: 0, shutter: 0, i: 3 },
};

const EXPLODE_SCALE: Record<string, number> = { car: 1, grenade: 0.85, missile: 0.42, rocket: 0.75, mine: 0.9 };

const DUST: Record<string, string> = {
  tundra: "#e6eef8",
  roadkill: "#8c8478",
  station: "#a09a8c",
  downtown: "#8a8682",
  factory: "#6a625a",
  atomic: "#8a9a80",
  stadium: "#9a8e78",
  default: "#9a9288",
};

const v = new THREE.Vector3();
/** A shield with no car to fit (nothing has attached one). */
const SHIELD: Fit = { r: new THREE.Vector3(2.2, 1.45, 3.1), y: 0.15, z: 0 };
const q = new THREE.Quaternion();
const tint = new THREE.Color();
const tint2 = new THREE.Color();
const DOWN = { x: 0, y: -1, z: 0 };
const ro = { x: 0, y: 0, z: 0 };
const rd = { x: 0, y: 0, z: 0 };

/** A pickup spot's model, and what it is a model of. */
interface PickupView {
  kind: string;
  icon: THREE.Object3D;
  /** What stands there while the weapon is out. */
  place: THREE.Mesh;
  acc: number;
}

export class Fx {
  /** What smoke and dust are lit by in the arena's designed look. */
  private ambient = new THREE.Color(1, 1, 1);
  private hourly = new THREE.Color();
  /** The same by the hour (src/view/day): `k` the designed look's share of it, `open` the light out in the open. */
  daylight(open: THREE.Color, k: number): void {
    setFxAmbient(this.hourly.copy(open).lerp(this.ambient, k));
  }
  readonly root = new THREE.Group();
  /** For the perf overlay: sprites written per second (spawns plus live projectile sprites). */
  readonly particles = { live: 0 };
  private pools = new Sprites({ cap: 512, order: 2, decal: true });
  private livePools = new Sprites({ cap: 256, order: 2, decal: true, immediate: true });
  private smoke = new Sprites({ cap: 3000, order: 3 });
  private glow = new Sprites({ cap: 5000, order: 5 });
  private live = new Sprites({ cap: 800, order: 6, immediate: true });
  private skids = new Trails(4000, 1, true);
  private trails = new Trails(2000, 4);
  /** What the wheels kick up. */
  readonly spray: WheelSpray;
  private rounds: RoundViews;
  private rocks: THREE.InstancedMesh;
  private pickupViews: PickupView[] = [];
  private powerViews: PickupView[] = [];
  private beams: THREE.InstancedMesh;
  private beamN = 0;
  private halos: THREE.InstancedMesh;
  private pickupCols = new Map<string, THREE.Color>();
  private mines: MineViews;
  private sonic: SonicView;
  private boom: BoomView;
  /** What the battle leaves on the arena, and what is left of its wrecks. */
  readonly marks: BattleMarks;
  readonly litter: Litter;
  private smoulders: Embers[] = [];
  private full = true;
  private tmp = new THREE.Object3D();
  private col = new THREE.Color();
  private now = 0;
  private shotFx = new Map<number, ShotFx>();
  private frame = 0;
  private dtAvg = 1 / 60;
  private density = 1;
  private cars: CarFx[] = [];
  private carViews: CarViews | null = null;
  private dustCol: THREE.Color;
  private teamCols: THREE.Color[];
  private weaponCols = new Map<string, THREE.Color>();

  constructor(
    private world: World,
    private T: Tuning,
    private colors: string[],
  ) {
    this.spray = new WheelSpray(world);
    if (this.spray.on) this.root.add(this.spray.sprites.mesh);
    this.marks = new BattleMarks(world, this.spray.ground);
    this.litter = new Litter(world, {
      trail: (p, hot) => {
        this.smoke.burst(FX.dmgSmoke, 1, p.x, p.y, p.z, 0, 0, 0, 0.8, -1e5, 0, 0, 0, tint2.copy(hx("#2a2a2e")));
        if (hot) this.smoke.burst(FX.fire, 1, p.x, p.y, p.z, 0, 0, 0, 0.7);
      },
      sparks: (p) => this.glow.burst(FX.hitSparks, 4, p.x, p.y, p.z, 0, 1, 0, 0.7),
    });
    this.root.add(
      this.marks.root,
      this.litter.root,
      this.pools.mesh,
      this.livePools.mesh,
      this.skids.mesh,
      this.smoke.mesh,
      this.trails.mesh,
      this.glow.mesh,
      this.live.mesh,
    );
    const arena = world.spec.arena;
    this.dustCol = new THREE.Color(DUST[arena.theme ?? arena.name] ?? DUST.default);
    const th = THEMES[arena.theme ?? arena.name] ?? THEMES.test;
    const amb = new THREE.Color(th.hemiSky).lerp(WHITE, 0.6).multiplyScalar(th.hemi + th.sunIntensity * 0.5);
    setFxAmbient(amb.setRGB(clamp(amb.r, 0.3, 1), clamp(amb.g, 0.3, 1), clamp(amb.b, 0.3, 1)));
    this.ambient = amb.clone();
    this.teamCols = colors.map((c) => new THREE.Color(c));
    for (const [k, w] of Object.entries(T.weapons)) this.weaponCols.set(k, new THREE.Color(w.color));
    for (const [k, p] of Object.entries(T.powerups)) this.weaponCols.set(k, new THREE.Color(p.color));
    for (const [k, c] of this.weaponCols) this.pickupCols.set(k, lightOf(c));
    this.weaponCols.set("car", new THREE.Color("#ffb050"));

    this.rocks = new THREE.InstancedMesh(rockGeometry(), rockMaterial(), 16);
    this.rocks.frustumCulled = false;
    this.root.add(this.rocks);
    this.rounds = new RoundViews(
      world,
      T,
      { live: this.live, livePools: this.livePools, glow: this.glow, smoke: this.smoke, trails: this.trails },
      { ground: (x, y, z, r) => this.ground(x, y, z, r), n: this.gN },
    );
    this.root.add(this.rounds.root);
    this.sonic = new SonicView(
      world,
      T,
      { glow: this.glow, smoke: this.smoke, pools: this.pools, livePools: this.livePools },
      { ground: (x, y, z, r) => this.ground(x, y, z, r), n: this.gN, dust: () => this.surfaceColor(this.gSurf) },
    );
    this.root.add(this.sonic.root);
    this.boom = new BoomView(
      world,
      { glow: this.glow, smoke: this.smoke },
      {
        ground: (x, y, z, r) => this.ground(x, y, z, r),
        dust: () => this.surfaceColor(this.gSurf),
        cars: () => this.carViews,
      },
    );
    this.root.add(this.boom.root);

    const nb = world.pickups.length + world.powers.length;
    this.beams = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.5, 0.95, BEAM_H, 14, 1, true).translate(0, BEAM_H / 2, 0),
      beamMaterial((th.beams ?? 1) * GLOW.beam),
      Math.max(1, nb),
    );
    this.beams.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, nb) * 3), 3);
    this.beams.frustumCulled = false;
    this.beams.renderOrder = 5;
    this.root.add(this.beams);
    this.halos = new THREE.InstancedMesh(
      new THREE.PlaneGeometry(2, 2),
      haloMaterial(Math.sqrt(th.beams ?? 1) * GLOW.pickupHalo),
      Math.max(1, nb),
    );
    this.halos.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, nb) * 3), 3);
    this.halos.frustumCulled = false;
    this.halos.renderOrder = 5;
    this.root.add(this.halos);
    for (const p of world.pickups) this.pickupViews.push(this.pickupView(p.kind, T.weapons[p.kind].color));
    for (const p of world.powers) this.powerViews.push(this.pickupView(p.kind, T.powerups[p.kind].color));
    this.mines = new MineViews(world, this.teamCols, this.T.weapons.mine.trigger);
    this.root.add(this.mines.root);
    const bubble = new THREE.SphereGeometry(1, 32, 16);
    for (const car of world.cars) {
      const mat = shieldMaterial();
      const shield = new THREE.Mesh(bubble, mat);
      shield.visible = false;
      shield.renderOrder = 7;
      this.root.add(shield);
      this.cars.push({
        skid: car.body.wheels.map(newHead),
        hot: car.body.wheels.map(newHead),
        tips: [newHead(), newHead()],
        boost: [newHead(), newHead()],
        smokeAcc: 0,
        fireAcc: 0,
        tyreAcc: car.body.wheels.map(() => 0),
        hubAcc: 0,
        wreckAcc: 0,
        airAcc: 0,
        shield,
        shieldMat: mat,
        shieldOn: 0,
        shieldFit: null,
        cloak: null,
        repairT: -10,
        spawnT: -10,
      });
    }
  }

  /** A quality preset. */
  setQuality(id: string): void {
    this.spray.setQuality(id);
    this.marks.setQuality(id);
    this.litter.setQuality(id);
    this.full = id !== "low" && id !== "mobile";
    this.mines.setLite(!this.full);
  }

  /** The sprite systems, for the rules' effects (src/view/rulesView.ts). */
  get systems(): { glow: Sprites; smoke: Sprites; pools: Sprites } {
    return { glow: this.glow, smoke: this.smoke, pools: this.pools };
  }

  /** Hook into the car views: the cloak shimmer sits on their bodies. */
  attach(cv: CarViews): void {
    this.carViews = cv;
    cv.views.forEach((v, i) => {
      const cloak = new THREE.Mesh(v.body.geometry, cloakMaterial());
      cloak.scale.setScalar(1.02);
      cloak.visible = false;
      cloak.renderOrder = 7;
      v.body.add(cloak);
      this.cars[i].cloak = cloak;
    });
  }

  private pickupView(kind: string, color: string): PickupView {
    // the weapon / power-up model (src/view/weapons.ts); a simple shape until the models load
    const icon =
      pickupModel(kind) ??
      new THREE.Mesh(
        iconGeometry(kind),
        new THREE.MeshLambertMaterial({ color, emissive: new THREE.Color(color).multiplyScalar(0.7) }),
      );
    this.root.add(icon);
    const place = new THREE.Mesh((icon as THREE.Mesh).geometry, placeMaterial(new THREE.Color(color)));
    place.scale.copy(icon.scale);
    place.visible = false;
    place.renderOrder = 5;
    this.root.add(place);
    return { kind, icon, place, acc: rnd() };
  }

  /** Ground under a point: y (and the normal / surface in gHit), or null. */
  private gN = { x: 0, y: 1, z: 0 };
  private gSurf: Surface = Surface.Road;
  private ground(x: number, y: number, z: number, range = 30): number | null {
    ro.x = x;
    ro.y = y + 0.5;
    ro.z = z;
    const h = this.world.arena.world.raycast(ro, DOWN, range);
    if (!h) return null;
    this.gN.x = h.normal.x;
    this.gN.y = h.normal.y;
    this.gN.z = h.normal.z;
    this.gSurf = h.surface;
    return h.point.y;
  }

  private surfaceColor(s: Surface): THREE.Color {
    if (s === Surface.Ice) return tint2.copy(hx("#eef6ff"));
    if (s === Surface.Dirt) return tint2.copy(hx("#6e5236"));
    return tint2.copy(this.dustCol);
  }

  /** What an explosion leaves on the arena, by what went off (`radius`: the sim's, m). */
  private scorch(kind: string, x: number, y: number, z: number, radius: number): void {
    const K = this.marks,
      W = this.T.weapons;
    if (kind === "rocket" && radius > W.rocket.radius * fxSize + 1) {
      K.blast(MARKS.meteor, x, y, z);
      K.blast(MARKS.pit, x, y, z);
    } else if (kind === "rocket" || kind === "missile" || kind === "grenade" || kind === "mine" || kind === "car")
      K.blast(MARKS[kind], x, y, z, 0.88 + 0.24 * rnd());
    else K.blast(MARKS.burst, x, y, z, clamp(radius / 4, 0.7, 1.6) / fxSize);
  }

  /** Car `i` leaves its wreck: what burnt under it, its wheels, a little smoke. */
  private leave(i: number): void {
    const v = this.carViews?.views[i];
    if (!v || v.alive || !v.hulk) return;
    const p = v.root.position,
      gy = this.ground(p.x, p.y, p.z, 3);
    if (gy === null) return;
    this.marks.put(MARKS.wreck, p.x, gy, p.z, this.gN.x, this.gN.y, this.gN.z, 0.9 + 0.25 * rnd());
    // (two of the four: the rest were burnt)
    let n = 0;
    for (const w of v.wheels) if (w.off && w.off.life > 0 && n++ < 2) this.litter.wheel(w.mesh, w.off.r);
    if (!this.full) return;
    if (this.smoulders.length > 3) this.smoulders.shift();
    this.smoulders.push({ x: p.x, y: gy, z: p.z, t: this.now, when: this.world.time, acc: 0 });
  }

  private smoulder(dt: number): void {
    for (const s of this.smoulders) {
      const k = 1 - (this.now - s.t) / SMOULDER;
      if (k <= 0) continue;
      s.acc += dt * (0.6 + 6 * k * k);
      for (; s.acc >= 1; s.acc--) {
        const x = s.x + (rnd() - 0.5) * 2.4,
          z = s.z + (rnd() - 0.5) * 2.4;
        this.smoke.burst(FX.smoulder, 1, x, s.y + 0.15, z, 0, 0, 0, 0.5 + 0.7 * k);
        if (rnd() < 1.6 * k - 0.8) this.glow.burst(FX.embers, 1, x, s.y + 0.1, z, 0, 1, 0, 0.35, s.y + 0.03);
      }
    }
    while (this.smoulders.length && this.now - this.smoulders[0].t > SMOULDER) this.smoulders.shift();
  }

  /** An explosion: flash, fireball, smoke, sparks, embers, chunks, shock rings, light pool and what it leaves. */
  private explode(kind: string, x: number, y: number, z: number, radius: number): void {
    this.scorch(kind, x, y, z, radius);
    const s = EXPLODE_SCALE[kind] ?? 0.7;
    const gy = this.ground(x, y, z, 12);
    const floor = gy ?? -1e5;
    const wcol = kind === "car" ? null : (this.weaponCols.get(kind) ?? null);
    const G = this.glow,
      S = this.smoke;
    G.burst(FX.flash, 1, x, y + 0.5, z, 0, 0, 0, s);
    if (wcol)
      G.burst(FX.fireCore, 2, x, y + 0.3, z, 0, 0, 0, s * 1.2, floor, 0, 0, 0, tint.copy(wcol).lerp(WHITE, 0.4));
    G.burst(FX.fireCore, 4, x, y + 0.5, z, 0, 0, 0, s);
    S.burst(FX.fireball, Math.round(10 * s + 3), x, y + 0.6, z, 0, 0, 0, s, floor);
    S.burst(FX.boomSmoke, Math.round(8 * s + 2), x, y + 1, z, 0, 0, 0, s, floor);
    G.burst(FX.sparks, Math.round(44 * s), x, y + 0.5, z, 0, 1, 0, s, floor + 0.05);
    G.burst(FX.embers, Math.round(22 * s), x, y + 0.6, z, 0, 0, 0, s, floor + 0.05);
    S.burst(FX.chunks, Math.round(18 * s), x, y + 0.6, z, 0, 1, 0, s, floor + 0.08);
    G.burst(FX.shockAir, 1, x, y + 1, z, 0, 0, 0, s);
    if (kind === "mine") {
      const by = gy ?? y;
      G.burst(FX.mineColumn, 22, x, by + 0.2, z, 0, 1, 0, 1, floor);
      G.burst(FX.flash, 1, x, by + 1.5, z, 0, 0, 0, 0.8, -1e5, 0, 0, 0, tint.copy(hx("#ff6a3a")));
      S.burst(FX.chunks, 10, x, by + 0.3, z, 0, 1, 0, 0.8, floor + 0.08, 0, 0, 0, tint2.copy(hx("#2b2e34")));
    }
    if (gy !== null && y - gy < 6) {
      const n = this.gN;
      this.pools.plane(FX.shockGround, x, gy, z, n.x, n.y, n.z, 2 * s);
      S.burst(
        FX.landDust,
        Math.round(6 * s),
        x,
        gy + 0.4,
        z,
        0,
        0,
        0,
        s * 1.4,
        gy,
        0,
        0,
        0,
        this.surfaceColor(this.gSurf),
      );
    }
  }

  /** Bullet / plasma impact on the arena, by surface. */
  private impact(kind: WeaponKind, x: number, y: number, z: number, nx: number, ny: number, nz: number): void {
    ro.x = x + nx * 0.4;
    ro.y = y + ny * 0.4;
    ro.z = z + nz * 0.4;
    rd.x = -nx;
    rd.y = -ny;
    rd.z = -nz;
    const h = this.world.arena.world.raycast(ro, rd, 1.2, true);
    const surf = h ? h.surface : Surface.Road;
    const wc = this.weaponCols.get(kind) ?? WHITE;
    const big = kind === "plasma" ? 1.8 : kind === "gatling" ? 0.6 : 1;
    const G = this.glow,
      S = this.smoke;
    if (kind === "pea") {
      this.peaPop(x + nx * 0.15, y + ny * 0.15, z + nz * 0.15, nx, ny, nz, wc);
      const dc =
        surf === Surface.Ice
          ? tint2.copy(hx("#f2f8ff"))
          : surf === Surface.Dirt
            ? tint2.copy(hx("#6e5236"))
            : tint2.copy(this.dustCol);
      S.burst(FX.dust, 1, x, y, z, nx, ny, nz, 0.6, ny > 0.5 ? y : -1e5, 0, 0, 0, dc);
      return;
    }
    G.burst(
      FX.hitFlash,
      1,
      x + nx * 0.2,
      y + ny * 0.2,
      z + nz * 0.2,
      0,
      0,
      0,
      big,
      -1e5,
      0,
      0,
      0,
      tint.copy(wc).lerp(WHITE, 0.5),
    );
    if (surf === Surface.Ice) {
      G.burst(FX.iceSpray, Math.round(10 * big), x, y, z, nx, ny, nz, 1);
      S.burst(
        FX.dust,
        Math.round(2 * big),
        x,
        y,
        z,
        nx,
        ny,
        nz,
        big * 0.8,
        ny > 0.5 ? y : -1e5,
        0,
        0,
        0,
        tint2.copy(hx("#f2f8ff")),
      );
    } else {
      G.burst(FX.hitSparks, Math.round(9 * big), x, y, z, nx, ny, nz, 1, -1e5, 0, 0, 0, null);
      const dc = surf === Surface.Dirt ? tint2.copy(hx("#6e5236")) : tint2.copy(this.dustCol);
      S.burst(
        FX.dust,
        Math.max(1, Math.round(2 * big)),
        x,
        y,
        z,
        nx,
        ny,
        nz,
        big * 0.7,
        ny > 0.5 ? y : -1e5,
        0,
        0,
        0,
        dc,
      );
      if (kind !== "gatling" || rnd() < 0.3)
        S.burst(FX.chips, Math.round(4 * big), x, y, z, nx, ny, nz, 1, -1e5, 0, 0, 0, dc.multiplyScalar(0.6));
    }
    if (kind === "gatling") this.marks.pock(MARKS.bullet, x, y, z, nx, ny, nz);
    if (kind === "plasma") {
      this.marks.put(MARKS.plasma, x, y, z, nx, ny, nz, 0.9 + 0.25 * rnd());
      G.burst(FX.arc, 2, x, y, z, 0, 0, 0, 1.4, -1e5, 0, 0, 0, tint.copy(wc));
      const gy = this.ground(x, y, z, 4);
      if (gy !== null) this.pools.plane(FX.lightPool, x, gy, z, this.gN.x, this.gN.y, this.gN.z, 7, tint.copy(wc));
    }
  }

  /** A pea bursting: flash, a soft ring and round blobs (impacts and hits). */
  private peaPop(x: number, y: number, z: number, nx: number, ny: number, nz: number, c: THREE.Color): void {
    const G = this.glow;
    G.burst(FX.hitFlash, 1, x, y, z, 0, 0, 0, 0.8, -1e5, 0, 0, 0, tint.copy(c).lerp(WHITE, 0.5));
    G.burst(FX.peaPop, 1, x, y, z, 0, 0, 0, 1, -1e5, 0, 0, 0, tint.copy(c).lerp(WHITE, 0.3));
    G.burst(FX.peaBits, 6, x, y, z, nx, ny, nz, 1, -1e5, 0, 0, 0, tint.copy(c));
  }

  handle(events: readonly GameEvent[]): void {
    this.rounds.handle(events);
    this.sonic.handle(events);
    this.boom.handle(events);
    const w = this.world;
    const G = this.glow,
      S = this.smoke;
    for (const e of events) {
      // (each thing as big as what it comes from: GIANT, TINY)
      setFxSize(this.eventSize(e));
      switch (e.type) {
        case "fire": {
          const car = w.cars[e.car];
          const bv = car.body.vel;
          const wc = this.weaponCols.get(e.weapon) ?? WHITE;
          const { x, y, z } = e.pos;
          const d = e.dir;
          if (e.weapon === "mine") break;
          // the sonic's flash, dust, floor shock and dome: src/view/fx/sonic.ts
          if (e.weapon === "sonic") break;
          if (e.weapon === "pea") {
            tint.copy(wc).lerp(WHITE, 0.5);
            G.burst(FX.muzzleStar, 1, x, y, z, 0, 0, 0, 0.6, -1e5, bv.x, bv.y, bv.z, tint);
            G.burst(FX.peaPop, 1, x, y, z, 0, 0, 0, 0.7, -1e5, bv.x, bv.y, bv.z, tint);
            const gy = this.ground(x, y, z, 4);
            if (gy !== null) this.pools.plane(FX.lightPool, x, gy, z, this.gN.x, this.gN.y, this.gN.z, 2.5, tint, 0.6);
            break;
          }
          const big = e.weapon === "plasma" ? 1.7 : e.weapon === "gatling" ? 0.7 : e.weapon === "grenade" ? 0.7 : 1;
          tint.copy(wc).lerp(WHITE, 0.55);
          G.burst(FX.muzzleStar, 1, x, y, z, 0, 0, 0, big, -1e5, bv.x, bv.y, bv.z, tint);
          G.burst(
            FX.muzzleFlame,
            e.weapon === "gatling" ? 1 : 2,
            x,
            y,
            z,
            d.x,
            d.y,
            d.z,
            big,
            -1e5,
            bv.x,
            bv.y,
            bv.z,
            tint,
          );
          G.burst(FX.muzzleSparks, Math.round(4 * big), x, y, z, d.x, d.y, d.z, 1, -1e5, bv.x, bv.y, bv.z, tint);
          if (e.weapon === "rocket" || e.weapon === "missile" || e.weapon === "grenade")
            S.burst(FX.muzzlePuff, 5, x - d.x, y, z - d.z, -d.x, -d.y + 0.3, -d.z, 1, -1e5, bv.x, bv.y, bv.z);
          const gy = this.ground(x, y, z, 4);
          if (gy !== null)
            this.pools.plane(FX.lightPool, x, gy, z, this.gN.x, this.gN.y, this.gN.z, 3.5 * big, tint, 0.8);
          break;
        }
        case "impact":
          this.impact(e.kind, e.pos.x, e.pos.y, e.pos.z, e.normal.x, e.normal.y, e.normal.z);
          break;
        case "hit": {
          const { x, z } = e.pos;
          const y = e.pos.y + 0.5;
          const c = this.cars[e.car];
          if (e.shielded) {
            const b = w.cars[e.car].body;
            const u = c.shieldMat.uniforms;
            (u.uHit.value as THREE.Vector4).set(x - b.pos.x, y - b.pos.y, z - b.pos.z, this.now);
            G.burst(FX.hitSparks, 8, x, y, z, 0, 0, 0, 1, -1e5, 0, 0, 0, tint.copy(hx("#7fc0ff")));
            break;
          }
          // (the arena's own: src/view/rulesView.ts)
          if (e.weapon === "sonic" || e.weapon === "ring" || e.weapon === "lava" || e.weapon === "ooze") break;
          if (e.weapon === "ram") {
            // the ram's plate landing: a white flash, a shock ring and a fan of sparks
            G.burst(FX.flash, 1, x, y, z, 0, 0, 0, 0.7);
            G.burst(FX.shockAir, 1, x, y, z, 0, 0, 0, 1.4);
            G.burst(FX.hitSparks, 30, x, y, z, 0, 1, 0, 1.6);
            S.burst(FX.chips, 8, x, y, z, 0, 1, 0, 1.3, -1e5, 0, 0, 0, tint2.copy(hx("#3a3c42")));
            const gy = this.ground(x, y, z, 4);
            if (gy !== null) this.pools.plane(FX.shockGround, x, gy, z, this.gN.x, this.gN.y, this.gN.z, 1.4);
            break;
          }
          if (e.weapon === "pea") {
            this.peaPop(x, y, z, 0, 1, 0, this.weaponCols.get("pea") ?? WHITE);
            S.burst(FX.chips, 2, x, y, z, 0, 1, 0, 1, -1e5, 0, 0, 0, tint2.copy(hx("#58585e")));
            break;
          }
          const wc = e.weapon === "crash" ? WHITE : (this.weaponCols.get(e.weapon) ?? WHITE);
          G.burst(FX.hitFlash, 1, x, y, z, 0, 0, 0, 1.3, -1e5, 0, 0, 0, tint.copy(wc).lerp(WHITE, 0.4));
          G.burst(FX.hitSparks, Math.min(26, 8 + Math.round(e.dmg / 4)), x, y, z, 0, 1, 0, 1.2);
          S.burst(FX.chips, 5, x, y, z, 0, 1, 0, 1.2, -1e5, 0, 0, 0, tint2.copy(hx("#58585e")));
          break;
        }
        case "explode":
          this.explode(e.kind, e.pos.x, e.pos.y, e.pos.z, e.radius);
          break;
        case "kill": {
          const at = w.cars[e.victim].body.pos;
          this.litter.wreck(e.victim, this.carViews, at.x, at.y, at.z);
          if (e.killer < 0 || e.killer === e.victim) break;
          const b = w.cars[e.victim].body;
          const kc = this.teamCols[w.cars[e.killer].team % this.teamCols.length];
          tint.copy(kc).multiplyScalar(1.5);
          G.burst(FX.collectRing, 1, b.pos.x, b.pos.y + 2, b.pos.z, 0, 0, 0, 3.5, -1e5, 0, 0, 0, tint);
          G.burst(FX.column, 18, b.pos.x, b.pos.y, b.pos.z, 0, 1, 0, 1.2, -1e5, 0, 0, 0, tint);
          break;
        }
        case "bounce": {
          const { x, y, z } = e.pos;
          G.burst(FX.hitSparks, 5, x, y, z, 0, 1, 0, 0.7, -1e5, 0, 0, 0, tint.copy(hx("#b0ffb0")));
          S.burst(FX.dust, 2, x, y, z, 0, 1, 0, 0.6, y - 0.2, 0, 0, 0, this.dustCol);
          break;
        }
        case "crash": {
          const { x, y, z } = e.pos;
          const k = Math.min(1.6, e.speed / 18);
          G.burst(FX.hitFlash, 1, x, y, z, 0, 0, 0, 1 + k);
          G.burst(FX.hitSparks, Math.min(40, Math.round(e.speed * 1.2)), x, y, z, 0, 1, 0, 1 + k * 0.5);
          S.burst(FX.chips, Math.round(4 + k * 6), x, y, z, 0, 1, 0, 1, -1e5, 0, 0, 0, tint2.copy(hx("#5a5a60")));
          if (k > 0.6) G.burst(FX.shockAir, 1, x, y, z, 0, 0, 0, 0.5 * k);
          break;
        }
        case "wheelOff": {
          const { x, y, z } = e.pos;
          const bv = w.cars[e.car].body.vel;
          G.burst(FX.hitFlash, 1, x, y, z, 0, 0, 0, 1.6);
          G.burst(FX.hitSparks, 30, x, y, z, 0, 1, 0, 1.3, -1e5, bv.x, bv.y, bv.z);
          S.burst(FX.chips, 8, x, y, z, 0, 1, 0, 1.3, -1e5, bv.x, bv.y, bv.z, tint2.copy(hx("#4a4a50")));
          S.burst(FX.muzzlePuff, 4, x, y, z, 0, 1, 0, 1.5);
          break;
        }
        case "scrape": {
          const b = w.cars[e.car].body;
          const n = Math.min(14, Math.round(e.speed / 1.5));
          G.burst(FX.hitSparks, n, e.pos.x, e.pos.y - 0.3, e.pos.z, 0, 1, 0, 1, -1e5, b.vel.x, b.vel.y, b.vel.z);
          break;
        }
        case "land": {
          if (e.speed < 3 || this.spray.soft(e.car)) break;
          const b = w.cars[e.car].body;
          const gy = this.ground(b.pos.x, b.pos.y, b.pos.z, 4);
          if (gy === null) break;
          const k = Math.min(2, e.speed / 9);
          const sc = this.surfaceColor(this.gSurf);
          S.burst(
            FX.landDust,
            Math.round(6 + k * 8),
            b.pos.x,
            gy + 0.3,
            b.pos.z,
            0,
            0,
            0,
            0.6 + k * 0.5,
            gy,
            b.vel.x * 0.3,
            0,
            b.vel.z * 0.3,
            sc,
          );
          if (e.speed > 9) {
            G.burst(
              FX.hitSparks,
              Math.round(e.speed),
              b.pos.x,
              gy + 0.15,
              b.pos.z,
              0,
              1,
              0,
              1,
              gy + 0.05,
              b.vel.x,
              0,
              b.vel.z,
            );
            this.pools.plane(
              FX.shockGround,
              b.pos.x,
              gy,
              b.pos.z,
              this.gN.x,
              this.gN.y,
              this.gN.z,
              1.2,
              tint.copy(hx("#605850")),
              0.5,
            );
          }
          break;
        }
        case "pickup": {
          const c = this.weaponCols.get(e.kind) ?? WHITE;
          tint.copy(c).multiplyScalar(1.4);
          const { x, y, z } = e.pos;
          G.burst(FX.collectRing, 1, x, y + 1, z, 0, 0, 0, 1, -1e5, 0, 0, 0, tint);
          G.burst(FX.collect, 22, x, y + 1, z, 0, 0, 0, 1, -1e5, 0, 0, 0, tint);
          G.burst(FX.column, 10, x, y, z, 0, 1, 0, 0.8, -1e5, 0, 0, 0, tint);
          const gy = this.ground(x, y, z, 6);
          if (gy !== null) this.pools.plane(FX.lightPool, x, gy, z, this.gN.x, this.gN.y, this.gN.z, 8, tint);
          if (e.kind === "repair") this.cars[e.car].repairT = this.now;
          if (e.kind === "shield") this.cars[e.car].shieldOn = 0;
          if (e.kind === "invis") {
            const b = w.cars[e.car].body;
            G.burst(
              FX.sparkle,
              24,
              b.pos.x,
              b.pos.y + 0.5,
              b.pos.z,
              0,
              0,
              0,
              1.5,
              -1e5,
              b.vel.x,
              b.vel.y,
              b.vel.z,
              tint.copy(hx("#c8f4ff")),
            );
          }
          break;
        }
        case "sonic": {
          const p = w.cars[e.owner]?.body.pos ?? e.pos,
            gy = this.ground(p.x, p.y, p.z, 3);
          if (gy !== null) this.marks.put(MARKS.sonic, p.x, gy, p.z, this.gN.x, this.gN.y, this.gN.z);
          break;
        }
        case "respawn": {
          this.leave(e.car);
          const b = w.cars[e.car].body;
          const tc = this.teamCols[w.cars[e.car].team % this.teamCols.length];
          tint.copy(tc).lerp(WHITE, 0.35).multiplyScalar(1.5);
          this.cars[e.car].spawnT = this.now;
          G.burst(FX.column, 26, b.pos.x, b.pos.y + 14, b.pos.z, 0, -1, 0, 1.1, -1e5, 0, 0, 0, tint);
          G.burst(FX.collectRing, 1, b.pos.x, b.pos.y + 0.5, b.pos.z, 0, 0, 0, 2.2, -1e5, 0, 0, 0, tint);
          G.burst(FX.sparkle, 16, b.pos.x, b.pos.y + 0.5, b.pos.z, 0, 0, 0, 2, -1e5, 0, 0, 0, tint);
          const gy = this.ground(b.pos.x, b.pos.y, b.pos.z, 4);
          if (gy !== null) {
            this.pools.plane(FX.shockGround, b.pos.x, gy, b.pos.z, this.gN.x, this.gN.y, this.gN.z, 1.6, tint);
            this.pools.plane(FX.lightPool, b.pos.x, gy, b.pos.z, this.gN.x, this.gN.y, this.gN.z, 10, tint);
          }
          for (const h of this.cars[e.car].skid) h.live = false;
          break;
        }
        case "wings": {
          if (!e.open) break;
          const b = w.cars[e.car].body;
          G.burst(FX.air, 8, b.pos.x, b.pos.y, b.pos.z, 0, 0, 0, 1, -1e5, b.vel.x, b.vel.y, b.vel.z);
          break;
        }
        case "wingboost": {
          // the deploy push: a flare and a puff from each wing tip, thrown back
          const b = w.cars[e.car].body;
          const car = w.cars[e.car];
          q.set(b.q.x, b.q.y, b.q.z, b.q.w);
          tint.copy(hx("#ffb45a"));
          for (const side of [1, -1]) {
            wingTip(car.model, side, 0.6, v).multiplyScalar(fxSize).applyQuaternion(q);
            const [x, y, z] = [b.pos.x + v.x, b.pos.y + v.y, b.pos.z + v.z];
            G.burst(
              FX.boostSpark,
              10,
              x,
              y,
              z,
              -b.vel.x * 0.3,
              0,
              -b.vel.z * 0.3,
              1.2,
              -1e5,
              b.vel.x,
              b.vel.y,
              b.vel.z,
              tint,
            );
            G.burst(FX.air, 5, x, y, z, 0, 0, 0, 1, -1e5, b.vel.x * 0.7, b.vel.y * 0.7, b.vel.z * 0.7);
          }
          break;
        }
        case "dash": {
          // the boost: a ring and fire thrown back the way it came from
          const b = w.cars[e.car].body;
          const x = b.pos.x - e.x * 1.9 * fxSize,
            z = b.pos.z - e.z * 1.9 * fxSize;
          tint.copy(hx(DASH));
          G.burst(
            FX.boostSpark,
            26,
            x,
            b.pos.y - 0.1,
            z,
            -e.x * 14,
            0,
            -e.z * 14,
            1.5,
            -1e5,
            b.vel.x * 0.5,
            0,
            b.vel.z * 0.5,
            tint,
          );
          this.pools.plane(FX.shockGround, x, b.pos.y, z, e.x, 0, e.z, 1.1, tint);
          const gy = e.air ? null : this.ground(b.pos.x, b.pos.y, b.pos.z, 3);
          if (gy !== null) {
            this.pools.plane(FX.lightPool, x, gy, z, this.gN.x, this.gN.y, this.gN.z, 7, tint, 0.8);
            this.smoke.burst(
              FX.dust,
              6,
              x,
              gy + 0.3,
              z,
              -e.x * 5,
              1,
              -e.z * 5,
              0.8,
              gy,
              0,
              0,
              0,
              tint2.copy(hx("#6a6a70")),
            );
          }
          break;
        }
        case "boost": {
          const b = w.cars[e.car].body;
          tint.copy(hx("#7aff4a"));
          G.burst(FX.boostSpark, 16, b.pos.x, b.pos.y - 0.3, b.pos.z, 0, 0, 0, 1.5, -1e5, b.vel.x, b.vel.y, b.vel.z);
          const gy = this.ground(b.pos.x, b.pos.y, b.pos.z, 3);
          if (gy !== null)
            this.pools.plane(FX.lightPool, b.pos.x, gy, b.pos.z, this.gN.x, this.gN.y, this.gN.z, 7, tint, 0.8);
          break;
        }
        case "mine":
          break;
        case "fence": {
          const { x, y, z } = e.pos;
          const b = w.cars[e.car].body;
          const hv = Math.hypot(b.vel.x, b.vel.z) || 1;
          const k = Math.min(1.5, 0.5 + e.speed / 20);
          tint.copy(hx("#5ad8ff")).multiplyScalar(2);
          this.pools.plane(FX.fenceHex, x, y, z, -b.vel.x / hv, 0, -b.vel.z / hv, 5 * k, tint);
          G.burst(FX.arc, 3, x, y, z, 0, 0, 0, k * 1.5, -1e5, 0, 0, 0, tint);
          G.burst(FX.hitSparks, 12, x, y, z, -b.vel.x, 0, -b.vel.z, k, -1e5, 0, 0, 0, tint);
          break;
        }
        case "fizzle":
          G.burst(
            FX.hitSparks,
            6,
            e.pos.x,
            e.pos.y + 0.3,
            e.pos.z,
            0,
            1,
            0,
            0.5,
            -1e5,
            0,
            0,
            0,
            tint.copy(hx("#ffb060")),
          );
          this.smoke.burst(
            FX.dust,
            3,
            e.pos.x,
            e.pos.y + 0.2,
            e.pos.z,
            0,
            1,
            0,
            0.5,
            -1e5,
            0,
            0,
            0,
            tint.copy(hx("#6a6a70")),
          );
          break;
        case "disarm":
          G.burst(FX.sparkle, 10, e.pos.x, e.pos.y + 0.3, e.pos.z, 0, 0, 0, 1, -1e5, 0, 0, 0, tint.copy(hx("#9fffa0")));
          G.burst(
            FX.hitSparks,
            8,
            e.pos.x,
            e.pos.y + 0.3,
            e.pos.z,
            0,
            1,
            0,
            0.8,
            -1e5,
            0,
            0,
            0,
            tint.copy(hx("#9fffa0")),
          );
          break;
      }
    }
    setFxSize(1);
  }

  private eventSize(e: GameEvent): number {
    if ("size" in e && e.size !== undefined) return e.size;
    const i = "car" in e ? e.car : "victim" in e ? e.victim : "owner" in e ? e.owner : -1;
    return e.type === "pickup" ? 1 : (this.world.cars[i]?.T.car.size ?? 1);
  }

  update(dt: number, time: number, cam?: THREE.Camera): void {
    void cam;
    this.now += dt;
    setFxTime(this.now);
    // adaptive density: thin the bursts when frames run long (a slow GPU in a big fight), recover slowly
    if (dt > 0) {
      this.dtAvg += (dt - this.dtAvg) * 0.05;
      const want = this.dtAvg > 0.021 ? 0.5 : this.dtAvg > 0.0185 ? 0.75 : 1;
      this.density += (want - this.density) * (want < this.density ? 0.2 : 0.01);
      this.smoke.density = this.glow.density = this.spray.density = this.density;
    }
    this.frame++;
    const w = this.world;
    this.live.begin();
    this.livePools.begin();
    this.projectiles(dt, time);
    this.pickups(dt, time);
    this.mineDt = dt;
    this.minesAndWaves(time);
    this.carEffects(dt, time);
    this.litter.update(dt, this.shade);
    this.smoulder(dt);
    this.marks.update();
    for (let i = 0; i < 4; i++) {
      const car = w.cars[i];
      const hpk = car && car.alive ? car.hp / car.T.car.hp : 1;
      this.lowHealth[i] = hpk < 0.25 ? 0.06 + (0.08 + 0.06 * Math.sin(time * 7)) * (1 - hpk / 0.25) : 0;
    }
    const n =
      this.pools.written +
      this.livePools.written +
      this.smoke.written +
      this.glow.written +
      this.live.written +
      this.spray.sprites.written;
    if (dt > 0) this.particles.live += (n / dt - this.particles.live) * Math.min(1, dt * 2);
    this.pools.flush();
    this.livePools.flush();
    this.smoke.flush();
    this.spray.sprites.flush();
    this.glow.flush();
    this.live.flush();
    this.skids.flush();
    this.trails.flush();
  }

  /** The effects `lag` s ago, for the view being drawn; 0: now. */
  behind(lag: number): void {
    setViewTime(this.now - lag);
    this.boom.at(this.now - lag);
  }

  /** A cut to another moment of the battle: what is in the air is over, and nothing is joined up across it. `to`: back to
   * that time of the battle, whose events since will come again; what they left on the arena is taken away till then. */
  cut(to = Infinity): void {
    this.now += 9;
    this.marks.back(to);
    this.litter.back(to);
    this.smoulders = this.smoulders.filter((s) => s.when <= to);
    for (const c of this.cars) for (const h of [...c.skid, ...c.hot, ...c.tips, ...c.boost]) h.live = false;
    this.shotFx.clear();
    this.rounds.cut();
  }

  /** Everything drawn with a model that has come: before the shaders are compiled (Game.warm), not at its first use. */
  ready(): void {
    this.rounds.ready();
    this.mines.useModel();
    if (this.carViews) this.litter.ready(this.carViews);
  }

  /** Per player: the low-health red rim pulse (0..1) for the grade's flash. */
  readonly lowHealth = [0, 0, 0, 0];

  private projectiles(dt: number, time: number): void {
    const w = this.world;
    const L = this.live;
    this.rounds.update(dt, this.now);
    this.sonic.update(this.now);
    this.boom.update(dt, this.now);
    let nr = 0;
    for (const s of w.shots) {
      const look = SHOT_LOOK[s.kind];
      if (!look || this.rounds.owns(s)) continue;
      const wc = this.weaponCols.get(s.kind) ?? WHITE;
      const { x, y, z } = s.pos;
      const vx = s.vel.x,
        vy = s.vel.y,
        vz = s.vel.z;
      const sp = Math.hypot(vx, vy, vz) || 1;
      const dx = vx / sp,
        dy = vy / sp,
        dz = vz / sp;
      let f = this.shotFx.get(s.id);
      if (!f) {
        f = { head: newHead(), lx: x, ly: y, lz: z, seen: 0 };
        this.shotFx.set(s.id, f);
      }
      f.seen = this.frame;
      setFxSize(sizeOf(s));
      tint.copy(wc).lerp(WHITE, 0.35);
      if (s.kind === "rocket" || s.kind === "missile") {
        // body, exhaust flame, nozzle glow, smoke puffs every ~0.5 m, a smoke core ribbon
        if (s.meteor) {
          if (nr < 16) {
            this.tmp.position.set(x, y, z);
            this.tmp.rotation.set(time * 3.1 + s.id, time * 2.3, s.id * 1.7);
            this.tmp.scale.setScalar(1.7);
            this.tmp.updateMatrix();
            this.rocks.setMatrixAt(nr++, this.tmp.matrix);
          }
        }
        const back = s.meteor ? 2.4 : 0.85;
        const nx = x - dx * back,
          ny = y - dy * back,
          nz = z - dz * back;
        const flick = 0.8 + rnd() * 0.4;
        tint.copy(hx(s.meteor ? "#ff8a30" : "#fff0d0")).multiplyScalar(4 * flick * (s.meteor ? 1.6 : 1));
        L.put(
          nx,
          ny,
          nz,
          -dx * 1.4 * flick,
          -dy * 1.4 * flick,
          -dz * 1.4 * flick,
          1,
          0.5,
          0.5,
          FX.shotFlame,
          FX.shotFlame.tile,
          0,
          -1e5,
          this.now,
          1,
          tint,
        );
        L.put(
          nx,
          ny,
          nz,
          0,
          0,
          0,
          1,
          look.core * flick,
          0,
          FX.shotCore,
          FX.shotCore.tile,
          0,
          -1e5,
          this.now,
          1,
          tint.copy(wc).lerp(WHITE, 0.5).multiplyScalar(look.i),
        );
        L.put(
          x,
          y,
          z,
          0,
          0,
          0,
          1,
          look.glow,
          0,
          FX.shotGlow,
          FX.shotGlow.tile,
          0,
          -1e5,
          this.now,
          0.5,
          tint.copy(wc).multiplyScalar(1.2),
        );
        const spacing = s.kind === "missile" ? 0.3 : 0.45;
        let ddx = nx - f.lx,
          ddy = ny - f.ly,
          ddz = nz - f.lz;
        let dist = Math.hypot(ddx, ddy, ddz);
        if (dist > 30) {
          f.lx = nx;
          f.ly = ny;
          f.lz = nz;
          dist = 0;
        }
        if (dist >= spacing) {
          ddx /= dist;
          ddy /= dist;
          ddz /= dist;
          for (let t = spacing; t <= dist; t += spacing) {
            const px = f.lx + ddx * spacing,
              py = f.ly + ddy * spacing,
              pz = f.lz + ddz * spacing;
            this.smoke.burst(FX.trailPuff, 1, px, py, pz, 0, 0, 0, s.meteor ? 2.2 : s.kind === "missile" ? 1.1 : 0.8);
            if (s.meteor) this.smoke.burst(FX.fire, 2, px, py, pz, 0, 0, 0, 2.6);
            f.lx = px;
            f.ly = py;
            f.lz = pz;
          }
        }
        this.trails.extend(
          f.head,
          nx,
          ny,
          nz,
          0.25,
          0.25,
          hx("#ffffff"),
          0.45,
          s.kind === "missile" ? 0.9 : 0.5,
          0.9,
          0.15,
        );
        if (s.kind === "missile" && Math.sin(time * 18) > 0)
          L.put(
            x + dx * 0.6,
            y + dy * 0.6,
            z + dz * 0.6,
            0,
            0,
            0,
            1,
            0.6,
            0,
            FX.shotCore,
            FX.shotCore.tile,
            0,
            -1e5,
            this.now,
            1,
            tint.copy(wc).multiplyScalar(5),
          );
        this.underGlow(x, y, z, wc, 5, 0.5);
        continue;
      }
      if (s.kind === "pea") {
        // a pea: a round white-hot ball in a soft halo with a short tapering trail, no tracer streak
        const age = w.time - s.born;
        const k = Math.min(1, age / 0.05);
        const wob = 1 + 0.12 * Math.sin(this.now * 50 + s.id);
        L.put(
          x,
          y,
          z,
          0,
          0,
          0,
          1,
          look.core * (0.5 + 0.5 * k) * wob,
          0,
          FX.shotCore,
          FX.shotCore.tile,
          0,
          -1e5,
          this.now,
          1,
          tint.copy(wc).lerp(WHITE, 0.6).multiplyScalar(look.i),
        );
        L.put(x, y, z, 0, 0, 0, 1, look.glow * wob, 0, FX.shotGlow, FX.shotGlow.tile, 0, -1e5, this.now, 0.4, wc);
        this.trails.extend(f.head, x, y, z, 0.2, 0.02, tint.copy(wc).multiplyScalar(2), 0.55, 0.05, 0, 1);
        this.underGlow(x, y, z, wc, 3, 0.35);
        continue;
      }
      // gatling, plasma: hot core, halo, a streak `shutter` s of flight long trailing the round (was the full
      // velocity: 115-150 m lines through the round, read as lasers)
      const i = look.i;
      const sh = look.shutter;
      if (look.streak > 0)
        L.put(
          x - vx * sh * 0.5,
          y - vy * sh * 0.5,
          z - vz * sh * 0.5,
          vx * sh,
          vy * sh,
          vz * sh,
          1,
          look.streak,
          0,
          FX.shotStreak,
          FX.shotStreak.tile,
          0,
          -1e5,
          this.now,
          1,
          tint.copy(wc).lerp(WHITE, 0.3).multiplyScalar(i),
        );
      L.put(
        x,
        y,
        z,
        0,
        0,
        0,
        1,
        look.core,
        0,
        FX.shotCore,
        FX.shotCore.tile,
        0,
        -1e5,
        this.now,
        1,
        tint
          .copy(wc)
          .lerp(WHITE, 0.45)
          .multiplyScalar(i * 0.8),
      );
      L.put(x, y, z, 0, 0, 0, 1, look.glow, 0, FX.shotGlow, FX.shotGlow.tile, 0, -1e5, this.now, 0.45, tint.copy(wc));
      if (s.kind === "plasma") {
        L.put(
          x,
          y,
          z,
          0,
          0,
          0,
          1,
          look.core * 1.4,
          0,
          FX.shotArc,
          FX.shotArc.tile,
          rnd() * 6.3,
          -1e5,
          this.now,
          1,
          tint.copy(wc).lerp(WHITE, 0.3).multiplyScalar(3),
        );
        if (rnd() < dt * 40)
          this.glow.burst(FX.plasmaShed, 1, x, y, z, 0, 0, 0, 1, -1e5, vx, vy, vz, tint.copy(wc).multiplyScalar(1.5));
        this.underGlow(x, y, z, wc, 7, 0.7);
      }
    }
    setFxSize(1);
    if (this.frame % 30 === 0) for (const [id, f] of this.shotFx) if (f.seen !== this.frame) this.shotFx.delete(id);
    this.rocks.count = nr;
    this.rocks.instanceMatrix.needsUpdate = true;
    this.rocks.visible = nr > 0;
  }

  /** A light pool on the ground under something glowing (fades with height). */
  private underGlow(x: number, y: number, z: number, c: THREE.Color, size: number, k: number): void {
    const gy = this.ground(x, y, z, 8);
    if (gy === null) return;
    const h = y - gy;
    const a = k * Math.max(0, 1 - h / 8);
    if (a < 0.02) return;
    this.livePools.put(
      x,
      gy,
      z,
      this.gN.x,
      this.gN.y,
      this.gN.z,
      1,
      size * (1 + h * 0.15),
      0,
      FX.pool,
      FX.pool.tile,
      0,
      -1e5,
      this.now,
      a,
      c,
    );
  }

  private pickups(dt: number, time: number): void {
    const w = this.world;
    this.beamN = 0;
    (this.beams.material as THREE.ShaderMaterial).uniforms.time.value = time;
    const viewsOf = (
      list: typeof this.pickupViews,
      i: number,
      on: boolean,
      // out: the weapon is in somebody's hands (its ghost keeps the place); soon 0..1: a power-up's ring closing in
      out: boolean,
      soon: number,
      x: number,
      y: number,
      z: number,
      kind: string,
      spin: number,
    ) => {
      const pv = list[i];
      pv.icon.visible = on;
      pv.place.visible = out && !on;
      if (!on && !out && soon <= 0) return;
      pv.icon.position.set(x, y + 0.5 + Math.sin(time * 2.5 + i) * 0.25, z);
      pv.icon.rotation.set(spin * time * 0.7, time * 1.8 + i, 0);
      const full = this.pickupCols.get(kind) ?? WHITE;
      if (!on) {
        if (out) {
          pv.place.position.set(x, y, z);
          pv.place.rotation.set(pv.icon.rotation.x, i, 0);
        }
        const r = 4.4 + 5 * (soon > 0 ? 1 - soon : 0);
        const k = out ? 0.25 : 0.2 + 0.5 * soon;
        const at = this.now;
        this.livePools.put(x, y - 1.1, z, 0, 1, 0, 1, r, 0, FX.ring, FX.ring.tile, 0, -1e5, at, 1, tint.copy(full).multiplyScalar(2 * GLOW.ring * k)); // prettier-ignore
        return;
      }
      const c = full;
      this.tmp.position.set(x, y - 1.2, z);
      this.tmp.rotation.set(0, 0, 0);
      this.tmp.scale.setScalar(1);
      this.tmp.updateMatrix();
      this.beams.setMatrixAt(this.beamN, this.tmp.matrix);
      this.beams.setColorAt(this.beamN, c);
      this.tmp.position.copy(pv.icon.position);
      this.tmp.scale.setScalar(list === this.powerViews ? 2 : 1);
      this.tmp.updateMatrix();
      this.halos.setMatrixAt(this.beamN, this.tmp.matrix);
      this.halos.setColorAt(this.beamN++, c);
      // a steady ring on the floor, and one that runs out from it
      this.livePools.put(
        x,
        y - 1.1,
        z,
        0,
        1,
        0,
        1,
        4.4,
        0,
        FX.ring,
        FX.ring.tile,
        0,
        -1e5,
        this.now,
        1,
        tint.copy(c).multiplyScalar(2 * GLOW.ring),
      );
      this.livePools.put(
        x,
        y - 1.1,
        z,
        0,
        1,
        0,
        1,
        3.2 + ((time * 1.5 + i * 0.3) % 1) * 2.5,
        0,
        FX.ring,
        FX.ring.tile,
        0,
        -1e5,
        this.now,
        1 - ((time * 1.5 + i * 0.3) % 1),
        tint.copy(c).multiplyScalar(2 * GLOW.ring),
      );
      pv.acc += dt * 6;
      if (pv.acc >= 1) {
        pv.acc -= 1;
        this.glow.burst(
          FX.mote,
          1,
          x + (rnd() - 0.5) * 2,
          y - 0.8,
          z + (rnd() - 0.5) * 2,
          0,
          0,
          0,
          1,
          -1e5,
          0,
          0,
          0,
          tint.copy(c).lerp(WHITE, 0.3),
        );
      }
    };
    // RANDOM WEAPONS: a spot came back with another weapon
    w.pickups.forEach((p, i) => {
      const old = this.pickupViews[i];
      if (old.kind === p.kind) return;
      this.root.remove(old.icon, old.place);
      this.pickupViews[i] = { ...this.pickupView(p.kind, this.T.weapons[p.kind].color), acc: old.acc };
    });
    w.pickups.forEach((p, i) =>
      viewsOf(
        this.pickupViews,
        i,
        p.holder < 0 && w.time >= p.readyAt,
        // (1e9: a tool or the trailer has put it away)
        p.holder >= 0 || (w.time < p.readyAt && p.readyAt < 1e8),
        0,
        p.pos.x,
        p.pos.y,
        p.pos.z,
        p.kind,
        0,
      ),
    );
    w.powers.forEach((p, i) => {
      const pos = w.powerPos(p);
      const left = p.readyAt - w.time;
      const soon = left > 0 ? Math.max(0, 1 - left / this.T.rules.powerupNotice) : 0;
      viewsOf(this.powerViews, i, left <= 0, false, soon, pos.x, pos.y, pos.z, p.kind, 1);
    });
    this.beams.count = this.beamN;
    this.beams.visible = this.beamN > 0;
    this.beams.instanceMatrix.needsUpdate = true;
    if (this.beams.instanceColor) this.beams.instanceColor.needsUpdate = true;
    this.halos.count = this.beamN;
    this.halos.visible = this.beamN > 0;
    this.halos.instanceMatrix.needsUpdate = true;
    if (this.halos.instanceColor) this.halos.instanceColor.needsUpdate = true;
  }

  private mineDt = 0;
  private mineGround = { y: 0, nx: 0, ny: 1, nz: 0 };
  private mineHooks = {
    ground: (x: number, y: number, z: number) => {
      const gy = this.ground(x, y, z, 2);
      if (gy === null) return null;
      const g = this.mineGround;
      g.y = gy;
      g.nx = this.gN.x;
      g.ny = this.gN.y;
      g.nz = this.gN.z;
      return g;
    },
    shadow: (x: number, y: number, z: number, nx: number, ny: number, nz: number, size: number, a: number) => {
      this.livePools.put(
        x,
        y,
        z,
        nx,
        ny,
        nz,
        1,
        size,
        0,
        FX.contactShadow,
        FX.contactShadow.tile,
        0,
        -1e5,
        this.now,
        a,
      );
    },
    armed: (x: number, y: number, z: number) => {
      this.glow.burst(FX.sparkle, 3, x, y + 0.35, z, 0, 1, 0, 0.5, -1e5, 0, 0, 0, tint.copy(hx("#ffd0b0")));
    },
    landed: (x: number, y: number, z: number) => {
      this.smoke.burst(FX.dust, 4, x, y + 0.15, z, 0, 1, 0, 0.6, y, 0, 0, 0, this.dustCol);
      this.glow.burst(FX.hitSparks, 4, x, y + 0.1, z, 0, 1, 0, 0.5, y, 0, 0, 0, null);
    },
  };

  /** Photo mode: the light over the pickups, and one car's shield, shown or not (update() shows them again). */
  dress(beams: boolean, noShield: number): void {
    this.beams.visible = this.halos.visible = beams && this.beamN > 0;
    this.cars.forEach((c, i) => (c.shield.visible = i !== noShield && c.shieldOn > 0.01));
  }

  /** The view about to be drawn (car index; `h` pixels high; `unit`: one level of the finished picture in the scene's
   * units): your own mines read as safe in your view. */
  setViewer(i: number, cam: THREE.PerspectiveCamera, h: number, unit: number): void {
    this.mines.setViewer(i, 2 / (cam.projectionMatrix.elements[5] * h), unit);
    this.sonic.setViewer(i);
  }

  private minesAndWaves(time: number): void {
    const w = this.world;
    const M = this.T.weapons.mine;
    this.mines.update(this.now, this.mineDt, M.arm, M.trigger, this.mineHooks);
  }

  private carEffects(dt: number, time: number): void {
    const w = this.world;
    const G = this.glow,
      S = this.smoke;
    w.cars.forEach((car, i) => {
      const c = this.cars[i];
      const b = car.body;
      const size = car.T.car.size;
      setFxSize(size);
      q.set(b.q.x, b.q.y, b.q.z, b.q.w);
      // shield bubble
      const shieldT = car.shieldUntil - w.time;
      const want = car.alive && shieldT > 0 ? (shieldT < 3 ? (Math.sin(time * 30) > -0.3 ? 1 : 0.2) : 1) : 0;
      c.shieldOn += (want - c.shieldOn) * Math.min(1, dt * 10);
      c.shield.visible = c.shieldOn > 0.01;
      if (!c.shield.visible) c.shieldFit = null;
      if (c.shield.visible) {
        const cv = this.carViews;
        const fit = cv?.shieldFit(i, b.wingsOpen);
        if (fit) {
          const f = (c.shieldFit ??= { r: fit.r.clone(), y: fit.y, z: fit.z });
          const k = Math.min(1, dt * 14);
          f.r.lerp(fit.r, k);
          f.y += (fit.y - f.y) * k;
          f.z += (fit.z - f.z) * k;
        }
        const f = c.shieldFit ?? SHIELD;
        // (where the car is drawn, which is between ticks)
        const at = cv?.views[i].root;
        if (at) c.shield.quaternion.copy(at.quaternion);
        else c.shield.quaternion.copy(q);
        c.shield.position.set(0, f.y, f.z).applyQuaternion(c.shield.quaternion);
        c.shield.position.add(at ? at.position : v.set(b.pos.x, b.pos.y, b.pos.z));
        const pop = 1 + 0.25 * Math.max(0, 1 - c.shieldOn) * Math.sin(c.shieldOn * 9);
        c.shield.scale.copy(f.r).multiplyScalar(pop);
        c.shieldMat.uniforms.uTime.value = this.now;
        c.shieldMat.uniforms.uAlpha.value = c.shieldOn;
      }
      if (c.cloak) {
        c.cloak.visible = car.alive && w.invisible(car);
        if (c.cloak.visible) (c.cloak.material as THREE.ShaderMaterial).uniforms.uTime.value = this.now;
      }
      if (!car.alive) {
        // the hulk burns until the respawn
        const hv = this.carViews?.views[i];
        if (hv) {
          const p = hv.root.position;
          const wy = this.ground(p.x, p.y, p.z, 6) ?? -1e5;
          c.wreckAcc += dt * 14;
          while (c.wreckAcc >= 1) {
            c.wreckAcc -= 1;
            S.burst(FX.wreckSmoke, 1, p.x, p.y + 0.8, p.z, 0, 0, 0, 1, wy);
            if (rnd() < 0.6) S.burst(FX.fire, 1, p.x, p.y + 0.5, p.z, 0, 0, 0, 1.4, wy);
          }
          this.underGlow(p.x, p.y, p.z, tint2.copy(hx("#ff7a2a")), 7, 0.45 + 0.15 * Math.sin(time * 13 + i));
        }
        for (const h of c.skid) h.live = false;
        for (const h of c.tips) h.live = false;
        return;
      }
      const hpk = car.hp / car.T.car.hp;
      // damage: grey wisps < 60%, dark smoke < 35%, fire < 18%, from the engine bay
      if (hpk < 0.6) {
        v.set(0, 0.45, 1.3).multiplyScalar(size).applyQuaternion(q);
        const ex = b.pos.x + v.x,
          ey = b.pos.y + v.y,
          ez = b.pos.z + v.z;
        const rate = hpk < 0.35 ? 34 : 18;
        c.smokeAcc += dt * rate;
        while (c.smokeAcc >= 1) {
          c.smokeAcc -= 1;
          const dark = hpk < 0.35;
          tint2.set(dark ? "#2a2a2e" : "#9a9aa0");
          S.burst(FX.dmgSmoke, 1, ex, ey, ez, 0, 0, 0, dark ? 1.25 : 0.9, -1e5, b.vel.x, b.vel.y, b.vel.z, tint2);
        }
        if (hpk < 0.18) {
          c.fireAcc += dt * 16;
          while (c.fireAcc >= 1) {
            c.fireAcc -= 1;
            S.burst(FX.fire, 1, ex, ey - 0.1, ez, 0, 0, 0, 1, -1e5, b.vel.x, b.vel.y, b.vel.z);
          }
          if (rnd() < dt * 6) G.burst(FX.embers, 2, ex, ey, ez, 0, 0, 0, 0.6, -1e5, b.vel.x, b.vel.y, b.vel.z);
        } else if (hpk < 0.35 && rnd() < dt * 2)
          G.burst(FX.hubSparks, 4, ex, ey, ez, 0, 1, 0, 1, -1e5, b.vel.x, b.vel.y, b.vel.z);
      }
      // wheels: skid marks, tyre smoke / spray, missing-wheel hubs
      v.set(0, 0, 1).applyQuaternion(q);
      const fx = v.x,
        fz = v.z;
      setFxSize(1);
      this.spray.car(i, b, v.x, v.y, v.z);
      setFxSize(size);
      v.set(1, 0, 0).applyQuaternion(q);
      const rx = v.x,
        ry = v.y,
        rz = v.z;
      const speed = Math.hypot(b.vel.x, b.vel.z);
      b.wheels.forEach((wh, k) => {
        const skid = c.skid[k];
        const hot = c.hot[k];
        if (!wh.contact) {
          skid.live = hot.live = false;
          return;
        }
        const px = wh.point.x + wh.normal.x * 0.02,
          py = wh.point.y + wh.normal.y * 0.02,
          pz = wh.point.z + wh.normal.z * 0.02;
        if (wh.lost) {
          if (speed > 3) {
            c.hubAcc += dt * Math.min(60, speed * 2.5);
            while (c.hubAcc >= 1) {
              c.hubAcc -= 1;
              G.burst(FX.hubSparks, 2, px, py + 0.05, pz, -b.vel.x, 2, -b.vel.z, 1, py, b.vel.x, b.vel.y, b.vel.z);
            }
            this.skids.extend(skid, px, py, pz, 0.12, 0.12, hx("#2a2622"), 0.7, 30, 0, 0, true, rx, ry, rz, 0.15);
            this.trails.extend(
              hot,
              px,
              py + 0.01,
              pz,
              0.2,
              0.2,
              tint.copy(hx("#ff7a20")).multiplyScalar(3),
              1,
              0.5,
              0,
              1,
              true,
              rx,
              ry,
              rz,
              0.15,
            );
            this.livePools.put(
              px,
              py,
              pz,
              wh.normal.x,
              wh.normal.y,
              wh.normal.z,
              1,
              2.2,
              0,
              FX.pool,
              FX.pool.tile,
              0,
              -1e5,
              this.now,
              0.6 + rnd() * 0.3,
              tint2.copy(hx("#ff8a30")),
            );
          } else skid.live = hot.live = false;
          return;
        }
        hot.live = false;
        // clay, snow, turf ... (an invisible car's too, as its tyre smoke: something drives there)
        const loose = this.spray.under(i, k);
        if (loose) {
          setFxSize(1);
          this.spray.wheel(i, k, dt, fx, fz);
          setFxSize(size);
        }
        const soft = loose !== Loose.None && loose !== Loose.Grit;
        const slip = wh.slip;
        const sliding = slip > 4.5 || (wh.sliding && speed > 6);
        if (!sliding || wh.surface === Surface.Pad) {
          skid.live = false;
          return;
        }
        const ice = wh.surface === Surface.Ice;
        const dirt = wh.surface === Surface.Dirt;
        const k01 = Math.min(1, (slip - 3) / 10);
        const markCol = ice && !soft ? "#dfeeff" : soft ? this.spray.mark(i, k, tint) : dirt ? "#2a1e14" : "#0b0b0c";
        const markA = ice ? 0.35 : dirt ? 0.6 : 0.5 + 0.35 * k01;
        this.skids.extend(skid, px, py, pz, 0.32, 0.32, markCol, markA, 28, 0, 0, true, rx, ry, rz, 0.25);
        if (soft) return;
        c.tyreAcc[k] += dt * (ice ? 24 : 7 + 18 * k01);
        while (c.tyreAcc[k] >= 1) {
          c.tyreAcc[k] -= 1;
          if (ice) G.burst(FX.iceSpray, 2, px, py + 0.1, pz, -b.vel.x, 3, -b.vel.z, 0.8, py, b.vel.x, b.vel.y, b.vel.z);
          else if (dirt)
            S.burst(
              FX.dust,
              1,
              px,
              py + 0.3,
              pz,
              0,
              1,
              0,
              1,
              py,
              b.vel.x * 0.2,
              0,
              b.vel.z * 0.2,
              tint2.copy(hx("#6e5236")),
            );
          else S.burst(FX.tyreSmoke, 1, px, py + 0.35, pz, 0, 1, 0, 0.7 + k01 * 0.5, py, b.vel.x, b.vel.y, b.vel.z);
        }
      });
      // boost: green streaks off the rear corners; the one on a button, orange
      const dash = !!car.dash && car.dash.after > 0;
      if (dash || (b.boostT > 0 && speed > 3)) {
        for (let s = 0; s < 2; s++) {
          v.set(s ? 0.8 : -0.8, -0.1, -2.0)
            .multiplyScalar(size)
            .applyQuaternion(q);
          this.trails.extend(
            c.boost[s],
            b.pos.x + v.x,
            b.pos.y + v.y,
            b.pos.z + v.z,
            0.3,
            0.3,
            tint.copy(hx(dash ? DASH : "#7aff4a")).multiplyScalar(3),
            0.9,
            0.35,
            -0.6,
            1,
          );
        }
        if (rnd() < dt * 40)
          G.burst(
            FX.boostSpark,
            1,
            b.pos.x + v.x,
            b.pos.y + v.y,
            b.pos.z + v.z,
            0,
            0,
            0,
            1,
            -1e5,
            b.vel.x,
            b.vel.y,
            b.vel.z,
            dash ? tint.copy(hx(DASH)) : undefined,
          );
      } else c.boost[0].live = c.boost[1].live = false;
      // wings: wingtip vortices while gliding
      const o = b.wingsOpen;
      if (o > 0.5 && b.airTime > 0.1 && speed > 10) {
        for (let s = 0; s < 2; s++) {
          wingTip(car.model, s ? -1 : 1, o, v)
            .multiplyScalar(size)
            .applyQuaternion(q);
          this.trails.extend(
            c.tips[s],
            b.pos.x + v.x,
            b.pos.y + v.y,
            b.pos.z + v.z,
            0.12,
            0.12,
            hx("#eef4ff"),
            0.7 * Math.min(1, (speed - 10) / 12),
            1.1,
            0.35,
            0.9,
          );
        }
      } else c.tips[0].live = c.tips[1].live = false;
      // repair: green plus signs rising round the car for a second
      if (this.now - c.repairT < 1.2 && rnd() < dt * 30)
        G.burst(
          FX.plus,
          1,
          b.pos.x + (rnd() - 0.5) * 3 * size,
          b.pos.y,
          b.pos.z + (rnd() - 0.5) * 4 * size,
          0,
          0,
          0,
          1,
          -1e5,
          b.vel.x,
          b.vel.y,
          b.vel.z,
        );
      // spawn protection: a pulsing ring under the car
      if (w.time < car.safeUntil) {
        const tc = this.teamCols[car.team % this.teamCols.length];
        const gy = this.ground(b.pos.x, b.pos.y, b.pos.z, 3);
        if (gy !== null)
          this.livePools.put(
            b.pos.x,
            gy,
            b.pos.z,
            0,
            1,
            0,
            1,
            6 + Math.sin(time * 8) * 0.5,
            0,
            FX.ring,
            FX.ring.tile,
            0,
            -1e5,
            this.now,
            0.7,
            tint.copy(tc).multiplyScalar(2.5),
          );
      }
    });
    setFxSize(1);
  }

  private shade = (p: THREE.Vector3, n: THREE.Vector3, size: number): void => {
    const S = FX.contactShadow;
    this.livePools.put(p.x, p.y - 0.04, p.z, n.x, n.y, n.z, 1, size, 0, S, S.tile, 0, -1e5, this.now, 0.45);
  };
}

/** A meteor: a lumpy boulder. */
function rockGeometry(): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(0.75, 3),
    p = g.attributes.position;
  const n = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    n.fromBufferAttribute(p, i).normalize();
    const lump =
      Math.sin(n.x * 4.1 + 1) * Math.sin(n.y * 3.7 + 2) * Math.sin(n.z * 4.4) * 0.22 +
      Math.sin(n.x * 9 + n.y * 7) * Math.sin(n.z * 8 - n.y * 5) * 0.08;
    n.multiplyScalar(0.75 * (1 + lump));
    p.setXYZ(i, n.x, n.y, n.z);
  }
  g.computeVertexNormals();
  return g;
}

/** Black crust, split by glowing cracks. */
function rockMaterial(): THREE.Material {
  const m = new THREE.MeshLambertMaterial({ color: 0x2c221d, flatShading: true });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.tNoise = { value: noiseTexture() };
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vRock;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvRock = position;");
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vRock; uniform sampler2D tNoise;")
      .replace(
        "#include <emissivemap_fragment>",
        `#include <emissivemap_fragment>
        float rn = texture2D(tNoise, vRock.xy * 0.21 + vRock.z * 0.13).r;
        float split = pow(max(1.0 - abs(rn * 2.0 - 1.0), 0.0), 7.0);
        totalEmissiveRadiance += mix(vec3(0.5, 0.05, 0.005), vec3(3.0, 1.2, 0.2), split * split) * (0.12 + split);`,
      );
  };
  m.customProgramCacheKey = () => "meteor";
  return m;
}

const WHITE = new THREE.Color(1, 1, 1);
const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));
const Z = new THREE.Vector3(0, 0, 1);
