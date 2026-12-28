// The special skins (docs/cars.md "Special liveries"): four per car (liveries `special`, `special2` ... `special4`), a full-body sheet (public/models/cars/special/,
// tools/specials.py) in place of the paint zones and any livery, with the colours its wings and weapon mount take and,
// where it has them, working lights: light bars, beacons and the taxi's roof sign.
import * as THREE from "three";
import { loadImage } from "./images.ts";
import { word, liveryFont } from "./liveries.ts";
import { carMask } from "./carMask.ts";
import { SKIN_LIGHTS } from "./carLamps.ts";
import { GLOW } from "./glow.ts";
import { loadProps, propMeshes, propModel, restProps, type Shared } from "./skinProps.ts";

/** A board, or (with no `bg`) writing on the glass: `pitch` leans it back from upright, `back` turns it to the rear.
 * `lit`: it shines by itself. */
interface Sign {
  text: string[];
  at: [number, number, number];
  size: [number, number];
  pitch?: number;
  back?: boolean;
  bg?: string;
  /** A picture (public/models/cars/special/) in place of the words. */
  art?: string;
  ink: string;
  lit?: boolean;
  /** Its writing hangs by this much (radians). */
  tilt?: number;
}
export interface Special {
  name: string;
  /** Wings, weapon mount and what the sheet does not reach: main, second, trim. */
  zones: [string, string, string];
  /** Metal flake under the coat (0..1). */
  flake?: number;
  /** Flanks nearer the middle than this take the paint from above (a jet pod between fins). */
  inner?: number;
  /** Its windows' tint (src/view/carPaint.ts; else the plain dark one). */
  glass?: string;
  /** Wheels that do not match (front left, front right, rear left, rear right), whatever rim is picked. */
  rims?: [string, string, string, string];
  /** The colour its wheels are painted (src/view/carModels.ts SKIN_RIMS). */
  rim?: "red" | "white";
  /** Maple leaves on the glide wings and their end plates. */
  leaf?: boolean;
  /** Has lamps or other solid parts of its own (src/view/skinProps.ts). */
  model?: boolean;
  /** Its lamps stay off. */
  dark?: boolean;
  /** The lamps swing from one side to the other (a school bus, a fairground) and do not double flash. */
  swing?: boolean;
  /** The sheet's strong colours shine by themselves. */
  lit?: boolean;
  signs?: Sign[];
}

/** The panes of the Cabbie's roof sign (they lean in: 6 cm over their 20 cm). */
const cabSign = (front: string, back: string, bg: string, ink: string): Sign[] =>
  [front, back].map((s, i) => ({
    text: [s],
    at: [0, 0.905, i ? -0.755 : -0.305],
    size: [0.7, 0.165],
    pitch: 0.28,
    back: i > 0,
    bg,
    ink,
    lit: true,
  }));
/** What a car wears on its roof in standard colours (its own model, lamps off): the bodies' modelled bars are gone
 * (tools/blender/car_unbar.py), so that no car has two. */
