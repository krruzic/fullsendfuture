// The rooms behind the windows (docs/handoff/interiors.md): interior mapping. A window is flat panes a hair before the wall;
// the ray through a pane goes on into a box room that is not there, to the wall, floor or ceiling it meets, and past two upright
// cards on its way: what stands in the room, at depths of its own. The pictures are tools/interiors.py's: an empty shell in
// one-point perspective, whose one projection covers all five faces (so its uv has no seams and needs no gradients of ours),
// and the cards in the same projection. Over it the glass: dust, a sheen, and the street and the sky, which take over the
// flatter one looks (and hide that the cards are flat). A material of its own, drawn before the arena and with depth, so the
// arena's dear shader does not run where a pane stands. LOW and MOBILE have the flat pictures of the walls themselves.
import * as THREE from "three";
import data from "../../data/interiors.json" with { type: "json" };
import { DAY_GLSL, DAY_U } from "./day/relight.ts";
import { noiseTexture } from "./noise.ts";
import { TEX } from "./assets.ts";

type V3 = [number, number, number];
/** The arrays there are: Downtown's shops, its street wall's upper floors, Plaza's tower, Station's street. */
export type RoomSet = keyof typeof data.sets;

/** Not on a preset that keeps the flat pictures (LOW, MOBILE), nor in the phones' light town. */
export const interiorsOn = (): boolean =>
  !TEX.flat && (typeof location === "undefined" || !new URLSearchParams(location.search).has("envlite"));

const none = () => ({ shell: { value: null as THREE.Texture | null }, cards: { value: null as THREE.Texture | null } });
/** Filled by arenaTextures.ts for the arena that is up. */
export const INSIDE: Record<RoomSet, ReturnType<typeof none>> = {
  downtown: none(),
  wall: none(),
  plaza: none(),
  station: none(),
  lodge: none(),
};
const USES: Record<string, RoomSet[]> = {
  downtown: ["downtown", "wall"],
  plaza: ["plaza"],
  station: ["station"],
  tundra: ["lodge"],
};
export const insideSets = (arena: string): RoomSet[] => (interiorsOn() ? (USES[arena] ?? []) : []);

/** Downtown's fronts: the panes of each shop of the atlas [x0, y0, x1, y1, a grille] as shares of its cell. */
export const PANES = data.panes as number[][][];
/** A room's layer and its cards' depths. */
export function roomOf(set: RoomSet, name: string | number): { layer: number; at: [number, number] } {
  const all = data.sets[set] as Record<string, number[]>;
  const layer = typeof name === "number" ? name : Object.keys(all).indexOf(name);
  return { layer, at: Object.values(all)[layer] as [number, number] };
}
export const roomCount = (set: RoomSet): number => Object.keys(data.sets[set]).length;

/** `vec3 roomSee(p, r, k, n)`: p where the ray enters (0..1 of the room's width and height), r its way (shares of the room's
 * width, height and depth), k = layer, the cards' depths, 1 = mirrored; n = how many rooms the arrays hold. */
export const ROOM_GLSL = /* glsl */ `
uniform mediump sampler2DArray inShell; uniform mediump sampler2DArray inCards;
mediump vec3 roomSee(vec2 p, vec3 r, vec4 k, float n) {
  vec3 q = 1.0 / vec3(mix(r.xy, vec2(1e-4), lessThan(abs(r.xy), vec2(1e-4))), max(r.z, 1e-3));
  vec2 t2 = (step(0.0, q.xy) - p) * q.xy;
  float t = min(min(t2.x, t2.y), q.z);
  float side = 1.0 - 2.0 * k.w;
  vec2 c = p - 0.5, m = vec2(side, -1.0);
  vec2 at = k.yz * q.z;
  float z = t * r.z;
  mediump vec3 see = texture(inShell, vec3(0.5 + m * (c + r.xy * t) / (1.0 + z), k.x)).rgb;
  mediump vec4 far = texture(inCards, vec3(0.5 + m * (c + r.xy * at.y) / (1.0 + k.z), k.x + n));
  mediump vec4 near = texture(inCards, vec3(0.5 + m * (c + r.xy * at.x) / (1.0 + k.y), k.x));
  // (a little past the wall or floor still counts: feet are not cut off by a rounding)
  see = mix(see * (1.0 - 0.3 * z), far.rgb, far.a * step(at.y, t * 1.02));
  return mix(see, near.rgb, near.a * step(at.x, t * 1.02));
}`;

