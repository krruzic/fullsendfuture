// What the match rules put in the world (src/sim/mutators.ts state, read only; docs/handoff/modfx.md): the lava, the
// closing ring, the King of the Hill zone, the meteors' marks, the hot potato, the light on IT and the Juggernaut, the rams
// of EVERYONE'S A RAM, sparks for VAMPIRE, PINBALL and RUBBER WORLD, and GIANT / TINY car models scaled to the sim's car
// size (body, roof weapon, wings, blob shadow; wheels are placed from the sim already). The marks on the ground are the
// arena's own shader's (src/view/fx/hazards.ts); this sets their numbers. Everything is worked out from the match state
// and its clock, so a late joiner sees the same as everybody.
import * as THREE from "three";
import type { GameEvent, World } from "../sim/world.ts";
import type { CarViews } from "./cars.ts";
import { Tile } from "./fx/atlas.ts";
import { curtainMaterial, haloMaterial, lavaMaterial, MARKS, RULE_U, shellMaterial } from "./fx/hazards.ts";
import { BombView } from "./fx/bomb.ts";
import { LavaMask } from "./fx/lavaMask.ts";
import { FX } from "./fx/presets.ts";
import { hx, Mode, spec, type Sprites } from "./fx/sprites.ts";
import { GFX } from "./gfx/settings.ts";
import { litTree } from "./gfx/lit.ts";
import { rnd } from "./rand.ts";
import { propModel } from "./skinProps.ts";
import { ramNose } from "./weapons.ts";

export interface RuleSystems {
  glow: Sprites;
  smoke: Sprites;
  pools: Sprites;
}

const lin = (r: number, g: number, b: number) => new THREE.Color(r, g, b);
const HILL_FREE = lin(1, 0.72, 0.08);
const HILL_HELD = lin(0.1, 1, 0.24);
const HILL_CONTESTED = lin(1, 0.12, 0.06);
const RING_IN = lin(1, 0.09, 0.22);
const RING_OUT = lin(0.14, 0.72, 1);
const LAVA = lin(1, 0.3, 0.05);
const IT = lin(1, 0.12, 0.85);
const JUGG = lin(1, 0.45, 0.04);

/** s before the ring starts to close that it warns. */
export const RING_WARN = 6;
/** The curtain's height (m), and the hill's. */
const RING_H = 36,
  HILL_H = 7;

const P = {
  ember: spec({
    tile: Tile.Glow,
    life: [1.5, 3.2],
    size: [0.1, 0.24],
    speed: [0.2, 1.1],
    up: [1.4, 3.8],
    gravity: -1,
    drag: 0.6,
    c0: "#ffb858",
    i0: 3,
    c1: "#ff3000",
    i1: 0.9,
    fadeIn: 0.08,
  }),
  blob: spec({
    tile: Tile.Core,
    life: [0.45, 0.95],
    size: [0.2, 0.55],
    grow: 0.45,
    speed: [3, 7.5],
    cone: 0.75,
    gravity: 17,
    c0: "#ffb040",
    i0: 2.4,
    c1: "#b01c00",
    i1: 0.9,
    a1: 0.7,
  }),
  smoke: spec({
    tile: Tile.Puff0,
    tiles: 4,
    mode: Mode.Puff,
    life: [2, 3.6],
    size: [0.9, 1.8],
    grow: [2.6, 3.6],
    speed: [0.2, 0.8],
    up: [1.4, 3],
    drag: 0.5,
    spin: 0.5,
    c0: "#4a3a34",
    c1: "#1c1a1c",
    a0: 0.34,
    fadeIn: 0.25,
    add: 0,
  }),
  crater: spec({
    tile: Tile.Scorch,
    mode: Mode.Plane,
    life: 3.6,
    size: 1,
    c0: "#ff7a20",
    i0: 1.8,
    c1: "#c01800",
    i1: 0.5,
  }),
  ripple: spec({
    tile: Tile.Shock,
    mode: Mode.Plane,
    life: 0.55,
    size: 1,
    grow: 4,
    c0: "#ffb050",
    i0: 1.6,
    c1: "#ff3a00",
    i1: 0.4,
  }),
  hop: spec({ tile: Tile.Ring, mode: Mode.Plane, life: 0.4, size: 1, grow: 4.5, c0: "#ffffff", i0: 1.6, i1: 0.3 }),
  sip: spec({
    tile: Tile.Glow,
    life: 0.5,
    size: [0.2, 0.42],
    grow: 0.4,
    c0: "#ff2038",
    i0: 2.6,
    c1: "#ff90a0",
    i1: 1.8,
    a1: 0.8,
  }),
};

