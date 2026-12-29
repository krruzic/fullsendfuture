// Atomic's ooze (its shape and what a wheel touches: src/sim/arenas/ooze.ts; what it does to a car: World.ooze, tuning
// `ooze`). Here: the pools and the floor they stain, waves where the wheels go (fx/ripples.ts), what splashes up and the
// spots it leaves, the coat on tyres and flanks with its glow beating in step with the damage, the marks it leaves on the
// floor, the light all of it throws (src/view/arenaLights.ts), the pulse at the edge of the driver's view. Read only.
import * as THREE from "three";
import type { GameEvent, World } from "../sim/world.ts";
import { Surface } from "../sim/collide.ts";
import { blend, OOZE_HALF, oozeDepth, type OozePool } from "../sim/arenas/ooze.ts";
import type { ArenaMesh } from "./arenaView.ts";
import type { CarViews } from "./cars.ts";
import type { Day } from "./day/index.ts";
import { Tile } from "./fx/atlas.ts";
import { coatMaterial, poolMaterial, poolShared } from "./fx/oozeShader.ts";
import { Ripples } from "./fx/ripples.ts";
import { fxTime, Mode, spec, Sprites, type Spec } from "./fx/sprites.ts";
import { newHead, Trails, type TrailHead } from "./fx/trails.ts";
import type { LightAt } from "./fx/wheels.ts";
import { GLOW } from "./glow.ts";
import { rnd } from "./rand.ts";

/** By preset: cells of the ripple field (0: none), points a side of the surface, reflections and bubbles, how much
 * splashes. */
const LEVELS: Record<string, { waves: number; grid: number; rich: boolean; drops: number }> = {
  mobile: { waves: 0, grid: 40, rich: false, drops: 0.22 },
  low: { waves: 0, grid: 40, rich: false, drops: 0.3 },
  medium: { waves: 72, grid: 72, rich: true, drops: 0.55 },
  high: { waves: 128, grid: 112, rich: true, drops: 1 },
  ultra: { waves: 128, grid: 112, rich: true, drops: 1 },
};
const SIZE = OOZE_HALF * 2;
/** Texels a side of a pool's map. */
const MAP = 208;
const G = 15;
const GREEN = new THREE.Color(0.13, 1, 0.045);
/** How the glow swells at each bite. */
const beat = (since: number): number => 0.62 + 0.55 * Math.exp(-Math.max(since, 0) * 5.5);

const P = {
  drop: spec({
    tile: Tile.Core,
    life: 1,
    size: [0.09, 0.42],
    grow: 0.8,
    gravity: G,
    c0: "#62ff2c",
    i0: 1.15,
    c1: "#2fd414",
    i1: 0.8,
    a1: 0.9,
    add: 0.45,
  }),
  streak: spec({
    tile: Tile.Core,
    mode: Mode.Streak,
    life: 1,
    size: [0.12, 0.26],
    gravity: G,
    shutter: 0.013,
    c0: "#8cff4a",
    i0: 1.2,
    c1: "#2fd414",
    i1: 0.8,
    a0: 0.9,
    a1: 0.6,
    add: 0.5,
  }),
  /** The body of a splash: gone before it is a cloud. */
  sheet: spec({
    tile: Tile.Puff0,
    tiles: 4,
    mode: Mode.Puff,
    life: [0.35, 0.7],
    size: [0.3, 0.75],
    grow: [1.8, 2.6],
    gravity: 11,
    drag: 0.8,
    spin: 2,
    c0: "#4fe020",
    i0: 0.75,
    c1: "#1c8a10",
    i1: 0.5,
    a0: 0.42,
    add: 0.25,
  }),
  vapour: spec({
    tile: Tile.Puff0,
    tiles: 4,
    mode: Mode.Puff,
    life: [3, 5],
    size: [1.1, 2],
    grow: [1.8, 2.6],
    gravity: -0.12,
    drag: 0.4,
    spin: 0.3,
    c0: "#58d030",
    i0: 0.5,
    c1: "#2a7a20",
    i1: 0.35,
    a0: 0.085,
    fadeIn: 0.3,
    add: 0.4,
  }),
  /** Burning off a tyre. */
  fume: spec({
    tile: Tile.Puff0,
    tiles: 4,
    mode: Mode.Puff,
    life: [0.6, 1.2],
    size: [0.25, 0.5],
    grow: [2, 3],
    gravity: -1.2,
    drag: 1.2,
    spin: 1,
    c0: "#8ae060",
    i0: 0.6,
    c1: "#4a6a40",
    i1: 0.5,
    a0: 0.24,
    fadeIn: 0.1,
    add: 0.25,
  }),
  spot: spec({
    tile: Tile.Scorch,
    mode: Mode.Plane,
    life: [3.4, 5.6],
    size: 1,
    c0: "#48f01c",
    i0: 0.95,
    c1: "#0c3a08",
    i1: 0.35,
    a0: 0.95,
    add: 0.35,
  }),
};