export const STOCK: Record<string, string> = { interceptor: "interceptor0", hauler: "hauler0" };
export const SPECIALS: Record<string, Special> = {
  freighter: {
    name: "AMBULANCE",
    model: true,
    zones: ["#cde800", "#0b4d2c", "#16181c"],
  },
  interceptor: {
    glass: "#2b3540",
    name: "POLICE",
    model: true,
    zones: ["#0d0e12", "#f0f0f0", "#101114"],
  },
  cabbie: {
    name: "TAXI",
    zones: ["#f2a60c", "#141414", "#141414"],
    signs: cabSign("TAXI", "FOR HIRE", "#ffe2a8", "#15120c"),
  },
  hauler: {
    name: "WRECK & ROLL",
    model: true,
    zones: ["#f26410", "#f0f0f0", "#1a1c20"],
  },
  pip: { name: "BIG SLICE", zones: ["#f4ead0", "#cc2418", "#1d7a35"] },
  stomper: { name: "GATORJAW", zones: ["#6fa818", "#20380c", "#14180e"] },
  sandstorm: { glass: "#30383a", name: "DUNE RAID 7", zones: ["#c8a878", "#18a8a8", "#d8602a"] },
  monarch: { glass: "#241a26", name: "MOONLITE", zones: ["#a81868", "#ecc46a", "#4a1070"], flake: 0.55, inner: 0.5 },
  vortex: { name: "ZAPRA GT 88", zones: ["#3c1870", "#9ae010", "#14141a"], model: true },
  brawler: { name: "THUNDERPIPE 49", zones: ["#28a8dc", "#f2641a", "#f0f0f0"] },
  inferno: { name: "EIGHT BALL", zones: ["#101012", "#f07818", "#f4ead0"] },
  glider: { name: "ORBITER OV-49", zones: ["#f0f0f0", "#16244e", "#1a1c20"] },
  apex: { name: "FULL SEND WORKS", zones: ["#141d3e", "#f04018", "#f0f0f0"] },

  // the seconds
  interceptor2: {
    glass: "#2a302e",
    name: "EX-COP",
    model: true,
    zones: ["#a8d0b4", "#17181c", "#8c8e90"],
    signs: [
      {
        text: ["$499", "RUNS GREAT"],
        at: [0.1, 0.285, 0.31],
        size: [0.95, 0.5],
        pitch: 0.89,
        ink: "#f4f4ee",
        tilt: 0.07,
      },
      {
        text: ["NOT", "A COP"],
        at: [0, 0.245, -1.2],
        size: [1.0, 0.44],
        pitch: 0.8,
        back: true,
        ink: "#ffe23a",
        tilt: -0.05,
      },
    ],
  },
  cabbie2: {
    glass: "#2f3a3f",
    name: "STUDENT DRIVER",
    model: true,
    zones: ["#f4f4ee", "#0c9c9c", "#10282c"],
    signs: cabSign("STUDENT DRIVER", "PLEASE BE PATIENT", "#fff6dc", "#c80c14"),
  },
  freighter2: {
    name: "BRAIN FREEZE",
    model: true,
    zones: ["#ff8fb0", "#fff0d0", "#d89a48"],
  },
  hauler2: {
    name: "CANADIANA",
    model: true,
    zones: ["#e6000e", "#ffffff", "#e6000e"],
    rim: "white",
    leaf: true,
  },
  stomper2: {
    name: "SCHOOL'S OUT",
    model: true,
    zones: ["#f5a000", "#f4f0e4", "#17171a"],
    swing: true,
  },
  inferno2: {
    name: "THE 10:49",
    model: true,
    zones: ["#1c4a2a", "#c81c18", "#d0a040"],
  },
  vortex2: {
    name: "DRIFT MISSILE",
    zones: ["#ff5cac", "#28a884", "#f2f2f0"],
    model: true,
  },
  pip2: { glass: "#17142c", name: "PIXEL PALACE", zones: ["#1a1244", "#ff2ab8", "#18c8f0"], lit: true },
  glider2: { glass: "#130f1c", name: "NIGHT SHIFT", zones: ["#101014", "#1c1c22", "#5a28a0"], lit: true },
  brawler2: { name: "KNUCKLE SANDWICH", zones: ["#f8cc10", "#e02420", "#f8f4e8"] },
  sandstorm2: { glass: "#30383a", name: "DO NOT FEED", zones: ["#f4f4f0", "#3a9a30", "#141414"] },
  monarch2: { name: "WANDERER", zones: ["#d8a020", "#6a3c1c", "#f0e6cc"], inner: 0.5 },
  // the fourths
  vortex4: { name: "THE GETAWAY", zones: ["#1c4658", "#e8184c", "#d8b03a"], model: true },
  brawler4: { name: "BARN FIND", zones: ["#8a7a6c", "#4a1838", "#c8b898"], glass: "#2c2822", model: true },
  pip4: {
    name: "THEY KNOW",
    zones: ["#d8c078", "#9a4a24", "#5c7c74"],
    glass: "#262a26",
    model: true,
    rims: ["steel-black", "star-chrome", "wire-gold", "steel-white"],
    signs: [
      { text: [], art: "pip4-glass", at: [0, 0.257, -1.668], size: [1.18, 0.42], pitch: 0.448, back: true, ink: "" },
    ],
  },
  interceptor4: {
    name: "COMET COCO",
    zones: ["#ffd8ec", "#ff5cac", "#4a1c86"],
    rim: "white",
    model: true,
  },
  hauler4: { name: "SUNDOWNER", zones: ["#141210", "#f09a1c", "#b83018"] },
  stomper4: { name: "BEACH PATROL", zones: ["#ffcc10", "#ee4a2a", "#f4f4ee"], rim: "white", model: true },
  glider4: { name: "BLUEPRINT", zones: ["#1a4a9c", "#dce8ff", "#123878"], glass: "#16202e" },
  sandstorm4: { name: "DIG SITE 49", zones: ["#c08a50", "#efe4c8", "#8a5a30"], glass: "#30383a", model: true },
  freighter4: { name: "SPELLBOUND", zones: ["#34125c", "#f0702c", "#0f6a6c"], glass: "#1a1026", model: true },
  inferno4: { name: "MOTHER GOOSE", zones: ["#a8acb0", "#5a5e30", "#e0b020"], model: true },
  monarch4: { name: "JUST MARRIED", zones: ["#f6f2ea", "#f0b8c4", "#c8a050"], inner: 0.5, model: true },
  apex4: { name: "CARDBOARD GP", zones: ["#b8905c", "#ffd21c", "#8a6638"], model: true },
  cabbie4: {
    name: "BOLT-ON BANDIT",
    zones: ["#8ee010", "#5a1ca0", "#2a2c30"],
    model: true,
    rims: ["blade-gold", "blade-gold", "mesh-chrome", "steel-black"],
    signs: cabSign("NOT A TAXI", "WAS THAT FAST?", "#d8ff8a", "#4a1090"),
  },
  // the thirds
  vortex3: { name: "FRESH KICKS", zones: ["#f4f1e8", "#ff5a48", "#2448d8"], model: true },
  brawler3: { name: "EL KABOOM", zones: ["#0e8c96", "#e01878", "#e8b030"], model: true },
  pip3: { name: "TOAST", zones: ["#9fdcc8", "#e4e8ea", "#d41f1c"], model: true },
  interceptor3: { name: "STAKEOUT", zones: ["#4f9a2a", "#2e7320", "#f4f2ea"], model: true },
  hauler3: { glass: "#262c2c", name: "DRY CREEK", zones: ["#5c7f98", "#f0e6cc", "#7a2030"] },
  stomper3: { name: "NAN'S SOFA", zones: ["#f4ead2", "#c4586a", "#6b3a1c"], model: true },
  glider3: { name: "RUG BURN", zones: ["#c01e28", "#1c3fb0", "#e8b030"], model: true },
  sandstorm3: { glass: "#30383a", name: "OARSOME", zones: ["#a8662c", "#b0281c", "#f0e2c0"], model: true },
  freighter3: { glass: "#141c19", name: "HOLDFAST", zones: ["#b4bcc2", "#14462c", "#d0a83c"], model: true },
  inferno3: { name: "ONE-MAN BAND", zones: ["#7a1424", "#f2e8d0", "#d8a634"], model: true },
  monarch3: {
    glass: "#17080c",
    name: "COUNT VROOMULA",
    zones: ["#141216", "#a01424", "#50207a"],
    inner: 0.5,
    model: true,
  },
  apex3: { name: "SLIPSTREAM", zones: ["#ffd21c", "#fbf0c8", "#8a6a1c"], model: true },
  cabbie3: {
    glass: "#1e1630",
    name: "BOOGIE CAB",
    zones: ["#c8ccdc", "#e0309a", "#3a1468"],
    model: true,
    signs: cabSign("BOOGIE CAB", "GET DOWN", "#ffd8f4", "#5a1090"),
  },
  apex2: { name: "KOI", zones: ["#f4f2ee", "#ff7a00", "#f4f2ee"] },
};

