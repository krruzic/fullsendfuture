// The Lodge's avalanche as it looks (src/sim/slide.ts says where it is; everything here is a function of the clock, so it runs
// in slow motion and in replays): the danger zone marked on the snow from the siren on, the rolling front with its blocks, the
// powder cloud over it, and the heaped snow it leaves, which cars cut their tracks through. Five draws at the most, and none of
// them while nothing is going on. The snow's light is taken from the arena's own (LightAt), on a coarse grid a few points a frame.
import * as THREE from "three";
import type { World } from "../sim/world.ts";
import { land, mound, slideGround } from "../sim/arenas/lodge.ts";
import { WATCH } from "../sim/arenas/lodgeDress.ts";
import { SLIDE_GAP, slideDue, slideEnd, slideLeft, slideLies, slideNow, slideRun, slideSpeed } from "../sim/slide.ts";
import { Surface } from "../sim/collide.ts";
import { fwdOf } from "../sim/car.ts";
import type { LightAt } from "./fx/wheels.ts";
import { glsl } from "./glow.ts";
import { MOMENT_U } from "./gfx/lit.ts";
import { noiseTexture } from "./noise.ts";
import { keyGlsl, SHADOW_U } from "./gfx/shadows.ts";
import { SLOPE } from "./slideState.ts";

/** How deep the cars' wheels go into the heaped snow (the drawn surface lies that much over what carries them). */
const SINK = 0.42;
/** The tracks' map: metres across it, and texels. */
const MAP = { w: 100, d: 92, nx: 200, nz: 184 };
/** The light's and the ground's grids: x across, z from the porch up the mountain. */
const LG = { nx: 52, nz: 45 },
  GG = { nx: 48, nz: 120, x: 64, z0: 4, z1: 262 };

const COMMON = /* glsl */ `
uniform float fogDensity; uniform vec3 uFog; uniform sampler2D tNoise; uniform sampler2D tLight; uniform vec4 uLightAt; uniform vec3 uKey;
uniform int uKeyN; uniform vec2 uLitK;
${keyGlsl}
// The light of the field it lies on: what is baked there (sky, lamps, what the snow gives back) and the hour's sun or moon with
// its shadows. ('soft': a cloud, lit all through)
vec3 snowLight(vec3 w, vec3 n, float soft) {
  vec3 e = texture2D(tLight, (w.xz - uLightAt.xy) * uLightAt.zw).rgb * (0.8 + 0.2 * n.y);
  for (int k = 0; k < max(1, min(uKeyN, 2)); k++) {
    vec3 L, c = keyAt(k, w, L) * uLitK.x;
    float nl = mix(max(dot(n, L), 0.0), 0.3 + 0.35 * max(0.0, dot(n, L) * 0.5 + 0.5), soft);
    if (nl <= 0.0 || c.r + c.g <= 0.0) continue;
    e += c * nl * (soft > 0.5 || uKeyN == 0 ? 1.0 : keyVis(k, w, n, L, 0));
  }
  return e;
}
vec3 fogged(vec3 c, vec3 w) { return mix(uFog, c, exp(-fogDensity * length(cameraPosition - w))); }
uniform vec4 uCar[4]; uniform vec4 uCarF[4]; uniform vec3 uCarC[4]; uniform vec3 uHead; uniform vec4 uBoom[4];
vec3 moving(vec3 w, vec3 n) {
  vec3 c = vec3(0.0);
  for (int i = 0; i < 4; i++) {
    vec3 L = uCar[i].xyz - w; float d = length(L), ca = dot(-L, uCarF[i].xyz) / max(d, 0.01);
    if (uCar[i].w > 0.0 && ca > 0.7) c += uCar[i].w * uCarC[i] * min(uHead * (smoothstep(0.7, 0.97, ca) / (1.0 + d * d * 0.0035) * smoothstep(60.0, 20.0, d) * 0.05), vec3(1.6)) * (0.3 + 0.7 * max(dot(n, L / d), 0.0));
    vec3 B = uBoom[i].xyz - w; float q = length(B);
    if (uBoom[i].w > 0.0) c += vec3(1.0, 0.55, 0.22) * min(uBoom[i].w * 0.9 / (1.0 + q * q * 0.02) * smoothstep(40.0, 4.0, q), 3.0) * max(dot(n, B / max(q, 0.01)), 0.0);
  }
  return c;
}`;
/** Ground height at (x, z), for what runs down the mountain. */
const GROUND = /* glsl */ `
uniform highp sampler2D tGround; uniform vec4 uGroundAt;
uniform vec4 uGap;
// (slideFront(): the gap's share goes on into the house at the last)
float front(float x, float end, float left) { return end + left + (abs(x) < uGap.x ? min(1.0, left / 20.0) * uGap.y : 0.0); }
float ground(vec2 p) { return texture2D(tGround, (p - uGroundAt.xy) * uGroundAt.zw).r; }`;

type U = Record<string, { value: unknown }>;

export class SlideView {
  readonly root = new THREE.Group();
  private u: U;
  private mound: THREE.Mesh;
  private front: THREE.Mesh;
  private blocks: THREE.Mesh;
  private wreck: THREE.Mesh;
  private cloud: THREE.Mesh;
  private zone: THREE.Mesh;
  private lamps!: THREE.Mesh;
  private add: (g: THREE.BufferGeometry, v: string, f: string, more?: THREE.ShaderMaterialParameters, order?: number) => THREE.Mesh; // prettier-ignore
  private light: THREE.DataTexture;
  private lightAtK = 0;
  private tracks: THREE.DataTexture;
  private cut: Uint8Array;
  private run = -1;
  private c = new THREE.Color();
  private key = new THREE.Vector3(0.5, 0.6, -0.6).normalize();

