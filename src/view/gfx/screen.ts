// The views' own passes at half the screen's size (docs/handoff/gfx-scene.md; a third of a supersampled picture's: what
// they find has no use for the finer pixels), each view before it is drawn: the arena, its dressing
// and the cars as depth + normal; ambient occlusion from those (GTAO: the horizon either way along a few slices); and
// reflections, marched along the floors' mirror rays through the same depth and coloured from the view's last frame
// (it is still in the scene target then). The results go into one texture array the lit shaders read with one sampler
// (SCREEN_GLSL): layer 0 occlusion + depth, 1 the reflections sharp, 2 blurred.
import * as THREE from "three";
import { CASTER_VERT, type Casters, trio } from "./casters.ts";
import type { Gfx, Level } from "./settings.ts";

/** Shared by reference with the lit shaders. x: occlusion on; y: reflections on; z, w: picture pixel -> texture. */
export const SCREEN_U = {
  tScreen: { value: null as THREE.Texture | null },
  uScreen: { value: new THREE.Vector4() },
  /** Their pixels per pixel of the picture. */
  uScreenK: { value: 0.5 },
};
export const SCREEN_NAMES = Object.keys(SCREEN_U);

/** occlusion(depth): the screen's AO at this fragment; mirror(offset, blur): the reflection there, rgb already times a. */
export const SCREEN_GLSL = /* glsl */ `
precision highp sampler2DArray;
uniform sampler2DArray tScreen; uniform vec4 uScreen; uniform float uScreenK;
float occlusion(float depth) {
  if (uScreen.x < 0.5) return 1.0;
  vec2 h = gl_FragCoord.xy * uScreenK - 0.5;
  ivec2 b = ivec2(floor(h));
  vec2 f = h - vec2(b);
  float s = 0.0, w = 1e-4;
  for (int i = 0; i < 4; i++) {
    ivec2 o = ivec2(i & 1, i >> 1);
    vec2 t = texelFetch(tScreen, ivec3(b + o, 0), 0).rg;
    float k = (o.x == 1 ? f.x : 1.0 - f.x) * (o.y == 1 ? f.y : 1.0 - f.y) * exp2(-abs(t.y - depth) * 24.0 / (0.4 + 0.03 * depth)) + 1e-5;
    s += t.x * k; w += k;
  }
  return min(s / w, 1.0);
}
vec4 mirror(vec2 off, float blur) {
  if (uScreen.y < 0.5) return vec4(0.0);
  vec2 uv = gl_FragCoord.xy * uScreen.zw + off;
  return mix(textureLod(tScreen, vec3(uv, 1.0), 0.0), textureLod(tScreen, vec3(uv, 2.0), 0.0), blur);
}`;

const quad = "void main(){ gl_Position = vec4(position.xy, 0.0, 1.0); }";

/** A view as its passes see it: the half-size pixels it covers, and what turns one into a ray. */
const VIEW_GLSL = /* glsl */ `
precision highp float;
uniform sampler2D tDepth; uniform sampler2D tNormal;
uniform vec4 uRect; // the view in half-size pixels (may end between two): x, y, w, h
uniform vec4 uLens; // half angles' tangents, near, far
uniform ivec4 uIn; // the whole pixels inside it
float zAt(ivec2 p) { float d = texelFetch(tDepth, clamp(p, uIn.xy, uIn.zw), 0).r; return uLens.z * uLens.w / (uLens.w - d * (uLens.w - uLens.z)); }
vec3 rayAt(vec2 p) { return vec3(((p - uRect.xy) / uRect.zw * 2.0 - 1.0) * uLens.xy, -1.0); }
vec3 posAt(ivec2 p) { p = clamp(p, uIn.xy, uIn.zw); return rayAt(vec2(p) + 0.5) * zAt(p); }
float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }`;

