// Road Kill's dressing inside the play space that isn't arena geometry (nothing here collides or is baked; all of it
// lies flat on the ground or flush on a face that is already there):
//   paint    worn road markings on the lots: the ring road's centre line, arrows at every ramp foot, parking bays
//            along the warehouses, numbered loading bays at the outer strip's dock doors, the forecourt's pump boxes,
//            hazard hatching round the construction site, STOP at the alley mouths. One canvas atlas drawn with the
//            game's own typeface; multiplied in (dst x paint), so it sits in the baked light
//   stamps   painted ground detail from the arena's sheet C (tools/roadkill_tex.py): wind-blown dirt, gravel and
//            weeds along the foot of every building and the perimeter wall, storm drains; drawn dst x 2 x stamp
//   walls    stains, repairs, graffiti, posters and numbers on the overpasses and the walls (roadkillWalls.ts)
//   signs    the PULSE station's signage (gasStation.ts)
import * as THREE from "three";
import RUBBER from "../../data/rubber.json" with { type: "json" };
import { Paint, paintMesh } from "./paint.ts";
import { dressing } from "./assets.ts";
import { RAW } from "./caps.ts";
import { loadImage } from "./images.ts";
import bsUrl from "../../assets/fonts/BigShouldersDisplay.woff2?url";
import type { Arena } from "../sim/arena.ts";
import type { Air, V3 } from "./env/kit.ts";
import { makeGasStation } from "./gasStation.ts";
import { makeRoadkillAir } from "./roadkillAir.ts";
import { makeRoadkillWalls } from "./roadkillWalls.ts";

const CELLS = 4;
const GLYPHS = ["arrow", ..."0123456789", "STOP", "FUEL", "SLOW"];

function drawAtlas(cv: HTMLCanvasElement, font: string): void {
  const S = 256;
  cv.width = cv.height = S * CELLS;
  const g = cv.getContext("2d")!;
  g.clearRect(0, 0, cv.width, cv.height);
  g.fillStyle = "#fff";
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
    if (name === "arrow") {
      g.beginPath();
      g.moveTo(0, -116);
      g.lineTo(64, -18);
      g.lineTo(22, -18);
      g.lineTo(22, 116);
      g.lineTo(-22, 116);
      g.lineTo(-22, -18);
      g.lineTo(-64, -18);
      g.closePath();
      g.fill();
    } else if (name.length === 1) {
      g.font = `800 250px ${font}`;
      g.fillText(name, 0, 12);
    } else {
      // a word fills its cell (drawn on a quad of the word's own shape)
      g.font = `800 100px ${font}`;
      g.scale(236 / Math.max(1, g.measureText(name).width), 3.0);
      g.fillText(name, 0, 4);
    }
    g.restore();
  });
}

