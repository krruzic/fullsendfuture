// Photo mode's darkroom (src/app/photo.ts): the same still battle drawn many times, each time from another point of the
// lens and another part of the pixel, and averaged. That is depth of field as a lens makes it (what is behind a blurred
// edge shows through it) and smoother edges than any filter's, with nothing in the scene's own shaders. Each drawing is a
// finished picture (exposure, bloom, grade), averaged in linear light, highlights weighing more where the lens is open, so
// that a lamp out of focus is a bright disc and not a grey one; then the film look and the vignette. Without half floats
// (src/view/caps.ts) a photograph is one drawing.
import * as THREE from "three";
import { RAW } from "./caps.ts";

export interface Film {
  saturation: number;
  contrast: number;
  /** Black and white. */
  mono: number;
  /** Added in the shade, multiplied in the lights. */
  shade: [number, number, number];
  light: [number, number, number];
  grain: number;
}
const NONE: Film = { saturation: 1, contrast: 1, mono: 0, shade: [0, 0, 0], light: [1, 1, 1], grain: 0 };
/** The film looks: light touches over the arena's own grade. */
export const FILMS: { id: string; name: string; film: Film }[] = [
  { id: "arena", name: "AS PLAYED", film: NONE },
  {
    id: "broadcast",
    name: "BROADCAST",
    film: { ...NONE, saturation: 1.08, contrast: 1.1, shade: [-0.012, 0, 0.022], light: [0.99, 1.01, 1.03] },
  },
  { id: "vivid", name: "VIVID", film: { ...NONE, saturation: 1.32, contrast: 1.14 } },
  {
    id: "noir",
    name: "NOIR",
    film: { ...NONE, mono: 1, contrast: 1.42, shade: [0, 0, 0.004], light: [1.06, 1.05, 1.02], grain: 0.055 },
  },
  {
    id: "dusk",
    name: "WARM DUSK",
    film: { ...NONE, saturation: 1.06, contrast: 1.04, shade: [0.022, 0, 0.026], light: [1.09, 0.99, 0.86] },
  },
  {
    id: "bleach",
    name: "BLEACH",
    film: { ...NONE, saturation: 0.5, contrast: 1.28, shade: [0, 0.006, 0.012], light: [1.04, 1.03, 1], grain: 0.025 },
  },
];

const VERT = "varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }";
const ADD = `${RAW}uniform sampler2D t; uniform float pop, a; varying vec2 vUv;
void main(){ vec3 c = pow(texture2D(t, vUv).rgb, vec3(2.2)); gl_FragColor = vec4(c / (pop - c), a); }`;
const FINISH = `${RAW}uniform sampler2D t; uniform float pop, k, plain, sat, con, mono, grain, vig, aspect;
uniform vec3 shade, light; varying vec2 vUv;
float h12(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
void main(){
  vec3 c = texture2D(t, vUv).rgb;
  if (plain < 0.5) { c *= k; c = pow(c * pop / (1.0 + c), vec3(1.0 / 2.2)); }
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = mix(vec3(l), c, sat);
  c = mix(c, vec3(dot(c, vec3(0.34, 0.5, 0.16))), mono);
  c = clamp(c, 0.0, 1.0);
  vec3 up = step(0.5, c), bend = 0.5 * pow(mix(2.0 * c, 2.0 - 2.0 * c, up), vec3(con));
  c = mix(bend, 1.0 - bend, up);
  c = c * light + shade * (1.0 - c) * (1.0 - c);
  vec2 d = (vUv - 0.5) * vec2(min(aspect, 1.9), 1.0);
  c *= 1.0 - vig * smoothstep(0.25, 1.05, length(d));
  // (as coarse on a big print as on the screen)
  if (grain > 0.0) c += (h12(floor(vUv * vec2(aspect, 1.0) * 1080.0)) - 0.5) * grain * (1.0 - 0.6 * l);
  c += (h12(gl_FragCoord.xy + 7.0) - 0.5) / 255.0;
  gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
}`;

export class Develop {
  /** Drawings in it. */
  n = 0;
  private shot = new THREE.WebGLRenderTarget(4, 4, { depthBuffer: false });
  private sum: THREE.WebGLRenderTarget | null;
  private scene = new THREE.Scene();
  private cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private quad: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private mean: THREE.ShaderMaterial;
  private total: THREE.ShaderMaterial;
  private end: THREE.ShaderMaterial;
  private black = new THREE.Color(0, 0, 0);

