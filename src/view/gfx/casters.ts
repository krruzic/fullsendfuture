// What moves and throws a shadow, as depth-only stand-ins in a scene of their own (docs/handoff/gfx-scene.md): the cars
// (body, wings, roof weapon, arms, all wheels in a draw per tyre), loose wheels and weapons, and from the effects the
// rounds, mines, wreck pieces and pickups. A stand-in shares its original's vertex buffers and takes its matrix each
// frame; the number of its car travels in the matrix's unused corner. The same scene goes into the shadow atlas
// (src/view/gfx/shadows.ts, one instance a map) and into the views' depth pass (src/view/gfx/screen.ts).
import * as THREE from "three";
import type { World } from "../../sim/world.ts";
import type { CarViews } from "../cars.ts";
import type { WheelPart } from "../wheelBatch.ts";
import { tyreGeometry } from "../tyres.ts";

/** What isn't part of a car (their numbers are 0..3). */
export const LOOSE = 4;

/** World position `wp` (and `car`, `sub`: which instance of the pair) from any stand-in, for a vertex shader. */
export const CASTER_VERT = /* glsl */ `
#ifdef WHEELS
attribute vec4 w0; attribute vec4 w1; attribute vec4 w2; attribute float wCar;
#endif
mat4 casterMatrix(out int car, out int sub) {
  sub = gl_InstanceID & 1;
  #ifdef WHEELS
    car = int(wCar + 0.5);
    return transpose(mat4(w0, w1, w2, vec4(0.0, 0.0, 0.0, 1.0)));
  #else
    mat4 M = modelMatrix;
    car = int(M[0][3] + 0.5);
    M[0][3] = 0.0;
    #ifdef USE_INSTANCING
      M = M * instanceMatrix; sub = 0;
    #endif
    return M;
  #endif
}`;

/** The same material for the three kinds of stand-in (a program each: three.js would look it up at every switch). */
export type Trio = [plain: THREE.ShaderMaterial, instanced: THREE.ShaderMaterial, wheels: THREE.ShaderMaterial];
export function trio(p: THREE.ShaderMaterialParameters): Trio {
  const make = (defines: Record<string, string>) =>
    new THREE.ShaderMaterial({ ...p, side: THREE.DoubleSide, defines: { ...p.defines, ...defines } });
  return [make({}), make({}), make({ WHEELS: "" })];
}

interface Slot {
  mesh: THREE.Mesh;
  src: THREE.Mesh;
  used: boolean;
}

interface Wheels {
  mesh: THREE.Mesh;
  geo: THREE.InstancedBufferGeometry;
  buf: THREE.InstancedInterleavedBuffer;
}

export class Casters {
  readonly scene = new THREE.Scene();
  /** The cars' share of it, and the effects'. */
  private slots = new Map<THREE.Mesh, Slot>();
  private geos = new Map<THREE.BufferGeometry, THREE.InstancedBufferGeometry>();
  private bare = new Map<THREE.BufferGeometry, THREE.BufferGeometry>();
  private wheels = new Map<string, Wheels>();
  private blank = new THREE.MeshBasicMaterial();
  /** Cars that are there to be seen by everyone (a cloaked car has no shadow). */
  shown = [false, false, false, false];
  private cars: (THREE.Object3D | null)[] = [null, null, null, null];

  constructor() {
    this.scene.matrixWorldAutoUpdate = false;
  }

  /** The last match's things go, with the buffers' other users (src/app/game.ts disposeTree). */
  clear(): void {
    for (const g of [...this.geos.values(), ...this.bare.values()]) g.dispose();
    for (const w of this.wheels.values()) w.geo.dispose();
    this.geos.clear();
    this.bare.clear();
    this.slots.clear();
    this.wheels.clear();
    this.scene.clear();
  }

  /** Every stand-in where its original is now (world matrices up to date). */
  sync(world: World, cars: CarViews, fx: THREE.Object3D | null): void {
    for (const s of this.slots.values()) s.used = false;
    for (let i = 0; i < 4; i++) {
      const v = cars.views[i];
      this.cars[i] = v?.root ?? null;
      this.shown[i] = !!v && !world.invisible(world.cars[i]);
      if (v) this.take(v.root, i, this.shown[i], cars);
    }
    // (weapons thrown off wrecks)
    for (const v of cars.views) if (v.weapon.root.parent === cars.root) this.take(v.weapon.root, LOOSE, true, cars);
    if (fx) this.take(fx, LOOSE, true, cars);
    for (const s of this.slots.values()) if (!s.used) s.mesh.visible = false;
    this.putWheels(cars);
  }

  /** Before a view's depth pass: only what that view shows of the cars. */
  forView(): void {
    for (const s of this.slots.values()) {
      if (!s.used) continue;
      const car = Math.round(s.mesh.matrixWorld.elements[3]);
      s.mesh.visible = car < LOOSE && !!this.cars[car]?.visible;
    }
  }

  /** Instances a stand-in: one for a view, two for the atlas. */
  instances(n: number): void {
    for (const g of this.geos.values()) g.instanceCount = n;
  }