/** The skin a car wears under a livery (a key of SPECIALS): its first special, its others (`<car>2` ... `<car>4`), or null. */
export function skinOf(car: string, livery: string | null | undefined): string | null {
  const k = /^special[234]?$/.test(livery ?? "") ? car + livery!.slice(7) : "";
  return SPECIALS[k] ? k : null;
}

/** The specials that are in. */
const sheets = new Map<string, THREE.Texture>();
/** Pictures on glass (a sign's `art`). */
const arts = new Map<string, THREE.Texture>();
async function loadArt(name: string): Promise<THREE.Texture> {
  const t = await loadImage(`models/cars/special/${name}.webp`, { srgb: true, aniso: 8, flipY: true });
  arts.set(name, t);
  return t;
}
/** A skin's sheet (loaded once; the MOBILE preset has its own smaller file). */
export async function loadSpecial(id: string): Promise<THREE.Texture | null> {
  if (!SPECIALS[id]) return null;
  const [t] = await Promise.all([
    loadImage(`models/cars/special/${id}.webp`, { srgb: true, flipY: false, aniso: 8, later: true }),
    // (a skin whose model does not come goes without)
    SPECIALS[id].model ? loadProps(id).catch(() => null) : null,
    ...(SPECIALS[id].signs ?? []).map((s) => s.art && loadArt(s.art).catch(() => null)),
  ]);
  sheets.set(id, t);
  return t;
}
export const specialSheet = (id: string): THREE.Texture | null => sheets.get(id) ?? null;
/** Takes the sheets off the GPU (they go up again when something draws them). */
export function restSpecials(): void {
  for (const t of sheets.values()) t.dispose();
  restProps();
}

