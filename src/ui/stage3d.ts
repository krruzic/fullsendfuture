// The broadcast front end's 3D: one small offscreen WebGL renderer that draws the cars on their TV stage (the car
// select's driver introductions, the results hero) into 2D canvases in the page (render, then drawImage), so the
// cars sit inside the DOM layout at native resolution. The stage is a studio (docs/decisions.md "Car look"): the
// paint reflects a softbox / strip-light environment (src/view/carPaint.ts studioEnv, the arena's accent as a strip
// behind), a warm key, a soft cool fill, a white kicker, a fresnel rim in the accent, a spot from above; the car stands on
// a dark gloss floor (a mirrored pass under a fading floor disc) with a contact shadow and the player's colour
// pooled round it. Neutral tone mapping (Khronos PBR Neutral) keeps the paint's hue and saturation.
import * as THREE from "three";
import { carTuning } from "../sim/cars.ts";
import { defaultTuning, type Tuning } from "../sim/tuning.ts";
import { dropStudio, studioEnv } from "../view/carPaint.ts";
import { displayCar } from "./turntable.ts";
import { displayGlow, footprint } from "../view/underglow.ts";
import { bodyBox, carEpoch, carsLoaded, loadCarModels, restCarTextures } from "../view/carModels.ts";
import type { PlayerSetup } from "./setup.ts";

function disposeCar(o: THREE.Object3D): void {
  o.traverse((x) => {
    const m = x as THREE.Mesh;
    if (!m.material) return;
    for (const mat of Array.isArray(m.material) ? m.material : [m.material]) mat.dispose();
  });
}

