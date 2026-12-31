// Downtown's shop fronts as built things (drawn only: nothing here collides or is baked). The shop walls' fronts are
// pictures from the shop atlas (data/shops.json; arenaView.ts facade()); this hangs on each bay what its shop would
// have bolted to the wall:
//   signs    box signs (a lit box proud of the fascia), neon (tubes standing off a tray on stand-offs) and channel
//            letters (lit letters off a painted panel): the atlas's own lettering lifted off the wall in layers, so
//            it has depth and slides against the fascia as you pass; their light washes the wall and the awning
//   awnings  per shop, in its colours: a steel frame (wall rail, arms, front bar), canvas sagging between the ribs,
//            closed cheeks, a scalloped valance with the stripes running through it; shops without one get a flat
//            steel canopy on tie rods with downlights
//   screen   the billboard tower's LED wall: our sponsors' ads (the ad atlas) cycling with a wipe, a slogan ticker
//            under them, LED pixels and a slow refresh band; the same lamp grid seen from behind is its steel back
// Everything fades out in a dither within ~2.5 m of the camera (the chase camera passes under the awnings).
import * as THREE from "three";
import { GLOW, glsl } from "./glow.ts";
import { dressing } from "./assets.ts";
import shopsJson from "../../data/shops.json" with { type: "json" };
import adsJson from "../../data/ads.json" with { type: "json" };
import bsUrl from "../../assets/fonts/BigShouldersDisplay.woff2?url";
import type { Arena } from "../sim/arena.ts";
import { Mat } from "../sim/arena.ts";
import { arenaGeo } from "./arenaPrep.ts";
export { shopBays, type ShopBay } from "./shopBays.ts";
import { SHOPS } from "./arenaTextures.ts";
import { HASH_GLSL as N2_GLSL } from "./env/kit.ts";
import { ENV_GLSL, envL, envUniforms } from "./env/envTex.ts";
import { adsAtlas } from "./billboards.ts";
import { STREET_LAMPS } from "../sim/arenas/downtownShops.ts";
import { h21 } from "./shopPick.ts";
import { downtownWindows } from "./downtownWindows.ts";
import { Interiors, interiorsOn, PANES, roomOf } from "./interiors.ts";

type V3 = [number, number, number];
type Shop = {
  name: string;
  sub: string;
  sign: string[];
  style: string;
  font: [string, number | null];
  awning: (string | null)[] | null;
};
/** The shops' sign fonts (assets/fonts), for the blade signs' lettering. */
const FONT_URL: Record<string, string> = {
  "Fredoka-Variable.ttf": new URL("../../assets/fonts/web/Fredoka-Variable.woff2", import.meta.url).href,
  "Saira-Variable.ttf": new URL("../../assets/fonts/web/Saira-Variable.woff2", import.meta.url).href,
  "BigShouldersDisplay.woff2": new URL("../../assets/fonts/BigShouldersDisplay.woff2", import.meta.url).href,
  "Archivo.woff2": new URL("../../assets/fonts/Archivo.woff2", import.meta.url).href,
  "BarlowSemiCondensed-Bold.ttf": new URL("../../assets/fonts/web/BarlowSemiCondensed-Bold.woff2", import.meta.url)
    .href,
  "BarlowSemiCondensed-ExtraBoldItalic.ttf": new URL(
    "../../assets/fonts/web/BarlowSemiCondensed-ExtraBoldItalic.woff2",
    import.meta.url,
  ).href,
};
/** Shops that hang a blade sign off their pier (the rest make do with the fascia). */
const hasBlade = (shop: number) => shop % 2 === 0 || shop === 5 || shop === 13;
/** Where something else stands off the pier: the street lamps, the towers' banners (boardSpots.ts). */
const taken = (x: number, y: number, z: number) =>
  (Math.abs(Math.abs(x) - 43) < 0.1 && STREET_LAMPS.some(([lz, ly]) => Math.abs(lz - z) < 0.6 && ly === y)) ||
  (y === 16 && Math.abs(z - 85) < 0.1 && Math.abs(Math.abs(x) - 56.5) < 0.6);
const BLADE = { w: 0.78, h: 2.0, y: 5.2, out: 0.28, cw: 128, ch: 384 };

