// Atomic's paint (inside the play space, flush on the floor and the yard wall; nothing collides or is baked): the
// hazard band where the shaft's steel apron meets the concrete, keep-clear hatching and arrows at the ramp feet and
// before the kickers, a numbered ring under each pylon pad, keep-clear rings round the cooling towers and the tank
// farms, trefoils by the coolant spills, lettered spawn bays at the bowl's foot, the bowl's ride lines, stencils and wear.
// One canvas atlas drawn with the game's own typeface (Big Shoulders Display), blended as dst x (1 + paint) so it
// sits in the baked light, worn through by noise.
import { RAW } from "./caps.ts";
import * as THREE from "three";
import { GLOW } from "./glow.ts";
import { dressing } from "./assets.ts";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import bsUrl from "../../assets/fonts/BigShouldersDisplay.woff2?url";
import {
  ATOMIC_BOWL,
  ATOMIC_JUMPS,
  ATOMIC_LAMPS,
  ATOMIC_PUMPS,
  ATOMIC_SUMPS,
  ATOMIC_TOWER_R,
} from "../sim/arenas/battle.ts";
import type { World } from "../sim/world.ts";
import { layerIndex, whenArenaArrays } from "./arenaTextures.ts";

const CELLS = 6;
const WORDS = ["PAD", "CORE", "KEEP CLEAR", "DANGER", "REACTOR 4", "COOLANT", "SECTOR", "PUMP", "SUMP"];
const SHAPES = ["solid", "hatch", "arrow", "trefoil", "chev", "stain", "drip", "scuff", "skid"];
const GLYPHS = [...SHAPES, ..."1234", ..."ABCDEFGH", ...WORDS];
const cellOf = (g: string) => GLYPHS.indexOf(g);
/** A word's width over its height as painted (the cell holds it stretched to fill). */
const aspect = (w: string) => 0.52 * w.length + 0.1;

