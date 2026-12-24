// A tileable value-noise texture (256 x 256 RGBA, made once): R / G / B are fBm at 4 / 12 / 40 cells per tile, A a
// cellular-ish blotch field. The arena shader samples it in world space to vary colour, roughness and grime and to
// pick between texture samples (no visible repeats); decals use it to roughen their edges.
import * as THREE from "three";

let tex: THREE.DataTexture | null = null;

export function noiseTexture(): THREE.DataTexture {
  if (tex) return tex;
  const N = 256;
  const data = new Uint8Array(N * N * 4);
  let s = 1234567;
  const rnd = () => (s = (Math.imul(s, 1103515245) + 12345) >>> 0) / 4294967296;
  const lattice = (cells: number) => Float32Array.from({ length: cells * cells }, rnd);
  const value = (g: Float32Array, cells: number, x: number, y: number) => {
    const fx = (x / N) * cells,
      fy = (y / N) * cells;
    const x0 = Math.floor(fx),
      y0 = Math.floor(fy);
    const tx = fx - x0,
      ty = fy - y0;
    const sx = tx * tx * (3 - 2 * tx),
      sy = ty * ty * (3 - 2 * ty);
    const at = (i: number, j: number) => g[(((j % cells) + cells) % cells) * cells + (((i % cells) + cells) % cells)];
    const a = at(x0, y0) + (at(x0 + 1, y0) - at(x0, y0)) * sx;
    const b = at(x0, y0 + 1) + (at(x0 + 1, y0 + 1) - at(x0, y0 + 1)) * sx;
    return a + (b - a) * sy;
  };
  const fbm = (base: number) => {
    const oct = [base, base * 2, base * 4].map((c) => ({ c, g: lattice(c) }));
    return (x: number, y: number) =>
      value(oct[0].g, oct[0].c, x, y) * 0.57 +
      value(oct[1].g, oct[1].c, x, y) * 0.29 +
      value(oct[2].g, oct[2].c, x, y) * 0.14;
  };
  const f0 = fbm(4),
    f1 = fbm(12),
    f2 = fbm(40);
  // blotches: distance to the nearest of a few jittered points (tiling), shaped
  const pts: [number, number][] = Array.from({ length: 28 }, () => [rnd() * N, rnd() * N]);
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      let d = 1e9;
      for (const [px, py] of pts) {
        const dx = Math.min(Math.abs(x - px), N - Math.abs(x - px)),
          dy = Math.min(Math.abs(y - py), N - Math.abs(y - py));
        d = Math.min(d, Math.hypot(dx, dy));
      }
      const i = (y * N + x) * 4;
      const c = (v: number) => Math.max(0, Math.min(255, Math.round(v * 255)));
      // stretch each fBm to use the full range
      data[i] = c((f0(x, y) - 0.2) / 0.6);
      data[i + 1] = c((f1(x, y) - 0.2) / 0.6);
      data[i + 2] = c((f2(x, y) - 0.2) / 0.6);
      data[i + 3] = c(1 - Math.min(1, d / 34));
    }
  tex = new THREE.DataTexture(data, N, N, THREE.RGBAFormat);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}
