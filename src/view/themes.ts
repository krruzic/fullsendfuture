// Arena themes (docs/style.md): each arena's palette, sky, fog, grade and the small lights that aren't baked, taken
// from its ROM still (ref/rom/). Dark, moody, coloured light: the baked lightmap (data/lights.json, pnpm bake) does
// the arena's lighting; the key / fill here only light cars and props, the grade pulls each arena toward its still.
import type { Probe } from "./probes.ts";

export interface Theme {
  /** Flat colours before the textures load (or for untextured faces). */
  floor: string;
  wall: string;
  deck: string;
  metal: string;
  brick: string;
  stripeB: string;
  ice: string;
  /** Main accent (glossy reflections, skyline signs). */
  neonA: string;
  skyTop: string;
  skyHorizon: string;
  /** Glow low on the horizon (city light, smog). */
  glow: string;
  /** Stars in the sky (0 = an indoor / overcast black). */
  stars: number;
  /** Skyline towers outside the walls (the generic ring; arenas with surroundings, src/view/surround.ts, skip it). */
  skyline: boolean;
  /** Height of the backdrop's dark ground plane (default -25: under every pit). */
  groundY?: number;
  /** Sky details (src/view/backdrop.ts makeSky): moon / sun, clouds, aurora. */
  sky?: SkyStyle;
  fog: string;
  /** Exponential fog density (per m) after the first few metres: one for the arena and all that stands round it (two of
   * them draw a line along the top of the arena's wall: a lid of fog with clear air over it). */
  fogDensity: number;
  /** Key and fill for cars / props (the arena itself is baked). */
  sun: string;
  sunIntensity: number;
  hemiSky: string;
  hemiGround: string;
  hemi: number;
  windows: string;
  /** Readability floor on top of the bake: a soft hemispheric fill (linear irradiance) in this colour. */
  fill: number;
  fillColor: string;
  /** Light in the deepest baked shade only (baked level, 0.2): nothing you can drive on is a black hole. */
  bounce?: number;
  /** Flat ambient when there is no bake. */
  ambient: number;
  /** Grime strength (wall feet, streaks, worn edges). */
  grime: number;
  headlights: string;
  headlightPower: number;
  /** A level that is dark at any hour, under this height (m; it ends over the last metre): what is left there of the readability
   * floor (`fill`; `flat` on the presets whose headlights have no shadows to feel one's way by), and how many times
   * the headlights' night strength they have there. */
  under?: { y: number; fill: number; flat: number; head: number };
  /** Rim light on cars (reads against the dark), and the least light a car gets. */
  rim: string;
  rimPower: number;
  carFloor: number;
  /** Grade: exposure into the filmic curve, saturation, contrast, shadow tint (lift) and highlight tint (gain). */
  exposure: number;
  /** How dark the place is: stops everything that is only lit comes down by in the grade, after the exposure (lamps,
   * signs and fire keep theirs); `toe`: the share of it the deepest shade takes (0.55). */
  dim?: number;
  toe?: number;
  /** The sky's own level on top of that (1). */
  skyLevel?: number;
  saturation: number;
  contrast: number;
  lift: string;
  gain: string;
  /** The arena shader's surface response: reflections, the baked light's highlights, normal-map relief under it, and
   * how far above white the emissive faces sit (1, 1, 0.85, 2). */
  reflect?: number;
  keySpec?: number;
  relief?: number;
  emit?: number;
  /** Reflection probes (src/view/probes.ts), first match wins; default one over the middle of the arena. */
  probes?: Probe[];
  /** The air (the grade pass, from the depth): colour, density per m at height y0, scale height h (m), the light in it
   * toward `sun` (dir, colour, g = how tight round it), and the most it may hide (0..1). */
  air?: {
    color: string;
    density: number;
    y0: number;
    h: number;
    max?: number;
    sun?: { dir: [number, number, number]; color: string; g: number };
  };
  /** Eye adaptation per view: the baked level the exposure is set for, and how far it follows (0 none). */
  adapt?: [number, number];
  /** The one or two hues that carry the arena's colour; every other one keeps `rest` (0.75) of its saturation in the
   * grade. Cars are left out of it. */
  accents?: string[];
  rest?: number;
  /** Bloom strength and the width of its glow (0..1; src/view/glow.ts BLOOM). */
  bloom?: [number, number];
  /** Strength of the pickup beams (default 1): under a dark sky they outshine the arena's own lighting. */
  beams?: number;
  /** Mood extras in the arena shader, off unless set. Ice (Mat.Ice) glowing from within: colour, strength. */
  iceGlow?: { color: string; power: number };
  /** The key light's glitter on gloss, snow and ice: toward the light, its colour and strength; `lit` = the baked
   * light level (linear) under which a spot counts as in the key's shadow. */
  glint?: { dir: [number, number, number]; color: string; power: number; lit: number };
  /** Lamp lenses (Mat.Glow) take their prim's tint (amber / white / red fittings in one arena). */
  lensTint?: boolean;
  /** A far flickering light with no shadow (Road Kill's refinery flares): toward it, colour, strength; `shade` = the
   * baked level (linear) under which a spot is too deep in shade to see it. */
  flare?: { dir: [number, number, number]; color: string; power: number; shade: number };
  /** Atomic's mood extras in the arena shader (opt-in; src/view/arenaView.ts): the baked light inside r0 breathes
   * (fading out to r1) by +-amp at rate rad/s. */
  corePulse?: { r0: number; r1: number; amp: number; rate: number };
  /** Rotating warning beacons: n on a ring (radius r, height y, first at off degrees from +z), two opposite beams
   * each turning at rate rad/s, colour x power, reach in m (at most half the gap between two beacons). */
  beacons?: { r: number; y: number; n: number; off: number; rate: number; color: string; power: number; reach: number };
  /** Where the key for cars / props comes from (toward the light; default the old fixed moon over the shoulder). */
  sunDir?: [number, number, number];
  /** Show lighting (Stadium): soft coloured spill from named sources, each walking through `colors` (see showColor). */
  show?: ShowLights;
  /** Under warm light a strongly tinted surface gives up this much of its hue (0..1), so an orange lamp on teal
   * steel reads orange, not olive (Melee's work lights). */
  warmNeutral?: number;
}

