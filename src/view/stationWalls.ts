// The Station's walls downstairs, and who has been there: soot and lime down from the slab's joints, rust, tyre scrapes, repairs,
// graffiti (each piece once), torn posters, stencils. Placed marks over the glazed tile (wallMarks.ts); the hall above has only
// what a well kept hall has: a little soot over its lamps. Pictures: public/textures/station_wall.webp (tools/station_tex.py).
import type * as THREE from "three";
import { profile } from "../sim/arena.ts";
import RECTS from "../../data/stationwall.json" with { type: "json" };
import { HALL, HE, PN, SLAB, STAIRS, TN, TRACK, WELLS } from "../sim/arenas/station.ts";
import {
  BLACK,
  INK,
  LIME,
  MOSS,
  RUBBER,
  RUST,
  SCUFF,
  SOOT,
  STAIN,
  WET,
  wallMarks,
  type Face,
  type V3,
} from "./wallMarks.ts";

type Art = keyof typeof RECTS;
/** The tiles' own mean: pictures are written over it. */
const TILE = 0.52,
  CAST = 0.19;
const PALE: V3 = [1.7, 1.66, 1.55],
  WARN: V3 = [1.5, 0.95, 0.12],
  RED: V3 = [1.1, 0.12, 0.08],
  CREAMS: V3[] = [
    [1.05, 1.08, 1.1],
    [0.82, 0.86, 0.84],
    [0.62, 0.7, 0.72],
    [0.95, 0.86, 0.72],
  ];

