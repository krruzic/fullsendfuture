// HIRISE's dressing inside the play space that isn't arena geometry (nothing here collides or is baked):
//   the lift   the generated cage (src/sim/arenas/models/hirise.ts LIFTCAGE) riding world.lifts[0], its lamps and the
//              call boards on the mast at every level: four dots (where it is), an arrow (the way it is heading),
//              green while it waits, amber flashing just before it leaves and while it moves
//   paint      bay lines, lane arrows, hatching at the lift and the open edges, speed-bump stripes and the big level
//              numerals on floors, columns' walls and the stair cores, all from one canvas atlas drawn with the
//              game's own typeface (Big Shoulders Display); blended as dst x (1 + paint), so it sits in the baked light
//   signs      lit boxes hung from the ceilings (above car height): EXIT at the stair cores, LIFT, UP / DOWN at the
//              ramps and the corkscrew, the level's number
import { RAW } from "./caps.ts";
import * as THREE from "three";
import { dressing } from "./assets.ts";
import { HASH_GLSL } from "./env/kit.ts";
import { envMat } from "./env/envTex.ts";
import { loadImage } from "./images.ts";
import bsUrl from "../../assets/fonts/BigShouldersDisplay.woff2?url";
import type { Arena } from "../sim/arena.ts";
import {
  ATRIUM,
  BAYS,
  FH,
  HELIX,
  helixY,
  HX,
  HZ,
  islands,
  LEVELS,
  LEVEL_TINT,
  LIFT,
  PITCH,
  RAMPS,
  SLAB,
} from "../sim/arenas/hirise.ts";
import { LIFTCAGE } from "../sim/arenas/models/hirise.ts";
import { meshArrays } from "../sim/arena.ts";
import type { World } from "../sim/world.ts";

const CELLS = 5;
const GLYPHS = [
  ..."0123456789",
  "P",
  "arrow",
  "hatch",
  "solid",
  "UP",
  "DOWN",
  "EXIT",
  "LIFT",
  "STAIRS",
  "ROOF",
  "bump",
  "HIRISE",
  "LEVEL",
  "zebra",
  "man",
];
// (25 cells: the grid is full)
const cellOf = (g: string) => GLYPHS.indexOf(g);

function drawAtlas(cv: HTMLCanvasElement | OffscreenCanvas, font: string): void {
  const S = 400;
  cv.width = cv.height = S * CELLS;
  const g = cv.getContext("2d") as CanvasRenderingContext2D;
  g.clearRect(0, 0, cv.width, cv.height);
  g.fillStyle = "#fff";
  g.strokeStyle = "#fff";
  g.textAlign = "center";
  g.textBaseline = "middle";
  GLYPHS.forEach((name, i) => {
    const ox = (i % CELLS) * S,
      oy = Math.floor(i / CELLS) * S;
    g.save();
    g.beginPath();
    g.rect(ox + 2, oy + 2, S - 4, S - 4);
    g.clip();
    g.translate(ox + S / 2, oy + S / 2);
    const k = S / 256;
    g.scale(k, k);
    if (name === "solid") g.fillRect(-124, -124, 248, 248);
    else if (name === "hatch" || name === "bump") {
      const w = name === "hatch" ? 34 : 64;
      for (let q = -8; q <= 8; q++) {
        g.beginPath();
        g.moveTo(q * w * 2 - 256, 128);
        g.lineTo(q * w * 2 + w - 256, 128);
        g.lineTo(q * w * 2 + w, -128);
        g.lineTo(q * w * 2, -128);
        g.fill();
      }
    } else if (name === "zebra") {
      // a walkway: two edge lines and cross bars
      g.fillRect(-124, -124, 14, 248);
      g.fillRect(110, -124, 14, 248);
      for (let q = -3; q <= 3; q++) g.fillRect(-92, q * 36 - 9, 184, 18);
    } else if (name === "man") {
      g.beginPath();
      g.arc(0, -86, 22, 0, Math.PI * 2);
      g.fill();
      g.fillRect(-26, -58, 52, 78);
      g.fillRect(-26, 20, 20, 92);
      g.fillRect(6, 20, 20, 92);
      g.fillRect(-48, -56, 16, 70);
      g.fillRect(32, -56, 16, 70);
    } else if (name === "arrow") {
      g.beginPath();
      g.moveTo(0, -112);
      g.lineTo(62, -22);
      g.lineTo(22, -22);
      g.lineTo(22, 112);
      g.lineTo(-22, 112);
      g.lineTo(-22, -22);
      g.lineTo(-62, -22);
      g.closePath();
      g.fill();
    } else {
      const big = name.length === 1;
      g.font = `900 ${big ? 250 : name.length > 5 ? 74 : name.length > 4 ? 92 : 118}px ${font}`;
      if (name === "HIRISE") {
        // fills its cell (drawn on a quad of the word's own shape, 2.7 : 1)
        g.font = `900 100px ${font}`;
        g.scale(240 / Math.max(1, g.measureText(name).width), 3.1);
      }
      g.fillText(name, 0, big ? 12 : 6);
    }
    g.restore();
  });
}

