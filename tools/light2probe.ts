// Browser side of tools/light2.ts (loaded from the dev server into a game page): drivable sample spots from the nav
// grid, a chase-cam view at a spot measured in-page (display luma of the graded frame over a mask of arena floor /
// arena sides / car pixels: sky, surroundings and effects excluded) and a top-down orthographic picture of the arena.
import * as THREE from "three";
import { navFor } from "../src/sim/nav.ts";
import { fenceOf } from "../src/sim/arena.ts";

type Rb = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const rb = () => (window as unknown as { rb: Rb }).rb;

/** Nav nodes on every `every`-th cell in x and z, all levels: [x, y, z]. */
export function spots(every: number): number[][] {
  const w = rb().world;
  const nav = navFor(w.arena.world, w.spec.arena.size);
  const f = fenceOf(w.arena.def);
  const inside = (x: number, z: number) =>
    !f || ("r" in f ? Math.hypot(x, z) < f.r - 1 : Math.abs(x) < f.hx - 1 && Math.abs(z) < f.hz - 1);
  // reachable on wheels from the spawns (drives and drops), and spots with weapons / power-ups (by air)
  const seen = new Uint8Array(nav.count);
  const q: number[] = [];
  const seed = [
    ...w.spec.arena.spawns.map((s: { p: number[] }) => s.p),
    ...w.spec.arena.weapons.map((s: { p: number[] }) => s.p),
    ...w.spec.arena.powerSpots,
  ];
  for (const p of seed) {
    const n = nav.nearest({ x: p[0], y: p[1], z: p[2] });
    if (n >= 0 && !seen[n]) ((seen[n] = 1), q.push(n));
  }
  while (q.length) {
    const a = q.pop()!;
    for (let e = nav.fStart[a]; e < nav.fStart[a + 1]; e++) {
      const b = nav.fTo[e];
      if (!seen[b]) ((seen[b] = 1), q.push(b));
    }
  }
  const out: number[][] = [];
  for (let i = 0; i < nav.count; i++) {
    if (!seen[i] || !inside(nav.x[i], nav.z[i])) continue;
    const c = Math.round((nav.x[i] - nav.minX) / nav.cell - 0.5),
      r = Math.round((nav.z[i] - nav.minZ) / nav.cell - 0.5);
    if (c % every === 0 && r % every === 0) out.push([nav.x[i], nav.y[i], nav.z[i]]);
  }
  return out;
}

const maskArena = new THREE.ShaderMaterial({
  vertexShader:
    "varying float ny; void main(){ ny = normalize(mat3(modelMatrix) * normal).y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
  fragmentShader:
    "varying float ny; void main(){ gl_FragColor = ny > 0.5 ? vec4(1.0, 0.0, 0.0, 1.0) : vec4(0.0, 1.0, 0.0, 1.0); }",
});
const maskCar = new THREE.MeshBasicMaterial({ color: 0x0000ff });
const maskOther = new THREE.MeshBasicMaterial({ color: 0x000000 });
let c2: CanvasRenderingContext2D | null = null;

function grab(): Uint8ClampedArray {
  const cv = rb().renderer.gl.domElement as HTMLCanvasElement;
  if (!c2 || c2.canvas.width !== cv.width || c2.canvas.height !== cv.height) {
    const c = document.createElement("canvas");
    c.width = cv.width;
    c.height = cv.height;
    c2 = c.getContext("2d", { willReadFrequently: true })!;
  }
  c2.drawImage(cv, 0, 0);
  return c2.getImageData(0, 0, cv.width, cv.height).data;
}

function drawFrame(): void {
  const g = rb();
  const w = g.world;
  const views = g.views(0);
  g.arenaFx?.update(w.time);
  g.lighting?.frame(w, g.carViews, w.time, 1);
  g.renderer.render(views, (i: number) => {
    g.carViews.setViewer(w, i);
    g.fx.setViewer(i);
  });
}

/**
 * Mask: R = arena floor, G = arena side, B = car (opaque car parts), black = anything else opaque in front (props,
 * billboards, surroundings); sky, sprites and see-through things are left out.
 */
function drawMask(): Uint8ClampedArray {
  maskDraw();
  return grab();
}

function maskDraw(): void {
  const g = rb();
  const gl = g.renderer.gl as THREE.WebGLRenderer;
  const scene = g.renderer.scene as THREE.Scene;
  const cam = g.views(0)[0].cam as THREE.Camera;
  const undo: (() => void)[] = [];
  const inCars = new Set<THREE.Object3D>();
  g.carViews.root.traverse((o: THREE.Object3D) => inCars.add(o));
  scene.traverse((o: THREE.Object3D) => {
    const m = o as THREE.Mesh;
    if (!(m as unknown as { material?: unknown }).material) return;
    const mat = m.material as THREE.Material;
    const see = Array.isArray(mat)
      ? false
      : mat.transparent || !mat.depthWrite || mat.blending !== THREE.NormalBlending;
    const solid = (m.isMesh || (m as unknown as THREE.InstancedMesh).isInstancedMesh) && !see && !Array.isArray(mat);
    if (!solid || o === g.renderer.sky) {
      const v = o.visible;
      o.visible = false;
      undo.push(() => (o.visible = v));
      return;
    }
    m.material = o === g.arenaFx.mesh ? maskArena : inCars.has(o) ? maskCar : maskOther;
    undo.push(() => (m.material = mat));
  });
  const bg = scene.background;
  scene.background = null;
  gl.setRenderTarget(null);
  gl.setScissorTest(false);
  gl.setViewport(0, 0, g.renderer.width, g.renderer.height);
  gl.setClearColor(0x000000, 1);
  gl.clear(true, true, true);
  gl.render(scene, cam);
  scene.background = bg;
  for (const u of undo) u();
}