interface Pool {
  def: OozePool;
  /** Metres from the edge over the map's texels (negative: liquid). */
  d: Float32Array;
  mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  map: THREE.DataTexture;
  waves: Ripples | null;
  lit: THREE.Color;
  /** How much of the key reaches it, eased. */
  key: number;
}
interface CarAt {
  coat: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  heads: TrailHead[];
  /** Per wheel: what is still on it (1 in the pool, less with every metre after), where it was. */
  left: number[];
  was: { x: number; z: number; in: boolean }[];
  owed: number;
  drip: number;
  /** How fast it falls while no wheel touches the ground. */
  fall: number;
  k: number;
  since: number;
  hulkY: number;
}

const dir = new THREE.Vector3();
const at = new THREE.Vector3();
const tint = new THREE.Color();

/** A pool's map: how far the edge is, which way it falls, how stained the floor is; the runs and splashes with it. */
function mapOf(p: OozePool): { d: Float32Array; tex: THREE.DataTexture } {
  const N = MAP,
    d = new Float32Array(N * N),
    stain = new Float32Array(N * N);
  // splashes thrown clear of the body, thinner further out
  const spots: [number, number, number][] = [];
  for (let k = 0; k < 26; k++) {
    const h = (n: number) => {
      const s = Math.sin((k + 1) * n + p.phase * 7.7) * 43758.5453;
      return s - Math.floor(s);
    };
    const a = h(12.9898) * Math.PI * 2,
      s = Math.sin(a),
      c = Math.cos(a);
    let r = 0;
    while (r < OOZE_HALF && oozeDepth(p, s * r, c * r) < 0) r += 0.2;
    r += 0.35 + 2.6 * h(78.233) ** 2;
    const size = 0.07 + 0.34 * h(37.719) ** 3;
    spots.push([s * r, c * r, size], [s * (r + size * 1.7), c * (r + size * 1.7), size * 0.45]);
  }
  for (let j = 0; j < N; j++)
    for (let i = 0; i < N; i++) {
      const x = ((i + 0.5) / N - 0.5) * SIZE,
        z = ((j + 0.5) / N - 0.5) * SIZE;
      const body = oozeDepth(p, x, z);
      let v = body;
      for (const [x0, z0, x1, z1, w0, w1] of p.runs) {
        const lx = x1 - x0,
          lz = z1 - z0,
          l = Math.hypot(lx, lz);
        const t = Math.min(1, Math.max(0, ((x - x0) * lx + (z - z0) * lz) / (l * l)));
        const w = (w0 + (w1 - w0) * t) * (0.85 + 0.3 * Math.sin(t * l * 2.3 + p.phase + w0 * 40));
        v = blend(v, Math.hypot(x - x0 - lx * t, z - z0 - lz * t) - w, 0.55);
      }
      for (const [sx, sz, r] of spots) v = Math.min(v, Math.hypot(x - sx, z - sz) - r);
      d[j * N + i] = v;
      stain[j * N + i] = Math.exp(-Math.max(body, 0) / 1.7);
    }
  const px = new Uint16Array(N * N * 4),
    half = THREE.DataUtils.toHalfFloat,
    cell = SIZE / N;
  for (let j = 0; j < N; j++)
    for (let i = 0; i < N; i++) {
      const o = j * N + i;
      const gx = d[j * N + Math.min(N - 1, i + 1)] - d[j * N + Math.max(0, i - 1)],
        gz = d[Math.min(N - 1, j + 1) * N + i] - d[Math.max(0, j - 1) * N + i];
      px[o * 4] = half(d[o]);
      px[o * 4 + 1] = half(gx / (2 * cell));
      px[o * 4 + 2] = half(gz / (2 * cell));
      px[o * 4 + 3] = half(stain[o]);
    }
  const tex = new THREE.DataTexture(px, N, N, THREE.RGBAFormat, THREE.HalfFloatType);
  tex.minFilter = tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return { d, tex };
}