/** Quads into flat arrays: centre c, half-right r, half-up u (world vectors), a glyph cell, a colour, wear 0..1. */
class Quads {
  pos: number[] = [];
  uv: number[] = [];
  col: number[] = [];
  add(
    c: number[],
    r: number[],
    u: number[],
    glyph: string,
    col: THREE.Color,
    k = 1,
    rep?: [number, number],
    wear = 1,
  ): void {
    const i = cellOf(glyph);
    const m = 0.008;
    const u0 = (i % CELLS) / CELLS + m,
      v0 = Math.floor(i / CELLS) / CELLS + m,
      d = 1 / CELLS - 2 * m;
    const nu = rep?.[0] ?? 1,
      nv = rep?.[1] ?? 1;
    // repeated cells are cut into nu x nv quads (the atlas can't wrap)
    for (let a = 0; a < nu; a++)
      for (let b = 0; b < nv; b++) {
        const P = (s: number, t: number) => {
          const fs = ((a + s) / nu) * 2 - 1,
            ft = ((b + t) / nv) * 2 - 1;
          return [c[0] + r[0] * fs + u[0] * ft, c[1] + r[1] * fs + u[1] * ft, c[2] + r[2] * fs + u[2] * ft];
        };
        const corners: [number, number][] = [
          [0, 0],
          [1, 0],
          [1, 1],
          [0, 0],
          [1, 1],
          [0, 1],
        ];
        for (const [s, t] of corners) {
          this.pos.push(...P(s, t));
          this.uv.push(u0 + d * s, 1 - (v0 + d * (1 - t)));
          this.col.push(col.r * k, col.g * k, col.b * k, wear);
        }
      }
  }
  geometry(): THREE.BufferGeometry {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(this.pos, 3));
    geo.setAttribute("uv", new THREE.Float32BufferAttribute(this.uv, 2));
    geo.setAttribute("color", new THREE.Float32BufferAttribute(this.col, 4));
    return geo;
  }
}

const lin = (hex: string) => new THREE.Color(hex).convertSRGBToLinear();
/** The concrete the paint goes on (linear albedo): paint multiplies what is drawn by its colour over this. */
const BASE = 0.3;

