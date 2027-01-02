// The game's words for its things, one per thing, for every screen, the HUD and the records (no DOM, no assets).
/** The eight weapons on the arenas' spots. */
export const WEAPON_NAMES: Record<string, string> = {
  gatling: "GATLING",
  grenade: "GRENADES",
  missile: "MISSILES",
  sonic: "SONIC",
  mine: "MINES",
  plasma: "PLASMA",
  rocket: "ROCKETS",
  ram: "RAM",
};

/** Everything that can destroy a car, and the power-ups. */
export const THING_NAMES: Record<string, string> = {
  pea: "PEA SHOOTER",
  ...WEAPON_NAMES,
  repair: "REPAIR",
  shield: "SHIELD",
  invis: "INVISIBILITY",
  crash: "CRASH",
  wreck: "WRECK",
  lava: "LAVA",
  ring: "THE RING",
  meteor: "METEOR",
  bomb: "HOT POTATO",
  chain: "CHAIN REACTION",
  ooze: "THE OOZE",
  train: "THE TRAIN",
  slide: "THE AVALANCHE",
  rail: "THIRD RAIL",
};

/** Teams, in team order. */
export const TEAM_NAMES = ["BLUE", "RED", "YELLOW", "GREEN"] as const;

/** Metres a second as the HUD's speedometer reads them. */
export const MPH = 2.237;
