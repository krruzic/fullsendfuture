// The ordinary cars that stand about in the arenas (parkedAt.ts: where, which, what colour; tools/parkedcars.py: six
// bodies and the atlas they share; docs/handoff/parkedcars.md). A draw a body for the near ones and one for the far ones,
// instanced per view as the trees are (edgeMarks.ts Batch); what an instance has not got (a taxi's sign, roof rails) is
// folded away in the vertex shader. The atlas says what a spot is made of; paint, glass, lamps, rubber and dirt are made
// here, in three.js's lit material with the scene passes (gfx/lit.ts): the key light with its shadows, headlights and
// blasts as on the players' cars, and the light map's light at the nose and at the tail. The shade they throw, and what the
// depth pass knows of them, is one plain mesh of the far bodies.
import * as THREE from "three";
import type { Arena } from "../sim/arena.ts";
import { assetUrl, dressing } from "./assets.ts";
import { RAW } from "./caps.ts";
import { ENV_LIGHT, gameEnvNow, LOCAL_LIGHT } from "./carPaint.ts";
import { DAY_U } from "./day/relight.ts";
import type { DayState } from "./day/state.ts";
import { STRIDE } from "./edgeLamps.ts";
import { Batch } from "./edgeMarks.ts";
import { litBy } from "./gfx/lit.ts";
import { loadImage } from "./images.ts";
import type { Lightmap } from "./lightmap.ts";
import { noiseTexture } from "./noise.ts";
import { type Body, parkedCars, type ParkedCar } from "./parkedAt.ts";
import type { Theme } from "./themes.ts";

/** Metres (at a full view's 60 degrees) past which the far body stands in. */
const NEAR = 24;
/** The atlas's rows of pictures (tools/parkedcars.py WHEELS, PLATES, BRANDS), in its 2048 px. */
const CELL = 304 / 2048,
  PLATE = 178 / 2048;

type Head = Record<Body, { near: [number, number, number]; far: [number, number, number] }>;

