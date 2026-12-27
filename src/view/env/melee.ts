// Melee's surroundings: the hangar's superstructure (src/view/env/hangar.ts: trusses, roof and skylights, catwalks,
// ducts, high-bay fixtures with light cones, clad walls with a clerestory, workshop bays, the flight-ops room, the
// sliding doors) and the night airfield outside it: the apron in front of the doors with painted lead-in lines, stand
// boxes and hold bars, parked jets (the arena's own jet model) with tugs, a fuel bowser, stairs and baggage carts with
// amber beacons, a jet taxiing past with its nav lights and strobes, the runway with edge / centre / approach lights,
// blue-lit taxiways, the terminal with lit glazing and jet bridges, the tower with its lit cab and rotating beacon,
// flood masts with light cones, more hangars, the airport's lights, a far ridge, a moonlit sky.
import * as THREE from "three";
import { loadImage } from "../images.ts";
import { JET } from "../../sim/arenas/models/jet.ts";
import { meshArrays, type MeshModel } from "../../sim/arena.ts";
import type { EnvCtx, Surround } from "../surround.ts";
import {
  airUniforms,
  Builder,
  cones,
  envGroup,
  envMaterial,
  glazing,
  labels,
  lin,
  mul,
  rings,
  rng,
  sparks,
  Win,
  type Air,
  type Bake,
  type Lamp,
  type Spark,
  type V3,
  Steel,
} from "./kit.ts";
import { as } from "./envTex.ts";
import { buildHangar, hangarBake, HG } from "./hangar.ts";

const RWY = -340;
const TAXI = RWY + 75;
/** Parked jets: x, z, yaw (rad, nose direction), scale. */
const PARKED: [number, number, number, number][] = [
  [178, 0, -Math.PI / 2, 1.15],
  [170, -110, -Math.PI / 2, 1.0],
  [170, 110, -Math.PI / 2, 1.0],
  [-200, 160, Math.PI * 0.85, 1.3],
];

