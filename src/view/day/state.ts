// What the light is at an hour of an arena's day (docs/handoff/daynight.md): plain numbers from plan.ts's clock, the
// arena's theme (its designed look, which is the look at its own hour) and data/lights.json. Every consumer takes them
// from here: the light map's mix (layers.ts), the live key, the sky (sky.ts), fog, the grade, the lamps' lenses, what
// stands round the arena (relight.ts). No drawing, no state of its own: the same hour gives the same numbers anywhere.
import * as THREE from "three";
import type { ArenaDef } from "../../sim/arena.ts";
import lights from "../../../data/lights.json" with { type: "json" };
import { ownKeys, type KeyLight } from "../gfx/keys.ts";
import type { Theme } from "../themes.ts";
import { bounceAt, moonAt, onPath, pathOf, PLANS, sunAt, type V3 } from "./plan.ts";

/** How an arena's day differs from the common one (all of it optional; levels are on the finished picture). */
export interface DayLook {
  /** The sun's and the day sky's level (1), and the haze in the air (1). */
  sun?: number;
  sky?: number;
  haze?: number;
  /** The day's clouds: cover 0..1, high wisps 0..1; the night's. */
  cover?: number;
  cirrus?: number;
  /** The day's fog, as a share of the theme's. */
  fog?: number;
  saturation?: number;
  contrast?: number;
  /** The lamps that burn all day, brighter against the daylight outside (1). */
  inside?: number;
  /** A roof over it: how much of the day is in its own air (1). */
  open?: number;
  /** More light in the shade at night than the designed look has (a level on the picture; 0). */
  floor?: number;
  /** How much brighter by day what stands round it is than its night colours say (1.15). */
  round?: number;
  /** The low sun of the morning and of the evening: what its light is multiplied by. */
  am?: V3;
  pm?: V3;
  /** At a sunlit designed look: the share of the dusk's lamps that is on (1); how much the bounce of its key counts (1). */
  own?: { lamps?: number; bounce?: number };
  /** Hours in which the designed look goes over into the day's (NEAR). */
  near?: number;
  /** The moon stands still, here: for a hall that has windows on two sides only. */
  moonAt?: V3;
  /** City light on the night's horizon (0). */
  city?: number;
  /** Where the designed look is no night: what the night is. Theme colours as themes.ts has them. */
  night?: { top: string; horizon: string; glow: string; fog: string; sky: [string, number]; moon: [string, number] };
}

export const LOOKS: Record<string, DayLook> = {
  stadium: { cover: 0.42, cirrus: 0.5, floor: 0.14 },
  melee: { cover: 0.35, inside: 1.3, open: 0.22, fog: 0.17, floor: 0.18 },
  tundra: { floor: 0.03, sun: 0.62, sky: 0.62, cover: 0.3, cirrus: 0.5, haze: 0.6 },
  atomic: { cover: 0.45, haze: 1.6, city: 1.1, floor: 0.14 },
  downtown: {
    cover: 0.42,
    cirrus: 0.5,
    haze: 1.3,
    city: 1,
    floor: 0.26,
    night: {
      top: "#1a1e3a",
      horizon: "#4a4a74",
      glow: "#806a70",
      fog: "#1c1c34",
      sky: ["#6878b0", 3.2],
      moon: ["#a8bcf0", 1.25],
    },
  },
  plaza: {
    sun: 1.25,
    sky: 1.15,
    cover: 0.4,
    cirrus: 0.5,
    city: 0.8,
    inside: 1.3,
    floor: 0.75,
    night: {
      top: "#141c3c",
      horizon: "#3c4c78",
      glow: "#5a5868",
      fog: "#141e38",
      sky: ["#5a78a8", 3.2],
      moon: ["#a8c0f0", 1.2],
    },
  },
  roadkill: {
    sun: 1.35,
    sky: 1.15,
    cover: 0.34,
    cirrus: 0.6,
    haze: 1.8,
    city: 0.9,
    floor: 0.27,
    night: {
      top: "#14183a",
      horizon: "#4a4468",
      glow: "#a07858",
      fog: "#1e1c34",
      sky: ["#6a7ab4", 2.2],
      moon: ["#a8bcf0", 1.5],
    },
  },
  station: {
    sun: 1.45,
    sky: 5.5,
    // (cool gold in the morning by the east windows, deep gold in the evening by the west ones)
    am: [0.72, 0.57, 0.38],
    pm: [1.4, 1.06, 0.74],
    own: { lamps: 0.3, bounce: 1.0 },
    near: 1.6,
    moonAt: [-0.86, 0.4, 0.32],
    cover: 0.36,
    cirrus: 0.6,
    haze: 1.2,
    city: 0.8,
    open: 0.3,
    fog: 0.5,
    floor: 0.1,
    night: {
      top: "#141a38",
      horizon: "#3c4468",
      glow: "#6a5c60",
      fog: "#1c1c2c",
      sky: ["#6078b0", 1.2],
      moon: ["#7fa6ff", 2.4],
    },
  },
  hirise: { sun: 0.85, sky: 0.85, cover: 0.42, inside: 1.25, open: 0.7, round: 1.9, city: 1, floor: 0.26 },
};

