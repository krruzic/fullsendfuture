// The sonic blast (docs/decisions.md "Sonic FX"): Weapons 3 / 4's blue dome (cb61e34), made more opaque and fitted
// to the sphere the sim has had since ea0e907. A full sphere on the shooter's centre (so it shows below a car fired in
// the air) whose radius is the sim's sonicRadius(), so its front meets a car on the frame it is hit: a mostly opaque
// blue shell (~90% for other players, clearly visible for the shooter too) with a brighter fresnel rim and boiling
// plasma veins, energy arcs crawling over it, and a ring sweeping the floor where the sphere meets the ground. The
// fire itself: a flash, a burst of dust and a floor shock. `?sonicfx=orig`: the first look (the white-blue plasma
// field before 4637139), made just as opaque. Reads the world, never writes it.
import * as THREE from "three";
import { sizeOf, sonicRadius, type GameEvent, type World } from "../../sim/world.ts";
import type { Tuning } from "../../sim/tuning.ts";
import { FX } from "./presets.ts";
import { Tile } from "./atlas.ts";
import { Mode, hx, spec, type Sprites, setFxSize } from "./sprites.ts";
import { rnd } from "../rand.ts";

/** s a dome takes to fade once it has stopped growing. */
const FADE = 0.3;

const P = {
  arc: spec({ tile: Tile.Arc, life: [0.06, 0.12], size: [1.2, 2.4], grow: 1.3, spin: 8, c0: "#ffffff", i0: 2.6 }),
  ring: spec({ tile: Tile.Ring, mode: Mode.Plane, life: 1, size: 1, c0: "#ffffff", a1: 1 }),
};

function fieldMaterial(orig: boolean): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    defines: orig ? { ORIG: 1 } : {},
    uniforms: {
      uK: { value: 0 },
      uT: { value: 0 },
      uOwn: { value: 0 },
      uFade: { value: 1 },
      uColor: { value: new THREE.Color(orig ? "#a8c8ff" : "#1f5cff") },
      uEdge: { value: new THREE.Color("#a8d4ff") },
    },
    vertexShader: /* glsl */ `
varying vec3 vN; varying vec3 vV; varying vec3 vP; varying float vD;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vP = position;
  vD = distance(cameraPosition, wp.xyz);
  vN = normalize(mat3(modelMatrix) * normal);
  vV = normalize(cameraPosition - wp.xyz);
  gl_Position = projectionMatrix * viewMatrix * wp;
}`,
    fragmentShader: /* glsl */ `
uniform float uK; uniform float uT; uniform float uOwn; uniform float uFade; uniform vec3 uColor; uniform vec3 uEdge;
varying vec3 vN; varying vec3 vV; varying vec3 vP; varying float vD;
float h(vec3 p) { return fract(sin(dot(p, vec3(17.1, 31.7, 47.3))) * 43758.5); }
float n3(vec3 p) {
  vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(h(i), h(i + vec3(1, 0, 0)), f.x), mix(h(i + vec3(0, 1, 0)), h(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(h(i + vec3(0, 0, 1)), h(i + vec3(1, 0, 1)), f.x), mix(h(i + vec3(0, 1, 1)), h(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
void main() {
  float f = 1.0 - abs(dot(normalize(vN), normalize(vV)));
  vec3 q = vP * 4.0 + vec3(0.0, -uT * 3.0, uT * 1.3);
  float n = n3(q) * 0.55 + n3(q * 2.1 + 7.0) * 0.3 + n3(q * 4.3 - 3.0) * 0.15;
  float veins = pow(1.0 - abs(n * 2.0 - 1.0), 8.0);
#ifdef ORIG
  float rim = pow(f, 2.5);
  // its colours were made to be added: the body darkened so the opaque shell reads white-blue (white veins on a pale
  // blue) instead of a flat white wall
  vec3 c = mix(uColor * 0.4, vec3(1.0), veins * 0.5 + rim * 0.2) * (0.8 + 0.7 * (1.0 - uK));
#else
  float rim = pow(f, 2.0);
  vec3 c = mix(uColor * (0.9 + 0.5 * n), uEdge, clamp(rim * 0.8 + veins * 0.6, 0.0, 1.0)) * (1.0 + 0.6 * (1.0 - uK));
#endif
  // a solid blast: ~0.9 opaque from outside; seen from inside (back faces) lighter, so a caught car or the shooter
  // sees the blue round them without losing the arena
  float a = (gl_FrontFacing ? 0.84 : 0.46) + rim * 0.14 + veins * 0.1;
  // the shooter's own: a little lighter, never faint
  a *= mix(1.0, 0.8, uOwn);
  // where the shell sweeps over a camera, it thins for a moment instead of filling the view with flat colour
  a *= mix(0.25, 1.0, smoothstep(1.5, 7.0, vD));
  gl_FragColor = vec4(c, clamp(a * uFade, 0.0, 0.95));
}`,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
}

export interface SonicSystems {
  glow: Sprites;
  smoke: Sprites;
  pools: Sprites;
  livePools: Sprites;
}

export interface SonicHooks {
  /** Floor height under a point (null: none within range); sets `n` to its normal. */
  ground(x: number, y: number, z: number, range: number): number | null;
  readonly n: { x: number; y: number; z: number };
  /** Dust colour of the surface the last ground() found. */
  dust(): THREE.Color;
}