export class OozeView {
  readonly root = new THREE.Group();
  private shared = poolShared();
  private pools: Pool[];
  private cars: CarAt[];
  private air = new Sprites({ cap: 2400, order: 3.1 });
  private spots = new Sprites({ cap: 420, order: 2.7, decal: true });
  private marks = new Trails(1200, 2.6, "wet");
  /** Drops on their way down: when, where, how big a spot. */
  private falling: { t: number; x: number; z: number; r: number }[] = [];
  private level = LEVELS.high;
  private density = 1;
  private now = 0;
  private vapour = 0;
  private looked = -1;
  private unit = 1;
  private hour = 1;

  constructor(
    private world: World,
    pools: OozePool[],
    private am: ArenaMesh,
    private views: CarViews,
    private light: LightAt,
    quality: string,
  ) {
    this.pools = pools.map((def) => {
      const { d, tex } = mapOf(def);
      const mesh = new THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>();
      mesh.renderOrder = 2.5;
      this.root.add(mesh);
      return { def, d, map: tex, mesh, waves: null, lit: new THREE.Color(0.3, 0.3, 0.3), key: 0 };
    });
    this.root.add(this.spots.mesh, this.marks.mesh, this.air.mesh);
    this.cars = world.cars.map((car, i) => {
      const body = views.views[i].body;
      body.geometry.computeBoundingBox();
      const { min, max } = body.geometry.boundingBox!;
      const coat = new THREE.Mesh(body.geometry, coatMaterial(min.y, min.y + (max.y - min.y) * 0.62));
      coat.renderOrder = 7;
      coat.visible = false;
      coat.scale.setScalar(1.006);
      body.add(coat);
      return {
        coat,
        heads: car.body.wheels.map(newHead),
        left: car.body.wheels.map(() => 0),
        was: car.body.wheels.map(() => ({ x: 0, z: 0, in: false })),
        owed: 0,
        drip: 0,
        fall: 0,
        k: 0,
        since: 9,
        hulkY: 9,
      };
    });
    this.setQuality(quality);
  }

  setQuality(id: string): void {
    const L = LEVELS[id] ?? LEVELS.high;
    if (L === this.level && this.pools[0]?.mesh.userData.made) return;
    this.level = L;
    for (const p of this.pools) {
      const [x, z] = p.def.at;
      if (p.mesh.userData.made) {
        p.mesh.geometry.dispose();
        p.mesh.material.dispose();
        p.waves?.tex.dispose();
      }
      p.waves = L.waves ? new Ripples(SIZE, L.waves, (a, b) => this.depth(p, a, b) < -0.02) : null;
      const g = new THREE.PlaneGeometry(SIZE, SIZE, L.grid, L.grid).rotateX(-Math.PI / 2);
      g.deleteAttribute("normal");
      g.deleteAttribute("uv");
      // (its vertices are placed in the world by the shader)
      g.boundingSphere = new THREE.Sphere(new THREE.Vector3(x, 0, z), SIZE * 0.72);
      p.mesh.geometry = g;
      p.mesh.material = poolMaterial(
        p.map,
        new THREE.Vector4(x, z, 1 / SIZE, 0),
        new THREE.Vector3(...p.def.drain),
        p.waves?.tex ?? null,
        L.rich,
        this.shared,
        (this.am.mesh.material as THREE.ShaderMaterial).uniforms,
      );
      p.mesh.material.uniforms.uLit.value = p.lit;
      p.mesh.userData.made = true;
    }
  }

  /** Metres from pool p's edge at (x, z) from its middle; past the map: far. */
  private depth(p: Pool, x: number, z: number): number {
    const i = Math.floor((x / SIZE + 0.5) * MAP),
      j = Math.floor((z / SIZE + 0.5) * MAP);
    return i < 0 || j < 0 || i >= MAP || j >= MAP ? 99 : p.d[j * MAP + i];
  }

