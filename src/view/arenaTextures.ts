// Arena textures (docs/textures-plan.md, data/textures.json): each arena's KTX2 albedo / normal-roughness arrays
// plus the shared ones, and the per-material table the arena shader reads (which layer on tops, sides, a bottom
// band, ceilings; metres per repeat; emissive strength). Arrays come from tools/textures.py.
import * as THREE from "three";
import { upload } from "./images.ts";
import { KTX2Loader } from "three/examples/jsm/loaders/KTX2Loader.js";
import cfg from "../../data/textures.json" with { type: "json" };
import shops from "../../data/shops.json" with { type: "json" };
import { MATS, matOf, type Skin } from "./matNames.ts";
import type { SeamRule } from "./seams.ts";
import { TEX, keep } from "./assets.ts";
import { twice } from "./limit.ts";
import { ENV } from "./env/envTex.ts";
import { FAC, hasFacades } from "./env/facadeTex.ts";
import { INSIDE, insideSets } from "./interiors.ts";
import { HORIZON, ridgeOf } from "./env/horizonTex.ts";

/** var: a facade, cells fitted to each wall face, picking one of `var` consecutive layers per cell (the first is the
 * plain wall used where a storey doesn't fit); atlas: cells from the shopfront atlas (m wide, h tall). */
type Layer = {
  m: number;
  h?: number;
  glow?: number;
  /** What the normal map's roughness was built around (tools/textures.py), and the surface as the shader draws it:
   * [roughness, metalness] (default: `rough`, metal by the layer's name). */
  rough?: number;
  pbr?: [number, number];
  tint?: string;
  gain?: number;
  vary?: number;
  /** Anti-tiling second sample: true = rotated and shifted; "v" = shifted along v only (planks: seams stay put). */
  bomb?: boolean | "v" | "u" | "hex";
  /** bomb "hex" (stochastic triangle-lattice sampling): [cell size in repeats, 1 = random turns (0: the layer has a
   * grain), snap = offsets in 1/snap steps (a pattern that repeats `snap` times across the texture stays whole)]. */
  hex?: [number, number?, number?];
  /** Pavers: the layer is the jointless material, the shader draws the joints and varies every tile: [tile w, h (m),
   * bond (row shift in tiles; -1 random), joint width (m)]. */
  pave?: [number, number, number?, number?];
  /** Up to two other layers shown in macro patches (world noise): [[layer, amount 0..1], ...]. */
  blend?: [string, number][];
  var?: number;
  atlas?: string;
  /** Weathered by its place in the arena (arenaView.ts HAS_AGE, `age` below): 1 cast in bays and lifts, 2 smooth concrete,
   * 3 brick. */
  age?: number;
};
type MatMap = {
  top?: string;
  side?: string;
  /** Undersides (default: the arena's `ceil`, else the side's). */
  under?: string;
  base?: string;
  baseH?: number;
  zone?: { r: number; layer: string; c?: [number, number] };
};
type ArenaCfg = {
  layers: Record<string, Layer>;
  mats: Record<string, MatMap>;
  /** Materials of parts and set pieces, by the prim's skin or tag (src/view/matNames.ts skinOf), over `mats`. */
  skins?: Record<string, Skin>;
  ceil?: string;
  /** Brightness of generated models' own albedo (default 0.4: studio renders are lighter than the layers). */
  modelGain?: number;
  /** The same for the shared props' atlas (models/arena/props.webp; default: modelGain). */
  propGain?: number;
  /** Wear on the shared props' paint (rust, fade, grime at the foot, scuffed tops): 0 none (default) .. 1. */
  propWear?: number;
  /** Glowing faces take their prim's tint (coloured tubes and lanterns; HIRISE): default off. */
  glowTint?: boolean;
  foot?: [string, number, string[]?];
  /** A used wall (arenaView.ts): the layer, the dust colour at its foot, amount 0..1. */
  wallWear?: [string, string, number];
  stands?: string;
  /** Top band on wall sides (layer, height m, Mat names) and a trim along the outer edges of tops. */
  cap?: { layer: string; h: number; mats: string[] };
  edge?: { layer: string; w: number; mats: string[] };
  /** Lying snow blended over the other layers (arenaView.ts uSnow): drifts at wall feet (m), a feather over ice
   * edges (m), rime under tops (0..1). */
  snow?: {
    layer: string;
    drift: number;
    ice: number;
    rime: number;
    /** Half sizes (whole m, x and z) of a roofed place in the middle where none of it lies. */ dry?: [number, number];
  };
  /** Flush pavements: tops of `mats` inside a rect [x0, z0, x1, z1, kx, kz] draw `layer`, with a `kerb` course along
   * the side (kx, kz) points at and a dirty gutter beyond it. Up to 4. */
  strips?: { layer: string; kerb: string; mats: string[]; rects: number[][] };
  /** Long facade walls read as a row of buildings: [bays per building, the shortest wall (m) that gets them]. */
  blocks?: [number, number];
  /** Facade fitting: `align` the bays over a shop row to whole fractions of a shop bay; walls lower than `min` m
   * above their base band get no windows (and, with `panels`, a sunk brick panel per shop); `exact` storeys of the
   * layer's own height counted from the foot (not stretched to fill the wall). */
  facade?: {
    align?: boolean;
    min?: number;
    exact?: boolean;
    panels?: boolean;
    /** Where the ground stands against the walls that have no base band (`exact` only): the storey at the ground's
     * height is a blind one (plain brick under a string course), so no window starts at the floor of a terrace or a
     * roof. [x, zRoof, zStreet, yStreetSouth, yStreetNorth, yRoofSouth, yRoofNorth]: |x| over `x` is roof (south
     * of zRoof one height, north the other), under it street (split at zStreet). */
    ground?: number[];
  };
  /** Overgrowth blended over stone (floor, wall, ramp, deck, trim, struct) in noisy patches: the moss layer, how
   * much (0..1), puddles on floors (0..1), and the strength of the wall-top grime streaks (default 1). */
  grow?: { layer: string; amount: number; puddles?: number; streak?: number };
  /** Mat.Glow faces are plain lit lenses of this colour and strength (lamp heads, light panels), not a layer. */
  lamp?: [string, number];
  /** A damp street (Downtown): the shop rows on the walls at x = +-`x` streak in the floor between them (`k`
   * strength, `dry` = what the driest patches keep of it, `rough` = roughness of the wet patches). */
  wet?: Wet;
  /** A screen that throws shifting light on tops above `minY` (Downtown's LED wall): centre `p`, facing -z,
   * strength `k`, stepping through `colors` every `hold` s. */
  screen?: Screen;
  /** The surroundings draw the shopfront atlas. */
  shopfronts?: boolean;
  /** The paving plan: tops (of `mats`, default floor / deck / struct / trim) inside rect [x0, z0, x1, z1] and between
   * heights y [y0, y1] (default the ground, -0.5..0.5) draw `layer`; later entries win. Up to 24. */
  zones?: { layer: string; rect: number[]; y?: number[]; mats?: string[] }[];
  /** Where grounds meet without a kerb, and which lies over which (src/view/seams.ts). */
  seams?: SeamRule;
  /** How soft the edges of the patches (`blend`) on tops are, in the noise's own measure (default 0.07): for what is loose.
   * Below 0: repairs in a built surface, cut square and sealed. */
  patchSoft?: number;
  /** A layer that is the whole sheet of the `seams`' natural ground, not a tile: metres along x and along z,
   * and how far down the picture z = 0 lies (0..1: the river keeps clear of its wrap). */
  sheet?: { layer: string; m: [number, number]; at: number };
  /** Ice in the mass (arenaView.ts): the layer on its skin, the one seen inside it. */
  mass?: [string, string];
  /** Snow that knows where it lies (tools/tundra_ground.py): the layer, its map (public/textures), the ground it covers
   * [x0, z0, w, d], how strong its slopes are, and what packed snow multiplies the layer's colour by. */
  groundMap?: { layer: string; map: string; rect: [number, number, number, number]; relief: number; packed: number[] };
  /** Where the layers with an `age` stand: decks [x0, z0, x1, z1, underside] that keep the rain off and the soot in, the
   * lanes under them where traffic queues [x, z, reach], the joints across the first deck (x). */
  age?: { decks: number[][]; lanes: number[][]; joints: number[] };
  /** A floor of inlaid stone (tools/station_floor.py): the picture of its edges (two pages side by side) over rect [x0, z0, w, d] at
   * height y; `base` the field's layer, `second` one that some of its slabs are cut from [layer, share]; `stones` the layers in
   * the order they lie over each other; `mean` the colour (linear) of the field and of each, for edges finer than a pixel. */
  inlay?: {
    map: string;
    rect: [number, number, number, number];
    y: number;
    reach: number;
    base: string;
    second: [string, number];
    stones: string[];
    mean: [number, number, number][];
    brass: [number, number, number];
  };
  /** This arena's own settings for shared layers (by name: tint, gain, vary, m ...), over data's shared.layers. */
  shared?: Record<string, Partial<Layer>>;
};