/** The blades' atlas: a cell a shop (the atlas grid), its name stacked down the blade in its own font and colours. */
function bladeAtlas(): THREE.CanvasTexture {
  const cv = document.createElement("canvas");
  cv.width = BLADE.cw * GRID;
  cv.height = BLADE.ch * GRID;
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  tex.flipY = false;
  const paint = () => {
    const g = cv.getContext("2d")!;
    SHOPLIST.forEach((s, i) => {
      const ox = (i % GRID) * BLADE.cw,
        oy = Math.floor(i / GRID) * BLADE.ch;
      g.save();
      g.beginPath();
      g.rect(ox, oy, BLADE.cw, BLADE.ch);
      g.clip();
      g.translate(ox, oy);
      const [panel, letters, glow] = s.sign;
      g.fillStyle = panel;
      g.fillRect(0, 0, BLADE.cw, BLADE.ch);
      g.strokeStyle = glow;
      g.lineWidth = 5;
      g.strokeRect(7, 7, BLADE.cw - 14, BLADE.ch - 14);
      // the first word (two short ones fit), a letter a line
      const words = s.name.split(" ");
      const word = words[0].length <= 3 && words[1] ? words[0] + words[1] : words[0];
      const step = (BLADE.ch - 44) / word.length;
      const px = Math.min(BLADE.cw * 0.74, step * 1.02);
      g.font = `${s.font[1] ?? 700} ${px}px "Blade${i}", "Arial Narrow", sans-serif`;
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.shadowColor = glow;
      g.shadowBlur = s.style === "box" ? 0 : 10;
      g.fillStyle = letters;
      [...word].forEach((c, k) => g.fillText(c, BLADE.cw / 2, 22 + step * (k + 0.52)));
      g.restore();
    });
    tex.needsUpdate = true;
  };
  paint();
  void dressing(
    Promise.all(
      SHOPLIST.map((s, i) =>
        new FontFace(`Blade${i}`, `url(${FONT_URL[s.font[0]]})`, { weight: "100 900" })
          .load()
          .then((f) => document.fonts.add(f))
          .catch(() => undefined),
      ),
    ).then(paint),
  );
  return tex;
}
/** The small squares some shops have over their windows. */
const grille = (on: number, w: number, h: number) =>
  on ? { bars: [Math.max(1, Math.round(w / 0.24)), Math.max(1, Math.round(h / 0.2))] as [number, number] } : {};
const SHOPLIST = shopsJson.shops as unknown as Shop[];
const NSHOP = SHOPLIST.length;
const GRID = Math.ceil(Math.sqrt(NSHOP));
const CELL_H = shopsJson.cell.h;
/** The fronts' bands (tools/shopfronts.py): awning rail, sign fascia. */
const RAIL = 3.35,
  FASCIA0 = 3.62,
  FASCIA1 = 4.58;

const lin = (hex: string): V3 => {
  const c = new THREE.Color(hex).convertSRGBToLinear();
  return [c.r, c.g, c.b];
};
const mul = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mix = (a: V3, b: V3, t: number): V3 => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];

/** Flat-shaded triangles with a colour a vertex (already lit), and textured / glowing ones. */
class Mesh3 {
  pos: number[] = [];
  col: number[] = [];
  uv: number[] = [];
  k: number[] = [];
  quad(a: V3, b: V3, c: V3, d: V3, ca: V3, cb = ca, cc = cb, cd = ca): void {
    this.pos.push(...a, ...b, ...c, ...a, ...c, ...d);
    this.col.push(...ca, ...cb, ...cc, ...ca, ...cc, ...cd);
  }
  tri(a: V3, b: V3, c: V3, ca: V3, cb = ca, cc = ca): void {
    this.pos.push(...a, ...b, ...c);
    this.col.push(...ca, ...cb, ...cc);
  }
  /** A textured quad: uv rect (u0, v0 top .. u1, v1 bottom) for a b (bottom) c d (top); k = mode, gain, + panel rgb in col. */
  tquad(a: V3, b: V3, c: V3, d: V3, r: [number, number, number, number], mode: number, gain: number, panel: V3): void {
    this.pos.push(...a, ...b, ...c, ...a, ...c, ...d);
    const [u0, v0, u1, v1] = r;
    this.uv.push(u0, v1, u1, v1, u1, v0, u0, v1, u1, v0, u0, v0);
    for (let i = 0; i < 6; i++) {
      this.col.push(...panel);
      this.k.push(mode, gain);
    }
  }
  /** A glow quad: uv -1..1 across it. */
  gquad(a: V3, b: V3, c: V3, d: V3, col: V3): void {
    this.pos.push(...a, ...b, ...c, ...a, ...c, ...d);
    this.uv.push(-1, -1, 1, -1, 1, 1, -1, -1, 1, 1, -1, 1);
    for (let i = 0; i < 6; i++) this.col.push(...col);
  }
  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute("aCol", new THREE.Float32BufferAttribute(this.col, 3));
    if (this.uv.length) g.setAttribute("uv", new THREE.Float32BufferAttribute(this.uv, 2));
    if (this.k.length) g.setAttribute("aK", new THREE.Float32BufferAttribute(this.k, 2));
    g.computeBoundingSphere();
    return g;
  }
}