export function melee(c: EnvCtx): Surround {
  const root = envGroup();
  c.air.haze = lin("#0e1a22");
  c.air.density *= 0.5;
  const R = rng(2);
  const moonDir: V3 = [-0.5, 0.55, 0.88];
  const lamps: Lamp[] = [];
  const lights: Spark[] = [];
  const flood = lin("#d8e8ff");
  const masts: V3[] = [
    [150, 34, -60],
    [150, 34, 60],
    [240, 34, 0],
    [205, 44, 6],
    [-180, 34, 150],
    [0, 34, 170],
    [-200, 34, -150],
    [200, 34, -170],
  ];
  for (const p of masts) lamps.push({ p, col: mul(flood, 7), r: 22, down: true });
  // wall packs round the hangar's outside (sodium, at 11 m): pools along the foot of its walls, so the building
  // stands on lit ground in the arena-select orbit instead of in a black void
  const packs: [V3, V3][] = [];
  for (let x = -90; x <= 90; x += 30)
    for (const s of [-1, 1])
      packs.push([
        [x, 11, s * (HG.Z + 1.4)],
        [0, 0, s],
      ]);
  for (const z of [-55, -27.5, 0, 27.5, 55])
    packs.push([
      [-HG.X - 1.4, 11, z],
      [-1, 0, 0],
    ]);
  for (const z of [-60, -40, 40, 60])
    packs.push([
      [HG.X + 5.2, 11, z],
      [1, 0, 0],
    ]);
  const sodium = lin("#ffd9a6");
  for (const [p] of packs) lamps.push({ p, col: mul(sodium, 3.2), r: 8, down: true });
  const outside: Bake = {
    sky: mul(lin("#8aa2b4"), 0.85),
    ground: mul(lin("#6a7a80"), 0.5),
    key: { dir: moonDir, col: mul(lin("#c4d6ec"), 0.8) },
    lamps,
    fill: mul(lin("#70a0a8"), 0.02),
  };
  const b = new Builder(outside);

  // ---- inside: the hangar, baked with its fixtures and the lit floor's bounce
  const inner: Bake = hangarBake();
  b.bake = inner;
  const H = buildHangar(b, c.lite, outside);
  b.bake = outside;
  for (const [p, n] of packs) {
    b.box(p[0] - n[0] * 0.9, p[1], p[2] - n[2] * 0.9, 0.9, 0.3, 0.9, 0, lin("#2a2e30"));
    b.box(p[0] - n[0] * 0.9, p[1] - 0.04, p[2] - n[2] * 0.9, 0.7, 0.04, 0.7, 0, [3.2, 2.0, 0.8], {
      emit: true,
      faces: "xXzZy",
    });
  }

  // ---- the airfield ground: fine cells on the apron (markings), coarse beyond
  const apron = as("apron", lin("#a4a8a6")),
    grass = as("grass", lin("#33452e")),
    tarmac = as("asphalt", lin("#3c3e40")),
    paintY = as("asphalt", mul(lin("#e8b828"), 1.8)),
    paintW = as("asphalt", lin("#d8d8d0")),
    paintR = as("asphalt", lin("#b02a20"));
  const onApron = (x: number, z: number) => Math.abs(x) < 300 && Math.abs(z) < 220;
  const inShell = (x: number, z: number) => Math.abs(x) < HG.X + 1 && Math.abs(z) < HG.Z + 1;
  b.terrain(
    -304,
    -224,
    304,
    224,
    c.lite ? 8 : 4,
    () => 0,
    (x, z) => mul(apron, 0.85 + 0.25 * Math.abs(Math.sin(x * 0.11) * Math.sin(z * 0.09))),
    (x, z) => !inShell(x, z),
  );
  // the markings, painted on it as lines of their own width (they were whole cells of the ground: orange smears):
  // lead-in lines from the door and to each stand, stand boxes, a red hold bar, the apron's edge line
  const stripe = (x0: number, z0: number, x1: number, z1: number, col: V3) =>
    b.quad([x0, 0.03, z0], [x1, 0.03, z0], [x1, 0.03, z1], [x0, 0.03, z1], col, [0, 1, 0], { sub: 8 });
  stripe(HG.X + 1.5, -0.45, 268, 0.45, paintY);
  for (const [px, pz] of PARKED.slice(0, 3)) {
    stripe(HG.X + 8, pz - 0.4, px + 30, pz + 0.4, paintY);
    for (const s of [-1, 1]) {
      stripe(px + s * 24 - 0.2, pz - 22, px + s * 24 + 0.2, pz + 22, paintW);
      stripe(px - 24, pz + s * 22 - 0.2, px + 24, pz + s * 22 + 0.2, paintW);
    }
  }
  stripe(267.4, -200, 268.6, 200, paintR);
  for (const s of [-1, 1]) stripe(-295, s * 215 - 0.3, 295, s * 215 + 0.3, paintY);
  b.terrain(
    -760,
    -760,
    760,
    760,
    16,
    () => -0.02,
    (x, z) => {
      if (Math.abs(z - RWY) < 24) return Math.abs(z - RWY) < 0.8 && Math.abs(x % 40) < 20 ? paintW : tarmac;
      if (Math.abs(x - 300) < 12 || Math.abs(z - TAXI) < 12) return tarmac;
      return mul(grass, 0.8 + 0.4 * Math.abs(Math.sin(x * 0.02 + z * 0.013)));
    },
    (x, z) => !onApron(x, z),
  );
  // runway (edge, centreline), taxiway (blue edges, green centre), approach strobes
  for (let x = -740; x <= 740; x += 30)
    for (const s of [-1, 1]) lights.push({ p0: [x, 0.5, RWY + s * 24], col: mul(lin("#fff4e0"), 2.2), size: 0.5 });
  for (let x = -740; x <= 740; x += 15) lights.push({ p0: [x, 0.3, RWY], col: mul(lin("#ffffff"), 1.4), size: 0.35 });
  for (let x = -740; x <= 740; x += 25)
    for (const s of [-1, 1]) lights.push({ p0: [x, 0.4, TAXI + s * 12], col: mul(lin("#3a7aff"), 2.5), size: 0.45 });
  for (let x = -740; x <= 740; x += 15) lights.push({ p0: [x, 0.3, TAXI], col: mul(lin("#30ff60"), 1.5), size: 0.35 });
  for (let z = TAXI; z <= 300; z += 22)
    for (const s of [-1, 1]) lights.push({ p0: [300 + s * 12, 0.4, z], col: mul(lin("#3a7aff"), 2.5), size: 0.45 });
  for (let k = 0; k < 10; k++)
    lights.push({
      p0: [-760 - k * 30, 1, RWY],
      col: mul(lin("#ffffff"), 6),
      size: 1.2,
      blink: 1,
      duty: 0.08,
      phase: -k * 0.06,
    });
  // the control tower north-east: shaft, lit cab with mullions, roof, beacon
  const T = { x: 330, z: 250 };
  // (floods round its foot, a wash under the cab: it stood black against the hills)
  for (const [dx, dz] of [
    [-22, -14],
    [16, -22],
    [-14, 22],
  ])
    lamps.push({ p: [T.x + dx, 3, T.z + dz], col: mul(flood, 9), r: 20 });
  for (const [dx, dz] of [
    [-16, -10],
    [10, -16],
  ])
    lamps.push({ p: [T.x + dx, 50, T.z + dz], col: mul(flood, 3), r: 10 });
  b.lathe(
    T.x,
    T.z,
    [
      [7, 0],
      [5, 58],
      [9, 60],
    ],
    12,
    lin("#8a8a84"),
  );
  b.lathe(
    T.x,
    T.z,
    [
      [9, 60],
      [10, 66],
    ],
    12,
    mul(lin("#7ad8a0"), 0.7),
    { emit: true },
  );
  for (let k = 0; k < 12; k++) {
    const a = (k / 12) * Math.PI * 2;
    b.bar(
      [T.x + Math.cos(a) * 9.1, 60, T.z + Math.sin(a) * 9.1],
      [T.x + Math.cos(a) * 10.1, 66, T.z + Math.sin(a) * 10.1],
      0.12,
      lin("#2a3032"),
      true,
    );
  }
  b.lathe(
    T.x,
    T.z,
    [
      [10.5, 66],
      [0.1, 68],
    ],
    12,
    lin("#3a3e40"),
  );
  lights.push({ p0: [T.x, 70, T.z], col: [0.3, 3, 0.6], size: 1.8, blink: 0.6, duty: 0.25 });
  lights.push({ p0: [T.x, 70, T.z], col: [3, 3, 3], size: 1.8, blink: 0.6, duty: 0.25, phase: 0.5 });
  // the terminal north: a long glazed hall, a roof lip, jet bridges reaching to the stands
  b.box(140, 0, 300, 260, 16, 40, 0, lin("#a8b0b8"), { fac: [Win.Glass, 81], top: lin("#8a9298") });
  b.box(140, 16, 300, 266, 1.2, 46, 0, lin("#9aa0a6"));
  b.box(140, 0, 278, 260, 4.5, 2, 0, lin("#5a6068"), { fac: [Win.Shops, 82], faces: "z" });
  for (const x of [40, 110, 180, 250]) {
    b.box(x, 4, 266, 4, 3.5, 24, 0, lin("#8a9096"));
    b.box(x, 0, 255, 1.2, 4, 1.2, 0, lin("#4a4e52"));
  }
  // other hangars along the apron edge, their doors lit
  for (const [x, z, w] of [
    [-300, 30, 90],
    [-300, 150, 70],
    [-40, -250, 80],
  ] as const) {
    const facing = z < -200 ? "Z" : "X";
    b.box(x, 0, z, facing === "Z" ? w : 60, 26, facing === "Z" ? 50 : w, 0, lin("#6a7476"), { top: lin("#3a4244") });
    // the doors: ribbed leaves, one slid open on the lit bay, a strip of wired glass over them
    const bay = mul(lin("#c8e8ff"), 0.8);
    const leaves = 5;
    for (let k = 0; k < leaves; k++) {
      const lw = (w * 0.8) / leaves,
        o = (k - (leaves - 1) / 2) * lw;
      const open = k === 1;
      const col = open ? bay : lin("#aab4b8");
      const h = open ? 15 : 16.5;
      if (facing === "X")
        b.box(x + 30.1 + (k % 2) * 0.5, 0, z + o, 0.3, h, lw - 0.3, 0, col, {
          emit: open,
          faces: "X",
          ...(open ? {} : { fac: [Steel.Door, 70 + k] as [number, number] }),
        });
      else
        b.box(x + o, 0, z + 25.1 + (k % 2) * 0.5, lw - 0.3, h, 0.3, 0, col, {
          emit: open,
          faces: "Z",
          ...(open ? {} : { fac: [Steel.Door, 70 + k] as [number, number] }),
        });
      if (facing === "X") b.box(x + 30.1, 17.4, z + o, 0.2, 2, lw - 0.8, 0, mul(bay, 0.7), { emit: true, faces: "X" });
      else b.box(x + o, 17.4, z + 25.1, lw - 0.8, 2, 0.2, 0, mul(bay, 0.7), { emit: true, faces: "Z" });
    }
  }
  // service vehicles round the stands: tugs, a fuel bowser, a stairs truck, baggage carts, amber beacons
  const vehicle = (x: number, z: number, yaw: number, kind: "tug" | "fuel" | "stairs" | "carts") => {
    const cy = Math.cos(yaw),
      sy = Math.sin(yaw);
    const at = (u: number, v: number): [number, number] => [x + u * cy + v * sy, z - u * sy + v * cy];
    if (kind === "tug") {
      b.box(x, 0.3, z, 2.6, 1.1, 5.2, yaw, lin("#d8b020"));
      const [cx, cz] = at(0, -1.6);
      b.box(cx, 1.4, cz, 2.2, 1.0, 1.6, yaw, lin("#2a2e30"));
    } else if (kind === "fuel") {
      b.box(x, 0.4, z, 2.6, 0.6, 10, yaw, lin("#3a3e42"));
      const [cx, cz] = at(0, 4);
      b.box(cx, 1.0, cz, 2.5, 2.2, 2.2, yaw, lin("#e8e8e0"));
      const [a0, b0] = at(0, -4.5),
        [a1, b1] = at(0, 2.6);
      b.tube([a0, 2.4, b0], [a1, 2.4, b1], 1.25, 10, lin("#d0d4d8"), { caps: true });
    } else if (kind === "stairs") {
      b.box(x, 0.4, z, 2.4, 1.0, 6, yaw, lin("#e8e8e0"));
      const [a0, b0] = at(0, -2.5),
        [a1, b1] = at(0, 3.5);
      b.bar([a0, 1.4, b0], [a1, 5.2, b1], 0.6, lin("#c8ccd0"), true);
    } else
      for (let k = 0; k < 3; k++) {
        const [cx, cz] = at(0, k * 3.4);
        b.box(cx, 0.4, cz, 1.6, 1.2, 2.8, yaw, lin("#5a6a7a"));
        b.box(cx, 1.6, cz, 1.7, 0.08, 2.9, yaw, lin("#3a4a5a"));
      }
    lights.push({
      p0: [x, kind === "fuel" ? 3.8 : 2.6, z],
      col: [3, 1.6, 0.1],
      size: 0.5,
      blink: 1.2,
      duty: 0.4,
      phase: R(),
    });
  };
  vehicle(150, 0, Math.PI / 2, "tug");
  vehicle(190, 22, 0.1, "fuel");
  vehicle(166, -16, 0.4, "stairs");
  vehicle(150, -128, Math.PI / 2, "carts");
  vehicle(200, 92, -0.3, "tug");
  vehicle(125, 60, 1.2, "carts");
  // flood masts, their heads and cones
  const coneList = [...H.cones];
  for (const p of masts) {
    b.bar([p[0], 0, p[2]], [p[0], p[1], p[2]], 0.4, lin("#4a4e50"), true);
    b.box(p[0], p[1], p[2], 3, 0.6, 1.2, 0, lin("#2a2e30"));
    b.box(p[0], p[1] - 0.05, p[2], 2.6, 0.05, 1.0, 0, [3, 3.2, 3.4], { emit: true, faces: "y" });
    if (!c.lite)
      coneList.push({ p: [p[0], p[1] - 0.1, p[2]], w: 2.6, d: 1.0, h: p[1], spread: 16, col: [0.008, 0.01, 0.012] });
  }
  // the airport's lights and the town beyond
  for (let i = 0; i < 220; i++) {
    const a = R() * Math.PI * 2,
      r = 520 + R() * 200;
    lights.push({
      p0: [Math.cos(a) * r, 1 + R() * 10, Math.sin(a) * r],
      col: mul(lin(R() < 0.7 ? "#ffc080" : "#d0e8ff"), 1.3),
      size: 0.9,
    });
  }
  const mat = envMaterial(c.air, c.time);
  mat.uniforms.bkLamp.value = 1;
  root.add(...b.meshes(mat));
  root.add(labels(H.labels, c.air));
  root.add(glazing(H.glass, c.air, [0.012, 0.05, 0.06], [0.05, 0.16, 0.18]));
  if (coneList.length) root.add(cones(coneList, c.air));
  root.add(horizonGlow(c.th));
  // parked jets (instanced) and one taxiing past on the parallel taxiway with nav lights and strobes
  const jets = jetMesh(JET, c.air, PARKED.length, b);
  PARKED.forEach(([x, z, yaw, s], i) => {
    const m = new THREE.Matrix4().compose(
      new THREE.Vector3(x, 0, z),
      new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw),
      new THREE.Vector3(s, s, s),
    );
    jets.setMatrixAt(i, m);
  });
  root.add(jets);
  const taxi = new THREE.Group();
  taxi.userData.moves = true;
  const tj = jetMesh(JET, c.air, 1, b);
  tj.setMatrixAt(0, new THREE.Matrix4().makeScale(1.2, 1.2, 1.2));
  taxi.add(tj);
  taxi.add(
    sparks(
      [
        { p0: [-18, 3.3, 2], col: [3, 0.1, 0.05], size: 0.6 },
        { p0: [18, 3.3, 2], col: [0.1, 3, 0.2], size: 0.6 },
        { p0: [0, 1.2, 17], col: mul(lin("#fff4d8"), 4), size: 1.0 },
        { p0: [0, 11.5, -16], col: [3, 3, 3], size: 0.8, blink: 1, duty: 0.08 },
        { p0: [0, 4.5, 0], col: [3, 0.1, 0.05], size: 0.6, blink: 1.1, duty: 0.3, phase: 0.4 },
      ],
      c.air,
      c.time,
    ),
  );
  root.add(taxi);
  root.add(sparks(lights, c.air, c.time));
  root.add(
    rings(
      [
        { r: 760, y0: 0, h: 60, style: "city", seed: 41, col: lin("#0a1014"), haze: 0.3, acc: lin("#ffc080") },
        {
          r: 880,
          y0: -10,
          h: 160,
          style: "ridge",
          seed: 43,
          col: [0.075, 0.1, 0.125],
          haze: 0.25,
          acc: [0.16, 0.2, 0.25],
        },
      ],
      c.air,
      c.time,
      moonDir,
    ),
  );
  const update = (t: number) => {
    // west to east along the taxiway over 70 s, then a pause off-screen
    const u = ((t + 20) % 90) / 70;
    const x = -760 + Math.min(1, u) * 1520;
    taxi.position.set(x, 0, TAXI);
    taxi.rotation.y = Math.PI / 2;
    taxi.visible = u <= 1;
  };
  update(0);
  return { root, update };
}

