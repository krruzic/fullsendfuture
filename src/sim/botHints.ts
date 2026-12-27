// What the CPU drivers can't work out from the drive graph, per arena (src/sim/bot.ts): run-ups to items that hang in
// the air. A run is a straight line held flat out from `from` through `item`, wings shut.
export interface Run {
  item: [number, number, number];
  from: [number, number, number];
}

export const RUNS: Record<string, Run[]> = {
  // the hoop: up the south ramp, over the bunker's roof and off its strip; or back off the north kicker
  // (tools/hoopcheck.ts flies both lines)
  stadium: [
    { item: [0, 12.5, 40], from: [0, 0, -80] },
    { item: [0, 12.5, 40], from: [0, 0, 100] },
  ],
};