/** The designed look's sky in the windows. */
const ROOM_SKY: V3 = [0.3, 0.28, 0.4];
const FOG = /* glsl */ `
uniform vec3 fogCol; uniform float fogDensity;
vec3 fogged(vec3 c, float d) { return mix(c, fogCol, 1.0 - exp(-fogDensity * max(d - 8.0, 0.0))); }
// dithered out close to the camera: the chase camera goes under awnings and past sign boxes
void nearFade(float d) { if (d < 2.6 && fract(dot(gl_FragCoord.xy, vec2(0.7548777, 0.5698403))) > (d - 0.9) / 1.7) discard; }`;
const VERT = /* glsl */ `
attribute vec3 aCol; attribute vec2 aK;
varying vec3 vCol; varying vec2 vUv; varying vec2 vK; varying float vD; varying vec3 vP;
void main() { vCol = aCol; vUv = uv; vK = aK; vP = position; vec4 mv = modelViewMatrix * vec4(position, 1.0); vD = length(mv.xyz);
  gl_Position = projectionMatrix * mv; }`;

export interface Fronts {
  root: THREE.Group;
  update(t: number): void;
}

export function makeDowntownFronts(arena: Arena, fog: THREE.Color, fogDensity: number, lite = false): Fronts {
  const root = new THREE.Group();
  const fogU = { fogCol: { value: fog.clone().convertSRGBToLinear() }, fogDensity: { value: fogDensity } };
  const solid = new Mesh3(),
    signs = new Mesh3(),
    blades = new Mesh3(),
    glow = new Mesh3();
  const rooms = interiorsOn() ? new Interiors("downtown") : null;
  // the street's light on things that are not baked: the dusk from above, the lamps and windows from below
  const SKY: V3 = [0.42, 0.4, 0.56],
    WARM: V3 = [0.95, 0.72, 0.46];
  const steel = lin("#2e3036"),
    steelLit = lin("#70747c");
  for (const b of arenaGeo(arena.def).bays) {
    const s = SHOPLIST[b.shop];
    const P = (x: number, y: number, out: number): V3 => [
      b.o[0] + b.a[0] * x + b.n[0] * out,
      b.o[1] + y,
      b.o[2] + b.a[2] * x + b.n[2] * out,
    ];
    if (rooms) {
      // the shop itself, from pier to pier, its ceiling behind the fascia
      const room = {
        o: P(0.3, 0.05, 0),
        a: b.a,
        n: b.n,
        w: b.w - 0.6,
        h: 4.5,
        d: 5,
        ...roomOf("downtown", b.shop),
        flip: h21(b.o[0] + b.o[1], b.o[2]) < 0.5,
        lit: 1,
      };
      for (const [px0, py0, px1, py1, bars] of PANES[b.shop])
        rooms.pane(room, px0 * b.w - 0.3, py0 * CELL_H - 0.05, px1 * b.w - 0.3, py1 * CELL_H - 0.05, 0.015, grille(bars, (px1 - px0) * b.w, (py1 - py0) * CELL_H)); // prettier-ignore
    }
    const panel = lin(s.sign[0]),
      glowC = lin(s.sign[2]);
    // the sign's cell of the atlas (v down)
    const ox = b.shop % GRID,
      oy = Math.floor(b.shop / GRID);
    const x0 = 0.18,
      x1 = b.w - 0.18;
    // (the atlas cell is the nominal bay wide: the wall's bay maps the whole cell)
    const U = (x: number) => (ox + x / b.w) / GRID,
      Vv = (y: number) => (oy + 1 - y / CELL_H) / GRID;
    const rect: [number, number, number, number] = [U(x0), Vv(FASCIA1), U(x1), Vv(FASCIA0)];
    const box = (d0: number, d1: number, top: V3, side: V3, under: V3) => {
      solid.quad(P(x0, FASCIA1, d0), P(x1, FASCIA1, d0), P(x1, FASCIA1, d1), P(x0, FASCIA1, d1), top);
      solid.quad(P(x0, FASCIA0, d1), P(x1, FASCIA0, d1), P(x1, FASCIA0, d0), P(x0, FASCIA0, d0), under);
      solid.quad(P(x0, FASCIA0, d0), P(x0, FASCIA0, d1), P(x0, FASCIA1, d1), P(x0, FASCIA1, d0), side);
      solid.quad(P(x1, FASCIA0, d1), P(x1, FASCIA0, d0), P(x1, FASCIA1, d0), P(x1, FASCIA1, d1), side);
    };
    const face = (d: number, mode: number, gain: number) =>
      signs.tquad(P(x0, FASCIA0, d), P(x1, FASCIA0, d), P(x1, FASCIA1, d), P(x0, FASCIA1, d), rect, mode, gain, panel);
    const rim = mix(steel, mul(glowC, 0.5), 0.5);
    if (s.style === "box") {
      // a lit box: translucent face, sheet-metal returns catching its own spill
      box(0, 0.3, mul(steelLit, 0.5), rim, mul(glowC, 0.55));
      face(0.3, 0, 1.5);
    } else if (s.style === "neon") {
      // a shallow tray; the tubes stand off it on glass posts (two layers: the tube and its reflection in the tray)
      box(0, 0.07, mul(steelLit, 0.35), mul(steel, 0.8), mul(steel, 0.6));
      face(0.07, 0, 0.55);
      face(0.13, 1, 2.6);
    } else {
      // channel letters: cans 12 cm deep off a painted panel (their returns as a darker layer behind the faces)
      box(0, 0.05, mul(steelLit, 0.35), mul(steel, 0.8), mul(steel, 0.6));
      face(0.05, 0, 0.75);
      if (!lite) face(0.11, 2, 0.5);
      face(0.17, 2, 2.0);
    }
    // the sign's light on the wall round it and down the transom
    const g = mul(glowC, s.style === "box" ? 0.2 : 0.26);
    glow.gquad(
      P(-0.3, RAIL - 1.0, 0.02),
      P(b.w + 0.3, RAIL - 1.0, 0.02),
      P(b.w + 0.3, 5.9, 0.02),
      P(-0.3, 5.9, 0.02),
      g,
    );

    if (!lite && hasBlade(b.shop) && !taken(b.o[0] + b.a[0] * b.w, b.o[1], b.o[2] + b.a[2] * b.w)) {
      // a blade sign off the pier at the bay's right, over the cornice: a lit box on two brackets, read as you drive
      // along the street
      const x = b.w - 0.02,
        y0 = BLADE.y,
        y1 = BLADE.y + BLADE.h,
        o0 = BLADE.out,
        o1 = BLADE.out + BLADE.w,
        t = 0.09;
      const r: [number, number, number, number] = [ox / GRID, oy / GRID, (ox + 1) / GRID, (oy + 1) / GRID];
      // (each face reads left to right from its own side)
      blades.tquad(P(x - t, y0, o0), P(x - t, y0, o1), P(x - t, y1, o1), P(x - t, y1, o0), r, 0, 1.25, panel);
      blades.tquad(P(x + t, y0, o1), P(x + t, y0, o0), P(x + t, y1, o0), P(x + t, y1, o1), r, 0, 1.25, panel);
      const edge = mix(steel, mul(glowC, 0.6), 0.4);
      solid.quad(P(x - t, y0, o1), P(x + t, y0, o1), P(x + t, y1, o1), P(x - t, y1, o1), edge);
      solid.quad(P(x - t, y0, o0), P(x + t, y0, o0), P(x + t, y1, o0), P(x - t, y1, o0), edge);
      solid.quad(P(x - t, y1, o0), P(x + t, y1, o0), P(x + t, y1, o1), P(x - t, y1, o1), mul(steelLit, 0.5));
      solid.quad(P(x - t, y0, o0), P(x + t, y0, o0), P(x + t, y0, o1), P(x - t, y0, o1), mul(glowC, 0.5));
      for (const yy of [y0 + 0.25, y1 - 0.25])
        solid.quad(
          P(x - 0.02, yy - 0.03, 0),
          P(x - 0.02, yy - 0.03, o0),
          P(x - 0.02, yy + 0.03, o0),
          P(x - 0.02, yy + 0.03, 0),
          steel,
        );
      const gb = mul(glowC, 0.16);
      glow.gquad(
        P(x - 1.5, y0 - 0.7, 0.32),
        P(x + 1.5, y0 - 0.7, 0.32),
        P(x + 1.5, y1 + 0.7, 0.32),
        P(x - 1.5, y1 + 0.7, 0.32),
        gb,
      );
    }
    const aw = s.awning;
    if (aw) {
      // ---- a canvas awning: rail on the wall under the fascia, arms out to a front bar, canvas over them
      // (the darkest canvases still read as cloth, not as holes)
      const cloth = (h: string): V3 => add(mul(lin(h), 0.92), [0.028, 0.028, 0.03]);
      const cA = cloth(aw[0]!),
        cB = aw[1] ? cloth(aw[1]) : null;
      const ax0 = 0.42,
        ax1 = b.w - 0.42,
        yW = RAIL + 0.12,
        out = 1.28,
        yF = 3.02,
        drop = 0.26;
      const nStripe = Math.max(4, Math.round((ax1 - ax0) / 0.44));
      const sub = lite ? 1 : 4;
      const cols = nStripe * sub;
      // ribs every ~3 stripes: the canvas sags between them
      const ribEvery = 3;
      const sag = (i: number) => {
        const t = (i / sub / ribEvery) % 1;
        return -0.045 * Math.sin(Math.PI * t) ** 1.5;
      };
      const above = add(mul(SKY, 0.75), mul(glowC, 0.3)),
        front = add(mul(SKY, 0.6), mul(WARM, 0.25)),
        below = add(mul(WARM, 0.5), mul(SKY, 0.1));
      for (let i = 0; i < cols; i++) {
        const st = Math.floor(i / sub);
        const alb = cB && st % 2 ? cB : cA;
        const xa = ax0 + ((ax1 - ax0) * i) / cols,
          xb = ax0 + ((ax1 - ax0) * (i + 1)) / cols;
        const sa = sag(i),
          sb = sag(i + 1);
        // the slope in two pieces (it bellies mid-way), brighter toward the sign above it
        const top = [0, 0.5, 1].map((t) => ({
          a: P(xa, yW + (yF - yW) * t + sa * Math.sin(Math.PI * Math.min(1, t * 1.15)), 0.04 + (out - 0.04) * t),
          b: P(xb, yW + (yF - yW) * t + sb * Math.sin(Math.PI * Math.min(1, t * 1.15)), 0.04 + (out - 0.04) * t),
          l: mix(add(above, mul(glowC, 0.5)), above, t),
        }));
        for (let k = 0; k < 2; k++) {
          const ca = [alb[0] * top[k].l[0], alb[1] * top[k].l[1], alb[2] * top[k].l[2]] as V3,
            cb = [alb[0] * top[k + 1].l[0], alb[1] * top[k + 1].l[1], alb[2] * top[k + 1].l[2]] as V3;
          solid.quad(top[k].a, top[k].b, top[k + 1].b, top[k + 1].a, ca, ca, cb, cb);
        }
        // the valance: scalloped along its foot, a stripe a scallop
        const sc = (j: number) => drop - 0.075 * Math.abs(Math.cos((Math.PI * (j % sub)) / sub)) ** (sub > 1 ? 0.6 : 0);
        const va = [alb[0] * front[0], alb[1] * front[1], alb[2] * front[2]] as V3,
          vb = mul(va, 0.78);
        const da = lite ? drop : i % sub === 0 ? drop - 0.075 : sc(i),
          db = lite ? drop : (i + 1) % sub === 0 ? drop - 0.075 : sc(i + 1);
        solid.quad(P(xa, yF - da, out), P(xb, yF - db, out), top[2].b, top[2].a, vb, vb, va, va);
        void below;
      }
      // the cheeks (closed ends) and the frame under the canvas
      for (const [x, sgn] of [
        [ax0, -1],
        [ax1, 1],
      ]) {
        const c = mul([cA[0] * front[0], cA[1] * front[1], cA[2] * front[2]], 0.8);
        solid.tri(P(x, yW, 0.04), P(x, yF - drop + 0.06, 0.04), P(x, yF - drop + 0.06, out), c);
        solid.tri(P(x, yW, 0.04), P(x, yF, out), P(x, yF - drop + 0.06, out), c);
        void sgn;
      }
      const bar = (p: V3, q: V3, r: number, c: V3) => {
        // a square tube between two points on the bay's axes (x along / y / out)
        const d: V3 = [q[0] - p[0], q[1] - p[1], q[2] - p[2]];
        const along = Math.abs(d[0]) > Math.abs(d[2]) ? Math.abs(d[0]) : Math.abs(d[2]);
        void along;
        const up: V3 = [0, r, 0];
        const isAlong = Math.abs(d[0] * b.a[0] + d[2] * b.a[2]) > Math.abs(d[0] * b.n[0] + d[2] * b.n[2]);
        const sd: V3 = isAlong ? [b.n[0] * r, 0, b.n[2] * r] : [b.a[0] * r, 0, b.a[2] * r];
        const c0 = (pt: V3, s1: number, s2: number): V3 => [
          pt[0] + sd[0] * s1,
          pt[1] + up[1] * s2 + sd[1] * s1,
          pt[2] + sd[2] * s1,
        ];
        solid.quad(c0(p, -1, -1), c0(q, -1, -1), c0(q, 1, -1), c0(p, 1, -1), mul(c, 1.3));
        solid.quad(c0(p, -1, 1), c0(q, -1, 1), c0(q, 1, 1), c0(p, 1, 1), mul(c, 0.7));
        solid.quad(c0(p, -1, -1), c0(q, -1, -1), c0(q, -1, 1), c0(p, -1, 1), c);
        solid.quad(c0(p, 1, -1), c0(q, 1, -1), c0(q, 1, 1), c0(p, 1, 1), c);
      };
      const fr = mul(steelLit, 0.55);
      bar(P(ax0, yF - 0.03, out - 0.03), P(ax1, yF - 0.03, out - 0.03), 0.022, fr);
      bar(P(ax0, yW - 0.02, 0.06), P(ax1, yW - 0.02, 0.06), 0.025, fr);
      if (!lite) {
        const nArm = Math.max(2, Math.round(nStripe / ribEvery) + 1);
        for (let k = 0; k < nArm; k++) {
          const x = ax0 + 0.02 + ((ax1 - ax0 - 0.04) * k) / (nArm - 1);
          bar(P(x, yW - 0.03, 0.06), P(x, yF - 0.03, out - 0.03), 0.018, fr);
          if (k === 0 || k === nArm - 1) bar(P(x, yF - drop + 0.04, 0.05), P(x, yF - 0.05, out - 0.03), 0.016, fr);
        }
      }
    } else {
      // ---- no awning: a flat steel canopy hung on tie rods from the piers, downlights in its soffit
      const cx0 = 0.3,
        cx1 = b.w - 0.3,
        y0 = RAIL + 0.02,
        y1 = RAIL + 0.14,
        out = 1.1;
      const topC = mul(steelLit, 0.55),
        edge = mul(steelLit, 0.8),
        under = add(mul(steel, 1.2), mul(glowC, 0.12));
      solid.quad(P(cx0, y1, 0.02), P(cx1, y1, 0.02), P(cx1, y1, out), P(cx0, y1, out), topC);
      solid.quad(P(cx0, y0, out), P(cx1, y0, out), P(cx1, y0, 0.02), P(cx0, y0, 0.02), under);
      solid.quad(P(cx0, y0, out), P(cx1, y0, out), P(cx1, y1, out), P(cx0, y1, out), edge);
      solid.quad(P(cx0, y0, 0.02), P(cx0, y0, out), P(cx0, y1, out), P(cx0, y1, 0.02), edge);
      solid.quad(P(cx1, y0, out), P(cx1, y0, 0.02), P(cx1, y1, 0.02), P(cx1, y1, out), edge);
      for (const x of [cx0 + 0.08, cx1 - 0.08]) {
        // the rod, as a thin ribbon seen from both sides
        const r = 0.018;
        solid.quad(
          P(x - r, y1, out - 0.12),
          P(x + r, y1, out - 0.12),
          P(x + r, 4.95, 0.03),
          P(x - r, 4.95, 0.03),
          edge,
        );
      }
      const nL = lite ? 0 : 4;
      for (let k = 0; k < nL; k++) {
        const x = cx0 + ((cx1 - cx0) * (k + 0.5)) / nL;
        const lc = mul(add(glowC, [1, 1, 1]), 2.2);
        solid.quad(
          P(x - 0.09, y0 - 0.005, 0.45),
          P(x + 0.09, y0 - 0.005, 0.45),
          P(x + 0.09, y0 - 0.005, 0.63),
          P(x - 0.09, y0 - 0.005, 0.63),
          lc,
        );
      }
    }
  }

  const solidMesh = new THREE.Mesh(
    solid.geometry(),
    new THREE.ShaderMaterial({
      uniforms: { ...fogU, ...envUniforms() },
      side: THREE.DoubleSide,
      vertexShader: VERT.replace("vUv = uv;", "vUv = vec2(0.0);").replace("vK = aK;", "vK = vec2(0.0);"),
      fragmentShader: /* glsl */ `${FOG}
        ${N2_GLSL}
        ${ENV_GLSL}
        varying vec3 vCol; varying float vD; varying vec3 vP;
        void main() {
          nearFade(vD);
          // cloth on what leans (awnings), worn painted steel on the frames and boxes
          vec3 fn = abs(cross(dFdx(vP), dFdy(vP)));
          vec2 q = fn.y > max(fn.x, fn.z) ? vP.xz : fn.x > fn.z ? vP.zy : vP.xy;
          vec3 grain = envTex(${envL("steel")}.0, q);
          // seen from underneath (canvas, canopy soffits): the shop's light comes up through / onto it
          vec3 n = normalize(cross(dFdx(vP), dFdy(vP)));
          if (dot(n, cameraPosition - vP) < 0.0) n = -n;
          vec3 c = max(vCol.r, max(vCol.g, vCol.b)) < 1.5 ? vCol * mix(vec3(1.0), grain, 0.75) : vCol;
          if (n.y < -0.12 && max(c.r, max(c.g, c.b)) < 1.5) c = c * vec3(1.9, 1.6, 1.3) + vec3(0.035, 0.028, 0.02);
          gl_FragColor = vec4(fogged(c, vD), 1.0);
        }`,
    }),
  );
  solidMesh.matrixAutoUpdate = false;
  root.add(solidMesh);
  const signMesh = new THREE.Mesh(
    signs.geometry(),
    new THREE.ShaderMaterial({
      uniforms: { ...fogU, map: SHOPS.tex, on: SHOPS.on },
      transparent: true,
      depthWrite: false,
      vertexShader: VERT,
      fragmentShader: /* glsl */ `${FOG}
        uniform sampler2D map; uniform float on;
        varying vec3 vCol; varying vec2 vUv; varying vec2 vK; varying float vD;
        void main() {
          nearFade(vD);
          vec3 t = on > 0.5 ? texture2D(map, vUv).rgb : vCol;
          float a = 1.0;
          if (vK.x > 0.5) {
            // the letters alone: what stands out from the panel (brighter: tubes; another colour: channel faces)
            vec3 d = t - vCol;
            float diff = vK.x < 1.5 ? max(max(d.r, d.g), d.b) : length(d);
            a = smoothstep(0.1, 0.32, diff);
            if (a < 0.02) discard;
          }
          gl_FragColor = vec4(fogged(t * vK.y, vD), a);
        }`,
    }),
  );
  signMesh.matrixAutoUpdate = false;
  signMesh.renderOrder = 1;
  root.add(signMesh);
  if (blades.pos.length && typeof document !== "undefined") {
    const bladeMesh = new THREE.Mesh(
      blades.geometry(),
      new THREE.ShaderMaterial({
        uniforms: { ...fogU, map: { value: bladeAtlas() } },
        vertexShader: VERT,
        fragmentShader: /* glsl */ `${FOG}
          uniform sampler2D map;
          varying vec2 vUv; varying vec2 vK; varying float vD;
          void main() { nearFade(vD); gl_FragColor = vec4(fogged(texture2D(map, vUv).rgb * vK.y, vD), 1.0); }`,
      }),
    );
    bladeMesh.matrixAutoUpdate = false;
    root.add(bladeMesh);
  }
  const glowMesh = new THREE.Mesh(
    glow.geometry(),
    new THREE.ShaderMaterial({
      uniforms: fogU,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: VERT.replace("vK = aK;", "vK = vec2(0.0);"),
      fragmentShader: /* glsl */ `${FOG}
        varying vec3 vCol; varying vec2 vUv; varying float vD;
        void main() {
          // brightest along the sign, falling off above and below it and toward the bay's ends
          float fy = exp(-pow(vUv.y - 0.12, 2.0) * 7.0), fx = 1.0 - pow(abs(vUv.x), 4.0);
          float f = fy * fx * exp(-fogDensity * vD);
          gl_FragColor = vec4(vCol * f * ${glsl(GLOW.halo)}, 1.0);
        }`,
    }),
  );
  glowMesh.matrixAutoUpdate = false;
  glowMesh.renderOrder = 2;
  root.add(glowMesh);

  if (rooms && !rooms.empty)
    root.add(rooms.mesh({ fog: FOG, fogU, sky: ROOM_SKY, gain: [1.3, 3], gloss: 0.1, reveal: 0.07 }));
  // (and the street wall's, over the terraces)
  if (rooms)
    root.add(downtownWindows().mesh({ fog: FOG, fogU, sky: ROOM_SKY, gain: [0.5, 2.6], gloss: 0.16, reveal: 0.035 }));

  const screen = makeScreen(fogU);
  root.add(screen.mesh);
  return { root, update: screen.update };
}

