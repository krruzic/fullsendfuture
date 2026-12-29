// The scene in 11 + 11 + 10 bits a pixel (caps.packed), half the size of half floats: on a card that shares the
// computer's memory, reading and writing the scene's four samples a pixel is what most of a frame waits for. Two things
// are lost with the other half, and every shader makes up for them here, in lines added to its source:
// - there is no alpha, which says what is a car (src/view/carMask.ts). The scene target has a second picture (R8) for
//   it, written with every shader's alpha and blended as alphas are, so materials go on writing gl_FragColor.a.
// - a colour has 6 bits after its first (blue 5), and cards cut off what does not fit, once for every layer. So what
//   would be cut off is made up for by chance, pixel by pixel: no bands, and haze in many faint layers keeps its light.
// A target like this holds nothing below 0: a material cannot take light away by adding a negative colour (multiply).
import * as THREE from "three";

const MASK = /* glsl */ `
#ifndef LEAVES_MASK
layout(location = 1) out mediump vec4 carMaskOut;
#endif
#if defined(LAYER_ADDS) || defined(LAYER_COVERS)
uniform highp sampler2D packedLevel;
#endif
void main() {
  scenePixel();
#ifndef LEAVES_MASK
  carMaskOut = vec4(gl_FragColor.a);
#endif
`;
const ROUND = /* glsl */ `
#define LAST_BIT(c) (uintBitsToFloat(floatBitsToUint(c) & 0x7f800000u) * vec3(0.015625, 0.015625, 0.03125))
#if defined(OPAQUE) || defined(LAYER_ADDS) || defined(LAYER_COVERS)
#ifdef OPAQUE
  vec3 q = fract(vec3(gl_FragCoord.xyx) * 0.1031);
#else
  // (one layer's chance is not the next one's)
  vec3 q = fract(vec3(gl_FragCoord.xyx) * 0.1031 + gl_FragCoord.z * 97.0);
#endif
  q += dot(q, q.yzx + 33.33);
  q = fract((q.xxy + q.yzz) * q.zyx);
  vec3 c = max(gl_FragColor.rgb, 0.0);
#endif
#ifdef OPAQUE
  gl_FragColor.rgb = c + LAST_BIT(c) * q;
#elif defined(LAYER_ADDS) || defined(LAYER_COVERS)
  // (the last bit of what will be there: not known here. Under a glow, a middling bright place; under what covers,
  // something like the layer's own colour. Never more than the layer itself brings)
  float a = min(gl_FragColor.a, 1.0);
  vec3 level = vec3(texelFetch(packedLevel, ivec2(0), 0).r);
#ifdef LAYER_ADDS
  level *= 0.7;
#endif
#ifdef LAYER_WHOLE
  float k = 1.0;
#else
  float k = max(a, 0.001);
#endif
#ifdef LAYER_COVERS
  if (a < 0.004 && max(c.r, max(c.g, c.b)) * k < 0.004 * level.r) { gl_FragColor = vec4(0.0); return; }
  level = min(level * 1.6, c * k / max(a, 0.001));
#endif
  gl_FragColor.rgb = c + min(LAST_BIT(level) * q / k, c);
#endif
`;

/** Tells a material's shader how it is laid over the picture. */
function tag(m: THREE.Material & { defines?: Record<string, unknown> }, o: THREE.Object3D): void {
  // (light that keeps the alpha under it, and decals that multiply: the mask stays what it was)
  if (
    m.transparent &&
    m.blending === THREE.CustomBlending &&
    (m.blendSrc === THREE.DstColorFactor ||
      (m.blendSrcAlpha === THREE.ZeroFactor && m.blendDstAlpha === THREE.OneFactor))
  )
    m.defines = { ...m.defines, LEAVES_MASK: "" };
  if (!m.transparent) {
    // (the arena, whose depth is there before any car, and what is drawn last behind everything)
    if (m.userData.live || o.renderOrder >= 900) m.defines = { ...m.defines, LEAVES_MASK: "" };
    return;
  }
  const own = m.blending === THREE.CustomBlending;
  const adds = own ? m.blendDst === THREE.OneFactor : m.blending === THREE.AdditiveBlending;
  const covers = own ? m.blendDst === THREE.OneMinusSrcAlphaFactor : m.blending === THREE.NormalBlending;
  const whole = own ? m.blendSrc === THREE.OneFactor : m.premultipliedAlpha;
  // (one that multiplies what is there brings no colour of its own)
  if ((!adds && !covers) || (own && !whole && m.blendSrc !== THREE.SrcAlphaFactor)) return;
  m.defines = { ...m.defines, [adds ? "LAYER_ADDS" : "LAYER_COVERS"]: "", ...(whole ? { LAYER_WHOLE: "" } : {}) };
}