  /** The pool with liquid at a place in the world, or null. */
  private poolAt(x: number, z: number): Pool | null {
    for (const p of this.pools) if (this.depth(p, x - p.def.at[0], z - p.def.at[1]) < 0) return p;
    return null;
  }

  /** One drop from (x, y, z) at a velocity: it is gone where it lands, and leaves a spot (in the pool: a ring). */
  private fling(sp: Spec, x: number, y: number, z: number, vx: number, vy: number, vz: number, size = 1): void {
    const t = (vy + Math.sqrt(vy * vy + 2 * G * Math.max(y, 0.01))) / G;
    const s = (sp.size[0] + (sp.size[1] - sp.size[0]) * rnd() ** 2) * size;
    this.air.put(x, y, z, vx, vy, vz, t, s, s * sp.grow[0], sp, sp.tile, rnd() * 6.283, -1e5, fxTime(), 1, tint);
    if (s > 0.12 && rnd() < 0.6 && this.falling.length < 400)
      this.falling.push({ t: this.now + t, x: x + vx * t, z: z + vz * t, r: s * (1.8 + rnd() * 2) });
  }

  private sheet(sp: Spec, x: number, y: number, z: number, vx: number, vy: number, vz: number, size = 1, a = 1): void {
    const s = (sp.size[0] + rnd() * (sp.size[1] - sp.size[0])) * size;
    const life = sp.life[0] + rnd() * (sp.life[1] - sp.life[0]),
      grow = sp.grow[0] + rnd() * (sp.grow[1] - sp.grow[0]),
      tile = sp.tile + Math.floor(rnd() * sp.tiles);
    this.air.put(x, y, z, vx, vy, vz, life, s, s * grow, sp, tile, rnd() * 6.283, -1e5, fxTime(), a, tint);
  }

  /** Something hits the surface: a crown of it goes up, `k` 0.2 (a round) .. 2 (a car from a height). */
  private crown(x: number, z: number, r: number, k: number, vx = 0, vz = 0): void {
    const p = this.poolAt(x, z);
    if (!p) return;
    p.waves?.press(x - p.def.at[0], z - p.def.at[1], Math.max(0.35, r * 0.75), 1.1 + 2.2 * k, 0.9);
    this.glowing();
    const n = Math.round((12 + 110 * k) * this.level.drops * this.density);
    for (let i = 0; i < n; i++) {
      const a = rnd() * Math.PI * 2,
        s = Math.sin(a),
        c = Math.cos(a),
        out = (1.2 + 3.4 * rnd()) * (0.6 + 0.6 * k);
      const up = (2.4 + 6 * rnd()) * (0.65 + 0.45 * k),
        sp = rnd() < 0.7 ? P.drop : P.streak;
      this.fling(sp, x + s * r, 0.08, z + c * r, s * out + vx, up, c * out + vz, 0.8 + 0.4 * k);
      if (i % 5 === 0)
        this.sheet(
          P.sheet,
          x + s * r,
          0.15,
          z + c * r,
          s * out * 0.7 + vx,
          up * 0.7,
          c * out * 0.7 + vz,
          0.7 + 0.5 * k,
        );
    }
  }

  /** What splashes and drips shines as the pools do now. */
  private glowing(k = 1): void {
    tint.setScalar(this.unit * this.hour * k);
  }

  handle(events: readonly GameEvent[]): void {
    for (const e of events) {
      if (e.type === "explode") {
        if (e.pos.y < 3) this.crown(e.pos.x, e.pos.z, 1.3, e.kind === "car" ? 1.7 : 1.3);
      } else if (e.type === "impact" || e.type === "bounce") {
        if (e.pos.y < 0.8) this.crown(e.pos.x, e.pos.z, 0.15, e.type === "bounce" ? 0.3 : 0.18);
      } else if (e.type === "hit" && e.weapon === "ooze") {
        const c = this.cars[e.car],
          car = this.world.cars[e.car],
          b = car.body;
        c.since = 0;
        if (this.world.invisible(car)) continue;
        this.glowing(0.8);
        for (const w of b.wheels)
          if (w.contact)
            this.sheet(P.fume, w.point.x, w.point.y + 0.35, w.point.z, b.vel.x * 0.6, 0.8, b.vel.z * 0.6, 1, 0.9);
      }
    }
  }

