// East of the Station (stationOut.ts): the goods yard with its sidings, sheds, water tower and fences; the grain elevators on
// their own siding with their bins, driveways and office; the farms, fields and shelter belts of the prairie behind.
import type { Body } from "../parkedAt.ts";
import type { CityCar } from "./cityCars.ts";
import { as } from "./envTex.ts";
import { mul, type Lamp, type Spark, type V3 } from "./kit.ts";
import { casement, Face, letters, mould, rgb, surround, wall, type Hole, type Site } from "./masonry.ts";
import { GLASS } from "./panes.ts";
import { treeCard } from "./ranges.ts";
import { G } from "./stationShell.ts";
import ART from "../../../data/stationtrain.json" with { type: "json" };

const IRON = as("steel", rgb("#23282c")),
  RUST = as("steel", rgb("#5c3a28")),
  RAIL = as("steel", rgb("#6e6560")),
  TIMBER = as("timber", rgb("#4a3a2c")),
  BRICK = as("brick", rgb("#8a5240")),
  STONE = as("render", rgb("#b5a78c")),
  FELT = as("felt", rgb("#4a443e")),
  WHITE = as("timber", rgb("#d8d2c0")),
  CONC = as("concrete", rgb("#8f8a80"));
const WARM: V3 = [1, 0.8, 0.52];

export interface Yard {
  site: Site;
  /** Painted coach sides (the trains' own atlas): corners, the cell, the part of it, how much its windows glow, the way it looks. */
  coach: (p: V3[], cell: number[], part: number[], glow: number, out: V3) => void;
  lights: Spark[];
  lamps: Lamp[];
  cars: CityCar[];
  lite: boolean;
  R: () => number;
}
const X0 = -96,
  X1 = -232;
/** The sidings, from the terminal out; the elevators' own. */
const TRACKS = Array.from({ length: 11 }, (_, i) => X0 - 7 - i * 11.4);
const SPUR = -281;

export function yard(o: Yard): (() => void)[] {
  return [ground, stock, sheds, furniture, elevators, prairie].map((f) => () => f(o));
}

/** Track: a bank of ballast, sleepers, two rails. */
function track(o: Yard, x: number, z0: number, z1: number, close: [number, number]): void {
  const { b } = o.site;
  const bal = as("gravel", rgb("#8a8278"));
  const y = G + 0.2;
  for (let z = z0; z < z1 - 1; z += (z1 - z0) / 4)
    b.quad(
      [x - 1.6, y, z],
      [x + 1.6, y, z],
      [x + 1.6, y, z + (z1 - z0) / 4],
      [x - 1.6, y, z + (z1 - z0) / 4],
      bal,
      [0, 1, 0],
      { sub: 12 },
    );
  for (const s of [-1, 1])
    b.quad(
      [x + s * 1.6, y, z0],
      [x + s * 1.6, y, z1],
      [x + s * 2.5, G - 0.04, z1],
      [x + s * 2.5, G - 0.04, z0],
      bal,
      [s, 1, 0],
      { sub: 60 },
    );
  for (const g of [-0.72, 0.72])
    b.box(x + g, y + 0.1, (z0 + z1) / 2, 0.09, 0.15, z1 - z0, 0, RAIL, { faces: "xXY", sub: 90 });
  if (o.lite) return;
  for (let z = Math.max(z0, close[0]); z < Math.min(z1, close[1]); z += 1.9 + (z < -60 ? 1.2 : 0))
    b.box(x, y - 0.02, z, 2.6, 0.13, 0.28, 0, TIMBER, { faces: "Yz", sub: 90 });
}

function ground(o: Yard): void {
  const { b } = o.site;
  const { R, lite } = o;
  const flat = (x0: number, x1: number, z0: number, z1: number, y: number, c: V3, sub = 30) =>
    b.quad([x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1], c, [0, 1, 0], { sub });
  // the goods apron along the terminal: concrete slabs, a drain, a yellow line, the kerb down to the yard
  flat(X0, -78.4, -84, 118, G, as("apron", rgb("#86817a")), 18);
  flat(X0, -78.4, -420, -84, G - 0.02, as("yard", rgb("#6c6860")), 40);
  b.box(X0 + 0.2, G - 0.3, 17, 0.5, 0.42, 202, 0, CONC, { sub: 30 });
  flat(X0 + 1.0, X0 + 1.22, -84, 118, G + 0.012, as("none", rgb("#b48a20")), 60);
  b.box(-88, G + 0.005, 17, 0.5, 0.02, 200, 0, IRON, { faces: "Y", sub: 60 });
  // the yard: cinders, worn paths of finer grit between the roads
  const cinder = as("yard", rgb("#6e675e"));
  flat(X1 - 6, X0, -420, -192, G - 0.06, cinder, 34);
  for (let z = -192; z < 118; z += 62)
    for (const [a, c] of [
      [X1 - 6, -167],
      [-167, X0],
    ])
      flat(a, c, z, z + 62, G - 0.06, cinder, lite ? 20 : 9);
  for (const [i, x] of TRACKS.entries()) {
    track(o, x, -420, 113, [-190, 113]);
    if (i % 2 === 0) flat(x - 6.9, x - 4.4, -400 + R() * 60, 112, G - 0.045, as("gravel", rgb("#756c60")), 60);
    // the buffers: a frame of old rails, a red beam
    for (const s of [-0.72, 0.72])
      (b.bar([x + s, G + 0.2, 111.4], [x + s, G + 1.5, 113.2], 0.09, RUST),
        b.bar([x + s, G + 0.2, 115], [x + s, G + 1.5, 113.2], 0.09, RUST));
    b.box(x, G + 1.05, 112.9, 2.5, 0.42, 0.34, 0, as("timber", rgb("#9a2a20")));
  }
  // a service road with a boarded crossing
  const road = (TRACKS[4] + TRACKS[5]) / 2;
  flat(road - 2.7, road + 2.7, -420, 118, G - 0.03, as("asphalt", rgb("#4c4c4e")), 40);
  for (const x of TRACKS) b.box(x, G + 0.2, 62, 5.6, 0.17, 5, 0, as("timber", rgb("#6a5844")), { sub: 20 });
  flat(X1, X0, 59.6, 64.4, G - 0.025, as("asphalt", rgb("#4c4c4e")), 40);
  // connections: one road running over into the next
  for (const [i, j, z] of [
    [0, 1, 74],
    [2, 1, 30],
    [3, 4, 80],
    [6, 5, 20],
    [7, 8, 70],
  ] as [number, number, number][]) {
    const [xa, xb] = [TRACKS[i], TRACKS[j]];
    for (const g of [-0.72, 0.72]) b.bar([xa + g, G + 0.38, z], [xb + g, G + 0.38, z - 42], 0.07, RAIL);
    if (!lite)
      for (let k = 1; k < 20; k++)
        b.box(
          xa + ((xb - xa) * k) / 20,
          G + 0.17,
          z - (42 * k) / 20,
          2.7,
          0.13,
          0.28,
          0.26 * Math.sign(xb - xa),
          TIMBER,
          { faces: "Yz", sub: 90 },
        );
    // its lever and lamp
    b.box(xa + 2.3, G, z + 1, 0.4, 0.5, 0.5, 0, IRON);
    b.bar([xa + 2.3, G + 0.5, z + 1], [xa + 2.7, G + 1.3, z + 1], 0.04, as("steel", rgb("#d8d0c0")));
  }
  // weeds, oil, ash where nobody goes
  for (let i = 0; i < (lite ? 12 : 60); i++) {
    const x = X1 + R() * 130,
      z = -300 + R() * 400,
      w = 1 + R() * 3.4,
      l = 2 + R() * 9;
    if (TRACKS.some((t) => Math.abs(t - x) < 2.4 + w / 2) || Math.abs(x - road) < 4 + w / 2) continue;
    flat(
      x - w / 2,
      x + w / 2,
      z - l / 2,
      z + l / 2,
      G - 0.02,
      i % 3 ? as("grass", rgb(["#7c7848", "#8c7c4a", "#5c6438"][i % 3])) : as("asphalt", rgb("#282624")),
    );
  }
}

