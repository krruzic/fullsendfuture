// Where the lava lies (src/view/rulesView.ts): a map from above of the sheet's own height, a cell at a time. A cell is
// floor (lava), solid (a wall or a block taller than the lava) or nothing (outside the arena: no sheet there). The lava
// shader takes the edge of the sheet and the way to the nearest wall from it, the embers their places. Some fifty
// thousand rays down single grid cells: a slice a frame, done long before the first tide.
import * as THREE from "three";
import type { World } from "../../sim/world.ts";

const N = 144;
/** Cells a frame. */
const SLICE = 700;
/** How far down there may be a floor (m), and how far the walls' distance is told (m). */
const DEEP = 14,
  FAR = 8;
const UP = { x: 0, y: 1, z: 0 },
  DOWN = { x: 0, y: -1, z: 0 };

export class LavaMask {
  readonly tex: THREE.DataTexture;
  private px = new Uint8Array(N * N * 4);
  /** 0 nothing, 1 floor, 2 solid. */
  private kind = new Uint8Array(N * N);
  private at = 0;

  constructor(
    private world: World,
    readonly size: number,
    private y: number,
  ) {
    this.tex = new THREE.DataTexture(this.px, N, N, THREE.RGBAFormat);
    this.tex.magFilter = this.tex.minFilter = THREE.LinearFilter;
    this.tex.needsUpdate = true;
  }

  step(): void {
    if (this.at >= N * N) return;
    const W = this.world.arena.world,
      cell = this.size / N;
    for (const end = Math.min(N * N, this.at + SLICE); this.at < end; this.at++) {
      const o = {
        x: ((this.at % N) + 0.5) * cell - this.size / 2,
        y: this.y,
        z: (Math.floor(this.at / N) + 0.5) * cell - this.size / 2,
      };
      // (the first face overhead seen from behind: inside something)
      const any = W.raycast(o, UP, 60, true),
        front = any && W.raycast(o, UP, 60);
      if (any && (!front || any.t < front.t - 1e-3)) this.kind[this.at] = 2;
      else this.kind[this.at] = W.raycast(o, DOWN, DEEP) ? 1 : 0;
    }
    if (this.at >= N * N) this.finish();
  }

  private finish(): void {
    const cell = this.size / N,
      d = new Float32Array(N * N);
    for (let i = 0; i < d.length; i++) d[i] = this.kind[i] === 2 ? 0 : FAR;
    // two sweeps of a chamfer: near enough for a glow
    const via = (i: number, x: number, z: number, dx: number, dz: number) => {
      const a = x + dx,
        b = z + dz;
      if (a < 0 || b < 0 || a >= N || b >= N) return;
      const t = d[b * N + a] + cell * (dx && dz ? 1.414 : 1);
      if (t < d[i]) d[i] = t;
    };
    for (let z = 0; z < N; z++) for (let x = 0; x < N; x++) for (const [a, b] of BACK) via(z * N + x, x, z, a, b);
    for (let z = N - 1; z >= 0; z--)
      for (let x = N - 1; x >= 0; x--) for (const [a, b] of BACK) via(z * N + x, x, z, -a, -b);
    for (let i = 0; i < d.length; i++) {
      this.px[i * 4] = this.kind[i] ? 255 : 0;
      this.px[i * 4 + 1] = (255 * Math.min(FAR, d[i])) / FAR;
      this.px[i * 4 + 3] = 255;
    }
    this.tex.needsUpdate = true;
  }

  get done(): boolean {
    return this.at >= N * N;
  }

  /** Lava lies at (x, z) while it is up. */
  open(x: number, z: number): boolean {
    const i = Math.floor((x / this.size + 0.5) * N),
      j = Math.floor((z / this.size + 0.5) * N);
    return this.done && i >= 0 && j >= 0 && i < N && j < N && this.kind[j * N + i] === 1;
  }
}

const BACK = [
  [-1, 0],
  [0, -1],
  [-1, -1],
  [1, -1],
];
