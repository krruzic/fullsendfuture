// Small DOM helpers for the front end: element building, prompt glyphs (a pad button in its colour or a key cap),
// text setting and colour chips.
import type { Glyph } from "@kindling/input";

/** The front end's mode: `phone` (set once at boot by FrontEnd, before the screens are built) lays every screen out
 * for a phone in landscape (src/ui/phone.css) in real CSS px instead of the zoomed 1920 x 1080 stage. */
export const ui = { phone: false };

type Attrs = Record<string, string | number | boolean | ((e: Event) => void) | undefined>;

export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Attrs | string = {},
  ...kids: (Node | string | null | undefined | false)[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (typeof attrs === "string") el.className = attrs;
  else
    for (const [k, v] of Object.entries(attrs)) {
      if (v === undefined || v === false) continue;
      if (typeof v === "function") el.addEventListener(k.replace(/^on/, ""), v as EventListener);
      else if (k === "class") el.className = String(v);
      else if (k === "style") el.style.cssText = String(v);
      else el.setAttribute(k, String(v));
    }
  for (const k of kids) if (k !== null && k !== undefined && k !== false) el.append(k);
  return el;
}

/** Sets an element's text (the b-t inside it when there is one: the pause box's text). */
export function setText(el: Element, text: string): void {
  const b = el.tagName === "B-T" ? el : el.querySelector("b-t");
  if (b) (b as unknown as { text: string }).text = text;
  else if (el.textContent !== text) el.textContent = text;
}

const keyName = (l: string) =>
  l
    .replace("Escape", "ESC")
    .replace("Backspace", "BKSP")
    .replace(/^Key/, "")
    .replace(/^Arrow/, "")
    .toUpperCase();

/** The prompt glyph for an action: a pad button in its colour, or a keyboard key cap. */
export function glyphEl(g: Glyph | null, fallback = "A"): HTMLSpanElement {
  const key = g?.kind === "key";
  const label = g ? keyName(g.label) : fallback;
  return h(
    "span",
    { class: `pad${key ? " key" : ""}`, style: key || !g ? "" : `--c:${g.color}` },
    label.length > 5 ? label.slice(0, 5) : label,
  );
}

/**
 * Shrinks a one-line headline until it fits its box (long arena / tag names): from `base` px down to `min` px, then
 * it may still run out (the layout check reports it). Call while the element is laid out (its screen is on).
 */
export function fitText(el: HTMLElement, base: number, min = base * 0.45): void {
  if (ui.phone) {
    // (the phone layout gives the size it wants as --fit, in CSS px)
    el.style.fontSize = "";
    const want = parseFloat(getComputedStyle(el).getPropertyValue("--fit"));
    base = want || parseFloat(getComputedStyle(el).fontSize) || base * 0.35;
    min = base * 0.5;
  }
  el.style.fontSize = `${base}px`;
  if (!el.clientWidth) return;
  let s = base;
  while (el.scrollWidth > el.clientWidth + 1 && s > min) {
    s = Math.max(min, s * 0.92);
    el.style.fontSize = `${s}px`;
  }
}

/** A flat colour chip. */
export function swatch(css: string): HTMLSpanElement {
  return h("span", { class: "swatch", style: `background:${css}` });
}