class Quads {
  pos: number[] = [];
  uv: number[] = [];
  col: number[] = [];
  /** Centre c, half-right r, half-up u; uv rect (u0, v0, u1, v1); colour; rep: the uv rect repeated n x m. */
  add(c: number[], r: number[], u: number[], uvr: number[], col: number[], rep: [number, number] = [1, 1]): void {
    const [nu, nv] = rep;
    for (let a = 0; a < nu; a++)
      for (let b = 0; b < nv; b++)
        for (const [s, t] of [
          [0, 0],
          [1, 0],
          [1, 1],
          [0, 0],
          [1, 1],
          [0, 1],
        ]) {
          const fs = ((a + s) / nu) * 2 - 1,
            ft = ((b + t) / nv) * 2 - 1;
          this.pos.push(c[0] + r[0] * fs + u[0] * ft, c[1] + r[1] * fs + u[1] * ft, c[2] + r[2] * fs + u[2] * ft);
          this.uv.push(uvr[0] + (uvr[2] - uvr[0]) * s, uvr[1] + (uvr[3] - uvr[1]) * t);
          this.col.push(col[0], col[1], col[2], col[3] ?? 1);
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

/** The asphalt the paint goes on (linear albedo): paint multiplies what is drawn by its colour over this. */
const BASE = 0.2;
/** Blocks (x0, x1, z0, z1): the station shop, the two NE warehouses, the SW warehouse, the outer strip. */
const H = 124;
const BLOCKS: [number, number, number, number][] = [
  [-55, -25, 58, 74],
  [27, 49, 28, 76],
  [57, 79, 28, 76],
  [-62, -30, -66, -34],
  ...[-1, 1].flatMap((sx) =>
    [-1, 1].flatMap((sz): [number, number, number, number][] => [
      [Math.min(sx * 96, sx * H), Math.max(sx * 96, sx * H), Math.min(sz * 104, sz * H), Math.max(sz * 104, sz * H)],
      [
        Math.min(sx * 107, sx * H),
        Math.max(sx * 107, sx * H),
        Math.min(sz * 60, sz * 104),
        Math.max(sz * 60, sz * 104),
      ],
    ]),
  ),
];

export function makeRoadkillDress(arena: Arena, fog: THREE.Color, fogDensity: number): THREE.Group {
  const root = new THREE.Group();
  const world = arena.world;
  const floorAt = (x: number, z: number) => {
    const h = world.raycast({ x, y: 3, z }, { x: 0, y: -1, z: 0 }, 3.2);
    return !!h && Math.abs(h.point.y) < 0.03;
  };

  // ── paint ──
  const cv = document.createElement("canvas");
  drawAtlas(cv, "sans-serif");
  const atlas = new THREE.CanvasTexture(cv);
  atlas.anisotropy = 8;
  void dressing(
    new FontFace("RoadkillBS", `url(${bsUrl})`, { weight: "100 900" })
      .load()
      .then((f) => {
        document.fonts.add(f);
        drawAtlas(cv, "RoadkillBS");
        atlas.needsUpdate = true;
      })
      .catch(() => undefined),
  );
  const K = 1 / BASE;
  // (linear)
  const white = [1.0, 0.97, 0.88].map((v) => v * K),
    yellow = [1.15, 0.7, 0.04].map((v) => v * K);
  const paint = new Paint(GLYPHS, CELLS);
  /** A flat mark: centre, size across (w) and along (l) its own heading (rad: 0 = +z, pi/2 = +x). */
  const mark = (x: number, z: number, w: number, l: number, yaw: number, glyph: string, col: number[], wear = 1) => {
    const c = Math.cos(yaw),
      s = Math.sin(yaw);
    const r = [(-c * w) / 2, 0, (s * w) / 2],
      u = [(s * l) / 2, 0, (c * l) / 2];
    for (const [a, b] of [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
      [0, 0],
    ])
      if (!floorAt(x + r[0] * a + u[0] * b, z + r[2] * a + u[2] * b)) return false;
    paint.add([x, 0.025, z], r, u, glyph, col, 1, wear);
    return true;
  };
  const number = (x: number, z: number, yaw: number, n: string, h: number, col: number[]) => {
    const w = h * 0.6;
    [...n].forEach((ch, i) => {
      const o = (i - (n.length - 1) / 2) * w;
      mark(x - Math.cos(yaw) * o, z + Math.sin(yaw) * o, w, h, yaw, ch, col);
    });
  };
  const HP = Math.PI / 2;
  // the ring road's centre line
  for (let t = -81; t <= 81; t += 6)
    for (const s of [-1, 1]) {
      mark(s * 85, t, 0.24, 3, 0, "solid", yellow);
      mark(t, s * 85, 0.24, 3, HP, "solid", yellow);
    }
  // arrows up every ramp: the viaduct's four, the flyover's four, the warehouse roof's
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) {
      for (const o of [-3.2, 3.2]) {
        mark(sx * 99.5 + o, sz * 55, 1.7, 5.5, sz > 0 ? Math.PI : 0, "arrow", white);
        mark(sx * 64.5, sz * 116.5 + o, 1.7, 5.5, sx > 0 ? -HP : HP, "arrow", white);
      }
      mark(sx * 99.5, sz * 50.2, 13, 0.3, 0, "solid", white);
      mark(sx * 59.2, sz * 116.5, 0.3, 14, 0, "solid", white);
    }
  mark(-56, -4.5, 1.7, 5.5, Math.PI, "arrow", white);
  // parking bays along the warehouses (2.8 m pitch)
  for (let z = 30; z <= 74.5; z += 2.8) {
    mark(24.4, z, 0.18, 5, HP, "solid", white);
    mark(81.6, z, 0.18, 5, HP, "solid", white);
  }
  for (let z = -64; z <= -36; z += 2.8) mark(-27.4, z, 0.18, 5, HP, "solid", white);
  // loading bays at the outer strip's dock doors (4 m cells), numbered
  let bay = 1;
  for (const sx of [-1, 1])
    for (const sz of [-1, 1])
      for (let k = 0; k <= 11; k++) {
        const z = sz * (60 + k * 4);
        mark(sx * 103.8, z, 0.2, 6.4, HP, "solid", yellow);
        if (k < 11 && k % 2 === 0)
          number(sx * 102.4, z + sz * 2, sx > 0 ? HP : -HP, String(bay++).padStart(2, "0"), 1.5, yellow);
      }
  // the forecourt: a box round each pump island, lane arrows in, FUEL at the mouth
  for (const x of [-45, -35]) {
    for (const s of [-1, 1]) {
      mark(x + s * 1.25, 40, 0.16, 5.2, 0, "solid", yellow);
      mark(x, 40 + s * 2.6, 2.66, 0.16, 0, "solid", yellow);
    }
  }
  for (const x of [-50, -30]) mark(x, 26, 1.5, 4.6, 0, "arrow", white);
  mark(-40, 25.5, 5.4, 2.6, 0, "FUEL", white);
  // the construction site: hazard hatching round the scaffold
  for (const s of [-1, 1]) {
    mark(0, 39 + s * 11.6, 24.6, 0.8, 0, "hatch", yellow);
    mark(s * 11.9, 39, 0.8, 22.4, 0, "hatch", yellow);
  }
  // the alley between the NE warehouses
  mark(53, 26.6, 7.2, 0.4, 0, "solid", white);
  mark(53, 23.4, 4.6, 2.4, Math.PI, "STOP", white);
  mark(53, 77.4, 7.2, 0.4, 0, "solid", white);
  mark(53, 80.6, 4.6, 2.4, 0, "STOP", white);
  // SLOW under the viaduct on the ring road
  for (const s of [-1, 1]) {
    mark(s * 87.4, s * 16, 3.6, 2.2, s > 0 ? Math.PI : 0, "SLOW", white);
    mark(s * 82.6, -s * 16, 3.6, 2.2, s > 0 ? 0 : Math.PI, "SLOW", white);
  }
  // lane paint on the decks and ramps (it was in their texture and tiled; their concrete is jointless pours now):
  // a line from a to b on a deck at height y, or following a ramp's slope (y null); dash = [on, off] metres
  const line = (
    ax: number,
    az: number,
    bx: number,
    bz: number,
    w: number,
    col: number[],
    y: number | null,
    dash?: [number, number],
  ) => {
    const L = Math.hypot(bx - ax, bz - az);
    const tx = (bx - ax) / L,
      tz = (bz - az) / L;
    const hAt = (t: number): number | null => {
      const x = ax + tx * t,
        z = az + tz * t;
      if (y !== null) {
        const h = world.raycast({ x, y: y + 1.5, z }, { x: 0, y: -1, z: 0 }, 2);
        return h && Math.abs(h.point.y - y) < 0.04 ? y : null;
      }
      const h = world.raycast({ x, y: 16, z }, { x: 0, y: -1, z: 0 }, 16.5);
      return h && h.point.y > 0.04 ? h.point.y : null;
    };
    const step = y !== null ? 3 : 1.25;
    const [on, off] = dash ?? [L, 0];
    for (let t0 = 0; t0 < L - 0.01; t0 += on + off) {
      const t1 = Math.min(L, t0 + on);
      const n = Math.max(1, Math.ceil((t1 - t0) / step));
      for (let k = 0; k < n; k++) {
        const a = t0 + ((t1 - t0) * k) / n,
          b = t0 + ((t1 - t0) * (k + 1)) / n;
        const ha = hAt(a),
          hb = hAt(b),
          hm = hAt((a + b) / 2);
        if (ha === null || hb === null || hm === null) continue;
        const half = (b - a) / 2;
        paint.add(
          [ax + tx * (a + b) * 0.5, (ha + hb) / 2 + 0.03, az + tz * (a + b) * 0.5],
          [(-tz * w) / 2, 0, (tx * w) / 2],
          [tx * half, (hb - ha) / 2, tz * half],
          n > 1 ? "open" : "solid",
          col,
        );
      }
    }
  };
  // (the decks' concrete is lighter than the lots' asphalt, the ramps' fresh asphalt darker: paint multiplies)
  const on = (c: number[], k: number) => c.map((v) => v * k);
  const dW = on(white, 0.34),
    dY = on(yellow, 0.34),
    rW = on(white, 1.5),
    rY = on(yellow, 1.5);
  // the viaduct (y 8, along x, 18 m wide) and the flyover (y 14, along z, 16 m wide)
  for (const s of [-1, 1]) {
    line(-92, s * 0.22, 92, s * 0.22, 0.14, dY, 8);
    line(-92, s * 4.5, 92, s * 4.5, 0.15, dW, 8, [3, 6]);
    line(-92, s * 8.0, 92, s * 8.0, 0.18, dW, 8);
    line(s * 0.22, -109, s * 0.22, 109, 0.14, dY, 14);
    line(s * 3.9, -109, s * 3.9, 109, 0.15, dW, 14, [3, 6]);
    line(s * 7.1, -109, s * 7.1, 109, 0.18, dW, 14);
  }
  // the ramps: yellow edge lines, a broken centre line
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) {
      for (const o of [-6.2, 6.2]) {
        line(sx * 99.5 + o, sz * 9.5, sx * 99.5 + o, sz * 48.6, 0.2, rY, null);
        line(sx * 8.5, sz * 116.5 + o * 1.08, sx * 57.6, sz * 116.5 + o * 1.08, 0.2, rY, null);
      }
      line(sx * 99.5, sz * 11, sx * 99.5, sz * 47, 0.15, rW, null, [2.4, 3.6]);
      line(sx * 10, sz * 116.5, sx * 56, sz * 116.5, 0.15, rW, null, [2.4, 3.6]);
    }
  for (const o of [-5.2, 5.2]) line(-56 + o, -9.6, -56 + o, -33.4, 0.2, rY, null);

  // ── the yard: what its years as one have left on the open ground ──
  /** A line on the ground, dropped piece by piece where something stands. */
  const run = (x0: number, z0: number, x1: number, z1: number, w: number, col: number[], wear = 1, piece = 4) => {
    const L = Math.hypot(x1 - x0, z1 - z0),
      n = Math.max(1, Math.round(L / piece)),
      yaw = Math.atan2(x1 - x0, z1 - z0);
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n;
      mark(x0 + (x1 - x0) * t, z0 + (z1 - z0) * t, w, L / n, yaw, "open", col, wear);
    }
  };
  // (what is left of the markings before these: a third of the paint, most of that chipped)
  const old = white.map((v) => 1 + (v - 1) * 0.24),
    oldY = yellow.map((v) => 1 + (v - 1) * 0.26);
  const tar = [0.4, 0.4, 0.42];
  // the seams between the paver's lanes, sealed with tar, and a joint across them now and then
  for (let k = -8; k <= 8; k++) {
    const x = k * 14 + ((k * 37) % 5) * 0.4;
    run(x, -121, x, 121, 0.055, tar, 0.35, 6);
  }
  for (const [x0, x1, z] of [
    [-90, -20, 26.5],
    [-28, 24, -52],
    [12, 92, -44],
    [-120, -60, -76],
    [-20, 26, 81],
    [60, 121, 98],
    [20, 100, 9],
  ])
    run(x0, z, x1, z, 0.075, tar, 0.35, 5);
  // the ring road's edges
  for (const s of [-1, 1])
    for (const r of [79.6, 90.4]) {
      run(s * r, -r, s * r, r, 0.14, white, 1.25, 6);
      run(-r, s * r, r, s * r, 0.14, white, 1.25, 6);
    }
  // two yard roads between the lots: broken centre lines, a stop line where they meet the ring
  for (let t = -76; t <= 76; t += 7) {
    mark(t, 18, 0.16, 3, HP, "solid", white, 1.15);
    mark(-18, t, 0.16, 3, 0, "solid", white, 1.15);
  }
  for (const s of [-1, 1]) {
    mark(s * 78.6, 18 + s * 1.9, 0.4, 3.5, 0, "solid", white);
    mark(-18 - s * 1.9, s * 78.6, 3.5, 0.4, 0, "solid", white);
  }
  // trailer bays, numbered: south-east and west of the station
  const bays = (x0: number, n: number, z0: number, z1: number, first: number) => {
    const p = 3.9;
    for (let i = 0; i <= n; i++) run(x0 + i * p, z0, x0 + i * p, z1, 0.15, white, 1, 7);
    run(x0, z0, x0 + n * p, z0, 0.15, white, 1, p);
    for (let i = 0; i < n; i++)
      number(x0 + (i + 0.5) * p, z1 + (z1 > z0 ? 1.6 : -1.6), z1 > z0 ? Math.PI : 0, `${first + i}`, 1.7, white);
  };
  bays(50, 9, -78, -64, 31);
  bays(-13, 6, 108, 95, 51);
  // the container stacks' slots: 40 ft boxes end to end, their corners and rows
  for (let r = 0; r < 5; r++)
    for (let k = 0; k < 2; k++) {
      const x = -89.5 + k * 13.4,
        z = -18 - r * 3.5;
      for (const s of [-1, 1]) {
        mark(x, z + s * 1.3, 0.1, 12.3, HP, "solid", yellow, 1.1);
        mark(x + s * 6.1, z, 0.1, 2.6, 0, "solid", yellow, 1.1);
      }
      if (!k) number(x - 7.4, z, HP, `${r + 1}`, 1.5, yellow);
    }
  // no standing before the depot's containers
  mark(56, -14.5, 17, 3.2, 0, "hatch", yellow, 1.1);
  // under all that, the lot as it was laid out before: bays askew to today's, a road that has moved, arrows for it
  const slant = (x0: number, z0: number, n: number, dx: number, yaw: number, col: number[]) => {
    for (let i = 0; i < n; i++) mark(x0 + i * dx, z0, 0.15, 5.4, yaw, "solid", col, 1.5);
  };
  slant(-74, 24, 14, 3.1, 0.6, old);
  slant(16, 24, 5, 3.1, 0.6, old);
  slant(-8, -60, 9, 3.1, -0.6, old);
  slant(48, -96, 13, 3.1, 0.6, old);
  slant(-96, -84, 10, 3.1, -0.6, old);
  for (const s of [-1, 1]) {
    run(s * 73.5, -58, s * 73.5, 74, 0.2, oldY, 1.5, 6);
    run(-70, s * 74.2, 70, s * 74.2, 0.2, oldY, 1.5, 6);
  }
  for (const [x, z, yaw] of [
    [-66, -8, 0],
    [70, -52, 0],
    [30, -92, HP],
    [-6, 24, -HP],
    [18, 6, Math.PI],
    [-70, 88, HP],
  ])
    mark(x, z, 1.7, 5.5, yaw, "arrow", old, 1.5);
  // the lines cars really drive (tools/rubberlines.ts: the CPU drivers' own), in their rubber
  RUBBER.roadkill.forEach((l, i) => paint.rubber(l, 0.03, 0.55 + 0.4 * ((i * 0.618) % 1)));
  const fogU = { fogDensity: { value: fogDensity } };
  const vsh = `attribute vec4 color; varying vec2 vUv; varying vec4 vC; varying float vD; varying vec2 vW; void main(){
    vUv = uv; vC = color; vW = position.xz;
    vec4 mv = modelViewMatrix * vec4(position, 1.0); vD = -mv.z; gl_Position = projectionMatrix * mv; }`;
  const blend = {
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.CustomBlending,
    blendSrc: THREE.DstColorFactor,
    blendEquation: THREE.AddEquation,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
  } as const;
  root.add(paintMesh(paint, atlas, fogDensity));

