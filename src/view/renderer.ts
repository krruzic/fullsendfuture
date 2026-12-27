// The 3D pipeline (grudge's): every view renders into one linear half-float target at drawing-buffer size, split
// screen is scissor viewports in that target (1 full, 2 side by side, 3-4 quadrants), then one grade pass (sRGB,
// saturation, contrast, vignette per view from data/render.json) writes it to the canvas 1:1. One sun and a
// hemisphere fill light Lambert materials; a gradient sky dome; distance fog. Nothing here reads input or writes
// to the sim.
import * as THREE from "three";
import cfg from "../../data/render.json" with { type: "json" };
import { makeSky } from "./backdrop.ts";
import { THEMES, type Theme } from "./themes.ts";
import { setGameLook } from "./carPaint.ts";
import { captureProbes, type ProbeSet } from "./probes.ts";
import { prof } from "./prof.ts";
import { syncMatrices, UniformsOnce } from "./submit.ts";
import { Culler } from "./cull.ts";

const quadVert = "varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }";
// bloom: bright pass (soft threshold) into a quarter-size target, then a separable 9-tap blur, twice
const brightFrag = `uniform sampler2D t; uniform vec2 px; uniform float expo; varying vec2 vUv;
// a pixel that is not a number (seen from this card's driver, a frame in many thousands: tools/culltest.ts) stays one
// pixel: blurred it would be a black square
vec3 at(vec2 o) { vec3 c = texture2D(t, vUv + px * o).rgb;
  return any(equal(floatBitsToUint(c) & 0x7f800000u, uvec3(0x7f800000u))) ? vec3(0.0) : c; }
void main(){ vec3 c = vec3(0.0);
  c += at(vec2(-1.0, -1.0)); c += at(vec2(1.0, -1.0));
  c += at(vec2(-1.0, 1.0)); c += at(vec2(1.0, 1.0));
  c *= 0.25;
  // clamp what feeds the bloom (one blown-out pixel cluster must not flood a car), then a soft knee
  // (levels as exposed: only what is well above a white wall in the light glows)
  float l = max(c.r, max(c.g, c.b)) * expo;
  c *= min(1.0, 6.0 / max(l, 1e-4)); l = min(l, 6.0);
  float k = smoothstep(1.2, 3.2, l);
  gl_FragColor = vec4(c * k, 1.0); }`;
const blurFrag = `uniform sampler2D t; uniform vec2 dir; varying vec2 vUv;
void main(){ vec3 c = texture2D(t, vUv).rgb * 0.227;
  c += (texture2D(t, vUv + dir * 1.385).rgb + texture2D(t, vUv - dir * 1.385).rgb) * 0.316;
  c += (texture2D(t, vUv + dir * 3.231).rgb + texture2D(t, vUv - dir * 3.231).rgb) * 0.07;
  gl_FragColor = vec4(c, 1.0); }`;

const copyFrag = "uniform sampler2D t; varying vec2 vUv; void main(){ gl_FragColor = texture2D(t, vUv); }";

export type RenderCfg = typeof cfg;
export const RENDER = cfg;