const aoFrag = (level: Level): string => /* glsl */ `${VIEW_GLSL}
uniform mat3 uView;
const int SLICES = ${level > 1 ? 2 : 1}, STEPS = ${level > 1 ? 5 : 4};
const float R = 1.7;
float acosF(float x) { float a = abs(x); a = (-0.156583 * a + 1.570796) * sqrt(max(1.0 - a, 0.0)); return x >= 0.0 ? a : 3.14159265 - a; }
void main() {
  ivec2 px = ivec2(gl_FragCoord.xy);
  float z = zAt(px);
  if (z > 160.0) { gl_FragColor = vec4(1.0, z, 0.0, 1.0); return; }
  vec3 P = rayAt(gl_FragCoord.xy) * z, V = normalize(-P);
  vec3 N = normalize(uView * (texelFetch(tNormal, px, 0).rgb * 2.0 - 1.0));
  P += N * 0.0015 * z;
  float rpx = min(R / z / uLens.y * uRect.w * 0.5, uRect.w * 0.22);
  if (rpx < 1.5) { gl_FragColor = vec4(1.0, z, 0.0, 1.0); return; }
  // (a turn for each pixel of a 4 x 4 block, which the blur averages again)
  ivec2 q = px & 3;
  float n0 = float(((q.x ^ q.y) << 2 & 12) | (q.y & 3)) / 16.0, n1 = float((q.y - q.x) & 3) * 0.25;
  float ao = 0.0;
  for (int s = 0; s < SLICES; s++) {
    float ph = (float(s) + n0) * 3.14159265 / float(SLICES);
    vec2 dir = vec2(cos(ph), sin(ph));
    vec3 D = vec3(dir, 0.0), O = D - V * dot(D, V), A = normalize(cross(O, V));
    vec3 pn = N - A * dot(N, A);
    float pl = max(length(pn), 1e-4);
    float cn = clamp(dot(pn, V) / pl, 0.0, 1.0), n = sign(dot(O, pn)) * acosF(cn);
    float h[2];
    for (int side = 0; side < 2; side++) {
      float sg = side == 0 ? -1.0 : 1.0;
      float c = cos(n + sg * 1.570796), low = c;
      for (int i = 0; i < STEPS; i++) {
        float t = (float(i) + n1 + 0.1) / float(STEPS);
        vec3 S = posAt(px + ivec2(round(sg * dir * max(t * t * rpx, float(i) + 1.0)))) - P;
        float d2 = dot(S, S);
        float w = clamp(1.6 - 1.6 * d2 / (R * R), 0.0, 1.0);
        c = max(c, mix(low, dot(S, V) * inversesqrt(max(d2, 1e-6)), w));
      }
      h[side] = sg * acosF(clamp(c, -1.0, 1.0));
      h[side] = n + clamp(h[side] - n, -1.570796, 1.570796);
    }
    float sn = sin(n);
    ao += pl * 0.25 * (2.0 * cn + 2.0 * (h[0] + h[1]) * sn - cos(2.0 * h[0] - n) - cos(2.0 * h[1] - n));
  }
  ao = clamp(ao / float(SLICES), 0.0, 1.0);
  gl_FragColor = vec4(mix(ao, 1.0, smoothstep(90.0, 160.0, z)), z, 0.0, 1.0);
}`;

/** The 4 x 4 block's average, only over pixels of the same surface. */
const aoBlurFrag = /* glsl */ `
precision highp float;
uniform sampler2D tFrom; uniform ivec4 uIn;
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  vec2 c = texelFetch(tFrom, p, 0).rg;
  float s = 0.0, w = 1e-4;
  for (int y = -2; y <= 2; y++) for (int x = -2; x <= 2; x++) {
    vec2 t = texelFetch(tFrom, clamp(p + ivec2(x, y), uIn.xy, uIn.zw), 0).rg;
    float k = (abs(x) == 2 ? 0.5 : 1.0) * (abs(y) == 2 ? 0.5 : 1.0) * max(1.0 - abs(t.y - c.y) * 3.0 / (0.15 + 0.03 * c.y), 0.0);
    s += t.x * k; w += k;
  }
  gl_FragColor = vec4(w > 0.01 ? s / w : c.x, c.y, 0.0, 1.0);
}`;

