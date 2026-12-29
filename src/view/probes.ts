// Image-based light (docs/handoff/look.md): each arena's reflections come from the arena itself. When it has loaded,
// the scene (sky, surroundings, lit arena; no cars or effects) is rendered into a cube at each of the theme's probes,
// prefiltered with GGX for five roughness levels and laid out as octahedral tiles in one half-float atlas (levels
// across, probes down), so the arena shader needs a single extra sampler. Each probe has a box: a point takes the
// first probe whose box holds it, and the reflected ray is carried to that box's walls (parallax), so lamps and walls
// stand where they are in a polished floor. The cube of the probe with the largest box (the open arena,
// not a room in it) also becomes the cars' environment.
import * as THREE from "three";
import type { Culler } from "./cull.ts";

/** p: where the cube is taken; box: the space it stands for [x0, y0, z0, x1, y1, z1]. */
export interface Probe {
  p: [number, number, number];
  box: [number, number, number, number, number, number];
}
export const MAX_PROBES = 4;
const TILE = 128;
const LEVELS = 5;
/** Roughness of each level. */
const ROUGH = [0.06, 0.22, 0.42, 0.68, 1.0];

export interface ProbeSet {
  tex: THREE.Texture;
  n: number;
  lo: THREE.Vector4[];
  hi: THREE.Vector4[];
  pos: THREE.Vector3[];
  /** Mean radiance of each probe (its light level: reflections in a darker spot are scaled by it), in lo.w. */
  car: THREE.Texture;
  dispose(): void;
}

/** GLSL for a shader that reads the atlas: envAt(dir, roughness, probe) and envBox(point, dir, probe). */
export const PROBE_GLSL = /* glsl */ `
uniform sampler2D tEnv; uniform int uEnvN; uniform vec4 uEnvLo[${MAX_PROBES}]; uniform vec4 uEnvHi[${MAX_PROBES}]; uniform vec3 uEnvP[${MAX_PROBES}];
vec2 octa(vec3 d) {
  d /= abs(d.x) + abs(d.y) + abs(d.z);
  vec2 e = d.y >= 0.0 ? d.xz : (1.0 - abs(d.zx)) * vec2(d.x >= 0.0 ? 1.0 : -1.0, d.z >= 0.0 ? 1.0 : -1.0);
  return e * 0.5 + 0.5;
}
int probeOf(vec3 p) {
  for (int i = 0; i < ${MAX_PROBES}; i++) {
    if (i >= uEnvN) break;
    if (all(greaterThan(p, uEnvLo[i].xyz)) && all(lessThan(p, uEnvHi[i].xyz))) return i;
  }
  return 0;
}
vec3 envTile(vec2 o, float lv, int k) {
  vec2 q = (o * ${(TILE - 4).toFixed(1)} + 2.0) / ${TILE.toFixed(1)};
  return texture2D(tEnv, vec2((lv + q.x) / ${LEVELS.toFixed(1)}, (float(k) + q.y) / ${MAX_PROBES.toFixed(1)})).rgb;
}
vec3 envAt(vec3 d, float rough, int k) {
  float l = rough < ${ROUGH[1]} ? (rough - ${ROUGH[0]}) / ${(ROUGH[1] - ROUGH[0]).toFixed(3)}
    : rough < ${ROUGH[2]} ? 1.0 + (rough - ${ROUGH[1]}) / ${(ROUGH[2] - ROUGH[1]).toFixed(3)}
    : rough < ${ROUGH[3]} ? 2.0 + (rough - ${ROUGH[2]}) / ${(ROUGH[3] - ROUGH[2]).toFixed(3)}
    : 3.0 + (rough - ${ROUGH[3]}) / ${(1 - ROUGH[3]).toFixed(3)};
  l = clamp(l, 0.0, ${(LEVELS - 1).toFixed(1)});
  #ifdef LITE
  return envTile(octa(d), floor(l + 0.5), k);
  #endif
  float a = min(floor(l), ${(LEVELS - 2).toFixed(1)});
  vec2 o = octa(d);
  return mix(envTile(o, a, k), envTile(o, a + 1.0, k), l - a);
}
vec3 envBox(vec3 p, vec3 r, int k) {
  vec3 q = vec3(abs(r.x) < 1e-4 ? 1e-4 : r.x, abs(r.y) < 1e-4 ? 1e-4 : r.y, abs(r.z) < 1e-4 ? 1e-4 : r.z);
  vec3 a = (uEnvLo[k].xyz - p) / q, b = (uEnvHi[k].xyz - p) / q;
  vec3 m = max(a, b);
  float t = max(min(m.x, min(m.y, m.z)), 0.0);
  return normalize(p + r * t - uEnvP[k]);
}`;