const gradeFrag = /* glsl */ `
uniform sampler2D tScene;
uniform sampler2D tDepth;
uniform sampler2D tBloom;
uniform sampler2D tWide;
uniform vec2 bloom;
uniform float saturation;
uniform float contrast;
uniform float vignette;
uniform vec4 expo;
uniform vec3 tone; // how far the mids and the deep shade are brought down; the player's brightness
uniform vec3 lift;
uniform vec3 gain;
uniform vec4 views[4];
uniform int nViews;
uniform vec4 flash[4];
uniform vec4 camP[4]; uniform vec3 camR[4]; uniform vec3 camU[4]; uniform vec3 camF[4]; // position + near, right and up x the half-angles' tangents, forward
uniform float camFar[4];
uniform vec4 airC; uniform vec4 airH; uniform vec4 airS; uniform vec3 airSC; // colour + the most it hides; y0, 1 / h, density; sun dir + g; its colour
varying vec2 vUv;
// AgX (Troy Sobotka's display transform, Benjamin Wrensch's fit): bright colours run to white the way film does
// instead of clipping to neon, the toe keeps detail in the shade
vec3 agx(vec3 c) {
  c = mat3(0.842479062253094, 0.0423282422610123, 0.0423756549057051, 0.0784335999999992, 0.878468636469772, 0.0784336,
    0.0792237451477643, 0.0791661274605434, 0.879142973793104) * max(c, vec3(1e-7));
  vec3 x = clamp((log2(max(c, vec3(1e-7))) + 12.47393) / 16.5, 0.0, 1.0);
  vec3 x2 = x * x, x4 = x2 * x2;
  return 15.5 * x4 * x2 - 40.14 * x4 * x + 31.96 * x4 - 6.868 * x2 * x + 0.4298 * x2 + 0.1191 * x - 0.00232;
}
vec3 agxOut(vec3 c) {
  c = mat3(1.19687900512017, -0.0528968517574562, -0.0529716355144438, -0.0980208811401368, 1.15190312990417, -0.0980434501171241,
    -0.0990297440797205, -0.0989611768448433, 1.15107367264116) * c;
  // (AgX's own 2.2 and the sRGB curve in one power; the curve's straight foot, below 0.0727 here, only where it is)
  c = max(c, vec3(0.0));
  vec3 s = 1.055 * pow(c, vec3(2.2 / 2.4)) - 0.055;
  vec3 foot = step(c, vec3(0.07268));
  return foot == vec3(0.0) ? s : mix(s, pow(c, vec3(2.2)) * 12.92, foot);
}
float h12(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
void main() {
  int vi = 0;
  vec2 p = vUv;
  for (int i = 0; i < 4; i++) {
    if (i >= nViews) break;
    vec2 q = (vUv - views[i].xy) / views[i].zw;
    if (q.x >= 0.0 && q.y >= 0.0 && q.x <= 1.0 && q.y <= 1.0) { vi = i; p = q; }
  }
  vec3 hdr = texture2D(tScene, vUv).rgb;
  if (airH.z > 0.0) {
    // the air: an exponential height haze between the eye and what is there, lit toward the sun / moon
    float nr = camP[vi].w, fr = camFar[vi];
    float d = texture2D(tDepth, vUv).r;
    float z = nr * fr / max(fr - d * (fr - nr), 1e-4);
    vec3 ray = camF[vi] + camR[vi] * (p.x * 2.0 - 1.0) + camU[vi] * (p.y * 2.0 - 1.0);
    float len = length(ray);
    float dist = min(z * len, 700.0);
    ray /= len;
    float dy = ray.y * dist * airH.y;
    float od = airH.z * exp(-max(camP[vi].y - airH.x, 0.0) * airH.y) * (abs(dy) > 1e-3 ? (1.0 - exp(-clamp(dy, -8.0, 40.0))) / dy : 1.0) * max(dist - 24.0, 0.0);
    float g = airS.w, mu = dot(ray, airS.xyz);
    float ph = (1.0 - g) * (1.0 - g) * (1.0 - g) / pow(max(1.0 + g * g - 2.0 * g * mu, 1e-3), 1.5);
    hdr = mix(hdr, airC.rgb + airSC * ph, (1.0 - exp(-od)) * airC.a);
  }
  hdr += texture2D(tBloom, vUv).rgb * bloom.x + texture2D(tWide, vUv).rgb * bloom.y;
  hdr *= expo[vi];
  // the arena's level: whatever is only lit goes down, the deep shade a little less (shapes stay), what shines (lamps,
  // signs, fire: well above white) keeps its strength
  float top = max(hdr.r, max(hdr.g, hdr.b));
  hdr *= mix(mix(tone.y, tone.x, smoothstep(0.0, 0.12, top)), 1.0, smoothstep(1.2, 5.0, top)) * tone.z;
  // per-arena grade in linear: highlight tint (gain), a tint in the shade (lift)
  hdr = hdr * gain + lift * (1.0 - clamp(hdr * 3.0, 0.0, 1.0)) * 0.12;
  vec2 dv = p - 0.5;
  hdr *= 1.0 - dot(dv, dv) * vignette;
  // the look, on AgX's log-ish values: contrast about middle grey, saturation
  vec3 c = agx(hdr);
  // (an S about the middle: shade goes down and lights go up; a plain power only pulls everything down, flat)
  c = clamp(c, 0.0, 1.0);
  vec3 up = step(0.5, c), bend = 0.5 * pow(mix(2.0 * c, 2.0 - 2.0 * c, up), vec3(contrast));
  c = mix(bend, 1.0 - bend, up);
  // (colour goes out of the shade, as it does for an eye at night)
  float lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = mix(vec3(lum), c, saturation * mix(0.7, 1.0, smoothstep(0.05, 0.4, lum)));
  c = agxOut(c);
  // damage flash: a red rim
  c = mix(c, flash[vi].rgb, flash[vi].a * smoothstep(0.18, 0.5, max(abs(dv.x), abs(dv.y))));
  // (half a step of noise: no bands in dark skies and haze)
  c += (h12(gl_FragCoord.xy) - 0.5) / 255.0;
  gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
}
`;