const reflFrag = (level: Level): string => /* glsl */ `${VIEW_GLSL}
uniform sampler2D tScene; uniform mat3 uView; uniform mat4 uWorld; uniform mat4 uLast; uniform vec4 uLastRect;
uniform mat4 uMoved[4];
const int STEPS = ${level > 1 ? 30 : 16};
const float FAR = 45.0;
vec2 toPx(vec3 p) { return ((p.xy / (-p.z * uLens.xy)) * 0.5 + 0.5) * uRect.zw + uRect.xy; }
void main() {
  gl_FragColor = vec4(0.0);
  ivec2 px = ivec2(gl_FragCoord.xy);
  vec4 nt = texelFetch(tNormal, px, 0);
  vec3 nw = nt.rgb * 2.0 - 1.0;
  float z = zAt(px);
  // floors (and gentle ramps) of the arena only
  if (nw.y < 0.93 || nt.a > 0.1 || z > 110.0) return;
  vec3 P = rayAt(gl_FragCoord.xy) * z;
  vec3 N = normalize(uView * nw), V = normalize(P), D = reflect(V, N);
  P += N * (0.02 + 0.002 * z);
  // the ray on the screen: from here to where it leaves the view or has gone far enough
  float len = D.z > 0.0 ? min(FAR, (-P.z - uLens.z) / D.z * 0.98) : FAR;
  vec3 E = P + D * len;
  vec2 a = toPx(P), b = toPx(E), d = b - a;
  vec2 lo = (uRect.xy + 1.0 - a) / d, hi = (uRect.xy + uRect.zw - 1.0 - a) / d;
  vec2 m = max(lo, hi);
  float end = min(min(abs(d.x) < 1e-3 ? 1.0 : m.x, abs(d.y) < 1e-3 ? 1.0 : m.y), 1.0);
  float za = 1.0 / -P.z, zb = 1.0 / -E.z;
  float jit = ign(gl_FragCoord.xy);
  float t0 = 0.0, t1 = 0.0;
  bool hit = false;
  float prev = -P.z;
  for (int i = 0; i < STEPS; i++) {
    float u = (float(i) + 0.35 + 0.65 * jit) / float(STEPS);
    t1 = end * u * mix(u, 1.0, 0.35);
    float rz = 1.0 / mix(za, zb, t1), sz = zAt(ivec2(a + d * t1));
    float over = rz - sz;
    // (behind what is there, but not by more than the step's own depth and a car's thickness: past a pillar, not into it)
    if (over > 0.01 * rz && over < abs(rz - prev) * 1.5 + 1.2) { hit = true; break; }
    prev = rz;
    t0 = t1;
  }
  if (!hit) return;
  for (int i = 0; i < 5; i++) {
    float t = 0.5 * (t0 + t1);
    float rz = 1.0 / mix(za, zb, t);
    if (rz > zAt(ivec2(a + d * t))) t1 = t; else t0 = t;
  }
  vec2 hp = a + d * t1;
  float hz = zAt(ivec2(hp));
  if (hz > 0.9 * uLens.w) return;
  vec4 hn = texelFetch(tNormal, ivec2(hp), 0);
  if (abs(1.0 / mix(za, zb, t1) - hz) > 1.5) return;
  vec4 W = uWorld * vec4(rayAt(hp) * hz, 1.0);
  int car = int(hn.a * 255.0 / 40.0 + 0.5);
  if (car > 0) W = uMoved[car - 1] * W;
  vec4 c = uLast * W;
  vec2 lv = c.xy / c.w * 0.5 + 0.5;
  if (c.w <= 0.0 || any(lessThan(lv, vec2(0.004))) || any(greaterThan(lv, vec2(0.996)))) return;
  vec3 col = min(textureLod(tScene, uLastRect.xy + lv * uLastRect.zw, 0.0).rgb, vec3(6.0));
  if (!(col.r + col.g + col.b < 100.0)) return;
  vec2 ev = (hp - uRect.xy) / uRect.zw;
  vec2 e = min(ev, 1.0 - ev);
  float went = distance(rayAt(hp) * hz, P);
  float k = smoothstep(0.0, 0.08, e.x) * smoothstep(0.0, 0.08, e.y) * smoothstep(FAR, FAR * 0.55, went) * smoothstep(110.0, 80.0, z)
    * smoothstep(0.7, 0.35, D.z);
  gl_FragColor = vec4(col * k, k);
}`;

/** The reflection's blur: seven taps an axis, further apart up the picture than across (a rough floor smears that way). */
const reflBlurFrag = /* glsl */ `
precision highp float;
uniform sampler2D tFrom; uniform ivec4 uIn; uniform ivec2 dir; uniform int wide;
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  vec4 s = vec4(0.0); float w = 0.0;
  // (wide 0: only the march's grain, over a 3 x 3 block)
  int n = wide == 0 ? 4 : 3;
  for (int i = -n; i <= n; i++) {
    float k = wide == 0 ? 1.0 : exp(-float(i * i) / 5.0);
    ivec2 o = wide == 0 ? ivec2((i + 4) % 3 - 1, (i + 4) / 3 - 1) : dir * i;
    s += texelFetch(tFrom, clamp(p + o, uIn.xy, uIn.zw), 0) * k; w += k;
  }
  gl_FragColor = s / w;
}`;

