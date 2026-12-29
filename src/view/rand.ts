// The view's random numbers (effects, debris, camera shake): a stream of its own, started from the match's seed.
// Math.random is shared with three.js, which draws four numbers for every object, material and texture it makes, so
// what a wreck threw depended on how many things had been built before it.
let s = 1;

export function seedView(n: number): void {
  s = n | 0;
}

/** Where the stream is, for seedView() to go back to. */
export const viewSeed = (): number => s;

/** 0 <= r < 1 (mulberry32). */
export function rnd(): number {
  s = (s + 0x6d2b79f5) | 0;
  let r = Math.imul(s ^ (s >>> 15), 1 | s);
  r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
  return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
}
