// What has happened to Road Kill's concrete, each mark once and where it belongs (the arena shader's HAS_AGE has the broad
// weathering, docs/handoff/roadkill2.md): water run down from the parapets' joints, lost pipes and bearing shelves, rust from
// steel in the wall, repairs, spalls, tyre scrapes at car height, and what people left there: graffiti (most of it painted
// over since), posters, stencilled numbers, signs, chevrons. One draw of flat quads a finger off the faces, multiplied into
// the lit wall like the floors' paint (paint.ts), so it takes the lightmap, the lamps and the hour. Runs, stains, scrapes and
// roller patches are worked out in the shader from their own seed: no two alike; the rest is public/textures/
// roadkill_wall.webp (tools/roadkill_wall.py).
import * as THREE from "three";
import { profile } from "../sim/arena.ts";
import { PIPES, PLATES } from "../sim/arenas/roadkillDress.ts";
import RECTS from "../../data/roadkillwall.json" with { type: "json" };

import {
  RIM,
  BLACK,
  WET,
  RUST,
  LIME,
  MOSS,
  SOOT,
  DROPPINGS,
  RUBBER,
  SCUFF,
  GREYS,
  INK,
  CHALK,
  YELLOW,
  CHEVRON,
  JOINT,
  wallMarks,
  type Face,
  type V3,
} from "./wallMarks.ts";

type Art = keyof typeof RECTS;