  constructor(
    private readonly world: World,
    fogDensity: number,
    private readonly lightAt: LightAt,
    /** The hour's key light (its way), and the fog's colour. */
    private readonly sky: () => { key: THREE.Vector3 | null; fog: THREE.Color },
    lite = false,
  ) {
    const D = world.spec.arena.slide!;
    this.light = new THREE.DataTexture(new Float32Array(LG.nx * LG.nz * 4).fill(0.4), LG.nx, LG.nz, THREE.RGBAFormat, THREE.HalfFloatType); // prettier-ignore
    this.light.image.data = new Uint16Array(LG.nx * LG.nz * 4) as never;
    this.light.magFilter = this.light.minFilter = THREE.LinearFilter;
    this.cut = new Uint8Array(MAP.nx * MAP.nz);
    this.tracks = new THREE.DataTexture(this.cut, MAP.nx, MAP.nz, THREE.RedFormat);
    this.tracks.magFilter = this.tracks.minFilter = THREE.LinearFilter;
    this.tracks.needsUpdate = true;
    const g = new Float32Array(GG.nx * GG.nz);
    for (let j = 0; j < GG.nz; j++)
      for (let i = 0; i < GG.nx; i++)
        g[j * GG.nx + i] = slideGround(-(-GG.x + ((i + 0.5) / GG.nx) * 2 * GG.x), GG.z0 + ((j + 0.5) / GG.nz) * (GG.z1 - GG.z0)); // prettier-ignore
    const half = new Uint16Array(g.length);
    g.forEach((v, i) => (half[i] = THREE.DataUtils.toHalfFloat(v)));
    const tGround = new THREE.DataTexture(half, GG.nx, GG.nz, THREE.RedFormat, THREE.HalfFloatType);
    tGround.magFilter = tGround.minFilter = THREE.LinearFilter;
    tGround.needsUpdate = true;
    this.u = {
      fogDensity: { value: fogDensity },
      uFog: { value: new THREE.Color(0.02, 0.03, 0.05) },
      tNoise: { value: noiseTexture() },
      tLight: { value: this.light },
      uLightAt: { value: new THREE.Vector4(-52, 8, 1 / 104, 1 / 90) },
      uKey: { value: this.key },
      tGround: { value: tGround },
      uGroundAt: { value: new THREE.Vector4(-GG.x, GG.z0, 1 / (2 * GG.x), 1 / (GG.z1 - GG.z0)) },
      uGap: { value: new THREE.Vector4(D.gap, D.z1 - D.zGap, 0, 0) },
      tTrack: { value: this.tracks },
      time: { value: 0 },
      /** Seconds since it broke loose, since it stands; how far the front has to go; its speed (of the most). */
      uRun: { value: new THREE.Vector4(-1, -1, 1e3, 0) },
      uLies: { value: new THREE.Vector2(-9, -9) },
      uWarn: { value: 0 },
      uOpen: { value: new THREE.Color(0.4, 0.4, 0.4) },
      /** How much of the trace it leaves is there. */
      uTrace: { value: 0 },
      ...MOMENT_U,
      ...SHADOW_U,
    };
    this.add = (
      geo: THREE.BufferGeometry,
      vertexShader: string,
      fragmentShader: string,
      more: THREE.ShaderMaterialParameters = {},
      order = 0,
    ) => {
      // prettier-ignore
      const m = new THREE.ShaderMaterial({ uniforms: this.u as never, vertexShader, fragmentShader, ...more });
      m.userData.day = "none";
      const o = new THREE.Mesh(geo, m);
      o.userData.day = "none";
      o.renderOrder = order;
      if (order) o.userData.air = true;
      o.frustumCulled = false;
      o.visible = false;
      this.root.add(o);
      return o;
    };
    this.mound = this.add(moundGeo(world), MOUND_VERT, MOUND_FRAG, { side: THREE.DoubleSide, transparent: true, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 }, 0.5); // prettier-ignore
    this.front = this.add(frontGeo(D, lite), FRONT_VERT, FRONT_FRAG, { side: THREE.DoubleSide });
    this.blocks = this.add(blocksGeo(D, lite ? 90 : 230), BLOCK_VERT, BLOCK_FRAG);
    this.wreck = this.add(wreckGeo(D), WRECK_VERT, WRECK_FRAG, { side: THREE.DoubleSide });
    this.zone = this.add(zoneGeo(world), ZONE_VERT, ZONE_FRAG, { transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }, 1); // prettier-ignore
    this.cloud = this.add(
      cloudGeo(D, lite ? 70 : 170),
      CLOUD_VERT,
      CLOUD_FRAG,
      { transparent: true, depthWrite: false },
      5,
    );
    this.beacons();
  }