export interface ScreenView {
  cam: THREE.PerspectiveCamera;
  /** In the scene target's pixels, bottom-left origin. */
  x: number;
  y: number;
  w: number;
  h: number;
}

const LAYERS = 3;

export class ScreenPasses {
  private pre: THREE.WebGLRenderTarget;
  private out: THREE.WebGLArrayRenderTarget;
  /** On the way there (a texture may not be read while any layer of it is drawn into). */
  private a: THREE.WebGLRenderTarget;
  private b: THREE.WebGLRenderTarget;
  /** The arena and its dressing, drawn with the view's culled triangles (Culler.join). */
  readonly solids = new THREE.Scene();
  private solidMat: THREE.ShaderMaterial;
  private carMats;
  private fs = new THREE.Scene();
  private tri: THREE.Mesh;
  private flat = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private level: Gfx = { shadows: 0, ao: 0, refl: 0 };
  private ao: THREE.ShaderMaterial | null = null;
  private refl: THREE.ShaderMaterial | null = null;
  private aoBlur: THREE.ShaderMaterial;
  private reflBlur: THREE.ShaderMaterial;
  private shared = {
    tDepth: { value: null as THREE.Texture | null },
    tNormal: { value: null as THREE.Texture | null },
    uRect: { value: new THREE.Vector4() },
    uLens: { value: new THREE.Vector4() },
    uIn: { value: new THREE.Vector4() },
    uView: { value: new THREE.Matrix3() },
    tFrom: { value: null as THREE.Texture | null },
    dir: { value: new THREE.Vector2() },
    wide: { value: 0 },
  };
  private reflU = {
    tScene: { value: null as THREE.Texture | null },
    uWorld: { value: new THREE.Matrix4() },
    uLast: { value: new THREE.Matrix4() },
    uLastRect: { value: new THREE.Vector4() },
    uMoved: { value: Array.from({ length: 4 }, () => new THREE.Matrix4()) },
  };
  /** Their pixels per pixel of the picture. */
  private k = 0.5;
  /** Per view: its last frame's camera and place in the target. */
  private last: { vp: THREE.Matrix4; rect: THREE.Vector4; ok: boolean }[] = [0, 1, 2, 3].map(() => ({
    vp: new THREE.Matrix4(),
    rect: new THREE.Vector4(),
    ok: false,
  }));
  private carWas = [0, 1, 2, 3].map(() => new THREE.Matrix4());

  constructor(
    private gl: THREE.WebGLRenderer,
    private casters: Casters,
  ) {
    this.pre = new THREE.WebGLRenderTarget(4, 4, {
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
      depthTexture: new THREE.DepthTexture(4, 4, THREE.UnsignedIntType),
    });
    const plain = { type: THREE.HalfFloatType, format: THREE.RGFormat as THREE.PixelFormat, depthBuffer: false };
    this.out = this.results(false);
    this.a = new THREE.WebGLRenderTarget(4, 4, plain);
    this.b = new THREE.WebGLRenderTarget(4, 4, { ...plain, format: THREE.RGBAFormat });
    this.shared.tDepth.value = this.pre.depthTexture;
    this.shared.tNormal.value = this.pre.texture;
    this.solids.matrixWorldAutoUpdate = false;
    this.solidMat = new THREE.ShaderMaterial({
      // (some of the dressing has no normals: the face's own then)
      vertexShader:
        "out vec3 vW; void main() { vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }",
      fragmentShader: `in vec3 vW; void main() { vec3 n = normalize(cross(dFdx(vW), dFdy(vW)));
        gl_FragColor = vec4(n * 0.5 + 0.5, 0.0); }`,
    });
    this.carMats = trio({
      vertexShader: `${CASTER_VERT}
        out vec3 vN; flat out float vCar;
        void main() { int car, sub; mat4 M = casterMatrix(car, sub);
          vN = mat3(M) * normal; vCar = float(car + 1) * 40.0 / 255.0;
          gl_Position = sub == 0 ? projectionMatrix * viewMatrix * (M * vec4(position, 1.0)) : vec4(2.0, 2.0, 2.0, 1.0); }`,
      fragmentShader:
        "in vec3 vN; flat in float vCar; void main() { gl_FragColor = vec4(normalize(vN) * 0.5 + 0.5, vCar); }",
    });
    this.tri = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
    this.tri.frustumCulled = false;
    this.fs.add(this.tri);
    this.fs.matrixWorldAutoUpdate = false;
    this.aoBlur = this.pass(aoBlurFrag);
    this.reflBlur = this.pass(reflBlurFrag);
  }

