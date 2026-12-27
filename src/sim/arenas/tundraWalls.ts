// Tundra's perimeter (map changes 3): what the long walls are. Along both of them the station's accommodation modules
// stand in a row against a corrugated steel windbreak, one to every 15 m bay between the wall's posts: an orange
// insulated box on a steel sill with snow on its roof, a hatch with its lamp, one window band, one vent, a stencilled
// bay number, always in the same places. The end walls are the bare windbreak. All deco, within 0.3 m of the wall's
// face (kit.ts perimRect has the collision).
import * as dm from "../dmath.ts";
import { Mat, type Prim } from "../arena.ts";
import { deco, named, xf } from "./kit.ts";

const WARM = "#ffd6a0";
/** Takes the cladding's red down to a sun-bleached orange. */
const ORANGE = "#ccd6c4";

/** The modules' centres: x, and which long wall (z = side * hz). The bays behind the tower, its ramp and the
 * quarter-pipe have none. */
export const MODULES: [number, number][] = [-1, 1].flatMap((s) =>
  Array.from({ length: 15 }, (_, i) => -105 + i * 15)
    .filter((x) => (s < 0 ? x < 0 || x > 45 : x < 105))
    .map((x): [number, number] => [x, s]),
);

type B = [number, number, number, number, number, number];
/** A box from its left / bottom edge: u, y, width, height, how far it stands off the wall, from how far. */
const box = ([u, y, w, h, d1, d0]: B, mat: Mat, skin: string, tint?: string): Prim => ({
  t: "box",
  p: [u + w / 2, y + h / 2, (d0 + d1) / 2],
  s: [w, h, d1 - d0],
  mat,
  topMat: mat,
  skin,
  ...(tint ? { tint } : {}),
});

/** Seven strokes: top, upper right, lower right, bottom, lower left, upper left, middle. */
const DIGITS = ["1111110", "0110000", "1101101", "1111001", "0110011", "1011011", "1011111", "1110000", "1111111", "1111011"]; // prettier-ignore
/** Stencilled digits, h high, painted on a face that stands d off the wall; u is the text's left edge. */
function stencil(text: string, u: number, y: number, h: number, d: number): Prim[] {
  const out: Prim[] = [];
  const w = h * 0.52,
    th = h * 0.15,
    g = h * 0.03;
  [...text].forEach((c, i) => {
    const x = u + i * (w + h * 0.24);
    const strokes: [number, number, number, number][] = [
      [th + g, h - th, w - 2 * (th + g), th],
      [w - th, h / 2 + g, th, h / 2 - g],
      [w - th, 0, th, h / 2 - g],
      [th + g, 0, w - 2 * (th + g), th],
      [0, 0, th, h / 2 - g],
      [0, h / 2 + g, th, h / 2 - g],
      [th + g, h / 2 - th / 2, w - 2 * (th + g), th],
    ];
    strokes.forEach(([a, b, sw, sh], k) => {
      if (DIGITS[+c][k] === "1") out.push(box([x + a, y + b, sw, sh, d + 0.02, d - 0.02], Mat.Trim, "stencil"));
    });
  });
  return out;
}

/** A window band w wide and h high in a steel frame, on a face d off the wall. */
export function windowBand(u: number, y: number, w: number, h: number, d: number, panes: number): Prim[] {
  const f = 0.16;
  const out = [
    box([u, y, w, h, d + 0.03, d - 0.05], Mat.Glow, "pane", WARM),
    box([u - f, y - f, w + 2 * f, f, d + 0.12, d - 0.05], Mat.Rail, "modframe"),
    box([u - f, y + h, w + 2 * f, f, d + 0.12, d - 0.05], Mat.Rail, "modframe"),
  ];
  for (let i = 0; i <= panes; i++) {
    const t = i === 0 || i === panes ? f : 0.1;
    const x = i === 0 ? u - f : i === panes ? u + w : u + (w * i) / panes - t / 2;
    out.push(box([x, y, t, h, d + 0.1, d - 0.05], Mat.Rail, "modframe"));
  }
  return out;
}

/** One module, its middle at local x 0, the wall's face at local z 0 (12 m wide, 3 to 9 m up: whole panels). */
function module(n: number): Prim[] {
  const D = 0.16;
  return [
    box([-6, 3, 12, 6, D, -0.1], Mat.Prop, "module", ORANGE),
    // sill and roof edge with their snow, corner posts
    box([-6.15, 2.72, 12.3, 0.28, 0.3, -0.1], Mat.Rail, "modframe"),
    box([-6.15, 9, 12.3, 0.2, 0.3, -0.1], Mat.Rail, "modframe"),
    box([-6.1, 9.2, 12.2, 0.34, 0.29, -0.1], Mat.Trim, "drift"),
    box([-6.12, 3, 0.24, 6, 0.24, -0.1], Mat.Rail, "modframe"),
    box([5.88, 3, 0.24, 6, 0.24, -0.1], Mat.Rail, "modframe"),
    // the hatch, its lamp, the number over it
    box([-5.2, 3.05, 1.7, 2.5, D + 0.08, 0], Mat.Rail, "modframe"),
    box([-5.05, 3.12, 1.4, 2.3, D + 0.12, 0], Mat.Rail, "door"),
    box([-4.75, 5.72, 0.8, 0.2, D + 0.14, 0], Mat.Glow, "pane", WARM),
    ...stencil(String(n).padStart(2, "0"), -5.2, 6.7, 1.35, D),
    // the window band, the snow on its sill
    ...windowBand(-2.6, 5.4, 5.2, 1.5, D, 4),
    box([-2.76, 5.4, 5.52, 0.09, D + 0.14, D], Mat.Trim, "drift"),
    // the vent
    box([3.6, 5.0, 1.8, 2.3, D + 0.06, 0], Mat.Rail, "modframe"),
    box([3.72, 5.12, 1.56, 2.06, D + 0.1, 0], Mat.Rail, "modvent"),
  ];
}

export function stationWalls(hz: number): Prim[] {
  return named(
    "station wall",
    MODULES.flatMap(([x, s], i) => deco(xf(module(i + 1), x, 0, s * hz, s > 0 ? 180 : 0))),
  );
}

/** The judges' booth: a cabin of the same make on the roof at (x, y, z), windows on all four sides. */
export function booth(x: number, y: number, z: number): Prim[] {
  const out: Prim[] = [{ t: "box", p: [0, 1.5, 0], s: [6, 3, 6], mat: Mat.Prop, skin: "module", tint: ORANGE }];
  for (let i = 0; i < 4; i++)
    out.push(
      ...xf(windowBand(-2.4, 1.1, 4.8, 1.2, 0, 3), 3 * dm.sin((i * Math.PI) / 2), 0, 3 * dm.cos((i * Math.PI) / 2), i * 90), // prettier-ignore
    );
  out.push({ t: "box", p: [0, 3.12, 0], s: [6.8, 0.24, 6.8], mat: Mat.Trim, skin: "modroof" });
  return named("station wall", deco(xf(out, x, y, z)));
}