export function makeRoadkillWalls(fogDensity: number, lite: boolean): THREE.Mesh {
  const marks = wallMarks<Art>(RECTS, "textures/roadkill_wall.webp", fogDensity, lite);
  const { R, any, put, art, stencil, run, stain, roller, scrape, rusty, weather, spall, posters } = marks;

  // ── the ramps' sides ──
  // (u from the foot up; the edge beam hangs 0.7 down over the wall; buttresses from 45% on, every 6 m)
  const ramp = (o: [number, number], n: [number, number], d: number, h: number, up: 1 | -1, shape = "ease"): Face => ({
    o,
    n,
    L: d,
    top: (u) => h * profile(shape, Math.min(1, Math.max(0, up > 0 ? u / d : 1 - u / d))),
  });
  // (faces run along (n.z, -n.x) from their origin)
  const vs = new Map<string, Face>(),
    fs = new Map<string, Face>();
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) {
      for (const inner of [true, false]) {
        const nx = inner ? -sx : sx,
          x = sx * (inner ? 92.5 : 106.5);
        // (along -nx in z: from the end where that starts)
        const dz = -nx;
        const from = dz * sz > 0 ? sz * 9 : sz * 49;
        const f = ramp([x, from], [nx, 0], 40, 8, dz * sz > 0 ? -1 : 1);
        vs.set(`${sx}${sz}${inner ? "i" : "o"}`, f);
        weather(f, 0, 40, 0.7, 0, 1.4);
      }
      const nz = -sz,
        dx = nz,
        from = dx * sx > 0 ? sx * 8 : sx * 58;
      const f = ramp([from, sz * 109], [0, nz], 50, 14, dx * sx > 0 ? -1 : 1);
      fs.set(`${sx}${sz}`, f);
      weather(f, 0, 50, 0.7, 0, 1.6);
    }
  /** A place on a face by its world coordinate along it. */
  const at = (f: Face, c: number): number => (f.n[0] ? (f.o[1] - c) / f.n[0] : (c - f.o[0]) / f.n[1]);
  const V = (k: string): Face => vs.get(k)!,
    F = (k: string): Face => fs.get(k)!;
  // the buttresses' fronts: each its own story
  const rib = (n: [number, number], x: number, z: number, h: number): void => {
    const f: Face = { o: [x + n[0] * 0.36, z + n[1] * 0.36], n, L: 0.9, top: () => h };
    const what = R();
    if (what < 0.5) run(f, R(-0.15, 0.15), h, R(0.5, 0.86), h * R(0.2, 0.95), BLACK, R(0.6, 1));
    else if (what < 0.68) run(f, R(-0.1, 0.1), h, 0.7, h * R(0.3, 0.7), LIME, R(0.4, 0.8));
    else if (what < 0.8) rusty(f, -0.2, h * R(0.5, 0.9));
    if (R() < 0.45) stain(f, 0, 0.4, 0.88, R(0.8, 2), MOSS, 0.8);
    if (R() < 0.4) scrape(f, 0, R(0.5, 1), 0.86, R(0.2, 0.5), RUBBER);
    if (R() < 0.16) spall(f, "spalltall", R(-0.1, 0.1), h * R(0.25, 0.6), 0.55);
    else if (R() < 0.14) roller(f, 0, R(0.8, 1.8), 0.86, R(0.9, 1.8));
  };
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) {
      for (const c of [31, 25, 19, 13]) {
        const h = 8 * profile("ease", (49 - c) / 40) - 0.8;
        rib([-sx, 0], sx * 92.5, sz * c, h);
        rib([sx, 0], sx * 106.5, sz * c, h);
      }
      for (const c of [35.5, 29.5, 23.5, 17.5, 11.5])
        rib([0, -sz], sx * c, sz * 109, 14 * profile("ease", (58 - c) / 50) - 0.8);
    }
  // the end blocks' faces: under the viaduct's ends, behind them, under the flyover's
  const flat = (x: number, z: number, n: [number, number], half: number, h: number): Face => ({
    o: [x - n[1] * half, z + n[0] * half],
    n,
    L: half * 2,
    top: () => h,
  });
  const blockW = flat(-92, 0, [1, 0], 9, 6.7),
    blockE = flat(92, 0, [-1, 0], 9, 6.7),
    backW = flat(-107, 0, [-1, 0], 9, 7.5),
    backE = flat(107, 0, [1, 0], 9, 7.5),
    blockS = flat(0, -109, [0, 1], 8, 12.7),
    blockN = flat(0, 109, [0, -1], 8, 12.7);
  for (const f of [blockW, blockE, backW, backE, blockS, blockN]) weather(f, 0, f.L, 0, 0.6, 1.3);
  // the warehouse's roof ramp
  const roofE = ramp([-50, -9], [1, 0], 25, 10, -1, "linear"),
    roofW = ramp([-62, -34], [-1, 0], 25, 10, 1, "linear");
  // (its foot is at z -9, its top at the warehouse)
  roofE.top = (u) => (10 * u) / 25;
  roofW.top = (u) => 10 - (10 * u) / 25;
  for (const f of [roofE, roofW]) weather(f, 0, 25, 0.7, 0, 1.1);

  // graffiti: every piece once, the big ones where one sees them from the yard, old ones half under grey
  const e = 0.98;
  art(V("-11i"), "sendit", at(V("-11i"), 22), 2.0, 4.8, 0.02, e);
  roller(V("-11i"), at(V("-11i"), 28), 1.7, 3.8, 1.7, GREYS[1]);
  art(V("-11i"), "nobrakes", at(V("-11i"), 28.3), 1.75, 2.6, 0.05, e);
  art(V("-1-1i"), "turbo", at(V("-1-1i"), -28), 1.7, 4.4, -0.02, e);
  art(V("-1-1i"), "zoom", at(V("-1-1i"), -16.2), 1.6, 2.4, 0.08, e);
  art(V("11i"), "honk", at(V("11i"), 28), 1.6, 3.9, 0, e);
  art(V("11i"), "rat", at(V("11i"), 21.6), 1.1, 1.9, 0, e);
  art(V("1-1i"), "gap", at(V("1-1i"), -22), 2.1, 4.2, 0.03, e);
  roller(V("1-1i"), at(V("1-1i"), -34), 1.3, 3.2, 1.3, GREYS[0]);
  art(V("1-1i"), "late", at(V("1-1i"), -34.4), 1.25, 2.3, 0.04, e);
  art(V("11o"), "tyre", at(V("11o"), 22), 2.0, 3.4, 0, e);
  art(V("-11o"), "oops", at(V("-11o"), 22), 1.9, 4.2, 0, e);
  art(V("1-1o"), "fly49", at(V("1-1o"), -28), 1.8, 3.4, 0.05, e);
  art(F("-11"), "rush", at(F("-11"), -26.5), 2.4, 5.0, 0.02, e);
  art(F("-11"), "crown", at(F("-11"), -38.6), 1.5, 1.9, 0, e);
  art(F("11"), "fullsend", at(F("11"), 32.5), 2.3, 5.1, -0.02, e);
  art(F("11"), "goat", at(F("11"), 20.5), 2.2, 2.6, 0, e);
  art(F("1-1"), "car", at(F("1-1"), 26.5), 1.9, 4.2, 0, e);
  art(F("1-1"), "nobrakes", at(F("1-1"), 38.5), 1.7, 2.8, -0.06, e);
  roller(F("-1-1"), at(F("-1-1"), -20.4), 2.0, 4.6, 2.2, GREYS[2]);
  art(F("-1-1"), "sendit", at(F("-1-1"), -32.6), 2.2, 4.4, 0.03, 0.7);
  roller(F("-1-1"), at(F("-1-1"), -33.6), 1.5, 2.4, 1.5, GREYS[3]);
  posters(blockW, 3.2, 2.1, ["nova", "nova", "shreds", "demolition"], 1.15);
  posters(blockE, 10.5, 2.0, ["thunderpipe", "zapra", "zapra"], 1.15);
  posters(blockS, 9.6, 2.3, ["demolition", "hypergrip", "shreds", "pitstop"], 1.25);
  posters(blockN, 2.4, 2.2, ["pitstop", "nova", "lostcar"], 1.25);
  posters(backE, 5, 2, ["hypergrip", "shreds"], 1.2);
  art(blockE, "gap", 5, 2.3, 3.6, -0.03, e);
  art(blockW, "goat", 13, 2.2, 2.5, 0.03, e);
  art(roofE, "fly49", 19, 2.3, 3.4, 0.04, e);
  art(roofW, "honk", 5.4, 2.2, 3.6, 0, e);
  // numbers and signs
  stencil(V("-11i"), "RAMP A", at(V("-11i"), 34.5), 1.5, 0.5);
  stencil(V("11i"), "RAMP B", at(V("11i"), 34.6), 1.35, 0.5, INK);
  stencil(V("1-1i"), "RAMP C", at(V("1-1i"), -38), 1.0, 0.42);
  stencil(V("-1-1i"), "RAMP D", at(V("-1-1i"), -34.2), 1.5, 0.5, YELLOW);
  stencil(F("11"), "KEEP CLEAR", at(F("11"), 26.4), 1.5, 0.5, YELLOW);
  art(F("-1-1"), "oops", at(F("-1-1"), -25.4), 2.3, 3.4, -0.03, e);
  stencil(F("-1-1"), "NO STOPPING", at(F("-1-1"), -26.6), 4.7, 0.46);
  stencil(F("1-1"), "BM 14.02", at(F("1-1"), 14.6), 1.8, 0.24, INK);
  stencil(F("-11"), "DO NOT JUMP", at(F("-11"), -14.5), 3.4, 0.5);
  stencil(blockS, "INSP 10/47 OK", 3.4, 3.4, 0.3);
  stencil(blockN, "INSP 3/48 ???", 11, 3.6, 0.32, INK);
  art(F("1-1"), "survey", at(F("1-1"), 15.9), 1.8, 0.34, 0, 1);
  art(V("11i"), "survey", at(V("11i"), 15.4), 2.2, 0.3, 0, 1);
  // spalls: a few, the worst ones
  spall(V("-11i"), "spallwide", at(V("-11i"), 16.2), 4.4, 1.5);
  spall(V("1-1i"), "spallround", at(V("1-1i"), -15.8), 1.7, 0.9);
  spall(V("11i"), "spallstrip", at(V("11i"), 28.4), 3.2, 1.9);
  spall(F("-11"), "spallround", at(F("-11"), -20.4), 6.2, 1.2, 0.8);
  spall(F("1-1"), "spallwide", at(F("1-1"), 20.6), 5.2, 1.9, Math.PI);
  spall(F("-1-1"), "spalltall", at(F("-1-1"), -14.4), 4.2, 1.0);
  spall(blockN, "spallwide", 13.2, 8.2, 1.8);
  spall(roofE, "spallround", 15, 3.8, 0.9);

  // ── the pipes: what runs on from the ones that have lost their feet ──
  for (const q of PIPES) {
    const f: Face = { o: [q.x, q.z], n: q.out, L: 1, top: () => q.y1 };
    run(f, 0, q.y1 + 0.1, 0.8, (q.y1 - q.y0) * 0.6, WET, 0.8);
    if (q.y0 > 1) {
      run(f, 0, q.y0 + 0.2, 1.05, q.y0, BLACK, 1);
      run(f, 0.05, q.y0, 0.5, q.y0 * 0.8, LIME, 0.8);
      stain(f, 0, 0.6, 1.04, 1.4, MOSS, 0.9);
    }
  }

  // ── the piers: every one a character of its own ──
  type Look = {
    x: number;
    z: number;
    r: number;
    h: number;
    id: Art;
    ink?: V3;
    /** Chevrons up to this height (0 none), scraped this much. */
    warn: number;
    /** Red and white instead of black and yellow. */
    red?: boolean;
    hits: number;
    /** What is stuck or sprayed on it: face (0 +x, 1 +x+z, 2 +z ... round), height, width. */
    on: [Art, number, number, number][];
    grey?: [number, number, number, V3][];
    wet?: number[];
    lime?: number[];
    spall?: [Art, number, number, number];
    dirt?: V3;
  };
  const LOOKS: Look[] = [
    { x: -71, z: 0, r: 1.3, h: 4.5, id: "RK-V1", warn: 1.5, hits: 3, on: [["nova", 0, 2.5, 0.9], ["lostcar", 4, 2.3, 0.7]], wet: [2, 3], dirt: MOSS },
    { x: -26, z: 0, r: 1.3, h: 4.5, id: "RK-V2", ink: INK, warn: 0, hits: 6, on: [["crown", 0, 2.6, 0.95], ["rat", 7, 1.3, 0.9]], grey: [[1, 1.7, 1.8, GREYS[0]], [0, 1.2, 1.2, GREYS[3]], [4, 1.8, 1.6, GREYS[2]]], lime: [3], spall: ["spalltall", 5, 2.7, 0.75] },
    { x: 26, z: 0, r: 1.3, h: 4.5, id: "RK-V3", red: true,
      warn: 1.9, hits: 2, on: [["shreds", 1, 2.8, 0.95], ["demolition", 0, 2.7, 0.9], ["hypergrip", 3, 2.7, 0.9]], wet: [6, 5], lime: [6], dirt: MOSS },
    { x: 71, z: 0, r: 1.3, h: 4.5, id: "RK-V4", ink: YELLOW, warn: 0, hits: 4, on: [["zoom", 4, 1.7, 1.0], ["zapra", 5, 2.2, 0.85]], grey: [[0, 1.6, 1.3, GREYS[1]]], wet: [1, 0, 7], spall: ["spallround", 3, 1.6, 0.8] },
    { x: -9.5, z: -70, r: 1.15, h: 8.8, id: "RK-F1 W", warn: 2.1, hits: 5, on: [["pitstop", 0, 2.9, 0.85], ["late", 6, 2.7, 0.9]], wet: [3, 4], lime: [0], dirt: WET },
    { x: 9.5, z: -70, r: 1.15, h: 8.8, id: "RK-F1 E", warn: 2.1, hits: 2, on: [["thunderpipe", 4, 3, 0.85]], grey: [[2, 3.2, 1.7, GREYS[4]], [6, 3, 1.2, GREYS[0]]], wet: [0, 1, 7], spall: ["spalltall", 2, 6.1, 0.8] },
    { x: -9.5, z: -26, r: 1.15, h: 8.8, id: "RK-F2 W", ink: INK, red: true,
      warn: 1.4, hits: 3, on: [["fly49", 2, 2.2, 0.95], ["nova", 1, 2.4, 0.8], ["nova", 0, 2.4, 0.85]], wet: [5], lime: [4, 5], dirt: MOSS },
    { x: 9.5, z: -26, r: 1.15, h: 8.8, id: "RK-F2 E", warn: 0, hits: 7, on: [["nobrakes", 4, 2.1, 0.95], ["shreds", 3, 2.0, 0.85]], grey: [[5, 1.9, 1.9, GREYS[3]], [2, 1.5, 1.1, GREYS[1]]], wet: [2, 6], spall: ["spallround", 0, 3.6, 0.75] },
    { x: 0, z: 31, r: 1.1, h: 10.5, id: "RK-F3", warn: 1.6, hits: 1, on: [], wet: [6, 7], lime: [6] },
    { x: 0, z: 47, r: 1.1, h: 10.5, id: "RK-F4", ink: YELLOW, warn: 0, hits: 1, on: [["goat", 2, 2.4, 0.85]], wet: [2, 3], dirt: WET },
  ]; // prettier-ignore
  for (const p of LOOKS) {
    const wide = p.r * 0.828;
    const side = (k: number): Face => {
      const a = ((k & 7) * Math.PI) / 4;
      const n: [number, number] = [Math.round(Math.cos(a) * 1e6) / 1e6, Math.round(Math.sin(a) * 1e6) / 1e6];
      return { o: [p.x + n[0] * p.r, p.z + n[1] * p.r], n, L: wide, top: () => p.h };
    };
    for (let k = 0; k < 8; k++) {
      const f = side(k);
      // (a tone of its own on every pier, all the way round)
      stain(f, 0, 0.9, wide, R(1.2, 2.4), p.dirt ?? WET, R(0.4, 0.9));
      if (R() < 0.7) run(f, R(-0.2, 0.2), p.h, R(0.4, wide), p.h * R(0.1, 0.4), BLACK, R(0.4, 0.8));
      if (p.warn) put(f, 0, 0.5 + p.warn / 2, wide, p.warn, CHEVRON, [k & 1 ? -1 : 1, p.red ? 1 : 0, 0], 1);
    }
    for (const k of p.wet ?? []) run(side(k), 0, p.h, wide, p.h * R(0.65, 0.98), BLACK, 1);
    for (const k of p.lime ?? []) run(side(k), R(-0.1, 0.1), p.h, wide * 0.8, p.h * R(0.4, 0.75), LIME, 0.9);
    for (const [k, y, h, c] of p.grey ?? []) roller(side(k), 0, y, wide * 0.98, h, c);
    for (const [n, k, y, w] of p.on) art(side(k), n, 0, y, Math.min(w, wide), R(-0.05, 0.05), e);
    for (let i = 0; i < p.hits; i++) {
      const f = side(Math.floor(R(0, 8))),
        y = R(0.7, 1.7);
      scrape(f, 0, y, wide, R(0.2, 0.6), R() < 0.65 ? RUBBER : SCUFF, 1);
      if (R() < 0.5 && !lite) art(f, "chips", 0, y, wide * 0.95, R(0, 6.28));
    }
    if (p.spall) spall(side(p.spall[1]), p.spall[0], 0, p.spall[2], p.spall[3]);
    for (const k of [0, 4]) stencil(side(k), p.id, 0, 3.55, Math.min(0.42, (wide * 0.92) / RECTS[p.id][4]), p.ink);
    for (const k of [2, 6]) stencil(side(k), p.id, 0, 3.75, Math.min(0.36, (wide * 0.86) / RECTS[p.id][4]), p.ink);
  }
  // the hammerheads' faces: under the girders' ends, birds and leaks
  for (const [x, z, r, y, w, alongX] of [
    [-71, 0, 1.3, 6.8, 15, true],
    [-26, 0, 1.3, 6.8, 15, true],
    [26, 0, 1.3, 6.8, 15, true],
    [71, 0, 1.3, 6.8, 15, true],
    [0, 31, 1.1, 12.8, 13, false],
    [0, 47, 1.1, 12.8, 13, false],
  ] as [number, number, number, number, number, boolean][])
    for (const s of [-1, 1]) {
      const n: [number, number] = alongX ? [s, 0] : [0, s];
      const f: Face = { o: [x + n[0] * r * 0.8, z + n[1] * r * 0.8], n, L: w, top: () => y };
      const deep = (u: number): number =>
        0.88 + 1.38 * Math.min(1, Math.max(0, (w / 2 - Math.abs(u)) / (w / 2 - r - 0.5)));
      for (let u = -w / 2 + R(0.4, 1.4); u < w / 2 - 0.3; u += R(0.7, 3)) {
        const h = deep(Math.abs(u) + 0.3);
        run(f, u, y, R(0.3, 1.2), h * R(0.4, 0.98), any([BLACK, BLACK, WET, LIME, DROPPINGS]), R(0.5, 1));
      }
      stencil(
        f,
        any(["BOLT 9 LOOSE", "INSP 10/47 OK", "REPAINT 2039", "MAX 40 t"] as Art[]),
        R(-1.6, 1.6),
        y - 1.2,
        0.26,
        R() < 0.5 ? INK : CHALK,
      );
    }
  // the portals' beams
  for (const [z, birds] of [
    [-70, 1],
    [-26, 0],
  ])
    for (const s of [-1, 1]) {
      const f: Face = { o: [0, z + s * 0.95], n: [0, s], L: 21.6, top: () => 10.6 };
      for (let u = -10.4; u < 10.4; u += R(0.8, 3.6)) {
        const white = birds && Math.abs(u) < 4.6;
        run(
          f,
          u,
          10.6,
          white ? R(0.25, 0.7) : R(0.3, 1.5),
          R(0.5, 1.76),
          white && R() < 0.8 ? DROPPINGS : any([BLACK, WET, WET, LIME, RUST]),
          R(0.6, 1),
        );
      }
      art(f, z === -70 ? "bump" : "route", s * 6.6, 9.7, 1.3, 0, 1, 0.034);
      stencil(f, z === -70 ? "SPAN 1" : "SPAN 2", s * -2.2, 9.65, 0.62, z === -70 ? CHALK : INK);
      if (z === -26 && s > 0) spall(f, "spallstrip", 7.4, 9.0, 1.8);
    }

  // ── the decks' edges: leaks at the joints, span numbers ──
  const edge = (
    o: [number, number],
    n: [number, number],
    L: number,
    y: number,
    plates: number[],
    along: (c: number) => number,
  ): void => {
    const slab: Face = { o, n, L, top: () => y },
      lip: Face = { o: [o[0] + n[0] * 0.12, o[1] + n[1] * 0.12], n, L, top: () => y };
    for (const c of plates) {
      const u = along(c);
      run(lip, u, y + 0.04, R(0.7, 1.4), 0.5, R() < 0.6 ? RUST : BLACK, 0.9);
      run(slab, u, y - 0.48, R(0.6, 1.8), 0.7, any([BLACK, LIME, RUST]), 1);
      put(slab, u, y - 0.85, 0.1, 0.7, JOINT, SOOT, 0.9);
    }
    for (let u = R(1, 5); u < L - 1; u += R(1.8, 8)) {
      run(slab, u, y - 0.48, R(0.4, 2.6), R(0.35, 0.72), any([BLACK, BLACK, WET, LIME]), R(0.5, 1));
      if (R() < 0.4) stain(lip, u + R(-1, 1), y - 0.2, R(0.8, 3), 0.5, any([SOOT, WET, SCUFF]), 0.7, 0.024);
    }
  };
  edge([-92, 9], [0, 1], 184, 8, PLATES.viaductN, (c) => c + 92);
  edge([92, -9], [0, -1], 184, 8, PLATES.viaductS, (c) => 92 - c);
  edge([8, 109], [1, 0], 218, 14, PLATES.flyoverE, (c) => 109 - c);
  edge([-8, -109], [-1, 0], 218, 14, PLATES.flyoverW, (c) => c + 109);
  const north: Face = { o: [-92, 9], n: [0, 1], L: 184, top: () => 8 },
    south: Face = { o: [92, -9], n: [0, -1], L: 184, top: () => 8 };
  for (const [f, u, n] of [
    [north, 44, "SPAN 3"],
    [north, 131, "SPAN 4"],
    [south, 40, "SPAN 5"],
    [south, 150, "SPAN 1"],
  ] as [Face, number, Art][])
    stencil(f, n, u, 7.14, 0.42);
  art(north, "h68", 7, 7.3, 0.95, 0, 1, 0.18);
  art(south, "h68", 7, 7.3, 0.95, 0, 1, 0.18);
  art(north, "warn", 176, 7.3, 0.95, 0, 1, 0.18);

  // the girders' outer sides: out of the slab's shade they weather too, each length differently
  for (const [f, y, h, piers] of [
    [{ o: [-92, 5.95], n: [0, 1], L: 184, top: () => 6.8 }, 6.8, 0.9, [21, 66, 118, 163]],
    [{ o: [92, -5.95], n: [0, -1], L: 184, top: () => 6.8 }, 6.8, 0.9, [21, 66, 118, 163]],
    [{ o: [5.55, 32], n: [1, 0], L: 141, top: () => 12.8 }, 12.8, 1.2, [1, 58, 102]],
    [{ o: [-5.55, -109], n: [-1, 0], L: 141, top: () => 12.8 }, 12.8, 1.2, [39, 83, 140]],
  ] as [Face, number, number, number[]][])
    for (let u = R(1, 4); u < f.L - 1; u += R(1.5, 7) / (lite ? 0.5 : 1)) {
      const off = piers.some((p) => Math.abs(p - u) < 10.5) ? 0.095 : 0.022;
      run(f, u, y, R(0.4, 2.2), h * R(0.5, 1), any([BLACK, BLACK, WET, RUST, LIME]), R(0.5, 1), off);
    }

  // ── the wall round the yard ──
  const H = 124;
  // (what stands against it: strips, ramps, blocks)
  const rim = (n: [number, number], from: number, to: number, foot = 1.35): void => {
    const f: Face = { o: [-n[0] * H + n[1] * from, -n[1] * H + n[0] * -from], n, L: to - from, top: () => 13.9 };
    weather(f, 0, f.L, 0, foot, 1);
  };
  for (const n of [
    [1, 0],
    [-1, 0],
  ] as [number, number][]) {
    const f: Face = { o: [-n[0] * H, n[0] * 60], n, L: 120, top: () => 13.9 };
    weather(f, 0, 120, 0, 1.35, 1.1);
    const big = n[0] > 0 ? (["fullsend", "turbo", "tyre"] as Art[]) : (["rush", "sendit", "car"] as Art[]);
    big.forEach((g, i) => art(f, g, 15.7 + i * 45.3 + (i === 1 ? -14 : 0), 3.9, i === 1 ? 7.4 : 6, 0, 0.9, 0.03, RIM));
    roller(f, 77, 3.2, 5.4, 2.6, GREYS[n[0] > 0 ? 2 : 1]);
    roller(f, 80, 4.2, 3.2, 1.8, GREYS[3]);
    stencil(f, n[0] > 0 ? "BAY 07" : "BAY 12", 38.6, 5.4, 1.5);
    stencil(f, n[0] > 0 ? "DRAIN 6" : "DRAIN 11", 92, 2.3, 0.4, INK);
    spall(f, "spallwide", n[0] > 0 ? 69 : 98, 7.4, 2.6);
  }
  for (const n of [
    [0, 1],
    [0, -1],
  ] as [number, number][]) {
    rim(n, -96, -58);
    rim(n, 58, 96);
    const f: Face = { o: [-n[1] * 96, -n[1] * H], n, L: 192, top: () => 13.9 };
    art(f, n[1] > 0 ? "goat" : "honk", 20, 4, n[1] > 0 ? 4 : 6, 0, 0.9, 0.03, RIM);
    art(f, n[1] > 0 ? "oops" : "gap", 171, 4, 6, 0.02, 0.9, 0.03, RIM);
    posters(f, 28.6, 2.6, n[1] > 0 ? ["zapra", "shreds", "zapra"] : ["thunderpipe", "nova"], 1.3);
  }

  // ── the warehouses: water off the cornice, down over the brick ──
  const dark = (f: Face, y: number, foot: number): void => {
    for (let u = R(0.5, 4); u < f.L - 0.5; u += R(2.2, 9) / (lite ? 0.5 : 1))
      run(f, u, y, R(0.4, 2), (y - foot) * R(0.2, 1), R() < 0.8 ? BLACK : LIME, R(0.5, 0.95));
  };
  const house = (x: number, z: number, w: number, d: number, h: number): void => {
    for (const f of [
      flat(x + w / 2, z, [1, 0], d / 2, h),
      flat(x - w / 2, z, [-1, 0], d / 2, h),
      flat(x, z + d / 2, [0, 1], w / 2, h),
      flat(x, z - d / 2, [0, -1], w / 2, h),
    ]) {
      if (Math.abs(f.o[0]) > 123 && f.n[0]) continue;
      if (Math.abs(f.o[1]) > 123 && f.n[1]) continue;
      dark(f, h - 0.85, 5.1);
      if (!lite) dark(f, 4.6, R(0.4, 2.4));
    }
  };
  house(38, 52, 22, 48, 11);
  house(68, 52, 22, 48, 13);
  house(-46, -50, 32, 32, 10);
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) {
      const x = sx * 115.5,
        z = sz * 82;
      house(x, z, 17, 44, 10 + ((x * 3 + z) & 3) * 2);
    }

  return marks.mesh();
}