// ── rolling stock ──
function bogie(o: Yard, x: number, z: number): void {
  const { b } = o.site;
  b.box(x, G + 0.55, z, 2.1, 0.35, 2.6, 0, IRON, { faces: "xXzZ" });
  // (the discs of its wheels, as eight-sided plates: three quads a wheel)
  for (const dz of [-0.9, 0.9])
    for (const s of [-1, 1]) {
      const f = new Face(o.site, x + s * 0.8, z + dz, s, 0),
        y = G + 0.81,
        [r, q] = [0.45, 0.187];
      f.rect(-r, r, y - q, y + q, 0.07, RUST);
      for (const e of [-1, 1])
        f.quad(
          [-r, y + e * q, 0.07],
          [r, y + e * q, 0.07],
          [q, y + e * r, 0.07],
          [-q, y + e * r, 0.07],
          RUST,
          [0, 0, 1],
        );
      if (!o.lite && z > -60) f.box(-0.14, 0.14, y - 0.14, y + 0.14, 0.07, 0.2, IRON);
    }
}
function car(o: Yard, x: number, z: number, len: number, kind: number, col: V3, far: boolean): void {
  const { b } = o.site;
  const y = G + 1.25,
    w = 2.9;
  bogie(o, x, z - len * 0.34);
  bogie(o, x, z + len * 0.34);
  b.box(x, y - 0.25, z, 2.5, 0.28, len, 0, IRON, { faces: "xXzZ", sub: 40 });
  for (const s of [-1, 1]) b.box(x, y - 0.2, z + s * (len / 2 + 0.25), 0.3, 0.3, 0.6, 0, IRON);
  const sides = [-1, 1].map((s) => new Face(o.site, x + (s * w) / 2, z, s, 0));
  if (kind === 0) {
    // a boxcar: a sliding door on its rail, ribs, ladders at the corners, a walk on the roof
    const h = 3.3;
    b.box(x, y, z, w, h, len, 0, as("clad", col), { faces: "xXzZ", sub: 40 });
    for (const s of [-1, 1]) b.quad([x + (s * w) / 2 + s * 0.08, y + h, z - len / 2], [x + (s * w) / 2 + s * 0.08, y + h, z + len / 2], [x, y + h + 0.45, z + len / 2], [x, y + h + 0.45, z - len / 2], as("galv", mul(rgb("#8a8680"), 0.8)), [s, 2, 0], { sub: 40 }); // prettier-ignore
    for (const f of sides) {
      f.box(-1.7, 1.7, y + 0.1, y + h - 0.25, 0, 0.12, as("clad", mul(col, 0.82)), { sub: 40 });
      f.box(-3.4, 3.4, y + h - 0.25, y + h - 0.13, 0, 0.18, IRON);
      if (far) continue;
      f.box(-1.55, -1.42, y + 0.9, y + 1.9, 0.12, 0.2, as("steel", rgb("#c8c0a8")));
      for (const u of [-len / 2 + 0.2, len / 2 - 0.75]) {
        for (const e of [0, 0.5]) f.box(u + e, u + e + 0.05, y - 0.2, y + h, 0.08, 0.13, IRON, {}, "flr");
        for (let k = 0; k < 8; k++) f.box(u, u + 0.55, y + k * 0.42, y + k * 0.42 + 0.05, 0.08, 0.13, IRON, {}, "ft");
      }
      letters(f, "MERIDIAN", -len * 0.3, y + 2.2, 0.5, 3.2, 0.02, 0.01, as("none", rgb("#d8cfb4")));
      letters(
        f,
        String([2049, 1274, 4919, 7217][Math.abs(Math.round(z)) % 4]),
        len * 0.3,
        y + 1.5,
        0.42,
        2.2,
        0.02,
        0.01,
        as("none", rgb("#d8cfb4")),
      );
    }
    b.box(x, y + h + 0.45, z, 0.6, 0.06, len - 0.4, 0, TIMBER, { faces: "Y", sub: 40 });
  } else if (kind === 1) {
    // a tank car: straps, a dome with a hatch, a rail, a ladder
    const c = y + 1.55,
      r = 1.42;
    b.tube([x, c, z - len / 2 + 0.7], [x, c, z + len / 2 - 0.7], r, far ? 10 : 22, as("tank", col));
    for (const s of [-1, 1]) {
      const e = z + s * (len / 2 - 0.7);
      for (let k = 0; k < 10; k++) {
        const [a, q] = [(k / 10) * Math.PI * 2, ((k + 1) / 10) * Math.PI * 2];
        b.quad(
          [x, c, e + s * 0.45],
          [x + Math.cos(a) * r, c + Math.sin(a) * r, e],
          [x + Math.cos(q) * r, c + Math.sin(q) * r, e],
          [x, c, e + s * 0.45],
          as("tank", col),
          [0, 0, s],
        );
      }
    }
    b.lathe(x, z, [[0.75, c + r - 0.12], [0.75, c + r + 0.5], [0.5, c + r + 0.62], [0.05, c + r + 0.66]], 10, as("tank", col)); // prettier-ignore
    if (!far) {
      for (const dz of [-len * 0.3, 0, len * 0.3])
        for (let k = 0; k < 8; k++) {
          const [a, q] = [(k / 8) * Math.PI, ((k + 1) / 8) * Math.PI];
          b.bar(
            [x + Math.cos(a) * (r + 0.03), c + Math.sin(a) * (r + 0.03), z + dz + 1.1],
            [x + Math.cos(q) * (r + 0.03), c + Math.sin(q) * (r + 0.03), z + dz + 1.1],
            0.05,
            IRON,
          );
        }
      for (const f of sides) {
        for (const e of [-0.25, 0.25]) f.box(e - 0.03, e + 0.03, y - 0.3, y + 3, 0.04, 0.1, IRON, {}, "flr");
        for (let k = 0; k < 8; k++) f.box(-0.25, 0.25, y + k * 0.38, y + k * 0.38 + 0.05, 0.04, 0.1, IRON, {}, "ft");
        for (let u = -len / 2 + 1; u < len / 2; u += 2.4) f.box(u, u + 0.05, y, y + 1, 0, 0.05, IRON, {}, "flr");
        f.box(-len / 2 + 0.8, len / 2 - 0.8, y + 0.95, y + 1, 0, 0.05, IRON);
      }
    }
  } else {
    // a grain hopper: round-shouldered, two chutes under it, a trough along its top
    const h = 3.1,
      e = len / 2;
    const prof: [number, number][] = [[w / 2, 0], [w / 2 + 0.12, 1.2], [w / 2, 2.2], [w / 2 - 0.55, h], [0, h + 0.1]]; // prettier-ignore
    const c = as("tank", col);
    for (const s of [-1, 1]) {
      for (let k = 0; k < prof.length - 1; k++) {
        const [[a, y0], [q, y1]] = [prof[k], prof[k + 1]];
        b.quad(
          [x + s * a, y + y0, z - e + 1.6],
          [x + s * a, y + y0, z + e - 1.6],
          [x + s * q, y + y1, z + e - 1.6],
          [x + s * q, y + y1, z - e + 1.6],
          c,
          [s, k > 1 ? 1 : 0, 0],
          { sub: 40 },
        );
        for (const t of [-1, 1]) b.quad([x + s * a, y + y0, z + t * (e - 1.6)], [x + s * q, y + y1, z + t * (e - 1.6)], [x + s * q * 0.9, y + Math.max(y1, 0.9), z + t * (e - (y1 > 1.5 ? 0.9 : 1.4))], [x + s * a * 0.9, y + Math.max(y0, 0.9), z + t * (e - (y0 > 1.5 ? 0.9 : 1.4))], c, [0, 0.2, t]); // prettier-ignore
      }
    }
    for (const t of [-1, 1]) b.box(x, y + 0.9, z + t * (e - 1), w * 0.86, 2.2, 0.1, 0, c, { faces: "zZ" });
    for (const dz of [-len * 0.13, len * 0.13])
      for (const s of [-1, 1])
        b.quad(
          [x - 1.2, y, z + dz + s * 1.6],
          [x + 1.2, y, z + dz + s * 1.6],
          [x + 0.4, G + 0.6, z + dz + s * 0.3],
          [x - 0.4, G + 0.6, z + dz + s * 0.3],
          c,
          [0, -0.3, s],
        );
    b.box(x, y + h + 0.1, z, 0.9, 0.22, len - 3.4, 0, as("galv", rgb("#8c8880")), { sub: 40 });
    if (!far) {
      for (const f of sides) {
        for (let u = -e + 2; u < e - 1.6; u += 1.5) f.box(u, u + 0.08, y, y + 2.1, 0, 0.18, c, {}, "flr");
        letters(
          f,
          "WHEAT KINGS",
          0,
          y + 1.35,
          0.62,
          7.5,
          0.2,
          0.01,
          as("none", rgb(col[1] > 0.2 ? "#5a2a1c" : "#efe4c4")),
        );
      }
    }
  }
}
function coach(o: Yard, x: number, z: number, len: number, variant: number, far: boolean): void {
  const { b } = o.site;
  const V = (v: number) => (variant * (ART.side + 4) + v * (ART.side - 2)) / ART.h;
  const cell = [0.001, V(0), 0.999, V(1)];
  const y0 = G + 1.1,
    ys = y0 + 2.6,
    yt = ys + 1,
    w = 1.6,
    c0 = 0.1952;
  for (const s of [-1, 1]) {
    const [a, d] = s > 0 ? [z + len / 2, z - len / 2] : [z - len / 2, z + len / 2];
    o.coach([[x + s * w, y0, a], [x + s * w, y0, d], [x + s * w, ys, d], [x + s * w, ys, a]], cell, [0, c0, 1, 1], 1, [s, 0, 0]); // prettier-ignore
    o.coach([[x + s * w, ys, a], [x + s * w, ys, d], [x + s * 0.5, yt, d], [x + s * 0.5, yt, a]], cell, [0, 0, 1, c0], 0, [s * 0.5, 1, 0]); // prettier-ignore
  }
  b.box(x, yt - 0.05, z, 1.02, 0.08, len, 0, as("steel", rgb("#8a8880")), { faces: "Y", sub: 40 });
  b.box(x, y0 - 0.45, z, 2.2, 0.5, len * 0.42, 0, IRON, { faces: "xXzZ" });
  for (const s of [-1, 1]) {
    // the end: a door with a light in it, a diaphragm, a tail lamp
    const f = new Face(o.site, x, z + (s * len) / 2, 0, s);
    f.rect(-1.55, 1.55, y0, y0 + 2.6, 0, as("steel", rgb("#8f8c84")));
    f.quad(
      [-1.55, y0 + 2.6, 0],
      [1.55, y0 + 2.6, 0],
      [0.5, yt, 0],
      [-0.5, yt, 0],
      as("steel", rgb("#8f8c84")),
      [0, 0, 1],
    );
    f.box(-0.55, 0.55, y0, y0 + 2.35, 0, 0.35, as("clad", rgb("#2a2a2c")));
    if (!far) f.box(-0.3, 0.3, y0 + 1.3, y0 + 1.95, 0.35, 0.37, as("none", [0.3, 0.22, 0.12]), { lit: 1 }, "f");
    b.box(x, G + 0.95, z + s * (len / 2 + 0.3), 0.3, 0.3, 0.6, 0, IRON);
  }
  if (!far) for (let u = -len / 2 + 2; u < len / 2; u += 3.4) b.lathe(x, z + u, [[0.22, yt], [0.22, yt + 0.16], [0.05, yt + 0.24]], 6, as("steel", rgb("#77746e"))); // prettier-ignore
  bogie(o, x, z - len * 0.35);
  bogie(o, x, z + len * 0.35);
}
function stock(o: Yard): void {
  const { R } = o;
  const paint = ["#7a3222", "#8a7234", "#34566a", "#47663f", "#96562a", "#77705f", "#5a2c2c"].map(rgb);
  for (const [i, x] of TRACKS.entries()) {
    let z = (o.lite ? -160 : -300) + R() * 40;
    while (z < 90) {
      const kind = i % 3,
        len = kind === 0 ? 21 : 15.4;
      const at = z + len / 2;
      // (nothing stands on the crossing, or where two roads join)
      if (R() < 0.17 || (at > 44 && at < 74 + len / 2)) {
        z += at > 44 && at < 82 ? 24 : 16 + R() * 40;
        continue;
      }
      if (at + len / 2 > 109) break;
      const far = at < -70 || i > 6;
      if (kind === 0) coach(o, x, at, len - 1, Math.floor(R() * 2), far);
      else
        car(
          o,
          x,
          at,
          len - 1.3,
          kind === 2 && R() < 0.6 ? 2 : R() < 0.35 ? 1 : 0,
          paint[Math.floor(R() * paint.length)],
          far,
        );
      z += len;
    }
  }
}

