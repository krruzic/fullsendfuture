/** Where each is seen from: position, what it looks at, field of view. */
export const VIEW: Record<string, number[]> = {
  stadium: [70, 14, 78, -20, 9, -30, 68],
  melee: [-92, 9, -60, 30, 5, 30, 68],
  tundra: [-8, 13, -64, 20, 8, 60, 70],
  atomic: [40, 15, 100, -10, 6, 0, 66],
  downtown: [28, 20, 122, -4, 14, 0, 68],
  plaza: [-80, 9, -80, 20, 9, 20, 68],
  roadkill: [-80, 11.6, -20, 30, 10, 10, 68],
  hirise: [40, 28.4, 34, -40, 26, -10, 74],
};
