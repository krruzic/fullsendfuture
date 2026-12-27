// Armoury (armoury.html): roof weapons on cars in a grid (rows = cars, columns = weapons) for reviewing the weapon
// models, their mounts (data/cars.json `mount`) and animations, or the pickup models (?pickups). URL: ?cars=vortex,
// stomper &weapons=pea,gatling &yaw=deg (default turning) &elev=m (camera height) &dist=m &fire (fire every 0.4 s)
// &zones=red &cols=7 &look=m (camera target height); ?pickups&only=gatling&transparent renders one icon on a clear background (weaponshots icons). window.armoury.ready resolves when the models are loaded; window.armoury.t sets the clock (shots).
import * as THREE from "three";
import { CAR_IDS, carDef, carTuning, tyreRadius } from "../sim/cars.ts";
import { defaultTuning } from "../sim/tuning.ts";
import type { Car } from "../sim/world.ts";
import { RENDER } from "../view/renderer.ts";
import { PALETTE, RIM_DESIGNS, loadCarModels, makeBody, staticWheels } from "../view/carModels.ts";
import { loadWeaponModels, pickupModel, RoofWeapon } from "../view/weapons.ts";

const P = new URLSearchParams(location.search);
const T = defaultTuning();
const WEAPONS = ["pea", "ram", "gatling", "grenade", "missile", "sonic", "mine", "plasma", "rocket"];
const AMMO: Record<string, number> = {
  missile: T.weapons.missile.ammo,
  mine: 3,
  ram: 5,
  pea: -1,
  rocket: T.weapons.rocket.ammo,
};
const cars = P.get("cars")?.split(",") ?? CAR_IDS;
const weapons = P.get("weapons")?.split(",") ?? WEAPONS;
const pickups = P.has("pickups");
const only = P.get("only")?.split(",");
const cells = pickups
  ? [...WEAPONS.slice(1), "repair", "shield", "invis"]
      .filter((w) => !only || only.includes(w))
      .map((w) => ({ car: "", w }))
  : cars.flatMap((car) => weapons.map((w) => ({ car, w })));
const cols = Number(P.get("cols") ?? (pickups ? Math.min(4, cells.length) : weapons.length));
const clear = P.has("transparent");
const rows = Math.ceil(cells.length / cols);
const COLORS = ["red", "blue", "yellow", "green"];

const gl = new THREE.WebGLRenderer({ antialias: true, alpha: clear, preserveDrawingBuffer: clear });
gl.setPixelRatio(1);
gl.setSize(innerWidth, innerHeight);
gl.setScissorTest(true);
gl.outputColorSpace = THREE.SRGBColorSpace;
document.body.appendChild(gl.domElement);
const label = document.createElement("div");
label.style.cssText = "position:fixed;inset:0;pointer-events:none;font:bold 13px sans-serif;color:#cfe";
document.body.appendChild(label);

interface Stand {
  scene: THREE.Scene;
  spin: THREE.Group;
  cam: THREE.PerspectiveCamera;
  weapon: RoofWeapon | null;
  car: { weapon: string; ammo: number; nextFire: number };
}

let clock = 0;
const bodies = new Map<string, THREE.Mesh>();

/** The highest point of a car's body under a disc (car frame; tools/mountfit.ts seats the roof weapons with it). */
function roof(id: string, x: number, z: number, r: number): { top: number; low: number; hits: number } | null {
  const body = bodies.get(id);
  if (!body) return null;
  body.updateWorldMatrix(true, false);
  const ray = new THREE.Raycaster();
  let top = -1e9,
    low = 1e9,
    hits = 0;
  for (let i = 0; i <= 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    for (const k of i === 16 ? [0] : [0.5, 1]) {
      ray.set(new THREE.Vector3(x + Math.cos(a) * r * k, 5, z + Math.sin(a) * r * k), new THREE.Vector3(0, -1, 0));
      const h = ray.intersectObject(body, false)[0];
      if (!h) continue;
      hits++;
      top = Math.max(top, h.point.y);
      low = Math.min(low, h.point.y);
    }
  }
  return hits ? { top, low, hits } : null;
}

/** How far back a car's body reaches at points of its tail, seen from behind (x, y in the car frame; null where there
 * is none), and the ground under it (tools/mountfit.ts hangs the mine dropper with it). */
