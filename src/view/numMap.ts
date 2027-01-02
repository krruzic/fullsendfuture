// A table from whole numbers (0 .. 2^53) to small ones, for loops over every corner and edge of an arena: three times as quick as
// a Map there, and nothing for the collector. Grows by itself.
export class NumMap {
  size = 0;
  private keys: Float64Array;
  private vals: Int32Array;
  private mask: number;

  constructor(room = 1024) {
    let n = 16;
    while (n < room * 1.7) n *= 2;
    this.keys = new Float64Array(n).fill(-1);
    this.vals = new Int32Array(n);
    this.mask = n - 1;
  }
  private slot(k: number): number {
    const hi = Math.floor(k / 4294967296),
      lo = k - hi * 4294967296;
    let h = Math.imul(lo | 0, 0x9e3779b1) ^ Math.imul(hi | 0, 0x85ebca6b);
    h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
    let i = (h ^ (h >>> 13)) & this.mask;
    while (this.keys[i] !== k && this.keys[i] !== -1) i = (i + 1) & this.mask;
    return i;
  }
  /** What k stands for; unknown: `v` from now on, and -1 comes back. */
  take(k: number, v: number): number {
    const i = this.slot(k);
    if (this.keys[i] === k) return this.vals[i];
    this.keys[i] = k;
    this.vals[i] = v;
    if (++this.size * 1.6 > this.mask) this.grow();
    return -1;
  }
  /** The number of k: the next one free if it has none. */
  id(k: number): number {
    const n = this.size,
      v = this.take(k, n);
    return v < 0 ? n : v;
  }
  private grow(): void {
    const { keys, vals } = this,
      n = keys.length * 2;
    this.keys = new Float64Array(n).fill(-1);
    this.vals = new Int32Array(n);
    this.mask = n - 1;
    for (let i = 0; i < keys.length; i++)
      if (keys[i] !== -1) {
        const s = this.slot(keys[i]);
        this.keys[s] = keys[i];
        this.vals[s] = vals[i];
      }
  }
}
