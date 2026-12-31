// The windows of Downtown's street wall (src/sim/arenas/downtownWall.ts) as panes with rooms behind them (interiors.ts). The
// arena's shader paints each storey from a sheet of its brick (arenaView.ts building()); its dice are thrown again here, so a
// window is lit where the sheet's was and stands exactly in the frame painted round it.
import { WALL_BUILDINGS, wallAt, type WallBuilding } from "../sim/arenas/downtownWall.ts";
import { Interiors, type Room, roomOf, Tone } from "./interiors.ts";
import { h21 } from "./shopPick.ts";

const f = Math.fround;
/** The sheets (1024 px = one bay of 4 m): a sash window's four lights, twice; a warehouse's steel window. */
const PX = 1024;
const SASH = [
  [173, 252],
  [260, 340],
];
const SASH_ROWS = [
  [291, 490],
  [509, 705],
];
const STEEL = { x: [180, 844], y: [220, 804] };
const STOREY = 4;

/** What the arena's shader puts at the ground there (data/textures.json arenas.downtown.facade.ground). */
const groundAt = (x: number, z: number) => (Math.abs(x) > 43 ? (z < -34 ? 8 : 16) : z < 0 ? 0 : 16);
const OUT = { e: [-1, 0], w: [1, 0], n: [0, -1], s: [0, 1] } as const;

/** Which of the sheet's windows, left and right, have what light: 0 none, 1 a bulb, 2 a lamp, 3 a television. */
const LIGHTS: Record<number, [number, number]> = { 1: [1, 0], 2: [2, 3], 3: [0, 0], 4: [1, 2], 5: [3, 1] };
const FLATS: Record<number, string[]> = {
  0: ["bedroom", "dining", "oldkitchen", "living", "study", "kitchen"],
  1: ["hall", "oldkitchen", "kitchen", "dining"],
  2: ["living", "bedroom", "study", "dining"],
  3: ["tv"],
};
const LOFTS = ["workshop", "store", "sewing", "print", "studio"];

export function downtownWindows(): Interiors {
  const out = new Interiors("wall");
  WALL_BUILDINGS.forEach((q, i) => {
    if (q.blank || q.kind === "gable") return;
    building(out, q, q.ground > 0 && i % 2 ? 0.18 : 0);
  });
  return out;
}

function building(out: Interiors, q: WallBuilding, back: number): void {
  const [nx, nz] = OUT[q.side];
  // (the shader's u along the wall, and the end its bays are counted from)
  const turned = q.side === "e" || q.side === "s",
    lo = turned ? -q.b : q.a,
    hi = turned ? -q.a : q.b;
  const W = hi - lo,
    bays = Math.max(1, Math.floor(W / STOREY + 0.5)),
    cw = W / bays;
  if (W < 5.5) return;
  const rb = h21(f(f(lo * 0.37) + 3), f(f(hi * 0.37) + 3)),
    share = 0.3 + 0.35 * rb;
  for (let k = 0; k < bays; k++) {
    const u = hi - k * cw,
      [x, z] = wallAt(q.side, turned ? -u : u, -back);
    const mid = wallAt(q.side, turned ? -(u - cw / 2) : u - cw / 2, 0);
    const ground = Math.floor(groundAt(mid[0], mid[1]) / STOREY + 0.01);
    for (let s = ground + 1; s < q.n; s++) {
      const h = h21(k + f(lo * 0.173 + 17), s + f(hi * 0.311));
      const dice = (n: number) => h21(k * 3.1 + n * 7.7 + lo, s * 5.3 + n);
      const room = (at: number, w: number, name: string, lit: number, tone: number): Room => ({
        // (each window looks into a room of its own; how far it goes behind the next one nobody can tell)
        o: [x + nz * (at - w / 2), s * STOREY + 0.35, z - nx * (at - w / 2)],
        a: [nz, 0, -nx],
        n: [nx, 0, nz],
        w,
        h: 3.3,
        d: 4.2,
        ...roomOf("wall", name),
        flip: dice(3) < 0.5,
        lit,
        tone,
      });
      const m = (px: number) => (px / PX) * cw,
        up = (px: number) => (1 - px / PX) * STOREY - 0.35;
      if (q.kind === "warehouse") {
        const [x0, x1] = STEEL.x,
          on = h < share;
        const r = room(cw / 2, cw - 0.1, LOFTS[Math.floor(dice(1) * LOFTS.length)], on ? 0.7 + 0.5 * dice(2) : 0.03, on && dice(4) < 0.3 ? Tone.Cool : Tone.Warm); // prettier-ignore
        const at = r.w / 2 - cw / 2;
        out.pane(r, m(x0) + at, up(STEEL.y[1]), m(x1) + at, up(STEEL.y[0]), 0.015, { bars: [6, 5] });
        continue;
      }
      const kind = h < share ? (h < share * 0.3 ? 1 : h < share * 0.55 ? 2 : h < share * 0.85 ? 4 : 5) : 3;
      LIGHTS[kind].forEach((light, side) => {
        const names = FLATS[light],
          dx = side * 512,
          c = m((SASH[0][0] + SASH[1][1]) / 2 + dx),
          w = 3.4;
        const r = room(c, w, names[Math.floor(dice(5 + side) * names.length)], light === 0 ? 0.03 : light === 3 ? 0.8 : 1, light === 3 ? Tone.Tv : Tone.Warm); // prettier-ignore
        // (a blind over the upper sash, in some to the sill)
        const b = dice(9 + side),
          blind = b < 0.55 ? 0 : b < 0.9 ? 0.3 + 1.2 * (b - 0.55) : 1.62;
        const top = up(SASH_ROWS[0][0]);
        for (const [y0, y1] of SASH_ROWS)
          for (const [p0, p1] of SASH)
            out.pane(r, m(p0 + dx) - c + w / 2, up(y1), m(p1 + dx) - c + w / 2, up(y0), 0.015, {
              blind: Math.max(0, blind - (top - up(y0))),
            });
      });
    }
  }
}
