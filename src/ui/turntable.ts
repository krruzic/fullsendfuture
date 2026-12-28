// The menus' 3D: one small offscreen WebGL renderer that draws the car select's turntables (a car on a chrome
// pedestal with a light ring, studio-lit) and the results podium, each into its own 2D canvas in the page (render,
// then drawImage the corner of the GL canvas), so the cars sit inside the DOM panels at any size. Cars are built
// like the game's (src/view/carModels.ts: body with paint zones, livery, rims; the big-tyres cheat).
import * as THREE from "three";
import { carDef, carTuning, tyreRadius } from "../sim/cars.ts";
import { defaultTuning, type Tuning } from "../sim/tuning.ts";
import { makeBody, rimsOf, staticWheels } from "../view/carModels.ts";
import type { PlayerSetup } from "./setup.ts";

/** A display car (body + four wheels) standing with its tyres on y = 0. */
export function displayCar(s: PlayerSetup, T: Tuning): THREE.Group {
  const CT = carTuning(T, s.car);
  const c = CT.car;
  const def = carDef(s.car)!;
  const g = new THREE.Group();
  const body = makeBody(s.car, { zones: s.zones, livery: s.livery, rim: s.rim, number: s.number });
  const u = (body.material as THREE.Material).userData.u as Record<string, { value: unknown }> | undefined;
  if (u?.uRim) (u.uRim.value as THREE.Color).setRGB(0.18, 0.32, 0.6);
  g.add(body);
  const comp = T.sim.gravity / (2 * Math.PI * c.springHz) ** 2;
  const yc = c.wheelY - c.suspRest + comp;
  g.add(...staticWheels(s.car, CT, rimsOf(s.car, s.livery, s.rim), yc, s.parts?.tyres));
  const ground = yc - Math.max(tyreRadius(CT, true), tyreRadius(CT, false));
  g.position.y = -ground;
  const holder = new THREE.Group();
  holder.add(g);
  return holder;
}

function disposeCar(o: THREE.Object3D): void {
  o.traverse((x) => {
    const m = x as THREE.Mesh;
    if (!m.material) return;
    const mats = Array.isArray(m.material) ? m.material : [m.material];
    for (const mat of mats) {
      (mat as THREE.MeshPhongMaterial).map?.dispose();
      mat.dispose();
    }
  });
}