export function makeStationWalls(fogDensity: number, lite: boolean): THREE.Mesh {
  const M = wallMarks<Art>(RECTS, "textures/station_wall.webp", fogDensity, lite, TILE, [1.02, 1.2, 1.62]);
  const { R, any, art, flat, stencil, run, stain, roller, scrape, rusty } = M;
  const TOP = HALL - SLAB;
  /** A wall along n at plan e, looking east (+1) or west (-1), from its left end as one looks at it. */
  const long = (e: number, n0: number, n1: number, to: 1 | -1): Face => ({
    o: [-e, to > 0 ? n0 : n1],
    n: [-to, 0],
    L: n1 - n0,
    top: () => TOP,
  });
  /** An end wall at plan n, looking south (-1) or north (+1). */
  const end = (n: number, e0: number, e1: number, to: 1 | -1): Face => ({
    o: [to > 0 ? -e1 : -e0, n],
    n: [0, to],
    L: e1 - e0,
    top: () => TOP,
  });
  const at = (f: Face, c: number): number => (f.n[0] ? Math.abs(c - f.o[1]) : Math.abs(-c - f.o[0]));
  const W1 = long(-HE, -PN, -6, 1),
    W2 = long(-HE, 30, PN, 1),
    E1 = long(74, -PN, -38, -1),
    E2 = long(66, 32, PN, -1),
    NW = end(PN, -HE, -TRACK.out, -1),
    NI = end(PN, -TRACK.in, TRACK.in, -1),
    NE = end(PN, TRACK.out, 66, -1),
    SW = end(-PN, -HE, -TRACK.out, 1),
    SI = end(-PN, -TRACK.in, TRACK.in, 1),
    SE = end(-PN, TRACK.out, 74, 1);
  const all = [W1, W2, E1, E2, NW, NI, NE, SW, SI, SE];

  for (const f of all) {
    // from under the pipes: soot, water, lime where it dried; never evenly spaced
    for (let u = R(0.4, 1.6); u < f.L - 0.4; u += R(0.6, 2.8)) {
      const what = R(),
        y = R() < 0.75 ? 5.05 : R(3.2, 4.9),
        deep = R() < 0.4 ? R(2.8, 5.0) : R(0.8, 2.6);
      if (what < 0.5) run(f, u, y, R(0.4, 2.2), Math.min(y - 0.1, deep), BLACK, R(0.6, 1));
      else if (what < 0.74) {
        run(f, u, y, R(0.4, 1.3), Math.min(y - 0.1, deep), WET, 0.8);
        run(f, u + R(-0.2, 0.2), y, R(0.2, 0.7), Math.min(y - 0.1, deep * 0.8), LIME.map((v) => v * 0.7) as V3, 0.7);
      } else if (what < 0.92) run(f, u, y, R(0.14, 0.5), Math.min(y - 0.1, deep), RUST, R(0.5, 0.95));
      else rusty(f, u, R(1.6, 4));
      if (R() < 0.2) stain(f, u, R(0.4, 0.8), R(1.2, 3), R(1, 2.2), R() < 0.5 ? MOSS : WET, 0.7);
    }
    if (!lite)
      for (let u = R(1, 6); u < f.L - 2; u += R(3.5, 11)) {
        const y = R(0.35, 1.05),
          w = R(1.2, 4.2);
        scrape(f, u + w / 2, y, w, R(0.16, 0.5), R() < 0.75 ? RUBBER : SCUFF, R(0.6, 1));
        if (R() < 0.35) art(f, "chips", u + w * R(0.2, 0.9), y + 0.1, R(0.8, 1.6), R(-3, 3), 1);
      }
    // glaze gone, tiles gone, holes knocked through and smeared over, lime out of the joints: some of it in every bay
    for (let u = R(1, 4); u < f.L - 1.4; u += R(2.6, lite ? 9 : 5.6)) {
      const what = any([
        "hole",
        "holebrick",
        "crackt",
        "patch",
        "holewire",
        "lime",
        "missing",
        "missing",
        "ruststain",
        "crackt",
        "cracks",
        "crackrun",
      ] as Art[]);
      const w = what === "missing" || what === "lime" ? R(1.2, 2.2) : what === "crackrun" ? R(0.9, 1.6) : R(0.9, 1.9);
      const y = what === "lime" || what === "ruststain" ? R(3.4, 4.2) : R(1.9, 4.2);
      if (what !== "lime" && what !== "ruststain")
        run(
          f,
          u + R(-0.3, 0.3),
          y - w * 0.3,
          w * R(0.4, 0.9),
          Math.min(y - w * 0.3 - 0.1, R(1, 2.6)),
          R() < 0.5 ? BLACK : RUST,
          0.8,
        );
      art(f, what, u, y, w, what === "missing" ? 0 : R(-0.04, 0.04), 0.98, 0.026);
    }
  }
  const e = 0.97;
  const over = (f: Face, u: number, y: number, w: number, h: number) => roller(f, u, y, w, h, any(CREAMS), 0.88);
  // the pieces: the big ones where a car comes round a corner toward them
  // (the long walls' in their bays, 7 m between two pilasters; whole bays of it, older ones under them)
  const PIECES: [Face, number, Art, number][] = [
    [W1, -52, "loco", 4.2],
    [W1, -44, "refunds", 6.2],
    [W1, -36, "rats", 5.8],
    [W1, -12, "hotrod", 4.2],
    [W1, -20, "volts", 4.6],
    [W1, -68, "wheat", 6.0],
    [W2, 52, "send", 5.6],
    [W2, 68, "chinook", 6.2],
    [W2, 36, "buffalo", 4.6],
    [E1, -52, "badlands", 6.6],
    [E1, -68, "kaboom", 6.2],
    [E2, 52, "laststop", 4.6],
    [E2, 36, "ghost", 5.0],
    [E2, 60, "derail", 6.2],
  ];
  for (const [f, c, what, w] of PIECES) {
    const u = at(f, c),
      h = w / RECTS[what][4];
    // (what was there before: half rolled over, a corner of it still showing)
    over(f, u + R(-1.6, 1.6), 2.3, w * R(0.6, 0.95), h * R(0.6, 0.9));
    if (R() < 0.6)
      art(
        f,
        any(["t_ok", "t_slo", "t_yyc", "t_honk"] as Art[]),
        u + (R() < 0.5 ? -1 : 1) * w * 0.42,
        R(1.4, 3.6),
        R(1.4, 2.1),
        R(-0.1, 0.1),
        0.9,
        0.027,
      );
    art(f, what, u, Math.max(h / 2 + 0.25, 2.45), w, R(-0.02, 0.02), e, 0.034);
  }
  // the ends: one long gallery each
  for (const [f, list] of [
    [
      NI,
      [
        [-29, "sun", 3.8],
        [-22, "g2049", 6.4],
        [-9.5, "jump", 4.2],
        [9.8, "skull", 3.6],
        [26, "refunds", 5.8],
        [31.6, "goat", 2.6],
      ],
    ],
    [
      SI,
      [
        [-30, "rats", 5.4],
        [-23.4, "crown", 1.8],
        [-10.4, "wheat", 5.6],
        [8.8, "buffalo", 4.0],
        [23.4, "send", 5.2],
        [30.6, "volts", 4.2],
      ],
    ],
    [
      NW,
      [
        [-64.5, "badlands", 6.2],
        [-51.6, "mindit", 3.0],
      ],
    ],
    [
      SW,
      [
        [-64.5, "derail", 6.0],
        [-52, "late", 3.0],
      ],
    ],
    [
      NE,
      [
        [61.8, "kaboom", 5.0],
        [52, "loco", 3.0],
      ],
    ],
    [
      SE,
      [
        [67, "g2049", 6.2],
        [53, "ghost", 3.6],
      ],
    ],
  ] as [Face, [number, Art, number][]][])
    // prettier-ignore
    for (const [c, what, w] of list) {
      const u = at(f, c),
        h = w / RECTS[what][4];
      if (R() < 0.7) over(f, u + R(-1.5, 1.5), 2.2, w * R(0.6, 1), h * R(0.5, 0.9));
      art(f, what, u, Math.max(h / 2 + 0.25, 2.4), w, R(-0.02, 0.02), e, 0.034);
    }
  // the poster walls: years of paper, torn off in strips, and the last ones that were pasted over it
  const LATEST: Art[] = ["w_smash", "w_nova", "w_badlands", "w_zapra", "w_rodeo", "w_hand", "w_boots", "w_coffee", "w_krono", "w_chinook", "w_north", "w_wheat"]; // prettier-ignore
  let paper = 0;
  const hoarding = (f: Face, c: number, w: number, y = 2.1): void => {
    const u = at(f, c);
    for (let k = 0; k < Math.round(w / 2.7); k++) {
      const x = u - w / 2 + 1.35 + k * 2.7;
      art(
        f,
        `torn${paper++ % 6}` as Art,
        x,
        y + R(-0.15, 0.15),
        3.3,
        R(-0.03, 0.03) + (R() < 0.5 ? Math.PI : 0),
        1,
        0.03 + k * 0.0008,
      );
      art(
        f,
        `torn${(paper + 2) % 6}` as Art,
        x + R(-0.4, 0.4),
        y + R(-0.9, 0.9),
        2.7,
        R(-0.05, 0.05),
        1,
        0.032 + k * 0.0008,
      );
      if (R() < 0.75)
        art(
          f,
          LATEST[paper % 12],
          x + R(-0.7, 0.7),
          y + R(-0.2, 0.3),
          R(0.95, 1.2),
          R(-0.06, 0.06),
          0.98,
          0.037 + k * 0.001,
        );
    }
  };
  for (const [f, c, w] of [
    [W1, -60, 6.4],
    [W1, -27.6, 5.6],
    [W2, 44.6, 5.4],
    [W2, 60.4, 5.6],
    [E1, -60.2, 5.4],
    [E1, -44, 5.4],
    [E2, 44.2, 5.6],
    [E2, 68.2, 5.6],
    [NI, 17.2, 5.4],
    [NI, -15.6, 5.4],
    [SI, 16.2, 5.4],
    [SI, -16.6, 5.4],
    [NW, -57.6, 3.0],
    [SE, 60, 3.0],
  ] as [Face, number, number][])
    hoarding(f, c, w);

  // tags, throw-ups, stencils, stickers: anywhere an arm reaches, over everything
  const TAGS: Art[] = ["t_mo49", "t_kilo", "t_rusty", "t_mouche", "t_hex", "t_zed", "nofear", "lava", "waitforit", "nobrakes", "zoom"]; // prettier-ignore
  const THROWS: Art[] = ["t_ok", "t_honk", "t_bzzt", "t_slo", "t_yyc", "t_vroom"];
  const SMALL: Art[] = ["s_pigeon", "s_wrench", "s_arrow", "s_robot", "s_cactus", "s_tyre", "rat", "crown"];
  const STICK: Art[] = ["k_bolt", "k_hello", "k_car", "k_eye", "k_ticket", "k_permit"];
  const scrawl = (f: Face, u0: number, u1: number, each: number, top = 3.6): void => {
    for (let u = u0 + R(0.3, 1.2); u < u1 - 0.3; u += R(0.5, 1.6) * each) {
      const h = Math.min(top, f.top(u) - 0.9),
        q = R();
      if (h < 0.7) continue;
      const y = R(0.7, h);
      if (q < 0.42) art(f, any(TAGS), u, y, R(0.6, 1.5), R(-0.18, 0.18), 0.95, 0.041);
      else if (q < 0.6) art(f, any(THROWS), u, y, R(0.9, 1.9), R(-0.12, 0.12), 0.95, 0.04);
      else if (q < 0.76) art(f, any(SMALL), u, y, R(0.5, 1), R(-0.1, 0.1), 0.92, 0.042);
      else
        for (let k = 0; k < 3; k++)
          art(
            f,
            any(STICK),
            u + R(-0.4, 0.4),
            R(0.9, Math.min(2.1, h + 0.2)),
            R(0.13, 0.26),
            R(-0.5, 0.5),
            1,
            0.043 + k * 0.001,
          );
    }
  };
  for (const f of all) scrawl(f, 0, f.L, lite ? 3 : 1.25);
  // the ramps' sides and the stairs' cheeks, all four ways round
  const ramps: Face[] = [];
  for (const q of STAIRS) {
    const [e0, e1, n0, n1] = q.r,
      len = n1 - n0;
    for (const [ee, to] of [
      [e0, -1],
      [e1, 1],
    ] as [number, 1 | -1][]) {
      if (Math.abs(ee) === HE) continue;
      const f = long(ee, n0, n1, to);
      f.top = (u) => {
        // (how far up the ramp that is)
        const z = f.o[1] - f.n[0] * u;
        const t = q.up > 0 ? (z - n0) / len : (n1 - z) / len;
        return Math.min(TOP, HALL * profile("ease", Math.min(1, Math.max(0, t)))) - 0.3;
      };
      ramps.push(f);
    }
  }
  for (const f of ramps) {
    for (let u = R(0.5, 2); u < f.L - 0.5; u += R(0.7, 2.6)) {
      const y = f.top(u);
      if (y > 0.7) run(f, u, y, R(0.3, 1.4), y * R(0.3, 0.95), R() < 0.65 ? BLACK : R() < 0.5 ? RUST : WET, R(0.6, 1));
    }
    scrawl(f, 0, f.L, lite ? 3 : 1.1, 3.4);
    for (let u = 2; u < f.L - 2; u += 0.5)
      if (f.top(u) > 3.6 && R() < 0.12) {
        art(
          f,
          any(["zoom", "t_bzzt", "oops", "late", "raven", "loco"] as Art[]),
          u,
          2.0,
          R(2.2, 3.2),
          R(-0.03, 0.03),
          e,
          0.038,
        );
        u += 5;
      }
  }
  // the columns, every side
  for (const [ce, cn] of [
    [-26, 23],
    [-26, 34.6],
    [-10, 23],
    [-10, 34.6],
    [-7, 56],
    [7, 56],
  ].flatMap(([a, b]) => [
    [a, b],
    [-a, -b],
  ]))
    // prettier-ignore
    for (const [nx, nz] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as [number, number][]) { // prettier-ignore
      const f: Face = { o: [-ce + nx * 0.57 - nz * 0.5, cn + nz * 0.57 + nx * 0.5], n: [nx, nz], L: 1, top: () => 4.9 };
      run(f, R(0.2, 0.8), 4.9, R(0.4, 0.95), R(1.2, 4), BLACK, 0.95);
      if (R() < 0.6) run(f, R(0.2, 0.8), R(2, 4.4), R(0.2, 0.5), R(0.8, 1.8), RUST, 0.8);
      stain(f, 0.5, 0.45, 1, 1.1, WET, 0.9);
      if (R() < 0.55) art(f, any(LATEST), 0.5, R(1.7, 2.5), R(0.7, 0.86), R(-0.05, 0.05), 0.98, 0.03);
      art(f, any(TAGS), 0.5, R(1.1, 3.2), R(0.7, 0.92), R(-0.1, 0.1), 0.95, 0.036);
      if (R() < 0.6) art(f, any(THROWS), 0.5, R(1.2, 2.8), 0.94, R(-0.05, 0.05), 0.95, 0.038);
      for (let k = 0; k < 4; k++) art(f, any(STICK), R(0.18, 0.82), R(0.9, 2.2), R(0.12, 0.24), R(-0.5, 0.5), 1, 0.041 + k * 0.001);
      scrape(f, 0.5, R(0.5, 1), 0.98, R(0.2, 0.5), R() < 0.6 ? RUBBER : SCUFF, 1);
    }

  // overhead: water through the slab's joints, rings where it stood, soot along the tracks and thick at the tunnels
  const shut = (x: number, z: number, m = 1): boolean =>
    ![...STAIRS.map((q) => q.hole), ...WELLS].some(
      (h) => -x > h[0] - m && -x < h[1] + m && z > h[2] - m && z < h[3] + m,
    );
  const roof = TOP - 0.012;
  for (let i = 0; i < (lite ? 60 : 190); i++) {
    // (beams on every eighth metre: between two of them)
    const x = R(-69, 69),
      z = Math.floor(R(-9, 9)) * 8 + R(1, 7);
    if (!shut(x, z, 2) || Math.abs(z) > 73) continue;
    const w = R(1.2, 4.6),
      c = R() < 0.42 ? BLACK : R() < 0.6 ? WET : R() < 0.5 ? RUST : LIME;
    flat(
      x,
      roof,
      z,
      w,
      Math.min(R(1, 3.4), 5),
      STAIN,
      c.map((v) => (c === LIME ? v * 0.8 : v)) as V3,
      R(0.6, 1),
      undefined,
      R(0, 6.28),
    );
    if (R() < 0.35) flat(x, roof - 0.004, z, w * 0.4, 1, STAIN, LIME, 0.8, undefined, R(0, 6.28));
    if (R() < 0.18) flat(x, roof - 0.006, z, R(1, 1.8), R(1, 1.8), 0, [1 / 0.19, 1 / 0.19, 1 / 0.19], 0.9, any(["spallround", "spallwide", "cracks"] as Art[]), R(0, 6.28)); // prettier-ignore
  }
  for (const s of [-1, 1]) {
    const x = (s * (TRACK.in + TRACK.out)) / 2;
    for (let z = -72; z < 73; z += R(5, 8))
      flat(x + R(-1.5, 1.5), roof, z, R(6, 11), R(4, 7), STAIN, SOOT, R(0.5, 0.85));
    for (const q of [-1, 1])
      for (let k = 0; k < 3; k++)
        flat(x + R(-2, 2), roof - k * 0.003, q * (74 - k * 3.4), 11 - k * 2, 6, STAIN, SOOT, 0.95 - k * 0.2);
  }
  // soot licking up the walls over the tunnels' mouths and round the fans
  for (const f of [NW, NI, NE, SW, SI, SE])
    for (const c of [-47.4, -36.6, 36.6, 47.4]) {
      const u = at(f, c);
      if (u < 0.4 || u > f.L - 0.4) continue;
      stain(f, u, 4.6, 4.2, 5, SOOT, 1);
      run(f, u, 6.8, 2.6, 5.5, BLACK, 1);
    }
  // stencils
  const ink = INK;
  stencil(NW, "NO ENTRY", at(NW, -49), 2.6, 0.4, RED);
  stencil(SW, "NO ENTRY", at(SW, -49), 2.6, 0.4, RED);
  stencil(NE, "NO ENTRY", at(NE, 48.6), 2.6, 0.4, RED);
  stencil(SE, "NO ENTRY", at(SE, 48.6), 2.6, 0.4, RED);
  for (const [f, c] of [[NI, -34], [NI, 34], [SI, -34], [SI, 34]] as [Face, number][]) stencil(f, c < 0 ? "TRACK 1" : "TRACK 2", at(f, c), 4.3, 0.55, ink); // prettier-ignore
  stencil(NI, "STAND BEHIND THE LINE", at(NI, 0), 4.55, 0.32, RED);
  stencil(SI, "STAND BEHIND THE LINE", at(SI, 0), 4.55, 0.32, RED);
  stencil(W1, "EMERGENCY STOP OUT OF ORDER", at(W1, -33.4), 2.75, 0.2, RED);
  stencil(E2, "EMERGENCY STOP OUT OF ORDER", at(E2, 61.5), 2.75, 0.2, RED);
  stencil(W2, "INSPECTED 1998", at(W2, 41.5), 0.8, 0.16, ink);
  stencil(E1, "INSPECTED 1998", at(E1, -46), 0.9, 0.16, ink);

  // the beds' sides under the platforms' edges: brake dust, oil, warnings; the tunnels' walls
  for (const s of [-1, 1])
    for (const [edge, to] of [
      [TRACK.in, 1],
      [TRACK.out, -1],
    ] as const) {
      // (low faces: their ground is the bed's)
      const ee = s * edge,
        look = (s * to) as 1 | -1;
      const f: Face = { o: [-ee, look > 0 ? -PN : PN], n: [-look, 0], L: 2 * PN, top: () => 0 };
      for (let u = R(1, 4); u < f.L - 1; u += R(2.5, lite ? 14 : 7))
        run(f, u, -0.22, R(0.4, 1.8), R(0.4, 0.9), R() < 0.7 ? RUST : BLACK, R(0.4, 0.9));
      for (const u of [31, 75, 118]) stencil(f, "LIVE 750 V", u, -0.62, 0.3, WARN.map((v) => (v * TILE) / CAST) as V3);
      for (const z of [-1, 1]) {
        const g: Face = {
          o: [-ee, z > 0 ? (look > 0 ? PN : TN) : look > 0 ? -TN : -PN],
          n: [-look, 0],
          L: TN - PN,
          top: () => 4.6,
        };
        for (let u = R(0.5, 2); u < g.L - 0.5; u += R(1.2, 3.5))
          run(g, u, 4.5, R(0.5, 1.8), R(1.5, 4.4), R() < 0.6 ? BLACK : WET, 0.9);
        stencil(g, any(["A", "B", "C", "D"] as Art[]), 1.6, 2.6, 0.6, PALE.map((v) => (v * TILE) / CAST) as V3);
      }
    }
  // where no lamp has burnt for years nobody has cleaned either: black down from the slab, damp up from the floor
  for (const f of all)
    for (let u = R(0.5, 3); u < f.L - 1; u += R(2.2, lite ? 9 : 4.6)) {
      run(f, u, 5.05, R(1.2, 3), R(2.4, 4.6), BLACK, R(0.55, 0.95));
      if (R() < 0.6) stain(f, u + R(-1, 1), R(0.3, 0.7), R(2, 4.4), R(1, 1.9), R() < 0.35 ? MOSS : SOOT, R(0.6, 0.9));
    }
  return M.mesh();
}