  private beacons(): void {
    const at: [number, number, number, number][] = WATCH.map(([x, y, z], i) => [x, y + 0.1, z, i]);
    // (and along both sides of where it comes)
    for (const s of [-1, 1]) for (let k = 0; k < 6; k++) at.push([s * 47.5, land(s * 47.5, 92 - k * 9) + 2.9, 92 - k * 9, 10 + k]); // prettier-ignore
    const pos: number[] = [],
      q: number[] = [];
    for (const [x, y, z, k] of at)
      for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]]) (pos.push(x, y, z), q.push(a, b, k)); // prettier-ignore
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("aQ", new THREE.Float32BufferAttribute(q, 3));
    this.lamps = this.add(g, LAMP_VERT, LAMP_FRAG, { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }, 6); // prettier-ignore
  }

  /** `now`: the match clock of the picture. */
  update(now: number): void {
    const w = this.world,
      D = w.spec.arena.slide!,
      T = w.spec.tuning.slide;
    const r = slideNow(D, T, w.spec.seed, now);
    const main = slideLies(T, r, now),
      gap = slideLies(T, r, now, true);
    const u = this.u;
    (u.time as { value: number }).value = now;
    const left = slideLeft(D, T, r, now);
    (u.uRun.value as THREE.Vector4).set(now - r.go, now - r.stop, Math.min(left, 1e3), slideSpeed(T, r, now) / T.speed);
    (u.uLies.value as THREE.Vector2).set(-D.low * (1 - main.k), -D.deep * (1 - gap.k));
    (u.uWarn as { value: number }).value = slideDue(r, now) ? Math.min(1, (now - r.warn) * 3) * Math.min(1, (r.stop - now) * 2 + 0.2) : 0; // prettier-ignore
    // the slope it came from, and what it has left of itself on the field: rough snow for a while after it has settled
    const last = now >= r.go ? r : r.n > 0 ? slideRun(D, T, w.spec.seed, r.n - 1) : null;
    const next = last ? slideRun(D, T, w.spec.seed, last.n + 1) : r;
    const e = (v: number, a: number, b: number) => THREE.MathUtils.smoothstep(v, a, b);
    const gone = last ? e(now, last.go + 0.6, last.go + 2.1) * (1 - e(now, last.stop + 12, next.warn - 5)) : 0;
    SLOPE.value.set(now >= next.warn ? Math.min(1, (now - next.warn) / (next.go - next.warn)) : 0, gone, gone, now);
    if (last === r) SLOPE.value.x = 1;
    const trace = last
      ? e(now, last.stop - 0.6, last.stop) * (1 - e(now, last.out + 6, Math.min(next.warn + 4, last.out + 34)))
      : 0;
    (u.uTrace as { value: number }).value = trace;
    const runs = now >= r.go && now < r.stop + 0.25;
    this.mound.visible = main.k > 0 || gap.k > 0 || trace > 0;
    this.front.visible = runs;
    this.blocks.visible = runs || main.k > 0.04;
    this.wreck.visible = main.k > 0.04;
    this.cloud.visible = now >= r.go && now < r.stop + 5;
    this.zone.visible = this.lamps.visible = slideDue(r, now);
    if (!this.mound.visible && !this.zone.visible && !this.cloud.visible) return;
    const s = this.sky();
    if (s.key && s.key.y > 0.05) this.key.copy(s.key).normalize();
    (u.uFog.value as THREE.Color).copy(s.fog);
    this.relight(26);
    // (the tracks through the last one stay in what is left of it until the next one comes)
    if (this.run !== r.n && now >= r.warn) {
      this.run = r.n;
      this.cut.fill(0);
      this.tracks.needsUpdate = true;
    }
    if (main.k > 0 || gap.k > 0) this.plough();
  }

  private relight(n: number): void {
    const d = this.light.image.data as unknown as Uint16Array;
    const half = THREE.DataUtils.toHalfFloat,
      N = LG.nx * LG.nz;
    for (let k = 0; k < n; k++) {
      const i = (this.lightAtK = (this.lightAtK + 1) % N);
      const x = -52 + ((i % LG.nx) + 0.5) * (104 / LG.nx),
        z = Math.min(91, 8 + (Math.floor(i / LG.nx) + 0.5) * (90 / LG.nz));
      // (the floor's own light, not the mound's that lies over it)
      const y = Math.min(slideGround(-x, z), z < 20 ? 0.2 : 99);
      this.lightAt(x, y + 0.2, z, this.c, true);
      const c = this.c;
      // (in the porch what lies level with the eaves is out in the open)
      const least = z < 34 && Math.abs(x) < 11 ? 0.6 : 0;
      const o = this.u.uOpen.value as THREE.Color;
      d[i * 4] = half(Math.max(c.r, o.r * least));
      d[i * 4 + 1] = half(Math.max(c.g, o.g * least));
      d[i * 4 + 2] = half(Math.max(c.b, o.b * least));
      d[i * 4 + 3] = half(1);
      // what the open slope gets: for all that is still up on the mountain
      if (z > 60 && z < 82 && Math.abs(x) < 30) o.lerp(c, 0.04);
    }
    this.light.needsUpdate = true;
  }

  /** Cars in the heaped snow press their way into it: a trough a car wide, a ridge either side. */
  private plough(): void {
    let any = false;
    for (const c of this.world.cars) {
      if (!c.alive || !c.body.wheels.some((w) => w.contact && w.surface === Surface.Deep)) continue;
      const p = c.body.pos,
        f = fwdOf(c.body.q);
      for (const o of [-1.5, 0, 1.5]) {
        const x = p.x + f.x * o,
          z = p.z + f.z * o;
        const ci = ((x + MAP.w / 2) / MAP.w) * MAP.nx,
          cj = ((z - 6) / MAP.d) * MAP.nz;
        for (let j = Math.floor(cj) - 4; j <= cj + 4; j++)
          for (let i = Math.floor(ci) - 4; i <= ci + 4; i++) {
            if (i < 0 || j < 0 || i >= MAP.nx || j >= MAP.nz) continue;
            const q = Math.hypot(i + 0.5 - ci, j + 0.5 - cj) / 2;
            const v = Math.round(255 * Math.min(1, Math.max(0, 1.55 - q)));
            const k = j * MAP.nx + i;
            if (v > this.cut[k]) ((this.cut[k] = v), (any = true));
          }
      }
    }
    if (any) this.tracks.needsUpdate = true;
  }

  dispose(): void {
    this.light.dispose();
    this.tracks.dispose();
  }
}