/** A pitched roof over a rectangle (ridge along z or x), with eaves and verge boards. */
function gable(
  s: Site,
  x: number,
  z: number,
  w: number,
  d: number,
  y: number,
  rise: number,
  along: "x" | "z",
  col: V3,
  wallCol: V3,
  over = 0.5,
): void {
  const f = along === "z" ? new Face(s, x, z, 0, 1) : new Face(s, x, z, 1, 0);
  const [hw, hd] = along === "z" ? [w / 2, d / 2] : [d / 2, w / 2];
  const drop = (rise * over) / hw;
  for (const q of [-1, 1]) {
    f.quad(
      [q * (hw + over), y - drop, -hd - over],
      [q * (hw + over), y - drop, hd + over],
      [0, y + rise, hd + over],
      [0, y + rise, -hd - over],
      col,
      [q * rise, hw, 0],
      { sub: 12 },
    );
    f.quad(
      [q * (hw + over), y - drop - 0.02, -hd - over],
      [q * (hw + over), y - drop - 0.02, hd + over],
      [0, y + rise - 0.16, hd + over],
      [0, y + rise - 0.16, -hd - over],
      WHITE,
      [-q * rise, -hw, 0],
      { sub: 40 },
    );
    for (const e of [-1, 1]) {
      f.quad([q * hw, y, e * hd], [0, y, e * hd], [0, y + rise, e * hd], [q * hw, y + 0.01, e * hd], wallCol, [
        0,
        0,
        e,
      ]);
      f.quad(
        [q * (hw + over), y - drop - 0.28, e * (hd + over)],
        [0, y + rise - 0.28, e * (hd + over)],
        [0, y + rise + 0.03, e * (hd + over)],
        [q * (hw + over), y - drop + 0.03, e * (hd + over)],
        WHITE,
        [0, 0, e],
      );
    }
    f.quad(
      [q * (hw + over), y - drop - 0.24, -hd - over],
      [q * (hw + over), y - drop - 0.24, hd + over],
      [q * (hw + over), y - drop + 0.02, hd + over],
      [q * (hw + over), y - drop + 0.02, -hd - over],
      WHITE,
      [q, 0, 0],
      { sub: 40 },
    );
  }
}
/** Four walls with openings (by side: +z, +x, -z, -x), a room's inside with a lamp in it. */
function house4(
  o: Yard,
  x: number,
  z: number,
  w: number,
  d: number,
  y0: number,
  y1: number,
  holes: Hole[][],
  col: V3,
  trim: V3,
  look: { h?: number },
  glass = true,
  lit = 1,
): Face[] {
  const { b } = o.site;
  const sides: [number, number][] = [[0, 1], [1, 0], [0, -1], [-1, 0]]; // prettier-ignore
  const faces = sides.map(([nx, nz]) => new Face(o.site, x + (nx * w) / 2, z + (nz * d) / 2, nx, nz));
  faces.forEach((f, i) => {
    const hw = (i % 2 ? d : w) / 2;
    wall(f, -hw, hw, y0, y1, 0, 0.3, holes[i], col, trim, look, 8);
    for (const h of holes[i]) {
      surround(f, h, 0.18, 0, 0.09, trim, {}, 8);
      if (glass && h.head - h.foot < 6)
        casement(f, h, -0.2, trim, { cols: 2, step: 1, bar: 0.05, glass: GLASS.clear, K: 8, fan: 4 });
    }
    // the room: its far wall an arm's length in from the opposite one
    if (!holes[i].length) return;
    b.shade = 0.28;
    f.rect(-hw + 0.3, hw - 0.3, y0, y1, -(i % 2 ? w : d) + 0.4, as("render", rgb("#b8a27c")), { lit: 0.75 * lit });
    b.shade = 1;
  });
  b.shade = 0.28;
  b.quad(
    [x - w / 2, y0 + 0.05, z - d / 2],
    [x + w / 2, y0 + 0.05, z - d / 2],
    [x + w / 2, y0 + 0.05, z + d / 2],
    [x - w / 2, y0 + 0.05, z + d / 2],
    as("timber", rgb("#6a5238")),
    [0, 1, 0],
    { lit: 0.5 * lit },
  );
  b.shade = 1;
  return faces;
}