// ------------------------------------------------------------------------------------------------ the LED wall

/** Brands on the tower's screen (brands.md), their slogans for the ticker. */
const SCREEN_ADS: [string, string][] = [
  ["ZAPRA", "DRINK THE LIGHTNING"],
  ["HYPERGRIP", "STICK TO THE FUTURE"],
  ["NOVA COLA", "TASTE THE SUPERNOVA"],
  ["PULSE", "FILL UP. LIGHT UP."],
  ["KRONODYNE", "ENGINEERED BEYOND TIME"],
  ["TURBOLUX", "SPEED IN STYLE"],
];
/** The screen as built (src/sim/arenas/battle.ts billboardTower(10, 16, 6) at 0, 16, 122): 16 x 6 m, facing south. */
const SCREEN = { x: 0, y0: 26, z: 122, w: 16, h: 6 };

function makeScreen(fogU: { fogCol: { value: THREE.Color }; fogDensity: { value: number } }): {
  mesh: THREE.Mesh;
  update(t: number): void;
} {
  const { x, y0, z, w, h } = SCREEN;
  const zf = z - 0.03;
  const pos = [
    x + w / 2,
    y0,
    zf,
    x - w / 2,
    y0,
    zf,
    x - w / 2,
    y0 + h,
    zf,
    x + w / 2,
    y0,
    zf,
    x - w / 2,
    y0 + h,
    zf,
    x + w / 2,
    y0 + h,
    zf,
  ];
  const uv = [0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1];
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  const brands = adsJson.brands as unknown as Record<string, { wide: number[] }>;
  const rects = SCREEN_ADS.map(([n]) => new THREE.Vector4(...(brands[n]?.wide ?? [0, 0, 0.1875, 0.046875])));
  // the ticker: the slogans in a row on a canvas strip (Big Shoulders Display), scrolled along the screen's foot
  const tick = typeof document !== "undefined" ? document.createElement("canvas") : null;
  let tickTex: THREE.Texture | null = null;
  if (tick) {
    tick.width = 4096;
    tick.height = 64;
    const paint = (font: string) => {
      const c = tick.getContext("2d")!;
      c.fillStyle = "#000";
      c.fillRect(0, 0, tick.width, tick.height);
      c.font = `800 50px ${font}`;
      c.textBaseline = "middle";
      const cell = tick.width / SCREEN_ADS.length;
      SCREEN_ADS.forEach(([name, slogan], i) => {
        c.fillStyle = "#ffd23a";
        c.fillText(name, i * cell + 12, 35);
        const nw = c.measureText(name).width;
        c.fillStyle = "#f4f4f4";
        c.fillText("  " + slogan + "  \u25C6", i * cell + 12 + nw, 35, cell - nw - 30);
      });
    };
    paint("sans-serif");
    tickTex = new THREE.CanvasTexture(tick);
    tickTex.wrapS = THREE.RepeatWrapping;
    tickTex.colorSpace = THREE.SRGBColorSpace;
    tickTex.anisotropy = 4;
    void dressing(
      new FontFace("DowntownBS", `url(${bsUrl})`, { weight: "100 900" })
        .load()
        .then((f) => {
          document.fonts.add(f);
          paint("DowntownBS");
          tickTex!.needsUpdate = true;
        })
        .catch(() => undefined),
    );
  }
  const u = {
    ...fogU,
    map: { value: null as THREE.Texture | null },
    ready: { value: 0 },
    tick: { value: tickTex },
    time: { value: 0 },
    rects: { value: rects },
  };
  // (the arena's billboards load the ad atlas; wait for them)
  let tries = 0;
  const wait = () => {
    const p = adsAtlas();
    if (p)
      void p.then((t) => {
        u.map.value = t;
        u.ready.value = 1;
      });
    else if (tries++ < 100 && typeof setTimeout !== "undefined") setTimeout(wait, 200);
  };
  wait();
  const mesh = new THREE.Mesh(
    g,
    new THREE.ShaderMaterial({
      uniforms: u,
      vertexShader: /* glsl */ `varying vec2 vUv; varying float vD;
        void main() { vUv = uv; vec4 mv = modelViewMatrix * vec4(position, 1.0); vD = length(mv.xyz); gl_Position = projectionMatrix * mv; }`,
      fragmentShader: /* glsl */ `
        #define N ${SCREEN_ADS.length}
        uniform vec3 fogCol; uniform float fogDensity;
        uniform sampler2D map; uniform sampler2D tick; uniform float ready; uniform float time; uniform vec4 rects[N];
        varying vec2 vUv; varying float vD;
        vec3 ad(int i, vec2 p) {
          vec4 r = rects[i];
          return texture2D(map, vec2(mix(r.x, r.z, p.x), mix(r.w, r.y, p.y))).rgb;
        }
        void main() {
          // LED modules: 5 cm pitch (320 x 120 lamps); the picture is sampled per lamp
          vec2 px = vec2(320.0, 120.0);
          vec2 cell = (floor(vUv * px) + 0.5) / px;
          float fw = fwidth(vUv.y * px.y);
          vec2 q = fract(vUv * px) - 0.5;
          float dot_ = mix(smoothstep(0.5, 0.3, length(q)) * 1.5, 1.0, smoothstep(0.25, 0.9, fw));
          const float HOLD = 5.0;
          float tt = time / HOLD;
          int i0 = int(mod(floor(tt), float(N)));
          int i1 = int(mod(floor(tt) + 1.0, float(N)));
          float ph = fract(tt);
          vec3 c;
          float bandY = 0.2; // the ticker's share of the height
          if (cell.y > bandY) {
            // the ad (4:1) fills the screen above the ticker; the next one wipes in from the right behind a bright edge
            vec2 p = vec2(cell.x, (cell.y - bandY) / (1.0 - bandY));
            float wipe = smoothstep(0.86, 1.0, ph);
            float edge = 1.0 - wipe * 1.08 + 0.04 * sin(p.y * 40.0 + time * 9.0) * step(0.001, wipe);
            vec3 a = vec3(0.0), b = vec3(0.0);
            for (int k = 0; k < N; k++) { if (k == i0) a = ad(k, p); if (k == i1) b = ad(k, p); }
            c = p.x > edge ? b : a;
            c += vec3(1.0, 0.9, 0.7) * smoothstep(0.03, 0.0, abs(p.x - edge)) * step(0.001, wipe) * 1.5;
            // a slow zoom shimmer: a soft highlight band travelling across the held ad
            c *= 1.0 + 0.25 * smoothstep(0.12, 0.0, abs(p.x + p.y * 0.3 - fract(tt * 0.5 + 0.2) * 1.8 + 0.3));
          } else {
            vec2 p = vec2(cell.x, cell.y / bandY);
            float s = fract(p.x * 0.3334 + time * 0.035);
            c = texture2D(tick, vec2(s, p.y)).rgb * 1.3;
            c += vec3(0.02, 0.025, 0.05);
            c = mix(c, vec3(0.9, 0.65, 0.1), step(0.93, p.y));
          }
          if (ready < 0.5) c = vec3(0.05, 0.06, 0.1);
          // the refresh band a camera would see, faint; module seams
          c *= 0.92 + 0.08 * sin(vUv.y * 9.0 - time * 2.3);
          vec2 seam = abs(fract(vUv * vec2(8.0, 3.0)) - 0.5);
          c *= 1.0 - 0.25 * smoothstep(0.492, 0.5, max(seam.x, seam.y)) * (1.0 - smoothstep(0.2, 0.6, fw));
          c = c * dot_ * 1.7 + c * 0.12;
          gl_FragColor = vec4(mix(c, fogCol, 1.0 - exp(-fogDensity * max(vD - 8.0, 0.0))), 1.0);
        }`,
    }),
  );
  mesh.matrixAutoUpdate = false;
  return { mesh, update: (t) => (u.time.value = t) };
}