const quad = "varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }";
const filterFrag = /* glsl */ `
uniform samplerCube tCube; uniform float rough; varying vec2 vUv;
vec3 deocta(vec2 e) {
  e = e * 2.0 - 1.0;
  vec3 d = vec3(e.x, 1.0 - abs(e.x) - abs(e.y), e.y);
  if (d.y < 0.0) d.xz = (1.0 - abs(d.zx)) * vec2(d.x >= 0.0 ? 1.0 : -1.0, d.z >= 0.0 ? 1.0 : -1.0);
  return normalize(d);
}
float vdc(uint b) {
  b = (b << 16u) | (b >> 16u); b = ((b & 0x55555555u) << 1u) | ((b & 0xAAAAAAAAu) >> 1u);
  b = ((b & 0x33333333u) << 2u) | ((b & 0xCCCCCCCCu) >> 2u); b = ((b & 0x0F0F0F0Fu) << 4u) | ((b & 0xF0F0F0F0u) >> 4u);
  b = ((b & 0x00FF00FFu) << 8u) | ((b & 0xFF00FF00u) >> 8u); return float(b) * 2.3283064365386963e-10;
}
void main() {
  // (two texels of border past the octahedron's edge, mirrored across it, so bilinear reads don't seam)
  vec2 e = (vUv * ${TILE.toFixed(1)} - 2.0) / ${(TILE - 4).toFixed(1)};
  if (e.x < 0.0) e = vec2(-e.x, 1.0 - e.y); else if (e.x > 1.0) e = vec2(2.0 - e.x, 1.0 - e.y);
  if (e.y < 0.0) e = vec2(1.0 - e.x, -e.y); else if (e.y > 1.0) e = vec2(1.0 - e.x, 2.0 - e.y);
  vec3 N = deocta(e);
  vec3 up = abs(N.y) < 0.99 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
  vec3 T = normalize(cross(up, N)), B = cross(N, T);
  float a = rough * rough, a2 = a * a;
  vec3 sum = vec3(0.0); float w = 0.0;
  for (uint i = 0u; i < 96u; i++) {
    vec2 x = vec2((float(i) + 0.5) / 96.0, vdc(i));
    float ph = 6.2831853 * x.x, ct = sqrt((1.0 - x.y) / (1.0 + (a2 - 1.0) * x.y)), st = sqrt(1.0 - ct * ct);
    vec3 H = T * (st * cos(ph)) + B * (st * sin(ph)) + N * ct;
    vec3 L = 2.0 * dot(N, H) * H - N;
    float nl = dot(N, L);
    if (nl <= 0.0) continue;
    float d = ct * ct * (a2 - 1.0) + 1.0, pdf = a2 / (3.14159 * d * d) * 0.25;
    float lod = 0.5 * log2(6.0 * 256.0 * 256.0 / (96.0 * pdf * 4.0 * 3.14159)) + 1.0;
    // (three's cubes are left-handed in x; a lamp's texel must not become a firefly)
    vec3 c = min(textureLod(tCube, vec3(-L.x, L.yz), clamp(lod, 0.0, 7.0)).rgb, vec3(24.0));
    sum += c * nl; w += nl;
  }
  gl_FragColor = vec4(sum / max(w, 1e-4), 1.0);
}`;