/** `occ`: boxes [x0, y0, z0, x1, y1, z1] (up to 16) that stand between the floor and the shop rows (columns, decks,
 * bastions): the mirror shows nothing behind them. */
export type Wet = { k: number; dry: number; rough: number; x: number; occ?: number[][] };
export type Screen = { p: [number, number, number]; k: number; minY: number; hold: number; colors: string[] };

/** A layer's roughness and metalness when textures.json gives none (`pbr`), from what it is called. */
function surfaceOf(name: string, rough: number): [number, number] {
  if (/steel|metal|plate|tread|grat|chequer|checker/i.test(name)) return [Math.min(rough, 0.42), 0.75];
  if (/glass|window/i.test(name)) return [0.08, 0];
  return [rough, 0];
}

/** Shared layers are numbered from here in the shader. */
export const SHARED = 100;
const SHARED_SLOT = 28;
/** Layer slots in the shader: the arena's (up to 28), then the shared ones; skins an arena may have. */
export const SLOTS = 56;
export const SHARED_AT = SHARED_SLOT;
export const SKINS = 60;

export interface TexTable {
  /** Per Mat: top, side, base layer (-1 none). */
  layer: number[];
  /** Per Mat: the undersides' layer (-1: ceil / side). Per skin: top, side, under (-1: the material's). */
  under: number[];
  skin: number[];
  baseH: number[];
  /** Per layer slot (arena 0..27, shared 28..): metres per repeat and emissive strength. */
  scale: number[];
  glow: number[];
  /** Per layer slot: albedo tint (linear rgb), macro variation strength, anti-tiling (rotated second sample). */
  tint: THREE.Vector3[];
  vary: number[];
  bomb: number[];
  /** Per layer slot: the surface's response to light: roughness, metalness, how much the texture varies the
   * roughness, the roughness the texture was built around. */
  pbr: THREE.Vector4[];
  /** Per layer slot: blend layers and amounts. */
  blend: THREE.Vector4[];
  zoneR: THREE.Vector4[];
  zoneP: THREE.Vector4[];
  zoneN: number;
  /** Per layer slot: paver / hex parameters (arenaView.ts uPave). */
  pave: THREE.Vector4[];
  /** Per layer slot: Layer.age; and ArenaCfg.age. */
  age: number[];
  ageDecks: THREE.Vector4[];
  ageY: THREE.Vector2;
  ageLanes: THREE.Vector3[];
  ageJoints: THREE.Vector4;
  /** Per layer slot: facade variants (0 none, n layers from this one, -1 the shopfront atlas). */
  vari: number[];
  /** Shopfront atlas cell (m wide, m tall), grid size, fronts; w 0 = none. */
  atlas: THREE.Vector4;
  ceil: number;
  /** Pavement strips: rects (x0, z0, x1, z1), their kerb sides, and layer / kerb layer / Mat bitmask (layer -1: none). */
  strips: THREE.Vector4[];
  stripK: THREE.Vector2[];
  strip: THREE.Vector3;
  blocks: THREE.Vector2;
  facade: THREE.Vector4;
  ground: THREE.Vector4;
  groundY: THREE.Vector4;
  modelGain: number;
  propGain: number;
  propWear: number;
  glowTint: number;
  zone: THREE.Vector2;
  /** The zone's centre (x, z). */
  zoneC: THREE.Vector2;
  foot: THREE.Vector4;
  wallWear: THREE.Vector4;
  wallWearL: number;
  /** Mats (bitmask) whose wall feet carry the strip. */
  footMats: number;
  /** Wall top band and top-edge trim: layer, size (m), Mat bitmask (layer -1: none). */
  cap: THREE.Vector3;
  edge: THREE.Vector3;
  /** Lying snow: layer (-1 none), drift height, ice-edge feather, rime. */
  snow: THREE.Vector4;
  patchSoft: number;
  mass: THREE.Vector2;
  ground0: { layer: number; map: string; rect: THREE.Vector4; relief: number; packed: THREE.Vector3 } | null;
  /** arenaView.ts uSeamK, uSeamL, uSeamO, uSeamT, uSeamX, uIceMap, uSeamE. */
  seam: {
    kind: number[];
    layers: THREE.Vector3;
    over: THREE.Vector4;
    top: THREE.Vector4;
    more: THREE.Vector4;
    ice: THREE.Vector4;
    edge: THREE.Vector4;
  };
  /** arenaView.ts uInlay*: null: none. */
  inlay: {
    map: string;
    rect: THREE.Vector4;
    at: THREE.Vector4;
    second: THREE.Vector2;
    layers: THREE.Vector4;
    mean: THREE.Vector3[];
    brass: THREE.Vector3;
  } | null;
  /** Overgrowth: moss layer (-1 none), amount, puddles, streak strength. */
  grow: THREE.Vector4;
  /** Glow-material lens colour (linear rgb) and strength; 0 = the material's layer as before. */
  lamp: THREE.Vector4;
  wet?: Wet;
  screen?: Screen;
  /** Layer for the grandstand backdrop, or -1. */
  stands: number;
}