function drawAtlas(cv: HTMLCanvasElement, font: string): void {
  const S = 400;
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
    const k = S / 256;
    g.scale(k, k);
    if (name === "solid") g.fillRect(-124, -124, 248, 248);
    else if (name === "hatch") {
      for (let q = -8; q <= 8; q++) {
        g.beginPath();
        g.moveTo(q * 124 - 256, 128);
        g.lineTo(q * 124 + 62 - 256, 128);
        g.lineTo(q * 124 + 62, -128);
        g.lineTo(q * 124, -128);
        g.fill();
      }
    } else if (name === "stain") {
      // a seeped puddle: soft lobes round the middle, runs toward the edges
      let sd = 7;
      const rnd = () => (sd = (sd * 16807) % 2147483647) / 2147483647;
      for (let b = 0; b < 46; b++) {
        const a = rnd() * Math.PI * 2,
          d = 60 + rnd() * 34,
          r = 16 + rnd() * 26;
        const gr = g.createRadialGradient(Math.cos(a) * d, Math.sin(a) * d, 0, Math.cos(a) * d, Math.sin(a) * d, r);
        gr.addColorStop(0, "rgba(255,255,255,0.55)");
        gr.addColorStop(1, "rgba(255,255,255,0)");
        g.fillStyle = gr;
        g.fillRect(-128, -128, 256, 256);
      }
      const gr = g.createRadialGradient(0, 0, 40, 0, 0, 100);
      gr.addColorStop(0, "rgba(255,255,255,0.9)");
      gr.addColorStop(1, "rgba(255,255,255,0)");
      g.fillStyle = gr;
      g.fillRect(-128, -128, 256, 256);
      g.fillStyle = "#fff";
    } else if (name === "drip") {
      // runs down a wall from a line along the top: many thin streaks of different lengths, a soft band where they start
      let sd = 11;
      const rnd = () => (sd = (sd * 16807) % 2147483647) / 2147483647;
      for (let b = 0; b < 30; b++) {
        const x = -112 + rnd() * 224,
          len = 60 + rnd() * rnd() * 185,
          w = 5 + rnd() * 20;
        const gr = g.createLinearGradient(0, -124, 0, -124 + len);
        gr.addColorStop(0, `rgba(255,255,255,${0.5 + rnd() * 0.45})`);
        gr.addColorStop(1, "rgba(255,255,255,0)");
        g.fillStyle = gr;
        g.fillRect(x - w / 2, -124, w, len);
      }
      const gr = g.createLinearGradient(0, -124, 0, -70);
      gr.addColorStop(0, "rgba(255,255,255,0.7)");
      gr.addColorStop(1, "rgba(255,255,255,0)");
      g.fillStyle = gr;
      g.fillRect(-116, -124, 232, 54);
      // (soft ends)
      g.globalCompositeOperation = "destination-in";
      const m = g.createLinearGradient(-124, 0, 124, 0);
      m.addColorStop(0, "rgba(0,0,0,0)");
      m.addColorStop(0.15, "rgba(0,0,0,1)");
      m.addColorStop(0.85, "rgba(0,0,0,1)");
      m.addColorStop(1, "rgba(0,0,0,0)");
      g.fillStyle = m;
      g.fillRect(-128, -128, 256, 256);
      g.globalCompositeOperation = "source-over";
      g.fillStyle = "#fff";
    } else if (name === "scuff" || name === "skid") {
      // rubber: scuff = short smears along a wall where cars rub it; skid = two tyre tracks running the cell's height
      let sd = name === "scuff" ? 5 : 23;
      const rnd = () => (sd = (sd * 16807) % 2147483647) / 2147483647;
      const n = name === "scuff" ? 22 : 2;
      for (let b = 0; b < n; b++) {
        g.save();
        if (name === "scuff") {
          g.translate(-90 + rnd() * 180, -90 + rnd() * 180);
          g.rotate((rnd() - 0.5) * 0.25);
          g.scale(30 + rnd() * 50, 3 + rnd() * 7);
        } else {
          g.translate(b ? 62 : -62, 0);
          g.scale(26, 122);
        }
        const gr = g.createRadialGradient(0, 0, 0, 0, 0, 1);
        gr.addColorStop(0, `rgba(255,255,255,${name === "scuff" ? 0.35 + rnd() * 0.5 : 0.8})`);
        gr.addColorStop(name === "scuff" ? 0.5 : 0.8, "rgba(255,255,255,0.45)");
        gr.addColorStop(1, "rgba(255,255,255,0)");
        g.fillStyle = gr;
        g.fillRect(-1, -1, 2, 2);
        g.restore();
      }
      g.fillStyle = "#fff";
    } else if (name === "chev") {
      for (const y of [-70, 30]) {
        g.beginPath();
        g.moveTo(0, y - 40);
        g.lineTo(120, y + 50);
        g.lineTo(120, y + 96);
        g.lineTo(0, y + 6);
        g.lineTo(-120, y + 96);
        g.lineTo(-120, y + 50);
        g.closePath();
        g.fill();
      }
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
    } else if (name === "trefoil") {
      g.beginPath();
      g.arc(0, 0, 20, 0, Math.PI * 2);
      g.fill();
      for (let b = 0; b < 3; b++) {
        const a = -Math.PI / 2 + (b * Math.PI * 2) / 3;
        g.beginPath();
        g.arc(0, 0, 112, a - Math.PI / 6, a + Math.PI / 6);
        g.arc(0, 0, 34, a + Math.PI / 6, a - Math.PI / 6, true);
        g.closePath();
        g.fill();
      }
    } else if (name.length === 1) {
      g.font = `900 250px ${font}`;
      g.fillText(name, 0, 12);
    } else {
      // a word fills its cell (painted on a quad of the word's own shape)
      g.font = `900 100px ${font}`;
      const w = Math.max(1, g.measureText(name).width);
      g.scale(236 / w, 3.0);
      g.fillText(name, 0, 4);
    }
    g.restore();
  });
}

