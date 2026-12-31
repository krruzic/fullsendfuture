// What stands round the Station (docs/handoff/station.md): Calgary's MERIDIAN TERMINAL from outside and what one sees through its
// windows. The terminal itself is stationShell.ts, the yard, the grain elevators and the prairie to the east stationYard.ts. Here:
// west (game +x) the avenue and low blocks, downtown's towers far off to the north-west, the four blocks across the street built of
// window bays and shops one sees into; north the forecourt with its fountain, taxis and buses; the light of it all. Deco only:
// nothing inside the air fence but the roof, over any flight (test/surround.ts).
import * as THREE from "three";
import { layerIndex, whenArenaArrays } from "../arenaTextures.ts";
import { dressing } from "../assets.ts";
import { DAY_GLSL, DAY_NOW, DAY_ON_GLSL, DAY_U } from "../day/relight.ts";
import { loadImage } from "../images.ts";
import type { EnvCtx, Surround } from "../surround.ts";
import { weld } from "../weld.ts";
import { bays, type Bay } from "./bays.ts";
import { cityCars, type CityCar } from "./cityCars.ts";
import { balusters } from "./balusters.ts";
import { building, type Bldg } from "./city.ts";
import { as, type EnvLayer } from "./envTex.ts";
import {
  airUniforms,
  Builder,
  envGroup,
  envMaterial,
  FOG_GLSL,
  lin,
  mul,
  puffs,
  rng,
  sparks,
  Win,
  type Air,
  type Bake,
  type Lamp,
  type Spark,
  type V3,
} from "./kit.ts";
import { balustrade, Face, hewn, letters, mould, wall, rgb, Works, type Hole, type Site } from "./masonry.ts";
import { GLASS, Panes } from "./panes.ts";
import { Interiors, interiorsOn, roomOf } from "../interiors.ts";
import { cards, guest, ranges, treeCard } from "./ranges.ts";
import { BAND, DIAL, flag, G, LEDGES, terminal, TOWER, TRIM } from "./stationShell.ts";
import { yard } from "./stationYard.ts";
import {
  bakeLamps,
  lampPosts,
  parkedCars,
  RoadKind,
  streetGround,
  trafficFlow,
  VehicleKind,
  vehicles,
  type Road,
  type StreetPlan,
  type Vehicle,
} from "./street.ts";
import { skyline } from "./towers.ts";

/** The light of the designed hour, on all of it: a blue sky, the sun low in the west. */
const SKY: V3 = [0.62, 0.68, 0.9],
  GROUND: V3 = [0.34, 0.27, 0.22],
  SUN: V3 = [0.93, 0.205, 0.28],
  KEY: V3 = [2.1, 1.42, 0.82];
const OWN = { sky: SKY, ground: GROUND, sun: SUN, key: KEY, foot: G };
const WARM: V3 = [1, 0.8, 0.52];
/** The glass of a lamp: white by day. */
const GLOBE = as("none", [0.6, 0.5, 0.36]);

