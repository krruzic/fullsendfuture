// The broadcast identity's colours and sponsors as plain data (no DOM, no assets; the tests read it): the network's
// own orange, the player colours, each arena's accent and the made-up sponsors on the ticker (brands.md; their
// logos are public/ui2/brands/<id>.webp, tools/ui2kit.py).
/** The network's own colour (the logo's orange): selection bars, wipes, kickers outside an arena's context. */
export const SIGNAL = "#ff5b14";
/** Player / team colours, in seat order (data/render.json playerColors; the HUD uses the same). */
export const PCOL = ["#2a5cff", "#ff2a2a", "#ffc020", "#30c040"];

/** Each arena's accent: it floods the arena select, the loading card and tints that match's HUD callouts. */
export const ARENA_ACCENT: Record<string, string> = {
  stadium: "#ff6a00",
  melee: "#00c2a8",
  tundra: "#7ccbff",
  atomic: "#b6f000",
  downtown: "#ff5fa2",
  plaza: "#ffc400",
  roadkill: "#ff3b2f",
  dungeon: "#9a7cff",
  hirise: "#2b78ff",
  station: "#e0a030",
  random: "#f2efe8",
  test: SIGNAL,
};

export const BRANDS = [
  ["hypergrip", "Hypergrip racing tyres", "Stick to the future"],
  ["zephyr", "Zephyr Oil", "Smooth as the wind"],
  ["pulse", "Pulse fuel stations", "Fill up. Light up."],
  ["helionex", "Helionex hydrogen", "Clean power, 2049"],
  ["novacola", "Nova Cola", "Taste the supernova"],
  ["zapra", "Zapra energy drink", "Drink the lightning"],
  ["torquebarn", "Torque Barn auto parts", "Parts for every ride"],
  ["stopline", "Stopline brakes", "Stop on a dime"],
  ["thunderpipe", "Thunderpipe exhausts", "Hear it coming"],
  ["bumperguard", "Bumperguard insurance", "Crash happens. We pay."],
  ["kronodyne", "Kronodyne", "Engineered beyond time"],
  ["aerovance", "Aerovance flying cars", "Wings for the road"],
  ["lumenx", "LumenX headlights", "See further"],
  ["glidewax", "Glidewax", "Shine at any speed"],
  ["pitstop49", "Pitstop 49", "In. Out. Win."],
  ["vulcore", "Vulcore tyres", "Forged for speed"],
] as const;
