// The eleven-point maple leaf of the Hauler's CANADIANA skin, for its wings (the body's sheet has its own from the same
// points: tools/specials2.py): white on black, upright, edge to edge.
import * as THREE from "three";

/** Half of the outline from the stem's foot to the tip, step by step (y down); the other half is its mirror. */
const HALF = [
  [-90, 2030],
  [45, -863],
  [-111, -98],
  [-859, 151],
  [116, -320],
  [-20, -73],
  [-941, -762],
  [212, -99],
  [34, -79],
  [-186, -572],
  [542, 115],
  [73, -38],
  [105, -247],
  [423, 454],
  [111, -57],
  [-204, -1052],
  [327, 189],
  [91, -27],
  [332, -652],
];

let tex: THREE.CanvasTexture | null = null;
export function leafTexture(): THREE.Texture {
  if (tex) return tex;
  const S = 256;
  const c = document.createElement("canvas");
  c.width = c.height = S;
  const g = c.getContext("2d")!;
  g.fillStyle = "#000";
  g.fillRect(0, 0, S, S);
  let x = 0,
    y = 0;
  const pts = HALF.map(([dx, dy]) => [(x += dx), (y += dy)]);
  const top = y,
    k = (S * 0.94) / (2030 - top);
  g.fillStyle = "#fff";
  g.beginPath();
  for (const [px, py] of [
    ...pts,
    ...pts
      .slice(0, -1)
      .reverse()
      .map(([a, b]) => [-a, b]),
  ])
    g.lineTo(S / 2 + px * k, S * 0.03 + (py - top) * k);
  g.fill();
  tex = new THREE.CanvasTexture(c);
  tex.anisotropy = 4;
  return tex;
}