  constructor(
    private gl: THREE.WebGLRenderer,
    float: boolean,
    /** For one photograph: a plain sum of its drawings (finer than the running mean the preview needs). */
    private exact = false,
  ) {
    this.sum = float
      ? new THREE.WebGLRenderTarget(4, 4, {
          type: THREE.HalfFloatType,
          depthBuffer: false,
          minFilter: THREE.NearestFilter,
          magFilter: THREE.NearestFilter,
        })
      : null;
    const mat = (fragmentShader: string, uniforms: Record<string, THREE.IUniform>, more = {}) =>
      new THREE.ShaderMaterial({
        vertexShader: VERT,
        fragmentShader,
        uniforms,
        depthTest: false,
        depthWrite: false,
        blending: THREE.NoBlending,
        ...more,
      });
    const from = { t: { value: this.shot.texture }, pop: { value: 1000 }, a: { value: 1 } };
    const blend = (src: THREE.BlendingSrcFactor, dst: THREE.BlendingDstFactor) => ({
      transparent: true,
      blending: THREE.CustomBlending,
      blendSrc: src,
      blendDst: dst,
      blendSrcAlpha: THREE.OneFactor,
      blendDstAlpha: THREE.ZeroFactor,
    });
    this.mean = mat(ADD, from, blend(THREE.SrcAlphaFactor, THREE.OneMinusSrcAlphaFactor));
    this.total = mat(ADD, from, blend(THREE.OneFactor, THREE.OneFactor));
    this.end = mat(FINISH, {
      t: { value: null },
      pop: from.pop,
      k: { value: 1 },
      plain: { value: 0 },
      sat: { value: 1 },
      con: { value: 1 },
      mono: { value: 0 },
      grain: { value: 0 },
      vig: { value: 0 },
      aspect: { value: 1 },
      shade: { value: new THREE.Vector3() },
      light: { value: new THREE.Vector3(1, 1, 1) },
    });
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.mean);
    this.quad.frustumCulled = false;
    this.scene.add(this.quad);
  }

  /** More than one drawing makes a difference. */
  get many(): boolean {
    return !!this.sum;
  }

  /** Where the next drawing goes. */
  paper(w: number, h: number): THREE.WebGLRenderTarget {
    if (this.shot.width !== w || this.shot.height !== h) {
      this.shot.setSize(w, h);
      this.sum?.setSize(w, h);
      this.n = 0;
    }
    return this.shot;
  }

  /** How open the lens is decides what a highlight weighs; a change starts the picture over. */
  set open(on: boolean) {
    const pop = on ? 1.12 : 1000;
    if (this.mean.uniforms.pop.value === pop) return;
    this.mean.uniforms.pop.value = pop;
    this.n = 0;
  }

  private draw(m: THREE.ShaderMaterial, to: THREE.WebGLRenderTarget | null): void {
    this.quad.material = m;
    this.gl.setRenderTarget(to);
    this.gl.setScissorTest(false);
    if (!to) {
      const c = this.gl.domElement;
      this.gl.setViewport(0, 0, c.width, c.height);
    }
    this.gl.render(this.scene, this.cam);
  }

  /** The drawing on the paper into the picture. */
  add(): void {
    if (!this.sum) return void (this.n = 1);
    if (this.exact) {
      if (!this.n) {
        this.gl.setRenderTarget(this.sum);
        this.gl.setClearColor(this.black, 0);
        this.gl.clear(true, false, false);
      }
      this.draw(this.total, this.sum);
    } else {
      this.mean.uniforms.a.value = 1 / (this.n + 1);
      this.draw(this.mean, this.sum);
    }
    this.n++;
  }

  /** The picture, on the screen (null) or into a target. */
  finish(film: Film, vignette: number, to: THREE.WebGLRenderTarget | null): void {
    const U = this.end.uniforms;
    U.t.value = (this.sum ?? this.shot).texture;
    U.plain.value = this.sum ? 0 : 1;
    U.k.value = this.exact ? 1 / Math.max(1, this.n) : 1;
    U.sat.value = film.saturation;
    U.con.value = film.contrast;
    U.mono.value = film.mono;
    U.grain.value = film.grain;
    U.vig.value = vignette;
    U.aspect.value = this.shot.width / this.shot.height;
    (U.shade.value as THREE.Vector3).fromArray(film.shade);
    (U.light.value as THREE.Vector3).fromArray(film.light);
    this.draw(this.end, to);
  }

  dispose(): void {
    this.shot.dispose();
    this.sum?.dispose();
    for (const m of [this.mean, this.total, this.end]) m.dispose();
    this.quad.geometry.dispose();
  }
}