/** The airfield's lit air on the horizon: a band of glow all round, strongest to the east where the apron's floods
 * are, fading up into the dark sky. From the floor the 12 m wall hides the apron itself, so this is what the open
 * doorway shows (it was a white blob on black). Opaque, behind the far ridge. */
function horizonGlow(th: { skyTop: string }): THREE.Mesh {
  const top = lin(th.skyTop);
  // (height at the ring's radius: 0, 3, 8, 18 and 38 degrees up from the hangar)
  const stops: [number, V3][] = [
    [-20, [0.1, 0.2, 0.25]],
    [47, [0.07, 0.15, 0.2]],
    [127, [0.04, 0.09, 0.13]],
    [294, [0.018, 0.042, 0.064]],
    [700, top],
  ];
  const pos: number[] = [],
    col: number[] = [];
  const N = 48,
    R = 905;
  const at = (i: number, k: number) => {
    const a = (i / N) * Math.PI * 2;
    const f = 0.3 + 0.7 * Math.max(0, Math.cos(a)) ** 2;
    const [y, c] = stops[k];
    pos.push(Math.cos(a) * R, y, Math.sin(a) * R);
    col.push(top[0] + (c[0] - top[0]) * f, top[1] + (c[1] - top[1]) * f, top[2] + (c[2] - top[2]) * f);
  };
  for (let i = 0; i < N; i++)
    for (let k = 0; k < stops.length - 1; k++) {
      at(i, k);
      at(i + 1, k);
      at(i + 1, k + 1);
      at(i, k);
      at(i + 1, k + 1);
      at(i, k + 1);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  g.computeBoundingSphere();
  const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, fog: false }));
  // (gives way to the sky itself as the night ends)
  m.userData.day = "fade";
  return m;
}