const luma = (d: Uint8ClampedArray, i: number) => 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
function pct(a: number[], p: number): number {
  if (!a.length) return -1;
  a.sort((x, y) => x - y);
  return a[Math.min(a.length - 1, Math.floor(a.length * p))];
}

/** Puts car 0 at (x, y, z) facing yaw (rad), settles it and the chase cam, measures the view. */
export function measure(x: number, y: number, z: number, yaw: number, settle = 0.6) {
  const g = rb();
  const c = g.world.cars[0];
  const put = () => {
    c.body.pos = { x, y: y + 1.2, z };
    c.body.q = { x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) };
    c.body.vel = { x: 0, y: 0, z: 0 };
    c.body.angVel = { x: 0, y: 0, z: 0 };
  };
  put();
  g.override[0] = {
    steer: 0,
    throttle: 0,
    brake: 1,
    pitch: 0,
    handbrake: true,
    wings: false,
    fire: false,
    drop: false,
  };
  g.advance(settle);
  drawFrame();
  const img = grab();
  const mask = drawMask();
  const play: number[] = [],
    floor: number[] = [],
    side: number[] = [],
    car: number[] = [];
  const W = g.renderer.width,
    H = g.renderer.height;
  // skip the top 8% (no HUD, but the sky and far wall tops sit there) is not needed: the mask excludes sky
  for (let py = 0; py < H; py += 2)
    for (let px = 0; px < W; px += 2) {
      const i = (py * W + px) * 4;
      const L = luma(img, i);
      if (mask[i + 2] > 128) car.push(L);
      else if (mask[i] > 128) {
        floor.push(L);
        play.push(L);
      } else if (mask[i + 1] > 128) {
        side.push(L);
        play.push(L);
      }
    }
  const n = (W * H) / 4;
  const p = c.body.pos;
  const bi = g.cams[0].boomInfo;
  return {
    at: [p.x, p.y, p.z],
    boom: bi.full > 0 ? bi.now / bi.full : 1,
    cover: play.length / n,
    carPx: car.length,
    play: [pct(play, 0.1), pct(play, 0.5)],
    floor: [pct(floor, 0.1), pct(floor, 0.5)],
    side: [pct(side, 0.1), pct(side, 0.5)],
    car: [pct(car, 0.1), pct(car, 0.5), pct(car, 0.9)],
  };
}

/** The view as a JPEG data URL (after measure()). */
export function snap(): string {
  drawFrame();
  return (rb().renderer.gl.domElement as HTMLCanvasElement).toDataURL("image/jpeg", 0.85);
}

/** Top-down orthographic picture of the play space (half = half size m), graded like the game. */
export function top(half: number, y = 160): string {
  const g = rb();
  const cam = new THREE.OrthographicCamera(-half, half, half, -half, 1, y + 60);
  cam.position.set(0, y, 0);
  cam.up.set(0, 0, -1);
  cam.lookAt(0, 0, 0);
  cam.updateMatrixWorld();
  const pc = cam as unknown as THREE.PerspectiveCamera;
  pc.updateProjectionMatrix = () => THREE.OrthographicCamera.prototype.updateProjectionMatrix.call(cam);
  const fake = { cam: pc, rect: { x: 0, y: 0, w: g.renderer.width, h: g.renderer.height }, flash: 0 };
  const side = Math.min(g.renderer.width, g.renderer.height);
  fake.rect = { x: 0, y: 0, w: side, h: side };
  const fogs: { u: THREE.IUniform; v: number }[] = [];
  g.renderer.scene.traverse((o: THREE.Object3D) => {
    const u = ((o as THREE.Mesh).material as THREE.ShaderMaterial | undefined)?.uniforms?.fogDensity;
    if (u && typeof u.value === "number") (fogs.push({ u, v: u.value }), (u.value = 0));
  });
  const fog = g.renderer.scene.fog as THREE.Fog | null;
  const far = fog?.far ?? 0;
  if (fog) fog.far = 1e6;
  g.renderer.render([fake], () => {});
  for (const f of fogs) f.u.value = f.v;
  if (fog) fog.far = far;
  const cv = g.renderer.gl.domElement as HTMLCanvasElement;
  const out = document.createElement("canvas");
  out.width = out.height = side;
  out.getContext("2d")!.drawImage(cv, 0, 0, side, side, 0, 0, side, side);
  return out.toDataURL("image/jpeg", 0.85);
}

