// Which of the moment's lights can reach where: a top-down grid over the arena, a bit per light in each cell, written
// on the CPU once a frame and read with one texelFetch by the arena shader (arenaView.ts), which then works out only
// those lights. Nearly every pixel is out of reach of all sixteen (headlights, pickup glows, explosions), and working
// out that each gives nothing was a quarter of the shader. A cell's bits may say too much, never too little: every
// light here ends at a hard range, so the sums are the same to the bit.
import * as THREE from "three";

const N = 64;
/** Slack (m) for the rounding between the shader's position and the cell. */
const PAD = 0.1;

export class LightGrid {
  readonly tex: THREE.DataTexture;
  /** x0, z0, cells per metre along x and z: the cell of p is floor((p.xz - xy) * zw). */
  readonly map = new THREE.Vector4();
  private cells = new Uint16Array(N * N);
  private last = new Uint16Array(N * N);
  private cx: number;
  private cz: number;
  /** Half a cell's diagonal. */
  private r: number;

  constructor(box: THREE.Box3) {
    const x0 = box.min.x - 0.5,
      z0 = box.min.z - 0.5;
    this.cx = (box.max.x + 0.5 - x0) / N;
    this.cz = (box.max.z + 0.5 - z0) / N;
    this.r = Math.hypot(this.cx, this.cz) / 2 + PAD;
    this.map.set(x0, z0, 1 / this.cx, 1 / this.cz);
    this.tex = new THREE.DataTexture(this.last, N, N, THREE.RedIntegerFormat, THREE.UnsignedShortType);
    this.tex.internalFormat = "R16UI";
    this.tex.unpackAlignment = 2;
    this.tex.needsUpdate = true;
  }

  begin(): void {
    this.cells.fill(0);
  }

  /** A light at (x, z) that gives nothing past `range`; with `f` only inside a cone round it (unit) of this cosine. */
  add(bit: number, x: number, z: number, range: number, f?: THREE.Vector3, cos = 0): void {
    const { cx, cz, r, map, cells } = this;
    const R = range + r;
    const i0 = Math.max(0, Math.floor((x - R - map.x) / cx)),
      i1 = Math.min(N - 1, Math.floor((x + R - map.x) / cx)),
      j0 = Math.max(0, Math.floor((z - R - map.y) / cz)),
      j1 = Math.min(N - 1, Math.floor((z + R - map.y) / cz));
    const b = 1 << bit;
    const flat = f ? Math.hypot(f.x, f.z) : 0,
      up = f ? f.y * f.y : 0,
      need = cos * cos;
    for (let j = j0; j <= j1; j++) {
      const dz = map.y + (j + 0.5) * cz - z;
      for (let i = i0; i <= i1; i++) {
        const dx = map.x + (i + 0.5) * cx - x;
        const d = Math.hypot(dx, dz);
        if (d > R) continue;
        if (f && d > 2 * r && up < need) {
          // the best cosine any height over this cell can have: along the axis on the plan, straight up or down off it
          const a = Math.max(0, (dx * f.x + dz * f.z + flat * r) / (d - r));
          if (a * a + up < need) continue;
        }
        cells[j * N + i] |= b;
      }
    }
  }

  /** The frame's cells to the GPU, when any changed. */
  end(): void {
    const { cells, last } = this;
    let same = true;
    for (let i = 0; i < cells.length; i++)
      if (cells[i] !== last[i]) {
        same = false;
        break;
      }
    if (same) return;
    last.set(cells);
    this.tex.needsUpdate = true;
  }
}
