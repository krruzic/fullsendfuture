// The special skins (docs/cars.md "Special liveries"): one per car, a full-body sheet (public/models/cars/special/,
// tools/specials.py) in place of the paint zones and any livery, with the colours its wings and weapon mount take and,
// where it has them, working lights: light bars, beacons and the taxi's roof sign. A special hides the player's
// paint, so in a battle its car stands in a glow of the player's (or team's) colour.
import * as THREE from "three";
import { loadImage } from "./images.ts";
import { word, liveryFont } from "./liveries.ts";

/** A lamp: middle, size (car frame, metres), colour, and which beat it flashes on (0 / 1 alternate, 2 steady). */
interface Lamp {
  at: [number, number, number];
  size: [number, number, number];
  color: string;
  beat: 0 | 1 | 2;
}
export interface Special {
  name: string;
  /** Wings, weapon mount and what the sheet does not reach: main, second, trim. */
  zones: [string, string, string];
  /** Metal flake under the coat (0..1). */
  flake?: number;
  /** Flanks nearer the middle than this take the paint from above (a jet pod between fins). */
  inner?: number;
  lamps?: Lamp[];
  /** Dark housings under the lamps: middle and size. */
  bars?: [number, number, number, number, number, number][];
  /** A lit roof sign: words on its front and back. */
  sign?: { front: string; back: string };
}

const pair = (x: number, y: number, z: number, s: [number, number, number], a: string, b: string): Lamp[] => [
  { at: [x, y, z], size: s, color: a, beat: 0 },
  { at: [-x, y, z], size: s, color: b, beat: 1 },
];
const RED = "#ff1420",
  BLUE = "#1450ff",
  AMBER = "#ff8a10";

export const SPECIALS: Record<string, Special> = {
  freighter: {
    name: "AMBULANCE",
    zones: ["#cde800", "#0b4d2c", "#16181c"],
    lamps: [
      ...pair(0.62, 1.13, 1.14, [0.46, 0.1, 0.15], BLUE, BLUE),
      ...pair(0.78, 1.1, -2.24, [0.3, 0.1, 0.15], BLUE, BLUE),
      ...pair(0.42, -0.3, 2.53, [0.16, 0.06, 0.05], BLUE, BLUE),
    ],
    bars: [
      [0, 1.06, 1.14, 1.76, 0.05, 0.19],
      [0.78, 1.04, -2.24, 0.34, 0.04, 0.19],
      [-0.78, 1.04, -2.24, 0.34, 0.04, 0.19],
    ],
  },
  interceptor: {
    name: "POLICE",
    zones: ["#0d0e12", "#f0f0f0", "#101114"],
    // the bar's halves sit either side of the roof weapon's ring; strobes in the push bar and on the spoiler
    lamps: [
      ...pair(0.57, 0.635, -0.15, [0.26, 0.09, 0.15], RED, BLUE),
      ...pair(0.31, 0.635, -0.15, [0.22, 0.09, 0.15], BLUE, RED),
      ...pair(0.2, -0.2, 2.46, [0.16, 0.06, 0.05], RED, BLUE),
      ...pair(0.55, 0.045, -2.1, [0.2, 0.04, 0.06], RED, BLUE),
    ],
    bars: [
      [0.45, 0.57, -0.15, 0.54, 0.06, 0.19],
      [-0.45, 0.57, -0.15, 0.54, 0.06, 0.19],
    ],
  },
  cabbie: { name: "TAXI", zones: ["#f2a60c", "#141414", "#141414"], sign: { front: "TAXI", back: "FOR HIRE" } },
  hauler: {
    name: "WRECK & ROLL",
    zones: ["#f26410", "#f0f0f0", "#1a1c20"],
    lamps: [
      ...pair(0.44, 0.88, 0.21, [0.38, 0.09, 0.17], AMBER, AMBER),
      ...pair(0.13, 0.88, 0.21, [0.18, 0.09, 0.17], AMBER, AMBER),
    ],
    bars: [[0, 0.84, 0.21, 1.34, 0.05, 0.2]],
  },
  pip: { name: "BIG SLICE", zones: ["#f4ead0", "#cc2418", "#1d7a35"] },
  stomper: { name: "GATORJAW", zones: ["#6fa818", "#20380c", "#14180e"] },
  sandstorm: { name: "DUNE RAID 7", zones: ["#c8a878", "#18a8a8", "#d8602a"] },
  monarch: { name: "MOONLITE", zones: ["#a81868", "#ecc46a", "#4a1070"], flake: 0.55, inner: 0.5 },
  vortex: { name: "ZAPRA GT 88", zones: ["#3c1870", "#9ae010", "#14141a"] },
  brawler: { name: "THUNDERPIPE 49", zones: ["#28a8dc", "#f2641a", "#f0f0f0"] },
  inferno: { name: "EIGHT BALL", zones: ["#101012", "#f07818", "#f4ead0"] },
  glider: { name: "ORBITER OV-49", zones: ["#f0f0f0", "#16244e", "#1a1c20"] },
  apex: { name: "FULL SEND WORKS", zones: ["#141d3e", "#f04018", "#f0f0f0"] },
};