  private take(o: THREE.Object3D, car: number, on: boolean, cars: CarViews): void {
    if (!o.visible && car === LOOSE) return;
    const m = o as THREE.Mesh;
    if (m.isMesh) {
      const mat = m.material as THREE.Material;
      if (!mat.transparent && mat.depthWrite && mat.colorWrite !== false) this.put(m, car, on && o.visible);
    }
    if (!o.visible) return;
    for (const c of o.children) this.take(c, car, on, cars);
  }

  private put(m: THREE.Mesh, car: number, on: boolean): void {
    const inst = (m as THREE.InstancedMesh).isInstancedMesh ? (m as THREE.InstancedMesh) : null;
    let s = this.slots.get(m);
    if (!s) {
      const mesh = inst
        ? new THREE.InstancedMesh(this.plain(m.geometry), this.blank, 0)
        : new THREE.Mesh(undefined, this.blank);
      mesh.matrixAutoUpdate = mesh.frustumCulled = false;
      this.scene.add(mesh);
      s = { mesh, src: m, used: true };
      this.slots.set(m, s);
    }
    s.used = true;
    s.mesh.visible = on;
    if (!on) return;
    if (inst) {
      const p = s.mesh as THREE.InstancedMesh;
      p.geometry = this.plain(m.geometry);
      p.instanceMatrix = inst.instanceMatrix;
      p.count = inst.count;
      if (!inst.count) p.visible = false;
    } else s.mesh.geometry = this.pair(m.geometry);
    s.mesh.matrixWorld.copy(m.matrixWorld);
    s.mesh.matrixWorld.elements[3] = car;
  }

  /** The geometry's positions and normals only. */
  private plain(g: THREE.BufferGeometry): THREE.BufferGeometry {
    let p = this.bare.get(g);
    if (p) return p;
    p = new THREE.BufferGeometry();
    p.index = g.index;
    p.setAttribute("position", g.attributes.position);
    p.setAttribute("normal", g.attributes.normal);
    this.bare.set(g, p);
    return p;
  }

  private pair(g: THREE.BufferGeometry): THREE.InstancedBufferGeometry {
    let p = this.geos.get(g);
    if (p) return p;
    p = new THREE.InstancedBufferGeometry();
    p.index = g.index;
    p.setAttribute("position", g.attributes.position);
    if (g.attributes.normal) p.setAttribute("normal", g.attributes.normal);
    for (const gr of g.groups) p.addGroup(gr.start, gr.count, gr.materialIndex);
    p.instanceCount = 2;
    this.geos.set(g, p);
    return p;
  }

  private putWheels(cars: CarViews): void {
    const parts: readonly WheelPart[] = cars.wheelParts;
    const n = new Map<string, number>();
    parts.forEach((p, k) => {
      let w = this.wheels.get(p.tyre);
      if (!w) this.wheels.set(p.tyre, (w = this.makeWheels(p.tyre, parts.length)));
      for (let o: THREE.Object3D | null = p.o; o && o !== cars.root; o = o.parent) if (!o.visible) return;
      const own = p.o.parent !== cars.root;
      const car = own ? Math.floor(k / 4) : LOOSE;
      if (own && !this.shown[car]) return;
      const i = n.get(p.tyre) ?? 0;
      n.set(p.tyre, i + 1);
      const e = p.o.matrixWorld.elements,
        d = w.buf.array;
      for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) d[i * 13 + r * 4 + c] = e[c * 4 + r];
      d[i * 13 + 12] = car;
    });
    for (const [t, w] of this.wheels) {
      const c = n.get(t) ?? 0;
      w.mesh.visible = c > 0;
      w.geo.instanceCount = c * 2;
      w.buf.needsUpdate = true;
    }
  }

  private makeWheels(tyre: string, cap: number): Wheels {
    const base = tyreGeometry(tyre);
    const geo = new THREE.InstancedBufferGeometry();
    geo.index = base.index;
    geo.setAttribute("position", base.attributes.position);
    geo.setAttribute("normal", base.attributes.normal);
    // (each wheel's numbers serve two instances: one a map)
    const buf = new THREE.InstancedInterleavedBuffer(new Float32Array(cap * 13), 13, 2);
    buf.setUsage(THREE.DynamicDrawUsage);
    for (let r = 0; r < 3; r++) geo.setAttribute(`w${r}`, new THREE.InterleavedBufferAttribute(buf, 4, r * 4));
    geo.setAttribute("wCar", new THREE.InterleavedBufferAttribute(buf, 1, 12));
    const mesh = new THREE.Mesh(geo, this.blank);
    mesh.matrixAutoUpdate = mesh.frustumCulled = false;
    mesh.userData.wheels = true;
    this.scene.add(mesh);
    return { mesh, geo, buf };
  }

  /** The pass's materials. */
  use(m: Trio): void {
    for (const o of this.scene.children as THREE.Mesh[])
      o.material = o.userData.wheels ? m[2] : (o as THREE.InstancedMesh).isInstancedMesh ? m[1] : m[0];
  }
}
