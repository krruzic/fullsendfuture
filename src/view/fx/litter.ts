// What is left of a wreck (docs/handoff/battlemarks.md): panels in its paint, a bumper, wheels, glass, struts, and what a
// special skin carried on its roof. They fly, bounce, come to rest and lie there charred, embers dying in them, until they
// crumble away; a car driving through kicks them aside. Only drawn: the sim knows nothing of them. One instanced draw:
// every instance has all the kinds' triangles and shows one of them; how it glows and crumbles runs on the fx clock, so a
// piece that lies still costs the processor nothing.
import * as THREE from "three";
import { Surface } from "../../sim/collide.ts";
import type { World } from "../../sim/world.ts";
import type { CarViews } from "../cars.ts";
import { noiseTexture } from "../noise.ts";
import { rnd } from "../rand.ts";
import { propModel } from "../skinProps.ts";
import { FX_TIME, fxTime } from "./sprites.ts";

export const enum Piece {
  Panel = 0,
  Corner = 1,
  Bumper = 2,
  Wheel = 3,
  Glass = 4,
  Strut = 5,
  Scraps = 6,
}
/** How high its middle lies over the floor (m). */
const REST = [0.06, 0.07, 0.1, 0.13, 0.02, 0.05, 0.03];

/** What a wreck throws, first what matters most. */
const THROWN = [
  Piece.Panel,
  Piece.Bumper,
  Piece.Corner,
  Piece.Glass,
  Piece.Scraps,
  Piece.Strut,
  Piece.Panel,
  Piece.Glass,
];

/** By preset: pieces at once, how many a wreck throws, how long they lie (s), whether they stay at all. */
const LEVELS: Record<string, { cap: number; each: number; life: number }> = {
  mobile: { cap: 8, each: 3, life: 3.5 },
  low: { cap: 12, each: 4, life: 3.5 },
  medium: { cap: 26, each: 5, life: 45 },
  high: { cap: 48, each: 8, life: 85 },
  ultra: { cap: 48, each: 8, life: 85 },
};
const CAP = 48;
/** Seconds it takes to crumble. */
const CRUMBLE = 5;

