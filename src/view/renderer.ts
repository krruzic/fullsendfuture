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
import { prof } from "./prof.ts";

const quadVert = "varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }";
// bloom: bright pass (soft threshold) into a quarter-size target, then a separable 9-tap blur, twice
const brightFrag = `uniform sampler2D t; uniform vec2 px; varying vec2 vUv;
void main(){ vec3 c = vec3(0.0);
  c += texture2D(t, vUv + px * vec2(-1.0, -1.0)).rgb; c += texture2D(t, vUv + px * vec2(1.0, -1.0)).rgb;
  c += texture2D(t, vUv + px * vec2(-1.0, 1.0)).rgb; c += texture2D(t, vUv + px * vec2(1.0, 1.0)).rgb;
  c *= 0.25;
  // clamp what feeds the bloom (one blown-out pixel cluster must not flood a car), then a soft knee
  float l = max(c.r, max(c.g, c.b));
  c *= min(1.0, 3.0 / max(l, 1e-4)); l = min(l, 3.0);
  float k = smoothstep(0.9, 2.0, l);
  gl_FragColor = vec4(c * k, 1.0); }`;
const blurFrag = `uniform sampler2D t; uniform vec2 dir; varying vec2 vUv;
void main(){ vec3 c = texture2D(t, vUv).rgb * 0.227;
  c += (texture2D(t, vUv + dir * 1.385).rgb + texture2D(t, vUv - dir * 1.385).rgb) * 0.316;
  c += (texture2D(t, vUv + dir * 3.231).rgb + texture2D(t, vUv - dir * 3.231).rgb) * 0.07;
  gl_FragColor = vec4(c, 1.0); }`;

export type RenderCfg = typeof cfg;
export const RENDER = cfg;

const gradeFrag = /* glsl */ `
uniform sampler2D tScene;
uniform sampler2D tBloom;
uniform float bloom;
uniform float saturation;
uniform float contrast;
uniform float vignette;
uniform float exposure;
uniform vec3 lift;
uniform vec3 gain;
uniform vec4 views[4];
uniform int nViews;
uniform vec4 flash[4];
varying vec2 vUv;
vec3 toSRGB(vec3 c) {
  c = max(c, vec3(0.0));
  return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
}
// filmic curve (Narkowicz's ACES fit): highlights roll off instead of clipping, darks keep their depth
vec3 aces(vec3 x) { return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
void main() {
  vec3 hdr = (texture2D(tScene, vUv).rgb + texture2D(tBloom, vUv).rgb * bloom) * exposure;
  // per-arena grade in linear: coloured shadows (lift) and highlights (gain)
  hdr = hdr * gain + lift * (1.0 - clamp(hdr * 4.0, 0.0, 1.0)) * 0.02;
  vec3 c = toSRGB(aces(hdr));
  float l = dot(c, vec3(0.299, 0.587, 0.114));
  c = mix(vec3(l), c, saturation);
  c = (c - 0.5) * contrast + 0.5;
  for (int i = 0; i < 4; i++) {
    if (i >= nViews) break;
    vec4 r = views[i];
    vec2 p = (vUv - r.xy) / r.zw;
    if (p.x < 0.0 || p.y < 0.0 || p.x > 1.0 || p.y > 1.0) continue;
    vec2 d = p - 0.5;
    c *= 1.0 - dot(d, d) * vignette;
    // damage flash: a red rim
    float rim = smoothstep(0.18, 0.5, max(abs(d.x), abs(d.y)));
    c = mix(c, flash[i].rgb, flash[i].a * rim);
  }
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
  private brightMat: THREE.ShaderMaterial;
  private blurMat: THREE.ShaderMaterial;
  theme: Theme = THEMES.test;
  private sizeKey = "";
  width = 1;
  height = 1;
  scale = cfg.renderScale;

  constructor(parent: HTMLElement) {
    this.gl = new THREE.WebGLRenderer({ antialias: false, powerPreference: "high-performance", stencil: false });
    this.gl.setPixelRatio(1);
    this.gl.autoClear = false;
    parent.appendChild(this.gl.domElement);
    this.gl.domElement.style.cssText = "position:fixed;inset:0;width:100vw;height:100vh;display:block";
    this.target = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: true });
    const mat = new THREE.ShaderMaterial({
      vertexShader: "varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }",
      fragmentShader: gradeFrag,
      uniforms: {
        tScene: { value: this.target.texture },
        tBloom: { value: null },
        bloom: { value: cfg.bloom },
        saturation: { value: cfg.saturation },
        contrast: { value: cfg.contrast },
        vignette: { value: cfg.vignette },
        exposure: { value: 1 },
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
    this.gradeU.tBloom.value = this.bloomA.texture;
    this.brightMat = new THREE.ShaderMaterial({
      vertexShader: quadVert,
      fragmentShader: brightFrag,
      uniforms: { t: { value: this.target.texture }, px: { value: new THREE.Vector2() } },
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
    this.gradeU.exposure.value = th.exposure;
    this.gradeU.saturation.value = th.saturation;
    this.gradeU.contrast.value = th.contrast;
    (this.gradeU.lift.value as THREE.Color).set(th.lift);
    (this.gradeU.gain.value as THREE.Color).set(th.gain).convertSRGBToLinear();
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
    this.width = w;
    this.height = h;
  }

  /**
   * Draws each camera into its rect (device px, top-left origin) and grades. `before(i)` runs before view i
   * (per-view visibility: your own invisible car, the view's own HUD-only markers).
   */
  render(views: { cam: THREE.PerspectiveCamera; rect: ViewRect; flash: number }[], before?: (i: number) => void): void {
    this.fit();
    const gl = this.gl;
    prof.gpuBegin(gl.getContext() as WebGL2RenderingContext);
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
      before?.(i);
      gl.render(this.scene, v.cam);
      (this.gradeU.views.value as THREE.Vector4[])[i].set(
        r.x / this.width,
        y / this.height,
        r.w / this.width,
        r.h / this.height,
      );
      (this.gradeU.flash.value as THREE.Vector4[])[i].w = v.flash;
      prof.mark(VIEW_MARK[i] ?? "view");
    });
    this.gradeU.nViews.value = views.length;
    gl.setScissorTest(false);
    // bloom
    const bw = this.bloomA.width,
      bh = this.bloomA.height;
    this.fsQuad.material = this.brightMat;
    (this.brightMat.uniforms.px.value as THREE.Vector2).set(1 / this.width, 1 / this.height);
    gl.setRenderTarget(this.bloomA);
    gl.render(this.fsScene, this.gradeCam);
    this.fsQuad.material = this.blurMat;
    for (let k = 0; k < 2; k++) {
      this.blurMat.uniforms.t.value = this.bloomA.texture;
      (this.blurMat.uniforms.dir.value as THREE.Vector2).set((1 + k) / bw, 0);
      gl.setRenderTarget(this.bloomB);
      gl.render(this.fsScene, this.gradeCam);
      this.blurMat.uniforms.t.value = this.bloomB.texture;
      (this.blurMat.uniforms.dir.value as THREE.Vector2).set(0, (1 + k) / bh);
      gl.setRenderTarget(this.bloomA);
      gl.render(this.fsScene, this.gradeCam);
    }
    gl.setRenderTarget(null);
    gl.setViewport(0, 0, this.width, this.height);
    gl.render(this.gradeScene, this.gradeCam);
    prof.gpuEnd();
    prof.mark("post");
  }
}

const VIEW_MARK = ["view0", "view1", "view2", "view3"];