interface Field {
  mesh: THREE.Mesh;
  mat: THREE.ShaderMaterial;
  id: number;
  owner: number;
  size: number;
  born: number;
  pos: THREE.Vector3;
}

const tint = new THREE.Color();

export class SonicView {
  readonly root = new THREE.Group();
  /** Domes (view side: one outlives its sim wave by FADE s while it fades out). */
  private fields: Field[] = [];

  constructor(
    private world: World,
    private T: Tuning,
    private sys: SonicSystems,
    private hooks: SonicHooks,
  ) {
    const q = typeof location !== "undefined" ? new URLSearchParams(location.search).get("sonicfx") : null;
    const ball = new THREE.SphereGeometry(1, 40, 28);
    for (let i = 0; i < 6; i++) {
      const mat = fieldMaterial(q === "orig");
      const mesh = new THREE.Mesh(ball, mat);
      mesh.visible = false;
      mesh.renderOrder = 7;
      mesh.frustumCulled = false;
      this.fields.push({ mesh, mat, id: -1, owner: -1, size: 1, born: -99, pos: new THREE.Vector3() });
      this.root.add(mesh);
    }
  }

  /** The view about to be drawn (car index): the shooter's own dome is a little lighter. */
  setViewer(i: number): void {
    for (const f of this.fields) f.mat.uniforms.uOwn.value = f.owner === i ? 1 : 0;
  }

  handle(events: readonly GameEvent[]): void {
    for (const e of events) {
      if (e.type !== "sonic") continue;
      const car = this.world.cars[e.owner];
      const p = car ? car.body.pos : e.pos;
      setFxSize(car?.T.car.size ?? 1);
      this.sys.glow.burst(FX.flash, 1, p.x, p.y + 0.5, p.z, 0, 0, 0, 0.6);
      const gy = this.hooks.ground(p.x, p.y, p.z, 4);
      if (gy !== null) {
        this.sys.smoke.burst(FX.landDust, 26, p.x, gy + 0.3, p.z, 0, 0, 0, 1.8, gy, 0, 0, 0, this.hooks.dust());
        const n = this.hooks.n;
        this.sys.pools.plane(FX.shockGround, p.x, gy, p.z, n.x, n.y, n.z, 3, tint.copy(hx("#9ec8ff")));
      }
      setFxSize(1);
    }
  }

  update(now: number): void {
    const w = this.world;
    const S = this.T.weapons.sonic;
    for (const wv of w.waves) {
      if (this.fields.some((f) => f.id === wv.id)) continue;
      // a new blast takes the oldest dome
      let f = this.fields[0];
      for (const g of this.fields) if (g.born < f.born) f = g;
      f.id = wv.id;
      f.owner = wv.owner;
      f.born = wv.born;
      f.size = sizeOf(wv);
      f.pos.set(wv.pos.x, wv.pos.y, wv.pos.z);
    }
    this.fields.forEach((f, i) => {
      const age = w.time - f.born;
      f.mesh.visible = f.id >= 0 && age >= 0 && age < S.grow + FADE;
      if (!f.mesh.visible) return;
      const c = f.pos;
      const k = Math.min(1, age / S.grow);
      const r = Math.max(0.6, sonicRadius(S, age)) * f.size;
      // a sphere on the car's centre, as the sim's
      f.mesh.position.copy(c);
      f.mesh.scale.setScalar(r);
      f.mat.uniforms.uK.value = k;
      f.mat.uniforms.uT.value = now + i * 3.1;
      f.mat.uniforms.uFade.value = 1 - Math.max(0, age - S.grow) / FADE;
      if (k >= 1) return;
      // the ring sweeping the floor where the sphere meets it
      const gy = this.hooks.ground(c.x, c.y, c.z, S.radius * f.size + 2);
      const hgt = gy === null ? r : c.y - gy;
      if (gy !== null && hgt < r) {
        const rg = Math.sqrt(r * r - hgt * hgt);
        const n = this.hooks.n;
        const L = this.sys.livePools;
        const t1 = tint.copy(hx("#bcd6ff")).multiplyScalar(2.5);
        L.put(c.x, gy + 0.03, c.z, n.x, n.y, n.z, 1, rg * 2.05, 0, P.ring, Tile.Ring, 0, -1e5, now, (1 - k) * 0.9, t1);
        const t2 = tint.copy(hx("#8fb4ff")).multiplyScalar(1.5);
        L.put(c.x, gy + 0.03, c.z, n.x, n.y, n.z, 1, rg * 2.2, 0, P.ring, Tile.Shock, 0, -1e5, now, (1 - k) * 0.5, t2);
      }
      // energy arcs crawling over the shell (not under the floor)
      const arcs = Math.round(2 + 4 * (1 - k));
      for (let j = 0, put = 0; j < arcs * 3 && put < arcs; j++) {
        const a = rnd() * Math.PI * 2;
        const u = rnd() * 2 - 1;
        const s = Math.sqrt(1 - u * u);
        const y = c.y + u * r;
        if (gy !== null && y < gy + 0.2) continue;
        put++;
        this.sys.glow.burst(
          P.arc,
          1,
          c.x + Math.cos(a) * s * r,
          y,
          c.z + Math.sin(a) * s * r,
          0,
          0,
          0,
          0.6 + r / 20,
          -1e5,
          0,
          0,
          0,
          tint.copy(hx("#cfe2ff")).multiplyScalar(1.6),
        );
      }
    });
  }
}