export interface ViewRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Splits w x h into n views (top-left origin, device px). */
export function splitRects(n: number, w: number, h: number): ViewRect[] {
  if (n <= 1) return [{ x: 0, y: 0, w, h }];
  const hw = Math.floor(w / 2),
    hh = Math.floor(h / 2);
  // two players: stacked halves, like Rush 2049
  if (n === 2)
    return [
      { x: 0, y: 0, w, h: hh },
      { x: 0, y: hh, w, h: h - hh },
    ];
  return [
    { x: 0, y: 0, w: hw, h: hh },
    { x: hw, y: 0, w: w - hw, h: hh },
    { x: 0, y: hh, w: hw, h: h - hh },
    { x: hw, y: hh, w: w - hw, h: h - hh },
  ].slice(0, n === 3 ? 4 : n);
}

export class Renderer {
  readonly gl: THREE.WebGLRenderer;
  /** What each view can see of the static scene (Game.newMatch fills it). */
  readonly cull: Culler;
  readonly scene = new THREE.Scene();
  readonly sun: THREE.DirectionalLight;
  private target: THREE.WebGLRenderTarget;
  private gradeScene = new THREE.Scene();
  private gradeCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private gradeU: Record<string, THREE.IUniform>;
  private sky: THREE.Mesh;
  private hemi: THREE.HemisphereLight;
  private bloomA: THREE.WebGLRenderTarget;
  private bloomB: THREE.WebGLRenderTarget;
  private fsScene = new THREE.Scene();
  private fsQuad: THREE.Mesh;
  /** The wide glow: the bloom again at a sixteenth. */
  private wideA: THREE.WebGLRenderTarget;
  private wideB: THREE.WebGLRenderTarget;
  private copyMat: THREE.ShaderMaterial;
  private brightMat: THREE.ShaderMaterial;
  private blurMat: THREE.ShaderMaterial;
  theme: Theme = THEMES.test;
  private sizeKey = "";
  private once: UniformsOnce;
  /** The view being drawn. */
  private view = 0;
  /** The graphics driver took the context away at some point: what had left RAM after its upload (the arena, its
   * textures) is gone for good, even if the context came back. Only a reload brings the picture back. */
  lost = false;
  width = 1;
  height = 1;
  scale = cfg.renderScale;