interface CarMark {
  shell: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  halo: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  haloC: THREE.Color;
  haloK: number;
  /** How much it burns, how much the ring bites, both dying away; the wash it throws up. */
  burn: number;
  zap: number;
  wash: number;
  wet: boolean;
  ram: THREE.Object3D | null;
  ramAt: THREE.Vector3;
  punch: number;
}

const { smoothstep, clamp, lerp } = THREE.MathUtils;
const UPRIGHT = new THREE.Vector3(0, 1, 0);

export class RulesView {
  readonly root = new THREE.Group();
  /** For the renderer: the shimmer over the lava (its height, its strength). */
  readonly heat = { y: 0, k: 0 };
  private lava: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial> | null = null;
  private mask: LavaMask | null = null;
  private ring: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial> | null = null;
  private hill: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial> | null = null;
  private hillC = HILL_FREE.clone();
  private bomb: BombView | null = null;
  private marks: CarMark[] = [];
  private edges = [0, 1, 2, 3].map(() => new THREE.Vector4());
  private scale = 1;
  private now = 0;
  private acc = { ember: 0, bubble: 0, smoke: 0 };
  private v = new THREE.Vector3();
  private c = new THREE.Color();

  constructor(
    private world: World,
    private sys: RuleSystems,
  ) {
    const M = world.match,
      R = world.rules;
    const T = world.spec.tuning.modes;
    if (M.lava) {
      const size = world.spec.arena.size * 1.1;
      this.mask = new LavaMask(world, size, M.lava.top);
      this.lava = new THREE.Mesh(
        new THREE.PlaneGeometry(size, size).rotateX(-Math.PI / 2),
        lavaMaterial(this.mask.tex, size, GFX.shadows === 0),
      );
      this.lava.visible = false;
      this.root.add(this.lava);
    }
    if (M.ring) {
      this.ring = this.curtain(curtainMaterial(RING_IN, RING_OUT, RING_H), 160);
      (this.ring.material.uniforms.uK.value as THREE.Vector4).z = world.mods.floorY;
    }
    if (M.hill) this.hill = this.curtain(curtainMaterial(this.hillC, this.hillC, HILL_H), 64);
    this.scale = R.size === "giant" ? T.giantScale : R.size === "tiny" ? T.tinyScale : 1;
  }

