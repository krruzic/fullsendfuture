// What the CPU drivers can't work out from the drive graph, per arena (src/sim/bot.ts): run-ups to items that hang in
// the air. A run is a straight line held flat out from `from` through `item`, wings shut.
export interface Run {
  item: [number, number, number];
  from: [number, number, number];
  /** How far ahead on the line it aims (m; 24): less where the way is narrow and it has to line up sooner. */
  ahead?: number;
}

export const RUNS: Record<string, Run[]> = {
  // the hoop: up the south ramp, over the bunker's roof and off its strip; or back off the north kicker
  // (tools/hoopcheck.ts flies both lines)
  stadium: [
    { item: [0, 12.5, 40], from: [0, 0, -80] },
    { item: [0, 12.5, 40], from: [0, 0, 100] },
  ],
  // the break in the bridge, off either ramp
  dungeon: [
    { item: [0, 7, 0], from: [0, 0, -40], ahead: 10 },
    { item: [0, 7, 0], from: [0, 0, 40], ahead: 10 },
  ],
  // the gap in the gantry, from either mezzanine
  melee: [
    { item: [0, 9.2, 0], from: [0, 6, -42] },
    { item: [0, 9.2, 0], from: [0, 6, 42] },
  ],
  // the north-east pad, off the ring's kicker aimed at it
  atomic: [{ item: [46.7, 9.2, 46.7], from: [17.2, 0, 103.2] }],
  // the lodge's skylight, up either side of the roof
  tundra: [
    { item: [-21, 14, 0], from: [-21, 0, -46] },
    { item: [-21, 14, 0], from: [-21, 0, 46] },
  ],
  // the gap in the flyover, along either span
  roadkill: [
    { item: [0, 18.3, 39], from: [0, 14, 8] },
    { item: [0, 18.3, 39], from: [0, 14, 74] },
  ],
};