const ARENAS = cfg.arenas as unknown as Record<string, ArenaCfg>;
const SHARED_LAYERS = Object.keys(cfg.shared.layers);

/** The test arena borrows the stadium's set. */
export function texName(name: string): string {
  return name === "test" ? "stadium" : name;
}

/** The arena's skins in order, for the geometry build (arenaGeo.ts). */
export function skinList(name: string): { name: string; tint: boolean }[] {
  return Object.entries(ARENAS[texName(name)]?.skins ?? {}).map(([n, s]) => ({
    name: n,
    tint: typeof s !== "string" && !!s.tint,
  }));
}

export function hasTextures(name: string): boolean {
  return name in ARENAS;
}

export function texTable(name: string): TexTable {
  const a = ARENAS[name];
  const names = Object.keys(a.layers);
  // (slots 0..27 are the arena's, the shared layers follow: a 29th layer would land on a shared slot)
  if (names.length > SHARED_SLOT) throw new Error(`${name}: ${names.length} texture layers, ${SHARED_SLOT} at most`);
  if (names.slice(0, -1).some((n) => a.layers[n].atlas)) throw new Error(`${name}: an atlas layer must come last`);
  const idx = (s?: string) =>
    !s ? -1 : s.startsWith("shared/") ? SHARED + SHARED_LAYERS.indexOf(s.slice(7)) : names.indexOf(s);
  const layer: number[] = [];
  const baseH: number[] = [];
  const under = MATS.map((m) => idx(matOf(a.mats, m).under));
  const skin = new Array(SKINS * 3).fill(-1);
  Object.entries(a.skins ?? {}).forEach(([n, s], i) => {
    if (i >= SKINS) throw new Error(`${name}: more than ${SKINS} skins`);
    const f = typeof s === "string" ? { top: s, side: s, under: s } : s;
    [f.top, f.side, f.under ?? f.side].forEach((l, k) => {
      if (l && idx(l) < 0) throw new Error(`${name}: skin ${n}: layer ${l}?`);
      // (a facade kind rides in the fraction: eighths)
      skin[i * 3 + k] = idx(l) + (k === 1 && typeof s !== "string" ? (s.kind ?? 0) / 8 : 0);
    });
  });
  for (const m of MATS) {
    const mm = matOf(a.mats, m);
    const top = idx(mm.top ?? mm.side) >= 0 ? idx(mm.top ?? mm.side) : 0;
    layer.push(top, mm.side ? idx(mm.side) : top, idx(mm.base));
    baseH.push(mm.baseH ?? 0);
  }
  const scale = new Array(SLOTS).fill(4);
  const glow = new Array(SLOTS).fill(0);
  const tint = Array.from({ length: SLOTS }, () => new THREE.Vector3(1, 1, 1));
  const vary = new Array(SLOTS).fill(0.3);
  const bomb = new Array(SLOTS).fill(0);
  const pave = Array.from({ length: SLOTS }, () => new THREE.Vector4(1, 1, 0, 0.02));
  const blend = Array.from({ length: SLOTS }, () => new THREE.Vector4(-1, 0, -1, 0));
  const vari = new Array(SLOTS).fill(0);
  const age = new Array(SLOTS).fill(0);
  const atlas = new THREE.Vector4(0, 0, 0, 0);
  const pbr = Array.from({ length: SLOTS }, () => new THREE.Vector4(0.8, 0, 2, 0.8));
  const fill = (i: number, l: Layer, n: string) => {
    scale[i] = l.m;
    const [r, m] = l.pbr ?? surfaceOf(n, l.rough ?? 0.6);
    pbr[i].set(r, m, 2, l.rough ?? 0.6);
    glow[i] = l.glow ?? 0;
    if (l.tint) {
      const c = new THREE.Color(l.tint).convertSRGBToLinear();
      tint[i].set(c.r, c.g, c.b);
    }
    // gain: albedo multiplier (the painted asphalt / stone is darker than a lit floor should read)
    tint[i].multiplyScalar(l.gain ?? 1);
    vary[i] = l.vary ?? 0.3;
    bomb[i] = l.pave ? 4 : l.bomb === "hex" ? 3 : l.bomb === "u" ? 5 : l.bomb === "v" ? 2 : l.bomb ? 1 : 0;
    if (l.pave) pave[i].set(l.pave[0], l.pave[1], l.pave[2] ?? 0, l.pave[3] ?? 0.02);
    else if (l.bomb === "hex") pave[i].set(l.hex?.[0] ?? 1.5, l.hex?.[1] ?? 1, l.hex?.[2] ?? 0, 0);
    if (l.blend) blend[i].set(idx(l.blend[0][0]), l.blend[0][1], idx(l.blend[1]?.[0]), l.blend[1]?.[1] ?? 0);
    vari[i] = l.atlas ? -1 : (l.var ?? 0);
    age[i] = l.age ?? 0;
    if (l.atlas) atlas.set(l.m, l.h ?? l.m, Math.ceil(Math.sqrt(shops.shops.length)), shops.shops.length);
  };
  names.forEach((n, i) => fill(i, a.layers[n], n));
  SHARED_LAYERS.forEach((n, i) =>
    fill(SHARED_SLOT + i, { ...(cfg.shared.layers as unknown as Record<string, Layer>)[n], ...a.shared?.[n] }, n),
  );
  const band = (l?: string, size?: number, mats?: string[]) =>
    new THREE.Vector3(
      l ? idx(l) : -1,
      size ?? 0,
      (mats ?? []).reduce((m, k) => m | (1 << MATS.indexOf(k)), 0),
    );
  const z = a.mats.floor?.zone;
  const sr = a.seams;
  const kind = new Array(SLOTS).fill(0);
  const known = (l: string) => {
    const i = idx(l);
    if (i < 0 || (l.startsWith("shared/") && i < SHARED)) throw new Error(`${name}: seams: layer ${l}?`);
    return i;
  };
  const slotAt = (l: string) => (known(l) >= SHARED ? SHARED_SLOT + known(l) - SHARED : known(l));
  sr?.under.forEach((l) => (kind[slotAt(l)] = 1));
  sr?.over.forEach((l) => (kind[slotAt(l)] = 2));
  if (sr?.top && !sr.litter) kind[slotAt(sr.top)] = 3;
  const foot = new THREE.Color(a.foot?.[0] ?? "#000000").convertSRGBToLinear();
  const wdust = new THREE.Color(a.wallWear?.[1] ?? "#000000").convertSRGBToLinear();
  const lamp = new THREE.Color(a.lamp?.[0] ?? "#000000").convertSRGBToLinear();
  const zones = a.zones ?? [];
  if (zones.length > 24) throw new Error(`${name}: ${zones.length} paving zones, 24 at most`);
  const zoneR = Array.from({ length: 24 }, (_, i) => new THREE.Vector4(...(zones[i]?.rect ?? [0, 0, 0, 0])));
  const zoneP = Array.from({ length: 24 }, (_, i) => {
    const zn = zones[i];
    if (!zn) return new THREE.Vector4();
    if (idx(zn.layer) < 0) throw new Error(`${name}: zone layer ${zn.layer}?`);
    const mask = (zn.mats ?? ["floor", "deck", "struct", "trim"]).reduce((mm, k) => mm | (1 << MATS.indexOf(k)), 0);
    return new THREE.Vector4(idx(zn.layer), zn.y?.[0] ?? -0.5, zn.y?.[1] ?? 0.5, mask);
  });
  return {
    pbr,
    blend,
    zoneR,
    zoneP,
    zoneN: zones.length,
    lamp: new THREE.Vector4(lamp.r, lamp.g, lamp.b, a.lamp?.[1] ?? 0),
    wet: a.wet,
    screen: a.screen,
    layer,
    under,
    skin,
    baseH,
    scale,
    glow,
    tint,
    vary,
    bomb,
    pave,
    vari,
    age,
    ageDecks: [0, 1].map((i) => new THREE.Vector4(...(a.age?.decks[i]?.slice(0, 4) ?? [0, 0, -1, -1]))),
    ageY: new THREE.Vector2(a.age?.decks[0]?.[4] ?? 0, a.age?.decks[1]?.[4] ?? 0),
    ageLanes: [0, 1, 2, 3, 4, 5].map((i) => new THREE.Vector3(...(a.age?.lanes[i] ?? [0, 0, 0.001]))),
    ageJoints: new THREE.Vector4(...(a.age?.joints ?? [1e4, 1e4, 1e4, 1e4])),
    atlas,
    ceil: idx(a.ceil),
    blocks: new THREE.Vector2(a.blocks?.[0] ?? 0, a.blocks?.[1] ?? 0),
    facade: new THREE.Vector4(
      a.facade?.align ? 1 : 0,
      a.facade?.min ?? 0,
      a.facade?.exact ? 1 : 0,
      a.facade?.panels ? 1 : 0,
    ),
    ground: new THREE.Vector4(
      a.facade?.ground?.[0] ?? 0,
      a.facade?.ground?.[1] ?? 0,
      a.facade?.ground?.[2] ?? 0,
      a.facade?.ground ? 1 : 0,
    ),
    groundY: new THREE.Vector4(...(a.facade?.ground?.slice(3, 7) ?? [0, 0, 0, 0])),
    strips: [0, 1, 2, 3].map((i) => {
      const r = a.strips?.rects[i];
      return r ? new THREE.Vector4(r[0], r[1], r[2], r[3]) : new THREE.Vector4(0, 0, -1, -1);
    }),
    stripK: [0, 1, 2, 3].map((i) => new THREE.Vector2(a.strips?.rects[i]?.[4] ?? 0, a.strips?.rects[i]?.[5] ?? 0)),
    strip: new THREE.Vector3(
      a.strips ? idx(a.strips.layer) : -1,
      a.strips ? idx(a.strips.kerb) : -1,
      (a.strips?.mats ?? []).reduce((m, k) => m | (1 << MATS.indexOf(k)), 0),
    ),
    modelGain: a.modelGain ?? 0.4,
    propGain: a.propGain ?? a.modelGain ?? 0.4,
    propWear: a.propWear ?? 0,
    glowTint: a.glowTint ? 1 : 0,
    zone: new THREE.Vector2(z ? z.r : 0, z ? idx(z.layer) : -1),
    zoneC: new THREE.Vector2(z?.c?.[0] ?? 0, z?.c?.[1] ?? 0),
    foot: new THREE.Vector4(foot.r, foot.g, foot.b, a.foot?.[1] ?? 0),
    wallWear: new THREE.Vector4(wdust.r, wdust.g, wdust.b, a.wallWear?.[2] ?? 0),
    wallWearL: a.wallWear ? idx(a.wallWear[0]) : -1,
    footMats: (a.foot?.[2] ?? ["wall", "brick"]).reduce((m, k) => m | (1 << MATS.indexOf(k)), 0),
    stands: idx(a.stands),
    snow: new THREE.Vector4(
      a.snow ? idx(a.snow.layer) : -1,
      a.snow?.drift ?? 0,
      a.snow?.dry ? a.snow.dry[0] + a.snow.dry[1] / 100 : 0,
      a.snow?.rime ?? 0,
    ),
    cap: band(a.cap?.layer, a.cap?.h, a.cap?.mats),
    edge: band(a.edge?.layer, a.edge?.w, a.edge?.mats),
    patchSoft: a.patchSoft ?? 0.07,
    mass: new THREE.Vector2(idx(a.mass?.[0]), idx(a.mass?.[1])),
    inlay: a.inlay
      ? {
          map: a.inlay.map,
          rect: new THREE.Vector4(a.inlay.rect[0], a.inlay.rect[1], 1 / a.inlay.rect[2], 1 / a.inlay.rect[3]),
          at: new THREE.Vector4(a.inlay.y, a.inlay.reach, idx(a.inlay.base), 0),
          second: new THREE.Vector2(known(a.inlay.second[0]), a.inlay.second[1]),
          layers: new THREE.Vector4(...(a.inlay.stones.map(known) as [number, number, number, number])),
          mean: a.inlay.mean.map((c, i) =>
            new THREE.Vector3(...c).multiplyScalar(a.layers[i ? a.inlay!.stones[i - 1] : a.inlay!.base].gain ?? 1),
          ),
          brass: new THREE.Vector3(...a.inlay.brass),
        }
      : null,
    ground0: a.groundMap
      ? {
          layer: known(a.groundMap.layer),
          map: a.groundMap.map,
          rect: new THREE.Vector4(
            a.groundMap.rect[0],
            a.groundMap.rect[1],
            1 / a.groundMap.rect[2],
            1 / a.groundMap.rect[3],
          ),
          relief: a.groundMap.relief,
          packed: new THREE.Vector3(...a.groundMap.packed),
        }
      : null,
    seam: {
      kind,
      layers: new THREE.Vector3(idx(sr?.natural), !sr || sr.crisp ? -1 : known(sr.over[0]), idx(sr?.top)),
      over: new THREE.Vector4(...(sr?.o ?? [0, 0, 0, 1]).slice(0, 4)),
      top: new THREE.Vector4(...(sr?.t ?? [0, 0, 0, 1]).slice(0, 4)),
      more: new THREE.Vector4(sr?.o?.[4] ?? 0, sr?.t?.[4] ?? 0, sr?.built ?? 0, sr?.litter ?? 0),
      edge: new THREE.Vector4(
        sr?.edge?.joint ?? 0,
        sr?.edge?.dirt ?? 0,
        sr?.edge?.w ?? 0,
        sr?.edge?.strip ? known(sr.edge.strip) : -1,
      ),
      ice: a.sheet
        ? new THREE.Vector4(known(a.sheet.layer), 1 / a.sheet.m[0], 1 / a.sheet.m[1], a.sheet.at)
        : new THREE.Vector4(-1, 1, 1, 0),
    },
    grow: new THREE.Vector4(
      a.grow ? idx(a.grow.layer) : -1,
      a.grow?.amount ?? 0,
      a.grow?.puddles ?? 0,
      a.grow?.streak ?? 1,
    ),
  };
}