  constructor(parent: HTMLElement) {
    this.gl = new THREE.WebGLRenderer({ antialias: false, powerPreference: "high-performance", stencil: false });
    this.cull = new Culler(this.gl);
    this.gl.setPixelRatio(1);
    this.gl.autoClear = false;
    this.once = new UniformsOnce(this.gl);
    // (render() brings the world matrices up to date once a frame: src/view/submit.ts)
    this.scene.matrixWorldAutoUpdate = false;
    // batches fill their instances for each view (a match object's `userData.beforeView`), its camera up to date
    this.scene.onBeforeRender = (_gl, scene, cam) => {
      for (const o of scene.children) o.userData.beforeView?.(cam, this.view);
    };
    parent.appendChild(this.gl.domElement);
    this.gl.domElement.addEventListener("webglcontextlost", () => (this.lost = true));
    this.gl.domElement.style.cssText = "position:fixed;inset:0;width:100vw;height:100vh;display:block";
    this.target = new THREE.WebGLRenderTarget(4, 4, {
      type: THREE.HalfFloatType,
      depthBuffer: true,
      depthTexture: new THREE.DepthTexture(4, 4, THREE.UnsignedIntType),
    });
    const mat = new THREE.ShaderMaterial({
      vertexShader: "varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }",
      fragmentShader: gradeFrag,
      uniforms: {
        tScene: { value: this.target.texture },
        tDepth: { value: this.target.depthTexture },
        tBloom: { value: null },
        tWide: { value: null },
        bloom: { value: new THREE.Vector2(cfg.bloom, 0.2) },
        camP: { value: [0, 1, 2, 3].map(() => new THREE.Vector4()) },
        camR: { value: [0, 1, 2, 3].map(() => new THREE.Vector3()) },
        camU: { value: [0, 1, 2, 3].map(() => new THREE.Vector3()) },
        camF: { value: [0, 1, 2, 3].map(() => new THREE.Vector3()) },
        camFar: { value: [1, 1, 1, 1] },
        airC: { value: new THREE.Vector4() },
        airH: { value: new THREE.Vector4() },
        airS: { value: new THREE.Vector4(0, 1, 0, 0) },
        airSC: { value: new THREE.Vector3() },
        saturation: { value: cfg.saturation },
        contrast: { value: cfg.contrast },
        vignette: { value: cfg.vignette },
        expo: { value: new THREE.Vector4(1, 1, 1, 1) },
        tone: { value: new THREE.Vector3(1, 1, 1) },
        lift: { value: new THREE.Color(0, 0, 0) },
        gain: { value: new THREE.Color(1, 1, 1) },
        views: { value: [0, 1, 2, 3].map(() => new THREE.Vector4(0, 0, 1, 1)) },
        nViews: { value: 1 },
        flash: { value: [0, 1, 2, 3].map(() => new THREE.Vector4(0.8, 0.05, 0.02, 0)) },
      },
      depthTest: false,
      depthWrite: false,
    });
    this.gradeU = mat.uniforms;
    this.gradeScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat));

    const rt = () => new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false });
    this.bloomA = rt();
    this.bloomB = rt();
    this.wideA = rt();
    this.wideB = rt();
    this.gradeU.tBloom.value = this.bloomA.texture;
    this.gradeU.tWide.value = this.wideA.texture;
    this.copyMat = new THREE.ShaderMaterial({
      vertexShader: quadVert,
      fragmentShader: copyFrag,
      uniforms: { t: { value: this.bloomA.texture } },
      depthTest: false,
    });
    this.brightMat = new THREE.ShaderMaterial({
      vertexShader: quadVert,
      fragmentShader: brightFrag,
      uniforms: { t: { value: this.target.texture }, px: { value: new THREE.Vector2() }, expo: { value: 1 } },
      depthTest: false,
    });
    this.blurMat = new THREE.ShaderMaterial({
      vertexShader: quadVert,
      fragmentShader: blurFrag,
      uniforms: { t: { value: null }, dir: { value: new THREE.Vector2() } },
      depthTest: false,
    });
    this.fsQuad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.brightMat);
    this.fsQuad.frustumCulled = false;
    this.fsScene.add(this.fsQuad);
    this.scene.fog = new THREE.Fog(cfg.fogColor, 8, 500);
    this.sky = makeSky(this.theme);
    this.scene.add(this.sky);
    this.sun = new THREE.DirectionalLight(cfg.sunColor, cfg.sunIntensity);
    this.sun.position.set(cfg.sunDir[0], cfg.sunDir[1], cfg.sunDir[2]).multiplyScalar(100);
    this.scene.add(this.sun, this.sun.target);
    this.hemi = new THREE.HemisphereLight(cfg.ambientSky, cfg.ambientGround, cfg.ambientIntensity);
    this.scene.add(this.hemi);
    this.fit();
  }

  /** Sky, fog and lights for an arena's theme. */
  setTheme(th: Theme): void {
    this.theme = th;
    this.scene.remove(this.sky);
    this.sky = makeSky(th);
    this.scene.add(this.sky);
    // linear scene fog (the fx shaders read fogNear / fogFar) matched to the arena shader's exponential fog
    const fog = this.scene.fog as THREE.Fog;
    fog.color.set(th.fog);
    fog.near = 8;
    fog.far = 8 + 1.6 / th.fogDensity;
    // cars and props: a soft key from above and a dim fill (the baked light where each car is comes on top)
    this.sun.color.set(th.sun);
    this.sun.intensity = th.sunIntensity;
    const sd = th.sunDir ?? [-0.4, 0.8, -0.45];
    this.sun.position.set(sd[0], sd[1], sd[2]).multiplyScalar(100);
    this.hemi.color.set(th.hemiSky);
    this.hemi.groundColor.set(th.hemiGround);
    this.hemi.intensity = th.hemi;
    // car paint: the arena's reflections and the paint saturation through the grade (src/view/carPaint.ts)
    setGameLook(this.gl, th);
    this.brightMat.uniforms.expo.value = th.exposure;
    (this.gradeU.bloom.value as THREE.Vector2).set(...(th.bloom ?? [0.5, 0.35]));
    const lin3 = (h: string) => new THREE.Color(h);
    const A = th.air;
    (this.gradeU.airH.value as THREE.Vector4).set(A?.y0 ?? 0, 1 / (A?.h ?? 1), A?.density ?? 0, 0);
    if (A) {
      const c = lin3(A.color);
      (this.gradeU.airC.value as THREE.Vector4).set(c.r, c.g, c.b, A.max ?? 0.85);
      const d = new THREE.Vector3(...(A.sun?.dir ?? [0, 1, 0])).normalize();
      (this.gradeU.airS.value as THREE.Vector4).set(d.x, d.y, d.z, A.sun?.g ?? 0);
      const sc = lin3(A.sun?.color ?? "#000000");
      (this.gradeU.airSC.value as THREE.Vector3).set(sc.r, sc.g, sc.b);
    }
    // (on AgX's own flat curve: its look needs more of both than a clamped picture did)
    const stops = th.dim ?? 0;
    const tone = this.gradeU.tone.value as THREE.Vector3;
    tone.x = 2 ** -stops;
    tone.y = 2 ** (-stops * (th.toe ?? 0.55));
    this.gradeU.saturation.value = th.saturation * 1.32;
    this.gradeU.contrast.value = th.contrast * 1.4;
    (this.gradeU.lift.value as THREE.Color).set(th.lift);
    (this.gradeU.gain.value as THREE.Color).set(th.gain).convertSRGBToLinear();
  }

  /** The player's BRIGHTNESS (src/ui/setup.ts): stops round the arenas' own level, on the battle's picture only. */
  setBrightness(stops: number): void {
    (this.gradeU.tone.value as THREE.Vector3).z = 2 ** stops;
  }

  /** Compiles the scene's shaders as render() will use them; resolves when the driver has them. */
  async compile(): Promise<void> {
    const cam = new THREE.PerspectiveCamera();
    this.gl.setRenderTarget(this.target);
    const done = this.gl.compileAsync(this.scene, cam);
    this.gl.setRenderTarget(null);
    await done;
  }

  /** Canvas and target follow the window (checked every frame). */
  fit(): void {
    const dpr = Math.min(window.devicePixelRatio || 1, cfg.maxDpr) * this.scale;
    const w = Math.max(1, Math.round(window.innerWidth * dpr));
    const h = Math.max(1, Math.round(window.innerHeight * dpr));
    const key = `${w}x${h}`;
    if (key === this.sizeKey) return;
    this.sizeKey = key;
    this.gl.setSize(w, h, false);
    this.target.setSize(w, h);
    this.bloomA.setSize(Math.max(1, w >> 2), Math.max(1, h >> 2));
    this.bloomB.setSize(Math.max(1, w >> 2), Math.max(1, h >> 2));
    this.wideA.setSize(Math.max(1, w >> 4), Math.max(1, h >> 4));
    this.wideB.setSize(Math.max(1, w >> 4), Math.max(1, h >> 4));
    this.width = w;
    this.height = h;
  }

  /**
   * Draws each camera into its rect (device px, top-left origin) and grades. `before(i)` runs before view i
   * (per-view visibility: your own invisible car, the view's own HUD-only markers). `level`: the baked light where the
   * view's car is; the exposure follows it a little, as an eye does (Theme.adapt).
   */
  render(
    views: { cam: THREE.PerspectiveCamera; rect: ViewRect; flash: number; level?: number }[],
    before?: (i: number) => void,
  ): void {
    this.fit();
    const gl = this.gl;
    prof.gpuBegin(gl.getContext() as WebGL2RenderingContext);
    syncMatrices(this.scene);
    this.once.begin();
    gl.setRenderTarget(this.target);
    gl.setScissorTest(true);
    views.forEach((v, i) => {
      const r = v.rect;
      const y = this.height - r.y - r.h;
      gl.setViewport(r.x, y, r.w, r.h);
      gl.setScissor(r.x, y, r.w, r.h);
      gl.setClearColor(this.theme.fog, 1);
      gl.clear(true, true, false);
      v.cam.aspect = r.w / r.h;
      v.cam.updateProjectionMatrix();
      this.sky.position.copy(v.cam.position);
      syncMatrices(this.sky);
      before?.(i);
      this.view = i;
      v.cam.updateMatrixWorld();
      this.cull.view(i, v.cam);
      prof.mark("cull");
      gl.render(this.scene, v.cam);
      this.cull.end();
      (this.gradeU.views.value as THREE.Vector4[])[i].set(
        r.x / this.width,
        y / this.height,
        r.w / this.width,
        r.h / this.height,
      );
      (this.gradeU.flash.value as THREE.Vector4[])[i].w = v.flash;
      const e = v.cam.matrixWorld.elements;
      const U = this.gradeU;
      const ty = 1 / v.cam.projectionMatrix.elements[5],
        tx = 1 / v.cam.projectionMatrix.elements[0];
      (U.camP.value as THREE.Vector4[])[i].set(e[12], e[13], e[14], v.cam.near);
      (U.camR.value as THREE.Vector3[])[i].set(e[0] * tx, e[1] * tx, e[2] * tx);
      (U.camU.value as THREE.Vector3[])[i].set(e[4] * ty, e[5] * ty, e[6] * ty);
      (U.camF.value as THREE.Vector3[])[i].set(-e[8], -e[9], -e[10]);
      (U.camFar.value as number[])[i] = v.cam.far;
      const [ref, follow] = this.theme.adapt ?? [0.3, 0.18];
      const adapt = v.level === undefined ? 1 : Math.min(1.8, Math.max(0.7, Math.pow(ref / (v.level + 0.02), follow)));
      (U.expo.value as THREE.Vector4).setComponent(i, this.theme.exposure * adapt);
      prof.mark(VIEW_MARK[i] ?? "view");
    });
    this.gradeU.nViews.value = views.length;
    gl.setScissorTest(false);
    // bloom: the bright pass at a quarter, blurred; that again at a sixteenth for the wide glow
    (this.brightMat.uniforms.px.value as THREE.Vector2).set(1 / this.width, 1 / this.height);
    this.pass(this.brightMat, this.bloomA);
    this.blur(this.bloomA, this.bloomB, 2);
    this.pass(this.copyMat, this.wideA);
    this.blur(this.wideA, this.wideB, 3);
    gl.setRenderTarget(null);
    gl.setViewport(0, 0, this.width, this.height);
    gl.render(this.gradeScene, this.gradeCam);
    prof.gpuEnd();
    prof.mark("post");
  }

  private pass(mat: THREE.ShaderMaterial, to: THREE.WebGLRenderTarget): void {
    this.fsQuad.material = mat;
    this.gl.setRenderTarget(to);
    this.gl.render(this.fsScene, this.gradeCam);
  }

  private blur(a: THREE.WebGLRenderTarget, b: THREE.WebGLRenderTarget, times: number): void {
    const u = this.blurMat.uniforms;
    for (let k = 0; k < times; k++) {
      u.t.value = a.texture;
      (u.dir.value as THREE.Vector2).set((1 + k) / a.width, 0);
      this.pass(this.blurMat, b);
      u.t.value = b.texture;
      (u.dir.value as THREE.Vector2).set(0, (1 + k) / a.height);
      this.pass(this.blurMat, a);
    }
  }

  private probeSet: ProbeSet | null = null;
  /** The arena's reflections, taken from the finished scene (src/view/probes.ts); `hide` stays out of them. */
  probes(size: number, hide: THREE.Object3D[]): ProbeSet {
    this.probeSet?.dispose();
    const h = size / 2;
    const list = this.theme.probes ?? [{ p: [0, 6, 0], box: [-h, -1, -h, h, 45, h] }];
    syncMatrices(this.scene, true);
    this.once.begin();
    // (not the last battle's last view: this match may have fewer)
    this.view = 0;
    this.probeSet = captureProbes(this.gl, this.scene, this.sky, list, hide);
    return this.probeSet;
  }
}

const VIEW_MARK = ["view0", "view1", "view2", "view3"];