function sheds(o: Yard): void {
  const { b, g } = o.site;
  const { lite, lights, lamps } = o;
  // ── the goods shed: brick, arched doors along a loading dock, a slated roof with a glazed ridge ──
  {
    const [x, z, w, d] = [-152, 128, 86, 17];
    const H = 7.6,
      y0 = G,
      y1 = G + H;
    const doors = [-33, -20, -7, 7, 20, 33].map((c): Hole => ({ c, w: 5, foot: G + 1.2, head: G + 4.4, arch: true }));
    const wins = [-26.5, -13.5, 0, 13.5, 26.5].map((c): Hole => ({
      c,
      w: 1.5,
      foot: G + 3,
      head: G + 5.6,
      arch: true,
    }));
    const end: Hole[] = [-4.6, 0, 4.6].map((c) => ({ c, w: 1.7, foot: G + 2.6, head: G + 5.4, arch: true }));
    const back = [...doors.map((h) => h.c), ...wins.map((h) => h.c)].sort((p, q) => p - q).map((c): Hole => ({ c, w: 1.7, foot: G + 3, head: G + 5.6, arch: true })); // prettier-ignore
    const f = house4(o, x, z, w, d, y0, y1, [back, end, [...doors, ...wins], end], BRICK, STONE, {}, true, 1);
    for (const h of doors) {
      // sliding leaves, some of them open on the floor inside, with crates on it
      const open = Math.round(h.c) % 3 === 0;
      f[2].box(
        h.c - 2.4 + (open ? -2.2 : 0),
        h.c + 0.05 + (open ? -2.2 : 0),
        G + 1.25,
        G + 5.9,
        open ? 0.1 : -0.25,
        open ? 0.24 : -0.14,
        as("timber", rgb("#3f5a46")),
        {},
        "flr",
      );
      if (!open) f[2].box(h.c - 0.05, h.c + 2.4, G + 1.25, G + 5.9, -0.25, -0.14, as("timber", rgb("#3f5a46")), {}, "f");
      else for (const [u, y, q] of [[0.4, 0, 1], [1.5, 0, 0.8], [0.7, 1, 0.8]]) f[2].box(h.c + u - q / 2, h.c + u + q / 2, G + 1.2 + y, G + 1.2 + y + q, -2.4, -2.4 + q, as("timber", rgb("#a07c50"))); // prettier-ignore
    }
    for (const u of [-42.4, -26.5 + 3.2, -13.5 + 3.2, 13.5 - 3.2, 26.5 - 3.2, 42.4])
      for (const q of [0, 2]) f[q].box(u - 0.45, u + 0.45, G, y1, 0, 0.3, BRICK, {}, "flr");
    b.box(x, G, 116.6, 88, 1.2, 5.8, 0, CONC, { sub: 14 });
    b.box(x, G + 1.2, 113.85, 88, 0.14, 0.35, 0, as("none", rgb("#b48a20")), { sub: 60 });
    mould(b, { x0: x - w / 2, x1: x + w / 2, z0: z - d / 2, z1: z + d / 2 }, [[0, y1 - 0.5], [0.25, y1 - 0.3], [0.25, y1], [0.5, y1 + 0.1], [0, y1 + 0.1]], STONE, {}); // prettier-ignore
    gable(o.site, x, z, w, d, y1, 4, "x", FELT, BRICK, 0.9);
    letters(f[2], "MERIDIAN GOODS", 0, G + 6.35, 0.95, 24, 0.02, 0.1, as("none", rgb("#e6dcc0")), { lit: 0.5 });
    // the awning over the dock, on iron brackets
    f[2].quad(
      [-43, y1 - 0.9, 0.1],
      [43, y1 - 0.9, 0.1],
      [43, y1 - 1.6, 4.4],
      [-43, y1 - 1.6, 4.4],
      as("clad", rgb("#5a6a62")),
      [0, 1, 0.2],
      { sub: 12 },
    );
    f[2].quad(
      [-43, y1 - 0.95, 0.1],
      [43, y1 - 0.95, 0.1],
      [43, y1 - 1.65, 4.4],
      [-43, y1 - 1.65, 4.4],
      as("clad", rgb("#8a9088")),
      [0, -1, -0.2],
      { sub: 12 },
    );
    for (let u = -42; u <= 42; u += 12) {
      f[2].b.bar(f[2].P(u, y1 - 3, 0), f[2].P(u, y1 - 1.55, 4), 0.09, IRON);
      const p = f[2].P(u + 6, y1 - 2.2, 2.6);
      if (u < 40) (b.lathe(p[0], p[2], [[0.36, p[1]], [0.1, p[1] + 0.35]], 8, IRON), b.lathe(p[0], p[2], [[0.05, p[1] - 0.12], [0.16, p[1]]], 6, mul(WARM, 2), { emit: true }), lamps.push({ p: [p[0], p[1] - 0.3, p[2]], col: mul(WARM, 2.6), r: 3.4 }), lights.push({ p0: [p[0], p[1] - 0.1, p[2]], col: mul(WARM, 0.8), size: 1 })); // prettier-ignore
    }
    for (let i = 0; i < 12; i++)
      b.box(
        x - 38 + i * 6.7 + o.R() * 2,
        G + 1.2,
        115.6 + o.R() * 2,
        0.8 + o.R(),
        0.7 + o.R() * 0.8,
        0.9,
        o.R(),
        as("timber", rgb(i % 2 ? "#a07c50" : "#7c6240")),
      );
    // behind it a yard for lorries
    b.quad(
      [-200, G - 0.01, 136.5],
      [-104, G - 0.01, 136.5],
      [-104, G - 0.01, 134],
      [-200, G - 0.01, 134],
      CONC,
      [0, 1, 0],
    );
  }
  // ── the train shed over the far roads: ribs on brick piers, glass between the purlins ──
  {
    const sx = (TRACKS[6] + TRACKS[10]) / 2,
      hw = 29,
      base = G + 6.5;
    const n = lite ? 8 : 12;
    const arch = (t: number, r = 0): V3 => [
      sx - Math.cos(Math.PI * t) * (hw - r),
      base + Math.sin(Math.PI * t) * (14.5 - r),
      0,
    ];
    const N = 9,
      z0 = -116,
      dz = 12;
    const STEEL = as("steel", rgb("#4d6158"));
    for (let k = 0; k <= N; k++) {
      const z = z0 + k * dz,
        at = (p: V3): V3 => [p[0], p[1], z];
      for (const s of [-1, 1]) {
        b.box(sx + s * hw, G, z, 1.5, 5.9, 1.7, 0, BRICK);
        b.box(sx + s * hw, G + 5.9, z, 1.9, 0.6, 2.1, 0, STONE);
      }
      for (let i = 0; i < n; i++) {
        b.bar(at(arch(i / n)), at(arch((i + 1) / n)), 0.16, STEEL);
        b.bar(at(arch(i / n, 1.3)), at(arch((i + 1) / n, 1.3)), 0.1, STEEL);
        if (!lite && k % 2 === 0)
          b.bar(at(arch(i / n, i % 2 ? 1.3 : 0)), at(arch((i + 1) / n, i % 2 ? 0 : 1.3)), 0.06, STEEL);
      }
      if (k === N) break;
      for (let i = 0; i < n; i++) {
        const [a, c] = [arch(i / n), arch((i + 1) / n)];
        const nrm: V3 = [-(c[1] - a[1]), c[0] - a[0], 0];
        const l = Math.hypot(...nrm),
          m: V3 = [nrm[0] / l, nrm[1] / l, 0];
        b.bar([a[0], a[1] + 0.12, z], [a[0], a[1] + 0.12, z + dz], 0.09, STEEL);
        const q: V3[] = [[a[0], a[1] + 0.2, z], [a[0], a[1] + 0.2, z + dz], [c[0], c[1] + 0.2, z + dz], [c[0], c[1] + 0.2, z]]; // prettier-ignore
        // sheets along the eaves and the crown, glass between, both sides of it
        const sheet = i < 2 || i > n - 3 || Math.abs(i - (n - 1) / 2) < 1;
        for (const s of [1, -1])
          if (sheet) b.quad(q[0], q[1], q[2], q[3], as("clad", rgb("#7c8a80")), mul(m, s), { sub: 14 });
          else
            g.quad(
              [q[0], z, i * 3.4],
              [q[1], z + dz, i * 3.4],
              [q[2], z + dz, i * 3.4 + 3.4],
              [q[3], z, i * 3.4 + 3.4],
              mul(m, s),
              GLASS.roof,
            );
      }
    }
    for (const z of [-104, -68, -32]) {
      lamps.push({ p: [sx, base + 9, z], col: mul(WARM, 3), r: 9 });
      b.lathe(
        sx,
        z,
        [
          [0.5, base + 9.3],
          [0.12, base + 9.9],
        ],
        8,
        IRON,
      );
      b.lathe(
        sx,
        z,
        [
          [0.05, base + 9.1],
          [0.3, base + 9.3],
        ],
        6,
        mul(WARM, 2),
        { emit: true },
      );
      b.bar([sx, base + 9.9, z], [sx, base + 13.2, z], 0.04, IRON);
    }
  }
  // ── the signal box: brick below, a room all of glass over it, levers in the room ──
  {
    const [x, z] = [-90.5, -104];
    house4(o, x, z, 6, 11, G, G + 5, [[], [-3, 3].map((c) => ({ c, w: 1.1, foot: G + 1.6, head: G + 3.4 })), [], [{ c: 0, w: 1.1, foot: G + 0.1, head: G + 2.4 }]], BRICK, STONE, {}, true, 0.6); // prettier-ignore
    b.box(x, G + 4.9, z, 7.2, 0.3, 12.2, 0, WHITE, { faces: "xXzZYy" });
    const all: Hole[][] = [2, 4, 2, 4].map((k, i) =>
      Array.from({ length: k }, (_, j) => ({
        c: (j - (k - 1) / 2) * (i % 2 ? 2.5 : 2.7),
        w: 2.2,
        foot: G + 6,
        head: G + 8,
      })),
    );
    house4(o, x, z, 6.4, 11.2, G + 5.2, G + 8.4, all, WHITE, WHITE, {}, true, 1.5);
    gable(o.site, x, z, 6.4, 11.2, G + 8.4, 1.9, "z", FELT, WHITE, 0.9);
    for (let i = 0; i < 9; i++)
      b.bar(
        [x + 1.4, G + 5.3, z - 3.6 + i * 0.9],
        [x + 1.1, G + 6.6, z - 3.6 + i * 0.9],
        0.04,
        i % 3 ? as("steel", rgb("#a83020")) : as("steel", rgb("#d8d0c0")),
      );
    for (let k = 0; k < 9; k++)
      b.box(x + 3.9, G + 0.3 + k * 0.55, z - 5 + k * 0.62, 0.9, 0.08, 0.5, 0, TIMBER, { faces: "xXzZYy" });
    letters(
      new Face(o.site, x - 3.2, z, -1, 0),
      "MERIDIAN EAST",
      0,
      G + 5.3,
      0.45,
      6,
      0.02,
      0.03,
      as("none", rgb("#1c2a40")),
    );
    lamps.push({ p: [x, G + 7.8, z], col: mul(WARM, 2.4), r: 2.4 });
    lights.push({ p0: [x, G + 7.6, z], col: mul(WARM, 0.5), size: 1.6 });
  }
  // ── the water tower: a riveted tank on four legs, its name on it ──
  {
    const [x, z] = [-240.5, -20],
      y = G + 17,
      c = as("tank", rgb("#8c3a2a"));
    for (const sx of [-1, 1])
      for (const sz of [-1, 1]) {
        b.bar([x + sx * 4, G, z + sz * 4], [x + sx * 3, y, z + sz * 3], 0.24, IRON);
        b.box(x + sx * 4, G - 0.2, z + sz * 4, 1.4, 0.7, 1.4, 0, CONC);
      }
    for (let k = 0; k < 3; k++) {
      const [ya, yb] = [G + 0.5 + k * 5.5, G + 6 + k * 5.5],
        [ra, rb] = [4 - k * 0.33, 4 - (k + 1) * 0.33];
      for (const [ax, az, bx2, bz] of [
        [-1, -1, 1, -1],
        [1, -1, 1, 1],
        [1, 1, -1, 1],
        [-1, 1, -1, -1],
      ]) {
        b.bar([x + ax * ra, ya, z + az * ra], [x + bx2 * rb, yb, z + bz * rb], 0.06, IRON);
        b.bar([x + bx2 * ra, ya, z + bz * ra], [x + ax * rb, yb, z + az * rb], 0.06, IRON);
        b.bar([x + ax * rb, yb, z + az * rb], [x + bx2 * rb, yb, z + bz * rb], 0.1, IRON);
      }
    }
    b.lathe(x, z, [[0.8, y - 1.6], [3.4, y - 0.5], [4.3, y], [4.3, y + 6.4], [4.6, y + 6.5], [0.3, y + 9], [0.1, y + 10.6]], lite ? 12 : 20, c); // prettier-ignore
    b.lathe(x, z, [[5.2, y - 0.1], [5.2, y + 0.02], [4.3, y + 0.02]], lite ? 12 : 20, IRON); // prettier-ignore
    b.bar([x, G, z], [x, y - 1.4, z], 0.3, IRON);
    const f = new Face(o.site, x + 4.42, z, 1, 0);
    letters(f, "NOVA COLA", 0, y + 2.4, 1.7, 7.4, -0.05, 0.12, as("none", rgb("#efe4c8")), { lit: 0.6 });
    lamps.push({ p: [x + 8, y - 1, z], col: mul(WARM, 2.6), r: 4 });
    lights.push({ p0: [x, y + 10.8, z], col: [2.4, 0.15, 0.06], size: 0.9, blink: 0.5, duty: 0.5 });
  }
}