/** Quads out of the trains' own picture (station_train.webp): the coaches that stand in the yard. */
class Coaches {
  private pos: number[] = [];
  private nor: number[] = [];
  private uv: number[] = [];
  private k: number[] = [];
  /** a b c d anticlockwise from outside; `part` of the cell (left, top, right, bottom); `glow` how much its glass is lit. */
  quad(p: V3[], cell: number[], part = [0, 0, 1, 1], glow = 1, out?: V3): void {
    const r = cell;
    const U = (s: number) => r[0] + (r[2] - r[0]) * (part[0] + (part[2] - part[0]) * s),
      V = (t: number) => r[1] + (r[3] - r[1]) * (part[1] + (part[3] - part[1]) * t);
    const a = [0, 1, 2].map((i) => p[1][i] - p[0][i]),
      b = [0, 1, 2].map((i) => p[3][i] - p[0][i]);
    let n = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    const l = Math.hypot(...n) || 1;
    n = n.map((v) => v / l);
    if (out && n[0] * out[0] + n[1] * out[1] + n[2] * out[2] < 0) n = n.map((v) => -v);
    const t = [
      [U(0), V(1)],
      [U(1), V(1)],
      [U(1), V(0)],
      [U(0), V(0)],
    ];
    for (const i of [0, 1, 2, 0, 2, 3]) {
      this.pos.push(...p[i]);
      this.nor.push(...n);
      this.uv.push(...t[i]);
      this.k.push(glow);
    }
  }
  mesh(a: Air, url: string, tone: number, warm: V3): THREE.Mesh {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute("aK", new THREE.Float32BufferAttribute(this.k, 1));
    g.computeBoundingSphere();
    const map = { value: null as THREE.Texture | null },
      on = { value: 0 };
    void loadImage(url, { srgb: true, aniso: 8, arena: true })
      .then((t) => ((map.value = t), (on.value = 1)))
      .catch(() => undefined);
    const m = new THREE.ShaderMaterial({
      uniforms: { ...airUniforms(a), ...DAY_U, map, mapOn: on, warm: { value: new THREE.Vector3(...warm) } },
      defines: {
        OWN_SKY: `vec3(${SKY})`,
        OWN_GROUND: `vec3(${GROUND})`,
        OWN_KEY: `vec3(${KEY})`,
        OWN_SUN: `normalize(vec3(${SUN}))`,
      },
      side: THREE.DoubleSide,
      vertexShader: `attribute float aK; varying vec2 vUv; varying vec3 vN; varying vec3 vW; varying float vK;
        void main() { vUv = uv; vN = normal; vK = aK; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
      fragmentShader: /* glsl */ `
        ${FOG_GLSL}
        ${DAY_GLSL}
        ${DAY_ON_GLSL}
        uniform sampler2D map; uniform float mapOn; uniform vec3 warm;
        varying vec2 vUv; varying vec3 vN; varying vec3 vW; varying float vK;
        void main() {
          vec4 t = mix(vec4(0.32, 0.28, 0.22, 1.0), texture2D(map, vUv), mapOn);
          vec3 n = normalize(vN);
          // (its own floodlights from below, from dusk on)
          float up = clamp((vW.y - ${G.toFixed(1)}) / 30.0, 0.0, 1.0);
          vec3 own = OWN_SKY * (0.5 + 0.5 * n.y) + OWN_GROUND * (0.5 - 0.5 * n.y) + OWN_KEY * max(dot(n, OWN_SUN), 0.0);
          vec3 light = mix(dayOn(n), own, dyKey.w) + warm * dyLamp.x * (1.15 - 0.85 * up) * (1.0 - 0.7 * abs(n.y));
          vec3 v = normalize(vW - cameraPosition);
          float glass = 1.0 - t.a, fr = pow(1.0 - abs(dot(v, n)), 4.0);
          vec3 c = t.rgb * ${tone.toFixed(2)} * light;
          c = mix(c, c * 0.5 + dySky * (0.12 + 0.6 * fr), glass * min(vK, 1.0));
          c += glass * vK * vec3(1.0, 0.66, 0.32) * (0.05 + 0.95 * dyLamp.y) * 0.75;
          gl_FragColor = vec4(air(c, length(vW - cameraPosition)), 1.0);
        }`,
    });
    m.userData.day = "none";
    const o = new THREE.Mesh(g, m);
    o.userData.day = "none";
    return o;
  }
}

/** Builds nothing: what is laid out goes through it once so that all the lamps are known before the first wall is lit. */
class Survey extends Works {
  override quad(): void {}
  override meshes(): THREE.Mesh[] {
    return [];
  }
}
class NoGlass extends Panes {
  override tri(): void {}
}

interface Town {
  /** stationShell.ts Shell. */
  west: Site;
  east: Site;
  ends: Site;
  lining: Site;
  lights: Spark[];
  lamps: Lamp[];
  bays: Bay[];
  northBays: Bay[];
  /** The shops' rooms, where they are made up (src/view/interiors.ts). */
  rooms: Interiors | null;
  northRooms: Interiors | null;
  near: CityCar[];
  yardCars: CityCar[];
  coach: (p: V3[], cell: number[], part: number[], glow: number, out: V3) => void;
  lite: boolean;
}

export function stationOut(c: EnvCtx): Surround {
  const root = envGroup();
  c.air.haze = lin("#b8947c");
  c.air.fog = lin("#8a7468");
  c.air.density *= 0.4;
  const lite = c.lite;
  const R = rng(2049);
  const lights: Spark[] = [];
  const cars: Vehicle[] = [];
  const lampCol: V3 = [1, 0.85, 0.62];

  // ── the streets ──
  const roads: Road[] = [];
  const GX = [128, 278, 428, 578],
    GZ = [-470, -320, -170, 142, 292, 442];
  for (const x of GX)
    roads.push({ axis: "z", c: x, t0: -700, t1: 700, hw: 8, kind: RoadKind.Main, gap: 37.5, off: 18 });
  for (const z of GZ) roads.push({ axis: "x", c: z, t0: z > 0 ? -330 : 60, t1: 700, hw: 8, kind: RoadKind.Main, gap: 37.5, off: 10 }); // prettier-ignore
  // (the avenue west, straight at the sunset)
  const AVE: Road = { axis: "x", c: -14, t0: 128, t1: 700, hw: 11, kind: RoadKind.Avenue, gap: 37.5, off: 146 };
  const DRIVE: Road = { axis: "x", c: 112, t0: -96, t1: 128, hw: 6.5, kind: RoadKind.Drive };
  roads.push(AVE, DRIVE);
  const plan: StreetPlan = {
    y: G,
    roads,
    lampH: 9,
    lamp: mul(lampCol, 2.2),
    amb: [0.92, 0.84, 0.86],
    points: [],
    rects: [],
    shop: mul([1, 0.88, 0.7], 0.9),
  };
  const lamps: Lamp[] = [...bakeLamps(plan, lite ? 240 : 380)];
  const bake: Bake = {
    sky: SKY,
    ground: GROUND,
    groundFall: 24,
    key: { dir: SUN, col: KEY },
    lamps,
    floor: G,
    fill: [0.05, 0.05, 0.06],
  };
  const coaches = new Coaches();
  const made = interiorsOn() || null;
  const lay = (
    west: Site,
    east: Site,
    ends: Site,
    lining: Site,
    coach: Town["coach"],
    known: Lamp[],
  ): [Town, (() => void)[]] => {
    const t: Town = { west, east, ends, lining, coach, lights: [], lamps: known, bays: [], northBays: [], rooms: made && new Interiors("station"), northRooms: made && new Interiors("station"), near: [], yardCars: [], lite }; // prettier-ignore
    return [
      t,
      [
        ...terminal(t),
        ...yard({ site: east, coach, lights: t.lights, lamps: known, cars: t.yardCars, lite, R: rng(77) }),
        () => (forecourt(t), westSquare(t), south(t)),
        ...BLOCKS.map((_, i) => () => block(t, i)),
      ],
    ];
  };
  // once through it all without building: every lamp is known before the first wall is lit, and the lights, trees, cars and
  // window bays with them; what is built is built later, a piece at a time, while the arena's other files come in
  const none: Bake = { sky: [0, 0, 0], ground: [0, 0, 0] };
  const plot = (): Site => ({ b: new Survey(none), g: new NoGlass() });
  const plots = [plot(), plot(), plot(), plot()] as const;
  const [T, survey] = lay(...plots, (q, cell, part, glow, out) => coaches.quad(q, cell, part, glow, out), lamps);
  for (const f of survey) f();
  lights.push(...T.lights);
  const site = (n: number): Site => ({ b: new Works(bake, n), g: new Panes() });
  const west = site(2),
    east = site(2),
    ends: Site = { ...site(1), turned: [] },
    lining = site(1);
  const [, build] = lay(west, east, ends, lining, () => undefined, []);
  const b = west.b;

  // ── the town: low blocks to the avenue and beyond; downtown's towers far off to the north-west ──
  const sunA = Math.atan2(0.28, 0.93);
  const lots: Bldg[] = [];
  const cellX = [
      [140, 266],
      [290, 416],
      [440, 566],
    ],
    cellZ = [
      [-458, -332],
      [-308, -182],
      [-158, -30],
      [2, 130],
      [154, 280],
      [304, 430],
    ];
  let seed = 11;
  for (const [x0, x1] of cellX)
    for (const [z0, z1] of cellZ)
      for (const [u, v] of [
        [0.26, 0.26],
        [0.74, 0.26],
        [0.26, 0.74],
        [0.74, 0.74],
      ]) {
        const x = x0 + (x1 - x0) * u,
          z = z0 + (z1 - z0) * v,
          r = Math.hypot(x, z);
        const off = Math.abs(Math.atan2(z, x) - sunA);
        // (warehouses, hotels and flats round the rail yard, south-east of downtown: src/ui/venues.ts)
        let h = 13 + R() * 17;
        if (off < 0.24) h = Math.min(h, r * 0.075);
        const w = (x1 - x0) * 0.44,
          d = (z1 - z0) * 0.44;
        const shrink = h > 60 ? 0.62 : 1;
        lots.push({
          x,
          z,
          w: w * shrink,
          d: d * shrink,
          h,
          g: G,
          seed: seed++,
          style: h > 70 && R() < 0.6 ? Win.OfficeHi : undefined,
        });
      }
  for (const [x, z, w, d, h] of [
    [-60, 190, 60, 44, 22],
    [10, 196, 50, 50, 30],
    [80, 190, 52, 44, 24],
    [-150, 200, 70, 60, 18],
    [-20, 350, 60, 60, 21],
    [70, 350, 50, 50, 26],
    [-110, 350, 60, 60, 17],
    [0, -250, 60, 50, 20],
    [70, -250, 44, 50, 26],
  ])
    lots.push({ x, z, w, d, h, g: G, seed: seed++ });
  for (const o of lots) {
    // (those across the street are built bay by bay: blocks())
    const near = BLOCKS.some(
      (q) => Math.abs(q.x - o.x) < (q.w + o.w) / 2 - 2 && Math.abs(q.z - o.z) < (q.d + o.d) / 2 - 2,
    );
    if (!near) building(b, o, R, lights, { shops: Math.hypot(o.x, o.z) < 330 && o.h < 60 });
    plan.rects!.push([o.x - o.w / 2, o.z - o.d / 2, o.x + o.w / 2, o.z + o.d / 2]);
  }
  for (const [x, z] of SQUARE) plan.points!.push({ p: [x, G + 4.4, z], r: 4.2, col: mul(WARM, 1.9) });
  for (const q of BLOCKS) plan.rects!.push([q.x - q.w / 2, q.z - q.d / 2, q.x + q.w / 2, q.z + q.d / 2]);
  skyline(b, { n: lite ? 16 : 34, r0: 640, r1: 820, g: G, h: [12, 38], seed: 23, a0: -1.25, a1: sunA - 0.26 }, lights);
  skyline(b, { n: lite ? 12 : 22, r0: 640, r1: 760, g: G, h: [14, 44], seed: 29, a0: sunA + 0.24, a1: 1.9 }, lights);
  skyline(b, { n: lite ? 16 : 34, r0: 770, r1: 850, g: G, h: [50, 190], seed: 31, a0: 0.62, a1: 1.08 }, lights);
  // trees along the avenue's side of the terminal and in the street
  const tree = (x: number, z: number, h: number) => b.cards.push(treeCard([x, G, z], h, 2 + Math.floor(R() * 2), R));
  for (let z = -78; z < 70; z += 12.5) {
    if (Math.abs(z + 14) < 9) continue;
    tree(113, z, 7.5 + R() * 2.5);
    b.box(113, G, z, 1.9, 0.12, 1.9, 0, as("steel", rgb("#3a3a3a")));
  }
  for (let z = -150; z < 120; z += 17) if (Math.abs(z + 14) > 16) tree(138.6, z, 6.5 + R() * 2.5);

  // ── what moves ──
  const grid = { x0: 128, z0: -170 };
  const fill = lite ? 0.35 : 0.62;
  for (const x of GX.slice(0, lite ? 2 : 3)) trafficFlow(plan, roads.find((r) => r.axis === "z" && r.c === x)!, -450, 450, [2.2, 5.2], grid, fill, x, cars, lights); // prettier-ignore
  trafficFlow(plan, AVE, 128, 728, [3.7, 7], grid, fill, 77, cars, lights);
  // (one lane each way before the forecourt: the buses wait at the kerb)
  trafficFlow(
    plan,
    roads.find((r) => r.axis === "x" && r.c === 142)!,
    -172,
    728,
    [2.2],
    grid,
    fill,
    78,
    cars,
    lights,
  );
  parkedCars(plan, roads[0], -160, 100, 0.55, R, cars);
  parkedCars(plan, AVE, 150, 420, 0.4, R, cars);
  lampPosts(b, plan, lights, lite ? 170 : 280);

  plan.rects!.sort((p, q) => Math.hypot(p[0] + p[2], p[1] + p[3]) - Math.hypot(q[0] + q[2], q[1] + q[3]));
  const ground = streetGround(
    plan,
    [
      [78, -420, 900, 84],
      [-96, 84, 900, 900],
      [-330, 131, -96, 153],
      [60, -900, 900, -420],
      [60, -420, 78, -178],
    ],
    c.air,
  );
  root.add(ground);

  // ── all of it, in as few draws as it goes ──
  const mat = envMaterial(c.air, c.time);
  mat.defines.COURSED = "";
  // (its stone is the hall's: the arena's own layers, once they are in)
  const v3 = (q: V3) => ({ value: new THREE.Vector3(...q) });
  const hw = { value: new THREE.Vector3(layerIndex("station", "stone"), layerIndex("station", "frieze"), 0) };
  Object.assign(mat.uniforms, {
    hwAlb: { value: null },
    hwNrm: { value: null },
    hwL: hw,
    hwFoot: { value: G },
    hwBand: { value: BAND },
    hwTower: { value: new THREE.Vector4(TOWER.x - 11, TOWER.z - 11, 0, 0) },
    hwLedge: { value: LEDGES },
    hwSun: { value: new THREE.Vector3(...SUN).normalize() },
    hwKey: v3(KEY),
    hwSky: v3(SKY),
    hwGround: v3(GROUND),
  });
  whenArenaArrays("station", (q) => {
    mat.uniforms.hwAlb.value = q.alb;
    mat.uniforms.hwNrm.value = q.nrm;
    hw.value.z = 1;
  });
  mat.uniforms.facVary.value = 1;
  const people = [b, ...plots.map((q) => q.b)].flatMap((q) => q.cards);
  root.add(cards(people, c.air, { sky: [0.42, 0.4, 0.44], key: [0.62, 0.4, 0.22], dir: SUN }));
  root.add(ranges([{ r: 860, y0: -8, h: 74, len: 1100, off: 0.3, haze: 0.35 }], c.air, { light: [0.5, 0.36, 0.28] }));
  root.add(sparks(lights, c.air, c.time));
  root.add(
    puffs(
      "steam",
      [
        { p: [-141, G + 4, -30], r: 1.2, h: 16, n: 14, col: mul(lin("#e8dccc"), 0.4), lit: mul(lampCol, 0.3) },
        { p: [172, G + 27, -60], r: 1.2, h: 16, n: 14, col: mul(lin("#e8dccc"), 0.4), lit: mul(lampCol, 0.2) },
      ],
      c.air,
      c.time,
    ),
  );
  // three groups: what the hall's windows to the west show, what those to the east do, what none of them does
  const [toWest, toEast, north] = [new THREE.Group(), new THREE.Group(), new THREE.Group()];
  north.userData.low = true;
  toEast.add(coaches.mesh(c.air, "textures/station_train.webp", 0.8, mul(lin("#ffca90"), 0.2)));
  toWest.add(bays(T.bays, c.air, OWN, lite, !!made));
  for (const [g, q] of [[toWest, T.rooms], [north, T.northRooms]] as const) // prettier-ignore
    if (q && !q.empty) g.add(q.mesh({ fog: `${FOG_GLSL}\nvec3 fogged(vec3 c, float d) { return air(c, d); }`, fogU: airUniforms(c.air), sky: SKY, gain: [0.9, 3.2], gloss: 0.1, reveal: 0.05 })); // prettier-ignore
  // (the game's cars in the streets round the terminal; two blocks away boxes with lamps do)
  const close = (q: Vehicle) =>
    Math.min(Math.abs(q.p0[0]), Math.abs(q.p1[0])) < 200 && (q.speed === 0 || Math.abs(q.p0[2] + 14) > 12);
  toWest.add(
    cityCars(cars.filter(close).map(street), c.air, c.time, OWN, false, lite),
    ...vehicles(
      cars.filter((q) => !close(q)),
      plan,
      c.air,
      c.time,
    ),
  );
  toEast.add(cityCars(T.yardCars, c.air, c.time, OWN, false, lite));
  north.add(bays(T.northBays, c.air, OWN, lite, !!made), cityCars(T.near, c.air, c.time, OWN, !lite, lite));
  root.add(toWest, toEast, north);
  // (the west and the east: src/view/cull.ts, by what the windows show; the north here)
  root.userData.beyond = true;
  root.userData.beforeView = (cam: THREE.Camera) => {
    const e = cam.matrixWorld.elements;
    north.visible = !(Math.abs(e[12]) < 72 && Math.abs(e[14]) < 76.5 && e[13] < 41);
  };

  // (Culler.add welds the others: these come too late for a mesh that is on the graphics card by then)
  const add = (g: THREE.Group, ...list: THREE.Mesh[]): void => {
    for (const m of list) if (m.geometry.attributes.position?.count > 1000) weld(m.geometry);
    g.add(...list);
  };
  const put = (g: THREE.Group, q: Site) => () => {
    add(g, ...q.b.meshes(mat), q.g.mesh(c.air, SKY, SUN, KEY, c.time));
  };
  build.push(put(toWest, west), put(toEast, east), put(north, ends), () => {
    if (ends.turned!.length) north.add(balusters(ends.turned!, ends.b, TRIM, c.air, OWN));
    const m = lining.b.meshes(mat);
    // (between the hall's wall and the air fence, where nothing gets: test/surround.ts need not mind)
    for (const o of m) o.userData.air = true;
    add(north, ...m);
  });
  if (typeof document === "undefined") for (const f of build) f();
  else
    void dressing(
      (async () => {
        await new Promise((r) => setTimeout(r));
        let from = performance.now();
        for (const f of build) {
          if (performance.now() - from > 50) {
            await new Promise((r) => setTimeout(r));
            from = performance.now();
          }
          f();
        }
      })(),
    );

  // ── the tower's hands ──
  const hands: THREE.Mesh[] = [];
  const black = new THREE.MeshBasicMaterial({ color: "#14100c" });
  for (const [nx, nz, yaw] of [
    [0, 1, 0],
    [1, 0, 90],
    [0, -1, 180],
    [-1, 0, 270],
  ])
    for (const k of [0, 1]) {
      const w = k ? 0.2 : 0.34,
        l = DIAL.r * (k ? 0.86 : 0.58);
      const s = new THREE.Shape();
      s.moveTo(-w / 2, -l * 0.22);
      s.lineTo(w / 2, -l * 0.22);
      s.lineTo(w * 0.42, l * 0.72);
      s.lineTo(w * 0.95, l * 0.78);
      s.lineTo(0, l);
      s.lineTo(-w * 0.95, l * 0.78);
      s.lineTo(-w * 0.42, l * 0.72);
      const m = new THREE.Mesh(new THREE.ExtrudeGeometry(s, { depth: 0.07, bevelEnabled: false }), black);
      const d = TOWER.h + DIAL.d + 0.14 + k * 0.12;
      m.position.set(TOWER.x + nx * d, DIAL.y, TOWER.z + nz * d);
      m.rotation.order = "YXZ";
      m.rotation.y = (yaw * Math.PI) / 180;
      m.userData.minute = k;
      hands.push(m);
    }
  const g = new THREE.Group();
  g.add(...hands);
  g.userData.low = true;
  root.add(g);

  // ── its own daylight ──
  // (the hall wants five times the sky's light through its windows, state.ts LOOKS.station; out of doors that burnt everything to
  // white: what stands here takes a share of it, and of the haze that goes with it)
  const v = () => ({ value: new THREE.Vector3() });
  const out = { sky: v(), ground: v(), key: { value: new THREE.Vector4() } };
  const mist: { from: THREE.Vector3; to: THREE.Vector3; k: number }[] = [];
  const seen = new Set<THREE.Material>();
  const temper = (): void =>
    root.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.ShaderMaterial | undefined;
      if (!m?.uniforms || seen.has(m)) return;
      seen.add(m);
      const u = m.uniforms;
      if (u.dySky) u.dySky = out.sky;
      if (u.dyGround) u.dyGround = out.ground;
      if (u.dyKey) u.dyKey = out.key;
      for (const [n, k] of [
        ["hazeCol", 0.3],
        ["fogCol", 0.42],
      ] as const)
        if (u[n]) {
          const to = v();
          mist.push({ from: u[n].value as THREE.Vector3, to: to.value, k });
          u[n] = to;
        }
      // (it may have been drawn by now, in the loading card's reflections: src/view/own.ts keeps what it read the light from)
      m.needsUpdate = true;
    });
  return {
    root,
    update() {
      temper();
      const day = (1 - DAY_U.dyLamp.value.x) * (1 - DAY_U.dyKey.value.w);
      out.sky.value.copy(DAY_U.dySky.value).multiplyScalar(1 - 0.6 * day);
      out.ground.value.copy(DAY_U.dyGround.value).multiplyScalar(1 - 0.45 * day);
      out.ground.value.z *= 1 - 0.15 * day;
      // (a full moon on pale stone was as bright as the lamps; the designed look's own share, w, stays)
      const K = DAY_U.dyKey.value,
        m = 1 - 0.6 * DAY_U.dyLamp.value.x * (1 - K.w);
      out.key.value.set(K.x * m, K.y * m, K.z * m, K.w);
      for (const q of mist) q.to.copy(q.from).multiplyScalar(1 - (1 - q.k) * day);
      const min = DAY_NOW.hour * 60;
      for (const m of hands) m.rotation.z = -(m.userData.minute ? (min / 60) % 1 : (min / 720) % 1) * Math.PI * 2;
    },
  };
}

/** The kit's traffic as the game's own cars. */
const TAXI: V3 = [0.68, 0.36, 0.015];
function street(q: Vehicle, i: number): CityCar {
  const van = q.kind === VehicleKind.Van || q.kind === VehicleKind.Bus,
    taxi = q.kind === VehicleKind.Taxi;
  return {
    body: van ? "van" : taxi || i % 5 < 3 ? "saloon" : "suv",
    p0: q.p0,
    p1: q.p1,
    speed: q.speed,
    phase: q.phase,
    paint: taxi ? TAXI : van ? [0.52, 0.52, 0.5] : mul(q.col, 0.8),
    second: ([[0.42, 0.025, 0.02], [0.5, 0.2, 0.012], [0.02, 0.12, 0.42], [0.03, 0.16, 0.06]] as V3[])[i % 4], // prettier-ignore
    has: van ? 8 : taxi ? 1 : 0,
    wheel: (i * 7) % 4,
    plate: (i * 3) % 8,
    firm: i % 4,
    dirt: 0.1 + 0.05 * (i % 9),
    lamps: q.speed ? 1 : 0,
  };
}

// ── across the street ──
interface Block {
  x: number;
  z: number;
  w: number;
  d: number;
  storeys: number;
  col: string;
  tex: EnvLayer;
  trim: string;
  /** The sides built bay by bay (the others look on to yards). */
  open: [number, number][];
}
const W_: [number, number] = [-1, 0],
  E_: [number, number] = [1, 0],
  N_: [number, number] = [0, 1],
  S_: [number, number] = [0, -1];
const BLOCKS: Block[] = [
  { x: 172.8, z: -124.7, w: 55, d: 55, storeys: 4, col: "#9a5a44", tex: "brick", trim: "#c4b596", open: [W_, N_, S_] },
  { x: 172.8, z: -62.7, w: 55, d: 55, storeys: 5, col: "#b9a988", tex: "ashlar", trim: "#cfc3a6", open: [W_, N_, S_] },
  { x: 172.8, z: 35.3, w: 55, d: 55, storeys: 3, col: "#c8b48c", tex: "render", trim: "#e0d6bc", open: [W_, N_, S_] },
  { x: 172.8, z: 96.7, w: 55, d: 55, storeys: 4, col: "#7c4838", tex: "brick", trim: "#b8ab90", open: [W_, N_, S_] },
  { x: 96, z: 182, w: 40, d: 46, storeys: 5, col: "#a89a7c", tex: "ashlar", trim: "#cabd9e", open: [S_, W_, E_] },
  { x: 44, z: 180, w: 50, d: 42, storeys: 4, col: "#8f4e3a", tex: "brick", trim: "#c8bb9c", open: [S_, W_, E_] },
  { x: -14, z: 180, w: 52, d: 42, storeys: 6, col: "#bdb096", tex: "render", trim: "#ddd2b6", open: [S_, W_, E_] },
  { x: -72, z: 180, w: 48, d: 42, storeys: 3, col: "#6e4a3c", tex: "brick", trim: "#b4a686", open: [S_, W_, E_] },
];
const NAMES = ["NIGHT TRAIN", "KRONO", "BAKERY", "HYPERGRIP", "RADIO", "TAILOR", "ZAPRA", "BOOKS", "DINER", "HATS", "PAWN", "TOBACCO", "FLOWERS", "CAMERAS", "NOVA COLA", "TOOLS", "BANFF TOURS", "SHOES"]; // prettier-ignore
/** What is behind each name (tools/interiors.py SETS). */
const INDOORS = ["bar", "clocks", "bakery", "parts", "radio", "tailor", "drinks", "books", "diner", "hats", "pawn", "tobacco", "flowers", "cameras", "quik", "tools", "travel", "shoes"]; // prettier-ignore
const FASCIA = ["#7a2a22", "#1f4a3c", "#22365c", "#5a3a22", "#2a2a2c", "#8a6a24"];
/** One of them: its shops, its bays, its roof. */
function block(T: Town, i: number): void {
  const { lite } = T,
    q = BLOCKS[i];
  // (the shops are numbered along the street, so that no two neighbours are the same)
  let n = BLOCKS.slice(0, i).reduce((s, o) => s + o.open.length * 8, 0);
  // (the north side of the forecourt's street is out of the hall's sight, as the forecourt is; the west side is not)
  const west = q.x > 90;
  const site = west ? T.west : T.ends,
    b = site.b,
    list = west ? T.bays : T.northBays;
  const col = as(q.tex, rgb(q.col)),
    trim = as("render", rgb(q.trim)),
    ST = 3.7,
    y0 = G + 4.9,
    top = y0 + q.storeys * ST;
  const r = { x0: q.x - q.w / 2, x1: q.x + q.w / 2, z0: q.z - q.d / 2, z1: q.z + q.d / 2 };
  for (const [nx, nz] of [W_, E_, N_, S_]) {
    const L = nx ? q.d : q.w;
    const f = new Face(site, q.x + (nx * q.w) / 2, q.z + (nz * q.d) / 2, nx, nz);
    if (!q.open.some((o) => o[0] === nx && o[1] === nz)) {
      f.rect(-L / 2, L / 2, G - 0.5, top, 0, col, { sub: 14 });
      continue;
    }
    const m = Math.round(L / 3.4),
      w = L / m;
    for (let s = 0; s < q.storeys; s++)
      for (let k = 0; k < m; k++)
        list.push({ p: f.P(-L / 2 + k * w, y0 + s * ST, 0), n: [nx, nz], w, h: ST, col, trim, tex: q.tex, seed: (i * 8 + (nx ? nx + 1 : nz + 4)) * 400 + s * 60 + k }); // prettier-ignore
    // the shops: two bays each, between piers
    const units = Math.floor(m / 2),
      uw = L / units;
    for (let k = 0; k < units; k++, n++) shop(T, f, -L / 2 + k * uw, uw, n, trim, lite);
    f.box(-L / 2, L / 2, y0 - 0.5, y0, 0, 0.35, trim, {}, "ftb");
  }
  // the cornice and the parapet go round in one; the roof behind them
  mould(b, r, [[0.1, top - 0.1], [0.25, top], [0.25, top + 0.5], [0.95, top + 0.85], [0.95, top + 1.15], [0.1, top + 1.3], [0.1, top + 2.1], [0.2, top + 2.1], [0.2, top + 2.3], [-0.4, top + 2.3], [-0.4, top + 1.2]], trim, {}); // prettier-ignore
  b.quad(
    [r.x0, top + 1.2, r.z0],
    [r.x1, top + 1.2, r.z0],
    [r.x1, top + 1.2, r.z1],
    [r.x0, top + 1.2, r.z1],
    as("membrane", rgb("#6c6860")),
    [0, 1, 0],
    { sub: 20 },
  );
  if (!lite)
    for (const o of q.open) {
      const L = o[0] ? q.d : q.w,
        f = new Face(site, q.x + (o[0] * q.w) / 2, q.z + (o[1] * q.d) / 2, o[0], o[1]);
      for (let u = -L / 2 + 0.6; u < L / 2; u += 1.7)
        f.box(u - 0.14, u + 0.14, top + 0.42, top + 0.84, 0.2, 0.8, trim, {}, "flrb");
    }
  // on the roof: a stair's hut, chimneys, a tank on legs, a skylight, a machine
  const R = rng(900 + i),
    y = top + 1.2;
  const at = (u: number, v: number): [number, number] => [q.x + u * q.w, q.z + v * q.d];
  const [hx, hz] = at(-0.22, 0.1);
  b.box(hx, y, hz, 4.4, 3, 5.6, 0, col);
  b.box(hx, y + 3, hz, 5, 0.25, 6.2, 0, as("felt", rgb("#3c3834")));
  b.box(hx + 2.25, y, hz, 0.1, 2.2, 1.1, 0, as("steel", rgb("#4a5a50")), { faces: "X" });
  for (let k = 0; k < 3; k++) {
    const [cx, cz] = at(-0.38 + k * 0.36, 0.36 - (k % 2) * 0.74);
    b.box(cx, y, cz, 2.4, 2.6, 0.9, 0, as("brick", rgb("#8a5442")));
    b.box(cx, y + 2.6, cz, 2.7, 0.2, 1.2, 0, trim);
    for (const e of [-0.7, 0, 0.7]) b.lathe(cx + e, cz, [[0.2, y + 2.8], [0.15, y + 3.5]], 6, as("brick", rgb("#a8644c"))); // prettier-ignore
  }
  if (i % 2 === 0) {
    const [tx, tz] = at(0.26, 0.2);
    for (const a of [-1.3, 1.3])
      for (const e of [-1.3, 1.3])
        b.bar([tx + a, y, tz + e], [tx + a * 0.8, y + 3.4, tz + e * 0.8], 0.1, as("steel", rgb("#2a2a2c")));
    b.lathe(tx, tz, [[1.9, y + 3.4], [1.9, y + 6.6], [2.1, y + 6.7], [0.1, y + 8.2]], lite ? 8 : 14, as("timber", rgb("#6a5038"))); // prettier-ignore
  }
  const [kx, kz] = at(0.12, -0.16);
  b.box(kx, y, kz, 6, 0.7, 9, 0, trim);
  for (const s of [-1, 1]) {
    const a: V3 = [kx + s * 3, y + 0.7, kz - 4.5],
      e: V3 = [kx + s * 3, y + 0.7, kz + 4.5];
    site.g.quad(
      [a, 0, 0],
      [e, 9, 0],
      [[kx, y + 2.4, kz + 4.5], 9, 3],
      [[kx, y + 2.4, kz - 4.5], 0, 3],
      [s * 0.5, 0.86, 0],
      GLASS.roof,
    );
    for (let k = 0; k <= 6; k++)
      b.bar(
        [kx + s * 3, y + 0.74, kz - 4.5 + k * 1.5],
        [kx, y + 2.45, kz - 4.5 + k * 1.5],
        0.05,
        as("steel", rgb("#4a5450")),
      );
  }
  b.box(kx, y + 0.75, kz, 4, 0.1, 7, 0, as("none", [0.3, 0.24, 0.15]), { faces: "Y", lit: 0.9 });
  const [mx, mz] = at(0.33, -0.33);
  b.box(mx, y + 0.3, mz, 3, 1.7, 2.2, R(), as("galv", rgb("#8c8c86")));
}

/** A shop: a pier, a stall board, a window with what is sold behind it, a door, a name, sometimes an awning. */
function shop(T: Town, f: Face, u: number, w: number, n: number, trim: V3, lite: boolean): void {
  const { b } = f;
  const paint = as("steel", rgb(FASCIA[(n * 5) % FASCIA.length])),
    y = G + 0.02,
    a = u + 0.45,
    c = u + w - 0.45,
    door = n % 2 ? a + 0.65 : c - 0.65,
    head = y + 3.1;
  f.box(u - 0.45, u + 0.45, G - 0.4, G + 4.4, 0, 0.18, trim, { h: 0 }, "flr");
  f.box(u + w - 0.45, u + w, G - 0.4, G + 4.4, 0, 0.18, trim, { h: 0 }, "fl");
  // the frame: stall board, uprights, a rail over the window with small lights
  const [wa, wc] = n % 2 ? [door + 0.65, c] : [a, door - 0.65];
  f.box(wa, wc, y - 0.4, y + 0.65, -0.12, 0.02, paint, {}, "ft");
  for (const v of [a, c, door - 0.65, door + 0.65, (wa + wc) / 2])
    f.box(v - 0.06, v + 0.06, v === (wa + wc) / 2 ? y + 0.65 : y, head + 0.6, -0.14, 0.04, paint, {}, "flr");
  f.box(a, c, head - 0.06, head + 0.06, -0.14, 0.05, paint);
  f.box(a, c, head + 0.55, G + 4.45, -0.1, 0.16, paint, { lit: 0.35 });
  const inside = f.site === T.west ? T.rooms : T.northRooms,
    open = n % 3 !== 1 ? 1 : 0.12;
  f.box(door - 0.55, door + 0.55, y, y + 0.9, -0.5, inside ? -0.03 : -0.42, paint, {}, "f");
  if (inside) {
    const room = { o: f.P(a, y, 0), a: f.D(1, 0, 0), n: f.D(0, 0, 1), w: c - a, h: 4.28, d: 4.6, ...roomOf("station", INDOORS[n % INDOORS.length]), flip: n % 5 < 2, lit: open }; // prettier-ignore
    inside.pane(room, wa - a, 0.65, wc - a, head + 0.55 - y, -0.06);
    inside.pane(room, door - 0.65 - a, 0, door + 0.65 - a, head + 0.55 - y, -0.06);
  } else {
    f.site.g.quad([f.P(wa, y + 0.65, -0.06), wa, 0.65], [f.P(wc, y + 0.65, -0.06), wc, 0.65], [f.P(wc, head + 0.55, -0.06), wc, 3.7], [f.P(wa, head + 0.55, -0.06), wa, 3.7], f.D(0, 0, 1), GLASS.clear); // prettier-ignore
    f.site.g.quad([f.P(door - 0.6, y + 0.9, -0.45), door, 0.9], [f.P(door + 0.6, y + 0.9, -0.45), door + 1.2, 0.9], [f.P(door + 0.6, head, -0.45), door + 1.2, 3], [f.P(door - 0.6, head, -0.45), door, 3], f.D(0, 0, 1), GLASS.clear); // prettier-ignore
  }
  letters(f, NAMES[n % NAMES.length], u + w / 2, head + 0.72, 0.44, w - 1.7, 0.16, 0.04, as("none", rgb("#f0e2ba")), {
    lit: 0.9,
  });
  if (!inside) {
    // the room: its walls, a floor, shelves and what is on them; a third of them have shut for the night
    const deep = 4.2;
    b.shade = 0.3;
    const wallc = as("render", rgb(["#c8b088", "#a8b49c", "#c8a48c", "#b8b0a0"][n % 4]));
    f.rect(a, c, y, G + 4.3, -deep, wallc, { lit: 0.95 * open });
    for (const [v, s] of [[a, 1], [c, -1]]) f.quad([v, y, -deep], [v, y, 0], [v, G + 4.3, 0], [v, G + 4.3, -deep], wallc, [s, 0, 0], { lit: 0.75 * open }); // prettier-ignore
    f.quad([a, y, -deep], [c, y, -deep], [c, y, 0], [a, y, 0], as("timber", rgb("#7a5a3a")), [0, 1, 0], {
      lit: 0.6 * open,
    });
    f.quad([a, G + 4.3, -deep], [c, G + 4.3, -deep], [c, G + 4.3, 0], [a, G + 4.3, 0], wallc, [0, -1, 0], {
      lit: 1.1 * open,
    });
    const wood = as("timber", rgb("#6a4628")),
      R = rng(n * 31 + 5),
      goods = ["#b03a2a", "#d8b04a", "#2f5f8a", "#4a7a4c", "#e0d8c4", "#7a3a5a"];
    for (const h of [1.1, 2.2]) {
      f.box(a + 0.3, c - 0.3, y + h, y + h + 0.06, -deep, -deep + 0.45, wood, { lit: 0.6 * open }, "ft");
      for (let v = a + 0.5; v < c - 0.6; v += lite ? 1.6 : 0.95)
        f.box(
          v,
          v + 0.28 + R() * 0.2,
          y + h + 0.06,
          y + h + 0.3 + R() * 0.35,
          -deep + 0.05,
          -deep + 0.35,
          as("none", mul(rgb(goods[Math.floor(R() * 6)]), 0.7)),
          { lit: 0.85 * open },
          "ft",
        );
    }
    f.box(wa + 0.2, wc - 0.2, y + 0.3, y + 0.7, -1, -0.2, wood, { lit: 0.7 * open }, "ftk");
    for (let v = wa + 0.4; v < wc - 0.5; v += 0.7 + R() * 0.4)
      f.box(
        v,
        v + 0.35 + R() * 0.2,
        y + 0.7,
        y + 1.05 + R() * 0.7,
        -0.85,
        -0.45,
        as("none", mul(rgb(goods[Math.floor(R() * 6)]), 0.75)),
        { lit: 0.95 * open },
        "flrt",
      );
    b.shade = 1;
  }
  if (open === 1) T.lamps.push({ p: f.P(u + w / 2, y + 2.4, 1.6), col: mul(WARM, 1.5), r: 2.2 });
  if (n % 4 < 2) {
    // the awning: a frame, stripes, a valance
    const k = Math.round((c - a) / 0.8),
      s = (c - a) / k,
      A = as("none", mul(rgb(FASCIA[(n * 5) % FASCIA.length]), 1.3)),
      B = as("none", rgb("#d8ceb4"));
    for (let j = 0; j < k; j++) {
      const [p, q] = [a + j * s, a + (j + 1) * s],
        t = j % 2 ? A : B;
      f.quad(
        [p, head + 0.5, 0.18],
        [q, head + 0.5, 0.18],
        [q, head - 0.25, 1.7],
        [p, head - 0.25, 1.7],
        t,
        [0, 1, 0.5],
        { lit: 0.12 },
      );
      f.quad(
        [p, head + 0.47, 0.18],
        [q, head + 0.47, 0.18],
        [q, head - 0.28, 1.7],
        [p, head - 0.28, 1.7],
        t,
        [0, -1, -0.5],
        { lit: 0.5 * open },
      );
      f.quad([p, head - 0.5, 1.7], [q, head - 0.5, 1.7], [q, head - 0.25, 1.7], [p, head - 0.25, 1.7], t, [0, 0, 1], {
        lit: 0.12,
      });
    }
  }
}

// ── the forecourt ──
/** A city bus: ribs, windows with the seats behind them, doors to the kerb; along x, heading `way`. */
function bus(T: Town, x: number, z: number, way: number, col: V3, to: string): void {
  const site = T.ends,
    { b } = site;
  const L = 5.8,
    H = 1.26,
    y = G + 0.36,
    paint = as("steel", col),
    cream = as("steel", rgb("#d8cfb8")),
    black = as("none", [0.02, 0.02, 0.022]),
    ch = as("galv", rgb("#a8a6a0"));
  // (the kerb is on its right hand)
  const kerb = way < 0 ? -1 : 1;
  for (const s of [-1, 1]) {
    const f = new Face(site, x, z + s * H, 0, s);
    const wins: Hole[] = [];
    for (let k = 0; k < 6; k++) {
      const c = -4.4 + k * 1.72;
      const door = s === kerb && (k === (way * s > 0 ? 5 : 0) || k === 3);
      wins.push({ c, w: door ? 1.3 : 1.5, foot: door ? y + 0.08 : y + 1.05, head: y + 2.12 });
    }
    wall(f, -L, L, y, y + 2.45, 0, 0.07, wins, cream, black, {}, 4);
    for (const h of wins) {
      const door = h.foot < y + 0.5;
      site.g.quad([f.P(h.c - h.w / 2, h.foot, -0.04), h.c, 0], [f.P(h.c + h.w / 2, h.foot, -0.04), h.c + 1.2, 0], [f.P(h.c + h.w / 2, h.head, -0.04), h.c + 1.2, 1], [f.P(h.c - h.w / 2, h.head, -0.04), h.c, 1], f.D(0, 0, 1), GLASS.clear); // prettier-ignore
      if (door) f.box(h.c - 0.04, h.c + 0.04, h.foot, h.head, -0.06, 0.02, black, {}, "flr");
      else f.box(h.c - h.w / 2, h.c + h.w / 2, y + 1.68, y + 1.73, -0.05, 0.015, black, {}, "ftb");
    }
    // its colour in a band below the windows, broken at the doors; mouldings
    let at = -L;
    for (const h of [...wins.filter((q) => q.foot < y + 0.5), { c: L + 0.65, w: 1.3 }]) {
      f.box(at, h.c - h.w / 2, y + 0.1, y + 0.9, 0, 0.02, paint, {}, "f");
      f.box(at, h.c - h.w / 2, y + 0.9, y + 0.96, 0, 0.04, ch, {}, "ftb");
      at = h.c + h.w / 2;
    }
    for (const u of [-3.7, 3.5]) {
      // wheels in their arches
      for (let k = 0; k < 6; k++) {
        const [p, q] = [(k / 6) * Math.PI, ((k + 1) / 6) * Math.PI];
        f.quad(
          [u, y + 0.05, 0.025],
          [u + Math.cos(p) * 0.68, y + 0.05 + Math.sin(p) * 0.68, 0.025],
          [u + Math.cos(q) * 0.68, y + 0.05 + Math.sin(q) * 0.68, 0.025],
          [u, y + 0.05, 0.025],
          black,
          [0, 0, 1],
        );
      }
      const p = f.P(u, G + 0.5, 0.06),
        q = f.P(u, G + 0.5, -0.25);
      b.tube(q, p, 0.5, 14, black, { caps: true });
      const c = f.P(u, G + 0.5, 0.075),
        e = f.P(u, G + 0.5, 0.03);
      b.tube(e, c, 0.27, 10, ch, { caps: true });
    }
    // the roof's round shoulder
    f.quad(
      [-L, y + 2.45, 0],
      [L, y + 2.45, 0],
      [L - 0.05, y + 2.72, -0.22],
      [-L + 0.05, y + 2.72, -0.22],
      cream,
      [0, 0.6, 1],
    );
  }
  b.box(x, y + 2.7, z, L * 2 - 0.1, 0.04, H * 2 - 0.4, 0, cream, { faces: "Y" });
  b.box(x, y - 0.02, z, L * 2, 0.02, H * 2, 0, black, { faces: "y" });
  for (const u of [-3, 1.6]) b.box(x + u, y + 2.72, z, 2, 0.28, 1.4, 0, ch);
  for (const e of [-1, 1]) {
    const f = new Face(site, x + e * L, z, e, 0),
      front = e === way;
    const h: Hole = { c: 0, w: 2.2, foot: y + (front ? 0.95 : 1.2), head: y + 2.05 };
    wall(f, -H, H, y, y + 2.72, 0, 0.08, [h], front ? paint : cream, black, {}, 4);
    site.g.quad(
      [f.P(-1.1, h.foot, -0.05), 0, 0],
      [f.P(1.1, h.foot, -0.05), 1.2, 0],
      [f.P(1.1, h.head, -0.05), 1.2, 1],
      [f.P(-1.1, h.head, -0.05), 0, 1],
      f.D(0, 0, 1),
      GLASS.clear,
    );
    if (front) {
      f.box(-0.04, 0.04, h.foot, h.head, -0.06, 0.02, black, {}, "flr");
      f.box(-1, 1, y + 2.15, y + 2.55, 0, 0.05, black);
      letters(f, to, 0, y + 2.23, 0.24, 1.8, 0.05, 0.006, as("none", [1, 0.62, 0.12]), { lit: 1.6 });
      for (const s of [-1, 1])
        (f.b.bar(f.P(s * 1.2, y + 2, 0), f.P(s * 1.5, y + 1.7, 0.35), 0.03, black),
          f.box(s * 1.5 - 0.1, s * 1.5 + 0.1, y + 1.25, y + 1.7, 0.3, 0.38, black));
    }
    f.box(-H, H, y + 0.02, y + 0.26, 0, 0.12, black);
    for (const s of [-1, 1]) {
      f.box(
        s * 0.88 - 0.17,
        s * 0.88 + 0.17,
        y + 0.42,
        y + 0.68,
        0,
        0.05,
        front ? as("none", [0.8, 0.76, 0.66]) : as("none", [0.45, 0.02, 0.012]),
        { lit: front ? 1.6 : 1.2 },
      );
      T.lights.push({ p0: f.P(s * 0.88, y + 0.55, 0.1), col: front ? [1.5, 1.3, 1] : [1.6, 0.08, 0.04], size: 0.5 });
    }
  }
  // inside: a floor, seats two and two, a strip of light, poles
  b.shade = 0.4;
  b.box(x, y + 0.06, z, L * 2 - 0.2, 0.02, H * 2 - 0.1, 0, as("steel", rgb("#5a5650")), { faces: "Y", lit: 0.7 });
  b.box(x, y + 2.4, z, L * 2 - 0.2, 0.02, H * 2 - 0.1, 0, cream, { faces: "y", lit: 0.9 });
  const seat = as("none", rgb("#7a2c26"));
  for (let k = 0; k < 9; k++)
    for (const s of [-0.78, 0.78]) {
      const sx = x - way * (3.6 - k * 0.86) * -1;
      b.box(sx, y + 0.35, z + s, 0.45, 0.14, 0.8, 0, seat, { lit: 0.7 });
      b.box(sx - way * 0.22, y + 0.4, z + s, 0.08, 0.75, 0.8, 0, seat, { lit: 0.7 });
    }
  b.box(x, y + 2.32, z, L * 1.7, 0.05, 0.16, 0, mul([0.95, 0.97, 1], 1.6), { emit: true, faces: "xXzZy" });
  for (const u of [-2.6, 0.2, 2.6])
    b.bar([x + u, y + 0.1, z + 0.3], [x + u, y + 2.4, z + 0.3], 0.025, as("steel", rgb("#c89a48")));
  b.shade = 1;
}

/** Where one waits for a bus: four posts, glass at the back and one end, a bench, a lit map. */
function shelter(T: Town, x: number, z: number): void {
  const site = T.ends,
    { b } = site;
  const iron = as("steel", rgb("#2a3a34"));
  for (const u of [-2.2, 0, 2.2]) b.box(x + u, G, z - 0.7, 0.1, 2.5, 0.1, 0, iron);
  for (const u of [-2.2, 2.2]) b.box(x + u, G, z + 0.6, 0.1, 2.5, 0.1, 0, iron);
  b.box(x, G + 2.5, z, 5, 0.14, 1.9, 0, iron, { faces: "xXzZYy" });
  b.box(x, G + 0.25, z - 0.7, 4.4, 0.08, 0.08, 0, iron);
  for (const s of [-1, 1]) {
    const f = new Face(site, x, z - 0.7, 0, s);
    site.g.quad([f.P(-2.15, G + 0.33, 0), 0, 0], [f.P(2.15, G + 0.33, 0), 4.3, 0], [f.P(2.15, G + 2.5, 0), 4.3, 2], [f.P(-2.15, G + 2.5, 0), 0, 2], f.D(0, 0, 1), GLASS.clear); // prettier-ignore
  }
  b.box(x - 0.6, G + 0.45, z - 0.35, 2.4, 0.07, 0.42, 0, as("timber", rgb("#8a6440")));
  for (const u of [-1.6, 0.4]) b.box(x + u, G, z - 0.35, 0.08, 0.45, 0.36, 0, iron);
  b.box(x + 1.55, G + 0.8, z - 0.62, 0.95, 1.4, 0.07, 0, iron);
  b.box(x + 1.55, G + 0.86, z - 0.58, 0.83, 1.28, 0.03, 0, as("none", rgb("#e4dabc")), { faces: "Z", lit: 1.1 });
  const f = new Face(site, x + 1.55, z - 0.562, 0, 1),
    line = as("none", rgb("#a8322a"));
  for (const [a, y0, c, y1] of [[-0.3, 1.1, -0.1, 1.5], [-0.1, 1.5, 0.15, 1.4], [0.15, 1.4, 0.3, 1.9], [-0.1, 1.5, -0.2, 2]]) f.strip(a, G + y0, c, G + y1, 0.04, 0, 0.004, line, { lit: 0.8 }, false); // prettier-ignore
  b.box(x, G + 2.44, z, 3.6, 0.05, 0.12, 0, mul([0.95, 0.97, 1], 1.6), { emit: true, faces: "xXzZy" });
  T.lamps.push({ p: [x, G + 2.2, z], col: mul([0.95, 0.97, 1], 1.5), r: 1.8 });
}

/** Tufts of flowers over a bed, a colour to each stretch of it. */
function flowers(b: Builder, R: () => number, n: number, at: (u: number, v: number) => [number, number]): void {
  const petals = ["#a8382c", "#d0a040", "#d2c8b4", "#94506e"].map((h) => as("none", rgb(h))),
    green = as("leaf", rgb("#46602f"));
  for (let k = 0; k < n; k++) {
    const u = R(),
      [x, z] = at(u, R()),
      r = 0.12 + R() * 0.09,
      y = G + 0.18,
      h = 0.2 + R() * 0.14;
    b.lathe(x, z, [[r * 1.5, y], [r * 0.7, y + h]], 4, green); // prettier-ignore
    b.lathe(x, z, [[r, y + h * 0.75], [0.02, y + h + 0.1]], 5, petals[Math.floor(u * 6) % 4]); // prettier-ignore
  }
}

const BEDS: [number, number][] = [[-74, -30], [2, 34], [40, 70]]; // prettier-ignore
/** Its lamps. */
const SQUARE = BEDS.flatMap(([z0, z1]) => [z0 - 1.2, z1 + 1.2].flatMap((z) => [92.3, 107.7].map((x) => [x, z])));
/** The square on the avenue's side, before the arcade: lawns in kerbs with hedges and flowers, benches, lamps, a drinking fountain. */
function westSquare(T: Town): void {
  const { west: site, lights, lamps, lite } = T,
    { b } = site;
  const R = rng(5120);
  const stone = hewn("#dfcaae"),
    iron = as("steel", rgb("#1e2a26")),
    wood = as("timber", rgb("#7a5636"));
  const [x0, x1] = [93.5, 106.5],
    xm = 100;
  for (const [z0, z1] of BEDS) {
    for (let z = z0; z < z1 - 1; z += (z1 - z0) / 4) b.quad([x0, G + 0.16, z], [x1, G + 0.16, z], [x1, G + 0.16, z + (z1 - z0) / 4], [x0, G + 0.16, z + (z1 - z0) / 4], as("grass", rgb("#6f7f44")), [0, 1, 0], { sub: 8 }); // prettier-ignore
    for (const x of [x0, x1]) b.box(x, G, (z0 + z1) / 2, 0.25, 0.24, z1 - z0, 0, stone);
    for (const z of [z0, z1]) b.box(xm, G, z, x1 - x0 + 0.25, 0.24, 0.25, 0, stone);
    for (const x of [x0 + 1, x1 - 1]) b.box(x, G + 0.14, (z0 + z1) / 2, 0.8, 0.8, z1 - z0 - 2, 0, as("leaf", rgb("#3f5a30")), { sub: 8 }); // prettier-ignore
    b.box(xm, G + 0.16, (z0 + z1) / 2, 2, 0.05, z1 - z0 - 10, 0, as("terrace", rgb("#4a3a2a")), { faces: "Y" });
    flowers(b, R, lite ? 30 : 150, (u, v) => [xm - 0.9 + v * 1.8, z0 + 5.2 + u * (z1 - z0 - 10.4)]);
    for (const z of [z0 + 2.8, z1 - 2.8])
      b.cards.push(treeCard([xm, G + 0.1, z], 5.5 + R() * 1.5, 2 + Math.floor(R() * 2), R));
    for (const z of [z0 + 8, z1 - 8]) {
      for (const e of [-0.8, 0.8]) b.box(x0 - 1, G, z + e, 0.5, 0.44, 0.12, 0, iron);
      b.box(x0 - 1, G + 0.44, z, 0.52, 0.07, 2, 0, wood);
      b.box(x0 - 0.76, G + 0.55, z, 0.06, 0.42, 2, 0, wood);
    }
    for (const z of [z0 - 1.2, z1 + 1.2])
      for (const x of [x0 - 1.2, x1 + 1.2]) {
        b.lathe(x, z, [[0.34, G], [0.34, G + 0.5], [0.16, G + 0.8], [0.13, G + 1.6], [0.09, G + 4.2]], 8, iron); // prettier-ignore
        b.lathe(x, z, [[0.06, G + 4.2], [0.26, G + 4.4], [0.28, G + 4.58], [0.1, G + 4.8]], 8, GLOBE, { lit: 3.2 }); // prettier-ignore
        lamps.push({ p: [x, G + 4.4, z], col: mul(WARM, 1.6), r: 3.2 });
        lights.push({ p0: [x, G + 4.5, z], col: mul(WARM, 0.8), size: 1.4 });
      }
  }
  b.lathe(xm, -14, [[1.5, G], [1.5, G + 0.2], [0.5, G + 0.35], [0.36, G + 0.6], [0.32, G + 1.1], [0.75, G + 1.35], [0.75, G + 1.45], [0.62, G + 1.38]], lite ? 8 : 14, stone); // prettier-ignore
}

function forecourt(T: Town): void {
  const { ends: site, lights, lamps, lite } = T,
    { b } = site;
  const R = rng(4417);
  const stone = hewn("#dfcaae"),
    paving = as("paving", rgb("#9c9484")),
    iron = as("steel", rgb("#1e2a26")),
    grass = as("grass", rgb("#6f7f44")),
    hedge = as("leaf", rgb("#3f5a30"));
  const flat = (x0: number, x1: number, z0: number, z1: number, y: number, c: V3, sub = 10) => b.quad([x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1], c, [0, 1, 0], { sub }); // prettier-ignore
  // between the drive and the street: a square of its own on the portico's axis
  const [z0, z1] = [119.2, 133.2],
    zm = 126.2;
  flat(-52, 52, z0, z1, G + 0.03, paving);
  for (const s of [-1, 1]) {
    // a lawn in a kerb, a clipped hedge round it, a bed of colour along the middle, two trees
    const [a, c] = s < 0 ? [-48, -12] : [12, 48];
    flat(a, c, z0 + 1.4, z1 - 1.4, G + 0.16, grass, 8);
    for (const [p, q, r, t] of [[a - 0.2, c + 0.2, z0 + 1.2, z0 + 1.45], [a - 0.2, c + 0.2, z1 - 1.45, z1 - 1.2], [a - 0.2, a + 0.05, z0 + 1.2, z1 - 1.2], [c - 0.05, c + 0.2, z0 + 1.2, z1 - 1.2]]) b.box((p + q) / 2, G, (r + t) / 2, q - p, 0.24, t - r, 0, stone); // prettier-ignore
    for (const [p, q, r, t] of [[a + 0.6, c - 0.6, z0 + 2, z0 + 2.8], [a + 0.6, c - 0.6, z1 - 2.8, z1 - 2]]) b.box((p + q) / 2, G + 0.14, (r + t) / 2, q - p, 0.8, t - r, 0, hedge, { sub: 8 }); // prettier-ignore
    flat(a + 5, c - 5, zm - 0.9, zm + 0.9, G + 0.2, as("terrace", rgb("#4a3a2a")));
    flowers(b, R, lite ? 50 : 210, (u, v) => [a + 5.2 + u * (c - a - 10.4), zm - 0.8 + v * 1.6]);
    for (const q of [a + 4, c - 4])
      b.cards.push(treeCard([q, G + 0.1, zm + (R() - 0.5) * 2], 7.5 + R() * 2, 2 + Math.floor(R() * 2), R));
    // benches that look at the portico
    for (const q of [a + 11, c - 11]) {
      for (const e of [-0.8, 0.8]) b.box(q + e, G, z0 + 0.6, 0.12, 0.44, 0.5, 0, iron);
      b.box(q, G + 0.44, z0 + 0.6, 2, 0.07, 0.52, 0, as("timber", rgb("#7a5636")));
      b.box(q, G + 0.55, z0 + 0.86, 2, 0.42, 0.06, 0, as("timber", rgb("#7a5636")));
    }
  }
  // the fountain in the middle: a basin one sits on, a bowl on a stem, water that stands in both
  mould(b, { x0: -4.6, x1: 4.6, z0: zm - 4.6, z1: zm + 4.6 }, [[1.2, G], [1.2, G + 0.18], [0.8, G + 0.18], [0.8, G + 0.36], [0.4, G + 0.36]], stone, {}); // prettier-ignore
  const seg = lite ? 14 : 28;
  b.lathe(0, zm, [[4.7, G + 0.3], [4.7, G + 0.95], [4.95, G + 1], [4.95, G + 1.16], [4.2, G + 1.16], [4.2, G + 0.4]], seg, stone); // prettier-ignore
  flat(-5, 5, zm - 5, zm + 5, G + 0.35, stone);
  b.lathe(0, zm, [[0.9, G + 0.4], [0.7, G + 0.9], [0.42, G + 1.3], [0.36, G + 2.2], [0.6, G + 2.5], [1.9, G + 3], [2.05, G + 3.16], [1.8, G + 3.16], [1.7, G + 3]], lite ? 10 : 18, stone); // prettier-ignore
  // a second, smaller bowl over it; ribs under both
  b.lathe(0, zm, [[0.42, G + 3], [0.26, G + 3.25], [0.2, G + 3.7], [0.26, G + 4], [0.62, G + 4.2], [1.0, G + 4.45], [1.06, G + 4.56], [0.92, G + 4.56], [0.86, G + 4.46]], lite ? 10 : 20, stone); // prettier-ignore
  for (let k = 0; k < (lite ? 0 : 16); k++) {
    const a = (k / 16) * Math.PI * 2,
      p = (r: number, y: number): V3 => [Math.cos(a) * r, G + y, zm + Math.sin(a) * r];
    b.bar(p(0.62, 2.5), p(1.88, 2.97), 0.06, stone);
    b.bar(p(0.62, 4.18), p(0.99, 4.42), 0.035, stone);
  }
  const at = (r: number, y: number, a: number): V3 => [Math.cos(a) * r, G + y, zm + Math.sin(a) * r];
  const turn = (k: number, n: number) => (k / n) * Math.PI * 2;
  for (const [r, y] of [[4.25, 0.98], [1.78, 3.1], [0.9, 4.5]]) // prettier-ignore
    for (let k = 0; k < seg; k++) site.g.tri([at(0, y, 0), 0, 0], [at(r, y, turn(k, seg)), 0, 0], [at(r, y, turn(k + 1, seg)), 0, 0], [0, 1, 0], GLASS.water); // prettier-ignore
  // the water: over the lip of one bowl into the next, and a crown of jets that falls back into the top one
  const drop = (line: [number, number][], a0: number, a1: number, w: number) => {
    for (let i = 0; i < line.length - 1; i++) {
      const [[r0, y0], [r1, y1]] = [line[i], line[i + 1]],
        m = (a0 + a1) / 2;
      for (const s of [-1, 1]) site.g.quad([at(r0, y0, a0), 0, y0], [at(r0, y0, a1), w, y0], [at(r1, y1, a1), w, y1], [at(r1, y1, a0), 0, y1], [Math.cos(m) * s, 0.1, Math.sin(m) * s], GLASS.fall); // prettier-ignore
    }
  };
  for (let k = 0; k < seg; k++) {
    drop([[1.07, 4.55], [1.16, 4.35], [1.24, 3.9], [1.3, 3.1]], turn(k, seg), turn(k + 1, seg), 0.27); // prettier-ignore
    drop([[2.06, 3.15], [2.2, 2.9], [2.32, 2.2], [2.42, 0.98]], turn(k, seg), turn(k + 1, seg), 0.5); // prettier-ignore
  }
  for (let k = 0; k < (lite ? 6 : 12); k++) {
    const a = turn(k, lite ? 6 : 12);
    drop(Array.from({ length: 8 }, (_, i): [number, number] => [0.05 + 0.095 * i, 4.5 + 5.2 * (i / 7) * (1.02 - i / 7)]), a - 0.09, a + 0.09, 0.1); // prettier-ignore
  }
  for (let k = 0; k < 4; k++) {
    const a = (k / 4) * Math.PI * 2 + 0.78;
    lamps.push({ p: [Math.cos(a) * 3, G + 1.3, zm + Math.sin(a) * 3], col: mul([0.9, 0.95, 1], 1.5), r: 1.5 });
  }
  // lamp standards in pairs: a fluted post, an arm each way, globes
  for (const x of [-46, -30, -9, 9, 30, 46])
    for (const z of [z0 - 0.1, z1 - 0.7]) {
      b.lathe(x, z, [[0.34, G], [0.34, G + 0.5], [0.16, G + 0.8], [0.13, G + 1.6], [0.09, G + 4.2]], 8, iron); // prettier-ignore
      b.bar([x - 0.6, G + 4.1, z], [x + 0.6, G + 4.1, z], 0.05, iron);
      for (const e of [-0.6, 0, 0.6]) {
        const y = G + (e ? 4.2 : 4.6);
        b.lathe(x + e, z, [[0.06, y], [0.22, y + 0.16], [0.24, y + 0.32], [0.1, y + 0.5]], 7, GLOBE, { lit: 3.2 }); // prettier-ignore
      }
      lamps.push({ p: [x, G + 4.4, z], col: mul(WARM, 1.5), r: 3.2 });
      lights.push({ p0: [x, G + 4.6, z], col: mul(WARM, 0.9), size: 1.6 });
    }
  // bollards along the drive, a crossing's posts, bins, a board with the way to the trams
  for (let x = -60; x <= 60; x += 4) if (Math.abs(x) > 6) b.lathe(x, 119, [[0.13, G], [0.1, G + 0.8], [0.15, G + 0.86], [0.02, G + 1]], 7, iron); // prettier-ignore
  for (const x of [-53.5, -20, 20, 53.5]) (b.lathe(x, 104.4, [[0.3, G], [0.34, G + 0.85], [0.2, G + 0.95]], 8, iron), b.box(x, G + 0.95, 104.4, 0.34, 0.03, 0.34, 0, iron)); // prettier-ignore
  for (const [x, w] of [
    [-56, "TAXI"],
    [40, "BUSES"],
  ] as [number, string][]) {
    const z = w === "TAXI" ? 104.6 : 132.6;
    b.lathe(x, z, [[0.07, G], [0.06, G + 3]], 6, iron); // prettier-ignore
    for (const s of [-1, 1]) {
      const f = new Face(site, x, z + s * 0.06, 0, s);
      f.box(-0.9, 0.9, G + 2.5, G + 3.15, 0, 0.05, as("none", rgb(w === "TAXI" ? "#d8a41c" : "#1f4a78")), { lit: 0.7 });
      letters(f, w, 0, G + 2.64, 0.36, 1.5, 0.05, 0.01, as("none", rgb(w === "TAXI" ? "#16120c" : "#f0ead8")), {
        lit: w === "TAXI" ? 0 : 1,
      });
    }
  }
  // the rank: taxis of every make, none quite in line; people dropped off; a van with somebody's trunks
  const taxi = (x: number, z: number, i: number, body: CityCar["body"]) =>
    T.near.push({ body, p0: [x, G, z], p1: [x - 1, G, z + (R() - 0.5) * 0.06], speed: 0, phase: 0, paint: mul(TAXI, 0.85 + R() * 0.25), has: body === "saloon" ? 1 : body === "estate" ? 3 : 1, wheel: i % 4, plate: i, dirt: 0.12 + R() * 0.5, lamps: i % 3 === 0 ? 1 : 0.35 }); // prettier-ignore
  for (const [i, body] of (["saloon", "estate", "saloon", "suv", "saloon", "hatch", "estate"] as const).entries()) {
    const x = -48 + i * 6.1 + R() * 1.1;
    taxi(x, 107 + R() * 0.25, i, body);
    lights.push({ p0: [x, G + 1.62, 107.1], col: mul([1, 0.8, 0.4], 0.35), size: 0.6 });
  }
  const other = (x: number, z: number, way: number, body: CityCar["body"], paint: V3, i: number) =>
    T.near.push({ body, p0: [x, G, z], p1: [x + way, G, z + 0.02], speed: 0, phase: 0, paint, has: body === "van" ? 8 : body === "suv" ? 2 : 0, second: [0.02, 0.12, 0.42], firm: 2, wheel: i, plate: 7 - i, dirt: 0.2 + 0.1 * i, lamps: i % 2 ? 1 : 0 }); // prettier-ignore
  other(8, 107.2, -1, "suv", [0.014, 0.015, 0.017], 0);
  other(18.6, 107.3, -1, "saloon", [0.34, 0.018, 0.016], 1);
  other(29, 107.1, -1, "van", [0.52, 0.52, 0.5], 2);
  other(52, 107.2, -1, "hatch", [0.045, 0.14, 0.3], 3);
  other(-22, 116.6, 1, "pickup", [0.02, 0.075, 0.05], 0);
  other(-9, 116.8, 1, "estate", [0.36, 0.37, 0.38], 1);
  other(24, 116.7, 1, "saloon", [0.33, 0.27, 0.18], 2);
  // buses at the kerb of the street
  bus(T, 28, 135.4, -1, rgb("#8a2a22"), "DOWNTOWN");
  bus(T, 43, 135.4, -1, rgb("#23506a"), "KENSINGTON");
  bus(T, -30, 135.4, -1, rgb("#2f5a3c"), "BANFF");
  for (const x of [24, 40, -34]) shelter(T, x, 131.6);
  // people: at the doors, at the rank, on the square, at the stops
  for (const [x, z, k, w] of [
    [0, 100, 7, 26],
    [-34, 104.4, 6, 30],
    [6, 121, 5, 60],
    [28, 132.4, 5, 16],
    [-32, 132.4, 3, 8],
  ] as [number, number, number, number][])
    // prettier-ignore
    for (let i = 0; i < k; i++) {
      const px = x + (R() - 0.5) * w,
        pz = z + (R() - 0.5) * 1.4;
      b.cards.push(guest([px, pz < 101 && Math.abs(px) < 31 ? G + 0.02 + 0.314 * Math.max(0, Math.min(7, Math.floor((100.6 - pz) / 0.55))) : G + 0.02, pz], R, Math.floor(R() * 6), [0.45, 0.33, 0.2])); // prettier-ignore
    }
  // flags round the square
  for (const [x, a, c2] of [
    [-54, "#8a2a22", "#e0d6bc"],
    [54, "#23506a", "#e0d6bc"],
  ] as [number, string, string][]) {
    b.lathe(x, zm, [[0.5, G], [0.5, G + 0.5], [0.12, G + 0.7], [0.06, G + 11]], 8, as("steel", rgb("#c8c4b8"))); // prettier-ignore
    flag(site, x, G + 10.8, zm, 3.6, 2, rgb(a), rgb(c2));
  }
}

/** Behind the terminal: the staff's car park, a park with paths as far as the next street. */
function south(T: Town): void {
  const { ends: site, lights, lamps, lite } = T,
    { b } = site;
  const R = rng(991);
  const flat = (x0: number, x1: number, z0: number, z1: number, y: number, c: V3, sub = 14) => b.quad([x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1], c, [0, 1, 0], { sub }); // prettier-ignore
  const white = as("none", rgb("#b8b4a8"));
  flat(-79, 79, -178, -84, G - 0.03, as("paving", rgb("#8c8676")));
  flat(-70, 70, -142, -96, G, as("asphalt", rgb("#57575a")));
  mould(b, { x0: -70, x1: 70, z0: -142, z1: -96 }, [[0, G], [0, G + 0.14], [0.3, G + 0.14], [0.3, G - 0.03]], as("concrete", rgb("#a09a8c")), {}); // prettier-ignore
  const kinds: CityCar["body"][] = ["saloon", "hatch", "pickup", "estate", "suv", "van"];
  const paint: V3[] = [[0.52, 0.52, 0.5], [0.36, 0.37, 0.38], [0.13, 0.135, 0.145], [0.018, 0.045, 0.14], [0.34, 0.018, 0.016], [0.045, 0.14, 0.3], [0.33, 0.27, 0.18]]; // prettier-ignore
  let n = 0;
  for (const [z, way] of [
    [-99.5, 1],
    [-116, -1],
    [-121.6, 1],
    [-138.5, -1],
  ]) {
    for (let x = -66; x <= 66; x += 3) {
      flat(x - 0.06, x + 0.06, z - 2.6, z + 2.6, G + 0.012, white, 30);
      if (x < 66 && R() < (lite ? 0.25 : 0.5)) {
        const i = n++;
        T.near.push({ body: kinds[(i * 5 + (i >> 2)) % 6], p0: [x + 1.5 + (R() - 0.5) * 0.3, G, z + (R() - 0.5) * 0.5], p1: [x + 1.5, G, z + way * 9], speed: 0, phase: 0, paint: paint[(i * 3) % 7], wheel: i % 4, plate: i % 8, firm: i % 4, second: [0.03, 0.16, 0.06], has: i % 5 === 3 ? 2 : 0, dirt: 0.1 + R() * 0.6 }); // prettier-ignore
      }
    }
  }
  flat(-68, 68, -119.1, -118.5, G + 0.15, as("concrete", rgb("#a09a8c")));
  for (const x of [-60, -30, 0, 30, 60]) {
    b.lathe(x, -118.8, [[0.2, G], [0.11, G + 8]], 7, as("galv", rgb("#4a4e50"))); // prettier-ignore
    for (const s of [-1, 1]) {
      b.bar([x, G + 7.9, -118.8], [x, G + 8.2, -118.8 + s * 1.5], 0.05, as("galv", rgb("#4a4e50")));
      b.box(x, G + 8.1, -118.8 + s * 1.7, 0.4, 0.14, 0.9, 0, as("galv", rgb("#4a4e50")));
      b.box(x, G + 8.04, -118.8 + s * 1.7, 0.3, 0.06, 0.7, 0, mul(WARM, 1.9), { emit: true, faces: "xXzZy" });
      lights.push({ p0: [x, G + 8, -118.8 + s * 1.7], col: mul(WARM, 1), size: 1.1 });
    }
    lamps.push({ p: [x, G + 7.5, -118.8], col: mul([1, 0.86, 0.66], 7), r: 6.5 });
  }
  // the park: grass, a cross of paths, trees, a wall with urns along it
  flat(-79, 60, -420, -178, G - 0.05, as("grass", rgb("#7a8450")), 24);
  for (const [a, c, d, e] of [
    [-79, 60, -212, -208],
    [-12, -8, -420, -178],
    [-79, 60, -300, -296],
  ])
    flat(a, c, d, e, G - 0.03, as("gravel", rgb("#a89c80")), 30);
  const f = new Face(site, 0, -178, 0, 1);
  for (const [a, c] of [
    [-79, -13],
    [-7, 60],
  ])
    balustrade(f, a, c, G - 0.05, 1.1, 0, as("render", rgb("#b5a88c")), 0);
  for (let i = 0; i < (lite ? 16 : 52); i++) {
    const [x, z] = [-76 + R() * 130, -400 + R() * 218];
    if (Math.abs(x + 10) < 5 || Math.abs(z + 210) < 5 || Math.abs(z + 298) < 5) continue;
    b.cards.push(treeCard([x, G - 0.05, z], 8 + R() * 6, 2 + Math.floor(R() * 2), R));
  }
  for (let x = -74; x < 76; x += 12.4) b.cards.push(treeCard([x, G, -93.6], 6 + R() * 2, 2 + Math.floor(R() * 2), R));
}
