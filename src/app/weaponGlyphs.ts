// The weapons (and three ways to die without one) as flat one-colour pictures: white masks in public/icons/glyphs (at
// most 720 x 480; SOURCES.md) tinted here, for the HUD's weapon plate, WRECKED card and kill feed, which draw them larger
// than their place and let its edges cut them. A unit is 1/120 of the widest.

/** The part that tells each from the others (shares of its width and height): a crop is centred there. */
const AT: Record<string, [number, number]> = {
  pea: [0.56, 0.42],
  gatling: [0.74, 0.42],
  grenade: [0.6, 0.42],
  missile: [0.6, 0.5],
  sonic: [0.52, 0.45],
  mine: [0.5, 0.5],
  plasma: [0.66, 0.44],
  rocket: [0.56, 0.5],
  ram: [0.5, 0.58],
  chain: [0.42, 0.5],
  meteor: [0.62, 0.62],
  crash: [0.62, 0.5],
};
const images = new Map<string, HTMLImageElement>();
for (const k of Object.keys(AT)) {
  const im = new Image();
  im.src = `icons/glyphs/${k}.png`;
  images.set(k, im);
}

/** The picture for what a car died of (a wreck by itself is the crash). */
export const glyphOf = (kind: string): string => (kind === "wreck" ? "crash" : kind);
export const hasGlyph = (kind: string): boolean => !!images.get(kind)?.naturalWidth;

/** How far right of its telling part a picture goes, in units. */
export const reach = (kind: string): number => ((images.get(kind)?.naturalWidth ?? 0) / 6) * (1 - (AT[kind]?.[0] ?? 0));

/** `kind` in one colour with its telling part (`whole`: its middle) at x, y, `s` px to a unit. */
export function glyph(
  c: CanvasRenderingContext2D,
  kind: string,
  color: string,
  x: number,
  y: number,
  s: number,
  whole = false,
): void {
  const im = images.get(kind);
  if (!im?.naturalWidth) return;
  const w = (im.naturalWidth / 6) * s,
    h = (im.naturalHeight / 6) * s;
  const o = document.createElement("canvas");
  o.width = Math.ceil(w);
  o.height = Math.ceil(h);
  const g = o.getContext("2d")!;
  g.imageSmoothingQuality = "high";
  g.drawImage(im, 0, 0, w, h);
  g.globalCompositeOperation = "source-in";
  g.fillStyle = color;
  g.fillRect(0, 0, o.width, o.height);
  const [ax, ay] = whole ? [0.5, 0.5] : AT[kind];
  c.drawImage(o, x - ax * w, y - ay * h);
}
