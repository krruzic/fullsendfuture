// The front end's automated layout check, run in the page by tools/uishots.ts on every screen: every visible text
// element of the front end is measured with Range / getBoundingClientRect and reported when it
//  - wraps onto more lines than one (unless it or an ancestor has the class `ml`: multi-line text by design),
//  - is truncated (its box clips its own text: scrollWidth > clientWidth, or an ellipsis),
//  - runs out of the screen, or is cut by an ancestor that clips (partly; whole rows scrolled out of a list window
//    are fine),
//  - is painted over by another element (sampled with elementsFromPoint: anything with a background, text, an
//    image, canvas or video above it that isn't its own ancestor / descendant; `deco` elements, the veils and the
//    transition slab don't count),
// and blocks marked `blk` are reported when they overlap each other. Decorative text (huge numerals behind other
// type) has the class `deco`; text under an overlay (`ovl`: the rulebook, the countdown banner) is skipped, as is
// the ticker's crawl (it overflows by design). Canvases (the car stages) are transparent and don't cover.
// The phone layouts (src/ui/phone.css) scroll: text partly scrolled out of a finger-scrolled container (computed
// overflow auto / scroll) is skipped, and TAP_CHECK measures every tappable element (TAP_SPY, an init script, marks
// whatever gets a click listener): at least 44 x 44 CSS px, and no two tappables on top of each other.
export interface LayoutIssue {
  kind: "wrap" | "truncated" | "offscreen" | "clipped" | "covered" | "overlap";
  what: string;
  other?: string;
  rect: [number, number, number, number];
}