function furniture(o: Yard): void {
  const { b } = o.site;
  const { lights, lamps, R, lite } = o;
  // gantries: lattice beams on lattice posts, a pair of signals over every other road
  for (const z of [-190, -88, 36]) {
    const legs = [X0 - 1, TRACKS[5] - 5.7, X1 + 2];
    for (const x of legs) {
      for (const e of [-0.35, 0.35]) b.bar([x, G, z + e], [x, G + 9.4, z + e], 0.08, IRON);
      for (let k = 0; k < 8; k++)
        b.bar(
          [x, G + k * 1.15, z + (k % 2 ? 0.35 : -0.35)],
          [x, G + (k + 1) * 1.15, z + (k % 2 ? -0.35 : 0.35)],
          0.05,
          IRON,
        );
      b.box(x, G - 0.1, z, 1, 0.5, 1.5, 0, CONC);
    }
    for (const [y, e] of [
      [8.7, -0.4],
      [8.7, 0.4],
      [9.9, 0],
    ])
      b.bar([X1 + 2, G + y, z + e], [X0 - 1, G + y, z + e], 0.08, IRON);
    for (let x = X1 + 2, k = 0; x < X0 - 2; x += 2.2, k++)
      b.bar(
        [x, G + (k % 2 ? 8.7 : 9.9), z + (k % 2 ? 0.4 : 0)],
        [x + 2.2, G + (k % 2 ? 9.9 : 8.7), z + (k % 2 ? 0 : 0.4)],
        0.045,
        IRON,
      );
    for (const [i, x] of TRACKS.entries()) {
      b.box(x + 1.5, G + 7.1, z + 0.55, 0.62, 1.5, 0.24, 0, as("steel", rgb("#101214")));
      b.box(x + 1.5, G + 8.6, z + 0.5, 0.1, 0.3, 0.1, 0, IRON);
      const red = (i * 7 + Math.round(z)) % 3 !== 0;
      for (const y of [8.15, 7.55])
        b.box(x + 1.5, G + y + 0.13, z + 0.72, 0.34, 0.05, 0.26, 0, IRON, { faces: "xXYy" });
      lights.push({
        p0: [x + 1.5, G + (red ? 8.15 : 7.55), z + 0.7],
        col: red ? [2.2, 0.12, 0.05] : [0.1, 2, 0.6],
        size: 0.6,
      });
    }
  }
  // masts of lamps that do light the yard
  for (const [x, z] of [
    [-99.4, -140],
    [-99.4, -40],
    [-99.4, 72],
    [-166, -60],
    [-166, 90],
    [-234, 84],
    [-234, -110],
  ]) {
    b.box(x, G - 0.1, z, 1.5, 0.8, 1.5, 0, CONC);
    b.lathe(x, z, [[0.42, G + 0.7], [0.2, G + 25]], 8, IRON); // prettier-ignore
    b.lathe(x, z, [[1.2, G + 24.6], [1.2, G + 24.75]], 8, IRON, { top: IRON }); // prettier-ignore
    for (let k = 0; k < 4; k++) {
      const a = (k / 4) * Math.PI * 2 + 0.78,
        p: V3 = [x + Math.cos(a) * 1.15, G + 25, z + Math.sin(a) * 1.15];
      b.box(p[0], p[1], p[2], 0.9, 0.7, 0.5, -a + Math.PI / 2, IRON, { faces: "xXzZY" });
      b.box(
        p[0] + Math.cos(a) * 0.1,
        p[1] - 0.05,
        p[2] + Math.sin(a) * 0.1,
        0.75,
        0.55,
        0.42,
        -a + Math.PI / 2,
        mul(WARM, 1.9),
        { emit: true, faces: "Zy" },
      );
    }
    lamps.push({ p: [x, G + 22, z], col: mul([1, 0.86, 0.66], 14), r: 13 });
    lights.push({ p0: [x, G + 25.2, z], col: mul(WARM, 1.5), size: 2.4 });
    for (let k = 0; k < (lite ? 0 : 24); k++) b.box(x + 0.5, G + 1 + k, z, 0.3, 0.05, 0.05, 0, IRON);
  }
  // fences: posts, three rails of wire, a coil on top, a gate at the crossing, signs
  for (const x of [X0 + 0.9, X1 - 4.6]) {
    const [a, c] = [-300, 112];
    for (const [z0, z1] of [
      [a, 58],
      [66, c],
    ]) {
      for (const y of [0.15, 0.8, 1.45, 2.1]) b.bar([x, G + y, z0], [x, G + y, z1], 0.02, IRON);
      for (let z = z0; z <= z1; z += lite ? 12 : 4)
        (b.box(x, G, z, 0.09, 2.3, 0.09, 0, as("galv", rgb("#6c6c68")), { faces: "xXzZ" }),
          b.bar([x, G + 2.3, z], [x + 0.35, G + 2.65, z], 0.03, IRON));
      b.bar([x + 0.3, G + 2.6, z0], [x + 0.3, G + 2.6, z1], 0.02, IRON);
      if (!lite && z1 - z0 < 400)
        for (let z = Math.max(z0, -90); z < z1; z += 2)
          (b.bar([x, G + 0.15, z], [x, G + 2.1, z + 2], 0.012, IRON),
            b.bar([x, G + 2.1, z], [x, G + 0.15, z + 2], 0.012, IRON));
    }
    for (const z of [58, 66]) b.box(x, G, z, 0.35, 2.9, 0.35, 0, BRICK);
    const sg = x > -150 ? 1 : -1;
    for (const z of [-60, 0, 40, 80]) {
      const f = new Face(o.site, x + sg * 0.06, z, sg, 0);
      f.box(-0.9, 0.9, G + 1.05, G + 1.85, 0, 0.03, as("none", rgb("#d8b428")));
      letters(f, "DANGER TRAINS", 0, G + 1.32, 0.26, 1.6, 0.032, 0.004, as("none", rgb("#161412")));
    }
  }
  // what a yard has lying about: sleepers in stacks, rails, reels of cable, drums, wheel sets, a hut or two
  const road = (TRACKS[4] + TRACKS[5]) / 2;
  const free = (i: number) => (TRACKS[i] + TRACKS[i + 1]) / 2;
  for (const [x, z] of [
    [free(0), 92],
    [free(1), -20],
    [free(2), 88],
    [free(6), 96],
    [free(8), 40],
    [free(0), -60],
    [free(3), -66],
  ]) {
    for (let k = 0; k < 4; k++)
      for (let j = 0; j < 5 - (k > 2 ? 2 : 0); j++)
        b.box(
          x + (k % 2 ? 0 : -0.9 + j * 0.45),
          G + k * 0.24,
          z + (k % 2 ? -0.9 + j * 0.45 : 0),
          k % 2 ? 2.5 : 0.3,
          0.2,
          k % 2 ? 0.3 : 2.5,
          0,
          TIMBER,
        );
  }
  for (const [x, z] of [
    [free(1), 40],
    [free(7), -30],
    [free(5) - 2, 78],
  ])
    for (let j = 0; j < 6; j++) b.box(x - 0.8 + j * 0.3, G + 0.1, z, 0.12, 0.16, 11, 0, RUST, { sub: 40 });
  for (const [x, z] of [
    [-93.5, 30],
    [-93, 33.4],
    [free(2), 20],
    [free(8), 88],
  ]) {
    b.tube([x - 0.55, G + 0.95, z], [x + 0.55, G + 0.95, z], 0.6, 10, as("none", rgb("#1e1c1a")));
    for (const s of [-0.6, 0.6])
      b.tube([x + s - 0.06, G + 0.95, z], [x + s + 0.06, G + 0.95, z], 0.95, 12, as("timber", rgb("#8a6c48")), {
        caps: true,
      });
  }
  for (const [x, z] of [[-92, -30], [-91.4, -29.2], [-91.9, -28.4], [-93, 60], [free(3), 96], [free(3) + 0.8, 96.4]]) b.lathe(x, z, [[0.3, G], [0.3, G + 0.9], [0.27, G + 0.92]], 8, as("tank", rgb(["#7a2a22", "#2a4a6a", "#8a7a20"][Math.floor(R() * 3)])), { top: IRON }); // prettier-ignore
  // luggage barrows and mail sacks on the apron under the terminal's lanterns
  for (const [x, z, n] of [
    [-83.5, -40, 3],
    [-84.5, -37, 2],
    [-83, 16, 3],
    [-84, 52, 2],
    [-83.5, 55, 3],
  ]) {
    b.box(x, G + 0.45, z, 1.2, 0.1, 2.6, 0, as("timber", rgb("#6a4a2c")));
    for (const s of [-0.9, 0.9])
      b.tube([x - 0.62, G + 0.28, z + s], [x + 0.62, G + 0.28, z + s], 0.28, 8, IRON, { caps: true });
    b.bar([x, G + 0.5, z + 1.3], [x, G + 1.3, z + 2], 0.04, IRON);
    for (let k = 0; k < n; k++)
      b.box(
        x + (R() - 0.5) * 0.2,
        G + 0.55 + (k === 2 ? 0.6 : 0),
        z - 0.6 + (k % 2) * 1.1,
        0.9,
        0.6,
        0.9,
        (R() - 0.5) * 0.3,
        as("timber", rgb(["#8a5a34", "#5c6a48", "#7a3a2c"][k])),
      );
  }
  // fuel for the diesels: two tanks in a bund, a pump, a stand pipe
  {
    const z = -100;
    const c = free(5);
    b.box(c, G, z, 5.6, 0.8, 16, 0, CONC, { sub: 20 });
    for (const s of [-1, 1]) {
      b.tube(
        [c + s * 1.35, G + 2.3, z - 6.5],
        [c + s * 1.35, G + 2.3, z + 6.5],
        1.15,
        12,
        as("tank", rgb(s > 0 ? "#c8c2b0" : "#7a8a92")),
        { caps: true },
      );
      for (const d of [-4, 4]) b.box(c + s * 1.35, G + 0.8, z + d, 1.8, 0.8, 0.4, 0, CONC);
    }
    b.bar([c, G + 0.8, z + 8.5], [c, G + 4.6, z + 8.5], 0.1, IRON);
    b.bar([c, G + 4.6, z + 8.5], [c + 3.6, G + 4.2, z + 8.5], 0.08, IRON);
  }
  // cars of who works here
  const P = [[0.36, 0.37, 0.38], [0.34, 0.018, 0.016], [0.52, 0.52, 0.5], [0.018, 0.045, 0.14], [0.33, 0.27, 0.18]] as V3[]; // prettier-ignore
  const kinds: Body[] = ["pickup", "van", "estate", "pickup", "suv", "hatch"];
  for (const [i, [x, z, a]] of (
    [
      [-91.4, 88, 1.7],
      [-91.2, 92.6, 1.5],
      [-91.5, 97, 1.62],
      [-91.2, 101.6, 1.5],
      [road + 1.1, 30, 0],
      [-91, -64, 0.1],
    ] as [number, number, number][]
  ).entries())
    // prettier-ignore
    o.cars.push({ body: kinds[i], p0: [x, G, z], p1: [x + Math.sin(a), G, z + Math.cos(a)], speed: 0, phase: 0, paint: P[i % 5], dirt: 0.6 + 0.08 * i, wheel: i % 4, plate: i, firm: 1, has: kinds[i] === "van" ? 8 : 0, second: [0.5, 0.2, 0.012] });
}