  /** Once a frame, after the effects. `unit`: one level of the finished picture in the scene's units. */
  update(dt: number, time: number, unit: number, day: Day | null, density: number): void {
    this.now += dt;
    this.unit = unit;
    this.density = density;
    const S = day?.S ?? null;
    this.hour = S ? GLOW.oozeDay + (1 - GLOW.oozeDay) * S.lamps : 1;
    const u = this.shared;
    u.uT.value = time;
    u.uK.value.set(GLOW.ooze * unit * this.hour, 1 + 0.07 * Math.sin(time * 0.9));
    if (S) u.uKeyD.value.copy(S.key.dir);
    // (the light on them, a few times a second)
    if (this.looked < 0 || Math.abs(time - this.looked) > 0.25) {
      const first = this.looked < 0 || Math.abs(time - this.looked) > 2;
      this.looked = time;
      for (const p of this.pools) {
        const [x, z] = p.def.at;
        this.light(x, 0.1, z, tint.setRGB(0, 0, 0));
        const see =
          S && S.floods <= 0 && S.key.dir.y > 0 && !this.world.arena.world.raycast({ x, y: 0.6, z }, S.key.dir, 200);
        p.lit.lerp(tint, first ? 1 : 0.3);
        p.key += ((see ? 1 : 0) - p.key) * (first ? 1 : 0.2);
        const c = p.mesh.material.uniforms.uKeyC.value as THREE.Color;
        if (S) c.copy(S.key.color).multiplyScalar(p.key * (this.am.lightmap?.exposure ?? 1));
        else c.setRGB(0, 0, 0);
      }
    }
    this.world.cars.forEach((_, i) => this.car(i, dt, time));
    if (dt > 0) {
      for (const p of this.pools) p.waves?.update(dt);
      this.land();
      this.vapour += dt * 2.6 * this.level.drops * this.density;
      for (; this.vapour >= 1; this.vapour--) {
        const p = this.pools[Math.floor(rnd() * this.pools.length)],
          a = rnd() * Math.PI * 2,
          r = Math.sqrt(rnd()) * 5.5,
          x = Math.sin(a) * r,
          z = Math.cos(a) * r;
        if (this.depth(p, x, z) > -0.3) continue;
        this.glowing();
        this.sheet(P.vapour, p.def.at[0] + x, 0.35, p.def.at[1] + z, (rnd() - 0.5) * 0.5, 0.3 + rnd() * 0.3, 0.12);
      }
    }
    this.air.flush();
    this.spots.flush();
    this.marks.flush();
  }

  /** Drops that have come down since the last frame. */
  private land(): void {
    if (!this.falling.length) return;
    this.glowing(0.9);
    this.falling = this.falling.filter((f) => {
      if (f.t > this.now) return true;
      const p = this.poolAt(f.x, f.z);
      if (p) p.waves?.press(f.x - p.def.at[0], f.z - p.def.at[1], 0.24, 0.35, 0.15);
      else this.spots.plane(P.spot, f.x, 0.012, f.z, 0, 1, 0, f.r, tint);
      return false;
    });
  }

  /** The battle jumps to another moment: no trail across it. */
  cut(): void {
    for (const c of this.cars) for (const h of c.heads) h.live = false;
  }