/** The mask of the current view as a data URL (debugging). */
export function maskShot(): string {
  drawMask();
  return (rb().renderer.gl.domElement as HTMLCanvasElement).toDataURL("image/png");
}

/** The current view with the arena pixels under `th` (display luma) painted magenta: where the darkness is. */
export function darkShot(th: number): string {
  drawFrame();
  const img = grab();
  const mask = drawMask();
  const W = rb().renderer.width,
    H = rb().renderer.height;
  const out = new ImageData(W, H);
  for (let i = 0; i < W * H * 4; i += 4) {
    const dark = (mask[i] > 128 || mask[i + 1] > 128) && mask[i + 2] < 128 && luma(img, i) < th;
    out.data.set(dark ? [255, 0, 255, 255] : [img[i], img[i + 1], img[i + 2], 255], i);
  }
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  c.getContext("2d")!.putImageData(out, 0, 0);
  return c.toDataURL("image/jpeg", 0.85);
}

let rp: Uint8Array | null = null;
/** The frame just drawn, read straight from the canvas's back buffer (bottom row first; fine for statistics). */
function read(): Uint8Array {
  const g = rb();
  const three = g.renderer.gl as THREE.WebGLRenderer;
  const gl = three.getContext();
  const W = gl.drawingBufferWidth,
    H = gl.drawingBufferHeight;
  if (!rp || rp.length !== W * H * 4) rp = new Uint8Array(W * H * 4);
  three.setRenderTarget(null);
  gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, rp);
  return rp;
}

const BINS = 4096; // luma in 1/16 steps
const hist = [0, 1, 2, 3].map(() => new Uint32Array(BINS)); // play, floor, side, car
function hpct(h: Uint32Array, n: number, p: number): number {
  if (!n) return -1;
  const k = Math.min(n - 1, Math.floor(n * p));
  let c = 0;
  for (let i = 0; i < BINS; i++) {
    c += h[i];
    if (c > k) return i / 16;
  }
  return 255;
}

/** The current view's numbers (the same as measure()'s), from two reads of the frame: picture and mask. */
function stats() {
  const g = rb();
  drawFrame();
  const img = read().slice();
  maskDraw();
  const mask = read();
  for (const h of hist) h.fill(0);
  const cnt = [0, 0, 0, 0];
  for (let i = 0; i < img.length; i += 4) {
    const b = Math.round((0.2126 * img[i] + 0.7152 * img[i + 1] + 0.0722 * img[i + 2]) * 16);
    if (mask[i + 2] > 128) (hist[3][b]++, cnt[3]++);
    else if (mask[i] > 128) (hist[1][b]++, hist[0][b]++, cnt[1]++, cnt[0]++);
    else if (mask[i + 1] > 128) (hist[2][b]++, hist[0][b]++, cnt[2]++, cnt[0]++);
  }
  const n = img.length / 4;
  const p = g.world.cars[0].body.pos;
  const bi = g.cams[0].boomInfo;
  const q = (k: number, ...ps: number[]) => ps.map((x) => hpct(hist[k], cnt[k], x));
  return {
    at: [p.x, p.y, p.z],
    boom: bi.full > 0 ? bi.now / bi.full : 1,
    cover: cnt[0] / n,
    // scaled to the old every-other-pixel count at 960 x 540, which the summary's "car in view" test uses
    carPx: Math.round((cnt[3] * (960 * 540)) / 4 / n),
    play: q(0, 0.1, 0.5),
    floor: q(1, 0.1, 0.5),
    side: q(2, 0.1, 0.5),
    car: q(3, 0.1, 0.5, 0.9),
  };
}

const HOLD = { steer: 0, throttle: 0, brake: 1, pitch: 0, handbrake: true, wings: false, fire: false, drop: false };

/**
 * The fast survey: for each spot [x, y, z] the car is dropped in once and settles (0.6 s), then is turned in place for
 * the other three headings (the chase cam snaps round and gets 0.2 s for its boom): four views' numbers per spot, all
 * spots in one call. measure() settles the fall again for every heading and reads the frame through a 2D canvas.
 */
export function measureSpots(pts: number[][]) {
  const g = rb();
  const c = g.world.cars[0];
  g.override[0] = HOLD;
  const out = [];
  for (const [x, y, z] of pts) {
    const yaw0 = Math.atan2(-x, -z);
    const views = [];
    let rest = { x, y: y + 1.2, z };
    for (let k = 0; k < 4; k++) {
      const yaw = yaw0 + (k * Math.PI) / 2;
      c.body.pos = { ...rest };
      c.body.q = { x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) };
      c.body.vel = { x: 0, y: 0, z: 0 };
      c.body.angVel = { x: 0, y: 0, z: 0 };
      g.cams[0].reset();
      g.advance(k ? 0.2 : 0.6);
      // the next heading starts just above where the car came to rest
      if (!k) rest = { x: c.body.pos.x, y: c.body.pos.y + 0.05, z: c.body.pos.z };
      views.push(stats());
    }
    out.push(views);
  }
  return out;
}