let loader: KTX2Loader | null = null;
/** The one KTX2 loader (transcoder in public/basis/). */
export function ktx2(gl: THREE.WebGLRenderer): KTX2Loader {
  if (!loader) loader = new KTX2Loader().setTranscoderPath("basis/").detectSupport(gl);
  return loader;
}
const cache = new Map<string, { file: string; tex: Promise<THREE.Texture> }>();

/**
 * A KTX2 texture from public/textures, fetched and transcoded once and kept on the GPU until dropKtx: its cache owns
 * it (a match's teardown leaves it alone), and the transcoded copy in RAM is let go once it has been uploaded (it
 * was held for a re-upload after every match: 45-85 MB an arena). The MOBILE preset (TEX.lite) takes the same file
 * one mip level down (textures/m/, cut by the build; the dev server drops the level here).
 */
export function loadKtx(gl: THREE.WebGLRenderer, file: string): Promise<THREE.Texture> {
  const lite = TEX.lite;
  const key = `${file}${lite ? ":m" : ""}`;
  let e = cache.get(key);
  if (!e) {
    const cut = lite && import.meta.env.PROD;
    const tex = twice(() => ktx2(gl).loadAsync(`textures/${cut ? "m/" : ""}${file}`)).then((t) => {
      const c = t as THREE.CompressedTexture;
      if (lite && !cut && c.mipmaps.length > 1) {
        c.mipmaps.shift();
        const im = c.image as { width: number; height: number };
        im.width = c.mipmaps[0].width;
        im.height = c.mipmaps[0].height;
      }
      // (the ads are an atlas: its cells do not wrap)
      t.wrapS = t.wrapT = file === "ads.ktx2" ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
      if (file.startsWith("ridge")) ((t.wrapS = THREE.MirroredRepeatWrapping), (t.wrapT = THREE.ClampToEdgeWrapping));
      if (file.startsWith("pines") || file.startsWith("cards")) t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
      if (file.startsWith("rooms_")) t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
      // (the shopfronts are read at a slant from the street)
      t.anisotropy = file.startsWith("shop") || file === "ads.ktx2" ? 16 : TEX.lite ? 4 : 16;
      // (Tundra's relief is soft: sixteen reads a pixel of it across the whole floor bought nothing to be seen)
      if (/^tundra_(nrm|ground|hall_nrm|roof_n)/.test(file)) t.anisotropy = 4;
      if (file.startsWith("rooms_")) t.anisotropy = 4;
      t.minFilter = THREE.LinearMipmapLinearFilter;
      t.magFilter = THREE.LinearFilter;
      t.needsUpdate = true;
      t.onUpdate = () => {
        for (const m of c.mipmaps) (m as { data: unknown }).data = null;
        t.onUpdate = null as unknown as () => void;
      };
      return upload(keep(t));
    });
    e = { file, tex };
    cache.set(key, e);
    tex.catch(() => cache.delete(key));
  }
  return e.tex;
}

