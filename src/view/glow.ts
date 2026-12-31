// How bright what shines is, all of it in one place. The numbers are levels on the finished picture before its film
// curve: 1 is a white wall in good light, about 2.5 and up starts to glow (BLOOM.threshold), 6 is the ceiling.

export const BLOOM = {
  /** Where the glow starts, and how softly (+- knee). */
  threshold: 2.2,
  knee: 0.9,
  /** The share of the light over the threshold that spreads, and how much of it goes on to each wider ring. */
  strength: 0.4,
  spread: 0.5,
  /** Rows in the widest ring: more = tighter. */
  rows: 34,
  /** Highlights are pressed together from here ... to here. */
  shoulder: 1.2,
  ceiling: 6,
  /** The part of the arena's `dim` that what shines takes too. */
  highlights: 0.4,
};

/** What each family of lights keeps of its authored strength (textures.json, the arenas' dressing). In order, brightest
 * first: fire and shots (at the ceiling, untouched: src/view/fx), lamp lenses, headlamps, signs and screens, tail lights,
 * boost strips, foot strips and runes, pickup beams, light in the air. */
export const GLOW = {
  /** Lamp lenses and tubes (Mat.Glow; also water and slime that shines). */
  lens: 0.7,
  /** Lit layers: windows, shopfronts, screens, neon. */
  sign: 0.65,
  /** Road Kill's filling station (gasStation.ts): a backlit white face, a price's diodes, the light on the ground. */
  station: 2.1,
  stationDigit: 2,
  stationPool: 0.9,
  /** Lit parts of generated models. */
  model: 0.65,
  /** Atomic's ooze (ooze.ts): its surface at night, what of that is left by day, the light it casts on what is round it, the
   * coat on a car, its tyre marks and drops. */
  ooze: 1.15,
  oozeDay: 0.5,
  oozeCast: 1.1,
  oozeCoat: 1.1,
  oozeMark: 0.9,
  /** The inspection ports of Atomic's reactor (atomicDress.ts): the glass at its middle, what of that is left by day. */
  port: 3,
  portDay: 0.3,
  /** The Stadium's video screens at white by night (a little over it by day), a camera's flash in the stands. */
  screen: 1,
  crowdFlash: 2.1,
  /** Boost pads' chevrons. */
  boost: 0.42,
  /** The lit strip at wall feet, the runes. */
  foot: 0.4,
  /** Ice lit from within. */
  ice: 0.75,
  /** Far lamps, beacons, windows drawn as points (env/kit.ts sparks). */
  spark: 0.6,
  /** Halos round lamps. */
  halo: 0.45,
  /** Light cones and shafts in the air: they add up where views look through several. */
  cone: 0.45,
  /** Cars' lenses (src/view/carLamps.ts): headlights at night and as running lights by day; tail lights with them, by
   * day, on the brakes; reversing. */
  headLens: 2.7,
  headDay: 0.3,
  tailLens: 0.75,
  tailDay: 0.12,
  brakeLens: 2.1,
  reverseLens: 1.5,
  /** The halo round one, and the red on the road behind, as shares of its lens. */
  carHalo: 0.32,
  tailPool: 0.3,
  /** A special livery's shining paint. */
  trim: 0.9,
  /** The team underglow at its strongest (src/view/underglow.ts; the special skins' was 0.8). */
  under: 0.56,
  /** A special livery's bulbs and steady lamps (a light bar's flash is full strength). */
  bulb: 0.6,
  /** The halo in the air round one of its lamps, and the light it lays on the panel by it. */
  lampHalo: 0.65,
  lampPool: 0.3,
  /** The marker lamps on open edges (edgeLamps.ts): the glass (its diodes are five times that), the haze round it, the
   * light on the surface by it. */
  stud: 0.55,
  studHalo: 0.3,
  studPool: 0.85,
  /** Pickups: the beam, its rings on the floor, the halo behind the floating model, the model's lit edges. */
  beam: 1.9,
  ring: 0.6,
  pickupHalo: 0.8,
  pickupRim: 1.5,
  /** The hot potato: its cracks at white heat, the flare at the end of its fuse, the haze of light round it. */
  bomb: 1.9,
  fuse: 2.1,
  bombHalo: 0.5,
  /** The owner's ring on the mines held in the dropper; their lamps wait at half of it. */
  held: 0.5,
  /** A laid mine's light (fx/mineGlow.ts): its lamp's hot middle, the haze round that, the light on the ground, the haze of A's rim, B's ring,
   * C's spike. */
  mineCore: 2.4,
  mineHalo: 0.65,
  minePool: 1.5,
  mineRim: 2.6,
  mineRing: 0.85,
  mineSpike: 1.6,
};
/** A number for GLSL. */
export const glsl = (n: number): string => n.toFixed(4);