export class Packed {
  private seen = new WeakSet<THREE.Material>();
  private level: WebGLTexture;
  private now = 0;
  /** Its texture unit: the last of all stages' together, past those a fragment shader's own textures are given. */
  private unit: number;

  /** `scene`: a shader made now draws the scene, not a pass's numbers. */
  constructor(
    private r: THREE.WebGLRenderer,
    scene: () => boolean,
  ) {
    const gl = r.getContext() as WebGL2RenderingContext;
    const unit = (this.unit = (gl.getParameter(gl.MAX_COMBINED_TEXTURE_IMAGE_UNITS) as number) - 1);
    const source = gl.shaderSource.bind(gl);
    gl.shaderSource = (sh, src) => {
      // (three.js's own lines name it always)
      const own = src.slice(src.lastIndexOf("#define gl_FragColor") + 21);
      if (gl.getShaderParameter(sh, gl.SHADER_TYPE) === gl.FRAGMENT_SHADER && own.includes("gl_FragColor"))
        src = src.replace(/void\s+main\s*\(\s*(void)?\s*\)/, "void scenePixel()") + MASK + (scene() ? ROUND : "") + "}";
      source(sh, src);
    };
    const ext = gl.getExtension("OES_draw_buffers_indexed")!;
    // (WebGL draws nothing with a shader that leaves out one of its target's pictures, unless that one is masked off)
    const masks = new WeakMap<WebGLProgram, boolean>();
    let open = true,
      asked = true;
    const mask = (on: boolean) => {
      if (on === open) return;
      ext.colorMaskiOES(1, on, on, on, on);
      open = on;
    };
    const use = gl.useProgram.bind(gl);
    let writes = true;
    gl.useProgram = (p) => {
      use(p);
      if (!p) return;
      let w = masks.get(p);
      if (w === undefined) {
        masks.set(p, (w = gl.getFragDataLocation(p, "carMaskOut") === 1));
        const at = gl.getUniformLocation(p, "packedLevel");
        if (at) gl.uniform1i(at, unit);
      }
      writes = w;
      mask(asked && writes);
    };
    this.open = () => mask(true);
    const colours = gl.colorMask.bind(gl);
    gl.colorMask = (red, g, b, a) => {
      colours(red, g, b, a);
      open = asked = red;
      mask(asked && writes);
    };
    // (the first picture's alphas go nowhere, so each has its own function, and the mask's seldom changes)
    let from: number = gl.ONE,
      to: number = gl.ZERO;
    gl.blendFuncSeparate = (src, dst, srcAlpha, dstAlpha) => {
      ext.blendFuncSeparateiOES(0, src, dst, srcAlpha, dstAlpha);
      if (srcAlpha !== from || dstAlpha !== to) ext.blendFunciOES(1, (from = srcAlpha), (to = dstAlpha));
    };
    gl.blendFunc = (src, dst) => gl.blendFuncSeparate(src, dst, src, dst);
    const draw = r.renderBufferDirect;
    r.renderBufferDirect = (cam, scene, geo, mat, obj, group) => {
      if (!this.seen.has(mat)) this.see(mat, obj);
      draw(cam, scene, geo, mat, obj, group);
    };
    this.level = gl.createTexture()!;
  }

  /** The mask can be written to: before it is cleared. */
  open = (): void => undefined;

  private see(m: THREE.Material, o: THREE.Object3D): void {
    this.seen.add(m);
    tag(m, o);
  }

  /** Before a scene's shaders are made ahead of their first drawing. */
  ready(scene: THREE.Object3D): void {
    scene.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
      if (m) for (const x of Array.isArray(m) ? m : [m]) if (!this.seen.has(x)) this.see(x, o);
    });
  }

  /** Before a frame: how bright a middling place in it is, in the scene's units. */
  begin(level: number): void {
    const gl = this.r.getContext() as WebGL2RenderingContext,
      S = this.r.state;
    S.activeTexture(gl.TEXTURE0 + this.unit);
    S.bindTexture(gl.TEXTURE_2D, this.level);
    if (Math.abs(level - this.now) > 0.02 * this.now) {
      this.now = level;
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.R32F, 1, 1, 0, gl.RED, gl.FLOAT, new Float32Array([level]));
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    }
    S.activeTexture(gl.TEXTURE0);
  }
}
