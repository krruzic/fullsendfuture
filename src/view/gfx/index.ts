// The scene's own passes, in one place for the renderer and the game (docs/handoff/gfx-scene.md): live shadows
// (shadows.ts) and, per view, occlusion and reflections (screen.ts), with what moves (casters.ts) in both.
import * as THREE from "three";
import type { Arena } from "../../sim/arena.ts";
import type { World } from "../../sim/world.ts";
import type { CarViews } from "../cars.ts";
import type { Culler } from "../cull.ts";
import { Casters } from "./casters.ts";
import { ScreenPasses, type ScreenView } from "./screen.ts";
import { MOMENT_U } from "./lit.ts";
import { GFX } from "./settings.ts";
import { Shadows } from "./shadows.ts";

export class SceneGfx {
  readonly casters = new Casters();
  readonly shadows: Shadows;
  readonly screen: ScreenPasses;
  private now: { world: World; cars: CarViews; fx: THREE.Object3D; dt: number } | null = null;

  constructor(gl: THREE.WebGLRenderer) {
    this.shadows = new Shadows(gl, this.casters);
    this.screen = new ScreenPasses(gl, this.casters);
  }

  /** The last match's things go. */
  clear(): void {
    this.now = null;
    this.casters.clear();
    this.shadows.clear();
    this.screen.clear();
  }

  /** The arena is in the scene and its meshes in the culler: those within it are solid to the passes. `baked`: its light
   * map is the one without the key; `day`: which follows the hour (src/view/day). */
  /** `beams`: headlights are on at every hour, and their maps are cut to what is in the beam. */
  /** `cast`: meshes that only throw shade (src/view/trees.ts); `userData.solid`: that are in the depth pass too. */
  setArena(
    arena: Arena,
    mesh: THREE.Mesh,
    cull: Culler,
    baked: boolean,
    day = false,
    cast: THREE.Mesh[] = [],
    beams = false,
  ): void {
    this.screen.setLevel(GFX);
    this.screen.clear();
    const B = mesh.geometry.boundingBox!;
    const reach = Math.max(B.max.x - B.min.x, B.max.z - B.min.z) * 0.15;
    const within = B.clone().expandByVector(new THREE.Vector3(reach, 60, reach));
    // (decals, and what moves in its vertex shader, throw no shade and are not in the depth passes)
    const dressing = cull.items
      .filter((i) => !i.open && !i.beyond && !i.mesh.userData.reach && i.mesh.parent !== mesh)
      .map((i) => i.mesh)
      .filter((m) => {
        const mat = m.material as THREE.Material;
        if (m === mesh || mat.transparent || !mat.depthWrite) return false;
        if (!m.geometry.boundingBox) m.geometry.computeBoundingBox();
        return within.containsBox(m.geometry.boundingBox!);
      });
    cull.leave();
    if (this.screen.on) for (const m of [mesh, ...dressing]) cull.join(m, this.screen.solid(m));
    if (this.screen.on) for (const m of cast) if (m.userData.solid) this.screen.solid(m);
    this.shadows.setArena(arena, mesh, [...dressing, ...cast], GFX.shadows, baked, day, beams ? cull : null);
  }

  /** What the frame about to be drawn shows (the game's own objects, before their matrices are worked out). */
  stage(world: World, cars: CarViews, fx: THREE.Object3D, dt: number): void {
    this.now = this.shadows.on || this.screen.on ? { world, cars, fx, dt } : null;
  }

  /** One small thing in each of the materials the stand-ins are drawn with, to compile them by. */
  samples(): THREE.Scene {
    const s = new THREE.Scene(),
      g = new THREE.PlaneGeometry();
    for (const [plain, instanced, wheels, rigs] of [this.shadows["mats"], this.screen["carMats"]])
      s.add(
        new THREE.Mesh(g, plain),
        new THREE.InstancedMesh(g, instanced, 1),
        new THREE.Mesh(g, wheels),
        new THREE.Mesh(g, rigs),
      );
    // (some of the dressing has no normals: other shaders, as three.js sees it)
    const bare = new THREE.PlaneGeometry();
    bare.deleteAttribute("normal");
    for (const m of [...this.screen.mats, this.shadows["stillMat"]])
      s.add(new THREE.Mesh(g, m), new THREE.Mesh(bare, m));
    return s;
  }

  /** Before the frame's first view: matrices up to date, `scene` still the last frame's picture,
   * `over` how much finer than the screen it is, `cams` the views' (ready). */
  begin(scene: THREE.Texture, w: number, h: number, over: number, cams: readonly THREE.Camera[]): void {
    const N = this.now;
    if (!N) return;
    this.casters.sync(N.world, N.cars, N.fx);
    this.shadows.update(N.cars, N.dt, MOMENT_U, this.screen.on ? cams : []);
    this.screen.begin(
      N.cars.views.map((v) => v.root),
      scene,
      w,
      h,
      over,
    );
  }

  /** The stand-ins where their originals are now: a view with a moment of its own comes or goes. */
  again(): void {
    const N = this.now;
    if (N) this.casters.sync(N.world, N.cars, N.fx);
  }

  /** Before view `i` is drawn, the culler set to it. */
  view(i: number, v: ScreenView, w: number, h: number): void {
    if (this.now) this.screen.view(i, v, w, h);
  }
}
