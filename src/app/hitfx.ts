// The ways a big blow can be shown, by what happened (docs/handoff/feel2.md: what other games do, what these look like,
// why PICK is what it is). `?hitfx=a..e` shows one of the others, `?hitfx` alone the pick; with either, F8 goes through them.
// None stops the picture: a held frame is what a dropped one looks like.

/** A heavy hit taken, a kill made, being wrecked. */
export type Blow = "hit" | "kill" | "wreck";

/** Slow motion (s): from the blow on at full speed, down to `depth` of it, there, and back up. */
export interface Slow {
  lead: number;
  in: number;
  hold: number;
  out: number;
  depth: number;
  /** The blast and the wreck alone (the driver's own car and camera stay live), or the whole view. */
  what: "blast" | "view";
}

export interface Treat {
  /** Blur from the blow outwards, 0..1. */
  blur: number;
  /** The view opens (degrees), and is shoved (m). */
  punch: number;
  shove: number;
  /** Two drawn frames: white cars and streaks on black, then the reverse. */
  frames?: boolean;
  slow?: Slow;
  /** The camera goes out wide round the wreck. */
  wide?: boolean;
}

const slow = (what: Slow["what"], lead: number, hold: number, out: number, depth: number): Slow => ({
  what,
  lead,
  in: 0.05,
  hold,
  out,
  depth,
});

const SHOVE: Record<Blow, Treat> = {
  hit: { blur: 0.8, punch: 4, shove: 0.35 },
  kill: { blur: 0.45, punch: 3.5, shove: 0.12 },
  wreck: { blur: 1, punch: 6, shove: 0.4 },
};
/** (the flash is over first: slowed from the start it is a white ball that stands still, not a car coming apart) */
const BLAST: Treat = { ...SHOVE.kill, slow: slow("blast", 0.17, 0.26, 0.2, 0.2) };
const WIDE: Treat = { blur: 1, punch: 0, shove: 0.25, wide: true, slow: slow("blast", 0.28, 0.36, 0.2, 0.15) };

export const VARIANTS = {
  a: { name: "A  SHOVE", hit: SHOVE.hit, kill: SHOVE.kill, wreck: SHOVE.wreck },
  b: {
    name: "B  SLOW VIEW",
    hit: { ...SHOVE.hit, slow: slow("view", 0.02, 0.12, 0.1, 0.25) },
    kill: { ...SHOVE.kill, slow: slow("view", 0.02, 0.14, 0.12, 0.25) },
    wreck: { ...SHOVE.wreck, slow: slow("view", 0.02, 0.2, 0.15, 0.25) },
  },
  c: {
    name: "C  IMPACT FRAME",
    hit: { ...SHOVE.hit, frames: true },
    kill: { ...SHOVE.kill, frames: true },
    wreck: { ...SHOVE.wreck, frames: true },
  },
  d: { name: "D  WIDE WRECK", hit: SHOVE.hit, kill: SHOVE.kill, wreck: WIDE },
  e: { name: "E  SLOW BLAST", hit: SHOVE.hit, kill: BLAST, wreck: WIDE },
} satisfies Record<string, { name: string } & Record<Blow, Treat>>;
export type Variant = keyof typeof VARIANTS;

export const PICK: Variant = "e";

export const lasts = (s: Slow | undefined): number => (s ? s.lead + s.in + s.hold + s.out : 0);

const ease = (x: number) => x * x * (3 - 2 * x);
/** How fast it runs `t` s after the blow. */
export function rateOf(s: Slow, t: number): number {
  let u = t - s.lead;
  if (u <= 0) return 1;
  if (u < s.in) return 1 - (1 - s.depth) * ease(u / s.in);
  u -= s.in + s.hold;
  if (u <= 0) return s.depth;
  return u < s.out ? s.depth + (1 - s.depth) * ease(u / s.out) : 1;
}

const asked = (): string | null =>
  typeof location === "undefined" ? null : new URLSearchParams(location.search).get("hitfx");
export function askedVariant(): Variant {
  const v = (asked() ?? "").toLowerCase();
  return v in VARIANTS ? (v as Variant) : PICK;
}

/** With `?hitfx` in the address: F8 to the next, its name in the corner. */
export function switcher(feel: { variant: Variant }): void {
  if (asked() === null) return;
  const el = document.createElement("div");
  el.style.cssText =
    "position:fixed;left:50%;top:0;transform:translateX(-50%);z-index:99;padding:3px 10px;background:#0a0b0f;color:#f2efe8;" +
    "font:700 13px 'JetBrains Mono',monospace;pointer-events:none";
  const say = () => (el.textContent = `HIT FX ${VARIANTS[feel.variant].name}${feel.variant === PICK ? " *" : ""} · F8`);
  say();
  document.body.append(el);
  window.addEventListener("keydown", (e) => {
    if (e.code !== "F8") return;
    e.preventDefault();
    const all = Object.keys(VARIANTS) as Variant[];
    feel.variant = all[(all.indexOf(feel.variant) + 1) % all.length];
    say();
  });
}
