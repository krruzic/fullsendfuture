// Which of the moment's lights can reach where: a top-down grid over the arena, a bit per light in each cell, written
// on the CPU once a frame and read with one texelFetch by the arena shader (arenaView.ts), which then works out only
// those lights. Nearly every pixel is out of reach of all sixteen (headlights, pickup glows, explosions), and working
// out that each gives nothing was a quarter of the shader. A cell's bits may say too much, never too little: every
// light here ends at a hard range, so the sums are the same to the bit.
// The same for the cars' shadows (src/view/gfx/shadows.ts), in the bits above: which cells a car's shadow from a lamp or
// from the key can fall in. A shadow's column runs on to the arena's floor, and over nearly all of the arena there is none.
import * as THREE from "three";

const N = 64;
/** Slack (m) for the rounding between the shader's position and the cell. */
const PAD = 0.1;
/** Where the shadows' bits begin: the lamps' (two a car), then a bit a car for the keys'. */
export const LAMP_BIT = 16,
  KEY_BIT = 24;

const inv = new THREE.Matrix4(),
  a = new THREE.Vector3(),
  d = new THREE.Vector3(),
  px = new Array<number>(8).fill(0),
  pz = new Array<number>(8).fill(0);

export class LightGrid {
  readonly tex: THREE.DataTexture;
  /** x0, z0, cells per metre along x and z: the cell of p is floor((p.xz - xy) * zw). */
  readonly map = new THREE.Vector4();
  // (signed: a number with the top bit set is no small integer to the engine, and each would be boxed)
  private cells = new Int32Array(N * N);
  private shades = new Int32Array(N * N);
  /** What the texture has, and the same bits as the cells hold them. */
  private sent = new Uint32Array(N * N);
  private last = new Int32Array(this.sent.buffer);
  /** The arena's lowest point, and a length that crosses all of it. */
  private floor: number;
  private long: number;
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
    this.floor = box.min.y - 0.5;
    this.long = 2 * box.min.distanceTo(box.max);
    this.tex = new THREE.DataTexture(this.sent, N, N, THREE.RedIntegerFormat, THREE.UnsignedIntType);
    this.tex.internalFormat = "R32UI";
    this.tex.unpackAlignment = 4;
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
        const d2 = dx * dx + dz * dz;
        if (d2 > R * R) continue;
        const d = Math.sqrt(d2);
        if (f && d > 2 * r && up < need) {
          // the best cosine any height over this cell can have: along the axis on the plan, straight up or down off it
          const a = Math.max(0, (dx * f.x + dz * f.z + flat * r) / (d - r));
          if (a * a + up < need) continue;
        }
        cells[j * N + i] |= b;
      }
    }
  }

  beginShades(): void {
    this.shades.fill(0);
  }

  /** What lies behind a car in the light of a map: `T` turns world into the map's clip space, (x, y) +- (w, h) is the car's
   * window there; from `r` before `p` (the car) on down to the floor. */
  shade(bit: number, T: THREE.Matrix4, x: number, y: number, w: number, h: number, p: THREE.Vector3, r: number): void {
    const { map, cx, cz, shades, floor, long } = this;
    inv.copy(T).invert();
    for (let i = 0; i < 4; i++) {
      const u = x + (i & 1 ? w : -w),
        v = y + (i & 2 ? h : -h);
      a.set(u, v, -1).applyMatrix4(inv);
      d.set(u, v, 1).applyMatrix4(inv).sub(a).normalize();
      // (that far along the window's edge: before the car there is nothing of it in the way)
      a.addScaledVector(d, Math.max(0, (p.x - a.x) * d.x + (p.y - a.y) * d.y + (p.z - a.z) * d.z - r));
      const t = d.y < -1e-3 ? Math.min(long, Math.max(0, (a.y - floor) / -d.y)) : long;
      px[i] = a.x;
      pz[i] = a.z;
      px[i + 4] = a.x + d.x * t;
      pz[i + 4] = a.z + d.z * t;
    }
    // the plan of all that, a row of cells at a time: as wide as the widest of the lines between any two corners
    const b = 1 << bit,
      z0 = Math.min(...pz) - PAD,
      z1 = Math.max(...pz) + PAD;
    const j0 = Math.max(0, Math.floor((z0 - map.y) / cz)),
      j1 = Math.min(N - 1, Math.floor((z1 - map.y) / cz));
    for (let j = j0; j <= j1; j++) {
      const lo = map.y + j * cz - PAD,
        hi = lo + cz + 2 * PAD;
      let l = Infinity,
        m = -Infinity;
      for (let e = 0; e < 7; e++)
        for (let f = e + 1; f < 8; f++) {
          let ax = px[e],
            az = pz[e],
            bx = px[f],
            bz = pz[f];
          if (az > bz) [ax, az, bx, bz] = [bx, bz, ax, az];
          if (bz < lo || az > hi) continue;
          const k = bz - az > 1e-6 ? (bx - ax) / (bz - az) : 0;
          const s = az < lo ? ax + (lo - az) * k : ax,
            t = bz > hi ? ax + (hi - az) * k : bx;
          l = Math.min(l, s, t);
          m = Math.max(m, s, t);
        }
      if (l > m) continue;
      const i0 = Math.max(0, Math.floor((l - PAD - map.x) / cx)),
        i1 = Math.min(N - 1, Math.floor((m + PAD - map.x) / cx));
      for (let i = i0; i <= i1; i++) shades[j * N + i] |= b;
    }
  }

  /** The frame's cells to the GPU, when any changed. */
  end(): void {
    const { cells, shades, last } = this;
    let diff = 0;
    for (let i = 0; i < N * N; i++) {
      const v = cells[i] | shades[i];
      diff |= v ^ last[i];
      last[i] = v;
    }
    if (diff) this.tex.needsUpdate = true;
  }
}