/** Everything that follows the hour. Colours are linear. */
export class DayState {
  hour = 0;
  /** 1 in the depth of the night, 0 by day; 1 at the designed look. */
  night = 0;
  sig = 1;
  /** 0 where the light changes from the sun's side to the moon's, 1 a few degrees off it: what has a side is out there. */
  turn = 1;
  sun = new THREE.Vector3(0, 1, 0);
  moon = new THREE.Vector3(0, 1, 0);
  /** The sun's height (degrees). */
  height = 0;
  /** The live key: one light (the sun, the glow it leaves, the moon) or an arena's floodlights at their strength. */
  key = { dir: new THREE.Vector3(0, 1, 0), color: new THREE.Color(), size: 0.03 };
  floods = 0;
  /** The light map's mix: the sky's light; the bounce's colour and its four shares; the lamps of the day and of the dusk. */
  sky = new THREE.Color();
  bounce = new THREE.Color();
  shares = new THREE.Vector4();
  inside = 1;
  lamps = 1;
  /** The arena shader's readability floors, its fog, the haze over it; a low sun's light in the air. */
  fill = new THREE.Color();
  under = new THREE.Color();
  fog = new THREE.Color();
  fogDensity = 0;
  /** (the theme's own) */
  fogWas = 1;
  fogSun = new THREE.Color();
  haze = new THREE.Color();
  air = { color: new THREE.Color(), density: 0, max: 0.6, sun: new THREE.Color(), g: 0.4, dir: new THREE.Vector3() };
  /** The grade. */
  exposure = 1;
  dim = 1;
  toe = 0.5;
  skyLevel = 1;
  saturation = 1;
  contrast = 1;
  rest = 0.75;
  lift = new THREE.Color();
  gain = new THREE.Color();
  adapt: [number, number] = [0.3, 0.26];
  /** What shines, as shares of the designed look's: signs and windows, headlamps' light on the road. */
  signs = 1;
  head = 1;
  /** Rooms lit behind their windows, light in the air. */
  windows = 1;
  beams = 1;
  /** The whole light on something small that only knows one (a sprite of dust, a sign's paint). */
  lit = new THREE.Color(1, 1, 1);
  /** The sky itself. */
  dome = {
    /** Radiance of the scattered light for a sun of 1, the sun's disc and light on the clouds, the moon's. */
    day: 1,
    /** The level of twilight(). */
    dusk: 0,
    sunCol: new THREE.Color(),
    cloudSun: new THREE.Color(),
    cloudSky: new THREE.Color(),
    cloudDir: new THREE.Vector3(0, 1, 0),
    moonCol: new THREE.Color(),
    top: new THREE.Color(),
    horizon: new THREE.Color(),
    glow: new THREE.Color(),
    city: new THREE.Color(),
    ground: new THREE.Color(),
    stars: 0,
    aurora: 0,
    cover: 0.4,
    cirrus: 0.3,
    haze: 1,
  };
}

/** (either way round: 0 at a, 1 at b) */
const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const mix = (a: number, b: number, k: number): number => a + (b - a) * k;
/** (as themes.ts's colours are read on their way to the arena's shader and the sky: decoded twice) */
const deep = (c: string) => new THREE.Color(c).convertSRGBToLinear();
const lum = (c: THREE.Color) => 0.3 * c.r + 0.5 * c.g + 0.2 * c.b;