/** One mesh out of the file: the place in mm (the shader's), what it belongs to, normal, uv. */
function meshOf(file: ArrayBuffer, base: number, [at, nv, ni]: [number, number, number]): THREE.BufferGeometry {
  const o = base + at;
  const p = new Int16Array(file, o, nv * 4),
    pos = new Float32Array(nv * 3),
    kind = new Float32Array(nv);
  for (let i = 0; i < nv; i++) {
    for (let k = 0; k < 3; k++) pos[i * 3 + k] = p[i * 4 + k] / 1000;
    kind[i] = p[i * 4 + 3];
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  g.setAttribute("aKind", new THREE.BufferAttribute(kind, 1));
  g.setAttribute("normal", new THREE.BufferAttribute(new Int8Array(file, o + nv * 8, nv * 4), 4, true));
  g.setAttribute("uv", new THREE.BufferAttribute(new Uint16Array(file, o + nv * 12, nv * 2), 2, true));
  g.setIndex(new THREE.BufferAttribute(new Uint16Array(file, o + nv * 16, ni), 1));
  return g;
}

const INSTANCE = /* glsl */ `
attribute vec4 i0; // foot, turn
attribute vec4 i1; // paint, dirt
attribute vec4 i2; // light at its nose, wheel
attribute vec4 i3; // light at its tail, plate
attribute vec4 i4; // where that comes from, its lamps
attribute vec4 i5; // lettering, what it has + 64 firm
mat3 turned() { float c = cos(i0.w), s = sin(i0.w); return mat3(c, 0.0, -s, 0.0, 1.0, 0.0, s, 0.0, c); }`;

function material(u: Record<string, THREE.IUniform>): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ envMap: gameEnvNow(), envMapIntensity: 0.9 });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
        ${INSTANCE}
        attribute float aKind;
        varying vec2 vAt; varying vec3 vLP; varying vec3 vLight;
        flat varying vec4 vPaint; flat varying vec3 vSecond; flat varying vec3 vFrom; flat varying vec2 vOwn;`,
      )
      .replace(
        "#include <beginnormal_vertex>",
        `mat3 T = turned();
        vec3 objectNormal = T * normal;`,
      )
      .replace(
        "#include <begin_vertex>",
        `float row = floor(aKind / 16.0 + 0.01), part = aKind - row * 16.0, firm = floor(i5.w / 64.0 + 0.001);
        int has = int(i5.w - firm * 64.0 + 0.5);
        bool there = part < 0.5 || (has >> int(part - 0.5) & 1) == 1;
        vLP = position;
        vec3 transformed = i0.xyz + (there ? T * position : vec3(0.0));
        vAt = uv;
        if (row > 2.5) vAt += vec2(mod(firm, 2.0), floor(firm * 0.5) * 0.5) * ${CELL.toFixed(6)};
        else if (row > 1.5) vAt.x += i3.w * ${PLATE.toFixed(6)};
        else if (row > 0.5) vAt += vec2(mod(i2.w, 2.0), floor(i2.w * 0.5)) * ${CELL.toFixed(6)};
        vPaint = i1; vSecond = i5.rgb; vFrom = i4.xyz;
        vOwn = vec2(i4.w, fract(i0.x * 0.37 + i0.z * 0.73));
        vLight = mix(i3.rgb, i2.rgb, smoothstep(-2.0, 2.0, position.z));`,
      );
    sh.fragmentShader = sh.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        uniform mediump sampler2D tCar; uniform mediump sampler2D tNoise; uniform float uLevel; uniform vec4 dyLamp;
        varying vec2 vAt; varying vec3 vLP; varying vec3 vLight;
        flat varying vec4 vPaint; flat varying vec3 vSecond; flat varying vec3 vFrom; flat varying vec2 vOwn;
        const float uEnvLocal = 1.0, uEnvDiff = 0.0;
        // (carPaint.ts's names for them; uBurn: what has no shine)
        mediump vec3 uLocal; vec3 uToward; mediump float uBurn;
        mediump float paintW, glassW, lampW, shineW, roughW;`,
      )
      .replace(
        "#include <map_fragment>",
        `mediump vec4 A = texture2D(tCar, vAt);
        mediump float second = min(A.g, A.b);
        paintW = A.g - second; glassW = A.b - second; lampW = A.a;
        mediump float other = max(1.0 - paintW - glassW - second - lampW, 0.0);
        bool nose = vLP.z > 0.0;
        diffuseColor.rgb = paintW * A.r * vPaint.rgb + second * A.r * vSecond + glassW * A.r * vec3(0.022, 0.027, 0.032)
          + lampW * A.r * (nose ? vec3(0.42, 0.44, 0.47) : vec3(0.3, 0.012, 0.01)) + other * A.r * A.r * vec3(0.8);
        // thrown up from the road along the sills and behind the wheels; settled on what lies flat, where it has stood long
        mediump float n0 = texture2D(tNoise, vec2(vLP.z + vLP.x * 0.8, vLP.y) * vec2(0.31, 0.45) + vOwn.y).g, n1 = texture2D(tNoise, vLP.zx * vec2(0.23, 0.4) + vOwn.y * 3.0).r;
        mediump float low = smoothstep(0.35 + 0.75 * n0, 0.12, vLP.y);
        mediump float up = dot(normalize(vNormal), (viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
        mediump float lies = smoothstep(0.45, 0.9, vPaint.a) * smoothstep(0.25, 0.7, n1) * (0.3 + 0.7 * smoothstep(0.1, 0.8, up));
        mediump float dirt = clamp(low * (0.25 + vPaint.a) + lies * 0.75, 0.0, 0.8) * (1.0 - 0.5 * lampW - 0.4 * other);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.13, 0.105, 0.078), dirt);
        shineW = (paintW + second + glassW + lampW + other * smoothstep(0.6, 0.85, A.r) * 0.6) * (1.0 - dirt);
        roughW = mix(mix(0.8, 0.24, clamp(shineW, 0.0, 1.0)), 0.07, glassW * (1.0 - dirt));
        uBurn = 1.0 - clamp(shineW, 0.0, 1.0);
        // (darker toward the ground, darkest under it)
        mediump float open = mix(0.3, 1.0, smoothstep(0.0, 0.62, vLP.y));
        uLocal = vLight;
        uToward = vFrom;`,
      )
      .replace("#include <roughnessmap_fragment>", "float roughnessFactor = roughW;")
      .replace(
        "#include <emissivemap_fragment>",
        `#include <emissivemap_fragment>
        totalEmissiveRadiance += lampW * A.r * A.r * vOwn.x * dyLamp.x * uLevel * (nose ? vec3(1.9, 1.7, 1.35) : vec3(1.1, 0.03, 0.015));`,
      )
      .replace(
        "#include <lights_physical_fragment>",
        `#include <lights_physical_fragment>
        material.specularColorBlended = mix(material.specularColorBlended * mix(0.3, 1.25, 1.0 - uBurn), vec3(0.11), glassW * (1.0 - dirt));
        material.specularF90 = mix(0.2, 1.0, 1.0 - uBurn);`,
      )
      .replace("#include <lights_fragment_maps>", `${ENV_LIGHT}\nradiance *= open;`)
      .replace("#include <lights_fragment_end>", `${LOCAL_LIGHT}\nreflectedLight.indirectDiffuse *= open;`);
  };
  m.customProgramCacheKey = () => "parked";
  litBy(m);
  return m;
}