// ── the grain elevators ──
function elevator(o: Yard, x: number, z: number, h: number, name: string, col: V3): void {
  const { b } = o.site;
  const { lamps, lights, lite } = o;
  const w = 14,
    d = 15;
  const side = as("timber", col),
    tin = as("clad", mul(col, 0.8)),
    y0 = G + 1.1,
    y1 = G + h * 0.66,
    y2 = G + h;
  const face = [
    [0, 1],
    [1, 0],
    [0, -1],
    [-1, 0],
  ].map(([nx, nz]) => new Face(o.site, x + (nx * w) / 2, z + (nz * d) / 2, nx, nz));
  b.box(x, G - 0.4, z, w + 0.6, 1.5, d + 0.6, 0, CONC, { sub: 10 });
  // cribbed walls under lapped boards, corner boards, a belt at the bins' foot
  face.forEach((f, i) => {
    const e = (i % 2 ? d : w) / 2;
    f.rect(-e, e, y0, y1, 0, side, { sub: 9 });
    for (const s of [-1, 1])
      f.box(s < 0 ? -e - 0.06 : e - 0.4, s < 0 ? -e + 0.4 : e + 0.06, y0, y1, 0, 0.08, WHITE, {}, "flr");
    f.box(-e, e, y0 + 6.2, y0 + 6.5, 0, 0.12, WHITE);
  });
  // the shoulders and the cupola on them
  const cw = d * 0.46;
  for (const s of [-1, 1]) {
    b.quad([x - w / 2 - 0.4, y1 - 0.25, z + s * (d / 2 + 0.5)], [x + w / 2 + 0.4, y1 - 0.25, z + s * (d / 2 + 0.5)], [x + w / 2 + 0.4, y1 + 4.3, z + s * (cw / 2)], [x - w / 2 - 0.4, y1 + 4.3, z + s * (cw / 2)], as("felt", rgb("#5e564c")), [0, 1, s], { sub: 9 }); // prettier-ignore
    for (const f of [face[1], face[3]])
      f.quad(
        [s * (d / 2), y1, 0],
        [s * (cw / 2), y1, 0],
        [s * (cw / 2), y1 + 4.2, 0],
        [s * (d / 2), y1 + 0.02, 0],
        side,
        [0, 0, 1],
      );
  }
  const win = (c: number): Hole => ({ c, w: 1.2, foot: y2 - 4, head: y2 - 2.4 });
  house4(
    o,
    x,
    z,
    w,
    cw,
    y1,
    y2,
    [[-3.6, 0, 3.6].map(win), [0].map(win), [-3.6, 0, 3.6].map(win), [0].map(win)],
    side,
    WHITE,
    {},
    true,
    0.5,
  );
  gable(o.site, x, z, w, cw, y2, 2.6, "x", as("clad", rgb("#6e6a62")), side, 0.6);
  b.bar([x - w / 2 + 1, y2 + 2.4, z], [x - w / 2 + 1, y2 + 6, z], 0.04, IRON);
  // the name, a lamp on a bracket over it
  letters(face[1], name, 0, G + h * 0.44, 2.2, 13, 0.02, 0.05, as("none", rgb("#efe6cc")), { lit: 0.5 });
  letters(face[3], name, 0, G + h * 0.44, 2.2, 13, 0.02, 0.05, as("none", rgb("#efe6cc")), { lit: 0.5 });
  for (const f of [face[1], face[3]]) {
    b.bar(f.P(0, G + h * 0.44 + 3.4, 0), f.P(0, G + h * 0.44 + 3.9, 2.2), 0.06, IRON);
    const p = f.P(0, G + h * 0.44 + 3.6, 2.3);
    b.lathe(p[0], p[2], [[0.55, p[1]], [0.12, p[1] + 0.4]], 8, IRON); // prettier-ignore
    b.lathe(p[0], p[2], [[0.04, p[1] - 0.12], [0.2, p[1]]], 6, mul(WARM, 2), { emit: true }); // prettier-ignore
    lamps.push(
      { p: f.P(0, p[1] - 0.6, 3), col: mul(WARM, 3), r: 4.2 },
      { p: f.P(-3, G + 2, 4), col: mul(WARM, 2), r: 4 },
    );
    lights.push({ p0: p, col: mul(WARM, 1), size: 1.2 });
  }
  // toward the rails: a loading spout with its walkway; doors
  {
    const f = face[1],
      a = G + h * 0.36;
    b.tube(f.P(-3, a, 0), f.P(-3, G + 6.6, 11.4), 0.32, 8, as("galv", rgb("#9a968c")));
    b.tube(f.P(-3, G + 6.6, 11.4), f.P(-3, G + 5.2, 12), 0.42, 8, as("galv", rgb("#7c786e")), { caps: true });
    b.bar(f.P(-3, a + 1.6, 0), f.P(-3, G + 7, 11), 0.03, IRON);
    f.box(-5, -1, y0, y0 + 0.2, 0, 2.4, TIMBER);
    f.box(-4.2, -1.8, y0 + 0.2, y0 + 3.4, 0, 0.1, WHITE);
    f.box(-4, -2, y0 + 0.2, y0 + 3.2, 0.1, 0.14, as("timber", rgb("#4a5a50")), {}, "f");
    for (let k = 0; k < 4; k++)
      f.box(-1, 0.6, y0 - 0.9 + (3 - k) * 0.24, y0 - 0.7 + (3 - k) * 0.24, 0.6 + k * 0.3, 0.9 + k * 0.3, TIMBER);
    // an iron ladder all the way up, in hoops
    if (!lite) {
      for (const e of [-0.25, 0.25]) f.box(5 + e - 0.03, 5 + e + 0.03, y0, y1, 0.2, 0.26, IRON, {}, "flr");
      for (let y = y0; y < y1; y += 0.5) f.box(4.75, 5.25, y, y + 0.05, 0.2, 0.25, IRON, {}, "ft");
      for (let y = y0 + 3; y < y1; y += 1.6)
        for (const [p, q] of [
          [-0.45, -0.3],
          [-0.3, 0.3],
          [0.3, 0.45],
        ])
          b.bar(
            f.P(5 + p, y, p === -0.3 ? 0.9 : p > 0 ? 0.9 : 0.25),
            f.P(5 + q, y, q === 0.45 ? 0.25 : 0.9),
            0.025,
            IRON,
          );
    }
  }
  // the driveway shed on the road side: a ramp up, through, and down, big doors, a gabled roof
  {
    const dx = x - w / 2 - 4.2,
      open: Hole = { c: 0, w: 4.2, foot: y0 + 0.02, head: y0 + 4.6 };
    const f = house4(
      o,
      dx,
      z,
      8.4,
      13,
      y0,
      y0 + 5.6,
      [[open], [], [open], [-3.6, 0, 3.6].map((c) => ({ c, w: 1.2, foot: y0 + 2, head: y0 + 3.6 }))],
      tin,
      WHITE,
      {},
      true,
      0.8,
    );
    b.box(dx, G - 0.4, z, 8.8, 1.5, 13.4, 0, CONC, { sub: 14 });
    gable(o.site, dx, z, 8.4, 13, y0 + 5.6, 2.2, "z", as("clad", rgb("#6e6a62")), tin, 0.5);
    for (const s of [0, 2]) {
      f[s].quad([-2.5, y0, 0.2], [2.5, y0, 0.2], [2.5, G, 7], [-2.5, G, 7], CONC, [0, 1, 0.2], { sub: 14 });
      for (const q of [-1, 1]) (f[s].quad([q * 2.5, G - 0.1, 0.2], [q * 2.5, y0, 0.2], [q * 2.5, G, 7], [q * 2.5, G - 0.1, 7], CONC, [q, 0, 0]), f[s].box(q * 3.35 - 1.05, q * 3.35 + 1.05, y0 + 0.1, y0 + 4.7, 0.14, 0.22, as("timber", mul(col, 0.7)))); // prettier-ignore
    }
    lamps.push({ p: [dx, y0 + 4.4, z], col: mul(WARM, 2.4), r: 2.8 });
  }
}
function elevators(o: Yard): void {
  const { b } = o.site;
  const { lamps, lights, lite } = o;
  // their ground: grit, wheel ruts, spilt grain, a road out to the farms
  const flat = (x0: number, x1: number, z0: number, z1: number, y: number, c: V3, sub = 26) =>
    b.quad([x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1], c, [0, 1, 0], { sub });
  flat(-338, X1 - 6, -196, 116, G - 0.08, as("gravel", rgb("#a89c86")), 22);
  for (const x of [-324, -321.6]) flat(x - 0.4, x + 0.4, -190, 110, G - 0.055, as("yard", rgb("#5e5444")), 60);
  for (const z of [-26, 74, 142])
    flat(-660, -324, z - (z > 100 ? 7 : 3.2), z + (z > 100 ? 7 : 3.2), G - 0.1, as("gravel", rgb("#9a8a6a")), 40);
  track(o, SPUR, -420, 108, [-190, 108]);
  for (const s of [-0.72, 0.72]) b.bar([SPUR + s, G + 0.2, 107], [SPUR + s, G + 1.5, 108.6], 0.09, RUST);
  b.box(SPUR, G + 1.05, 108.3, 2.5, 0.42, 0.34, 0, as("timber", rgb("#9a2a20")));
  const T: [number, number, number, string, string][] = [
    [-299, -148, 38, "VULCAN GRAIN", "#8f4a38"],
    [-299, -112, 43, "WHEAT KINGS", "#7f3e30"],
    [-299, -76, 36, "GLEICHEN", "#cdbd9c"],
    [-299, 34, 41, "OKOTOKS POOL", "#a8925f"],
    [-299, 68, 35, "NANTON", "#6f8577"],
  ];
  for (const [x, z, h, name, col] of T) {
    elevator(o, x, z, h, name, rgb(col));
    const grain = as("render", rgb("#d0a24a"));
    b.lathe(SPUR + 2.6, z + 3, [[1.3, G - 0.05], [0.5, G + 0.28], [0.05, G + 0.36]], 9, grain); // prettier-ignore
  }
  // hoppers under the spouts
  for (const z of [-145, -109, -92, 37, 53])
    car(o, SPUR, z, 14, 2, rgb(z > -100 && z < 0 ? "#c8bea4" : "#8a7a4c"), false);
  // steel bins in a row, a leg and a bridge of conveyors over them
  const bins = [-46, -34.5, -23, -11.5, 0];
  for (const [i, z] of bins.entries()) {
    const x = -300,
      r = 5,
      y = G + 9.6;
    b.lathe(x, z, [[r + 0.3, G - 0.2], [r + 0.3, G + 0.35], [r, G + 0.35], [r, y], [r + 0.25, y + 0.05], [0.9, y + 3], [0.9, y + 3.5], [0.1, y + 3.7]], lite ? 12 : 24, as("clad", mul(rgb("#a8a89e"), 0.9 + 0.08 * (i % 3)))); // prettier-ignore
    if (!lite) for (let k = 1; k < 8; k++) b.lathe(x, z, [[r + 0.05, G + k * 1.2], [r + 0.09, G + k * 1.2 + 0.06], [r + 0.05, G + k * 1.2 + 0.12]], 24, as("galv", rgb("#807e76"))); // prettier-ignore
    const f = new Face(o.site, x + r + 0.02, z, 1, 0);
    f.box(-0.6, 0.6, G + 1, G + 2.4, -0.05, 0.14, as("galv", rgb("#6c6a64")));
    for (const e of [1.5, 2]) f.box(e, e + 0.06, G, y, -0.3, 0.3, IRON, {}, "flr");
    for (let y3 = G + 0.5; y3 < y; y3 += 0.6) f.box(1.5, 2, y3, y3 + 0.05, 0.2, 0.26, IRON, {}, "ft");
    b.tube([x, y + 3.6, z], [x, y + 6, z], 0.25, 7, as("galv", rgb("#9a968c")));
  }
  {
    const y = G + 15.8,
      x = -300,
      [a, c] = [-52, 6];
    for (const e of [-0.7, 0.7]) for (const q of [0, 1.3]) b.bar([x + e, y + q, a], [x + e, y + q, c], 0.07, IRON);
    for (let z = a, k = 0; z < c; z += 1.9, k++)
      for (const e of [-0.7, 0.7])
        b.bar([x + e, y + (k % 2 ? 1.3 : 0), z], [x + e, y + (k % 2 ? 0 : 1.3), Math.min(c, z + 1.9)], 0.04, IRON);
    b.box(x, y + 0.3, (a + c) / 2, 0.9, 0.5, c - a, 0, as("clad", rgb("#8f8c80")), { sub: 14 });
    // the leg: a braced tower with the bucket elevator in it
    for (const sx of [-1, 1])
      for (const sz of [-1, 1])
        b.bar([x + sx * 1.6, G, c + 2 + sz * 1.6], [x + sx * 1.6, G + 21, c + 2 + sz * 1.6], 0.12, IRON);
    for (let k = 0; k < 7; k++)
      for (const [p, q, s, t] of [
        [-1, -1, 1, -1],
        [1, -1, 1, 1],
        [1, 1, -1, 1],
        [-1, 1, -1, -1],
      ]) {
        b.bar([x + p * 1.6, G + k * 3, c + 2 + q * 1.6], [x + s * 1.6, G + k * 3 + 3, c + 2 + t * 1.6], 0.05, IRON);
        b.bar([x + p * 1.6, G + k * 3 + 3, c + 2 + q * 1.6], [x + s * 1.6, G + k * 3 + 3, c + 2 + t * 1.6], 0.06, IRON);
      }
    b.box(x, G, c + 2, 0.9, 22, 0.6, 0, as("clad", rgb("#a8a498")), { sub: 14 });
    b.box(x, G + 21.6, c + 2, 1.8, 1.8, 1.4, 0, as("clad", rgb("#8f8c80")));
    b.tube([x, G + 21.8, c + 1.4], [x, y + 1, c - 1], 0.3, 7, as("galv", rgb("#9a968c")));
    lights.push({ p0: [x, G + 23.8, c + 2], col: [2.4, 0.15, 0.06], size: 0.9, blink: 0.5, duty: 0.5, phase: 0.4 });
  }
  // a pile of wheat under the open sky, a loader's planks round it
  b.lathe(-318, -56, [[8, G - 0.1], [5.4, G + 2], [2.4, G + 4.1], [0.1, G + 5]], lite ? 10 : 18, as("render", rgb("#c89a44"))); // prettier-ignore
  for (let k = 0; k < 10; k++) {
    const a = (k / 10) * Math.PI * 2;
    b.box(-318 + Math.cos(a) * 8.2, G - 0.1, -56 + Math.sin(a) * 8.2, 0.25, 1, 5.1, -a, TIMBER);
  }
  // the agent's office: boards, a porch, a scale in the road before it
  {
    const [x, z] = [-322, 10];
    house4(o, x, z, 9, 7, G + 0.5, G + 3.7, [[-2.6, 2.6].map((c) => ({ c, w: 1.3, foot: G + 1.4, head: G + 3 })), [{ c: -1, w: 1.1, foot: G + 0.55, head: G + 2.8 }, { c: 1.6, w: 1.2, foot: G + 1.4, head: G + 3 }], [0].map((c) => ({ c, w: 1.3, foot: G + 1.4, head: G + 3 })), [0].map((c) => ({ c, w: 1.3, foot: G + 1.4, head: G + 3 }))], as("timber", rgb("#cdbf9c")), as("timber", rgb("#4c6a58")), {}, true, 1.3); // prettier-ignore
    b.box(x, G - 0.2, z, 9.4, 0.72, 7.4, 0, CONC);
    gable(o.site, x, z, 9, 7, G + 3.7, 2.2, "x", FELT, as("timber", rgb("#cdbf9c")), 0.7);
    b.box(x - 2.4, G + 4.4, z + 0.8, 0.8, 2.4, 0.8, 0, BRICK);
    letters(
      new Face(o.site, x + 4.5, z, 1, 0),
      "SCALE",
      1.6,
      G + 3.15,
      0.42,
      2,
      0.02,
      0.03,
      as("none", rgb("#2a1c12")),
    );
    b.box(x + 9.5, G - 0.1, z, 3.4, 0.16, 11, 0, as("steel", rgb("#6a645a")), { sub: 14 });
    lamps.push({ p: [x + 5.4, G + 3, z - 1], col: mul(WARM, 2), r: 2.4 });
    lights.push({ p0: [x + 4.8, G + 3.2, z - 1], col: mul(WARM, 0.7), size: 0.9 });
  }
  // lorries waiting: a cab, a box of boards heaped with grain
  for (const [i, [x, z]] of [
    [-311.7, -92],
    [-311.7, 52],
    [-321.8, 30],
  ].entries()) {
    const c = as("steel", rgb(["#2c5a7a", "#8a2a20", "#5a6a3c"][i]));
    b.box(x, G + 0.7, z, 1.1, 0.3, 8.2, 0, IRON);
    for (const dz of [-2.9, -1.7, 2.9])
      for (const s of [-1, 1])
        b.tube(
          [x + s * 0.75, G + 0.5, z + dz],
          [x + s * 1.15, G + 0.5, z + dz],
          0.5,
          10,
          as("none", [0.02, 0.02, 0.02]),
          { caps: true },
        );
    // (the cab: a door, a window one sees through, a bonnet with a grille)
    house4(o, x, z + 2.3, 2.2, 1.7, G + 1, G + 2.7, [[{ c: 0, w: 1.7, foot: G + 1.85, head: G + 2.5 }], [{ c: 0, w: 1, foot: G + 1.85, head: G + 2.5 }], [{ c: 0, w: 1.4, foot: G + 1.95, head: G + 2.45 }], [{ c: 0, w: 1, foot: G + 1.85, head: G + 2.5 }]], c, c, {}, true, 0); // prettier-ignore
    b.box(x, G + 2.7, z + 2.3, 2.25, 0.12, 1.75, 0, c);
    b.box(x, G + 0.9, z + 3.8, 1.7, 0.95, 1.4, 0, c);
    b.box(x, G + 1, z + 4.52, 1.2, 0.75, 0.05, 0, as("galv", rgb("#b0aca0")));
    for (const s of [-1, 1])
      (b.box(x + s * 0.95, G + 0.95, z + 3.7, 0.45, 0.35, 1.5, 0, c),
        b.lathe(
          x + s * 0.72,
          z + 4.6,
          [
            [0.05, G + 1.9],
            [0.17, G + 2.0],
            [0.05, G + 2.16],
          ],
          7,
          as("galv", rgb("#d8d4c8")),
        ));
    b.box(x, G + 1.05, z - 1.5, 2.4, 1.5, 5.4, 0, as("timber", rgb("#8a6a42")), { faces: "xXzZ" });
    for (let u = -4; u < 1.3; u += 1.3)
      for (const s of [-1, 1]) b.box(x + s * 1.24, G + 1, z + u, 0.08, 1.65, 0.14, 0, TIMBER);
    b.quad(
      [x - 1.2, G + 2.4, z - 4.2],
      [x + 1.2, G + 2.4, z - 4.2],
      [x + 1.2, G + 2.4, z + 1.2],
      [x - 1.2, G + 2.4, z + 1.2],
      as("render", rgb("#d0a24a")),
      [0, 1, 0],
    );
  }
  // telegraph poles along the spur, wires from arm to arm
  let last: V3 | null = null;
  for (let z = -300; z <= 110; z += 30) {
    const x = -274,
      y = G + 9;
    b.lathe(x, z, [[0.17, G - 0.2], [0.11, y + 0.6]], 6, TIMBER); // prettier-ignore
    for (const e of [0, 0.8]) b.box(x, y - e, z, 2.6, 0.14, 0.12, 0, TIMBER);
    for (const e of [-1.1, -0.45, 0.45, 1.1]) b.box(x + e, y + 0.14, z, 0.1, 0.18, 0.1, 0, as("none", rgb("#4a8a78")));
    if (last)
      for (const e of [-1.1, 1.1])
        for (let k = 0; k < 4; k++) {
          const s = (t: number): V3 => [x + e, y + 0.3 - 3 * t * (1 - t), last![2] + 30 * t];
          b.bar(s(k / 4), s((k + 1) / 4), 0.018, IRON);
        }
    last = [x, y, z];
  }
  for (const z of [-160, -60, 20, 90]) {
    lamps.push({ p: [-312, G + 11, z], col: mul([1, 0.86, 0.66], 6), r: 9 });
    b.lathe(-312, z, [[0.16, G], [0.1, G + 11]], 6, IRON); // prettier-ignore
    b.bar([-312, G + 11, z], [-309.8, G + 11.5, z], 0.06, IRON);
    b.box(-309.6, G + 11.3, z, 0.9, 0.18, 0.4, 0, IRON);
    b.box(-309.6, G + 11.24, z, 0.7, 0.06, 0.3, 0, mul(WARM, 2), { emit: true });
    lights.push({ p0: [-309.6, G + 11.1, z], col: mul(WARM, 1.1), size: 1.3 });
  }
  const P = [
    [0.045, 0.14, 0.3],
    [0.52, 0.52, 0.5],
    [0.12, 0.014, 0.02],
  ] as V3[];
  for (const [i, [x, z, a]] of (
    [
      [-328, 4, 1.6],
      [-328, 16.5, 1.5],
      [-316, -26, 0.3],
    ] as [number, number, number][]
  ).entries())
    o.cars.push({
      body: i === 1 ? "suv" : "pickup",
      p0: [x, G, z],
      p1: [x + Math.sin(a), G, z + Math.cos(a)],
      speed: 0,
      phase: 0,
      paint: P[i],
      dirt: 0.95,
      wheel: i,
      plate: i + 3,
    });
}

