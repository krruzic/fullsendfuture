// Downtown's dressing inside the play space that isn't arena geometry (nothing here collides or is baked):
//   paint     the streets' markings: lane dashes, stop lines and zebra crossings at the ramps, parking ticks along the
//             shopfronts, bays under and on the garage and along the top terrace's wall, a ring round the statue, a
//             helipad and edge lines on the roofs; one canvas atlas (words in Big Shoulders Display), blended as
//             dst x (1 + paint) so it sits in the baked light, worn by noise
//   fittings  what carries the baked lights (data/lights.json): tube fittings on the garage ceiling, bracket lamps
//             on the building fronts, the lenses of the street lamps
import { RAW } from "./caps.ts";
import * as THREE from "three";
import { Paint, paintMesh } from "./paint.ts";
import { dressing } from "./assets.ts";
import bsUrl from "../../assets/fonts/BigShouldersDisplay.woff2?url";
import { cones, HASH_GLSL } from "./env/kit.ts";
import { envMat } from "./env/envTex.ts";
import { downtownTowerRoofs } from "./env/downtown.ts";
import lightsJson from "../../data/lights.json" with { type: "json" };
import { WALL_BUILDINGS, wallAt, wallLamps } from "../sim/arenas/downtownWall.ts";
import type { Arena } from "../sim/arena.ts";

const CELLS = 4;
const GLYPHS = ["arrow", "STOP", "SLOW", "P", "H", "ONLY", "BUS", "KEEP", "CLEAR", "X"];

function drawAtlas(cv: HTMLCanvasElement, font: string): void {
  const S = 256;
  cv.width = cv.height = S * CELLS;
  const g = cv.getContext("2d")!;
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
    if (name === "arrow") {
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
      // words fill the cell: tall road lettering, read from a low eye
      g.font = `900 100px ${font}`;
      const w = Math.max(1, g.measureText(name).width);
      g.scale(Math.min(236 / w, 2.2), 3.0);
      g.fillText(name, 0, 4);
    }
    g.restore();
  });
}

const lin = (hex: string) => new THREE.Color(hex).convertSRGBToLinear();
/** The asphalt the paint goes on (linear albedo): paint multiplies what is drawn by its colour over this. */
const BASE = 0.16;

/** The arena's lamp posts (src/sim/arenas/battle.ts): z, terrace height. */
const STREET_LAMPS = [
  [-110, 0],
  [-75, 0],
  [-20, 8],
  [20, 8],
  [90, 16],
  [115, 16],
];
/** The stair bulkheads on the roofs (battle.ts): z, roof height. */
const ROOF_LAMPS = [
  [14, 16],
  [-68, 8],
];
type V3 = [number, number, number];