export const Tone = { Warm: 0, Cool: 1, Tv: 2, /** As the picture has it. */ Own: 3 } as const;
export interface Room {
  /** The left foot of the room's front as one stands before it, the way to its right, the way out to the street. */
  o: V3;
  a: V3;
  n: V3;
  w: number;
  h: number;
  d: number;
  layer: number;
  at: [number, number];
  flip: boolean;
  /** How much of its light is on by night, and which. */
  lit: number;
  tone?: number;
}
interface Pane {
  /** How many lights a grille or sash bars cut it into, across and up. */
  bars?: [number, number];
  /** A blind, drawn down this far (m). */
  blind?: number;
}
export interface Glass {
  /** `vec3 fogged(vec3 c, float d)` with its uniforms (fogCol among them). */
  fog: string;
  fogU: Record<string, THREE.IUniform>;
  /** The designed look's sky. */
  sky: V3;
  /** How bright the rooms are by day (daylight, what lamps there are) and by night. */
  gain: [number, number];
  /** What the glass gives back when looked at straight. */
  gloss: number;
  /** How far the glass stands back in its frame (m). */
  reveal: number;
}

/** Panes of glass with rooms behind them, in one draw. */
export class Interiors {
  private v: Record<"position" | "aP" | "aN" | "aSize" | "aK" | "aEdge" | "aG" | "aBar", number[]> = {
    position: [],
    aP: [],
    aN: [],
    aSize: [],
    aK: [],
    aEdge: [],
    aG: [],
    aBar: [],
  };
  private index: number[] = [];

  constructor(readonly set: RoomSet) {}
  get empty(): boolean {
    return !this.index.length;
  }

  /** A pane of room `r`: from x0, y0 to x1, y1 (m, from the room's foot), `out` before its front. */
  pane(r: Room, x0: number, y0: number, x1: number, y1: number, out: number, o: Pane = {}): void {
    const v = this.v,
      at = v.position.length / 3;
    for (const [x, y] of [
      [x0, y0],
      [x1, y0],
      [x1, y1],
      [x0, y1],
    ]) {
      v.position.push(r.o[0] + r.a[0] * x + r.n[0] * out, r.o[1] + y, r.o[2] + r.a[2] * x + r.n[2] * out);
      v.aP.push(x / r.w, y / r.h);
      v.aN.push(r.n[0], r.n[2]);
      v.aSize.push(r.w, r.h, r.d);
      v.aK.push(r.layer, r.at[0], r.at[1], r.flip ? 1 : 0);
      v.aEdge.push(x - x0, y - y0, x1 - x, y1 - y);
      v.aG.push(r.lit, r.tone ?? Tone.Own, o.blind ?? 0);
      v.aBar.push(o.bars ? (x1 - x0) / o.bars[0] : 0, o.bars ? (y1 - y0) / o.bars[1] : 0);
    }
    this.index.push(at, at + 1, at + 2, at, at + 2, at + 3);
  }