/** Source of a function to evaluate in the page: returns LayoutIssue[] for the visible front end. */
export const LAYOUT_CHECK = `(() => {
  const issues = [];
  const fe = document.querySelector("#fe");
  if (!fe) return issues;
  const style = document.createElement("style");
  style.textContent = "#fe, #fe * { pointer-events: auto !important; } #fe .veil, #fe .wipe, #fe .wipe *, #fe .shade, #fe .studio, #fe .studio * { pointer-events: none !important; }";
  document.head.append(style);
  const iw = innerWidth, ih = innerHeight;
  // descriptions that wrap by design: ours carry .ml; the record book's notes (src/ui/tags.css) are listed here
  const PROSE = ".ml, .records .pnote" + (fe.classList.contains("phone") ? ", .loading .tip, .records .best, .credits .inner, .rulebook .warn, .rulebook .f, .netcode .khint, .results .sum, .pjoin, .opts .side, .rulebook .rside, .rulebook .rl .l" : "");
  /** Partly out of a container that scrolls with a finger (a phone's lists): judged when it's scrolled in. */
  const scrolledPartly = (e, b) => {
    for (let a = e.parentElement; a && a !== fe; a = a.parentElement) {
      const ac = getComputedStyle(a);
      if (!/auto|scroll/.test(ac.overflowX + ac.overflowY)) continue;
      const ar = a.getBoundingClientRect();
      if (b.left < ar.left - 1 || b.right > ar.right + 1 || b.top < ar.top - 1 || b.bottom > ar.bottom + 1) return true;
    }
    return false;
  };
  // overlays: what's under them is hidden by design (ours carry .ovl; the tags' "who's driving?" picker)
  const OVL = ".ovl, .tagentry";
  const name = (e) => {
    const t = (e.textContent || "").trim().replace(/\\s+/g, " ").slice(0, 40);
    const c = typeof e.className === "string" && e.className ? "." + e.className.trim().split(/\\s+/).join(".") : "";
    return e.tagName.toLowerCase() + c + (t ? ' "' + t + '"' : "");
  };
  const path = (e) => {
    const out = [];
    for (let x = e; x && x !== fe && out.length < 4; x = x.parentElement) out.unshift(name(x).split(" ")[0]);
    return out.join(" > ") + ' "' + (e.textContent || "").trim().replace(/\\s+/g, " ").slice(0, 40) + '"';
  };
  const shown = (e) => {
    for (let x = e; x && x !== document.documentElement; x = x.parentElement) {
      const cs = getComputedStyle(x);
      if (cs.display === "none" || cs.visibility === "hidden" || +cs.opacity < 0.05) return false;
    }
    return true;
  };
  const skip = (e) => !!e.closest(".ticker .crawl, .deco, .screen:not(.on), .stage0, .toast:not(.on), .wipe, .liv");
  // the arena's line: two lines at the most, and the chips off the card's bottom edge
  const line = fe.querySelector(".setup.on .field .line");
  if (line && shown(line)) {
    const n = Math.round(line.getBoundingClientRect().height / (parseFloat(getComputedStyle(line).lineHeight) * (fe.classList.contains("phone") ? 1 : window.fe.zoom)));
    if (n > 2) issues.push({ kind: "wrap", what: path(line) + " on " + n + " lines", rect: [0, 0, 0, 0] });
    const facts = fe.querySelector(".setup.on .field .facts"), field = fe.querySelector(".setup.on .field");
    if (shown(facts) && field.getBoundingClientRect().bottom - facts.getBoundingClientRect().bottom < 16 * window.fe.zoom)
      issues.push({ kind: "clipped", what: path(facts) + " at the card's edge", rect: [0, 0, 0, 0] });
  }
  const leaves = [];
  for (const e of fe.querySelectorAll("*")) {
    if (skip(e)) continue;
    const texts = [...e.childNodes].filter((n) => n.nodeType === 3 && n.textContent.trim());
    if (!texts.length) continue;
    if (!shown(e)) continue;
    const rects = [];
    for (const n of texts) {
      const r = document.createRange();
      r.selectNodeContents(n);
      for (const q of r.getClientRects()) if (q.width > 0.5 && q.height > 0.5) rects.push(q);
    }
    if (!rects.length) continue;
    leaves.push({ e, rects });
  }
  const rectOf = (rs) => {
    const x0 = Math.min(...rs.map((r) => r.left)), y0 = Math.min(...rs.map((r) => r.top));
    const x1 = Math.max(...rs.map((r) => r.right)), y1 = Math.max(...rs.map((r) => r.bottom));
    return { left: x0, top: y0, right: x1, bottom: y1 };
  };
  const R = (b) => [Math.round(b.left), Math.round(b.top), Math.round(b.right - b.left), Math.round(b.bottom - b.top)];
  /** How much of text box b another element's box covers (0..1): sampling at the very edge of a glyph run can land
   * in the next cell over by a rounding pixel at fractional zooms. */
  const share = (o, b) => {
    const r = o.getBoundingClientRect();
    const w = Math.min(r.right, b.right) - Math.max(r.left, b.left), hh = Math.min(r.bottom, b.bottom) - Math.max(r.top, b.top);
    return w > 0 && hh > 0 ? (w * hh) / Math.max(1, (b.right - b.left) * (b.bottom - b.top)) : 0;
  };
  /** Whether a text box is wholly cut away by a clipping ancestor (rows scrolled out of a list window). */
  const clippedAway = (e, b) => {
    for (let a = e.parentElement; a && a !== fe; a = a.parentElement) {
      if (getComputedStyle(a).overflow === "visible") continue;
      const ar = a.getBoundingClientRect();
      if (b.right <= ar.left + 1 || b.left >= ar.right - 1 || b.bottom <= ar.top + 1 || b.top >= ar.bottom - 1) return true;
    }
    return false;
  };
  /** The glyphs' box: the line box minus the font's leading (big display type has tall line boxes). */
  const ink = (b) => {
    const k = (b.bottom - b.top) * 0.14;
    return { left: b.left, right: b.right, top: b.top + k, bottom: b.bottom - k };
  };
  for (const { e, rects } of leaves) {
    const b = ink(rectOf(rects));
    if (clippedAway(e, b) || scrolledPartly(e, b)) continue;
    const cx = (b.left + b.right) / 2, cy = (b.top + b.bottom) / 2;
    if (cx >= 0 && cy >= 0 && cx < iw && cy < ih) {
      const top = document.elementsFromPoint(cx, cy).find((o) => fe.contains(o) && o.closest(OVL));
      const own = e.closest(OVL);
      if (top && top.closest(OVL) !== own && !(own && own.contains(top))) continue;
    }
    const lines = [];
    for (const r of rects) if (!lines.some((y) => Math.abs(y - (r.top + r.bottom) / 2) < r.height * 0.4)) lines.push((r.top + r.bottom) / 2);
    if (lines.length > 1 && !e.closest(PROSE)) issues.push({ kind: "wrap", what: path(e) + " (" + lines.length + " lines)", rect: R(b) });
    const cs = getComputedStyle(e);
    if ((cs.overflow !== "visible" || cs.textOverflow === "ellipsis") && e.scrollWidth > e.clientWidth + 1)
      issues.push({ kind: "truncated", what: path(e), rect: R(b) });
    if (b.left < -1 || b.top < -1 || b.right > iw + 1 || b.bottom > ih + 1) issues.push({ kind: "offscreen", what: path(e), rect: R(b) });
    for (let a = e.parentElement; a && a !== fe; a = a.parentElement) {
      const ac = getComputedStyle(a);
      if (ac.overflow === "visible") continue;
      if (a.classList.contains("stage")) break;
      const ar = a.getBoundingClientRect();
      const inside = b.left >= ar.left - 1 && b.right <= ar.right + 1 && b.top >= ar.top - 1 && b.bottom <= ar.bottom + 1;
      const disjoint = b.right <= ar.left || b.left >= ar.right || b.bottom <= ar.top || b.top >= ar.bottom;
      const scroller = a.matches(".win, .rbody, .roll, .crawl, .rl, .cols");
      if (!inside && !(disjoint && scroller) && !(scroller && b.left >= ar.left - 1 && b.right <= ar.right + 1))
        issues.push({ kind: "clipped", what: path(e), other: name(a), rect: R(b) });
      break;
    }
    // painted over?
    const paints = (o) => {
      if (o.closest(".deco, .veil, .wipe, .shade, .studio")) return false;
      if (o.tagName === "CANVAS") return false;
      if (["IMG", "VIDEO"].includes(o.tagName)) return true;
      const oc = getComputedStyle(o);
      if (+oc.opacity < 0.05) return false;
      const bg = oc.backgroundColor.match(/[\\d.]+/g);
      if (oc.backgroundImage !== "none" && !oc.backgroundImage.includes("gradient")) return true;
      if (bg && (bg.length < 4 ? true : +bg[3] > 0.3) && oc.backgroundColor !== "rgba(0, 0, 0, 0)") return true;
      return [...o.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
    };
    let hit = null;
    for (const r of rects) {
      for (const fx of [0.15, 0.5, 0.85]) {
        const x = r.left + r.width * fx, y = (r.top + r.bottom) / 2;
        if (x < 0 || y < 0 || x >= iw || y >= ih) continue;
        if (y < b.top || y > b.bottom) continue;
        for (const o of document.elementsFromPoint(x, y)) {
          if (o === e || e.contains(o)) break;
          if (o.contains(e) || !fe.contains(o) || skip(o)) continue;
          if (paints(o) && share(o, b) > 0.2) { hit = o; break; }
        }
        if (hit) break;
      }
      if (hit) break;
    }
    if (hit) issues.push({ kind: "covered", what: path(e), other: path(hit), rect: R(b) });
  }
  const blks = [...fe.querySelectorAll(".screen.on .blk")].filter((e) => shown(e) && !skip(e));
  for (let i = 0; i < blks.length; i++)
    for (let j = i + 1; j < blks.length; j++) {
      const a = blks[i].getBoundingClientRect(), c = blks[j].getBoundingClientRect();
      const w = Math.min(a.right, c.right) - Math.max(a.left, c.left), hh = Math.min(a.bottom, c.bottom) - Math.max(a.top, c.top);
      if (w > 1 && hh > 1 && !blks[i].contains(blks[j]) && !blks[j].contains(blks[i]))
        issues.push({ kind: "overlap", what: name(blks[i]).split(" ")[0], other: name(blks[j]).split(" ")[0], rect: R({ left: Math.max(a.left, c.left), top: Math.max(a.top, c.top), right: Math.min(a.right, c.right), bottom: Math.min(a.bottom, c.bottom) }) });
    }
  style.remove();
  return issues;
})()`;

