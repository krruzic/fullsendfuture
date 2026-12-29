// Floor paint: per arena, a top-down RGBA map (premultiplied) the arena shader mixes into the ground floor's albedo
// (src/view/arenaView.ts): painted markings (worn through by noise and the texture's own joints and cracks) and dark
// stains (alpha with a dark colour: soaked in, not worn). Drawn once on a canvas from our fonts; lit, fogged and
// graded like the floor it sits in. Arenas register their painter here.
import * as THREE from "three";
import { dressing } from "./assets.ts";
import { envFonts } from "./env/kit.ts";
import { meleePaint } from "./meleePaint.ts";
import { sheet2d } from "./sheet2d.ts";

export interface FloorPaint {
  tex: THREE.Texture;
  /** World rect the map covers: x0, z0, width (x), depth (z). */
  rect: [number, number, number, number];
  /** The floor's mean linear albedo (how dark a texel must be to count as a joint / crack the paint wears off). */
  ref: number;
  /** Raised decks painted from the same map (up to 3): their tops' world rect and height, and where in the map (its
   * metres) the strip lies; `swap` = the strip is stored turned (world z along the map's x). */
  strips?: PaintStrip[];
  /** Markings for the shared container model (Prim mesh `mark` 1..n): a grid of cells in the map, each a long side
   * (12 x 2.6 m at k map metres per metre) and, endX along, the closed end (2.45 x 2.6 m). */
  boxes?: { x0: number; z0: number; k: number; cols: number; cellW: number; cellH: number; endX: number };
}
export type PaintStrip = { world: [number, number, number, number]; y: number; to: [number, number]; swap?: boolean };
/** What a painter draws with: a context scaled to metres (x right, z down = a plan view from above). `rect` is the
 * whole map (the ground floor first, then whatever strips / boxes the painter lays out below it). */
export type Painter = Pick<FloorPaint, "rect" | "ref" | "strips" | "boxes"> & {
  draw: (g: CanvasRenderingContext2D) => void;
};

const PAINT: Record<string, Painter> = { melee: meleePaint };

export function floorPaint(name: string): FloorPaint | null {
  const p = PAINT[name];
  if (!p || typeof document === "undefined") return null;
  const q = new URLSearchParams(location.search);
  const lite = q.has("envlite") || q.has("fxlite") || !!window.matchMedia?.("(pointer: coarse)").matches;
  const W = lite ? 2048 : 4096;
  const H = Math.round((W * p.rect[3]) / p.rect[2] / 16) * 16;
  const cv = document.createElement("canvas");
  cv.width = W;
  cv.height = H;
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.flipY = false;
  tex.premultiplyAlpha = true;
  tex.anisotropy = 16;
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  const paint = () => {
    const g = sheet2d(cv);
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, W, H);
    g.setTransform(W / p.rect[2], 0, 0, H / p.rect[3], (-p.rect[0] * W) / p.rect[2], (-p.rect[1] * H) / p.rect[3]);
    p.draw(g);
    tex.needsUpdate = true;
  };
  paint();
  // (lettering needs the fonts: painted again when they are in)
  void dressing(envFonts().then(paint));
  return { tex, rect: p.rect, ref: p.ref, strips: p.strips, boxes: p.boxes };
}