const copyFrag = `uniform sampler2D tFrom; uniform float k; uniform int row; void main() { gl_FragColor = vec4(texelFetch(tFrom, ivec2(gl_FragCoord.xy) - ivec2(0, row), 0).rgb, k); }`;
/** Frames in which a probe taken again takes the old one's place. */
const FADE = 40;
/** The culler's views the probes' faces have (0..3 are the players'). */
const VIEWS = 8;

/** What THREE.PMREMGenerator does in one call, 8 ms of it on integrated graphics: here in pieces. */
interface Pmrem {
  _lodMeshes: THREE.Mesh[];
  _sizeLods: number[];
  _ggxMaterial: THREE.ShaderMaterial;
  _pingPongRenderTarget: THREE.WebGLRenderTarget;
  _lodMax: number;
  _cubeSize: number;
  _textureToCubeUV(from: THREE.Texture, to: THREE.WebGLRenderTarget): void;
}
/** The pieces: [level, part, of how many], some 10,000 texels each; the last ones are small and go together. */
const CAR_PIECES: [number, number, number][][] = [
  [[0, 0, 1]],
  ...Array.from({ length: 10 }, (_, i): [number, number, number][] => [[1, i, 10]]),
  ...Array.from({ length: 3 }, (_, i): [number, number, number][] => [[2, i, 3]]),
  [
    [3, 0, 1],
    [4, 0, 1],
  ],
  [5, 6, 7, 8, 9, 10].map((l): [number, number, number] => [l, 0, 1]),
];

/** Takes the probes: all at once when an arena has loaded, and again a piece at a time (`step`) where the light changes. */
export class ProbeCam {
  readonly set: ProbeSet;
  private cube: THREE.WebGLCubeRenderTarget;
  private cam: THREE.CubeCamera;
  private atlas: THREE.WebGLRenderTarget;
  private mat: THREE.ShaderMaterial;
  private tri: THREE.Mesh;
  private fs = new THREE.Scene();
  private ortho = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private pm: THREE.PMREMGenerator;
  private carRt: THREE.WebGLRenderTarget | null = null;
  /** Where a probe is taken again: what is seen fades to it. */
  private next: THREE.WebGLRenderTarget;
  private carNext: THREE.WebGLRenderTarget | null = null;
  private copy: THREE.ShaderMaterial;
  fading: { i: number; left: number; mean: number } | null = null;
  private px = new Uint16Array(TILE * TILE * 4);
  private at = 0;
  /** The next piece of the cars' reflection. */
  private carAt = 0;
  private eye = new THREE.PerspectiveCamera(90, 1, 0.4, 2400);
  /** Numbers on their way back from the card. */
  private asked: { buffer: WebGLBuffer; sync: WebGLSync; frames: number; i: number } | null = null;
  /** The probe the cars reflect. */
  private open = 0;
  private gone = false;

