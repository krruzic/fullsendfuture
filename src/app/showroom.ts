// Showroom (showroom.html): every car on a turntable in a grid of viewports, for reviewing models, paint, liveries,
// rims and the big-tyres cheat (and later the car select). URL: ?scheme=0..2 (paint schemes) &livery=flames|none
// &tyres=1.5 &yaw=deg (fixed angle; default turning) &only=vortex,stomper &cols=5
// &wings=0..1 (glide wings out) &studio (the menus' reflections) &lit (every lamp of a special on) &floor=202e50 &floorr=3.4 (a flat floor of that colour and radius) &tyre=stock|allterrain|offroad|slicks|proslicks|all (tyre parts) &view=close|front34|side|rear|top|tyre|rearlow (fixed review cameras) &paint=teal-black-gunmetal &models=models/cars2/ (another body folder). window.showroom.ready resolves
// when the models are loaded.
import * as THREE from "three";
import { CAR_IDS, carDef, carTuning, tyreRadius } from "../sim/cars.ts";
import { defaultTuning } from "../sim/tuning.ts";
import { RENDER } from "../view/renderer.ts";
import {
  LIVERIES,
  PALETTE,
  RIMS,
  RIM_DESIGNS,
  bodyBox,
  loadCarModels,
  leafOn,
  makeBody,
  rimsOf,
  staticWheels,
  zonesOf,
} from "../view/carModels.ts";
import { loadSpecial, skinOf, type SpecialLights } from "../view/specials.ts";
import { liveryFont } from "../view/liveries.ts";
import { studioEnv } from "../view/carPaint.ts";
import { makeWings, poseWings } from "../view/carWings.ts";
import { TYRE_KINDS } from "../view/tyres.ts";

const P = new URLSearchParams(location.search);
const SCHEMES: [string, string, string][][] = [
  [
    ["red", "white", "gunmetal"],
    ["blue", "yellow", "black"],
    ["yellow", "black", "gunmetal"],
  ],
  [
    ["green", "black", "silver"],
    ["purple", "cyan", "black"],
    ["orange", "navy", "gunmetal"],
  ],
  [
    ["white", "red", "black"],
    ["magenta", "white", "gunmetal"],
    ["teal", "orange", "black"],
  ],
];
const T = defaultTuning();
if (P.has("tyres")) T.wheels.tyreScale = Number(P.get("tyres"));
const ids =
  P.get("only")
    ?.split(",")
    .filter((i) => CAR_IDS.includes(i)) ?? CAR_IDS;
const cols = Number(P.get("cols") ?? Math.min(5, ids.length));
const rows = Math.ceil(ids.length / cols);
const scheme = SCHEMES[Number(P.get("scheme") ?? 0) % SCHEMES.length];
/** Fixed review cameras (&view=, use with &yaw=0): position, look-at (above the ground), fov. */
const VIEWS: Record<string, number[]> = {
  close: [2.2, 1.2, 4.6, 0, 0.55, 1.4, 34],
  front34: [4.6, 2.0, 6.0, 0, 0.6, 0, 34],
  side: [8.5, 0.9, 0, 0, 0.6, 0, 34],
  rear34: [4.4, 2.0, -6.2, 0, 0.6, 0, 34],
  sideR: [-8.5, 0.9, 0, 0, 0.6, 0, 34],
  rear: [-4.2, 2.2, -6.2, 0, 0.6, 0, 34],
  top: [0, 9.5, 0.01, 0, 0, 0, 34],
  tyre: [2.6, 0.75, 2.9, 0.85, 0.32, 1.4, 30],
  rearlow: [-2.9, 0.55, -4.6, 0.1, 0.65, -0.6, 34],
};

const gl = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: P.has("api") });
gl.setPixelRatio(1);
gl.setSize(innerWidth, innerHeight);
gl.setScissorTest(true);
gl.outputColorSpace = THREE.SRGBColorSpace;
document.body.appendChild(gl.domElement);
const label = document.createElement("div");
label.style.cssText = "position:fixed;inset:0;pointer-events:none;font:bold 15px sans-serif;color:#cfe";
document.body.appendChild(label);

interface Stand {
  scene: THREE.Scene;
  car: THREE.Group;
  cam: THREE.PerspectiveCamera;
}

