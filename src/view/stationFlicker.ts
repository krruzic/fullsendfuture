// The Station's bad tubes (docs/handoff/station.md "The platforms in the dark"): what each of the four sets of them gives at a
// moment, 0..1. Their light on the arena is baked, a channel a set (public/light/station.f.png), and goes on and off with these
// numbers; so do the tubes themselves, their halos and the light on the cars. Out of the battle's clock alone: the same on every
// machine, and nothing in the sim. Mood, not a strobe: a state lasts a third of a second at the least, so no set ever makes
// three flashes in a second (test/station.ts), and each change takes a few frames.
export const SETS = 4;

/** What a set does when it acts up: [level, seconds] one after the other. */
type Turn = [number, number][];
const TURNS: { rest: number; every: number; turns: Turn[] }[] = [
  // a tired tube that drops out and strikes again
  { rest: 0.9, every: 7.3, turns: [[[0.08, 0.4], [0.8, 0.5], [0.05, 0.45]], [[0.35, 0.6]], [[0.05, 1.9], [0.45, 0.4]]] }, // prettier-ignore
  // old sodium: sinks, comes back up slowly
  { rest: 0.8, every: 11.9, turns: [[[0.45, 1.2], [0.2, 1.6], [0.5, 1.4]], [[0.55, 1.8]], [[0.04, 3.4], [0.3, 1.5]]] }, // prettier-ignore
  // a cold one, out half the time
  { rest: 0.75, every: 9.7, turns: [[[0, 2.8], [0.6, 0.5], [0.05, 0.7]], [[0, 3.6]], [[0.2, 0.5], [0.75, 0.6], [0, 1.7]]] }, // prettier-ignore
  // all but dead: it tries now and then
  { rest: 0.03, every: 8.3, turns: [[[0.5, 0.45], [0.05, 0.6], [0.85, 1.6]], [[0.35, 0.5]], [[0.9, 2.6], [0.4, 0.6]]] }, // prettier-ignore
];
const SOFT = 0.07;

const hash = (n: number): number => {
  let h = Math.imul(n ^ 0x9e3779b9, 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 2 ** 32;
};
const ease = (x: number): number => {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
};

export function flickerAt(set: number, time: number): number {
  const S = TURNS[set],
    k = Math.floor(time / S.every),
    h = hash(k * 8 + set);
  const turn = S.turns[Math.floor(h * S.turns.length)];
  // (it begins somewhere in the first third of its stretch of time, and is over before the next)
  let t = time - (k + 0.08 + 0.26 * hash(k * 8 + set + 4)) * S.every,
    from = S.rest,
    v = S.rest;
  for (const [to, secs] of [...turn, [S.rest, 1e9] as [number, number]]) {
    if (t < 0) break;
    v = from + (to - from) * ease(t / (set === 1 ? 0.5 : SOFT));
    from = to;
    t -= secs;
  }
  // (never quite steady)
  return v * (0.965 + 0.035 * Math.sin(time * 5.1 + set * 2) * Math.sin(time * 1.7 + set));
}

/** The four now: the arena's shader, the fittings and lightAt() read the same numbers. */
export const FLICK = new Float32Array(SETS).fill(1);
export function flicker(time: number): void {
  for (let i = 0; i < SETS; i++) FLICK[i] = flickerAt(i, time);
}