  private curtain(m: THREE.ShaderMaterial, n: number) {
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, n, 1, true), m);
    mesh.frustumCulled = false;
    mesh.renderOrder = 4;
    this.root.add(mesh);
    return mesh;
  }

  /** What comes from files: once they are in (called again when they are late). */
  dress(cars: CarViews): void {
    const m = this.world.rules.bomb ? propModel("bomb") : null;
    if (m && !this.bomb) this.bomb = new BombView(this.world, this.sys, m, cars, this.root);
  }

  /** The cars' own part: once their views are there. */
  attach(cars: CarViews): void {
    this.dress(cars);
    const ring = new THREE.RingGeometry(0.4, 1, 48, 1).rotateX(-Math.PI / 2);
    cars.views.forEach((v, i) => {
      const shell = new THREE.Mesh(v.body.geometry, shellMaterial());
      shell.scale.setScalar(1.025);
      shell.renderOrder = 7;
      shell.visible = false;
      v.body.add(shell);
      const haloC = new THREE.Color();
      const halo = new THREE.Mesh(ring, haloMaterial(haloC));
      halo.renderOrder = 6;
      halo.visible = false;
      this.root.add(halo);
      const u = (v.body.material as THREE.Material).userData.u;
      const may = this.world.rules.ramAll || this.world.rules.roulette > 0;
      const ram = may ? ramNose(this.world.cars[i].model, { uLocal: u.uLocal, uRim: u.uRim }) : null;
      if (ram) {
        ram.visible = false;
        litTree(ram);
        v.root.add(ram);
      }
      this.marks.push({
        shell,
        halo,
        haloC,
        haloK: 0,
        burn: 0,
        zap: 0,
        wash: 0,
        wet: false,
        ram,
        ramAt: ram?.position.clone() ?? new THREE.Vector3(),
        punch: 9,
      });
    });
  }

  handle(events: readonly GameEvent[]): void {
    const w = this.world,
      { glow, smoke, pools } = this.sys;
    this.bomb?.handle(events);
    for (const e of events) {
      if (e.type === "hit") {
        const m = this.marks[e.car],
          b = w.cars[e.car].body;
        if (e.weapon === "ring" && m) {
          m.zap = 1;
          for (let k = 0; k < 4; k++)
            glow.burst(
              FX.arc,
              1,
              b.pos.x + (rnd() - 0.5) * 2.4,
              b.pos.y + 0.2 + rnd() * 0.9,
              b.pos.z + (rnd() - 0.5) * 3.6,
              0,
              0,
              0,
              0.7,
              -1e5,
              b.vel.x,
              b.vel.y,
              b.vel.z,
              hx("#ff4a78"),
            );
        } else if (e.weapon === "lava" && m) m.burn = 1;
        else if (w.live.vampire && e.by >= 0 && e.by !== e.car && w.cars[e.by]?.alive) this.sip(e.car, e.by, e.dmg);
      } else if (e.type === "crash") {
        for (const i of [e.car, e.other]) if (this.marks[i]) this.marks[i].punch = 0;
        if (w.live.pinball) {
          const c = this.c.copy(hx("#ff5ad0")).lerp(hx("#5ae0ff"), rnd());
          glow.burst(FX.collectRing, 1, e.pos.x, e.pos.y + 0.4, e.pos.z, 0, 0, 0, 1.4, -1e5, 0, 0, 0, c);
          glow.burst(FX.sparkle, 10, e.pos.x, e.pos.y + 0.4, e.pos.z, 0, 0, 0, 2.2, -1e5, 0, 0, 0, c);
        }
      } else if (e.type === "land" && w.live.rubber && e.speed > 3) {
        const p = w.cars[e.car].body.pos,
          g = w.arena.world.raycast(p, { x: 0, y: -1, z: 0 }, 4);
        if (g) {
          const n = g.normal;
          pools.plane(P.hop, p.x, g.point.y + 0.02, p.z, n.x, n.y, n.z, 1.6 + e.speed * 0.08, hx("#7dff5a"), 0.8);
        }
      } else if (
        e.type === "explode" &&
        w.match.warns.some((m) => Math.hypot(m.pos.x - e.pos.x, m.pos.z - e.pos.z) < 3)
      ) {
        // a meteor's crater glows on
        const g = w.arena.world.raycast({ x: e.pos.x, y: e.pos.y + 1, z: e.pos.z }, { x: 0, y: -1, z: 0 }, 5);
        if (!g) continue;
        const n = g.normal;
        pools.plane(P.crater, g.point.x, g.point.y + 0.02, g.point.z, n.x, n.y, n.z, 6.5);
        glow.burst(P.blob, 16, g.point.x, g.point.y + 0.3, g.point.z, 0, 1, 0, 1.5, g.point.y + 0.05);
        smoke.burst(P.smoke, 5, g.point.x, g.point.y + 0.6, g.point.z, 0, 0, 0, 1.3, g.point.y);
      }
    }
  }

  /** Health drawn from one car to the other. */
  private sip(from: number, to: number, dmg: number): void {
    const a = this.world.cars[from].body,
      b = this.world.cars[to].body;
    for (let k = Math.min(9, 2 + Math.round(dmg / 5)); k > 0; k--) {
      const life = 0.35 + rnd() * 0.3;
      const [x, y, z] = [a.pos.x + (rnd() - 0.5) * 2, a.pos.y + 0.3 + rnd() * 0.8, a.pos.z + (rnd() - 0.5) * 2];
      this.sys.glow.put(
        x,
        y,
        z,
        (b.pos.x - x) / life + b.vel.x,
        (b.pos.y + 0.5 - y) / life + b.vel.y,
        (b.pos.z - z) / life + b.vel.z,
        life,
        0.2 + rnd() * 0.22,
        0.12,
        P.sip,
        P.sip.tile,
        0,
      );
    }
  }

  /** `unit`: one level of the finished picture in the scene's units (Renderer.unit). */
  update(time: number, dt: number, unit: number, cars: CarViews): void {
    this.now = time;
    RULE_U.uRuleK.value.x = unit;
    RULE_U.uRuleK.value.z = this.world.T.modes.meteorRadius;
    this.lavaStep(time, dt);
    this.ringStep(time);
    this.hillStep(time, dt);
    this.world.match.warns.slice(-MARKS).forEach((m, i) => {
      const k = 1 - (m.at - 0.1 - time) / this.world.T.modes.meteorWarn;
      RULE_U.uMark.value[i].set(m.pos.x, m.pos.y, m.pos.z, clamp(k, 0.01, 1));
    });
    for (let i = this.world.match.warns.length; i < MARKS; i++) RULE_U.uMark.value[i].w = 0;
    if (this.scale !== 1) this.scaleCars(cars);
    this.carStep(time, dt, cars);
    this.bomb?.update(time, dt, this.scale, cars);
  }

  // ── lava ──

  /** Where the sheet is and how hot: worked out from the phase and its clock. Up in the warning's last moments (it burns
   * only once the phase says so), down in the calm's first. */
  private lavaNow(t: number): { y: number; heat: number; cracks: number } {
    const L = this.world.match.lava!,
      M = this.world.T.modes,
      low = this.world.mods.floorY - 0.3,
      left = L.until - t;
    if (L.phase === "up") return { y: L.top + 0.03 * Math.sin(t * 1.3), heat: 1, cracks: 1 };
    if (L.phase === "warn") {
      const rise = 1 - smoothstep(left, 0, 1.7);
      const p = 1 - left / M.lavaWarn;
      return {
        y: lerp(low, L.top, rise),
        heat: rise > 0 ? 1 : 0,
        cracks: Math.min(1, smoothstep(p, 0, 0.75) * (0.8 + 0.2 * Math.sin(t * 7))),
      };
    }
    const since = M.lavaCalm - left;
    if (t <= M.lavaCalm + 0.05) return { y: low, heat: 0, cracks: 0 };
    const sink = clamp(since / 1.8, 0, 1);
    return {
      y: lerp(L.top, low, sink * sink),
      heat: sink < 1 ? 1 - 0.85 * smoothstep(since, 0, 1.3) : 0,
      cracks: 0.85 * (1 - smoothstep(since, 1, 8)),
    };
  }

  private lavaStep(time: number, dt: number): void {
    const L = this.world.match.lava;
    if (!this.lava || !L || !this.mask) return;
    this.mask.step();
    const s = this.lavaNow(time);
    RULE_U.uLava.value.set(s.y, s.heat, s.cracks, L.top);
    this.heat.y = s.y;
    this.heat.k = GFX.shadows > 0 ? Math.max(s.heat, s.cracks * 0.5) : 0;
    this.lava.visible = s.heat > 0 && this.mask.done;
    this.lava.position.y = s.y;
    const u = this.lava.material.uniforms;
    u.uT.value = time;
    this.marks.forEach((m, i) => {
      const p = this.world.cars[i].body.pos;
      (u.uStir.value as THREE.Vector3[])[i].set(p.x, p.z, m.wash);
    });
    if (dt <= 0 || (s.heat <= 0 && s.cracks <= 0.05)) return;
    // embers, bubbles and smoke round the cars, where somebody looks
    const k = GFX.shadows > 0 ? 1 : 0.4,
      up = s.heat > 0.5;
    const { glow, smoke } = this.sys;
    const y = up ? s.y : this.world.mods.floorY;
    for (const c of this.world.cars) {
      const at = (r: number): boolean => {
        const a = rnd() * Math.PI * 2,
          d = 2 + Math.sqrt(rnd()) * r;
        this.v.set(c.body.pos.x + Math.cos(a) * d, y + 0.1, c.body.pos.z + Math.sin(a) * d);
        return this.mask!.open(this.v.x, this.v.z);
      };
      this.acc.ember += dt * k * (up ? 55 : 18 * s.cracks);
      for (; this.acc.ember >= 1; this.acc.ember--)
        if (at(34)) glow.burst(P.ember, 1, this.v.x, y + 0.1, this.v.z, 0, 0, 0, 1, y);
      this.acc.smoke += dt * k * (up ? 3.5 : 5 * s.cracks);
      for (; this.acc.smoke >= 1; this.acc.smoke--)
        if (at(40)) smoke.burst(P.smoke, 1, this.v.x, y + 0.4, this.v.z, 0, 0, 0, 1, y);
      this.acc.bubble += dt * k * (up ? 2.6 : 0);
      for (; this.acc.bubble >= 1; this.acc.bubble--)
        if (at(28)) {
          glow.burst(P.blob, 5, this.v.x, y + 0.1, this.v.z, 0, 1, 0, 0.7, y);
          this.sys.pools.plane(P.ripple, this.v.x, y + 0.03, this.v.z, 0, 1, 0, 0.9);
        }
    }
  }

  // ── the ring ──

  private ringStep(time: number): void {
    const G = this.world.match.ring;
    if (!this.ring || !G) return;
    const M = this.world.T.modes;
    // it stands quiet, beats before it moves, and goes on a little faster than that while it closes
    const left = M.shrinkDelay - time;
    const moving = G.r > M.shrinkMin + 0.05;
    const warn = left > 0 ? smoothstep(RING_WARN - left, 0, 1.5) : moving ? 0.25 + 0.75 * Math.exp(left * 0.5) : 0;
    const beat = warn * (left > 0 ? 0.55 + 0.45 * Math.sin(time * 9) : 1);
    RULE_U.uRing.value.set(G.r, 1, beat, M.shrinkMin);
    RULE_U.uRuleK.value.w = moving ? smoothstep(RING_WARN - left, 0, 2) * smoothstep(G.r - M.shrinkMin, 0, 6) : 0;
    this.ring.scale.set(G.r, RING_H + 30, G.r);
    this.ring.position.y = this.world.mods.floorY + RING_H / 2 - 15;
    const u = this.ring.material.uniforms;
    u.uT.value = time;
    (u.uK.value as THREE.Vector4).y = beat;
    this.world.cars.forEach((c, i) => {
      const p = c.body.pos,
        d = Math.abs(Math.hypot(p.x, p.z) - G.r);
      (u.uTouch.value as THREE.Vector4[])[i].set(p.x, p.y + 0.4, p.z, c.alive ? 1.1 * (1 - smoothstep(d, 0.5, 6)) : 0);
    });
  }

  // ── the hill ──

  private hillStep(time: number, dt: number): void {
    const H = this.world.match.hill;
    if (!this.hill || !H) return;
    const M = this.world.T.modes;
    const left = H.moveAt - time,
      age = M.hillMove - left;
    this.hillC.lerp(
      H.holder === -1 ? HILL_FREE : H.holder === -2 ? HILL_CONTESTED : HILL_HELD,
      dt > 0 ? 1 - Math.exp(-dt * 9) : 0,
    );
    // it opens from its middle, and blinks out over the last seconds before it moves
    const open = smoothstep(age, 0, 0.7),
      k = open * (left < 4 ? 0.62 + 0.38 * Math.sin(time * (6 + (4 - left) * 3)) : 1);
    const r = H.r * (0.25 + 0.75 * open);
    RULE_U.uHill.value.set(H.pos.x, H.pos.y, H.pos.z, r);
    RULE_U.uHillC.value.set(
      this.hillC.r * k,
      this.hillC.g * k,
      this.hillC.b * k,
      H.holder >= 0 ? H.acc / M.hillPoint : 0,
    );
    this.hill.scale.set(r, HILL_H + 2, r);
    this.hill.position.set(H.pos.x, H.pos.y + HILL_H / 2, H.pos.z);
    const u = this.hill.material.uniforms;
    u.uT.value = time;
    (u.uK.value as THREE.Vector4).set(k, H.holder === -2 ? 0.8 : 0.1, H.pos.y, HILL_H);
  }

  // ── the cars ──

  private carStep(time: number, dt: number, cars: CarViews): void {
    const w = this.world,
      M = w.match;
    const lava = M.lava?.phase === "up",
      ring = M.ring;
    const { glow, smoke } = this.sys;
    this.marks.forEach((m, i) => {
      const car = w.cars[i],
        b = car.body,
        view = cars.views[i];
      const wet = lava && car.alive && w.mods.inLava(car);
      if (wet && !m.wet && dt > 0) {
        // in with a splash
        const y = M.lava!.top,
          k = clamp(0.8 + Math.abs(b.vel.y) * 0.07, 0.8, 1.7);
        glow.burst(
          P.blob,
          Math.round(26 * k),
          b.pos.x,
          y + 0.15,
          b.pos.z,
          0,
          1,
          0,
          1.25 * k,
          y,
          b.vel.x * 0.3,
          0,
          b.vel.z * 0.3,
        );
        glow.burst(FX.fireCore, 2, b.pos.x, y + 0.5, b.pos.z, 0, 0, 0, 0.8);
        smoke.burst(P.smoke, 6, b.pos.x, y + 0.7, b.pos.z, 0, 0, 0, 1.1, y);
        this.sys.pools.plane(P.ripple, b.pos.x, y + 0.04, b.pos.z, 0, 1, 0, 3 * k);
      }
      m.wet = wet;
      const safe = time < car.safeUntil;
      if (wet && !safe) m.burn = 1;
      else m.burn = Math.max(0, m.burn - dt * 0.55);
      m.wash += ((wet ? 1 : 0) - m.wash) * Math.min(1, dt * 6);
      m.zap = Math.max(0, m.zap - dt * 1.7);
      if (!car.alive) m.burn = m.zap = 0;
      if (dt > 0 && car.alive && m.burn > 0.1) {
        const speed = Math.hypot(b.vel.x, b.vel.z);
        const [vx, vy, vz] = [b.vel.x, b.vel.y, b.vel.z];
        if (rnd() < dt * 26 * m.burn)
          smoke.burst(
            FX.fire,
            1,
            b.pos.x + (rnd() - 0.5) * 1.9,
            b.pos.y - 0.1,
            b.pos.z + (rnd() - 0.5) * 3.2,
            0,
            0,
            0,
            1.25,
            -1e5,
            vx,
            vy,
            vz,
          );
        if (rnd() < dt * 9 * m.burn) smoke.burst(P.smoke, 1, b.pos.x, b.pos.y + 0.8, b.pos.z, 0, 0, 0, 0.6);
        if (wet && rnd() < dt * Math.min(50, 8 + speed * 2.2)) {
          const s = rnd() < 0.5 ? 1 : -1;
          this.v.set(s, 0, -0.8).applyQuaternion(view.root.quaternion);
          const y = M.lava!.top;
          glow.burst(
            P.blob,
            2,
            b.pos.x + this.v.x,
            y + 0.1,
            b.pos.z + this.v.z,
            this.v.x,
            1.4,
            this.v.z,
            0.8,
            y,
            vx * 0.45,
            0,
            vz * 0.45,
          );
        }
      }
      // the shell: what hurts now over what the rules make of it
      const it = M.it === i,
        jugg = M.jugg === i && w.rules.mode === "juggernaut",
        out = car.alive && !!ring && Math.hypot(b.pos.x, b.pos.z) > ring.r;
      const u = m.shell.material.uniforms,
        k = u.uK.value as THREE.Vector3,
        c = u.uC.value as THREE.Color;
      const calm = it || jugg ? (it ? 0.4 : 0.7) + 0.12 * Math.sin(time * 4) : 0;
      const zap = Math.max(m.zap, out && !safe ? 0.35 : 0);
      if (m.burn > Math.max(zap, calm)) {
        c.copy(LAVA);
        k.set(m.burn * (0.95 + 0.15 * Math.sin(time * 17)), 0.7, 0.8);
      } else if (zap > calm) {
        c.copy(RING_IN);
        k.set(zap * 1.15, 1, 0);
      } else {
        c.copy(it ? IT : JUGG);
        k.set(calm, jugg ? 0.8 : 0.4, 0);
      }
      u.uT.value = time;
      m.shell.visible = car.alive && k.x > 0.02;
      // the halo
      const on = car.alive && (it || jugg) && !w.invisible(car);
      if (on) m.haloC.copy(it ? IT : JUGG);
      m.haloK += ((on ? 1 : 0) - m.haloK) * Math.min(1, dt * 7);
      m.halo.visible = m.haloK > 0.02 && car.alive;
      if (m.halo.visible) {
        const s = this.scale * (jugg ? 3.7 : 3.2) * (1.6 - 0.6 * m.haloK);
        m.halo.position.copy(view.root.position).addScaledVector(UPRIGHT, 0.1 + 0.18 * Math.sin(time * 2.4));
        m.halo.scale.setScalar(s);
        m.halo.material.uniforms.uK.value = m.haloK;
        m.halo.material.uniforms.uT.value = time;
        if (dt > 0 && jugg && rnd() < dt * 14)
          glow.burst(
            P.ember,
            1,
            b.pos.x + (rnd() - 0.5) * 2,
            b.pos.y + 0.4,
            b.pos.z + (rnd() - 0.5) * 3.4,
            0,
            0,
            0,
            1.2,
            -1e5,
            b.vel.x,
            0,
            b.vel.z,
          );
      }
      // the ram everybody has
      if (m.ram) {
        m.punch += dt;
        m.ram.visible = car.alive && w.live.ramAll && view.weapon.kind !== "ram";
        const t = m.punch,
          push = t < 0.08 ? t / 0.08 : Math.max(0, 1 - (t - 0.08) / 0.4);
        m.ram.position.copy(m.ramAt).multiplyScalar(this.scale);
        m.ram.position.z += push * 0.35 * this.scale;
      }
    });
  }

  /** After CarViews.sync: grow / shrink what isn't already placed from the sim's (scaled) car numbers. */
  private scaleCars(cars: CarViews): void {
    const s = this.scale;
    const S = new THREE.Matrix4().makeScale(s, s, s);
    this.world.cars.forEach((car, i) => {
      const v = cars.views[i];
      if (!v) return;
      v.body.scale.setScalar(s);
      v.shadow.scale.multiplyScalar(s);
      for (const w of v.wings) if (w.visible) w.matrix.premultiply(S);
      if (car.alive && !v.weaponOff) {
        const m = v.weapon.mount;
        if (m) {
          v.weapon.root.position.set(m.at[0] * s, m.at[1] * s, m.at[2] * s);
          v.weapon.root.scale.setScalar((m.scale ?? 1) * s);
        }
      }
      const ram = this.marks[i]?.ram;
      if (ram) ram.scale.setScalar((ram.userData.scale ??= ram.scale.x) * s);
    });
  }

  // ── for the others ──

  /** The light these throw on a car at p (src/view/arenaLights.ts `glow`). */
  readonly glow = (p: { x: number; y: number; z: number }, out: THREE.Color, dir: THREE.Vector3): number => {
    const L = RULE_U.uLava.value,
      G = this.world.match.ring,
      H = RULE_U.uHill.value;
    let k = 0;
    if (this.lava && L.y > 0) {
      k = 0.5 * L.y * Math.exp(-Math.max(0, p.y - L.x) * 0.24);
      out.r += k;
      out.g += k * 0.3;
      out.b += k * 0.07;
      dir.set(0, -1, 0);
    }
    if (G) {
      const r = Math.hypot(p.x, p.z) || 1,
        g = 0.4 * Math.exp(-Math.abs(r - G.r) * 0.3);
      out.r += g;
      out.g += g * 0.1;
      out.b += g * 0.24;
      if (g > k) {
        k = g;
        const s = Math.sign(G.r - r) / r;
        dir.set(p.x * s, 0.2, p.z * s).normalize();
      }
    }
    if (this.hill && Math.abs(p.y - H.y) < 6) {
      const g = 0.22 * (1 - smoothstep(Math.hypot(p.x - H.x, p.z - H.z), H.w - 1, H.w + 3));
      out.r += g * this.hillC.r;
      out.g += g * this.hillC.g;
      out.b += g * this.hillC.b;
    }
    return k * 1.6;
  };

  /** The hot potato's light on what is round it, and the shimmer over it (null: there is none). */
  readonly lamp = () => this.bomb?.lamp() ?? null;
  get hotAt(): THREE.Vector4 | null {
    return this.bomb?.shimmer() ?? null;
  }

  /** The lowest a camera may go: over the lava, not through it. */
  get floor(): number {
    return this.lava?.visible ? this.lava.position.y + 0.7 : -Infinity;
  }

  /** What licks in from the edges of car i's view (colour as shown, strength), or null. */
  edge(i: number): THREE.Vector4 | null {
    const m = this.marks[i],
      car = this.world.cars[i],
      G = this.world.match.ring;
    if (!m || !car.alive) return null;
    const out = !!G && Math.hypot(car.body.pos.x, car.body.pos.z) > G.r;
    if (out) return this.edges[i].set(1, 0.12, 0.3, 0.2 + 0.26 * m.zap + 0.06 * Math.sin(this.now * 6));
    if (m.burn > 0.05) return this.edges[i].set(1, 0.34, 0.04, 0.36 * m.burn);
    return null;
  }
}