async function main(): Promise<void> {
  await Promise.all([loadCarModels(P.get("models") ?? undefined), liveryFont()]);
  const stand = (
    id: string,
    i: number,
    o: { livery?: string; view?: string; paint?: string; bg?: string } = {},
  ): Stand => {
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(o.bg ?? 0x10182a);
    if (P.has("studio")) scene.environment = studioEnv(gl, "#ff7a2a");
    const sun = new THREE.DirectionalLight(RENDER.sunColor, RENDER.sunIntensity);
    sun.position.set(-4, 8, 6);
    scene.add(sun, new THREE.HemisphereLight(RENDER.ambientSky, RENDER.ambientGround, RENDER.ambientIntensity));
    const CT = carTuning(T, id);
    const c = CT.car;
    const def = carDef(id)!;
    const z = ((o.paint ?? P.get("paint"))?.split("-") as [string, string, string] | undefined) ?? scheme[i % 3];
    const livery = o.livery ?? P.get("livery") ?? LIVERIES[i % LIVERIES.length];
    const rim = P.get("rim") ?? (P.has("rims") ? RIMS[i % RIMS.length] : `${RIM_DESIGNS[def.rim]}-chrome`);
    const car = new THREE.Group();
    car.add(makeBody(id, { zones: z, livery: livery === "none" ? null : livery, rim }));
    const comp = T.sim.gravity / (2 * Math.PI * c.springHz) ** 2;
    const yc = c.wheelY - c.suspRest + comp;
    car.add(
      ...staticWheels(
        id,
        CT,
        rimsOf(id, livery, rim),
        yc,
        P.get("tyre") === "all" ? TYRE_KINDS[i % TYRE_KINDS.length] : (P.get("tyre") ?? "stock"),
      ),
    );
    if (P.has("wings")) {
      const wings = makeWings(
        zonesOf(id, { zones: z, livery, rim }).map((n) => new THREE.Color(PALETTE[n] ?? n)),
        undefined,
        leafOn(id, livery),
      );
      poseWings(id, wings, Number(P.get("wings")));
      car.add(...wings);
    }
    const ground = yc - Math.max(tyreRadius(CT, true), tyreRadius(CT, false));
    const disc = new THREE.Mesh(
      new THREE.CircleGeometry(3.4, 48),
      new THREE.MeshLambertMaterial({ color: o.bg ?? 0x24324e }),
    );
    disc.rotation.x = -Math.PI / 2;
    disc.position.y = ground - 0.01;
    if (P.has("floor")) {
      // a flat colour, as the overview sheets have it: the round horizon, and on toward the camera out of the picture
      const r = Number(P.get("floorr") ?? 3.4);
      const flat = new THREE.MeshBasicMaterial({ color: `#${P.get("floor")}` });
      disc.material = flat as never;
      disc.scale.setScalar(r / 3.4);
      const [x, , z] = VIEWS[o.view ?? ""] ?? (o.view ?? "0:0:1").split(":").map(Number);
      const near = new THREE.Mesh(new THREE.PlaneGeometry(r * 2, r * 3).translate(0, -r * 1.5, 0), flat);
      near.rotation.set(-Math.PI / 2, 0, Math.atan2(x, z));
      near.position.y = disc.position.y;
      scene.add(near);
    }
    scene.add(car, disc);
    const cam = new THREE.PerspectiveCamera(30, 1, 0.1, 100);
    // (or a camera of its own: x:y:z:lookx:looky:lookz:fov in the car's frame)
    const at = o.view ?? P.get("view") ?? "";
    const own = at.includes(":") ? at.split(":").map(Number) : null;
    if (own) ((own[1] -= ground), (own[4] -= ground));
    const view = own ?? VIEWS[at];
    if (view) {
      const [px, py, pz, lx, ly, lz, fov] = view;
      cam.fov = fov;
      cam.position.set(px, ground + py, pz);
      cam.lookAt(lx, ground + ly, lz);
    } else {
      cam.position.set(0, ground + 3.2, 10.5);
      cam.lookAt(0, ground + 0.75, 0);
    }
    return { scene, car, cam };
  };
  const stands = P.has("api") ? [] : ids.map((id, i) => stand(id, i));
  one = async (id, livery, view, paint, bg) => {
    const skin = skinOf(id, livery);
    if (skin) await loadSpecial(skin);
    const s = stand(id, 0, { livery, view, paint, bg });
    const body = s.car.children[0];
    const lights = body.userData.lights as SpecialLights | undefined;
    if (P.has("lit") && lights) {
      // (a still: both sides of a flasher at once)
      body.userData.stepped = true;
      lights.update(0.1, 1.1);
      lights.k.set(1, 1, lights.k.z);
    }
    gl.setViewport(0, 0, gl.domElement.width, gl.domElement.height);
    gl.setScissor(0, 0, gl.domElement.width, gl.domElement.height);
    s.cam.aspect = gl.domElement.width / gl.domElement.height;
    s.cam.updateProjectionMatrix();
    gl.render(s.scene, s.cam);
  };
  ortho = (id, view, dbg, pxm) => {
    const s = stand(id, 0, { livery: "none", paint: "white-white-gunmetal", bg: "#5a6470" });
    const body = s.car.children[0] as THREE.Mesh;
    s.car.children.slice(1).forEach((o) => (o.visible = false));
    body.children.forEach((o) => (o.visible = false));
    s.scene.children.forEach((o) => (o as THREE.Mesh).geometry?.type === "CircleGeometry" && (o.visible = false));
    (body.material as THREE.Material).userData.u.uDbg.value = dbg;
    const { min, max } = bodyBox(id);
    const flat = view === "top";
    const w = view === "front" || view === "rear" ? max.x - min.x : max.z - min.z;
    const h = flat ? max.x - min.x : max.y - min.y;
    const cam = new THREE.OrthographicCamera(-w / 2, w / 2, h / 2, -h / 2, 0.1, 40);
    const c = new THREE.Vector3().addVectors(min, max).multiplyScalar(0.5);
    const dir = { left: [1, 0, 0], right: [-1, 0, 0], top: [0, 1, 0], front: [0, 0, 1], rear: [0, 0, -1] }[view]!;
    cam.position.copy(c).addScaledVector(new THREE.Vector3(...dir), 12);
    if (flat) cam.up.set(1, 0, 0);
    cam.lookAt(c);
    gl.setSize(Math.round(w * pxm), Math.round(h * pxm));
    gl.setViewport(0, 0, gl.domElement.width, gl.domElement.height);
    gl.setScissor(0, 0, gl.domElement.width, gl.domElement.height);
    gl.render(s.scene, cam);
    return [min.toArray(), max.toArray()];
  };
  if (P.has("api")) return;
  label.innerHTML = ids
    .map((id, i) => {
      const x = ((i % cols) / cols) * 100,
        y = (Math.floor(i / cols) / rows) * 100;
      return `<div style="position:absolute;left:calc(${x}% + 8px);top:calc(${y}% + 6px)">${carDef(id)!.name}</div>`;
    })
    .join("");
  const t0 = performance.now();
  const frame = () => {
    const W = gl.domElement.width,
      H = gl.domElement.height;
    const cw = W / cols,
      ch = H / rows;
    const yaw = P.has("yaw") ? (Number(P.get("yaw")) * Math.PI) / 180 : (performance.now() - t0) / 2000;
    stands.forEach((s, i) => {
      const x = (i % cols) * cw,
        y = H - (Math.floor(i / cols) + 1) * ch;
      gl.setViewport(x, y, cw, ch);
      gl.setScissor(x, y, cw, ch);
      s.cam.aspect = cw / ch;
      s.cam.updateProjectionMatrix();
      s.car.rotation.y = yaw;
      gl.render(s.scene, s.cam);
    });
    requestAnimationFrame(frame);
  };
  frame();
}

/** One car, livery and fixed view drawn once into the canvas (tools/liveryshots.ts: hundreds of shots from one page). */
/** A body alone, square on (left, right, top, front, rear), px per metre; dbg 1: the paint zones as code colours. */
let ortho: ((id: string, view: string, dbg: number, pxm: number) => number[][]) | null = null;
let one: ((id: string, livery: string, view: string, paint: string, bg?: string) => Promise<void>) | null = null;
(window as unknown as { showroom: unknown }).showroom = {
  ready: main(),
  ortho: (...a: [string, string, number, number]) => ortho?.(...a),
  one: (...a: [string, string, string, string, string?]) => one?.(...a),
};
