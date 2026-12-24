// Menu text: a tiny element (<b-t t="TEXT" s="row" w="200" a="center">) for the named text styles (menu.css
// `.s-<style>`: Saira ExtraBold for rows and titles, Barlow Semi Condensed for notes and the big italic names, all
// with a thin dark outline like Rush's type). Real text, so it is sharp at any size. `w` wraps at that width
// (layout units), `a` aligns.
import sairaUrl from "../../assets/fonts/web/Saira-Variable.woff2?url";
import barlowUrl from "../../assets/fonts/web/BarlowSemiCondensed-Bold.woff2?url";
import barlowItUrl from "../../assets/fonts/web/BarlowSemiCondensed-ExtraBoldItalic.woff2?url";

let fontsReady: Promise<unknown> | null = null;
export function loadFonts(): Promise<unknown> {
  fontsReady ??= Promise.all(
    [
      new FontFace("Saira", `url(${sairaUrl})`, { weight: "100 900", stretch: "50% 125%" }),
      new FontFace("Barlow SC", `url(${barlowUrl})`, { weight: "700" }),
      new FontFace("Barlow SC", `url(${barlowItUrl})`, { weight: "800", style: "italic" }),
    ].map((f) => f.load().then((ff) => document.fonts.add(ff))),
  );
  return fontsReady;
}

const Base = typeof HTMLElement === "undefined" ? (class {} as unknown as typeof HTMLElement) : HTMLElement;

export class BText extends Base {
  static observedAttributes = ["t", "s", "w", "a"];

  connectedCallback(): void {
    this.draw();
  }

  attributeChangedCallback(): void {
    this.draw();
  }

  set text(t: string) {
    if (this.getAttribute("t") !== t) this.setAttribute("t", t);
  }

  get text(): string {
    return this.getAttribute("t") ?? "";
  }

  draw(): void {
    const t = this.getAttribute("t") ?? "";
    if (this.textContent !== t) this.textContent = t;
    this.className = `s-${this.getAttribute("s") ?? "row"}`;
    const w = Number(this.getAttribute("w") ?? 0);
    this.style.width = w ? `${w}px` : "";
    this.style.whiteSpace = w ? "normal" : "nowrap";
    this.style.textAlign = this.getAttribute("a") ?? "";
  }

  redraw(): void {
    this.draw();
  }
}

if (typeof customElements !== "undefined" && !customElements.get("b-t")) customElements.define("b-t", BText);

/** A text element in a named style. */
export function bt(text: string, style = "row", width = 0, align = "left"): BText {
  const el = document.createElement("b-t") as BText;
  el.setAttribute("s", style);
  if (width) el.setAttribute("w", String(width));
  if (align !== "left") el.setAttribute("a", align);
  el.setAttribute("t", text);
  return el;
}

/** Kept for callers: real text needs no redraw when the fonts arrive. */
export function redrawAll(): void {}