/** The soft dark under one: the light map has the old body's, wider and fainter. */
function groundShade(): THREE.ShaderMaterial {
  const m = new THREE.ShaderMaterial({
    vertexShader: `${INSTANCE}
      varying vec2 vQ; varying float vD;
      void main() { vQ = position.xz; vec4 mv = viewMatrix * vec4(i0.xyz + turned() * position, 1.0); vD = -mv.z; gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `${RAW}varying vec2 vQ; varying float vD;
      void main() {
        vec2 q = abs(vQ) - vec2(0.62, 1.95);
        float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0);
        gl_FragColor = vec4(vec3(1.0 - 0.72 * smoothstep(0.42, -0.25, d) * smoothstep(90.0, 50.0, vD)), 1.0);
      }`,
    transparent: true,
    depthWrite: false,
    blending: THREE.CustomBlending,
    blendSrc: THREE.DstColorFactor,
    blendDst: THREE.ZeroFactor,
    blendEquation: THREE.AddEquation,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  m.userData.day = "none";
  return m;
}
function plate(): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  const [x, z, y] = [1.1, 2.45, 0.015];
  g.setAttribute("position", new THREE.Float32BufferAttribute([-x, y, -z, -x, y, z, x, y, z, x, y, -z], 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  return g;
}

/** All of them as the far body, a finger's breadth inside what is drawn, with nothing any of them has on it. */
function casterMesh(cars: ParkedCar[], far: (b: Body) => THREE.BufferGeometry): THREE.Mesh {
  const pos: number[] = [];
  for (const c of cars) {
    const g = far(c.body),
      { position: p, normal: n, aKind: k } = g.attributes,
      ix = g.index!;
    const cs = Math.cos(c.yaw),
      sn = Math.sin(c.yaw);
    for (let t = 0; t < ix.count; t += 3) {
      if (k.getX(ix.getX(t)) % 16) continue;
      for (let j = 0; j < 3; j++) {
        const i = ix.getX(t + j);
        const x = p.getX(i) - n.getX(i) * 0.015,
          y = p.getY(i) - n.getY(i) * 0.015,
          z = p.getZ(i) - n.getZ(i) * 0.015;
        pos.push(c.p[0] + x * cs + z * sn, c.p[1] + y, c.p[2] - x * sn + z * cs);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  const m = new THREE.Mesh(g);
  m.userData.solid = true;
  m.matrixAutoUpdate = false;
  return m;
}

const pv = new THREE.Matrix4(),
  frustum = new THREE.Frustum(),
  ball = new THREE.Sphere();

export class ParkedCars {
  readonly root = new THREE.Group();
  /** What throws their shade (there once their file is). */
  casters: THREE.Mesh[] = [];
  private cars: ParkedCar[];
  private data: Float32Array;
  private near = new Map<Body, Batch>();
  private far = new Map<Body, Batch>();
  private shade: Batch | null = null;
  private mat: THREE.MeshStandardMaterial;
  private u: Record<string, THREE.IUniform>;
  private floor: THREE.Color;
  private lm: Lightmap | null = null;
  private hour = -1;
  private at = 0;
  private due = 0;
  private gone = false;
  private tmp = new THREE.Color();
  private dir = new THREE.Vector3();

  /** Null where an arena has none. `reach`: as the edge lamps'; `lite`: the atlas at half size. */
  static of(arena: Arena, th: Theme, reach = 1, lite = false): ParkedCars | null {
    const cars = parkedCars(arena.def);
    return cars.length ? new ParkedCars(arena, th, cars, reach, lite) : null;
  }

  private constructor(
    private arena: Arena,
    th: Theme,
    cars: ParkedCar[],
    private reach: number,
    lite: boolean,
  ) {
    this.cars = cars;
    this.floor = new THREE.Color(th.hemiSky).convertSRGBToLinear().multiplyScalar((th.carFloor * 1.5) / th.exposure);
    this.u = {
      tCar: { value: null },
      tNoise: { value: noiseTexture() },
      uLevel: { value: 1 / th.exposure },
      dyLamp: DAY_U.dyLamp,
    };
    this.mat = material(this.u);
    const D = (this.data = new Float32Array(cars.length * STRIDE));
    cars.forEach((c, i) => {
      const { r, g, b } = this.floor;
      D.set([...c.p, c.yaw, ...c.paint, c.dirt, r, g, b, c.wheel, r, g, b, c.plate], i * STRIDE);
      D.set([0, 1, 0, c.lamps, ...c.second, c.has + 64 * c.firm], i * STRIDE + 16);
    });
    this.root.matrixAutoUpdate = false;
    const load = async (): Promise<void> => {
      const [file, tex] = await Promise.all([
        fetch(assetUrl("models/arena/parked.bin")).then((r) => {
          if (!r.ok) throw new Error(`parked.bin: ${r.status}`);
          return r.arrayBuffer();
        }),
        loadImage(`models/arena/parked${lite ? "_lo" : ""}.webp`, { flipY: false, aniso: 8, arena: true }),
      ]);
      if (this.gone) return;
      this.u.tCar.value = tex;
      this.fill(file);
    };
    dressing(load()).catch((e: unknown) => console.error("no parked cars:", e));
    this.root.addEventListener("removed", () => (this.gone = true));
  }

  private fill(file: ArrayBuffer): void {
    const n = new DataView(file).getUint32(0, true);
    const head = JSON.parse(new TextDecoder().decode(new Uint8Array(file, 4, n))) as Head;
    const geos = new Map<Body, THREE.BufferGeometry>();
    for (const b of new Set(this.cars.map((c) => c.body))) {
      const count = this.cars.filter((c) => c.body === b).length;
      const far = meshOf(file, 4 + n, head[b].far);
      geos.set(b, far);
      this.near.set(b, new Batch(meshOf(file, 4 + n, head[b].near), this.mat, count));
      this.far.set(b, new Batch(far, this.mat, count));
    }
    this.shade = new Batch(plate(), groundShade(), this.cars.length);
    this.shade.mesh.renderOrder = 1;
    const cast = casterMesh(this.cars, (b) => geos.get(b)!);
    this.casters = [cast];
    // (it is in no scene of its own: it goes with them)
    this.shade.mesh.geometry.addEventListener("dispose", () => cast.geometry.dispose());
    this.root.add(...[...this.near.values(), ...this.far.values(), this.shade].map((b) => b.mesh));
    // (all of them, from afar, for the reflections: they are taken before any view is drawn)
    for (const b of this.batches()) b.begin(0);
    this.cars.forEach((c, i) => (this.far.get(c.body)!.put(this.data, i), this.shade!.put(this.data, i)));
    for (const b of this.batches()) b.end();
  }

  private batches(): Batch[] {
    return [...this.near.values(), ...this.far.values(), ...(this.shade ? [this.shade] : [])];
  }

  /** The reflections, once the arena's own are there (src/view/probes.ts). */
  env(t: THREE.Texture): void {
    this.mat.envMap = t;
  }

  /** The light map's light on the ground at (x, z), if that is the floor it stands on. */
  private ground(x: number, y: number, z: number): THREE.Color | null {
    const hit = this.arena.world.raycast({ x, y: y + 0.5, z }, { x: 0, y: -1, z: 0 }, 1);
    if (!hit || Math.abs(hit.point.y - y) > 0.15) return null;
    return this.lm?.lightAt({ x, y, z }, this.tmp, this.dir) ?? null;
  }

  /** The light on car `i`, before its nose and behind its tail (as arenaLights.ts has it for the players' cars). */
  private light(i: number): void {
    const { p, yaw } = this.cars[i],
      D = this.data,
      o = i * STRIDE;
    const f = [Math.sin(yaw), Math.cos(yaw)];
    const k = (this.lm?.exposure ?? 1) * 0.5;
    const from = new THREE.Vector3();
    const got = [1, -1].map((s) => {
      for (const [a, b] of [
        [2.9, 0],
        [2.6, 0.8],
        [2.6, -0.8],
        [3.8, 0],
        [0.8, 1.6],
        [0.8, -1.6],
      ]) {
        this.dir.set(0, 1, 0);
        const c = this.ground(p[0] + f[0] * a * s + f[1] * b, p[1], p[2] + f[1] * a * s - f[0] * b);
        if (!c) continue;
        from.add(this.dir);
        // (a lamp's colour tints it, and does not repaint it)
        const grey = (0.3 * c.r + 0.5 * c.g + 0.2 * c.b) * 0.35;
        return [c.r, c.g, c.b].map((v) => Math.min(0.9, (v * 0.65 + grey) * k));
      }
      return null;
    });
    const F = [this.floor.r, this.floor.g, this.floor.b];
    [got[0] ?? got[1], got[1] ?? got[0]].forEach((c, e) => {
      for (let q = 0; q < 3; q++) D[o + 8 + e * 4 + q] = (c?.[q] ?? 0.05) + F[q];
    });
    if (from.lengthSq() < 1e-4) from.set(0, 1, 0);
    from.normalize().toArray(D, o + 16);
  }

  /** Once a frame: the hour's exposure, the light on one or two of them. */
  update(lm: Lightmap | null, S: DayState | null): void {
    const n = this.cars.length;
    const jump = !!S && Math.abs(S.hour - this.hour) > 0.12;
    if (S) ((this.hour = S.hour), (this.u.uLevel.value = 1 / Math.max(S.exposure * 2 ** -S.dim, 1e-3)));
    if (lm !== this.lm || jump) ((this.lm = lm), (this.due = n), (this.at = 0));
    if (!lm || (!S && !this.due)) return;
    for (let k = this.due > 0 ? n : 1; k > 0; k--) {
      this.light(this.at);
      this.at = (this.at + 1) % n;
      if (this.due) this.due--;
    }
  }

  /** Round each of them, for the culler. */
  get balls(): Float32Array {
    return Float32Array.from(this.cars.flatMap(({ p }) => [p[0], p[1] + 0.8, p[2], 2.7]));
  }

  /** Before view i is drawn: what it shows, near and far; `hidden`: which it cannot see (their shade lies a little
   * nearer than the ground, and is left). */
  beforeView(cam: THREE.PerspectiveCamera, i: number, h: number, hidden: Uint8Array | null = null): void {
    if (!this.shade) return;
    cam.updateMatrixWorld();
    frustum.setFromProjectionMatrix(pv.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
    const small = 1.75 / (cam.projectionMatrix.elements[5] * Math.min(1.3, Math.max(0.45, h / 1080)));
    const far = Math.min(1.7, small) / Math.max(0.5, this.reach);
    const e = cam.matrixWorld.elements;
    const all = this.batches();
    for (const b of all) b.begin(i);
    this.cars.forEach(({ p, body }, k) => {
      ball.center.set(p[0], p[1] + 0.8, p[2]);
      ball.radius = 2.7;
      if (!frustum.intersectsSphere(ball)) return;
      const d = Math.hypot(p[0] - e[12], p[1] + 0.8 - e[13], p[2] - e[14]) * far;
      if (!hidden?.[k]) (d < NEAR ? this.near : this.far).get(body)!.put(this.data, k);
      if (d < 90) this.shade!.put(this.data, k);
    });
    for (const b of all) b.end();
  }
}
