// The broadcast identity's pieces (FSF LIVE, Full Send Future's channel: docs/style.md "Menus"): the fonts (Big
// Shoulders Display, Archivo, JetBrains Mono; OFL, bundled), the house colours, each arena's accent, the network bug,
// the LIVE bug with its timecode, the paddock ticker with our made-up sponsors (brands.md), the join slots and the
// arena plans / liveries / rims / weapon pictures. Everything is DOM in the 1920 x 1080 stage (src/ui/menu.css).
import { isSpecial } from "../view/liveries.ts";
import bsUrl from "../../assets/fonts/BigShouldersDisplay.woff2?url";
import arUrl from "../../assets/fonts/Archivo.woff2?url";
import jbUrl from "../../assets/fonts/JetBrainsMono.woff2?url";
import { h } from "./dom.ts";

let fontsReady: Promise<unknown> | null = null;
export function loadBroadcastFonts(): Promise<unknown> {
  fontsReady ??= Promise.all(
    [
      new FontFace("Big Shoulders", `url(${bsUrl})`, { weight: "100 900" }),
      new FontFace("Archivo", `url(${arUrl})`, { weight: "100 900", stretch: "62% 125%" }),
      new FontFace("JetBrains Mono", `url(${jbUrl})`, { weight: "100 800" }),
    ].map((f) => f.load().then((ff) => document.fonts.add(ff))),
  ).catch(() => null);
  return fontsReady;
}

export { SIGNAL, PCOL, ARENA_ACCENT, BRANDS } from "./identity.ts";
import { BRANDS, PCOL } from "./identity.ts";

export const brandImg = (id: string, cls = "brand"): HTMLImageElement =>
  h("img", { class: cls, src: `ui2/brands/${id}.webp`, alt: "", draggable: "false" });

/** The network bug, top left: the FSF square, LIVE and the segment we're in. */
export class Bug {
  readonly el = h("div", "bug");
  private segN = h("i");
  private segT = h("b");
  private seg = h("div", "seg", this.segN, this.segT);

  constructor() {
    this.el.append(h("div", "sq", "FSF"), h("div", "tx", h("b", "", "LIVE"), h("i", "", "FULL SEND FUTURE")), this.seg);
  }

  set(n: string, title: string): void {
    this.segN.textContent = n;
    this.segT.textContent = title;
    this.seg.style.display = title ? "" : "none";
  }
}

/** The LIVE bug, top right: red LIVE, a running timecode and where we are. */
export class LiveBug {
  readonly el = h("div", "live");
  private tc = h("b");
  private where = h("i");

  constructor() {
    this.el.append(h("div", "rec", "LIVE"), h("div", "tc", this.tc, this.where));
  }

