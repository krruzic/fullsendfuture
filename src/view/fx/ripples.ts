// Waves on a pool of thick liquid: a small height field on the processor, stepped only where there is liquid and only while
// something moves in it, handed to the pool's shader as a texture (height, its slope along x and z, froth). Two thousand
// cells or so a pool: a few hundredths of a millisecond.
import * as THREE from "three";

const STEP = 1 / 60;
/** How fast a wave runs (m/s), how soon it dies (1/s), how soon froth does. */
const SPEED = 3.3,
  DAMP = 1.25,
  FROTH = 0.62;

export class Ripples {
  readonly tex: THREE.DataTexture;
  private cells: Int32Array;
  /** Per cell: its four neighbours; at the edge itself, so a wave comes back off the bank. */
  private near: Int32Array;
  private h: Float32Array;
  private v: Float32Array;
  private froth: Float32Array;
  private px: Uint16Array;
  private dx: number;
  private owed = 0;
  private awake = false;

  /** `size` m square on the pool's middle, n x n cells; `wet`: whether there is liquid at (x, z). */
  constructor(
    readonly size: number,
    readonly n: number,
    wet: (x: number, z: number) => boolean,
  ) {
    this.dx = size / n;
    const on = new Uint8Array(n * n),
      cells: number[] = [];
    for (let j = 1; j < n - 1; j++)
      for (let i = 1; i < n - 1; i++)
        if (wet((i + 0.5) * this.dx - size / 2, (j + 0.5) * this.dx - size / 2)) {
          on[j * n + i] = 1;
          cells.push(j * n + i);
        }
    this.cells = Int32Array.from(cells);
    this.near = Int32Array.from(cells.flatMap((c) => [c - 1, c + 1, c - n, c + n].map((k) => (on[k] ? k : c))));
    this.h = new Float32Array(n * n);
    this.v = new Float32Array(n * n);
    this.froth = new Float32Array(n * n);
    this.px = new Uint16Array(n * n * 4);
    this.tex = new THREE.DataTexture(this.px, n, n, THREE.RGBAFormat, THREE.HalfFloatType);
    this.tex.minFilter = this.tex.magFilter = THREE.LinearFilter;
    this.tex.needsUpdate = true;
  }

  /** Presses the surface at (x, z), `r` m wide, down at `push` m/s; what goes down there comes up round it. */
  press(x: number, z: number, r: number, push: number, froth: number): void {
    const { n, dx } = this;
    const reach = r * 2.2,
      ci = (x + this.size / 2) / dx - 0.5,
      cj = (z + this.size / 2) / dx - 0.5,
      k = reach / dx;
    this.awake = true;
    for (let j = Math.max(1, Math.ceil(cj - k)); j <= Math.min(n - 2, Math.floor(cj + k)); j++)
      for (let i = Math.max(1, Math.ceil(ci - k)); i <= Math.min(n - 2, Math.floor(ci + k)); i++) {
        const q = (((i - ci) ** 2 + (j - cj) ** 2) * dx * dx) / (r * r);
        const g = Math.exp(-q),
          c = j * n + i;
        this.v[c] -= push * (1 - q) * g;
        this.froth[c] = Math.max(this.froth[c], froth * g);
      }
  }

  update(dt: number): void {
    if (!this.awake || dt <= 0) return;
    this.owed = Math.min(this.owed + dt, STEP * 4);
    let most = 0,
      ran = false;
    const { h, v, froth, cells, near } = this;
    const k = (SPEED / this.dx) ** 2 * STEP,
      hold = Math.exp(-DAMP * STEP),
      fade = Math.exp(-FROTH * STEP);
    for (; this.owed >= STEP; this.owed -= STEP) {
      ran = true;
      most = 0;
      for (let m = 0; m < cells.length; m++) {
        const c = cells[m],
          o = m * 4;
        const lap = h[near[o]] + h[near[o + 1]] + h[near[o + 2]] + h[near[o + 3]] - 4 * h[c];
        const vs = v[near[o]] + v[near[o + 1]] + v[near[o + 2]] + v[near[o + 3]] - 4 * v[c];
        // (thick: neighbours drag each other along; and it finds its level again)
        v[c] = (v[c] + k * lap + 0.045 * vs - 1.6 * h[c] * STEP) * hold;
      }
      for (let m = 0; m < cells.length; m++) {
        const c = cells[m];
        h[c] = Math.max(-0.3, Math.min(0.32, h[c] + v[c] * STEP));
        froth[c] *= fade;
        most = Math.max(most, Math.abs(h[c]), Math.abs(v[c]) * 0.2, froth[c] * 0.05);
      }
    }
    if (!ran) return;
    if (most < 0.0012) {
      this.awake = false;
      h.fill(0);
      v.fill(0);
      froth.fill(0);
      this.px.fill(0);
    } else {
      const half = THREE.DataUtils.toHalfFloat,
        s = 1 / (2 * this.dx),
        px = this.px;
      for (let m = 0; m < cells.length; m++) {
        const c = cells[m],
          o = m * 4,
          p = c * 4;
        px[p] = half(h[c]);
        px[p + 1] = half((h[near[o + 1]] - h[near[o]]) * s);
        px[p + 2] = half((h[near[o + 3]] - h[near[o + 2]]) * s);
        px[p + 3] = half(froth[c]);
      }
    }
    this.tex.needsUpdate = true;
  }
}
