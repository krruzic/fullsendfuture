// Where the way into a battle is, said by whoever does the work (the arena's worker, the uploads, the shader compiler)
// to whoever shows it (the loading card's bar, src/ui/loadBar.ts). Nobody listening: nothing happens. The steps are those
// the loading waits for, one after the other; what runs beside them (downloads, the results' stage) counts when it is
// what is waited for.

/** In order. `shape`: the arena's geometry in its worker, the cars' models. `build`: the scene. `files`: what is still
 * on its way. `finish`: what came in later. `upload`, `compile`: textures, shaders. `draw`: everything drawn once.
 * `mirror`: the reflections. `arm`, `fight`: the try-out. `stage`: the results' picture. `start`: the first frame. */
export const STEPS = [
  "shape",
  "build",
  "files",
  "finish",
  "upload",
  "compile",
  "draw",
  "mirror",
  "arm",
  "fight",
  "stage",
  "start",
] as const;
export type Step = (typeof STEPS)[number];

export interface StepListener {
  /** `step` is on; `tick`: how many of its stations are behind it; `part`: or how much of it is (0..1). */
  at(step: Step, tick?: number, part?: number): void;
}
let ear: StepListener | null = null;

export function listen(l: StepListener | null): void {
  ear = l;
}
export const listening = (): boolean => !!ear;

/** A step begins, or has come to its next station (they take the same turns every time an arena loads). */
export function step(s: Step, tick = 0): void {
  ear?.at(s, tick);
}

/** `done` of `all` alike pieces of a step. */
export function pieces(s: Step, done: number, all: number): void {
  if (all > 0) ear?.at(s, 0, done / all);
}
