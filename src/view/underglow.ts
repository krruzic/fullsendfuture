// The team underglow: with teams on, light in the team's colour on the ground round every car (src/view/cars.ts); with
// teams off there is none. A small sheet of 3 x 5 points laid on the floor under the car, so it follows ramps and
// curves and stops at a drop. It tints as well as adds: a pale floor takes the hue, a dark one is lit, and the floor's
// own texture shows through on both. Strength: GLOW.under, well under where the bloom starts.
import * as THREE from "three";
import { carDef, tyreRadius } from "../sim/cars.ts";
import type { Tuning } from "../sim/tuning.ts";
import { GLOW } from "./glow.ts";

/** The car's outline on the ground (m): half width, half length, and how far ahead of the car's origin its middle is. */
export interface Footprint {
  x: number;
  z: number;
  mid: number;
}
/** A car's outline on the ground: body and tyres. */
export function footprint(id: string, T: Tuning, box: { min: THREE.Vector3; max: THREE.Vector3 }): Footprint {
  const c = T.car,
    r = tyreRadius(T, false);
  const tyre = r * (carDef(id)?.tyreWidth ?? 0.72) * 1.08 * (T.wheels.tyreScale / 2);
  const z0 = Math.min(box.min.z, c.wheelBack - r),
    z1 = Math.max(box.max.z, c.wheelFront + tyreRadius(T, true));
  return { x: Math.max(box.max.x, -box.min.x, c.wheelX + tyre), z: (z1 - z0) / 2, mid: (z0 + z1) / 2 };
}
/** How far past the outline the light reaches (m), up to how many times that round a car far off (it is there to tell
 * the teams apart), and how much of the floor's own colour it covers at its strongest. */
const REACH = 0.8;
const FAR = 2;
const TINT = 0.2;
/** The team's colour as light: the blue lifted a little, or it is the darkest of the four. */
function lightOf(color: string): THREE.Color {
  const c = new THREE.Color(color);
  const l = 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
  if (l < 0.2) c.lerp(new THREE.Color(1, 1, 1), (0.2 - l) / (1 - l));
  return c.multiplyScalar(GLOW.under);
}
const NX = 3,
  NZ = 5;

type V3 = { x: number; y: number; z: number };
interface Ground {
  raycast(o: V3, d: V3, far: number): { point: V3; normal: V3 } | null;
}
const DOWN = { x: 0, y: -1, z: 0 };

const material = (color: THREE.Color, f: Footprint, k: number) =>
  new THREE.ShaderMaterial({
    uniforms: {
      uC: { value: color },
      uHalf: { value: new THREE.Vector2(f.x, f.z) },
      /** x: strength (0..1), y: reach (m). */
      uK: { value: new THREE.Vector2(k, REACH) },
    },
    vertexShader: `attribute float aOn; uniform vec2 uK; varying vec2 vP; varying float vOn; varying float vReach;
      void main(){ vP = position.xz; vOn = aOn;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vReach = uK.y * mix(1.0, ${FAR.toFixed(1)}, smoothstep(12.0, 45.0, -(modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0)).z));
        // (a hair nearer the eye: between its points the sheet cuts under a curved floor)
        mv.xyz *= 0.996;
        gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `uniform vec3 uC; uniform vec2 uHalf, uK; varying vec2 vP; varying float vOn; varying float vReach;
      void main(){
        vec2 q = abs(vP) - uHalf + 0.35;
        float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - 0.35;
        float a = max(1.0 - max(d, 0.0) / vReach, 0.0);
        a *= a * smoothstep(-0.9, 0.0, d) * vOn * uK.x;
        gl_FragColor = vec4(uC * a, a * ${TINT.toFixed(2)}); }`,
    transparent: true,
    depthWrite: false,
    // (the picture's alpha says what is a car: src/view/carMask.ts)
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    blendSrcAlpha: THREE.ZeroFactor,
    blendDstAlpha: THREE.OneFactor,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -4,
  });

function sheet(f: Footprint): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(2 * (f.x + REACH * FAR), 2 * (f.z + REACH * FAR), NX - 1, NZ - 1);
  g.rotateX(-Math.PI / 2);
  g.deleteAttribute("uv");
  g.deleteAttribute("normal");
  g.setAttribute("aOn", new THREE.BufferAttribute(new Float32Array(NX * NZ).fill(1), 1));
  return g;
}

export class Underglow {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private k = 0;

  constructor(
    color: string,
    private f: Footprint,
  ) {
    this.mesh = new THREE.Mesh(sheet(f), material(lightOf(color), f, 1));
    this.mesh.renderOrder = 2;
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
  }

  /** On the floor at `hit`, under a car `h` m over it that faces `yaw`. */
  lay(ground: Ground, hit: { point: V3; normal: V3 }, h: number, yaw: number): void {
    // (full on the ground, gone 5 m up, wider and softer on the way)
    const up = THREE.MathUtils.smoothstep(h, 0.8, 5);
    this.k = 1 - up;
    this.mesh.material.uniforms.uK.value.y = REACH * (1 + 0.4 * up);
    if (up >= 1) return;
    const { x, y, z } = hit.point,
      n = hit.normal,
      s = Math.sin(yaw),
      c = Math.cos(yaw);
    const X = x + this.f.mid * s,
      Z = z + this.f.mid * c;
    this.mesh.position.set(X, y, Z);
    this.mesh.rotation.y = yaw;
    const p = this.mesh.geometry.attributes.position as THREE.BufferAttribute,
      on = this.mesh.geometry.attributes.aOn as THREE.BufferAttribute;
    const ny = Math.max(n.y, 0.3);
    // each point on the floor under it; past an edge or up a wall it stays on the car's plane, dark
    const put = (i: number, cast: boolean): boolean => {
      const lx = p.getX(i),
        lz = p.getZ(i);
      const wx = X + lx * c + lz * s,
        wz = Z - lx * s + lz * c;
      const flat = y - (n.x * (wx - x) + n.z * (wz - z)) / ny;
      const g = cast ? ground.raycast({ x: wx, y: flat + 1.2, z: wz }, DOWN, 2.4) : null;
      p.setY(i, (g ? g.point.y : flat) - y + 0.03);
      on.setX(i, !cast || g ? 1 : 0);
      return !!g && Math.abs(g.point.y - flat) < 0.03;
    };
    // the corners first: all four on the car's plane, and so is the rest
    let even = true;
    for (const i of [0, NX - 1, NX * (NZ - 1), NX * NZ - 1]) even = put(i, true) && even;
    for (let i = 0; i < NX * NZ; i++) if (i % ((NZ - 1) * NX) !== 0 && i !== NX - 1 && i !== NX * NZ - 1) put(i, !even);
    p.needsUpdate = on.needsUpdate = true;
  }

  /** For the view about to be drawn; `k`: 1, less on a car that is see-through. */
  show(on: boolean, k: number): void {
    this.mesh.visible = on && this.k > 0;
    this.mesh.material.uniforms.uK.value.x = this.k * k;
  }
}

/** The same light under a display car standing on y = 0 (the menus' stage). */
export function displayGlow(color: string, f: Footprint): THREE.Mesh {
  const m = new THREE.Mesh(sheet(f), material(lightOf(color), f, 1));
  m.position.set(0, 0.012, f.mid);
  m.renderOrder = 4;
  return m;
}