  /** The picture the lit shaders read: three layers of four numbers with reflections, without them one of the two that
   * occlusion has (every lit pixel reads four of them, the blur twenty-five). */
  private results(refl: boolean): THREE.WebGLArrayRenderTarget {
    const out = new THREE.WebGLArrayRenderTarget(4, 4, refl ? LAYERS : 1, {
      type: THREE.HalfFloatType,
      format: refl ? THREE.RGBAFormat : THREE.RGFormat,
      depthBuffer: false,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
    });
    // (a match's teardown frees what its materials hold: not this)
    out.texture.userData.cached = true;
    SCREEN_U.tScreen.value = out.texture;
    return out;
  }

  private pass(fragmentShader: string, more: Record<string, THREE.IUniform> = {}): THREE.ShaderMaterial {
    return new THREE.ShaderMaterial({
      vertexShader: quad,
      fragmentShader,
      uniforms: { ...this.shared, ...more },
      depthTest: false,
      depthWrite: false,
      blending: THREE.NoBlending,
    });
  }

  /** What its passes draw with, at the level that is set. */
  get mats(): THREE.ShaderMaterial[] {
    if (!this.on) return [];
    const { ao, refl } = this;
    return [this.solidMat, ...(ao ? [ao, this.aoBlur] : []), ...(refl ? [refl, this.reflBlur] : [])];
  }

  get on(): boolean {
    return this.level.ao > 0 || this.level.refl > 0;
  }

  setLevel(g: Gfx): void {
    if (g.ao !== this.level.ao) {
      this.ao?.dispose();
      this.ao = g.ao ? this.pass(aoFrag(g.ao)) : null;
    }
    if (g.refl !== this.level.refl) {
      this.refl?.dispose();
      this.refl = g.refl ? this.pass(reflFrag(g.refl), this.reflU) : null;
    }
    if (g.refl > 0 !== this.level.refl > 0) {
      const { width, height } = this.out;
      this.out.dispose();
      this.a.dispose();
      this.out = this.results(g.refl > 0);
      this.out.setSize(width, height, this.out.depth);
      this.a.texture.format = g.refl ? THREE.RGBAFormat : THREE.RGFormat;
    }
    this.level = { ...g };
    this.last.forEach((l) => (l.ok = false));
    SCREEN_U.uScreen.value.set(0, 0, 0, 0);
    if (!this.on) this.fit(8, 8);
  }

  /** `draw` something that is no view: its pixels are not the screen's. */
  without(draw: () => void): void {
    const U = SCREEN_U.uScreen.value,
      { x, y } = U;
    U.x = U.y = 0;
    draw();
    U.x = x;
    U.y = y;
  }

  fit(w: number, h: number): void {
    const W = this.on ? Math.max(1, Math.ceil(w * this.k)) : 4,
      H = this.on ? Math.max(1, Math.ceil(h * this.k)) : 4;
    if (this.pre.width === W && this.pre.height === H) return;
    this.pre.setSize(W, H);
    this.out.setSize(W, H, this.out.depth);
    this.a.setSize(W, H);
    this.b.setSize(W, H);
    this.last.forEach((l) => (l.ok = false));
  }

  /** A new match: nothing of the last picture is of use. */
  clear(): void {
    this.solids.clear();
    this.last.forEach((l) => (l.ok = false));
  }

  /** A solid mesh as the depth pass draws it (give it to Culler.join). */
  solid(m: THREE.Mesh): THREE.Mesh {
    const s = new THREE.Mesh(m.geometry, this.solidMat);
    s.matrixAutoUpdate = s.frustumCulled = false;
    s.matrixWorld.copy(m.matrixWorld);
    this.solids.add(s);
    return s;
  }

  /** The frame's start: how each car has moved since the last one (for what its reflection was drawn as). */
  begin(cars: readonly THREE.Object3D[], scene: THREE.Texture, w: number, h: number, over: number): void {
    if (!this.on) return;
    SCREEN_U.uScreenK.value = this.k = 0.5 / Math.max(1, over);
    this.fit(w, h);
    this.reflU.tScene.value = scene;
    cars.slice(0, 4).forEach((c, i) => {
      this.reflU.uMoved.value[i].copy(c.matrixWorld).invert().premultiply(this.carWas[i]);
      this.carWas[i].copy(c.matrixWorld);
    });
    SCREEN_U.uScreen.value.set(
      this.level.ao ? 1 : 0,
      this.level.refl ? 1 : 0,
      this.k / this.pre.width,
      this.k / this.pre.height,
    );
  }