// ── the prairie ──
function farm(o: Yard, x: number, z: number, flip: number): void {
  const { b } = o.site;
  const boards = as("timber", rgb("#d6ccb2")),
    red = as("timber", rgb("#8f2f22"));
  const w1 = (c: number, y = 1.1): Hole => ({ c, w: 1.2, foot: G + y, head: G + y + 1.7 });
  // the house: two floors, a porch, a chimney
  house4(o, x, z, 10, 8, G, G + 6.2, [[w1(-3), w1(3), w1(-3, 4), w1(0, 4), w1(3, 4)], [w1(-2), w1(2), w1(-2, 4), w1(2, 4)], [w1(-3), w1(0), w1(3), w1(-3, 4), w1(3, 4)], [w1(0), w1(-2, 4), w1(2, 4)]], boards, as("timber", rgb("#5a6a5c")), {}, true, 1); // prettier-ignore
  gable(o.site, x, z, 10, 8, G + 6.2, 3.4, "x", FELT, boards, 0.7);
  b.box(x + 3, G + 7, z, 1, 3.6, 1, 0, BRICK);
  const p = new Face(o.site, x + 5, z, 1, 0);
  p.box(-4, 4, G, G + 0.4, 0, 2.6, boards);
  p.quad([-4.3, G + 3.6, 0], [4.3, G + 3.6, 0], [4.3, G + 2.9, 3], [-4.3, G + 2.9, 3], FELT, [0, 1, 0.2]);
  for (const u of [-3.8, -1.3, 1.3, 3.8]) p.box(u - 0.08, u + 0.08, G + 0.4, G + 3, 2.4, 2.56, WHITE, {}, "flr");
  // the barn: a gambrel roof, a cross on its doors, a silo beside it
  const [bx, bz] = [x - 26, z + flip * 24];
  const f = new Face(o.site, bx + 7, bz, 1, 0),
    k = new Face(o.site, bx - 7, bz, -1, 0);
  b.box(bx, G, bz, 14, 5, 20, 0, red, { faces: "zZ", sub: 14 });
  for (const q of [f, k]) {
    q.rect(-10, 10, G, G + 5, 0, red);
    q.box(-2.2, 2.2, G, G + 4, 0, 0.1, red);
    for (const [a, y0, c, y1] of [
      [-2.1, 0.1, 2.1, 3.9],
      [2.1, 0.1, -2.1, 3.9],
      [-2.1, 0.1, -2.1, 3.9],
      [2.1, 0.1, 2.1, 3.9],
      [-2.1, 3.9, 2.1, 3.9],
    ])
      q.strip(a, G + y0, c, G + y1, 0.22, 0.1, 0.16, WHITE);
  }
  const r: [number, number][] = [[7.5, 4.8], [5.2, 8.6], [0, 10.8]]; // prettier-ignore
  for (const s of [-1, 1])
    for (let i = 0; i < 2; i++)
      b.quad(
        [bx + s * r[i][0], G + r[i][1], bz - 10.6],
        [bx + s * r[i][0], G + r[i][1], bz + 10.6],
        [bx + s * r[i + 1][0], G + r[i + 1][1], bz + 10.6],
        [bx + s * r[i + 1][0], G + r[i + 1][1], bz - 10.6],
        FELT,
        [s, 1, 0],
      );
  for (const s of [-1, 1])
    for (const q of [-1, 1]) {
      b.quad(
        [bx + q * 7, G + 5, bz + s * 10],
        [bx, G + 5, bz + s * 10],
        [bx, G + 8.6, bz + s * 10],
        [bx + q * 5.2, G + 8.6, bz + s * 10],
        red,
        [0, 0, s],
      );
      b.quad(
        [bx + q * 5.2, G + 8.6, bz + s * 10],
        [bx, G + 8.6, bz + s * 10],
        [bx, G + 10.7, bz + s * 10],
        [bx + q * 5.2, G + 8.61, bz + s * 10],
        red,
        [0, 0, s],
      );
    }
  b.lathe(bx + 1, bz + flip * 14.5, [[2.7, G], [2.7, G + 13], [2, G + 14.4], [0.1, G + 15.2]], o.lite ? 9 : 14, as("tank", rgb("#b0aca0"))); // prettier-ignore
}
function prairie(o: Yard): void {
  const { b } = o.site;
  const { R, lite } = o;
  const under = G - 0.34;
  // under everything: short dry grass
  const plain = as("grass", rgb("#a89c72"));
  b.quad([-900, under, -900], [X1 - 6, under, -900], [X1 - 6, under, 900], [-900, under, 900], plain, [0, 1, 0], {
    sub: 70,
  });
  b.quad([X1 - 6, under, -900], [60, under, -900], [60, under, -420], [X1 - 6, under, -420], plain, [0, 1, 0], {
    sub: 70,
  });
  // fields: wheat ready and cut, fallow, hay, canola gone over, each in long strips the way it is worked
  const crops: [string, "grass" | "terrace" | "yard"][] = [["#b8964a", "grass"], ["#8c7a4a", "grass"], ["#6a5640", "terrace"], ["#7f8a4c", "grass"], ["#a88a48", "grass"], ["#5c4c3a", "yard"], ["#96884e", "grass"]]; // prettier-ignore
  let n = 0;
  for (let x = -346; x > -860; x -= 128)
    for (let z = -520; z < 560; z += 100) {
      const z0 = z + (z > -30 && z < 80 ? 0 : 0) + 3,
        z1 = z + 97;
      const [c, t] = crops[(n * 3 + Math.floor(R() * 3)) % crops.length];
      n++;
      const strips = x > -480 && !lite ? 8 : 2;
      for (let k = 0; k < strips; k++) {
        const [a, q] = [x - 124 + (k * 122) / strips, x - 124 + ((k + 1) * 122) / strips];
        b.quad(
          [a, under + 0.05, z0],
          [q, under + 0.05, z0],
          [q, under + 0.05, z1],
          [a, under + 0.05, z1],
          as(t, mul(rgb(c), 0.86 + 0.24 * R())),
          [0, 1, 0],
          { sub: 45 },
        );
      }
      // bales left on the cut ones
      if (n % 3 === 0 && x > -500)
        for (let k = 0; k < (lite ? 3 : 9); k++) {
          const [bx, bz] = [x - 10 - R() * 100, z0 + 8 + R() * 78];
          b.tube([bx - 0.75, under + 0.95, bz], [bx + 0.75, under + 0.95, bz], 0.95, 9, as("grass", rgb("#b89a58")), {
            caps: true,
          });
        }
    }
  // roads between them, posts and wire along the nearest
  for (const x of [-344, -472, -600])
    b.quad(
      [x - 3, under + 0.09, -520],
      [x + 3, under + 0.09, -520],
      [x + 3, under + 0.09, 560],
      [x - 3, under + 0.09, 560],
      as("gravel", rgb("#9a8a6a")),
      [0, 1, 0],
      { sub: 60 },
    );
  for (const x of [-340.4, -348]) {
    for (const [z0, z1] of [
      [-300, -32],
      [-20, 68],
      [80, 300],
    ]) {
      if (!lite) for (let z = z0; z < z1; z += 5) b.box(x, under, z, 0.13, 1.35, 0.13, 0, TIMBER, { faces: "xXzZ" });
      for (const y of [0.55, 0.95, 1.25]) b.bar([x, under + y, z0], [x, under + y, z1], 0.014, IRON);
    }
  }
  const tree = (x: number, z: number, h: number) =>
    b.cards.push(treeCard([x, under, z], h, 2 + Math.floor(R() * 2), R));
  // shelter belts, a creek's poplars, a few by the yard's fence (not before the elevators)
  for (let z = -500; z < 540; z += lite ? 16 : 7)
    (tree(-470 - R() * 4, z + R() * 4, 8 + R() * 5), R() < 0.6 && tree(-606 - R() * 6, z + R() * 5, 9 + R() * 6));
  for (let i = 0; i < (lite ? 14 : 40); i++) tree(-352 - R() * 6, 110 + i * 9 + R() * 4, 7 + R() * 5);
  for (let i = 0; i < (lite ? 10 : 26); i++) tree(-246 - R() * 10, -420 + i * 9 + R() * 5, 8 + R() * 6);
  for (const [x, z, s] of [
    [-392, -62, 1],
    [-404, 118, -1],
    [-520, 20, 1],
    [-540, -240, -1],
  ] as [number, number, number][]) {
    farm(o, x, z, s);
    b.quad(
      [x - 40, under + 0.1, z - 40],
      [x + 20, under + 0.1, z - 40],
      [x + 20, under + 0.1, z + 40],
      [x - 40, under + 0.1, z + 40],
      as("gravel", rgb("#8f8468")),
      [0, 1, 0],
    );
    for (let k = 0; k < 7; k++) tree(x + 12 - k * 8, z - s * (14 + R() * 5), 8 + R() * 4);
  }
}