/** The specials that are in. */
const sheets = new Map<string, THREE.Texture>();
/** A special's sheet (loaded once; the MOBILE preset has its own smaller file). */
export async function loadSpecial(id: string): Promise<THREE.Texture | null> {
  if (!SPECIALS[id]) return null;
  const t = await loadImage(`models/cars/special/${id}.webp`, { srgb: true, flipY: false, aniso: 8, later: true });
  sheets.set(id, t);
  return t;
}
export const specialSheet = (id: string): THREE.Texture | null => sheets.get(id) ?? null;
/** Takes the sheets off the GPU (they go up again when something draws them). */
export function restSpecials(): void {
  for (const t of sheets.values()) t.dispose();
}

const lampMat = () =>
  new THREE.ShaderMaterial({
    uniforms: { k: { value: new THREE.Vector3(0, 0, 1) } },
    vertexShader: `attribute vec3 aCol; attribute float aBeat; uniform vec3 k; varying vec3 vC; varying vec3 vN; varying float vOn;
      void main(){ vC = aCol; vN = normalize(normalMatrix * normal);
        vOn = aBeat < -0.5 ? -1.0 : aBeat < 0.5 ? k.x : aBeat < 1.5 ? k.y : k.z;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `varying vec3 vC; varying vec3 vN; varying float vOn;
      void main(){ float f = 0.45 + 0.55 * abs(vN.z);
        // a housing; else a tinted lens, white-hot at its middle when lit
        vec3 c = vOn < -0.5 ? vC * f : vC * (0.1 + 0.12 * f) + (vC * 2.6 + vec3(0.55) * f) * vOn;
        gl_FragColor = vec4(c, 1.0); 
        #include <colorspace_fragment>
      }`,
  });
const haloMat = () =>
  new THREE.ShaderMaterial({
    uniforms: { k: { value: new THREE.Vector3() } },
    vertexShader: `attribute vec3 aCol; attribute vec3 aMid; attribute float aBeat; uniform vec3 k; varying vec2 vUv; varying vec3 vC;
      void main(){ vUv = uv; vC = aCol * (aBeat < 0.5 ? k.x : aBeat < 1.5 ? k.y : k.z);
        vec4 mv = modelViewMatrix * vec4(aMid, 1.0);
        mv.xy += uv * position.x; mv.z += 0.12;
        gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `varying vec2 vUv; varying vec3 vC;
      void main(){ float a = max(0.0, 1.0 - length(vUv)); gl_FragColor = vec4(vC, a * a * 0.75 * max(vC.r, max(vC.g, vC.b))); }`,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });

function signTexture(s: string): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 384;
  c.height = 96;
  const paint = () => {
    const g = c.getContext("2d")!;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.fillStyle = "#ffe2a8";
    g.fillRect(0, 0, 384, 96);
    g.translate(192, 49);
    word(g, s, 64, { fill: "#15120c", max: 340 });
  };
  paint();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  void liveryFont().then(() => {
    paint();
    t.needsUpdate = true;
  });
  return t;
}

/** A special's lamps on a body (null: it has none): the lenses and housings in one draw, their halos in another. */
export class SpecialLights {
  readonly root = new THREE.Group();
  /** How bright each beat is now (0 / 1 alternate, z steady). */
  readonly k = new THREE.Vector3(0, 0, 1);
  private phase = 0;
  private signs: THREE.MeshBasicMaterial[] = [];
  private colors: THREE.Color[] = [];
  private light = new THREE.Color();

  static for(id: string): SpecialLights | null {
    const s = SPECIALS[id];
    return s && (s.lamps || s.sign) ? new SpecialLights(s) : null;
  }