function radial(stops: [number, string][]): THREE.Texture {
  const c = document.createElement("canvas");
  c.width = c.height = 256;
  const x = c.getContext("2d")!;
  const g = x.createRadialGradient(128, 128, 0, 128, 128, 128);
  for (const [o, col] of stops) g.addColorStop(o, col);
  x.fillStyle = g;
  x.fillRect(0, 0, 256, 256);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

let tex: { pool: THREE.Texture; floor: THREE.Texture; shadow: THREE.Texture } | null = null;
function textures() {
  return (tex ??= {
    pool: radial([
      [0, "rgba(255,255,255,0.9)"],
      [0.5, "rgba(255,255,255,0.3)"],
      [1, "rgba(255,255,255,0)"],
    ]),
    // the gloss floor over the mirrored car: a little reflection near the car, fading into the page
    floor: radial([
      [0, "rgba(9,10,14,0.8)"],
      [0.45, "rgba(9,10,14,0.88)"],
      [0.75, "rgba(9,10,14,0.62)"],
      [1, "rgba(9,10,14,0)"],
    ]),
    shadow: radial([
      [0, "rgba(0,0,0,0.95)"],
      [0.55, "rgba(0,0,0,0.6)"],
      [1, "rgba(0,0,0,0)"],
    ]),
  });
}

/** The studio look on a display car's body: the stage's environment, its own paint uniforms (not the game's). */
function studioPaint(car: THREE.Object3D, env: THREE.Texture | null): void {
  car.traverse((o) => {
    const m = (o as THREE.Mesh).material as THREE.MeshPhysicalMaterial | undefined;
    const u = m?.userData?.u as Record<string, THREE.IUniform> | undefined;
    if (!m || !u?.uMetal) return;
    m.envMap = env;
    m.envMapIntensity = 1;
    u.uEnvDiff = { value: 0.4 };
    u.uEnvLocal = { value: 0 };
    u.uPaintSat = { value: 1 };
    if (u.uGlassCap) u.uGlassCap = { value: 1.5 };
    (u.uRim.value as THREE.Color).setRGB(0, 0, 0);
    m.needsUpdate = true;
  });
}

interface Stand {
  scene: THREE.Scene;
  spin: THREE.Group;
  car: THREE.Object3D | null;
  carKey: string;
  accent: string;
  cam: THREE.PerspectiveCamera;
  glow: THREE.MeshBasicMaterial;
  shadow: THREE.Mesh;
  floor: THREE.Mesh;
  /** The accent lights behind. */
  rims: THREE.DirectionalLight[];
  lights: THREE.Light[];
}

export class CarStage {
  readonly gl: THREE.WebGLRenderer;
  private stands = new Map<string, Stand>();
  private T: Tuning = defaultTuning();
  private size = { w: 0, h: 0 };

  constructor() {
    this.gl = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "high-performance" });
    this.gl.setPixelRatio(1);
    this.gl.outputColorSpace = THREE.SRGBColorSpace;
    this.gl.toneMapping = THREE.NeutralToneMapping;
    this.gl.toneMappingExposure = 1.05;
    this.gl.autoClear = false;
    this.gl.setClearColor(0x000000, 0);
  }

  /** The big-tyres cheat on the stage. */
  setTyres(scale: number): void {
    if (this.T.wheels.tyreScale === scale) return;
    this.T.wheels.tyreScale = scale;
    for (const s of this.stands.values()) s.carKey = "";
  }

  /** Cars never drawn: three.js forgets a shader with the last material that uses it, and these keep theirs. */
  private spare: THREE.Object3D[] = [];

  /** The shaders the results will want for one of these cars, compiled behind the loading card. */
  async warm(setups: PlayerSetup[], accent: string): Promise<void> {
    const s = this.stand("hero"),
      was = this.spare;
    const cars = (this.spare = setups.filter((p) => carsLoaded([p.car])).map((p) => displayCar(p, this.T)));
    const env = studioEnv(this.gl, accent);
    for (const c of cars) {
      studioPaint(c, env);
      s.spin.add(c);
    }
    const done = this.gl.compileAsync(s.scene, s.cam);
    for (const c of cars) s.spin.remove(c);
    was.forEach(disposeCar);
    dropStudio(this.gl);
    await done;
  }

  /** Off for a battle: no cars, no studio, no car textures on this context, the smallest canvas. The next draw()
   * sets it all up again. */
  rest(): void {
    for (const s of this.stands.values()) {
      if (s.car) {
        s.spin.remove(s.car);
        disposeCar(s.car);
      }
      s.car = null;
      s.carKey = s.accent = "";
    }
    restCarTextures();
    dropStudio(this.gl);
    this.size = { w: 0, h: 0 };
    this.gl.setSize(2, 2, false);
  }

  private fit(w: number, h: number): void {
    if (w <= this.size.w && h <= this.size.h) return;
    this.size = { w: Math.max(w, this.size.w), h: Math.max(h, this.size.h) };
    this.gl.setSize(this.size.w, this.size.h, false);
  }

  private stand(key: string): Stand {
    let s = this.stands.get(key);
    if (s) return s;
    const scene = new THREE.Scene();
    const t = textures();
    // key: warm, high front-left; fill: cool and soft from the right; kicker: white from behind right (a bright
    // edge down the far flank); a spot from above on the car and the floor; the accent from behind, just under the
    // horizon, so it lights the flanks' trailing edges without glinting across every top surface of a gloss car
    const key1 = new THREE.DirectionalLight(0xfff0e0, 2.6);
    key1.position.set(-6, 9, 7);
    const fill = new THREE.DirectionalLight(0xc8d8ff, 0.55);
    fill.position.set(8, 2.5, 5);
    const kick = new THREE.DirectionalLight(0xffffff, 1.6);
    kick.position.set(7, 4, -6);
    const rimL = new THREE.DirectionalLight(0xff6a00, 1.1);
    rimL.position.set(-9, -0.4, -4);
    const rimR = new THREE.DirectionalLight(0xff6a00, 0.9);
    rimR.position.set(9, -0.4, -3);
    const spot = new THREE.SpotLight(0xfff6ea, 60, 0, 0.42, 0.7, 2);
    spot.position.set(0, 9, 1.5);
    scene.add(key1, fill, kick, rimL, rimR, spot, spot.target, new THREE.HemisphereLight(0xd8e0ff, 0x101216, 0.35));
    const spin = new THREE.Group();
    scene.add(spin);
    const floor = new THREE.Mesh(
      new THREE.CircleGeometry(5.2, 64),
      new THREE.MeshBasicMaterial({ map: t.floor, transparent: true, depthWrite: false, toneMapped: false }),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.renderOrder = 1;
    const glow = new THREE.MeshBasicMaterial({
      map: t.pool,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    });
    const g = new THREE.Mesh(new THREE.PlaneGeometry(9, 9), glow);
    g.rotation.x = -Math.PI / 2;
    g.position.y = 0.004;
    g.renderOrder = 2;
    const shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1),
      new THREE.MeshBasicMaterial({ map: t.shadow, transparent: true, depthWrite: false, toneMapped: false }),
    );
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.008;
    shadow.renderOrder = 3;
    scene.add(floor, g, shadow);
    const cam = new THREE.PerspectiveCamera(24, 1, 0.1, 200);
    s = {
      scene,
      spin,
      car: null,
      carKey: "",
      accent: "",
      cam,
      glow,
      shadow,
      floor,
      rims: [rimL, rimR],
      lights: [key1, fill, kick, spot, rimL, rimR],
    };
    this.stands.set(key, s);
    return s;
  }

  private sizeCanvas(canvas: HTMLCanvasElement): [number, number] {
    const r = canvas.getBoundingClientRect();
    const dpr = Math.min(2, devicePixelRatio || 1);
    const w = Math.max(2, Math.round(r.width * dpr));
    const h = Math.max(2, Math.round(r.height * dpr));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    return [w, h];
  }

  /**
   * One car on its stage in a canvas: `yaw` turns it, `color` is the player's pool, `accent` the arena's rim light,
   * `dim` (0..1) darkens an empty / waiting stage; `frame` = "column" (car select) or "hero" (results);
   * `team`: its underglow, with teams on.
   */
  draw(
    canvas: HTMLCanvasElement,
    key: string,
    setup: PlayerSetup | null,
    yaw: number,
    color: string,
    accent: string,
    dim = 0,
    frame: "column" | "hero" = "column",
    team?: string,
  ): void {
    if (!canvas.isConnected || canvas.clientWidth < 4) return;
    const [w, h] = this.sizeCanvas(canvas);
    this.fit(w, h);
    const s = this.stand(key);
    // (a body still on its way: an empty stage until it lands)
    if (setup && !carsLoaded([setup.car])) {
      void loadCarModels(undefined, [setup.car]);
      setup = null;
    }
    const ck = setup ? JSON.stringify(setup) + (team ?? "") + this.T.wheels.tyreScale + "/" + carEpoch() : "";
    if (ck !== s.carKey || accent !== s.accent) {
      if (s.car) {
        s.spin.remove(s.car);
        disposeCar(s.car);
      }
      s.car = setup ? displayCar(setup, this.T) : null;
      if (s.car) {
        studioPaint(s.car, studioEnv(this.gl, accent));
        const box = new THREE.Box3().setFromObject(s.car);
        const len = Math.max(box.max.z - box.min.z, box.max.x - box.min.x);
        s.car.scale.setScalar(Math.min(1.15, 5.4 / len));
        const b2 = new THREE.Box3().setFromObject(s.car);
        s.shadow.scale.set((b2.max.x - b2.min.x) * 1.6, (b2.max.z - b2.min.z) * 1.3, 1);
        if (setup && team)
          s.car.add(displayGlow(team, footprint(setup.car, carTuning(this.T, setup.car), bodyBox(setup.car))));
        s.spin.add(s.car);
      }
      s.carKey = ck;
      s.accent = accent;
    }
    (s.floor.material as THREE.MeshBasicMaterial).opacity = frame === "hero" ? 0.65 : 1;
    s.shadow.rotation.z = yaw;
    s.shadow.visible = !!s.car;
    s.glow.color.set(color).multiplyScalar((1 - dim * 0.75) * 0.32);
    for (const r of s.rims) r.color.set(accent);
    for (const l of s.lights) l.userData.k ??= l.intensity;
    for (const l of s.lights) l.intensity = (l.userData.k as number) * (1 - dim * 0.6);
    s.spin.rotation.y = yaw;
    const aspect = w / h;
    s.cam.aspect = aspect;
    if (frame === "hero") {
      s.cam.fov = 22;
      s.cam.position.set(0, 3.0, 12.5);
      s.cam.lookAt(0, 0.9, 0);
    } else {
      s.cam.fov = 20;
      const d = aspect > 1.5 ? 12.5 : 15;
      s.cam.position.set(0, d * 0.3, d);
      s.cam.lookAt(0, 0.8, 0);
    }
    s.cam.updateProjectionMatrix();
    const gl = this.gl;
    gl.setViewport(0, 0, w, h);
    gl.setScissor(0, 0, w, h);
    gl.setScissorTest(true);
    gl.clear();
    // the reflection: the whole stage mirrored under the floor (lights too), then the floor fades it
    if (s.car) {
      s.floor.visible = s.shadow.visible = false;
      s.glow.visible = false;
      s.scene.scale.y = -1;
      gl.render(s.scene, s.cam);
      s.scene.scale.y = 1;
      s.floor.visible = s.shadow.visible = true;
      s.glow.visible = true;
      gl.clearDepth();
    }
    gl.render(s.scene, s.cam);
    const ctx = canvas.getContext("2d")!;
    ctx.clearRect(0, 0, w, h);
    ctx.drawImage(gl.domElement, 0, this.size.h - h, w, h, 0, 0, w, h);
  }
}