/** Coloured light whose colour changes slowly: sources at `pos` (world), each `phase` of the way round the palette;
 * `power` is the irradiance (linear) a surface facing a source gets at `ref` metres from it. */
export interface ShowLights {
  pos: [number, number, number][];
  phase: number[];
  colors: string[];
  /** Seconds a colour holds before the next one (a third of it spent cross-fading). */
  hold: number;
  power: number;
  ref: number;
}

function linear(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  const f = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  return [f(((n >> 16) & 255) / 255), f(((n >> 8) & 255) / 255), f((n & 255) / 255)];
}

/** Source i's colour (linear rgb) at world time t: the palette in order, held, then cross-faded to the next. */
export function showColor(
  sh: ShowLights,
  i: number,
  t: number,
  out: [number, number, number],
): [number, number, number] {
  const n = sh.colors.length;
  const u = (((t / sh.hold + sh.phase[i] * n) % n) + n) % n;
  const k = Math.floor(u);
  const f = Math.min(1, Math.max(0, (u - k - 2 / 3) * 3));
  const e = f * f * (3 - 2 * f);
  const a = linear(sh.colors[k]),
    b = linear(sh.colors[(k + 1) % n]);
  for (let c = 0; c < 3; c++) out[c] = a[c] + (b[c] - a[c]) * e;
  return out;
}

export interface SkyStyle {
  /** A moon disc toward dir (the baked moon's azimuth), its size (rad) and colour, a halo. */
  moon?: { dir: [number, number, number]; size: number; color: string; halo: number };
  /** A sun at / under the horizon toward dir: a warm glow band round it. */
  sun?: { dir: [number, number, number]; color: string; glow: number };
  /** Cloud cover 0..1, the clouds' shadow and lit (underside / rim) colours, drift speed. */
  clouds?: { cover: number; dark: string; lit: string; speed?: number };
  /** Lit haze over the place (a floodlit bowl): this colour added low in the sky, falling off with height (`fall`:
   * e-folds per unit of the view direction's y). */
  haze?: { color: string; fall: number };
  /** Aurora curtains (strength), and the bearing their arc lies toward (rad from +z toward +x). */
  aurora?: number;
  auroraAz?: number;
  /** A dusk sky (needs `sun`): the horizon runs from `glow` under `rose` on the sun's side round to `far` under
   * `belt` (the earth's shadow and the pink band over it) opposite, up through `mid` to `top` overhead;
   * the clouds' undersides take the `city` light toward the horizon, high wisps (`cirrus` 0..1) catch the last sun;
   * stars only show where the sky has gone dark. */
  dusk?: {
    top: string;
    mid: string;
    glow: string;
    rose: string;
    far: string;
    belt: string;
    city: string;
    cirrus?: number;
  };
}