  private constructor(s: Special) {
    if (s.lamps) {
      const parts: { g: THREE.BufferGeometry; c: THREE.Color; beat: number }[] = [];
      for (const [x, y, z, w, h, d] of s.bars ?? [])
        parts.push({ g: new THREE.BoxGeometry(w, h, d).translate(x, y, z), c: new THREE.Color("#1c1e24"), beat: -1 });
      for (const l of s.lamps)
        parts.push({
          g: new THREE.BoxGeometry(...l.size).translate(...l.at),
          c: new THREE.Color(l.color),
          beat: l.beat,
        });
      const pos: number[] = [],
        nor: number[] = [],
        col: number[] = [],
        beat: number[] = [],
        idx: number[] = [];
      for (const p of parts) {
        const b = pos.length / 3;
        pos.push(...p.g.attributes.position.array);
        nor.push(...p.g.attributes.normal.array);
        for (let i = 0; i < p.g.attributes.position.count; i++) (col.push(p.c.r, p.c.g, p.c.b), beat.push(p.beat));
        idx.push(...Array.from(p.g.index!.array, (i) => i + b));
        p.g.dispose();
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
      g.setAttribute("aCol", new THREE.Float32BufferAttribute(col, 3));
      g.setAttribute("aBeat", new THREE.Float32BufferAttribute(beat, 1));
      g.setIndex(idx);
      const m = lampMat();
      m.uniforms.k.value = this.k;
      this.root.add(new THREE.Mesh(g, m), this.halos(s.lamps));
      for (const b of [0, 1]) this.colors.push(new THREE.Color(s.lamps.find((l) => l.beat === b)!.color));
    }
    if (s.sign) {
      // the panes of the Cabbie's roof sign lean in: 6 cm over its 20 cm
      for (const [text, z, turn] of [
        [s.sign.front, -0.305, 0],
        [s.sign.back, -0.755, Math.PI],
      ] as const) {
        const m = new THREE.MeshBasicMaterial({ map: signTexture(text) });
        const q = new THREE.Mesh(new THREE.PlaneGeometry(0.7, 0.165).rotateX(-0.28), m);
        q.rotation.y = turn;
        q.position.set(0, 0.905, z);
        this.root.add(q);
        this.signs.push(m);
      }
    }
  }

  private halos(lamps: Lamp[]): THREE.Mesh {
    const pos: number[] = [],
      mid: number[] = [],
      uv: number[] = [],
      col: number[] = [],
      beat: number[] = [],
      idx: number[] = [];
    for (const l of lamps) {
      const b = beat.length;
      const c = new THREE.Color(l.color);
      for (const [u, v] of [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
      ]) {
        pos.push(0.18 + l.size[0], 0, 0);
        mid.push(...l.at);
        uv.push(u, v);
        col.push(c.r, c.g, c.b);
        beat.push(l.beat);
      }
      idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("aMid", new THREE.Float32BufferAttribute(mid, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    g.setAttribute("aCol", new THREE.Float32BufferAttribute(col, 3));
    g.setAttribute("aBeat", new THREE.Float32BufferAttribute(beat, 1));
    g.setIndex(idx);
    const m = haloMat();
    m.uniforms.k.value = this.k;
    const mesh = new THREE.Mesh(g, m);
    mesh.renderOrder = 3;
    mesh.frustumCulled = false;
    return mesh;
  }

  /** `rate`: double flashes a second on each side (0: the lamps are dark); `on`: the car is alive. */
  update(dt: number, rate: number, on = true): void {
    this.phase = (this.phase + dt * rate) % 1;
    const p = this.phase;
    // two quick blinks on one side, then two on the other
    const blink = (t: number) => (t < 0 || t > 0.5 ? 0 : t % 0.25 < 0.15 ? 1 : 0.08);
    const lit = on && rate > 0;
    this.k.set(lit ? blink(p) : 0, lit ? blink(p - 0.5) : 0, on ? 1 : 0);
    for (const m of this.signs) m.color.setScalar(on ? 1.25 : 0.1);
  }

  /** The light the lamps throw now (linear), or null. */
  cast(): THREE.Color | null {
    if (!this.colors.length || this.k.x + this.k.y < 0.2) return null;
    const [a, b] = this.colors;
    return this.light.setRGB(
      a.r * this.k.x + b.r * this.k.y,
      a.g * this.k.x + b.g * this.k.y,
      a.b * this.k.x + b.b * this.k.y,
    );
  }
}

/** The glow on the ground round a car in a special skin, in its player's (or team's) colour. */
export function underglow(color: string): THREE.Mesh {
  const m = new THREE.ShaderMaterial({
    uniforms: { c: { value: new THREE.Color(color) } },
    vertexShader:
      "varying vec2 p; void main(){ p = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragmentShader: `uniform vec3 c; varying vec2 p;
      void main(){ vec2 q = abs(p) - vec2(0.75, 1.9); float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0);
        float a = smoothstep(-0.5, 0.1, d) * pow(1.0 - smoothstep(0.05, 0.95, d), 2.0);
        gl_FragColor = vec4(c * a * 0.8, 1.0); }`,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -4,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(4, 6.2), m);
  mesh.renderOrder = 2;
  return mesh;
}