/** Frees the cached KTX2 textures `gone` picks (another arena's arrays, the other preset's copies). */
export function dropKtx(gone: (file: string, key: string) => boolean): void {
  for (const [key, e] of cache)
    if (gone(e.file, key)) {
      cache.delete(key);
      void e.tex.then((t) => t.dispose()).catch(() => undefined);
    }
}

const load = loadKtx;

/** The shopfront atlas (tools/shopfronts.py), shared by the arena shader and the surroundings' shops; `on` once
 * loaded. */
export const SHOPS = { tex: { value: null as THREE.Texture | null }, on: { value: 0 } };
/** Per shop (data/shops.json order) its awning's colour and stripe (linear); shops without an awning get a dark
 * steel canopy. */
export const AWNINGS = (() => {
  const c = (h: string) => {
    const k = new THREE.Color(h).convertSRGBToLinear();
    return new THREE.Vector3(k.r, k.g, k.b);
  };
  const a: THREE.Vector3[] = [],
    b: THREE.Vector3[] = [];
  for (let i = 0; i < 16; i++) {
    const aw = (shops.shops[i]?.awning ?? null) as (string | null)[] | null;
    a.push(c(aw?.[0] ?? "#3a3c40"));
    b.push(c(aw?.[1] ?? aw?.[0] ?? "#3a3c40"));
  }
  return { a, b };
})();

