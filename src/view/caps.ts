// What this browser and graphics card can do, read once and asked for by whoever wants something dear (docs/deploy.md
// "Shader limits"). Nothing is assumed: a feature that does not fit is left out before it is built, and a shader that
// still does not link is replaced by a plainer one (watchShaders), never by a hole in the picture.
// `?caps=nofloat,nopacked,nomsaa,frag256,tex4096` pretends to a weaker machine, for tools and for looking.
import * as THREE from "three";
import type { Gfx, Level } from "./gfx/settings.ts";

/**
 * The most uniform vectors a shader may use, by preset (tools/shadercheck.ts, part of `pnpm check --release`). Desktop
 * browsers give 1,024 (Direct3D, Metal and OpenGL; Vulkan has more). WebGL2 only promises 224, and four Android phones
 * in ten report 256: LOW and MOBILE stay under 200.
 */
export const FRAGMENT_BUDGET: Record<string, number> = { ultra: 900, high: 900, medium: 900, low: 200, mobile: 200 };
/** (256 are promised to a vertex shader; three.js's own share is in the count) */
export const VERTEX_BUDGET: Record<string, number> = { ultra: 240, high: 240, medium: 240, low: 240, mobile: 240 };

/** What the live shadows and lamps need of a car's shader, the largest with them on. */
const SHADOW_NEEDS = 250;

export interface Caps {
  fragment: number;
  vertex: number;
  units: number;
  texture: number;
  /** Half-float pictures can be drawn into (and more samples a pixel of them). */
  float: boolean;
  /** The scene in 11 + 11 + 10 bits a pixel, half the size of half floats, its car mask in a picture beside it
   * (src/view/packed.ts). */
  packed: boolean;
  samples: number;
}

function drawable(gl: WebGL2RenderingContext, format: number): boolean {
  const t = gl.createTexture(),
    f = gl.createFramebuffer();
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texStorage2D(gl.TEXTURE_2D, 1, format, 4, 4);
  gl.bindFramebuffer(gl.FRAMEBUFFER, f);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
  const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.bindTexture(gl.TEXTURE_2D, null);
  gl.deleteFramebuffer(f);
  gl.deleteTexture(t);
  return ok;
}

const known = new WeakMap<object, Caps>();

/** The limits of a context. Ask before three.js has drawn with it (it binds a texture and a framebuffer). */
export function capsOf(gl: WebGL2RenderingContext): Caps {
  let c = known.get(gl);
  if (c) return c;
  const n = (p: number, least: number) => (gl.getParameter(p) as number | null) || least;
  const float =
    (!!gl.getExtension("EXT_color_buffer_float") || !!gl.getExtension("EXT_color_buffer_half_float")) &&
    drawable(gl, gl.RGBA16F);
  const most = (format: number) => {
    const s = gl.getInternalformatParameter(gl.RENDERBUFFER, format, gl.SAMPLES) as Int32Array | null;
    return s?.length ? Math.max(...s) : 0;
  };
  const samples = most(float ? gl.RGBA16F : gl.SRGB8_ALPHA8);
  const packed =
    float &&
    !!gl.getExtension("OES_draw_buffers_indexed") &&
    drawable(gl, gl.R11F_G11F_B10F) &&
    Math.min(most(gl.R11F_G11F_B10F), most(gl.R8)) >= Math.min(4, samples);
  c = {
    fragment: n(gl.MAX_FRAGMENT_UNIFORM_VECTORS, 224),
    vertex: n(gl.MAX_VERTEX_UNIFORM_VECTORS, 256),
    units: n(gl.MAX_TEXTURE_IMAGE_UNITS, 16),
    texture: n(gl.MAX_TEXTURE_SIZE, 2048),
    float,
    packed,
    samples,
  };
  const play =
    new URLSearchParams(typeof location === "undefined" ? "" : location.search).get("caps")?.split(",") ?? [];
  for (const p of play) {
    if (p === "nofloat") c.float = c.packed = false;
    else if (p === "nopacked") c.packed = false;
    else if (p === "nomsaa") c.samples = 0;
    else if (p.startsWith("frag")) c.fragment = Number(p.slice(4));
    else if (p.startsWith("tex")) c.texture = Number(p.slice(3));
  }
  known.set(gl, c);
  if (!c.float || c.fragment < SHADOW_NEEDS || c.units < 16 || c.texture < 6144 || c.samples < 4)
    console.warn("graphics: fitted to this machine", JSON.stringify(c));
  return c;
}