// ── the air ── (the same numbers in sky.ts's shader)
export const AIR = {
  R: 6360e3,
  ray: [5.8e-6, 13.5e-6, 33.1e-6] as V3,
  mie: 4e-6,
  ozone: [0.65e-6, 1.88e-6, 0.085e-6] as V3,
  hr: 8000,
  hm: 1200,
  /** Light scattered more than once, as a share of the zenith sun's. */
  many: 0.05,
};
/** Optical depth from height h to space, toward a direction `c` (cosine from the zenith), in metres of sea-level air
 * (Christian Schüler's fit of the Chapman function). */
function depth(h: number, c: number, H: number): number {
  const X = AIR.R / H,
    x = h / H,
    k = Math.sqrt(X + x);
  if (c >= 0) return (H * k * Math.exp(-x)) / (k * c + 1);
  const x0 = Math.sqrt(Math.max(0, 1 - c * c)) * (X + x);
  return H * (2 * Math.sqrt(x0) * Math.exp(Math.min(X - x0, 50)) - (k * Math.exp(-x)) / (1 - k * c));
}
/** The sun's colour through the air at height h. */
function through(h: number, c: number, haze: number): V3 {
  const r = depth(h, c, AIR.hr),
    m = depth(h, c, AIR.hm);
  return [0, 1, 2].map((i) =>
    Math.exp(-Math.min(80, (AIR.ray[i] + AIR.ozone[i] * 3) * r + AIR.mie * haze * 1.1 * m)),
  ) as V3;
}
/** The sky's radiance toward `d` for a sun of 1 toward `s`: one scattering along the ray, the rest as a glow. */
export function scatter(d: V3, s: V3, haze: number): V3 {
  const up = Math.max(d[1], 0.012);
  const far = -AIR.R * up + Math.sqrt((AIR.R * up) ** 2 + 2 * AIR.R * 60e3 + 60e3 ** 2);
  const mu = d[0] * s[0] + d[1] * s[1] + d[2] * s[2];
  const pr = 0.0597 * (1 + mu * mu),
    g = 0.76,
    pm = (0.1194 * (1 - g * g) * (1 + mu * mu)) / ((2 + g * g) * Math.pow(1 + g * g - 2 * g * mu, 1.5));
  const out: V3 = [0, 0, 0];
  const N = 14;
  let or = 0,
    om = 0,
    t0 = 0;
  for (let i = 0; i < N; i++) {
    const t1 = far * ((i + 1) / N) ** 2,
      ds = t1 - t0,
      t = (t0 + t1) / 2;
    t0 = t1;
    const h = Math.sqrt(AIR.R ** 2 + t * t + 2 * AIR.R * t * up) - AIR.R;
    const r = Math.exp(-h / AIR.hr) * ds,
      m = Math.exp(-h / AIR.hm) * ds;
    // (the sun's height there: a long way off the ground has curved away)
    const c = (s[1] * (AIR.R + up * t) + t * (mu - s[1] * up)) / (AIR.R + h);
    const T = through(h, c, haze);
    for (let k = 0; k < 3; k++) {
      const a = Math.exp(-((AIR.ray[k] + AIR.ozone[k]) * (or + r / 2) + AIR.mie * haze * 1.1 * (om + m / 2)));
      out[k] += a * T[k] * (AIR.ray[k] * r * (pr + AIR.many) + AIR.mie * haze * m * (pm + AIR.many));
    }
    or += r;
    om += m;
  }
  return out;
}

/** The sky while the sun is under the horizon, where one scattering says too little: embers under rose toward the sun,
 * the earth's blue shadow under a violet belt opposite, deep blue overhead (levels on the picture; sky.ts has it too). */