function signTexture(s: Sign): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  const k = 540;
  c.width = Math.round(s.size[0] * k);
  c.height = Math.round(s.size[1] * k);
  const paint = () => {
    const g = c.getContext("2d")!;
    const { width: w, height: h } = c;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, w, h);
    if (s.bg) {
      g.fillStyle = s.bg;
      g.fillRect(0, 0, w, h);
    }
    if (s.lit) {
      // two tubes behind the pane: brighter over them, darker to the frame, a thin printed border
      const glow = (x0: number, y0: number, x1: number, y1: number, stops: [number, number][]) => {
        const f = g.createLinearGradient(x0, y0, x1, y1);
        for (const [at, a] of stops) f.addColorStop(at, `rgba(70,34,6,${a})`);
        g.fillStyle = f;
        g.fillRect(0, 0, w, h);
      };
      glow(0, 0, 0, h, [
        [0, 0.5],
        [0.24, 0.04],
        [0.5, 0.14],
        [0.76, 0.04],
        [1, 0.5],
      ]);
      glow(0, 0, w, 0, [
        [0, 0.55],
        [0.09, 0],
        [0.91, 0],
        [1, 0.55],
      ]);
      g.strokeStyle = s.ink;
      g.lineWidth = h * 0.035;
      g.strokeRect(h * 0.08, h * 0.08, w - h * 0.16, h * 0.84);
    }
    const row = h / s.text.length;
    s.text.forEach((t, i) => {
      g.setTransform(1, 0, 0, 1, w / 2, row * (i + 0.5));
      g.rotate(s.tilt ?? 0);
      word(g, t, row * (s.bg ? 0.68 : 0.74), { fill: s.ink, max: w * 0.9 });
    });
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

/** What stands on the body unlit takes the body's own light (its uLocal, src/view/carPaint.ts). */
function litLikeBody(m: THREE.MeshLambertMaterial, body: Shared): THREE.MeshLambertMaterial {
  m.onBeforeCompile = (sh, gl) => {
    carMask(sh, gl);
    sh.uniforms.uLocal = body.uLocal;
    sh.uniforms.uBurn = body.uBurn;
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform vec3 uLocal;\nuniform float uBurn;")
      .replace(
        "#include <color_fragment>",
        "#include <color_fragment>\ndiffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.05, 0.045, 0.04), uBurn);",
      )
      .replace(
        "#include <lights_fragment_end>",
        "#include <lights_fragment_end>\nreflectedLight.indirectDiffuse += diffuseColor.rgb * uLocal * 0.8;",
      );
  };
  m.customProgramCacheKey = () => "special-prop";
  return m;
}

/** A special's extras on a body (null: it has none): its model with working lamps, its boards, its shining paint. */
export class SpecialLights {
  readonly root = new THREE.Group();
  /** How bright each beat is now (0 / 1 alternate, z steady). */
  readonly k = new THREE.Vector3(0, 0, 1);
  /** The chase: where it is (0..1), how bright. */
  readonly run = new THREE.Vector2(0, 1);
  private has = false;
  /** Turns what turns (a mirror ball). */
  private turn: ((dt: number) => void) | null = null;
  private phase = 0;
  private signs: THREE.MeshBasicMaterial[] = [];
  private colors: (THREE.Color | null)[] = [null, null];
  /** How much the sheet's strong colours shine now (the body material's uLivLit). */
  readonly trim: { value: number };
  private light = new THREE.Color();
  /** How lit the car's own lamps are, where the model's are switched with them (a display car's: softly). */
  private level = { head: 0.6, tail: 0.5 };