/** The scene passes asked for, less what this machine has no room for. */
export function fitPasses(g: Gfx, c: Caps): Gfx {
  // (the shadow atlas: 6144 across at HIGH, 4096 at LOW)
  const most: Level = c.fragment < SHADOW_NEEDS || c.units < 16 || c.texture < 4096 ? 0 : c.texture < 6144 ? 1 : 2;
  const shadows = Math.min(g.shadows, most) as Level;
  return c.float && c.units >= 16 ? { ...g, shadows } : { shadows, ao: 0, refl: 0 };
}

// ── pictures without half floats ──
// The scene then goes into an sRGB 8-bit target: blending stays linear and the shade keeps its steps, but nothing over 1
// fits. So every scene shader writes a share of its light and the grade multiplies it back: highlights up to 4 survive.

/** The share of the light that is stored. */
export const STORE = 0.25;
/** In a fragment shader that draws a picture from a picture, or whose colour multiplies what is there: not its light, so
 * left alone. */
export const RAW = "//@raw\n";

export function storeShare(gl: WebGL2RenderingContext): void {
  const own = gl.shaderSource.bind(gl);
  gl.shaderSource = (sh, src) => {
    if (gl.getShaderParameter(sh, gl.SHADER_TYPE) === gl.FRAGMENT_SHADER && !src.includes(RAW.trim()))
      src =
        src.replace(/void\s+main\s*\(\s*(void)?\s*\)/, "void litMain()") +
        `\nvoid main() { litMain(); gl_FragColor.rgb *= ${STORE.toFixed(3)}; }`;
    own(sh, src);
  };
}

// ── shaders that do not link ──

/** On a material's userData: makes its shader plainer; false when there is nothing plainer left. */
export type Degrade = () => boolean;

/**
 * A program that did not link draws nothing, and three.js only says so. Here its material becomes a plainer one of its
 * own (`userData.degrade`), and with none left a flat grey one: seen a frame late, but seen. The page goes on.
 */
export function watchShaders(gl: THREE.WebGLRenderer, scene: THREE.Object3D): () => void {
  const bad = new Map<WebGLProgram, string>();
  let wait = 0;
  const mend = (program: WebGLProgram, why: string): void => {
    const hit = new Map<THREE.Material, THREE.Mesh[]>();
    scene.traverse((o) => {
      const m = (o as THREE.Mesh).material;
      if (!m || Array.isArray(m)) return;
      const at = gl.properties.get(m) as { currentProgram?: { program: WebGLProgram }; __version?: number };
      // (one that has its plainer shader already, only not drawn with yet, keeps the old program until it is)
      if (at.currentProgram?.program === program && at.__version === m.version)
        hit.set(m, [...(hit.get(m) ?? []), o as THREE.Mesh]);
    });
    for (const [m, on] of hit) {
      const plainer = (m.userData.degrade as Degrade | undefined)?.() ?? false;
      console.warn(
        `a shader did not link (${on[0].name || m.type}), ${plainer ? "a plainer one" : "flat"} instead:`,
        why,
      );
      if (plainer) continue;
      const flat = m.transparent ? null : new THREE.MeshLambertMaterial({ color: 0x6a6a70, side: m.side });
      // (whoever sets a material's light or paint every frame goes on finding what it writes to)
      if (flat) flat.userData = { ...m.userData };
      for (const o of on) {
        if (flat) o.material = flat;
        else o.visible = false;
      }
    }
  };
  gl.debug.onShaderError = (ctx, program, vs, fs) => {
    const why = (ctx.getProgramInfoLog(program) || ctx.getShaderInfoLog(fs) || ctx.getShaderInfoLog(vs) || "no reason")
      .trim()
      .slice(0, 300);
    bad.set(program, why);
    wait = 0;
  };
  // (before a frame. three.js speaks up once a program, but materials share them, also ones made later: looked for again
  // now and then, only once something has failed)
  return () => {
    if (!bad.size || wait-- > 0) return;
    wait = 2;
    for (const [p, why] of bad) mend(p, why);
  };
}

/**
 * Whether the menus may play their video loops. Chromium on Linux, drawing through OpenGL, now and then fails to hand a
 * video frame its graphics card has decoded to the page, and restarts its whole graphics process: every WebGL page
 * loses its context, ours too (2026-12-27: 9 of 14 test runs, none with hardware decoding off, and a page cannot ask
 * for software decoding). The still picture stands in for the loop there.
 */
export function videoSafe(gl: WebGL2RenderingContext): boolean {
  if (!/Linux/.test(navigator.userAgent) || /Android/.test(navigator.userAgent)) return true;
  const ext = gl.getExtension("WEBGL_debug_renderer_info");
  const name = String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
  return !(/ANGLE/.test(name) && /OpenGL/.test(name));
}