  /** `hide`: what must not show in a reflection (cars, effects, pickups). `cull`: for probes that are taken again: what a
   * face sees of the still scene is worked out once. */
  constructor(
    private gl: THREE.WebGLRenderer,
    private scene: THREE.Scene,
    private sky: THREE.Object3D,
    private probes: Probe[],
    private hide: THREE.Object3D[],
    private cull: Culler | null = null,
  ) {
    this.cube = new THREE.WebGLCubeRenderTarget(256, {
      type: THREE.HalfFloatType,
      generateMipmaps: true,
      minFilter: THREE.LinearMipmapLinearFilter,
    });
    this.cam = new THREE.CubeCamera(0.4, 2400, this.cube);
    this.cam.coordinateSystem = gl.coordinateSystem;
    this.cam.updateCoordinateSystem();
    this.atlas = new THREE.WebGLRenderTarget(TILE * LEVELS, TILE * MAX_PROBES, {
      type: THREE.HalfFloatType,
      depthBuffer: false,
    });
    this.next = new THREE.WebGLRenderTarget(TILE * LEVELS, TILE, { type: THREE.HalfFloatType, depthBuffer: false });
    this.copy = new THREE.ShaderMaterial({
      vertexShader: quad,
      fragmentShader: copyFrag,
      uniforms: { tFrom: { value: null }, k: { value: 1 }, row: { value: 0 } },
      blending: THREE.NormalBlending,
      transparent: true,
      depthTest: false,
      depthWrite: false,
    });
    this.mat = new THREE.ShaderMaterial({
      vertexShader: quad,
      fragmentShader: filterFrag,
      uniforms: { tCube: { value: this.cube.texture }, rough: { value: 0 } },
      depthTest: false,
      depthWrite: false,
    });
    this.tri = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.mat);
    this.tri.frustumCulled = false;
    this.fs.add(this.tri);
    this.pm = new THREE.PMREMGenerator(gl);
    const n = Math.min(MAX_PROBES, probes.length);
    this.set = {
      tex: this.atlas.texture,
      n,
      lo: [],
      hi: [],
      pos: [],
      car: null as unknown as THREE.Texture,
      dispose: () => this.dispose(),
    };
    const size = ({ box: b }: Probe) => (b[3] - b[0]) * (b[4] - b[1]) * (b[5] - b[2]);
    for (let i = 1; i < n; i++) if (size(probes[i]) > size(probes[this.open])) this.open = i;
    for (let i = 0; i < MAX_PROBES; i++) {
      const P = probes[Math.min(i, n - 1)];
      this.set.pos.push(new THREE.Vector3(...P.p));
      this.set.lo.push(new THREE.Vector4(P.box[0], P.box[1], P.box[2], 0.1));
      this.set.hi.push(new THREE.Vector4(P.box[3], P.box[4], P.box[5], 1));
    }
  }

  /** The pieces of one probe: its six faces, the cars' reflections (one probe's), its levels, its mean. */
  private static PIECES = 6 + 1 + LEVELS + 1;

  /** Everything, now. */
  all(): void {
    this.at = 0;
    for (let i = 0; i < this.set.n * ProbeCam.PIECES; i++) this.step(true);
  }

  /** The next piece is a small one (not a drawing of the scene). */
  get light(): boolean {
    return this.at % ProbeCam.PIECES > 5;
  }

  /** The next piece. `now`: its mean read at once (else when the card has it). */
  step(now = false): void {
    const { gl } = this;
    const i = Math.floor(this.at / ProbeCam.PIECES),
      k = this.at % ProbeCam.PIECES;
    this.at = (this.at + 1) % (this.set.n * ProbeCam.PIECES);
    const clear = gl.autoClear,
      target = gl.getRenderTarget();
    if (k < 6) this.face(i, k);
    else if (k === 6) {
      if (i === this.open) {
        gl.autoClear = false;
        if (now || !this.carNext) {
          this.carNext = this.pm.fromCubemap(this.cube.texture, this.carNext);
          this.carAt = 0;
        } else {
          for (const [l, part, of] of CAR_PIECES[this.carAt]) this.carPiece(this.carNext, l, part, of);
          this.carAt = (this.carAt + 1) % CAR_PIECES.length;
          // (as many calls as it has pieces)
          if (this.carAt) this.at = i * ProbeCam.PIECES + k;
        }
        // (the first time: its twin, to be seen)
        this.carRt ??= this.pm.fromCubemap(this.cube.texture);
        this.set.car = this.carRt.texture;
      }
    } else if (k < 7 + LEVELS) {
      const l = k - 7;
      gl.autoClear = false;
      this.mat.uniforms.rough.value = ROUGH[l];
      this.next.viewport.set(l * TILE, 0, TILE, TILE);
      gl.setRenderTarget(this.next);
      gl.render(this.fs, this.ortho);
    } else {
      const at = [(LEVELS - 1) * TILE, 0, TILE, TILE] as const;
      if (now) {
        gl.readRenderTargetPixels(this.next, ...at, this.px);
        this.mean(i, 1);
        this.fade();
      } else this.ask(i, at);
    }
    gl.setRenderTarget(target);
    gl.autoClear = clear;
  }

  /** Part of one level of the cars' reflection (PMREMGenerator._applyGGXFilter, within a scissor). */
  private carPiece(to: THREE.WebGLRenderTarget, level: number, part: number, of: number): void {
    const { gl } = this,
      P = this.pm as unknown as Pmrem;
    if (!level) {
      P._textureToCubeUV(this.cube.texture, to);
      return;
    }
    const mesh = P._lodMeshes[level],
      last = P._lodMeshes.length - 1,
      a = level / last,
      b = (level - 1) / last;
    const U = P._ggxMaterial.uniforms,
      size = P._sizeLods[level],
      x = 3 * size * Math.max(0, level - P._lodMax + 4),
      y = 4 * (P._cubeSize - size),
      y0 = Math.floor((2 * size * part) / of),
      y1 = Math.floor((2 * size * (part + 1)) / of);
    mesh.material = P._ggxMaterial;
    const draw = (from: THREE.WebGLRenderTarget, into: THREE.WebGLRenderTarget, rough: number, mip: number) => {
      U.envMap.value = from.texture;
      U.roughness.value = rough;
      U.mipInt.value = P._lodMax - mip;
      into.viewport.set(x, y, 3 * size, 2 * size);
      into.scissor.set(x, y + y0, 3 * size, y1 - y0);
      into.scissorTest = true;
      gl.setRenderTarget(into);
      gl.render(mesh, this.ortho);
    };
    draw(to, P._pingPongRenderTarget, Math.sqrt(a * a - b * b) * a * 1.25, level - 1);
    draw(P._pingPongRenderTarget, to, 0, level);
  }

  /** What was read of probe `i` is in: its light level, and its fading in. */
  private mean(i: number, left: number): void {
    const { px } = this;
    let sum = 0;
    for (let q = 0; q < px.length; q += 64)
      sum +=
        0.3 * THREE.DataUtils.fromHalfFloat(px[q]) +
        0.5 * THREE.DataUtils.fromHalfFloat(px[q + 1]) +
        0.2 * THREE.DataUtils.fromHalfFloat(px[q + 2]);
    this.fading = { i, left, mean: Math.max(0.005, sum / (px.length / 64)) };
  }

  /** Asks for pixels of the probe just taken. three.js's own way asks the card every 4 ms whether they are there, and each
   * time the main thread waits until the card has done all it was given: poll() looks once a frame, and never waits. */
  private ask(i: number, at: readonly [number, number, number, number]): void {
    const c = this.gl.getContext() as WebGL2RenderingContext;
    this.forget();
    this.gl.setRenderTarget(this.next);
    const buffer = c.createBuffer()!;
    c.bindBuffer(c.PIXEL_PACK_BUFFER, buffer);
    c.bufferData(c.PIXEL_PACK_BUFFER, this.px.byteLength, c.STREAM_READ);
    c.readPixels(...at, c.RGBA, c.HALF_FLOAT, 0);
    c.bindBuffer(c.PIXEL_PACK_BUFFER, null);
    this.asked = { buffer, sync: c.fenceSync(c.SYNC_GPU_COMMANDS_COMPLETE, 0)!, frames: 0, i };
  }
  private forget(): void {
    if (!this.asked) return;
    const c = this.gl.getContext() as WebGL2RenderingContext;
    c.deleteBuffer(this.asked.buffer);
    c.deleteSync(this.asked.sync);
    this.asked = null;
  }
  /** Every frame: takes in what was asked for, once it is there. */
  poll(): void {
    const A = this.asked;
    if (!A || ++A.frames < 4) return;
    const c = this.gl.getContext() as WebGL2RenderingContext;
    if (c.getSyncParameter(A.sync, c.SYNC_STATUS) !== c.SIGNALED) return;
    c.bindBuffer(c.PIXEL_PACK_BUFFER, A.buffer);
    c.getBufferSubData(c.PIXEL_PACK_BUFFER, 0, this.px);
    c.bindBuffer(c.PIXEL_PACK_BUFFER, null);
    this.forget();
    this.mean(A.i, FADE);
  }

  /** Every frame: a little more of the probe that was last taken. False: nothing to do. */
  fade(): boolean {
    const F = this.fading;
    if (!F || this.gone) return false;
    const { gl } = this,
      k = 1 / F.left,
      clear = gl.autoClear,
      target = gl.getRenderTarget();
    gl.autoClear = false;
    this.tri.material = this.copy;
    this.copy.uniforms.k.value = k;
    const over = (from: THREE.WebGLRenderTarget, to: THREE.WebGLRenderTarget) => {
      this.copy.uniforms.tFrom.value = from.texture;
      gl.setRenderTarget(to);
      gl.render(this.fs, this.ortho);
    };
    this.atlas.viewport.set(0, F.i * TILE, TILE * LEVELS, TILE);
    this.copy.uniforms.row.value = F.i * TILE;
    over(this.next, this.atlas);
    this.copy.uniforms.row.value = 0;
    if (F.i === this.open && this.carNext && this.carRt) {
      // (a quarter of it a frame, each in a quarter of the steps: it is ten times the arena's; past the widest levels
      // the sheet is empty)
      const { width: w, height: h } = this.carRt,
        q = h / 4;
      this.carRt.scissorTest = false;
      for (let b = 0; b < 4; b++) {
        if (F.left > 1 && b !== (F.left - 1) % 4) continue;
        this.copy.uniforms.k.value = 1 / (Math.floor((F.left - 1) / 4) + 1);
        this.carRt.viewport.set(0, b * q, b < 2 ? w : w / 2, q);
        over(this.carNext, this.carRt);
      }
    }
    this.tri.material = this.mat;
    gl.setRenderTarget(target);
    gl.autoClear = clear;
    const lo = this.set.lo[F.i];
    lo.w += (F.mean - lo.w) * k;
    if (--F.left <= 0) this.fading = null;
    return true;
  }

  private home = new THREE.Vector3();
  private face(i: number, k: number): void {
    const { gl, cam, sky } = this,
      P = this.probes[i];
    const was = this.hide.map((o) => o.visible);
    this.hide.forEach((o) => (o.visible = false));
    gl.autoClear = true;
    gl.setScissorTest(false);
    cam.position.set(...P.p);
    // (and back again after: its matrix is only made anew where the camera has moved, src/view/submit.ts)
    this.home.copy(sky.position);
    sky.position.set(...P.p);
    sky.updateMatrixWorld(true);
    cam.updateMatrixWorld(true);
    // (its smaller copies are made with the last face)
    this.cube.texture.generateMipmaps = k === 5;
    const eye = cam.children[k] as THREE.PerspectiveCamera;
    // (three.js looks through a cube's faces upside down; the pyramid is the same)
    this.eye.matrixWorld.copy(eye.matrixWorld);
    this.cull?.view(VIEWS + i * 6 + k, this.eye);
    gl.setRenderTarget(this.cube, k);
    gl.render(this.scene, eye);
    this.cull?.end();
    this.cube.texture.generateMipmaps = true;
    sky.position.copy(this.home);
    sky.updateMatrixWorld(true);
    this.hide.forEach((o, j) => (o.visible = was[j]));
  }

  /** It will not be taken again: only the pictures stay. */
  done(): void {
    this.forget();
    this.cube.dispose();
    this.mat.dispose();
    this.copy.dispose();
    this.next.dispose();
    this.carNext?.dispose();
    this.tri.geometry.dispose();
    this.pm.dispose();
  }

  private dispose(): void {
    this.gone = true;
    this.done();
    this.atlas.dispose();
    this.carRt?.dispose();
  }
}