/** Decoded jet geometry (shared by every instance), its texture, and an instanced mesh lit like the surroundings: a
 * hemisphere (inside the hangar's fill / the apron's floods by height) and the model's albedo. */
let jetGeo: THREE.BufferGeometry | null = null;
const jetTex = { value: null as THREE.Texture | null };
function jetMesh(m: MeshModel, a: Air, n: number, b: Builder): THREE.InstancedMesh {
  if (!jetGeo) {
    const { pos, nrm, uv, idx } = meshArrays(m);
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    g.setAttribute("normal", new THREE.BufferAttribute(nrm, 3));
    g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    g.computeBoundingSphere();
    jetGeo = g;
  }
  jetTex.value = null;
  // (a second copy of the parked jet's atlas, the other way up: one copy with the uvs turned over rounds differently
  // and is not the same picture to the last pixel)
  if (typeof document !== "undefined")
    void loadImage(`models/arena/${m.tex}.webp`, { srgb: true, flipY: true, aniso: 4, arena: true })
      .then((t) => (jetTex.value = t))
      .catch(() => undefined);
  const sky = b.light([0, 10, 0], [0, 1, 0]);
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      ...airUniforms(a),
      map: jetTex,
      sky: { value: new THREE.Vector3(...sky) },
      flood: { value: new THREE.Vector3(...mul(lin("#d8e8ff"), 0.9)) },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv; varying vec3 vN; varying vec3 vW;
      void main() {
        vUv = uv;
        mat4 m = modelMatrix;
        #ifdef USE_INSTANCING
        m = m * instanceMatrix;
        #endif
        vN = normalize(mat3(m) * normal);
        vec4 w = m * vec4(position, 1.0); vW = w.xyz;
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 fogCol; uniform vec3 hazeCol; uniform float fogDensity;
      uniform sampler2D map; uniform vec3 sky; uniform vec3 flood;
      varying vec2 vUv; varying vec3 vN; varying vec3 vW;
      void main() {
        vec3 alb = texture2D(map, vUv).rgb * 0.8;
        vec3 n = normalize(vN);
        // apron floods from above-front, the moon and sky, ground bounce
        float up = 0.5 + 0.5 * n.y;
        vec3 L = sky * up + flood * (0.35 * max(0.0, dot(n, normalize(vec3(-0.6, 0.7, 0.2)))) + 0.12 * up);
        vec3 c = alb * L;
        // a hint of clear-coat sheen from the floods
        vec3 v = normalize(cameraPosition - vW);
        c += flood * 0.08 * pow(1.0 - max(dot(n, v), 0.0), 4.0);
        float d = length(vW - cameraPosition);
        float f = 1.0 - exp(-fogDensity * max(d - 8.0, 0.0));
        gl_FragColor = vec4(mix(c, mix(fogCol, hazeCol, smoothstep(120.0, 600.0, d)), f), 1.0);
      }`,
  });
  const im = new THREE.InstancedMesh(jetGeo, mat, n);
  im.frustumCulled = false;
  return im;
}
