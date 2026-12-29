// The page's one AudioContext. index.html makes it (before this script has loaded, so the first press counts wherever it
// lands) and keeps it running; the ident plays on it, and the game's sound engine is built on it (src/app/sound.ts).

export interface PageAudio {
  readonly ctx: AudioContext | null;
  /** Presses that should have started it since it last ran (0 while it runs). */
  readonly tries: number;
  /** Resumes it unless it runs: harmless when the browser won't have it yet. */
  wake(): void;
}

const NONE: PageAudio = { ctx: null, tries: 0, wake: () => undefined };

export const pageAudio = (): PageAudio => (window as unknown as { fsfAudio?: PageAudio }).fsfAudio ?? NONE;

/** After this many presses without sound there is no output to start: asking for another is no help. */
const HOPELESS = 5;

/** Silent only for want of a key or a click. */
export function soundBlocked(a: PageAudio = pageAudio()): boolean {
  return !!a.ctx && a.ctx.state !== "running" && a.ctx.state !== "closed" && a.tries < HOPELESS;
}
