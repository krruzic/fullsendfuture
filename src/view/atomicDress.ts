// Atomic's paint (inside the play space, flush on the floor and the yard wall; nothing collides or is baked): the
// hazard band where the shaft's steel apron meets the concrete, keep-clear hatching and arrows at the ramp feet and
// before the kickers, a numbered ring under each pylon pad, keep-clear rings round the cooling towers and the tank
// farms, trefoils by the ooze, lettered spawn bays at the bowl's foot, the bowl's ride lines, stencils and wear.
// One canvas atlas drawn with the game's own typeface (Big Shoulders Display), blended as dst x (1 + paint) so it
// sits in the baked light, worn through by noise.
import * as THREE from "three";
import { Paint, paintMesh } from "./paint.ts";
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
import { ATOMIC_CORE } from "../sim/arenas/atomicCore.ts";
import type { World } from "../sim/world.ts";
import { makeCoreWear } from "./coreWear.ts";
import { makeDeckWear } from "./deckWear.ts";
import { DAY_U } from "./day/relight.ts";
import { layerIndex, whenArenaArrays } from "./arenaTextures.ts";

const CELLS = 6;
const WORDS = ["PAD", "CORE", "KEEP CLEAR", "DANGER", "REACTOR 4", "COOLANT", "SECTOR", "PUMP", "SUMP"];
const PLATES = ["LEVEL", "HATCH", "MAX 40 T", "NO HOT WORK", "LOOP"];
/** What inspectors have brushed on by hand. */
const BRUSHED = ["OK 14/3/47 R.K.", "CRACK? SEE LOG", "STUDS 6-2-49", "RE-WELD 11/48"];
const SHAPES = ["arrow", "trefoil", "chev", "stain", "drip", "scuff"];
const GLYPHS = [...SHAPES, ..."1234", ..."ABCDEFGH", ...WORDS, ...PLATES, ...BRUSHED];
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
    if (name === "stain") {
      // a seeped puddle: one ragged pool, darkest where it stood last, with the line it dried back from round it
      let sd = 7;
      const rnd = () => (sd = (sd * 16807) % 2147483647) / 2147483647;
      const wob = [2, 3, 5, 9, 14].map((n) => [n, rnd() * 6.28, (rnd() * 0.6 + 0.4) / n]);
      const pool = (r: number) => {
        g.beginPath();
        for (let i = 0; i <= 120; i++) {
          const a = (i / 120) * Math.PI * 2;
          const q = r * (1 + 0.42 * wob.reduce((s, [n, p, k]) => s + k * Math.sin(a * n + p), 0));
          g.lineTo(Math.cos(a) * q, Math.sin(a) * q);
        }
        g.closePath();
      };
      for (const [r, k] of [
        [92, 0.3],
        [80, 0.25],
        [58, 0.35],
      ]) {
        pool(r);
        g.fillStyle = `rgba(255,255,255,${k})`;
        g.fill();
      }
      pool(92);
      g.lineWidth = 2.5;
      g.strokeStyle = "rgba(255,255,255,0.5)";
      g.stroke();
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
    } else if (name === "scuff") {
      // rubber: short smears along a wall where cars rub it
      let sd = 5;
      const rnd = () => (sd = (sd * 16807) % 2147483647) / 2147483647;
      for (let b = 0; b < 22; b++) {
        g.save();
        g.translate(-90 + rnd() * 180, -90 + rnd() * 180);
        g.rotate((rnd() - 0.5) * 0.25);
        g.scale(30 + rnd() * 50, 3 + rnd() * 7);
        const gr = g.createRadialGradient(0, 0, 0, 0, 0, 1);
        gr.addColorStop(0, `rgba(255,255,255,${0.35 + rnd() * 0.5})`);
        gr.addColorStop(0.5, "rgba(255,255,255,0.45)");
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
    } else if (BRUSHED.includes(name)) {
      // brushed on by hand: thin letters, none quite level or the size of the last, in two lines
      const cut = name.lastIndexOf(" ");
      [name.slice(0, cut), name.slice(cut + 1)].forEach((line, k) => {
        g.font = `500 100px ${font}`;
        const adv = 216 / line.length;
        [...line].forEach((ch, n) => {
          const j = Math.sin(n * 12.9 + k * 7.7 + i) * 0.5;
          g.save();
          g.translate(-108 + adv * (n + 0.5), (k ? 58 : -52) + j * 14 - n * 0.7);
          g.rotate(j * 0.16);
          g.scale(Math.min(1.1, adv / 40), 1 + j * 0.16);
          g.fillText(ch, 0, 4);
          g.restore();
        });
      });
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
  const q = new Paint(GLYPHS, CELLS);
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
    q.add([dx * r, Y, dz * r], [-dz * hw * s, 0, dx * hw * s], [dx * hr * s, 0, dz * hr * s], glyph, col, 1, wear);
  };
  /** A floor quad at (x, z) turned so its "up" points along heading h (degrees, the layout's). */
  const at = (x: number, z: number, h: number, hw: number, hl: number, glyph: string, col: THREE.Color, wear = 1) => {
    const [dx, dz] = dir(h);
    q.add([x, Y, z], [-dz * hw, 0, dx * hw], [dx * hl, 0, dz * hl], glyph, col, 1, wear);
  };
  const ring = (cx: number, cz: number, r: number, w: number, glyph: string, col: THREE.Color, n: number, gap = 0) => {
    if (glyph === "solid") glyph = "open";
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
      q.add(c, t, [dx * 0.85, 0, dz * 0.85], "hatch", bright, 1, 0.6);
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
  // tank farms (135 / 315): a bay line round the tanks, COOLANT and DANGER at the ooze (src/view/ooze.ts)
  for (const a of [135, 315]) {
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
    for (const [o, k] of [
      [0.15, 0.9],
      [-0.4, 0.6],
      [0.8, 0.45],
    ])
      q.rubber(
        [-1, -0.5, 0, 0.5, 1].flatMap((t) => loc(o + t * t * o, P.r + t * (P.hd + 14))),
        Y,
        k,
      );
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
      hw,
      hh,
      glyph,
      col,
      1,
      wear,
    );
  };
  /** A line round the bowl `w` wide at `up`, n dashes of `fill` of their pitch. */
  const lane = (up: number, w: number, n: number, fill: number, glyph: string, col: THREE.Color, wear = 1) => {
    if (glyph === "solid" && fill === 1) glyph = "open";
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
  // the reactor vessel (src/sim/arenas/atomicCore.ts): stencils, what inspectors brushed on, and the runs under what leaks.
  // It is a pale coat, about three times as bright as the floor
  {
    const C = ATOMIC_CORE;
    const pale = 1 / 0.36;
    const ink = lin("#1a1c1e", pale),
      red = lin("#8e2014", pale),
      amber = lin("#e8b41c", pale),
      chalk = lin("#f4f2e6", pale),
      rust = new THREE.Color(0.46, 0.27, 0.15),
      wet = new THREE.Color(0.36, 0.4, 0.36),
      lime = new THREE.Color(1.55, 1.6, 1.45);
    /** On the vessel at angle a, height y; half sizes; r: the radius of what it is on. */
    const side = (a: number, y: number, hw: number, hh: number, glyph: string, col: THREE.Color, wear = 1, r = 5.04) =>
      q.patch(
        (s, t) => {
          const w = a * RAD + ((s * 2 - 1) * hw) / r;
          return [Math.sin(w) * (r + 0.02), y + (t * 2 - 1) * hh, Math.cos(w) * (r + 0.02)];
        },
        Math.max(1, Math.ceil(Math.abs(hw) / 0.35)),
        1,
        Math.abs(hw),
        hh,
        glyph,
        col,
        1,
        wear,
      );
    const word = (a: number, y: number, h: number, w: string, col: THREE.Color, r = 5.04) =>
      side(a, y, (h / 2) * (w.length > 1 ? aspect(w) : 0.62), h / 2, w, col, 0.8, r);
    const level = (a: number, y: number, n: string, r = 5.04) => {
      word(a, y, 0.62, "LEVEL", ink, r);
      word(a + 14, y, 0.8, n, ink, r);
    };
    // (names where the bridges leave them in sight: between the four of them)
    // (and between the ribs)
    word(130, 3.2, 0.95, "REACTOR 4", ink);
    word(283, 3.2, 0.7, "REACTOR 4", ink);
    level(17, 0.2, "1", 5.0);
    level(198, 0.2, "1", 5.0);
    level(212, -2.7, "2");
    level(103, -2.7, "2");
    level(160, -10.6, "3", 5.3);
    level(330, -10.6, "3", 5.3);
    for (const a of [92, 272]) {
      side(a, 0.2, 0.62, 0.62, "solid", amber, 0.8, 5.0);
      side(a, 0.2, 0.5, 0.5, "trefoil", ink, 0.6, 5.02);
    }
    word(C.hatch.a - 21, 0.95, 0.34, "HATCH", red, 5.0);
    word(C.hatch.a - 21, 0.5, 0.42, "B", red, 5.0);
    word(130, 2.4, 0.3, "NO HOT WORK", red);
    word(283, 2.55, 0.28, "NO HOT WORK", red);
    for (const [a, l] of [
      [15.5, "A"],
      [195.5, "C"],
    ] as const) {
      word(a, 3.5, 0.4, "LOOP", ink);
      word(a + 7.8, 3.5, 0.5, l, ink);
    }
    [
      [148, 3.85, 0, 0.32],
      [237, -0.9, 1, 0.38],
      [90, 2.5, 2, 0.36],
      [324, -3.5, 3, 0.42],
      [272, 3.85, 2, 0.26],
      [188, -3.5, 1, 0.36],
      [62, 0.7, 0, 0.36],
    ].forEach(([a, y, k, h]) => side(a, y, h * 1.5, h, BRUSHED[k], k % 2 ? red : chalk, 0.5));
    // runs: [angle, where they start, how long, half width, what]
    const runs: [number, number, number, number, THREE.Color, number?][] = [
      [C.hatch.a, C.hatch.y - 1.2, 1.7, 0.7, rust],
      [C.hatch.a - 9, C.hatch.y - 0.7, 2.4, 0.22, wet],
      [C.handhole.a, C.handhole.y - 0.6, 2.2, 0.34, rust],
      [343, 2.4, 3.6, 0.4, wet],
      [162, 2.35, 2.9, 0.34, wet],
      [58, 5.5, 2.3, 0.5, rust],
      [147, 5.5, 3.4, 0.7, rust],
      [199, 5.5, 1.3, 0.8, rust],
      [262, 4.4, 2.6, 0.4, wet],
      [322, 5.5, 2.0, 0.6, rust],
      [96, 1.4, 3.4, 0.6, rust],
      [178, 1.4, 1.6, 0.9, rust],
      [272, 1.4, 4.2, 0.45, rust],
      [20, 1.4, 2.0, 0.5, lime],
      [212, -8.0, 7.5, 1.1, rust, 5.3],
      [140, -8.0, 9.5, 0.9, lime, 5.3],
      [60, -8.0, 5.0, 1.3, rust, 5.3],
      [310, -8.0, 8.0, 1.2, lime, 5.3],
      [262, -8.0, 10, 0.8, wet, 5.3],
    ];
    // (every other one the other way round)
    runs.forEach(([a, y, long, hw, col, r], i) => side(a, y - long / 2, i % 2 ? -hw : hw, long / 2, "drip", col, 0, r));
    for (const [a, y, r] of C.ports) side(a, y - 0.95, 0.3, 0.6, "drip", a % 4 ? rust : wet, 0, r);

    // the bridges' girders and the platform's edge: load plates, and rust run down from the joints in their kerbs; the
    // shaft's wall under the rim the same
    let sd = 977;
    const rnd = () => (sd = (sd * 16807) % 2147483647) / 2147483647;
    const flat = (
      c: V3,
      along: [number, number],
      hw: number,
      hh: number,
      glyph: string,
      col: THREE.Color,
      wear: number,
    ) => q.add(c, [along[0] * hw, 0, along[1] * hw], [0, hh, 0], glyph, col, 1, wear);
    const pale2 = lin("#d8d6c8", 1 / 0.2);
    for (const a of [0, 90, 180, 270])
      for (const s of [-1, 1]) {
        const [dx, dz] = dir(a);
        const on = (z: number, y: number): V3 => [dx * z + dz * s * 5.02, y, dz * z - dx * s * 5.02];
        // (left to right for whoever looks at that side)
        const way: [number, number] = [-dx * s, -dz * s];
        flat(on(a % 180 ? 24.5 : 17.5, 9.42), way, 0.3 * aspect("MAX 40 T"), 0.3, "MAX 40 T", pale2, 0.8);
        for (let k = 0; k < 7; k++) {
          const hh = 0.22 + rnd() * 0.36;
          flat(on(11.5 + rnd() * 19.5, 9.96 - hh), way, 0.25 + rnd() * 0.9, hh, "drip", rnd() < 0.7 ? rust : wet, 0);
        }
      }
    for (let i = 0; i < 8; i++) {
      const [dx, dz] = dir(i * 45);
      for (let k = 0; k < 5; k++) {
        const u = (rnd() - 0.5) * 16,
          hh = 0.5 + rnd() * 0.85,
          r = 21.97;
        flat(
          [dx * r + dz * u, -0.24 - hh, dz * r - dx * u],
          [-dz, dx],
          0.4 + rnd() * 1.3,
          hh,
          "drip",
          rnd() < 0.65 ? rust : lime,
          0,
        );
      }
      for (let k = 0; k < 3; k++) {
        const u = (rnd() - 0.5) * 15,
          hh = 1.2 + rnd() * 1.6,
          r = 21.8;
        flat(
          [dx * r + dz * u, -2.5 - hh, dz * r - dx * u],
          [-dz, dx],
          0.6 + rnd() * 1.6,
          hh,
          "drip",
          rnd() < 0.5 ? rust : wet,
          0,
        );
      }
    }
    // the platform's deck: where cars cross it and turn on it, what they have dripped
    for (const [line, k] of [
      [[-0.8, -30, -1.6, -12, -4.4, 0, -1.4, 13, -0.6, 30], 0.9],
      [[1.6, 30, 2.4, 14, 5, 2, 13, -1.6, 29, -1.2], 0.75],
      [[-30, 1.4, -13, 2.2, -4, 5, 1.8, 13, 2.2, 29], 0.6],
      [[-29, -2, -12, -2.4, 0, -5.2, 12, -2.6, 30, 0.8], 0.8],
    ] as [number[], number][])
      q.rubber(line, 10.03, k);
    for (const [x, z, h] of [
      [-6.2, 4.4, 1.5],
      [5.4, -5.8, 1.1],
      [1.2, 6.9, 0.8],
      [-3.8, -6.6, 1.3],
    ])
      q.add([x, 10.028, z], [h, 0, 0.2 * h], [-0.2 * h, 0, h * 0.8], "stain", new THREE.Color(0.42, 0.42, 0.42), 1, 0);
  }
  root.add(paintMesh(q, atlas, fogDensity));
  root.add(makeCoreWear(fogDensity), makeDeckWear(fogDensity));

  // the coolant at the bottom of the shaft: the arena's own coolant layer, two samples drifting across each other,
  // glowing up through the vapour (added over the baked pool: it reads from the rim 42 m above)
  // the lit lines: the kerb on the shaft's edge and the bowl's lip (drawn at their full level at any distance: they are
  // what a driver steers by)
  {
    const pos: number[] = [],
      col: number[] = [],
      day: number[] = [];
    const strip = (p: V3[], c: number[]) => {
      for (const k of [0, 1, 2, 0, 2, 3]) (pos.push(...p[k]), col.push(...c), day.push(1));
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
    // the reactor's inspection ports, brighter at the middle, and its bulkhead lamps (out by day)
    const C = ATOMIC_CORE;
    const on = (a: number, r: number, y: number, u: number, v: number): V3 => {
      const [dx, dz] = dir(a);
      return [dx * r + dz * u, y + v, dz * r - dx * u];
    };
    const lens = (p: V3[], c: number[][], by: number) =>
      p.forEach((v, i) => (pos.push(...v), col.push(...c[i].map((x) => x / GLOW.foot)), day.push(by)));
    const core = [0.1, 1, 0.28].map((x) => x * GLOW.port),
      rim = [0.01, 0.3, 0.08].map((x) => x * GLOW.port);
    for (const [a, y, r] of C.ports)
      for (let i = 0; i < 14; i++) {
        const [s, t] = [i, i + 1].map((k) => (k / 14) * Math.PI * 2);
        const at = (w: number) => on(a, r + 0.07, y, Math.cos(w) * 0.3, Math.sin(w) * 0.3);
        lens([on(a, r + 0.07, y, 0.06, 0.05), at(s), at(t)], [core, rim, rim], GLOW.portDay);
      }
    const warm = [1, 0.62, 0.26].map((x) => x * GLOW.spark * 2.6);
    for (const [a, y] of C.lamps) {
      const c = [0, 1, 2, 3].map((k) => on(a, 5.28, y - 0.03, k === 1 || k === 2 ? 0.2 : -0.2, k > 1 ? 0.06 : -0.06));
      lens([c[0], c[1], c[2], c[0], c[2], c[3]], Array(6).fill(warm), 0);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("aCol", new THREE.Float32BufferAttribute(col, 3));
    g.setAttribute("aDay", new THREE.Float32BufferAttribute(day, 1));
    const lines = new THREE.Mesh(
      g,
      new THREE.ShaderMaterial({
        uniforms: { fogDensity: { value: fogDensity }, k: { value: GLOW.foot }, dyLamp: DAY_U.dyLamp },
        vertexShader: `attribute vec3 aCol; attribute float aDay; uniform vec4 dyLamp; varying vec3 vC; varying float vD;
        void main(){ vC = aCol * mix(aDay, 1.0, dyLamp.x); vec4 mv = modelViewMatrix * vec4(position, 1.0); vD = -mv.z; gl_Position = projectionMatrix * mv; }`,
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
        uCol: { value: lin("#48f0c4", (lite ? 0.26 : 0.14) * 1.4 * GLOW.cone) },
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