/** Init script: marks every element that gets a click listener (data-tap), before the app loads. */
export const TAP_SPY = `(() => {
  const add = EventTarget.prototype.addEventListener;
  EventTarget.prototype.addEventListener = function (t, f, o) {
    if (t === "click" && this instanceof Element) this.setAttribute("data-tap", "");
    return add.call(this, t, f, o);
  };
})()`;

export interface TapIssue {
  kind: "small" | "stacked";
  what: string;
  other?: string;
  w: number;
  h: number;
}

/**
 * Source of a function to evaluate in the page: every visible tappable element of the front end (a click listener
 * or an onclick; whole screens excepted) that is under 44 x 44 CSS px, and every pair of tappables that overlap
 * without one holding the other. Elements partly scrolled out of a scrolling container are skipped.
 */
export const TAP_CHECK = `(() => {
  const MIN = 43.5;
  const fe = document.querySelector("#fe");
  if (!fe) return [];
  const out = [];
  const shown = (e) => {
    for (let x = e; x && x !== document.documentElement; x = x.parentElement) {
      const cs = getComputedStyle(x);
      if (cs.display === "none" || cs.visibility === "hidden" || +cs.opacity < 0.05 || cs.pointerEvents === "none") return false;
    }
    return true;
  };
  const name = (e) => {
    const c = typeof e.className === "string" && e.className ? "." + e.className.trim().split(/\\s+/).join(".") : "";
    const p = e.parentElement && typeof e.parentElement.className === "string" ? "." + e.parentElement.className.trim().split(/\\s+/)[0] + " > " : "";
    return p + e.tagName.toLowerCase() + c + ' "' + (e.textContent || "").trim().replace(/\\s+/g, " ").slice(0, 24) + '"';
  };
  const list = [];
  for (const e of fe.querySelectorAll("*")) {
    if (!(e.hasAttribute("data-tap") || e.onclick)) continue;
    if (e.classList.contains("screen") || e.closest(".screen:not(.on)")) continue;
    if (!shown(e)) continue;
    const r = e.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) continue;
    if (r.right <= 0 || r.bottom <= 0 || r.left >= innerWidth || r.top >= innerHeight) continue;
    let partly = false, gone = false;
    for (let a = e.parentElement; a && a !== fe; a = a.parentElement) {
      const ac = getComputedStyle(a);
      if (ac.overflowX === "visible" && ac.overflowY === "visible") continue;
      const ar = a.getBoundingClientRect();
      if (r.right <= ar.left + 1 || r.left >= ar.right - 1 || r.bottom <= ar.top + 1 || r.top >= ar.bottom - 1) gone = true;
      else if (r.left < ar.left - 1 || r.right > ar.right + 1 || r.top < ar.top - 1 || r.bottom > ar.bottom + 1) partly = true;
    }
    if (gone) continue;
    if (r.width < MIN || r.height < MIN) out.push({ kind: "small", what: name(e), w: Math.round(r.width), h: Math.round(r.height) });
    if (!partly) list.push({ e, r });
  }
  for (let i = 0; i < list.length; i++)
    for (let j = i + 1; j < list.length; j++) {
      const a = list[i], b = list[j];
      if (a.e.contains(b.e) || b.e.contains(a.e)) continue;
      const w = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left), h = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top);
      if (w > 2 && h > 2) {
        // (one drawn over the other on purpose: an overlay's keys over what it covers)
        const cx = Math.max(a.r.left, b.r.left) + w / 2, cy = Math.max(a.r.top, b.r.top) + h / 2;
        const top = document.elementFromPoint(cx, cy);
        const under = top && (a.e.contains(top) || top.contains(a.e)) ? b.e : a.e;
        const over = under === a.e ? b.e : a.e;
        if (top && top.closest(".tagentry, .rmodal, .ptagbox, .rulebook, .tback, .count") && !under.closest(".tagentry, .rmodal, .ptagbox, .rulebook, .tback")) continue;
        out.push({ kind: "stacked", what: name(a.e), other: name(b.e), w: Math.round(w), h: Math.round(h) });
        void over;
      }
    }
  return out;
})()`;