export const DUSK = {
  sun: [1.2, 0.5, 0.15] as V3,
  rose: [0.66, 0.36, 0.4] as V3,
  far: [0.2, 0.27, 0.44] as V3,
  belt: [0.36, 0.31, 0.5] as V3,
  top: [0.055, 0.11, 0.31] as V3,
};
const step3 = (a: number, b: number, x: number) => smooth(a, b, x);
export function twilight(d: V3, s: V3): V3 {
  const a = ((d[0] * s[0] + d[2] * s[2]) / Math.max(1e-4, Math.hypot(d[0], d[2]) * Math.hypot(s[0], s[2]))) * 0.5 + 0.5,
    a2 = a * a,
    y = d[1];
  return [0, 1, 2].map((i) => {
    const low = mix(DUSK.far[i], DUSK.sun[i], a2 * a2),
      band = mix(DUSK.belt[i], DUSK.rose[i], a2);
    const c = mix(low, band, smooth(0, 0.1 + 0.1 * a, y));
    return mix(c, DUSK.top[i], smooth(0.08, 0.5 + 0.15 * a, y));
  }) as V3;
}

/** The scattered sky's level on the finished picture, for a sun of 1. */
const SKY = 14;

interface Base {
  arena: string;
  th: Theme;
  look: DayLook;
  /** The bake's units for a level of 1 on the finished picture. */
  unit: number;
  exp: number;
  keys: KeyLight[];
  key: THREE.Color;
  keyDir: THREE.Vector3;
  keySize: number;
  sky: THREE.Color;
  bounces: { deg: number }[];
  /** The bounce at the designed look: one of the four. */
  own: number;
  /** The sun's height at which it and the moon take turns, in the morning and in the evening. */
  low: [number, number];
}
/** The sun's height (degrees) with nothing left of its glow. */
const LOW = -6;
/** Hours to either side of a sunlit designed look in which some of it is left. */
const NEAR = 1.15;
const bases = new Map<string, Base>();
function baseOf(def: ArenaDef, th: Theme): Base {
  let b = bases.get(def.name);
  if (b) return b;
  const L = (lights as unknown as Record<string, { sky: [string, number]; exposure?: number }>)[def.name];
  const keys = ownKeys(def);
  const P = PLANS[def.name];
  const exp = L.exposure ?? 1;
  b = {
    arena: def.name,
    th,
    look: LOOKS[def.name] ?? {},
    unit: 1 / (th.exposure * exp * 2 ** -(th.dim ?? 0)),
    exp,
    keys,
    key: keys[0]?.dir ? keys[0].color.clone() : new THREE.Color(0, 0, 0),
    keyDir: new THREE.Vector3(...P.key).normalize(),
    keySize: keys[0]?.dir ? keys[0].size : 0.03,
    sky: new THREE.Color(L.sky[0]).multiplyScalar(L.sky[1]),
    bounces: bounceAt(def.name),
    own: P.own < 12 ? 0 : 3,
    low: [LOW, LOW],
  };
  // (where the designed look is one of a low sun, the moon waits until the last of it is gone)
  if (P.by === "sun") {
    const last = onPath(
      pathOf(def.name),
      sunAt(P.own + (P.own < 12 ? -(LOOKS[def.name]?.near ?? NEAR) : (LOOKS[def.name]?.near ?? NEAR))),
    );
    b.low[P.own < 12 ? 0 : 1] = Math.min(LOW, (Math.asin(last[1]) * 180) / Math.PI);
  }
  bases.set(def.name, b);
  return b;
}

const tmp = new THREE.Color(),
  tmp2 = new THREE.Color();
/** Keeps a light at least `least` degrees over the horizon, on its own bearing. */
function lifted(v: THREE.Vector3, least: number, out: THREE.Vector3): THREE.Vector3 {
  const e = Math.asin(Math.min(1, Math.max(-1, v.y))),
    lo = (least * Math.PI) / 180;
  // (eases into the limit instead of stopping at it)
  const to = e > lo * 2 ? e : lo + Math.max(0, (e + lo) / 3) ** 2 / lo;
  const flat = Math.hypot(v.x, v.z) || 1,
    c = Math.cos(Math.min(e > lo * 2 ? e : Math.max(to, lo), Math.PI / 2));
  return out.set((v.x / flat) * c, Math.sin(Math.max(to, lo)), (v.z / flat) * c);
}

/** The bake's units to those of what is not baked (the arena's own exposure of its map). */
export const envScale = (def: ArenaDef, th: Theme): number => baseOf(def, th).exp;