function geometry(): THREE.BufferGeometry {
  const pos: number[] = [],
    col: number[] = [],
    kind: number[] = [],
    paint: number[] = [];
  type P = [number, number, number];
  let at = 0;
  const face = (c: P, k: number, ...p: P[]) => {
    for (let i = 1; i < p.length - 1; i++)
      for (const q of [p[0], p[i], p[i + 1]]) {
        pos.push(...q);
        col.push(...c);
        kind.push(at);
        paint.push(k);
      }
  };
  const STEEL: P = [0.14, 0.13, 0.12],
    RUBBER: P = [0.035, 0.034, 0.034],
    RIM: P = [0.3, 0.3, 0.31],
    GLASS: P = [0.12, 0.19, 0.2],
    DULL: P = [0.07, 0.07, 0.074];
  /** Sheet metal: a grid of heights, painted above, bare below. */
  const sheet = (w: number, d: number, h: number[][], skip: (i: number, j: number) => boolean = () => false) => {
    const nx = h[0].length - 1,
      nz = h.length - 1;
    const p = (i: number, j: number, y = 0): P => [(i / nx - 0.5) * w, h[j][i] + y, (j / nz - 0.5) * d];
    for (let j = 0; j < nz; j++)
      for (let i = 0; i < nx; i++) {
        if (skip(i, j)) continue;
        face([1, 1, 1], 1, p(i, j), p(i, j + 1), p(i + 1, j + 1));
        face([1, 1, 1], 1, p(i, j), p(i + 1, j + 1), p(i + 1, j));
        face(STEEL, 0, p(i, j, -0.015), p(i + 1, j + 1, -0.015), p(i, j + 1, -0.015));
        face(STEEL, 0, p(i, j, -0.015), p(i + 1, j, -0.015), p(i + 1, j + 1, -0.015));
      }
  };
  /** A beam from a to b, `w` by `h`. */
  const beam = (a: P, b: P, w: number, h: number, c: P, k: number) => {
    const l = Math.hypot(b[0] - a[0], b[2] - a[2]) || 1,
      sx = (-(b[2] - a[2]) / l) * w * 0.5,
      sz = ((b[0] - a[0]) / l) * w * 0.5;
    const q = (e: P, s: number, y: number): P => [e[0] + sx * s, e[1] + y * h * 0.5, e[2] + sz * s];
    const ring = (e: P): P[] => [q(e, -1, -1), q(e, 1, -1), q(e, 1, 1), q(e, -1, 1)];
    const A = ring(a),
      B = ring(b);
    for (let i = 0; i < 4; i++) face(c, k, A[i], B[i], B[(i + 1) % 4], A[(i + 1) % 4]);
    face(c, k, ...A);
    face(c, k, ...B.reverse());
  };
  // a door or a bonnet: buckled
  sheet(1.15, 0.85, [
    [0.12, 0.0, 0.03, 0.16],
    [0.02, 0.1, -0.02, 0.05],
    [0.0, 0.05, 0.08, -0.02],
  ]);
  at = Piece.Corner;
  sheet(
    0.8,
    0.7,
    [
      [0.22, 0.05, 0.0],
      [0.06, 0.12, 0.0],
      [0.0, 0.02, 0.1],
    ],
    (i, j) => i === 1 && j === 0,
  );
  at = Piece.Bumper;
  beam([-0.85, 0.04, 0.18], [-0.35, 0, 0], 0.13, 0.17, [0.75, 0.75, 0.75], 1);
  beam([-0.35, 0, 0], [0.3, 0.02, 0.03], 0.13, 0.17, [0.9, 0.9, 0.9], 1);
  beam([0.3, 0.02, 0.03], [0.75, 0.12, 0.3], 0.13, 0.17, DULL, 0);
  at = Piece.Wheel;
  const N = 9;
  for (let i = 0; i < N; i++) {
    const p = (r: number, y: number, j: number): P => {
      const a = (j / N) * Math.PI * 2;
      return [Math.cos(a) * r, y, Math.sin(a) * r];
    };
    face(RUBBER, 0, p(0.36, -0.12, i), p(0.36, 0.12, i), p(0.36, 0.12, i + 1), p(0.36, -0.12, i + 1));
    for (const s of [1, -1]) {
      const ring = [p(0.36, 0.12 * s, i), p(0.22, 0.13 * s, i), p(0.22, 0.13 * s, i + 1), p(0.36, 0.12 * s, i + 1)];
      const rim = [p(0.22, 0.13 * s, i), [0, 0.06 * s, 0] as P, p(0.22, 0.13 * s, i + 1)];
      face(RUBBER, 0, ...(s > 0 ? ring : ring.reverse()));
      face(i % 3 ? RIM : DULL, 0, ...(s > 0 ? rim : rim.reverse()));
    }
  }
  at = Piece.Glass;
  for (const [x, z, s, t] of [
    [0, 0, 0.17, 0.3],
    [0.3, 0.14, 0.1, 1.4],
    [-0.27, 0.2, 0.12, 2.2],
    [0.12, -0.3, 0.09, 0.9],
    [-0.2, -0.22, 0.07, 2.9],
    [0.42, -0.12, 0.06, 0.1],
  ]) {
    const p = (a: number, r: number): P => [
      x + Math.cos(a + t) * s * r,
      0.012 * Math.sin(a * 3),
      z - Math.sin(a + t) * s * r,
    ];
    face(GLASS, 0, p(0, 1), p(1.9, 0.8), p(3.4, 1.1), p(5, 0.6));
  }
  at = Piece.Strut;
  beam([-0.42, 0, 0], [0.1, 0.03, 0.04], 0.05, 0.05, STEEL, 0);
  beam([0.1, 0.03, 0.04], [0.36, 0, 0.2], 0.09, 0.08, DULL, 0);
  at = Piece.Scraps;
  for (const [x, z, w, t, k] of [
    [0, 0, 0.2, 0.4, 1],
    [0.34, 0.2, 0.13, 1.7, 1],
    [-0.3, 0.16, 0.12, 2.6, 0],
    [-0.12, -0.34, 0.15, 0.9, 1],
  ]) {
    const p = (a: number, y: number): P => [x + Math.cos(a + t) * w, y, z - Math.sin(a + t) * w];
    const c: P = k ? [0.85, 0.85, 0.85] : STEEL;
    face(c, k, p(0, 0.01), p(1.7, 0.07), p(3.3, 0));
    face(c, k, p(0, 0.01), p(3.3, 0), p(4.6, 0.05));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute("aKind", new THREE.Float32BufferAttribute(kind, 1));
  g.setAttribute("aPaint", new THREE.Float32BufferAttribute(paint, 1));
  g.computeVertexNormals();
  return g;
}

function material(): THREE.Material {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: THREE.DoubleSide });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.tNoise = { value: noiseTexture() };
    sh.uniforms.uClock = FX_TIME;
    sh.vertexShader = sh.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
