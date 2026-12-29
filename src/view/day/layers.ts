// The baked light of an arena with a day and a night (docs/handoff/daynight.md): tools/bake.ts writes it in layers, and
// this mixes them, by the hour's weights (state.ts), into the one light map and the one direction map the arena's shader
// reads: it costs that shader nothing, on any preset. The mix is a picture drawn a strip at a time (`step`): the light
// changes so slowly that a strip a frame old or new cannot be told apart. The mix has no direct light of the key: that is
// live everywhere (gfx/shadows.ts), at the least with the shadows of what stands still.
import * as THREE from "three";
import { RAW } from "../caps.ts";
import type { DayState } from "./state.ts";

/** What the bake wrote: a, n (RGBM), d (direction, AO), s (sky; toward it), k (the sun's bounce from four places). */
export interface LayerSet {
  a: THREE.Texture;
  n: THREE.Texture;
  d: THREE.Texture;
  s: THREE.Texture;
  k: THREE.Texture;
  /** The mix's size (the light map's own; half of it for MOBILE), and the direction's. */
  size: number;
  half: number;
  range: number;
  /** The colour the arena gives to what bounces off it. */
  tint: [number, number, number];
}

const vert = "varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }";
const HEAD = /* glsl */ `${RAW}
uniform sampler2D tA; uniform sampler2D tN; uniform sampler2D tS; uniform sampler2D tK; uniform sampler2D tD;
uniform float range; uniform float inside; uniform float lamps; uniform vec3 sky; uniform vec3 bounce; uniform vec4 shares;
varying vec2 vUv;
vec3 lampLight() { vec4 a = texture2D(tA, vUv), n = texture2D(tN, vUv); return (a.rgb * a.a * inside + n.rgb * n.a * lamps) * range; }
vec3 bounced() { vec4 k = texture2D(tK, vUv); return bounce * dot(k * k, shares); }
`;
const lightFrag = `${HEAD}
void main() {
  float s = texture2D(tS, vUv).r;
  vec3 c = lampLight() + sky * s * s + bounced();
  float m = clamp(max(c.r, max(c.g, c.b)) / range, 0.0, 1.0);
  m = max(ceil(m * 255.0), 1.0) / 255.0;
  gl_FragColor = vec4(min(c / (m * range), 1.0), m);
}`;
const dirFrag = `${HEAD}
void main() {
  vec4 d = texture2D(tD, vUv), s = texture2D(tS, vUv);
  const vec3 grey = vec3(0.3, 0.5, 0.2);
  float wl = dot(lampLight(), grey), ws = dot(sky, grey) * s.r * s.r + 0.5 * dot(bounced(), grey);
  gl_FragColor = vec4(mix(s.gba, d.rgb, wl / max(wl + ws, 1e-4)), d.a);
}`;

/** Strips the whole of it is cut into. */
const STRIPS = 24;
/** A strip is drawn again once one of its lights has changed by this share. Measured against maps mixed for the moment, over
 * dawn, day, dusk and night: off by as much at worst as when every strip comes round in 24 frames. */
const SEEN = 1 / 50;
/** What a strip is mixed from: lamps by day and from dusk, the sky, the bounce from four places. */
const MIXED = 17;

export class LayerMix {
  readonly light: THREE.WebGLRenderTarget;
  readonly dir: THREE.WebGLRenderTarget;
  private u: Record<string, THREE.IUniform>;
  private mats: THREE.ShaderMaterial[];
  private scene = new THREE.Scene();
  private cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private quad: THREE.Mesh;
  private at = 0;
  /** The numbers each strip was last drawn with, and the hour's. */
  private drawn = new Float32Array(STRIPS * MIXED).fill(NaN);
  private now = new Float32Array(MIXED);
  /** Another arena's took its place (its files may have come in after that). */
  private gone = false;