  private car(i: number, dt: number, time: number): void {
    const car = this.world.cars[i],
      c = this.cars[i],
      b = car.body,
      view = this.views.views[i];
    const parts = this.views.wheelParts;
    const size = this.world.mods.carScale;
    c.since += dt;
    const U = this.shared,
      over = U.uCarS.value[i],
      place = U.uCarP.value[i];
    if (!car.alive) {
      // the wreck comes down in it
      const p = view.root.position;
      if (dt > 0 && view.hulk && p.y < 1.1 && c.hulkY >= 1.1 && view.hulk.vel.y < 0) this.crown(p.x, p.z, 1.4, 1.4);
      c.hulkY = p.y;
      c.k = 0;
      over.x = 0;
      c.coat.visible = false;
      c.left.fill(0);
      for (const w of c.was) w.in = false;
      for (let k = 0; k < 4; k++) parts[i * 4 + k].ooze = 0;
      for (const h of c.heads) h.live = false;
      return;
    }
    c.hulkY = 9;
    const O = this.world.T.ooze,
      hidden = this.world.invisible(car);
    dir.set(0, 0, 1).applyQuaternion(view.root.quaternion);
    const l = Math.hypot(dir.x, dir.z) || 1,
      fx = dir.x / l,
      fz = dir.z / l;
    at.copy(view.root.position);
    place.set(at.x, at.z, fx, fz);
    over.set(hidden ? 0 : THREE.MathUtils.clamp(1 - (at.y - 0.8) / 1.6, 0, 1), 0.85 * size, 1.95 * size);

    const left = car.oozeUntil - time;
    // (it burns off over the last moments)
    c.k = THREE.MathUtils.clamp(left / 0.55, 0, 1);
    const speed = Math.hypot(b.vel.x, b.vel.z);
    const down = b.wheels.some((w) => w.contact);
    if (dt > 0) {
      if (!down) c.fall = Math.max(0, -b.vel.y);
      else if (c.fall) {
        if (c.fall > 2.5) {
          const k = Math.min(2, c.fall / 8);
          for (const w of b.wheels)
            if (w.contact) this.crown(w.point.x, w.point.z, 0.55, 0.35 + 0.3 * k, b.vel.x * 0.25, b.vel.z * 0.25);
          this.crown(b.pos.x, b.pos.z, 1.5, k, b.vel.x * 0.3, b.vel.z * 0.3);
        }
        c.fall = 0;
      }
    }
    const pulse = beat(c.since),
      shine = this.unit * this.hour * pulse;
    b.wheels.forEach((w, k) => {
      const was = c.was[k],
        x = w.point.x,
        z = w.point.z;
      const wet = w.contact && w.surface === Surface.Ice;
      if (dt > 0) {
        if (wet) {
          c.left[k] = 1;
          if (was.in) this.wade(i, k, was, x, z, dt, speed, fx, fz, size);
        } else if (w.contact) c.left[k] *= Math.exp((-dt * speed) / 34);
        was.x = x;
        was.z = z;
        was.in = wet;
      }
      const on = c.left[k] * c.k;
      parts[i * 4 + k].ooze = w.lost ? 0 : Math.min(1, c.k * 1.4) * (0.55 + 0.45 * c.left[k]) * GLOW.oozeCoat * shine;
      const head = c.heads[k];
      if (dt <= 0) return;
      if (hidden || wet || !w.contact || on < 0.04) {
        head.live = false;
        return;
      }
      tint.copy(GREEN).multiplyScalar(GLOW.oozeMark * this.unit * this.hour * (0.35 + 0.65 * on));
      const { x: nx, y: ny, z: nz } = w.normal;
      dir.set(fz, 0, -fx);
      const y = w.point.y + 0.022,
        wide = 0.34 * size;
      this.marks.extend(
        head,
        x + nx * 0.02,
        y,
        z + nz * 0.02,
        wide,
        wide,
        tint,
        Math.min(1, on * 1.15),
        3.4,
        0,
        0.35,
        true,
        dir.x,
        ny > 0.99 ? 0 : -(nx * dir.x + nz * dir.z) / Math.max(ny, 0.3),
        dir.z,
        0.22,
      );
    });
    // it drips off the sills
    if (dt > 0 && c.k > 0 && !hidden) {
      c.drip += dt * 26 * c.k * this.level.drops * this.density;
      for (; c.drip >= 1; c.drip--) {
        dir.set((rnd() < 0.5 ? -0.85 : 0.85) * size, -0.25 * size, (rnd() * 3.6 - 1.9) * size);
        dir.applyQuaternion(view.root.quaternion).add(at);
        const floor = b.wheels.find((w) => w.contact)?.point.y;
        if (floor === undefined) continue;
        this.glowing();
        const y = Math.max(0.05, dir.y - floor);
        // (on the flat only: a spot belongs to the floor)
        if (Math.abs(floor) < 0.05)
          this.fling(P.drop, dir.x, y, dir.z, b.vel.x * 0.75, 0.2 + rnd() * 0.9, b.vel.z * 0.75, 0.75);
      }
    }
    const cu = c.coat.material.uniforms.uC.value as THREE.Vector4;
    c.coat.visible = c.k > 0.01;
    if (c.coat.visible) {
      const l = view.body.material as THREE.Material,
        lit = (l.userData.u?.uLocal?.value as THREE.Color | undefined) ?? GREEN;
      cu.set(c.k, GLOW.oozeCoat * shine * 0.8, lit.g * 2 + 0.05, time);
    }
  }