/** The day's light on what stands round the arena, over that on the arena. */
export const roundScale = (def: ArenaDef): number => LOOKS[def.name]?.round ?? 1.15;

/** The state at `hour` into `S`. */
export function stateAt(def: ArenaDef, th: Theme, hour: number, S: DayState): DayState {
  const B = baseOf(def, th),
    P = PLANS[def.name],
    K = B.look;
  const path = pathOf(def.name);
  S.hour = hour;
  S.sun.set(...onPath(path, sunAt(hour)));
  S.moon.set(...(K.moonAt ?? onPath(path, moonAt(hour))));
  if (K.moonAt) S.moon.normalize();
  const el = (S.height = (Math.asin(S.sun.y) * 180) / Math.PI);
  const am = hour < 12;
  const nightly = P.by === "moon" || P.by === "lamps";
  // how much of it is the designed look: all night long where that is a night, else round its own hour
  let away = Math.abs(hour - P.own);
  away = Math.min(away, 24 - away);
  const sig = (S.sig = nightly ? smooth(-3, -13, el) : 1 - smooth(0.1, K.near ?? NEAR, away));
  const day = smooth(-5, 11, el),
    night = (S.night = 1 - smooth(-12, 1, el));
  // (the grade opens up toward the day: its levels are set by the light instead)
  const e0 = th.exposure * 2 ** -(th.dim ?? 0);
  S.dim = mix(mix(th.dim ?? 0, 0.55, day), th.dim ?? 0, sig);
  S.exposure = e0 * 2 ** S.dim;
  S.toe = mix(th.toe ?? 0.55, 0.3, day * (1 - sig));
  const U = B.unit,
    Us = 1 / e0;

  // ── the key ──
  const haze = K.haze ?? 1;
  const s: V3 = [S.sun.x, S.sun.y, S.sun.z];
  const T = through(50, Math.max(S.sun.y, -0.02), haze);
  const top = Math.max(...T, 1e-6);
  const warm = tmp.setRGB(T[0] / top, T[1] / top, T[2] / top).lerp(tmp2.setRGB(1, 0.93, 0.82), 0.25);
  const k = S.key;
  const low = B.low[am ? 0 : 1];
  S.turn = smooth(0, 2.5, Math.abs(el - low));
  // (floodlights and sun take turns: one goes out as the other comes, and the sky has it for a moment)
  S.floods = P.by === "lamps" ? smooth(-0.5, -3.6, el) : 0;
  if (el > low) {
    // the sun; before it is up and after it has set the bright sky over the place it is at
    const up = smooth(P.by === "lamps" ? -0.5 : -1.5, 3, el);
    const glow = P.by === "lamps" ? 0 : smooth(LOW, -1, el) * (1 - up);
    const level = (K.sun ?? 1) * (up * mix(2.0, 3.3, smooth(2, 28, el)) + glow * 0.5);
    k.color.copy(warm).multiplyScalar(level * U);
    const lean = am ? K.am : K.pm;
    if (lean) {
      const q = 1 - smooth(26, 48, el);
      k.color.setRGB(k.color.r * mix(1, lean[0], q), k.color.g * mix(1, lean[1], q), k.color.b * mix(1, lean[2], q));
    }
    lifted(S.sun, mix(14, 7, up), k.dir);
    k.size = mix(0.12, 0.026, up);
  } else {
    // the moon
    const m = K.night?.moon;
    const mel = -el;
    if (m) k.color.set(m[0]).multiplyScalar(m[1] * U);
    else k.color.copy(B.key);
    k.color.multiplyScalar(P.by === "lamps" ? 0 : smooth(-low, 9 - low, mel));
    lifted(S.moon, 11, k.dir);
    k.size = B.keySize < 0.05 ? B.keySize : 0.03;
  }
  if (!nightly) {
    k.color.lerp(B.key, sig);
    k.dir.lerp(B.keyDir, sig).normalize();
    k.size = mix(k.size, B.keySize, sig);
  }
  S.bounce.copy(k.color);
  if (K.own?.bounce) S.bounce.multiplyScalar(mix(1, K.own.bounce, sig));
  // which of the four baked places the bounce comes from
  const deg = el > low ? sunAt(hour) : K.moonAt ? 0 : moonAt(hour);
  const D = B.bounces.map((b) => b.deg);
  const sh = [0, 0, 0, 0];
  if (deg <= D[0]) sh[0] = 1;
  else if (deg >= D[3]) sh[3] = 1;
  else {
    let i = 0;
    while (deg > D[i + 1]) i++;
    sh[i + 1] = (deg - D[i]) / (D[i + 1] - D[i]);
    sh[i] = 1 - sh[i + 1];
  }
  if (P.by === "sun") for (let i = 0; i < 4; i++) sh[i] = mix(sh[i], i === B.own ? 1 : 0, sig);
  S.shares.fromArray(sh);

  // ── the sky ──
  const dusk = smooth(5, -2, el),
    late = mix(1.05, 0.5, smooth(1, -5, el)) * smooth(-13, -4, el),
    eye = SKY * (1 - dusk);
  const look = (d: V3): THREE.Color => {
    const c = scatter(d, s, haze);
    const t = twilight(d, s);
    return new THREE.Color(...(c.map((x, i) => x * eye + t[i] * late * dusk) as V3));
  };
  const flat = Math.hypot(s[0], s[2]) || 1;
  const hx = s[0] / flat,
    hz = s[2] / flat;
  const zen = look([0, 1, 0]),
    to = look([hx * 0.98, 0.2, hz * 0.98]),
    fro = look([-hx * 0.98, 0.2, -hz * 0.98]),
    side = look([hz * 0.98, 0.17, -hx * 0.98]);
  const amb = zen
    .clone()
    .multiplyScalar(0.4)
    .add(tmp2.copy(to).multiplyScalar(0.18))
    .add(tmp2.copy(fro).multiplyScalar(0.18))
    .add(tmp2.copy(side).multiplyScalar(0.24));
  // (the light of a blue sky on the ground, a little greyer than the sky: clouds)
  const grey = lum(amb);
  amb.lerp(tmp2.setRGB(grey, grey, grey), 0.5);
  const skyDay = amb.multiplyScalar(1.28 * (K.sky ?? 1) * U);
  const skyNight = K.night ? tmp2.set(K.night.sky[0]).multiplyScalar(K.night.sky[1]) : tmp2.copy(B.sky);
  // (between them the light never drops under the darker of the two)
  S.sky
    .copy(skyNight)
    .multiplyScalar(mix(1, 0.25, day))
    .add(skyDay);
  S.sky.lerp(B.sky, sig);

  // ── lamps ── (on in the last of the light, off once the sun is up; the lenses one by one, by this same number)
  S.lamps = P.by === "lamps" ? S.floods : am ? 1 - smooth(-0.5, 4.5, el) : 1 - smooth(-1, 5, el);
  if (!nightly) S.lamps = mix(S.lamps, K.own?.lamps ?? 1, sig);
  S.inside = mix(K.inside ?? 1, 1, Math.max(night, sig));
  S.signs = mix(1, 0.55, day * (1 - sig));
  S.windows = mix(am ? smooth(9, -8, el) : smooth(12, -7, el), 1, sig) * 0.88 + 0.12;
  S.beams = mix(1, 0.1, Math.max(day, 1 - S.lamps) * (1 - sig));
  S.head = mix(1, 0.12, day * (1 - sig * 0.8));

  // ── floors under the shade ──
  const f = th.fill;
  S.fill.copy(deep(th.fillColor)).multiplyScalar(f);
  const lift = 0.09 * day * (1 - sig) * U * B.exp;
  S.fill.add(tmp2.copy(skyDay).multiplyScalar(lift / Math.max(lum(skyDay), 1e-4)));
  // (a little more while neither the sun nor the moon is there: a match may open then)
  const gap = 0.1 * (1 - smooth(1, 9, Math.abs(el - low)));
  S.fill.add(tmp2.set("#8ea4d8").multiplyScalar((gap / lum(tmp2)) * Us));
  if (K.floor) S.fill.add(tmp2.set("#8ea4d8").multiplyScalar((K.floor / lum(tmp2)) * (1 - day) * Us));
  const uc = deep(th.fillColor);
  uc.multiplyScalar(1 / lum(uc)).lerp(tmp2.setRGB(1, 1, 1), 0.5);
  S.under.copy(uc).multiplyScalar(mix(th.bounce ?? 0.2, Math.max(th.bounce ?? 0.2, 0.32 * U * B.exp), day * (1 - sig)));

  // ── fog and air ──
  const N = K.night;
  const horizon = to
    .clone()
    .lerp(fro, 0.5)
    .lerp(side, 0.4)
    .multiplyScalar((K.sky ?? 1) * Us);
  const pale = lum(horizon);
  horizon.lerp(tmp2.setRGB(pale, pale, pale), 0.42);
  const fogDay = horizon.clone().multiplyScalar(0.62 * (K.open ?? 1));
  // (thicker while the sun is low)
  const thin = mix(K.fog ?? 0.24, 0.3, 1 - smooth(4, 18, el));
  // (the arena's fog is a deep colour as its shader reads it, a plain one in the grade's haze)
  S.fog
    .copy(deep(N?.fog ?? th.fog))
    .multiplyScalar(1 - day * 0.8)
    .add(tmp2.copy(fogDay));
  S.fog.lerp(deep(th.fog), sig);
  S.fogWas = th.fogDensity;
  S.fogDensity = th.fogDensity * mix(mix(1, thin, day), 1, sig);
  S.haze.copy(deep(N?.horizon ?? th.skyHorizon)).add(tmp2.copy(deep(N?.glow ?? th.glow)).multiplyScalar(0.5));
  S.haze.multiplyScalar(1 - day * 0.8).add(tmp2.copy(horizon).multiplyScalar(0.8));
  S.haze.lerp(tmp2.copy(deep(th.skyHorizon)).add(deep(th.glow).multiplyScalar(0.5)), sig);
  const red = smooth(-3, 2, el) * (1 - smooth(10, 26, el));
  S.fogSun.copy(warm.setRGB(T[0] / top, T[1] / top, T[2] / top)).multiplyScalar(0.2 * red * Us);
  S.fogSun.multiplyScalar(1 - sig).multiplyScalar(S.turn);
  const A = th.air;
  if (A) {
    S.air.color.set(A.color);
    if (N) S.air.color.lerp(tmp2.set(N.fog), night * (1 - sig));
    S.air.color.multiplyScalar(1 - 0.85 * day * (1 - sig)).add(tmp2.copy(fogDay).multiplyScalar(1 - sig));
    S.air.density = A.density * mix(mix(1, thin, day), 1, sig);
    S.air.max = A.max ?? 0.85;
    S.air.g = mix(0.6, A.sun?.g ?? 0.4, sig);
    S.air.sun.copy(S.fogSun).multiplyScalar(1.2);
    S.air.sun.add(tmp2.set("#38445c").multiplyScalar(night));
    S.air.sun.lerp(tmp2.set(A.sun?.color ?? "#000000"), sig).multiplyScalar(S.turn);
    S.air.dir.copy(k.dir);
    if (A.sun && el <= low && P.by === "lamps") S.air.dir.set(...A.sun.dir).normalize();
  }

  // ── the grade ──
  const g = day * (1 - sig);
  S.skyLevel = mix(th.skyLevel ?? 1, 1, 1 - sig);
  S.saturation = mix(th.saturation, K.saturation ?? Math.max(0.96, th.saturation), g);
  S.contrast = mix(th.contrast, K.contrast ?? 1.13, g);
  S.rest = mix(th.rest ?? 0.75, 0.92, g);
  S.lift.set(th.lift).lerp(tmp2.set("#1a2430"), g);
  S.gain.copy(deep(th.gain)).lerp(tmp2.setRGB(1, 1, 1), g);
  const [ref, follow] = th.adapt ?? [0.3, 0.18];
  // (what the eye is set for: the open floor of the hour)
  const open = (c: THREE.Color, kk: number) => (lum(S.sky) * 0.8 + lum(c) * kk * 0.5) * B.exp * 0.5;
  S.adapt[0] = Math.max(ref, mix(ref, Math.max(ref, open(k.color, Math.max(k.dir.y, 0.2))), 1 - sig));
  S.adapt[1] = mix(follow, 0.34, g);

  // ── the surroundings ── (relight.ts has the rest of it)
  S.lit
    .copy(S.sky)
    .add(tmp2.copy(k.color).multiplyScalar(0.5))
    .multiplyScalar(1 / Math.max(1e-3, lum(B.sky) + 0.5 * lum(B.key) + (P.by === "lamps" ? 0.35 : 0)));

  // ── the dome ──
  const O = S.dome;
  O.day = eye * Us;
  O.dusk = late * dusk * Us;
  O.haze = haze;
  O.top.copy(deep(N?.top ?? th.skyTop));
  O.horizon.copy(deep(N?.horizon ?? th.skyHorizon));
  O.glow.copy(deep(N?.glow ?? th.glow));
  const dark = 1 - smooth(-9, 0, el);
  O.top.multiplyScalar(dark);
  O.horizon.multiplyScalar(dark);
  O.glow.multiplyScalar(dark);
  O.city.set("#d8a070").multiplyScalar(0.05 * (K.city ?? 0) * dark * Us);
  O.sunCol.setRGB(T[0], T[1], T[2]).multiplyScalar(26 * Us);
  O.moonCol.set(th.sky?.moon?.color ?? "#e0e6f6").multiplyScalar(mix(0.35, 1.6, 1 - day) * mix(1, 1, sig));
  if (el > low) {
    // (up there the sun still shines when it has set down here)
    const H = through(2500, S.sun.y + 0.035, haze);
    O.cloudSun.setRGB(H[0], H[1], H[2]).multiplyScalar(2.1 * Us * smooth(LOW, -2, el));
    lifted(S.sun, 3, O.cloudDir);
  } else {
    O.cloudSun.set("#aebcdc").multiplyScalar(0.075 * Us * smooth(-low, 6 - low, -el));
    lifted(S.moon, 6, O.cloudDir);
  }
  O.cloudSky
    .copy(zen)
    .multiplyScalar(0.55)
    .add(tmp2.copy(side).multiplyScalar(0.45))
    .multiplyScalar(1.75 * Us);
  const cg = lum(O.cloudSky);
  O.cloudSky.lerp(tmp2.setRGB(cg, cg, cg), 0.5);
  O.cloudSky.add(tmp2.copy(O.horizon).multiplyScalar(0.55)).add(tmp2.copy(O.city).multiplyScalar(0.8));
  // (round its hour the designed sky has its own clouds)
  const cl = th.sky?.clouds;
  if (cl && sig > 0) {
    const k = th.sky?.dusk;
    if (k) {
      // (a dusk's clouds are of the sky's own colours: rose where the last sun gets to them)
      O.cloudSky.lerp(deep(k.mid).lerp(deep(k.top), 0.3).multiplyScalar(0.95), sig);
      O.cloudSun.lerp(deep(k.rose).multiplyScalar(0.42), sig);
    } else {
      O.cloudSky.lerp(deep(cl.dark).multiplyScalar(1.6), sig * 0.85);
      O.cloudSun.lerp(deep(cl.lit).multiplyScalar(1.7), sig * 0.85);
    }
  }
  O.cloudSun.multiplyScalar(S.turn);
  O.stars = Math.max(th.stars, 0.5) * (1 - smooth(-14, -4, el));
  O.aurora = (th.sky?.aurora ?? 0) * (1 - smooth(-14, -7, el));
  const c0 = th.sky?.clouds?.cover ?? 0.35;
  O.cover = mix(K.cover ?? 0.4, c0 * 0.82, sig);
  O.cirrus = mix(K.cirrus ?? 0.35, th.sky?.dusk?.cirrus ?? 0.25, sig);
  O.ground.copy(S.fog).multiplyScalar(0.7);
  return S;
}

/** The key lights of the hour, as the live shadows take them. */
export function keysAt(def: ArenaDef, S: DayState): KeyLight[] {
  if (S.floods > 0) return ownKeys(def).map((k) => ({ ...k, color: k.color.clone().multiplyScalar(S.floods) }));
  return [{ dir: S.key.dir, pos: null, color: S.key.color, size: S.key.size, cones: [] }];
}