export function usesShops(name: string): boolean {
  const a = ARENAS[name];
  return !!a && (!!a.shopfronts || Object.values(a.layers).some((l) => l.atlas));
}

export function loadShops(gl: THREE.WebGLRenderer): Promise<THREE.Texture> {
  // (off until this load lands: the uniform may still hold a texture its cache has since dropped)
  SHOPS.tex.value = null;
  SHOPS.on.value = 0;
  return load(gl, "shops.ktx2").then((t) => {
    SHOPS.tex.value = t;
    SHOPS.on.value = 1;
    return t;
  });
}

export interface ArenaArrays {
  alb: THREE.Texture;
  nrm: THREE.Texture;
  sAlb: THREE.Texture;
  sNrm: THREE.Texture;
}

export async function loadArenaArrays(gl: THREE.WebGLRenderer, name: string): Promise<ArenaArrays> {
  // one arena's textures at a time: the last arena's arrays (and the shops' atlases where this one has no shops,
  // and anything loaded for the other preset) leave the GPU before this one's arrive
  const mine = new Set([`${name}_alb.ktx2`, `${name}_nrm.ktx2`, "shared_alb.ktx2", "shared_nrm.ktx2", "ads.ktx2"]);
  const gm = ARENAS[name]?.groundMap;
  if (gm) mine.add(gm.map);
  // (the rooms behind its windows)
  const inside = insideSets(name).flatMap((k) =>
    (["shell", "cards"] as const).map((part) => ({ to: INSIDE[k][part], file: `rooms_${k}_${part}.ktx2` })),
  );
  for (const q of Object.values(INSIDE)) q.shell.value = q.cards.value = null;
  for (const f of inside) mine.add(f.file);
  if (usesShops(name)) mine.add("shops.ktx2");
  else {
    SHOPS.tex.value = null;
    SHOPS.on.value = 0;
  }
  // (the surroundings' shared materials: everywhere but in the vault, which has no outside)
  const outside = name !== "dungeon";
  if (outside) mine.add("env_alb.ktx2");
  else ENV.on.value = 0;
  // (and the backdrop buildings' facades, where there are buildings)
  const city = hasFacades(name);
  if (city) mine.add("fac_alb.ktx2");
  else ((FAC.tex.value = null), (FAC.on.value = 0));
  // (the mountains on its horizon, Tundra's pines)
  const ridge = ridgeOf(name),
    pines = name === "tundra" ? "pines.ktx2" : null;
  const cards = ["plaza", "hirise", "roadkill", "stadium", "melee", "station"].includes(name) ? "cards.ktx2" : null;
  const green = name === "plaza" ? "green.ktx2" : null;
  for (const f of [ridge, pines, cards, green]) if (f) mine.add(f);
  const hall = name === "tundra" ? ["tundra_hall_alb.ktx2", "tundra_hall_nrm.ktx2", "tundra_roof_n.ktx2"] : [];
  for (const f of hall) mine.add(f);
  HALL.on.value = 0;
  HORIZON.on.value = 0;
  dropKtx((file, key) => !mine.has(file) || key.endsWith(":m") !== TEX.lite);
  loadedArrays.clear();
  const [alb, nrm, sAlb, sNrm, env, fac, far, trees, stand, leaves] = await Promise.all([
    load(gl, `${name}_alb.ktx2`),
    load(gl, `${name}_nrm.ktx2`),
    load(gl, "shared_alb.ktx2"),
    load(gl, "shared_nrm.ktx2"),
    outside ? load(gl, "env_alb.ktx2") : null,
    city ? load(gl, "fac_alb.ktx2") : null,
    ridge ? load(gl, ridge) : null,
    pines ? load(gl, pines) : null,
    cards ? load(gl, cards) : null,
    green ? load(gl, green) : null,
  ]);
  const [ha, hn, hr] = await Promise.all(hall.map((f) => load(gl, f)));
  await Promise.all(inside.map(async ({ to, file }) => void (to.value = await load(gl, file))));
  HALL.alb.value = ha ?? null;
  HALL.nrm.value = hn ?? null;
  HALL.slope.value = hr ?? null;
  HALL.on.value = ha ? 1 : 0;
  HORIZON.ridge.value = far;
  HORIZON.pines.value = trees;
  HORIZON.cards.value = stand;
  HORIZON.green.value = leaves;
  HORIZON.on.value = 1;
  FAC.tex.value = fac;
  FAC.on.value = fac ? 1 : 0;
  ENV.tex.value = env;
  ENV.on.value = env ? 1 : 0;
  const a = { alb, nrm, sAlb, sNrm };
  for (const f of waiting.get(name) ?? []) f(a);
  waiting.delete(name);
  loadedArrays.set(name, a);
  return a;
}

/** The materials of Tundra's halls (tools/tundra_hall.py), once loaded. */
export const HALL = {
  alb: { value: null as THREE.Texture | null },
  nrm: { value: null as THREE.Texture | null },
  /** The roofs' snow: its slopes (tools/tundra_roof.py). */
  slope: { value: null as THREE.Texture | null },
  on: { value: 0 },
};

const waiting = new Map<string, ((a: ArenaArrays) => void)[]>();
const loadedArrays = new Map<string, ArenaArrays>();
/** The arena's arrays once the arena mesh has loaded them (for dressing that has no renderer at hand: the
 * surroundings draw the same layers). */
export function whenArenaArrays(name: string, f: (a: ArenaArrays) => void): void {
  const a = loadedArrays.get(name);
  if (a) f(a);
  else waiting.set(name, [...(waiting.get(name) ?? []), f]);
}

/** A layer's index in the arena's arrays (the order of data/textures.json), -1 if it has none. */
export function layerIndex(arena: string, layer: string): number {
  return Object.keys(ARENAS[arena]?.layers ?? {}).indexOf(layer);
}