  /** A wheel on its way through: the wave it pushes, what it throws up. */
  private wade(
    i: number,
    k: number,
    was: { x: number; z: number },
    x: number,
    z: number,
    dt: number,
    speed: number,
    fx: number,
    fz: number,
    size: number,
  ): void {
    const p = this.poolAt(x, z) ?? this.poolAt(was.x, was.z);
    if (!p) return;
    const b = this.world.cars[i].body,
      w = b.wheels[k];
    const [ox, oz] = p.def.at,
      way = Math.hypot(x - was.x, z - was.z);
    if (way > 4) return;
    const n = Math.max(1, Math.ceil(way / 0.28)),
      push = (dt * (6 + 120 * Math.min(1.5, speed / 16))) / n;
    if (speed > 0.4)
      for (let s = 1; s <= n; s++) {
        const t = s / n;
        const froth = Math.min(1, speed / 13);
        p.waves?.press(was.x + (x - was.x) * t - ox, was.z + (z - was.z) * t - oz, 0.36 * size, push, froth);
      }
    if (speed < 2) return;
    const c = this.cars[i],
      out = w.left ? 1 : -1,
      hard = Math.min(1.5, speed / 22);
    this.glowing();
    c.owed += dt * (8 + 230 * hard) * this.level.drops * this.density * (w.front ? 1.25 : 0.8);
    for (; c.owed >= 1; c.owed--) {
      const t = rnd(),
        side = (0.8 + rnd() * 5.2) * (0.35 + hard) * out * (rnd() < 0.14 ? -0.5 : 1),
        up = (1 + 7.2 * rnd() ** 1.3) * (0.4 + 0.8 * hard),
        on = 0.12 + 0.42 * rnd();
      const px = was.x + (x - was.x) * t + fz * out * 0.2 * size,
        pz = was.z + (z - was.z) * t - fx * out * 0.2 * size;
      const vx = fz * side + b.vel.x * on,
        vz = -fx * side + b.vel.z * on;
      this.fling(rnd() < 0.72 ? P.drop : P.streak, px, 0.06, pz, vx, up, vz, 0.75 + 0.45 * hard);
      if (rnd() < 0.26)
        this.sheet(P.sheet, px, 0.12, pz, fz * side * 0.7 + b.vel.x * 0.3, up * 0.65, -fx * side * 0.7 + b.vel.z * 0.3, 0.55 + 0.6 * hard); // prettier-ignore
    }
  }

  /** For src/view/arenaLights.ts: the pools' light on what stands round them, a coated car's on the ground by it. */
  readonly lamps = (): { id: string; pos: THREE.Vector3; r: number; color: THREE.Color }[] => {
    const lvl = GLOW.oozeCast * this.unit * this.hour;
    const out = this.pools.map((p, k) => ({
      id: `ooze${k}`,
      pos: new THREE.Vector3(p.def.at[0], 1.7, p.def.at[1]),
      r: 17,
      color: GREEN.clone().multiplyScalar(lvl * this.shared.uK.value.y),
    }));
    this.cars.forEach((c, i) => {
      const car = this.world.cars[i];
      if (c.k <= 0.02 || !car.alive || this.world.time < car.invisUntil) return;
      const p = this.views.views[i].root.position;
      out.push({
        id: `coat${i}`,
        pos: new THREE.Vector3(p.x, p.y + 0.2, p.z),
        r: 5.5,
        color: GREEN.clone().multiplyScalar(0.8 * lvl * c.k * beat(c.since)),
      });
    });
    return out;
  };

  private edges = [0, 1, 2, 3].map(() => new THREE.Vector4());
  /** The green at the edges of car i's view, in step with the bites (colour as shown, strength), or null. */
  edge(i: number): THREE.Vector4 | null {
    const c = this.cars[i];
    if (!c || c.k <= 0.02 || !this.world.cars[i].alive) return null;
    return this.edges[i].set(0.28, 1, 0.12, c.k * (0.07 + 0.24 * Math.exp(-c.since * 5)));
  }
}