/** The mound's two parts at their full height, twice as fine as what carries the cars. */
function moundGeo(w: World): THREE.BufferGeometry {
  const pos: number[] = [],
    gap: number[] = [],
    floor: number[] = [],
    idx: number[] = [];
  for (const p of w.spec.arena.prims) {
    if (p.t !== "patch" || !p.mover?.startsWith("slide")) continue;
    const R = p.rows,
      m = R.length,
      n = R[0].length,
      at = pos.length / 3,
      K = 2;
    for (let j = 0; j <= (m - 1) * K; j++)
      for (let i = 0; i <= (n - 1) * K; i++) {
        const a = Math.min(m - 2, Math.floor(j / K)),
          b = Math.min(n - 2, Math.floor(i / K)),
          t = j / K - a,
          s = i / K - b;
        const q = [0, 1, 2].map((k) => (R[a][b][k] * (1 - s) + R[a][b + 1][k] * s) * (1 - t) + (R[a + 1][b][k] * (1 - s) + R[a + 1][b + 1][k] * s) * t); // prettier-ignore
        pos.push(...q);
        gap.push(p.mover === SLIDE_GAP ? 1 : 0);
        floor.push(slideGround(-q[0], Math.min(q[2], 93.9)));
      }
    const W = (n - 1) * K + 1;
    for (let j = 0; j < (m - 1) * K; j++)
      for (let i = 0; i < W - 1; i++) {
        const a = at + j * W + i;
        idx.push(a, a + 1, a + W, a + 1, a + W + 1, a + W);
      }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("aGap", new THREE.Float32BufferAttribute(gap, 1));
  g.setAttribute("aFloor", new THREE.Float32BufferAttribute(floor, 1));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** The front: across its width (u), from its foot over its head and back along its body (v, metres behind the foot). */
function frontGeo(D: NonNullable<World["spec"]["arena"]["slide"]>, lite: boolean): THREE.BufferGeometry {
  const U = lite ? 56 : 116;
  const V = [0, 0.12, 0.35, 0.7, 1.15, 1.7, 2.4, 3.2, 4.2, 5.5, 7, 9, 11.5, 14.5, 18, 22, 27, 34];
  const q: number[] = [],
    idx: number[] = [];
  for (let j = 0; j < V.length; j++)
    for (let i = 0; i <= U; i++) {
      const x = Math.round(((i / U) * 2 - 1) * D.half * 100) / 100;
      q.push(x, V[j], slideEnd(D, x));
    }
  for (let j = 0; j < V.length - 1; j++)
    for (let i = 0; i < U; i++) {
      const a = j * (U + 1) + i;
      idx.push(a, a + U + 1, a + 1, a + 1, a + U + 1, a + U + 2);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(q, 3));
  g.setIndex(idx);
  return g;
}

const dice = (n: number) => {
  const x = Math.sin(n * 127.1 + 11.7) * 43758.5453;
  return x - Math.floor(x);
};

/** Blocks of snow thrown about at its head. */
function blocksGeo(D: NonNullable<World["spec"]["arena"]["slide"]>, n: number): THREE.InstancedBufferGeometry {
  // (a broken piece of slab: a box with its corners knocked about, flat faces)
  const c = Array.from({ length: 8 }, (_, i) => [i & 1, (i >> 1) & 1, (i >> 2) & 1].map((v, k) => (v * 2 - 1) * (k === 1 ? 0.62 : 1) * (0.62 + 0.38 * dice(i * 3 + k + 40)))); // prettier-ignore
  const quads = [[0, 4, 6, 2], [1, 3, 7, 5], [0, 1, 5, 4], [2, 6, 7, 3], [0, 2, 3, 1], [4, 5, 7, 6]]; // prettier-ignore
  const bp = new Float32Array(quads.flatMap(([p, q, r, t]) => [p, q, r, p, r, t].flatMap((v) => c[v])));
  const b = new THREE.BufferGeometry();
  b.setAttribute("position", new THREE.BufferAttribute(bp, 3));
  b.computeVertexNormals();
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute("position", b.attributes.position);
  g.setAttribute("normal", b.attributes.normal);
  const a = new Float32Array(n * 4),
    e = new Float32Array(n),
    rest = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const x = Math.round((dice(i) * 2 - 1) * (D.half - 1) * 100) / 100;
    a.set([x, dice(i + 300), dice(i + 600), dice(i + 900)], i * 4);
    e[i] = slideEnd(D, x);
    // (where it comes to lie: most of them along the edge of what it leaves)
    const z = D.z1 + D.round * (x / D.half) ** 2 + 2 + 36 * dice(i + 1200) ** 2;
    rest.set([x, mound(-x, z), z], i * 3);
  }
  g.setAttribute("aB", new THREE.InstancedBufferAttribute(a, 4));
  g.setAttribute("aE", new THREE.InstancedBufferAttribute(e, 1));
  g.setAttribute("aR", new THREE.InstancedBufferAttribute(rest, 3));
  g.instanceCount = n;
  return g;
}

/** What it brought down with it: boughs and trunks, two lengths of the fence it went through. One geometry, where each lies. */
function wreckGeo(D: NonNullable<World["spec"]["arena"]["slide"]>): THREE.BufferGeometry {
  const pos: number[] = [],
    nor: number[] = [],
    col: number[] = [];
  const stick = (a: THREE.Vector3, b: THREE.Vector3, r: number, c: number[], r1 = r * 0.6) => {
    const d = b.clone().sub(a).normalize(),
      u = new THREE.Vector3(0.3, 1, 0.2).cross(d).normalize(),
      v = d.clone().cross(u);
    const at = (o: THREE.Vector3, k: number, q: number) =>
      o.clone().addScaledVector(u, Math.cos((k / 5) * 6.2832) * q).addScaledVector(v, Math.sin((k / 5) * 6.2832) * q); // prettier-ignore
    for (let k = 0; k < 5; k++) {
      const n = at(new THREE.Vector3(), k + 0.5, 1),
        q = [at(a, k, r), at(a, k + 1, r), at(b, k + 1, r1), at(b, k, r1)];
      for (const i of [0, 1, 2, 0, 2, 3]) (pos.push(q[i].x, q[i].y, q[i].z), nor.push(n.x, n.y, n.z), col.push(...c));
    }
  };
  const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  const place = (i: number, in0: number, in1: number) => {
    const x = (dice(i + 2000) * 2 - 1) * (D.half - 9),
      z = D.z1 + D.round * (x / D.half) ** 2 + in0 + (in1 - in0) * dice(i + 2100);
    return V(x, mound(-x, z), z);
  };
  const bark = [0.055, 0.038, 0.027],
    torn = [0.34, 0.24, 0.14],
    green = [0.03, 0.055, 0.035],
    steel = [0.24, 0.1, 0.06];
  for (let i = 0; i < 26; i++) {
    const o = place(i, 3, 34),
      a = dice(i + 2200) * 6.28,
      l = i < 6 ? 4.5 + 3 * dice(i + 2300) : 1.6 + 1.6 * dice(i + 2300),
      up = 0.12 + 0.5 * dice(i + 2400) ** 2;
    const d = V(Math.cos(a), up, Math.sin(a));
    const p = o.clone().addScaledVector(d, -l * 0.35),
      q = o.clone().addScaledVector(d, l * 0.65);
    p.y = Math.max(p.y, o.y - 0.3);
    stick(p, q, i < 6 ? 0.19 : 0.075, bark);
    if (i < 6) stick(q, q.clone().addScaledVector(d, 0.35), 0.1, torn, 0.02);
    for (let k = 0; k < (i < 6 ? 7 : 5); k++) {
      // (twigs with what needles they kept)
      const t = p.clone().lerp(q, 0.25 + 0.11 * k),
        s = (k % 2 ? 1 : -1) * (0.5 + 0.7 * dice(i * 9 + k + 2500));
      stick(
        t,
        t.clone().add(V(-d.z * s + d.x * 0.4, 0.18 + 0.3 * dice(i * 7 + k), d.x * s + d.z * 0.4)),
        0.05,
        k % 3 ? green : bark,
        0.09,
      );
    }
  }
  for (const [i, x0] of [
    [0, -17],
    [1, 21],
  ]) {
    const z0 = D.z1 + 13 + 5 * i,
      o = V(x0, mound(-x0, z0) + 0.15, z0),
      e = V(0.9, 0.08, i ? 0.42 : -0.4).normalize(),
      u = V(-0.25, 0.62, i ? -0.6 : 0.75).normalize();
    for (const k of [-1, 0, 1]) stick(o.clone().addScaledVector(e, k * 1.9).addScaledVector(u, -0.6), o.clone().addScaledVector(e, k * 1.9).addScaledVector(u, 1.7), 0.07, steel, 0.07); // prettier-ignore
    for (const h of [0.35, 0.85, 1.35]) stick(o.clone().addScaledVector(e, -2.4).addScaledVector(u, h), o.clone().addScaledVector(e, 2.5 - h * 0.7).addScaledVector(u, h - 0.1 * i), 0.055, steel, 0.055); // prettier-ignore
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute("aCol", new THREE.Float32BufferAttribute(col, 3));
  return g;
}

/** The powder: soft balls that ride behind the head, swell, and stay hanging when it stands. */
function cloudGeo(D: NonNullable<World["spec"]["arena"]["slide"]>, n: number): THREE.InstancedBufferGeometry {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  const a = new Float32Array(n * 4),
    e = new Float32Array(n);
  // (the far ones first: they are not sorted, and mostly seen from the front)
  for (let i = 0; i < n; i++) {
    const back = 1 - (i + dice(i + 77)) / n;
    // (every fifth at either end, over where it runs out)
    const x = i % 5 ? (dice(i) * 2 - 1) * (D.half + 2) : (i % 2 ? 1 : -1) * (D.half - 9 + 11 * dice(i));
    a.set([x, back, dice(i + 200), dice(i + 400)], i * 4);
    e[i] = slideEnd(D, x);
  }
  g.setAttribute("aB", new THREE.InstancedBufferAttribute(a, 4));
  g.setAttribute("aE", new THREE.InstancedBufferAttribute(e, 1));
  g.instanceCount = n;
  return g;
}

/** The danger zone, laid over whatever it covers: metres to its edge go along. */
function zoneGeo(w: World): THREE.BufferGeometry {
  const D = w.spec.arena.slide!,
    W = w.arena.world;
  const pos: number[] = [],
    edge: number[] = [],
    idx: number[] = [];
  const down = { x: 0, y: -1, z: 0 };
  const sheet = (
    x0: number,
    x1: number,
    nx: number,
    nz: number,
    z0: (x: number) => number,
    z1: number,
    from: number,
    gap: boolean,
  ) => {
    // prettier-ignore
    const at = pos.length / 3;
    for (let j = 0; j <= nz; j++)
      for (let i = 0; i <= nx; i++) {
        const x = x0 + ((x1 - x0) * i) / nx,
          a = z0(x),
          z = a + (z1 - a) * (j / nz) ** 1.3;
        const hit = W.raycast({ x, y: from, z: Math.min(z, D.z0 - 0.05) }, down, 60);
        pos.push(x, (hit ? hit.point.y : 0) + 0.07, z);
        edge.push(gap ? z - a + (z0(x) > D.zGap + 1 ? 9 : 0) : Math.min(z - a, D.half - Math.abs(x)));
      }
    for (let j = 0; j < nz; j++)
      for (let i = 0; i < nx; i++) {
        const a = at + j * (nx + 1) + i;
        idx.push(a, a + nx + 1, a + 1, a + 1, a + nx + 1, a + nx + 2);
      }
  };
  const off = (x: number) => D.z1 + D.round * (x / D.half) ** 2;
  sheet(-D.half, -D.gap, 14, 20, off, D.z0, 40, false);
  sheet(D.gap, D.half, 14, 20, off, D.z0, 40, false);
  // (under the eave: from below it)
  sheet(-D.gap + 0.05, D.gap - 0.05, 6, 8, () => D.zGap, off(0), 6, true);
  sheet(-D.gap, D.gap, 6, 20, () => off(0), D.z0, 40, true);
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("aEdge", new THREE.Float32BufferAttribute(edge, 1));
  g.setIndex(idx);
  return g;
}

/** The snow of the field as the arena draws it (data/textures.json `snow`), and what packing does to it (groundMap). */
const ALBEDO = "vec3(0.262, 0.325, 0.42)",
  PACKED = "vec3(0.6, 0.67, 0.77)";

const MOUND_VERT = /* glsl */ `
attribute float aGap; attribute float aFloor; uniform vec2 uLies; uniform sampler2D tTrack; uniform sampler2D tNoise;
varying vec3 vW; varying vec2 vT; varying vec3 vN; varying vec3 vH;
float lumpAt(vec2 q) { return (texture2D(tNoise, q / 23.0).g - 0.5) * 0.9 + (texture2D(tNoise, q / 7.3).r - 0.5) * 0.5; }
void main() {
  vec3 p = position;
  vT = vec2((p.x + ${(MAP.w / 2).toFixed(1)}) / ${MAP.w.toFixed(1)}, (p.z - 6.0) / ${MAP.d.toFixed(1)});
  float cut = texture2D(tTrack, vT).r;
  float lump = lumpAt(p.xz);
  // (level with the roof where it meets the eave; thin where it runs out, whatever the noise says)
  float up = mix(1.0, p.z < 18.95 ? 1.0 : smoothstep(19.0, 23.0, p.z), aGap), rise = position.y - aFloor;
  float thick = smoothstep(0.0, 1.3, rise);
  p.y += mix(uLies.x, uLies.y, aGap) + (${SINK.toFixed(2)} * (1.0 - cut) * up + lump * mix(1.0, 0.3, aGap) * (1.0 - cut) * up) * mix(thick, 1.0, aGap);
  // vH: how deep it lies here now, how deep at the most, whether it is the porch's
  vH = vec3(p.y - aFloor, rise, aGap);
  // (what is left when it has sunk lies on the field)
  if (aGap < 0.5) p.y = max(p.y, aFloor + 0.045);
  vec3 N = normal.y < 0.0 ? -normal : normal;
  vec2 h = vec2(lumpAt(p.xz + vec2(0.8, 0.0)) - lumpAt(p.xz - vec2(0.8, 0.0)), lumpAt(p.xz + vec2(0.0, 0.8)) - lumpAt(p.xz - vec2(0.0, 0.8))) / 1.6;
  vN = normalize(N / max(N.y, 0.1) - vec3(h.x, 0.0, h.y) * mix(thick, 0.3, aGap) * (1.0 - cut));
  vW = p;
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}`;
const MOUND_FRAG = /* glsl */ `
${COMMON}
uniform sampler2D tTrack; uniform float uTrace;
varying vec3 vW; varying vec2 vT; varying vec3 vN; varying vec3 vH;
vec2 h22(vec2 p) { vec3 a = fract(vec3(p.xyx) * vec3(0.1031, 0.103, 0.0973)); a += dot(a, a.yzx + 33.33); return fract((a.xx + a.yz) * a.zy); }
void main() {
  vec3 n = normalize(vN);
  float d = length(cameraPosition - vW), k = 1.0 - smoothstep(30.0, 90.0, d);
  vec2 q = mat2(0.8, 0.6, -0.6, 0.8) * vW.xz;
  vec4 a = texture2D(tNoise, q / 9.1 + 0.2), b = texture2D(tNoise, vW.xz / 2.7 + 0.3), big = texture2D(tNoise, vW.xz / 37.0), fine = texture2D(tNoise, q / 0.83);
  float cut = texture2D(tTrack, vT).r;
  // broken slabs frozen into it: cells, each tipped its own way, dark in the gaps between
  vec2 cell = vec2(9.0), id = vec2(0.0); float second = 9.0, first = 9.0;
  vec2 v = vW.xz / 1.35 + (b.rg - 0.5) * 0.5, iv = floor(v), fv = v - iv;
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    vec2 o = vec2(float(i), float(j)), r = o + 0.15 + 0.7 * h22(iv + o) - fv;
    float l = dot(r, r);
    if (l < first) { second = first; first = l; id = iv + o; } else if (l < second) second = l;
  }
  vec2 tip = h22(id + 7.3) - 0.5;
  float blocky = smoothstep(0.42, 0.62, big.r * 0.5 + a.g * 0.5) * (1.0 - cut) * smoothstep(0.1, 0.8, vH.y);
  float gapd = 1.0 - smoothstep(0.02, 0.22, sqrt(second) - sqrt(first));
  vec2 s = vec2(${(1 / MAP.nx).toFixed(6)}, 0.0), t = vec2(0.0, ${(1 / MAP.nz).toFixed(6)});
  vec2 wall = vec2(texture2D(tTrack, vT + s).r - texture2D(tTrack, vT - s).r, texture2D(tTrack, vT + t).r - texture2D(tTrack, vT - t).r);
  float deep = smoothstep(0.0, 0.9, vH.x);
  n = normalize(n + (vec3(a.r - 0.5, 0.0, a.b - 0.5) * 0.6 + vec3(b.r - 0.5, 0.0, b.g - 0.5) * 0.5 * k + vec3(tip.x, 0.0, tip.y) * 1.1 * blocky * k) * (1.0 - 0.75 * cut) * (0.35 + 0.65 * deep)
    + vec3(fine.r - 0.5, 0.0, fine.g - 0.5) * 0.25 * k + vec3(wall.x, 0.0, wall.y) * 0.8);
  // the field's own snow: fresh breaks a little paler, blue in the gaps, packed where wheels have been
  // (what is left of it is old snow, trodden and dirty beside the fresh)
  float old = 1.0 - smoothstep(0.1, 0.7, vH.x);
  vec3 alb = ${ALBEDO} * (0.94 + 0.12 * big.g) * (1.0 - old * (0.1 + 0.3 * smoothstep(0.5, 0.62, a.r))) * (1.0 - 0.3 * blocky * gapd * k) * mix(vec3(1.0), ${PACKED}, cut);
  vec3 c = alb * (snowLight(vW, n, 0.0) + moving(vW, n));
  // it thins out to nothing at its edge, in tongues, and what is left of it in the end is a skin on the field
  float ragged = (a.g - 0.5) * 0.9 + (b.r - 0.5) * 0.5;
  float heap = vH.z > 0.5 ? 1.0 : smoothstep(0.0, 0.5, vH.x + ragged * 0.45);
  float skin = vH.z > 0.5 ? 0.0 : uTrace * smoothstep(0.1, 1.0, vH.y + ragged) * (0.6 + 0.4 * smoothstep(0.4, 0.6, b.g)) * max(smoothstep(0.35, 0.65, a.r + 0.25 * big.r), cut);
  float al = max(heap, skin);
  if (al < 0.01) discard;
  gl_FragColor = vec4(fogged(c, vW), al);
}`;

const FRONT_VERT = /* glsl */ `
${GROUND}
uniform sampler2D tNoise; uniform vec4 uRun; uniform float time;
varying vec3 vW; varying float vV; varying vec3 vN;
// (read as coarse as the mesh is: finer noise than its points made slabs of it)
vec4 soft(vec2 p) { return textureLod(tNoise, p, 4.0); }
vec3 at(float x, float end, float d) {
  // (ragged: some of it is ahead, in lobes)
  float rag = (soft(vec2(x / 41.0, uRun.x * 0.07)).g - 0.5) * 8.0 + (soft(vec2(x / 17.0, uRun.x * 0.12 + 0.5)).r - 0.5) * 4.0;
  float z = front(x, end, uRun.z) + d + rag * smoothstep(20.0, 0.0, d) * clamp(uRun.w + 0.2, 0.0, 1.0);
  // (rounded off into the ground at either end)
  float e1 = clamp((1.0 - abs(x) / 46.0) / 0.3, 0.0, 1.0), side = sqrt(e1 * (2.0 - e1));
  // a round brow, falling away behind
  float h = d < 4.2 ? 4.6 * sqrt(max(0.0, 1.0 - pow(1.0 - d / 4.2, 2.0))) : mix(4.6, 1.5, smoothstep(4.2, 34.0, d));
  float roll = soft(vec2(x / 23.0, (z + uRun.z * 0.35) / 19.0)).g + 0.5 * soft(vec2(x / 11.0, (z + uRun.z * 0.2) / 9.0)).r;
  h *= (0.4 + 0.8 * roll) * smoothstep(0.0, 2.2, uRun.x) * side;
  // (off the eaves into the porch it pours, in a slope)
  float g = ground(vec2(x, z));
  if (abs(abs(x) - uGap.x) < 5.0) g = (g + ground(vec2(x - 1.6, z)) + ground(vec2(x + 1.6, z)) + ground(vec2(x - 3.2, z)) + ground(vec2(x + 3.2, z))) / 5.0;
  // (until it has grown it is under the snow it comes from)
  return vec3(x, g - 0.4 - 3.5 * smoothstep(1.3, 0.2, uRun.x) + h, z);
}
void main() {
  float d = position.y, x = position.x;
  vec3 p = at(x, position.z, d);
  vec3 a = at(x + 0.6, position.z, d) - at(x - 0.6, position.z, d), b = at(x, position.z, d + 0.4) - at(x, position.z, max(d - 0.4, 0.0));
  vN = normalize(cross(b, a));
  vW = p; vV = d;
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}`;
const FRONT_FRAG = /* glsl */ `
${COMMON}
uniform vec4 uRun;
varying vec3 vW; varying float vV; varying vec3 vN;
void main() {
  vec3 n = normalize(vN);
  if (n.y < 0.0) n = -n;
  vec2 q = vec2(vW.x + vW.y * 0.4, vW.z + uRun.z * 0.6 + vW.y * 1.4);
  vec4 a = texture2D(tNoise, q / 7.3), b = texture2D(tNoise, q / 2.9);
  n = normalize(n + (a.rgb - 0.5) * 0.9 + (b.rgb - 0.5) * 0.45);
  vec3 alb = ${ALBEDO} * (0.86 + 0.28 * a.g);
  vec3 c = alb * (snowLight(vW, n, 0.0) * (0.86 + 0.22 * b.r) + moving(vW, n));
  gl_FragColor = vec4(fogged(c, vW), 1.0);
}`;

const BLOCK_VERT = /* glsl */ `
${GROUND}
attribute vec4 aB; attribute float aE; attribute vec3 aR; uniform vec4 uRun; uniform vec2 uLies;
varying vec3 vW; varying vec3 vN;
void main() {
  float lie = smoothstep(-0.35, 0.35, uRun.y);
  float t = (uRun.x - max(uRun.y, 0.0)) * (0.8 + 0.6 * aB.y) + aB.z * 7.0;
  float hop = abs(sin(t * 2.3));
  float z = front(aB.x, aE, uRun.z) + mix(-5.0, 9.0, aB.z) + 2.5 * sin(t * 1.7);
  float s = (0.3 + 0.9 * aB.w * aB.w) * smoothstep(0.4, 2.0, uRun.x);
  float c1 = cos(t * 4.0), s1 = sin(t * 4.0), c2 = cos(aB.y * 6.3), s2 = sin(aB.y * 6.3);
  mat3 R = mat3(c2, 0.0, -s2, 0.0, 1.0, 0.0, s2, 0.0, c2) * mat3(1.0, 0.0, 0.0, 0.0, c1, s1, 0.0, -s1, c1);
  vec3 p = vec3(aB.x, ground(vec2(aB.x, z)) + s * 0.4 + hop * (1.0 + 4.5 * aB.y) * clamp(uRun.w, 0.15, 1.0), z) + R * (position * s);
  p = mix(p, aR + vec3(0.0, uLies.x + s * 0.25, 0.0) + R * (position * s * vec3(1.0, 0.8, 1.0)), lie);
  vW = p; vN = R * normal;
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}`;
const BLOCK_FRAG = /* glsl */ `
${COMMON}
varying vec3 vW; varying vec3 vN;
void main() {
  vec3 n = normalize(vN + (texture2D(tNoise, vW.xy / 1.7 + vW.z / 2.1).rgb - 0.5) * 0.9);
  gl_FragColor = vec4(fogged(${ALBEDO} * (snowLight(vW, n, 0.0) + moving(vW, n)), vW), 1.0);
}`;

const WRECK_VERT = /* glsl */ `
attribute vec3 aCol; uniform vec2 uLies; varying vec3 vW; varying vec3 vN; varying vec3 vC;
void main() {
  vW = position + vec3(0.0, uLies.x + ${(SINK * 0.8).toFixed(2)}, 0.0); vN = normal; vC = aCol;
  gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0);
}`;
const WRECK_FRAG = /* glsl */ `
${COMMON}
varying vec3 vW; varying vec3 vN; varying vec3 vC;
void main() {
  vec3 n = normalize(vN);
  if (dot(n, cameraPosition - vW) < 0.0) n = -n;
  // (snow on what looks up)
  vec3 alb = mix(vC, ${ALBEDO}, smoothstep(0.45, 0.8, n.y + (texture2D(tNoise, vW.xz * 1.3).r - 0.5) * 0.7));
  gl_FragColor = vec4(fogged(alb * (snowLight(vW, n, 0.0) + moving(vW, n)), vW), 1.0);
}`;

const CLOUD_VERT = /* glsl */ `
${GROUND}
attribute vec4 aB; attribute float aE; uniform vec4 uRun; uniform float time;
varying vec2 vUv; varying float vA; varying vec3 vW; varying float vLow; varying float vSeed;
void main() {
  // aB: across, how far back (0 the head .. 1), two dice
  float still = max(uRun.y, 0.0);
  float born = smoothstep(0.3, 2.6, uRun.x - aB.y * 1.4);
  float back = aB.y * 42.0;
  float roll = uRun.x * 1.9 + aB.z * 6.3;
  // (when the snow stands the air goes on a little, and up)
  float on = 9.0 * (1.0 - exp(-still * 0.9)) * (0.4 + aB.w);
  float foot = step(0.62, aB.w);
  back = mix(back, aB.y * 5.0 - 1.5, foot);
  vec2 q = vec2(aB.x + 3.0 * sin(roll * 0.7 + aB.w * 9.0), front(aB.x, aE, uRun.z) + back - 3.0 - on);
  float r = mix(mix(3.2, 8.5, sqrt(aB.y)), 3.4, foot) * (0.7 + 0.6 * aB.z) * born * (1.0 + 0.2 * still);
  float g = ground(vec2(clamp(q.x, -60.0, 60.0), q.y));
  float y = g + r * 0.45 + mix(mix(1.5, 8.0, aB.w * sqrt(aB.y)), 0.2, foot) + 1.2 * sin(roll) + still * (0.5 + 1.1 * aB.w);
  vec3 p = vec3(q.x, y, q.y);
  vec4 mv = viewMatrix * vec4(p, 1.0);
  float c = cos(roll * 0.25), s = sin(roll * 0.25);
  vUv = position.xy;
  mv.xy += mat2(c, s, -s, c) * position.xy * r;
  // (nobody is left blind in it: it thins out where the camera is)
  float d = length(mv.xyz);
  vA = born * smoothstep(5.0, 0.8 + aB.w * 2.0, still) * smoothstep(2.0, 16.0, d) * mix(0.95, 0.6, aB.y);
  // (none of it in the house: its roof would cut it)
  if (abs(q.x) < uGap.x + r) vA *= smoothstep(0.5, 1.1, (q.y - 19.0) / max(r, 0.5));
  vW = (vec4(mv.xyz - viewMatrix[3].xyz, 0.0) * viewMatrix).xyz;
  vLow = g; vSeed = aB.z * 17.0 + aB.w * 5.0;
  gl_Position = projectionMatrix * mv;
}`;
const CLOUD_FRAG = /* glsl */ `
${COMMON}
${GROUND}
uniform vec4 uRun; uniform vec3 uOpen;
varying vec2 vUv; varying float vA; varying vec3 vW; varying float vLow; varying float vSeed;
void main() {
  float r = length(vUv);
  if (r > 1.0) discard;
  vec4 a = texture2D(tNoise, vUv * 0.23 + vSeed + uRun.x * 0.015), b = texture2D(tNoise, vUv * 0.61 - vSeed - uRun.x * 0.03);
  float puff = a.g * 0.65 + b.r * 0.35;
  float al = smoothstep(1.0, 0.45, r + (0.5 - puff) * 0.9) * vA * smoothstep(-0.3, 2.4, vW.y - (abs(vW.x) < 60.0 ? ground(vW.xz) : vLow)) * smoothstep(1.0, 0.72, r);
  if (al < 0.01) discard;
  // a ball of it: lit from the key's side, its own shade underneath
  vec3 n = normalize(vec3(vUv + (vec2(a.r, b.g) - 0.5) * 0.9, sqrt(max(0.0, 1.0 - r * r)) + 0.25));
  n = (vec4(n, 0.0) * viewMatrix).xyz;
  // (light goes through it and about in it: no side of it is dark)
  vec3 e = snowLight(vW, n, 1.0) * (0.84 + 0.16 * n.y) + 0.35 * moving(vW, n);
  gl_FragColor = vec4(fogged(vec3(0.53, 0.6, 0.71) * e * (0.72 + 0.5 * puff), vW), al);
}`;

/** Red lamps: those on the masts turn, those along the sides run down the slope one after the other. */
const LAMP_VERT = /* glsl */ `
attribute vec3 aQ; uniform float time; uniform float uWarn; varying vec2 vUv; varying float vI;
void main() {
  vec4 mv = viewMatrix * vec4(position, 1.0);
  float d = -mv.z;
  float turn = aQ.z < 9.0 ? pow(0.5 + 0.5 * cos(time * 6.2832 * 0.9 + aQ.z * 1.7), 3.0) : smoothstep(0.55, 1.0, cos(time * 6.2832 * 0.9 - aQ.z * 0.9));
  float s = (aQ.z < 9.0 ? 2.4 : 1.1) * (0.7 + 0.5 * turn) * (1.0 + d * 0.006);
  mv.xy += aQ.xy * s; mv.z += 0.4;
  vUv = aQ.xy; vI = uWarn * (0.12 + turn);
  gl_Position = projectionMatrix * mv;
}`;
const LAMP_FRAG = /* glsl */ `
varying vec2 vUv; varying float vI;
void main() {
  float r = length(vUv);
  float g = exp(-r * r * 26.0) * 2.6 + 0.35 * pow(max(1.0 - r, 0.0), 2.6);
  gl_FragColor = vec4(vec3(1.0, 0.07, 0.03) * g * vI * ${glsl(1.9)}, 1.0);
}`;

const ZONE_VERT = /* glsl */ `
attribute float aEdge; varying float vE; varying vec3 vW;
void main() { vE = aEdge; vW = position; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }`;
const ZONE_FRAG = /* glsl */ `
uniform float time; uniform float uWarn; uniform vec4 uRun; uniform float fogDensity;
varying float vE; varying vec3 vW;
void main() {
  // (two flashes a second at the most: faster as it comes)
  float beat = 0.5 + 0.5 * cos(time * 6.2832 * (uRun.x > 0.0 ? 2.0 : 1.2));
  float w = fwidth(vE);
  float band = 1.0 - smoothstep(1.3 - w, 1.3 + w, vE);
  // the edge: a band of arrows that point out; inside: stripes that run the same way
  float s = fract((vW.z + abs(vW.x) * 0.6 + time * 5.0) / 6.0);
  float aa = fwidth((vW.z + abs(vW.x) * 0.6) / 6.0);
  float stripe = smoothstep(0.0, aa * 1.5, s) * (1.0 - smoothstep(0.34, 0.34 + aa * 1.5, s)) * smoothstep(0.6, 0.15, aa);
  float a = max(band * (0.55 + 0.4 * beat), stripe * (0.16 + 0.26 * beat) * smoothstep(0.0, 6.0, vE + 3.0));
  vec3 c = mix(vec3(1.0, 0.05, 0.02), vec3(1.0, 0.32, 0.04), band * (1.0 - beat)) * ${glsl(1.5)};
  gl_FragColor = vec4(c, a * uWarn * exp(-fogDensity * 0.6 * length(cameraPosition - vW)));
}`;