  /** The standard car's roof bar, or null. */
  static stock(car: string, body: Shared): SpecialLights | null {
    return STOCK[car]
      ? new SpecialLights(STOCK[car], { name: "", zones: ["", "", ""], model: true, dark: true }, body)
      : null;
  }
  /** `body`: the body material's uniforms. */
  static for(skin: string, body: Shared): SpecialLights | null {
    const s = SPECIALS[skin];
    return s && (s.model || s.signs || s.lit) ? new SpecialLights(skin, s, body) : null;
  }

  private constructor(
    private skin: string,
    private s: Special,
    private body: Shared,
  ) {
    this.trim = s.lit ? (body.uLivLit as { value: number }) : { value: 0 };
    this.attach();
    for (const g of s.signs ?? []) {
      const map = g.art ? new THREE.Texture() : signTexture(g);
      // (cut out, not blended: the battle keeps its car mask in the alpha, src/view/carMask.ts)
      const see = g.bg ? {} : { alphaTest: 0.4 };
      const lit = new THREE.MeshBasicMaterial({ map, ...see });
      const q = new THREE.Mesh(
        new THREE.PlaneGeometry(...g.size).rotateX(-(g.pitch ?? 0)),
        g.lit ? lit : litLikeBody(new THREE.MeshLambertMaterial({ map, ...see }), body),
      );
      if (g.back) q.rotation.y = Math.PI;
      q.position.set(...g.at);
      this.root.add(q);
      if (g.art) {
        const show = (t: THREE.Texture) => {
          const m = q.material as THREE.MeshLambertMaterial;
          m.map = t;
          m.needsUpdate = q.visible = true;
        };
        q.visible = false;
        const t = arts.get(g.art);
        if (t) show(t);
        else void loadArt(g.art).then(show, () => undefined);
      }
      if (g.lit) this.signs.push(lit);
      else lit.dispose();
    }
  }

  /** Puts the skin's model on, once it is in. */
  attach(): void {
    const m = this.s.model && !this.has ? propModel(this.skin) : null;
    if (!m) return;
    this.has = true;
    const p = propMeshes(m, this.body, this.k, this.run);
    this.root.add(...p.parts);
    this.turn = p.turn;
    this.colors = [0, 1].map((b) => {
      const l = m.rig.lamps.find((x) => x.beat === b);
      return l ? new THREE.Color(l.color) : null;
    });
  }

  /** The car's lamps now (src/view/carLamps.ts `level`). */
  follow(level: { head: number; tail: number }): void {
    this.level = level;
  }

  /** `rate`: double flashes a second on each side (0: the lamps are dark); `on`: the car is alive. */
  update(dt: number, rate: number, on = true): void {
    if (on) this.turn?.(dt);
    on &&= !this.s.dark;
    this.phase = (this.phase + dt * rate) % 1;
    const p = this.phase;
    this.run.set((this.run.x + dt * (0.45 + 0.35 * rate)) % 1, on ? GLOW.bulb : 0);
    // two quick blinks on one side, then two on the other
    const blink = (t: number) => (t < 0 || t > 0.5 ? 0 : t % 0.25 < 0.15 ? 1 : 0.08);
    const lit = on && rate > 0;
    const swing = Math.min(1, Math.max(0.06, 0.5 + 2.5 * Math.sin(p * Math.PI * 2)));
    if (this.s.swing) this.k.set(lit ? swing : 0, lit ? 1.06 - swing : 0, 1).multiplyScalar(on ? GLOW.bulb : 0);
    else this.k.set(lit ? blink(p) : 0, lit ? blink(p - 0.5) : 0, on ? GLOW.bulb : 0);
    if (SKIN_LIGHTS[this.skin]?.props) this.k.set(this.level.head, this.level.tail * 1.2, this.k.z);
    for (const m of this.signs) m.color.setScalar(on ? 1.25 : 0.1);
    // (a slow breath, quicker with the beacons' rate)
    this.trim.value = on ? GLOW.trim * (0.8 + 0.2 * Math.sin(p * Math.PI * 2)) : 0;
  }

  /** The light the lamps throw now (linear), or null. */
  cast(): THREE.Color | null {
    const [a, b] = this.colors;
    const x = a ? this.k.x : 0,
      y = b ? this.k.y : 0;
    if (x + y < 0.2) return null;
    this.light.setRGB(0, 0, 0);
    for (const [c, k] of [
      [a, x],
      [b, y],
    ] as const)
      if (c) ((this.light.r += c.r * k), (this.light.g += c.g * k), (this.light.b += c.b * k));
    return this.light;
  }
}