  mesh(o: Glass): THREE.Mesh {
    const g = new THREE.BufferGeometry();
    const width = { position: 3, aP: 2, aN: 2, aSize: 3, aK: 4, aEdge: 4, aG: 3, aBar: 2 };
    for (const [k, n] of Object.entries(width))
      g.setAttribute(k, new THREE.Float32BufferAttribute(this.v[k as keyof typeof width], n));
    g.setIndex(this.index);
    g.computeBoundingSphere();
    const m = new THREE.ShaderMaterial({
      uniforms: {
        ...o.fogU,
        ...DAY_U,
        inShell: INSIDE[this.set].shell,
        inCards: INSIDE[this.set].cards,
        inNoise: { value: noiseTexture() },
        inSky: { value: new THREE.Vector3(...o.sky) },
        inGain: { value: new THREE.Vector2(...o.gain) },
      },
      vertexShader: /* glsl */ `
        ${DAY_GLSL}
        uniform vec2 inGain;
        attribute vec2 aP; attribute vec2 aN; attribute vec3 aSize; attribute vec4 aK; attribute vec4 aEdge; attribute vec3 aG; attribute vec2 aBar;
        varying vec2 vP; varying vec3 vR; varying vec3 vV; varying vec4 vEdge; varying vec2 vQ;
        flat varying vec4 vK; flat varying vec2 vN; flat varying vec3 vTone; flat varying vec3 vBar;
        void main() {
          // (the way from the eye is linear over a pane: so is it in the room's own measure, and no pixel has to turn it)
          vec2 right = vec2(aN.y, -aN.x);
          vV = position - cameraPosition;
          vR = vec3(dot(vV.xz, right), vV.y, -dot(vV.xz, aN)) / aSize;
          vP = aP; vEdge = aEdge; vK = aK; vN = aN;
          vQ = vec2(dot(position.xz, right), position.y);
          vBar = vec3(aBar, aG.z);
          vec3 lamp = aG.y < 0.5 ? vec3(1.2, 0.9, 0.58) : aG.y < 1.5 ? vec3(0.95, 1.0, 1.04) : aG.y < 2.5 ? vec3(0.3, 0.55, 1.0) : vec3(1.0);
          vTone = mix(vec3(inGain.x), lamp * inGain.y * aG.x, dyLamp.y);
          gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        ${o.fog}
        ${DAY_GLSL}
        ${ROOM_GLSL}
        uniform sampler2D inNoise; uniform vec3 inSky;
        varying vec2 vP; varying vec3 vR; varying vec3 vV; varying vec4 vEdge; varying vec2 vQ;
        flat varying vec4 vK; flat varying vec2 vN; flat varying vec3 vTone; flat varying vec3 vBar;
        float ih(float p) { p = fract(p * 0.1031); p *= p + 33.33; p *= p + p; return fract(p); }
        void main() {
          mediump vec3 c = roomSee(vP, vR, vK, ${roomCount(this.set)}.0) * vTone;
          // (light goes round in a room: its corners are not black)
          c += 0.035 * (c.r + c.g + c.b) + 0.008 * vTone;
          float d = length(vV);
          vec3 v = vV / d;
          float face = max(-dot(v.xz, vN), 1e-3);
          vec3 zen = mix(dySky, inSky, dyKey.w);
          mediump vec4 g = texture2D(inNoise, vQ * vec2(0.09, 0.05));
          // a blind: slats, lit from behind by night, by the street by day
          float slat = 0.75 + 0.25 * smoothstep(0.1, 0.5, abs(fract(vQ.y * 16.0) - 0.5));
          c = mix(c, vec3(0.5, 0.45, 0.37) * (vTone * 0.3 + zen * 0.16) * slat, step(vEdge.w, vBar.z));
          // the frame's shade on what is behind, under its head most
          c *= 1.0 - 0.38 * exp(-vEdge.w * 4.5);
          // dust: a film the daylight and the street's lamps catch in, thickest at the foot, in runs where the rain went
          vec3 street = vec3(1.0, 0.66, 0.4) * dyLamp.x;
          float foot = 1.0 - smoothstep(0.0, ${glsl(o.reveal * 6)}, min(vEdge.x, min(vEdge.y, vEdge.z)));
          float film = 0.05 + 0.13 * smoothstep(0.35, 0.8, g.g) + 0.16 * foot;
          c = mix(c, zen * 0.42 + street * 0.05, film);
          // the glass: the roofs across the street and the sky over them; the flatter one looks, the more of it and the less room
          vec2 rx = v.xz - 2.0 * dot(v.xz, vN) * vN;
          // (old panes are not flat)
          float up = v.y + (g.r - 0.5) * 0.02;
          float az = atan(rx.y, rx.x) * 7.0;
          float roofs = 0.07 + 0.2 * ih(floor(az * 1.3) + 7.0);
          mediump vec3 over = mix(fogCol, zen * 0.9, smoothstep(0.0, 0.5, up)) * (0.88 + 0.24 * g.r);
          mediump vec3 town = fogCol * 0.3 + zen * 0.05 + street * 0.09 * exp(-abs(up) * 9.0);
          mediump vec3 back = mix(town, over, smoothstep(-0.006, 0.006, up - roofs));
          back += dyKey.rgb * pow(max(dot(vec3(rx.x, v.y, rx.y), dyDir), 0.0), 200.0) * 2.0;
          mediump float slant = 1.0 - face;
          mediump float k = ${glsl(o.gloss)} + 0.42 * slant * slant * slant + 0.6 * smoothstep(0.48, 0.16, face);
          // (a soft sheen that wanders over the pane as one passes)
          k += 0.05 * smoothstep(0.32, 0.0, abs(fract(vQ.x * 0.21 + vQ.y * 0.13 + rx.x * 0.8 + rx.y * 0.8) - 0.5));
          c = mix(c, back, min(k, 0.94));
          // the frame stands before the glass: its side hides a strip of the pane at the far edge
          vec2 q = vec2(dot(v.xz, vec2(vN.y, -vN.x)), v.y) * (${glsl(o.reveal)} / face);
          vec4 e = vEdge + vec4(q, -q);
          float in4 = min(min(e.x, e.y), min(e.z, e.w));
          float seen = clamp(in4 / (fwidth(in4) + 1e-4) + 0.5, 0.0, 1.0);
          if (vBar.x > 0.0) {
            vec2 b = (0.5 - abs(fract(vEdge.xy / vBar.xy) - 0.5)) * vBar.xy;
            vec2 w = fwidth(vEdge.xy) + 1e-4;
            vec2 s = clamp((b - 0.014) / w + 0.5, 0.0, 1.0);
            seen *= mix(s.x * s.y, 0.8, clamp(max(w.x, w.y) * 8.0, 0.0, 1.0));
          }
          c = mix(vec3(0.03, 0.028, 0.026) * (zen + 0.15), c, seen);
          gl_FragColor = vec4(fogged(c, d), 1.0);
        }`,
    });
    m.userData.day = "none";
    m.polygonOffset = true;
    m.polygonOffsetFactor = -1;
    m.polygonOffsetUnits = -2;
    const mesh = new THREE.Mesh(g, m);
    mesh.matrixAutoUpdate = false;
    mesh.userData.day = "none";
    // (after the arena's depth, before every wall it stands on)
    mesh.renderOrder = -0.5;
    mesh.name = "interiors";
    return mesh;
  }
}
const glsl = (x: number): string => x.toFixed(4);