/** Quads: centre c, half-right r, half-up u (world vectors), a glyph, a colour, wear 0..1. */
class Quads {
  pos: number[] = [];
  uv: number[] = [];
  col: number[] = [];
  add(c: number[], r: number[], u: number[], glyph: string, col: THREE.Color, wear = 1): void {
    const i = cellOf(glyph);
    const m = 0.008;
    const u0 = (i % CELLS) / CELLS + m,
      v0 = Math.floor(i / CELLS) / CELLS + m,
      d = 1 / CELLS - 2 * m;
    for (const [s, t] of [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 0],
      [1, 1],
      [0, 1],
    ]) {
      const fs = s * 2 - 1,
        ft = t * 2 - 1;
      this.pos.push(c[0] + r[0] * fs + u[0] * ft, c[1] + r[1] * fs + u[1] * ft, c[2] + r[2] * fs + u[2] * ft);
      this.uv.push(u0 + d * s, 1 - (v0 + d * (1 - t)));
      this.col.push(col.r, col.g, col.b, wear);
    }
  }
  /** A glyph over a curved patch: f(u, v) in 0..1 (u right, v up), nu x nv cells. */
  patch(
    f: (u: number, v: number) => number[],
    nu: number,
    nv: number,
    glyph: string,
    col: THREE.Color,
    wear = 1,
  ): void {
    const i = cellOf(glyph);
    const m = 0.008;
    const u0 = (i % CELLS) / CELLS + m,
      v0 = Math.floor(i / CELLS) / CELLS + m,
      d = 1 / CELLS - 2 * m;
    for (let a = 0; a < nu; a++)
      for (let b = 0; b < nv; b++)
        for (const [x, y] of [
          [0, 0],
          [1, 0],
          [1, 1],
          [0, 0],
          [1, 1],
          [0, 1],
        ]) {
          const s = (a + x) / nu,
            t = (b + y) / nv;
          this.pos.push(...f(s, t));
          this.uv.push(u0 + d * s, 1 - (v0 + d * (1 - t)));
          this.col.push(col.r, col.g, col.b, wear);
        }
  }
}

const RAD = Math.PI / 180;
type V3 = [number, number, number];
const lin = (hex: string, k = 1) => new THREE.Color(hex).convertSRGBToLinear().multiplyScalar(k);
/** The floor the paint goes on (linear albedo): paint multiplies what is drawn by its colour over this. */
const BASE = 0.15;