function pedestal(radius: number, accent: THREE.Color): THREE.Group {
  const g = new THREE.Group();
  const base = new THREE.Mesh(
    new THREE.CylinderGeometry(radius, radius * 1.04, 0.34, 64),
    new THREE.MeshPhongMaterial({ color: 0x0e1c44, specular: 0x6c88c8, shininess: 60 }),
  );
  base.position.y = -0.17;
  const top = new THREE.Mesh(
    new THREE.CircleGeometry(radius * 0.97, 64),
    new THREE.MeshPhongMaterial({ color: 0x18306e, specular: 0x9fc0ff, shininess: 110 }),
  );
  top.rotation.x = -Math.PI / 2;
  top.position.y = 0.002;
  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(radius * 1.0, 0.05, 8, 96),
    new THREE.MeshBasicMaterial({ color: accent }),
  );
  ring.rotation.x = Math.PI / 2;
  ring.position.y = 0.01;
  ring.userData.ring = true;
  const chrome = new THREE.Mesh(
    new THREE.TorusGeometry(radius * 1.03, 0.09, 10, 96),
    new THREE.MeshPhongMaterial({ color: 0xc8dcff, specular: 0xffffff, shininess: 140 }),
  );
  chrome.rotation.x = Math.PI / 2;
  chrome.position.y = -0.03;
  // light panels round the side (Rush's pedestal lamps)
  const lampMat = new THREE.MeshBasicMaterial({ color: accent.clone().lerp(new THREE.Color(1, 1, 1), 0.45) });
  for (let k = 0; k < 12; k++) {
    const a = (k / 12) * Math.PI * 2;
    const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.1, 0.04), lampMat);
    lamp.position.set(Math.sin(a) * radius * 1.045, -0.18, Math.cos(a) * radius * 1.045);
    lamp.rotation.y = a;
    g.add(lamp);
  }
  // a soft glow pool under the car
  const glowTex = (() => {
    const c = document.createElement("canvas");
    c.width = c.height = 128;
    const x = c.getContext("2d")!;
    const gr = x.createRadialGradient(64, 64, 0, 64, 64, 64);
    gr.addColorStop(0, "rgba(255,255,255,0.55)");
    gr.addColorStop(1, "rgba(255,255,255,0)");
    x.fillStyle = gr;
    x.fillRect(0, 0, 128, 128);
    return new THREE.CanvasTexture(c);
  })();
  const pool = new THREE.Mesh(
    new THREE.PlaneGeometry(radius * 2.2, radius * 2.2),
    new THREE.MeshBasicMaterial({
      map: glowTex,
      color: accent,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  pool.rotation.x = -Math.PI / 2;
  pool.position.y = 0.01;
  g.add(base, top, ring, chrome, pool);
  return g;
}

function studio(scene: THREE.Scene): void {
  const key = new THREE.DirectionalLight(0xfff4e6, 2.6);
  key.position.set(-5, 9, 7);
  const fill = new THREE.DirectionalLight(0x8fb4ff, 1.1);
  fill.position.set(6, 3, 4);
  const rim = new THREE.DirectionalLight(0x6fd8ff, 2.2);
  rim.position.set(2, 4, -8);
  const warm = new THREE.DirectionalLight(0xffb070, 0.9);
  warm.position.set(-7, 2, -5);
  scene.add(key, fill, rim, warm, new THREE.HemisphereLight(0x9cc0ff, 0x101830, 1.4));
}

interface Stand {
  scene: THREE.Scene;
  spin: THREE.Group;
  car: THREE.Object3D | null;
  carKey: string;
  cam: THREE.PerspectiveCamera;
  ring: THREE.MeshBasicMaterial[];
  pedestals: THREE.Group[];
}

export class Showcase {
  readonly gl: THREE.WebGLRenderer;
  private stands = new Map<string, Stand>();
  private T: Tuning = defaultTuning();
  private size = { w: 0, h: 0 };

  constructor() {
    this.gl = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "high-performance" });
    this.gl.setPixelRatio(1);
    this.gl.outputColorSpace = THREE.SRGBColorSpace;
    this.gl.setClearColor(0x000000, 0);
  }

  /** The big-tyres cheat in the previews. */
  setTyres(scale: number): void {
    if (this.T.wheels.tyreScale === scale) return;
    this.T.wheels.tyreScale = scale;
    for (const s of this.stands.values()) s.carKey = "";
  }

  private fit(w: number, h: number): void {
    if (w <= this.size.w && h <= this.size.h) return;
    this.size = { w: Math.max(w, this.size.w), h: Math.max(h, this.size.h) };
    this.gl.setSize(this.size.w, this.size.h, false);
  }

  private stand(key: string, n: number): Stand {
    let s = this.stands.get(key);
    if (s) return s;
    const scene = new THREE.Scene();
    studio(scene);
    const spin = new THREE.Group();
    scene.add(spin);
    const cam = new THREE.PerspectiveCamera(26, 1, 0.1, 200);
    const pedestals: THREE.Group[] = [];
    const ring: THREE.MeshBasicMaterial[] = [];
    for (let i = 0; i < n; i++) {
      const p = pedestal(3.1, new THREE.Color(0x2ad8ff));
      p.traverse((o) => {
        if (o.userData.ring) ring.push((o as THREE.Mesh).material as THREE.MeshBasicMaterial);
      });
      pedestals.push(p);
    }
    s = { scene, spin, car: null, carKey: "", cam, ring, pedestals };
    if (n === 1) spin.add(pedestals[0]);
    this.stands.set(key, s);
    return s;
  }

  private copy(canvas: HTMLCanvasElement, w: number, h: number): void {
    const ctx = canvas.getContext("2d")!;
    ctx.clearRect(0, 0, w, h);
    ctx.drawImage(this.gl.domElement, 0, this.size.h - h, w, h, 0, 0, w, h);
  }

  private sizeCanvas(canvas: HTMLCanvasElement): [number, number] {
    // native resolution: the canvas's size on screen (the stage is scaled) in device pixels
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

  /** One player's turntable: their car turning on the pedestal (ring in `accent`; `dim` when idle / unjoined). */
  turntable(
    canvas: HTMLCanvasElement,
    key: string,
    setup: PlayerSetup | null,
    yaw: number,
    accent: string,
    dim = 0,
  ): void {
    if (!canvas.isConnected || canvas.clientWidth < 4) return;
    const [w, h] = this.sizeCanvas(canvas);
    this.fit(w, h);
    const s = this.stand(key, 1);
    const ck = setup ? JSON.stringify(setup) : "";
    if (ck !== s.carKey) {
      if (s.car) {
        s.spin.remove(s.car);
        disposeCar(s.car);
      }
      s.car = setup ? displayCar(setup, this.T) : null;
      if (s.car) {
        // scale the car into the pedestal (big cars and big tyres stay in frame)
        const box = new THREE.Box3().setFromObject(s.car);
        const len = Math.max(box.max.z - box.min.z, box.max.x - box.min.x);
        s.car.scale.setScalar(Math.min(1.12, 5.6 / len));
        s.spin.add(s.car);
      }
      s.carKey = ck;
    }
    for (const m of s.ring) m.color.set(accent).multiplyScalar(1 - dim * 0.7);
    s.spin.rotation.y = yaw;
    const aspect = w / h;
    s.cam.aspect = aspect;
    s.cam.fov = aspect < 1.2 ? 34 : 26;
    const dist = aspect < 1.2 ? 13 : 11.5;
    s.cam.position.set(0, dist * 0.36, dist);
    s.cam.lookAt(0, 0.55, 0);
    s.cam.updateProjectionMatrix();
    this.gl.setViewport(0, 0, w, h);
    this.gl.setScissor(0, 0, w, h);
    this.gl.setScissorTest(true);
    this.gl.clear();
    this.gl.render(s.scene, s.cam);
    this.copy(canvas, w, h);
  }

  /** The results podium: up to four cars (first in the middle, higher), turning slowly. */
  podium(canvas: HTMLCanvasElement, setups: { setup: PlayerSetup; place: number; accent: string }[], t: number): void {
    if (!canvas.isConnected || canvas.clientWidth < 4) return;
    const [w, h] = this.sizeCanvas(canvas);
    this.fit(w, h);
    const s = this.stand("podium", 4);
    const ck = JSON.stringify(setups);
    if (ck !== s.carKey) {
      for (const c of [...s.spin.children]) {
        s.spin.remove(c);
        if (!s.pedestals.includes(c as THREE.Group)) disposeCar(c);
      }
      const slots = [
        [0, 1.2, 0],
        [-6.2, 0.5, 1.6],
        [6.2, 0, 1.6],
        [-13, -0.4, 3.4],
      ];
      setups.forEach((e, i) => {
        const [x, y, z] = slots[Math.min(3, e.place)];
        const ped = s.pedestals[i];
        ped.position.set(x, y, z);
        // the column under the pedestal
        if (!ped.userData.col) {
          const col = new THREE.Mesh(
            new THREE.CylinderGeometry(3.15, 3.25, 6, 48),
            new THREE.MeshPhongMaterial({ color: 0x0c1a40, specular: 0x4060a0, shininess: 40 }),
          );
          col.position.y = -3.34;
          ped.add(col);
          ped.userData.col = col;
        }
        ped.traverse((o) => {
          if (o.userData.ring) ((o as THREE.Mesh).material as THREE.MeshBasicMaterial).color.set(e.accent);
        });
        const car = displayCar(e.setup, this.T);
        const box = new THREE.Box3().setFromObject(car);
        car.scale.setScalar(Math.min(1.2, 6 / Math.max(box.max.z - box.min.z, box.max.x - box.min.x)));
        car.position.set(x, y, z);
        car.userData.place = e.place;
        s.spin.add(ped, car);
      });
      s.carKey = ck;
    }
    for (const c of s.spin.children)
      if (c.userData.place !== undefined) c.rotation.y = t * 0.5 + c.userData.place * 1.3 + 0.6;
    const aspect = w / h;
    s.cam.aspect = aspect;
    s.cam.fov = 28;
    s.cam.position.set(0, 7.5, 27);
    s.cam.lookAt(0, 0.6, 0);
    s.cam.updateProjectionMatrix();
    this.gl.setViewport(0, 0, w, h);
    this.gl.setScissor(0, 0, w, h);
    this.gl.setScissorTest(true);
    this.gl.clear();
    this.gl.render(s.scene, s.cam);
    this.copy(canvas, w, h);
  }
}