  update(where: string): void {
    const d = new Date();
    const p = (n: number) => String(n).padStart(2, "0");
    const t = `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
    if (this.tc.textContent !== t) this.tc.textContent = t;
    if (this.where.textContent !== where) this.where.textContent = where;
  }
}

export type TickerItem = string | { brand: string } | { em: string };

/** The paddock ticker along the bottom: a lead label and a crawl (two copies of the strip, CSS-animated). */
export class Ticker {
  readonly el = h("div", "ticker");
  private lead = h("div", "lead");
  private run = h("div", "run");
  private key = "";

  constructor() {
    this.el.append(this.lead, h("div", "crawl", this.run));
  }

  set(lead: string, items: TickerItem[]): void {
    const key = lead + JSON.stringify(items);
    if (key === this.key) return;
    this.key = key;
    this.lead.textContent = lead;
    const strip = () =>
      h(
        "div",
        "strip",
        ...items.flatMap((it) => [
          typeof it === "string" ? h("span", "", it) : "brand" in it ? brandImg(it.brand, "tb") : h("em", "", it.em),
          h("i", "d"),
        ]),
      );
    this.run.replaceChildren(strip(), strip());
    requestAnimationFrame(() => {
      const w = (this.run.firstElementChild as HTMLElement | null)?.offsetWidth ?? 1200;
      this.run.style.animationDuration = `${Math.max(12, w / 95)}s`;
    });
  }

  show(on: boolean): void {
    this.el.classList.toggle("on", on);
  }
}

/** A few sponsor lines for a ticker (deterministic per seed). */
export function sponsorItems(seed: number, n = 3): TickerItem[] {
  const out: TickerItem[] = [];
  for (let k = 0; k < n; k++) {
    const [id, name, line] = BRANDS[(seed * 7 + k * 5) % BRANDS.length];
    out.push({ brand: id }, `${name}: ${line}`);
  }
  return out;
}

/** An arena's line plan (white, tinted by `color` through a mask). */
export function planEl(index: number, color?: string, cls = "plan"): HTMLSpanElement {
  const pos = `${(index / 8) * 100}% 0`;
  return h("span", {
    class: cls,
    style: `${color ? `background:${color};` : ""}-webkit-mask-position:${pos};mask-position:${pos}`,
  });
}

const LIV_ORDER = ["flames", "stripes", "checks", "camo", "number", "split", "chevrons", "lightning"];
/** A livery's shape (or a dash for none). */
export function liveryEl(id: string | null): HTMLSpanElement {
  if (isSpecial(id))
    return h("span", `liv special${{ special2: " two", special3: " three", special4: " four" }[id!] ?? ""}`);
  const i = id ? LIV_ORDER.indexOf(id) : -1;
  if (i < 0) return h("span", "liv none");
  return h("span", {
    class: "liv",
    style: `-webkit-mask-position:${(i / 7) * 100}% 0;mask-position:${(i / 7) * 100}% 0`,
  });
}

const RIM_ORDER = ["star", "mesh", "turbine", "tri", "steel", "wire", "blade", "honeycomb", "smoothie"];
/** A rim's face from the rim atlas, tinted by its finish. */
export function rimEl(rim: string): HTMLSpanElement {
  const [d, f] = rim.split("-");
  const i = Math.max(0, RIM_ORDER.indexOf(d));
  return h("span", {
    class: `rim ${f}`,
    style: `background-position:${(i % 3) * 50}% ${Math.floor(i / 3) * 50}%`,
  });
}

/** A weapon / power-up picture (public/icons/weapons). */
export function weaponImg(kind: string, cls = "wimg"): HTMLImageElement {
  return h("img", { class: cls, src: `icons/weapons/${kind}.png`, alt: "", draggable: "false" });
}

/** A pad button / key cap for a prompt. */
export function padEl(label: string, color?: string): HTMLSpanElement {
  return h("span", { class: `pad${color ? "" : " key"}`, style: color ? `--c:${color}` : "" }, label);
}

/** The four seats as slots: the player number in their colour, their device or PRESS A TO JOIN. */
export function joinSlots(): HTMLDivElement {
  return h("div", "slots");
}

/** `join`: the button that joins, as the device in hand prints it. */
export function drawSlots(el: HTMLElement, names: string[], join = "A"): void {
  const key = [...names, join].join("|");
  if (el.dataset.key === key) return;
  el.dataset.key = key;
  el.replaceChildren(
    ...names.map((n, i) =>
      h(
        "div",
        { class: `slot${n ? "" : " off"}`, style: `--c:${PCOL[i]}` },
        h("b", "", `P${i + 1}`),
        h("i", "", n ? n.slice(0, 16) : join === "TAP" ? "TAP" : `PRESS ${join}`),
        h("i", "", n ? "ON THE GRID" : "TO JOIN"),
      ),
    ),
  );
}

/** Ten skewed segments for a 0..1 stat; the last lit one in the accent. */
export function segBar(v: number): HTMLDivElement {
  const b = h("div", "seg10");
  for (let i = 0; i < 10; i++) b.append(h("i"));
  setSegBar(b, v);
  return b;
}

export function setSegBar(b: HTMLElement, v: number, was = v): void {
  const n = Math.max(1, Math.round(Math.max(0, Math.min(1, v)) * 10));
  const w = Math.max(1, Math.round(Math.max(0, Math.min(1, was)) * 10));
  [...b.children].forEach((c, i) => {
    c.className = i < n ? (i === n - 1 ? "on tip" : i >= w ? "on up" : "on") : i < w ? "down" : "";
  });
}
