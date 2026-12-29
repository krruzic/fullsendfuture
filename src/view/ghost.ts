// The invisible car as its own driver sees it: see-through, its outline kept by a soft rim. The car is drawn alone and
// solid into the view's own part of the picture first (the same materials, multisampling and light as ever), what came
// out is copied to a small texture, and the view is then drawn without the car and with that copy laid in at the car's
// depth. So no part of the car shows through another, nothing in the arena sorts against a see-through car, and other
// views never see it. Only while the power-up lasts, one extra copy a view that has it.
import * as THREE from "three";

export interface Ghost {
  /** All the cars (CarViews.root) and this one's root in it. */
  cars: THREE.Object3D;
  car: THREE.Object3D;
  /** How far gone it is: 0 solid, 1 a ghost. */
  k: number;
}
/** What is left of the car's own opacity, and of its shadow's. */
export const GHOST = 0.4;
/** A car with all it carries, from its origin (m). */
const REACH = 4.2;
const MAX = 2048;

const VERT = "varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }";

export class GhostPass {
  /** In the scene, over smoke and beams, under the shield. */
  readonly quad: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false });
  private copyScene = new THREE.Scene();
  /** As the copy is drawn, to compile it by. */
  readonly copy: THREE.Mesh;
  private copyMat: THREE.ShaderMaterial;
  private cam = new THREE.Camera();
  private at = new THREE.Vector3();
  private lo = new THREE.Vector2();
  private hi = new THREE.Vector2();
  private off: THREE.Object3D[] = [];

  constructor() {
    this.copyMat = new THREE.ShaderMaterial({
      uniforms: {
        tScene: { value: null },
        tDepth: { value: null },
        /** The part taken, in texels: x, y, w, h. */
        uFrom: { value: new THREE.Vector4() },
        uClip: { value: new THREE.Vector2() },
      },
      vertexShader: VERT,
      // rgb: the car (and its lamps' halos) on black; a: how far away, 0 where there is no car
      fragmentShader: `uniform sampler2D tScene; uniform highp sampler2D tDepth; uniform vec4 uFrom; uniform vec2 uClip; varying vec2 vUv;
        void main(){ vec2 p = uFrom.xy + vUv * uFrom.zw;
          float d = texelFetch(tDepth, ivec2(p), 0).r;
          vec3 c = textureLod(tScene, p / vec2(textureSize(tScene, 0)), 0.0).rgb;
          gl_FragColor = vec4(clamp(c, 0.0, 60.0), d >= 1.0 ? 0.0 : uClip.x * uClip.y / (uClip.y - d * (uClip.y - uClip.x))); }`,
      depthTest: false,
      depthWrite: false,
      blending: THREE.NoBlending,
    });
    const plane = new THREE.PlaneGeometry(2, 2);
    const copy = new THREE.Mesh(plane, this.copyMat);
    copy.frustumCulled = false;
    this.copyScene.add(copy);
    this.copy = copy.clone();
    this.quad = new THREE.Mesh(
      plane,
      new THREE.ShaderMaterial({
        uniforms: {
          tCar: { value: this.rt.texture },
          /** Where it goes in the view (clip space): x0, y0, x1, y1. */
          uTo: { value: new THREE.Vector4() },
          /** The part of the texture in use, and the rim's width (texels). */
          uUse: { value: new THREE.Vector3() },
          uClip: { value: new THREE.Vector2() },
          /** Opacity; the car's distance; the rim's strength. */
          uK: { value: new THREE.Vector3() },
        },
        vertexShader: `uniform vec4 uTo; varying vec2 vUv;
          void main(){ vUv = uv; gl_Position = vec4(mix(uTo.xy, uTo.zw, uv), 0.0, 1.0); }`,
        fragmentShader: `uniform sampler2D tCar; uniform vec3 uUse, uK; uniform vec2 uClip; varying vec2 vUv;
          void main(){
            vec2 p = vUv * uUse.xy;
            ivec2 at = ivec2(p), top = ivec2(uUse.xy) - 1;
            float n = 0.0, far = 0.0, z = 1e5;
            for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
              float a = texelFetch(tCar, clamp(at + ivec2(x, y), ivec2(0), top), 0).a;
              if (a > 0.0) { n += 1.0; z = min(z, a); }
            }
            float cover = n / 9.0;
            for (int i = 0; i < 12; i++) {
              float t = float(i) * 0.5236;
              vec2 o = vec2(cos(t), sin(t)) * uUse.z * (i % 2 == 0 ? 1.0 : 0.5);
              far += step(1e-3, texelFetch(tCar, clamp(ivec2(p + o), ivec2(0), top), 0).a);
            }
            float rim = cover * smoothstep(0.0, 0.75, 1.0 - far / 12.0);
            vec3 c = texelFetch(tCar, at, 0).rgb * uK.x + vec3(0.5, 0.85, 1.0) * rim * uK.z;
            float a = cover * uK.x;
            if (a + c.r + c.g + c.b < 1e-3) discard;
            // (the halos stand at the car's distance; a hair nearer than the car was, for the copy's rounding)
            z = (n > 0.0 ? z : uK.y) * 0.996;
            gl_FragDepth = clamp(uClip.y * (z - uClip.x) / (z * (uClip.y - uClip.x)), 0.0, 1.0);
            gl_FragColor = vec4(c, a); }`,
        transparent: true,
        depthWrite: false,
        blending: THREE.CustomBlending,
        blendSrc: THREE.OneFactor,
        blendDst: THREE.OneMinusSrcAlphaFactor,
        blendSrcAlpha: THREE.ZeroFactor,
        blendDstAlpha: THREE.OneFactor,
      }),
    );
    this.quad.frustumCulled = false;
    this.quad.renderOrder = 6.5;
    this.quad.visible = false;
  }

  /** Leaves only the car and the lights in the scene, until restore(). */
  only(scene: THREE.Scene, g: Ghost): void {
    const hide = (o: THREE.Object3D) => o.visible && ((o.visible = false), this.off.push(o));
    for (const o of scene.children) if (o !== g.cars && !(o as THREE.Light).isLight) hide(o);
    for (const o of g.cars.children) if (o !== g.car && !o.userData.wheels) hide(o);
    g.car.visible = true;
  }
  restore(g: Ghost): void {
    for (const o of this.off) o.visible = true;
    this.off.length = 0;
    g.car.visible = false;
  }

  /** The car's part of the view (`r`, target pixels, y up): false when it is off the screen. */
  frame(g: Ghost, cam: THREE.PerspectiveCamera, r: { x: number; y: number; w: number; h: number }): boolean {
    const { at, lo, hi } = this;
    at.setFromMatrixPosition(g.car.matrixWorld).applyMatrix4(cam.matrixWorldInverse);
    const z = -at.z;
    if (z < -REACH) return false;
    lo.set(-1, -1);
    hi.set(1, 1);
    const e = cam.projectionMatrix.elements;
    if (z > REACH * 1.1)
      for (const [k, m, v] of [
        ["x", e[0], at.x],
        ["y", e[5], at.y],
      ] as const) {
        // (the ball's two tangents, seen from the eye in this plane)
        const l = v * v + z * z,
          s = REACH * Math.sqrt(l - REACH * REACH);
        lo[k] = Math.max(-1, (m * (v * z - s)) / (z * z - REACH * REACH));
        hi[k] = Math.min(1, (m * (v * z + s)) / (z * z - REACH * REACH));
      }
    const x0 = Math.floor((lo.x * 0.5 + 0.5) * r.w),
      y0 = Math.floor((lo.y * 0.5 + 0.5) * r.h),
      w = Math.ceil((hi.x * 0.5 + 0.5) * r.w) - x0,
      h = Math.ceil((hi.y * 0.5 + 0.5) * r.h) - y0;
    if (w < 2 || h < 2) return false;
    const u = this.quad.material.uniforms;
    const tw = Math.min(w, MAX),
      th = Math.min(h, MAX);
    if (tw > this.rt.width || th > this.rt.height) {
      const up = (n: number) => Math.ceil(n / 256) * 256;
      this.rt.setSize(Math.max(this.rt.width, up(tw)), Math.max(this.rt.height, up(th)));
    }
    this.rt.viewport.set(0, 0, tw, th);
    this.rt.scissor.set(0, 0, tw, th);
    this.rt.scissorTest = true;
    this.copyMat.uniforms.uFrom.value.set(r.x + x0, r.y + y0, w, h);
    u.uTo.value.set((x0 / r.w) * 2 - 1, (y0 / r.h) * 2 - 1, ((x0 + w) / r.w) * 2 - 1, ((y0 + h) / r.h) * 2 - 1);
    u.uUse.value.set(tw, th, Math.max(2, (r.h * 0.007 * th) / h));
    u.uK.value.y = Math.max(z, cam.near * 2);
    return true;
  }

  /** The copy, once the car has been drawn (and resolved) into `from`; leaves its own target bound. */
  take(
    gl: THREE.WebGLRenderer,
    from: THREE.WebGLRenderTarget,
    cam: THREE.PerspectiveCamera,
    g: Ghost,
    exposure: number,
  ) {
    const c = this.copyMat.uniforms,
      u = this.quad.material.uniforms;
    c.tScene.value = from.texture;
    c.tDepth.value = from.depthTexture;
    c.uClip.value.set(cam.near, cam.far);
    u.uClip.value.set(cam.near, cam.far);
    u.uK.value.x = 1 - (1 - GHOST) * g.k;
    u.uK.value.z = (0.55 * g.k) / exposure;
    gl.setRenderTarget(this.rt);
    gl.render(this.copyScene, this.cam);
  }
}