export function makeHiriseDress(arena: Arena, fogDensity: number): { root: THREE.Group; update(w: World): void } {
  const root = new THREE.Group();
  const world = arena.world;
  const cv = document.createElement("canvas");
  drawAtlas(cv, "sans-serif");
  const atlas = new THREE.CanvasTexture(cv);
  atlas.anisotropy = 8;
  atlas.generateMipmaps = true;
  void dressing(
    new FontFace("HiriseBS", `url(${bsUrl})`, { weight: "100 900" })
      .load()
      .then((f) => {
        document.fonts.add(f);
        drawAtlas(cv, "HiriseBS");
        atlas.needsUpdate = true;
      })
      .catch(() => undefined),
  );

  // ── paint ──
  const white = lin("#e6e6de"),
    yellow = lin("#f2c21c"),
    green = lin("#2fae62");
  const paint = new Quads();
  const K = 1 / BASE;
  /** Is there floor of level y at (x, z)? */
  const floorAt = (x: number, y: number, z: number) => {
    const h = world.raycast({ x, y: y + 1.5, z }, { x: 0, y: -1, z: 0 }, 2);
    return !!h && Math.abs(h.point.y - y) < 0.03 && h.tri < world.dynFrom;
  };
  /** A flat mark on the floor: centre, size along its own x (w) and z (l), heading (rad: 0 = +z, toward +x). */
  const mark = (
    x: number,
    y: number,
    z: number,
    w: number,
    l: number,
    yaw: number,
    glyph: string,
    col: THREE.Color,
    rep?: [number, number],
    force = false,
  ) => {
    const c = Math.cos(yaw),
      s = Math.sin(yaw);
    // (seen from above with the mark's own +z up the page, its right is -x)
    const r = [(-c * w) / 2, 0, (s * w) / 2],
      u = [(s * l) / 2, 0, (c * l) / 2];
    for (const [a, b] of [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
      [0, 0],
    ])
      if (!force && !floorAt(x + r[0] * a + u[0] * b, y, z + r[2] * a + u[2] * b)) return false;
    paint.add([x, y + 0.025, z], r, u, glyph, col, K, rep, 1);
    return true;
  };
  /** A number painted on the floor, read from the side its digits' feet point at. */
  const number = (x: number, y: number, z: number, yaw: number, n: string, h: number, col: THREE.Color) => {
    const w = h * 0.62;
    const c = Math.cos(yaw),
      s = Math.sin(yaw);
    [...n].forEach((ch, i) => {
      const o = (i - (n.length - 1) / 2) * w;
      mark(x - c * o, y, z + s * o, w, h, yaw, ch, col);
    });
  };
  const wallGeo = new Quads();
  const wall = (c: number[], r: number[], glyph: string, w: number, h: number, col: THREE.Color) =>
    wallGeo.add(c, [(r[0] * w) / 2, 0, (r[2] * w) / 2], [0, h / 2, 0], glyph, col, 1, undefined, 0.12);
  for (let lv = 0; lv < 4; lv++) {
    const y = LEVELS[lv];
    const tint = lin(LEVEL_TINT[lv]);
    // bays along the long edges and the west edge: lines, a T at each mouth, the bay's number
    let bay = 1;
    for (const sz of [-1, 1])
      for (let x = -46 - PITCH / 2; x < HX - 3; x += PITCH) {
        mark(x, y, sz * (HZ - 3.0), 0.13, 5.6, 0, "solid", white);
        const id = `${lv + 1}${String(bay++).padStart(2, "0")}`;
        if (floorAt(x + PITCH / 2, y, sz * (HZ - 6.7)))
          number(x + PITCH / 2, y, sz * (HZ - 6.7), sz > 0 ? 0 : Math.PI, id, 0.8, white);
      }
    for (let z = 8 - PITCH / 2; z < 34; z += PITCH) {
      mark(-HX + 3.0, y, z, 5.6, 0.13, 0, "solid", white);
      const id = `${lv + 1}${String(bay++).padStart(2, "0")}`;
      if (floorAt(-HX + 6.7, y, z + PITCH / 2)) number(-HX + 6.7, y, z + PITCH / 2, -Math.PI / 2, id, 0.8, white);
    }
    // (the east edge has bays on P3 and the roof)
    if (lv >= 2)
      for (let z = -23.1 - PITCH / 2; z < 25; z += PITCH) {
        mark(HX - 3.0, y, z, 5.6, 0.13, 0, "solid", white);
        const id = `${lv + 1}${String(bay++).padStart(2, "0")}`;
        if (z < 23 && floorAt(HX - 6.7, y, z + PITCH / 2))
          number(HX - 6.7, y, z + PITCH / 2, Math.PI / 2, id, 0.8, white);
      }
    // the islands' bays: a line between neighbours on both sides, one down the middle
    for (const I of islands()) {
      if (I.lv !== lv) continue;
      const len = I.pitch * I.n;
      for (let i = 0; i <= I.n; i++) {
        const t = I.t0 + I.pitch * i;
        if (I.along === "x") mark(t, y, I.c, 0.13, 10.4, 0, "solid", white, undefined, true);
        else mark(I.c, y, t, 10.4, 0.13, 0, "solid", white, undefined, true);
      }
      for (const side of [-1, 1])
        if (I.along === "x") mark(I.t0 + len / 2, y, I.c + side * 5.2, len, 0.13, 0, "solid", white);
        else mark(I.c + side * 5.2, y, I.t0 + len / 2, 0.13, len, 0, "solid", white);
    }
    // the big numerals: on the floor by the corkscrew's mouth, in the north-west bays and east of the atrium
    const digit = String(lv + 1);
    mark(HELIX.x + HELIX.half + 12, y, HELIX.z, 8, 11, -Math.PI / 2, digit, tint);
    if (!mark(-46, y, 16, 8, 11, Math.PI / 2, digit, tint)) mark(-37, y, 3, 8, 11, Math.PI / 2, digit, tint);
    mark(36, y, -30, 8, 11, Math.PI, digit, tint);
    mark(36, y, 10, 8, 11, 0, digit, tint);
    // lane arrows: out of the corkscrew, round the atrium, toward the ramps
    mark(HELIX.x + HELIX.half + 24, y, HELIX.z + 3.2, 1.6, 5, Math.PI / 2, "arrow", white);
    mark(HELIX.x + HELIX.half + 24, y, HELIX.z - 3.2, 1.6, 5, -Math.PI / 2, "arrow", white);
    for (const [x, z, yaw] of [
      [-14, 17, Math.PI / 2],
      [14, 17, Math.PI / 2],
      [32, 4, Math.PI],
      [14, -24, -Math.PI / 2],
      [-10, -24, -Math.PI / 2],
      [-17, 0, 0],
      [-40, 26, -Math.PI / 2],
      [48, -8, 0],
    ])
      mark(x, y, z, 1.6, 5, yaw, "arrow", white);
    // a centre line down the two long aisles (dashes)
    for (let x = -24; x < 40; x += 6) {
      mark(x, y, 20.5, 2.6, 0.14, 0, "solid", white);
      mark(x, y, -27, 2.6, 0.14, 0, "solid", white);
    }
    // hatching: the lift's two thresholds, the open edges of the atrium and the broken bays
    for (const sz of [-1, 1])
      mark((LIFT.x0 + LIFT.x1) / 2, y, sz * (LIFT.z1 + 1.6), 10, 2.4, 0, "hatch", yellow, [4, 1]);
    if (lv > 0) {
      mark(ATRIUM.x1 + 1.3, y, 0, 1.8, 18, 0, "hatch", yellow, [1, 8]);
      for (const sz of [-1, 1])
        mark((ATRIUM.x0 + ATRIUM.x1) / 2, y, sz * (ATRIUM.z1 + 1.3), 22, 1.8, 0, "hatch", yellow, [9, 1]);
      // ... and along the well of the ramp that comes up here
      for (const rp of RAMPS) {
        if (rp.lv !== lv - 1) continue;
        const [x0, x1, z0, z1] = rp.r;
        const L = rp.up === "n" ? z1 - z0 : x1 - x0;
        // (its open part: over the last ten metres the ramp and the deck are one floor)
        if (rp.up === "n") mark(x0 - 1.1, y, z0 + L * 0.38, 1.6, L * 0.76, 0, "hatch", yellow, [1, 9]);
        else mark(x1 - L * 0.38, y, z0 - 1.1, L * 0.76, 1.6, 0, "hatch", yellow, [9, 1]);
      }
    }
    for (const [b, x0, x1, z0, z1] of BAYS) {
      if (b !== lv) continue;
      const xa = Math.max(x0, -HX),
        xb = Math.min(x1, HX),
        za = Math.max(z0, -HZ),
        zb = Math.min(z1, HZ);
      if (x0 > -HX) mark(x0 - 1.1, y, (za + zb) / 2, 1.6, zb - za, 0, "hatch", yellow, [1, 5]);
      if (x1 < HX) mark(x1 + 1.1, y, (za + zb) / 2, 1.6, zb - za, 0, "hatch", yellow, [1, 5]);
      if (z0 > -HZ) mark((xa + xb) / 2, y, z0 - 1.1, xb - xa, 1.6, 0, "hatch", yellow, [5, 1]);
      if (z1 < HZ) mark((xa + xb) / 2, y, z1 + 1.1, xb - xa, 1.6, 0, "hatch", yellow, [5, 1]);
    }
    // speed-bump stripes (paint only) and UP / DOWN before the ramps' feet and tops
    for (const rp of RAMPS) {
      const [x0, x1, z0, z1] = rp.r;
      const at = rp.lv === lv ? 0 : rp.lv + 1 === lv ? 1 : -1;
      if (at < 0) continue;
      if (rp.up === "n") {
        const z = at ? z1 + 3 : z0 - 3;
        mark((x0 + x1) / 2, y, z, x1 - x0 - 1.5, 0.7, 0, "bump", yellow, [8, 1]);
        mark((x0 + x1) / 2 + 2.5, y, z + (at ? 5 : -5), 2.2, 5, at ? Math.PI : 0, "arrow", white);
        mark((x0 + x1) / 2 - 2.5, y, z + (at ? 5 : -5), 4.2, 4.2, at ? Math.PI : 0, at ? "DOWN" : "UP", white);
      } else {
        const x = at ? x0 - 3 : x1 + 3;
        mark(x, y, (z0 + z1) / 2, 0.7, z1 - z0 - 1.5, 0, "bump", yellow, [1, 8]);
        mark(x + (at ? -5 : 5), y, (z0 + z1) / 2 + 2.5, 2.2, 5, at ? Math.PI / 2 : -Math.PI / 2, "arrow", white);
        mark(
          x + (at ? -5 : 5),
          y,
          (z0 + z1) / 2 - 2.5,
          4.2,
          4.2,
          at ? Math.PI / 2 : -Math.PI / 2,
          at ? "DOWN" : "UP",
          white,
        );
      }
    }
    // on the walls (the painted blockwork to 4 m): the level's numeral and a P on the corkscrew block's two faces,
    // the numeral and STAIRS beside the stair lobbies; green walkways out from the lobbies
    const wy = y + 2.6;
    const bz1 = HELIX.z + HELIX.half + 0.13;
    // (and on the mouth's south jamb, the diagonal wall out to the building's edge)
    {
      const c = HELIX.x + HELIX.half - 3 + 0.09,
        cz = HELIX.z - HELIX.half + 3 + 0.09;
      wall([c, wy, cz], [Math.SQRT1_2, 0, -Math.SQRT1_2], digit, 1.7, 2.5, tint);
    }
    for (const x of [-4, -14, 7]) wall([HELIX.x + x, wy, bz1], [1, 0, 0], digit, 1.7, 2.5, tint);
    wall([HELIX.x + 2, wy, bz1], [1, 0, 0], "LEVEL", 2.6, 1.0, lin("#30343c"));
    for (const [sx, sz, leg] of [
      [1, 1, 13],
      [1, -1, 10],
      [-1, 1, 13],
    ]) {
      const mx = sx * (HX + 0.5) - sx * leg * 0.5,
        mz = sz * (HZ + 0.5) - sz * leg * 0.5;
      const n = [-sx * Math.SQRT1_2, 0, -sz * Math.SQRT1_2];
      // right of someone facing the wall
      const rr = [n[2], 0, -n[0]];
      const at = (o: number, h: number) => [mx + rr[0] * o + n[0] * 0.13, y + h, mz + rr[2] * o + n[2] * 0.13];
      wall(at(-3.6, 2.6), rr, digit, 1.7, 2.5, tint);
      wall(at(3.9, 2.9), rr, "STAIRS", 2.6, 1.0, lin("#30343c"));
      const yawN = Math.atan2(n[0], n[2]);
      mark(mx + n[0] * 6.2, y, mz + n[2] * 6.2, 2.6, 11, yawN, "zebra", green, [1, 3]);
      mark(mx + n[0] * 2.4, y, mz + n[2] * 2.4, 1.3, 1.3, yawN + Math.PI, "man", green);
    }
  }
  // the corkscrew: a dashed centre line, arrows (up on the outer half, down on the inner), the level's numeral on the
  // core's colour band at each landing; all following the lane's slope
  {
    const H = HELIX;
    const rise = (r: number, a: number) => {
      const local = ((((a + H.land) % 360) + 360) % 360) - H.land;
      return local > H.land && a < 3 * 360 + H.land ? FH / ((((360 - 2 * H.land) * Math.PI) / 180) * r) : 0;
    };
    const on = (a: number, r: number, w: number, l: number, glyph: string, col: THREE.Color, dir = 1) => {
      const rad = (a * Math.PI) / 180;
      const x = H.x + Math.cos(rad) * r,
        z = H.z + Math.sin(rad) * r;
      const k = rise(r, a);
      const n = Math.hypot(1, k);
      const u = [(-Math.sin(rad) * dir * l) / 2 / n, (k * dir * l) / 2 / n, (Math.cos(rad) * dir * l) / 2 / n];
      // right of a reader standing on the mark facing along u: (-u.z, 0, u.x)
      const right = [(-u[2] / (l / 2)) * (w / 2) * n, 0, (u[0] / (l / 2)) * (w / 2) * n];
      paint.add([x, helixY(a) + 0.03, z], right, u, glyph, col, K, undefined, 1);
    };
    for (let a = H.land + 7.5; a < 3 * 360 + H.land; a += 15) on(a, H.r, 0.14, 2.2, "solid", white);
    for (let a = H.land + 45; a < 3 * 360 + H.land; a += 90) {
      on(a, H.r + 2.6, 1.5, 4.4, "arrow", white, 1);
      on(a + 22, H.r - 2.5, 1.5, 4.4, "arrow", white, -1);
    }
    LEVELS.forEach((y, lv) => {
      wall([H.x + H.r - H.hw + 0.2, y + 2.8, H.z], [0, 0, -1], String(lv + 1), 1.7, 2.5, white);
    });
  }
  // wheel stops: one per bay (instanced; their light from the deck's lamps, worked out here)
  {
    const lamps = arena.def.lights ?? [];
    const lightAt = (x: number, y: number, z: number) => {
      let e = 0.05;
      for (const L of lamps) {
        const dx = L.p[0] - x,
          dy = L.p[1] - y,
          dz = L.p[2] - z;
        if (dy < 0.2 || dy > 9 || Math.abs(dx) > 14 || Math.abs(dz) > 14) continue;
        const d2 = dx * dx + dy * dy + dz * dz;
        e += ((L.power / (12.57 * d2)) * dy) / Math.sqrt(d2);
      }
      return Math.min(0.75, e * 0.035);
    };
    const spots: [number, number, number, number][] = [];
    for (let lv = 0; lv < 4; lv++) {
      const y = LEVELS[lv];
      for (const sz of [-1, 1])
        for (let x = -46; x < HX - 5; x += PITCH)
          if (floorAt(x, y, sz * (HZ - 1.7)) && floorAt(x, y, sz * (HZ - 4))) spots.push([x, y, sz * (HZ - 1.7), 0]);
      for (let z = 8; z < 32; z += PITCH)
        if (floorAt(-HX + 1.7, y, z) && floorAt(-HX + 4, y, z)) spots.push([-HX + 1.7, y, z, 1]);
      if (lv >= 2)
        for (let z = -23.1; z < 24; z += PITCH)
          if (floorAt(HX - 1.7, y, z) && floorAt(HX - 4, y, z)) spots.push([HX - 1.7, y, z, 1]);
    }
    const stop = new THREE.InstancedMesh(
      new THREE.BoxGeometry(1.8, 0.13, 0.2).translate(0, 0.065, 0),
      new THREE.MeshBasicMaterial({ color: 0xffffff }),
      spots.length,
    );
    const m4 = new THREE.Matrix4();
    const yel = lin("#e8b818");
    spots.forEach(([x, y, z, turn], i) => {
      m4.makeRotationY(turn ? Math.PI / 2 : 0).setPosition(x, y, z);
      stop.setMatrixAt(i, m4);
      const e = lightAt(x, y + 0.2, z);
      stop.setColorAt(i, new THREE.Color(yel.r * e, yel.g * e, yel.b * e));
    });
    stop.instanceMatrix.needsUpdate = true;
    if (stop.instanceColor) stop.instanceColor.needsUpdate = true;
    stop.matrixAutoUpdate = false;
    root.add(stop);
  }
  const paintMat = (wallSide: boolean) =>
    new THREE.ShaderMaterial({
      uniforms: { map: { value: atlas }, fogDensity: { value: fogDensity } },
      vertexShader: `attribute vec4 color; varying vec2 vUv; varying vec4 vC; varying float vD; void main(){ vUv = uv; vC = color;
      vec4 mv = modelViewMatrix * vec4(position, 1.0); vD = -mv.z; gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `${RAW}uniform sampler2D map; uniform float fogDensity; varying vec2 vUv; varying vec4 vC; varying float vD;
      float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
      void main(){ float a = texture2D(map, vUv).a;
        // worn: flakes and scuffs eat the paint
        vec2 q = floor(vUv * 900.0); float wear = 1.0 - vC.a * (0.22 + 0.5 * step(0.8, h(q)) + 0.25 * h(floor(vUv * 60.0)));
        a *= wear * exp(-fogDensity * vD);
        gl_FragColor = vec4(mix(vec3(1.0), vC.rgb, a), 1.0); }`,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.CustomBlending,
      blendSrc: THREE.DstColorFactor,
      blendDst: THREE.ZeroFactor,
      blendEquation: THREE.AddEquation,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    });
  for (const [q, w] of [
    [paint, false],
    [wallGeo, true],
  ] as [Quads, boolean][]) {
    const m = new THREE.Mesh(q.geometry(), paintMat(w));
    m.renderOrder = 2;
    m.matrixAutoUpdate = false;
    root.add(m);
  }

  // ── hung signs: a dark box with a lit face each side ──
  const signs = new Quads();
  const boxes: THREE.BufferGeometry[] = [];
  const sign = (x: number, y: number, z: number, yaw: number, glyph: string, back: THREE.Color, w = 3.2, h = 0.9) => {
    const c = Math.cos(yaw),
      s = Math.sin(yaw);
    const r = [(c * w) / 2, 0, (-s * w) / 2];
    const n = [s, 0, c];
    for (const f of [-1, 1]) {
      const o = [x + n[0] * 0.09 * f, y, z + n[2] * 0.09 * f];
      const rf = [r[0] * f, 0, r[2] * f];
      signs.add(o, rf, [0, h / 2, 0], "solid", back, 1);
      const o2 = [x + n[0] * 0.1 * f, y, z + n[2] * 0.1 * f];
      const gw = glyph === "arrow" ? h * 0.9 : Math.min(w * 0.92, h * 2.6);
      signs.add(o2, [(rf[0] / w) * gw, 0, (rf[2] / w) * gw], [0, h * 0.5, 0], glyph, new THREE.Color(1, 1, 1), 2.6);
    }
    const g = new THREE.BoxGeometry(w + 0.12, h + 0.12, 0.16);
    g.rotateY(yaw);
    g.translate(x, y, z);
    boxes.push(g);
    for (const sx of [-1, 1]) {
      const rod = new THREE.BoxGeometry(0.04, 1.2, 0.04);
      rod.translate(x + r[0] * 0.8 * sx, y + h / 2 + 0.6, z + r[2] * 0.8 * sx);
      boxes.push(rod);
    }
  };
  const sgreen = lin("#0c8a3c"),
    blue = lin("#1450c8"),
    amber = lin("#c87808");
  for (let lv = 0; lv < 3; lv++) {
    const y = LEVELS[lv] + FH - SLAB - 1.65;
    // EXIT toward the stair cores
    sign(HX - 14, y, HZ - 14, Math.PI / 4, "EXIT", sgreen);
    sign(HX - 11, y, -HZ + 11, -Math.PI / 4, "EXIT", sgreen);
    sign(-HX + 14, y, HZ - 14, -Math.PI / 4, "EXIT", sgreen);
    // LIFT over its two thresholds
    for (const sz of [-1, 1]) sign((LIFT.x0 + LIFT.x1) / 2, y, sz * (LIFT.z1 + 6), 0, "LIFT", blue);
    // the corkscrew's mouth
    sign(HELIX.x + HELIX.half + 7, y, HELIX.z, Math.PI / 2, "P", blue, 1.6, 1.4);
    // UP / DOWN at the straight ramps
    for (const rp of RAMPS) {
      const [x0, x1, z0, z1] = rp.r;
      if (rp.lv === lv)
        rp.up === "n"
          ? sign((x0 + x1) / 2, y, z0 - 6, 0, "UP", amber)
          : sign(x1 + 6, y, (z0 + z1) / 2, Math.PI / 2, "UP", amber);
    }
  }
  // the building's blade signs outside two corners: a lit P over HIRISE reading down, both faces. A fin 0.7 m thick
  // with lit edges and end strips, so it is a sign from the decks above and end-on too (it was a black
  // slab with a white blob)
  for (const [bx0, bz0] of [
    [HX + 3.4, -HZ + 8],
    [-HX - 3.4, HZ - 8],
  ]) {
    const sg = Math.sign(bx0);
    const W = 3.6,
      T = 0.7,
      y0 = -7,
      y1 = 23;
    const ym = (y0 + y1) / 2,
      hh = (y1 - y0) / 2;
    boxes.push(new THREE.BoxGeometry(W, y1 - y0, T).translate(bx0, ym, bz0));
    // three arms back to the frame, each with a stay up to the fin
    for (const y of [-2, 9, 20]) {
      boxes.push(new THREE.BoxGeometry(2.4, 0.3, 0.3).translate(bx0 - sg * 2.6, y, bz0));
      const stay = new THREE.BoxGeometry(2.7, 0.12, 0.12);
      stay.rotateZ(sg * -0.48);
      boxes.push(stay.translate(bx0 - sg * 2.6, y - 0.75, bz0));
    }
    const edge = new THREE.Color(0.3, 0.55, 1),
      wht = new THREE.Color(1, 1, 1);
    for (const f of [-1, 1]) {
      const z = bz0 + f * (T / 2 + 0.01);
      // lit edge strips down both sides of the face, a rule under the P panel
      for (const e of [-1, 1])
        signs.add([bx0 + e * (W / 2 - 0.1), ym, z], [f * 0.06, 0, 0], [0, hh, 0], "solid", edge, 0.9);
      signs.add([bx0, 17.6, z], [f * (W / 2 - 0.3), 0, 0], [0, 0.05, 0], "solid", edge, 0.9);
      signs.add([bx0, 20, z], [f * 1.4, 0, 0], [0, 1.4, 0], "solid", blue, 1);
      signs.add([bx0, 20, z + f * 0.01], [f * 1.15, 0, 0], [0, 1.3, 0], "P", wht, 0.62);
      signs.add([bx0, 9.6, z + f * 0.01], [0, -4.6, 0], [f * 1.4, 0, 0], "HIRISE", wht, 0.66);
    }
    // the two ends: a lit strip each; a lit band under the foot (the top stays a dark cap between the edge strips:
    // from the roof a lit one was one more blue slab)
    for (const e of [-1, 1])
      signs.add([bx0 + e * (W / 2 + 0.01), ym, bz0], [0, 0, e * 0.16], [0, hh - 0.2, 0], "solid", edge, 0.9);
    signs.add([bx0, y0 - 0.01, bz0], [W / 2 - 0.15, 0, 0], [0, 0, T / 2 - 0.12], "solid", blue, 1);
  }
  // letters standing on the corkscrew's crown ring, facing out: HIRISE to the four sides, a P on the diagonals
  {
    const r = HELIX.r + HELIX.hw + 0.55,
      y = LEVELS[3] + 6.2;
    for (let k = 0; k < 8; k++) {
      const a = (k * Math.PI) / 4;
      const cx = HELIX.x + Math.cos(a) * r,
        cz = HELIX.z + Math.sin(a) * r;
      const rx = Math.sin(a),
        rz = -Math.cos(a);
      const half = k % 2 ? 1.25 : 4.4,
        hh = 1.25;
      if (k % 2) {
        signs.add([cx, y + hh + 0.15, cz], [rx * half, 0, rz * half], [0, hh, 0], "solid", blue, 0.8);
        signs.add(
          [cx + Math.cos(a) * 0.02, y + hh + 0.15, cz + Math.sin(a) * 0.02],
          [rx * half * 0.8, 0, rz * half * 0.8],
          [0, hh * 0.9, 0],
          "P",
          new THREE.Color(1, 1, 1),
          0.8,
        );
      } else
        signs.add(
          [cx, y + hh + 0.15, cz],
          [rx * half, 0, rz * half],
          [0, hh, 0],
          "HIRISE",
          new THREE.Color(0.62, 0.74, 1),
          0.75,
        );
      for (const sx of [-0.85, 0, 0.85]) {
        const post = new THREE.BoxGeometry(0.1, hh * 2 + 0.2, 0.1);
        post.translate(
          cx + rx * half * sx - Math.cos(a) * 0.12,
          y + hh + 0.1,
          cz + rz * half * sx - Math.sin(a) * 0.12,
        );
        boxes.push(post);
      }
    }
  }
  // over the street entrance (west, 40 m down): a lit P
  {
    const x = -(HX + 5.9),
      y = -40 + 6.3;
    signs.add([x, y, 0], [0, 0, 1.5], [0, 1.5, 0], "solid", blue, 1);
    signs.add([x - 0.02, y, 0], [0, 0, 1.2], [0, 1.4, 0], "P", new THREE.Color(1, 1, 1), 2.6);
    boxes.push(new THREE.BoxGeometry(0.3, 3.3, 3.3).translate(x + 0.2, y, 0));
  }
  const signMat = new THREE.ShaderMaterial({
    uniforms: { map: { value: atlas } },
    vertexShader: `attribute vec3 color; varying vec2 vUv; varying vec3 vC; varying vec3 vV; void main(){ vUv = uv; vC = color;
      vec4 mv = modelViewMatrix * vec4(position, 1.0); vV = mv.xyz; gl_Position = projectionMatrix * mv; }`,
    // (a lit face seen edge-on dims: from a deck above, a blade's P was a white blob on a blue slab)
    fragmentShader: `uniform sampler2D map; varying vec2 vUv; varying vec3 vC; varying vec3 vV;
      void main(){ float a = texture2D(map, vUv).a; if (a < 0.4) discard;
        vec3 n = normalize(cross(dFdx(vV), dFdy(vV)));
        float f = smoothstep(0.12, 0.55, abs(dot(n, normalize(vV))));
        gl_FragColor = vec4(vC * 1.5 * mix(0.16, 1.0, f), 1.0); }`,
    side: THREE.DoubleSide,
  });
  const signMesh = new THREE.Mesh(signs.geometry(), signMat);
  signMesh.matrixAutoUpdate = false;
  root.add(signMesh);
  if (boxes.length) {
    const merged = mergeBoxes(boxes);
    const m = new THREE.Mesh(
      merged,
      envMat(new THREE.MeshBasicMaterial({ color: new THREE.Color(0.016, 0.017, 0.021) }), "steel", HASH_GLSL),
    );
    m.matrixAutoUpdate = false;
    root.add(m);
  }

  // ── the lift ──
  const lift = new THREE.Group();
  const cx = (LIFT.x0 + LIFT.x1) / 2,
    cz = (LIFT.z0 + LIFT.z1) / 2;
  const A = meshArrays(LIFTCAGE);
  const cage = new THREE.BufferGeometry();
  cage.setAttribute("position", new THREE.BufferAttribute(A.pos, 3));
  cage.setAttribute("normal", new THREE.BufferAttribute(A.nrm, 3));
  cage.setAttribute("uv", new THREE.BufferAttribute(A.uv, 2));
  // (without the frame's beams over the two open sides and its cross beam: the chase camera follows a car across the
  // deck under them, and they barred the top of the view for the whole ride; the side beams and posts stay)
  const keep: number[] = [];
  for (let t = 0; t < A.idx.length; t += 3) {
    const v = [A.idx[t], A.idx[t + 1], A.idx[t + 2]];
    const over = v.every((i) => A.pos[i * 3 + 1] > 3.3 && Math.abs(A.pos[i * 3]) < 4.42);
    if (!over) keep.push(...v);
  }
  cage.setIndex(keep);
  const cageMat = new THREE.MeshLambertMaterial({ color: 0xffffff });
  const glow = { value: 0 };
  cageMat.onBeforeCompile = (sh) => {
    sh.uniforms.uGlow = glow;
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform float uGlow;")
      .replace(
        "#include <map_fragment>",
        "#include <map_fragment>\nfloat glowK = 1.0 - diffuseColor.a; diffuseColor.a = 1.0;",
      )
      .replace(
        "#include <emissivemap_fragment>",
        "totalEmissiveRadiance = diffuseColor.rgb * glowK * uGlow; diffuseColor.rgb *= 0.55;",
      );
  };
  // (the arena's own model atlas: one copy)
  loadImage("models/arena/hirise.webp", { srgb: true, aniso: 4, arena: true })
    .then((tx) => {
      cageMat.map = tx;
      cageMat.needsUpdate = true;
    })
    .catch(() => undefined);
  const cageMesh = new THREE.Mesh(cage, cageMat);
  lift.add(cageMesh);
  // the deck: its own plate (NB3 chequer plate, LIFT and the load limit stencilled on by tools/hirise_liftdeck.py),
  // lit in real time by the cage's lamps as it moves
  const plateMat = new THREE.MeshLambertMaterial({ color: new THREE.Color(0.62, 0.62, 0.62) });
  loadImage("models/arena/hirise_liftdeck.webp", { srgb: true, flipY: true, aniso: 8, arena: true })
    .then((tx) => {
      plateMat.map = tx;
      plateMat.needsUpdate = true;
    })
    .catch(() => undefined);
  const plate = new THREE.Mesh(
    new THREE.PlaneGeometry(9.9, 9.9).rotateX(-Math.PI / 2).translate(0, 0.012, 0),
    plateMat,
  );
  lift.add(plate);
  // its own pool of light (cars on it, the shaft's walls)
  const lamp = new THREE.PointLight(0xdfeaff, 34, 18, 1.5);
  lamp.position.set(0, 3.4, 0);
  lift.add(lamp);
  // strip lights under the cage's frame, a level display over each open side, a gate bar across each
  const stripMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.6, 1.8, 2.1) });
  const strips: THREE.BufferGeometry[] = [];
  for (const sg of [-1, 1]) {
    strips.push(new THREE.BoxGeometry(0.16, 0.06, 8.4).translate(sg * 4.75, 3.7, 0));
  }
  lift.add(new THREE.Mesh(mergeBoxes(strips), stripMat));
  const disp = new Quads();
  for (const sg of [-1, 1]) {
    disp.add([sg * 4.5, 3.25, 0], [0, 0, sg * 0.42], [0, 0.55, 0], "solid", new THREE.Color(0.01, 0.011, 0.014), 1);
    disp.add([sg * 4.49, 3.25, 0], [0, 0, sg * 0.34], [0, 0.48, 0], "1", new THREE.Color(1, 0.62, 0.1), 2.4);
  }
  const dispGeo = disp.geometry();
  const dispUv0 = Float32Array.from(dispGeo.getAttribute("uv").array as Float32Array);
  const dispMesh = new THREE.Mesh(
    dispGeo,
    new THREE.ShaderMaterial({
      uniforms: { map: { value: atlas } },
      vertexShader: `attribute vec4 color; varying vec2 vUv; varying vec3 vC; void main(){ vUv = uv; vC = color.rgb;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `uniform sampler2D map; varying vec2 vUv; varying vec3 vC;
        void main(){ float a = texture2D(map, vUv).a; if (a < 0.4) discard; gl_FragColor = vec4(vC, 1.0); }`,
      side: THREE.DoubleSide,
    }),
  );
  lift.add(dispMesh);
  let shown = 0;
  const showLevel = (n: number) => {
    if (n === shown) return;
    shown = n;
    const uvA = dispGeo.getAttribute("uv") as THREE.BufferAttribute;
    const a = uvA.array as Float32Array;
    a.set(dispUv0);
    // the digit quads are the 2nd and 4th (6 vertices each): shift from the cell of "1" to the cell of n
    const from = cellOf("1"),
      to = cellOf(String(n));
    const du = ((to % CELLS) - (from % CELLS)) / CELLS,
      dv = (Math.floor(to / CELLS) - Math.floor(from / CELLS)) / CELLS;
    for (const q of [1, 3])
      for (let k = 0; k < 6; k++) {
        a[(q * 6 + k) * 2] += du;
        a[(q * 6 + k) * 2 + 1] -= dv;
      }
    uvA.needsUpdate = true;
  };
  const gateMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.4, 0.16, 0.08) });
  const gates = [-1, 1].map((sg) => {
    const pivot = new THREE.Group();
    pivot.position.set(-4.5, 1.05, sg * 4.75);
    const bar = new THREE.Mesh(new THREE.BoxGeometry(8.6, 0.1, 0.1).translate(4.3, 0, 0), gateMat);
    pivot.add(bar);
    lift.add(pivot);
    return pivot;
  });
  let gate = 1;
  let last = 0;
  lift.position.set(cx, LIFT.rest, cz);
  root.add(lift);
  // the call boards on the mast, facing north and south at every level: 4 dots, an arrow up, an arrow down
  const off = new THREE.Color(0.02, 0.022, 0.026);
  const dotMats = [0, 1, 2, 3].map(() => new THREE.MeshBasicMaterial({ color: off.clone() }));
  const upMat = new THREE.MeshBasicMaterial({ color: off.clone() }),
    downMat = new THREE.MeshBasicMaterial({ color: off.clone() });
  const dotGeos: THREE.BufferGeometry[][] = [[], [], [], []];
  const upGeos: THREE.BufferGeometry[] = [],
    downGeos: THREE.BufferGeometry[] = [];
  const plates: THREE.BufferGeometry[] = [];
  const tri = (dir: number) => {
    const g = new THREE.BufferGeometry();
    const h = 0.34 * dir;
    g.setAttribute("position", new THREE.Float32BufferAttribute([-0.3, -h, 0, 0.3, -h, 0, 0, h, 0], 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1], 3));
    return g;
  };
  for (const y of LEVELS)
    for (const sz of [-1, 1]) {
      const bz = sz * (LIFT.z1 + 0.34);
      const bxm = LIFT.x1 + 0.25;
      const plate = new THREE.BoxGeometry(0.5, 3.4, 0.08);
      plate.translate(bxm, y + 3.6, bz - sz * 0.05);
      plates.push(plate);
      for (let k = 0; k < 4; k++) {
        const d = new THREE.CircleGeometry(0.15, 12);
        if (sz < 0) d.rotateY(Math.PI);
        d.translate(bxm, y + 2.4 + k * 0.42, bz);
        dotGeos[k].push(d);
      }
      for (const [geos, dir, dy] of [
        [upGeos, 1, 4.75],
        [downGeos, -1, 4.2],
      ] as [THREE.BufferGeometry[], number, number][]) {
        const t = tri(dir);
        if (sz < 0) t.rotateY(Math.PI);
        t.translate(bxm, y + dy, bz);
        geos.push(t);
      }
    }
  const addM = (geos: THREE.BufferGeometry[], mat: THREE.Material) => {
    const m = new THREE.Mesh(mergeBoxes(geos), mat);
    m.matrixAutoUpdate = false;
    root.add(m);
  };
  addM(
    plates,
    envMat(new THREE.MeshBasicMaterial({ color: new THREE.Color(0.014, 0.015, 0.018) }), "steel", HASH_GLSL),
  );
  dotGeos.forEach((g, k) => addM(g, dotMats[k]));
  upMat.side = downMat.side = THREE.DoubleSide;
  addM(upGeos, upMat);
  addM(downGeos, downMat);

  const GREEN = new THREE.Color(0.2, 2.6, 0.7),
    AMBER = new THREE.Color(3.0, 1.5, 0.1),
    WHITE = new THREE.Color(1.6, 1.8, 2.2);
  return {
    root,
    update(w: World) {
      const L = w.lifts[0];
      const D = w.spec.arena.lifts?.[0];
      if (!L || !D) return;
      lift.position.y = L.y;
      const moving = L.wait <= 0;
      const leaving = L.wait > 0 && L.wait < 0.9;
      const blink = Math.floor(w.time * 6) % 2 === 0;
      const on = moving || leaving ? (blink || moving ? AMBER : off) : GREEN;
      // the dot of the stop it is at (or the nearest while it moves)
      let near = 0;
      D.stops.forEach((s, i) => {
        if (Math.abs(s - L.y) < Math.abs(D.stops[near] - L.y)) near = i;
      });
      dotMats.forEach((m, k) => m.color.copy(k === near ? (moving ? AMBER : WHITE) : off));
      // the way it goes next
      const next =
        L.wait > 0
          ? L.stop + L.dir < 0 || L.stop + L.dir >= D.stops.length
            ? -L.dir
            : L.dir
          : L.v > 0
            ? 1
            : L.v < 0
              ? -1
              : L.dir;
      upMat.color.copy(next > 0 ? on : off);
      downMat.color.copy(next < 0 ? on : off);
      showLevel(near + 1);
      // the gate bars: down across the open sides while it moves (and just before), up while it waits
      const want = moving || leaving ? 0 : 1;
      const step = 4.8 * Math.max(0, Math.min(0.1, w.time - last));
      last = w.time;
      gate += Math.max(-step, Math.min(step, want - gate));
      for (const g of gates) g.rotation.z = gate * 1.35;
      stripMat.color.setRGB(moving ? 2.2 : 1.6, moving ? 1.5 : 1.8, moving ? 0.6 : 2.1);
      lamp.color.setRGB(moving || leaving ? 1.0 : 0.87, moving || leaving ? 0.8 : 0.92, moving || leaving ? 0.5 : 1.0);
    },
  };
}

function mergeBoxes(list: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const pos: number[] = [],
    nrm: number[] = [];
  for (const g0 of list) {
    const g = g0.index ? g0.toNonIndexed() : g0;
    pos.push(...(g.getAttribute("position").array as Float32Array));
    nrm.push(...(g.getAttribute("normal").array as Float32Array));
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute("normal", new THREE.Float32BufferAttribute(nrm, 3));
  return out;
}