  /** View `i`'s passes, the culler set to it and its camera ready. Leaves the render target as it was. */
  view(i: number, v: ScreenView, w: number, h: number): void {
    if (!this.on) return;
    const { gl, shared: U, k } = this;
    const was = gl.getRenderTarget();
    const x0 = Math.floor(v.x * k),
      y0 = Math.floor(v.y * k),
      x1 = Math.min(this.pre.width, Math.ceil((v.x + v.w) * k - 1e-4)),
      y1 = Math.min(this.pre.height, Math.ceil((v.y + v.h) * k - 1e-4));
    const cam = v.cam,
      P = cam.projectionMatrix.elements;
    U.uRect.value.set(v.x * k, v.y * k, v.w * k, v.h * k);
    U.uIn.value.set(x0, y0, x1 - 1, y1 - 1);
    U.uLens.value.set(1 / P[0], 1 / P[5], cam.near, cam.far);
    U.uView.value.setFromMatrix4(cam.matrixWorldInverse);
    // (whole half-size pixels, which an odd view does not fill to the edge: the picture laid where the view's own is)
    const keep = [P[0], P[8], P[5], P[9]];
    const ax = (v.w * k) / (x1 - x0),
      ay = (v.h * k) / (y1 - y0);
    const bx = (2 * (v.x * k - x0) + v.w * k) / (x1 - x0) - 1,
      by = (2 * (v.y * k - y0) + v.h * k) / (y1 - y0) - 1;
    P[0] *= ax;
    P[5] *= ay;
    P[8] = P[8] * ax - bx;
    P[9] = P[9] * ay - by;
    this.aim(this.pre, x0, y0, x1 - x0, y1 - y0);
    gl.setRenderTarget(this.pre);
    gl.setClearColor(0x808080, 0);
    gl.clear(true, true, false);
    gl.render(this.solids, cam);
    this.casters.forView(i, cam);
    this.casters.use(this.carMats);
    gl.render(this.casters.scene, cam);
    [P[0], P[8], P[5], P[9]] = keep;
    for (const rt of [this.out, this.a, this.b]) this.aim(rt, x0, y0, x1 - x0, y1 - y0);
    if (this.ao) {
      this.draw(this.ao, this.a);
      this.blur(this.aoBlur, this.a, this.out, 0);
    }
    const L = this.last[i];
    if (this.refl) {
      this.reflU.uWorld.value.copy(cam.matrixWorld);
      // (no last frame: all zero, and every ray finds nothing)
      if (L.ok) this.reflU.uLast.value.copy(L.vp);
      else this.reflU.uLast.value.elements.fill(0);
      this.reflU.uLastRect.value.copy(L.rect);
      this.draw(this.refl, this.a);
      this.blur(this.reflBlur, this.a, this.out, 1);
      this.blur(this.reflBlur, this.a, this.b, 0, 0, 3);
      this.blur(this.reflBlur, this.b, this.out, 2, 2, 0);
    }
    L.vp.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    L.rect.set(v.x / w, v.y / h, v.w / w, v.h / h);
    L.ok = true;
    gl.setRenderTarget(was);
  }

  private aim(rt: THREE.WebGLRenderTarget, x: number, y: number, w: number, h: number): void {
    rt.viewport.set(x, y, w, h);
    rt.scissor.set(x, y, w, h);
    rt.scissorTest = true;
  }

  private draw(m: THREE.ShaderMaterial, to: THREE.WebGLRenderTarget, layer = 0): void {
    // (what they read changes between two draws of one material; three.js sends a material's numbers anew in every render())
    this.tri.material = m;
    this.gl.setRenderTarget(to, layer);
    this.gl.render(this.fs, this.flat);
  }

  private blur(
    m: THREE.ShaderMaterial,
    from: THREE.WebGLRenderTarget,
    to: THREE.WebGLRenderTarget,
    layer: number,
    dx = 0,
    dy = 0,
  ): void {
    this.shared.tFrom.value = from.texture;
    this.shared.dir.value.set(dx, dy);
    this.shared.wide.value = dx + dy;
    this.draw(m, to, layer);
  }
}
