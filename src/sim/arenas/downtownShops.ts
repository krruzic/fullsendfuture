// Downtown's shop rows: the stretch of each block's face its shops stand on, clear of what meets the wall (the streets
// climbing past it, the stone beds in the corners). The rest of the face is the building's own brick. Read by the arena
// (piers, street lamps on the lines between two shops) and by the view (src/view/shopBays.ts: the fronts, their signs
// and awnings, their light).

/** A shop's nominal width (m): whole shops are fitted to a row as the shader does. */
export const SHOP_BAY = 6.25;

export interface ShopRow {
  /** The face: the axis it looks along (its plane at +-`at`, on both sides of the arena for x) and its foot. */
  axis: "x" | "z";
  at: number;
  y: number;
  /** Where the shops start and end: z on the street fronts, |x| on the blocks' south ends. */
  a: number;
  b: number;
}
const LOW: ShopRow = { axis: "x", at: 43, y: 0, a: -118.85, b: -62.05 },
  MID: ShopRow = { axis: "x", at: 43, y: 8, a: -34, b: 37.95 },
  // (the towers' rows end on a line of the windows over them)
  TOP: ShopRow = { axis: "x", at: 43, y: 16, a: 85, b: 117.15 };
export const SHOP_ROWS: ShopRow[] = [
  LOW,
  MID,
  TOP,
  { axis: "z", at: -34, y: 8, a: 43, b: 61.9 },
  { axis: "z", at: 85, y: 16, a: 43, b: 56.5 },
];

/** The lines between a row's shops, its ends included. */
export function shopLines(r: ShopRow): number[] {
  const n = Math.max(1, Math.floor((r.b - r.a) / SHOP_BAY + 0.5));
  return Array.from({ length: n + 1 }, (_, i) => r.a + ((r.b - r.a) * i) / n);
}
export const LOW_LINES = shopLines(LOW),
  MID_LINES = shopLines(MID),
  TOP_LINES = shopLines(TOP);

/** The street lamps' posts on the fronts, each between two shops: z, terrace height. */
export const STREET_LAMPS: [number, number][] = [
  [LOW_LINES[1], 0],
  [LOW_LINES[7], 0],
  [MID_LINES[2], 8],
  [MID_LINES[9], 8],
  [TOP_LINES[1], 16],
  [TOP_LINES[5], 16],
];