attribute float aKind; attribute float aPaint; attribute vec4 iWhat; attribute vec3 iPaint;
uniform float uClock; varying vec3 vAt; varying vec2 vBurn;`,
      )
      .replace(
        "#include <color_vertex>",
        "#include <color_vertex>\nvColor.rgb = mix(vColor.rgb, vColor.rgb * iPaint, aPaint);",
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
vAt = position + iWhat.y;
vBurn = vec2(exp(-(uClock - iWhat.y) / iWhat.w), 1.0 - smoothstep(0.0, ${CRUMBLE.toFixed(1)}, iWhat.z - uClock));
if (abs(aKind - iWhat.x) > 0.5 || uClock >= iWhat.z || uClock < iWhat.y) transformed = vec3(0.0);`,
      );
    sh.fragmentShader = sh.fragmentShader
      .replace(
        "#include <common>",
        "#include <common>\nuniform sampler2D tNoise; varying vec3 vAt; varying vec2 vBurn; float char_;",
      )
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
vec4 ash = texture2D(tNoise, vAt.xz * 0.9 + vAt.y * 0.41);
if (ash.g * 0.7 + ash.b * 0.3 < vBurn.y * 1.05 - 0.05) discard;
char_ = smoothstep(0.34, 0.62, ash.r * 0.6 + ash.g * 0.4);
diffuseColor.rgb *= mix(0.2, 0.9, char_);`,
      )
      .replace(
        "#include <emissivemap_fragment>",
        `#include <emissivemap_fragment>