  constructor(readonly set: LayerSet) {
    const rt = (size: number) => {
      const t = new THREE.WebGLRenderTarget(size, size, {
        depthBuffer: false,
        generateMipmaps: false,
        minFilter: THREE.LinearFilter,
        magFilter: THREE.LinearFilter,
        colorSpace: THREE.NoColorSpace,
      });
      // (outlives a match, like the maps it is mixed from: src/view/assets.ts keep)
      t.texture.userData.cached = true;
      return t;
    };
    this.light = rt(set.size);
    this.dir = rt(set.half);
    this.u = {
      tA: { value: set.a },
      tN: { value: set.n },
      tD: { value: set.d },
      tS: { value: set.s },
      tK: { value: set.k },
      range: { value: set.range },
      inside: { value: 1 },
      lamps: { value: 1 },
      sky: { value: new THREE.Vector3() },
      bounce: { value: new THREE.Vector3() },
      shares: { value: new THREE.Vector4() },
    };
    this.mats = [lightFrag, dirFrag].map(
      (fragmentShader) =>
        new THREE.ShaderMaterial({
          vertexShader: vert,
          fragmentShader,
          uniforms: this.u,
          depthTest: false,
          depthWrite: false,
          blending: THREE.NoBlending,
        }),
    );
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.mats[0]);
    this.quad.frustumCulled = false;
    this.scene.add(this.quad);
  }

  /** Mixes `strips` more of the maps for the hour of `S`; all of them: STRIPS or more. */
  step(gl: THREE.WebGLRenderer, S: DayState, strips = 1): void {
    if (this.gone) return;
    const U = this.u,
      t = this.set.tint;
    U.inside.value = S.inside;
    U.lamps.value = S.lamps;
    (U.sky.value as THREE.Vector3).set(S.sky.r, S.sky.g, S.sky.b);
    (U.bounce.value as THREE.Vector3).set(S.bounce.r * t[0], S.bounce.g * t[1], S.bounce.b * t[2]);
    (U.shares.value as THREE.Vector4).copy(S.shares);
    const n = Math.min(STRIPS, strips);
    const N = this.now,
      b = U.bounce.value as THREE.Vector3;
    N[0] = S.inside;
    N[1] = S.lamps;
    N[2] = S.sky.r;
    N[3] = S.sky.g;
    N[4] = S.sky.b;
    S.shares.toArray(N, 5);
    for (let i = 3; i >= 0; i--) {
      const s = N[5 + i];
      N[5 + i * 3] = b.x * s;
      N[6 + i * 3] = b.y * s;
      N[7 + i * 3] = b.z * s;
    }
    if (n < STRIPS) {
      // (the next whose light has changed; by day and in the depth of the night that is one frame in several)
      let k = 0;
      while (k < STRIPS && !this.stale((this.at + k) % STRIPS)) k++;
      if (k === STRIPS) return;
      this.at = (this.at + k) % STRIPS;
    }
    for (let i = 0; i < n && this.at + i < STRIPS; i++) this.drawn.set(N, (this.at + i) * MIXED);
    const was = gl.getRenderTarget(),
      auto = gl.autoClear;
    gl.autoClear = false;
    [this.light, this.dir].forEach((rt, i) => {
      this.quad.material = this.mats[i];
      const y0 = Math.floor((rt.height * this.at) / STRIPS),
        y1 = Math.floor((rt.height * Math.min(STRIPS, this.at + n)) / STRIPS);
      rt.scissorTest = true;
      rt.scissor.set(0, y0, rt.width, y1 - y0);
      gl.setRenderTarget(rt);
      gl.render(this.scene, this.cam);
    });
    gl.setRenderTarget(was);
    gl.autoClear = auto;
    this.at = this.at + n >= STRIPS ? 0 : this.at + n;
  }
  /** Whether strip `i` would look different now. */
  private stale(i: number): boolean {
    const { now: N, drawn: D } = this,
      o = i * MIXED;
    // (the lamps' two are shares of what is baked, the sky and the bounce light itself: each against its own size and a
    // little of the brightest beside it, under which nobody sees it)
    const lamps = Math.max(N[0], N[1]);
    let top = 0;
    for (let k = 2; k < MIXED; k++) top = Math.max(top, N[k]);
    for (let k = 0; k < MIXED; k++) {
      const by = Math.abs(N[k] - D[o + k]);
      if (!(by <= SEEN * (N[k] + 0.1 * (k < 2 ? lamps : top)))) return true;
    }
    return false;
  }
  /** All of it, now. */
  whole(gl: THREE.WebGLRenderer, S: DayState): void {
    this.at = 0;
    this.step(gl, S, STRIPS);
  }

  dispose(): void {
    this.gone = true;
    for (const t of [this.light, this.dir, this.set.a, this.set.n, this.set.d, this.set.s, this.set.k]) t.dispose();
    for (const m of this.mats) m.dispose();
    this.quad.geometry.dispose();
  }
}