export function makeAtomicDress(fogDensity: number, lite = false): { root: THREE.Group; update(w: World): void } {
  const root = new THREE.Group();
  const cv = document.createElement("canvas");
  drawAtlas(cv, "sans-serif");
  const atlas = new THREE.CanvasTexture(cv);
  atlas.anisotropy = 8;
  void dressing(
    new FontFace("AtomicBS", `url(${bsUrl})`, { weight: "100 900" })
      .load()
      .then((f) => {
        document.fonts.add(f);
        drawAtlas(cv, "AtomicBS");
        atlas.needsUpdate = true;
      })
      .catch(() => undefined),
  );
  const yellow = lin("#f2c21c", 1 / BASE),
    white = lin("#e2e2d8", 1 / BASE),
    black = lin("#101010", 0.25);
  // (over a black backing or the steel apron)
  const bright = yellow.clone().multiplyScalar(1.9);
  const Y = 0.03;
  const q = new Quads();
  // arena polar: angle a (degrees) from +z toward +x, like the layout
  const dir = (a: number): [number, number] => [Math.sin(a * RAD), Math.cos(a * RAD)];
  /** A floor quad at polar (r, a): half sizes along the tangent (hw) and the radius (hr); its "up" points outward
   * (or inward with flip). */
  const floor = (
    r: number,
    a: number,
    hw: number,
    hr: number,
    glyph: string,
    col: THREE.Color,
    wear = 1,
    flip = false,
  ) => {
    const [dx, dz] = dir(a);
    const s = flip ? -1 : 1;
    q.add([dx * r, Y, dz * r], [-dz * hw * s, 0, dx * hw * s], [dx * hr * s, 0, dz * hr * s], glyph, col, wear);
  };
  /** A floor quad at (x, z) turned so its "up" points along heading h (degrees, the layout's). */
  const at = (x: number, z: number, h: number, hw: number, hl: number, glyph: string, col: THREE.Color, wear = 1) => {
    const [dx, dz] = dir(h);
    q.add([x, Y, z], [-dz * hw, 0, dx * hw], [dx * hl, 0, dz * hl], glyph, col, wear);
  };
  const ring = (cx: number, cz: number, r: number, w: number, glyph: string, col: THREE.Color, n: number, gap = 0) => {
    for (let i = 0; i < n; i++) {
      if (gap && i % gap === gap - 1) continue;
      const a = ((i + 0.5) / n) * 360;
      const [dx, dz] = dir(a);
      const hw = (Math.PI * r) / n + 0.01;
      q.add([cx + dx * r, Y, cz + dz * r], [dz * hw, 0, -dx * hw], [dx * w, 0, dz * w], glyph, col, 1);
    }
  };
  // the shaft's edge (nothing stands on it: this and the kerb with its lamps are what says stop): hazard plate along the
  // eight sides
  for (let i = 0; i < 8; i++)
    for (let k = 0; k < 8; k++) {
      const r = 23.45,
        half = (r * Math.tan(22.5 * RAD)) / 8;
      const [dx, dz] = dir(i * 45);
      const u = (k * 2 - 7) * half;
      const c = [dx * r + dz * u, Y, dz * r - dx * u],
        t = [-dz * half, 0, dx * half];
      q.add(c, t, [dx * 0.85, 0, dz * 0.85], "hatch", bright, 0.6);
    }
  // the boost ramps over the core: chevrons on their run-up
  for (const a of ATOMIC_JUMPS.angles) for (const r of [51, 55.5]) floor(r, a, 2.2, 1.6, "chev", white, 1, true);
  // the apron's edge: black band with yellow hatching, CORE and trefoils between the bridges
  ring(0, 0, 27.9, 0.55, "solid", black, 96);
  ring(0, 0, 27.9, 0.45, "hatch", yellow, 96);
  for (const a of [45, 135, 225, 315]) {
    floor(31.2, a, 1.5 * aspect("CORE"), 1.5, "CORE", yellow, 1, true);
    floor(31.2, a - 14, 1.4, 1.4, "trefoil", yellow, 1, true);
    floor(31.2, a + 14, 1.4, 1.4, "trefoil", yellow, 1, true);
  }
  // bridge ramps (feet at r 60, 10 m wide): a hatched threshold, an arrow up the ramp
  for (const a of [0, 90, 180, 270]) {
    floor(61.2, a, 5, 0.6, "hatch", yellow);
    floor(65.5, a, 1.3, 2.6, "arrow", white, 1, true);
    for (const s of [-1, 1]) {
      const [dx, dz] = dir(a);
      at(dx * 53 + dz * s * 5.9, dz * 53 - dx * s * 5.9, a, 0.12, 7, "solid", yellow);
    }
  }
  // pylon pads (r 66): a broken ring under each, its number and PAD beside the column
  [45, 135, 225, 315].forEach((a, i) => {
    const [dx, dz] = dir(a);
    ring(dx * 66, dz * 66, 5.5, 0.14, "solid", yellow, 40, 4);
    floor(56.2, a, 1.3, 1.9, String(i + 1), yellow);
    floor(59.4, a, 0.7 * aspect("PAD"), 0.7, "PAD", yellow);
    // the kicker aimed at it (r 84, 24 degrees back): chevrons on its run-up
    const [kx, kz] = [Math.sin((a - 24) * RAD) * 84, Math.cos((a - 24) * RAD) * 84];
    const h = Math.atan2(dx * 66 - kx, dz * 66 - kz) / RAD;
    const [hx, hz] = dir(h);
    for (const d of [26, 31]) at(kx - hx * d, kz - hz * d, h, 2.6, 1.8, "chev", white);
  });
  // cooling towers (r 97 at 45 / 225, foot ring 11.6): a keep-clear ring and the words toward the shaft
  for (const a of [45, 225]) {
    const [dx, dz] = dir(a);
    ring(dx * ATOMIC_TOWER_R, dz * ATOMIC_TOWER_R, 13.4, 0.5, "hatch", yellow, 64);
    floor(ATOMIC_TOWER_R - 15.8, a, 0.8 * aspect("KEEP CLEAR"), 0.8, "KEEP CLEAR", yellow);
  }
  // tank farms (135 / 315): the spill's wet, green-stained halo on the concrete, a bay line round the tanks,
  // COOLANT and DANGER at the spill
  for (const a of [135, 315]) {
    floor(78, a, 11.5, 11.5, "stain", new THREE.Color(0.6, 1.25, 0.7), 0);
    floor(78, a + 2, 9.5, 9.5, "stain", new THREE.Color(0.62, 0.7, 0.6), 0, true);
    for (let k = -4; k <= 4; k++) floor(86.6, a + k * 3.3, 2.2, 0.14, "solid", yellow);
    floor(88.4, a, 0.75 * aspect("COOLANT"), 0.75, "COOLANT", yellow);
    for (const s of [-1, 1]) {
      floor(78, a + s * 7.4, 0.6 * aspect("DANGER"), 0.6, "DANGER", yellow);
      floor(78, a + s * 10.2, 1.1, 1.1, "trefoil", yellow);
    }
  }
  // spawn bays at the wall (r 100, every 45 degrees from 22.5): a box open toward the shaft, the sector's letter
  for (let i = 0; i < 8; i++) {
    const a = i * 45 + 22.5;
    const [dx, dz] = dir(a);
    for (const s of [-1, 1]) at(dx * 100 + dz * s * 2.6, dz * 100 - dx * s * 2.6, a, 0.1, 4.2, "solid", white);
    floor(104.3, a, 2.7, 0.1, "solid", white);
    floor(106.0, a, 1.05, 1.5, "ABCDEFGH"[i], white, 1, true);
  }
  // pump houses (north / south, battle.ts ATOMIC_PUMPS): hatched thresholds at both mouths, lane lines and tyre
  // tracks through the bay, PUMP + number on the floor before it and on the end walls
  const rubber = lin("#0a0a0a", 0.3);
  ATOMIC_PUMPS.angles.forEach((a, i) => {
    const P = ATOMIC_PUMPS;
    const [dx, dz] = dir(a);
    const loc = (x: number, z: number): [number, number] => [dz * x + dx * z, -dx * x + dz * z];
    for (const s of [-1, 1]) {
      floor(P.r + s * (P.hd + 1.1), a, P.bay + 1.2, 0.5, "hatch", yellow);
      const [lx, lz] = loc(s * (P.bay - 0.35), P.r);
      at(lx, lz, a, 0.07, P.hd + 0.4, "solid", yellow);
      // signs on the end walls: seen from the shaft (s = -1) and from the wall
      const z = P.r + s * (P.hd + 0.03);
      const [wx, wz] = loc(-s * 6.95, z),
        [nx, nz] = loc(s * 6.95, z);
      const [rx, rz] = loc(s, 0);
      q.add([wx, 3.0, wz], [rx * 0.62 * aspect("PUMP"), 0, rz * 0.62 * aspect("PUMP")], [0, 0.62, 0], "PUMP", white, 1);
      q.add([nx, 3.0, nz], [rx * 0.55, 0, rz * 0.55], [0, 0.85, 0], String(i + 1), white, 1);
    }
    const [tx, tz] = loc(0.15, P.r);
    at(tx, tz, a, 1.15, P.hd + 7, "skid", new THREE.Color(0.5, 0.5, 0.5), 0);
    floor(75.2, a, 0.9 * aspect("PUMP"), 0.9, "PUMP", yellow, 1, true);
    floor(72.6, a, 0.85, 1.25, String(i + 1), yellow, 1, true);
  });
  // sump caps (east / west, ATOMIC_SUMPS): a keep-clear ring round the foot, the word toward the shaft
  for (const a0 of ATOMIC_SUMPS.angles) {
    const S = ATOMIC_SUMPS;
    const a = a0 + S.off;
    const [dx, dz] = dir(a);
    ring(dx * S.r, dz * S.r, S.R + 1.3, 0.35, "hatch", yellow, 56);
    floor(S.r - S.R - 3.4, a, 0.8 * aspect("SUMP"), 0.8, "SUMP", yellow, 1, true);
  }
  // the bowl (battle.ts ATOMIC_BOWL): paint laid on its curve. s = metres up the curve from the foot
  const B = ATOMIC_BOWL;
  const rise: number[] = [0];
  for (let i = 1; i < B.prof.length; i++)
    rise.push(rise[i - 1] + Math.hypot(B.prof[i][0] - B.prof[i - 1][0], B.prof[i][1] - B.prof[i - 1][1]));
  const TOP = rise[rise.length - 1];
  const SEG = 360 / B.segs;
  /** The point `up` metres up the curve at angle a, 2 cm off the (faceted) bank. */
  const bank = (a: number, up: number, off = 0.02): V3 => {
    let i = 1;
    while (i < rise.length - 1 && rise[i] < up) i++;
    const [r0, y0] = B.prof[i - 1],
      [r1, y1] = B.prof[i];
    const l = rise[i] - rise[i - 1],
      t = (up - rise[i - 1]) / l;
    const mid = (Math.floor(a / SEG) + 0.5) * SEG;
    const flat = Math.cos((SEG / 2) * RAD) / Math.cos((a - mid) * RAD);
    const r = (r0 + (r1 - r0) * t) * flat - (off * (y1 - y0)) / l,
      y = y0 + (y1 - y0) * t + (off * (r1 - r0)) / l;
    return [Math.sin(a * RAD) * r, y, Math.cos(a * RAD) * r];
  };
  /** Degrees round the bowl for m metres at `up`. */
  const degs = (m: number, up: number) => {
    const [x, , z] = bank(0, up);
    return m / Math.hypot(x, z) / RAD;
  };
  /** A glyph on the bank: centre (a, up), half sizes hw round it and hh up it (seen from inside, its right is
   * toward smaller angles). */
  const bankQ = (a: number, up: number, hw: number, hh: number, glyph: string, col: THREE.Color, wear = 1) => {
    hh = Math.min(hh, TOP / 2);
    up = Math.max(hh, Math.min(TOP - hh, up));
    const da = degs(hw, up);
    q.patch(
      (u, v) => bank(a - da * (u * 2 - 1), up + hh * (v * 2 - 1)),
      Math.ceil(hw / 1.6),
      Math.ceil(hh / 0.5),
      glyph,
      col,
      wear,
    );
  };
  /** A line round the bowl `w` wide at `up`, n dashes of `fill` of their pitch. */
  const lane = (up: number, w: number, n: number, fill: number, glyph: string, col: THREE.Color, wear = 1) => {
    for (let i = 0; i < n; i++) {
      const pitch = 360 / n;
      bankQ((i + 0.5) * pitch, up, ((pitch * fill) / 2) * RAD * 116, w / 2, glyph, col, wear);
    }
  };
  // ride lines: a solid one where the bank begins to lift, dashes half way up, hazard plate under the lip
  lane(2.6, 0.22, 64, 1, "solid", yellow);
  lane(10.5, 0.26, 72, 0.55, "solid", white);
  lane(TOP - 1.35, 1.0, 144, 1, "solid", black);
  lane(TOP - 1.35, 0.9, 360, 1, "hatch", bright);
  const word = (a: number, up: number, h: number, w: string, col: THREE.Color) =>
    bankQ(a, up, (h / 2) * (w.length > 1 ? aspect(w) : 0.62), h / 2, w, col);
  for (let i = 0; i < 8; i++) {
    const a = i * 45 + 22.5;
    // (seen from inside the angle grows to the left: the word first, its letter after it)
    word(a + 1.9, 13.6, 2.4, "SECTOR", white);
    word(a - 1.15, 13.6, 2.4, "ABCDEFGH"[i], white);
    word(i * 45 + 6, 13.4, 2.0, i % 2 ? "REACTOR 4" : "DANGER", i % 2 ? white : yellow);
    if (i % 2 === 0) word(i * 45 + 2.4, 13.4, 2.6, "trefoil", yellow);
  }
  // its wear: rust and lime running down from the lip and the masts' feet, damp patches, and rubber: long smears where
  // cars ride it (thickest by the spawn bays and at the two lines)
  {
    let sd = 4242;
    const rnd = () => (sd = (sd * 16807) % 2147483647) / 2147483647;
    const rust = new THREE.Color(0.42, 0.27, 0.17),
      lime = new THREE.Color(1.7, 1.7, 1.6),
      damp = new THREE.Color(0.42, 0.46, 0.47);
    for (const off of ATOMIC_LAMPS.offs)
      for (let i = 0; i < ATOMIC_LAMPS.n; i++) {
        const hh = 1.5 + rnd() * 1.4;
        bankQ(off + i * 30, TOP - hh, 0.55 + rnd() * 0.3, hh, "drip", rust, 0);
      }
    for (let i = 0; i < (lite ? 40 : 90); i++) {
      const a = rnd() * 360,
        hh = 1.2 + rnd() * 2.6,
        k = rnd();
      bankQ(a, TOP - hh, 0.9 + rnd() * 2.4, hh, "drip", k < 0.3 ? lime : k < 0.6 ? rust : damp, 0);
    }
    for (let i = 0; i < (lite ? 16 : 34); i++) {
      const hw = 2.5 + rnd() * 4;
      bankQ(rnd() * 360, 4 + rnd() * 10, hw, hw * (0.5 + rnd() * 0.3), "stain", damp, 0);
    }
    for (let i = 0; i < (lite ? 50 : 130); i++) {
      // (two in three within 12 degrees of a spawn bay)
      const a = rnd() < 0.66 ? 22.5 + 45 * Math.floor(rnd() * 8) + (rnd() - 0.5) * 24 : rnd() * 360;
      bankQ(a, 2 + rnd() * rnd() * 14, 3 + rnd() * 5, 0.35 + rnd() * 0.4, "scuff", rubber, 0);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(q.pos, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(q.uv, 2));
  geo.setAttribute("color", new THREE.Float32BufferAttribute(q.col, 4));
  const m = new THREE.Mesh(
    geo,
    new THREE.ShaderMaterial({
      uniforms: { map: { value: atlas }, fogDensity: { value: fogDensity } },
      vertexShader: `attribute vec4 color; varying vec2 vUv; varying vec4 vC; varying float vD; varying vec3 vW;
      void main(){ vUv = uv; vC = color; vW = position;
      vec4 mv = modelViewMatrix * vec4(position, 1.0); vD = -mv.z; gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `${RAW}uniform sampler2D map; uniform float fogDensity; varying vec2 vUv; varying vec4 vC; varying float vD;
      varying vec3 vW;
      float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
      float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
      void main(){ float a = texture2D(map, vUv).a;
        // worn: tyre-scrubbed patches in world space, flakes at the texel scale
        vec2 w = vW.xz + vW.y * 1.7;
        float scrub = smoothstep(0.35, 0.75, n(w * 0.35) * 0.65 + n(w * 1.9) * 0.35);
        float wear = 1.0 - vC.a * (0.18 + 0.5 * scrub + 0.3 * step(0.72, h(floor(w * 14.0))));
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
    }),
  );
  m.renderOrder = 2;
  m.frustumCulled = false;
  root.add(m);

  // the coolant at the bottom of the shaft: the arena's own coolant layer, two samples drifting across each other,
  // glowing up through the vapour (added over the baked pool: it reads from the rim 42 m above)
  // the lit lines: the kerb on the shaft's edge and the bowl's lip (drawn at their full level at any distance: they are
  // what a driver steers by)
  {
    const pos: number[] = [],
      col: number[] = [];
    const strip = (p: V3[], c: number[]) => {
      for (const k of [0, 1, 2, 0, 2, 3]) (pos.push(...p[k]), col.push(...c));
    };
    const edge = [3.4, 0.3, 0.05],
      lip = [0.3, 1.9, 1.15];
    for (let i = 0; i < 8; i++) {
      const at = (a: number, r: number): V3 => {
        const v = r / Math.cos(22.5 * RAD);
        return [Math.sin(a * RAD) * v, 0.05, Math.cos(a * RAD) * v];
      };
      const [a0, a1] = [i * 45 - 22.5, i * 45 + 22.5];
      strip([at(a0, 22.05), at(a1, 22.05), at(a1, 22.35), at(a0, 22.35)], edge);
    }
    for (let i = 0; i < B.segs; i++) {
      const [a0, a1] = [i * SEG + 1e-4, (i + 1) * SEG - 1e-4];
      strip(
        [bank(a0, TOP - 0.42, 0.03), bank(a1, TOP - 0.42, 0.03), bank(a1, TOP - 0.2, 0.03), bank(a0, TOP - 0.2, 0.03)],
        lip,
      );
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("aCol", new THREE.Float32BufferAttribute(col, 3));
    const lines = new THREE.Mesh(
      g,
      new THREE.ShaderMaterial({
        uniforms: { fogDensity: { value: fogDensity }, k: { value: GLOW.foot } },
        vertexShader: `attribute vec3 aCol; varying vec3 vC; varying float vD;
        void main(){ vC = aCol; vec4 mv = modelViewMatrix * vec4(position, 1.0); vD = -mv.z; gl_Position = projectionMatrix * mv; }`,
        fragmentShader: `uniform float fogDensity; uniform float k; varying vec3 vC; varying float vD;
        void main(){ gl_FragColor = vec4(vC * k * exp(-0.6 * fogDensity * max(vD - 8.0, 0.0)), 1.0); }`,
        side: THREE.DoubleSide,
      }),
    );
    lines.frustumCulled = false;
    root.add(lines);
  }
  const time = { value: 0 };
  const pool = new THREE.Mesh(
    new THREE.CircleGeometry(23.5, 8, Math.PI / 8).rotateX(-Math.PI / 2).translate(0, -41.9, 0),
    new THREE.ShaderMaterial({
      uniforms: { tAlb: { value: null }, ready: { value: 0 }, layer: { value: layerIndex("atomic", "coolant") }, time },
      vertexShader: `varying vec3 vW; void main(){ vW = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `precision highp sampler2DArray;
      uniform sampler2DArray tAlb; uniform float ready; uniform float layer; uniform float time; varying vec3 vW;
      void main(){
        if (ready < 0.5) discard;
        vec2 p = vW.xz;
        vec3 a = texture(tAlb, vec3(p / 11.0 + vec2(time * 0.011, time * 0.006), layer)).rgb;
        vec3 b = texture(tAlb, vec3(vec2(p.y, -p.x) / 7.3 - vec2(time * 0.008, -time * 0.013), layer)).rgb;
        float r = length(p);
        // brighter round the core column and under the walls' strips, a slow pulse
        float k = 0.55 + 0.45 * smoothstep(16.0, 5.0, r) + 0.25 * smoothstep(17.0, 22.0, r);
        k *= 0.88 + 0.16 * sin(time * 1.0);
        gl_FragColor = vec4(a * b * 3.2 * k + a * 0.1, 1.0); }`,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      transparent: true,
    }),
  );
  pool.renderOrder = 1;
  root.add(pool);
  // the pool's light in the vapour over the shaft: a soft green column climbing out past the rim and thinning with
  // height (nested shells, brightest where the view grazes through them), breathing with the pool and the baked glow
  const shells: THREE.BufferGeometry[] = [];
  for (const r of lite ? [19] : [20.5, 14.5, 8.5]) {
    const g = new THREE.CylinderGeometry(r * 0.8, r, 84, 24, 6, true).translate(0, 2, 0);
    shells.push(g);
  }
  const col = new THREE.Mesh(
    shells.length > 1 ? mergeGeometries(shells) : shells[0],
    new THREE.ShaderMaterial({
      uniforms: {
        time,
        fogDensity: { value: fogDensity },
        uCol: { value: lin("#30f0c8", (lite ? 0.26 : 0.14) * 1.4 * GLOW.cone) },
      },
      vertexShader: `varying vec3 vW; varying vec3 vN; varying vec2 vUv;
      void main(){ vW = position; vN = normal; vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `uniform float time; uniform float fogDensity; uniform vec3 uCol;
      varying vec3 vW; varying vec3 vN; varying vec2 vUv;
      void main(){
        vec3 v = cameraPosition - vW;
        float d = length(v);
        float face = pow(abs(dot(v / d, normalize(vN))), 1.6);
        float y = vW.y;
        float h = y < 0.0 ? mix(0.3, 1.0, smoothstep(-40.0, 0.0, y)) : exp(-y / 15.0) * smoothstep(44.0, 26.0, y);
        float wisp = 0.72 + 0.28 * sin(vUv.x * 18.85 + y * 0.21 - time * 0.5 + 2.0 * sin(y * 0.09 + time * 0.23 + vUv.x * 6.28));
        float pulse = 1.0 + 0.22 * sin(time * 1.0);
        // from inside the column (the apex, the bridges) it is thin haze, not a green screen
        float inside = mix(0.12, 1.0, smoothstep(9.0, 26.0, length(cameraPosition.xz)));
        gl_FragColor = vec4(uCol * face * h * wisp * pulse * inside * smoothstep(1.5, 9.0, d) * exp(-fogDensity * d), 1.0); }`,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      transparent: true,
      side: THREE.DoubleSide,
    }),
  );
  col.renderOrder = 3;
  root.add(col);
  whenArenaArrays("atomic", (a) => {
    const u = (pool.material as THREE.ShaderMaterial).uniforms;
    u.tAlb.value = a.alb;
    u.ready.value = 1;
  });
  return { root, update: (w: World) => void (time.value = w.time) };
}