totalEmissiveRadiance += vec3(2.4, 0.6, 0.08) * vBurn.x * smoothstep(0.55, 0.75, ash.b) * (1.0 - char_);`,
      );
  };
  m.customProgramCacheKey = () => "litter";
  return m;
}

interface Bit {
  kind: Piece;
  p: THREE.Vector3;
  q: THREE.Quaternion;
  vel: THREE.Vector3;
  spin: THREE.Vector3;
  born: number;
  end: number;
  /** The battle's time it was thrown at. */
  when: number;
  /** Flying or rolling; else it lies still. */
  moves: boolean;
  /** Smoke owed, while it is freshly thrown. */
  acc: number;
  size: number;
  /** The floor's normal where it lies. */
  up: THREE.Vector3;
  /** A special skin's own prop, drawn by itself: its half height. */
  prop: { o: THREE.Object3D; h: number } | null;
}

export interface LitterHooks {
  /** Smoke and flame off a piece still in the air. */
  trail(p: THREE.Vector3, hot: boolean): void;
  sparks(p: THREE.Vector3): void;
}

const UP = new THREE.Vector3(0, 1, 0),
  ONE = new THREE.Vector3(),
  dq = new THREE.Quaternion(),
  m4 = new THREE.Matrix4(),
  va = new THREE.Vector3(),
  euler = new THREE.Euler();
const WHITE = new THREE.Color(1, 1, 1);
const LAY = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, Math.PI / 2));

export class Litter {
  readonly root = new THREE.Group();
  private mesh: THREE.InstancedMesh;
  private what: THREE.InstancedBufferAttribute;
  private paint: THREE.InstancedBufferAttribute;
  private bits: (Bit | null)[] = Array.from({ length: CAP }, () => null);
  private props: (Bit | null)[] = [];
  private level = LEVELS.high;

  constructor(
    private world: World,
    private hooks: LitterHooks,
  ) {
    const g = geometry();
    this.what = new THREE.InstancedBufferAttribute(new Float32Array(CAP * 4), 4).setUsage(THREE.DynamicDrawUsage);
    this.paint = new THREE.InstancedBufferAttribute(new Float32Array(CAP * 3), 3).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute("iWhat", this.what);
    g.setAttribute("iPaint", this.paint);
    this.mesh = new THREE.InstancedMesh(g, material(), CAP);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.count = 0;
    this.mesh.visible = false;
    this.mesh.frustumCulled = false;
    this.mesh.userData.flat = true;
    // (the match's teardown knows geometries only: the matrices' buffer goes with this one)
    g.addEventListener("dispose", () => this.mesh.dispose());
    this.root.add(this.mesh);
  }

  setQuality(id: string): void {
    this.level = LEVELS[id] ?? LEVELS.high;
  }

  /** Where each piece is. */
  get placed(): THREE.InstancedBufferAttribute {
    return this.mesh.instanceMatrix;
  }

  get count(): number {
    return this.bits.reduce((n, b) => n + (b ? 1 : 0), 0);
  }

  /** The special skins' props, before the shaders are compiled. */
  ready(cars: CarViews): void {
    cars.views.forEach((v, i) => {
      const m = v.skin && !this.props[i] ? propModel(v.skin) : null;
      if (!m || this.level.life < 10) return;
      const geo = (m.far ?? m.near).solid;
      geo.computeBoundingBox();
      const box = geo.boundingBox!,
        mid = box.getCenter(new THREE.Vector3());
      const mesh = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ map: m.map, color: 0x4a4440 }));
      mesh.position.copy(mid).negate();
      const o = new THREE.Group();
      o.add(mesh);
      o.visible = false;
      this.root.add(o);
      this.props[i] = { ...this.bit(Piece.Scraps, 0), end: -1, prop: { o, h: (box.max.y - box.min.y) / 2 } };
    });
  }

  private bit(kind: Piece, life: number): Bit {
    const now = fxTime();
    return {
      kind,
      p: new THREE.Vector3(),
      q: new THREE.Quaternion(),
      vel: new THREE.Vector3(),
      spin: new THREE.Vector3(),
      born: now,
      end: now + life,
      when: this.world.time,
      moves: true,
      acc: 0,
      size: 1,
      up: new THREE.Vector3(0, 1, 0),
      prop: null,
    };
  }

  /** A slot for a new piece: a free one, else the oldest's. */
  private take(kind: Piece, paint: THREE.Color, tau: number): Bit {
    let at = 0;
    for (let i = 0; i < this.level.cap; i++) {
      const b = this.bits[i];
      if (!b) {
        at = i;
        break;
      }
      if (b.born < this.bits[at]!.born) at = i;
    }
    const b = this.bit(kind, this.level.life * (0.75 + 0.5 * rnd()));
    this.bits[at] = b;
    this.what.setXYZW(at, kind, b.born, b.end, tau);
    // (burnt paint: greyer, and black is ash)
    const l = (paint.r + paint.g + paint.b) / 3,
      dull = (c: number) => 0.035 + 0.5 * (c * 0.7 + l * 0.3);
    this.paint.setXYZ(at, dull(paint.r), dull(paint.g), dull(paint.b));
    this.what.needsUpdate = this.paint.needsUpdate = true;
    this.mesh.count = Math.max(this.mesh.count, at + 1);
    return b;
  }

  /** Car `i` blows up at a point. */
  wreck(i: number, cars: CarViews | null, x: number, y: number, z: number): void {
    const v = cars?.views[i],
      zones = v?.zones ?? [new THREE.Color(0.2, 0.2, 0.2)];
    const vel = this.world.cars[i]?.body.vel,
      size = this.world.cars[i]?.T.car.size ?? 1;
    const fling = (b: Bit, power: number) => {
      const a = rnd() * Math.PI * 2,
        s = (3 + rnd() * 8) * power;
      b.p.set(x + Math.cos(a) * 0.6 * size, y + 0.5 * size, z + Math.sin(a) * 0.6 * size);
      b.vel.set(Math.cos(a) * s + (vel?.x ?? 0) * 0.35, 5 + rnd() * 8 * power, Math.sin(a) * s + (vel?.z ?? 0) * 0.35);
      b.spin.set(rnd() * 14 - 7, rnd() * 14 - 7, rnd() * 14 - 7);
      b.q.setFromEuler(euler.set(rnd() * 6, rnd() * 6, rnd() * 6));
    };
    for (let k = 0; k < this.level.each; k++) {
      const b = this.take(THROWN[k % THROWN.length], zones[k % 3 === 1 ? 1 % zones.length : 0], 3 + rnd() * 4);
      b.size = (0.85 + rnd() * 0.4) * size;
      fling(b, 1);
    }
    const p = this.props[i];
    if (p?.prop) {
      const b = (this.props[i] = { ...this.bit(Piece.Scraps, this.level.life), prop: p.prop });
      fling(b, 0.7);
      p.prop.o.visible = true;
    }
  }

  /** The picture goes back to battle time `to`: what was thrown since will be thrown again. */
  back(to: number): void {
    for (const b of [...this.bits, ...this.props]) if (b && b.when > to) b.end = 0;
  }

  /** A wheel torn off the wreck, left where it lies when the car takes its wheels back. */
  wheel(from: THREE.Object3D, r: number): void {
    if (this.level.life < 10) return;
    const b = this.take(Piece.Wheel, WHITE, 2);
    b.p.copy(from.position);
    b.q.copy(from.quaternion).multiply(LAY);
    b.size = r / 0.36;
  }

  /** Straight down onto what it lies on: its own up nearest the floor's. */
  private rest(b: Bit, n: { x: number; y: number; z: number }): void {
    b.moves = false;
    b.up.set(n.x, n.y, n.z);
    va.copy(UP).applyQuaternion(b.q);
    const flip = va.dot(b.up) < 0 ? -1 : 1;
    b.q.premultiply(dq.setFromUnitVectors(va, ONE.copy(b.up).multiplyScalar(flip)));
  }

  private step(b: Bit, dt: number): void {
    const now = fxTime(),
      W = this.world.arena.world;
    const low = (b.prop ? b.prop.h : REST[b.kind]) * b.size;
    b.vel.y -= this.world.T.sim.gravity * dt;
    const l = b.vel.length() * dt;
    if (l > 1e-5) {
      const dir = va.copy(b.vel).normalize();
      const hit = W.raycast(b.p, dir, l + low);
      if (hit) {
        const n = hit.normal,
          vn = b.vel.x * n.x + b.vel.y * n.y + b.vel.z * n.z;
        if (hit.surface === Surface.Ice && !W.rink) b.end = 0;
        b.p.set(hit.point.x + n.x * low, hit.point.y + n.y * low, hit.point.z + n.z * low);
        if (vn < -4) this.hooks.sparks(b.p);
        b.vel.x = (b.vel.x - vn * n.x) * 0.62 - vn * n.x * 0.33;
        b.vel.y = (b.vel.y - vn * n.y) * 0.62 - vn * n.y * 0.33;
        b.vel.z = (b.vel.z - vn * n.z) * 0.62 - vn * n.z * 0.33;
        b.spin.multiplyScalar(0.55);
        if (n.y > 0.6 && b.vel.lengthSq() < 2.2) {
          // (nothing stays lying on a lift)
          if (hit.tri >= W.dynFrom) b.end = Math.min(b.end, now + CRUMBLE);
          this.rest(b, n);
          return;
        }
      } else b.p.addScaledVector(b.vel, dt);
    }
    b.q.multiply(dq.setFromEuler(euler.set(b.spin.x * dt, b.spin.y * dt, b.spin.z * dt)));
    if (b.p.y < this.world.T.sim.killY) b.end = 0;
    const age = now - b.born;
    if (age < 1.3 && b.vel.lengthSq() > 9 && b.kind !== Piece.Glass) {
      b.acc += dt * 14;
      for (; b.acc >= 1; b.acc--) this.hooks.trail(b.p, age < 0.6);
    }
  }

  /** A car going through kicks what lies there aside. */
  private kick(b: Bit): void {
    for (const c of this.world.cars) {
      if (!c.alive) continue;
      const { pos, vel } = c.body,
        dx = b.p.x - pos.x,
        dz = b.p.z - pos.z,
        d2 = dx * dx + dz * dz;
      if (d2 > 2.9 || Math.abs(b.p.y - pos.y) > 1.3) continue;
      const v2 = vel.x * vel.x + vel.z * vel.z;
      if (v2 < 4) continue;
      const v = Math.sqrt(v2),
        d = Math.sqrt(d2) || 1,
        k = Math.min(9, v * 0.3) * (b.prop || b.kind === Piece.Wheel ? 0.7 : 1);
      b.vel.set(vel.x * 0.35 + (dx / d) * k, 1.2 + rnd() * Math.min(3.5, v * 0.15), vel.z * 0.35 + (dz / d) * k);
      b.spin.set(rnd() * 12 - 6, rnd() * 8 - 4, rnd() * 12 - 6);
      b.p.y += 0.05;
      b.moves = true;
      return;
    }
  }

  /** `shade`: a dark spot under what lies on a floor. */
  update(dt: number, shade: (p: THREE.Vector3, n: THREE.Vector3, size: number) => void): void {
    const now = fxTime(),
      sink = this.world.match.lava?.phase === "up" ? this.world.match.lava.top : -Infinity;
    let any = false,
      moved = false;
    for (let i = 0; i < CAP; i++) {
      const b = this.bits[i];
      if (!b) continue;
      if (now >= b.end || b.p.y < sink) {
        this.what.setZ(i, 0);
        this.what.needsUpdate = true;
        this.bits[i] = null;
        continue;
      }
      any = true;
      const was = b.moves;
      if (dt > 0) {
        if (b.moves) this.step(b, dt);
        else this.kick(b);
      }
      if (was || b.moves) {
        this.mesh.setMatrixAt(i, m4.compose(b.p, b.q, ONE.setScalar(b.size)));
        moved = true;
      }
      if (!b.moves && b.kind !== Piece.Glass) shade(b.p, b.up, (b.kind === Piece.Scraps ? 0.9 : 1.5) * b.size);
    }
    if (moved) this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.visible = any;
    if (!any) this.mesh.count = 0;
    for (const b of this.props) {
      if (!b?.prop?.o.visible) continue;
      const left = b.end - now;
      if (left <= 0 || b.p.y < sink) {
        b.prop.o.visible = false;
        continue;
      }
      if (dt > 0) {
        if (b.moves) this.step(b, dt);
        else this.kick(b);
      }
      const o = b.prop.o;
      o.position.copy(b.p);
      o.quaternion.copy(b.q);
      // (it has a picture of its own and cannot crumble: it goes into the ground)
      if (left < CRUMBLE) o.position.addScaledVector(b.up, -(1 - left / CRUMBLE) * b.prop.h * 2.2);
      if (!b.moves) shade(b.p, b.up, 1.6);
    }
  }
}
