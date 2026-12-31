// Arenas under a roof that are shut but for windows: where the culler (src/view/cull.ts) may leave out what stands outside unless
// one of them shows it.
import { HALL, HE, HN, PN, VAULT, windowFoot, WINDOWS } from "../sim/arenas/station.ts";
import type { Openings } from "./cullWalk.ts";

/** The hall up to where its vault begins, the platforms up to its floor. The wall's drawn face stands `REVEAL` behind the one
 * that stops the cars (src/sim/arenas/station.ts); each window as the upright box round its arch. */
function station(): Openings {
  const REVEAL = 0.45,
    r = WINDOWS.w / 2;
  return {
    inside: [
      [-HE, 0, -HN, HE, HALL + VAULT.foot - 0.5, HN],
      [-66, -3, -PN, HE, HALL - 0.8, PN],
      [-74, -3, -PN, HE, HALL - 0.8, -30],
    ],
    holes: ([-1, 1] as const).flatMap((side) => {
      const x = -side * (HE + REVEAL);
      const hole = (y0: number, y1: number, n0: number, n1: number) => [x, y0, n0, x, y0, n1, x, y1, n1, x, y1, n0];
      return [
        ...WINDOWS.n.map((n) => hole(HALL + windowFoot(side, n), HALL + WINDOWS.spring + r, n - r, n + r)),
        // (the vault's foot does not quite close with the wall: here and there a pixel of the eaves shows)
        hole(HALL + VAULT.foot - 0.3, HALL + VAULT.foot + 1, -HN, HN),
      ];
    }),
  };
}
export const openingsOf = (arena: string): Openings | null => (arena === "station" ? station() : null);