const base: Theme = {
  floor: "#2a2c30",
  wall: "#5a5e66",
  deck: "#3a3e48",
  metal: "#4c525c",
  brick: "#6a5040",
  stripeB: "#1a1d24",
  ice: "#9ab0c0",
  neonA: "#28e0ff",
  skyTop: "#02030a",
  skyHorizon: "#0c1224",
  glow: "#3a2a40",
  stars: 1,
  skyline: true,
  fog: "#07090f",
  fogDensity: 0.0045,
  sun: "#c8d0e8",
  sunIntensity: 0.55,
  hemiSky: "#8090b0",
  hemiGround: "#202020",
  hemi: 0.35,
  windows: "#ffd890",
  ambient: 0.35,
  fill: 0.12,
  fillColor: "#a0a8c0",
  grime: 0.8,
  headlights: "#fff1d8",
  headlightPower: 24,
  rim: "#9ab8ff",
  rimPower: 0.5,
  carFloor: 0.24,
  exposure: 1.25,
  saturation: 0.95,
  contrast: 1.04,
  lift: "#203040",
  gain: "#ffffff",
};

export const THEMES: Record<string, Theme> = {
  test: base,
  // Battle 1: dark asphalt, olive-yellow walls, the orange strip at every wall foot, grandstands, night sky
  stadium: {
    ...base,
    accents: ["#ff8a2a", "#4a86ff"],
    rest: 0.72,
    dim: 1.3,
    toe: 0.45,
    headlightPower: 48,
    // a night event under floodlights: a hard cool-white key from the two north towers (the bake), warm sodium
    // shade, slow coloured spill off the two video screens, lit haze in the bowl under a dark sky
    exposure: 1.0,
    contrast: 1.12,
    saturation: 1.02,
    fill: 0.16,
    fillColor: "#b89878",
    adapt: [0.34, 0.26],
    neonA: "#ff9a3a",
    skyTop: "#02030a",
    skyHorizon: "#0b0f1c",
    glow: "#3a2a20",
    stars: 0.3,
    // the bowl's own light in the air over the rim, thin broken cloud catching it, the moon over the north-west
    // stand; nothing shows over the rim but the sky (the speckle skyline is off: only its tips peeked over)
    sky: {
      moon: { dir: [-0.5, 0.58, -0.64], size: 0.03, color: "#dfe4f4", halo: 0.5 },
      clouds: { cover: 0.55, dark: "#080a14", lit: "#2c3142", speed: 0.6 },
      haze: { color: "#465270", fall: 4.5 },
    },
    skyline: false,
    // (the pickup pillars were the strongest colour in frame against the night sky, over the screens' show light)
    beams: 0.5,
    fog: "#121826",
    fogDensity: 0.0034,
    sun: "#dfe8ff",
    sunIntensity: 0.8,
    sunDir: [0.12, 0.55, 0.83],
    hemiGround: "#3a2a1c",
    rim: "#cfe0ff",
    gain: "#f6f8ff",
    lift: "#101830",
    show: {
      pos: [
        [0, 62, 150],
        [0, 62, -150],
      ],
      phase: [0, 0.25],
      colors: ["#ff3a8a", "#2a9cff", "#ff7a1a", "#7a4aff"],
      hold: 14,
      power: 0.55,
      ref: 160,
    },
    air: {
      color: "#1a2230",
      density: 0.00136,
      y0: 0,
      h: 45,
      max: 0.59,
      sun: { dir: [0.12, 0.45, 0.83], color: "#2c3a50", g: 0.35 },
    },
    probes: [{ p: [0, 8, 30], box: [-112, 0, -112, 112, 60, 112] }],
  },
  // Battle 2: an aircraft hangar on the night shift: every other high-bay is off, so the teal floor is pools of
  // white light with steel-blue shade between; sodium work light under the mezzanines, the moon through the
  // skylights, the apron's floods through the open doors (data/lights.json melee, tools/meleelights.py)
  melee: {
    ...base,
    accents: ["#28b8c8", "#ffb040"],
    rest: 0.7,
    dim: 1.4,
    toe: 0.5,
    headlightPower: 30,
    adapt: [0.22, 0.26],
    fill: 0.1,
    fillColor: "#8494b4",
    exposure: 0.95,
    neonA: "#40d0ff",
    skyTop: "#020406",
    skyHorizon: "#061014",
    glow: "#0c2028",
    stars: 0.8,
    sky: {
      moon: { dir: [-0.5, 0.55, 0.88], size: 0.03, color: "#d8e8f0", halo: 0.4 },
      clouds: { cover: 0.3, dark: "#04080a", lit: "#1a2a30", speed: 0.5 },
    },
    skyline: false,
    fog: "#08121e",
    fogDensity: 0.0026,
    sun: "#d0e0f0",
    hemiSky: "#6088b0",
    rim: "#80d0ff",
    contrast: 1.08,
    saturation: 0.88,
    gain: "#f6f8ff",
    lift: "#06204a",
    warmNeutral: 0.92,
    air: { color: "#1c2834", density: 0.00187, y0: 0, h: 32, max: 0.51 },
    probes: [{ p: [-20, 4, 20], box: [-105, -2, -75, 105, 25, 75] }],
  },
  // Battle 3: a covered ice hall: pale grey-blue floor, white lattice skylights, dark panel blocks with cyan windows
  tundra: {
    ...base,
    // (its streaks down the walls made a plaid of the lodge's timber)
    grime: 0.3,
    accents: ["#3a78ff", "#ff9a40"],
    rest: 0.72,
    dim: 1.6,
    toe: 0.5,
    headlightPower: 17,
    adapt: [0.3, 0.26],
    // polar night (docs/handoff/mood-tundra.md): a low moon in the west-north-west is the key (long shadows down the arena, a
    // glitter path along the river), the aurora in the north fills the shade green, sodium lamps make warm islands
    fill: 0.08,
    fillColor: "#84a4d0",
    exposure: 0.9,
    contrast: 1.14,
    neonA: "#a0e8ff",
    skyTop: "#03050d",
    skyHorizon: "#16264a",
    glow: "#1c3050",
    stars: 0.8,
    sky: {
      moon: { dir: [-0.82, 0.5, 0.28], size: 0.045, color: "#e4ecff", halo: 0.9 },
      clouds: { cover: 0.22, dark: "#0c1222", lit: "#3c4e72", speed: 0.5 },
      aurora: 0.8,
      auroraAz: 0.35,
    },
    fog: "#121c34",
    fogDensity: 0.00234,
    sun: "#d0e0ff",
    hemiSky: "#88a8d8",
    rim: "#a0f0d0",
    saturation: 1.0,
    gain: "#f0f3ff",
    lift: "#141a46",
    iceGlow: { color: "#3fd8ff", power: 0.32 },
    glint: { dir: [-0.82, 0.5, 0.28], color: "#dce8ff", power: 0.9, lit: 0.3 },
    lensTint: true,
    air: {
      color: "#2a3a5c",
      density: 0.00187,
      y0: 0,
      h: 40,
      max: 0.64,
      sun: { dir: [-0.82, 0.5, 0.28], color: "#4a5c84", g: 0.5 },
    },
  },
  // Battle 4: mottled olive / blue floor, ornate walls with round emblems lit green, yellow and blue, a domed reactor
  atomic: {
    ...base,
    accents: ["#20e0a0", "#ff9a3a"],
    rest: 0.7,
    dim: 1.45,
    toe: 0.45,
    bounce: 0.8,
    headlightPower: 62,
    adapt: [0.25, 0.26],
    // mood (docs/handoff/mood-atomic.md): moonlit blue shade, sodium at the yard wall, the shaft's green in the middle
    exposure: 1.6,
    fill: 0.18,
    fillColor: "#8496bc",
    neonA: "#5aff3a",
    skyTop: "#03050c",
    skyHorizon: "#1a2028",
    glow: "#4a3c1c",
    stars: 0.35,
    sky: {
      moon: { dir: [-0.55, 0.5, 0.62], size: 0.03, color: "#dfe6f8", halo: 0.5 },
      clouds: { cover: 0.55, dark: "#12141a", lit: "#7a6c48", speed: 0.7 },
    },
    fog: "#18262e",
    fogDensity: 0.0018,
    sun: "#c8d8f0",
    hemiSky: "#6888a8",
    rim: "#90ffd0",
    saturation: 0.9,
    gain: "#fff4e6",
    lift: "#0c1a30",
    // under the shaft's pool (-42): the default plane at -25 hid the bottom 17 m of the shaft
    groundY: -47,
    corePulse: { r0: 26, r1: 62, amp: 0.16, rate: 1.0 },
    beacons: { r: 122.2, y: 13.3, n: 8, off: 22.5, rate: 0.8, color: "#ff2a12", power: 26, reach: 44 },
    air: {
      color: "#243038",
      density: 0.00213,
      y0: 0,
      h: 40,
      max: 0.64,
      sun: { dir: [-0.55, 0.5, 0.62], color: "#34404c", g: 0.4 },
    },
    probes: [{ p: [44, 5, 44], box: [-120, 0, -120, 120, 60, 120] }],
  },
  // Battle 5: grey streets with yellow lines, brick buildings, a green-lit tunnel; a lavender dusk
  downtown: {
    ...base,
    accents: ["#ff9a50", "#8a70ff"],
    rest: 0.75,
    dim: 1.45,
    toe: 0.35,
    headlightPower: 38,
    adapt: [0.3, 0.26],
    fill: 0.09,
    fillColor: "#9094b8",
    neonA: "#60ff90",
    skyTop: "#141428",
    skyHorizon: "#5a5878",
    glow: "#806a80",
    stars: 0.55,
    sky: {
      // (theme colours are decoded twice on their way to the shader: these are lighter than they come out)
      sun: { dir: [-0.85, -0.04, 0.42], color: "#f8c6a5", glow: 0.3 },
      clouds: { cover: 0.46, dark: "#636085", lit: "#9a96bc", speed: 0.6 },
      dusk: {
        top: "#404576",
        mid: "#7f7dae",
        glow: "#f5c2a7",
        rose: "#c79dbe",
        far: "#6e7d9f",
        belt: "#9b93bd",
        city: "#b8a398",
        cirrus: 0.7,
      },
    },
    fog: "#3a3458",
    fogDensity: 0.0028,
    sun: "#ffc8a0",
    sunIntensity: 1.1,
    hemiSky: "#8088c8",
    hemi: 0.8,
    rim: "#d0c8ff",
    exposure: 1.12,
    saturation: 0.72,
    contrast: 1.08,
    gain: "#fff2e4",
    lift: "#1a2050",
    air: {
      color: "#4a4258",
      density: 0.00178,
      y0: 0,
      h: 48,
      max: 0.64,
      sun: { dir: [-0.85, 0.12, 0.42], color: "#94603f", g: 0.5 },
    },
    probes: [
      { p: [0, 3, -88], box: [-20, -1, -105, 20, 6.8, -72] },
      { p: [32, 3, -92], box: [-43, -1, -130, 43, 40, -54] },
      { p: [10, 12, 10], box: [-65, 7, -130, 65, 60, 130] },
    ],
  },
  // Battle 6: a civic square at blue hour: granite under a deep blue sky (the key), warm light from the tower's
  // glass, the canopy and the deck's strips, an amber tunnel, an aqua fountain, clean white floods
  plaza: {
    ...base,
    accents: ["#3a78ff", "#ffb050"],
    rest: 0.72,
    dim: 1.4,
    toe: 0.4,
    skyLevel: 0.75,
    headlightPower: 36,
    emit: 1,
    reflect: 0.8,
    relief: 0.6,
    keySpec: 0.45,
    adapt: [0.25, 0.26],
    exposure: 1.94,
    fill: 0.32,
    fillColor: "#86a0cc",
    neonA: "#40a0ff",
    skyTop: "#1a2a58",
    skyHorizon: "#4a6498",
    glow: "#3a4a70",
    stars: 0.3,
    sky: {
      sun: { dir: [-0.94, -0.07, 0.33], color: "#b0dcd0", glow: 0.14 },
      clouds: { cover: 0.62, dark: "#3a4c7a", lit: "#7088b8", speed: 0.4 },
      dusk: {
        top: "#2c4282",
        mid: "#5c7ebc",
        glow: "#a4dcc8",
        rose: "#6c9cd0",
        far: "#4c6ca6",
        belt: "#6a84b8",
        city: "#8c9cb4",
        cirrus: 0.35,
      },
    },
    fog: "#1c2c4c",
    fogDensity: 0.0033,
    sun: "#c8d8f0",
    hemiSky: "#7088c0",
    rim: "#ffd0a0",
    saturation: 1.0,
    contrast: 1.07,
    gain: "#fff6ea",
    lift: "#0c1c3a",
    air: {
      color: "#2c3e5c",
      density: 0.00213,
      y0: 0,
      h: 45,
      max: 0.64,
      sun: { dir: [-0.94, 0.1, 0.33], color: "#4c7484", g: 0.45 },
    },
    probes: [
      { p: [0, 2.6, 0], box: [-46, -1, -8, 46, 4.5, 8] },
      { p: [-80, 2.6, 82], box: [-106, -1, 58, -54, 6.6, 106] },
      { p: [-50, 4, -30], box: [-106, 0, -106, 106, 60, 106] },
    ],
  },
  // Battle 7: night streets with a purple tint under an orange smoggy sky, brick warehouses, yellow centre lines
  roadkill: {
    ...base,
    accents: ["#ff8a3a", "#6a60d8"],
    rest: 0.72,
    dim: 1.5,
    toe: 0.35,
    skyLevel: 0.75,
    headlightPower: 50,
    fill: 0.12,
    lensTint: true,
    flare: { dir: [0.98, 0.14, 0.16], color: "#ff8a3a", power: 0.3, shade: 0.02 },
    fillColor: "#9096bc",
    neonA: "#ff8a3a",
    skyTop: "#1a1c4a",
    skyHorizon: "#6a4a80",
    glow: "#ff9a50",
    stars: 0.5,
    sky: {
      sun: { dir: [0.8, 0.09, -0.5], color: "#ffb860", glow: 0.45 },
      clouds: { cover: 0.24, dark: "#30305c", lit: "#a47c88", speed: 0.8 },
      dusk: {
        top: "#10173e",
        mid: "#44508e",
        glow: "#ffc860",
        rose: "#d8a48c",
        far: "#34467e",
        belt: "#7c6e9e",
        city: "#b8703e",
        cirrus: 0.22,
      },
    },
    fog: "#34304e",
    fogDensity: 0.00225,
    sun: "#ffc088",
    sunIntensity: 0.8,
    hemiSky: "#7a80c0",
    hemiGround: "#3a2420",
    rim: "#ffb888",
    saturation: 0.85,
    contrast: 1.1,
    exposure: 1.09,
    adapt: [0.3, 0.26],
    gain: "#fff8f0",
    lift: "#1c1a3c",
    air: {
      color: "#4e3c40",
      density: 0.00178,
      y0: 0,
      h: 52,
      max: 0.68,
      sun: { dir: [0.8, 0.16, -0.5], color: "#a85c2c", g: 0.6 },
    },
    probes: [{ p: [-34, 3.5, 24], box: [-125, 0, -125, 125, 45, 125] }],
  },
  // Battle 8: a stone hall by firelight: candle-gold chandelier pools, amber lanterns, cool blue-grey shade, violet
  // lanterns and crystals, ice-blue runes; green only out of the chasm
  dungeon: {
    ...base,
    accents: ["#ffa850", "#7a90ff"],
    rest: 0.7,
    dim: 1.15,
    toe: 0.4,
    headlightPower: 26,
    contrast: 1.1,
    reflect: 0.8,
    keySpec: 0.7,
    adapt: [0.2, 0.26],
    exposure: 1.27,
    fill: 0.27,
    bounce: 0.36,
    fillColor: "#8496c4",
    neonA: "#a070ff",
    skyTop: "#010203",
    skyHorizon: "#05060c",
    glow: "#0a0814",
    stars: 0,
    skyline: false,
    fog: "#080b14",
    fogDensity: 0.0058,
    sun: "#ffd0a0",
    sunIntensity: 0.6,
    hemiSky: "#56608a",
    rim: "#b89cff",
    saturation: 0.8,
    gain: "#f4f5ff",
    lift: "#0a1230",
    air: { color: "#1e2028", density: 0.003, y0: 0, h: 14, max: 0.51 },
    probes: [{ p: [-14, 5, -34], box: [-82, -1, -62, 82, 18, 62] }],
  },
  // 9: a multi-storey car park at 2 a.m.: each deck under its own tubes (sodium amber, cool white, green-white) in
  // pools with blue shade between, the city's sign light raking in through the open sides, a cold moon over the roof
  hirise: {
    ...base,
    accents: ["#ff9a3a", "#4a70ff"],
    rest: 0.72,
    dim: 1.4,
    toe: 0.5,
    headlightPower: 9,
    adapt: [0.3, 0.26],
    exposure: 1.12,
    fill: 0.1,
    fillColor: "#8c98c4",
    neonA: "#2b78ff",
    skyTop: "#04060f",
    skyHorizon: "#262a52",
    glow: "#6a4a6a",
    stars: 0.35,
    sky: {
      moon: { dir: [0.45, 0.5, 0.74], size: 0.034, color: "#e8ecff", halo: 0.6 },
      clouds: { cover: 0.5, dark: "#0a0c1c", lit: "#4a4466", speed: 0.5 },
    },
    skyline: false,
    groundY: -41,
    fog: "#121a3a",
    fogDensity: 0.0036,
    sun: "#b8c8f8",
    hemiSky: "#7088c8",
    rim: "#8ab4ff",
    saturation: 0.86,
    contrast: 1.14,
    gain: "#fff8f0",
    lift: "#0e1838",
    air: {
      color: "#222c44",
      density: 0.00153,
      y0: 0,
      h: 50,
      max: 0.55,
      sun: { dir: [0.45, 0.5, 0.74], color: "#38445c", g: 0.4 },
    },
    probes: [
      { p: [20, 2.8, 14], box: [-66, -1, -46, 66, 7.6, 46] },
      { p: [20, 10.8, 14], box: [-66, 7.6, -46, 66, 15.6, 46] },
      { p: [20, 18.8, 14], box: [-66, 15.6, -46, 66, 23.6, 46] },
      { p: [10, 28, 10], box: [-66, 23.6, -46, 66, 70, 46] },
    ],
  },
  // 10: the terminal: honey stone and marble upstairs, tile and concrete under it
  station: {
    ...base,
    accents: ["#ffb648", "#2fb7a8"],
    rest: 0.75,
    dim: 1.0,
    toe: 0.4,
    headlightPower: 9,
    under: { y: 7.6, fill: 0.5, flat: 0.95, head: 3 },
    contrast: 1.1,
    reflect: 1.15,
    keySpec: 0.95,
    adapt: [0.3, 0.26],
    exposure: 1.1,
    fill: 0.24,
    fillColor: "#8f9cc8",
    neonA: "#ffb648",
    skyTop: "#1c2444",
    skyHorizon: "#6a5c70",
    glow: "#a87a60",
    stars: 0.3,
    sky: {
      sun: { dir: [0.9, 0.05, 0.26], color: "#ffd0a0", glow: 0.4 },
      clouds: { cover: 0.42, dark: "#6a6488", lit: "#c8a8a8", speed: 0.6 },
    },
    skyline: false,
    groundY: -12,
    fog: "#3c3430",
    fogDensity: 0.0014,
    sun: "#ffc890",
    sunIntensity: 0.9,
    hemiSky: "#a8a0b0",
    hemiGround: "#4a3a28",
    rim: "#ffd8a8",
    saturation: 0.72,
    gain: "#fff8ee",
    lift: "#1a1c34",
    air: { color: "#54483c", density: 0.0012, y0: 0, h: 60, max: 0.4 },
    probes: [
      { p: [0, 13, 24], box: [-70, 8, -75, 70, 42, 75] },
      { p: [0, 3, 12], box: [-74, -1.2, -75, 74, 7.2, 75] },
    ],
  },
};