  // ── stamps ──
  const stamps = new Quads();
  let seed = 9;
  const rnd = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  /** Dirt along a wall foot from a to b (walking a -> b the dirt lies toward (tz, -tx)). */
  const dirt = (ax: number, az: number, bx: number, bz: number, depth = 2.0) => {
    const L = Math.hypot(bx - ax, bz - az);
    const tx = (bx - ax) / L,
      tz = (bz - az) / L;
    const nx = tz,
      nz = -tx;
    const n = Math.max(1, Math.round(L / 2));
    const seg = L / n;
    let u = Math.floor(rnd() * 8) / 8;
    for (let i = 0; i < n; i++) {
      const cx = ax + tx * (i + 0.5) * seg,
        cz = az + tz * (i + 0.5) * seg;
      const d = depth * (0.8 + rnd() * 0.5);
      if (!floorAt(cx + nx * d * 0.6, cz + nz * d * 0.6)) continue;
      const k = 1.1 + rnd() * 0.5;
      stamps.add(
        [cx + nx * d * 0.5, 0.02, cz + nz * d * 0.5],
        [(tx * seg) / 2, 0, (tz * seg) / 2],
        [(-nx * d) / 2, 0, (-nz * d) / 2],
        [u, 0.752, u + seg / 2, 0.998],
        [1, 1, 1, k],
      );
      u += seg / 2;
    }
  };
  for (const [x0, x1, z0, z1] of BLOCKS) {
    dirt(x0, z0, x1, z0);
    dirt(x1, z0, x1, z1);
    dirt(x1, z1, x0, z1);
    dirt(x0, z1, x0, z0);
  }
  // (the perimeter's cove meets the floor 1.2 m in)
  const P = H - 1.2;
  dirt(-P, -P, -P, P);
  dirt(-P, P, P, P);
  dirt(P, P, P, -P);
  dirt(P, -P, -P, -P);
  for (const [x, z, yaw] of [
    [92, 60, 0],
    [-92, -60, 0],
    [92, -75, 0],
    [-92, 75, 0],
    [60, 93, HP],
    [-60, -93, HP],
    [-20, 93, HP],
    [20, -93, HP],
    [-22, 22, 0],
    [22, -22, 0],
    [53, 40, 0],
    [53, 64, 0],
    [-40, 52, HP],
    [-20, -50, 0],
    [70, -20, HP],
    [-70, 20, HP],
  ]) {
    const c = Math.cos(yaw) * 0.75,
      s = Math.sin(yaw) * 0.75;
    if ([-1, 1].every((a) => [-1, 1].every((b) => floorAt(x + a * 0.8, z + b * 0.8))))
      stamps.add([x, 0.022, z], [c, 0, -s], [s, 0, c], [0.25, 0.25, 0.5, 0.75], [1, 1, 1, 1]);
  }
  // manhole covers along the ring road and the cross streets, steel hatches at the station (the tank fills) and by
  // the warehouses' doors (roadkill_dress.webp: manhole u 0..0.25, hatch u 0.5..0.75)
  const lid = (x: number, z: number, r: number, yaw: number, u0: number) => {
    const c = Math.cos(yaw) * r,
      s = Math.sin(yaw) * r;
    if ([-1, 1].every((a) => [-1, 1].every((b) => floorAt(x + a * r, z + b * r))))
      stamps.add([x, 0.023, z], [c, 0, -s], [s, 0, c], [u0, 0.25, u0 + 0.25, 0.75], [1, 1, 1, 1]);
  };
  for (const [x, z] of [
    [-87.5, 58],
    [-82.5, -12],
    [-87.5, -70],
    [87.5, -58],
    [82.5, 14],
    [87.5, 72],
    [-58, 87.5],
    [14, 82.5],
    [70, 87.5],
    [58, -87.5],
    [-12, -82.5],
    [-72, -87.5],
    [-18, 12],
    [16, -30],
    [53, 20],
    [-22, -76],
  ])
    lid(x, z, 0.72, rnd() * 6.28, 0);
  for (const [x, z, yaw] of [
    [-58.5, 36, 0],
    [-58.5, 39, 0],
    [-58.5, 42, 0],
    [23, 34, HP],
    [83, 70, HP],
    [-24, -38, HP],
    [100, -66, 0],
    [-100, 76, 0],
  ])
    lid(x, z, 0.85, yaw, 0.5);
  const stex = { value: null as THREE.Texture | null };
  void loadImage("textures/roadkill_dress.webp", { flipY: true, aniso: 8, wrapS: THREE.RepeatWrapping, arena: true })
    .then((t) => (stex.value = t))
    .catch(() => undefined);
  const sm = new THREE.Mesh(
    stamps.geometry(),
    new THREE.ShaderMaterial({
      uniforms: { map: stex, ...fogU },
      vertexShader: vsh,
      fragmentShader: `uniform sampler2D map; uniform float fogDensity; varying vec2 vUv; varying vec4 vC; varying float vD;
      void main(){ vec3 t = texture2D(map, vUv).rgb;
        gl_FragColor = vec4(mix(vec3(0.5), t, vC.a * exp(-fogDensity * vD)), 1.0); }`,
      ...blend,
      blendDst: THREE.SrcColorFactor,
    }),
  );
  sm.renderOrder = 1;
  sm.matrixAutoUpdate = false;
  root.add(sm);

  // ── signs ──
  const air: Air = { fog: fog.toArray() as V3, haze: fog.toArray() as V3, density: fogDensity };
  root.add(makeGasStation(air));
  // the sunset in the dust: shafts between the piers, lamp cones
  const q = typeof location !== "undefined" ? new URLSearchParams(location.search) : null;
  const lite =
    !!q?.has("envlite") ||
    !!q?.has("fxlite") ||
    (typeof window !== "undefined" && !!window.matchMedia?.("(pointer: coarse)").matches);
  root.add(makeRoadkillAir(arena, air, lite));
  // what the years and the neighbours have done to the overpasses
  root.add(makeRoadkillWalls(fogDensity, lite));
  return root;
}