export function makeDowntownDress(arena: Arena, fog: THREE.Color, fogDensity: number, lite = false): THREE.Group {
  const root = new THREE.Group();
  const world = arena.world;
  const cv = document.createElement("canvas");
  drawAtlas(cv, "sans-serif");
  const atlas = new THREE.CanvasTexture(cv);
  atlas.anisotropy = 8;
  void dressing(
    new FontFace("DowntownBS", `url(${bsUrl})`, { weight: "100 900" })
      .load()
      .then((f) => {
        document.fonts.add(f);
        drawAtlas(cv, "DowntownBS");
        atlas.needsUpdate = true;
        drawSigns("DowntownBS");
        signAtlas.needsUpdate = true;
      })
      .catch(() => undefined),
  );

  const white = lin("#f4f4ea"),
    yellow = lin("#f0cc58");
  const paint = new Paint(GLYPHS, CELLS, 0.01);
  const K = 1 / BASE;
  const floorAt = (x: number, y: number, z: number) => {
    const h = world.raycast({ x, y: y + 1.2, z }, { x: 0, y: -1, z: 0 }, 1.6);
    return !!h && Math.abs(h.point.y - y) < 0.03 && h.tri < world.dynFrom;
  };
  /** A flat mark: centre, size across (w) and along (l) its heading (rad: 0 = +z, toward +x). Dropped unless its
   * corners and middle are on the floor of level y. */
  const mark = (
    x: number,
    y: number,
    z: number,
    w: number,
    l: number,
    yaw: number,
    glyph: string,
    col: THREE.Color,
  ) => {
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
      if (!floorAt(x + r[0] * a * 0.96 + u[0] * b * 0.96, y, z + r[2] * a * 0.96 + u[2] * b * 0.96)) return false;
    // (a crossing: seven bars to the piece)
    if (glyph === "zebra")
      for (let q = -3; q <= 3; q++) {
        const o = (q * 36) / 124;
        paint.add([x + r[0] * o, y + 0.02, z + r[2] * o], [r[0] * 0.081, 0, r[2] * 0.081], u, "solid", col, K);
      }
    else paint.add([x, y + 0.02, z], r, u, glyph, col, K);
    return true;
  };
  /** A ring of n straight pieces, w wide; `fill` under 1: stones with gaps between them. */
  const ring = (x: number, y: number, z: number, R: number, w: number, n: number, col: THREE.Color, fill = 1) => {
    for (let i = 0; i < n; i++) {
      const a = ((i + 0.5) / n) * Math.PI * 2,
        s = Math.sin(a),
        c = Math.cos(a),
        half = R * Math.tan(Math.PI / n) * fill;
      if (!floorAt(x + s * R, y, z + c * R)) continue;
      const glyph = fill < 1 ? "solid" : "open";
      paint.add(
        [x + s * R, y + 0.02, z + c * R],
        [(s * w) / 2, 0, (c * w) / 2],
        [c * half, 0, -s * half],
        glyph,
        col,
        K,
      );
    }
  };
  /** A line from a to b (w wide) cut into pieces of at most 4 m, each dropped where there is no floor. */
  const line = (x0: number, z0: number, x1: number, z1: number, y: number, w: number, col: THREE.Color) => {
    const L = Math.hypot(x1 - x0, z1 - z0);
    const n = Math.max(1, Math.ceil(L / 4));
    const yaw = Math.atan2(x1 - x0, z1 - z0);
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n;
      mark(x0 + (x1 - x0) * t, y, z0 + (z1 - z0) * t, w, L / n, yaw, n > 1 ? "open" : "solid", col);
    }
  };
  const dashes = (x0: number, z0: number, x1: number, z1: number, y: number, col: THREE.Color, len = 3, gap = 6) => {
    const L = Math.hypot(x1 - x0, z1 - z0);
    const yaw = Math.atan2(x1 - x0, z1 - z0);
    for (let d = len / 2; d < L; d += len + gap) {
      const t = d / L;
      mark(x0 + (x1 - x0) * t, y, z0 + (z1 - z0) * t, 0.15, len, yaw, "solid", col);
    }
  };
  /** A zebra crossing over x0..x1 at z (3 m deep) with a stop line on the side `from` (-1: cars come from -z). */
  const zebra = (x0: number, x1: number, z: number, y: number, from: number) => {
    const n = Math.round((x1 - x0) / 3.6);
    const w = (x1 - x0) / n;
    for (let i = 0; i < n; i++) mark(x0 + w * (i + 0.5), y, z, w, 3, 0, "zebra", white);
    line(x0, z + from * 2.6, x1, z + from * 2.6, y, 0.35, white);
  };
  // the three terraces: lane dashes up the side streets, crossings at the ramps' feet and tops, parking ticks along
  // the fronts, words before the stop lines
  const TER: [number, number, number][] = [
    [0, -128, -62],
    [8, -40, 38],
    [16, 60, 128],
  ];
  TER.forEach(([y, za, zb], lv) => {
    for (const sx of [-1, 1]) {
      const cx = sx * 31.5;
      dashes(cx, za + 5, cx, zb - 7, y, white);
      // crossings: the ramp up at the north end (all but the top terrace), the ramp down at the south end
      if (lv < 2) {
        zebra(sx * 29.9 - 9.4, sx * 29.9 + 9.4, zb - 3, y, -1);
        mark(cx + 5.4, y, zb - 11.5, 4.2, 5, 0, lv ? "SLOW" : "STOP", white);
        mark(cx - 5.4, y, zb - 20, 1.5, 5, 0, "arrow", white);
      }
      if (lv > 0) {
        zebra(sx * 29.9 - 9.4, sx * 29.9 + 9.4, za + 3, y, 1);
        mark(cx - 5.4, y, za + 11.5, 4.2, 5, Math.PI, "SLOW", white);
        mark(cx + 5.4, y, za + 20, 1.5, 5, Math.PI, "arrow", white);
      }
      // parking along the pavement (kerb at 39.6): a tick every 6.25 m (a shop's width) and the bay's outer line
      const fx = sx * 39.6;
      {
        const z0 = lv === 2 ? 86 : za + 2,
          z1 = lv === 2 ? 128 : zb - 8;
        for (let z = z0; z <= z1; z += 6.25) line(fx - sx * 0.25, z, fx - sx * 2.5, z, y, 0.13, white);
      }
    }
    if (lv < 2) zebra(-7.5, 7.5, zb - 3, y, -1);
    if (lv > 0) zebra(-7.5, 7.5, za + 3, y, 1);
  });
  // the streets between the terraces (linear slopes, 8 m up over 22 m): a double yellow line up the middle of each
  // and white edge lines on the side streets, laid on the slope (they were printed in the ramps' texture, which
  // repeated them across the street)
  const slopeLine = (x: number, z0: number, y0: number, w: number, col: THREE.Color) => {
    const n = 6,
      dz = 22 / n,
      dy = 8 / n;
    for (let i = 0; i < n; i++)
      paint.add(
        [x, y0 + dy * (i + 0.5) + 0.03, z0 + dz * (i + 0.5)],
        [-w / 2, 0, 0],
        [0, dy / 2, dz / 2],
        "open",
        col,
        K,
      );
  };
  for (const [zc, y0] of [
    [-51, 0],
    [49, 8],
  ])
    for (const cx of [-31.5, 0, 31.5]) {
      for (const dx of [-0.17, 0.17]) slopeLine(cx + dx, zc - 11, y0, 0.13, yellow);
      if (cx) for (const dx of [-10.6, 10.6]) slopeLine(cx + dx, zc - 11, y0, 0.13, white);
      else for (const dx of [-7.2, 7.2]) slopeLine(cx + dx, zc - 11, y0, 0.13, white);
    }
  // the bottom cross street (south of the garage): a double yellow line, broken at the side streets
  for (const dz of [-0.17, 0.17]) {
    line(-24, -117.5 + dz, 24, -117.5 + dz, 0, 0.13, yellow);
    for (const sx of [-1, 1]) line(sx * 39, -117.5 + dz, sx * 42.4, -117.5 + dz, 0, 0.13, yellow);
  }
  // under the garage and on its roof: bays
  for (const sx of [-1, 1]) {
    for (let z = -103.2; z <= -73; z += 2.72) line(sx * 12.6, z, sx * 18.2, z, 0, 0.12, white);
    line(sx * 12.6, -103.2, sx * 12.6, -73.3, 0, 0.12, white);
    mark(sx * 10.2, 0, -88.5, 2.2, 3.4, sx > 0 ? Math.PI : 0, "P", yellow);
  }
  mark(0, 0, -100, 1.5, 5, 0, "arrow", white);
  mark(0, 0, -84, 1.5, 5, 0, "arrow", white);
  for (let x = -18.4; x <= 8.6; x += 2.7) line(x, -104.2, x, -99, 8, 0.12, white);
  line(-18.4, -99, 8.6, -99, 8, 0.12, white);
  for (const sx of [-1, 1]) for (let z = -96; z <= -80; z += 2.7) line(sx * 19.2, z, sx * 14.2, z, 8, 0.12, white);
  mark(0, 8, -90, 1.8, 6, 0, "arrow", yellow);
  mark(0, 8, -83.2, 11.5, 1.6, 0, "hatch", yellow);
  // Union Square: a double ring round the statue, a keep-clear box where the middle street comes up
  ring(0, 8, 6, 20.3, 0.85, 32, lin("#c8c4bc"), 0.94);
  ring(0, 8, 6, 7.03, 0.3, 32, lin("#c8c4bc"), 0.94);
  mark(0, 8, -31.5, 4.4, 2.8, 0, "KEEP", white);
  mark(0, 8, -27.5, 4.4, 2.8, 0, "CLEAR", white);
  mark(0, 8, 29, 4.4, 2.8, Math.PI, "KEEP", white);
  mark(0, 8, 25, 4.4, 2.8, Math.PI, "CLEAR", white);
  // the top terrace: bays along the north wall, a bus stop before the west tower
  for (let x = -40.5; x <= 40.5; x += 2.7) if (Math.abs(x) > 3) line(x, 123.6, x, 129, 16, 0.12, white);
  line(-40.5, 123.6, -3.6, 123.6, 16, 0.12, white);
  line(3.6, 123.6, 40.5, 123.6, 16, 0.12, white);
  // the roofs: a yellow line along the open street side, a helipad on the east bottom roof, a cross on the west one
  for (const sx of [-1, 1]) {
    line(sx * 44.4, -128, sx * 44.4, -42, 8, 0.2, yellow);
    line(sx * 44.4, -32, sx * 44.4, 58, 16, 0.2, yellow);
  }
  ring(57, 8, -96, 7.84, 0.3, 48, white);
  ring(57, 8, -96, 7.2, 0.3, 48, white);
  mark(57, 8, -96, 5.5, 8, 0, "H", white);
  ring(-57, 8, -96, 7.84, 0.45, 48, yellow);
  mark(-57, 8, -96, 9, 9, 0, "X", yellow);

  // the signs painted on the street wall's gables, in the same worn paint
  const signs = WALL_BUILDINGS.filter((q) => q.sign);
  const scv = document.createElement("canvas");
  const drawSigns = (font: string) => {
    const W = 512,
      H = 384;
    scv.width = W * 2;
    scv.height = H * 2;
    const g = scv.getContext("2d")!;
    g.fillStyle = "#fff";
    g.textAlign = "center";
    g.textBaseline = "middle";
    signs.forEach((q, i) => {
      g.save();
      g.translate((i % 2) * W + W / 2, Math.floor(i / 2) * H + H / 2);
      const words = q.sign![0].split(" ");
      const fit = (t: string, y: number, px: number, w: number) => {
        g.font = `900 ${px}px ${font}`;
        g.save();
        g.translate(0, y);
        g.scale(Math.min(1.6, w / Math.max(1, g.measureText(t).width)), 1);
        g.fillText(t, 0, 0);
        g.restore();
      };
      g.lineWidth = 7;
      g.strokeStyle = "#fff";
      g.strokeRect(-W / 2 + 14, -H / 2 + 14, W - 28, H - 28);
      if (words.length > 1) {
        fit(words[0], -88, 150, 420);
        fit(words[1], 48, 150, 420);
      } else fit(words[0], -26, 230, 430);
      fit(q.sign![1], 146, 44, 420);
      g.restore();
    });
  };
  drawSigns("sans-serif");
  const signAtlas = new THREE.CanvasTexture(scv);
  signAtlas.anisotropy = 8;
  const signPaint = new Paint(["0", "1", "2", "3"], 2, 0);
  signs.forEach((q, i) => {
    const w = q.b - q.a - 4,
      h = w * 0.75;
    const [x, z] = wallAt(q.side, (q.a + q.b) / 2, 0.02);
    const s = q.side === "w" ? -1 : 1;
    signPaint.add([x, q.n * 4 - 1 - h / 2, z], [0, 0, (s * w) / 2], [0, h / 2, 0], String(i), white, K * 0.8, 0.8);
  });

  root.add(paintMesh(signPaint, signAtlas, fogDensity), paintMesh(paint, atlas, fogDensity));

  // ── fittings: boxes in dark steel, lenses that glow (over 1: they bloom) ──
  const pos: number[] = [],
    col: number[] = [];
  const box = (x: number, y: number, z: number, w: number, h: number, d: number, c: THREE.Color, k = 1) => {
    const g = new THREE.BoxGeometry(w, h, d).toNonIndexed();
    const p = g.getAttribute("position"),
      nn = g.getAttribute("normal");
    for (let i = 0; i < p.count; i++) {
      pos.push(p.getX(i) + x, p.getY(i) + y, p.getZ(i) + z);
      // a little form: tops lighter, undersides darker (the lenses are flat bright)
      const s = k > 1 ? k : k * (0.75 + 0.25 * nn.getY(i));
      col.push(c.r * s, c.g * s, c.b * s);
    }
    g.dispose();
  };
  const steel = lin("#3a3c42"),
    housing = lin("#8a8c90");
  const L = (lightsJson as unknown as Record<string, { lamps?: { p: number[]; color: string }[] }>).downtown;
  for (const lamp of L.lamps ?? []) {
    const [x, y, z] = lamp.p;
    const c = lin(lamp.color).lerp(new THREE.Color(1, 1, 1), 0.45);
    if (Math.abs(x) < 20) {
      // garage ceiling (soffit 6.8): a twin-tube batten along z
      box(x, 6.74, z, 0.34, 0.12, 2.7, housing, 0.5);
      for (const dx of [-0.09, 0.09]) box(x + dx, 6.655, z, 0.07, 0.05, 2.5, c, 3.2);
    } else if (!lite) {
      // a bracket lamp on the building front (x = +-43): back plate, arm, shade, lens
      const s = Math.sign(x);
      box(s * 42.94, y + 0.35, z, 0.1, 0.5, 0.3, steel, 0.5);
      box(s * 42.6, y + 0.5, z, 0.7, 0.07, 0.07, steel, 0.5);
      box(x - s * 0.1, y + 0.33, z, 0.62, 0.22, 0.42, steel, 0.6);
      box(x - s * 0.1, y + 0.2, z, 0.5, 0.05, 0.32, c, 4.5);
    }
  }
  // the roofs' stair bulkheads (battle.ts): a bulkhead lamp over each door
  for (const sx of [-1, 1])
    for (const [z, y] of ROOF_LAMPS) {
      box(sx * 65.38, y + 2.85, z, 0.16, 0.3, 0.42, steel, 0.6);
      box(sx * 65.24, y + 2.83, z, 0.14, 0.2, 0.32, lin("#ffd9a8"), sx < 0 ? 4.5 : 3.2);
    }
  // the street wall's door lamps: a bracket, a shade, a lens
  for (const { q, u, y } of wallLamps()) {
    const along = q.side === "n" || q.side === "s";
    const at = (d: number, dy: number, w: number, h: number, t: number, c: THREE.Color, k: number) => {
      const [x, z] = wallAt(q.side, u, d);
      box(x, y + dy, z, along ? w : t, h, along ? t : w, c, k);
    };
    at(0.3, 0.3, 0.06, 0.06, 0.7, steel, 0.6);
    at(0.62, 0.22, 0.44, 0.14, 0.44, steel, 0.6);
    at(0.62, 0.13, 0.34, 0.05, 0.34, lin("#ffcf98"), 4);
  }
  // the street lamps' lenses (the arena's lamp posts, src/sim/arenas/battle.ts: heads 1.8 m out from the fronts)
  for (const sx of [-1, 1])
    for (const [z, y] of STREET_LAMPS) box(sx * 40.9, y + 6.6, z, 0.74, 0.06, 0.34, lin("#ffa24a"), 4.5);
  // light in the air under the lamps: sodium cones along the streets, cool ones under the garage's tubes
  if (!lite) {
    const fogL = fog.clone().convertSRGBToLinear();
    const air = { fog: fogL.toArray() as V3, haze: fogL.toArray() as V3, density: fogDensity };
    const list: Parameters<typeof cones>[0] = [];
    for (const lamp of L.lamps ?? []) {
      const [x, y, z] = lamp.p;
      const c = lin(lamp.color);
      if (Math.abs(x) < 20)
        list.push({
          p: [x, 6.6, z],
          w: 0.3,
          d: 2.5,
          h: 6.4,
          spread: 2.6,
          col: [c.r * 0.05, c.g * 0.05, c.b * 0.05],
        });
      else
        list.push({
          p: [x - Math.sign(x) * 0.1, y + 0.18, z],
          w: 0.5,
          d: 0.3,
          h: 6.0,
          spread: 2.4,
          col: [c.r * 0.12, c.g * 0.12, c.b * 0.12],
        });
    }
    const sod = lin("#ffa24a");
    for (const sx of [-1, 1])
      for (const [z, y] of STREET_LAMPS)
        list.push({
          p: [sx * 40.9, y + 6.56, z],
          w: 0.7,
          d: 0.3,
          h: 6.5,
          spread: 3.4,
          col: [0.2, 0.11, 0.04],
        });
    root.add(cones(list, air));
  }
  // the water towers and plant on the two towers of the top terrace
  {
    const fogL = fog.clone().convertSRGBToLinear();
    for (const m of downtownTowerRoofs(fogL.toArray() as V3, fogDensity)) {
      m.matrixAutoUpdate = false;
      root.add(m);
    }
  }
  const fg = new THREE.BufferGeometry();
  fg.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  fg.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  const fit = new THREE.Mesh(fg, envMat(new THREE.MeshBasicMaterial({ vertexColors: true }), "steel", HASH_GLSL));
  fit.matrixAutoUpdate = false;
  root.add(fit);
  return root;
}