function rear(id: string, at: [number, number][]): { z: (number | null)[]; ground: number } | null {
  const body = bodies.get(id);
  if (!body) return null;
  body.updateWorldMatrix(true, false);
  const inv = body.matrixWorld.clone();
  const ray = new THREE.Raycaster();
  const z = at.map(([x, y]) => {
    ray.set(new THREE.Vector3(x, y, -6).applyMatrix4(inv), new THREE.Vector3(0, 0, 1).transformDirection(inv));
    const h = ray.intersectObject(body, false)[0];
    return h ? Math.round((h.distance - 6) * 1000) / 1000 : null;
  });
  return { z, ground: grounds.get(id)! };
}
const grounds = new Map<string, number>();
async function main(): Promise<void> {
  await Promise.all([loadCarModels(), loadWeaponModels()]);
  const stands: Stand[] = cells.map(({ car: id, w }, i) => {
    const scene = new THREE.Scene();
    scene.background = clear ? null : new THREE.Color(0x10182a);
    const sun = new THREE.DirectionalLight(RENDER.sunColor, RENDER.sunIntensity);
    sun.position.set(-4, 8, 6);
    scene.add(sun, new THREE.HemisphereLight(RENDER.ambientSky, RENDER.ambientGround, RENDER.ambientIntensity));
    const spin = new THREE.Group();
    const cam = new THREE.PerspectiveCamera(30, 1, 0.1, 100);
    scene.add(spin);
    const fake = { weapon: w, ammo: AMMO[w] ?? 20, nextFire: 0 };
    if (!id) {
      const m = pickupModel(w, 1.7);
      if (m) spin.add(m);
      cam.position.set(0, clear ? 0.8 : 1.2, clear ? 4.8 : 7);
      cam.lookAt(0, 0, 0);
      return { scene, spin, cam, weapon: null, car: fake };
    }
    const CT = carTuning(T, id);
    const c = CT.car;
    const def = carDef(id)!;
    const zone = P.get("zones") ?? COLORS[Math.floor(i / cols) % 4];
    const rim = `${RIM_DESIGNS[def.rim]}-chrome`;
    const body = makeBody(id, { zones: [zone, "white", "gunmetal"], livery: null, rim });
    spin.add(body);
    bodies.set(id, body);
    const comp = T.sim.gravity / (2 * Math.PI * c.springHz) ** 2;
    const yc = c.wheelY - c.suspRest + comp;
    spin.add(...staticWheels(id, CT, rim, yc));
    const weapon = new RoofWeapon(
      id,
      new THREE.Color(PALETTE[zone]),
      new THREE.Color(PALETTE[zone]),
      (body.material as THREE.Material).userData.u,
    );
    spin.add(weapon.root);
    weapon.seat(body);
    const ground = yc - Math.max(tyreRadius(CT, true), tyreRadius(CT, false));
    grounds.set(id, ground);
    const disc = new THREE.Mesh(new THREE.CircleGeometry(3.4, 48), new THREE.MeshLambertMaterial({ color: 0x24324e }));
    disc.rotation.x = -Math.PI / 2;
    disc.position.y = ground - 0.01;
    scene.add(disc);
    const elev = Number(P.get("elev") ?? 3.4),
      dist = Number(P.get("dist") ?? 10.5);
    cam.position.set(0, ground + elev, dist);
    cam.lookAt(0, ground + Number(P.get("look") ?? 0.9), 0);
    return { scene, spin, cam, weapon, car: fake };
  });
  if (clear) document.body.style.background = document.documentElement.style.background = "transparent";
  label.innerHTML = clear
    ? ""
    : cells
        .map(({ car, w }, i) => {
          const x = ((i % cols) / cols) * 100,
            y = (Math.floor(i / cols) / rows) * 100;
          const name = car ? `${carDef(car)!.name} · ${w}` : w;
          return `<div style="position:absolute;left:calc(${x}% + 6px);top:calc(${y}% + 4px)">${name}</div>`;
        })
        .join("");
  let last = performance.now();
  const frame = () => {
    const now = performance.now();
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (!P.has("still")) clock += dt;
    const W = gl.domElement.width,
      H = gl.domElement.height;
    const cw = W / cols,
      ch = H / rows;
    const yaw = P.has("yaw") ? (Number(P.get("yaw")) * Math.PI) / 180 : clock / 2;
    stands.forEach((s, i) => {
      const x = (i % cols) * cw,
        y = H - (Math.floor(i / cols) + 1) * ch;
      gl.setViewport(x, y, cw, ch);
      gl.setScissor(x, y, cw, ch);
      s.cam.aspect = cw / ch;
      s.cam.updateProjectionMatrix();
      s.spin.rotation.y = yaw;
      if (s.weapon) {
        if (P.has("fire") && clock >= s.car.nextFire) {
          // the RPG at its real refire, so its fresh round slides back in on the tube (RoofWeapon, rpgLoad)
          s.car.nextFire = clock + (s.car.weapon === "rocket" ? T.weapons.rocket.refire : 0.4);
          if (s.car.ammo > 0) s.car.ammo = s.car.ammo - 1 || (AMMO[s.car.weapon] ?? 20);
        }
        s.weapon.update(s.car as unknown as Car, clock, dt);
      }
      gl.render(s.scene, s.cam);
    });
    requestAnimationFrame(frame);
  };
  frame();
}

(
  window as unknown as {
    armoury: { ready: Promise<void>; t: (t: number) => void; roof: typeof roof; rear: typeof rear };
  }
).armoury = {
  ready: main(),
  t: (t: number) => (clock = t),
  roof,
  rear,
};
